// Builds, runs, tests and debugs the open project with the real Swift toolchain.
import type { ChildProcess } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import * as pty from 'node-pty';
import type { Events } from '@shared/ipc';
import type { Breakpoint, BuildReport, Issue, Severity, TestCase } from '@shared/types';
import { Dap } from './dap';
import { readCoverage, readEvents } from './testing';
import { killTree, run, type Toolchain } from './toolchain';
import type { Workspace } from './workspace';

type Emit = <E extends keyof Events>(event: E, payload: Events[E]) => void;

/** Extracts compiler diagnostics, which the compiler repeats in several places. */
export function parseIssues(log: string): Issue[] {
  const out = new Map<string, Issue>();
  for (const m of log.matchAll(/^((?:[A-Za-z]:)?[^\r\n:|]+):(\d+):(\d+): (error|warning|note): (.+?)\r?$/gm)) {
    const i: Issue = { file: m[1], line: Number(m[2]), column: Number(m[3]), severity: m[4] as Severity, message: m[5], source: 'build' };
    out.set(`${i.file}:${i.line}:${i.column}:${i.message}`, i);
  }
  for (const m of log.matchAll(/^(error|warning): (.+?)\r?$/gm)) if (!/^(emit-module command failed|fatalError|Build failed)|nonzero exit code/.test(m[2])) out.set(m[0], { severity: m[1] as Severity, message: m[2], source: 'build' });
  for (const m of log.matchAll(/^lld-link: error: (.+?)\r?$/gm)) out.set(m[0], { severity: 'error', message: m[1], source: 'build' });
  return [...out.values()];
}

/** Parses `swift test list` output, which mixes XCTest and Swift Testing names. */
export function parseTestList(text: string): TestCase[] {
  const out: TestCase[] = [];
  for (const line of text.split(/\r?\n/)) {
    const m = /^(\w+)\.(.+)$/.exec(line.trim());
    if (!m || /\s/.test(m[1])) continue;
    const slash = m[2].lastIndexOf('/');
    out.push({ id: line.trim(), target: m[1], suite: slash < 0 ? m[1] : m[2].slice(0, slash), name: slash < 0 ? m[2] : m[2].slice(slash + 1) });
  }
  return out;
}

