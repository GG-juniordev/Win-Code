import { Fragment, useEffect, useRef, useState } from 'react';
import { XcodeTooltip } from './Tooltip';
import { lineDiff, type LineChange } from './lineDiff';
import { StringsEditor } from './StringsEditor';
import { StoreKitEditor } from './StoreKitEditor';
import { createPortal } from 'react-dom';
import { ChevronLeft, ChevronRight, Columns2, PanelRightClose, PanelRightOpen, X } from 'lucide-react';
import type { FileNode, Issue } from '@shared/types';
import { runTests, toggleBreakpoint, updateSettings } from './actions';
import { findTests, matching, statusOf, targetOf, type FoundTest } from './tests';
import { formatterFor } from './formatting';
import { active, docFor, editorOptions, ensureDoc, monaco, insertSnippet, LIBRARY_MIME } from './editor';
import { symbols, type SymbolNode } from './lsp';
import { closeTab, go, openFile, openTab, reveal, splitEditor } from './navigate';
import { Pane } from './Panes';
import { PlistEditor } from './PlistEditor';
import { allIssues, api, baseName, get, set, useStore } from './store';
import { ago, contextMenu, Empty, FileIcon, IssueIcon, ProjectIcon, MenuButton, Popover, Segmented, Tool, type MenuItem } from './ui';

export const tabTitle = (tab: string) => (tab === 'settings:' ? get().project?.name ?? 'Project' : tab.startsWith('diff:') ? `${baseName(tab)} (Changes)` : tab.startsWith('commit:') ? tab.slice(7, 14) : tab.startsWith('report:') ? 'Report' : tab === 'profile:' ? 'Time Profiler' : baseName(tab));
const isPane = (tab: string) => /^(settings|diff|commit|report|profile):/.test(tab) || /\.(xcassets|png|jpe?g|gif|webp|svg)$/i.test(tab);

export function EditorGroup({ index }: { index: number }) {
  const group = useStore((s) => s.groups[index]);
  const isActive = useStore((s) => s.activeGroup === index);
  const dirty = useStore((s) => s.dirty);
  const count = useStore((s) => s.groups.length);
  const canvas = useStore((s) => s.canvasOpen);
  const ui = useStore((s) => s.project?.usesSwiftUI);
  const tab = group.active;
  return (
    <section className={`group ${isActive ? 'active' : ''}`} aria-label={`Editor ${index + 1}`} onMouseDownCapture={() => set({ activeGroup: index })} onFocusCapture={() => set({ activeGroup: index })}>
      <div className="tabs" role="tablist" aria-label="Open files">
        {group.tabs.map((t) => (
          <XcodeTooltip key={t} label={t}><div role="tab" tabIndex={0} aria-label={tabTitle(t)} aria-selected={t === tab} className={`tab ${dirty[t] ? 'dirty' : ''}`} onClick={() => openTab(t, index)} onKeyDown={(e) => e.key === 'Enter' && openTab(t, index)} onAuxClick={(e) => e.button === 1 && void closeTab(t, index)}
            onContextMenu={(e) => contextMenu(e, [{ label: 'Close Tab', run: () => void closeTab(t, index) }, { label: 'Close Other Tabs', disabled: group.tabs.length < 2, run: () => void (async () => { for (const x of group.tabs) if (x !== t) await closeTab(x, index); })() }])}>
            <i className="slot">{t === 'settings:' ? <ProjectIcon size={13} /> : <FileIcon name={t.startsWith('diff:') ? baseName(t) : tabTitle(t)} size={13} />}<XcodeTooltip label="Close Tab" shortcut="Ctrl+W"><button type="button" className="close" aria-label={`Close ${tabTitle(t)}`} onClick={(e) => { e.stopPropagation(); void closeTab(t, index); }}><X size={10} strokeWidth={2.2} /></button></XcodeTooltip></i>
            <span>{tabTitle(t)}</span>{dirty[t] && <XcodeTooltip label="Unsaved changes"><i className="unsaved" /></XcodeTooltip>}
          </div></XcodeTooltip>
        ))}
      </div>
      <div className="jumpbar">
        <XcodeTooltip label="Go back" shortcut="Alt+Left"><button type="button" aria-label="Go back" onClick={() => go('back')}><ChevronLeft size={13} /></button></XcodeTooltip>
        <XcodeTooltip label="Go forward" shortcut="Alt+Right"><button type="button" aria-label="Go forward" onClick={() => go('forward')}><ChevronRight size={13} /></button></XcodeTooltip>
        {tab && <Crumbs tab={tab} />}
        <span className="flex-1" />
        {index === count - 1 && ui && <Tool icon={canvas ? PanelRightClose : PanelRightOpen} size={13} label="Show or hide the canvas" shortcut="Ctrl+Alt+Enter" onClick={() => set({ canvasOpen: !canvas })} />}
        <Tool icon={Columns2} size={13} label="Add editor on right" shortcut="Ctrl+Alt+T" disabled={!tab || count > 2} onClick={splitEditor} />
      </div>
      {!tab ? <Empty title="No Editor">Choose a file in the navigator, or press Ctrl+Shift+O to open one by name.</Empty> : isPane(tab) ? <Pane tab={tab} /> : visual(tab) ? <VisualPane key={tab} path={tab} /> : <CodeEditor key={index} path={tab} />}
    </section>
  );
}

