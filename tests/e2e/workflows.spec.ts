// Trust, source control, tests, files, assets and settings, on a project WinCode did not create.
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { _electron, expect, test, type ElectronApplication, type Page } from '@playwright/test';
import { templateFiles } from '../../src/main/services/templates';

let app: ElectronApplication;
let page: Page;
let dir = '';
let lib = '';
let ios = '';
const problems: string[] = [];
const git = (cwd: string, ...args: string[]) => execFileSync('git', args, { cwd, encoding: 'utf8' });
const scaffold = (root: string, files: Record<string, string>) => { for (const [p, c] of Object.entries(files)) { mkdirSync(join(root, p, '..'), { recursive: true }); writeFileSync(join(root, p), c); } };
const open = (path: string) => app.evaluate(({ dialog }, p) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [p] }); }, path).then(() => page.keyboard.press('Control+O'));
const nav = (name: string) => page.getByRole('tab', { name: `${name} navigator` }).click();
const shot = (name: string) => page.screenshot({ path: `out/shots/${name}.png` });

test.describe.configure({ mode: 'serial' });

test.beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'wincode-flow-'));
  lib = join(dir, 'Lib');
  ios = join(dir, 'Todo');
  scaffold(lib, templateFiles('package', 'Lib', 'com.example'));
  scaffold(ios, templateFiles('ios-app', 'Todo', 'com.example'));
  cpSync('tests/fixtures/TodoApp/TodoApp/ContentView.swift', join(ios, 'Todo/ContentView.swift'));
  cpSync('tests/fixtures/TodoApp/TodoApp/TodoApp.swift', join(ios, 'Todo/TodoApp.swift'));
  git(lib, 'init', '-q', '-b', 'main');
  git(lib, 'config', 'user.email', 'test@example.com');
  git(lib, 'config', 'user.name', 'Test');
  git(lib, 'add', '-A');
  git(lib, 'commit', '-qm', 'Initial commit');
  app = await _electron.launch({ ...(process.env.WINCODE_EXE ? { executablePath: process.env.WINCODE_EXE, args: [] } : { args: ['.'] }), env: { ...process.env, WINCODE_USER_DATA: join(dir, 'data') } as Record<string, string> });
  page = await app.firstWindow();
  page.on('pageerror', (e) => problems.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') problems.push(m.text()); });
  page.on('dialog', (d) => void d.dismiss().catch(() => {}));
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setBounds({ x: 0, y: 0, width: 1440, height: 900 }));
  await expect(page.getByRole('heading', { name: 'WinCode' })).toBeVisible();
});
// Unsaved files would hold the window open with a question.
test.afterAll(async () => { await page?.keyboard.press('Control+Alt+S').catch(() => {}); await page?.waitForTimeout(300).catch(() => {}); await app?.close(); rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); });

test('asks for trust before running project code', async () => {
  await open(lib);
  const dialog = page.getByRole('dialog', { name: 'Trust This Project?' });
  await expect(dialog).toBeVisible();
  expect(existsSync(join(lib, '.build'))).toBe(false);
  await dialog.getByRole('button', { name: 'Browse Only' }).click();
  await page.keyboard.press('Control+B');
  await expect(page.getByRole('status', { name: 'Activity' })).toContainText('Trust this project');
  expect(existsSync(join(lib, '.build'))).toBe(false);
  await open(lib);
  await dialog.getByRole('button', { name: 'Trust and Open' }).click();
  await expect(dialog).toBeHidden();
});

test('runs tests from the navigator', async () => {
  await nav('Tests');
  await expect(page.getByText('greeting()')).toBeVisible({ timeout: 120_000 });
  await page.getByRole('button', { name: 'Run all tests' }).click();
  await expect(page.getByRole('status', { name: 'Activity' })).toContainText('Test Succeeded', { timeout: 120_000 });
  await expect(page.locator('.row .text-success')).toHaveCount(1);
});

test('stages, commits and shows history', async () => {
  writeFileSync(join(lib, 'Sources/Lib/Extra.swift'), 'public let extra = 1\n');
  await nav('Source Control');
  const file = page.getByRole('checkbox', { name: 'Stage Sources/Lib/Extra.swift' });
  await expect(file).toBeVisible();
  await page.getByLabel('Changes').getByRole('button', { name: 'Extra.swift' }).click();
  await expect(page.getByRole('tab', { name: 'Extra.swift (Changes)' })).toBeVisible();
  await file.click();
  await expect(page.getByRole('checkbox', { name: 'Unstage Sources/Lib/Extra.swift' })).toBeChecked();
  await page.getByLabel('Commit message').fill('Add extra');
  await shot('source-control');
  await page.getByRole('button', { name: /^Commit/ }).click();
  await expect(page.getByText('No changes')).toBeVisible();
  expect(git(lib, 'log', '-1', '--format=%s').trim()).toBe('Add extra');
  await page.getByRole('button', { name: 'Repository' }).click();
  await page.getByRole('button', { name: /Add extra/ }).click();
  await expect(page.locator('pre')).toContainText('+public let extra = 1');
});

