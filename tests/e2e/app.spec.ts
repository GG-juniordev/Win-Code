// Drives the built Electron app like a user would.
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { _electron, chromium, devices, expect, test, webkit, type ElectronApplication, type Locator, type Page } from '@playwright/test';

let app: ElectronApplication;
let page: Page;
let dir = '';
const problems: string[] = [];
const shot = (name: string) => page.screenshot({ path: `out/shots/${name}.png` });
const phone = () => page.frameLocator('.bezel-screen iframe').first();

/** Clicks inside the scaled preview with the real mouse. */
async function tap(target: Locator) {
  await expect(target).toBeVisible();
  const inner = await target.evaluate((el) => { const r = el.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2, w: innerWidth }; });
  const frame = await page.locator('.bezel-screen iframe').first().evaluate((el) => { const r = el.getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width }; });
  const k = frame.width / inner.w;
  await page.mouse.click(frame.x + inner.x * k, frame.y + inner.y * k);
}

test.describe.configure({ mode: 'serial' });

test.beforeAll(async () => {
  mkdirSync('out/shots', { recursive: true });
  dir = mkdtempSync(join(tmpdir(), 'wincode-e2e-'));
  app = await _electron.launch({ ...(process.env.WINCODE_EXE ? { executablePath: process.env.WINCODE_EXE, args: [] } : { args: ['.'] }), env: { ...process.env, WINCODE_USER_DATA: join(dir, 'data') } as Record<string, string> });
  page = await app.firstWindow();
  page.on('pageerror', (e) => problems.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') problems.push(m.text()); });
  page.on('dialog', (d) => void d.dismiss().catch(() => {}));
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setBounds({ x: 0, y: 0, width: 1440, height: 900 }));
});
// Unsaved files would hold the window open with a question.
test.afterAll(async () => { await page?.keyboard.press('Control+Alt+S').catch(() => {}); await page?.waitForTimeout(300).catch(() => {}); await app?.close(); rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); });

async function create(template: string, name: string) {
  await page.keyboard.press('Control+Alt+N');
  const dialog = page.getByRole('dialog', { name: 'New Project' });
  await dialog.getByRole('button', { name: 'Swift', exact: true }).click();
  await dialog.getByRole('radio', { name: new RegExp(`^${template}`) }).click();
  await dialog.getByLabel('Product name').fill(name);
  await dialog.getByLabel('Location').fill(dir);
  await dialog.getByRole('button', { name: 'Create' }).click();
  await expect(dialog).toBeHidden();
}

test('creates an iOS app and previews it', async () => {
  await expect(page.getByRole('heading', { name: 'WinCode' })).toBeVisible();
  await shot('welcome');
  await create('iOS App', 'Demo');
  await expect(phone().getByText('Hello, world!')).toBeVisible();
  await expect(page.getByRole('tab', { name: 'ContentView.swift' })).toBeVisible();
  await page.waitForTimeout(4000);
  await shot('ide-dark');
});

test('hot reloads edits, keeps state and logs prints', async () => {
  const code = `import SwiftUI

struct ContentView: View {
    @State private var count = 0
    var body: some View {
        VStack(spacing: 20) {
            Text("Count \\(count)").font(.largeTitle)
            Button("Tap me") { count += 1; print("tapped", count) }
                .buttonStyle(.borderedProminent)
        }
    }
}

#Preview { ContentView() }
`;
  await page.locator('.monaco-editor .view-lines').first().click();
  await page.keyboard.press('Control+A');
  const before = await app.evaluate(({ clipboard }, text) => { const old = clipboard.readText(); clipboard.writeText(text); return old; }, code);
  await page.keyboard.press('Control+V');
  await expect(phone().getByRole('button', { name: 'Tap me' })).toBeVisible();
  await app.evaluate(({ clipboard }, text) => clipboard.writeText(text), before);
  await tap(phone().getByRole('button', { name: 'Tap me' }));
  await expect(phone().getByText('Count 1')).toBeVisible();
  await expect(page.getByRole('log')).toContainText('tapped 1');
  await page.getByText('"Count', { exact: false }).first().dblclick();
  await page.keyboard.type('Total');
  await expect(phone().getByText('Total 1')).toBeVisible();
  const ms = Number((await page.locator('[data-tip^="Time from the last edit"]').textContent())!.replace(' ms', ''));
  console.log('edit to preview:', ms, 'ms');
  expect(ms).toBeLessThan(150);
});

