// Locates the Swift toolchain and runs tools with the environment they need.
import { execFile, spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { ToolchainInfo } from '@shared/types';

export interface RunResult { code: number; stdout: string; stderr: string }

/** Runs a program without a shell, so arguments are never interpreted. */
export function run(cmd: string, args: string[], opts: { cwd?: string; env?: NodeJS.ProcessEnv; input?: string; timeout?: number } = {}): Promise<RunResult> {
  return new Promise((resolve) => {
    const child = execFile(cmd, args, { cwd: opts.cwd, env: opts.env, timeout: opts.timeout, maxBuffer: 64 << 20, windowsHide: true }, (err, stdout, stderr) => {
      const code = err ? (typeof err.code === 'number' ? err.code : -1) : 0;
      resolve({ code, stdout: String(stdout), stderr: String(stderr) || (code === -1 ? (err?.message ?? '') : '') });
    });
    if (opts.input !== undefined) child.stdin?.end(opts.input);
  });
}

export function findOnPath(exe: string): string | null {
  for (const dir of (process.env.PATH ?? process.env.Path ?? '').split(';')) {
    const p = dir && join(dir.replace(/"/g, ''), exe);
    if (p && existsSync(p)) return p;
  }
  return null;
}

/** Ends a process and everything it started. */
export function killTree(pid: number | undefined) {
  if (pid) execFile('taskkill', ['/pid', String(pid), '/t', '/f'], { windowsHide: true }, () => {});
}

export class Toolchain {
  readonly bin: string | null;
  readonly sdk: string;
  readonly env: NodeJS.ProcessEnv;

  constructor(readonly stubs: string) {
    const home = join(process.env.LOCALAPPDATA ?? '', 'Programs', 'Swift');
    const list = (p: string) => (existsSync(p) ? readdirSync(p) : []);
    const newest = list(join(home, 'Toolchains')).sort((a, b) => b.localeCompare(a, undefined, { numeric: true })).map((v) => join(home, 'Toolchains', v, 'usr', 'bin')).find((p) => existsSync(join(p, 'swift.exe')));
    const onPath = findOnPath('swift.exe');
    this.bin = onPath ? dirname(onPath) : newest ?? null;
    // LLDB delay-loads the Python bundled with Swift, which the installer leaves off PATH.
    const python = list(home).filter((d) => d.startsWith('Python')).map((d) => join(home, d, 'usr', 'bin')).filter(existsSync);
    const runtimes = list(join(home, 'Runtimes')).map((v) => join(home, 'Runtimes', v, 'usr', 'bin'));
    this.env = { ...process.env };
    const key = Object.keys(this.env).find((k) => k.toUpperCase() === 'PATH') ?? 'PATH';
    this.env[key] = [...(this.bin ? [this.bin] : []), ...python, this.env[key], ...runtimes].join(';');
    const platforms = join(home, 'Platforms');
    this.sdk = process.env.SDKROOT ?? list(platforms).map((v) => join(platforms, v, 'Windows.platform', 'Developer', 'SDKs', 'Windows.sdk')).find(existsSync) ?? '';
    if (this.sdk) this.env.SDKROOT = this.sdk;
  }

  tool(name: string): string {
    if (!this.bin) throw new Error('The Swift toolchain was not found. Install it with: winget install Swift.Toolchain');
    return join(this.bin, `${name}.exe`);
  }
  spawn(name: string, args: string[], cwd?: string): ChildProcessWithoutNullStreams { return spawn(this.tool(name), args, { cwd, env: this.env, windowsHide: true }); }
  run(name: string, args: string[], cwd?: string, input?: string) { return run(this.tool(name), args, { cwd, env: this.env, input }); }

  has(name: string) { return Boolean(this.bin && existsSync(join(this.bin, `${name}.exe`))); }
  get hasStubs() { return existsSync(join(this.stubs, 'SwiftUI.swiftmodule')); }
  /** Compiler flags that make `import SwiftUI` and `#Preview` type-check on Windows. */
  stubFlags(): string[] {
    return this.hasStubs ? ['-I', this.stubs, '-load-plugin-executable', `${join(this.stubs, 'PreviewMacroPlugin.exe')}#WinCodePreviewMacros`] : [];
  }

  async info(): Promise<ToolchainInfo> {
    const has = (t: string) => Boolean(this.bin && existsSync(join(this.bin, `${t}.exe`)));
    const version = this.bin ? await this.run('swift', ['--version']) : null;
    return {
      found: version?.code === 0, version: /Swift version ([\d.]+)/.exec(version?.stdout ?? '')?.[1] ?? '', swift: this.bin ? join(this.bin, 'swift.exe') : '',
      lspAvailable: has('sourcekit-lsp'), debuggerAvailable: has('lldb-dap'), stubsAvailable: this.hasStubs,
    };
  }
}
