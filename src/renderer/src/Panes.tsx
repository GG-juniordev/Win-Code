// Editors for things that are not plain text: project settings, assets, diffs and reports.
import { XcodeTooltip } from './Tooltip';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ImagePlus, Plus } from 'lucide-react';
import { editorOptions, languageFor, monaco } from './editor';
import { openFile } from './navigate';
import { IOSPicker } from './Canvas';
import { TimeProfiler } from './TimeProfiler';
import { loadMinimumIOS, colorCss, readCatalog, resetPreview, type CatalogItem } from './preview';
import type { GitHunk } from '@shared/types';
import { refreshGit } from './actions';
import { api, attempt, baseName, confirmed, get, toast, useStore } from './store';
import { Check, Commit, Empty, FilterField, IssueIcon, MenuButton, Row, Section, Segmented } from './ui';

export function Pane({ tab }: { tab: string }) {
  const i = tab.indexOf(':');
  const rest = tab.slice(i + 1);
  if (tab === 'settings:') return <ProjectSettings />;
  if (tab.startsWith('diff:')) return <FileDiff key={rest} path={rest} />;
  if (tab.startsWith('commit:')) return <CommitView key={rest} hash={rest} />;
  if (tab === 'profile:') return <TimeProfiler />;
  if (tab.startsWith('report:')) return <Report id={Number(rest)} />;
  if (tab.endsWith('.xcassets')) return <Assets key={tab} path={tab} />;
  return <ImageView key={tab} path={tab} />;
}

// MARK: Project settings

const COMMON: Record<string, string[]> = {
  Identity: ['PRODUCT_BUNDLE_IDENTIFIER', 'PRODUCT_NAME', 'MARKETING_VERSION', 'CURRENT_PROJECT_VERSION'], Deployment: ['IPHONEOS_DEPLOYMENT_TARGET', 'TARGETED_DEVICE_FAMILY', 'SDKROOT'],
  Signing: ['CODE_SIGN_STYLE', 'DEVELOPMENT_TEAM', 'CODE_SIGN_IDENTITY', 'PROVISIONING_PROFILE_SPECIFIER', 'CODE_SIGN_ENTITLEMENTS'], 'Swift Compiler': ['SWIFT_VERSION', 'SWIFT_OPTIMIZATION_LEVEL', 'SWIFT_ACTIVE_COMPILATION_CONDITIONS', 'SWIFT_COMPILATION_MODE'],
};
const TITLES: Record<string, string> = { PRODUCT_BUNDLE_IDENTIFIER: 'Bundle Identifier', PRODUCT_NAME: 'Product Name', MARKETING_VERSION: 'Version', CURRENT_PROJECT_VERSION: 'Build', IPHONEOS_DEPLOYMENT_TARGET: 'Minimum iOS', DEVELOPMENT_TEAM: 'Team ID', CODE_SIGN_STYLE: 'Signing Style', PROVISIONING_PROFILE_SPECIFIER: 'Provisioning Profile' };

