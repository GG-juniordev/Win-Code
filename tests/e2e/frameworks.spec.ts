// Opens a Flutter project in the built app and runs it on the canvas. Skipped when Flutter is not installed.
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { _electron, expect, test, type ElectronApplication, type Page } from '@playwright/test';
import { deviceSpec } from '../../src/shared/deviceSpecs';
import { keyboardLayout } from '../../src/shared/keyboardLayout';

const flutter = spawnSync('where', ['flutter']).status === 0 || [join(process.env.LOCALAPPDATA ?? '', 'flutter'), join(homedir(), 'develop', 'flutter'), join(homedir(), 'flutter'), 'C:\\src\\flutter', 'C:\\flutter'].some((d) => existsSync(join(d, 'bin', 'flutter.bat')));

let app: ElectronApplication;
let page: Page;
let dir = '';
let root = '';
const problems: string[] = [];
const open = (path: string) => app.evaluate(({ dialog }, p) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [p] }); }, path).then(() => page.keyboard.press('Control+O'));
type Platform = 'ios' | 'android';
/** The page title the fixture app reports, on the simulated phone of one platform. */
const title = (platform: Platform) => app.evaluate(({ webContents }, p) => webContents.getAllWebContents().find((w) => w.getURL().includes(`wincode_platform=${p}`))?.getTitle() ?? null, platform).catch(() => null);
/** Its safe areas and keyboard inset. */
const report = async (platform: Platform) => (await title(platform))?.split(' life=')[0] ?? null;
/** One value the fixture reports, such as `scroll` or `life`. */
const seen = async (platform: Platform, name: string) => new RegExp(`\\b${name}=(\\S*)`).exec((await title(platform)) ?? '')?.[1] ?? null;
const num = async (platform: Platform, name: string) => Number(await seen(platform, name));

type Step = { x: number; y: number; wait?: number };
/**
 * Moves the mouse over a phone screen as a person would, in the app's own points: the screen turns it into touch.
 * Each step waits `wait` ms first. With `alt`, the drag is Xcode's Option-drag pinch.
 */
