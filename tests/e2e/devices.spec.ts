// Running apps on phones, with stand-ins for adb, Gradle, Metro, libimobiledevice, the GitHub CLI, cloudflared and
// Sideloadly (tests/e2e/fakes): pairing an Android phone over Wi-Fi, building a React Native app for it, installing,
// launching and following its log, and on an iPhone, building in the cloud, opening an unsigned app in Sideloadly,
// installing a signed one over USB and sharing it over the internet. No phone, Mac or Apple account is needed.
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { zipSync } from 'fflate';
import { _electron, expect, test, type ElectronApplication, type Page } from '@playwright/test';
import { writeXml } from '../../src/main/services/deploy/plist';
import { workflowFor } from '../../src/main/services/deploy/workflows';

let app: ElectronApplication | undefined;
let page: Page;
let dir = '';
let fakes = '';
let asc: Server | undefined;
let ascUrl = '';
/** Makes App Store Connect refuse the key, as it does a revoked one. */
let refuse = false;
const problems: string[] = [];
const UDID = '00008110-001A2B3C4D5E801E';

const put = (root: string, rel: string, text: string | Uint8Array) => { mkdirSync(dirname(join(root, rel)), { recursive: true }); writeFileSync(join(root, rel), text); };
const json = (name: string) => JSON.parse(readFileSync(join(fakes, name), 'utf8'));
const setAdb = (patch: Record<string, unknown>) => writeFileSync(join(fakes, 'adb.json'), JSON.stringify({ ...json('adb.json'), ...patch }, null, 2));

/** A batch file that runs a fake with Node, as the real tools are programs WinCode starts. */
const wrapper = (name: string, script: string, first = '') => {
  const file = join(fakes, `${name}.cmd`);
  writeFileSync(file, `@"${process.execPath}" "${resolve('tests/e2e/fakes', script)}" ${first} %*\r\n`);
  return file;
};

/** A React Native app with an Android project whose Gradle and Metro are stand-ins. */
function reactNativeApp(root: string) {
  put(root, 'package.json', JSON.stringify({ name: 'weather', version: '1.0.0', main: 'index.js', dependencies: { react: '18.3.1', 'react-native': '0.76.0' } }, null, 2));
  put(root, 'index.js', "import { AppRegistry } from 'react-native';\nAppRegistry.registerComponent('weather', () => () => null);\n");
  put(root, 'app.json', JSON.stringify({ name: 'weather', displayName: 'Weather' }));
  put(root, 'node_modules/react-native/package.json', JSON.stringify({ name: 'react-native', version: '0.76.0' }));
  // Metro: answers its status request on the port it is given.
  put(root, 'node_modules/react-native/cli.js', `const http = require('http');
const port = Number(process.argv[process.argv.indexOf('--port') + 1]);
require('fs').writeFileSync(${JSON.stringify(join(fakes, 'metro.txt'))}, process.argv.slice(2).join(' '));
http.createServer((req, res) => res.end(req.url === '/status' ? 'packager-status:running' : '')).listen(port, '127.0.0.1', () => console.log('Welcome to Metro v0.81.0'));
`);
  put(root, 'android/settings.gradle', "rootProject.name = 'weather'\n");
  put(root, 'android/app/build.gradle', 'android {\n    namespace "com.example.weather"\n    defaultConfig {\n        applicationId "com.example.weather"\n    }\n}\n');
  // Gradle: prints its tasks as Gradle does and leaves an APK for each processor type it was asked for.
  put(root, 'android/gradle-fake.js', `const fs = require('fs'), path = require('path');
fs.writeFileSync(${JSON.stringify(join(fakes, 'gradle.txt'))}, JSON.stringify({ args: process.argv.slice(2), java: process.env.JAVA_HOME }));
const abi = /-PreactNativeArchitectures=(\\S+)/.exec(process.argv.join(' '))[1];
for (const t of ['preBuild', 'mergeDebugResources', 'compileDebugKotlin', 'packageDebug', 'assembleDebug']) console.log('> Task :app:' + t);
const out = path.join(__dirname, 'app', 'build', 'outputs', 'apk', 'debug');
fs.mkdirSync(out, { recursive: true });
fs.writeFileSync(path.join(out, 'app-' + abi + '-debug.apk'), 'apk');
console.log('BUILD SUCCESSFUL in 3s');
`);
  put(root, 'android/gradlew.bat', `@"${process.execPath}" "%~dp0gradle-fake.js" %*\r\n`);
  put(root, 'ios/weather.xcodeproj/project.pbxproj', 'PRODUCT_BUNDLE_IDENTIFIER = com.example.weather;\n');
  // The current cloud workflow, committed and pushed, as the fake GitHub CLI reports.
  put(root, '.github/workflows/wincode-ios.yml', workflowFor({ kind: 'react-native', packageManager: 'npm' }));
}

