// Uses every SwiftUI control in both designs, and makes sure none of them is a browser widget or leaves the screen.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { chromium, devices, webkit, type Browser, type Locator, type Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { build } from 'vite';
import { PreviewServer } from '../../src/main/services/previewServer';
import { parseSwift } from '@preview/parser';
import type { PreviewConfig, ServerToIde } from '@shared/previewProtocol';

const config: PreviewConfig = { ios: 26, selected: 0, colorScheme: 'light', dynamicType: 1, selectable: false, syncState: false, language: '', accessibility: false };
const messages: ServerToIde[] = [];
let server: PreviewServer;
let browser: Browser;
let page: Page;

const show = async (patch: Partial<PreviewConfig> = {}) => {
  messages.length = 0;
  server.send({ type: 'reset', files: [parseSwift('Controls.swift', readFileSync('tests/fixtures/Controls.swift', 'utf8'))], config: { ...config, ...patch }, assets: { colors: {}, images: {} } });
  server.send({ type: 'restart' });
  await expect.poll(() => messages.filter((m) => m.type === 'rendered').length).toBeGreaterThan(0);
  const last = messages.findLast((m) => m.type === 'rendered') as Extract<ServerToIde, { type: 'rendered' }>;
  expect([last.error, last.unsupported]).toEqual([undefined, []]);
  await page.waitForTimeout(200);
};
const errors = () => messages.flatMap((m) => (m.type === 'log' && m.level === 'error' ? [m.text] : []));
/** Waits until a pop-up has its place, and checks that all of it is on the screen. */
const inside = async (p: Page, panel: Locator) => {
  await panel.waitFor();
  expect(await panel.evaluate((e) => Boolean(e.closest('.sw-screen')))).toBe(true);
  await p.waitForTimeout(300);
  const r = (await panel.boundingBox())!;
  const { width, height } = p.viewportSize()!;
  expect([r.x >= 0, r.y >= 0, r.x + r.width <= width, r.y + r.height <= height]).toEqual([true, true, true, true]);
};
const outside = (p: Page) => p.mouse.click(5, p.viewportSize()!.height - 5);

beforeAll(async () => {
  await build({ configFile: resolve('tests/visual/vite.preview.config.ts'), build: { outDir: resolve('out/controls-test') }, logLevel: 'error' });
  server = new PreviewServer({ assets: resolve('out/controls-test'), port: 5487, onMessage: (m) => messages.push(m), onLog: () => {}, onInfo: () => {} });
  await server.start();
  browser = await chromium.launch();
  page = await (await browser.newContext({ viewport: { width: 393, height: 852 }, timezoneId: 'UTC' })).newPage();
  page.setDefaultTimeout(5000);
  await page.goto(`${server.url('127.0.0.1')}&canvas&top=59&bottom=34`);
});
afterAll(async () => { await browser?.close(); server?.stop(); });

