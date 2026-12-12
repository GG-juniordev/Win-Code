// Tooltips and icon hover states.
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { _electron, expect, test, type ElectronApplication, type Locator, type Page } from '@playwright/test';

let app: ElectronApplication;
let page: Page;
let dir = '';
const tip = () => page.getByRole('tooltip');
const nav = (name: string) => page.getByRole('tab', { name: `${name} navigator` });
const away = async () => { await page.mouse.move(720, 400); await page.waitForTimeout(500); };
const close = (name: string, target: Locator, pad = 34) => target.boundingBox().then((b) => page.screenshot({ path: `out/shots/${name}.png`, clip: { x: Math.max(0, b!.x - 110), y: Math.max(0, b!.y - 10), width: 330, height: b!.height + pad + 10 } }));

test.describe.configure({ mode: 'serial' });
test.beforeAll(async () => {
  mkdirSync('out/shots', { recursive: true });
  dir = mkdtempSync(join(tmpdir(), 'wincode-tips-'));
  app = await _electron.launch({ ...(process.env.WINCODE_EXE ? { executablePath: process.env.WINCODE_EXE, args: [] } : { args: ['.'] }), env: { ...process.env, WINCODE_USER_DATA: join(dir, 'data') } as Record<string, string> });
  page = await app.firstWindow();
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setBounds({ x: 0, y: 0, width: 1440, height: 900 }));
  await page.getByText('Create New Project').click();
  const dialog = page.getByRole('dialog', { name: 'New Project' });
  await dialog.getByRole('button', { name: 'Swift', exact: true }).click();
  await dialog.getByLabel('Product name').fill('Demo');
  await dialog.getByLabel('Location').fill(dir);
  await dialog.getByRole('button', { name: 'Create' }).click();
  await expect(page.getByRole('tab', { name: 'ContentView.swift' })).toBeVisible();
});
test.afterAll(async () => { await app?.close(); try { rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); } catch { /* Still in use for a moment. */ } });

test('waits, then shows the label and shortcut in the specified style', async () => {
  await away();
  const frames = nav('Bookmarks').evaluate((e) => new Promise<{ leaves: number; alphas: number[] }>((resolve) => {
    const alphas: number[] = [];
    let leaves = 0;
    e.addEventListener('pointerenter', () => {
      e.addEventListener('pointerleave', () => leaves++);
      const end = performance.now() + 1000;
      const tick = () => { alphas.push(Number(/([\d.]+)\)$/.exec(getComputedStyle(e).backgroundColor)![1])); if (performance.now() < end) requestAnimationFrame(tick); else resolve({ leaves, alphas }); };
      tick();
    }, { once: true });
  }));
  await nav('Bookmarks').hover();
  await page.waitForTimeout(250);
  // Focus moving elsewhere in the page must not cancel a tooltip that is about to appear.
  await page.evaluate(() => { const i = document.querySelector<HTMLElement>('.filter input')!; i.focus(); i.blur(); });
  await expect(tip()).toHaveCount(0);
  await expect(tip()).toHaveText('BookmarksCtrl+3');
  // The highlight fades in once and stays, also while the tooltip appears.
  const { leaves, alphas } = await frames;
  expect([leaves, alphas.every((a, i) => !i || a >= alphas[i - 1]), alphas.at(-1)]).toEqual([0, true, 0.07]);
  expect(await tip().evaluate((e) => { const s = getComputedStyle(e); const k = getComputedStyle(e.querySelector('kbd')!); return [s.borderRadius, s.backgroundColor, s.borderColor, s.backdropFilter, s.padding, s.fontSize, s.fontWeight, s.zIndex, s.color, k.color, e.parentElement === document.body]; }))
    .toEqual(['6px', 'rgba(38, 38, 43, 0.88)', 'rgba(255, 255, 255, 0.14)', 'blur(16px) saturate(1.8)', '4px 8px', '11px', '500', '9999', 'rgb(245, 245, 247)', 'rgb(152, 152, 157)', true]);
  expect(await nav('Bookmarks').evaluate((e) => { const s = getComputedStyle(e); return [s.backgroundColor, s.color, s.borderRadius]; })).toEqual(['rgba(255, 255, 255, 0.07)', 'rgb(229, 229, 234)', '5px']);
  await close('tip-dark', nav('Bookmarks'));
});