const gesture = (platform: Platform, steps: Step[], o: { alt?: boolean } = {}) => app.evaluate(async ({ BrowserWindow, webContents }, { platform, steps, alt }) => {
  const wc = webContents.getAllWebContents().find((w) => w.getURL().includes(`wincode_platform=${platform}`))!;
  const view = BrowserWindow.getAllWindows()[0].contentView.children.find((v) => (v as Electron.WebContentsView).webContents === wc)!;
  const scale = view.getBounds().width / (await wc.executeJavaScript('innerWidth'));
  const at = (s: { x: number; y: number }) => ({ x: Math.round(s.x * scale), y: Math.round(s.y * scale) });
  const mods = (alt ? ['alt'] : []) as Electron.MouseInputEvent['modifiers'];
  const pause = (ms = 0) => new Promise((r) => setTimeout(r, ms));
  // A click on the screen gives it the keyboard focus, which input sent this way does not.
  wc.focus();
  wc.sendInputEvent({ type: 'mouseMove', ...at(steps[0]), modifiers: mods });
  await pause(16);
  wc.sendInputEvent({ type: 'mouseDown', button: 'left', clickCount: 1, ...at(steps[0]), modifiers: mods });
  for (const s of steps.slice(1)) {
    await pause(s.wait ?? 16);
    wc.sendInputEvent({ type: 'mouseMove', ...at(s), modifiers: [...(mods ?? []), 'leftbuttondown'] });
  }
  await pause(steps.at(-1)!.wait ?? 16);
  wc.sendInputEvent({ type: 'mouseUp', button: 'left', clickCount: 1, ...at(steps.at(-1)!), modifiers: mods });
}, { platform, steps, alt: o.alt ?? false });
const tap = (platform: Platform, x: number, y: number) => gesture(platform, [{ x, y }, { x, y, wait: 60 }]);
/** Presses a hardware button on the phone, as the buttons on its side do. */
const press = async (platform: Platform, action: string) => {
  const id = await page.locator(`.device.${platform} .device-screen`).getAttribute('data-viewport');
  return page.evaluate(([id, action]) => (window as any).wincode.invoke('viewport:hardware', id, action), [id, action]);
};
/** Taps a key of the on-screen keyboard, where the keyboard draws it. */
const key = async (platform: Platform, id: string, shift: 'off' | 'on' = 'off') => {
  const spec = deviceSpec(undefined, platform);
  const layout = keyboardLayout(spec, 'portrait', { mode: 'letters', shift, enter: '', email: false });
  const k = layout.keys.find((k) => k.id === id)!;
  await tap(platform, k.x + k.width / 2, spec.height - layout.height + k.y + k.height / 2);
};
const main = () => join(root, 'lib', 'main.dart');
/** Runs script in a phone's page, as the app would. */
const inPage = <T,>(platform: Platform, script: string) => app.evaluate(({ webContents }, [p, js]) => webContents.getAllWebContents().find((w) => w.getURL().includes(`wincode_platform=${p}`))?.executeJavaScript(js) ?? null, [platform, script] as const).catch(() => null) as Promise<T | null>;
const dark = (platform: Platform) => inPage<boolean>(platform, "matchMedia('(prefers-color-scheme: dark)').matches");
/** Chooses an item in the canvas's Device menu, through its submenus. */
const deviceMenu = async (...path: string[]) => {
  await page.getByRole('complementary', { name: 'Canvas' }).getByRole('button', { name: 'Device', exact: true }).click();
  for (const name of path.slice(0, -1)) await page.getByRole('menuitem', { name, exact: true }).last().hover();
  await page.getByRole('menuitem', { name: path.at(-1), exact: true }).last().click();
};
/** Errors Flutter reported on the phones' consoles, such as a layout that failed. */
const flutterErrors = () => app.evaluate(() => ((globalThis as any).flutterErrors as string[]).slice());
/** How dark the darkest pixel of the status bar is, 0 to 255, as the canvas draws it: its text and icons. */
const statusInk = (platform: Platform) => app.evaluate(async ({ BrowserWindow, webContents }, p) => {
  const wc = webContents.getAllWebContents().find((w) => w.getURL().includes(`wincode_platform=${p}`))!;
  const view = BrowserWindow.getAllWindows()[0].contentView.children.find((v) => (v as Electron.WebContentsView).webContents === wc)!;
  const { width, height } = view.getBounds();
  const shot = await wc.capturePage({ x: 0, y: 0, width, height: Math.round(height * 0.05) });
  const { width: w, height: h } = shot.getSize();
  const px = shot.toBitmap();
  let darkest = 255;
  // Away from the corners, where the screen is rounded, and from the Dynamic Island or camera in the middle.
  for (let y = 0; y < h; y++) for (const x0 of [0.08, 0.62]) for (let x = Math.round(w * x0); x < Math.round(w * (x0 + 0.3)); x++) {
    const i = (y * w + x) * 4;
    darkest = Math.min(darkest, Math.round(0.299 * px[i + 2] + 0.587 * px[i + 1] + 0.114 * px[i]));
  }
  return darkest;
}, platform);

test.describe.configure({ mode: 'serial' });
test.skip(!flutter, 'Flutter is not installed');

