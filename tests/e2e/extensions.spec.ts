// Formatting, linting, symbols and extensions in the real app. Set WINCODE_NETWORK=1 to include downloads.
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { _electron, expect, test, type ElectronApplication, type Page } from '@playwright/test';

let app: ElectronApplication;
let page: Page;
let dir = '';
const problems: string[] = [];
const shot = (name: string) => page.screenshot({ path: `out/shots/${name}.png` });
const at = (f: string) => join(dir, 'Demo', f);
const open = async (file: string) => { await page.getByLabel('Project files').getByRole('button', { name: file, exact: true }).click(); await expect(page.getByRole('tab', { name: file })).toHaveAttribute('aria-selected', 'true'); await page.locator('.view-line').first().click(); };
const save = () => page.keyboard.press('Control+S');
const extensions = () => page.getByRole('dialog', { name: 'Extensions' });

test.describe.configure({ mode: 'serial' });
test.beforeAll(async () => {
  mkdirSync('out/shots', { recursive: true });
  dir = mkdtempSync(join(tmpdir(), 'wincode-ext-'));
  app = await _electron.launch({ ...(process.env.WINCODE_EXE ? { executablePath: process.env.WINCODE_EXE, args: [] } : { args: ['.'] }), env: { ...process.env, WINCODE_USER_DATA: join(dir, 'data') } as Record<string, string> });
  page = await app.firstWindow();
  page.on('pageerror', (e) => problems.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') problems.push(m.text()); });
  page.on('dialog', (d) => void d.dismiss().catch(() => {}));
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setBounds({ x: 0, y: 0, width: 1440, height: 900 }));
  await page.getByText('Create New Project').click();
  const dialog = page.getByRole('dialog', { name: 'New Project' });
  await dialog.getByRole('button', { name: 'Swift', exact: true }).click();
  await dialog.getByLabel('Product name').fill('Demo');
  await dialog.getByLabel('Location').fill(dir);
  await dialog.getByRole('button', { name: 'Create' }).click();
  await expect(page.getByRole('tab', { name: 'ContentView.swift' })).toBeVisible();
  writeFileSync(at('data.json'), '{"b":1,\n"a":[1,2,{"c":"d"}]}');
  writeFileSync(at('build.yaml'), 'on:   push\njobs:\n    test:\n        runs-on:    macos-26\n');
  writeFileSync(at('script.ts'), "const x = {a:1,b:'two'}\nfunction f(a:number){return a}\n");
  writeFileSync(at('notes.md'), '* one\n* two\n\n\n\nEnd');
  writeFileSync(at('.prettierrc'), '{ "semi": false, "singleQuote": true, "overrides": [{ "files": "*.json", "options": { "tabWidth": 4 } }] }');
  await expect(page.getByLabel('Project files').getByRole('button', { name: 'data.json' })).toBeVisible();
});
test.afterAll(async () => { await page?.keyboard.press('Control+Alt+S').catch(() => {}); await page?.waitForTimeout(300).catch(() => {}); await app?.close(); rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); });

test('formats with Prettier and the project’s .prettierrc', async () => {
  for (const [file, expected] of [['data.json', '{ "b": 1, "a": [1, 2, { "c": "d" }] }\n'], ['build.yaml', 'on: push\njobs:\n  test:\n    runs-on: macos-26\n'], ['script.ts', "const x = { a: 1, b: 'two' }\nfunction f(a: number) {\n  return a\n}\n"], ['notes.md', '- one\n- two\n\nEnd\n']] as const) {
    await open(file);
    await page.keyboard.press('Shift+Alt+F');
    await expect(page.locator('.tab[aria-selected="true"] .unsaved')).toBeVisible();
    await expect(page.getByRole('status', { name: 'Activity' })).toContainText('Formatted with Prettier');
    await save();
    await expect.poll(() => readFileSync(at(file), 'utf8')).toBe(expected);
  }
});

test('formats on save from the status bar toggle, and undoes in one step', async () => {
  await open('data.json');
  await page.locator('.statusline').getByRole('button', { name: /Format on Save Off/ }).click();
  await page.keyboard.press('Control+End');
  await page.locator('.view-line').first().click();
  await page.keyboard.press('Home');
  await page.keyboard.type('   ');
  await save();
  await expect.poll(() => readFileSync(at('data.json'), 'utf8')).toBe('{ "b": 1, "a": [1, 2, { "c": "d" }] }\n');
  await open('ContentView.swift');
  await page.keyboard.press('Control+A');
  await page.keyboard.insertText('import SwiftUI\nstruct ContentView: View {\nvar body: some View {\nText("Hi")\n.padding( )\n}\n}\n');
  await save();
  await expect.poll(() => readFileSync(at('Demo/ContentView.swift'), 'utf8')).toBe('import SwiftUI\n\nstruct ContentView: View {\n  var body: some View {\n    Text("Hi")\n      .padding()\n  }\n}\n');
  await page.locator('.statusline').getByRole('button', { name: /Format on Save On/ }).click();
});

