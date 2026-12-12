import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { XcodeTooltip } from './Tooltip';
import { Bookmark, Bug, CircleCheck, CircleX, Cpu, Diamond, FileClock, FolderClosed, GitBranch, GitCommitHorizontal, Layers, MemoryStick, Play, Plus, RefreshCw, Search, Tag, TestTubeDiagonal, TriangleAlert, Archive, Undo2, Activity, HardDrive, Network, Percent, Timer } from 'lucide-react';
import type { FileNode, GitCommit, GitFile, Issue, PackageDependency, TestCase, SearchHit, SearchOptions } from '@shared/types';
import { loadTests, refreshGit, refreshTree, runTests, selectFrame, toggleBookmark, toggleBreakpoint, toggleProfile, updateBreakpoint, updateSettings } from './actions';
import { docFor } from './editor';
import { quickFile } from './fileTemplates';
import { findTests, targetOf } from './tests';
import { commands } from './commands';
import { closeTab, openFile, openTab } from './navigate';
import { allIssues, api, attempt, baseName, confirmed, dirName, get, NAVIGATORS, set, useStore, type Navigator } from './store';
import { ago, Check, Commit, contextMenu, Empty, FileIcon, FilterField, GitBadge, Icon, IssueIcon, ProjectIcon, Segmented, Twisty } from './ui';

const TABS: Record<Navigator, [typeof Bug, string]> = {
  project: [FolderClosed, 'Project'], source: [GitBranch, 'Source Control'], bookmarks: [Bookmark, 'Bookmarks'], find: [Search, 'Find'], issues: [TriangleAlert, 'Issues'], tests: [Diamond, 'Tests'], debug: [Layers, 'Debug'], breakpoints: [Tag, 'Breakpoints'], reports: [FileClock, 'Reports'],
};

export function Navigators() {
  const current = useStore((s) => s.navigator);
  const View = { project: ProjectNav, source: SourceNav, bookmarks: BookmarkNav, find: FindNav, issues: IssueNav, tests: TestNav, debug: DebugNav, breakpoints: BreakpointNav, reports: ReportNav }[current];
  return (
    <>
      <div className="tabstrip" role="tablist" aria-label="Navigators">
        {NAVIGATORS.map((n, i) => { const [I, title] = TABS[n]; return <XcodeTooltip key={n} label={title} shortcut={`Ctrl+${i + 1}`}><button type="button" role="tab" aria-selected={n === current} aria-label={`${title} navigator`} onClick={() => set({ navigator: n })}><Icon as={I} size={14} /></button></XcodeTooltip>; })}
      </div>
      <View />
    </>
  );
}

/** Arrow-key movement between the rows of a navigator. */
function moveFocus(e: KeyboardEvent<HTMLElement>) {
  const dir = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0;
  if (!dir) return;
  const rows = [...e.currentTarget.querySelectorAll<HTMLElement>('button.row')];
  rows[rows.indexOf(document.activeElement as HTMLElement) + dir]?.focus();
  e.preventDefault();
}
const List = ({ children, label }: { children: ReactNode; label: string }) => <div className="fill scroll list py-1" aria-label={label} onKeyDown={moveFocus}>{children}</div>;
const Bar = ({ children }: { children: ReactNode }) => <div className="filterbar">{children}</div>;

// MARK: Project

const collapsed = new Set<string>();