export interface TestResult { name: string; suite?: string; status: 'passed' | 'failed' | 'skipped'; duration?: number }
export function parseTestLine(line: string): TestResult | null {
  const xc = /Test Case '(?:-\[)?([\w.]+)[. ](\w+)\]?' (passed|failed|skipped) \((\d[\d.]*) seconds\)/.exec(line);
  if (xc) return { suite: xc[1].split('.').at(-1), name: xc[2], status: xc[3] as TestResult['status'], duration: Number(xc[4]) };
  const st = /Test (\w+\([^)]*\)|"[^"]+") (passed|failed|skipped)(?: after ([\d.]+) seconds)?/.exec(line);
  return st ? { name: st[1].replace(/"/g, ''), status: st[2] as TestResult['status'], duration: st[3] ? Number(st[3]) : undefined } : null;
}

const ANSI = /\x1b(?:\[[0-9;?]*[ -/]*[@-~]|\][^\x07\x1b]*(?:\x07|\x1b\\)|[()][A-Z0-9]|[=>])/g;

/** Turns off stdout buffering as `main` starts, so prints appear while debugging. */
const UNBUFFER = "breakpoint set --name main --one-shot true --auto-continue true --command 'expression --language c -- (int)setvbuf((void *)__acrt_iob_func(1), 0, 4, 0)'";

export class Builder {
  private nextId = 1;
  private job: ChildProcess | null = null;
  private cancelled = false;
  private program: { write(text: string): void; stop(): void } | null = null;
  private dap: Dap | null = null;
  private breakpoints: Breakpoint[] = [];
  private stats: NodeJS.Timeout | null = null;
  private tests: TestCase[] = [];

  constructor(private toolchain: Toolchain, private workspace: Workspace, private emit: Emit) {}

  private report(kind: BuildReport['kind'], title: string): BuildReport {
    const r: BuildReport = { id: this.nextId++, kind, title, startedAt: Date.now(), status: 'running', log: '', issues: [] };
    this.emit('build:report', { ...r });
    return r;
  }
  private finish(r: BuildReport, ok: boolean, more: Issue[] = []): BuildReport {
    r.finishedAt = Date.now();
    r.status = this.cancelled ? 'cancelled' : ok ? 'succeeded' : 'failed';
    r.issues = [...parseIssues(r.log), ...more];
    this.emit('build:report', { ...r });
    return r;
  }

  private queue: Promise<unknown> = Promise.resolve();
  /** SwiftPM locks its build folder, so listing tests and building take turns. */
  private exclusive<T>(work: () => Promise<T>): Promise<T> {
    const p = this.queue.then(work, work);
    this.queue = p.catch(() => {});
    return p;
  }

  /** Runs a tool, streaming its output into the report. */
  private exec(r: BuildReport, tool: string, args: string[], onLine?: (line: string) => void): Promise<boolean> {
    return this.exclusive(() => (this.cancelled ? Promise.resolve(false) : this.stream(r, tool, args, onLine)));
  }
  private stream(r: BuildReport, tool: string, args: string[], onLine?: (line: string) => void): Promise<boolean> {
    const note = (text: string) => { r.log += text; this.emit('build:output', { id: r.id, text }); };
    note(`$ ${tool} ${args.map((a) => (/\s/.test(a) ? `"${a}"` : a)).join(' ')}\n`);
    return new Promise((resolve) => {
      let child: ReturnType<Toolchain['spawn']>;
      try { child = this.toolchain.spawn(tool, args, this.workspace.root); } catch (e) { note(`error: ${(e as Error).message}\n`); resolve(false); return; }
      this.job = child;
      let rest = '';
      const take = (d: Buffer) => {
        const text = clean(d.toString('utf8'));
        note(text);
        if (!onLine) return;
        const lines = (rest + text).split(/\r?\n/);
        rest = lines.pop()!;
        lines.forEach(onLine);
      };
      child.stdout.on('data', take);
      child.stderr.on('data', take);
      child.on('error', (e) => { note(`error: ${e.message}\n`); resolve(false); });
      child.on('close', (code) => { this.job = null; if (rest) onLine?.(rest); resolve(code === 0); });
    });
  }

  private begin() {
    if (!this.workspace.project?.trusted) throw new Error('Trust this project before building it');
    if (this.job) throw new Error('A build is already running');
    this.cancelled = false;
  }

  /** True when the product cannot be linked on Windows and is type-checked instead. */
  private get previewOnly() { const p = this.workspace.project!; return p.usesSwiftUI || p.targets.some((t) => t.type === 'app'); }

  private async compile(r: BuildReport): Promise<boolean> {
    const p = this.workspace.project!;
    if (p.kind === 'package' && !this.previewOnly) return this.exec(r, 'swift', ['build']);
    let ok = true;
    const modules = (await this.workspace.modules()).filter((m) => m.type !== 'test');
    if (!modules.length) { r.log += 'error: This project has no Swift files to build\n'; return false; }
    for (const m of modules) {
      if (this.cancelled) return false;
      const args = this.workspace.compilerArgs(m.name, m.files);
      if (this.previewOnly) ok = (await this.exec(r, 'swiftc', ['-typecheck', ...args])) && ok;
      else {
        await mkdir(join(p.root, '.wincode', 'build'), { recursive: true });
        ok = (await this.exec(r, 'swiftc', ['-g', '-Onone', ...args, '-o', this.output(m.name)])) && ok;
      }
    }
    return ok;
  }
  private output(module: string) { return join(this.workspace.root, '.wincode', 'build', `${module}.exe`); }

  async build(): Promise<BuildReport> {
    this.begin();
    const r = this.report('build', `Build ${this.workspace.project!.name}`);
    return this.finish(r, await this.compile(r));
  }

  async clean(): Promise<BuildReport> {
    this.begin();
    const r = this.report('clean', `Clean ${this.workspace.project!.name}`);
    const p = this.workspace.project!;
    if (p.kind === 'package') return this.finish(r, await this.exec(r, 'swift', ['package', 'clean']));
    await rm(join(p.root, '.wincode', 'build'), { recursive: true, force: true });
    r.log += 'Removed build products\n';
    return this.finish(r, true);
  }

  async run(debug: boolean, args: string[]): Promise<BuildReport> {
    this.begin();
    this.stopProgram();
    const p = this.workspace.project!;
    const r = this.report('run', `Run ${p.name}`);
    const built = await this.compile(r);
    if (!built || this.cancelled || this.previewOnly) return this.finish(r, built);
    let exe: string;
    if (p.kind === 'package') {
      const target = p.targets.find((t) => t.type === 'executable');
      if (!target) { r.log += 'error: This package has no executable target to run\n'; return this.finish(r, false); }
      const bin = await this.toolchain.run('swift', ['build', '--show-bin-path'], p.root);
      exe = join(bin.stdout.trim(), `${target.name}.exe`);
    } else exe = this.output((await this.workspace.modules())[0].name);
    if (debug) await this.launchDebugger(exe, args, p.name);
    else this.launch(exe, args, p.name);
    return this.finish(r, true);
  }

  private launch(exe: string, args: string[], name: string) {
    // A pseudo-terminal keeps the program's output line-buffered.
    const child = pty.spawn(exe, args, { cwd: this.workspace.root, env: this.toolchain.env as Record<string, string>, cols: 400, rows: 50 });
    this.program = { write: (t) => child.write(t.replace(/\n/g, '\r')), stop: () => killTree(child.pid) };
    this.emit('run:started', { pid: child.pid, debug: false, name });
    this.watchStats(child.pid);
    child.onData((d) => { const text = d.replace(ANSI, '').replace(/\r\n/g, '\n').replace(/\r/g, ''); if (text) this.emit('run:output', { text, stream: 'stdout' }); });
    child.onExit(({ exitCode }) => this.ended(exitCode));
  }

  private async launchDebugger(exe: string, args: string[], name: string) {
    const dap = new Dap(this.toolchain.spawn('lldb-dap', [], this.workspace.root));
    this.dap = dap;
    let code: number | null = null;
    dap.onEvent = (event, body) => {
      if (event === 'output') {
        // Symbol-loading chatter belongs to the debugger, not the program.
        const stream = body.category === 'stdout' ? 'stdout' : body.category === 'stderr' ? 'stderr' : 'debugger';
        this.emit('run:output', { text: String(body.output).replace(ANSI, '').replace(/\r\n/g, '\n'), stream });
      }
      if (event === 'process') { this.emit('run:started', { pid: body.systemProcessId ?? 0, debug: true, name }); if (body.systemProcessId) this.watchStats(body.systemProcessId); }
      if (event === 'exited') code = body.exitCode;
      if (event === 'terminated') void dap.request('disconnect', {}).catch(() => {}).then(() => dap.kill());
      this.emit('debug:event', { event, body });
    };
    dap.onExit = () => { if (this.dap === dap) { this.dap = null; this.ended(code); } };
    this.program = { write: (t) => void dap.request('evaluate', { expression: `process write-stdin ${t}`, context: 'repl' }).catch(() => {}), stop: () => void dap.request('disconnect', { terminateDebuggee: true }).catch(() => {}).then(() => dap.kill()) };
    await dap.request('initialize', { clientID: 'wincode', adapterID: 'lldb-dap', linesStartAt1: true, columnsStartAt1: true, pathFormat: 'path', supportsVariableType: true });
    const ready = new Promise<void>((resolve) => { const prev = dap.onEvent; dap.onEvent = (e, b) => { prev(e, b); if (e === 'initialized') resolve(); }; });
    const launched = dap.request('launch', { program: exe, args, cwd: this.workspace.root, preRunCommands: [UNBUFFER] });
    launched.catch((e) => { this.emit('run:output', { text: `${e.message}\n`, stream: 'debugger' }); dap.kill(); });
    await Promise.race([ready, launched.then(() => new Promise(() => {}), () => {})]);
    await this.sendBreakpoints();
    await dap.request('configurationDone', {}).catch(() => {});
  }

  private ended(code: number | null) {
    if (this.stats) clearInterval(this.stats);
    this.stats = null;
    this.program = null;
    this.emit('run:exited', { code });
  }

  async setBreakpoints(list: Breakpoint[]) {
    const files = new Set([...this.breakpoints, ...list].map((b) => b.file));
    this.breakpoints = list;
    if (this.dap) await this.sendBreakpoints(files);
  }
  private async sendBreakpoints(files = new Set(this.breakpoints.map((b) => b.file))) {
    for (const file of files) {
      const breakpoints = this.breakpoints.filter((b) => b.file === file && b.enabled).map((b) => ({ line: b.line, condition: b.condition || undefined }));
      await this.dap?.request('setBreakpoints', { source: { path: file }, breakpoints }).catch(() => {});
    }
  }
  async debugRequest(command: string, args: unknown): Promise<unknown> {
    const allowed = ['continue', 'pause', 'next', 'stepIn', 'stepOut', 'threads', 'stackTrace', 'scopes', 'variables', 'evaluate', 'setVariable'];
    if (!allowed.includes(command)) throw new Error(`Unsupported debugger command: ${command}`);
    if (!this.dap) throw new Error('Nothing is being debugged');
    return this.dap.request(command, args);
  }

  input(text: string) { this.program?.write(text); }

  private stopProgram() {
    this.program?.stop();
    this.program = null;
  }
  stop() {
    if (this.job) { this.cancelled = true; killTree(this.job.pid); }
    this.stopProgram();
  }

  /** Samples CPU and memory for the Debug navigator's gauges. */
  private watchStats(pid: number) {
    if (this.stats) clearInterval(this.stats);
    let last: { cpu: number; at: number } | null = null;
    const sample = async () => {
      const r = await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `$p = Get-Process -Id ${Number(pid)} -ErrorAction Stop; '{0}|{1}|{2}' -f [long]$p.TotalProcessorTime.TotalMilliseconds, $p.WorkingSet64, $p.Threads.Count`], { timeout: 5000 });
      const [cpu, memory, threads] = r.stdout.trim().split('|').map(Number);
      if (r.code !== 0 || !Number.isFinite(cpu)) return;
      const at = Date.now();
      this.emit('run:stats', { pid, memory, threads, cpu: last ? Math.max(0, ((cpu - last.cpu) / (at - last.at)) * 100) : 0 });
      last = { cpu, at };
    };
    void sample();
    this.stats = setInterval(() => void sample(), 2000);
  }

  // MARK: Tests

  // Listing and running share build settings, so switching between them does not rebuild.
  async listTests(coverage: boolean): Promise<TestCase[]> {
    const p = this.workspace.project!;
    if (p.kind !== 'package' || !p.trusted || this.previewOnly || !p.targets.some((t) => t.type === 'test')) return [];
    const r = await this.exclusive(() => this.toolchain.run('swift', ['test', 'list', ...(coverage ? ['--enable-code-coverage'] : [])], p.root));
    if (r.code !== 0) throw new Error(parseIssues(r.stdout + r.stderr)[0]?.message ?? 'The tests did not build');
    const known = new Map(this.tests.map((t) => [t.id, t]));
    this.tests = parseTestList(r.stdout).map((t) => ({ ...known.get(t.id), ...t }));
    return this.tests;
  }

  private streams: Promise<boolean> | null = null;
  async test(filter: string | undefined, coverage: boolean): Promise<BuildReport> {
    this.begin();
    const { root, targets, name } = this.workspace.project!;
    const r = this.report('test', filter ? `Test ${filter}` : `Test ${name}`);
    if (this.previewOnly) { r.log += 'error: Tests for SwiftUI projects need a cloud build\n'; return this.finish(r, false); }
    // Swift before 6.3 has no event stream, so its output is read instead.
    this.streams ??= this.toolchain.run('swift', ['test', '--help-hidden'], root).then((h) => h.stdout.includes('--event-stream-output-path'));
    const stream = (await this.streams) ? join(await mkdtemp(join(tmpdir(), 'wincode-test-')), 'events.jsonl') : null;
    const args = ['test'];
    if (coverage) args.push('--enable-code-coverage');
    if (stream) args.push('--event-stream-output-path', stream, '--event-stream-version', '0');
    if (filter) args.push('--filter', `^${filter.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}${/[./]$/.test(filter) ? '' : '(/|$)'}`);
    const products = coverage ? (await this.exclusive(() => this.toolchain.run('swift', ['build', '--show-bin-path'], root))).stdout.trim() : '';
    // Data left over from an earlier run would be counted again.
    if (products) await rm(join(products, 'codecov'), { recursive: true, force: true });

    const issues: Issue[] = [];
    const update = (t: TestCase, patch: Partial<TestCase>) => { Object.assign(t, patch); this.emit('test:update', { ...t }); };
    const started = new Map<string, number>();
    let read = 0;
    const pull = async () => {
      const all = await readFile(stream!, 'utf8').catch(() => '');
      const end = all.lastIndexOf('\n') + 1;
      const fresh = all.slice(read, end);
      read = Math.max(read, end);
      for (const e of readEvents(fresh, started)) {
        const t = this.tests.find((x) => x.id === e.id);
        if (e.issue) issues.push(e.issue);
        if (t) update(t, e.issue ? { message: t.message ? `${t.message}\n${e.issue.message}` : e.issue.message } : { ...(e.status ? { status: e.status, duration: e.duration } : {}), ...(e.status === 'running' ? { message: undefined } : {}), ...(e.file ? { file: e.file, line: e.line } : {}) });
      }
    };
    const timer = stream ? setInterval(() => void pull(), 200) : null;
    let message = '';
    const ok = await this.exec(r, 'swift', args, (line) => {
      const xc = /^(.+\.swift):(\d+): error: ([\w.]+) : (.+)$/.exec(line);
      if (xc) { message = xc[4]; issues.push({ severity: 'error', message: xc[4], file: xc[1], line: Number(xc[2]), source: 'test' }); }
      const st = stream ? null : /recorded an issue at ([^:]+:\d+):\d+: (.+)$/.exec(line);
      if (st) message = st[2];
      if (stream && !line.includes('Test Case ')) return;
      const t = parseTestLine(line);
      const known = t && this.tests.find((x) => x.name === t.name && (!t.suite || x.suite === t.suite));
      if (!t || !known) return;
      update(known, { status: t.status, duration: t.duration, message: t.status === 'failed' ? message : undefined });
      message = '';
    });
    if (timer) { clearInterval(timer); await pull(); await rm(dirname(stream!), { recursive: true, force: true }); }
    if (products && !this.cancelled) await this.coverage(r, products, targets.filter((t) => t.type === 'test').map((t) => t.name));
    return this.finish(r, ok, issues);
  }

  /** SwiftPM only writes a report when every test passes, so this merges the raw data itself. */
  private async coverage(r: BuildReport, products: string, targets: string[]) {
    const raw = (await readdir(join(products, 'codecov')).catch(() => [])).filter((f) => f.endsWith('.profraw')).map((f) => join(products, 'codecov', f));
    const binaries = targets.flatMap((t) => [`${t}.dll`, `${t}.exe`]).concat(`${this.workspace.project!.name}PackageTests.xctest`).map((f) => join(products, f)).filter(existsSync);
    if (!raw.length || !binaries.length) return;
    const merged = join(products, 'codecov', 'wincode.profdata');
    const m = await this.toolchain.run('llvm-profdata', ['merge', '-sparse', ...raw, '-o', merged]);
    const x = m.code === 0 ? await this.toolchain.run('llvm-cov', ['export', '-instr-profile', merged, binaries[0], ...binaries.slice(1).flatMap((b) => ['-object', b])]) : m;
    if (x.code === 0) this.emit('test:coverage', readCoverage(x.stdout, this.workspace.root));
    else r.log += `warning: Code coverage could not be read: ${x.stderr.trim().split('\n')[0]}\n`;
  }

  dispose() { this.stop(); this.dap?.kill(); if (this.stats) clearInterval(this.stats); }
}

/** Removes colour codes and normalises line endings in tool output. */
function clean(text: string): string { return text.replace(ANSI, '').replace(/\r+\n/g, '\n'); }
