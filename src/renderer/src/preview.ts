// Keeps preview runtimes in sync with the editor.
import type { SourceFile } from '@preview/ast';
import { unguarded } from '@preview/availability';
import { canonical, type Strings } from '@preview/localize';
import type { Timing } from '@preview/profiler';
import { NO_STORE, readStore, type StoreConfig } from '@preview/storekit';
import { parseSwift } from '@preview/parser';
import { IOS_VERSIONS, type IOSVersion, type PreviewAssets, type PreviewConfig, type ServerToIde } from '@shared/previewProtocol';
import type { FileNode, Issue, ProfileNode, ProfileResult } from '@shared/types';
import { docFor, listeners } from './editor';
import { openTab, revealOffsets } from './navigate';
import type { Catalog } from './stringCatalog';
import ParseWorker from './parse.worker?worker';
import { activeTab, api, get, log, set, toast, useStore } from './store';

const worker = new ParseWorker();
let nextId = 1;
const waiting = new Map<number, (r: { file?: SourceFile; error?: string; offset: number }) => void>();
worker.onmessage = (e) => { waiting.get(e.data.id)?.(e.data); waiting.delete(e.data.id); };
const parse = (path: string, source: string) => new Promise<{ file?: SourceFile; error?: string; offset: number }>((resolve) => {
  const id = nextId++;
  waiting.set(id, resolve);
  worker.postMessage({ id, path, source });
});

/** Latest successful parse of each file, also used by the Attributes inspector. */
export const parsed = new Map<string, SourceFile>();
const sources = new Map<string, string>();
const parsedFrom = new Map<string, string>();
let direct: { path: string; source: string; ast: SourceFile | undefined } | null = null;
/** Parse of exactly this text. The worker can be an edit behind, and its offsets would then be wrong. */
export function astOf(path: string, source: string): SourceFile | undefined {
  if (parsedFrom.get(path) === source) return parsed.get(path);
  if (direct?.path !== path || direct.source !== source) {
    let ast: SourceFile | undefined;
    try { ast = parseSwift(path, source); } catch { /* The code has a syntax error. */ }
    direct = { path, source, ast };
  }
  return direct!.ast;
}
const latest = new Map<string, number>();
let edits = 0;

const lineAt = (source: string, offset: number) => {
  const before = source.slice(0, offset).split('\n');
  return { line: before.length, column: before.at(-1)!.length + 1 };
};

async function update(path: string, source: string): Promise<boolean> {
  const n = ++edits;
  latest.set(path, n);
  sources.set(path, source);
  const r = await parse(path, source);
  if (latest.get(path) !== n) return false;
  set((s) => {
    const others = s.previewIssues.filter((i) => i.file !== path);
    // sourcekit-lsp words syntax errors better, so only report ours when it has not seen the file.
    const issue: Issue[] = r.error && !s.lspIssues[path]?.length ? [{ severity: 'error', message: r.error, file: path, ...lineAt(source, r.offset), source: 'preview' }] : [];
    return others.length === s.previewIssues.length && !issue.length ? s : { previewIssues: [...others, ...issue] };
  });
  if (!r.file) { set({ previewError: r.error ?? '' }); return false; }
  parsed.set(path, r.file);
  parsedFrom.set(path, source);
  return true;
}

const swiftPaths = (n: FileNode | null): string[] => (n?.children ?? []).flatMap((c) => (c.dir ? (/Tests$/.test(c.name) ? [] : swiftPaths(c)) : c.name.endsWith('.swift') && c.name !== 'Package.swift' ? [c.path] : []));

/** iOS version previewed for a project, remembered between launches. */
export const savedIOS = (root: string): IOSVersion => IOS_VERSIONS.find((v) => String(v) === localStorage.getItem(`ios:${root}`)) ?? 26;

