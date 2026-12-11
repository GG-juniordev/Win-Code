// Runs Flutter apps through `flutter run --machine`: in a web preview, or on an Android phone, with hot reload.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, posix, relative, sep } from 'node:path';
import entryTemplate from '../../templates/flutter/preview_main.dart?raw';
import type { FrameworkInfo, PreviewPlatform, SessionStart } from '@shared/frameworks';
import type { ManagedProcess, ProcessHost, Stream } from '../process/processHost';
import { atLeast, findFlutter, flutterEnv, flutterSdk } from './sdk';
import { Session, type SessionContext } from './session';

/** One message from the Flutter daemon: an event, a response to a request, or a request of ours. */
export interface DaemonMessage { id?: number; event?: string; method?: string; params?: any; result?: any; error?: any }

/** The daemon writes each message as a one-element JSON array on its own line. Anything else is ordinary output. */
export function parseDaemonLine(line: string): DaemonMessage[] | null {
  const t = line.trim();
  if (!t.startsWith('[{') || !t.endsWith('}]')) return null;
  try { const v = JSON.parse(t); return Array.isArray(v) ? v : null; } catch { return null; }
}

/** Sends requests to `flutter run --machine` over stdin and matches the answers. */
export class FlutterDaemon {
  private next = 1;
  private waiting = new Map<number, { resolve: (v: any) => void; reject: (e: Error) => void }>();

  constructor(private process: ManagedProcess, private onEvent: (event: string, params: any) => void, private onText: (line: string, stream: Stream) => void) {
    process.onLine((line, stream) => {
      const messages = parseDaemonLine(line);
      if (!messages) { this.onText(line, stream); return; }
      for (const m of messages) this.receive(m);
    });
    void process.exited.then(() => { for (const w of this.waiting.values()) w.reject(new Error('Flutter stopped')); this.waiting.clear(); });
  }

  private receive(m: DaemonMessage) {
    if (m.event) { this.onEvent(m.event, m.params ?? {}); return; }
    const w = m.id === undefined ? undefined : this.waiting.get(m.id);
    if (!w) return;
    this.waiting.delete(m.id!);
    if (m.error !== undefined && m.error !== null) w.reject(new Error(typeof m.error === 'string' ? m.error : m.error.message ?? JSON.stringify(m.error)));
    else w.resolve(m.result);
  }

  request(method: string, params: Record<string, unknown> = {}): Promise<any> {
    const id = this.next++;
    return new Promise((resolve, reject) => {
      this.waiting.set(id, { resolve, reject });
      this.process.write(`[${JSON.stringify({ id, method, params })}]\n`);
    });
  }
}

/** Writes the preview entry point into `.dart_tool`, which every Flutter project ignores in git. Returns its path relative to the project. */
export async function writePreviewEntry(root: string, info: FrameworkInfo): Promise<string> {
  const dir = join(root, '.dart_tool', 'wincode');
  await mkdir(dir, { recursive: true });
  const file = join(dir, 'preview_main.dart');
  const text = entryTemplate.replace('__WINCODE_APP_IMPORT__', previewImport(info));
  if ((await readFile(file, 'utf8').catch(() => '')) !== text) await writeFile(file, text);
  return relative(root, file).split(sep).join(posix.sep);
}

/** A package import for the app's own `lib`, so the entry and the app share one copy of each library; a relative one otherwise. */
export function previewImport(info: FrameworkInfo): string {
  const entry = info.entry.replace(/\\/g, '/');
  return entry.startsWith('lib/') && info.name ? `package:${info.name}/${entry.slice(4)}` : `../../${entry}`;
}

/** One `flutter run`: a web server for one preview platform, or a phone. */
interface FlutterRun { platform?: PreviewPlatform; process: ManagedProcess; daemon: FlutterDaemon; appId: string; started: boolean }

const PLATFORM_LABEL: Record<PreviewPlatform, string> = { ios: 'iOS', android: 'Android' };

export class FlutterSession extends Session {
  private runs: FlutterRun[] = [];
  private stopping = false;
  private over = false;
  private cause: number | null | undefined;

  constructor(ctx: SessionContext, private host: ProcessHost, private start: SessionStart, private port: () => Promise<number>) {
    super(ctx, { mode: start.mode, platforms: start.mode === 'preview' ? [...new Set(start.platforms)] : [], deviceId: start.deviceId, deviceName: start.deviceName });
  }

  async launch(): Promise<void> {
    const sdk = await flutterSdk();
    if (!sdk.found) throw new Error(sdk.problem ?? 'Flutter was not found');
    const { root, info } = this.ctx;
    if (this.start.mode === 'preview') {
      // The entry point uses `wrapWithDefaultView` and extension types, which arrived in Flutter 3.19.
      if (!atLeast(sdk.version, '3.19')) throw new Error(`Previews need Flutter 3.19 or later, and this is ${sdk.version}. Update with: flutter upgrade`);
      const entry = await writePreviewEntry(root, info);
      this.update({ state: 'starting', message: `Starting Flutter ${sdk.version}…`, urls: {} });
      // Flutter's web server sends a hot reload only to the page that connected to it last, so each platform shown gets its own.
      // The first run fetches packages; the second waits for it, as two `pub get`s in one project would collide.
      for (const [i, platform] of this.info.platforms.entries()) {
        if (this.stopping) return;
        // CanvasKit is served from the PC instead of Google's CDN, so previews also work offline.
        this.spawn(['run', '--machine', '-d', 'web-server', '--web-hostname', '127.0.0.1', '--web-port', String(await this.port()), '--no-web-resources-cdn', '-t', entry, ...(i > 0 ? ['--no-pub'] : [])], platform);
        if (i === 0 && this.info.platforms.length > 1) await this.packagesReady();
      }
    } else {
      if (!this.start.deviceId) throw new Error('Choose a phone to run on');
      this.update({ state: 'starting', message: `Starting Flutter ${sdk.version}…` });
      this.spawn(['run', '--machine', '-d', this.start.deviceId]);
    }
  }