test('shows live compiler errors as pills', async () => {
  await page.getByText('largeTitle').first().dblclick();
  await page.keyboard.type('hugeTitle');
  await expect(page.locator('.pill.error')).toContainText('hugeTitle');
  await page.waitForTimeout(300);
  await shot('ide-error');
  await page.keyboard.press('Control+Z');
  await expect(page.locator('.pill.error')).toHaveCount(0);
});

test('puts the caret where you click, also far along a line', async () => {
  // Distance between a character and the caret after clicking its left edge, for the last character of long lines.
  // Lines with an SF Symbol picture after a symbol name count too: the picture must not push the text out of line.
  await page.locator('.monaco-editor').first().click();
  await page.keyboard.press('Control+End');
  await page.keyboard.press('Enter');
  await page.keyboard.type('// Label("x", systemImage: "star") after');
  await page.locator('.monaco-editor [class*="sf-"]').first().waitFor();
  const ends = await page.evaluate(() => [...document.querySelectorAll<HTMLElement>('.monaco-editor .view-line')].filter((l) => l.textContent!.length > 24 || l.querySelector('[class*="sf-"]')).sort((a, b) => Number(Boolean(b.querySelector('[class*="sf-"]'))) - Number(Boolean(a.querySelector('[class*="sf-"]')))).slice(0, 5).map((l) => {
    const end = l.textContent!.length - 1;
    const walk = document.createTreeWalker(l, NodeFilter.SHOW_TEXT);
    for (let n = walk.nextNode(), seen = 0; n; seen += n.textContent!.length, n = walk.nextNode()) if (seen + n.textContent!.length > end) { const r = document.createRange(); r.setStart(n, end - seen); r.setEnd(n, end - seen + 1); const b = r.getBoundingClientRect(); return { column: end + 1 - (l.querySelector('[class*="sf-"]')?.textContent?.length ?? 0), x: b.left, y: b.top + b.height / 2 }; }
    return null;
  }));
  // Only characters the editor shows, not ones scrolled out of its width.
  const view = (await page.locator('.monaco-editor .lines-content').first().evaluate((e) => e.parentElement!.getBoundingClientRect().right))!;
  const seen = ends.filter((e) => e && e.x < view - 10);
  expect(seen.length).toBeGreaterThan(2);
  for (const e of seen) {
    await page.mouse.click(e!.x, e!.y);
    await expect(page.locator('.statusline')).toContainText(`Col: ${e!.column}`);
    expect(Math.abs((await page.locator('.cursors-layer .cursor').first().evaluate((c) => c.getBoundingClientRect().left)) - e!.x)).toBeLessThan(1.5);
  }
  await page.keyboard.press('Control+End');
  await page.keyboard.press('Shift+Home');
  await page.keyboard.press('Backspace');
  await page.keyboard.press('Backspace');
  await page.keyboard.press('Control+S');
});

test('never loses unsaved work', async () => {
  const tab = page.getByRole('tab', { name: 'ContentView.swift' });
  const question = page.getByRole('alertdialog', { name: 'Save changes to ContentView.swift?' });
  await page.getByText('largeTitle').first().click();
  await page.keyboard.press('End');
  await page.keyboard.type(' // note');
  await page.keyboard.press('Control+W');
  await expect(question).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(question).toBeHidden();
  await expect(tab).toBeVisible();
  // Closing the window asks as well, and typing then continues where it was.
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close());
  await expect(question).toBeVisible();
  await question.getByRole('button', { name: 'Cancel' }).click();
  await expect.poll(() => page.evaluate(() => Boolean(document.activeElement?.closest('.monaco-editor')))).toBe(true);
  for (let i = 0; i < 8; i++) await page.keyboard.press('Backspace');
  await expect(page.locator('.view-lines').first()).not.toContainText('note');
});

test('edits a selected view from the inspector', async () => {
  await page.getByRole('button', { name: 'Selectable' }).click();
  await tap(phone().getByText('Total 1'));
  await page.getByLabel('Color', { exact: true }).selectOption('purple');
  await expect(page.locator('.view-lines').first()).toContainText('.foregroundStyle(.purple)');
  await page.waitForTimeout(300);
  await shot('ide-attributes');
  await page.getByRole('button', { name: 'Live' }).click();
});

test('runs the app and mirrors it to a phone browser', async () => {
  await page.keyboard.press('Control+R');
  await expect(page.getByRole('status', { name: 'Activity' })).toContainText('Running Demo on iPhone 16 Pro');
  await page.getByRole('button', { name: 'Sync Device State' }).click();
  const url = (await page.locator('.bezel-screen iframe').first().getAttribute('src'))!.replace(/&canvas.*/, '');
  const browser = await chromium.launch();
  const mobile = await browser.newPage({ viewport: { width: 412, height: 915 }, hasTouch: true, isMobile: true });
  await mobile.goto(url);
  await mobile.getByRole('button', { name: 'Tap me' }).tap();
  await expect(phone().getByText('Total 1')).toBeVisible();
  await expect(page.getByRole('log')).toContainText('Browser');
  await browser.close();
  await page.keyboard.press('Control+.');
});

