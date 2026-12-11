// The open project: its files, targets, templates and change notifications.
import { watch, type FSWatcher } from 'node:fs';
import { mkdir, readdir, readFile, rename, stat, writeFile } from 'node:fs/promises';
import { basename, dirname, extname, isAbsolute, join, relative, resolve } from 'node:path';
import type { FileNode, Project, SearchHit, SearchOptions, Target, TemplateId, PackageDependency } from '@shared/types';
import { detectFramework } from './frameworks/detect';
import { XcodeProject } from './pbxproj';
import { templateFiles } from './templates';
import type { Toolchain } from './toolchain';

const HIDDEN = new Set(['.git', '.build', '.wincode', '.swiftpm', 'node_modules', 'DerivedData', '.DS_Store', 'xcuserdata', '.vs']);
/** Generated folders of Flutter and React Native projects. A Swift project's own `build` folder stays visible. */
const FRAMEWORK_HIDDEN = new Set([...HIDDEN, '.dart_tool', 'build', '.gradle', 'Pods', '.expo', '.idea', '.cxx', '.kotlin']);
const TEXT_LIMIT = 4 << 20;

/**
 * Swift for Windows is built with its own internal checks on, and one of them (the AST verifier) crashes on some valid
 * SwiftUI code. Xcode's compiler never runs it, so neither does WinCode.
 */
export const SELF_CHECK = ['-Xfrontend', '-disable-ast-verifier'];

export class Workspace {
  project: Project | null = null;
  private watcher: FSWatcher | null = null;
  private pending = new Set<string>();
  private timer: NodeJS.Timeout | null = null;

  constructor(private toolchain: Toolchain, private onChange: (paths: string[]) => void) {}

  get root(): string {
    if (!this.project) throw new Error('No project is open');
    return this.project.root;
  }

  /** Resolves a path and refuses anything outside the open project. */
  inside(path: string): string {
    const full = resolve(this.root, path);
    const rel = relative(this.root, full);
    if (rel.startsWith('..') || isAbsolute(rel)) throw new Error('That path is outside the open project');
    return full;
  }

  async open(path: string, trusted: boolean): Promise<Project> {
    this.close();
    let root = resolve(path);
    let projectFile: string | undefined;
    if (extname(root) === '.xcodeproj') { projectFile = root; root = dirname(root); }
    else if (basename(root) === 'Package.swift') root = dirname(root);
    if (!(await stat(root)).isDirectory()) root = dirname(root);
    const names = await readdir(root);
    projectFile ??= names.filter((n) => n.endsWith('.xcodeproj')).map((n) => join(root, n))[0];
    const isPackage = names.includes('Package.swift');
    const framework = projectFile || isPackage ? null : await detectFramework(root);
    const kind = projectFile ? 'xcodeproj' : isPackage ? 'package' : framework?.framework ?? 'folder';
    this.project = { root, name: projectFile ? basename(projectFile, '.xcodeproj') : basename(root), kind, projectFile, targets: [], usesSwiftUI: false, trusted, ...(framework ? { framework } : {}) };
    await this.refresh();
    this.watcher = watch(root, { recursive: true }, (_, file) => {
      if (!file || String(file).split(/[\\/]/).some((p) => this.hidden.has(p))) return;
      this.pending.add(join(root, String(file)));
      this.timer ??= setTimeout(() => { this.timer = null; const paths = [...this.pending]; this.pending.clear(); this.onChange(paths); }, 120);
    });
    this.watcher.on('error', () => {});
    return this.project;
  }

  close() {
    this.watcher?.close();
    this.watcher = null;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.project = null;
  }

  /** Folders the navigator, search and file watcher leave out. */
  private get hidden() { return this.project?.framework ? FRAMEWORK_HIDDEN : HIDDEN; }

