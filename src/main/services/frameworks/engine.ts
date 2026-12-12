// Owns the Flutter and React Native sessions of the open project: starting, reloading, stopping and reporting them.
import { createServer } from 'node:net';
import type { Events } from '@shared/ipc';
import type { FrameworkInfo, SessionInfo, SessionStart } from '@shared/frameworks';
import { OutputBatcher, type ProcessHost } from '../process/processHost';
import type { Workspace } from '../workspace';
import { FlutterSession } from './flutter';
import { MetroSession } from './metro';
import type { Session, SessionContext } from './session';

type Emit = <E extends keyof Events>(event: E, payload: Events[E]) => void;

/** A port nothing on this PC listens on. */
export function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const s = createServer();
    s.unref();
    s.once('error', reject);
    s.listen(0, '127.0.0.1', () => { const { port } = s.address() as { port: number }; s.close(() => resolve(port)); });
  });
}

/** Files whose change hot-reloads a running Flutter app. Generated and build folders are left alone. */
const isDartSource = (path: string) => path.endsWith('.dart') && !/[\\/](\.dart_tool|build|\.symlinks)[\\/]/.test(path);

export class FrameworkEngine {
  private sessions = new Map<string, Session>();
  private batcher: OutputBatcher;
  private reloadTimer: NodeJS.Timeout | null = null;
  private watchers = new Set<(info: SessionInfo) => void>();

  constructor(private host: ProcessHost, private workspace: Workspace, private emit: Emit) {
    this.batcher = new OutputBatcher((id, stream, lines) => this.emit('session:output', { id, stream, lines }));
  }

  /** Calls `f` with each session's state as it changes. Returns the function that stops it. */
  watch(f: (info: SessionInfo) => void): () => void { this.watchers.add(f); return () => this.watchers.delete(f); }

  info(): FrameworkInfo | null { return this.workspace.project?.framework ?? null; }
  list(): SessionInfo[] { return [...this.sessions.values()].map((s) => ({ ...s.info })); }

  /** Starts a preview or a phone run. A session of the same kind, for the same phone, is replaced. */
  async start(o: SessionStart): Promise<SessionInfo> {
    const p = this.workspace.project;
    if (!p?.framework) throw new Error('Open a Flutter or React Native project first');
    if (!p.trusted) throw new Error('Trust this project first, because running it runs its build scripts');
    if (o.mode === 'preview' && !o.platforms.length) throw new Error('Choose iOS, Android or both to preview');
    for (const s of this.sessions.values()) if (s.info.mode === o.mode && (o.mode === 'preview' || s.info.deviceId === o.deviceId)) await this.stop(s.info.id);
    const ctx: SessionContext = {
      root: p.root, info: p.framework,
      events: {
        state: (info) => { this.batcher.drain(); this.emit('session:state', info); for (const w of this.watchers) w(info); },
        output: (id, stream, line) => this.batcher.push(id, stream, line),
        issues: (id, issues) => this.emit('session:issues', { id, issues }),
      },
    };
    const session = p.framework.framework === 'flutter' ? new FlutterSession(ctx, this.host, o, freePort) : new MetroSession(ctx, this.host, o, freePort);
    this.sessions.set(session.info.id, session);
    this.emit('session:state', { ...session.info });
    try {
      await session.launch();
    } catch (e) {
      session.fail((e as Error).message);
      this.sessions.delete(session.info.id);
      throw e;
    }
    return { ...session.info };
  }

  async reload(id: string, full: boolean) { await this.get(id).reload(full); }

  async stop(id: string) {
    const s = this.sessions.get(id);
    if (!s) return;
    this.sessions.delete(id);
    await s.shutdown();
    this.batcher.drain();
  }

  async stopAll() { await Promise.all([...this.sessions.keys()].map((id) => this.stop(id))); }

  /** Hot-reloads running Flutter apps when Dart files are saved, as the Flutter plugins for VS Code and Android Studio do. */
  filesChanged(paths: string[]) {
    for (const s of this.sessions.values()) s.filesChanged(paths);
    if (!paths.some(isDartSource)) return;
    if (this.reloadTimer) clearTimeout(this.reloadTimer);
    this.reloadTimer = setTimeout(() => {
      this.reloadTimer = null;
      for (const s of this.sessions.values()) if (s.info.framework === 'flutter' && s.info.state === 'running' && s.info.supportsReload) void s.reload(false).catch(() => {});
    }, 200);
  }

  private get(id: string): Session {
    const s = this.sessions.get(id);
    if (!s) throw new Error('That session has ended');
    return s;
  }
}
