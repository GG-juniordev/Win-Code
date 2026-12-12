// The Icon Composer (Liquid Composer's editor): found on the home page and in the toolbar, it composes a Liquid Glass
// icon from artwork, exports every size to a folder, writes the icon into a Flutter app's iOS, Android and web folders
// and a Swift app's asset catalog, keeps each project's document, and shows the icon on the canvas's home screens.
// The home-screen part runs the app on the canvas, so it is skipped when Flutter is not installed.
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import sharp from 'sharp';
import { _electron, expect, test, type ElectronApplication, type Page } from '@playwright/test';

const flutter = spawnSync('where', ['flutter']).status === 0 || [join(process.env.LOCALAPPDATA ?? '', 'flutter'), join(homedir(), 'develop', 'flutter'), join(homedir(), 'flutter'), 'C:\\src\\flutter', 'C:\\flutter'].some((d) => existsSync(join(d, 'bin', 'flutter.bat')));

let app: ElectronApplication | undefined;
let page: Page;
let dir = '';
const problems: string[] = [];
type Platform = 'ios' | 'android';

const put = (root: string, rel: string, text: string) => { mkdirSync(dirname(join(root, rel)), { recursive: true }); writeFileSync(join(root, rel), text); };
const size = async (file: string) => { const m = await sharp(file).metadata(); return { width: m.width, height: m.height, channels: m.channels }; };

/** WinCode with settings of its own, which reopens no earlier window. */
async function launch() {
  app = await _electron.launch({ ...(process.env.WINCODE_EXE ? { executablePath: process.env.WINCODE_EXE, args: [] } : { args: ['.'] }), env: { ...process.env, WINCODE_USER_DATA: mkdtempSync(join(dir, 'data-')) } as Record<string, string> });
  page = await app.firstWindow();
  page.on('pageerror', (e) => problems.push(e.message));
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setBounds({ x: 0, y: 0, width: 1440, height: 900 }));
  await expect(page.getByRole('heading', { name: 'WinCode' })).toBeVisible();
}
/** Answers the next open dialogs with these paths, in turn. */
const answer = (...paths: string[]) => app!.evaluate(({ dialog }, list) => {
  const queue = [...list];
  dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [queue.shift()!] });
}, paths);
const open = async (root: string) => {
  await answer(root);
  await page.keyboard.press('Control+O');
  await page.getByRole('dialog', { name: 'Trust This Project?' }).getByRole('button', { name: 'Trust and Open' }).click();
};
/** Red and cyan pixels on a phone's screen, as the canvas draws it: the test icon's glass-shaded dot and the composer's default background. */
const iconPixels = (platform: Platform) => app!.evaluate(async ({ BrowserWindow, webContents }, p) => {
  const wc = webContents.getAllWebContents().find((w) => w.getURL().includes(`wincode_platform=${p}`));
  const view = wc && BrowserWindow.getAllWindows()[0].contentView.children.find((v) => (v as Electron.WebContentsView).webContents === wc);
  if (!wc || !view) return { red: 0, cyan: 0 };
  const { width, height } = view.getBounds();
  const px = (await wc.capturePage({ x: 0, y: 0, width, height })).toBitmap();
  let red = 0, cyan = 0;
  for (let i = 0; i < px.length; i += 4) {
    const [b, g, r] = [px[i], px[i + 1], px[i + 2]];
    if (r > 170 && g < 90 && b < 90) red++;
    if (r < 80 && g > 170 && b > 170) cyan++;
  }
  return { red, cyan };
}, platform);
const report = (platform: Platform) => app!.evaluate(({ webContents }, p) => webContents.getAllWebContents().find((w) => w.getURL().includes(`wincode_platform=${p}`))?.getTitle() ?? null, platform).catch(() => null);