  /** Re-reads targets and regenerates language server configuration. */
  async refresh(): Promise<Project> {
    const p = this.project!;
    if (p.framework) {
      // Flutter and React Native apps are not built with Swift, even though their ios folder has Swift files.
      p.framework = (await detectFramework(p.root)) ?? p.framework;
      return p;
    }
    if (p.kind === 'xcodeproj') p.targets = new XcodeProject(await readFile(join(p.projectFile!, 'project.pbxproj'), 'utf8'), p.root).targets();
    else if (p.kind === 'package' && p.trusted) p.targets = await this.packageTargets(p.root);
    const sources = await this.swiftFiles();
    p.usesSwiftUI = false;
    for (const f of sources) if (/^\s*import SwiftUI\b/m.test(await readFile(f, 'utf8').catch(() => ''))) { p.usesSwiftUI = true; break; }
    if (p.kind !== 'package') await this.writeCompilationDatabase(sources);
    return p;
  }

  private async packageTargets(root: string): Promise<Target[]> {
    const r = await this.toolchain.run('swift', ['package', 'describe', '--type', 'json'], root);
    try {
      const d = JSON.parse(r.stdout.slice(r.stdout.indexOf('{')));
      return d.targets.map((t: any) => ({ name: t.name, type: t.type === 'executable' ? 'executable' : t.type === 'test' ? 'test' : t.type === 'library' ? 'library' : 'other', sources: [join(root, t.path)] }));
    } catch {
      return [];
    }
  }

  async swiftFiles(under = this.root): Promise<string[]> {
    const out: string[] = [];
    const walk = async (dir: string, depth: number) => {
      for (const e of await readdir(dir, { withFileTypes: true }).catch(() => [])) {
        if (this.hidden.has(e.name) || depth > 12 || out.length > 5000) continue;
        if (e.isDirectory()) await walk(join(dir, e.name), depth + 1);
        else if (e.name.endsWith('.swift') && e.name !== 'Package.swift') out.push(join(dir, e.name));
      }
    };
    await walk(under, 0);
    return out;
  }

  /** Groups source files by the target that compiles them. */
  async modules(sources?: string[]): Promise<{ name: string; files: string[]; type: Target['type'] }[]> {
    const p = this.project!;
    const all = sources ?? (await this.swiftFiles());
    const within = (f: string, s: string) => f === s || f.startsWith(s + '\\') || f.startsWith(s + '/');
    const groups = p.targets.map((t) => ({ name: t.name.replace(/\W/g, '_'), type: t.type, files: all.filter((f) => t.sources.some((s) => within(f, s))) })).filter((g) => g.files.length);
    const rest = all.filter((f) => !groups.some((g) => g.files.includes(f)));
    return rest.length && !groups.length ? [{ name: p.name.replace(/\W/g, '_') || 'App', type: 'other', files: rest }] : groups;
  }

  compilerArgs(module: string, files: string[]): string[] {
    const script = files.some((f) => basename(f) === 'main.swift') || files.length === 1;
    return ['-module-name', module, ...(script ? [] : ['-parse-as-library']), '-swift-version', '5', '-sdk', this.toolchain.sdk, ...SELF_CHECK, ...this.toolchain.stubFlags(), ...files];
  }

  private async writeCompilationDatabase(sources: string[]) {
    const entries = (await this.modules(sources)).flatMap((m) => m.files.map((file) => ({ directory: this.root, file, arguments: ['swiftc', ...this.compilerArgs(m.name, m.files)] })));
    const dir = join(this.root, '.wincode');
    const text = JSON.stringify(entries, null, 1);
    if ((await readFile(join(dir, 'compile_commands.json'), 'utf8').catch(() => '')) === text) return;
    await mkdir(dir, { recursive: true });
    await writeFile(join(dir, '.gitignore'), '*\n');
    await writeFile(join(dir, 'compile_commands.json'), text);
  }

  // MARK: Files