/** An .ipa, unsigned or signed with a development profile that lists the test iPhone. */
function ipa(file: string, signed: boolean) {
  const files: Record<string, Uint8Array> = { 'Payload/Weather.app/Info.plist': Buffer.from(writeXml({ CFBundleIdentifier: 'com.example.weather', CFBundleShortVersionString: '1.0', CFBundleVersion: '3', CFBundleDisplayName: 'Weather' })) };
  if (signed) {
    files['Payload/Weather.app/_CodeSignature/CodeResources'] = Buffer.from(writeXml({ files: {} }));
    files['Payload/Weather.app/embedded.mobileprovision'] = Buffer.concat([Buffer.from([0x30, 0x82, 0x10, 0x00]), Buffer.from(writeXml({ Name: 'WinCode com.example.weather', TeamIdentifier: ['ABCDE12345'], ExpirationDate: new Date(Date.now() + 30 * 86_400_000), ProvisionedDevices: [UDID], Entitlements: { 'get-task-allow': true } })), Buffer.alloc(64)]);
  }
  writeFileSync(file, zipSync(files));
  return file;
}

async function launch() {
  const env = {
    ...process.env,
    WINCODE_USER_DATA: mkdtempSync(join(dir, 'data-')),
    FAKE_STATE: fakes,
    WINCODE_ADB: wrapper('adb', 'adb.mjs'),
    WINCODE_IMOBILEDEVICE: fakes,
    WINCODE_GH: wrapper('gh', 'gh.mjs'),
    WINCODE_CLOUDFLARED: wrapper('cloudflared', 'tools.mjs', 'cloudflared'),
    WINCODE_SIDELOADLY: wrapper('sideloadly', 'tools.mjs', 'sideloadly'),
    WINCODE_ASC_URL: ascUrl,
    JAVA_HOME: join(fakes, 'jdk'),
  };
  for (const t of ['idevice_id', 'ideviceinfo', 'ideviceinstaller', 'idevicedebug', 'idevicesyslog']) wrapper(t, 'imobiledevice.mjs', t);
  app = await _electron.launch({ ...(process.env.WINCODE_EXE ? { executablePath: process.env.WINCODE_EXE, args: [] } : { args: ['.'] }), env: env as Record<string, string> });
  page = await app.firstWindow();
  page.on('pageerror', (e) => problems.push(e.message));
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setBounds({ x: 0, y: 0, width: 1440, height: 900 }));
  await expect(page.getByRole('heading', { name: 'WinCode' })).toBeVisible();
}
const answer = (...paths: string[]) => app!.evaluate(({ dialog }, list) => {
  const queue = [...list];
  dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [queue.shift()!] });
}, paths);
const open = async (root: string) => {
  await answer(root);
  await page.keyboard.press('Control+O');
  await page.getByRole('dialog', { name: 'Trust This Project?' }).getByRole('button', { name: 'Trust and Open' }).click();
  await expect(page.getByRole('dialog', { name: 'Trust This Project?' })).toBeHidden();
};
const devicesWindow = async () => {
  await page.keyboard.press('Control+Shift+2');
  const w = page.getByRole('dialog', { name: 'Devices and Simulators' });
  await expect(w).toBeVisible();
  return w;
};
const step = (name: string, status: string) => page.getByRole('dialog').getByRole('listitem', { name: `${name}: ${status}` });