/** Files with a visual editor next to their source. */
const VISUAL: [RegExp, string, (p: { path: string }) => React.ReactNode][] = [[/\.(plist|entitlements)$/i, 'Property List', PlistEditor], [/\.xcstrings$/i, 'String Catalog', StringsEditor], [/\.storekit$/i, 'Store', StoreKitEditor]];
const visual = (tab: string) => VISUAL.find(([r]) => r.test(tab));
function VisualPane({ path }: { path: string }) {
  const [mode, setMode] = useState<'visual' | 'source'>('visual');
  const [, name, Editor] = visual(path)!;
  return <><div className="grid place-items-center border-b border-divider p-1"><Segmented value={mode} onChange={setMode} options={[['visual', name], ['source', 'Source']]} /></div>{mode === 'visual' ? <Editor path={path} /> : <CodeEditor path={path} />}</>;
}

// MARK: Jump bar

function Crumbs({ tab }: { tab: string }) {
  const project = useStore((s) => s.project)!;
  const tree = useStore((s) => s.tree);
  const cursor = useStore((s) => (s.cursor?.file === tab ? s.cursor.line : 0));
  const version = useStore((s) => s.lspIssues[tab]);
  const [outline, setOutline] = useState<SymbolNode[]>([]);
  useEffect(() => {
    let live = true;
    void symbols(tab).then((s) => { if (live) setOutline(s); });
    return () => { live = false; };
  }, [tab, version]);
  if (!tab.startsWith(project.root)) return <span className="crumb">{tabTitle(tab)}</span>;
  const parts = tab.slice(project.root.length + 1).split('\\');
  const menu = (n: FileNode): MenuItem[] => (n.children ?? []).map((c) => ({ label: c.name, icon: <FileIcon name={c.name} dir={c.dir} />, ...(c.dir ? { items: menu(c) } : { run: () => void openFile(c.path) }) }));
  let node = tree;
  const inside: SymbolNode[] = [];
  for (let list = outline; ;) { const hit = list.find((s) => cursor >= s.line && cursor <= s.endLine); if (!hit) break; inside.push(hit); list = hit.children; }
  const flat = (list: SymbolNode[], depth = 0): MenuItem[] => list.flatMap((s) => [{ label: `${'    '.repeat(depth)}${s.name}`, icon: <SymbolBadge kind={s.kind} />, run: () => void openFile(tab, s.line) }, ...flat(s.children, depth + 1)]);
  return (
    <nav className="flex min-w-0 items-center gap-1" aria-label="Jump bar">
      <MenuButton className="crumb" items={() => (tree ? menu(tree) : [])}><ProjectIcon size={12} />{project.name}</MenuButton>
      {parts.map((p, i) => {
        const parent = node;
        node = node?.children?.find((c) => c.name === p) ?? null;
        return <Fragment key={i}><span className="sep">›</span><MenuButton className="crumb" items={() => (parent ? menu(parent) : [])}><FileIcon name={p} dir={i < parts.length - 1} size={12} />{p}</MenuButton></Fragment>;
      })}
      {outline.length > 0 && <><span className="sep">›</span><MenuButton className="crumb" label="Symbols" items={() => flat(outline)}>{inside.length ? <><SymbolBadge kind={inside.at(-1)!.kind} />{inside.at(-1)!.name}</> : 'No Selection'}</MenuButton></>}
    </nav>
  );
}
const BADGES: Record<number, [string, string]> = { 5: ['C', '#BF5AF2'], 23: ['S', '#BF5AF2'], 10: ['E', '#FF9F0A'], 11: ['Pr', '#BF5AF2'], 6: ['M', '#0A84FF'], 12: ['ƒ', '#0A84FF'], 9: ['M', '#0A84FF'], 7: ['P', '#30B0C7'], 8: ['P', '#30B0C7'], 13: ['V', '#30B0C7'], 22: ['K', '#30D158'], 3: ['Ex', '#FF9F0A'] };
const SymbolBadge = ({ kind }: { kind: number }) => { const [t, c] = BADGES[kind] ?? ['•', '#8E8E93']; return <b className="grid place-items-center rounded-[3px] text-[8px] text-white" style={{ width: 13, height: 13, background: c, flex: 'none' }}>{t}</b>; };

