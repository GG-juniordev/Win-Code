// Keeps archived builds and crash reports, measures app size, and turns crash addresses into code locations.
import { existsSync } from 'node:fs';
import { cp, mkdir, open, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { basename, extname, join, relative } from 'node:path';
import { unzipSync } from 'fflate';
import type { Archive, CrashFrame, CrashReport, SizeReport } from '@shared/types';
import type { Toolchain } from './toolchain';

// MARK: Crash reports

/** Reads the backtrace Swift prints when a program crashes. */
export function parseBacktrace(output: string): Pick<CrashReport, 'reason' | 'threads' | 'raw'> | null {
  // In a terminal the report is laid out differently from a pipe, with source excerpts between frames.
  const at = output.lastIndexOf('Program crashed: ');
  if (at < 0) return null;
  // The message explains more than the processor exception, when there is one.
  const fatal = [...output.slice(0, at).matchAll(/Fatal error(?:: (.+))?/g)].at(-1);
  const text = output.slice(at);
  const threads: CrashReport['threads'] = [];
  for (const line of text.slice(0, text.search(/^Registers:/m) < 0 ? undefined : text.search(/^Registers:/m)).split('\n')) {
    const head = /^Thread (\d+)(?: "([^"]+)")?( crashed)?:/.exec(line);
    if (head) { threads.push({ name: head[2] ? `Thread ${head[1]}, ${head[2]}` : `Thread ${head[1]}`, crashed: Boolean(head[3]), frames: [] }); continue; }
    const f = /^\d+\s+(?:\[[^\]]+\]\s+)*(?:0x([0-9a-f]+)\s+)?(.+?)(?: in (\S+(?: \S+)*?\.(?:exe|dll|so|xctest)))?(?: at (.+?):(\d+)(?::\d+)?)?$/i.exec(line.trim());
    if (f && (f[1] || f[3]) && threads.length) threads.at(-1)!.frames.push({ name: f[2] === '<unknown>' ? `0x${f[1]}` : f[2].replace(/ \+ \d+$/, ''), image: f[3] ?? '', file: f[4], line: f[5] ? Number(f[5]) : undefined });
  }
  return { reason: fatal ? (fatal[1] ?? 'Fatal error').trim() : /crashed: (.+?)(?: at 0x[0-9a-f]+)?(?: \*\*\*|:?\s*$)/m.exec(text)?.[1] ?? 'Crashed', threads: threads.filter((t) => t.frames.length), raw: output.slice(-200_000) };
}

interface IpsImage { uuid: string; name: string }
interface Ips extends Omit<CrashReport, 'id'> { images: IpsImage[]; offsets: Map<CrashFrame, { image: number; offset: number }> }
/** Reads an iPhone crash report: one line of JSON about the report, then the report itself. */
export function parseIps(text: string): Ips {
  const cut = text.indexOf('\n');
  let head: any;
  let body: any;
  try { head = JSON.parse(text.slice(0, cut)); body = JSON.parse(text.slice(cut + 1)); } catch { throw new Error('This is not an iPhone crash report (.ips)'); }
  if (!Array.isArray(body.threads)) throw new Error('This report has no threads. Only crash reports can be opened.');
  const images: IpsImage[] = (body.usedImages ?? []).map((i: any) => ({ uuid: String(i.uuid ?? '').replace(/-/g, '').toLowerCase(), name: i.name ?? 'Unknown' }));
  const offsets: Ips['offsets'] = new Map();
  const threads = body.threads.map((t: any, n: number) => ({
    name: [`Thread ${n}`, t.name ?? t.queue].filter(Boolean).join(', '), crashed: Boolean(t.triggered) || n === body.faultingThread,
    frames: (t.frames ?? []).map((f: any): CrashFrame => {
      const image = images[f.imageIndex]?.name ?? '';
      const frame: CrashFrame = { name: f.symbol ?? `${image || 'Unknown'} + ${f.imageOffset ?? 0}`, image, file: f.sourceFile, line: f.sourceLine };
      if (!f.symbol && typeof f.imageOffset === 'number') offsets.set(frame, { image: f.imageIndex, offset: f.imageOffset });
      return frame;
    }),
  }));
  const e = body.exception ?? {};
  const asi = Object.values(body.asi ?? {}).flat().filter((x) => typeof x === 'string').join(' ');
  return {
    app: head.app_name ?? body.procName ?? 'App', version: head.app_version, source: 'device', createdAt: Date.parse(String(body.captureTime ?? head.timestamp ?? '').replace(/(\d\d:\d\d:\d\d)\.\d+ /, '$1 ')) || Date.now(),
    device: [body.modelCode, body.osVersion?.train].filter(Boolean).join(', '), reason: [asi || body.termination?.indicator, [e.type, e.signal && `(${e.signal})`].filter(Boolean).join(' ')].filter(Boolean).join('. ') || 'Crashed',
    threads, raw: text.slice(0, 500_000), images, offsets,
  };
}

