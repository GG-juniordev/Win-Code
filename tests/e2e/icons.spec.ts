// The app icon editor: an image on a background, previewed in each launcher's shape, written into a Flutter app's iOS,
// Android and web folders and a Swift app's asset catalog, and shown at once on the canvas's simulated home screens.
// The Flutter part runs the app on the canvas, so it is skipped when Flutter is not installed.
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
/** Pure red and pure green pixels on a phone's screen, as the canvas draws it: the test icon's dot and background. */
const iconPixels = (platform: Platform) => app!.evaluate(async ({ BrowserWindow, webContents }, p) => {
  const wc = webContents.getAllWebContents().find((w) => w.getURL().includes(`wincode_platform=${p}`));
  const view = wc && BrowserWindow.getAllWindows()[0].contentView.children.find((v) => (v as Electron.WebContentsView).webContents === wc);
  if (!wc || !view) return { red: 0, green: 0 };
  const { width, height } = view.getBounds();
  const px = (await wc.capturePage({ x: 0, y: 0, width, height })).toBitmap();
  let red = 0, green = 0;
  for (let i = 0; i < px.length; i += 4) {
    const [b, g, r] = [px[i], px[i + 1], px[i + 2]];
    if (r > 220 && g < 50 && b < 50) red++;
    if (g > 220 && r < 50 && b < 50) green++;
  }
  return { red, green };
}, platform);
const report = (platform: Platform) => app!.evaluate(({ webContents }, p) => webContents.getAllWebContents().find((w) => w.getURL().includes(`wincode_platform=${p}`))?.getTitle() ?? null, platform).catch(() => null);