test.describe.configure({ mode: 'serial' });
test.beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'wincode-devices-'));
  fakes = join(dir, 'fakes');
  mkdirSync(join(fakes, 'jdk', 'bin'), { recursive: true });
  writeFileSync(join(fakes, 'jdk', 'bin', 'java.exe'), '');
  writeFileSync(join(fakes, 'jdk', 'release'), 'JAVA_VERSION="21.0.6"\n');
  // App Store Connect, answering the one request that checks a key.
  asc = createServer((req, res) => { writeFileSync(join(fakes, 'asc.txt'), `${req.method} ${req.url} ${req.headers.authorization?.slice(0, 10)}`); if (refuse) res.writeHead(401, { 'Content-Type': 'application/json' }).end('{"errors":[{"status":"401","code":"NOT_AUTHORIZED"}]}');
    else res.writeHead(200, { 'Content-Type': 'application/json' }).end('{"data":[]}');
  });
  await new Promise<void>((r) => asc!.listen(0, '127.0.0.1', () => r()));
  ascUrl = `http://127.0.0.1:${(asc.address() as { port: number }).port}/v1`;
});
test.beforeEach(() => {
  writeFileSync(join(fakes, 'adb.json'), JSON.stringify({ devices: [{ serial: 'R5CT30ABCDE', model: 'Pixel 8', product: 'shiba', name: 'Dana’s Pixel', release: '15', abi: 'arm64-v8a' }], mdns: [], installFail: null, apps: {} }));
  rmSync(join(fakes, 'gh.json'), { force: true });
  rmSync(join(fakes, 'imd.json'), { force: true });
});
test.afterEach(async () => {
  await app?.close().catch(() => {});
  app = undefined;
  expect(problems).toEqual([]);
});
test.afterAll(() => { asc?.close(); rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); });

test('lists phones with their system and connection, and pairs an Android phone over Wi-Fi', async () => {
  test.setTimeout(120_000);
  await launch();
  const w = await devicesWindow();
  await expect(w.getByRole('button', { name: /Dana’s Pixel\s*Android 15/ })).toBeVisible({ timeout: 15_000 });
  await expect(w.getByRole('button', { name: /Test iPhone\s*iOS 18\.2/ })).toBeVisible();
  await w.getByRole('button', { name: /Dana’s Pixel/ }).click();
  await expect(w.getByText('USB', { exact: true })).toBeVisible();

  // QR pairing: the phone scans the code, which names the service it then advertises.
  await w.getByRole('button', { name: 'Pair Android over Wi-Fi' }).click();
  await expect(w.getByRole('img', { name: 'Pairing QR code' })).toBeVisible();
  const service = await w.getByTestId('pairing-name').textContent();
  expect(service).toMatch(/^wincode-[\da-f]{6}$/);
  setAdb({ mdns: [{ name: service, type: 'pairing', address: '192.168.1.50:37099' }] });
  await expect(w.getByText('Paired. The phone is connected over Wi-Fi at 192.168.1.50:41235.')).toBeVisible({ timeout: 20_000 });
  const pair = readFileSync(join(fakes, 'adb-calls.log'), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)).find((a) => a[0] === 'pair');
  expect(pair?.[1]).toBe('192.168.1.50:37099');
  expect(pair?.[2]).toMatch(/^\d{6}$/);
  await expect(w.getByRole('button', { name: /Wi-Fi Pixel\s*Android 14/ })).toBeVisible({ timeout: 15_000 });
  await w.getByRole('button', { name: /Wi-Fi Pixel/ }).click();
  await expect(w.getByText('Wi-Fi', { exact: true })).toBeVisible();

  // Code pairing, with a wrong code first.
  setAdb({ mdns: [], wrongCode: '111111' });
  await w.getByRole('button', { name: 'Pair Android over Wi-Fi' }).click();
  await w.getByRole('radio', { name: 'Pairing Code' }).or(w.getByRole('button', { name: 'Pairing Code' })).click();
  await w.getByRole('textbox', { name: 'Pairing address' }).fill('192.168.1.60:37100');
  await w.getByRole('textbox', { name: 'Pairing code' }).fill('111111');
  await w.getByRole('button', { name: 'Pair', exact: true }).click();
  await expect(w.getByRole('alert')).toHaveText(/^Pairing failed\. Check the code/);
  await w.getByRole('textbox', { name: 'Pairing code' }).fill('482913');
  await w.getByRole('button', { name: 'Pair', exact: true }).click();
  await expect(w.getByText('Paired. The phone is connected over Wi-Fi at 192.168.1.60:41235.')).toBeVisible({ timeout: 20_000 });
  await expect(w.getByRole('alert')).toBeHidden();
});