function ProjectSettings() {
  const project = useStore((s) => s.project)!;
  const [all, setAll] = useState<Record<string, Record<string, string>>>({});
  const [tab, setTab] = useState<'general' | 'signing' | 'build'>('general');
  const [filter, setFilter] = useState('');
  const load = () => void attempt(api.invoke('project:settings')).then((s) => s && setAll(s));
  useEffect(load, [project]);
  const configs = Object.keys(all);
  const put = async (config: string, key: string, value: string) => { await attempt(api.invoke('project:setSetting', config, key, value === '' ? null : value)); load(); void loadMinimumIOS(); };
  const both = async (key: string, value: string) => { for (const c of configs) await attempt(api.invoke('project:setSetting', c, key, value === '' ? null : value)); load(); void loadMinimumIOS(); };
  const simple = (key: string) => <Row key={key} name={TITLES[key] ?? key}><Commit value={all[configs[0]]?.[key] ?? ''} label={TITLES[key] ?? key} className="field w-72" onCommit={(v) => void both(key, v)} /></Row>;
  const families = (all[configs[0]]?.TARGETED_DEVICE_FAMILY ?? '').split(',').filter(Boolean);
  const keys = [...new Set([...Object.values(COMMON).flat(), ...configs.flatMap((c) => Object.keys(all[c]))])].filter((k) => k.toLowerCase().includes(filter.toLowerCase().replace(/ /g, '_')));
  return (
    <div className="wide-rows flex min-h-0 flex-1 flex-col">
      <div className="flex items-center justify-center gap-3 border-b border-divider p-2"><Segmented value={tab} onChange={setTab} options={[['general', 'General'], ['signing', 'Signing & Capabilities'], ['build', 'Build Settings']]} /></div>
      <div className="scroll min-h-0 flex-1">
        {tab === 'general' && <><Section title="Identity">{COMMON.Identity.map(simple)}</Section><Section title="Supported Destinations"><Row name="Devices"><span className="flex gap-4">{[['1', 'iPhone'], ['2', 'iPad']].map(([id, label]) => <Check key={id} checked={families.includes(id)} onChange={(v) => void both('TARGETED_DEVICE_FAMILY', (v ? [...families, id] : families.filter((f) => f !== id)).sort().join(','))}>{label}</Check>)}</span></Row>{simple('IPHONEOS_DEPLOYMENT_TARGET')}{project.usesSwiftUI && <Row name="Preview iOS"><IOSPicker className="field w-72" /></Row>}</Section>
          <Section title="Targets">{project.targets.map((t) => <Row key={t.name} name={t.type}>{t.name}</Row>)}</Section></>}
        {tab === 'signing' && <><Section title="Signing">{COMMON.Signing.map(simple)}</Section><p className="max-w-xl p-3 leading-relaxed text-secondary">Signed builds run in the cloud. Add your certificate and provisioning profile as secrets in the GitHub repository; they are never stored on this PC by WinCode.</p></>}
        {tab === 'build' && (
          <table className="w-full table-fixed text-left text-[11.5px]">
            <thead className="text-secondary"><tr><th className="p-2 font-medium">Setting</th>{configs.map((c) => <th key={c} className="p-2 font-medium">{c}</th>)}</tr></thead>
            <tbody>{keys.map((k) => <tr key={k} className="border-t border-divider"><XcodeTooltip label={k}><td className="truncate px-2">{k}</td></XcodeTooltip>{configs.map((c) => <td key={c} className="px-2 py-0.5"><Commit value={all[c][k] ?? ''} label={`${k} (${c})`} className="field w-full" onCommit={(v) => void put(c, k, v)} /></td>)}</tr>)}</tbody>
          </table>
        )}
      </div>
      {tab === 'build' && <div className="filterbar"><FilterField value={filter} onChange={setFilter} placeholder="Filter settings" /></div>}
    </div>
  );
}

// MARK: Assets