let minimumIOS = 26;
/** Real builds reject newer APIs without an #available check; the Windows compiler cannot. */
const tooNew = (): Issue[] => minimumIOS >= 26 ? [] : [...parsed].flatMap(([file, ast]) => unguarded(ast, minimumIOS).map((u): Issue => ({ severity: 'warning', message: `${u.name} needs iOS ${u.ios}, but this project supports iOS ${minimumIOS}. Add an #available check or raise Minimum iOS in the project settings.`, file, ...lineAt(sources.get(file) ?? '', u.offset), source: 'preview' })));
export async function loadMinimumIOS() {
  const before = minimumIOS;
  const settings: Record<string, Record<string, string>> = get().project?.projectFile ? await api.invoke('project:settings').catch(() => ({})) : {};
  const target = parseFloat(Object.values(settings)[0]?.IPHONEOS_DEPLOYMENT_TARGET ?? '');
  minimumIOS = Number.isFinite(target) ? target : 26;
  if (minimumIOS !== before) set((s) => ({ previewIssues: [...s.previewIssues.filter((i) => !/ needs iOS \d+, but /.test(i.message)), ...tooNew()] }));
}

/** Loads every source file and the asset catalog into the preview server. */
export async function resetPreview() {
  const project = get().project;
  parsed.clear();
  parsedFrom.clear();
  sources.clear();
  set({ previews: [], previewError: '', unsupported: [], previewIssues: [] });
  if (!project?.usesSwiftUI) { void api.invoke('preview:send', { type: 'reset', files: [], config: get().preview, assets: { colors: {}, images: {} } }); return; }
  await loadMinimumIOS();
  const paths = swiftPaths(get().tree);
  await Promise.all(paths.map(async (p) => update(p, docFor(p)?.model.getValue() ?? (await api.invoke('fs:read', p).catch(() => '')))));
  if (get().project?.root !== project.root) return;
  const assets = await loadAssets(get().tree);
  await api.invoke('preview:send', { type: 'reset', files: paths.map((p) => parsed.get(p)).filter((f): f is SourceFile => Boolean(f)), config: get().preview, assets });
}

const filesOf = (n: FileNode | null, ext: string): string[] => (n?.children ?? []).flatMap((c) => (c.dir ? filesOf(c, ext) : c.name.endsWith(ext) ? [c.path] : []));
/** Translations from every String Catalog, preferring unsaved edits. */
async function loadStrings(): Promise<{ strings: Strings; sourceLanguage: string }> {
  const strings: Strings = {};
  const languages = new Set<string>();
  let sourceLanguage = 'en';
  for (const p of filesOf(get().tree, '.xcstrings')) {
    let c: Catalog;
    try { c = JSON.parse(docFor(p)?.model.getValue() ?? (await api.invoke('fs:read', p))); } catch { continue; }
    sourceLanguage = c.sourceLanguage ?? sourceLanguage;
    for (const [key, e] of Object.entries(c.strings ?? {})) for (const [language, l] of Object.entries(e.localizations ?? {})) {
      languages.add(language);
      const plural = l.variations?.plural;
      const t = plural ? Object.fromEntries(Object.entries(plural).flatMap(([k, u]) => (u.stringUnit?.value ? [[k, u.stringUnit.value]] : []))) : l.stringUnit?.value;
      if (t && (typeof t === 'string' || Object.keys(t).length)) (strings[canonical(key)] ??= {})[language] = t;
    }
  }
  languages.delete(sourceLanguage);
  set({ languages: [...languages].sort() });
  return { strings, sourceLanguage };
}

/** Products from every StoreKit configuration file, preferring unsaved edits. */
async function loadStore(): Promise<StoreConfig> {
  const all: StoreConfig[] = [];
  for (const p of filesOf(get().tree, '.storekit')) try { all.push(readStore(JSON.parse(docFor(p)?.model.getValue() ?? (await api.invoke('fs:read', p))))); } catch { /* Being edited. */ }
  return { ...(all[0] ?? NO_STORE), products: all.flatMap((s) => s.products) };
}
export const resetPurchases = async () => { await api.invoke('preview:send', { type: 'resetPurchases' }); restartPreview(); toast('Simulated purchases removed'); };