test('builds a React Native app for the phone, installs it, launches it and follows its log', async () => {
  test.setTimeout(180_000);
  const root = join(dir, 'weather');
  reactNativeApp(root);
  await launch();
  await open(root);
  const w = await devicesWindow();
  await w.getByRole('button', { name: /Dana’s Pixel/ }).click();
  await w.getByRole('button', { name: 'Run on Device' }).click();

  const run = page.getByRole('dialog', { name: 'Run on Dana’s Pixel' });
  await expect(run).toBeVisible();
  await expect(step('Checking the phone', 'done')).toContainText('USB · arm64-v8a');
  await expect(step('Streaming the app’s log', 'running')).toBeVisible({ timeout: 60_000 });
  for (const s of ['Starting Metro', 'Building the debug app', 'Installing on the phone', 'Launching']) await expect(step(s, 'done')).toBeVisible();
  await expect(run.getByRole('status')).toHaveText('Running on Dana’s Pixel. Saved changes reload with Fast Refresh.');

  // One processor type, the phone's; Java 17 or later; Metro reached as localhost:8081 on the phone.
  const gradle = json('gradle.txt');
  expect(gradle.args).toEqual(['app:assembleDebug', '-PreactNativeArchitectures=arm64-v8a', '--console=plain']);
  expect(gradle.java).toBe(join(fakes, 'jdk'));
  const port = /--port (\d+)/.exec(readFileSync(join(fakes, 'metro.txt'), 'utf8'))![1];
  const adb = json('adb.json');
  expect(adb.reverse.R5CT30ABCDE).toBe(`tcp:8081 tcp:${port}`);
  expect(adb.installs).toEqual([{ serial: 'R5CT30ABCDE', apk: join(root, 'android', 'app', 'build', 'outputs', 'apk', 'debug', 'app-arm64-v8a-debug.apk'), flags: ['-r', '-d', '-t'] }]);
  expect(adb.started).toEqual(['com.example.weather/.MainActivity']);

  // The app's log reaches the console, and the run shows in the Activity viewer.
  await run.getByRole('button', { name: 'Hide' }).click();
  await expect(page.getByText(/ReactNativeJS: Running "weather"/).first()).toBeVisible({ timeout: 15_000 });
  await expect(page.getByRole('status', { name: 'Activity' })).toContainText('Running weather on Dana’s Pixel');

  // Stop ends Metro, the log and the port forward; the app stays on the phone.
  await page.keyboard.press('Control+.');
  await expect.poll(() => json('adb.json').reverse?.R5CT30ABCDE ?? null, { timeout: 15_000 }).toBeNull();
  await expect.poll(() => fetch(`http://127.0.0.1:${port}/status`).then(() => 'up', () => 'down'), { timeout: 15_000 }).toBe('down');

  // A copy signed with another key blocks the install; uninstalling it lets the next run through.
  setAdb({ installFail: 'INSTALL_FAILED_UPDATE_INCOMPATIBLE' });
  await page.keyboard.press('Control+R');
  await expect(run).toBeVisible();
  await expect(run.getByRole('alert')).toContainText('signed with another key', { timeout: 60_000 });
  await expect(step('Installing on the phone', 'failed')).toBeVisible();
  await run.getByRole('button', { name: 'Uninstall the Old App' }).click();
  await expect(step('Streaming the app’s log', 'running')).toBeVisible({ timeout: 60_000 });
  expect(json('adb.json').uninstalled).toEqual(['com.example.weather']);
  await run.getByRole('button', { name: 'Stop' }).click();
  await expect(run.getByRole('status')).toContainText('Stopped. The app stays on the phone');
});

