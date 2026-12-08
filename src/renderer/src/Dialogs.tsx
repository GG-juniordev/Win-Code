import { useEffect, useMemo, useRef, useState } from 'react';
import { XcodeTooltip } from './Tooltip';
import { Cloud, FolderOpen, Package, Plus, Search, Smartphone, Sparkles, SquareTerminal, Download, ExternalLink } from 'lucide-react';
import type { CloudRun, CloudStatus, DriverHealth, FileNode, RecentProject, TemplateId, ToolchainInfo } from '@shared/types';
import { closeProject, debugEnabled, openProject, previewOnDevice, refreshTree, runArgs, trustProject, updateSettings } from './actions';
import { IOSPicker } from './Canvas';
import { commands } from './commands';
import { workspaceSymbols } from './lsp';
import { openFile } from './navigate';
import { activeTab, api, attempt, baseName, confirmed, dirName, get, isFile, set, toast, useStore } from './store';
import { isDark } from './editor';
import { palette, THEMES } from './themes';
import { ExtensionsWindow } from './Extensions';
import { OrganizerWindow } from './Organizer';
import { UpdateWindow } from './Updates';
import { newStore } from './StoreKitEditor';
import { Check, Empty, FileIcon, Icon, Logo, Modal, ProjectIcon, Row, Section, Segmented } from './ui';

const close = () => set({ dialog: null });

export function Dialogs() {
  const dialog = useStore((s) => s.dialog);
  switch (dialog) {
    case 'new-project': return <NewProject />;
    case 'new-file': return <NewFile />;
    case 'settings': return <SettingsDialog />;
    case 'devices': return <Devices />;
    case 'quick-open': return <QuickOpen />;
    case 'trust': return <Trust />;
    case 'shortcuts': return <Shortcuts />;
    case 'cloud': return <CloudBuilds />;
    case 'update': return <UpdateWindow />;
    case 'organizer': return <OrganizerWindow />;
    case 'extensions': return <ExtensionsWindow />;
    case 'scheme': return <Scheme />;
    default: return null;
  }
}

export function Welcome() {
  const [recent, setRecent] = useState<RecentProject[]>([]);
  const [tools, setTools] = useState<ToolchainInfo | null>(null);
  useEffect(() => { void api.invoke('project:recent').then(setRecent); void api.invoke('toolchain:info').then(setTools); }, []);
  const action = (icon: typeof Plus, title: string, key: string | undefined, run: () => void) => <button type="button" onClick={run}><Icon as={icon} size={17} /><span>{title}</span><kbd>{key}</kbd></button>;
  const home = (path: string) => path.replace(/^[A-Z]:\\Users\\[^\\]+/i, '~');
  return (
    <main className="welcome">
      <div className="welcome-card">
        <section>
          <Logo size={92} />
          <h1>WinCode</h1>
          <p>{tools ? (tools.found ? `Swift ${tools.version}` : 'Swift is not installed') : '\u00a0'}</p>
          <nav>
            {action(Plus, 'Create New Project…', commands.newProject.key, commands.newProject.run)}
            {action(FolderOpen, 'Open Existing Project…', commands.openProject.key, commands.openProject.run)}
            {action(Smartphone, 'Devices and Simulators', commands.devices.key, commands.devices.run)}
          </nav>
          {tools && !tools.found && <p className="text-warning">Install the Swift toolchain with “winget install Swift.Toolchain”, then restart WinCode.</p>}
          {tools?.found && !tools.stubsAvailable && <p className="text-warning">SwiftUI support files are missing. Run “pnpm stubs” in the WinCode folder.</p>}
        </section>
        <div className="scroll list" aria-label="Recent projects">
          {recent.length ? recent.map((r) => <XcodeTooltip key={r.path} label={r.path}><button type="button" className="row" onClick={() => void openProject(r.path)}>{r.path.endsWith('.xcodeproj') ? <ProjectIcon size={26} /> : <FileIcon name="Package.swift" size={26} />}<span className="label"><b>{r.name}</b><br /><span className="meta">{home(r.path.replace(/\\[^\\]+\.xcodeproj$/, ''))}</span></span></button></XcodeTooltip>) : <Empty title="No Recent Projects">Projects you open appear here.</Empty>}
        </div>
      </div>
    </main>
  );
}

