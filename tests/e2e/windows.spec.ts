// Dart editing, the welcome window, several windows, reopening after a restart and the New Project assistant, in the built app.
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { _electron, expect, test, type ElectronApplication, type Page } from '@playwright/test';

const flutter = spawnSync('where', ['flutter']).status === 0 || [join(process.env.LOCALAPPDATA ?? '', 'flutter'), join(homedir(), 'develop', 'flutter'), join(homedir(), 'flutter'), 'C:\\src\\flutter', 'C:\\flutter'].some((d) => existsSync(join(d, 'bin', 'flutter.bat')));

let app: ElectronApplication;
let page: Page;
let dir = '';
let first = '';
let second = '';
const problems: string[] = [];
const launch = async () => {
  app = await _electron.launch({ ...(process.env.WINCODE_EXE ? { executablePath: process.env.WINCODE_EXE, args: [] } : { args: ['.'] }), env: { ...process.env, WINCODE_USER_DATA: join(dir, 'data') } as Record<string, string> });
  page = await app.firstWindow();
  watch(page);
};
const watch = (p: Page) => { p.on('pageerror', (e) => problems.push(e.message)); p.on('dialog', (d) => void d.dismiss().catch(() => {})); };
const invoke = (p: Page, channel: string, ...args: unknown[]) => p.evaluate(([c, a]) => (window as any).wincode.invoke(c, ...a), [channel, args] as const);
const root = async (p: Page) => ((await invoke(p, 'fs:tree')) as { path: string }).path.toLowerCase();
const open = (path: string) => app.evaluate(({ dialog }, p) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [p] }); }, path).then(() => page.keyboard.press('Control+O'));
const trust = (p: Page) => p.getByRole('dialog', { name: 'Trust This Project?' }).getByRole('button', { name: 'Trust and Open' }).click();
/** The text of the editor's lines, as Monaco draws them. */
const lines = (p: Page) => p.locator('.monaco-editor .view-lines').first().evaluate((el) => [...el.querySelectorAll<HTMLElement>('.view-line')].sort((a, b) => parseFloat(a.style.top) - parseFloat(b.style.top)).map((l) => l.textContent!.replace(/\u00a0/g, ' ')));
/** Types at a quick person's pace: Monaco closes brackets and quotes as keys arrive, not for a burst in one task. */
const type = (p: Page, text: string) => p.keyboard.type(text, { delay: 30 });
const newWindow = async (run: () => Promise<unknown>) => { const next = app.waitForEvent('window'); await run(); const p = await next; watch(p); return p; };

test.describe.configure({ mode: 'serial' });

test.beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'wincode-workflows-'));
  first = join(dir, 'flutter_preview');
  second = join(dir, 'second_app');
  cpSync('tests/fixtures/FlutterPreview', first, { recursive: true, filter: (f) => !/[\\/](\.dart_tool|build)$/.test(f) });
  cpSync(first, second, { recursive: true });
  writeFileSync(join(second, 'pubspec.yaml'), readFileSync(join(second, 'pubspec.yaml'), 'utf8').replace('name: flutter_preview', 'name: second_app'));
  writeFileSync(join(first, 'lib', 'scratch.dart'), "import 'package:flutter/widgets.dart';\n\nclass Scratch {\n  final int count = 1;\n}\n");
  await launch();
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setBounds({ x: 0, y: 0, width: 1440, height: 900 }));
  await expect(page.getByRole('heading', { name: 'WinCode' })).toBeVisible();
});
test.afterAll(async () => { await page?.keyboard.press('Control+Alt+S').catch(() => {}); await app?.close().catch(() => {}); rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); expect(problems).toEqual([]); });