  async tree(dir = this.root, depth = 0): Promise<FileNode> {
    const node: FileNode = { name: basename(dir), path: dir, dir: true, children: [] };
    if (depth > 12) return node;
    const entries = await readdir(dir, { withFileTypes: true }).catch(() => []);
    for (const e of entries) {
      if (this.hidden.has(e.name) || e.name.endsWith('.xcodeproj') || e.name.endsWith('.xcworkspace')) continue;
      const path = join(dir, e.name);
      // Bundles such as asset catalogs open in their own editor.
      if (e.isDirectory() && e.name.endsWith('.xcassets')) node.children!.push({ name: e.name, path, dir: false });
      else node.children!.push(e.isDirectory() ? await this.tree(path, depth + 1) : { name: e.name, path, dir: false });
    }
    node.children!.sort((a, b) => Number(b.dir) - Number(a.dir) || a.name.localeCompare(b.name, undefined, { numeric: true }));
    return node;
  }

  /** Lists the colour, image and icon sets in an asset catalog. */
  async catalog(path: string): Promise<{ name: string; path: string; contents: any }[]> {
    const out: { name: string; path: string; contents: any }[] = [];
    const walk = async (dir: string, depth: number) => {
      for (const e of await readdir(dir, { withFileTypes: true }).catch(() => [])) {
        if (!e.isDirectory() || depth > 6) continue;
        const full = join(dir, e.name);
        if (!/set$/.test(extname(e.name))) { await walk(full, depth + 1); continue; }
        const text = await readFile(join(full, 'Contents.json'), 'utf8').catch(() => '{}');
        let contents = {};
        try { contents = JSON.parse(text); } catch { /* Show the set even when its metadata is damaged. */ }
        out.push({ name: basename(e.name, extname(e.name)), path: full, contents });
      }
    };
    await walk(this.inside(path), 0);
    return out;
  }

  async read(path: string): Promise<string> {
    const full = this.inside(path);
    if ((await stat(full)).size > TEXT_LIMIT) throw new Error('This file is too large to edit (over 4 MB)');
    const data = await readFile(full);
    if (data.subarray(0, 8000).includes(0)) throw new Error('This file is not text');
    return data.toString('utf8');
  }
  async readDataUrl(path: string): Promise<string> {
    const full = this.inside(path);
    if ((await stat(full)).size > 16 << 20) throw new Error('This image is too large to preview');
    const type = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp', '.svg': 'image/svg+xml' }[extname(full).toLowerCase()];
    if (!type) throw new Error('This file is not a supported image');
    return `data:${type};base64,${(await readFile(full)).toString('base64')}`;
  }
  async write(path: string, content: string) { await writeFile(this.inside(path), content); }
  async create(path: string, dir: boolean, content = '') {
    const full = this.inside(path);
    if (dir) { await mkdir(full); return; }
    await mkdir(dirname(full), { recursive: true });
    await writeFile(full, content, { flag: 'wx' });
  }
  async rename(from: string, to: string) {
    const target = this.inside(to);
    const exists = await stat(target).then(() => true, () => false);
    if (exists && this.inside(from).toLowerCase() !== target.toLowerCase()) throw new Error(`“${basename(target)}” already exists`);
    await rename(this.inside(from), target);
  }

  // MARK: Search

  async find(o: SearchOptions): Promise<SearchHit[]> {
    const re = searchPattern(o);
    const hits: SearchHit[] = [];
    if (!o.query) return hits;
    for (const file of await this.textFiles()) {
      const text = await this.read(file).catch(() => '');
      const lines = text.split(/\r?\n/);
      for (let i = 0; i < lines.length && hits.length < 2000; i++) {
        if (lines[i].length > 2000) continue;
        for (const m of lines[i].matchAll(re)) if (m[0]) hits.push({ file, line: i + 1, column: m.index + 1, length: m[0].length, text: lines[i] });
      }
    }
    return hits;
  }
  async replace(o: SearchOptions, replacement: string, files: string[]): Promise<number> {
    let count = 0;
    const re = searchPattern(o);
    for (const file of files) {
      const text = await this.read(file);
      let n = 0;
      const next = text.split('\n').map((l) => l.replace(re, (...m) => { n++; return o.regex ? replacement.replace(/\$(\d)/g, (_, d) => (typeof m[d] === 'string' ? m[d] : '')) : replacement; })).join('\n');
      if (n) await this.write(file, next);
      count += n;
    }
    return count;
  }
  private async textFiles(): Promise<string[]> {
    const out: string[] = [];
    const walk = (n: FileNode) => { for (const c of n.children ?? []) if (c.dir) walk(c); else if (!/\.(png|jpe?g|gif|webp|ico|pdf|zip|exe|dll|xcassets|ipa)$/i.test(c.name)) out.push(c.path); };
    walk(await this.tree());
    return out;
  }

