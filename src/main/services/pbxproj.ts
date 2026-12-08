// Reads and minimally edits Xcode's project.pbxproj (an OpenStep property list).
import { join } from 'node:path';
import type { Target } from '@shared/types';

export type Plist = string | Plist[] | { [key: string]: Plist };
type Dict = { [key: string]: Plist };

export function parsePlist(text: string): Plist {
  let i = 0;
  const skip = () => {
    for (;;) {
      while (/\s/.test(text[i] ?? '')) i++;
      if (text.startsWith('//', i)) { const n = text.indexOf('\n', i); i = n < 0 ? text.length : n; }
      else if (text.startsWith('/*', i)) { const n = text.indexOf('*/', i); if (n < 0) throw new Error('Unterminated comment in project file'); i = n + 2; }
      else return;
    }
  };
  const expect = (c: string) => { skip(); if (text[i] !== c) throw new Error(`Invalid project file: expected “${c}” at offset ${i}`); i++; };
  const value = (): Plist => {
    skip();
    if (text[i] === '{') {
      i++;
      const out: Dict = Object.create(null);
      for (;;) {
        skip();
        if (text[i] === '}') { i++; return out; }
        const k = value() as string;
        expect('=');
        out[k] = value();
        expect(';');
      }
    }
    if (text[i] === '(') {
      i++;
      const out: Plist[] = [];
      for (;;) {
        skip();
        if (text[i] === ')') { i++; return out; }
        out.push(value());
        skip();
        if (text[i] === ',') i++;
      }
    }
    if (text[i] === '"') {
      let s = '';
      for (i++; text[i] !== '"'; i++) {
        if (i >= text.length) throw new Error('Unterminated string in project file');
        if (text[i] !== '\\') { s += text[i]; continue; }
        const c = text[++i];
        s += c === 'n' ? '\n' : c === 't' ? '\t' : c;
      }
      i++;
      return s;
    }
    const m = /^[\w.$\/:-]+/.exec(text.slice(i, i + 500));
    if (!m) throw new Error(`Invalid project file at offset ${i}`);
    i += m[0].length;
    return m[0];
  };
  return value();
}

const TYPES: Record<string, Target['type']> = {
  'com.apple.product-type.application': 'app', 'com.apple.product-type.tool': 'executable', 'com.apple.product-type.framework': 'library', 'com.apple.product-type.library.static': 'library',
  'com.apple.product-type.bundle.unit-test': 'test', 'com.apple.product-type.bundle.ui-testing': 'test',
};

export class XcodeProject {
  private objects: Record<string, Dict>;
  private root: Dict;

  constructor(readonly text: string, readonly dir: string) {
    const top = parsePlist(text) as Dict;
    this.objects = (top.objects ?? {}) as Record<string, Dict>;
    this.root = this.objects[top.rootObject as string] ?? {};
  }
  private refs(v: Plist | undefined): Dict[] { return (Array.isArray(v) ? v : []).map((id) => this.objects[id as string]).filter(Boolean); }

  /** Maps every file reference to its absolute path by walking the group tree. */
  private paths(): Map<Dict, string> {
    const out = new Map<Dict, string>();
    const walk = (g: Dict, base: string) => {
      if (out.has(g)) return;
      const tree = g.sourceTree;
      const path = tree === 'SOURCE_ROOT' ? join(this.dir, String(g.path ?? '')) : g.path ? join(base, String(g.path)) : base;
      out.set(g, path);
      for (const c of this.refs(g.children)) walk(c, path);
    };
    const main = this.objects[this.root.mainGroup as string];
    if (main) walk(main, this.dir);
    return out;
  }

  targets(): Target[] {
    const paths = this.paths();
    return this.refs(this.root.targets).map((t) => {
      // Xcode 16 synchronized folders list whole directories instead of files.
      const folders = this.refs(t.fileSystemSynchronizedGroups).map((g) => paths.get(g) ?? join(this.dir, String(g.path)));
      const files = this.refs(t.buildPhases).filter((p) => p.isa === 'PBXSourcesBuildPhase').flatMap((p) => this.refs(p.files)).map((f) => paths.get(this.objects[f.fileRef as string])).filter((p): p is string => Boolean(p));
      return { name: String(t.name), type: TYPES[String(t.productType)] ?? 'other', sources: [...folders, ...files] };
    });
  }

  /** Build settings per configuration: project level first, then the first app target. */
  private configs(): { name: string; id: string; project: boolean }[] {
    const list = (owner: Dict | undefined, project: boolean) => {
      const l = owner && this.objects[owner.buildConfigurationList as string];
      return ((l?.buildConfigurations ?? []) as string[]).map((id) => ({ id, name: String(this.objects[id]?.name), project }));
    };
    return [...list(this.root, true), ...list(this.refs(this.root.targets)[0], false)];
  }
  settings(): Record<string, Record<string, string>> {
    const out: Record<string, Record<string, string>> = {};
    for (const c of this.configs()) {
      const s = (this.objects[c.id].buildSettings ?? {}) as Dict;
      out[c.name] = { ...out[c.name], ...Object.fromEntries(Object.entries(s).map(([k, v]) => [k, Array.isArray(v) ? v.join(' ') : String(v)])) };
    }
    return out;
  }

  /** Returns the file text with one target-level setting changed, leaving everything else intact. */
  withSetting(configuration: string, key: string, value: string | null): string {
    if (!/^[A-Za-z_][\w\[\]=*.]*$/.test(key)) throw new Error(`“${key}” is not a valid build setting name`);
    const own = this.configs().filter((c) => c.name === configuration);
    const config = own.find((c) => !c.project && key in ((this.objects[c.id].buildSettings ?? {}) as Dict)) ?? own.find((c) => key in ((this.objects[c.id].buildSettings ?? {}) as Dict)) ?? own.find((c) => !c.project) ?? own[0];
    if (!config) throw new Error(`No configuration named “${configuration}”`);
    const start = new RegExp(`\\n\\t*${config.id}[^\\n=]*= \\{\\n`).exec(this.text);
    const open = start ? this.text.indexOf('buildSettings = {', start.index) : -1;
    if (open < 0) throw new Error('Could not locate the build settings in the project file');
    const from = this.text.indexOf('\n', open) + 1;
    const to = this.text.indexOf('\t\t\t};', from);
    const body = this.text.slice(from, to);
    const quoted = value !== null && (/^[\w.\/]+$/.test(value) ? value : JSON.stringify(value));
    const name = /^[\w.]+$/.test(key) ? key : `"${key}"`;
    const existing = new RegExp(`^\\t*"?${key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"? = (?:\\([^)]*\\)|"(?:[^"\\\\]|\\\\.)*"|[^;]*);\\n`, 'm');
    const line = value === null ? '' : `\t\t\t\t${name} = ${quoted};\n`;
    const next = existing.test(body) ? body.replace(existing, () => line) : body + line;
    return this.text.slice(0, from) + next + this.text.slice(to);
  }
}
