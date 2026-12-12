// Checks that tools WinCode starts cannot outlive it, and that batch files get their arguments intact.
import { execFileSync, spawn } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { afterAll, describe, expect, it } from 'vitest';
import { ProcessHost } from '../../src/main/services/process/processHost';
import { runCommand } from '../../src/main/services/process/winSpawn';

const alive = (pid: number) => { try { process.kill(pid, 0); return true; } catch { return false; } };

describe.runIf(process.platform === 'win32')('process host', () => {
  const dirs: string[] = [];
  afterAll(async () => { for (const d of dirs) await rm(d, { recursive: true, force: true }); });

  it('ends a tool’s children when WinCode is killed without warning', async () => {
    // Node runs the helper's TypeScript directly, as a separate process standing in for WinCode.
    const holder = spawn(process.execPath.endsWith('node.exe') ? process.execPath : 'node', [join(import.meta.dirname, 'helpers', 'job-holder.ts')], { stdio: ['ignore', 'pipe', 'inherit'], windowsHide: true });
    const first = await new Promise<string>((resolve) => createInterface({ input: holder.stdout }).once('line', resolve));
    const { pid, assigned, contains } = JSON.parse(first);
    expect(assigned).toBe(true);
    expect(contains).toBe(true);
    expect(alive(pid)).toBe(true);
    // taskkill without /T ends only the holder, as a crash would.
    execFileSync('taskkill', ['/pid', String(holder.pid), '/f'], { windowsHide: true, stdio: 'ignore' });
    await expect.poll(() => alive(pid), { timeout: 10_000 }).toBe(false);
  }, 30_000);

  it('ends only the processes of the window that closes', async () => {
    // Each window has a host and job object of its own, as two windows running Flutter would.
    const closing = new ProcessHost();
    const staying = new ProcessHost();
    const a = closing.spawn({ label: 'ping', file: 'ping', args: ['-n', '60', '127.0.0.1'], cwd: tmpdir() });
    const b = staying.spawn({ label: 'ping', file: 'ping', args: ['-n', '60', '127.0.0.1'], cwd: tmpdir() });
    expect(closing.contains(a.pid!)).toBe(true);
    expect(closing.contains(b.pid!)).toBe(false);
    closing.dispose();
    await expect.poll(() => alive(a.pid!), { timeout: 10_000 }).toBe(false);
    expect(alive(b.pid!)).toBe(true);
    staying.dispose();
    await expect.poll(() => alive(b.pid!), { timeout: 10_000 }).toBe(false);
  });

  it('streams lines and stops a process tree', async () => {
    const host = new ProcessHost();
    const p = host.spawn({ label: 'ping', file: 'ping', args: ['-n', '60', '127.0.0.1'], cwd: tmpdir() });
    const seen: string[] = [];
    p.onLine((l) => seen.push(l));
    await expect.poll(() => seen.some((l) => l.includes('127.0.0.1')), { timeout: 10_000 }).toBe(true);
    expect(host.contains(p.pid!)).toBe(true);
    await p.stop();
    expect(p.running).toBe(false);
    expect(alive(p.pid!)).toBe(false);
    host.dispose();
  }, 30_000);

  it('passes spaces and special characters through batch files unchanged', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'wincode bat '));
    dirs.push(dir);
    // Like flutter.bat, gradlew.bat and npx.cmd, it hands its arguments to a program with %*.
    const bat = join(dir, 'print args.cmd');
    await writeFile(bat, `@echo off\r\n"${process.execPath}" -e "console.log(JSON.stringify(process.argv.slice(1)))" %*\r\n`);
    const args = ['plain', 'with space', 'a&b', 'x|y', '(parens)', 'trailing\\', 'C:\\Program Files\\x\\', 'a=b,c;d', ''];
    const r = await runCommand(bat, args);
    expect(JSON.parse(r.stdout)).toEqual(args);
    await expect(runCommand(bat, ['%PATH%'])).resolves.toMatchObject({ code: -1 });
  });
});