const BUNDLED = /\.(mp4|m4v|mov|mp3|m4a|wav|aac|caf|json|txt|csv|geojson|png|jpe?g|gif|webp|pdf)$/i;
async function loadAssets(tree: FileNode | null): Promise<PreviewAssets> {
  const out: PreviewAssets = { colors: {}, images: {} };
  const catalogs = (n: FileNode | null): string[] => (n?.children ?? []).flatMap((c) => (c.dir ? catalogs(c) : c.name.endsWith('.xcassets') ? [c.path] : []));
  for (const c of catalogs(tree)) for (const item of await readCatalog(c)) {
    if (item.kind === 'color') { const css = colorCss(item.contents); if (css) out.colors[item.name] = css; }
    if (item.kind === 'image') {
      const file = [...(item.contents.images ?? [])].reverse().find((i: any) => i.filename && /\.(png|jpe?g|svg|gif|webp)$/i.test(i.filename))?.filename;
      if (file) out.images[item.name] = await api.invoke('fs:readDataUrl', `${item.path}\\${file}`).catch(() => '');
    }
  }
  // Xcode copies a target's other files into the app bundle, flattening folders.
  const skip = /\.(xcassets|xcodeproj|xcworkspace|lproj)$|^(\.build|\.git|\.wincode|node_modules|build|DerivedData)$/;
  const shipped = (n: FileNode | null): string[] => (n?.children ?? []).flatMap((c) => (c.dir ? (skip.test(c.name) ? [] : shipped(c)) : BUNDLED.test(c.name) ? [c.path] : []));
  const bundle = Object.fromEntries(shipped(tree).map((p) => [p.split(/[\\/]/).pop()!, p]));
  return { ...out, ...(await loadStrings()), store: await loadStore(), bundle };
}

export interface CatalogItem { name: string; path: string; kind: 'color' | 'image' | 'icon' | 'other'; contents: any }
export async function readCatalog(catalog: string): Promise<CatalogItem[]> {
  const hits = await api.invoke('fs:catalog', catalog);
  return hits.map((h) => ({ ...h, kind: h.path.endsWith('.colorset') ? 'color' : h.path.endsWith('.imageset') ? 'image' : h.path.endsWith('.appiconset') ? 'icon' : 'other' }) as CatalogItem);
}
export function colorCss(contents: any): { light: string; dark: string } | null {
  const css = (c: any) => {
    const k = c?.color?.components;
    if (!k) return null;
    const n = (v: string) => (/^0x/i.test(v) ? parseInt(v, 16) : v.includes('.') ? Math.round(Number(v) * 255) : Number(v));
    return `rgba(${n(k.red)}, ${n(k.green)}, ${n(k.blue)}, ${Number(k.alpha ?? 1)})`;
  };
  const list = contents.colors ?? [];
  const light = css(list.find((c: any) => !c.appearances));
  return light ? { light, dark: css(list.find((c: any) => c.appearances?.some((a: any) => a.value === 'dark'))) ?? light } : null;
}

export function configure(patch: Partial<PreviewConfig>) {
  const preview = { ...get().preview, ...patch };
  if (patch.ios && get().project) localStorage.setItem(`ios:${get().project!.root}`, String(patch.ios));
  set({ preview });
  void api.invoke('preview:send', { type: 'config', config: preview });
}
export const restartPreview = () => { set({ previewError: '' }); void api.invoke('preview:send', { type: 'restart' }).then(resetPreview); };

/** Accessibility results sit beside lint warnings, which are also about source files. */
const AUDIT = 'accessibility:';
export const runAudit = () => void api.invoke('preview:send', { type: 'audit' });

export function showProfile(profile: ProfileResult) { set({ profile, recording: false, activity: 'Recording Finished' }); openTab('profile:'); }