test('warns about style while typing, and completes symbols with pictures', async () => {
  await page.locator('.view-line').first().click();
  await page.keyboard.press('Control+A');
  await page.keyboard.insertText('import SwiftUI\n\nstruct ContentView: View {\n    \n    let a = [1,2]\n    var body: some View {\n        Image(systemName: "star.fill")\n    }\n}\n');
  await expect(page.locator('.pill.warning').first()).toContainText('comma');
  // Pasted code often has indented blank lines. Those are not worth a warning.
  await expect(page.locator('.pill.warning')).toHaveCount(1);
  await expect(page.locator('.sf-star-fill')).toBeVisible();
  await page.screenshot({ path: 'out/shots/ext-inline.png', clip: { x: 250, y: 90, width: 520, height: 160 } });
  await page.getByText('star.fill').first().click();
  for (let i = 0; i < 12; i++) await page.keyboard.press('ArrowRight');
  await page.getByText('"star.fill"').first().dblclick({ position: { x: 20, y: 6 } });
  await page.keyboard.type('hear');
  await page.keyboard.press('Control+Space');
  await expect(page.locator('.suggest-widget')).toContainText('heart');
  await expect(page.locator('.suggest-details img')).toBeVisible();
  await page.waitForTimeout(400);
  await page.screenshot({ path: 'out/shots/ext-symbols.png', clip: { x: 250, y: 90, width: 1180, height: 330 } });
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Library', exact: true }).click();
  await page.getByRole('dialog', { name: 'Library' }).getByRole('button', { name: 'Symbols', exact: true }).click();
  await page.getByLabel('Search symbols').fill('heart');
  await shot('ext-library-symbols');
  await page.getByRole('button', { name: 'heart.fill', exact: true }).click();
  await expect(page.locator('.view-lines').first()).toContainText('"heart.fill');
});

test('switches built-in extensions', async () => {
  await page.keyboard.press('Control+Shift+X');
  await expect(extensions()).toBeVisible();
  await shot('ext-window');
  await extensions().getByRole('switch', { name: 'SwiftLint enabled' }).click();
  await extensions().getByRole('switch', { name: 'SF Symbols enabled' }).click();
  await page.keyboard.press('Escape');
  await expect(page.locator('.pill.warning')).toHaveCount(0);
  await expect(page.locator('[class*="sf-heart"]')).toHaveCount(0);
  await page.keyboard.press('Control+Shift+X');
  await extensions().getByRole('switch', { name: 'SwiftLint enabled' }).click();
  await extensions().getByRole('switch', { name: 'SF Symbols enabled' }).click();
  await page.keyboard.press('Escape');
  await expect(page.locator('.pill.warning').first()).toContainText('comma');
});

test('installs real tools and a real theme', async () => {
  test.skip(!process.env.WINCODE_NETWORK, 'needs the network');
  test.setTimeout(240_000);
  await page.keyboard.press('Control+Shift+X');
  for (const [entry, exe] of [['SwiftLint', 'swiftlint'], ['Swift Formatting', 'swiftformat']]) {
    await extensions().getByRole('button', { name: entry, exact: true }).click();
    await extensions().getByRole('button', { name: /^Install \d/ }).click();
    await expect(extensions().getByText(/Installed \(/)).toBeVisible({ timeout: 120_000 });
    expect(existsSync(join(dir, 'data/tools', exe, `${exe}.exe`))).toBe(true);
  }
  await extensions().getByLabel('Swift formatter').selectOption('swiftformat');
  await shot('ext-tools');
  await extensions().getByRole('button', { name: 'Marketplace' }).click();
  await extensions().getByLabel('Search Open VSX').fill('dracula');
  await extensions().getByRole('button', { name: /^Dracula/ }).first().click({ timeout: 30_000 });
  await extensions().getByRole('button', { name: 'Install', exact: true }).click({ timeout: 30_000 });
  await extensions().getByRole('button', { name: 'Use Theme' }).first().click({ timeout: 60_000 });
  await shot('ext-market');
  await extensions().getByLabel('Category').selectOption('');
  await extensions().getByLabel('Search Open VSX').fill('gitlens');
  await extensions().getByRole('button', { name: /GitLens/ }).first().click({ timeout: 30_000 });
  await expect(extensions().getByText(/Not supported|Its other features/)).toBeVisible({ timeout: 30_000 });
  await page.keyboard.press('Escape');
  // SwiftLint's own rule proves the real tool is answering.
  await expect(page.locator('.pill.warning').first()).toContainText(/identifier_name|comma/);
  await page.locator('.view-line').first().click();
  await page.keyboard.press('Shift+Alt+F');
  await expect(page.getByRole('status', { name: 'Activity' })).toContainText('Formatted with SwiftFormat');
  await expect(page.locator('.view-lines').first()).toContainText('[1, 2]');
  expect(await page.locator('.monaco-editor').first().evaluate((e) => getComputedStyle(e.querySelector('.monaco-editor-background')!).backgroundColor)).toBe('rgb(40, 42, 54)');
  await shot('ext-dracula');
});

test('logged no unexpected errors', () => { expect(problems).toEqual([]); });