const hex = (css: string) => { const [r, g, b] = (/rgba\((\d+), (\d+), (\d+)/.exec(css) ?? ['', '0', '0', '0']).slice(1).map(Number); return `#${[r, g, b].map((n) => n.toString(16).padStart(2, '0')).join('')}`; };
const component = (h: string) => ({ color: { 'color-space': 'srgb', components: { red: `0x${h.slice(1, 3).toUpperCase()}`, green: `0x${h.slice(3, 5).toUpperCase()}`, blue: `0x${h.slice(5, 7).toUpperCase()}`, alpha: '1.000' } } });

function Assets({ path }: { path: string }) {
  const [items, setItems] = useState<CatalogItem[]>([]);
  const [selected, setSelected] = useState('');
  const [thumbs, setThumbs] = useState<Record<string, string>>({});
  const load = async () => { const list = await attempt(readCatalog(path)); if (list) { setItems(list); setSelected((s) => s || list[0]?.path || ''); } };
  useEffect(() => { void load(); }, [path]);
  const item = items.find((i) => i.path === selected);
  useEffect(() => {
    for (const i of item?.contents.images ?? []) if (i.filename && /\.(png|jpe?g|svg|gif|webp)$/i.test(i.filename)) { const p = `${item!.path}\\${i.filename}`; void api.invoke('fs:readDataUrl', p).then((u) => setThumbs((t) => ({ ...t, [p]: u })), () => {}); }
  }, [item]);
  const add = async (kind: 'colorset' | 'imageset') => {
    const base = kind === 'colorset' ? 'Color' : 'Image';
    let name = base;
    for (let n = 2; items.some((i) => i.name === name); n++) name = `${base}${n}`;
    const contents = kind === 'colorset' ? { colors: [{ idiom: 'universal', ...component('#0A84FF') }] } : { images: ['1x', '2x', '3x'].map((scale) => ({ idiom: 'universal', scale })) };
    await attempt(api.invoke('fs:create', `${path}\\${name}.${kind}\\Contents.json`, false, `${JSON.stringify({ ...contents, info: { author: 'xcode', version: 1 } }, null, 2)}\n`));
    setSelected(`${path}\\${name}.${kind}`);
    await load();
  };
  const setColor = async (dark: boolean, value: string) => {
    const entry = { idiom: 'universal', ...component(value), ...(dark ? { appearances: [{ appearance: 'luminosity', value: 'dark' }] } : {}) };
    const rest = (item!.contents.colors ?? []).filter((c: any) => Boolean(c.appearances) !== dark);
    await attempt(api.invoke('fs:write', `${item!.path}\\Contents.json`, `${JSON.stringify({ ...item!.contents, colors: dark ? [...rest, entry] : [entry, ...rest] }, null, 2)}\n`));
    await load();
    void resetPreview();
  };
  const rename = async (name: string) => { if (!/^[\w -]+$/.test(name)) return; const to = item!.path.replace(/[^\\]+(\.\w+)$/, `${name}$1`); if (await attempt(api.invoke('fs:rename', item!.path, to).then(() => true))) { setSelected(to); await load(); } };
  const colors = item?.kind === 'color' ? colorCss(item.contents) : null;
  return (
    <div className="flex min-h-0 flex-1">
      <div className="flex w-48 flex-col border-r border-divider">
        <div className="scroll list flex-1 py-1">{items.map((i) => <button key={i.path} type="button" className={`row ${i.path === selected ? 'selected' : ''}`} style={{ paddingLeft: 10 }} onClick={() => setSelected(i.path)}>{i.kind === 'color' ? <i className="size-3 rounded-full border border-white/30" style={{ background: colorCss(i.contents)?.light ?? 'var(--accent)' }} /> : <ImagePlus size={13} strokeWidth={1.5} />}<span className="label">{i.name}</span></button>)}</div>
        <div className="filterbar"><MenuButton label="Add asset" items={() => [{ label: 'Color Set', run: () => void add('colorset') }, { label: 'Image Set', run: () => void add('imageset') }]}><Plus size={13} /></MenuButton></div>
      </div>
      <div className="scroll flex-1 p-5">
        {!item ? <Empty>No Selection</Empty> : (
          <div className="grid gap-5">
            <Commit value={item.name} label="Asset name" className="field w-60 text-sm" onCommit={(v) => void rename(v)} />
            {item.kind === 'color' ? (
              <div className="flex gap-6">{([['Any Appearance', false, colors?.light], ['Dark', true, colors?.dark]] as const).map(([label, dark, css]) => <label key={label} className="grid justify-items-center gap-2 text-secondary"><span className="relative grid size-24 place-items-center rounded-lg border border-divider" style={{ background: css ?? 'var(--control)' }}>{!css && 'Not set'}<input type="color" className="absolute inset-0 size-full opacity-0" aria-label={`${item.name} ${label}`} defaultValue={css ? hex(css) : '#0a84ff'} onBlur={() => {}} onChange={(e) => void setColor(dark, e.target.value)} /></span>{label}</label>)}</div>
            ) : (
              <div className="flex flex-wrap gap-6">{(item.contents.images ?? []).map((i: any, n: number) => <button key={n} type="button" className="grid justify-items-center gap-2 text-secondary" onClick={async () => { if (await attempt(api.invoke('fs:importImage', item.path, i.scale ?? ''))) { await load(); void resetPreview(); } }}><span className="grid size-24 place-items-center overflow-hidden rounded-lg border border-dashed border-divider bg-control">{i.filename && thumbs[`${item.path}\\${i.filename}`] ? <img src={thumbs[`${item.path}\\${i.filename}`]} alt="" className="max-h-full max-w-full" /> : i.filename ?? <Plus size={16} />}</span>{i.scale ?? i.size ?? 'Universal'}</button>)}</div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

function ImageView({ path }: { path: string }) {
  const [url, setUrl] = useState('');
  const [size, setSize] = useState('');
  useEffect(() => { void attempt(api.invoke('fs:readDataUrl', path)).then((u) => u && setUrl(u)); }, [path]);
  return <div className="grid min-h-0 flex-1 place-items-center overflow-auto p-6">{url && <figure className="grid justify-items-center gap-3 text-secondary"><img src={url} alt={baseName(path)} className="max-w-full" onLoad={(e) => setSize(`${e.currentTarget.naturalWidth} × ${e.currentTarget.naturalHeight}`)} /><figcaption>{size}</figcaption></figure>}</div>;
}

// MARK: Diffs and reports

type Review = 'unstaged' | 'staged' | 'all';
const SIDES: Record<Review, [string, string, string]> = { unstaged: ['Unstaged', 'Staged version', 'Working copy'], staged: ['Staged', 'Last commit', 'Staged version'], all: ['All Changes', 'Last commit', 'Working copy'] };
function FileDiff({ path }: { path: string }) {
  const host = useRef<HTMLDivElement>(null);
  const ref = useRef<monaco.editor.IStandaloneDiffEditor | null>(null);
  const git = useStore((s) => s.git);
  const dirty = useStore((s) => Boolean(s.dirty[path]));
  const [mode, setMode] = useState<Review>(() => { const f = get().git?.files.find((x) => path.replace(/\\/g, '/').toLowerCase().endsWith(`/${x.path.toLowerCase()}`)); return f && f.worktree === '.' ? 'staged' : 'unstaged'; });
  const [hunks, setHunks] = useState<GitHunk[]>([]);
  const [, moved] = useState(0);
  const file = git?.files.find((x) => path.replace(/\\/g, '/').toLowerCase().endsWith(`/${x.path.toLowerCase()}`));
  useEffect(() => {
    const editor = monaco.editor.createDiffEditor(host.current!, { ...editorOptions(), readOnly: true, renderSideBySide: true, useInlineViewWhenSpaceIsLimited: false, renderOverviewRuler: false, minimap: { enabled: false } } as monaco.editor.IStandaloneDiffEditorConstructionOptions);
    ref.current = editor;
    const m = editor.getModifiedEditor();
    const tick = () => requestAnimationFrame(() => moved((n) => n + 1));
    const off = [m.onDidScrollChange(tick), m.onDidLayoutChange(tick), editor.onDidUpdateDiff(tick)];
    return () => { off.forEach((d) => d.dispose()); const x = editor.getModel(); ref.current = null; editor.dispose(); x?.original.dispose(); x?.modified.dispose(); };
  }, []);
  useEffect(() => {
    let live = true;
    const index = () => api.invoke('git:show', path, '').catch(() => '');
    const head = () => api.invoke('git:show', path, 'HEAD').catch(() => '');
    const disk = () => api.invoke('fs:read', path).catch(() => '');
    void Promise.all([mode === 'unstaged' ? index() : head(), mode === 'staged' ? index() : disk(), mode === 'all' ? [] : api.invoke('git:hunks', path, mode === 'staged').catch(() => [])]).then(([a, b, h]) => {
      const editor = ref.current;
      if (!live || !editor) return;
      const lang = languageFor(path);
      const old = editor.getModel();
      const view = editor.saveViewState();
      editor.setModel({ original: monaco.editor.createModel(a, lang), modified: monaco.editor.createModel(b, lang) });
      old?.original.dispose();
      old?.modified.dispose();
      if (old && view) editor.restoreViewState(view);
      setHunks(h);
    });
    return () => { live = false; };
  }, [path, git, mode]);
  const act = async (h: GitHunk, action: 'stage' | 'unstage' | 'revert') => {
    if (action === 'revert') {
      if (dirty) { toast('Save this file before reverting part of it', true); return; }
      if (!(await confirmed({ title: 'Revert this change?', message: `${h.added} added and ${h.removed} removed ${h.added + h.removed === 1 ? 'line goes' : 'lines go'} back to the staged version. You can’t undo this.`, action: 'Revert', danger: true }))) return;
    }
    await attempt(api.invoke('git:applyHunk', path, h.patch, action));
    void refreshGit();
  };
  const editor = ref.current?.getModifiedEditor();
  const bottom = editor?.getLayoutInfo().height ?? 0;
  const lines = editor?.getModel()?.getLineCount() ?? 1;
  return (
    <>
      <div className="flex items-center gap-3 border-b border-divider px-3 py-1"><Segmented value={mode} onChange={setMode} options={(Object.keys(SIDES) as Review[]).map((m) => [m, SIDES[m][0]])} /><span className="flex-1 truncate text-[11px] text-secondary">{dirty && mode !== 'staged' ? 'Unsaved edits aren’t shown' : file?.worktree === '?' ? 'New file' : !hunks.length && mode !== 'all' ? `No ${mode} changes` : ''}</span>{file?.worktree === '?' && <button type="button" className="button" onClick={() => void attempt(api.invoke('git:stage', [file.path])).then(refreshGit)}>Stage File</button>}<button type="button" className="button" onClick={() => void openFile(path)}>Open File</button></div>
      <div className="flex px-3 py-1 text-[11px] text-tertiary"><span className="flex-1">{SIDES[mode][1]}</span><span className="flex-1">{SIDES[mode][2]}</span></div>
      <div className="relative min-h-0 flex-1 overflow-hidden"><div ref={host} className="absolute inset-0" />
        {editor && hunks.map((h, i) => { const top = editor.getTopForLineNumber(Math.min(h.line, lines)) - editor.getScrollTop(); return top > -20 && top < bottom && <div key={i} className="hunk" style={{ top }}>{mode === 'staged' ? <button type="button" onClick={() => void act(h, 'unstage')}>Unstage</button> : <><button type="button" onClick={() => void act(h, 'stage')}>Stage</button><button type="button" onClick={() => void act(h, 'revert')}>Revert</button></>}</div>; })}
      </div>
    </>
  );
}

function CommitView({ hash }: { hash: string }) {
  const [text, setText] = useState('');
  useEffect(() => { void attempt(api.invoke('git:commitDiff', hash)).then((t) => t !== undefined && setText(t)); }, [hash]);
  const lines = useMemo(() => text.split('\n').slice(0, 5000), [text]);
  return <pre className="scroll m-0 min-h-0 flex-1 select-text p-3 font-mono text-[12px] leading-[1.45]">{lines.map((l, i) => <div key={i} style={{ color: l.startsWith('@@') ? 'var(--accent)' : /^(diff|index|---|\+\+\+) /.test(l) ? 'var(--text-tertiary)' : undefined, background: /^\+(?!\+\+)/.test(l) ? 'rgba(48,209,88,.14)' : /^-(?!--)/.test(l) ? 'var(--error-tint)' : undefined }}>{l || ' '}</div>)}</pre>;
}

function Report({ id }: { id: number }) {
  const r = useStore((s) => s.reports.find((x) => x.id === id));
  const [mode, setMode] = useState<'issues' | 'all'>('all');
  if (!r) return <Empty>This report is no longer available</Empty>;
  const time = r.finishedAt ? `${((r.finishedAt - r.startedAt) / 1000).toFixed(1)} seconds` : 'Running…';
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex items-center gap-3 border-b border-divider px-3 py-1.5"><b className="flex-1">{r.title} <span className="font-normal text-secondary">{r.status} · {time}</span></b><Segmented value={mode} onChange={setMode} options={[['all', 'All Messages'], ['issues', 'Issues']]} /></div>
      {mode === 'all' ? <pre className="scroll m-0 min-h-0 flex-1 select-text whitespace-pre-wrap p-3 font-mono text-[11.5px] leading-[1.45]">{r.log}</pre> : <div className="scroll list min-h-0 flex-1 py-1">{r.issues.length ? r.issues.map((i, n) => <button key={n} type="button" className="row wrap" style={{ paddingLeft: 10 }} onClick={() => i.file && void openFile(i.file, i.line, i.column)}><IssueIcon severity={i.severity} /><span className="label">{i.message} <span className="meta">{i.file && `${baseName(i.file)}:${i.line}`}</span></span></button>) : <Empty>No issues</Empty>}</div>}
    </div>
  );
}