/** A see-through logo: a red dot. */
const logo = async (file: string) => writeFileSync(file, await sharp({ create: { width: 400, height: 400, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
  .composite([{ input: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="400" height="400"><circle cx="200" cy="200" r="150" fill="#ff0000"/></svg>') }]).png().toBuffer());

test.describe.configure({ mode: 'serial' });
test.beforeAll(() => { dir = mkdtempSync(join(tmpdir(), 'wincode-icons-')); });
test.afterEach(async () => { await app?.close().catch(() => {}); app = undefined; });
test.afterAll(() => rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }));

/** Adds artwork to the composer, as the + button in Layers does. */
const addArt = (file: string) => page.locator('.lc input[type="file"][accept*="image/png"]').setInputFiles(file);
const composer = () => page.getByRole('region', { name: 'Icon Composer' });
/** A Flutter app's iOS and Android folders, with the icon set its template makes. */
function flutterApp(name: string) {
  const root = join(dir, name);
  cpSync('tests/fixtures/FlutterPreview', root, { recursive: true });
  put(root, 'ios/Runner.xcodeproj/project.pbxproj', 'ASSETCATALOG_COMPILER_APPICON_NAME = AppIcon;');
  put(root, 'ios/Runner/Assets.xcassets/Contents.json', '{ "info": { "version": 1, "author": "xcode" } }');
  put(root, 'ios/Runner/Assets.xcassets/AppIcon.appiconset/Contents.json', JSON.stringify({ images: [{ size: '1024x1024', idiom: 'ios-marketing', filename: 'Icon-App-1024x1024@1x.png', scale: '1x' }] }));
  put(root, 'android/app/src/main/AndroidManifest.xml', '<manifest xmlns:android="http://schemas.android.com/apk/res/android">\n    <application\n        android:label="flutter_preview"\n        android:icon="@mipmap/ic_launcher">\n    </application>\n</manifest>\n');
  mkdirSync(join(root, 'android/app/src/main/res/mipmap-hdpi'), { recursive: true });
  return root;
}

test('opens from the home page, composes an icon and exports every size to a folder', async () => {
  await logo(join(dir, 'logo.png'));
  await launch();
  // The home page shows the Icon Composer under its actions.
  const tile = page.getByRole('main').getByRole('button', { name: /Icon Composer/ });
  await expect(tile).toBeVisible();
  await expect(tile).toContainText('Ctrl+Alt+I');
  await page.screenshot({ path: 'out/shots/welcome.png' });
  await tile.click();
  await expect(composer()).toBeVisible();
  await expect(page.getByRole('heading', { name: 'WinCode' })).toBeHidden();
  // Without a project there is nothing to write into, so it exports to a folder.
  await expect(composer().getByRole('button', { name: 'Use as App Icon' })).toHaveCount(0);
  await composer().getByRole('button', { name: 'Export Icon Sets…' }).click();
  await expect(composer().getByRole('status')).toContainText('Add artwork first');

  await addArt(join(dir, 'logo.png'));
  await expect(composer().getByRole('button', { name: 'Remove logo' })).toBeAttached();
  await page.screenshot({ path: 'out/shots/icon-composer.png' });
  const out = join(dir, 'export');
  mkdirSync(out);
  await answer(out);
  await composer().getByRole('button', { name: 'Export Icon Sets…' }).click();
  await expect(composer().getByRole('status')).toContainText(/^Wrote \d+ icon files to /);
  expect(await size(join(out, 'ios/App Store.png'))).toEqual({ width: 1024, height: 1024, channels: 3 });
  expect(await size(join(out, 'android/Play Store.png'))).toMatchObject({ width: 512 });
  expect(existsSync(join(out, 'android/res/mipmap-xxxhdpi/ic_launcher_monochrome.png'))).toBe(true);
  // The App Store icon is square, unmasked and lit: its corners are the background, its middle the red artwork.
  const { data } = await sharp(join(out, 'ios/App Store.png')).raw().toBuffer({ resolveWithObject: true });
  const at = (x: number, y: number) => [...data.subarray((y * 1024 + x) * 3, (y * 1024 + x) * 3 + 3)];
  expect(at(2, 2).some((v) => v > 0)).toBe(true);
  const [r, g, b] = at(512, 512);
  expect(r).toBeGreaterThan(g + 60);
  expect(r).toBeGreaterThan(b + 60);

  // Closing returns to the home page; the document is kept for next time.
  await composer().getByRole('button', { name: 'Close the Icon Composer' }).click();
  await expect(page.getByRole('heading', { name: 'WinCode' })).toBeVisible();
  await page.keyboard.press('Control+Alt+I');
  await expect(composer().getByRole('button', { name: 'Remove logo' })).toBeAttached();
  expect(problems).toEqual([]);
});

test('writes the icon into a Flutter app and keeps the document with the project', async () => {
  const root = flutterApp('flutter_icons');
  await logo(join(dir, 'logo.png'));
  await launch();
  await open(root);
  await expect(page.getByRole('tab', { name: 'main.dart' })).toBeVisible();
  // The navigator's + makes a Dart file in lib, not a Swift one.
  await page.getByRole('button', { name: 'Add file' }).click();
  await expect.poll(() => existsSync(join(root, 'lib/new_file.dart'))).toBe(true);
  await page.keyboard.press('Escape');
  expect(existsSync(join(root, 'File.swift')) || existsSync(join(root, 'lib/File.swift'))).toBe(false);
  // From the toolbar.
  await page.getByRole('button', { name: 'Icon Composer' }).click();
  await expect(composer()).toBeVisible();
  await addArt(join(dir, 'logo.png'));
  await composer().getByRole('button', { name: 'Use as App Icon' }).click();
  const targets = composer().getByRole('dialog', { name: 'Use as App Icon' });
  await expect(targets).toContainText('ios/Runner/Assets.xcassets/AppIcon.appiconset');
  await expect(targets).toContainText('android/app/src/main/res');
  await expect(targets).toContainText('Web');
  // The icon set's Contents.json and the manifest are there already, and are changed.
  await expect(targets).toContainText('replaces 1');
  await page.screenshot({ path: 'out/shots/icon-composer-targets.png' });
  await targets.getByRole('button', { name: 'Write Icons' }).click();
  await expect(composer().getByRole('status')).toContainText(/^Wrote \d+ icon files/);

  const set = join(root, 'ios/Runner/Assets.xcassets/AppIcon.appiconset');
  expect(JSON.parse(readFileSync(join(set, 'Contents.json'), 'utf8')).images).toHaveLength(19);
  expect(await size(join(set, 'Icon-App-1024x1024@1x.png'))).toEqual({ width: 1024, height: 1024, channels: 3 });
  expect(await size(join(set, 'Icon-App-20x20@1x.png'))).toEqual({ width: 20, height: 20, channels: 3 });
  const res = join(root, 'android/app/src/main/res');
  expect(await size(join(res, 'mipmap-xxxhdpi/ic_launcher.png'))).toMatchObject({ width: 192 });
  expect(await size(join(res, 'mipmap-mdpi/ic_launcher_round.png'))).toMatchObject({ width: 48 });
  expect(await size(join(res, 'mipmap-xxhdpi/ic_launcher_foreground.png'))).toMatchObject({ width: 324 });
  expect(await size(join(res, 'mipmap-xxhdpi/ic_launcher_background.png'))).toMatchObject({ width: 324 });
  expect(existsSync(join(res, 'mipmap-xhdpi/ic_launcher_monochrome.png'))).toBe(true);
  expect(readFileSync(join(res, 'mipmap-anydpi-v26/ic_launcher.xml'), 'utf8')).toContain('@mipmap/ic_launcher_background');
  expect(readFileSync(join(root, 'android/app/src/main/AndroidManifest.xml'), 'utf8')).toContain('android:roundIcon="@mipmap/ic_launcher_round"');
  expect(await size(join(root, 'web/icons/Icon-192.png'))).toMatchObject({ width: 192 });
  // The foreground layer is the artwork alone: see-through at its corners.
  const corner = await sharp(join(res, 'mipmap-xxhdpi/ic_launcher_foreground.png')).extract({ left: 0, top: 0, width: 1, height: 1 }).raw().toBuffer();
  expect(corner[3]).toBe(0);

  // The document is kept with the project, and opens as it was left.

  await expect.poll(() => existsSync(join(root, '.wincode/icon/AppIcon.icon.zip')), { timeout: 10_000 }).toBe(true);
  await composer().getByRole('button', { name: 'Close the Icon Composer' }).click();
  await expect(composer()).toBeHidden();
  await expect(page.getByRole('tab', { name: 'main.dart' })).toBeVisible();
  await app!.close();
  app = undefined;
  await launch();
  await open(root);
  await page.keyboard.press('Control+Alt+I');
  await expect(composer().getByRole('button', { name: 'Remove logo' })).toBeAttached();
  expect(problems).toEqual([]);
});

test('writes the icon into a Swift app’s asset catalog, from the Product menu', async () => {
  const root = join(dir, 'Atlas');
  cpSync('tests/fixtures/Atlas', root, { recursive: true });
  await logo(join(dir, 'logo.png'));
  await launch();
  await open(root);
  await expect(page.getByRole('heading', { name: 'WinCode' })).toBeHidden();
  await page.getByRole('button', { name: 'Menu' }).click();
  await page.getByRole('menuitem', { name: 'Product', exact: true }).hover();
  await page.getByRole('menuitem', { name: 'App Icon…' }).click();
  await addArt(join(dir, 'logo.png'));
  await composer().getByRole('button', { name: 'Use as App Icon' }).click();
  const targets = composer().getByRole('dialog', { name: 'Use as App Icon' });
  await expect(targets).toContainText('Atlas/Assets.xcassets/AppIcon.appiconset');
  await targets.getByRole('button', { name: 'Write Icons' }).click();
  await expect(composer().getByRole('status')).toHaveText('Wrote 16 icon files.');
  const set = join(root, 'Atlas/Assets.xcassets/AppIcon.appiconset');
  const images = JSON.parse(readFileSync(join(set, 'Contents.json'), 'utf8')).images as { filename: string }[];
  for (const i of images) expect(existsSync(join(set, i.filename)), i.filename).toBe(true);
  expect(await size(join(set, 'Icon-App-83.5x83.5@2x.png'))).toEqual({ width: 167, height: 167, channels: 3 });
  // A Swift app has no Android folder.
  expect(existsSync(join(root, 'android'))).toBe(false);
  expect(problems).toEqual([]);
});

test('shows the new icon on the canvas’s phones at once', async () => {
  test.skip(!flutter, 'Flutter is not installed');
  test.setTimeout(600_000);
  const root = flutterApp('flutter_preview');
  await logo(join(dir, 'logo.png'));
  await launch();
  await open(root);
  await expect(page.getByRole('tab', { name: 'main.dart' })).toBeVisible();
  await page.keyboard.press('Control+R');
  await expect.poll(() => report('ios'), { timeout: 360_000 }).toContain('v1 iOS');
  const canvas = page.getByRole('complementary', { name: 'Canvas' });
  await canvas.getByRole('button', { name: 'Preview as iOS and Android side by side' }).click();
  await expect.poll(() => report('android'), { timeout: 240_000 }).toContain('v1 android');
  expect((await iconPixels('ios')).cyan).toBeLessThan(10);

  await page.keyboard.press('Control+Alt+I');
  // The phones are native views over the page: they hide while the composer covers them.
  const phonesShown = () => app!.evaluate(({ BrowserWindow, webContents }) => webContents.getAllWebContents().filter((w) => w.getURL().includes('wincode_platform=')).map((wc) => BrowserWindow.getAllWindows()[0].contentView.children.find((v) => (v as Electron.WebContentsView).webContents === wc)?.getVisible() ?? false));
  await expect.poll(phonesShown).toEqual([false, false]);
  await addArt(join(dir, 'logo.png'));
  await composer().getByRole('button', { name: 'Use as App Icon' }).click();
  await composer().getByRole('dialog', { name: 'Use as App Icon' }).getByRole('button', { name: 'Write Icons' }).click();
  await expect(composer().getByRole('status')).toContainText('the phones show the new icon');
  await composer().getByRole('button', { name: 'Close the Icon Composer' }).click();
  await expect.poll(phonesShown).toEqual([true, true]);
  // Both phones went to their home screens, which show the new icon's red artwork.
  for (const p of ['ios', 'android'] as const) {
    const png = await app!.evaluate(async ({ BrowserWindow, webContents }, platform) => {
      const wc = webContents.getAllWebContents().find((w) => w.getURL().includes(`wincode_platform=${platform}`))!;
      const view = BrowserWindow.getAllWindows()[0].contentView.children.find((v) => (v as Electron.WebContentsView).webContents === wc)!;
      const { width, height } = view.getBounds();
      return (await wc.capturePage({ x: 0, y: 0, width, height })).toPNG().toString('base64');
    }, p);
    writeFileSync(`out/shots/icon-home-${p}.png`, Buffer.from(png, 'base64'));
    await expect.poll(async () => { const n = await iconPixels(p); return n.cyan > 100 && n.red > 10; }, { timeout: 15_000 }).toBe(true);
  }
  expect(problems).toEqual([]);
});
