// Runs Lumen, a photo and film journal built for iOS 26, through the preview engine. It is heavy on visuals:
// photos, a video, mesh and angular gradients, masks, keyframe and scroll animations, and Liquid Glass.
import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { chromium, devices, webkit, type Browser, type Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { build } from 'vite';
import { PreviewServer } from '../../src/main/services/previewServer';
import { parseSwift } from '@preview/parser';
import type { PreviewAssets, PreviewConfig, ServerToIde } from '@shared/previewProtocol';

const ROOT = 'tests/fixtures/Lumen/Lumen';
const files = () => (readdirSync(ROOT, { recursive: true }) as string[]).filter((f) => f.endsWith('.swift')).map((f) => parseSwift(f.split('\\').join('/'), readFileSync(`${ROOT}/${f}`, 'utf8')));
function assets(): PreviewAssets {
  const images: Record<string, string> = {};
  for (const d of readdirSync(`${ROOT}/Assets.xcassets`).filter((x) => x.endsWith('.imageset'))) {
    const f = JSON.parse(readFileSync(`${ROOT}/Assets.xcassets/${d}/Contents.json`, 'utf8')).images.find((i: any) => i.filename)?.filename;
    if (f) images[d.replace('.imageset', '')] = `data:image/jpeg;base64,${readFileSync(`${ROOT}/Assets.xcassets/${d}/${f}`).toString('base64')}`;
  }
  return { colors: {}, images, bundle: { 'sunrise.mp4': resolve(`${ROOT}/sunrise.mp4`) } };
}
const config: PreviewConfig = { ios: 26, selected: 'app', colorScheme: 'light', dynamicType: 1, selectable: false, syncState: false, language: '', accessibility: false };
const messages: ServerToIde[] = [];
let server: PreviewServer;
let browser: Browser;
let page: Page;

const show = async (patch: Partial<PreviewConfig> = {}) => {
  messages.length = 0;
  server.send({ type: 'reset', files: files(), config: { ...config, ...patch }, assets: assets() });
  server.send({ type: 'restart' });
  await expect.poll(() => messages.filter((m) => m.type === 'rendered').length).toBeGreaterThan(0);
  const last = messages.findLast((m) => m.type === 'rendered') as Extract<ServerToIde, { type: 'rendered' }>;
  expect([last.error, last.unsupported]).toEqual([undefined, []]);
};
const errors = () => messages.flatMap((m) => (m.type === 'log' && m.level === 'error' ? [m.text] : []));
const shot = (name: string) => page.screenshot({ path: `out/shots/lumen-${name}.png` });
const box = async (selector: string) => (await page.locator(selector).first().boundingBox())!;

beforeAll(async () => {
  await build({ configFile: resolve('tests/visual/vite.preview.config.ts'), build: { outDir: resolve('out/lumen-test') }, logLevel: 'error' });
  server = new PreviewServer({ assets: resolve('out/lumen-test'), port: 5485, onMessage: (m) => messages.push(m), onLog: () => {}, onInfo: () => {} });
  await server.start();
  browser = await chromium.launch();
  page = await (await browser.newContext({ viewport: { width: 402, height: 874 } })).newPage();
  page.setDefaultTimeout(5000);
  await page.goto(`${server.url('127.0.0.1')}&canvas&top=62&bottom=34`);
});
afterAll(async () => { await browser?.close(); server?.stop(); });

describe('Lumen', () => {
  it('serves bundle files only with the link secret, in parts', async () => {
    await show();
    const url = `http://127.0.0.1:${server.port}/bundle/sunrise.mp4`;
    expect((await fetch(url)).status).toBe(404);
    const token = new URL(server.url('127.0.0.1')).searchParams.get('token')!;
    const part = await fetch(`${url}?token=${token}`, { headers: { range: 'bytes=0-99' } });
    expect([part.status, part.headers.get('content-type'), (await part.arrayBuffer()).byteLength]).toEqual([206, 'video/mp4', 100]);
    expect((await fetch(`http://127.0.0.1:${server.port}/bundle/..%2F..%2Fpackage.json?token=${token}`)).status).toBe(404);
  });

  it('plays the film, fills the hero and scrolls through the featured photos', async () => {
    await show();
    // The hero is as tall as its content, even inside a scroll view, and the film plays muted.
    await page.getByText('Chase the first light').waitFor();
    expect((await box('.sw-video')).height).toBeGreaterThan(400);
    // The content runs up to the top of the screen, and the large title keeps its place over it.
    expect([(await box('.sw-video')).y, (await box('h1.sw-title')).y]).toEqual([0, 116]);
    await expect.poll(() => page.locator('video').evaluate((v: HTMLVideoElement) => v.currentTime), { timeout: 8000 }).toBeGreaterThan(0.5);
    expect(await page.locator('video').evaluate((v: HTMLVideoElement) => v.muted)).toBe(true);
    await page.getByRole('button', { name: 'Unmute' }).click();
    await expect.poll(() => page.locator('video').evaluate((v: HTMLVideoElement) => v.muted)).toBe(false);
    await shot('discover');

    // Cards are 4/5 of the scroll view wide, snap into place, and the ones beside shrink.
    const strip = page.locator('.sw-scroll[data-snap]');
    const cards = strip.locator('[data-target]');
    expect(Math.round((await cards.first().boundingBox())!.width)).toBe(Math.round((402 - 32 - 4 * 14) / 5 * 4 + 3 * 14));
    const scaled = () => cards.nth(1).evaluate((e) => (e.querySelector('[style*="transform"]') as HTMLElement | null)?.style.transform ?? '');
    await expect.poll(scaled).toContain('scale(0.9)');
    await strip.evaluate((e) => e.scrollBy({ left: 150, behavior: 'instant' }));
    await expect.poll(() => strip.evaluate((e) => Math.round(e.scrollLeft))).toBe(Math.round((await cards.nth(1).boundingBox())!.x - 16 + (await strip.evaluate((e) => e.scrollLeft))));
    expect(await page.locator('[style*="angular"], [style*="conic-gradient"]').count()).toBeGreaterThan(2);

    // The wheel over a carousel scrolls the page, in both directions.
    const pageScroll = () => page.locator('.sw-scroll').first().evaluate((e) => Math.round(e.scrollTop));
    const card = (await cards.nth(1).boundingBox())!;
    await page.mouse.move(card.x + 40, card.y + 100);
    await page.mouse.wheel(0, 120);
    await expect.poll(pageScroll).toBeGreaterThan(60);
    await page.mouse.move(card.x + 40, (await cards.nth(1).boundingBox())!.y + 100);
    await page.mouse.wheel(0, -400);
    await expect.poll(pageScroll).toBe(0);
    // Scrolling down shrinks the tab bar and puts the mini player beside it; a tap brings it back.
    await page.mouse.move(200, 500);
    await page.mouse.wheel(0, 400);
    await page.locator('[data-min]').waitFor();
    await shot('minimized');
    await page.getByRole('tab', { name: 'Discover' }).click();
    await expect.poll(() => page.locator('[data-min]').count()).toBe(0);
    expect(errors()).toEqual([]);
  });

  it('opens a photo with glass controls, transitions and a share sheet', async () => {
    await show();
    await page.getByRole('tab', { name: 'Photos' }).click();
    await page.locator('[data-asset="meadow"]').first().click();
    await page.getByRole('button', { name: 'Info' }).click();
    await page.getByText('Tuscany').waitFor();
    // Glass that is closer than the container's spacing flows together.
    expect(await page.locator('.lg-union').count()).toBeGreaterThan(0);
    // Hiding the panel plays its transition backwards before it goes.
    await page.getByRole('button', { name: 'Hide Info' }).click();
    const leaving = page.locator('[inert]', { hasText: 'Tuscany' });
    await leaving.waitFor();
    await page.waitForTimeout(120);
    await shot('leaving');
    await expect.poll(() => leaving.count()).toBe(0);
    await page.getByRole('button', { name: 'Info' }).click();
    await page.getByText('Tuscany').waitFor();
    await page.getByRole('button', { name: 'Favorite' }).click();
    await page.getByRole('button', { name: 'Unfavorite' }).waitFor();
    await page.getByRole('button', { name: 'Share' }).click();
    await page.getByRole('dialog', { name: 'Share' }).getByText('https://example.com/meadow').waitFor();
    await shot('share');
    await page.getByRole('dialog', { name: 'Share' }).getByRole('button', { name: 'Close' }).click();
    // The back button is named after the page it returns to, as VoiceOver reads it.
    await page.locator('.lg-back button').click();
    // The favourite shows on the grid.
    await expect.poll(() => page.locator('[data-symbol="heart.fill"]').count()).toBe(1);
    expect(errors()).toEqual([]);
  });

  it('plays music over a mesh gradient with a bouncing equalizer', async () => {
    await show();
    await page.getByRole('tab', { name: 'Listen' }).click();
    // The cover takes its natural size before the spacers share what is left, shrinking only as much as the screen needs.
    await expect.poll(async () => (await box('[data-asset="cover-tide"]')).width).toBeGreaterThan(240);
    expect(await page.locator('[style*="data:image/png"]').count()).toBeGreaterThan(0);
    const bars = () => page.locator('[data-kind="Capsule"], .sw-screen svg').evaluateAll(() => [...document.querySelectorAll('[style*="scale"]')].map((e) => (e as HTMLElement).style.transform).join());
    await page.getByRole('button', { name: 'Play' }).last().click();
    const before = await bars();
    await expect.poll(bars).not.toBe(before);
    await page.getByRole('button', { name: 'Next' }).click();
    await page.getByText('Ember Lines').first().waitFor();
    // A new identity replaces the cover: the old one fades out over the new one.
    await page.locator('[inert] [data-asset="cover-tide"]').waitFor({ state: 'attached' });
    await expect.poll(() => page.locator('[inert] [data-asset="cover-tide"]').count()).toBe(0);
    await shot('listen');
    expect(errors()).toEqual([]);
  });

  it('masks text with a photo and searches from the bottom of the screen', async () => {
    await show();
    await page.getByRole('tab', { name: 'Search' }).click();
    await expect.poll(() => page.locator('[style*="mask-image"]').count()).toBeGreaterThan(0);
    // On iOS 26 the search field replaces the tab bar.
    const field = page.getByPlaceholder('Places and photos');
    expect((await field.boundingBox())!.y).toBeGreaterThan(780);
    await field.fill('fjord');
    await expect.poll(() => page.getByText('Golden Hour').count()).toBe(0);
    await page.getByText('Night Fjord').waitFor();
    await page.getByRole('button', { name: 'Clear Text' }).click();
    await page.getByText('Golden Hour').waitFor();
    await shot('search');
    expect(errors()).toEqual([]);
  });

  it('looks right in dark mode and plays in Safari', async () => {
    await show({ colorScheme: 'dark' });
    await page.getByText('Chase the first light').waitFor();
    await page.getByRole('tab', { name: 'Search' }).click();
    await shot('dark');
    expect(errors()).toEqual([]);
    const safari = await webkit.launch();
    try {
      const phone = await (await safari.newContext({ ...devices['iPhone 14 Pro'] })).newPage();
      const problems: string[] = [];
      phone.on('pageerror', (e) => problems.push(e.message));
      await phone.goto(server.url('127.0.0.1'));
      await show();
      await expect.poll(() => phone.locator('video').evaluate((v: HTMLVideoElement) => v.currentTime), { timeout: 8000 }).toBeGreaterThan(0.5);
      await phone.getByRole('tab', { name: 'Listen' }).tap();
      await phone.getByRole('button', { name: 'Play' }).last().tap();
      await phone.getByRole('button', { name: 'Pause' }).last().waitFor();
      await phone.screenshot({ path: 'out/shots/lumen-iphone.png' });
      expect(problems).toEqual([]);
    } finally {
      await safari.close();
    }
  });
});