test('highlights, indents, comments and completes Dart', async () => {
  await open(first);
  await trust(page);
  await expect(page.getByRole('tab', { name: 'main.dart' })).toBeVisible();
  await page.locator('.row', { hasText: 'scratch.dart' }).first().click();
  await expect(page.getByRole('tab', { name: 'scratch.dart' })).toBeVisible();
  await expect.poll(() => lines(page)).toContain('class Scratch {');

  // Keywords, types, strings and names each get their own colour.
  const colours = await page.locator('.monaco-editor .view-lines').first().evaluate((el) => {
    const of = (text: string) => [...el.querySelectorAll('span span')].find((s) => s.textContent!.trim() === text);
    const c = (s: Element | undefined) => (s ? getComputedStyle(s).color : null);
    return { keyword: c(of('class')), type: c(of('Scratch')), string: c([...el.querySelectorAll('span span')].find((s) => s.textContent!.includes('package:flutter'))), int: c(of('int')), final: c(of('final')) };
  });
  expect(colours.keyword).toBeTruthy();
  expect(new Set(Object.values(colours)).size).toBeGreaterThanOrEqual(3);
  expect(colours.keyword).not.toBe(colours.type);
  expect(colours.string).not.toBe(colours.keyword);

  // The inspector names the language, and the navigator and tabs show Dart's and Flutter's icons.
  await expect(page.getByText('Dart Source')).toBeVisible();
  await expect(page.getByRole('tab', { name: 'scratch.dart' }).locator('path[fill="#40C4FF"]')).toHaveCount(1);
  await expect(page.locator('.row', { hasText: 'pubspec.yaml' }).first().locator('path[fill="#54C5F8"]').first()).toBeAttached();

  // Ctrl+/ comments the line with //, and again removes it.
  await page.locator('.monaco-editor .view-line', { hasText: 'class Scratch' }).click();
  await page.keyboard.press('Control+/');
  await expect.poll(() => lines(page)).toContain('// class Scratch {');
  await page.keyboard.press('Control+/');
  await expect.poll(() => lines(page)).toContain('class Scratch {');

  // A new line after an opening brace is indented by Dart's two spaces, with the closing brace below, and quotes and brackets close themselves.
  await page.keyboard.press('Control+End');
  await type(page, 'void greet() {');
  await page.keyboard.press('Enter');
  await type(page, "print('hi");
  await expect.poll(() => lines(page)).toContain("  print('hi')");
  await page.keyboard.press('End');
  await page.keyboard.type(';');
  await expect.poll(async () => (await lines(page)).slice(-3)).toEqual(['void greet() {', "  print('hi');", '}']);

  // Doc comments carry on to the next line.
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('End');
  await page.keyboard.press('Enter');
  await type(page, '/// Says hello.');
  await page.keyboard.press('Enter');
  await expect.poll(async () => (await lines(page)).at(-1)).toBe('/// ');
  await page.keyboard.press('Shift+Home');
  await page.keyboard.press('Delete');

  // Flutter snippets complete from their prefix.
  await page.keyboard.type('stless');
  await expect(page.locator('.suggest-widget .monaco-list-row', { hasText: 'stless' }).first()).toBeVisible();
  await page.keyboard.press('Enter');
  await page.keyboard.type('Greeting');
  await expect.poll(() => lines(page)).toContain('class Greeting extends StatelessWidget {');
  await expect.poll(() => lines(page)).toContain('  const Greeting({super.key});');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+S');
  await expect.poll(() => readFileSync(join(first, 'lib', 'scratch.dart'), 'utf8')).toContain('class Greeting extends StatelessWidget');
});

test('opens another project in a window of its own', async () => {
  const other = await newWindow(() => invoke(page, 'window:new', second));
  await trust(other);
  await expect(other.getByRole('tab', { name: 'main.dart' })).toBeVisible();
  // Each window answers for its own project.
  expect(await root(other)).toBe(second.toLowerCase());
  expect(await root(page)).toBe(first.toLowerCase());

  // A project open in one window comes to the front there instead of opening twice.
  expect(await invoke(other, 'project:open', first)).toBeNull();
  expect(await root(other)).toBe(second.toLowerCase());


  // A window with unsaved changes asks first; cancelling keeps it open and working.
  await other.locator('.monaco-editor .view-line').first().click();
  await other.keyboard.type('// draft');
  await invoke(other, 'window:close');
  const ask = other.getByRole('alertdialog', { name: 'Save changes to main.dart?' });
  await ask.getByRole('button', { name: 'Cancel' }).click();
  await other.waitForTimeout(300);
  expect(app.windows()).toHaveLength(2);
  expect(await root(other)).toBe(second.toLowerCase());

  // Closing it without saving leaves the first window and its project as they were.
  await invoke(other, 'window:close');
  await other.getByRole('alertdialog', { name: 'Save changes to main.dart?' }).getByRole('button', { name: 'Don’t Save' }).click();
  await expect.poll(() => app.windows().length).toBe(1);
  expect(await root(page)).toBe(first.toLowerCase());
});