/** A see-through logo: a red dot. */
const logo = async (file: string) => writeFileSync(file, await sharp({ create: { width: 400, height: 400, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
  .composite([{ input: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="400" height="400"><circle cx="200" cy="200" r="150" fill="#ff0000"/></svg>') }]).png().toBuffer());

test.describe.configure({ mode: 'serial' });
test.beforeAll(() => { dir = mkdtempSync(join(tmpdir(), 'wincode-icons-')); });
test.afterEach(async () => { await app?.close().catch(() => {}); app = undefined; });
test.afterAll(() => rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }));

test('makes an icon, writes it into a Flutter app, and shows it on the phones at once', async () => {
  test.skip(!flutter, 'Flutter is not installed');
  test.setTimeout(600_000);
  const root = join(dir, 'flutter_preview');
  cpSync('tests/fixtures/FlutterPreview', root, { recursive: true });
  // The iOS and Android folders a Flutter app has, with the icon sets its template makes.
  put(root, 'ios/Runner.xcodeproj/project.pbxproj', 'ASSETCATALOG_COMPILER_APPICON_NAME = AppIcon;');
  put(root, 'ios/Runner/Assets.xcassets/Contents.json', '{ "info": { "version": 1, "author": "xcode" } }');
  put(root, 'ios/Runner/Assets.xcassets/AppIcon.appiconset/Contents.json', JSON.stringify({ images: [{ size: '1024x1024', idiom: 'ios-marketing', filename: 'Icon-App-1024x1024@1x.png', scale: '1x' }] }));
  put(root, 'android/app/src/main/AndroidManifest.xml', '<manifest xmlns:android="http://schemas.android.com/apk/res/android">\n    <application\n        android:label="flutter_preview"\n        android:icon="@mipmap/ic_launcher">\n    </application>\n</manifest>\n');
  mkdirSync(join(root, 'android/app/src/main/res/mipmap-hdpi'), { recursive: true });
  await logo(join(dir, 'logo.png'));

  await launch();
  await open(root);
  await expect(page.getByRole('tab', { name: 'main.dart' })).toBeVisible();
  await page.keyboard.press('Control+R');
  await expect.poll(() => report('ios'), { timeout: 360_000 }).toContain('v1 iOS');
  const canvas = page.getByRole('complementary', { name: 'Canvas' });
  await canvas.getByRole('button', { name: 'Preview as iOS and Android side by side' }).click();
  await expect.poll(() => report('android'), { timeout: 240_000 }).toContain('v1 android');
  expect(await iconPixels('ios')).toMatchObject({ green: 0 });

  // From the toolbar.
  await page.getByRole('button', { name: 'App Icon' }).click();
  const editor = page.getByRole('dialog', { name: 'App Icon' });
  await expect(editor.getByRole('img', { name: 'iOS icon', exact: true })).toBeVisible();
  for (const name of ['Android Circle icon', 'Android Rounded Square icon', 'Android Squircle icon']) await expect(editor.getByRole('img', { name })).toBeVisible();
  const targets = editor.getByRole('region', { name: 'Write To' });
  await expect(targets).toContainText('ios/Runner/Assets.xcassets/AppIcon.appiconset');
  await expect(targets).toContainText('android/app/src/main/res');
  await expect(targets).toContainText('Web');
  await expect(editor.getByRole('button', { name: 'Generate Icons' })).toBeDisabled();

  // An SVG dropped on the editor is used, and drawn in every shape.
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="32"><rect width="64" height="32" fill="#0000ff"/></svg>';
  await editor.locator('.icon-maker').evaluate((el, text) => {
    const dt = new DataTransfer();
    dt.items.add(new File([text], 'banner.svg', { type: 'image/svg+xml' }));
    el.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }));
  }, svg);
  await expect(editor.getByRole('region', { name: 'Image' })).toContainText('banner.svg');
  await expect(editor.getByRole('region', { name: 'Image' })).toContainText('SVG · 64 × 32');
  await expect(editor.locator('[data-shape="squircle"] image')).toHaveCount(1);

  // A PNG chosen from a file.
  await answer(join(dir, 'logo.png'));
  await editor.getByRole('button', { name: /banner\.svg/ }).click();
  await expect(editor.getByRole('region', { name: 'Image' })).toContainText('PNG · 400 × 400');
  // A new image starts as large as the safe zone allows.
  await expect(editor.getByRole('region', { name: 'Size and Position' })).toContainText('65%');
  await editor.getByRole('button', { name: 'Solid Background' }).click();
  await editor.getByRole('textbox', { name: 'Color Hex' }).fill('#00ff00');
  await editor.getByRole('textbox', { name: 'Color Hex' }).press('Enter');
  await expect(editor.getByRole('img', { name: 'iOS icon', exact: true }).locator('rect')).toHaveAttribute('fill', '#00ff00');
  await editor.getByRole('slider', { name: 'Scale' }).fill('0.6');
  await expect(editor.getByRole('region', { name: 'Size and Position' })).toContainText('60%');
  await expect(editor.locator('.safe-zone')).toHaveCount(4);
  await editor.getByText('Show Safe Zone').click();
  await expect(editor.locator('.safe-zone')).toHaveCount(0);
  // The icon set's Contents.json and the manifest are there already, and are changed.
  await expect(targets).toContainText('replaces 1');
  await page.screenshot({ path: 'out/shots/icon-maker.png' });

  await editor.getByRole('button', { name: 'Generate Icons' }).click();
  await expect(editor).toBeHidden();
  await expect(page.getByText(/^Wrote \d+ icon files; the phones show the new icon\.$/)).toBeVisible();

  const set = join(root, 'ios/Runner/Assets.xcassets/AppIcon.appiconset');
  expect(JSON.parse(readFileSync(join(set, 'Contents.json'), 'utf8')).images).toHaveLength(19);
  expect(await size(join(set, 'Icon-App-1024x1024@1x.png'))).toEqual({ width: 1024, height: 1024, channels: 3 });
  expect(await size(join(set, 'Icon-App-20x20@1x.png'))).toEqual({ width: 20, height: 20, channels: 3 });
  const res = join(root, 'android/app/src/main/res');
  expect(await size(join(res, 'mipmap-xxxhdpi/ic_launcher.png'))).toMatchObject({ width: 192 });
  expect(await size(join(res, 'mipmap-mdpi/ic_launcher_round.png'))).toMatchObject({ width: 48 });
  expect(await size(join(res, 'mipmap-xxhdpi/ic_launcher_foreground.png'))).toMatchObject({ width: 324 });
  expect(existsSync(join(res, 'mipmap-xhdpi/ic_launcher_monochrome.png'))).toBe(true);
  expect(readFileSync(join(res, 'mipmap-anydpi-v26/ic_launcher.xml'), 'utf8')).toContain('@color/ic_launcher_background');
  expect(readFileSync(join(res, 'values/ic_launcher_background.xml'), 'utf8')).toContain('#00FF00');
  expect(readFileSync(join(root, 'android/app/src/main/AndroidManifest.xml'), 'utf8')).toContain('android:roundIcon="@mipmap/ic_launcher_round"');
  expect(await size(join(root, 'web/icons/Icon-192.png'))).toMatchObject({ width: 192 });

  // Both phones went to their home screens, which show the new icon: a red dot on green.
  for (const p of ['ios', 'android'] as const) {
    await expect.poll(() => iconPixels(p), { timeout: 15_000 }).toMatchObject({ red: expect.any(Number), green: expect.any(Number) });
    await expect.poll(async () => { const n = await iconPixels(p); return n.red > 30 && n.green > 30; }, { timeout: 15_000 }).toBe(true);
  }
  // As the phones draw them, which a page screenshot cannot show.
  for (const p of ['ios', 'android'] as const) {
    const png = await app!.evaluate(async ({ BrowserWindow, webContents }, platform) => {
      const wc = webContents.getAllWebContents().find((w) => w.getURL().includes(`wincode_platform=${platform}`))!;
      const view = BrowserWindow.getAllWindows()[0].contentView.children.find((v) => (v as Electron.WebContentsView).webContents === wc)!;
      const { width, height } = view.getBounds();
      return (await wc.capturePage({ x: 0, y: 0, width, height })).toPNG().toString('base64');
    }, p);
    writeFileSync(`out/shots/icon-home-${p}.png`, Buffer.from(png, 'base64'));
  }

  // The editor opens as it was left.
  await page.getByRole('button', { name: 'App Icon' }).click();
  await expect(editor.getByRole('region', { name: 'Image' })).toContainText('logo.png');
  await expect(editor.getByRole('img', { name: 'iOS icon', exact: true }).locator('rect')).toHaveAttribute('fill', '#00ff00');
  await expect(targets).toContainText('replaces');
  await editor.getByRole('button', { name: 'Cancel' }).click();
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
  const editor = page.getByRole('dialog', { name: 'App Icon' });
  const targets = editor.getByRole('region', { name: 'Write To' });
  await expect(targets).toContainText('Atlas/Assets.xcassets/AppIcon.appiconset');
  await answer(join(dir, 'logo.png'));
  await editor.getByRole('button', { name: /Choose Image/ }).click();
  await editor.getByRole('button', { name: 'Radial Background' }).click();
  await editor.getByRole('button', { name: 'Generate Icons' }).click();
  await expect(page.getByText(/^Wrote 16 icon files\.$/)).toBeVisible();
  const set = join(root, 'Atlas/Assets.xcassets/AppIcon.appiconset');
  const images = JSON.parse(readFileSync(join(set, 'Contents.json'), 'utf8')).images as { filename: string }[];
  for (const i of images) expect(existsSync(join(set, i.filename)), i.filename).toBe(true);
  expect(await size(join(set, 'Icon-App-83.5x83.5@2x.png'))).toEqual({ width: 167, height: 167, channels: 3 });
  // A Swift app has no simulated home screen on its canvas, and no Android folder.
  expect(existsSync(join(root, 'android'))).toBe(false);
  expect(problems).toEqual([]);
});
