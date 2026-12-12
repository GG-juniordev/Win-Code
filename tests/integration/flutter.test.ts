// Runs a real Flutter web preview and checks what the app sees. Skipped when Flutter is not installed.
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium, type Browser, type Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { previewUrl, type SessionInfo } from '@shared/frameworks';
import type { Issue } from '@shared/types';
import { detectFramework } from '../../src/main/services/frameworks/detect';
import { freePort } from '../../src/main/services/frameworks/engine';
import { FlutterSession } from '../../src/main/services/frameworks/flutter';
import { findFlutter } from '../../src/main/services/frameworks/sdk';
import { ProcessHost } from '../../src/main/services/process/processHost';

const until = async (f: () => unknown, timeout: number, what: string) => {
  for (const start = Date.now(); Date.now() - start < timeout; await new Promise((r) => setTimeout(r, 250))) if (await f()) return;
  throw new Error(`Timed out waiting for ${what}`);
};

describe.skipIf(!findFlutter())('Flutter preview', () => {
  let root = '';
  let host: ProcessHost;
  let browser: Browser;
  let session: FlutterSession;
  const lines: string[] = [];
  let issues: Issue[] = [];
  const states: SessionInfo['state'][] = [];

  beforeAll(async () => {
    root = await mkdtemp(join(tmpdir(), 'wincode-flutter-'));
    await cp(join(import.meta.dirname, '..', 'fixtures', 'FlutterPreview'), root, { recursive: true });
    host = new ProcessHost();
    browser = await chromium.launch();
    const info = (await detectFramework(root))!;
    session = new FlutterSession({ root, info, events: { state: (s) => states.push(s.state), output: (_, __, l) => lines.push(l), issues: (_, i) => { issues = i; } } }, host, { mode: 'preview', platforms: ['ios', 'android'] }, freePort);
  }, 60_000);

  afterAll(async () => {
    await session?.shutdown();
    host?.dispose();
    await browser?.close();
    if (root) await rm(root, { recursive: true, force: true, maxRetries: 5 });
  }, 60_000);

  const insets = { top: 62, bottom: 34, left: 0, right: 0 };
  const main = () => join(root, 'lib', 'main.dart');
  const edit = async (from: string, to: string) => writeFile(main(), (await readFile(main(), 'utf8')).replace(from, to));
  const pages: Partial<Record<'ios' | 'android', Page>> = {};
  /** The fixture's report of its safe areas and keyboard inset, from the page title. */
  const head = async (p: Page) => (await p.title()).split(' life=')[0];

  it('runs the app as iOS and Android, each with its own server, and passes the safe areas', async () => {
    expect(host.hasJob).toBe(true);
    await session.launch();
    await until(() => (session.info.urls?.ios && session.info.urls?.android) || session.info.state === 'failed', 300_000, 'both preview addresses');
    expect(session.info.state, lines.slice(-30).join('\n')).not.toBe('failed');
    expect(session.info.urls!.ios).not.toBe(session.info.urls!.android);
    expect(host.list().filter((p) => p.spec.label.startsWith('flutter run'))).toHaveLength(2);
    for (const platform of ['ios', 'android'] as const) {
      pages[platform] = await browser.newPage();
      await pages[platform]!.goto(previewUrl(session.info.urls![platform]!, platform, insets));
    }
    await until(() => session.info.state === 'running', 120_000, 'Flutter to start the app');
    await expect.poll(() => head(pages.ios!), { timeout: 60_000 }).toBe('v1 iOS top=62 bottom=34 | kb=0');
    await expect.poll(() => head(pages.android!), { timeout: 60_000 }).toBe('v1 android top=62 bottom=34 | kb=0');

    // The keyboard reaches the app as MediaQuery.viewInsets, as on a phone.
    await pages.ios!.evaluate(() => window.postMessage({ wincode: 'device', keyboard: 300 }, '*'));
    await expect.poll(() => head(pages.ios!), { timeout: 10_000 }).toBe('v1 iOS top=62 bottom=34 | kb=300');
  }, 600_000);

  it('hot reloads both viewports at once, keeping their state', async () => {
    for (const [from, to] of [["'v1 ", "'v2 "], ["'v2 ", "'v3 "]]) {
      await edit(from, to);
      await session.reload(false);
      expect(session.info.reloadMs).toBeGreaterThan(0);
      const v = to.slice(1).trim();
      // Promptly: a page that lost its server's attention would only catch up when it reconnects and restarts.
      await expect.poll(() => head(pages.ios!), { timeout: 5_000 }).toBe(`${v} iOS top=62 bottom=34 | kb=300`);
      await expect.poll(() => head(pages.android!), { timeout: 5_000 }).toBe(`${v} android top=62 bottom=34 | kb=0`);
    }
  }, 120_000);

  it('reports each compile error once, at its place in the code', async () => {
    await edit('runApp(const PreviewApp());', 'runApp(const PreviewApp())');
    await session.reload(false).catch(() => {});
    await expect.poll(() => issues.filter((i) => i.severity === 'error' && i.file === main()), { timeout: 30_000 }).toHaveLength(1);
    expect(issues.find((i) => i.severity === 'error')).toMatchObject({ line: 5 });
    expect(session.info.state).toBe('running');
  }, 120_000);

  it('stops every server it started', async () => {
    await session.shutdown();
    await until(() => session.info.state === 'stopped', 30_000, 'the session to stop');
    expect(host.list()).toHaveLength(0);
  }, 60_000);
});