test('previews in Safari as an iPhone 14 Pro over the network', async () => {
  const address = page.getByLabel('Preview address');
  await page.getByRole('button', { name: 'Preview on Device', exact: true }).first().click();
  await expect(address).toHaveValue(/^http:\/\/(?!127\.|192\.168\.56\.)[\d.]+:\d+\/preview\?token=/);
  await expect(page.getByRole('status', { name: 'Server status' })).toContainText(/Server running|Firewall/);
  const url = await address.inputValue();
  const health = async () => (await fetch(new URL('/health', url))).json();
  expect(await health()).toMatchObject({ status: 'ok', clients: 0 });
  const browser = await webkit.launch();
  const context = await browser.newContext({ ...devices['iPhone 14 Pro'] });
  const mobile = await context.newPage();
  const errors: string[] = [];
  mobile.on('pageerror', (e) => errors.push(e.message));
  mobile.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await mobile.goto(url);
  await mobile.getByRole('button', { name: 'Tap me' }).tap();
  await expect(mobile.getByText('Total 1')).toBeVisible();
  await expect(page.getByLabel('Connected clients')).toContainText('Connected: iPhone (');
  expect(await health()).toMatchObject({ clients: 1 });
  await shot('device-popover');
  // Changing the iOS version restyles the phone too, and keeps its state.
  await page.keyboard.press('Escape');
  for (const [label, glassy] of [['iOS 17', false], ['iOS 26 (Liquid Glass)', true]] as const) {
    await page.getByRole('button', { name: 'iOS Version' }).click();
    await page.getByRole('menuitem', { name: label }).click();
    await expect.poll(() => mobile.evaluate(() => document.documentElement.classList.contains('ios26'))).toBe(glassy);
    await expect(mobile.getByText('Total 1')).toBeVisible();
  }
  await page.getByRole('button', { name: 'Preview on Device', exact: true }).first().click();
  await mobile.screenshot({ path: 'out/shots/iphone-safari.png' });
  expect(errors).toEqual([]);
  // Resetting the link disconnects the phone and says why.
  await page.getByRole('button', { name: 'Reset Link' }).click();
  await expect(mobile.getByText('This link no longer works')).toBeVisible();
  await expect(page.getByLabel('Connected clients')).toContainText('No phones connected yet');
  await browser.close();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('log')).toContainText(/GET \/preview → 200/);
  await expect(page.getByRole('log')).toContainText('iPhone connected from');
  await expect(page.getByRole('log')).toContainText('iPhone disconnected');
});

test('adds Liquid Glass from the inspector and the Library', async () => {
  const code = () => page.evaluate(() => [...document.querySelectorAll<HTMLElement>('.view-line')].sort((a, b) => a.offsetTop - b.offsetTop).map((l) => l.textContent).join('\n').replace(/ /g, ' '));
  await page.getByRole('button', { name: 'Selectable' }).click();
  await tap(phone().getByText(/^Total/));
  await page.getByLabel('Glass Effect').click();
  await expect.poll(code).toContain('.glassEffect()');
  await expect(phone().locator('.lg-surface')).toHaveCount(1);
  await page.getByLabel('Glass Tint').selectOption('green');
  await page.getByLabel('Glass Shape').selectOption('rounded');
  await page.getByLabel('Interactive').click();
  await expect.poll(code).toContain('.glassEffect(.regular.tint(.green).interactive(), in: .rect(cornerRadius: 16))');
  await page.waitForTimeout(400);
  await shot('ide-glass');
  await page.getByLabel('Glass Effect').click();
  await expect.poll(code).not.toContain('glassEffect');
  await page.getByRole('button', { name: 'Live' }).click();

  // Drag a template onto the button; it must land after the button's own modifiers.
  await page.getByRole('button', { name: 'Library', exact: true }).click();
  await page.waitForTimeout(200);
  await shot('ide-library');
  // Windows runs real drags outside the page and ignores simulated mouse moves, so send the drag events directly.
  const data = await page.evaluateHandle(() => new DataTransfer());
  const card = page.getByRole('button', { name: /^Glass Card/ });
  await card.dispatchEvent('dragstart', { dataTransfer: data });
  const line = page.locator('.view-line', { hasText: 'Button(' }).first();
  const to = (await line.boundingBox())!;
  const at = { dataTransfer: data, clientX: to.x + 60, clientY: to.y + 8 };
  await line.dispatchEvent('dragover', at);
  await line.dispatchEvent('drop', at);
  await card.dispatchEvent('dragend', { dataTransfer: data });
  await expect(phone().getByText('Description')).toBeVisible();
  await expect(page.getByRole('dialog', { name: 'Library' })).toHaveCount(0);
  await expect(page.locator('.pill.error')).toHaveCount(0);
  await page.waitForTimeout(600);
  await shot('ide-library-dropped');
  await page.keyboard.press('Control+Z');
  await expect(phone().getByText('Description')).toHaveCount(0);
});

