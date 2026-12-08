// Installs the data parts of VS Code extensions from Open VSX: themes, snippets and grammars.
// Extension code is never unpacked or run.
import { existsSync } from 'node:fs';
import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join, posix } from 'node:path';
import { strFromU8, unzipSync } from 'fflate';
import type { ExtensionDetail, ExtensionSummary, InstalledExtension } from '@shared/types';
import { download, sha256 } from './tools';

const API = 'https://open-vsx.org/api';
const ID = /^[\w-]+\.[\w.-]+$/;

/** JSON with comments and trailing commas, as VS Code's files allow. */
export function parseJsonc(text: string): any {
  let out = '';
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '"') { const from = i++; while (i < text.length && text[i] !== '"') i += text[i] === '\\' ? 2 : 1; out += text.slice(from, i + 1); }
    else if (text.startsWith('//', i)) { while (i < text.length && text[i] !== '\n') i++; out += '\n'; }
    else if (text.startsWith('/*', i)) { const end = text.indexOf('*/', i + 2); i = end < 0 ? text.length : end + 1; }
    else {
      // Drop a comma that only trails the last item.
      if (text[i] === '}' || text[i] === ']') out = out.replace(/,\s*$/, '');
      out += text[i];
    }
  }
  return JSON.parse(out.replace(/^﻿/, ''));
}

type Manifest = Record<string, any>;
const listOf = (m: Manifest, key: string): any[] => (Array.isArray(m.contributes?.[key]) ? m.contributes[key] : []);
/** What WinCode can use from an extension, in words. */
export function usable(m: Manifest): string[] {
  const n = (key: string, one: string) => { const c = listOf(m, key).length; return c ? [`${c} ${one}${c === 1 ? '' : 's'}`] : []; };
  return [...n('themes', 'theme'), ...n('snippets', 'snippet file'), ...n('grammars', 'grammar')];
}

async function json(url: string): Promise<any> {
  const r = await fetch(url, { signal: AbortSignal.timeout(15_000) }).catch(() => null);
  if (!r) throw new Error('Open VSX could not be reached. Check your internet connection.');
  if (!r.ok) throw new Error(r.status === 404 ? 'That extension was not found' : `Open VSX answered with an error (${r.status})`);
  return r.json();
}
const fromOpenVsx = (url: unknown): url is string => typeof url === 'string' && /^https:\/\/open-vsx\.org\//.test(url);

export class Extensions {
  constructor(private dir: string) {}

  async search(query: string, category: string): Promise<ExtensionSummary[]> {
    const q = new URLSearchParams({ query, size: '40', sortBy: query ? 'relevance' : 'downloadCount', sortOrder: 'desc', ...(category ? { category } : {}) });
    const r = await json(`${API}/-/search?${q}`);
    return (r.extensions ?? []).map((e: any): ExtensionSummary => ({ id: `${e.namespace}.${e.name}`, name: e.displayName || e.name, publisher: e.namespace, description: e.description ?? '', version: e.version, downloads: e.downloadCount ?? 0 }));
  }

  async detail(id: string): Promise<ExtensionDetail> {
    const [namespace, name] = this.split(id);
    const e = await json(`${API}/${namespace}/${name}`);
    const manifest: Manifest = fromOpenVsx(e.files?.manifest) ? await json(e.files.manifest) : {};
    const icon = fromOpenVsx(e.files?.icon) ? await download(e.files.icon, 400_000).then((b) => `data:image/${/\.svg/i.test(e.files.icon) ? 'svg+xml' : 'png'};base64,${b.toString('base64')}`, () => undefined) : undefined;
    const parts = usable(manifest);
    return {
      id, name: e.displayName || name, publisher: namespace, description: e.description ?? '', version: e.version, downloads: e.downloadCount ?? 0, icon, license: e.license || undefined,
      homepage: /^https:\/\//.test(e.homepage ?? '') ? e.homepage : `https://open-vsx.org/extension/${namespace}/${name}`, provides: parts, hasCode: Boolean(manifest.main || manifest.browser),
    };
  }
  private split(id: string): [string, string] {
    if (!ID.test(id)) throw new Error('Invalid extension');
    const dot = id.indexOf('.');
    return [id.slice(0, dot), id.slice(dot + 1)];
  }

  async install(id: string): Promise<InstalledExtension[]> {
    const [namespace, name] = this.split(id);
    const e = await json(`${API}/${namespace}/${name}`);
    if (!fromOpenVsx(e.files?.download)) throw new Error('This extension has no download');
    const data = await download(e.files.download, 60 << 20);
    const published = fromOpenVsx(e.files.sha256) ? (await download(e.files.sha256, 1000)).toString('utf8').trim().split(/\s/)[0] : '';
    if (!/^[0-9a-f]{64}$/i.test(published) || published.toLowerCase() !== sha256(data)) throw new Error('The download does not match its published checksum, so it was not installed');
    await this.unpack(id, data);
    return this.installed();
  }

