// Exact mode: the Android phone on the canvas as an Android Emulator virtual device. The first test needs nothing
// installed. The second boots a real virtual device, which takes a minute or two and about 2 GB of memory, so it runs
// only when asked: WINCODE_EMULATOR_TESTS=1, with the Android SDK and a virtual device installed.
import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { _electron, expect, test, type ElectronApplication, type Page } from '@playwright/test';
import { avdHome, readAvds, runningEmulators, sdkStatus } from '../../src/main/services/simulator/androidSdk';

let app: ElectronApplication | undefined;
let page: Page;
let dir = '';
const problems: string[] = [];

async function launch(env: Record<string, string>) {
  dir = mkdtempSync(join(tmpdir(), 'wincode-emulator-'));
  const root = join(dir, 'flutter_preview');
  cpSync('tests/fixtures/FlutterPreview', root, { recursive: true });
  app = await _electron.launch({ ...(process.env.WINCODE_EXE ? { executablePath: process.env.WINCODE_EXE, args: [] } : { args: ['.'] }), env: { ...process.env, WINCODE_USER_DATA: join(dir, 'data'), ...env } as Record<string, string> });
  page = await app.firstWindow();
  page.on('pageerror', (e) => problems.push(e.message));
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setBounds({ x: 0, y: 0, width: 1440, height: 900 }));
  await expect(page.getByRole('heading', { name: 'WinCode' })).toBeVisible();
  await app.evaluate(({ dialog }, p) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [p] }); }, root);
  await page.keyboard.press('Control+O');
  await page.getByRole('dialog', { name: 'Trust This Project?' }).getByRole('button', { name: 'Trust and Open' }).click();
  await expect(page.getByRole('tab', { name: 'main.dart' })).toBeVisible();
}
test.afterEach(async () => {
  await app?.close().catch(() => {});
  app = undefined;
  rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
});

test('explains how to set up the Android Emulator when the SDK is missing', async () => {
  const empty = mkdtempSync(join(tmpdir(), 'wincode-nosdk-'));
  mkdirSync(join(empty, 'avd'));
  try {
    await launch({ ANDROID_HOME: join(empty, 'sdk'), ANDROID_SDK_ROOT: join(empty, 'sdk'), LOCALAPPDATA: empty, ANDROID_AVD_HOME: join(empty, 'avd') });
    await page.getByRole('button', { name: 'Destination' }).click();
    await expect(page.getByRole('menuitem', { name: 'Android SDK not installed' })).toBeDisabled();
    await page.getByRole('menuitem', { name: 'Set Up Android Emulator…' }).click();
    const setup = page.getByRole('dialog', { name: 'Android Emulator' });
    await expect(setup.getByText('Install the Android SDK')).toBeVisible();
    await expect(setup.getByText('winget install Google.AndroidStudio')).toBeVisible();
    await setup.getByRole('button', { name: 'Done' }).click();
    expect(problems).toEqual([]);
  } finally { rmSync(empty, { recursive: true, force: true }); }
});