// MARK: Creating

function NewProject() {
  const [template, setTemplate] = useState<TemplateId>('ios-app');
  const [name, setName] = useState('');
  const [prefix, setPrefix] = useState(localStorage.getItem('prefix') ?? 'com.example');
  const [parent, setParent] = useState(localStorage.getItem('parent') ?? '');
  const options: [TemplateId, typeof Plus, string, string][] = [['ios-app', Smartphone, 'iOS App', 'SwiftUI app with live previews'], ['showcase', Sparkles, 'Showcase App', 'A finished app to explore'], ['package', Package, 'Swift Package', 'Library with tests'], ['cli', SquareTerminal, 'Command Line Tool', 'Runs on this PC']];
  const create = async () => {
    const path = await attempt(api.invoke('project:create', template, name, parent, prefix));
    if (!path) return;
    localStorage.setItem('prefix', prefix);
    localStorage.setItem('parent', parent);
    close();
    await openProject(path);
  };
  return (
    <Modal title="New Project" width={640} footer={<><button type="button" className="button" onClick={close}>Cancel</button><button type="button" className="button primary" disabled={!name || !parent} onClick={() => void create()}>Create</button></>}>
      <div className="grid grid-cols-4 gap-3 p-4">{options.map(([id, I, title, text]) => <button key={id} type="button" aria-pressed={template === id} className="grid content-start justify-items-center gap-1.5 rounded-lg border p-4 text-center" style={{ borderColor: template === id ? 'var(--accent)' : 'var(--divider-inner)', background: template === id ? 'color-mix(in srgb, var(--accent) 14%, transparent)' : undefined }} onClick={() => setTemplate(id)}><Icon as={I} size={30} className="text-accent" /><b>{title}</b><span className="text-[11px] text-secondary">{text}</span></button>)}</div>
      <form className="wide-rows grid gap-2 px-4 pb-4" onSubmit={(e) => { e.preventDefault(); if (name && parent) void create(); }}>
        <Row name="Name"><input autoFocus className="field w-full" aria-label="Product name" value={name} placeholder="MyApp" onChange={(e) => setName(e.target.value)} /></Row>
        {(template === 'ios-app' || template === 'showcase') && <><Row name="Organization"><input className="field w-full" aria-label="Organization identifier" value={prefix} onChange={(e) => setPrefix(e.target.value)} /></Row><Row name="Bundle ID"><span className="text-secondary">{prefix}.{name || 'MyApp'}</span></Row></>}
        <Row name="Location"><span className="flex gap-2"><input className="field flex-1" aria-label="Location" value={parent} placeholder="Choose a folder" onChange={(e) => setParent(e.target.value)} /><button type="button" className="button" onClick={() => void api.invoke('project:pickFolder').then((p) => p && setParent(p))}>Choose…</button></span></Row>
        <button type="submit" hidden />
      </form>
    </Modal>
  );
}