  /** Keeps only the manifest and the JSON files it names. */
  async unpack(id: string, vsix: Buffer): Promise<void> {
    this.split(id);
    let total = 0;
    const read = (wanted: Set<string>) => unzipSync(vsix, { filter: (f) => {
      if (!wanted.has(f.name)) return false;
      total += f.originalSize;
      if (f.originalSize > 8 << 20 || total > 30 << 20) throw new Error('This extension is too large');
      return true;
    } });
    const raw = read(new Set(['extension/package.json', 'extension/package.nls.json']));
    if (!raw['extension/package.json']) throw new Error('This is not a VS Code extension');
    const names = raw['extension/package.nls.json'] ? parseJsonc(strFromU8(raw['extension/package.nls.json'])) : {};
    const manifest: Manifest = JSON.parse(JSON.stringify(parseJsonc(strFromU8(raw['extension/package.json']))), (_, v) => { const m = typeof v === 'string' && /^%(.+)%$/.exec(v); const t = m ? names[m[1]] : undefined; return m ? (typeof t === 'string' ? t : t?.message ?? v) : v; });
    if (!usable(manifest).length) throw new Error('This extension has no themes, snippets or grammars, so WinCode cannot use it');
    const inside = (p: unknown, from = 'extension'): string | null => {
      if (typeof p !== 'string') return null;
      const full = posix.normalize(posix.join(from, p.replace(/\\/g, '/')));
      return full.startsWith('extension/') && /\.(json|jsonc|code-snippets|tmLanguage)$/i.test(full) ? full : null;
    };
    const files: Record<string, string> = {};
    let next = new Set(['themes', 'snippets', 'grammars', 'languages'].flatMap((k) => listOf(manifest, k).map((x) => inside(k === 'languages' ? x.configuration : x.path))).filter((p): p is string => Boolean(p)));
    // Themes can include other theme files.
    for (let round = 0; next.size && round < 4; round++) {
      const got = read(next);
      next = new Set();
      for (const [path, bytes] of Object.entries(got)) {
        files[path.slice(10)] = strFromU8(bytes);
        const include = /"include"\s*:\s*"([^"]+)"/.exec(files[path.slice(10)])?.[1];
        const more = include && inside(include, posix.dirname(path));
        if (more && !(more.slice(10) in files)) next.add(more);
      }
    }
    const { displayName, description, version, contributes } = manifest;
    const keep = Object.fromEntries(['themes', 'snippets', 'grammars', 'languages'].map((k) => [k, listOf(manifest, k)]));
    await mkdir(this.dir, { recursive: true });
    await writeFile(join(this.dir, `${id}.json`), JSON.stringify({ id, name: displayName || id, description: description ?? '', version, contributes: contributes ? keep : {}, files }));
  }

  async installed(): Promise<InstalledExtension[]> {
    if (!existsSync(this.dir)) return [];
    const out: InstalledExtension[] = [];
    for (const f of await readdir(this.dir)) {
      if (!f.endsWith('.json')) continue;
      try { out.push(this.load(JSON.parse(await readFile(join(this.dir, f), 'utf8')))); } catch { /* Skip a damaged file rather than losing every extension. */ }
    }
    return out;
  }
  private load(e: any): InstalledExtension {
    const file = (p: unknown, from = ''): { path: string; data: any } | null => {
      if (typeof p !== 'string') return null;
      const path = posix.normalize(posix.join(from, p));
      try { return e.files[path] === undefined ? null : { path, data: parseJsonc(e.files[path]) }; } catch { return null; }
    };
    const theme = (p: unknown, from = '', depth = 0): any => {
      const t = file(p, from);
      if (!t) return null;
      const base = t.data.include && depth < 4 ? theme(t.data.include, posix.dirname(t.path), depth + 1) : null;
      return { colors: { ...base?.colors, ...t.data.colors }, tokenColors: [...(base?.tokenColors ?? []), ...(Array.isArray(t.data.tokenColors) ? t.data.tokenColors : [])] };
    };
    return {
      id: e.id, name: e.name, description: e.description, version: e.version,
      themes: (e.contributes.themes ?? []).flatMap((t: any) => { const data = theme(t.path); return data ? [{ id: `${e.id}/${t.label ?? t.id}`, label: String(t.label ?? t.id), dark: t.uiTheme !== 'vs' && t.uiTheme !== 'hc-light', ...data }] : []; }),
      snippets: (e.contributes.snippets ?? []).flatMap((s: any) => { const f = file(s.path); return f && typeof s.language === 'string' ? [{ language: s.language, items: f.data }] : []; }),
      grammars: (e.contributes.grammars ?? []).flatMap((g: any) => { const f = file(g.path); return f && g.language && g.scopeName ? [{ language: g.language, scope: g.scopeName, grammar: f.data, extensions: (e.contributes.languages ?? []).filter((l: any) => l.id === g.language).flatMap((l: any) => l.extensions ?? []) }] : []; }),
    };
  }
  async remove(id: string): Promise<InstalledExtension[]> { this.split(id); await rm(join(this.dir, `${id}.json`), { force: true }); return this.installed(); }
}