// MARK: Code editor

interface Pill { issue: Issue; top: number; right: number; width: number; compact: boolean; more: number }
/** Below this width the code needs the minimap's space more. */
const MINIMAP_FROM = 640;

/** Puts the committed lines back as one undoable edit. */
function restore(editor: monaco.editor.ICodeEditor, c: LineChange) {
  const model = editor.getModel()!;
  const count = model.getLineCount();
  const text = c.old.join('\n');
  // Whole lines go in and out with their line break, taken from the line before at the end of the file.
  const edit = c.kind === 'deleted'
    ? c.from > count ? { range: new monaco.Range(count, model.getLineMaxColumn(count), count, model.getLineMaxColumn(count)), text: `\n${text}` } : { range: new monaco.Range(c.from, 1, c.from, 1), text: `${text}\n` }
    : c.kind === 'changed' ? { range: new monaco.Range(c.from, 1, c.to, model.getLineMaxColumn(c.to)), text }
      : c.to < count ? { range: new monaco.Range(c.from, 1, c.to + 1, 1), text: '' } : c.from > 1 ? { range: new monaco.Range(c.from - 1, model.getLineMaxColumn(c.from - 1), c.to, model.getLineMaxColumn(c.to)), text: '' } : { range: model.getFullModelRange(), text: '' };
  editor.pushUndoStop();
  editor.executeEdits('restore', [edit]);
  editor.pushUndoStop();
}