function received(m: ServerToIde) {
  const origin = m.desktop ? undefined : m.clientName;
  if (m.type === 'log') {
    if (m.level === 'event' && m.desktop) return;
    log(m.level === 'print' ? m.text : `${m.text}\n`, m.level === 'print' ? 'stdout' : m.level, origin);
  } else if (m.type === 'select') {
    set({ selection: { file: m.file, start: m.start, end: m.end, kind: m.kind }, inspector: 'attributes', inspectorOpen: true });
    void revealOffsets(m.file, m.start, m.end);
  } else if (m.type === 'a11y') {
    if (m.desktop) set({ spoken: m.info });
  } else if (m.type === 'audit') {
    if (!m.desktop) return;
    const issues: Issue[] = m.issues.map(({ message, at }) => ({ severity: 'warning', message, file: at.file, ...lineAt(sources.get(at.file) ?? '', at.start), source: 'accessibility' }));
    set((s) => ({ lintIssues: { ...s.lintIssues, [AUDIT]: issues }, ...(issues.length ? { navigator: 'issues' as const, navigatorOpen: true } : {}) }));
    toast(`${m.checked} elements checked, ${issues.length || 'no'} ${issues.length === 1 ? 'problem' : 'problems'} found${m.manual ? `. ${m.manual} on images, gradients or glass need a look by eye` : ''}`);
  } else if (m.type === 'perf') {
    if (m.desktop) set((s) => ({ frames: [...s.frames, { fps: m.fps, render: m.render }].slice(-40) }));
  } else if (m.type === 'profile') {
    if (!m.desktop || !get().recording) return;
    const node = (t: Timing): ProfileNode => ({ name: t.name, weight: t.weight, file: t.file, line: t.file && t.offset !== undefined ? lineAt(sources.get(t.file) ?? '', t.offset).line : undefined, children: t.children.map(node) });
    showProfile({ name: get().project?.name ?? 'Preview', kind: 'preview', unit: 'ms', seconds: m.seconds, samples: m.renders, root: node(m.root) });
  } else if (m.type === 'rendered') {
    if (m.sentAt) set({ latency: Math.max(0, Date.now() - m.sentAt) });
    if (!m.desktop) return;
    const runtime = /^(.*\.swift):(\d+): ([\s\S]*)$/.exec(m.error ?? '');
    const issues: Issue[] = runtime ? [{ severity: 'error', message: runtime[3], file: runtime[1], ...lineAt(sources.get(runtime[1]) ?? '', Number(runtime[2])), source: 'preview' }] : m.error ? [{ severity: 'error', message: m.error, source: 'preview' }] : [];
    const missing: Issue[] = m.unsupported.map((u) => ({ severity: 'warning', message: / requires iOS /.test(u) ? `${u}, so it isn’t shown while previewing iOS ${get().preview.ios}` : `${u.replace(/^\./, 'The modifier .')} isn’t supported in previews`, source: 'preview' }));
    const changed = JSON.stringify(get().previews) !== JSON.stringify(m.previews);
    set({ previewError: runtime?.[3] ?? m.error ?? '', unsupported: m.unsupported, previewIssues: [...issues, ...missing, ...tooNew()], ...(changed ? { previews: m.previews } : {}) });
    if (changed) followEditor();
  }
}

/** Shows the previews that belong to the file being edited, as Xcode does. */
function followEditor() {
  const s = get();
  if (s.running?.preview) return;
  const tab = activeTab(s);
  const first = s.previews.findIndex((p) => p.file === tab);
  const current = typeof s.preview.selected === 'number' ? s.previews[s.preview.selected] : undefined;
  if (first >= 0 && current?.file !== tab) configure({ selected: first });
}

export function setupPreview() {
  let timer = 0;
  let strings = 0;
  let store = 0;
  listeners.changed.add((path, model) => {
    // Edits move lines, so older accessibility results for this file no longer point anywhere useful.
    if (get().lintIssues[AUDIT]?.some((i) => i.file === path)) set((s) => ({ lintIssues: { ...s.lintIssues, [AUDIT]: s.lintIssues[AUDIT].filter((i) => i.file !== path) } }));
    if (path.endsWith('.storekit')) { clearTimeout(store); store = window.setTimeout(() => void loadStore().then((s) => api.invoke('preview:send', { type: 'store', store: s })), 150); }
    if (path.endsWith('.xcstrings')) { clearTimeout(strings); strings = window.setTimeout(() => void loadStrings().then((s) => api.invoke('preview:send', { type: 'strings', ...s })), 150); }
    if (!path.endsWith('.swift') || !get().project?.usesSwiftUI || /\\[^\\]*Tests\\/.test(path)) return;
    const sentAt = Date.now();
    clearTimeout(timer);
    timer = window.setTimeout(async () => { if (await update(path, model.getValue())) void api.invoke('preview:send', { type: 'file', file: parsed.get(path)!, sentAt }); }, 40);
  });
  api.on('preview:message', received);
  api.on('preview:info', (server) => set({ server }));
  api.on('preview:log', ({ text, error }) => log(`${text}\n`, error ? 'error' : 'event', 'Preview Server'));
  void api.invoke('preview:info').then((server) => set({ server }));
  let tab: string | null = null;
  useStore.subscribe((s) => { const t = activeTab(s); if (t !== tab) { tab = t; followEditor(); } });
}