/** UUID and load address of each architecture in an Apple binary. */
export async function readMachO(path: string): Promise<{ uuid: string; base: bigint; arch: string }[]> {
  const file = await open(path, 'r');
  try {
    const read = async (at: number, length: number) => { const b = Buffer.alloc(length); await file.read(b, 0, length, at); return b; };
    const head = await read(0, 8);
    const slices: number[] = [];
    if (head.readUInt32BE(0) === 0xcafebabe) { const n = Math.min(8, head.readUInt32BE(4)); const list = await read(8, n * 20); for (let i = 0; i < n; i++) slices.push(list.readUInt32BE(i * 20 + 8)); } else slices.push(0);
    const out = [];
    for (const at of slices) {
      const h = await read(at, 32);
      if (h.readUInt32LE(0) !== 0xfeedfacf) continue;
      const commands = await read(at + 32, Math.min(1 << 20, h.readUInt32LE(20)));
      let uuid = '';
      let base = 0n;
      for (let i = 0, n = h.readUInt32LE(16), p = 0; i < n && p + 8 <= commands.length; i++) {
        const [cmd, size] = [commands.readUInt32LE(p), commands.readUInt32LE(p + 4)];
        if (cmd === 0x1b) uuid = commands.subarray(p + 8, p + 24).toString('hex');
        if (cmd === 0x19 && commands.subarray(p + 8, p + 24).toString('latin1').startsWith('__TEXT\0')) base = commands.readBigUInt64LE(p + 24);
        if (size < 8) break;
        p += size;
      }
      out.push({ uuid, base, arch: h.readUInt32LE(4) === 0x0100000c ? 'arm64' : 'x86_64' });
    }
    return out;
  } finally { await file.close(); }
}

// MARK: App size

const kindOf = (name: string): string => {
  const n = name.toLowerCase();
  const ext = extname(n);
  if (/\.dsym\/|\.(pdb|bcsymbolmap)$/.test(n)) return 'Debug Symbols';
  if (/\/frameworks\/|\.dylib$|\.dll$/.test(n)) return 'Frameworks';
  if (n.endsWith('assets.car')) return 'Asset Catalog';
  if (/\.(png|jpe?g|gif|webp|heic|svg|pdf)$/.test(n)) return 'Images';
  if (/\.(mp[34]|m4a|wav|mov|caf|aac)$/.test(n)) return 'Audio and Video';
  if (/\.(ttf|otf|woff2?)$/.test(n)) return 'Fonts';
  if (/\.lproj\/|\.(strings|stringsdict|xcstrings)$/.test(n)) return 'Translations';
  if (/_codesignature\/|\.mobileprovision$|^meta-inf/.test(n)) return 'Signing';
  // An iOS program has no extension and the same name as its folder.
  if (ext === '.exe' || /\/([^/]+)\.(app|appex)\/\1$/.test(n)) return 'Program Code';
  return 'Other Files';
};

