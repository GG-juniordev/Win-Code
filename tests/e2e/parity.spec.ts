// Xcode features added for parity, used in the real app.
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { _electron, expect, test, type ElectronApplication, type Locator, type Page } from '@playwright/test';

let app: ElectronApplication;
let page: Page;
let dir = '';
const problems: string[] = [];
const shot = (name: string) => page.screenshot({ path: `out/shots/${name}.png` });
const at = (f: string) => join(dir, 'Demo', f);
const tree = () => page.getByLabel('Project files');
export const open = async (file: string) => { await tree().getByRole('button', { name: file, exact: true }).click(); await expect(page.getByRole('tab', { name: file })).toHaveAttribute('aria-selected', 'true'); };
const canvas = () => page.frameLocator('iframe[aria-label*="preview"]').first();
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
  dir = mkdtempSync(join(tmpdir(), 'wincode-parity-'));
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
});
test.afterAll(async () => { await page?.keyboard.press('Control+Alt+S').catch(() => {}); await page?.waitForTimeout(300).catch(() => {}); await app?.close(); try { rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); } catch { /* The compiler can still hold files for a moment. */ } });

test('edits a String Catalog and previews it in Arabic', async () => {
  writeFileSync(at('Demo/ContentView.swift'), 'import SwiftUI\n\nstruct ContentView: View {\n    @State private var count = 2\n    var body: some View {\n        VStack(alignment: .leading) {\n            Label("Welcome", systemImage: "star")\n            Text("\\(count) items")\n            Button("Add") { count += 1 }\n        }\n        .padding()\n    }\n}\n\n#Preview {\n    ContentView()\n}\n');
  await expect(canvas().getByText('Welcome')).toBeVisible();
  await page.keyboard.press('Control+N');
  const dialog = page.getByRole('dialog', { name: 'New File' });
  await dialog.getByLabel('Template').selectOption({ label: 'String Catalog' });
  await dialog.getByLabel('File name').fill('Localizable');
  await dialog.getByRole('button', { name: 'Create' }).click();
  await page.getByRole('button', { name: 'Collect From Code' }).click();
  await expect(page.locator('.strings tbody tr')).toHaveCount(3);
  await page.getByRole('button', { name: 'Add language' }).click();
  await page.getByRole('menuitem', { name: 'Arabic' }).click();
  const fill = async (label: string, text: string) => { await page.getByLabel(label, { exact: true }).fill(text); await page.keyboard.press('Enter'); };
  await fill('Welcome in Arabic', 'مرحبًا');
  await fill('Add in Arabic', 'أضف');
  await page.getByText('%@ items').first().click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Vary by Plural' }).click();
  await fill('%@ items, two, Arabic', 'عنصران');
  await fill('%@ items, few, Arabic', '%@ عناصر');
  await page.getByRole('button', { name: 'Device Settings' }).click();
  await page.getByLabel('Language', { exact: true }).selectOption('ar');
  await page.keyboard.press('Escape');
  await expect(canvas().getByText('مرحبًا')).toBeVisible();
  await expect(canvas().getByText('عنصران')).toBeVisible();
  await shot('parity-strings');
  await tap(canvas().getByRole('button', { name: 'أضف' }));
  await expect(canvas().getByText(/[3٣] عناصر/)).toBeVisible();
  await shot('parity-strings');
  await page.keyboard.press('Control+S');
  await expect.poll(() => readFileSync(join(dir, 'Demo', 'Demo', 'Localizable.xcstrings'), 'utf8')).toContain('"value" : "عنصران"');
  await page.getByRole('button', { name: 'Device Settings' }).click();
  await page.getByLabel('Language', { exact: true }).selectOption('');
  await page.keyboard.press('Escape');
  await expect(canvas().getByText('Welcome')).toBeVisible();
});

test('shows preview gauges and profiles view bodies', async () => {
  writeFileSync(at('Demo/ContentView.swift'), 'import SwiftUI\n\nstruct ContentView: View {\n    @State private var count = 2\n    var body: some View {\n        VStack {\n            Text("Total \\(slow(count))")\n            Button("Add") { count += 1 }\n        }\n    }\n    func slow(_ n: Int) -> Int {\n        var total = n\n        for i in 0..<4000 { total += i % 3 }\n        return total\n    }\n}\n\n#Preview {\n    ContentView()\n}\n');
  await expect(canvas().getByText(/Total/)).toBeVisible();
  await page.keyboard.press('Control+I');
  await expect(page.getByRole('button', { name: 'Stop Recording' })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText(/\d+ FPS/)).toBeVisible();
  for (let i = 0; i < 5; i++) await tap(canvas().getByRole('button', { name: 'Add' }));
  await shot('parity-gauges');
  await page.getByRole('button', { name: 'Stop Recording' }).click();
  await expect(page.locator('.calls')).toContainText('ContentView.slow(_:)');
  await expect(page.locator('.calls')).toContainText('ContentView.swift:11');
  await shot('parity-profile');
  await page.getByLabel('Invert Call Tree').click();
  await expect(page.locator('.calls tbody tr').first()).toContainText('slow');
  await page.keyboard.press('Control+.');
});