const wanted = process.env.WINCODE_EMULATOR_TESTS === '1';
test.describe('with a virtual device', () => {
  const avd = readAvds(avdHome())[0];
  test.skip(!wanted || !avd, 'Set WINCODE_EMULATOR_TESTS=1, with a virtual device installed');
  let adb = '';
  const shell = (...args: string[]) => execFileSync(adb, ['-s', serial(), 'shell', ...args], { encoding: 'utf8', timeout: 20_000 }).trim();
  const serial = () => runningEmulators().find((e) => e.avd === avd.name)?.serial ?? '';
  const screen = () => page.locator(`.device.emulator[data-avd="${avd.name}"] canvas`);
  /** A fingerprint of what the emulator's screen shows on the canvas. */
  const picture = () => screen().evaluate((c: HTMLCanvasElement) => {
    const d = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data;
    let sum = 0, spread = 0;
    for (let i = 0; i < d.length; i += 4 * 97) { sum = (sum * 31 + d[i] + d[i + 1] * 3 + d[i + 2] * 7) % 1_000_000_007; spread += Math.abs(d[i] - d[0]); }
    return { sum, spread };
  });
  const menu = async (...path: string[]) => {
    await page.getByRole('complementary', { name: 'Canvas' }).getByRole('button', { name: 'Device', exact: true }).click();
    for (const name of path.slice(0, -1)) await page.getByRole('menuitem', { name, exact: true }).last().hover();
    await page.getByRole('menuitem', { name: path.at(-1), exact: true }).last().click();
  };

  test.afterAll(() => {
    // Never leave the virtual device running after a failure.
    const s = serial();
    if (s && adb) try { execFileSync(adb, ['-s', s, 'emu', 'kill'], { timeout: 20_000 }); } catch { /* Gone. */ }
  });

  test('runs the Android phone on the emulator, in step with the canvas', async () => {
    test.setTimeout(15 * 60_000);
    adb = (await sdkStatus()).adb!;
    expect(runningEmulators().some((e) => e.avd === avd.name), `${avd.displayName} is already running: close it first`).toBe(false);
    await launch({});
    await page.getByRole('button', { name: 'Destination' }).click();
    await page.getByRole('menuitem', { name: new RegExp(`^.?${avd.displayName}`) }).click();
    await expect(page.getByRole('button', { name: 'Destination' })).toContainText(avd.displayName);
    const shellBox = page.locator(`.device.emulator[data-avd="${avd.name}"]`);
    await shellBox.getByRole('button', { name: 'Start' }).click();
    await expect(screen()).toHaveAttribute('data-ready', 'true', { timeout: 10 * 60_000 });

    // The screen arrives as pictures, which change as the phone does.
    await expect.poll(async () => (await picture()).spread, { timeout: 60_000 }).toBeGreaterThan(1000);
    // The launcher draws the home screen a few seconds after Android says it has started, with a shape that moves
    // until then: the swipe waits for a screen that stays still.
    let last = -1;
    await expect.poll(async () => { const now = (await picture()).sum; const still = now === last; last = now; return still; }, { timeout: 180_000, intervals: [2_500] }).toBe(true);
    const home = await picture();
    // A swipe up from the bottom of the home screen opens the apps.
    const box = (await screen().boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height * 0.85);
    await page.mouse.down();
    for (let i = 1; i <= 8; i++) { await page.mouse.move(box.x + box.width / 2, box.y + box.height * (0.85 - i * 0.06)); await page.waitForTimeout(16); }
    await page.mouse.up();
    await expect.poll(async () => (await picture()).sum, { timeout: 15_000 }).not.toBe(home.sum);
    await menu('Home');
    await page.waitForTimeout(2_000);

    // The canvas's settings reach the emulator.
    await menu('Appearance', 'Dark');
    await expect.poll(() => shell('cmd', 'uimode', 'night'), { timeout: 20_000 }).toBe('Night mode: yes');
    await menu('Text Size', 'Large');
    await expect.poll(() => shell('settings', 'get', 'system', 'font_scale'), { timeout: 20_000 }).toBe('1.12');
    await menu('Network', 'Offline');
    await expect.poll(() => shell('settings', 'get', 'global', 'airplane_mode_on'), { timeout: 20_000 }).toBe('1');
    await page.getByRole('complementary', { name: 'Canvas' }).getByRole('button', { name: 'Rotate' }).click();
    await expect.poll(() => shell('settings', 'get', 'system', 'user_rotation'), { timeout: 20_000 }).toBe('1');
    await expect.poll(async () => { const b = (await screen().boundingBox())!; return b.width > b.height; }).toBe(true);
    await page.waitForTimeout(3_000);
    await page.screenshot({ path: 'out/shots/emulator-landscape.png' });
    // Back as they were, as the virtual device keeps its settings.
    await page.getByRole('complementary', { name: 'Canvas' }).getByRole('button', { name: 'Rotate' }).click();
    await menu('Network', 'Wi-Fi');
    await menu('Text Size', 'Default');
    await menu('Appearance', 'Light');
    await expect.poll(() => shell('settings', 'get', 'system', 'user_rotation'), { timeout: 20_000 }).toBe('0');
    await expect.poll(() => shell('settings', 'get', 'global', 'airplane_mode_on'), { timeout: 20_000 }).toBe('0');
    await expect.poll(() => shell('cmd', 'uimode', 'night'), { timeout: 20_000 }).toBe('Night mode: no');
    await page.screenshot({ path: 'out/shots/emulator.png' });

    // Its screen at full resolution, on the desktop.
    const desktop = join(dir, 'desktop');
    await app!.evaluate(({ app: electron }, d) => { process.getBuiltinModule('node:fs').mkdirSync(d, { recursive: true }); electron.setPath('desktop', d); }, desktop);
    await page.getByRole('complementary', { name: 'Canvas' }).getByRole('button', { name: 'Save Screen to Desktop' }).click();
    await expect.poll(() => readdirSync(desktop)).toEqual([expect.stringMatching(/^Emulator Screenshot - .+\.png$/)]);

    // Stopped from the menu, it closes, and can start again.
    await menu(`Stop ${avd.displayName}`);
    await expect(shellBox.getByRole('button', { name: 'Start' })).toBeVisible({ timeout: 90_000 });
    await expect.poll(() => runningEmulators().some((e) => e.avd === avd.name), { timeout: 30_000 }).toBe(false);
    expect(problems).toEqual([]);
  });

  test('ends the emulator with WinCode, even if WinCode is killed', async () => {
    test.setTimeout(12 * 60_000);
    await launch({});
    await page.getByRole('button', { name: 'Destination' }).click();
    await page.getByRole('menuitem', { name: new RegExp(`^.?${avd.displayName}`) }).click();
    await page.locator(`.device.emulator[data-avd="${avd.name}"]`).getByRole('button', { name: 'Start' }).click();
    await expect.poll(() => runningEmulators().some((e) => e.avd === avd.name), { timeout: 120_000 }).toBe(true);
    // The emulator runs in the window's job object, which Windows closes with WinCode's process.
    // app.process() is what Playwright started, which here is cmd.exe running Electron: the kill goes to WinCode's own
    // process instead, without warning, as a crash would.
    const main = await app!.evaluate(() => process.pid);
    process.kill(main);
    app = undefined;
    await expect.poll(() => runningEmulators().some((e) => e.avd === avd.name), { timeout: 60_000 }).toBe(false);
  });
});