async function walk(dir: string): Promise<{ name: string; path: string; size: number }[]> {
  const out: { name: string; path: string; size: number }[] = [];
  for (const e of await readdir(dir, { recursive: true, withFileTypes: true }).catch(() => [])) {
    if (!e.isFile()) continue;
    const path = join(e.parentPath, e.name);
    out.push({ name: relative(dir, path).replace(/\\/g, '/'), path, size: (await stat(path)).size });
  }
  return out;
}

export class Organizer {
  private archives: string;
  private crashes: string;
  constructor(dir: string, private toolchain: Toolchain, private project: () => { root: string; name: string } | null) {
    this.archives = join(dir, 'archives');
    this.crashes = join(dir, 'crashes');
  }
  private id() { return new Date().toISOString().replace(/\D/g, '').slice(0, 17); }
  private at(kind: 'archive' | 'crash', id: string) {
    if (!/^\d{6,20}$/.test(id)) throw new Error('Unknown item');
    return kind === 'archive' ? join(this.archives, id) : join(this.crashes, `${id}.json`);
  }
  private get cloud() { const p = this.project(); return p ? join(p.root, '.wincode', 'cloud') : ''; }

  async list(): Promise<{ archives: Archive[]; crashes: CrashReport[] }> {
    const archives: Archive[] = [];
    for (const id of await readdir(this.archives).catch(() => [])) { try { archives.push({ ...JSON.parse(await readFile(join(this.archives, id, 'info.json'), 'utf8')), id, path: join(this.archives, id, 'Products') }); } catch { /* Not an archive. */ } }
    for (const id of await readdir(this.cloud).catch(() => [])) { const path = join(this.cloud, id); if (/^\d+$/.test(id)) archives.push({ id: `cloud-${id}`, name: this.project()!.name, kind: 'ios', createdAt: (await stat(path)).mtimeMs, path }); }
    const crashes: CrashReport[] = [];
    for (const f of await readdir(this.crashes).catch(() => [])) { try { crashes.push(JSON.parse(await readFile(join(this.crashes, f), 'utf8'))); } catch { /* Unreadable. */ } }
    return { archives: archives.sort((a, b) => b.createdAt - a.createdAt), crashes: crashes.sort((a, b) => b.createdAt - a.createdAt) };
  }

  /** Copies a finished release build, with the resources and libraries it needs. */
  async add(name: string, products: string, exe: string): Promise<string> {
    const id = this.id();
    const to = join(this.archives, id, 'Products');
    await mkdir(to, { recursive: true });
    for (const f of await readdir(products, { withFileTypes: true })) {
      if (f.name === `${exe}.exe` || (f.isDirectory() && f.name.endsWith('.resources')) || (f.isFile() && f.name.endsWith('.dll') && !/Tests\.dll$/.test(f.name))) await cp(join(products, f.name), join(to, f.name), { recursive: true });
    }
    await writeFile(join(this.archives, id, 'info.json'), JSON.stringify({ name, kind: 'windows', createdAt: Date.now() }));
    return id;
  }
  async remove(kind: 'archive' | 'crash', id: string) {
    const cloud = /^cloud-(\d+)$/.exec(id);
    await rm(cloud && this.cloud ? join(this.cloud, cloud[1]) : this.at(kind, id), { recursive: true, force: true });
  }