test('inspects and audits accessibility', async () => {
  writeFileSync(at('Demo/ContentView.swift'), 'import SwiftUI\n\nstruct ContentView: View {\n    var body: some View {\n        VStack(spacing: 24) {\n            Text("Welcome").font(.title)\n            Text("Hard to read").foregroundStyle(.gray.opacity(0.5))\n            Button { } label: { Image(systemName: "plus") }\n        }\n    }\n}\n\n#Preview {\n    ContentView()\n}\n');
  await page.getByRole('tab', { name: 'ContentView.swift' }).click();
  await expect(canvas().getByText('Hard to read')).toBeVisible();
  await page.getByRole('button', { name: 'Accessibility Inspector' }).click();
  const panel = page.getByRole('region', { name: 'Accessibility', exact: true });
  // The preview needs a moment to hear that the inspector is on.
  await expect(async () => { await tap(canvas().getByText('Welcome')); await tap(canvas().getByText('Hard to read')); await expect(panel).toContainText('Contrast', { timeout: 500 }); }).toPass();
  await panel.getByRole('button', { name: 'Audit Screen' }).click();
  await expect(page.getByLabel('Issues', { exact: true })).toContainText('guesses a name from “plus”');
  await expect(page.locator('.pill.warning').first()).toBeVisible();
  await shot('parity-a11y');
  await page.getByRole('button', { name: 'Accessibility Inspector' }).click();
});

test('edits a StoreKit file and buys in the preview', async () => {
  await page.keyboard.press('Control+N');
  const dialog = page.getByRole('dialog', { name: 'New File' });
  await dialog.getByLabel('Template').selectOption({ label: 'StoreKit Configuration' });
  await dialog.getByLabel('File name').fill('Store');
  await dialog.getByRole('button', { name: 'Create' }).click();
  const add = async (kind: string) => { await page.getByRole('button', { name: 'Add product' }).click(); await page.getByRole('menuitem', { name: kind, exact: true }).click(); };
  const fill = async (label: string, text: string) => { await page.getByLabel(label, { exact: true }).fill(text); await page.keyboard.press('Enter'); };
  await add('Non-Consumable');
  await fill('Product ID', 'com.demo.theme');
  await fill('Display name', 'Dark Theme');
  await fill('Price', '2,49');
  await add('New Subscription Group');
  await page.getByLabel('Introductory offer').selectOption('free');
  writeFileSync(at('Demo/ContentView.swift'), 'import StoreKit\nimport SwiftUI\n\nstruct ContentView: View {\n    var body: some View {\n        ProductView(id: "com.demo.theme").padding()\n    }\n}\n\n#Preview {\n    ContentView()\n}\n');
  await tap(canvas().getByRole('button', { name: '$2.49' }));
  await expect(canvas().getByRole('button', { name: 'Purchase', exact: true })).toBeVisible();
  await page.waitForTimeout(500);
  await shot('parity-storekit');
  await tap(canvas().getByRole('button', { name: 'Purchase' }));
  await expect(canvas().getByLabel('Purchased')).toBeVisible();
  await page.getByRole('button', { name: 'Reset Purchases' }).click();
  await expect(canvas().getByRole('button', { name: '$2.49' })).toBeVisible();
  await page.keyboard.press('Control+S');
  await expect.poll(() => JSON.parse(readFileSync(at('Demo/Store.storekit'), 'utf8')).subscriptionGroups[0]?.subscriptions[0]?.introductoryOffer?.paymentMode).toBe('free');
  // The language server and compiler accept StoreKit too.
  await page.keyboard.press('Control+B');
  await expect(page.getByRole('status', { name: 'Activity' })).toContainText('Build Succeeded', { timeout: 60_000 });
});

test('reviews changes hunk by hunk', async () => {
  const git = (...args: string[]) => execFileSync('git', args, { cwd: join(dir, 'Demo'), encoding: 'utf8' });
  const lines = Array.from({ length: 24 }, (_, i) => `// line ${i + 1}`);
  const write = (l: string[]) => writeFileSync(at('Demo/Notes.swift'), `${l.join('\n')}\n`);
  write(lines);
  git('init', '-q', '-b', 'main');
  git('config', 'user.name', 'Sam Reviewer');
  git('config', 'user.email', 'test@example.com');
  git('config', 'core.autocrlf', 'false');
  git('add', '-A');
  git('commit', '-qm', 'Add notes');
  write([...lines.slice(0, 2), '// changed', ...lines.slice(3, 10), '// new', ...lines.slice(10, 20), ...lines.slice(22)]);
  await page.keyboard.press('Control+2');
  await page.getByLabel('Changes', { exact: true }).getByRole('button', { name: /Notes\.swift/ }).click({ timeout: 15_000 });
  await expect(page.locator('.hunk')).toHaveCount(3);
  await shot('parity-review');
  await page.locator('.hunk').first().getByRole('button', { name: 'Stage' }).click();
  await expect(page.locator('.hunk')).toHaveCount(2);
  expect(git('diff', '--cached', '--numstat').trim()).toMatch(/^1\t1\t/);
  await page.getByRole('button', { name: 'Open File' }).click();
  await expect(page.locator('.change-bar.changed')).toHaveCount(1);
  await expect(page.locator('.change-bar.added')).toHaveCount(1);
  await expect(page.locator('.change-bar.deleted')).toHaveCount(1);
  await page.locator('.line-numbers', { hasText: /^5$/ }).hover();
  await expect(page.locator('.monaco-hover:visible')).toContainText('Sam Reviewer', { timeout: 10_000 });
  await shot('parity-bars');
  await page.locator('.change-bar.deleted').click();
  await page.getByRole('menuitem', { name: 'Restore Deleted Lines' }).click();
  await expect(page.locator('.change-bar.deleted')).toHaveCount(0);
  await page.keyboard.press('Control+S');
  await expect.poll(() => git('diff', '--numstat').trim()).toMatch(/^1\t0\t/);
});

