// Starts programs, including the batch files that Flutter, npm and Gradle ship as, without letting arguments become commands.
import { spawn, type ChildProcessWithoutNullStreams, type SpawnOptionsWithoutStdio } from 'node:child_process';
import { extname } from 'node:path';
import type { RunResult } from '../toolchain';

const isBatch = (file: string) => /^\.(bat|cmd)$/i.test(extname(file));

/**
 * Quotes one argument for cmd.exe. Node refuses to start batch files without a shell (CVE-2024-27980), and cmd.exe expands
 * `%` even inside quotes, so arguments that cmd.exe would reinterpret are refused rather than escaped.
 */
export function quoteForCmd(arg: string): string {
  if (/[%"\r\n^]/.test(arg)) throw new Error(`This value can’t be passed to a batch file safely: ${arg}`);
  if (arg === '') return '""';
  // A backslash before the closing quote would escape it for the program that reads the arguments.
  return /[\s&|<>()@,;=!]/.test(arg) ? `"${arg.replace(/(\\+)$/, '$1$1')}"` : arg;
}

/** What to start for a program and its arguments: batch files go through cmd.exe with AutoRun and delayed expansion off. */
export function commandFor(file: string, args: string[]): { file: string; args: string[]; verbatim: boolean } {
  if (!isBatch(file)) return { file, args, verbatim: false };
  const line = [file, ...args].map(quoteForCmd).join(' ');
  return { file: process.env.ComSpec ?? 'cmd.exe', args: ['/d', '/v:off', '/s', '/c', `"${line}"`], verbatim: true };
}

export function spawnCommand(file: string, args: string[], opts: SpawnOptionsWithoutStdio = {}): ChildProcessWithoutNullStreams {
  const c = commandFor(file, args);
  return spawn(c.file, c.args, { windowsHide: true, ...opts, windowsVerbatimArguments: c.verbatim });
}

/** Runs a program, or a batch file, to completion. */
export function runCommand(file: string, args: string[], opts: { cwd?: string; env?: NodeJS.ProcessEnv; timeout?: number; input?: string } = {}): Promise<RunResult> {
  return new Promise((resolve) => {
    let child: ChildProcessWithoutNullStreams;
    try { child = spawnCommand(file, args, { cwd: opts.cwd, env: opts.env }); } catch (e) { resolve({ code: -1, stdout: '', stderr: (e as Error).message }); return; }
    const out: Buffer[] = [];
    const err: Buffer[] = [];
    const timer = opts.timeout ? setTimeout(() => { child.kill(); }, opts.timeout) : null;
    if (opts.input !== undefined) child.stdin.end(opts.input); else child.stdin.end();
    child.stdout.on('data', (b: Buffer) => out.push(b));
    child.stderr.on('data', (b: Buffer) => err.push(b));
    child.on('error', (e) => { if (timer) clearTimeout(timer); resolve({ code: -1, stdout: '', stderr: e.message }); });
    child.on('close', (code) => { if (timer) clearTimeout(timer); resolve({ code: code ?? -1, stdout: Buffer.concat(out).toString('utf8'), stderr: Buffer.concat(err).toString('utf8') }); });
  });
}