test('asks before making an Expo app’s android folder', async () => {
  test.setTimeout(120_000);
  const root = join(dir, 'expo-app');
  put(root, 'package.json', JSON.stringify({ name: 'expo-app', dependencies: { expo: '~52.0.0', react: '18.3.1', 'react-native': '0.76.0' } }));
  put(root, 'app.json', JSON.stringify({ expo: { name: 'Expo App', android: { package: 'com.example.expoapp' } } }));
  put(root, 'node_modules/expo/package.json', JSON.stringify({ name: 'expo', version: '52.0.0' }));
  await launch();
  await open(root);
  const w = await devicesWindow();
  await w.getByRole('button', { name: /Dana’s Pixel/ }).click();
  await w.getByRole('button', { name: 'Run on Device' }).click();
  const run = page.getByRole('dialog', { name: 'Run on Dana’s Pixel' });
  await expect(run.getByRole('alert')).toContainText('no android folder yet');
  await expect(run.getByRole('button', { name: 'Make the Android Folder' })).toBeVisible();
  expect(existsSync(join(root, 'android'))).toBe(false);
});

test('builds an unsigned iPhone app in the cloud and opens it in Sideloadly', async () => {
  test.setTimeout(120_000);
  const root = join(dir, 'weather-ios');
  reactNativeApp(root);
  ipa(join(fakes, 'build.ipa'), false);
  await launch();
  await open(root);
  const w = await devicesWindow();
  await w.getByRole('button', { name: /Test iPhone/ }).click();
  await w.getByRole('button', { name: 'Run on Device' }).click();

  const run = page.getByRole('dialog', { name: 'Run on Test iPhone' });
  await expect(step('Checking the phone', 'done')).toContainText('USB · iOS 18.2');
  await expect(step('Preparing signing', 'skipped')).toContainText('No App Store Connect key');
  await expect(step('Checking signing', 'done')).toContainText('com.example.weather · not signed', { timeout: 60_000 });
  await expect(step('Building on GitHub Actions', 'done')).toContainText('Unsigned');
  await expect(step('Downloading the IPA', 'done')).toContainText('Weather-unsigned.ipa');
  await expect(step('Installing on iPhone', 'skipped')).toBeVisible();
  await expect(run.getByRole('status')).toContainText('Open it in Sideloadly');
  const runs = json('gh.json').runs;
  expect(runs).toHaveLength(1);
  expect(runs[0].inputs).toEqual(['signed=false', 'ipa=true']);

  await run.getByRole('button', { name: 'Open in Sideloadly' }).click();
  await expect.poll(() => (existsSync(join(fakes, 'sideloadly.txt')) ? readFileSync(join(fakes, 'sideloadly.txt'), 'utf8') : ''), { timeout: 10_000 }).toContain('Weather-unsigned.ipa');
  expect(readFileSync(join(fakes, 'sideloadly.txt'), 'utf8')).toContain(join(root, '.wincode', 'cloud', String(runs[0].id)));
});

