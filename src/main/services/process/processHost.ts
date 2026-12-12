// Runs long-lived toolchains (Flutter, Metro, Gradle), streams their output by line, and makes sure they end with WinCode.
import type { ChildProcessWithoutNullStreams } from 'node:child_process';
import { StringDecoder } from 'node:string_decoder';
import { killTree } from '../toolchain';
import { createJob, type JobObject } from './jobObject';
import { LineSplitter } from './text';
import { spawnCommand } from './winSpawn';

export type Stream = 'stdout' | 'stderr';

export interface ProcessSpec {
  /** Shown in logs, such as "flutter run". */
  label: string;
  file: string;
  args: string[];
  cwd: string;
  env?: NodeJS.ProcessEnv;
}

const KEEP = 10_000;

export class ManagedProcess {
  readonly pid: number | undefined;
  /** Exit code, or null when the process was killed. */
  readonly exited: Promise<number | null>;
  exitCode: number | null | undefined = undefined;
  private lines: { text: string; stream: Stream }[] = [];
  private listeners = new Set<(line: string, stream: Stream) => void>();

  constructor(readonly id: string, readonly spec: ProcessSpec, private child: ChildProcessWithoutNullStreams) {
    this.pid = child.pid;
    const read = (stream: Stream) => {
      const decoder = new StringDecoder('utf8');
      const split = new LineSplitter();
      const take = (lines: string[]) => { for (const l of lines) this.line(l, stream); };
      child[stream].on('data', (b: Buffer) => take(split.push(decoder.write(b))));
      child[stream].on('end', () => take(split.push(decoder.end()).concat(split.end())));
    };
    read('stdout');
    read('stderr');
    this.exited = new Promise((resolve) => {
      child.on('error', (e) => { this.line(`${spec.label}: ${e.message}`, 'stderr'); this.exitCode = -1; resolve(-1); });
      child.on('close', (code) => { this.exitCode ??= code; resolve(this.exitCode); });
    });
  }

  private line(text: string, stream: Stream) {
    this.lines.push({ text, stream });
    if (this.lines.length > KEEP) this.lines.splice(0, this.lines.length - KEEP);
    for (const f of this.listeners) f(text, stream);
  }

  /** Calls `f` for each new line. Returns a function that stops the calls. */
  onLine(f: (line: string, stream: Stream) => void): () => void { this.listeners.add(f); return () => this.listeners.delete(f); }
  /** The most recent lines, for something that starts listening late. */
  tail(count = KEEP) { return this.lines.slice(-count); }
  get running() { return this.exitCode === undefined; }

  write(text: string) { if (this.running && this.child.stdin.writable) this.child.stdin.write(text); }

  /**
   * Asks the process to finish with `graceful`, then ends its whole tree if it has not finished within `wait` milliseconds.
   * Tools such as Flutter clean up after themselves when asked, and leave files locked when killed.
   */
  async stop(graceful?: () => void, wait = 3000): Promise<void> {
    if (!this.running) return;
    if (graceful) {
      try { graceful(); } catch { /* It may already be closing. */ }
      if (await Promise.race([this.exited.then(() => true), delay(wait).then(() => false)])) return;
    }
    killTree(this.pid);
    await Promise.race([this.exited, delay(5000)]);
  }
}

const delay = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export class ProcessHost {
  private processes = new Map<string, ManagedProcess>();
  private next = 1;
  private warned = false;

  /** `job` is null on other operating systems, or when Windows refuses one; processes are then ended with taskkill only. */
  constructor(private onLog: (text: string) => void = () => {}, private job: JobObject | null = createJob()) {}

  get hasJob() { return Boolean(this.job); }

  spawn(spec: ProcessSpec): ManagedProcess {
    const child = spawnCommand(spec.file, spec.args, { cwd: spec.cwd, env: spec.env });
    // Assigned at once, before the tool has had time to start helpers of its own, which then join the job with it.
    if (child.pid && this.job && !this.job.assign(child.pid) && !this.warned) {
      this.warned = true;
      this.onLog(`WinCode could not add ${spec.label} to its job object, so it may outlive WinCode if WinCode crashes.\n`);
    }
    const p = new ManagedProcess(`p${this.next++}`, spec, child);
    this.processes.set(p.id, p);
    void p.exited.then(() => this.processes.delete(p.id));
    return p;
  }

  contains(pid: number) { return Boolean(this.job?.contains(pid)); }

  /**
   * Makes sure a process a tool started is in the job, and adds it if it is not: for tools whose real work runs in a
   * process of their own, such as the Android Emulator's QEMU. Returns whether it is in the job now.
   */
  adopt(pid: number, label: string): boolean {
    if (!this.job) return false;
    if (this.job.contains(pid) || this.job.assign(pid)) return true;
    this.onLog(`WinCode could not add ${label} to its job object, so it may outlive WinCode if WinCode crashes.
`);
    return false;
  }
  list() { return [...this.processes.values()]; }

  async stopAll(): Promise<void> { await Promise.all(this.list().map((p) => p.stop())); }

  /** Ends everything at once, for when WinCode quits. Closing the job ends any process taskkill missed. */
  dispose() {
    for (const p of this.list()) killTree(p.pid);
    this.job?.close();
    this.job = null;
  }
}

/** Groups output lines into one message per stream every 16 ms, so a chatty build does not flood the window with messages. */
export class OutputBatcher {
  private pending = new Map<string, { stream: Stream; lines: string[] }>();
  private timer: NodeJS.Timeout | null = null;

  constructor(private flush: (owner: string, stream: Stream, lines: string[]) => void, private interval = 16) {}

  push(owner: string, stream: Stream, line: string) {
    const key = `${owner}\0${stream}`;
    let p = this.pending.get(key);
    if (!p) this.pending.set(key, (p = { stream, lines: [] }));
    p.lines.push(line);
    this.timer ??= setTimeout(() => this.drain(), this.interval);
  }

  drain() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    const all = [...this.pending];
    this.pending.clear();
    for (const [key, p] of all) this.flush(key.slice(0, key.indexOf('\0')), p.stream, p.lines);
  }
}