test('matches the specified sizes and colours', async () => {
  const size = async (sel: string) => Math.round((await page.locator(sel).first().boundingBox())!.height);
  expect(await size('.toolbar')).toBe(38);
  expect(await size('.jumpbar')).toBe(26);
  expect(await size('button.row')).toBe(22);
  expect(await size('.inspector-row .field')).toBe(20);
  expect(await size('.inspector-row select.field')).toBe(20);
  const bg = (sel: string) => page.locator(sel).first().evaluate((e) => getComputedStyle(e).backgroundColor);
  expect(await bg('.group')).toBe('rgb(31, 31, 36)');
  expect(['rgb(44, 44, 49)', 'rgb(36, 36, 40)']).toContain(await bg('.toolbar'));
  expect(await bg('.capsule')).toBe('rgb(58, 58, 64)');
  const keyword = await page.locator('.view-line span span', { hasText: /^struct$/ }).first().evaluate((e) => getComputedStyle(e).color);
  expect(keyword).toBe('rgb(252, 95, 163)');
});

test('visits every navigator, inspector and dialog', async () => {
  for (const n of ['Source Control', 'Bookmarks', 'Find', 'Issues', 'Tests', 'Debug', 'Breakpoints', 'Reports', 'Project']) {
    await page.getByRole('tab', { name: `${n} navigator` }).click();
    await page.waitForTimeout(80);
  }
  for (const i of ['History', 'Quick Help', 'Attributes', 'File']) await page.getByRole('tab', { name: `${i} inspector` }).click();
  for (const [key, name] of [['Control+Shift+2', 'Devices and Simulators'], ['Control+,', 'Settings'], ['Control+Shift+O', 'Open Quickly']]) {
    await page.keyboard.press(key);
    await expect(page.getByRole('dialog', { name })).toBeVisible();
    if (name.startsWith('Devices')) { await page.waitForTimeout(800); await shot('devices'); }
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog', { name })).toBeHidden();
  }
  await page.getByLabel('Project files').getByRole('button', { name: 'Demo' }).first().click();
  await page.waitForTimeout(300);
  await shot('settings');
});

test('uses a real terminal and light mode', async () => {
  await page.keyboard.press('Control+`');
  await page.locator('.xterm').click();
  await page.waitForTimeout(1500);
  await page.keyboard.type('echo "term-$(6*7)"\n');
  await expect(page.locator('.xterm-rows')).toContainText('term-42');
  await page.keyboard.press('Control+Shift+O');
  await page.getByLabel('Open Quickly').last().fill('ContentView');
  await page.keyboard.press('Enter');
  await page.getByRole('button', { name: 'Menu' }).click();
  await page.getByRole('menuitem', { name: 'View' }).hover();
  await page.getByRole('menuitem', { name: 'Appearance' }).hover();
  await page.getByRole('menuitem', { name: 'Light' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-appearance', 'light');
  await page.waitForTimeout(400);
  await shot('ide-light');
});

test('debugs a command line tool', async () => {
  await page.evaluate(() => (window as any).wincode.invoke('settings:set', { appearance: 'dark' }));
  await create('Command Line Tool', 'Tool');
  // The last project still has unsaved edits, so opening another asks first.
  await page.getByRole('alertdialog', { name: 'Save changes to ContentView.swift?' }).getByRole('button', { name: 'Don’t Save' }).click();
  await page.getByText('"Hello, world!"').first().click();
  await page.keyboard.press('Control+\\');
  await expect(page.locator('.breakpoint')).toHaveCount(1);
  await page.keyboard.press('Control+R');
  await expect(page.getByRole('status', { name: 'Activity' })).toContainText('Paused Tool', { timeout: 120_000 });
  await page.waitForTimeout(500);
  await shot('ide-debug');
  await page.keyboard.press('F5');
  await expect(page.getByRole('log')).toContainText('Hello, world!');
  await expect(page.getByRole('log')).toContainText('exit code: 0');
});

test('logged no unexpected errors', () => { expect(problems).toEqual([]); });