test('finds, renames and splits files', async () => {
  await nav('Find');
  await page.getByLabel('Find in project').fill('extra');
  await page.keyboard.press('Enter');
  await expect(page.getByText(/results? in/)).toBeVisible();
  await page.getByLabel('Search results').getByRole('button').first().click();
  await expect(page.getByRole('tab', { name: 'Extra.swift', exact: true })).toBeVisible();
  await nav('Project');
  await page.getByLabel('Project files').getByRole('button', { name: 'Extra.swift' }).focus();
  await page.keyboard.press('F2');
  await page.getByLabel('Name', { exact: true }).fill('Bonus.swift');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('tab', { name: 'Bonus.swift' })).toBeVisible();
  expect(existsSync(join(lib, 'Sources/Lib/Bonus.swift'))).toBe(true);
  await page.getByRole('button', { name: 'Add editor on right' }).click();
  await expect(page.locator('.group')).toHaveCount(2);
  await page.keyboard.press('Control+W');
  await expect(page.locator('.group')).toHaveCount(1);
});

test('previews an existing Xcode project and picks up outside edits', async () => {
  await open(join(ios, 'Todo.xcodeproj'));
  await page.getByRole('button', { name: 'Trust and Open' }).click();
  const phone = page.frameLocator('.bezel-screen iframe').first();
  await expect(phone.getByText('Buy milk')).toBeVisible();
  await page.waitForTimeout(3000);
  await shot('ide-todo');
  await page.getByRole('button', { name: 'Row', exact: true }).click();
  await expect(phone.getByText('Milk')).toBeVisible();
  await page.getByRole('button', { name: 'Preview 1' }).click();
  const file = join(ios, 'Todo/ContentView.swift');
  writeFileSync(file, readFileSync(file, 'utf8').replace('navigationTitle("Tasks")', 'navigationTitle("Errands")'));
  await expect(phone.getByRole('heading', { name: 'Errands' })).toBeVisible();
  await page.getByRole('button', { name: 'Variants' }).click();
  await page.getByRole('menuitem', { name: 'Color Scheme Variants' }).click();
  await expect(page.locator('.bezel')).toHaveCount(2);
  await page.waitForTimeout(700);
  await shot('variants');
});

test('edits assets and build settings', async () => {
  await page.getByLabel('Project files').getByRole('button', { name: 'Assets.xcassets' }).click();
  await page.getByRole('button', { name: 'Add asset' }).click();
  await page.getByRole('menuitem', { name: 'Color Set' }).click();
  await expect(page.getByLabel('Asset name')).toHaveValue('Color');
  await page.getByLabel('Asset name').fill('Brand');
  await page.keyboard.press('Enter');
  await expect.poll(() => existsSync(join(ios, 'Todo/Assets.xcassets/Brand.colorset/Contents.json'))).toBe(true);
  await page.getByLabel('Project files').getByRole('button', { name: 'Todo' }).first().click();
  await page.getByLabel('Version', { exact: true }).fill('3.1');
  await page.keyboard.press('Enter');
  await expect.poll(() => readFileSync(join(ios, 'Todo.xcodeproj/project.pbxproj'), 'utf8').match(/MARKETING_VERSION = 3.1;/g)?.length).toBe(2);
});

test('edits a property list as an outline', async () => {
  const file = join(ios, 'Todo/Extra.plist');
  writeFileSync(file, '<?xml version="1.0"?><plist version="1.0"><dict><key>Name</key><string>A &amp; B</string><key>On</key><true/></dict></plist>');
  await page.getByLabel('Project files').getByRole('button', { name: 'Extra.plist' }).click();
  await expect(page.getByLabel('Value of Name')).toHaveValue('A & B');
  await page.getByLabel('Value of Name').fill('C < D');
  await page.keyboard.press('Enter');
  await page.getByLabel('Value of On').selectOption('false');
  await page.getByRole('button', { name: 'Add to Information Property List' }).click();
  await page.keyboard.press('Control+S');
  await expect.poll(() => readFileSync(file, 'utf8')).toContain('<string>C &lt; D</string>\n\t<key>On</key>\n\t<false/>\n\t<key>New Item</key>');
});

test('logged no unexpected errors', () => { expect(problems).toEqual([]); });