test.beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'wincode-frameworks-'));
  root = join(dir, 'flutter_preview');
  cpSync('tests/fixtures/FlutterPreview', root, { recursive: true });
  app = await _electron.launch({ ...(process.env.WINCODE_EXE ? { executablePath: process.env.WINCODE_EXE, args: [] } : { args: ['.'] }), env: { ...process.env, WINCODE_USER_DATA: join(dir, 'data') } as Record<string, string> });
  page = await app.firstWindow();
  page.on('pageerror', (e) => problems.push(e.message));
  await app.evaluate(({ app: electron }) => {
    const errors: string[] = ((globalThis as any).flutterErrors = []);
    electron.on('web-contents-created', (_, wc) => wc.on('console-message', (e) => { if (/EXCEPTION CAUGHT|Another exception was thrown/.test(e.message)) errors.push(e.message.slice(0, 400)); }));
  });
  page.on('dialog', (d) => void d.dismiss().catch(() => {}));
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setBounds({ x: 0, y: 0, width: 1440, height: 900 }));
  await expect(page.getByRole('heading', { name: 'WinCode' })).toBeVisible();
});
test.afterAll(async () => { await page?.keyboard.press('Control+Alt+S').catch(() => {}); await app?.close(); if (process.env.WINCODE_KEEP_SHOTS) cpSync(join(dir, 'desktop'), process.env.WINCODE_KEEP_SHOTS, { recursive: true }); rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); });

test('runs a Flutter app on the canvas as iOS and Android', async () => {
  test.setTimeout(420_000);
  await open(root);
  await page.getByRole('dialog', { name: 'Trust This Project?' }).getByRole('button', { name: 'Trust and Open' }).click();
  const canvas = page.getByRole('complementary', { name: 'Canvas' });
  await expect(canvas.getByText('No Preview')).toBeVisible();
  await expect(page.getByRole('tab', { name: 'main.dart' })).toBeVisible();
  await page.keyboard.press('Control+R');
  await expect.poll(() => report('ios'), { timeout: 360_000 }).toBe('v1 iOS top=62 bottom=34 | kb=0');
  await expect(canvas.getByText('Running', { exact: true })).toBeVisible();
  await expect(page.getByRole('status', { name: 'Activity' })).toContainText('Running flutter_preview on Preview');

  // Showing both platforms gives Android a Flutter server of its own.
  await canvas.getByRole('button', { name: 'Preview as iOS and Android side by side' }).click();
  await expect.poll(() => report('android'), { timeout: 240_000 }).toBe('v1 android top=52 bottom=24 | kb=0');
  await expect.poll(() => report('ios'), { timeout: 60_000 }).toBe('v1 iOS top=62 bottom=34 | kb=0');
  await expect(canvas.getByText('Running', { exact: true })).toBeVisible();
  // The apps are light at the top, so both status bars are drawn in black.
  await expect.poll(() => statusInk('ios'), { timeout: 5_000 }).toBeLessThan(80);
  await expect.poll(() => statusInk('android'), { timeout: 5_000 }).toBeLessThan(80);
  await page.screenshot({ path: 'out/shots/flutter-canvas.png' });
});

test('hot reloads saved changes into both previews', async () => {
  writeFileSync(main(), readFileSync(main(), 'utf8').replace("'v1 ", "'v2 "));
  await expect.poll(() => report('ios'), { timeout: 15_000 }).toBe('v2 iOS top=62 bottom=34 | kb=0');
  await expect.poll(() => report('android'), { timeout: 5_000 }).toBe('v2 android top=52 bottom=24 | kb=0');
  await expect(page.getByRole('status', { name: 'Activity' })).toContainText(/reloaded in \d+ ms/);
});

test('scrolls with momentum when flung', async () => {
  const before = await num('ios', 'scroll');
  // A quick upward flick over the list, released while still moving.
  await gesture('ios', [{ x: 200, y: 760 }, ...[700, 640, 580, 520].map((y) => ({ x: 200, y, wait: 12 }))]);
  const released = await num('ios', 'scroll');
  await expect.poll(() => num('ios', 'scroll'), { timeout: 3_000 }).toBeGreaterThan(released + 150);
  expect(released).toBeGreaterThan(before);
  // Back to the top for the tests that follow.
  for (let i = 0; i < 10 && (await num('ios', 'scroll')) > 0; i++) {
    await gesture('ios', [{ x: 200, y: 450 }, ...[520, 600, 680, 760].map((y) => ({ x: 200, y, wait: 12 }))]);
    await page.waitForTimeout(1_200);
  }
  await expect.poll(() => num('ios', 'scroll'), { timeout: 5_000 }).toBe(0);
});