  async size(id: string): Promise<SizeReport> {
    const root = (await this.list()).archives.find((a) => a.id === id)?.path;
    if (!root) throw new Error('This archive no longer exists');
    let files = (await walk(root)).map((f) => ({ ...f, download: 0 }));
    let download: number | undefined;
    const app = files.find((f) => f.name.endsWith('.ipa')) ?? files.find((f) => f.name.endsWith('-app.zip'));
    if (app) {
      download = app.size;
      files = [];
      // Only the file list is read; nothing is unpacked.
      unzipSync(await readFile(app.path), { filter: (f) => { if (!f.name.endsWith('/')) files.push({ name: f.name.replace(/^Payload\//, ''), path: '', size: f.originalSize, download: f.size }); return false; } });
    }
    const kinds = new Map<string, number>();
    const add = (k: string, n: number) => kinds.set(k, (kinds.get(k) ?? 0) + n);
    for (const f of files) {
      const debug = f.name.endsWith('.exe') ? await this.debugSize(f.path) : 0;
      if (debug) add('Debug Symbols', debug);
      add(kindOf(`/${f.name}`), f.size - debug);
    }
    return { total: files.reduce((n, f) => n + f.size, 0), download, kinds: [...kinds].map(([name, size]) => ({ name, size })).sort((a, b) => b.size - a.size), files: files.map(({ name, size }) => ({ name, size })).sort((a, b) => b.size - a.size).slice(0, 40) };
  }
  private async debugSize(exe: string) {
    const r = await this.toolchain.run('llvm-size', ['-A', '-d', exe]).catch(() => null);
    return r?.code === 0 ? [...r.stdout.matchAll(/^\.debug\S*\s+(\d+)/gm)].reduce((n, m) => n + Number(m[1]), 0) : 0;
  }

  async save(crash: Omit<CrashReport, 'id'>): Promise<CrashReport> {
    const full: CrashReport = { ...crash, id: this.id() };
    await mkdir(this.crashes, { recursive: true });
    await writeFile(join(this.crashes, `${full.id}.json`), JSON.stringify(full));
    return full;
  }

  async importIps(path: string): Promise<CrashReport> {
    const { images, offsets, ...crash } = parseIps(await readFile(path, 'utf8'));
    const wanted = new Set([...offsets.values()].map((o) => images[o.image]?.uuid));
    const places = [this.archives, this.cloud].filter((d) => d && existsSync(d));
    const symbols = new Map<string, { path: string; base: bigint; arch: string }>();
    for (const dir of places) for (const f of await walk(dir)) if (/\.dSYM\/Contents\/Resources\/DWARF\//i.test(f.name)) for (const m of await readMachO(f.path).catch(() => [])) if (wanted.has(m.uuid)) symbols.set(m.uuid, { path: f.path, ...m });
    let missing = 0;
    for (const [frame, { image, offset }] of offsets) {
      const s = symbols.get(images[image]?.uuid);
      if (!s) { if (frame.image === crash.app || images[image]?.name === crash.app) missing++; continue; }
      const r = await this.toolchain.run('llvm-symbolizer', [`--obj=${s.path}`, `--default-arch=${s.arch}`, '--output-style=JSON', '--no-inlines', `0x${(s.base + BigInt(offset)).toString(16)}`]);
      try { const hit = JSON.parse(r.stdout)[0]?.Symbol?.[0] ?? JSON.parse(r.stdout).Symbol?.[0]; if (hit?.FunctionName) Object.assign(frame, { name: hit.FunctionName, file: hit.FileName || undefined, line: hit.Line || undefined }); } catch { /* Keep the address. */ }
    }
    return this.save({ ...crash, note: missing ? `No debug symbols match this version of ${crash.app}, so its own functions show as addresses. Download the signed cloud build it came from, then import the report again.` : undefined });
  }
}

/** The file in this project that a crash location points at. Builds on other machines have other folders. */
export async function locate(root: string, file: string): Promise<string | null> {
  if (existsSync(file) && file.toLowerCase().startsWith(root.toLowerCase())) return file;
  const name = basename(file.replace(/\\/g, '/'));
  const hits = (await readdir(root, { recursive: true, withFileTypes: true })).filter((e) => e.isFile() && e.name === name && !/[\\/]\.(build|git|wincode)([\\/]|$)/.test(e.parentPath));
  return hits.length === 1 ? join(hits[0].parentPath, hits[0].name) : null;
}