  /** Packages the project uses: resolved versions first, then anything only declared. */
  async dependencies(): Promise<PackageDependency[]> {
    const p = this.project;
    if (!p) return [];
    const read = (f: string) => readFile(f, 'utf8').catch(() => '');
    const resolved = await read(p.projectFile ? join(p.projectFile, 'project.xcworkspace', 'xcshareddata', 'swiftpm', 'Package.resolved') : join(p.root, 'Package.resolved'));
    const declared = await read(p.projectFile ? join(p.projectFile, 'project.pbxproj') : join(p.root, 'Package.swift'));
    return parseDependencies(resolved, declared);
  }
}

export function parseDependencies(resolved: string, declared: string): PackageDependency[] {
  const out = new Map<string, PackageDependency>();
  const key = (url: string) => url.replace(/\.git$/, '').split('/').at(-1)!.toLowerCase();
  try {
    const file = JSON.parse(resolved);
    for (const pin of file.pins ?? file.object?.pins ?? []) {
      const url = String(pin.location ?? pin.repositoryURL ?? '');
      out.set(key(url), { name: pin.package ?? url.replace(/\.git$/, '').split('/').at(-1) ?? pin.identity, url, version: pin.state?.version ?? pin.state?.branch ?? pin.state?.revision?.slice(0, 7) });
    }
  } catch { /* Not resolved yet. */ }
  const urls = [...declared.matchAll(/\.package\(\s*(?:name:\s*"[^"]*",\s*)?url:\s*"([^"]+)"(?:,\s*(?:from:\s*|exact:\s*|\.upToNext\w+\(from:\s*)"([^"]+)")?/g), ...declared.matchAll(/repositoryURL = "([^"]+)";[^}]*?(?:minimumVersion|version) = ([\d.]+);/g)];
  for (const [, url, version] of urls) if (!out.has(key(url))) out.set(key(url), { name: url.replace(/\.git$/, '').split('/').at(-1)!, url, version });
  for (const [, path] of declared.matchAll(/\.package\(\s*(?:name:\s*"[^"]*",\s*)?path:\s*"([^"]+)"/g)) out.set(path, { name: path.split('/').at(-1)!, version: 'local' });
  return [...out.values()].sort((a, b) => a.name.localeCompare(b.name));
}

function searchPattern(o: SearchOptions): RegExp {
  const body = o.regex ? o.query : o.query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  try {
    return new RegExp(o.wholeWord ? `\\b(?:${body})\\b` : body, o.caseSensitive ? 'g' : 'gi');
  } catch {
    throw new Error('That regular expression is not valid');
  }
}

/** Creates a project from a template and returns the path to open. */
export const isApp = (t: TemplateId) => t === 'ios-app' || t === 'showcase';
export async function createProject(template: TemplateId, name: string, parent: string, bundlePrefix: string): Promise<string> {
  if (!/^[A-Za-z][\w-]{0,60}$/.test(name)) throw new Error('Use letters, numbers, hyphens or underscores, starting with a letter');
  if (!/^[A-Za-z][\w-]*(\.[A-Za-z][\w-]*)*$/.test(bundlePrefix)) throw new Error('The organization identifier should look like com.example');
  const root = join(resolve(parent), name);
  await mkdir(root).catch((e) => { throw new Error(e.code === 'EEXIST' ? `“${name}” already exists in that folder` : e.message); });
  const showcase = template === 'showcase' ? (await import('./showcase')).SHOWCASE : {};
  for (const [path, content] of Object.entries(templateFiles(template, name, bundlePrefix, showcase))) {
    await mkdir(dirname(join(root, path)), { recursive: true });
    await writeFile(join(root, path), content);
  }
  return isApp(template) ? join(root, `${name}.xcodeproj`) : root;
}