test('pinches with an Alt-drag, as with Option in Xcode', async () => {
  // The grey box, 200 points tall, sits under the text field.
  await gesture('ios', [{ x: 160, y: 278 }, ...[180, 200, 220, 240].map((x) => ({ x, y: 278, wait: 30 }))], { alt: true });
  await expect.poll(() => num('ios', 'scale'), { timeout: 5_000 }).toBeGreaterThan(2.5);
  // The pinch moved no list rows, and left no finger on the screen.
  expect(await num('ios', 'scroll')).toBe(0);
});

test('types with the on-screen keyboard, which the app makes room for', async () => {
  await tap('ios', 201, 142);
  // The keyboard slides up, and the app sees it as MediaQuery.viewInsets.bottom.
  await expect.poll(() => report('ios'), { timeout: 5_000 }).toBe('v2 iOS top=62 bottom=34 | kb=336');
  // CupertinoTextField does not capitalise by default, and the keyboard follows the field, as on an iPhone.
  await key('ios', 'char:h');
  await key('ios', 'char:i');
  await expect.poll(() => seen('ios', 'text'), { timeout: 5_000 }).toBe('hi');
  await key('ios', 'backspace');
  await expect.poll(() => seen('ios', 'text'), { timeout: 5_000 }).toBe('h');
  // Ctrl+K, as in Simulator: the keyboard goes away, and the app gets its space back.
  await press('ios', 'keyboard');
  await expect.poll(() => report('ios'), { timeout: 5_000 }).toBe('v2 iOS top=62 bottom=34 | kb=0');
  await press('ios', 'keyboard');
  // The keyboard's slide never gave the app a negative inset, which broke its layout and left old rows on screen.
  expect(await flutterErrors()).toEqual([]);
});

test('swipes back from the left edge on iOS', async () => {
  await tap('ios', 375, 84);
  await expect.poll(() => seen('ios', 'depth'), { timeout: 5_000 }).toBe('2');
  // As on iOS, the back swipe waits for the page to finish sliding in.
  await page.waitForTimeout(800);
  await gesture('ios', [{ x: 4, y: 450 }, ...Array.from({ length: 12 }, (_, i) => ({ x: 20 + i * 25, y: 450, wait: 20 }))]);
  await expect.poll(() => seen('ios', 'depth'), { timeout: 5_000 }).toBe('1');
});

test('Android has its own system bars, keyboard and back gesture', async () => {
  const shot = await page.locator('.device.android').screenshot();
  expect(shot.length).toBeGreaterThan(0);
  await tap('android', 206, 142);
  await expect.poll(() => report('android'), { timeout: 5_000 }).toBe('v2 android top=52 bottom=24 | kb=320');
  // Back closes the keyboard first.
  await gesture('android', [{ x: 2, y: 400 }, ...Array.from({ length: 8 }, (_, i) => ({ x: 15 + i * 15, y: 400, wait: 20 }))]);
  await expect.poll(() => report('android'), { timeout: 5_000 }).toBe('v2 android top=52 bottom=24 | kb=0');
  await tap('android', 380, 78);
  await expect.poll(() => seen('android', 'depth'), { timeout: 5_000 }).toBe('2');
  await page.waitForTimeout(800);
  // Then it goes back in the app.
  await gesture('android', [{ x: 410, y: 400 }, ...Array.from({ length: 8 }, (_, i) => ({ x: 395 - i * 15, y: 400, wait: 20 }))]);
  await expect.poll(() => seen('android', 'depth'), { timeout: 5_000 }).toBe('1');
});