function ProjectNav() {
  const tree = useStore((s) => s.tree);
  const project = useStore((s) => s.project)!;
  const selected = useStore((s) => s.groups[s.activeGroup].active);
  const git = useStore((s) => s.git);
  const dirty = useStore((s) => s.dirty);
  const lsp = useStore((s) => s.lspIssues);
  const [filter, setFilter] = useState('');
  const [editing, setEditing] = useState<string | null>(null);
  const [drop, setDrop] = useState<string | null>(null);
  const [, redraw] = useState(0);
  const [packages, setPackages] = useState<PackageDependency[]>([]);
  useEffect(() => { void api.invoke('project:dependencies').then(setPackages, () => {}); }, [tree]);
  const status = useMemo(() => new Map(git?.files.map((f) => [`${project.root}\\${f.path.replace(/\//g, '\\')}`.toLowerCase(), f])), [git, project.root]);
  if (!tree) return <Empty>Loading…</Empty>;

  const matches = (n: FileNode): boolean => n.name.toLowerCase().includes(filter.toLowerCase()) || Boolean(n.children?.some(matches));
  const create = async (dir: string, folder: boolean) => {
    collapsed.delete(dir);
    const tree = await api.invoke('fs:tree');
    // Dart files belong in lib/, not beside pubspec.yaml.
    const lib = tree.children?.find((c) => c.dir && c.name === 'lib');
    if (!folder && dir === tree.path && get().project?.framework?.framework === 'flutter' && lib) { dir = lib.path; collapsed.delete(dir); }
    const node =(function find(n: FileNode): FileNode | null { return n.path === dir ? n : (n.children ?? []).reduce<FileNode | null>((f, c) => f ?? find(c), null); })(tree);
    const siblings = new Set((node?.children ?? []).map((c) => c.name));
    // A file like those beside it, in the project's language: not always Swift.
    const file = quickFile(get().project, tree, node);
    const base = folder ? 'New Group' : file.base;
    const ext = folder ? '' : `.${file.ext}`;
    let name = `${base}${ext}`;
    for (let i = 2; siblings.has(name); i++) name = folder ? `${base} ${i}` : `${base}${file.ext === 'dart' ? '_' : ''}${i}${ext}`;
    const path = `${dir}\\${name}`;
    if ((await attempt(api.invoke('fs:create', path, folder, folder ? undefined : file.body).then(() => true)))) { await refreshTree(); setEditing(path); }
  };
  const rename = async (n: FileNode, name: string) => {
    setEditing(null);
    if (!name || name === n.name) return;
    if (/[\\/:*?"<>|]/.test(name)) { void attempt(Promise.reject(new Error('That name contains characters Windows does not allow'))); return; }
    const to = `${dirName(n.path)}\\${name}`;
    const open = get().groups.some((g) => g.tabs.includes(n.path));
    if (open) { await attempt((await import('./editor')).saveDoc(n.path)); closeTab(n.path); }
    if (await attempt(api.invoke('fs:rename', n.path, to).then(() => true))) { await refreshTree(); if (!n.dir) void openFile(to); }
  };
  const remove = async (n: FileNode) => {
    if (!(await confirmed({ title: `Move “${n.name}” to the Recycle Bin?`, message: n.dir ? 'Everything in this group moves with it.' : undefined, action: 'Move to Recycle Bin', danger: true }))) return;
    if (await attempt(api.invoke('fs:trash', n.path).then(() => true))) { if (get().groups.some((g) => g.tabs.includes(n.path))) { set((s) => ({ dirty: { ...s.dirty, [n.path]: false } })); closeTab(n.path); } await refreshTree(); }
  };
  const move = async (from: string, dir: string) => {
    setDrop(null);
    if (dirName(from) === dir || dir.startsWith(from)) return;
    if (get().dirty[from]) await attempt((await import('./editor')).saveDoc(from));
    if (get().groups.some((g) => g.tabs.includes(from))) closeTab(from);
    if (await attempt(api.invoke('fs:rename', from, `${dir}\\${baseName(from)}`).then(() => true))) await refreshTree();
  };
  const menu = (n: FileNode) => (e: React.MouseEvent) => {
    const dir = n.dir ? n.path : dirName(n.path);
    contextMenu(e, [
      { label: 'Show in Explorer', run: () => void api.invoke('app:reveal', n.path) }, ...(n.dir ? [] : [{ label: 'Open in New Editor', run: () => { void openFile(n.path).then(() => commands.split.run()); } }]), {},
      { label: 'New File', run: () => void create(dir, false) }, { label: 'New Group', run: () => void create(dir, true) }, {},
      { label: 'Rename', disabled: n.path === project.root, run: () => setEditing(n.path) }, { label: 'Delete', disabled: n.path === project.root, run: () => void remove(n) },
    ]);
  };
  const row = (n: FileNode, depth: number): ReactNode => {
    if (filter && !matches(n)) return null;
    const open = n.dir && (Boolean(filter) || !collapsed.has(n.path));
    const g = status.get(n.path.toLowerCase());
    const letter = g ? (g.worktree === '?' ? 'A' : g.worktree !== '.' ? g.worktree : g.index) : '';
    const errors = lsp[n.path]?.some((i) => i.severity === 'error');
    const toggle = () => { if (collapsed.has(n.path)) collapsed.delete(n.path); else collapsed.add(n.path); redraw((x) => x + 1); };
    return (
      <div key={n.path}>
        {editing === n.path ? (
          <div className="row" style={{ paddingLeft: 6 + depth * 14 }}><span className="twisty" /><FileIcon name={n.name} dir={n.dir} /><RenameField name={n.name} onDone={(v) => void rename(n, v)} /></div>
        ) : (
          <XcodeTooltip label={n.name}><button type="button" className={`row ${selected === n.path ? 'selected' : ''} ${drop === n.path ? 'drop' : ''}`} style={{ paddingLeft: 6 + depth * 14 }} draggable={depth > 0} aria-expanded={n.dir ? open : undefined}
            onClick={() => (n.dir ? toggle() : void openFile(n.path))} onContextMenu={menu(n)}
            onKeyDown={(e) => { if (e.key === 'F2') setEditing(n.path); if (e.key === 'Delete' && depth) void remove(n); if (n.dir && ((e.key === 'ArrowRight' && !open) || (e.key === 'ArrowLeft' && open))) toggle(); }}
            onDragStart={(e) => e.dataTransfer.setData('text/wincode', n.path)} onDragOver={(e) => { if (n.dir) { e.preventDefault(); setDrop(n.path); } }} onDragLeave={() => setDrop(null)} onDrop={(e) => { e.preventDefault(); const from = e.dataTransfer.getData('text/wincode'); if (from && n.dir) void move(from, n.path); }}>
            {n.dir ? <Twisty open={open} /> : <span className="twisty" />}<FileIcon name={n.name} dir={n.dir} /><span className="label">{n.name}</span>
            {errors && <IssueIcon severity="error" size={10} />}{dirty[n.path] ? <XcodeTooltip label="Unsaved changes"><i className="unsaved" /></XcodeTooltip> : letter && <GitBadge letter={letter} />}
          </button></XcodeTooltip>
        )}
        {open && n.children?.map((c) => row(c, depth + 1))}
      </div>
    );
  };
  return (
    <>
      <List label="Project files">
        {project.projectFile && !filter && <button type="button" className={`row ${selected === 'settings:' ? 'selected' : ''}`} style={{ paddingLeft: 6 }} onClick={() => openTab('settings:')}><span className="twisty" /><ProjectIcon /><span className="label font-medium">{project.name}</span></button>}
        {project.projectFile ? tree.children?.map((c) => row(c, 1)) : row(tree, 0)}
        {!filter && packages.length > 0 && <><div className="heading">Package Dependencies</div>{packages.map((p) => <XcodeTooltip key={p.name} label={p.url ?? p.name}><button type="button" className="row" style={{ paddingLeft: 12 }} onClick={() => { if (p.url?.startsWith('https://')) void api.invoke('app:openExternal', p.url.replace(/\.git$/, '')); }}><FileIcon name="Package.swift" /><span className="label">{p.name}</span><span className="meta">{p.version}</span></button></XcodeTooltip>)}</>}
      </List>
      <Bar><XcodeTooltip label="Add file" shortcut="Ctrl+N"><button type="button" className="tool" aria-label="Add file" onClick={() => void create(selected && !selected.startsWith('settings') && selected.startsWith(project.root) && !selected.endsWith('.xcassets') ? dirName(selected) : project.root, false)}><Plus size={13} /></button></XcodeTooltip><FilterField value={filter} onChange={setFilter} /></Bar>
    </>
  );
}
function RenameField({ name, onDone }: { name: string; onDone: (v: string) => void }) {
  const ref = useRef<HTMLInputElement>(null);
  const done = useRef(false);
  useEffect(() => { ref.current!.focus(); ref.current!.setSelectionRange(0, name.lastIndexOf('.') > 0 ? name.lastIndexOf('.') : name.length); }, [name]);
  const finish = (v: string) => { if (!done.current) { done.current = true; onDone(v.trim()); } };
  return <input ref={ref} defaultValue={name} aria-label="Name" onBlur={(e) => finish(e.target.value)} onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter') finish(e.currentTarget.value); if (e.key === 'Escape') finish(name); }} />;
}

// MARK: Source control

function SourceNav() {
  const git = useStore((s) => s.git);
  const root = useStore((s) => s.project!.root);
  const [tab, setTab] = useState<'changes' | 'repository'>('changes');
  const [message, setMessage] = useState('');
  const [repo, setRepo] = useState<Awaited<ReturnType<typeof api.invoke<'git:branches'>>> | null>(null);
  const [log, setLog] = useState<GitCommit[]>([]);
  useEffect(() => { void refreshGit(); }, []);
  useEffect(() => { if (tab === 'repository' && git?.isRepo) { void api.invoke('git:branches').then(setRepo); void api.invoke('git:log').then(setLog); } }, [tab, git]);
  if (!git?.isRepo) return <div className="fill"><Empty title="No Repository">Track changes and go back to earlier versions with Git.<button type="button" className="button" onClick={() => void attempt(api.invoke('git:init')).then(refreshGit)}>Create Git Repository</button></Empty></div>;
  const staged = git.files.filter((f) => f.index !== '.');
  const changed = git.files.filter((f) => f.worktree !== '.');
  const act = (c: 'git:stage' | 'git:unstage' | 'git:discard', files: GitFile[]) => void attempt(api.invoke(c, files.map((f) => f.path))).then(refreshGit);
  const full = (f: GitFile) => `${root}\\${f.path.replace(/\//g, '\\')}`;
  const file = (f: GitFile, isStaged: boolean) => (
    <XcodeTooltip key={f.path + isStaged} label={f.path}><button type="button" className="row" style={{ paddingLeft: 8 }} onClick={() => openTab(`diff:${full(f)}`)}
      onContextMenu={(e) => contextMenu(e, [{ label: isStaged ? 'Unstage' : 'Stage', run: () => act(isStaged ? 'git:unstage' : 'git:stage', [f]) }, { label: 'Open File', run: () => void openFile(full(f)) }, {}, { label: 'Discard Changes…', disabled: isStaged || f.worktree === '?', run: () => void confirmed({ title: `Discard changes to ${baseName(f.path)}?`, message: 'All unstaged changes in this file will be lost. You can’t undo this.', action: 'Discard Changes', danger: true }).then((yes) => { if (yes) act('git:discard', [f]); }) }])}>
      <input type="checkbox" className="checkbox" checked={isStaged} aria-label={`${isStaged ? 'Unstage' : 'Stage'} ${f.path}`} onClick={(e) => e.stopPropagation()} onChange={() => act(isStaged ? 'git:unstage' : 'git:stage', [f])} />
      <FileIcon name={baseName(f.path)} /><span className="label">{baseName(f.path)}</span><GitBadge letter={isStaged ? f.index : f.worktree === '?' ? 'A' : f.worktree} />
    </button></XcodeTooltip>
  );
  const names = (title: string, list: string[], I: typeof Tag) => list.length > 0 && <><div className="heading">{title}</div>{list.map((b) => <button key={b} type="button" className={`row ${b === repo?.current ? 'font-semibold' : ''}`} style={{ paddingLeft: 12 }}><Icon as={I} size={12} /><span className="label">{b}</span>{b === repo?.current && <span className="meta">current</span>}</button>)}</>;
  return (
    <>
      <div className="grid place-items-center py-1.5"><Segmented value={tab} onChange={setTab} options={[['changes', 'Changes'], ['repository', 'Repository']]} /></div>
      {tab === 'changes' ? (
        <>
          <List label="Changes">
            {!git.files.length && <Empty title="No Changes">Files you edit and save appear here.</Empty>}
            {staged.length > 0 && <div className="heading"><span className="flex-1">Staged Changes</span><button type="button" onClick={() => act('git:unstage', staged)}>Unstage All</button></div>}
            {staged.map((f) => file(f, true))}
            {changed.length > 0 && <div className="heading"><span className="flex-1">Unstaged Changes</span><button type="button" onClick={() => act('git:stage', changed)}>Stage All</button></div>}
            {changed.map((f) => file(f, false))}
          </List>
          <form className="grid gap-1.5 border-t border-divider p-2" onSubmit={async (e) => { e.preventDefault(); if (await attempt(api.invoke('git:commit', message).then(() => true))) setMessage(''); void refreshGit(); }}>
            <textarea className="field" rows={3} placeholder="Commit message" aria-label="Commit message" value={message} onChange={(e) => setMessage(e.target.value)} />
            <div className="flex gap-1.5"><button className="button primary flex-1" disabled={!staged.length || !message.trim()}>Commit {staged.length || ''}</button><button type="button" className="button" onClick={commands.pull.run}>Pull{git.behind ? ` ${git.behind}` : ''}</button><button type="button" className="button" onClick={commands.push.run}>Push{git.ahead ? ` ${git.ahead}` : ''}</button></div>
          </form>
        </>
      ) : (
        <List label="Repository">
          {repo && <>{names('Branches', repo.local, GitBranch)}{names('Remotes', repo.remote, GitBranch)}{names('Tags', repo.tags, Tag)}{names('Stashed Changes', repo.stashes, Archive)}</>}
          <div className="heading">History</div>
          {log.map((c) => <button key={c.hash} type="button" className="row wrap" style={{ paddingLeft: 12 }} onClick={() => openTab(`commit:${c.hash}`)}><Icon as={GitCommitHorizontal} size={12} className="mt-0.5" /><span className="label">{c.subject}<br /><span className="meta">{c.author} · {ago(c.date)}</span></span></button>)}
        </List>
      )}
    </>
  );
}

// MARK: Bookmarks, find and issues

function BookmarkNav() {
  const list = useStore((s) => s.bookmarks);
  if (!list.length) return <div className="fill"><Empty title="No Bookmarks">Press Ctrl+Alt+B to mark the current line.</Empty></div>;
  return <List label="Bookmarks">{list.map((b) => <button key={`${b.file}:${b.line}`} type="button" className="row wrap" style={{ paddingLeft: 8 }} onClick={() => void openFile(b.file, b.line)} onContextMenu={(e) => contextMenu(e, [{ label: 'Delete Bookmark', run: () => toggleBookmark(b.file, b.line, '') }])}><Bookmark size={12} className="mt-0.5 text-warning" fill="currentColor" /><span className="label">{b.text || '(blank line)'}<br /><span className="meta">{baseName(b.file)}, line {b.line}</span></span></button>)}</List>;
}

function FindNav() {
  const [o, setO] = useState<SearchOptions>({ query: '', caseSensitive: false, regex: false, wholeWord: false });
  const [replacement, setReplacement] = useState('');
  const [mode, setMode] = useState<'find' | 'replace'>('find');
  const [hits, setHits] = useState<SearchHit[] | null>(null);
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => ref.current?.focus(), []);
  const search = async (options = o) => { if (options.query) { await attempt((await import('./editor')).saveAll()); setHits((await attempt(api.invoke('search:find', options))) ?? []); } };
  const groups = useMemo(() => { const m = new Map<string, SearchHit[]>(); for (const h of hits ?? []) m.set(h.file, [...(m.get(h.file) ?? []), h]); return [...m]; }, [hits]);
  const option = (patch: Partial<SearchOptions>) => { const n = { ...o, ...patch }; setO(n); void search(n); };
  const replaceAll = async () => { if (!hits?.length || !(await confirmed({ title: `Replace ${hits.length} matches in ${groups.length} ${groups.length === 1 ? 'file' : 'files'}?`, message: 'The files are saved right away.', action: 'Replace All', danger: true }))) return; await attempt(api.invoke('search:replace', o, replacement, groups.map(([f]) => f))); void search(); };
  return (
    <>
      <form className="grid gap-1.5 border-b border-divider p-2" onSubmit={(e) => { e.preventDefault(); void search(); }}>
        <Segmented value={mode} onChange={setMode} options={[['find', 'Find'], ['replace', 'Replace']]} />
        <input ref={ref} className="field" placeholder="Find in project" aria-label="Find in project" value={o.query} onChange={(e) => setO({ ...o, query: e.target.value })} />
        {mode === 'replace' && <div className="flex gap-1.5"><input className="field flex-1" placeholder="Replace with" aria-label="Replace with" value={replacement} onChange={(e) => setReplacement(e.target.value)} /><button type="button" className="button" disabled={!hits?.length} onClick={() => void replaceAll()}>Replace All</button></div>}
        <div className="flex gap-3 text-[11px]"><Check checked={o.caseSensitive} onChange={(v) => option({ caseSensitive: v })}>Match case</Check><Check checked={o.wholeWord} onChange={(v) => option({ wholeWord: v })}>Word</Check><Check checked={o.regex} onChange={(v) => option({ regex: v })}>Regex</Check></div>
      </form>
      <List label="Search results">
        {hits && <div className="heading">{hits.length ? `${hits.length} ${hits.length === 1 ? 'result' : 'results'} in ${groups.length} ${groups.length === 1 ? 'file' : 'files'}` : 'No results'}</div>}
        {groups.map(([file, list]) => (
          <div key={file}>
            <div className="row font-medium" style={{ paddingLeft: 8 }}><FileIcon name={baseName(file)} /><span className="label">{baseName(file)}</span><span className="badge">{list.length}</span></div>
            {list.map((h, i) => <XcodeTooltip key={i} label={h.text.trim()}><button type="button" className="row" style={{ paddingLeft: 26 }} onClick={() => void openFile(h.file, h.line, h.column, { lineNumber: h.line, column: h.column + h.length })}><span className="label">{h.text.slice(Math.max(0, h.column - 22), h.column - 1).trimStart()}<b className="text-warning">{h.text.slice(h.column - 1, h.column - 1 + h.length)}</b>{h.text.slice(h.column - 1 + h.length)}</span></button></XcodeTooltip>)}
          </div>
        ))}
      </List>
    </>
  );
}

function IssueNav() {
  const build = useStore((s) => s.buildIssues);
  const lsp = useStore((s) => s.lspIssues);
  const preview = useStore((s) => s.previewIssues);
  const session = useStore((s) => s.sessionIssues);
  const lint = useStore((s) => s.lintIssues);
  const [filter, setFilter] = useState('');
  const [onlyErrors, setOnly] = useState(false);
  const list = allIssues({ buildIssues: build, lspIssues: lsp, previewIssues: preview, lintIssues: lint, sessionIssues: session }).filter((i) => i.message.toLowerCase().includes(filter.toLowerCase()) && (!onlyErrors || i.severity === 'error'));
  const groups = new Map<string, Issue[]>();
  for (const i of list) { const k = i.file ?? (i.source === 'preview' ? 'Preview' : 'Project'); groups.set(k, [...(groups.get(k) ?? []), i]); }
  return (
    <>
      <List label="Issues">
        {!list.length && <Empty title={filter || onlyErrors ? 'No Matches' : 'No Issues'} />}
        {[...groups].map(([file, items]) => (
          <div key={file}>
            <div className="row font-medium" style={{ paddingLeft: 8 }}><FileIcon name={baseName(file)} /><span className="label">{baseName(file)}</span><span className="badge">{items.length}</span></div>
            {items.map((i, n) => <button key={n} type="button" className="row wrap" style={{ paddingLeft: 24 }} onClick={() => i.file && void openFile(i.file, i.line, i.column)} onContextMenu={(e) => contextMenu(e, [{ label: 'Copy', run: () => void navigator.clipboard.writeText(i.message) }])}><span className="mt-0.5"><IssueIcon severity={i.severity} /></span><span className="label" style={{ overflowWrap: 'anywhere' }}>{i.message}</span></button>)}
          </div>
        ))}
      </List>
      <Bar><FilterField value={filter} onChange={setFilter} /><XcodeTooltip label="Show only errors"><button type="button" className={`tool ${onlyErrors ? 'on' : ''}`} aria-label="Show only errors" aria-pressed={onlyErrors} onClick={() => setOnly(!onlyErrors)}><CircleX size={13} strokeWidth={1.5} /></button></XcodeTooltip></Bar>
    </>
  );
}

// MARK: Tests, debugging, breakpoints and reports

const percent = (n: number, of: number) => `${of ? Math.round((n / of) * 100) : 0}%`;
/** Opens a test's source, searching the test files when it has not run yet. */
async function showTest(t: TestCase) {
  if (t.file) { void openFile(t.file, t.line); return; }
  const files = (n: FileNode): string[] => (n.children ?? []).flatMap((c) => (c.dir ? files(c) : c.name.endsWith('.swift') && targetOf(c.path) === t.target ? [c.path] : []));
  for (const f of get().tree ? files(get().tree!) : []) {
    const hit = findTests(docFor(f)?.model.getValue() ?? (await api.invoke('fs:read', f).catch(() => ''))).find((x) => !x.suite && `${t.target}.${x.name}` === t.id);
    if (hit) { void openFile(f, hit.line); return; }
  }
}

function TestNav() {
  const tests = useStore((s) => s.tests);
  const error = useStore((s) => s.testError);
  const busy = useStore((s) => s.busy);
  const ui = useStore((s) => s.project!.usesSwiftUI);
  const [filter, setFilter] = useState('');
  const [loading, setLoading] = useState(false);
  const load = async () => { setLoading(true); await loadTests(); setLoading(false); };
  useEffect(() => { if (!get().tests) void load(); }, []);
  const coverage = useStore((s) => s.coverage);
  const gather = useStore((s) => s.settings.coverage);
  const suites = new Map<string, NonNullable<typeof tests>>();
  for (const t of tests ?? []) if (t.name.toLowerCase().includes(filter.toLowerCase())) { const k = `${t.target}|${t.suite}`; suites.set(k, [...(suites.get(k) ?? []), t]); }
  const glyph = (s?: string) => (s === 'passed' ? <CircleCheck size={13} className="text-success" /> : s === 'failed' ? <CircleX size={13} className="text-error" /> : s === 'running' ? <RefreshCw size={12} className="animate-spin text-secondary" /> : <Diamond size={12} className="text-tertiary" />);
  return (
    <>
      <List label="Tests">
        {error && <div className="p-3 text-error">{error}</div>}
        {!tests?.length && !error && <Empty title={loading ? 'Building Tests…' : 'No Tests'}>{!loading && (ui ? 'Tests for SwiftUI apps run in cloud builds.' : 'Add a function marked @Test, then reload.')}</Empty>}
        {[...suites].map(([key, list]) => {
          const [target, suite] = key.split('|');
          const prefix = suite === target ? `${target}.` : `${target}.${suite}/`;
          return (
            <div key={key}>
              <div className="row font-medium" style={{ paddingLeft: 8 }}><Icon as={TestTubeDiagonal} size={13} /><span className="label">{suite}</span><button type="button" className="tool" aria-label={`Run ${suite}`} disabled={busy} onClick={() => void runTests(prefix)}><Play size={11} fill="currentColor" /></button></div>
              {list.map((t) => <div key={t.id}><div className="row" style={{ paddingLeft: 24 }}>{glyph(t.status)}<button type="button" className="label text-left" onClick={() => void showTest(t)}>{t.name}</button>{t.duration !== undefined && <span className="meta">{t.duration.toFixed(3)}s</span>}<button type="button" className="tool" aria-label={`Run ${t.name}`} disabled={busy} onClick={() => void runTests(t.id)}><Play size={10} /></button></div>{t.message && <div className="row wrap text-error" style={{ paddingLeft: 42 }}>{t.message}</div>}</div>)}
            </div>
          );
        })}
        {coverage.length > 0 && <><div className="heading">Code Coverage<span className="ml-auto tabular-nums">{percent(coverage.reduce((n, f) => n + f.covered, 0), coverage.reduce((n, f) => n + f.total, 0))}</span></div>
          {coverage.map((f) => <XcodeTooltip key={f.path} label={`${f.covered} of ${f.total} lines ran`}><button type="button" className="row" style={{ paddingLeft: 12 }} onClick={() => void openFile(f.path)}><FileIcon name={f.path} /><span className="label">{baseName(f.path)}</span><i className="meter"><i style={{ width: percent(f.covered, f.total) }} /></i><span className="meta" style={{ minWidth: 30, textAlign: 'right' }}>{percent(f.covered, f.total)}</span></button></XcodeTooltip>)}</>}
      </List>
      <Bar><XcodeTooltip label="Gather code coverage"><button type="button" className={`tool ${gather ? 'on' : ''}`} aria-label="Gather code coverage" aria-pressed={gather} onClick={() => void updateSettings({ coverage: !gather })}><Percent size={12} /></button></XcodeTooltip><XcodeTooltip label="Reload tests"><button type="button" className="tool" aria-label="Reload tests" onClick={() => void load()}><RefreshCw size={12} /></button></XcodeTooltip><FilterField value={filter} onChange={setFilter} /><XcodeTooltip label="Run all tests" shortcut="Ctrl+U"><button type="button" className="tool" aria-label="Run all tests" disabled={busy || !tests?.length} onClick={() => void runTests()}><Play size={12} fill="currentColor" /></button></XcodeTooltip></Bar>
    </>
  );
}

function Gauge({ icon, name, value, points, max, color, title }: { icon: typeof Cpu; name: string; title?: string; value: string; points: number[]; max: number; color: string }) {
  const line = points.map((p, i) => `${(i / 39) * 60},${18 - (Math.min(p, max) / max) * 17}`).join(' ');
  return <XcodeTooltip label={title}><div className="row" style={{ paddingLeft: 24, height: 26 }}><Icon as={icon} size={13} /><span className="label">{name}</span><svg width="60" height="18" aria-hidden><polyline points={line} fill="none" stroke={color} strokeWidth="1.3" /></svg><span className="meta w-14 text-right tabular-nums">{value}</span></div></XcodeTooltip>;
}
const bytes = (n: number) => (n < 1024 ? `${Math.round(n)} B` : n < 1048576 ? `${(n / 1024).toFixed(0)} KB` : `${(n / 1048576).toFixed(1)} MB`);
function DebugNav() {
  const running = useStore((s) => s.running);
  const paused = useStore((s) => s.paused);
  const stats = useStore((s) => s.stats);
  const frames = useStore((s) => s.frames);
  const recording = useStore((s) => s.recording);
  const busy = useStore((s) => s.busy);
  const root = useStore((s) => s.project!.root.toLowerCase());
  const preview = running?.preview;
  useEffect(() => {
    if (!preview) return;
    set({ frames: [] });
    void api.invoke('preview:send', { type: 'monitor', on: true });
    return () => void api.invoke('preview:send', { type: 'monitor', on: false });
  }, [preview]);
  const record = <button type="button" className="button" disabled={busy} onClick={() => void toggleProfile()}>{recording ? 'Stop Recording' : 'Record Time Profile'}</button>;
  if (!running) return <div className="fill"><Empty title="Nothing Running">Press Ctrl+R to run your project, or record where it spends its time.{record}</Empty></div>;
  const last = stats.at(-1);
  const memory = stats.map((s) => s.memory / 1048576);
  const disk = stats.map((s) => s.read + s.write);
  const frame = frames.at(-1);
  return (
    <>
      <List label="Debug session">
        <div className="row font-medium" style={{ paddingLeft: 8 }}><i className={`dot ${paused ? 'warn' : 'ok'}`} /><span className="label">{running.name}</span><span className="meta">{preview ? 'Preview' : `PID ${running.pid}`}</span></div>
        {preview ? <>
          <Gauge icon={Activity} name="Frames" value={frame ? `${Math.round(frame.fps)} FPS` : ''} points={frames.map((f) => f.fps)} max={Math.max(60, ...frames.map((f) => f.fps))} color="#0A84FF" />
          <Gauge icon={Timer} name="Update" title="Time to run view bodies and draw the last change" value={frame ? `${frame.render.toFixed(1)} ms` : ''} points={frames.map((f) => f.render)} max={Math.max(16, ...frames.map((f) => f.render))} color="#FF9F0A" />
        </> : <>
          <Gauge icon={Cpu} name="CPU" value={`${Math.round(last?.cpu ?? 0)}%`} points={stats.map((s) => s.cpu)} max={Math.max(100, ...stats.map((s) => s.cpu))} color="#0A84FF" />
          <Gauge icon={MemoryStick} name="Memory" value={`${(memory.at(-1) ?? 0).toFixed(1)} MB`} points={memory} max={Math.max(10, ...memory) * 1.2} color="#30D158" />
          <Gauge icon={HardDrive} name="Disk" title="Reads and writes. Windows also counts some network and device traffic here." value={`${bytes(disk.at(-1) ?? 0)}/s`} points={disk} max={Math.max(1024, ...disk)} color="#FF9F0A" />
          <Gauge icon={Network} name="Network" title="Open connections. Windows shows data rates only to administrators." value={`${last?.connections.length ?? 0} open`} points={stats.map((s) => s.connections.length)} max={Math.max(4, ...stats.map((s) => s.connections.length))} color="#BF5AF2" />
          {last?.connections.map((c, i) => <div key={i} className="row" style={{ paddingLeft: 43 }}><span className="label text-secondary">{c.remote}</span><span className="meta">{c.state}</span></div>)}
        </>}
        {paused && <><div className="heading">Thread {paused.threadId} · {paused.reason}</div>{paused.frames.map((f, i) => <button key={f.id} type="button" className={`row ${i === paused.frame ? 'selected' : ''}`} style={{ paddingLeft: 16, opacity: f.file?.toLowerCase().startsWith(root) ? 1 : 0.5 }} onClick={() => selectFrame(i)}><span className="badge">{i}</span><span className="label">{f.name}</span></button>)}</>}
      </List>
      <div className="grid place-items-center border-t border-divider p-2">{record}</div>
    </>
  );
}

function BreakpointNav() {
  const list = useStore((s) => s.breakpoints);
  if (!list.length) return <div className="fill"><Empty title="No Breakpoints">Click a line number in the editor to add one.</Empty></div>;
  const files = [...new Set(list.map((b) => b.file))];
  return (
    <List label="Breakpoints">
      {files.map((file) => (
        <div key={file}>
          <div className="row font-medium" style={{ paddingLeft: 8 }}><FileIcon name={baseName(file)} /><span className="label">{baseName(file)}</span></div>
          {list.filter((b) => b.file === file).sort((a, b) => a.line - b.line).map((b) => (
            <div key={b.line} className="row" style={{ paddingLeft: 24 }} onContextMenu={(e) => contextMenu(e, [{ label: b.enabled ? 'Disable' : 'Enable', run: () => updateBreakpoint(b.file, b.line, { enabled: !b.enabled }) }, { label: 'Delete Breakpoint', run: () => toggleBreakpoint(b.file, b.line) }])}>
              <input type="checkbox" className="checkbox" checked={b.enabled} aria-label={`Line ${b.line} enabled`} onChange={() => updateBreakpoint(b.file, b.line, { enabled: !b.enabled })} />
              <button type="button" onClick={() => void openFile(b.file, b.line)}>line {b.line}</button>
              <Commit value={b.condition ?? ''} label={`Condition for line ${b.line}`} placeholder="Condition" className="field ml-auto w-24" onCommit={(condition) => updateBreakpoint(b.file, b.line, { condition })} />
            </div>
          ))}
        </div>
      ))}
    </List>
  );
}

function ReportNav() {
  const reports = useStore((s) => s.reports);
  const selected = useStore((s) => s.groups[s.activeGroup].active);
  if (!reports.length) return <div className="fill"><Empty title="No Reports">Each build, run and test is logged here.</Empty></div>;
  return <List label="Reports">{reports.map((r) => <button key={r.id} type="button" className={`row ${selected === `report:${r.id}` ? 'selected' : ''}`} style={{ paddingLeft: 8 }} onClick={() => openTab(`report:${r.id}`)}>{r.status === 'running' ? <RefreshCw size={12} className="animate-spin" /> : r.status === 'succeeded' ? <CircleCheck size={13} className="text-success" /> : r.status === 'cancelled' ? <Undo2 size={12} /> : <CircleX size={13} className="text-error" />}<span className="label">{r.title}</span><span className="meta">{new Date(r.startedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span></button>)}</List>;
}