function CodeEditor({ path }: { path: string }) {
  const host = useRef<HTMLDivElement>(null);
  const ref = useRef<monaco.editor.IStandaloneCodeEditor | null>(null);
  const views = useRef(new Map<string, monaco.editor.ICodeEditorViewState | null>());
  const marks = useRef<monaco.editor.IEditorDecorationsCollection | null>(null);
  const changes = useRef<monaco.editor.IEditorDecorationsCollection | null>(null);
  const diamonds = useRef<monaco.editor.IEditorDecorationsCollection | null>(null);
  const found = useRef<FoundTest[]>([]);
  const [edits, setEdits] = useState(0);
  const authors = useRef<monaco.editor.IEditorDecorationsCollection | null>(null);
  const edited = useRef<LineChange[]>([]);
  const [head, setHead] = useState<{ path: string; lines: string[] | null } | null>(null);
  const [asked, setAsked] = useState('');
  const shown = useRef('');
  const [ready, setReady] = useState('');
  const [layout, setLayout] = useState(0);
  const roomy = useRef(true);
  const minimap = useRef<boolean | null>(null);
  const fitMinimap = () => {
    const options = editorOptions().minimap!;
    const enabled = Boolean(options.enabled && roomy.current);
    if (minimap.current === enabled) return;
    minimap.current = enabled;
    ref.current?.updateOptions({ minimap: { ...options, enabled } });
  };
  const [detail, setDetail] = useState<{ rect: DOMRect; issues: Issue[] } | null>(null);
  const settings = useStore((s) => s.settings);
  const breakpoints = useStore((s) => s.breakpoints);
  const on = useStore((s) => s.breakpointsOn);
  const bookmarks = useStore((s) => s.bookmarks);
  const paused = useStore((s) => s.paused);
  const lsp = useStore((s) => s.lspIssues);
  const build = useStore((s) => s.buildIssues);
  const preview = useStore((s) => s.previewIssues);
  const session = useStore((s) => s.sessionIssues);
  const lint = useStore((s) => s.lintIssues);
  const tests = useStore((s) => s.tests);
  const coverage = useStore((s) => s.coverage);
  const cursor = useStore((s) => s.cursor);
  const blame = useStore((s) => s.blame);
  const git = useStore((s) => s.git);

  useEffect(() => {
    const editor = monaco.editor.create(host.current!, { ...editorOptions(), model: null });
    ref.current = editor;
    active.editor = editor;
    marks.current = editor.createDecorationsCollection();
    changes.current = editor.createDecorationsCollection();
    diamonds.current = editor.createDecorationsCollection();
    authors.current = editor.createDecorationsCollection();
    editor.onMouseMove((e) => { if (e.target.type === monaco.editor.MouseTargetType.GUTTER_LINE_NUMBERS) setAsked(shown.current); });
    roomy.current = editor.getLayoutInfo().width >= MINIMAP_FROM;
    minimap.current = null;
    fitMinimap();
    let frame = 0;
    const moved = () => { cancelAnimationFrame(frame); frame = requestAnimationFrame(() => setLayout((x) => x + 1)); };
    editor.onDidFocusEditorText(() => { active.editor = editor; });
    editor.onDidScrollChange(moved);
    editor.onDidLayoutChange((info) => { roomy.current = info.width >= MINIMAP_FROM; fitMinimap(); moved(); });
    let typing = 0;
    editor.onDidChangeModelContent(() => { moved(); clearTimeout(typing); typing = window.setTimeout(() => setEdits((n) => n + 1), 300); });
    editor.onDidChangeCursorPosition((e) => { if (shown.current) set({ cursor: { file: shown.current, line: e.position.lineNumber, column: e.position.column } }); });
    editor.onMouseDown((e) => {
      const T = monaco.editor.MouseTargetType;
      const at = e.target.position?.lineNumber ?? 0;
      const change = e.target.type === T.GUTTER_LINE_DECORATIONS && e.event.leftButton && (e.target.element?.className ?? '').includes('change-bar') ? edited.current.find((c) => (c.kind === 'deleted' ? at === Math.max(1, c.from - 1) : at >= c.from && at <= c.to)) : undefined;
      if (change) {
        e.event.preventDefault();
        const file = shown.current;
        contextMenu({ clientX: e.event.posx, clientY: e.event.posy, preventDefault() {}, stopPropagation() {} } as unknown as React.MouseEvent, [
          { label: 'Show Changes', run: () => openTab(`diff:${file}`) }, {},
          { label: change.kind === 'added' ? 'Remove Added Lines' : change.kind === 'deleted' ? 'Restore Deleted Lines' : 'Restore Original Lines', run: () => restore(editor, change) },
        ]);
        return;
      }
      if ((e.target.type === T.GUTTER_LINE_NUMBERS || e.target.type === T.GUTTER_GLYPH_MARGIN) && e.event.leftButton && e.target.position) {
        const line = e.target.position.lineNumber;
        const test = found.current.find((t) => t.line === line);
        if (test) void runTests(`${targetOf(shown.current)}.${test.name}${test.suite ? '/' : ''}`);
        else toggleBreakpoint(shown.current, line);
      }
    });
    return () => { cancelAnimationFrame(frame); if (active.editor === editor) active.editor = null; editor.dispose(); };
  }, []);

  useEffect(() => {
    let live = true;
    void ensureDoc(path).then((doc) => {
      const editor = ref.current;
      if (!live || !editor) return;
      if (shown.current && shown.current !== path) views.current.set(shown.current, editor.saveViewState());
      editor.setModel(doc.model);
      shown.current = path;
      const view = views.current.get(path);
      if (view) editor.restoreViewState(view);
      setReady(path);
      const apply = () => {
        const t = reveal.target;
        if (!t || t.path !== shown.current) return;
        reveal.target = null;
        editor.setSelection(t.end ? new monaco.Range(t.line, t.column, t.end.lineNumber, t.end.column) : new monaco.Range(t.line, t.column, t.line, t.column));
        editor.revealLineInCenterIfOutsideViewport(t.line);
        editor.focus();
      };
      reveal.apply = apply;
      apply();
      const p = editor.getPosition();
      if (p) set({ cursor: { file: path, line: p.lineNumber, column: p.column } });
    }, () => {});
    return () => { live = false; };
  }, [path]);

  useEffect(() => { ref.current?.updateOptions(editorOptions()); minimap.current = null; fitMinimap(); }, [settings]);

  const issues = allIssues({ lspIssues: lsp, buildIssues: build, previewIssues: preview, lintIssues: lint, sessionIssues: session }).filter((i) => i.file?.toLowerCase() === path.toLowerCase() && i.line);
  const current = paused?.frames[paused.frame];

  useEffect(() => {
    if (ready !== path) return;
    const line = (n: number) => new monaco.Range(n, 1, n, 1);
    const errors = new Set(issues.filter((i) => i.severity === 'error').map((i) => i.line!));
    marks.current?.set([
      ...breakpoints.filter((b) => b.file === path).map((b) => ({ range: line(b.line), options: { lineNumberClassName: `breakpoint ${b.enabled && on ? '' : 'off'}`, stickiness: 1 } })),
      ...bookmarks.filter((b) => b.file === path).map((b) => ({ range: line(b.line), options: { glyphMarginClassName: 'bookmark-glyph' } })),
      ...[...new Set(issues.map((i) => i.line!))].map((n) => ({ range: line(n), options: { isWholeLine: true, className: errors.has(n) ? 'error-line' : 'warning-line' } })),
      ...(current?.file?.toLowerCase() === path.toLowerCase() ? [{ range: line(current.line), options: { isWholeLine: true, className: 'paused-line' } }] : []),
    ]);
  }, [ready, path, breakpoints, on, bookmarks, lsp, build, preview, lint, paused]);

  // Diamonds that run tests, and the lines the last test run covered.
  useEffect(() => {
    if (ready !== path) return;
    const model = docFor(path)?.model;
    const target = targetOf(path);
    found.current = model && target && path.endsWith('.swift') ? findTests(model.getValue()) : [];
    const ran = coverage.find((f) => f.path.toLowerCase() === path.toLowerCase());
    diamonds.current?.set([
      ...found.current.map((t) => {
        const status = statusOf(matching(tests ?? [], target, t));
        return { range: new monaco.Range(t.line, 1, t.line, 1), options: { lineNumberClassName: `test-diamond ${status ?? ''}`, lineNumberHoverMessage: { value: `${t.suite ? 'Run tests in' : 'Run'} ${t.name}${status ? ` (last run ${status})` : ''}` } } };
      }),
      ...(ran && model ? Object.entries(ran.lines).filter(([n]) => Number(n) <= model.getLineCount()).map(([n, count]) => ({ range: new monaco.Range(Number(n), 1, Number(n), 1), options: { isWholeLine: true, className: count ? 'covered-line' : 'uncovered-line', hoverMessage: { value: count ? `Ran ${count} ${count === 1 ? 'time' : 'times'}` : 'Not run by any test' } } })) : []),
    ]);
  }, [ready, path, edits, tests, coverage]);

  // Bars for lines that differ from the last commit, including unsaved edits.
  useEffect(() => {
    if (ready !== path || !git?.isRepo) { setHead(null); return; }
    let live = true;
    void api.invoke('git:show', path, 'HEAD').catch(() => '').then((text) => { if (live) setHead({ path, lines: text ? text.split(/\r?\n/) : null }); });
    return () => { live = false; };
  }, [ready, path, git]);
  useEffect(() => {
    const model = docFor(path)?.model;
    edited.current = ready === path && model && head?.path === path && head.lines ? lineDiff(head.lines, model.getLinesContent()) : [];
    changes.current?.set(edited.current.map((c) => ({ range: new monaco.Range(Math.max(1, c.kind === 'deleted' ? c.from - 1 : c.from), 1, Math.max(1, c.to), 1), options: { linesDecorationsClassName: `change-bar ${c.kind}` } })));
  }, [ready, path, head, edits]);

  // Who last changed each line: beside the code when Authors is on, otherwise when pointing at a line number.
  useEffect(() => { setAsked(''); }, [path, git]);
  useEffect(() => {
    if (ready !== path || !git?.isRepo || !(blame || asked === path)) { authors.current?.clear(); return; }
    let live = true;
    void api.invoke('git:blame', path).catch(() => []).then((list) => {
      const model = docFor(path)?.model;
      if (!live || !model) return;
      let last = '';
      authors.current?.set(list.filter((a) => a.line <= model.getLineCount()).map((a) => {
        const pending = /^0+$/.test(a.hash);
        const end = model.getLineMaxColumn(a.line);
        const first = a.hash !== last;
        last = a.hash;
        return { range: new monaco.Range(a.line, end, a.line, end), options: { lineNumberHoverMessage: { value: pending ? 'Not committed yet' : `**${a.summary.replace(/[*_`[\]<>\\]/g, '\\$&')}**\n\n${a.author.replace(/[*_`[\]<>\\]/g, '\\$&')}, ${ago(a.date)} (${a.hash.slice(0, 7)})` }, ...(blame && first ? { after: { content: `    ${pending ? 'Uncommitted' : `${a.author}, ${ago(a.date)}`}`, inlineClassName: 'text-tertiary' } } : {}) } };
      }));
    });
    return () => { live = false; };
  }, [ready, path, git, blame, asked]);

  const editor = ref.current;
  const formatter = formatterFor(path);
  const pills: Pill[] = [];
  const lens = !settings.disabled.includes('usernamehw.errorlens');
  const visible = issues.filter((i) => lens && (settings.inlineIssues === 'all' || (settings.inlineIssues === 'errors' ? i.severity === 'error' : i.line === (cursor?.file === path ? cursor.line : 0))));
  if (editor && ready === path && layout >= 0) {
    const info = editor.getLayoutInfo();
    const right = info.width - info.contentLeft - info.contentWidth + 14;
    for (const n of new Set(visible.map((i) => i.line!))) {
      const here = visible.filter((i) => i.line === n);
      const at = editor.getScrolledVisiblePosition({ lineNumber: n, column: 1 });
      if (at && at.top > -at.height && at.top < info.height) {
        // Use the space after the code. Without enough, show just the icon until it is hovered.
        const free = info.contentWidth + editor.getScrollLeft() - editor.getOffsetForColumn(n, editor.getModel()!.getLineMaxColumn(n)) - 34;
        pills.push({ issue: here.find((i) => i.severity === 'error') ?? here[0], top: at.top + (at.height - 17) / 2, right, width: free < 90 ? Math.min(320, info.contentWidth * 0.8) : free, compact: free < 90, more: here.length - 1 });
      }
    }
  }
  return (
    <>
      <div className="editor-body">
        <div className="monaco">
          <div ref={host} style={{ position: 'absolute', inset: 0 }}
            onDragOverCapture={(e) => {
              if (!e.dataTransfer.types.includes(LIBRARY_MIME) || !path.endsWith('.swift')) return;
              e.preventDefault();
              e.stopPropagation();
              e.dataTransfer.dropEffect = 'copy';
              const at = ref.current?.getTargetAtClientPoint(e.clientX, e.clientY)?.position;
              if (at) { ref.current!.setPosition(at); ref.current!.focus(); }
            }}
            onDropCapture={(e) => {
              const code = e.dataTransfer.getData(LIBRARY_MIME);
              const at = ref.current?.getTargetAtClientPoint(e.clientX, e.clientY)?.position;
              if (!code || !at) return;
              e.preventDefault();
              e.stopPropagation();
              insertSnippet(ref.current!, code, at.lineNumber);
            }} />
          {pills.map((p) => <button key={p.issue.line} type="button" className={`pill ${p.issue.severity}${p.compact ? ' compact' : ''}`} style={{ top: p.top, right: p.right, maxWidth: Math.min(420, p.width) }} aria-label={`${p.issue.severity}: ${p.issue.message}`} onClick={(e) => setDetail({ rect: e.currentTarget.getBoundingClientRect(), issues: issues.filter((i) => i.line === p.issue.line) })}><IssueIcon severity={p.issue.severity} size={11} /><span>{p.issue.message}</span>{p.more > 0 && <b>+{p.more}</b>}</button>)}
        </div>
      </div>
      <div className="statusline">{formatter && <XcodeTooltip label={settings.formatOnSave ? 'Files are formatted when saved' : 'Files are not formatted when saved'}><button type="button" aria-pressed={settings.formatOnSave} onClick={() => void updateSettings({ formatOnSave: !settings.formatOnSave })}>{formatter}: Format on Save {settings.formatOnSave ? 'On' : 'Off'}</button></XcodeTooltip>}<span className="flex-1" />{cursor?.file === path && <span>Line: {cursor.line}  Col: {cursor.column}</span>}</div>
      {detail && createPortal(<Popover anchor={detail.rect} align="end" onClose={() => setDetail(null)}>
        <div className="grid gap-2 p-2" style={{ maxWidth: 420, userSelect: 'text' }}>{detail.issues.map((i, n) => <div key={n} className="flex gap-2"><IssueIcon severity={i.severity} size={14} /><span style={{ overflowWrap: 'anywhere' }}>{i.message}</span></div>)}
          <div className="flex justify-end gap-2"><button type="button" className="button" onClick={() => void navigator.clipboard.writeText(detail.issues.map((i) => i.message).join('\n'))}>Copy</button><button type="button" className="button" onClick={() => { const i = detail.issues[0]; setDetail(null); editor?.setPosition({ lineNumber: i.line!, column: i.column ?? 1 }); editor?.focus(); editor?.trigger('pill', 'editor.action.quickFix', null); }}>Fix…</button></div></div>
      </Popover>, document.body)}
    </>
  );
}