test('Ctrl+Shift+N opens an empty window whose welcome lists recent projects by framework', async () => {
  const other = await newWindow(() => page.keyboard.press('Control+Shift+N'));
  await expect(other.getByRole('heading', { name: 'WinCode' })).toBeVisible();
  const list = other.getByLabel('Recent projects');
  const row = (name: string) => list.locator('.recent-row', { hasText: name });
  await expect(row('second_app')).toBeVisible();
  await expect(row('flutter_preview')).toBeVisible();
  await expect(row('second_app').locator('.framework')).toHaveText('Flutter');
  await expect(row('second_app').locator('.when')).toHaveText(/just now|min ago/);

  // Hovering shows quick actions; removing a project takes it off the list.
  await row('second_app').hover();
  await expect(row('second_app').getByRole('button', { name: 'Show in File Explorer' })).toBeVisible();
  await row('second_app').getByRole('button', { name: 'Remove from Recent Projects' }).click();
  await expect(row('second_app')).toHaveCount(0);
  await expect(row('flutter_preview')).toBeVisible();
  // Opening a project that another window has brings that window forward and leaves this one on the welcome.
  await row('flutter_preview').getByRole('button').first().click();
  await expect(other.getByRole('heading', { name: 'WinCode' })).toBeVisible();
  await invoke(other, 'window:close');
  await expect.poll(() => app.windows().length).toBe(1);
});

test('reopens the project and its tabs after a restart', async () => {
  await page.locator('.row', { hasText: 'pubspec.yaml' }).first().click();
  await expect(page.getByRole('tab', { name: 'pubspec.yaml' })).toBeVisible();
  await page.getByRole('tab', { name: 'scratch.dart' }).click();
  await page.waitForTimeout(800);
  await app.close();
  const saved = JSON.parse(readFileSync(join(dir, 'data', 'wincode.json'), 'utf8'));
  expect(saved.windows).toHaveLength(1);
  expect(saved.windows[0].project.toLowerCase()).toBe(first.toLowerCase());

  await launch();
  await expect(page.getByRole('tab', { name: 'scratch.dart' })).toBeVisible();
  await expect(page.getByRole('tab', { name: 'pubspec.yaml' })).toBeVisible();
  await expect(page.getByRole('tab', { name: 'main.dart' })).toBeVisible();
  // It was trusted last time, so it opens without asking again, on the tab that was in front.
  await expect(page.getByRole('dialog', { name: 'Trust This Project?' })).toHaveCount(0);
  await expect.poll(() => lines(page)).toContain('class Scratch {');
  expect(app.windows()).toHaveLength(1);

  // A project that has gone since starts at the welcome window instead.
  await app.close();
  renameSync(first, `${first}-moved`);
  await launch();
  await expect(page.getByRole('heading', { name: 'WinCode' })).toBeVisible();
  renameSync(`${first}-moved`, first);
});

test('creates a Flutter project with the New Project assistant and opens it', async () => {
  test.skip(!flutter, 'Flutter is not installed');
  test.setTimeout(300_000);
  await page.keyboard.press('Control+Alt+N');
  const dialog = page.getByRole('dialog', { name: 'New Project' });
  await dialog.getByRole('button', { name: 'Flutter' }).click();
  await dialog.getByRole('radio', { name: /Tabbed/ }).click();
  await dialog.getByLabel('Product name').fill('Wizard App');
  await dialog.getByLabel('Organization identifier').fill('com.wincode.test');
  await expect(dialog.getByText('com.wincode.test.wizard_app')).toBeVisible();
  await dialog.getByLabel('Location').fill(dir);
  await expect(dialog.getByText(`Creates ${dir}\\wizard_app`)).toBeVisible();
  await dialog.getByRole('button', { name: 'Create' }).click();
  await expect(dialog.getByLabel('Progress')).toContainText('Creating the Flutter project');
  await expect(page.getByRole('tab', { name: 'main.dart' })).toBeVisible({ timeout: 240_000 });
  expect(await root(page)).toBe(join(dir, 'wizard_app').toLowerCase());
  // Projects made here hold only template code, so they open trusted.
  await expect(page.getByRole('dialog', { name: 'Trust This Project?' })).toHaveCount(0);
  await expect.poll(() => lines(page)).toContain('class MyApp extends StatelessWidget {');
  // The tabbed template replaced Flutter's counter.
  expect(readFileSync(join(dir, 'wizard_app', 'lib', 'main.dart'), 'utf8')).toContain('NavigationBar(');
});
