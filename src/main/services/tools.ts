// Downloads SwiftLint and SwiftFormat on request, and runs the Swift formatters and linter.
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readdir, rename, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { unzipSync } from 'fflate';
import type { Issue, SwiftFormatter, ToolId, ToolState } from '@shared/types';
import { findOnPath, run, type Toolchain } from './toolchain';

/** Official releases, pinned so a changed download is refused. */
const RELEASES: Record<ToolId, { version: string; url: string; sha256: string; exe: string }> = {
  swiftlint: { version: '0.65.1', url: 'https://github.com/realm/SwiftLint/releases/download/0.65.1/SwiftLint.amd64.zip', sha256: '7bc65a2eb0829cb16c358ec1725577b9dbd2bb987e924193f1e12f45b458e074', exe: 'swiftlint.exe' },
  swiftformat: { version: '0.64.8', url: 'https://github.com/nicklockwood/SwiftFormat/releases/download/0.64.8/SwiftFormat.amd64.msi', sha256: '4f868064207dcabe966d864a6152dfa8feb7cba4a031b3659fdd335abcdcb075', exe: 'swiftformat.exe' },
};

export async function download(url: string, limit: number): Promise<Buffer> {
  const r = await fetch(url, { signal: AbortSignal.timeout(180_000) });
  if (!r.ok) throw new Error(`The download failed (${r.status})`);
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const c of r.body as unknown as AsyncIterable<Uint8Array>) { size += c.length; if (size > limit) throw new Error('The download is too large'); chunks.push(c); }
  return Buffer.concat(chunks);
}
export const sha256 = (data: Buffer) => createHash('sha256').update(data).digest('hex');

export class Tools {
  constructor(private dir: string, private toolchain: Toolchain) {}

  private path(id: ToolId): string | null {
    const own = join(this.dir, id, RELEASES[id].exe);
    return existsSync(own) ? own : findOnPath(RELEASES[id].exe);
  }
  list(): ToolState[] {
    return (Object.keys(RELEASES) as ToolId[]).map((id) => ({ id, version: RELEASES[id].version, path: this.path(id) ?? undefined }));
  }

  async install(id: ToolId): Promise<ToolState[]> {
    const release = RELEASES[id];
    if (!release) throw new Error('Unknown tool');
    const data = await download(release.url, 80 << 20);
    if (sha256(data) !== release.sha256) throw new Error('The download does not match its published checksum, so it was not installed');
    const temp = await mkdtemp(join(tmpdir(), 'wincode-tool-'));
    try {
      let exe = join(temp, release.exe);
      if (release.url.endsWith('.zip')) await writeFile(exe, unzipSync(data, { filter: (f) => f.name === release.exe })[release.exe]);
      else {
        // An "administrative install" only unpacks the files. It changes nothing on the system and needs no rights.
        const msi = join(temp, 'tool.msi');
        await writeFile(msi, data);
        await run('msiexec.exe', ['/a', msi, '/qn', `TARGETDIR=${join(temp, 'files')}`], { timeout: 120_000 });
        const found = (await readdir(join(temp, 'files'), { recursive: true })).find((f) => f.toLowerCase().endsWith(release.exe));
        if (!found) throw new Error('The installer could not be unpacked');
        exe = join(temp, 'files', found);
      }
      const target = join(this.dir, id);
      await rm(target, { recursive: true, force: true });
      await mkdir(target, { recursive: true });
      await rename(exe, join(target, release.exe)).catch(async () => { const { copyFile } = await import('node:fs/promises'); await copyFile(exe, join(target, release.exe)); });
    } finally {
      await rm(temp, { recursive: true, force: true }).catch(() => {});
    }
    return this.list();
  }
  async remove(id: ToolId): Promise<ToolState[]> { if (RELEASES[id]) await rm(join(this.dir, id), { recursive: true, force: true }); return this.list(); }

  /** Formats Swift source, or returns null when the chosen formatter is not available. */
  async format(text: string, file: string, root: string, formatter: SwiftFormatter): Promise<string | null> {
    const [exe, args] = formatter === 'swiftformat' ? [this.path('swiftformat'), ['stdin', '--stdin-path', file, '--quiet']] : [this.toolchain.has('swift-format') ? this.toolchain.tool('swift-format') : null, ['format', '--assume-filename', file, '-']];
    if (!exe || formatter === 'basic') return null;
    const r = await run(exe, args, { cwd: root, input: text, env: this.toolchain.env, timeout: 20_000 });
    if (r.code !== 0) throw new Error(firstError(r.stderr) ?? 'The formatter could not read this file');
    return r.stdout.replace(/\r\n/g, '\n');
  }

  /** Runs SwiftLint on text, or returns null when it is not installed. */
  async lint(text: string, file: string, root: string): Promise<Issue[] | null> {
    const exe = this.path('swiftlint');
    if (!exe) return null;
    const config = existsSync(join(root, '.swiftlint.yml')) ? ['--config', join(root, '.swiftlint.yml')] : [];
    const r = await run(exe, ['lint', '--use-stdin', '--quiet', '--reporter', 'json', ...config], { cwd: root, input: text.replace(/\r\n/g, '\n'), env: this.toolchain.env, timeout: 20_000 });
    return parseLint(r.stdout, file);
  }
}

const firstError = (text: string) => /(?:^|\n)[^\n]*?error: ([^\n]+)/.exec(text)?.[1];

/** Style problems are warnings even where SwiftLint calls them errors, because the code still builds. */
export function parseLint(json: string, file: string): Issue[] {
  let list: { line?: number | null; character?: number | null; reason: string; rule_id: string }[];
  try { list = JSON.parse(json); } catch { return []; }
  return list.slice(0, 500).map((v) => ({ severity: 'warning', message: `${v.reason} (${v.rule_id})`, file, line: v.line ?? 1, column: v.character ?? 1, source: 'lint' }));
}