test('sleeps, goes home and comes back, as the app sees it', async () => {
  await press('ios', 'power');
  await expect.poll(() => seen('ios', 'life'), { timeout: 5_000 }).not.toBe('resumed');
  await press('ios', 'power');
  await expect.poll(() => seen('ios', 'life'), { timeout: 5_000 }).toBe('resumed');
  await press('ios', 'home');
  await expect.poll(() => seen('ios', 'life'), { timeout: 5_000 }).not.toBe('resumed');
  // The app's icon is the first on the home screen.
  await tap('ios', 59, 111);
  await expect.poll(() => seen('ios', 'life'), { timeout: 5_000 }).toBe('resumed');
});

test('saves screenshots at the phone\'s full resolution', async () => {
  const desktop = join(dir, 'desktop');
  await app.evaluate(({ app }, d) => { process.getBuiltinModule('node:fs').mkdirSync(d, { recursive: true }); app.setPath('desktop', d); }, desktop);
  const file = await press('ios', 'screenshot') as string;
  expect(readdirSync(desktop)).toHaveLength(1);
  console.log(`screenshots in ${desktop}`);
  const png = readFileSync(file);
  expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([1206, 2622]);
  await expect(page.getByText(/Saved “Simulator Screenshot - iPhone 16 Pro/)).toBeVisible();
});

test('turns sideways, with landscape safe areas and a landscape screenshot', async () => {
  await press('ios', 'rotateRight');
  await expect.poll(() => report('ios'), { timeout: 10_000 }).toBe('v2 iOS top=0 bottom=21 | kb=0');
  await expect(page.locator('.device.ios')).toHaveAttribute('style', /width: (\d+)/);
  const box = await page.locator('.device.ios').boundingBox();
  expect(box!.width).toBeGreaterThan(box!.height);
  const png = readFileSync(await press('ios', 'screenshot') as string);
  expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([2622, 1206]);
  await press('ios', 'rotateLeft');
  await expect.poll(() => report('ios'), { timeout: 10_000 }).toBe('v2 iOS top=62 bottom=34 | kb=0');
});

test('shows a picture of the phone while an IDE menu covers it', async () => {
  const canvas = page.getByRole('complementary', { name: 'Canvas' });
  await canvas.getByRole('button', { name: 'Device', exact: true }).click();
  await expect(page.locator('.device.ios .device-screen img')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('.device.ios .device-screen img')).toHaveCount(0);
  await page.screenshot({ path: 'out/shots/flutter-devices.png' });
});

test('lists compile errors in the Issue navigator and keeps the app running', async () => {
  writeFileSync(main(), readFileSync(main(), 'utf8').replace('runApp(const PreviewApp());', 'runApp(const PreviewApp())'));
  await page.getByRole('tab', { name: 'Issues navigator' }).click();
  const issue = page.getByRole('button', { name: "Expected ';' after this.", exact: true });
  await expect(issue).toBeVisible({ timeout: 60_000 });
  // It also shows in the editor, at the line.
  await expect(page.getByRole('button', { name: "error: Expected ';' after this." })).toBeVisible();
  writeFileSync(main(), readFileSync(main(), 'utf8').replace('runApp(const PreviewApp())', 'runApp(const PreviewApp());').replace("'v2 ", "'v3 "));
  await expect.poll(() => report('ios'), { timeout: 15_000 }).toBe('v3 iOS top=62 bottom=34 | kb=0');
  await expect.poll(() => report('android'), { timeout: 5_000 }).toBe('v3 android top=52 bottom=24 | kb=0');
  await expect(issue).toBeHidden();
});