test('runs tests from gutter diamonds with inline failures and coverage', async () => {
  test.setTimeout(180_000);
  await page.keyboard.press('Control+Alt+N');
  const dialog = page.getByRole('dialog', { name: 'New Project' });
  await dialog.getByRole('button', { name: 'Swift', exact: true }).click();
  await dialog.getByText('Swift Package').click();
  await dialog.getByLabel('Product name').fill('Kit');
  await dialog.getByLabel('Location').fill(dir);
  await dialog.getByRole('button', { name: 'Create' }).click();
  await expect(page.getByRole('tab', { name: 'Kit.swift' })).toBeVisible();
  writeFileSync(join(dir, 'Kit/Sources/Kit/Grade.swift'), 'func grade(_ n: Int) -> String {\n    if n > 50 {\n        return "A"\n    }\n    return "B"\n}\n');
  writeFileSync(join(dir, 'Kit/Tests/KitTests/GradeTests.swift'), 'import Testing\n@testable import Kit\n\n@Suite struct GradeTests {\n    @Test func good() {\n        #expect(grade(90) == "A")\n    }\n\n    @Test("Fails on purpose") func wrong() {\n        let result = grade(80)\n        #expect(result == "B")\n    }\n}\n');
  await tree().getByRole('button', { name: 'GradeTests.swift', exact: true }).click({ timeout: 15_000 });
  await expect(page.locator('.test-diamond')).toHaveCount(3);
  await page.keyboard.press('Control+6');
  await page.getByRole('button', { name: 'Gather code coverage' }).click();
  await page.locator('.test-diamond').nth(1).click();
  await expect(page.locator('.test-diamond.passed')).toHaveCount(2, { timeout: 120_000 });
  await expect(page.getByRole('status', { name: 'Activity' })).toContainText('Test Succeeded', { timeout: 60_000 });
  await page.locator('.test-diamond').first().click();
  await expect(page.locator('.test-diamond.failed')).toHaveCount(2, { timeout: 60_000 });
  await expect(page.locator('.pill.error')).toContainText('result → "A"');
  await expect(page.getByText('Code Coverage')).toBeVisible();
  await shot('parity-tests');
  await page.getByRole('button', { name: /Grade\.swift/ }).last().click();
  await expect(page.locator('.uncovered-line').first()).toBeVisible();
  await shot('parity-coverage');
});

test('organizes archives and crash reports', async () => {
  test.setTimeout(180_000);
  await page.keyboard.press('Control+Alt+N');
  const create = page.getByRole('dialog', { name: 'New Project' });
  await create.getByRole('button', { name: 'Swift', exact: true }).click();
  await create.getByText('Command Line Tool').click();
  await create.getByLabel('Product name').fill('Crashy');
  await create.getByLabel('Location').fill(dir);
  await create.getByRole('button', { name: 'Create' }).click();
  await expect(page.getByRole('tab', { name: 'main.swift' })).toBeVisible();
  writeFileSync(join(dir, 'Crashy/Sources/Crashy/main.swift'), 'func pick(_ list: [Int], _ i: Int) -> Int {\n    list[i]\n}\n\nprint(pick([1, 2], CommandLine.arguments.count + 5))\n');
  await page.evaluate(() => localStorage.setItem(Object.keys(localStorage).find((k) => k.startsWith('debug:')) ?? 'none', 'false'));
  await page.keyboard.press('Control+R');
  await expect(page.getByRole('log')).toContainText('Crashy crashed', { timeout: 120_000 });
  await page.keyboard.press('Control+.');
  await page.keyboard.press('Control+Alt+Shift+O');
  const organizer = page.getByRole('dialog', { name: 'Organizer' });
  await organizer.getByRole('button', { name: 'Archive Project' }).click();
  await expect(organizer.getByText('Program Code')).toBeVisible({ timeout: 120_000 });
  await shot('parity-archive');
  await organizer.getByRole('button', { name: 'Crashes' }).click();
  await shot('parity-crash');
  await organizer.getByRole('button', { name: 'main.swift:2' }).first().click();
  await expect(page.getByText('Line: 2')).toBeVisible();
});

test('logged no unexpected errors', () => { expect(problems).toEqual([]); });
