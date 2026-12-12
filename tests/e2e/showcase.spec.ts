// Stress-tests the IDE with the PulseGlassDemo showcase app.
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { _electron, expect, test, type ElectronApplication, type Page } from '@playwright/test';

let app: ElectronApplication;
let page: Page;
let dir = '';
const problems: string[] = [];
const shot = (name: string) => page.screenshot({ path: `out/shots/${name}.png` });
const phone = () => page.frameLocator('.bezel-screen iframe').first();
const activity = () => page.getByRole('status', { name: 'Activity' });
const open = async (file: string) => { await page.getByLabel('Project files').getByRole('button', { name: file }).click(); await expect(page.getByRole('tab', { name: file })).toHaveAttribute('aria-selected', 'true'); };
const code = () => page.evaluate(() => [...document.querySelectorAll<HTMLElement>('.view-line')].sort((a, b) => a.offsetTop - b.offsetTop).map((l) => l.textContent).join('\n').replace(/ /g, ' '));
const compiles = async () => { await page.keyboard.press('Control+B'); await expect(activity()).toContainText('Build Succeeded', { timeout: 90_000 }); };

test.describe.configure({ mode: 'serial' });
test.beforeAll(async () => {
  mkdirSync('out/shots', { recursive: true });
  dir = mkdtempSync(join(tmpdir(), 'wincode-show-'));
  app = await _electron.launch({ ...(process.env.WINCODE_EXE ? { executablePath: process.env.WINCODE_EXE, args: [] } : { args: ['.'] }), env: { ...process.env, WINCODE_USER_DATA: join(dir, 'data') } as Record<string, string> });
  page = await app.firstWindow();
  page.on('pageerror', (e) => problems.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') problems.push(m.text()); });
  page.on('dialog', (d) => void d.dismiss().catch(() => {}));
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setBounds({ x: 0, y: 0, width: 1600, height: 950 }));
});
test.afterAll(async () => { await page?.keyboard.press('Control+Alt+S').catch(() => {}); await page?.waitForTimeout(300).catch(() => {}); await app?.close(); rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); });

test('creates, previews and compiles the showcase app', async () => {
  await page.getByText('Create New Project').click();
  const dialog = page.getByRole('dialog', { name: 'New Project' });
  await dialog.getByRole('button', { name: 'Swift', exact: true }).click();
  await dialog.getByRole('radio', { name: /^Showcase App/ }).click();
  await dialog.getByLabel('Product name').fill('Pulse');
  await dialog.getByLabel('Location').fill(dir);
  await dialog.getByRole('button', { name: 'Create' }).click();
  await open('TodayView.swift');
  await expect(phone().getByText('Hello, Alex')).toBeVisible();
  await compiles();
  await shot('show-ide');
  await page.getByRole('tab', { name: 'Issues navigator' }).click();
  await expect(page.getByText('No Issues')).toBeVisible();
});

test('navigates with the jump bar, find and replace', async () => {
  await page.getByRole('navigation', { name: 'Jump bar' }).getByRole('button', { name: 'Symbols' }).click();
  await page.getByRole('menuitem', { name: 'weekCard' }).click();
  await expect(page.locator('.statusline')).toContainText(/Line: 1[4-9]\d/);
  await page.getByRole('tab', { name: 'Find navigator' }).click();
  await page.getByLabel('Find in project').fill('"Recent"');
  await page.keyboard.press('Enter');
  await expect(page.getByText('1 results in 1 files').or(page.getByText('1 result in 1 file'))).toBeVisible();
  await page.getByRole('button', { name: 'Replace', exact: true }).click();
  await page.getByLabel('Replace with').fill('"Latest"');
  await page.getByRole('button', { name: 'Replace All' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Replace All' }).click();
  await expect(phone().getByText('Latest')).toBeVisible();
  expect(readFileSync(join(dir, 'Pulse/Pulse/Views/TodayView.swift'), 'utf8')).toContain('Text("Latest")');
  for (const n of ['Project', 'Source Control', 'Bookmarks', 'Find', 'Issues', 'Tests', 'Debug', 'Breakpoints', 'Reports', 'Project']) await page.getByRole('tab', { name: `${n} navigator` }).click();
});

test('every inspector control leaves code that compiles', async () => {
  await open('SettingsView.swift');
  await expect(phone().getByText('About PulseGlass')).toBeVisible();
  await page.getByRole('button', { name: 'Selectable' }).click();
  const target = phone().getByText('About PulseGlass');
  const inner = await target.evaluate((el) => { const r = el.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2, w: innerWidth }; });
  const frame = (await page.locator('.bezel-screen iframe').first().boundingBox())!;
  await page.mouse.click(frame.x + (inner.x * frame.width) / inner.w, frame.y + (inner.y * frame.width) / inner.w);
  await expect(page.locator('.statusline')).toContainText(/Line: 5\d/);
  for (const [label, value] of [['Font', 'title3'], ['Weight', 'bold'], ['Color', 'purple'], ['Button Style', 'glass'], ['Material', 'thinMaterial']]) await page.getByLabel(label, { exact: true }).selectOption(value);
  await page.getByLabel('Button Style', { exact: true }).selectOption('bordered');
  for (const [label, value] of [['Padding', '12'], ['Width', '220'], ['Height', '60']]) { await page.getByLabel(label, { exact: true }).fill(value); await page.keyboard.press('Enter'); }
  for (const m of ['Background', 'Corner Radius', 'Opacity', 'Shadow', 'Border', 'Rotation', 'Scale', 'Offset', 'Line Limit', 'Tint', 'Disabled', 'Accessibility Label']) {
    await page.getByRole('button', { name: 'Add Modifier' }).click();
    await page.getByRole('menuitem', { name: m, exact: true }).click();
  }
  await page.getByLabel('Text', { exact: true }).fill('About "us" \\ (more)');
  await page.keyboard.press('Enter');
  await expect(phone().getByText('About "us" \\ (more)')).toBeVisible();
  await shot('show-inspector');
  await compiles();
  for (let i = 0; i < 25 && (await code()).includes('rotationEffect'); i++) await page.getByRole('button', { name: /^Remove / }).last().click();
  await compiles();
  await page.getByRole('button', { name: 'Live' }).click();
});

test('does not leak memory while editing and switching files', async () => {
  const cdp = await page.context().newCDPSession(page);
  const heap = async () => { for (let i = 0; i < 3; i++) await cdp.send('HeapProfiler.collectGarbage'); return ((await cdp.send('Runtime.getHeapUsage')) as { usedSize: number }).usedSize / 1048576; };
  const files = ['TodayView.swift', 'LibraryView.swift', 'Workout.swift', 'SettingsView.swift', 'RootView.swift'];
  const work = async (edits: number, switches: number) => {
    for (let i = 0; i < switches; i++) await open(files[i % files.length]);
    await open('RootView.swift');
    await page.locator('.view-line').first().click();
    for (let i = 0; i < edits; i++) await page.keyboard.type(i % 2 ? '/' : ' ', { delay: 12 });
    for (let i = 0; i < edits; i++) await page.keyboard.press('Backspace', { delay: 4 });
    await page.waitForTimeout(800);
  };
  await work(60, 10);
  const before = await heap();
  await work(300, 50);
  const after = await heap();
  console.log(`heap ${before.toFixed(1)} MB -> ${after.toFixed(1)} MB`);
  expect(after - before).toBeLessThan(12);
});

test('logged no unexpected errors', () => { expect(problems).toEqual([]); });