test('sets up signing, installs a signed app over USB and shares it over the internet', async () => {
  test.setTimeout(120_000);
  const root = join(dir, 'weather-ios');
  const signed = ipa(join(dir, 'Weather-signed.ipa'), true);
  await launch();
  await open(root);
  const w = await devicesWindow();

  // The key is checked with App Store Connect, then kept encrypted.
  await w.getByRole('button', { name: 'iPhone Setup' }).click();
  await expect(w.getByLabel('Installer: ready')).toBeVisible();
  await expect(w.getByLabel('Signing: not set up')).toBeVisible();
  const { generateKeyPairSync } = await import('node:crypto');
  const p8 = join(dir, 'AuthKey_2X9R4HXF34.p8');
  writeFileSync(p8, generateKeyPairSync('ec', { namedCurve: 'prime256v1' }).privateKey.export({ type: 'pkcs8', format: 'pem' }));
  // A key Apple refuses isn't kept, and says why where the person is looking.
  refuse = true;
  await w.getByRole('textbox', { name: 'Issuer ID' }).fill('57246542-96fe-1a63-e053-0824d011072a');
  await w.getByRole('textbox', { name: 'Key ID' }).fill('2X9R4HXF34');
  await answer(p8);
  await w.getByRole('button', { name: 'Choose the .p8 File…' }).click();
  await expect(w.getByRole('alert')).toHaveText(/App Store Connect refused the key/);
  await expect(w.getByLabel('Signing: not set up')).toBeVisible();
  refuse = false;
  await w.getByRole('textbox', { name: 'Key ID' }).fill('2x9r4hxf34');
  await answer(p8);
  await w.getByRole('button', { name: 'Choose the .p8 File…' }).click();
  await expect(w.getByLabel('Signing: ready')).toBeVisible();
  await expect(w.getByLabel('Signing: ready')).toContainText('App Store Connect key 2X9R4HXF34');
  expect(readFileSync(join(fakes, 'asc.txt'), 'utf8')).toMatch(/^GET \/v1\/bundleIds\?limit=1 Bearer eyJ/);
  await w.getByRole('button', { name: 'Remove Key' }).click();
  await expect(w.getByLabel('Signing: not set up')).toBeVisible();

  // An .ipa signed for this iPhone installs over USB and opens.
  await w.getByRole('button', { name: /Test iPhone/ }).click();
  await answer(signed);
  await w.getByRole('button', { name: 'Install an .ipa…' }).click();
  const run = page.getByRole('dialog', { name: 'Run on Test iPhone' });
  await expect(run.getByRole('status')).toHaveText('Weather is running on Test iPhone.', { timeout: 30_000 });
  await expect(step('Checking signing', 'done')).toContainText('WinCode com.example.weather');
  await expect(step('Installing on iPhone', 'done')).toContainText('Weather 1.0');
  expect(json('imd.json').installed).toEqual([signed]);
  const calls = readFileSync(join(fakes, 'imd-calls.log'), 'utf8');
  expect(calls).toContain(JSON.stringify(['ideviceinstaller', '-u', UDID, 'install', signed]));
  expect(calls).toContain(JSON.stringify(['idevicedebug', '-u', UDID, '--detach', 'run', 'com.example.weather']));

  // Over the internet: a QR code for an install page behind a quick tunnel, whose manifest names the app.
  await run.getByRole('button', { name: 'Install Over the Internet…' }).click();
  await expect(run.getByRole('img', { name: 'Install link QR code' })).toBeVisible({ timeout: 15_000 });
  const page_ = await run.locator('code').textContent();
  const token = /^https:\/\/quiet-river-test\.trycloudflare\.com\/([\w-]+)\/$/.exec(page_ ?? '')![1];
  const local = readFileSync(join(fakes, 'tunnel.txt'), 'utf8');
  const manifest = await (await fetch(`${local}/${token}/manifest.plist`)).text();
  expect(manifest).toContain('<string>com.example.weather</string>');
  expect(manifest).toContain(`<string>https://quiet-river-test.trycloudflare.com/${token}/app.ipa</string>`);
  expect(await (await fetch(`${local}/${token}/`)).text()).toContain('itms-services://?action=download-manifest&#38;url=https%3A%2F%2Fquiet-river-test.trycloudflare.com');
  expect((await fetch(`${local}/wrong-token/manifest.plist`)).status).toBe(404);
  const bytes = Buffer.from(await (await fetch(`${local}/${token}/app.ipa`)).arrayBuffer());
  expect(bytes.equals(readFileSync(signed))).toBe(true);
  await run.getByRole('button', { name: 'Stop Sharing' }).click();
  await expect(run.getByRole('img', { name: 'Install link QR code' })).toBeHidden();
  await expect.poll(() => fetch(`${local}/${token}/manifest.plist`).then(() => 'up', () => 'down'), { timeout: 10_000 }).toBe('down');
});