const FILES: [string, string, (n: string) => string][] = [
  ['SwiftUI View', 'swift', (n) => `import SwiftUI\n\nstruct ${n}: View {\n    var body: some View {\n        Text("Hello, World!")\n    }\n}\n\n#Preview {\n    ${n}()\n}\n`],
  ['Swift File', 'swift', () => 'import Foundation\n'],
  ['Observable Model', 'swift', (n) => `import Foundation\nimport Observation\n\n@Observable\nfinal class ${n} {\n}\n`],
  ['Swift Testing Suite', 'swift', (n) => `import Testing\n\n@Suite struct ${n} {\n    @Test func example() {\n        #expect(true)\n    }\n}\n`],
  ['String Catalog', 'xcstrings', () => '{\n  "sourceLanguage" : "en",\n  "strings" : {\n\n  },\n  "version" : "1.0"\n}'],
  ['StoreKit Configuration', 'storekit', () => newStore()],
  ['Asset Catalog', 'xcassets', () => ''], ['Empty File', '', () => ''],
];
function NewFile() {
  const [kind, setKind] = useState(get().project?.usesSwiftUI ? 0 : 1);
  const [name, setName] = useState('');
  const folders = useMemo(() => { const out: string[] = []; const walk = (n: FileNode) => { out.push(n.path); n.children?.filter((c) => c.dir).forEach(walk); }; if (get().tree) walk(get().tree!); return out; }, []);
  const tab = activeTab(get());
  const [dir, setDir] = useState(isFile(tab) && folders.includes(dirName(tab)) ? dirName(tab) : folders.find((f) => /\\Sources\\[^\\]+$/.test(f)) ?? folders[1] ?? folders[0]);
  const create = async () => {
    const [, ext, body] = FILES[kind];
    const base = ext && name.endsWith(`.${ext}`) ? name.slice(0, -ext.length - 1) : name;
    if (/[\\/:*?"<>|]/.test(base)) { toast('That name contains characters Windows does not allow', true); return; }
    const path = `${dir}\\${base}${ext ? `.${ext}` : ''}`;
    const ok = await attempt((ext === 'xcassets' ? api.invoke('fs:create', `${path}\\Contents.json`, false, '{\n  "info" : { "author" : "xcode", "version" : 1 }\n}\n') : api.invoke('fs:create', path, false, body(base.replace(/\W/g, '_')))).then(() => true));
    if (!ok) return;
    close();
    await refreshTree();
    void openFile(path);
  };
  return (
    <Modal title="New File" width={460} footer={<><button type="button" className="button" onClick={close}>Cancel</button><button type="button" className="button primary" disabled={!name} onClick={() => void create()}>Create</button></>}>
      <form className="grid gap-2 p-4" onSubmit={(e) => { e.preventDefault(); if (name) void create(); }}>
        <Row name="Template"><select className="field w-full" aria-label="Template" value={kind} onChange={(e) => setKind(Number(e.target.value))}>{FILES.map(([t], i) => <option key={t} value={i}>{t}</option>)}</select></Row>
        <Row name="Name"><input autoFocus className="field w-full" aria-label="File name" value={name} onChange={(e) => setName(e.target.value)} /></Row>
        <Row name="Group"><select className="field w-full" aria-label="Group" value={dir} onChange={(e) => setDir(e.target.value)}>{folders.map((f) => <option key={f} value={f}>{f === folders[0] ? baseName(f) : f.slice(folders[0].length + 1)}</option>)}</select></Row>
        <button type="submit" hidden />
      </form>
    </Modal>
  );
}

function Trust() {
  const project = useStore((s) => s.project)!;
  return <Modal title="Trust This Project?" width={430} onClose={close} footer={<><button type="button" className="button" onClick={() => void closeProject()}>Close Project</button><button type="button" className="button" onClick={close}>Browse Only</button><button type="button" className="button primary" onClick={() => void trustProject()}>Trust and Open</button></>}><div className="grid gap-2 p-5 leading-relaxed"><p>Opening <b>{project.name}</b> can run code from it, such as its package manifest and build plugins.</p><p className="text-secondary">Trust it only if you know where it came from. Until then you can read the files, but building, previews and code completion stay off.</p></div></Modal>;
}

// MARK: Open Quickly

function QuickOpen() {
  const [query, setQuery] = useState('');
  const [at, setAt] = useState(0);
  const [found, setFound] = useState<{ name: string; container: string; file: string; line: number }[]>([]);
  const list = useRef<HTMLDivElement>(null);
  const files = useMemo(() => { const out: FileNode[] = []; const walk = (n: FileNode) => n.children?.forEach((c) => (c.dir ? walk(c) : out.push(c))); if (get().tree) walk(get().tree!); return out; }, []);
  useEffect(() => { let live = true; const t = setTimeout(() => void workspaceSymbols(query.trim()).then((s) => { if (live) setFound(s); }), 120); return () => { live = false; clearTimeout(t); }; }, [query]);
  const score = (name: string) => { const q = query.trim().toLowerCase(); const n = name.toLowerCase(); if (n.startsWith(q)) return 3; if (n.includes(q)) return 2; let i = 0; for (const c of n) if (c === q[i]) i++; return i === q.length ? 1 : 0; };
  const rows = [...files.map((f) => ({ key: f.path, name: f.name, note: f.path.slice(get().project!.root.length + 1), file: f.path, line: undefined as number | undefined, s: score(f.name) })).filter((f) => f.s), ...found.map((s, i) => ({ key: `s${i}${s.name}`, name: s.name, note: `${s.container ? `${s.container} · ` : ''}${baseName(s.file)}`, file: s.file, line: s.line, s: score(s.name) }))].sort((a, b) => b.s - a.s || a.name.length - b.name.length).slice(0, 60);
  useEffect(() => { list.current?.children[at]?.scrollIntoView({ block: 'nearest' }); }, [at]);
  const open = (i: number) => { const r = rows[i]; if (!r) return; close(); void openFile(r.file, r.line); };
  return (
    <div className="modal-scrim" style={{ alignItems: 'start', paddingTop: '12vh', background: 'none' }} onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <div className="popover" role="dialog" aria-label="Open Quickly" style={{ position: 'static', width: 620, padding: 0 }}>
        <label className="quick-open"><Search size={18} strokeWidth={1.6} /><input autoFocus placeholder="Open Quickly" aria-label="Open Quickly" value={query} onChange={(e) => { setQuery(e.target.value); setAt(0); }} onKeyDown={(e) => { if (e.key === 'Escape') close(); if (e.key === 'Enter') open(at); const d = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0; if (d) { e.preventDefault(); setAt(Math.max(0, Math.min(rows.length - 1, at + d))); } }} /></label>
        {query.trim() && !rows.length && <p className="border-t border-divider p-4 text-center text-secondary">No files or symbols match “{query.trim()}”</p>}
        {rows.length > 0 && <div ref={list} className="scroll border-t border-divider p-1.5" style={{ maxHeight: 360 }}>{rows.map((r, i) => <button key={r.key} type="button" className={`menu-item ${i === at ? 'active' : ''}`} style={{ height: 36 }} onMouseMove={() => setAt(i)} onClick={() => open(i)}><FileIcon name={r.line ? 'a.swift' : r.name} size={18} /><span><b className="font-medium">{r.name}</b><br /><small className="opacity-60">{r.note}</small></span></button>)}</div>}
      </div>
    </div>
  );
}

// MARK: Settings, scheme and shortcuts

/** A few lines of Swift in the theme's own colours. */
function ThemeSample({ id }: { id: string }) {
  const p = palette(id, isDark());
  const t = (c: string, text: string) => <span style={{ color: `#${c}` }}>{text}</span>;
  return <pre style={{ background: `#${p.bg}`, color: `#${p.fg}`, fontSize: p.size ? 10.5 : 8 }}>{t(p.comment, '// Hi')}{'\n'}{t(p.keyword, 'let')} a = {t(p.number, '42')}{'\n'}{t(p.call, 'print')}({t(p.string, '"ok"')})</pre>;
}

function SettingsDialog() {
  const s = useStore((x) => x.settings);
  const [tools, setTools] = useState<ToolchainInfo | null>(null);
  const [tab, setTab] = useState<'themes' | 'editing' | 'tools'>('themes');
  useEffect(() => { void api.invoke('toolchain:info').then(setTools); }, []);
  const toggle = (k: 'minimap' | 'wordWrap' | 'formatOnSave' | 'lineNumbers', label: string) => <Check checked={s[k]} onChange={(v) => void updateSettings({ [k]: v })}>{label}</Check>;
  return (
    <Modal title="Settings" width={540} height={430} footer={<><button type="button" className="button" onClick={commands.update.run}>Check for Updates…</button><button type="button" className="button" onClick={() => set({ dialog: 'extensions' })}>Extensions…</button></>}>
      <div className="grid place-items-center p-3"><Segmented value={tab} onChange={setTab} options={[['themes', 'Themes'], ['editing', 'Text Editing'], ['tools', 'Locations']]} /></div>
      {tab === 'themes' && <><Section title="Appearance"><Segmented value={s.appearance} onChange={(appearance) => void updateSettings({ appearance })} options={[['dark', 'Dark'], ['light', 'Light'], ['system', 'Match System']]} /></Section><Section title="Editor Theme"><div className="grid grid-cols-4 gap-3">{THEMES.map(({ id, name }) => <button key={id} type="button" className="theme" aria-pressed={s.theme === id} onClick={() => void updateSettings({ theme: id })}><ThemeSample id={id} /><span>{name}</span></button>)}</div></Section><Section title="Font Size"><select className="field w-24" aria-label="Font size" value={s.fontSize} onChange={(e) => void updateSettings({ fontSize: Number(e.target.value) })}>{[10, 11, 12, 13, 14, 16, 18, 20, 24].map((n) => <option key={n} value={n}>{n} pt</option>)}</select></Section></>}
      {tab === 'editing' && <><Section title="Display">{toggle('lineNumbers', 'Line numbers')}{toggle('minimap', 'Minimap')}{toggle('wordWrap', 'Wrap lines to editor width')}</Section><Section title="Editing">{toggle('formatOnSave', 'Format files when saving')}<Row name="Indent Width"><select className="field w-24" aria-label="Indent width" value={s.tabWidth} onChange={(e) => void updateSettings({ tabWidth: Number(e.target.value) })}>{[2, 4, 8].map((n) => <option key={n} value={n}>{n} spaces</option>)}</select></Row></Section></>}
      {tab === 'tools' && tools && <Section title="Swift Toolchain"><Row name="Version">{tools.version || 'Not found'}</Row><Row name="Compiler">{tools.swift || '—'}</Row><Row name="Language">{tools.lspAvailable ? 'sourcekit-lsp' : 'Missing'}</Row><Row name="Debugger">{tools.debuggerAvailable ? 'lldb-dap' : 'Missing'}</Row><Row name="SwiftUI">{tools.stubsAvailable ? 'Type-checking support installed' : 'Support files missing'}</Row></Section>}
    </Modal>
  );
}

function Scheme() {
  const root = get().project!.root;
  const [args, setArgs] = useState(runArgs().join('\n'));
  const [debug, setDebug] = useState(debugEnabled());
  const save = () => { localStorage.setItem(`args:${root}`, JSON.stringify(args.split('\n').map((a) => a.trim()).filter(Boolean))); localStorage.setItem(`debug:${root}`, String(debug)); close(); };
  return <Modal title={`Edit Scheme: ${get().project!.name}`} width={440} footer={<><button type="button" className="button" onClick={close}>Cancel</button><button type="button" className="button primary" onClick={save}>Save</button></>}><Section title="Run"><Check checked={debug} onChange={setDebug}>Debug executable</Check></Section>{get().project!.usesSwiftUI && <Section title="Preview"><Row name="iOS Version"><IOSPicker /></Row></Section>}<Section title="Arguments Passed on Launch"><textarea className="field" rows={5} aria-label="Launch arguments" placeholder="One argument per line" value={args} onChange={(e) => setArgs(e.target.value)} /></Section>{get().project!.usesSwiftUI && <p className="p-3 text-secondary">SwiftUI apps run in the preview engine, so the debug and argument options apply only to command line programs.</p>}</Modal>;
}

const Shortcuts = () => <Modal title="Keyboard Shortcuts" width={460} height={520}><div className="grid gap-0.5 p-3">{Object.values(commands).filter((c) => c.key).map((c) => <div key={c.title + c.key} className="flex h-6 items-center"><span className="flex-1">{c.title}</span><kbd className="text-secondary">{c.key}</kbd></div>)}</div></Modal>;

// MARK: Devices

function Devices() {
  const devices = useStore((s) => s.devices);
  const server = useStore((s) => s.server);
  const ui = useStore((s) => s.project?.usesSwiftUI);
  const [selected, setSelected] = useState<string | null>(devices[0]?.id ?? null);
  const [health, setHealth] = useState<DriverHealth[]>([]);
  const [log, setLog] = useState('');
  const [logging, setLogging] = useState(false);
  const ref = useRef<HTMLPreElement>(null);
  const d = devices.find((x) => x.id === selected) ?? devices[0];
  useEffect(() => { void api.invoke('devices:health').then(setHealth); }, [devices]);
  useEffect(() => { const off = api.on('devices:log', ({ text }) => setLog((l) => (l + text).slice(-60_000))); return () => { off(); void api.invoke('devices:stopLog'); }; }, []);
  useEffect(() => { if (ref.current) ref.current.scrollTop = ref.current.scrollHeight; }, [log]);
  const toggleLog = async () => { if (logging) { await api.invoke('devices:stopLog'); setLogging(false); } else { setLog(''); if (await attempt(api.invoke('devices:startLog', d!.id).then(() => true))) setLogging(true); } };
  const state = { ready: 'Connected', unauthorized: 'Allow USB debugging on the phone', offline: 'Offline', untrusted: 'Unlock the iPhone and tap Trust', limited: 'Detected by Windows; Apple Devices isn’t connected to it' };
  return (
    <Modal title="Devices and Simulators" width={820} height={560}>
      <div className="grid h-full grid-cols-[220px_minmax(0,1fr)]">
        <div className="scroll list border-r border-divider py-1">
          <div className="heading">Connected</div>
          {devices.map((x) => <button key={x.id} type="button" className={`row ${x.id === d?.id ? 'selected' : ''}`} style={{ paddingLeft: 10, height: 34 }} onClick={() => { setSelected(x.id); setLogging(false); void api.invoke('devices:stopLog'); }}><Icon as={Smartphone} size={18} /><span className="label">{x.name}<br /><span className="meta">{x.platform === 'ios' ? 'iOS' : 'Android'} {x.osVersion}</span></span><i className={`dot ${x.state === 'ready' ? 'ok' : 'warn'}`} /></button>)}
          {!devices.length && <p className="px-3 py-1 text-tertiary">Connect a phone with a USB cable</p>}
          <div className="heading">Preview Clients</div>
          {server?.clients.filter((c) => !c.desktop).map((c) => <div key={c.id} className="row" style={{ paddingLeft: 10 }}><i className="dot ok" /><span className="label">{c.name} <span className="meta">{c.address}</span></span></div>)}
        </div>
        <div className="flex min-h-0 flex-col">
          {d && <Section title={d.name}><Row name="Model">{d.model}</Row><Row name="System">{d.platform === 'ios' ? 'iOS' : 'Android'} {d.osVersion || '—'}</Row><Row name="Identifier">{d.id}</Row><Row name="Status">{state[d.state]} <b className="usb">{d.connection === 'usb' ? 'USB' : 'Wi-Fi'}</b></Row><Row name="Tunnel"><span className="inline-flex items-center gap-1.5"><i className={`dot ${d.tunnel === 'active' ? 'ok' : d.tunnel === 'error' ? 'bad' : ''}`} />{d.tunnelDetail ?? 'Not started'}</span></Row><div className="flex gap-2 pl-[86px]"><button type="button" className="button primary" disabled={!ui || (d.platform === 'android' && d.state !== 'ready')} onClick={() => { close(); void previewOnDevice(d.id); }}>Preview on Device</button><button type="button" className="button" onClick={() => void toggleLog()}>{logging ? 'Stop Log' : 'Open Console'}</button></div></Section>}
          <Section title="Driver Health">{health.map((h) => <div key={h.id} className="flex items-start gap-2"><i className={`dot mt-1 ${h.ok ? 'ok' : h.id === 'pymobiledevice3' ? '' : 'warn'}`} /><span className="min-w-0"><b className="font-medium">{h.label}</b><br /><span className="select-text break-words text-[11px] text-secondary">{h.detail}</span></span></div>)}</Section>
          <pre ref={ref} className="console scroll m-0" style={{ fontSize: 11 }} aria-label="Device log">{log || (logging ? 'Waiting for log messages…' : '')}</pre>
        </div>
      </div>
    </Modal>
  );
}

// MARK: Cloud builds

function CloudBuilds() {
  const [status, setStatus] = useState<CloudStatus | null>(null);
  const [runs, setRuns] = useState<CloudRun[]>([]);
  const [log, setLog] = useState<{ id: number; text: string } | null>(null);
  const [signed, setSigned] = useState(false);
  const load = async () => { const s = await attempt(api.invoke('cloud:status')); if (s) { setStatus(s); if (s.ready) setRuns((await api.invoke('cloud:runs').catch(() => [])) ?? []); } };
  useEffect(() => { void load(); const t = setInterval(() => void load(), 15_000); return () => clearInterval(t); }, []);
  const start = async () => { if (!(await confirmed({ title: `Start a ${signed ? 'signed' : 'simulator'} build?`, message: `Builds the last pushed commit in ${status!.repo} and uses GitHub Actions minutes.`, action: 'Start Build' }))) return; if (await attempt(api.invoke('cloud:start', signed).then(() => true))) { toast('Cloud build started'); set({ activity: 'Cloud build queued on GitHub Actions' }); setTimeout(() => void load(), 4000); } };
  const install = async () => { const p = await attempt(api.invoke('cloud:installWorkflow')); if (p) { toast('Workflow added. Commit and push it to enable cloud builds.'); await load(); } };
  const download = async (id: number) => { toast('Downloading build…'); const dir = await attempt(api.invoke('cloud:download', id)); if (dir) void api.invoke('app:reveal', dir); };
  return (
    <Modal title="iOS Cloud Builds" width={640} height={460} footer={<><span className="flex flex-1 items-center">{status?.ready && <Check checked={signed} onChange={setSigned}>Signed IPA (needs Apple secrets)</Check>}</span><button type="button" className="button" onClick={close}>Done</button><button type="button" className="button primary" disabled={!status?.ready} onClick={() => void start()}>Start Build</button></>}>
      {!status ? <Empty>Checking GitHub…</Empty> : (
        <>
          <Section title="GitHub Actions"><Row name="Repository">{status.repo ?? 'None'}</Row><Row name="Status"><span className="inline-flex items-center gap-1.5 select-text"><i className={`dot ${status.ready ? 'ok' : 'warn'}`} />{status.ready ? 'Ready' : status.problem}</span></Row>{!status.workflowInstalled && status.repo && <button type="button" className="button w-44" onClick={() => void install()}>Add Build Workflow</button>}</Section>
          <div className="list py-1">{runs.map((r) => <div key={r.id} className="row" style={{ paddingLeft: 10, height: 30 }}><Icon as={Cloud} size={14} className={r.conclusion === 'success' ? 'text-success' : r.conclusion === 'failure' ? 'text-error' : 'text-secondary'} /><span className="label">{r.title} <span className="meta">{r.branch} · {new Date(r.createdAt).toLocaleString()} · {r.conclusion || r.status.replace('_', ' ')}</span></span><button type="button" className="button" onClick={async () => { const text = await attempt(api.invoke('cloud:log', r.id)); if (text !== undefined) setLog({ id: r.id, text }); }}>Log</button>{r.conclusion === 'success' && <XcodeTooltip label="Download build"><button type="button" className="tool" aria-label="Download build" onClick={() => void download(r.id)}><Download size={14} /></button></XcodeTooltip>}<XcodeTooltip label="Open on GitHub"><button type="button" className="tool" aria-label="Open on GitHub" onClick={() => void api.invoke('app:openExternal', r.url)}><ExternalLink size={13} /></button></XcodeTooltip></div>)}</div>
          {log && <pre className="console m-2 rounded-md bg-editor" style={{ maxHeight: 240, overflow: 'auto', fontSize: 11 }}>{log.text.slice(-40_000)}</pre>}
        </>
      )}
    </Modal>
  );
}