test('moves quickly between neighbours and hides on click', async () => {
  await nav('Find').hover();
  await expect(page.locator('.tooltip:not(.leaving)')).toHaveText('FindCtrl+4', { timeout: 300 });
  await page.mouse.down();
  expect(await tip().count()).toBe(0);
  await page.mouse.up();
  await page.waitForTimeout(700);
  await expect(tip()).toHaveCount(0);
  // Menus open without a tooltip on top.
  const menu = page.getByRole('button', { name: 'Menu', exact: true });
  await menu.click();
  await page.waitForTimeout(700);
  await expect(tip()).toHaveCount(0);
  await page.keyboard.press('Escape');
});

test('stays inside the window and works on disabled buttons', async () => {
  for (const [name, text] of [['Menu', 'Menu'], ['Stop', 'StopCtrl+.'], ['Hide or Show the Inspectors', 'Hide or Show the InspectorsCtrl+Alt+0'], ['Zoom', 'Zoom']]) {
    await away();
    const target = page.getByRole('button', { name, exact: true });
    const b = (await target.boundingBox())!;
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
    await expect(tip()).toHaveText(text);
    const t = (await tip().boundingBox())!;
    expect([t.x >= 5, t.x + t.width <= 1436, t.y >= 5, t.y + t.height <= 896]).toEqual([true, true, true, true]);
  }
});

test('leaves no native tooltips, and every button still has a name', async () => {
  const check = async (where: string) => {
    expect([where, await page.evaluate(() => [...document.querySelectorAll('[title]')].filter((e) => !e.closest('.monaco-editor, .xterm')).map((e) => e.outerHTML.slice(0, 120)))]).toEqual([where, []]);
    expect([where, await page.evaluate(() => [...document.querySelectorAll('button')].filter((b) => !b.closest('.monaco-editor') && !b.getAttribute('aria-label') && !b.textContent?.trim() && b.checkVisibility()).map((e) => e.outerHTML.slice(0, 160)))]).toEqual([where, []]);
  };
  for (let i = 1; i <= 9; i++) { await page.keyboard.press(`Control+${i}`); await check(`navigator ${i}`); }
  for (const name of ['File', 'History', 'Quick Help', 'Attributes']) { await page.getByRole('tab', { name: `${name} inspector` }).click(); await check(name); }
  for (const key of ['Control+,', 'Control+Shift+X', 'Control+Alt+Shift+O', 'Control+Shift+2', 'Control+Shift+L']) { await page.keyboard.press(key); await page.waitForTimeout(250); await check(key); await page.keyboard.press('Escape'); }
  // Titles that Monaco sets itself are taken over when the pointer reaches them.
  await page.evaluate(() => { const e = document.createElement('div'); e.id = 'foreign'; e.title = 'From a library'; e.style.cssText = 'position:fixed;left:600px;top:300px;width:60px;height:30px;z-index:50'; document.body.append(e); });
  await page.locator('#foreign').hover();
  await expect(tip()).toHaveText('From a library');
  expect(await page.locator('#foreign').getAttribute('title')).toBeNull();
  await page.evaluate(() => document.getElementById('foreign')!.remove());
});

test('matches in light mode', async () => {
  await page.evaluate(() => { document.documentElement.dataset.appearance = 'light'; });
  await away();
  await nav('Bookmarks').hover();
  await expect(tip()).toHaveText('BookmarksCtrl+3');
  await page.waitForTimeout(200);
  expect(await tip().evaluate((e) => [getComputedStyle(e).backgroundColor, getComputedStyle(e).borderColor])).toEqual(['rgba(246, 246, 248, 0.9)', 'rgba(0, 0, 0, 0.12)']);
  expect(await nav('Bookmarks').evaluate((e) => getComputedStyle(e).backgroundColor)).toBe('rgba(0, 0, 0, 0.05)');
  await close('tip-light', nav('Bookmarks'));
});
