// Runs the PulseGlassDemo showcase app through the preview engine the way a user would.
import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { chromium, devices, webkit, type Browser, type Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { build } from 'vite';
import { PreviewServer } from '../../src/main/services/previewServer';
import { parseSwift } from '@preview/parser';
import type { PreviewConfig, ServerToIde } from '@shared/previewProtocol';

const ROOT = 'examples/PulseGlassDemo/PulseGlassDemo';
const names = (readdirSync(ROOT, { recursive: true }) as string[]).filter((f) => f.endsWith('.swift'));
const files = () => names.map((f) => parseSwift(f, readFileSync(`${ROOT}/${f}`, 'utf8')));
const config: PreviewConfig = { ios: 26, selected: 'app', colorScheme: 'light', dynamicType: 1, selectable: false, syncState: false, language: '', accessibility: false };
const messages: ServerToIde[] = [];
let server: PreviewServer;
let browser: Browser;
let page: Page;

const logs = (level: string) => messages.flatMap((m) => (m.type === 'log' && m.level === level ? [m.text.trim()] : []));
const last = () => messages.findLast((m) => m.type === 'rendered') as Extract<ServerToIde, { type: 'rendered' }> | undefined;
const show = async (patch: Partial<PreviewConfig> = {}) => {
  messages.length = 0;
  server.send({ type: 'restart' });
  server.send({ type: 'reset', files: files(), config: { ...config, ...patch }, assets: { colors: {}, images: {} } });
  await expect.poll(last).toBeDefined();
  if (last()!.error) throw new Error(last()!.error);
  return last()!;
};
const shot = (name: string) => page.screenshot({ path: `out/shots/demo-${name}.png`, animations: 'disabled' });

beforeAll(async () => {
  await build({ configFile: resolve('tests/visual/vite.preview.config.ts'), build: { outDir: resolve('out/demo-test') }, logLevel: 'error' });
  server = new PreviewServer({ assets: resolve('out/demo-test'), port: 5479, onMessage: (m) => messages.push(m), onLog: () => {}, onInfo: () => {} });
  await server.start();
  browser = await chromium.launch();
  page = await (await browser.newContext({ viewport: { width: 393, height: 852 }, deviceScaleFactor: 2, hasTouch: true })).newPage();
  page.setDefaultTimeout(5000);
  await page.goto(`${server.url('127.0.0.1')}&canvas&top=59&bottom=34`);
});
afterAll(async () => { await browser?.close(); server?.stop(); });

describe('PulseGlassDemo', () => {
  it('parses every file and finds every preview', async () => {
    const r = await show({ selected: 0 });
    expect(r.previews.map((p) => p.name).sort()).toEqual(['Card, dark', 'Chart', 'Preview 1', 'Preview 1', 'Preview 1', 'Preview 1', 'Preview 1', 'Ring', 'Today'].sort());
    for (let i = 0; i < r.previews.length; i++) {
      const one = await show({ selected: i });
      await page.waitForTimeout(250);
      await shot(`preview-${i}`);
      expect.soft([r.previews[i].name, one.unsupported, logs('error')]).toEqual([r.previews[i].name, [], []]);
    }
  });

  it('translates and mirrors every screen in Arabic', async () => {
    const strings = { Today: { ar: 'اليوم' }, Library: { ar: 'المكتبة' }, Settings: { ar: 'الإعدادات' }, Notifications: { ar: 'الإشعارات' }, Recent: { ar: 'الأخيرة' } };
    for (const ios of [26, 18] as const) {
      messages.length = 0;
      server.send({ type: 'restart' });
      server.send({ type: 'reset', files: files(), config: { ...config, ios, language: 'ar' }, assets: { colors: {}, images: {}, strings, sourceLanguage: 'en' } });
      await expect.poll(last).toBeDefined();
      expect([last()!.error, last()!.unsupported]).toEqual([undefined, []]);
      const tabs = await page.getByRole('tab').evaluateAll((els) => els.map((e) => [e.textContent, e.getBoundingClientRect().left] as const));
      expect(tabs.map(([t]) => t)).toEqual(['اليوم', 'المكتبة', 'الإعدادات']);
      expect(tabs[0][1]).toBeGreaterThan(tabs[2][1]);
      await shot(`rtl-${ios}-today`);
      await page.getByRole('tab', { name: 'المكتبة' }).click();
      await page.waitForTimeout(400);
      await shot(`rtl-${ios}-library`);
      await page.getByRole('tab', { name: 'الإعدادات' }).click();
      await page.waitForTimeout(400);
      await shot(`rtl-${ios}-settings`);
    }
  });

  it('works through a whole session: add, favourite, search, delete, reset and settings', async () => {
    const r = await show();
    expect(r.unsupported).toEqual([]);
    const tab = (name: string) => page.getByRole('tab', { name }).click();
    await shot('today');

    // Quick action and the week chart.
    await page.getByRole('button', { name: 'Start Cycle' }).click();
    await page.getByText('Quick Cycle').waitFor();
    expect(logs('print')).toEqual(['[Store] Added Quick Cycle']);
    await page.locator('.sw-scroll').first().evaluate((e) => { e.scrollTop = 9999; });
    await page.getByText('F', { exact: true }).click();
    await page.getByText('620 kcal').waitFor();
    await page.waitForTimeout(300);
    await shot('week');

    // Add a workout in the sheet. Save stays off until the title is long enough.
    await page.getByRole('button', { name: 'Add' }).click();
    const save = page.getByRole('button', { name: 'Save' });
    expect(await save.isDisabled()).toBe(true);
    await expect.poll(() => page.evaluate(() => document.activeElement?.getAttribute('placeholder'))).toBe('Title');
    await page.getByPlaceholder('Title').fill('Hill Sprints');
    await page.getByRole('combobox', { name: 'Activity' }).click();
    await page.getByRole('option', { name: 'Strength' }).click();
    await page.getByRole('button', { name: 'Increment' }).click();
    await page.getByText('Intensity 3').waitFor();
    await page.waitForTimeout(400);
    await shot('add');
    await save.click();
    await expect.poll(() => page.getByPlaceholder('Title').count()).toBe(0);
    expect(logs('print').at(-1)).toBe('[Store] Added Hill Sprints');

    // Library: sections, search, empty state, detail, favourite, delete.
    await tab('Library');
    expect(logs('print').at(-1)).toBe('Tab today -> library');
    await page.waitForTimeout(350);
    await shot('library');
    const search = page.getByPlaceholder('Search workouts');
    await search.fill('zzz');
    await page.getByText(/No Results/).waitFor();
    await shot('empty');
    await search.fill('hill');
    await expect.poll(() => page.getByText('River Loop').count()).toBe(0);
    await page.getByText('Hill Sprints').first().click();
    await page.getByRole('button', { name: 'Add to Favorites' }).click();
    await page.getByRole('button', { name: 'Remove Favorite' }).waitFor();
    await page.waitForTimeout(350);
    await shot('detail');
    await page.getByRole('button', { name: 'Delete Workout' }).click();
    await page.waitForTimeout(300);
    await shot('confirm');
    await page.getByRole('alertdialog').getByRole('button', { name: 'Delete' }).click();
    await page.getByRole('heading', { name: 'Library' }).waitFor();
    expect(await page.getByText('Hill Sprints').count()).toBe(0);
    await search.fill('');
    await page.getByText('Leg Day').first().click();
    await page.getByText('Deadlifts: 3x5').waitFor();
    await page.getByRole('button', { name: 'Add to Favorites' }).click();
    await page.getByRole('button', { name: 'Library' }).click();
    await page.getByRole('radio', { name: 'Favorites' }).click();
    await expect.poll(() => page.getByText('River Loop').count()).toBe(0);
    await page.waitForTimeout(350);
    await shot('favorites');
    await page.getByRole('button', { name: 'More' }).click();
    await page.getByText('Reset Data').click();
    // A menu that stays behind as an invisible layer would block the whole app.
    await expect.poll(() => page.locator('.sw-scrim, .sw-menu').count()).toBe(0);
    await page.getByRole('alertdialog').getByRole('button', { name: 'Reset' }).click();
    expect(logs('print').at(-1)).toBe('[Store] Reset');

    // Settings: bindings into both kinds of observable object, and state shared between tabs.
    await tab('Settings');
    await page.getByPlaceholder('Name').fill('Sam');
    await page.getByRole('button', { name: 'orange' }).click();
    await page.getByRole('switch').click();
    expect(await page.getByRole('slider').last().isDisabled()).toBe(true);
    await page.getByRole('slider').first().fill('3000');
    await page.getByText('3000 kcal').waitFor();
    await page.getByText('54%').waitFor();
    await page.getByRole('button', { name: 'About PulseGlass' }).click();
    await page.getByText('Last action: Reset').waitFor();
    await page.waitForTimeout(400);
    await shot('about');
    await page.getByRole('button', { name: 'Done' }).click();
    await tab('Today');
    await page.getByText('Hello, Sam').waitFor();
    await page.waitForTimeout(400);
    await shot('today-orange');
    expect(logs('error')).toEqual([]);
  });

  it('renders every tab in each iOS version and appearance', async () => {
    for (const ios of [17, 18, 26] as const) for (const colorScheme of ['light', 'dark'] as const) {
      const r = await show({ ios, colorScheme });
      expect([ios, r.unsupported]).toEqual([ios, []]);
      for (const name of ['Today', 'Library', 'Settings']) {
        await page.getByRole('tab', { name }).click();
        await page.getByRole('heading', { name }).waitFor();
        await page.waitForTimeout(250);
        await shot(`${ios}-${colorScheme}-${name}`);
      }
      expect(logs('error')).toEqual([]);
    }
  });

  it('works in Safari as an iPhone 14 Pro over the network', async () => {
    const lan = server.networks[0]?.address ?? '127.0.0.1';
    const base = `http://${lan}:${server.port}`;
    expect((await fetch(`${base}/health`)).status).toBe(200);
    await show();
    const safari = await webkit.launch();
    const phone = await (await safari.newContext({ ...devices['iPhone 14 Pro'] })).newPage();
    const errors: string[] = [];
    phone.on('pageerror', (e) => errors.push(e.message));
    phone.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    await phone.goto(`${base}/preview?token=${server.token}`);
    await phone.getByText('Hello, Alex').waitFor();
    expect(await (await fetch(`${base}/health`)).json()).toMatchObject({ status: 'ok', clients: 1 });
    // A live edit reaches the phone and keeps its state.
    await phone.getByRole('button', { name: 'Start Run' }).tap();
    await phone.getByText('Quick Run').waitFor();
    const file = names.find((f) => f.endsWith('TodayView.swift'))!;
    server.send({ type: 'file', file: parseSwift(file, readFileSync(`${ROOT}/${file}`, 'utf8').replace('Text("Recent")', 'Text("Latest")')), sentAt: Date.now() });
    await phone.getByText('Latest').waitFor();
    expect(await phone.getByText('Quick Run').count()).toBeGreaterThan(0);
    await phone.getByRole('tab', { name: 'Library' }).tap();
    await phone.getByText('Leg Day').first().tap();
    await phone.getByText('Deadlifts: 3x5').waitFor();
    await phone.waitForTimeout(400);
    await phone.screenshot({ path: 'out/shots/demo-safari.png' });
    expect(errors).toEqual([]);
    await safari.close();
  });

  it('maps every selectable view to its exact source', async () => {
    const sources = new Map(names.map((f) => [f, readFileSync(`${ROOT}/${f}`, 'utf8')]));
    await show({ selectable: true });
    const marks = await page.evaluate(() => [...document.querySelectorAll<HTMLElement>('[data-s]')].map((e) => ({ file: e.dataset.file!, s: Number(e.dataset.s), z: Number(e.dataset.z), kind: e.dataset.kind! })));
    expect(marks.length).toBeGreaterThan(60);
    for (const m of marks) {
      const text = sources.get(m.file)!.slice(m.s, m.z);
      // A modifier's range covers the view it applies to and ends with its own call.
      if (m.kind.startsWith('.')) expect(text).toContain(m.kind.slice(1));
      else if (!m.kind.startsWith('_')) expect([m.kind, text.slice(0, m.kind.length)]).toEqual([m.kind, m.kind]);
      expect(text.trim()).toBe(text);
    }
  });
});

describe('hostile edits', () => {
  it('never crashes or hangs on half-typed code', () => {
    let seed = 7;
    const random = (n: number) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed % n; };
    let failed = 0;
    const started = Date.now();
    for (let i = 0; i < 1500; i++) {
      const src = readFileSync(`${ROOT}/${names[random(names.length)]}`, 'utf8');
      const [a, b] = [random(src.length), random(src.length)].sort((x, y) => x - y);
      const broken = [
        () => src.slice(0, a), () => src.slice(a), () => src.slice(0, a) + src.slice(b), () => src.slice(0, a) + src.slice(b) + src.slice(a, b),
        () => `${src.slice(0, a)}/* ${src.slice(a)}`, () => src.slice(0, a) + ['{', '}', '(', ')', '"', '"'.repeat(3), '\\(', '//', '#', '@', '.', ',', '<', '?'][random(14)] + src.slice(a),
        () => { const lines = src.split('\n'); lines.splice(random(lines.length), 1 + random(4)); return lines.join('\n'); },
      ][random(7)]();
      try { parseSwift('x.swift', broken); } catch (e: any) {
        failed++;
        // Only a located syntax error is acceptable; anything else is a bug in the parser.
        expect([e.constructor.name, typeof e.offset, e.offset >= 0 && e.offset <= broken.length, i]).toEqual([e.constructor.name, 'number', true, i]);
      }
    }
    expect(failed).toBeGreaterThan(300);
    expect(Date.now() - started).toBeLessThan(30_000);
  });

  it('keeps the last good screen while the code is broken', async () => {
    await show();
    const file = names.find((f) => f.endsWith('TodayView.swift'))!;
    const src = readFileSync(`${ROOT}/${file}`, 'utf8');
    // Valid syntax, but fails while running.
    server.send({ type: 'file', file: parseSwift(file, src.replace('Text("Recent")', 'Text(week[99].description)')), sentAt: Date.now() });
    await expect.poll(() => last()?.error ?? '').toContain('out of range');
    expect(await page.getByText('Hello, Alex').count()).toBe(1);
    server.send({ type: 'file', file: parseSwift(file, src), sentAt: Date.now() });
    await expect.poll(() => last()?.error).toBeUndefined();
  });
});
