// Opens a Flutter project in the built app and runs it on the canvas. Skipped when Flutter is not installed.
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { _electron, expect, test, type ElectronApplication, type Page } from '@playwright/test';

const flutter = spawnSync('where', ['flutter']).status === 0 || [join(process.env.LOCALAPPDATA ?? '', 'flutter'), join(homedir(), 'develop', 'flutter'), join(homedir(), 'flutter'), 'C:\\src\\flutter', 'C:\\flutter'].some((d) => existsSync(join(d, 'bin', 'flutter.bat')));

let app: ElectronApplication;
let page: Page;
let dir = '';
let root = '';
const problems: string[] = [];
const open = (path: string) => app.evaluate(({ dialog }, p) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [p] }); }, path).then(() => page.keyboard.press('Control+O'));
/** The page title the fixture app reports, for the preview imitating one platform. */
const report = (platform: 'ios' | 'android') => page.frames().find((f) => f.url().includes(`wincode_platform=${platform}`))?.title().catch(() => null) ?? null;
const main = () => join(root, 'lib', 'main.dart');

test.describe.configure({ mode: 'serial' });
test.skip(!flutter, 'Flutter is not installed');

test.beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'wincode-frameworks-'));
  root = join(dir, 'flutter_preview');
  cpSync('tests/fixtures/FlutterPreview', root, { recursive: true });
  app = await _electron.launch({ ...(process.env.WINCODE_EXE ? { executablePath: process.env.WINCODE_EXE, args: [] } : { args: ['.'] }), env: { ...process.env, WINCODE_USER_DATA: join(dir, 'data') } as Record<string, string> });
  page = await app.firstWindow();
  page.on('pageerror', (e) => problems.push(e.message));
  page.on('dialog', (d) => void d.dismiss().catch(() => {}));
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setBounds({ x: 0, y: 0, width: 1440, height: 900 }));
  await expect(page.getByRole('heading', { name: 'WinCode' })).toBeVisible();
});
test.afterAll(async () => { await page?.keyboard.press('Control+Alt+S').catch(() => {}); await app?.close(); rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); });

test('runs a Flutter app on the canvas as iOS and Android', async () => {
  test.setTimeout(420_000);
  await open(root);
  await page.getByRole('dialog', { name: 'Trust This Project?' }).getByRole('button', { name: 'Trust and Open' }).click();
  const canvas = page.getByRole('complementary', { name: 'Canvas' });
  await expect(canvas.getByText('No Preview')).toBeVisible();
  await expect(page.getByRole('tab', { name: 'main.dart' })).toBeVisible();
  await page.keyboard.press('Control+R');
  await expect.poll(() => report('ios'), { timeout: 360_000 }).toBe('v1 iOS top=62 bottom=34');
  await expect(canvas.getByText('Running', { exact: true })).toBeVisible();
  await expect(page.getByRole('status', { name: 'Activity' })).toContainText('Running flutter_preview on Preview');

  // Showing both platforms gives Android a Flutter server of its own.
  await canvas.getByRole('button', { name: 'Preview as iOS and Android side by side' }).click();
  await expect.poll(() => report('android'), { timeout: 240_000 }).toBe('v1 android top=52 bottom=24');
  await expect.poll(() => report('ios'), { timeout: 60_000 }).toBe('v1 iOS top=62 bottom=34');
  await expect(canvas.getByText('Running', { exact: true })).toBeVisible();
  await page.screenshot({ path: 'out/shots/flutter-canvas.png' });
});

test('hot reloads saved changes into both previews', async () => {
  writeFileSync(main(), readFileSync(main(), 'utf8').replace("'v1 ", "'v2 "));
  await expect.poll(() => report('ios'), { timeout: 15_000 }).toBe('v2 iOS top=62 bottom=34');
  await expect.poll(() => report('android'), { timeout: 5_000 }).toBe('v2 android top=52 bottom=24');
  await expect(page.getByRole('status', { name: 'Activity' })).toContainText(/reloaded in \d+ ms/);
});

test('lists compile errors in the Issue navigator and keeps the app running', async () => {
  writeFileSync(main(), readFileSync(main(), 'utf8').replace('runApp(const PreviewApp());', 'runApp(const PreviewApp())'));
  await page.getByRole('tab', { name: 'Issues navigator' }).click();
  const issue = page.getByRole('button', { name: "Expected ';' after this.", exact: true });
  await expect(issue).toBeVisible({ timeout: 60_000 });
  // It also shows in the editor, at the line.
  await expect(page.getByRole('button', { name: "error: Expected ';' after this." })).toBeVisible();
  writeFileSync(main(), readFileSync(main(), 'utf8').replace('runApp(const PreviewApp())', 'runApp(const PreviewApp());').replace("'v2 ", "'v3 "));
  await expect.poll(() => report('ios'), { timeout: 15_000 }).toBe('v3 iOS top=62 bottom=34');
  await expect.poll(() => report('android'), { timeout: 5_000 }).toBe('v3 android top=52 bottom=24');
  await expect(issue).toBeHidden();
});

test('stops the app', async () => {
  await page.keyboard.press('Control+.');
  const canvas = page.getByRole('complementary', { name: 'Canvas' });
  await expect(canvas.getByText('No Preview')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole('status', { name: 'Activity' })).toContainText('Finished running flutter_preview');
  expect(problems).toEqual([]);
});
