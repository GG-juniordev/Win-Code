// What Flutter and Metro sessions share: state reporting, console output and issues read from that output.
import type { FrameworkInfo, SessionInfo } from '@shared/frameworks';
import type { Issue } from '@shared/types';
import type { Stream } from '../process/processHost';
import { LogWindow, parseToolOutput } from './diagnostics';

export interface SessionEvents {
  state(info: SessionInfo): void;
  output(id: string, stream: Stream, line: string): void;
  issues(id: string, issues: Issue[]): void;
}

export interface SessionContext { root: string; info: FrameworkInfo; events: SessionEvents }

let next = 1;

export abstract class Session {
  readonly info: SessionInfo;
  protected log = new LogWindow();
  private stopRequested = false;
  private issueTimer: NodeJS.Timeout | null = null;
  private lastIssues = '[]';

  constructor(protected ctx: SessionContext, init: Pick<SessionInfo, 'mode' | 'platforms'> & Partial<SessionInfo>) {
    this.info = { id: `s${next++}`, framework: ctx.info.framework, state: 'starting', startedAt: Date.now(), supportsReload: false, ...init };
  }

  /** Starts the toolchain. Resolves once it is on its way; `state` events follow its progress. */
  abstract launch(): Promise<void>;
  abstract reload(full: boolean): Promise<void>;
  protected abstract stop(): Promise<void>;
  /** Called with files that changed on disk while the session runs. */
  filesChanged(_paths: string[]): void {}

  async shutdown(): Promise<void> {
    this.stopRequested = true;
    await this.stop();
  }

  protected update(patch: Partial<SessionInfo>) {
    Object.assign(this.info, patch);
    this.ctx.events.state({ ...this.info });
  }

  protected output(text: string, stream: Stream) {
    for (const line of text.replace(/\r\n/g, '\n').replace(/\n$/, '').split('\n')) {
      this.log.push(line);
      this.ctx.events.output(this.info.id, stream, line);
    }
    this.issueTimer ??= setTimeout(() => { this.issueTimer = null; this.findIssues(); }, 150);
  }

  /** Reports the issues in the output since the last start or reload, when they changed. */
  protected findIssues(): Issue[] {
    const issues = parseToolOutput(String(this.log), this.ctx.root);
    const key = JSON.stringify(issues);
    if (key !== this.lastIssues) {
      this.lastIssues = key;
      this.ctx.events.issues(this.info.id, issues);
    }
    return issues;
  }

  /** Marks the session over when its process ends, with the first error as the reason when it failed. */
  protected ended(code: number | null) {
    if (this.issueTimer) clearTimeout(this.issueTimer);
    this.issueTimer = null;
    const issues = this.findIssues();
    if (this.stopRequested || code === 0) { this.update({ state: 'stopped', message: undefined }); return; }
    const first = issues.find((i) => i.severity === 'error');
    this.update({ state: 'failed', message: first ? first.message : `Stopped with exit code ${code ?? 'unknown'}` });
  }

  /** Reports a failure to start, before any process ran. */
  fail(message: string) { this.update({ state: 'failed', message }); }
}
