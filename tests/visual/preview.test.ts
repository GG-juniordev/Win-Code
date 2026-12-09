// Drives the preview runtime in a phone-sized browser through the real preview server.
import { readFileSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { chromium, type Browser, type Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { build } from 'vite';
import { PreviewServer } from '../../src/main/services/previewServer';
import { parseSwift } from '@preview/parser';
import { readStore } from '@preview/storekit';
import { LIBRARY } from '../../src/renderer/src/libraryItems';
import type { PreviewConfig, ServerToIde } from '@shared/previewProtocol';

const config: PreviewConfig = { ios: 26, selected: 0, colorScheme: 'light', dynamicType: 1, selectable: false, syncState: false, language: '', accessibility: false };
const read = (f: string) => readFileSync(`tests/fixtures/${f}`, 'utf8');
const messages: ServerToIde[] = [];
let server: PreviewServer;
let browser: Browser;
let page: Page;

const logs = (level: string) => messages.flatMap((m) => (m.type === 'log' && m.level === level ? [m.text] : []));
const show = async (names: string[], patch: Partial<PreviewConfig> = {}) => {
  messages.length = 0;
  server.send({ type: 'restart' });
  server.send({ type: 'reset', files: names.map((n) => parseSwift(n, read(n))), config: { ...config, ...patch }, assets: { colors: {}, images: {} } });
  await expect.poll(() => messages.some((m) => m.type === 'rendered')).toBe(true);
  const last = messages.findLast((m) => m.type === 'rendered') as Extract<ServerToIde, { type: 'rendered' }>;
  expect(last.error).toBeUndefined();
  return last;
};
const shot = (name: string) => page.screenshot({ path: `out/shots/${name}.png`, animations: 'disabled' });
const TODO = ['TodoApp/TodoApp/ContentView.swift', 'TodoApp/TodoApp/TodoApp.swift'];

beforeAll(async () => {
  mkdirSync('out/shots', { recursive: true });
  await build({ configFile: resolve('tests/visual/vite.preview.config.ts'), logLevel: 'error' });
  server = new PreviewServer({ assets: resolve('out/preview-test'), port: 5279, onMessage: (m) => messages.push(m), onLog: () => {}, onInfo: () => {} });
  await server.start();
  browser = await chromium.launch();
  page = await (await browser.newContext({ viewport: { width: 393, height: 852 }, deviceScaleFactor: 2, hasTouch: true })).newPage();
  await page.goto(`${server.url('127.0.0.1')}&canvas&top=59&bottom=34`);
});
afterAll(async () => { await browser?.close(); server?.stop(); });

describe('preview runtime', () => {
  it('runs the todo app interactively', async () => {
    const r = await show(TODO);
    expect(r.unsupported).toEqual([]);
    await shot('todo');
    await page.getByPlaceholder('New task').fill('Ship it');
    await page.getByRole('button', { name: 'Add' }).click();
    await page.getByText('Ship it').waitFor();
    expect(logs('print')).toEqual(['Added Ship it\n']);
    await page.getByText('3 remaining').or(page.getByText('2 remaining')).first().waitFor();
    await page.getByText('Buy milk').click();
    await page.getByText('1 remaining').waitFor();
    await shot('todo-edited');
  });

  it('keeps state when the body is edited and updates quickly', async () => {
    const src = read(TODO[0]).replace('navigationTitle("Tasks")', 'navigationTitle("My Tasks")');
    messages.length = 0;
    server.send({ type: 'file', file: parseSwift(TODO[0], src), sentAt: Date.now() });
    await page.getByRole('heading', { name: 'My Tasks' }).waitFor();
    expect(await page.getByText('Ship it').count()).toBe(1);
  });

  it('opens sheets and dark mode', async () => {
    await show(TODO, { colorScheme: 'dark' });
    await page.locator('header button').last().click();
    await page.getByText('Use accent').waitFor();
    await page.waitForTimeout(400);
    await shot('todo-sheet-dark');
  });

  it('renders the control gallery', async () => {
    const r = await show(['Gallery.swift']);
    expect(r.previews.map((p) => p.name)).toEqual(['Gallery', 'Tabs']);
    expect(r.unsupported).toEqual([]);
    await page.getByRole('button', { name: 'Prominent' }).click();
    await page.getByText('Count: 3').waitFor();
    await page.getByRole('switch').click();
    await page.getByRole('radio', { name: 'Week' }).click();
    await page.waitForTimeout(350);
    await shot('gallery');
    // Text must paint above the shape it shares a ZStack with.
    const covered = await page.getByText('Featured').evaluate((el) => { const r = el.getBoundingClientRect(); return !el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)); });
    expect(covered).toBe(false);
    expect(logs('error')).toEqual([]);
  });

  it('navigates lists and tabs', async () => {
    await show(['Gallery.swift'], { selected: 1 });
    await shot('tabs');
    await page.getByText('Item 2').click();
    await page.getByText('Detail 2').waitFor();
    await page.waitForTimeout(350);
    await shot('pushed');
    await page.getByRole('button', { name: 'Home' }).first().click();
    await page.getByRole('tab').nth(1).click();
    await shot('profile');
  });

  it('runs everyday patterns: models, environment, navigation, alerts and search', async () => {
    const r = await show(['Patterns.swift']);
    expect(r.unsupported).toEqual([]);
    await shot('recipes');
    await page.getByPlaceholder('Find a recipe').fill('cur');
    await expect.poll(() => page.getByText('Pancakes').count()).toBe(0);
    await page.getByText('Curry').click();
    await page.getByText('Ready in 67.5 minutes').waitFor();
    await page.getByRole('button', { name: 'Increment' }).click();
    await page.getByText('3 people').waitFor();
    await page.getByRole('button', { name: 'Add Favorite' }).click();
    await page.getByRole('button', { name: 'Remove Favorite' }).waitFor();
    await page.waitForTimeout(350);
    await shot('recipe-detail');
    await page.getByRole('button', { name: 'Delete' }).click();
    await page.getByText('This cannot be undone.').waitFor();
    await page.waitForTimeout(250);
    await shot('recipe-alert');
    await page.getByRole('alertdialog').getByRole('button', { name: 'Delete' }).click();
    await page.getByRole('heading', { name: 'Recipes (1)' }).waitFor();
    expect(await page.getByText('Curry').count()).toBe(0);
    expect(logs('error')).toEqual([]);
  });

  it('runs async work, geometry, drag gestures and change handlers', async () => {
    const r = await show(['Patterns.swift'], { selected: 1 });
    expect(r.unsupported).toEqual([]);
    await page.getByText('Loading').waitFor({ state: 'detached' });
    const box = (await page.getByText('Drag').boundingBox())!;
    await page.mouse.move(box.x + 10, box.y + 8);
    await page.mouse.down();
    await page.mouse.move(box.x + 60, box.y + 48, { steps: 5 });
    await shot('loader');
    expect((await page.getByText('Drag').boundingBox())!.x).toBeGreaterThan(box.x + 30);
    await page.mouse.up();
    await page.getByText('dropped').waitFor();
    await expect.poll(() => logs('print')).toEqual(['log 0 -> 1\n']);
    expect(logs('error')).toEqual([]);
  });

  it('draws Liquid Glass and switches iOS version without losing state', async () => {
    const r = await show(['Glass.swift']);
    expect(r.unsupported).toEqual([]);
    await page.getByText('New look').waitFor();
    await page.getByRole('button', { name: 'Glass', exact: true }).click();
    await page.getByText('Taps 1').waitFor();
    expect(await page.locator('.lg-union').count()).toBe(1);
    expect(await page.locator('.lg-surface[data-merged]').count()).toBe(3);
    await page.mouse.move(5, 5);
    await page.waitForTimeout(600);
    await shot('glass');
    for (const [ios, look] of [[18, 'Middle look'], [17, 'Old look']] as const) {
      messages.length = 0;
      server.send({ type: 'config', config: { ...config, ios } });
      await page.getByText(look).waitFor();
      expect(await page.getByText('Taps 1').count()).toBe(1);
      expect(await page.locator('.lg-surface').count()).toBe(0);
      const last = messages.findLast((m) => m.type === 'rendered') as Extract<ServerToIde, { type: 'rendered' }>;
      expect(last.unsupported).toContain('.glassEffect requires iOS 26');
    }
    await shot('glass-ios17');
    server.send({ type: 'config', config: { ...config, colorScheme: 'dark' } });
    await page.getByText('New look').waitFor();
    expect(await page.getByText('Taps 1').count()).toBe(1);
    await page.waitForTimeout(400);
    await shot('glass-dark');
  });

  it('renders every Library item', async () => {
    messages.length = 0;
    const code = LIBRARY.map((i) => (i.code.startsWith('.') ? `Text("x")\n${i.code}` : i.code)).map((c) => `Group {\n${c}\n}`).join('\n');
    server.send({ type: 'reset', files: [parseSwift('L.swift', `import SwiftUI\n#Preview { ScrollView { VStack { ${code} } } }`)], config, assets: { colors: {}, images: {} } });
    await expect.poll(() => messages.some((m) => m.type === 'rendered')).toBe(true);
    const last = messages.findLast((m) => m.type === 'rendered') as Extract<ServerToIde, { type: 'rendered' }>;
    expect(last.error).toBeUndefined();
    expect(last.unsupported).toEqual([]);
    await page.waitForTimeout(300);
    await shot('library-items');
  });

  it('morphs tab bars, navigation bars, sheets and alerts for iOS 26', async () => {
    for (const scheme of ['light', 'dark'] as const) {
      const r = await show(['Glass.swift'], { selected: 1, colorScheme: scheme });
      expect(r.unsupported).toEqual([]);
      await page.waitForTimeout(300);
      await shot(`glass-app-${scheme}`);
    }
    await show(['Glass.swift'], { selected: 1 });
    const bar = (await page.locator('.lg-tabbar').first().boundingBox())!;
    expect(bar.x).toBeGreaterThan(15);
    expect(bar.y + bar.height).toBeLessThan(840);
    await page.mouse.move(200, 400);
    await page.mouse.wheel(0, 260);
    await page.waitForTimeout(400);
    await shot('glass-app-scrolled');
    await page.getByRole('button', { name: 'Alert' }).click();
    await page.waitForTimeout(300);
    await shot('glass-alert');
    await page.getByRole('alertdialog').getByRole('button', { name: 'OK' }).click();
    expect(logs('print')).toEqual(['ok\n']);
    await page.getByRole('button', { name: 'Sheet' }).click();
    await page.waitForTimeout(500);
    await shot('glass-sheet');
    await page.mouse.click(200, 100);
    await page.getByRole('tab', { name: 'Settings' }).click();
    await page.waitForTimeout(500);
    await shot('glass-settings');
    await page.getByText('Details').click();
    await page.getByText('Detail page').waitFor();
    await page.getByRole('button', { name: 'Settings' }).click();
    await page.getByRole('switch').click();
    server.send({ type: 'config', config: { ...config, selected: 1, ios: 17 } });
    await page.locator('.sw-tabs').waitFor();
    expect(await page.getByRole('switch').getAttribute('aria-checked')).toBe('false');
    await page.waitForTimeout(300);
    await shot('glass-app-ios17');
    expect(logs('error')).toEqual([]);
  });

  it('sends nothing to sockets without the token', async () => {
    const got = await page.evaluate((port) => new Promise((r) => { const s = new WebSocket(`ws://127.0.0.1:${port}/socket?token=nope`); s.onmessage = () => r('project data'); s.onclose = (e) => r(e.code); }), server.port);
    expect(got).toBe(4401);
  });

  it('audits accessibility like a careful reviewer', async () => {
    const source = `struct A: View {
  @State var on = true
  var body: some View {
    VStack(spacing: 20) {
      Text("Fine text")
      Text("Faint").foregroundStyle(Color(white: 0.8))
      Text("On blue").foregroundStyle(.white).padding().background(Color(red: 0, green: 0, blue: 0.6))
      Text("On gradient").padding().background(LinearGradient(colors: [.red, .blue], startPoint: .top, endPoint: .bottom))
      Button { } label: { Image(systemName: "plus").frame(width: 50, height: 50) }
      Button { } label: { Image(systemName: "minus").frame(width: 50, height: 50) }.accessibilityLabel("Remove").accessibilityHint("Deletes it")
      Button("Tiny") { }
      Button { } label: { Text("Roomy").frame(minHeight: 44) }.buttonStyle(.borderedProminent)
      Toggle("Wi-Fi", isOn: $on)
      Text("Tap").onTapGesture { }
    }
  }
}
#Preview { A() }`;
    messages.length = 0;
    server.send({ type: 'restart' });
    server.send({ type: 'reset', files: [parseSwift('a11y.swift', source)], config, assets: { colors: {}, images: {} } });
    await page.getByText('Fine text').waitFor();
    server.send({ type: 'audit' });
    const result = () => messages.find((m) => m.type === 'audit') as Extract<ServerToIde, { type: 'audit' }> | undefined;
    await expect.poll(result).toBeDefined();
    expect(result()!.issues.map((i) => i.message)).toEqual([
      expect.stringMatching(/“Faint” has a contrast of 1\.6 to 1/), expect.stringContaining('only shows a symbol, so VoiceOver guesses a name from “plus”'),
      expect.stringMatching(/touch target is \d+ × 22/), expect.stringMatching(/touch target is \d+ × 22/),
    ]);
    expect(source.slice(result()!.issues[0].at.start)).toMatch(/^Text\("Faint"\)/);
    expect(result()!.manual).toBe(1);

    server.send({ type: 'config', config: { ...config, accessibility: true } });
    await page.waitForTimeout(100);
    await page.getByRole('button', { name: 'Remove' }).hover();
    const spoken = () => (messages.findLast((m) => m.type === 'a11y') as Extract<ServerToIde, { type: 'a11y' }> | undefined)?.info;
    await expect.poll(spoken).toMatchObject({ label: 'Remove', traits: ['Button'], hint: 'Deletes it', width: 50, height: 50, problems: [] });
    await page.getByRole('switch').hover();
    await expect.poll(spoken).toMatchObject({ label: 'Wi-Fi', traits: ['Switch', 'Selected'], value: 'On' });
    await page.getByRole('switch').click();
    expect(await page.getByRole('switch').getAttribute('aria-checked')).toBe('true');
    await shot('a11y');
  });

  it('simulates a whole shop', async () => {
    const group = { id: 'G1', name: 'PRO', subscriptions: [{ productID: 'pro.monthly', displayPrice: '4.99', groupNumber: 1, recurringSubscriptionPeriod: 'P1M', localizations: [{ displayName: 'Monthly', locale: 'en_US' }], introductoryOffer: { paymentMode: 'free', subscriptionPeriod: 'P1W' } }, { productID: 'pro.yearly', displayPrice: '39.99', groupNumber: 2, recurringSubscriptionPeriod: 'P1Y', localizations: [{ displayName: 'Yearly', locale: 'en_US' }] }] };
    const file = { products: [{ productID: 'coffee', type: 'Consumable', displayPrice: '1.99', localizations: [{ displayName: 'Coffee', description: 'One cup', locale: 'en_US' }] }, { productID: 'theme', type: 'NonConsumable', displayPrice: '0.99', localizations: [{ displayName: 'Dark Theme', description: 'For night owls', locale: 'en_US' }] }], subscriptionGroups: [group], settings: {} };
    const open = async (selected: number, settings = {}) => {
      messages.length = 0;
      server.send({ type: 'resetPurchases' });
      server.send({ type: 'restart' });
      server.send({ type: 'reset', files: [parseSwift('Shop.swift', read('Shop.swift'))], config: { ...config, selected }, assets: { colors: {}, images: {}, store: readStore({ ...file, settings }) } });
      await expect.poll(() => messages.some((m) => m.type === 'rendered')).toBe(true);
      const last = messages.findLast((m) => m.type === 'rendered') as Extract<ServerToIde, { type: 'rendered' }>;
      expect([last.error, last.unsupported]).toEqual([undefined, []]);
    };
    const sheet = page.getByRole('dialog', { name: 'App Store purchase' });
    await open(0);
    await page.getByText('Monthly, every 1 month').waitFor();
    await page.getByRole('button', { name: '$1.99' }).click();
    await expect.poll(() => sheet.textContent()).toContain('Nothing is charged');
    await page.waitForTimeout(400);
    await shot('shop-sheet');
    await sheet.getByRole('button', { name: 'Close' }).click();
    await page.getByText('Cancelled', { exact: true }).waitFor();
    await page.getByRole('button', { name: '$1.99' }).click();
    await sheet.getByRole('button', { name: 'Purchase' }).click();
    await page.getByText('Cups: 1').waitFor();
    // A consumable can be bought again; a theme cannot.
    await page.getByRole('button', { name: '$1.99' }).waitFor();
    await page.getByRole('button', { name: '$0.99' }).click();
    await sheet.getByRole('button', { name: 'Purchase' }).click();
    await page.getByText('Bought Dark Theme').waitFor();
    expect(await page.getByRole('button', { name: '$0.99' }).count()).toBe(0);
    await page.getByRole('button', { name: 'See Plans' }).click();
    await page.getByRole('button', { name: 'Try It Free' }).waitFor();
    await page.waitForTimeout(400);
    await shot('shop-paywall');
    await page.getByRole('button', { name: 'Try It Free' }).click();
    await expect.poll(() => sheet.textContent()).toContain('week freeThen $4.99 per month');
    await sheet.getByRole('button', { name: 'Subscribe' }).click();
    await expect.poll(() => logs('print')).toEqual(['Subscribed to pro.monthly\n']);
    await expect.poll(() => page.getByRole('button', { name: 'Subscribed' }).count()).toBe(0);
    expect(logs('error')).toEqual([]);

    await open(0, { _askToBuyEnabled: true });
    await page.getByRole('button', { name: '$0.99' }).click();
    await sheet.getByRole('button', { name: 'Purchase' }).click();
    await page.getByText('Waiting for approval').waitFor();
    await open(0, { _failTransactionsEnabled: true });
    await page.getByRole('button', { name: '$0.99' }).click();
    await expect.poll(() => logs('print')).toEqual(['Purchase failed\n']);

    await open(1);
    await page.getByText('One cup').first().waitFor();
    await shot('shop-views');
    await open(2);
    await page.getByRole('button', { name: '$0.99' }).click();
    await sheet.getByRole('button', { name: 'Purchase' }).click();
    await page.getByLabel('Purchased').waitFor();
    await shot('shop-store');
  });

  it('keeps repeating animations going and cuts details out of filled symbols', async () => {
    await show(['Pulse.swift']);
    // withAnimation(.easeInOut(duration: 4).repeatForever(autoreverses: true)) moves the blurred circles back and forth for good.
    await expect.poll(() => page.evaluate(() => document.getAnimations().filter((a) => a.effect?.getTiming().iterations === Infinity && a.effect.getTiming().direction === 'alternate').length)).toBe(2);
    // The globe's continents are holes in its body, not white lines on white.
    const globe = page.locator('[data-symbol="globe.europe.africa.fill"]');
    expect(await globe.locator('mask [data-body]').evaluate((e) => [e.tagName, e === e.parentElement!.firstElementChild])).toEqual(['circle', true]);
    expect(await globe.locator('mask path').count()).toBe(3);
    // Showing and hiding the details animates both ways.
    await page.locator('button:has([data-symbol="eye"])').click();
    await page.getByText('Liquid Glass attivo').waitFor();
    await page.locator('button:has([data-symbol="eye.slash"])').click();
    await page.locator('[inert]', { hasText: 'Liquid Glass attivo' }).waitFor({ state: 'attached' });
    await expect.poll(() => page.getByText('Liquid Glass attivo').count()).toBe(0);
    expect(logs('error')).toEqual([]);
  });

  it('leaves no ghosts behind when ids repeat', async () => {
    const app = (cases: string) => parseSwift('ids.swift', `enum T: CaseIterable, Identifiable { case ${cases}; var id: Self { self }; var name: String { String(describing: self) } }
struct A: View { @State var t: T = .b; var body: some View { Picker("T", selection: $t) { ForEach(T.allCases) { Text($0.name).tag($0) } }.pickerStyle(.segmented) } }
#Preview { A() }`);
    const shown = () => page.getByRole('radio').allTextContents();
    server.send({ type: 'restart' });
    // An enum being edited can list a case twice for a moment.
    server.send({ type: 'reset', files: [app('a, b, c, d, b, c, d, e')], config, assets: { colors: {}, images: {} } });
    await expect.poll(shown).toHaveLength(8);
    server.send({ type: 'file', file: app('b, c, d, e'), sentAt: Date.now() });
    await expect.poll(shown).toEqual(['b', 'c', 'd', 'e']);
  });

  it('scrubs the glass tab bar, opens pickers inside the phone and keeps content clear of the bar', async () => {
    const source = `struct Deep: View { var body: some View { Text("Deep") } }
struct A: View { @State var pick = 2; var body: some View { TabView {
  Tab("One", systemImage: "star") { NavigationStack { List { NavigationLink("Go") { Deep() }; Picker("Size", selection: $pick) { ForEach(1..<30) { Text("Size \\($0)").tag($0) } }; ForEach(0..<30, id: \\.self) { Text("Row \\($0)") } } } }
  Tab("Two", systemImage: "heart") { Text("Second") }
  Tab("Three", systemImage: "gear") { HStack { Text("Notes"); Text("Focus on progressive overload and steady breathing today."); Text("3x5") } }
} } }
#Preview { A() }`;
    server.send({ type: 'restart' });
    server.send({ type: 'reset', files: [parseSwift('tabs.swift', source)], config, assets: { colors: {}, images: {} } });
    const tab = (name: string) => page.getByRole('tab', { name });
    const chosen = () => page.locator('[role=tab][aria-selected=true]').textContent();
    await tab('One').waitFor();
    // Sliding moves the lens over every tab, even past the end of the bar, but the page waits for the release.
    const [from, to] = [(await tab('One').boundingBox())!, (await tab('Three').boundingBox())!];
    const y = from.y + from.height / 2;
    const seen = new Set<string | null>();
    const over = new Set<string | null>();
    await page.mouse.move(from.x + 40, y);
    await page.mouse.down();
    for (let x = from.x + 52; x < to.x + 160; x += 12) { await page.mouse.move(x, y); await page.waitForTimeout(16); seen.add(await chosen()); over.add(await page.locator('[data-over]').textContent().catch(() => null)); }
    expect(await page.locator('.lg-tabbar[data-dragging]').count()).toBe(1);
    await page.mouse.up();
    expect([[...seen], [...over]]).toEqual([['One'], ['One', 'Two', 'Three']]);
    await expect.poll(chosen).toBe('Three');
    expect(await page.locator('[data-over]').count()).toBe(0);
    await expect.poll(async () => Math.round(Math.abs((await page.locator('.lg-pill').boundingBox())!.x - (await tab('Three').boundingBox())!.x))).toBeLessThan(3);
    expect(await page.locator('.lg-tabbar[data-dragging]').count()).toBe(0);
    // Short words keep their width beside long text.
    expect(Math.max(...(await page.getByText(/^(Notes|3x5)$/).evaluateAll((e) => e.map((x) => x.getBoundingClientRect().height))))).toBeLessThan(26);
    await tab('One').click();
    for (let i = 0; i < 2; i++) { await page.getByText('Go', { exact: true }).click(); await page.getByText('Deep').waitFor(); await page.getByRole('button', { name: 'Back' }).click(); await tab('Two').click(); await page.getByText('Second').waitFor(); await tab('One').click(); }
    // Tapping the current tab returns to its first screen.
    await page.getByText('Go', { exact: true }).click();
    await page.getByText('Deep').waitFor();
    await tab('One').click();
    await page.getByRole('combobox', { name: 'Size' }).click();
    const menu = (await page.getByRole('listbox').boundingBox())!;
    expect([menu.x >= 10, menu.x + menu.width <= 383, menu.y >= 10, menu.y + menu.height <= 830]).toEqual([true, true, true, true]);
    expect(await page.getByRole('option', { selected: true }).textContent()).toBe('Size 2');
    await page.getByRole('option', { name: 'Size 20' }).click();
    await expect.poll(() => page.getByRole('combobox', { name: 'Size' }).textContent()).toBe('Size 20');
    expect(await page.locator('select').count()).toBe(0);
    await page.locator('.sw-scroll').first().evaluate((e) => { e.scrollTop = 1e6; });
    expect((await page.getByText('Row 29').boundingBox())!.y + 30).toBeLessThan((await page.locator('.lg-tabbar').boundingBox())!.y);
  });
});
