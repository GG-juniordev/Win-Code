// Runs Atlas, a travel planner, through the preview engine the way a user would. It leans on language and
// SwiftUI features PulseGlassDemo does not use: Codable, actors, streams, property wrappers, Canvas and more.
import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { chromium, devices, webkit, type Browser, type Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { build } from 'vite';
import { PreviewServer } from '../../src/main/services/previewServer';
import { parseSwift } from '@preview/parser';
import { readStore } from '@preview/storekit';
import type { PreviewConfig, ServerToIde } from '@shared/previewProtocol';

const ROOT = 'tests/fixtures/Atlas/Atlas';
const read = (f: string) => readFileSync(`${ROOT}/${f}`, 'utf8');
const names = (readdirSync(ROOT, { recursive: true }) as string[]).filter((f) => f.endsWith('.swift')).map((f) => f.replace(/\\/g, '/'));
const config: PreviewConfig = { ios: 26, selected: 'app', colorScheme: 'light', dynamicType: 1, selectable: false, syncState: false, language: '', accessibility: false };
const messages: ServerToIde[] = [];
let server: PreviewServer;
let browser: Browser;
let page: Page;

const logs = (level: string) => messages.flatMap((m) => (m.type === 'log' && m.level === level ? [m.text.trim()] : []));
const last = () => messages.findLast((m) => m.type === 'rendered') as Extract<ServerToIde, { type: 'rendered' }> | undefined;
/** Starts the app. `swap` replaces text in its source first. */
const show = async (patch: Partial<PreviewConfig> = {}, swap: [string, string] = ['', ''], strings = {}) => {
  messages.length = 0;
  server.send({ type: 'resetPurchases' });
  const files = names.map((f) => parseSwift(f, read(f).replace(...swap)));
  server.send({ type: 'reset', files, config: { ...config, ...patch }, assets: { colors: {}, images: {}, store: readStore(JSON.parse(read('Store.storekit'))), strings, sourceLanguage: 'en' } });
  server.send({ type: 'restart' });
  await expect.poll(last).toBeDefined();
  expect([last()!.error, last()!.unsupported]).toEqual([undefined, []]);
};
const shot = (name: string) => page.screenshot({ path: `out/shots/atlas-${name}.png`, animations: 'disabled' });
const screen = () => page.locator('.sw-screen').innerText();
const tab = (name: string) => page.getByRole('tab', { name }).click();

beforeAll(async () => {
  await build({ configFile: resolve('tests/visual/vite.preview.config.ts'), build: { outDir: resolve('out/atlas-test') }, logLevel: 'error' });
  server = new PreviewServer({ assets: resolve('out/atlas-test'), port: 5489, onMessage: (m) => messages.push(m), onLog: () => {}, onInfo: () => {} });
  await server.start();
  browser = await chromium.launch();
  page = await (await browser.newContext({ viewport: { width: 393, height: 852 }, deviceScaleFactor: 2 })).newPage();
  page.setDefaultTimeout(5000);
  await page.goto(`${server.url('127.0.0.1')}&canvas&top=59&bottom=34`);
});
afterAll(async () => { await browser?.close(); server?.stop(); });

describe('Atlas', () => {
  it('survives a full session', async () => {
    await show();
    // JSON through an actor, sorted by date, with automatic plurals and measured cards.
    await page.getByText('Next up: Rome').waitFor();
    expect(logs('print')).toContain('Loaded 3 trips, request 1');
    await expect.poll(screen).toMatch(/Rome[^]*5 stops[^]*Kyoto[^]*3 stops[^]*Lima[^]*1 stop\n[^]*Cards measured/);
    // The countdown runs by itself.
    const before = await screen();
    await expect.poll(screen, { timeout: 3000 }).not.toBe(before);
    await shot('trips');

    // A picker inside a menu sorts by budget.
    await page.getByRole('button', { name: 'Sort' }).click();
    expect(await page.getByRole('menuitemradio', { checked: true }).textContent()).toBe('Date');
    await shot('sort');
    await page.getByRole('menuitemradio', { name: 'Budget' }).click();
    await expect.poll(screen).toMatch(/Kyoto\n[^]*Lima\n[^]*Italy/);
    expect(await page.locator('.sw-scrim').count()).toBe(0);

    await page.getByPlaceholder('City or country').fill('per');
    await expect.poll(() => page.getByText('Kyoto').count()).toBe(0);
    await page.getByPlaceholder('City or country').fill('');

    // Detail: values written through a binding, a custom subscript and a custom toggle style.
    await page.getByText('Italy').click();
    await page.getByText('477 km from Milan').waitFor();
    await page.getByText('€42.50').waitFor();
    await page.getByText('2.5', { exact: true }).waitFor();
    await page.getByText('Vatican Museums').click();
    await page.getByText('€67.50').waitFor();
    await page.getByText('60%').waitFor();
    await page.getByLabel('2 stars').click();
    await expect.poll(() => page.locator('[data-symbol="star.fill"]').count()).toBe(2);
    await shot('detail');

    // The postcard follows the pointer and springs back.
    const card = page.getByText('477 km from Milan');
    const at = (await card.boundingBox())!;
    await page.mouse.move(at.x + 40, at.y - 40);
    await page.mouse.down();
    await page.mouse.move(at.x + 100, at.y - 20, { steps: 6 });
    expect((await card.boundingBox())!.x - at.x).toBeGreaterThan(40);
    await page.mouse.up();
    await expect.poll(async () => Math.round((await card.boundingBox())!.x - at.x)).toBe(0);

    await page.getByRole('button', { name: 'Food' }).click();
    await expect.poll(() => page.getByText('Colosseum').count()).toBe(0);
    await page.getByText('Plan day 1').click();
    await page.getByText('Back to All Trips').click();
    await page.getByRole('heading', { name: 'Atlas' }).waitFor();
    // The small title of a scrolled page must not stay behind.
    expect(await page.locator('[data-scrolled]').count()).toBe(0);

    // A new trip, then delete it with a long press menu.
    await page.getByRole('button', { name: 'New Trip' }).click();
    expect(await page.getByRole('button', { name: 'Add' }).isDisabled()).toBe(true);
    await page.getByPlaceholder('City').last().fill('Oslo');
    await page.getByRole('button', { name: 'Increment' }).click();
    await page.getByText('4 days').last().waitFor();
    await page.getByText('About €150 per day').waitFor();
    await page.getByRole('button', { name: 'Add' }).click();
    const oslo = page.getByText('Oslo', { exact: true }).last();
    await oslo.scrollIntoViewIfNeeded();
    await oslo.click({ button: 'right' });
    await page.getByText('Delete').click();
    await expect.poll(() => page.getByText('Somewhere').count()).toBe(0);

    // Hand-drawn chart, decimals without rounding noise, and a property wrapper that limits its value.
    await tab('Spending');
    await page.getByText('Total €159.40').waitFor();
    expect(await page.locator('.sw-screen svg path[transform]').count()).toBe(5);
    for (let i = 0; i < 2; i++) await page.getByText('Faster').click();
    await page.getByText('pace 10 (limit)').waitFor();
    for (let i = 0; i < 2; i++) await page.getByText('Slower').click();
    await page.getByText('2 travelers, pace 2').waitFor();
    await shot('spending');

    await tab('Pro');
    await page.getByRole('button', { name: 'Unlock for $9.99' }).click();
    await page.getByRole('dialog', { name: 'App Store purchase' }).getByRole('button', { name: 'Purchase' }).click();
    await page.getByText('You have Atlas Pro').waitFor();
    await shot('pro');
    expect(logs('error')).toEqual([]);
  });

  it('shows why loading failed', async () => {
    await show({}, ['"cost": 39.9, ', '']);
    await page.getByText('No Trips').waitFor();
    await page.getByText('The trips could not be read: The data couldn’t be read because it is missing.').waitFor();
    await page.getByRole('button', { name: 'Try Again' }).waitFor();
    expect(logs('error')).toEqual([]);
  });

  it('speaks Italian', async () => {
    await show({ language: 'it' }, undefined, { Trips: { it: 'Viaggi' }, 'Next up: %@': { it: 'Prossimo: %@' }, '%@ days': { it: { one: '%lld giorno', other: '%lld giorni' } } });
    await page.getByText('Prossimo: Rome').waitFor();
    await page.getByText('4 giorni').waitFor();
    await page.getByRole('tab', { name: 'Viaggi' }).waitFor();
    expect(logs('error')).toEqual([]);
  });

  it('looks right in iOS 18 and dark mode', async () => {
    for (const patch of [{ ios: 18 }, { colorScheme: 'dark' }] as Partial<PreviewConfig>[]) {
      await show(patch);
      await page.getByText('Next up: Rome').waitFor();
      await page.waitForTimeout(300);
      await shot(`trips-${patch.ios ?? 'dark'}`);
      await tab('Spending');
      await page.getByText('Total €159.40').waitFor();
      await shot(`spending-${patch.ios ?? 'dark'}`);
      expect(logs('error')).toEqual([]);
    }
  });

  it('works in Safari on an iPhone', async () => {
    const safari = await webkit.launch();
    try {
      const phone = await (await safari.newContext({ ...devices['iPhone 14 Pro'] })).newPage();
      const problems: string[] = [];
      phone.on('pageerror', (e) => problems.push(e.message));
      await phone.goto(server.url('127.0.0.1'));
      await show();
      await phone.getByText('Kyoto', { exact: true }).tap();
      await phone.getByText('Fushimi Inari').tap();
      await phone.getByText('33%').waitFor();
      await phone.getByRole('tab', { name: 'Spending' }).tap();
      await phone.getByText('76.5', { exact: true }).waitFor();
      await phone.screenshot({ path: 'out/shots/atlas-iphone.png' });
      expect(problems).toEqual([]);
    } finally {
      await safari.close();
    }
  });
});
