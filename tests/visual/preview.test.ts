// Drives the preview runtime in a phone-sized browser through the real preview server.
import { readFileSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { chromium, type Browser, type Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { build } from 'vite';
import { PreviewServer } from '../../src/main/services/previewServer';
import { parseSwift } from '@preview/parser';
import type { PreviewConfig, ServerToIde } from '@shared/previewProtocol';

const config: PreviewConfig = { selected: 0, colorScheme: 'light', dynamicType: 1, selectable: false, syncState: false };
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
  server = new PreviewServer({ assets: resolve('out/preview-test'), port: 5279, onMessage: (m) => messages.push(m), onInfo: () => {} });
  await server.start();
  browser = await chromium.launch();
  page = await (await browser.newContext({ viewport: { width: 393, height: 852 }, deviceScaleFactor: 2, hasTouch: true })).newPage();
  await page.goto(server.url('127.0.0.1', '&canvas&top=59&bottom=34'));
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

  it('rejects sockets without the token', async () => {
    const ok = await page.evaluate((port) => new Promise((r) => { const s = new WebSocket(`ws://127.0.0.1:${port}/socket?token=nope`); s.onopen = () => r(true); s.onerror = () => r(false); }), server.port);
    expect(ok).toBe(false);
  });
});