test('shares settings between the phones, or lets each have its own', async () => {
  // Shared, the appearance changes on both phones.
  await deviceMenu('Appearance', 'Dark');
  await expect.poll(() => dark('ios'), { timeout: 5_000 }).toBe(true);
  await expect.poll(() => dark('android'), { timeout: 5_000 }).toBe(true);
  // Unlinked, each phone has its own.
  const canvas = page.getByRole('complementary', { name: 'Canvas' });
  await canvas.getByRole('button', { name: 'Unlink Settings' }).click();
  await deviceMenu('Appearance', 'iOS', 'Light');
  await expect.poll(() => dark('ios'), { timeout: 5_000 }).toBe(false);
  await page.waitForTimeout(500);
  expect(await dark('android')).toBe(true);
  // Linked again, the Android phone takes the iPhone's.
  await canvas.getByRole('button', { name: 'Link Settings' }).click();
  await expect.poll(() => dark('android'), { timeout: 5_000 }).toBe(false);

  // The network, as the Network Link Conditioner sets it.
  await deviceMenu('Network', 'Offline');
  await expect.poll(() => inPage('ios', 'navigator.onLine'), { timeout: 5_000 }).toBe(false);
  await expect.poll(() => inPage('android', 'navigator.onLine'), { timeout: 5_000 }).toBe(false);
  await deviceMenu('Network', 'Wi-Fi');
  await expect.poll(() => inPage('ios', 'navigator.onLine'), { timeout: 5_000 }).toBe(true);

  // A new language restarts the app, as on a phone, which then reads it.
  await deviceMenu('Language', 'French');
  await expect.poll(() => inPage('ios', 'navigator.language'), { timeout: 15_000 }).toBe('fr-FR');
  await expect.poll(() => inPage('android', 'navigator.language'), { timeout: 15_000 }).toBe('fr-FR');
  await expect.poll(() => inPage('ios', 'new Intl.NumberFormat().format(1234.5)'), { timeout: 5_000 }).toMatch(/^1\s234,5$/);
  await expect.poll(() => report('ios'), { timeout: 60_000 }).toBe('v3 iOS top=62 bottom=34 | kb=0');
  // It started again: what was typed earlier is gone.
  expect(await seen('ios', 'text')).toBe('');
  await deviceMenu('Language', 'English (US)');
  await expect.poll(() => inPage('ios', 'navigator.language'), { timeout: 15_000 }).toBe('en-US');
  await expect.poll(() => report('ios'), { timeout: 60_000 }).toBe('v3 iOS top=62 bottom=34 | kb=0');
  await expect.poll(() => report('android'), { timeout: 60_000 }).toBe('v3 android top=52 bottom=24 | kb=0');
});

test('chooses phones from one list in the toolbar and on the canvas', async () => {
  const destination = page.getByRole('button', { name: 'Destination' });
  await expect(destination).toContainText('iPhone 16 Pro + Pixel 9');
  await destination.click();
  await expect(page.getByText('iOS Simulators')).toBeVisible();
  await expect(page.getByText('Android Emulators')).toBeVisible();
  await page.getByRole('menuitem', { name: 'Galaxy S25' }).click();
  await expect(page.locator('.device.android')).toHaveAttribute('data-device', 'galaxys25');
  await expect(destination).toContainText('iPhone 16 Pro + Galaxy S25');
  // The canvas's menu shows the same choice, and a choice there shows in the toolbar.
  await page.getByRole('complementary', { name: 'Canvas' }).getByRole('button', { name: 'Device', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Android Device', exact: true }).hover();
  await expect(page.getByRole('menuitem', { name: 'Galaxy S25' })).toContainText('✓');
  await page.getByRole('menuitem', { name: 'Pixel 9' }).click();
  await expect(page.locator('.device.android')).toHaveAttribute('data-device', 'pixel9');
  await expect(destination).toContainText('iPhone 16 Pro + Pixel 9');
  await expect.poll(() => report('android'), { timeout: 10_000 }).toBe('v3 android top=52 bottom=24 | kb=0');
});

test('stops the app', async () => {
  await page.keyboard.press('Control+.');
  const canvas = page.getByRole('complementary', { name: 'Canvas' });
  await expect(canvas.getByText('No Preview')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole('status', { name: 'Activity' })).toContainText('Finished running flutter_preview');
  expect(problems).toEqual([]);
});