describe('controls', () => {
  it.each([[26, 'light'], [26, 'dark'], [18, 'light'], [17, 'dark']] as const)('work on iOS %s in %s mode', async (ios, colorScheme) => {
    await show({ ios, colorScheme });
    const dialog = page.getByRole('dialog');

    // Compact date picker: choose a day, switch months, spin to another year, dismiss outside.
    await page.getByRole('button', { name: 'Start, Dec 9, 2026' }).click();
    await inside(page, dialog);
    await dialog.getByRole('button', { name: 'Tuesday, December 15, 2026' }).click();
    await page.getByRole('button', { name: 'Start, Dec 15, 2026' }).waitFor();
    await dialog.getByRole('button', { name: 'Next Month' }).click();
    await dialog.getByRole('button', { name: 'January 2027' }).click();
    await dialog.getByRole('spinbutton', { name: 'Year' }).press('ArrowDown');
    await dialog.getByRole('button', { name: 'January 2028' }).click();
    await dialog.getByRole('button', { name: 'Saturday, January 1, 2028' }).click();
    await page.getByRole('button', { name: 'Start, Jan 1, 2028' }).waitFor();
    await outside(page);
    await expect.poll(() => dialog.count()).toBe(0);

    // Dates before the allowed range can't be chosen.
    await page.getByRole('button', { name: 'Departure, Jan 1, 2028' }).click();
    await dialog.getByRole('button', { name: 'January 2028' }).click();
    await dialog.getByRole('spinbutton', { name: 'Year' }).press('PageUp');
    await dialog.getByRole('button', { name: 'January 2026' }).click();
    expect(await dialog.getByRole('button', { name: 'Thursday, January 15, 2026' }).isDisabled()).toBe(true);
    await page.keyboard.press('Escape');

    // Time wheels.
    await page.getByRole('button', { name: /^Alarm/ }).click();
    await inside(page, dialog);
    await dialog.getByRole('spinbutton', { name: 'Alarm, AM or PM' }).press('ArrowDown');
    await dialog.getByRole('spinbutton', { name: 'Alarm, minute' }).press('ArrowDown');
    await page.getByRole('button', { name: 'Alarm, 10:02 PM' }).waitFor();
    await page.keyboard.press('Escape');

    // Stepper, switch and menu picker.
    await page.getByRole('button', { name: 'Increment' }).first().click();
    await page.getByText('4 days').waitFor();
    await page.getByRole('switch').click();
    expect(await page.getByRole('switch').getAttribute('aria-checked')).toBe('false');
    await page.getByRole('combobox', { name: 'Seat' }).click();
    await inside(page, page.getByRole('listbox'));
    await page.getByRole('option', { name: 'Aisle' }).click();

    // The segmented picker shows the same value, and can be tapped or slid.
    const seat = page.getByRole('radiogroup', { name: 'Seat' });
    expect(await seat.getByRole('radio', { checked: true }).textContent()).toBe('Aisle');
    await seat.scrollIntoViewIfNeeded();
    const [a, b] = [(await seat.getByRole('radio').nth(2).boundingBox())!, (await seat.getByRole('radio').nth(0).boundingBox())!];
    await page.mouse.move(a.x + 20, a.y + 10);
    await page.mouse.down();
    await page.mouse.move(b.x + 20, b.y + 10, { steps: 8 });
    await page.mouse.up();
    await expect.poll(() => page.getByRole('combobox', { name: 'Seat' }).textContent()).toBe('Window');

    // Colour: grid, then sliders.
    await page.getByRole('button', { name: /^Accent/ }).click();
    await inside(page, dialog);
    await dialog.getByRole('button', { name: '#FF4015' }).click();
    await page.getByRole('button', { name: 'Accent, #FF4015' }).waitFor();
    await dialog.getByRole('radio', { name: 'Sliders' }).click();
    await dialog.getByRole('slider', { name: 'Green' }).press('ArrowRight');
    await page.getByRole('button', { name: 'Accent, #FF4115' }).waitFor();
    await dialog.getByRole('radio', { name: 'Spectrum' }).click();
    await dialog.getByRole('application').click({ position: { x: 1, y: 115 } });
    await expect.poll(() => dialog.locator('footer').textContent()).toMatch(/^#F[EF]0[0-9A-F]0[01]$/);
    await dialog.getByRole('button', { name: 'Close' }).click();

    // Slider: drag in steps, with editing reported while the finger is down; then keys.
    const slider = page.getByRole('slider').first();
    await slider.scrollIntoViewIfNeeded();
    const thumb = (await page.locator('.sw-slider > span').first().boundingBox())!;
    await page.mouse.move(thumb.x + thumb.width / 2, thumb.y + thumb.height / 2);
    await page.mouse.down();
    await page.mouse.move(thumb.x + 120, thumb.y + 10, { steps: 6 });
    await page.getByText(/\d00 euros.*, editing/).waitFor();
    await page.mouse.up();
    await expect.poll(() => page.getByText(', editing').count()).toBe(0);
    await slider.press('End');
    await page.getByText('5000 euros').waitFor();

    // Alerts, action sheets, sheets and menus.
    for (const [open, close] of [['Alert', 'Keep'], ['Options', 'Back']]) {
      await page.getByRole('button', { name: open }).click();
      await inside(page, page.getByRole('alertdialog'));
      await page.getByRole('alertdialog').getByRole('button', { name: close }).click();
    }
    await page.getByRole('button', { name: 'Menu' }).click();
    await inside(page, page.getByRole('menu'));
    await page.getByRole('menu').getByText('Copy').click();
    await page.getByText('Hold me').click({ button: 'right' });
    await inside(page, page.getByRole('menu'));
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Sheet' }).click();
    const sheet = page.locator('.sw-sheet');
    const grab = async (dy: number) => { await page.waitForTimeout(450); const r = (await page.locator('.sw-grab').boundingBox())!; await page.mouse.move(r.x + r.width / 2, r.y + 8); await page.mouse.down(); await page.mouse.move(r.x + r.width / 2, r.y + 8 + dy, { steps: 5 }); await page.mouse.up(); };
    const height = async () => Math.round(((await sheet.boundingBox())!.height / 852) * 100);
    await expect.poll(height).toBe(50);
    await grab(-120);
    await expect.poll(height).toBe(92);
    await grab(150);
    await expect.poll(height).toBe(50);
    await grab(150);
    await expect.poll(() => sheet.count()).toBe(0);

    expect(await page.locator('select, input[type=date], input[type=time], input[type=datetime-local], input[type=color], input[type=range], [title]').count()).toBe(0);
    // Refraction belongs to iOS 26 only.
    expect((await page.locator('.sw-segments .lg-surface').count()) > 0).toBe(ios === 26);
    expect(errors()).toEqual([]);
  });

  it('spins wheels by dragging, scrolling and tapping', async () => {
    await show({ selected: 1 });
    const size = page.getByRole('spinbutton', { name: 'Size' });
    await size.scrollIntoViewIfNeeded();
    const r = (await size.boundingBox())!;
    const [x, y] = [r.x + r.width / 2, r.y + r.height / 2];
    await page.mouse.click(x, y + 34);
    await page.getByText('Chosen 8').waitFor();
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x, y - 68, { steps: 10 });
    await page.waitForTimeout(150);
    await page.mouse.up();
    await page.getByText('Chosen 10').waitFor();
    await page.mouse.wheel(0, 70);
    await page.getByText('Chosen 11').waitFor();
    // February has no 31st.
    const part = (n: string) => page.getByRole('spinbutton', { name: `Day, ${n}` });
    for (let i = 0; i < 2; i++) { await part('month').press('ArrowDown'); await page.waitForTimeout(400); }
    expect(await part('month').getAttribute('aria-valuetext')).toBe('February');
    expect(await part('year').getAttribute('aria-valuetext')).toBe('2026');
    for (let i = 0; i < 4; i++) { await part('day').press('PageDown'); await page.waitForTimeout(400); }
    await expect.poll(() => part('day').getAttribute('aria-valuetext')).toBe('28');
    expect(errors()).toEqual([]);
  });

  it.each([[320, 1], [320, 1.5], [393, 1], [393, 1.5]])('keeps row controls whole at %i points and text size %d', async (width, dynamicType) => {
    const small = await browser.newPage({ viewport: { width, height: 700 } });
    try {
      await small.goto(`${server.url('127.0.0.1')}&canvas&top=47&bottom=0`);
      for (const ios of [26, 18] as const) for (const language of ['', 'de', 'ar']) {
        await show({ ios, dynamicType, language });
        await small.waitForTimeout(250);
        const cut = await small.evaluate(() => [...document.querySelectorAll('.sw-row')].flatMap((row) => {
          const r = row.getBoundingClientRect();
          return [...row.querySelectorAll<HTMLElement>('button, [role=slider], .sw-stepper')].filter((c) => { const b = c.getBoundingClientRect(); return b.width < 20 || b.right > r.right - 15 || b.left < r.left + 15 || c.scrollWidth > c.clientWidth + 1; }).map((c) => `${c.className} in ${row.textContent}`);
        }));
        expect([ios, language, cut]).toEqual([ios, language, []]);
      }
      // The tallest pop-up still fits.
      await small.getByRole('button', { name: /^Accent/ }).click();
      await inside(small, small.getByRole('dialog'));
    } finally {
      await small.close();
    }
  });

  it('works by touch in Safari', async () => {
    const safari = await webkit.launch();
    try {
      const phone = await (await safari.newContext({ ...devices['iPhone 14 Pro'], timezoneId: 'UTC' })).newPage();
      const problems: string[] = [];
      phone.on('pageerror', (e) => problems.push(e.message));
      await phone.goto(server.url('127.0.0.1'));
      for (const ios of [26, 18] as const) {
        await show({ ios });
        await phone.getByRole('button', { name: 'Start, Dec 9, 2026' }).tap();
        await inside(phone, phone.getByRole('dialog'));
        await phone.getByRole('button', { name: 'Tuesday, December 15, 2026' }).tap();
        await phone.touchscreen.tap(5, 600);
        await phone.getByRole('button', { name: 'Start, Dec 15, 2026' }).waitFor();
        await phone.getByRole('button', { name: 'Increment' }).first().tap();
        await phone.getByText('4 days').waitFor();
        await phone.getByRole('radio', { name: 'Middle' }).tap();
        await expect.poll(() => phone.getByRole('combobox', { name: 'Seat' }).textContent()).toBe('Middle');
        await phone.screenshot({ path: `out/shots/controls-iphone-${ios}.png` });
      }
      expect(problems).toEqual([]);
    } finally {
      await safari.close();
    }
  });
});