  private spawn(args: string[], platform?: PreviewPlatform) {
    const label = platform ? `flutter run (${PLATFORM_LABEL[platform]} preview)` : 'flutter run';
    const process = this.host.spawn({ label, file: findFlutter()!, args, cwd: this.ctx.root, env: flutterEnv() });
    const run: FlutterRun = { platform, process, appId: '', started: false, daemon: null! };
    // The first run speaks for the session; the others add only what their own app prints.
    const primary = !this.runs.length;
    run.daemon = new FlutterDaemon(process, (event, params) => this.event(run, event, params), (line, stream) => { if (primary) this.output(line, stream); });
    this.runs.push(run);
    void process.exited.then((code) => this.exited(run, code));
  }

  /** Resolves once the first run is past `pub get`, or has ended. */
  private packagesReady(): Promise<void> {
    const first = this.runs[0];
    return new Promise((resolve) => {
      const done = () => { clearInterval(timer); resolve(); };
      const timer = setInterval(() => { if (first.appId || !first.process.running) done(); }, 100);
      void first.process.exited.then(done);
    });
  }

  private prefix(run: FlutterRun) { return run.platform && this.runs.length > 1 ? `[${PLATFORM_LABEL[run.platform]}] ` : ''; }

  private event(run: FlutterRun, event: string, params: any) {
    const primary = run === this.runs[0];
    switch (event) {
      case 'app.start':
        run.appId = params.appId;
        if (primary) this.update({ supportsReload: params.supportsRestart !== false });
        break;
      case 'app.webLaunchUrl': {
        // The page can load before Flutter calls the app started: it finishes starting once the page connects.
        const urls = { ...this.info.urls, [run.platform!]: params.url };
        this.update({ urls, url: this.info.url ?? params.url, message: 'Loading the app…' });
        break;
      }
      case 'app.started':
        run.started = true;
        if (this.runs.every((r) => r.started) && this.runs.length === Math.max(1, this.info.platforms.length)) this.update({ state: 'running', message: undefined });
        break;
      case 'app.progress':
        if (primary && !params.finished && params.message) this.update({ message: params.message });
        break;
      case 'app.log':
        this.output(this.prefix(run) + String(params.log ?? ''), params.error ? 'stderr' : 'stdout');
        if (params.stackTrace) this.output(String(params.stackTrace), 'stderr');
        break;
      case 'daemon.logMessage':
        if (!primary) break;
        if (params.message) this.output(String(params.message), params.level === 'error' ? 'stderr' : 'stdout');
        if (params.stackTrace) this.output(String(params.stackTrace), 'stderr');
        break;
      case 'app.stop':
        if (params.error) this.output(this.prefix(run) + String(params.error), 'stderr');
        break;
    }
  }

  /** A run that ends on its own takes the others with it, and its exit code says how the session ended. */
  private exited(run: FlutterRun, code: number | null) {
    if (!this.stopping) {
      this.stopping = true;
      this.cause = code;
      for (const r of this.runs) if (r !== run) void this.stopRun(r);
    }
    if (!this.over && this.runs.every((r) => !r.process.running)) { this.over = true; this.ended(this.cause === undefined ? code : this.cause); }
  }

  /** Hot reload keeps the app's state; hot restart starts it again with the new code. */
  async reload(full: boolean): Promise<void> {
    if (!this.runs.length || this.runs.some((r) => !r.appId) || this.info.state === 'starting') throw new Error('The app is still starting');
    const started = Date.now();
    this.log.reset();
    this.update({ state: 'reloading', message: full ? 'Restarting…' : 'Reloading…' });
    try {
      const results = await Promise.all(this.runs.map((r) => r.daemon.request('app.restart', { appId: r.appId, fullRestart: full, pause: false, reason: 'manual' })));
      // A failed reload, such as one with compile errors, leaves the previous code running.
      const failed = results.find((r) => r?.code && r.code !== 0);
      if (failed) { this.update({ state: 'running', message: failed.message || 'The reload failed' }); this.findIssues(); return; }
      this.update({ state: 'running', message: undefined, reloadMs: Date.now() - started });
      this.findIssues();
    } catch (e) {
      this.update({ state: this.runs.every((r) => r.process.running) ? 'running' : 'failed', message: (e as Error).message });
      throw e;
    }
  }

  private stopRun(r: FlutterRun) {
    return r.process.stop(() => { if (r.appId) void r.daemon.request('app.stop', { appId: r.appId }).catch(() => {}); else r.process.write('q'); }, 4000);
  }

  async stop(): Promise<void> {
    this.stopping = true;
    await Promise.all(this.runs.map((r) => this.stopRun(r)));
  }
}
