// The welcome window and the New Project assistant.
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AppWindow, ChevronRight, FolderOpen, FolderSearch, Package, Plus, RefreshCw, Smartphone, Sparkles, SquareTerminal, Squircle, Trash2, X } from 'lucide-react';
import type { ProjectKind, RecentProject, ScaffoldOptions, ScaffoldTemplate, TemplateId, ToolchainInfo } from '@shared/types';
import { openProject } from './actions';
import { commands } from './commands';
import { DartIcon, ExpoIcon, FlutterIcon, ReactIcon } from './fileIcons';
import { XcodeTooltip } from './Tooltip';
import { api, attempt, get, set } from './store';
import { ago, Check, contextMenu, Empty, FileIcon, FilterField, Icon, Logo, Modal, ProjectIcon, Row, Segmented } from './ui';

const close = () => set({ dialog: null });

/** Opens a recent project, then the Icon Composer with its icon. */
async function designIcon(path: string) {
  await openProject(path);
  if (get().project) set({ composerOpen: true });
}

/** A Liquid Glass app icon, drawn small, for the Icon Composer's tile. */
function GlassIcon({ size = 44 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true" className="glass-icon">
      <defs>
        <linearGradient id="gi-bg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#5e9bff" /><stop offset="1" stopColor="#7b4dff" /></linearGradient>
        <linearGradient id="gi-glass" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#fff" stopOpacity="0.85" /><stop offset="1" stopColor="#fff" stopOpacity="0.35" /></linearGradient>
        <linearGradient id="gi-rim" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#fff" stopOpacity="0.9" /><stop offset="0.5" stopColor="#fff" stopOpacity="0" /><stop offset="1" stopColor="#fff" stopOpacity="0.45" /></linearGradient>
      </defs>
      <path d="M32 1.5c15.7 0 22.6 0 26.5 3.9S62.5 16.3 62.5 32s0 22.6-3.9 26.5S47.7 62.5 32 62.5s-22.6 0-26.5-3.9S1.5 47.7 1.5 32s0-22.6 3.9-26.5S16.3 1.5 32 1.5Z" fill="url(#gi-bg)" />
      <circle cx="27" cy="28" r="13" fill="url(#gi-glass)" />
      <rect x="29" y="30" width="20" height="20" rx="6" fill="#fff" fillOpacity="0.28" stroke="url(#gi-rim)" strokeWidth="1.2" />
      <path d="M32 1.5c15.7 0 22.6 0 26.5 3.9S62.5 16.3 62.5 32s0 22.6-3.9 26.5S47.7 62.5 32 62.5s-22.6 0-26.5-3.9S1.5 47.7 1.5 32s0-22.6 3.9-26.5S16.3 1.5 32 1.5Z" fill="none" stroke="url(#gi-rim)" strokeWidth="1.2" />
    </svg>
  );
}

const FRAMEWORK: Record<ProjectKind, [label: string, className: string]> = {
  flutter: ['Flutter', 'flutter'], 'react-native': ['React Native', 'react'], expo: ['Expo', 'expo'], xcodeproj: ['Swift', 'swift'], package: ['Swift Package', 'swift'], folder: ['Folder', 'folder'],
};
const projectIcon = (kind: ProjectKind | undefined, size: number) => {
  switch (kind) {
    case 'flutter': return <FlutterIcon size={size} />;
    case 'react-native': return <ReactIcon size={size} />;
    case 'expo': return <ExpoIcon size={size} />;
    case 'package': return <FileIcon name="Package.swift" size={size} />;
    case 'folder': return <FileIcon name="" dir size={size} />;
    default: return <ProjectIcon size={size} />;
  }
};
/** Paths in the user's folder are shown from ~, as Xcode does. */
const home = (path: string) => path.replace(/^[A-Z]:\\Users\\[^\\]+/i, '~');
const folderOf = (path: string) => path.replace(/\\[^\\]+\.xcodeproj$/i, '');

export function Welcome() {
  const [recent, setRecent] = useState<RecentProject[] | null>(null);
  const [tools, setTools] = useState<ToolchainInfo | null>(null);
  const [filter, setFilter] = useState('');
  const load = () => void api.invoke('project:recent').then(setRecent);
  useEffect(() => { load(); void api.invoke('toolchain:info').then(setTools); }, []);
  const shown = useMemo(() => {
    const q = filter.trim().toLowerCase();
    return (recent ?? []).filter((r) => !q || r.name.toLowerCase().includes(q) || r.path.toLowerCase().includes(q) || FRAMEWORK[r.kind ?? 'folder'][0].toLowerCase().includes(q));
  }, [recent, filter]);
  const forget = async (r: RecentProject) => { await attempt(api.invoke('project:forget', r.path)); load(); };
  const actions = (r: RecentProject) => [
    { label: 'Open', run: () => void openProject(r.path) },
    { label: 'Open in New Window', icon: <Icon as={AppWindow} size={13} />, run: () => void attempt(api.invoke('window:new', r.path)) },
    { label: 'Design App Icon…', icon: <Icon as={Squircle} size={13} />, run: () => void designIcon(r.path) },
    { label: 'Show in File Explorer', icon: <Icon as={FolderSearch} size={13} />, run: () => void attempt(api.invoke('project:revealRecent', r.path)) },
    { label: 'Remove from Recent Projects', icon: <Icon as={Trash2} size={13} />, run: () => void forget(r) },
  ];
  const action = (icon: typeof Plus, title: string, key: string | undefined, run: () => void) => <button type="button" onClick={run}><Icon as={icon} size={17} /><span>{title}</span><kbd>{key}</kbd></button>;
  const quick = (label: string, icon: typeof Plus, run: () => void) => (
    <XcodeTooltip label={label}><button type="button" className="tool" aria-label={label} onClick={(e) => { e.stopPropagation(); run(); }}><Icon as={icon} size={13} /></button></XcodeTooltip>
  );
  return (
    <main className="welcome">
      <div className="welcome-card">
        <section>
          <Logo size={84} />
          <h1>WinCode</h1>
          <p>{tools ? (tools.found ? `Swift ${tools.version} · Flutter · React Native` : 'Flutter · React Native · Swift') : ' '}</p>
          <nav>
            {action(Plus, 'Create New Project…', commands.newProject.key, commands.newProject.run)}
            {action(FolderOpen, 'Open Existing Project…', commands.openProject.key, commands.openProject.run)}
            {action(AppWindow, 'New Window', commands.newWindow.key, commands.newWindow.run)}
            {action(Smartphone, 'Devices and Simulators', commands.devices.key, commands.devices.run)}
          </nav>
          <button type="button" className="feature" onClick={commands.iconComposer.run} aria-describedby="feature-icon-composer">
            <GlassIcon />
            <span>
              <b>Icon Composer</b>
              <span id="feature-icon-composer">Liquid Glass app icons for iOS, Android and Expo</span>
            </span>
            <kbd>{commands.iconComposer.key}</kbd>
            <Icon as={ChevronRight} size={14} />
          </button>
          {tools && !tools.found && <p className="text-warning">Swift projects need the Swift toolchain: “winget install Swift.Toolchain”. Flutter and React Native projects don’t.</p>}
        </section>
        <div className="recent">
          <header>
            <b>Recent Projects</b>
            {(recent?.length ?? 0) > 4 && <FilterField value={filter} onChange={setFilter} placeholder="Search recent projects" />}
          </header>
          <div className="scroll list" aria-label="Recent projects">
            {recent === null ? null : shown.length ? shown.map((r) => {
              const [label, tone] = FRAMEWORK[r.kind ?? 'folder'];
              return (
                <div key={r.path} className="recent-row" onContextMenu={(e) => contextMenu(e, actions(r))}>
                  <XcodeTooltip label={r.path}>
                    <button type="button" className="row" onClick={() => void openProject(r.path)}>
                      {projectIcon(r.kind, 28)}
                      <span className="label">
                        <span className="title"><b>{r.name}</b><span className={`framework ${tone}`}>{label}</span></span>
                        <span className="meta">{home(folderOf(r.path))}</span>
                      </span>
                      <span className="when">{ago(r.openedAt)}</span>
                    </button>
                  </XcodeTooltip>
                  <span className="quick">
                    {quick('Design App Icon', Squircle, () => void designIcon(r.path))}
                    {quick('Open in New Window', AppWindow, () => void attempt(api.invoke('window:new', r.path)))}
                    {quick('Show in File Explorer', FolderSearch, () => void attempt(api.invoke('project:revealRecent', r.path)))}
                    {quick('Remove from Recent Projects', X, () => void forget(r))}
                  </span>
                </div>
              );
            }) : recent.length ? <Empty title="No Matches">No recent project matches “{filter}”.</Empty> : <Empty title="No Recent Projects">Projects you open appear here.</Empty>}
          </div>
        </div>
      </div>
    </main>
  );
}

// MARK: New Project

type Platform = 'swift' | 'flutter' | 'react-native';
interface Template { id: TemplateId | ScaffoldTemplate; icon: ReactNode; title: string; text: string }
const TEMPLATES: Record<Platform, Template[]> = {
  swift: [
    { id: 'ios-app', icon: <Icon as={Smartphone} size={30} className="text-accent" />, title: 'iOS App', text: 'SwiftUI app with live previews' },
    { id: 'showcase', icon: <Icon as={Sparkles} size={30} className="text-accent" />, title: 'Showcase App', text: 'A finished app to explore' },
    { id: 'package', icon: <Icon as={Package} size={30} className="text-accent" />, title: 'Swift Package', text: 'Library with tests' },
    { id: 'cli', icon: <Icon as={SquareTerminal} size={30} className="text-accent" />, title: 'Command Line Tool', text: 'Runs on this PC' },
  ],
  flutter: [
    { id: 'flutter-empty', icon: <DartIcon size={30} />, title: 'Empty', text: 'One screen saying Hello World' },
    { id: 'flutter-counter', icon: <FlutterIcon size={30} />, title: 'Counter', text: 'Flutter’s starter app, with a test' },
    { id: 'flutter-tabs', icon: <FlutterIcon size={30} />, title: 'Tabbed', text: 'Three tabs with a navigation bar' },
  ],
  'react-native': [
    { id: 'expo-blank', icon: <ExpoIcon size={30} />, title: 'Expo', text: 'Blank app on Expo' },
    { id: 'expo-tabs', icon: <ExpoIcon size={30} />, title: 'Expo Tabs', text: 'Expo Router with tabs' },
    { id: 'react-native', icon: <ReactIcon size={30} />, title: 'Bare React Native', text: 'Native iOS and Android folders' },
  ],
};
const PLATFORMS: [Platform, ReactNode, string][] = [['flutter', <span key="f" className="flex items-center gap-1.5"><FlutterIcon size={13} />Flutter</span>, 'Flutter'], ['react-native', <span key="r" className="flex items-center gap-1.5"><ReactIcon size={13} />React Native</span>, 'React Native'], ['swift', <span key="s" className="flex items-center gap-1.5"><FileIcon name="a.swift" size={13} />Swift</span>, 'Swift']];

/** The names each tool gives a product name, as the main process derives them. */
function identifiers(name: string) {
  const w = name.normalize('NFKD').replace(/[^\w\s-]/g, '').split(/[\s_-]+|(?<=[a-z0-9])(?=[A-Z])/).filter(Boolean);
  const pascal = w.map((x) => x[0].toUpperCase() + x.slice(1)).join('').replace(/^\d+/, '');
  return { snake: w.join('_').toLowerCase().replace(/^\d+_?/, ''), pascal, kebab: w.join('-').toLowerCase(), lower: pascal.toLowerCase() };
}

export function NewProject() {
  const [platform, setPlatform] = useState<Platform>((localStorage.getItem('newProjectPlatform') as Platform | null) ?? 'flutter');
  const [template, setTemplate] = useState<Template['id']>(TEMPLATES[platform][platform === 'swift' ? 0 : 1]?.id ?? TEMPLATES[platform][0].id);
  const [name, setName] = useState('');
  const [prefix, setPrefix] = useState(localStorage.getItem('prefix') ?? 'com.example');
  const [parent, setParent] = useState(localStorage.getItem('parent') ?? '');
  const [targets, setTargets] = useState({ ios: true, android: true });
  const [language, setLanguage] = useState<'typescript' | 'javascript'>('typescript');
  const [output, setOutput] = useState<string[] | null>(null);
  const [error, setError] = useState('');
  const log = useRef<HTMLPreElement>(null);
  const busy = output !== null && !error;
  const pick = (p: Platform) => { setPlatform(p); setTemplate(TEMPLATES[p][p === 'swift' ? 0 : 1]?.id ?? TEMPLATES[p][0].id); localStorage.setItem('newProjectPlatform', p); };
  useEffect(() => api.on('scaffold:output', ({ line }) => setOutput((o) => [...(o ?? []), line].slice(-400))), []);
  useEffect(() => { log.current?.scrollTo(0, log.current.scrollHeight); }, [output]);

  const id = identifiers(name);
  const scaffold = platform !== 'swift';
  const flutter = platform === 'flutter';
  const expo = template.startsWith('expo-');
  const folder = flutter ? id.snake : expo ? id.kebab : platform === 'swift' ? name : id.pascal;
  const bundle = `${prefix}.${flutter ? id.snake || 'my_app' : platform === 'swift' ? name || 'MyApp' : id.lower || 'myapp'}`;
  const platforms = (['ios', 'android'] as const).filter((p) => targets[p]);
  const ready = Boolean(name.trim() && parent && folder && (!scaffold || platforms.length));
  const sep = parent.endsWith('\\') ? '' : '\\';

  const create = async () => {
    if (!ready || busy) return;
    localStorage.setItem('prefix', prefix);
    localStorage.setItem('parent', parent);
    setError('');
    let path: string | null | undefined;
    if (scaffold) {
      setOutput([]);
      const o: ScaffoldOptions = { template: template as ScaffoldTemplate, name: name.trim(), organization: prefix, parent, platforms, language: flutter ? undefined : language };
      try { path = await api.invoke('project:scaffold', o); } catch (e) { setError((e as Error).message); return; }
    } else path = await attempt(api.invoke('project:create', template as TemplateId, name, parent, prefix));
    if (!path) return;
    close();
    await openProject(path);
  };
  // Stop while creating; after a failure, go back to the form to change the name or place.
  const cancel = () => { if (busy) void api.invoke('project:cancelScaffold'); else if (error) { setError(''); setOutput(null); } else close(); };
  const footer = (
    <>
      {busy && <span className="mr-auto flex items-center gap-2 text-secondary"><RefreshCw size={12} className="animate-spin" />Creating {folder}…</span>}
      <button type="button" className="button" onClick={cancel}>{busy ? 'Stop' : error ? 'Back' : 'Cancel'}</button>
      <button type="button" className="button primary" disabled={!ready || busy} onClick={() => void create()}>{error ? 'Try Again' : 'Create'}</button>
    </>
  );
  return (
    <Modal title="New Project" width={720} onClose={cancel} footer={footer}>
      <div className="flex items-center justify-between px-4 pt-4">
        <Segmented value={platform} options={PLATFORMS} onChange={(p) => !busy && pick(p)} />
      </div>
      <div className="grid gap-3 p-4" style={{ gridTemplateColumns: `repeat(${TEMPLATES[platform].length}, minmax(0, 1fr))` }} role="radiogroup" aria-label="Template">
        {TEMPLATES[platform].map((t) => (
          <button key={t.id} type="button" role="radio" aria-checked={template === t.id} aria-pressed={template === t.id} disabled={busy} className="template" onClick={() => setTemplate(t.id)}>
            {t.icon}<b>{t.title}</b><span>{t.text}</span>
          </button>
        ))}
      </div>
      {output !== null ? (
        <div className="px-4 pb-4">
          {error && <p className="mb-2 whitespace-pre-wrap text-error" role="alert">{error}</p>}
          <pre ref={log} className="scaffold-log" aria-label="Progress">{output.join('\n') || 'Starting…'}</pre>
        </div>
      ) : (
        <form className="wide-rows grid gap-2 px-4 pb-4" onSubmit={(e) => { e.preventDefault(); void create(); }}>
          <Row name="Product Name"><input autoFocus className="field w-full" aria-label="Product name" value={name} placeholder={flutter ? 'My App' : 'MyApp'} onChange={(e) => setName(e.target.value)} /></Row>
          {template !== 'package' && template !== 'cli' && <>
            <Row name="Organization"><input className="field w-full" aria-label="Organization identifier" value={prefix} onChange={(e) => setPrefix(e.target.value)} /></Row>
            <Row name="Bundle ID"><span className="text-secondary">{bundle}</span></Row>
          </>}
          {scaffold && <Row name="Platforms"><span className="flex gap-4"><Check checked={targets.ios} onChange={(v) => setTargets({ ...targets, ios: v })}>iOS</Check><Check checked={targets.android} onChange={(v) => setTargets({ ...targets, android: v })}>Android</Check><span className="text-tertiary">Web is added for the canvas preview.</span></span></Row>}
          {platform === 'react-native' && <Row name="Language"><Segmented value={template === 'expo-tabs' ? 'typescript' : language} options={[['typescript', 'TypeScript'], ['javascript', 'JavaScript']]} onChange={(v) => { if (template !== 'expo-tabs') setLanguage(v); }} /></Row>}
          <Row name="Location"><span className="flex gap-2"><input className="field flex-1" aria-label="Location" value={parent} placeholder="Choose a folder" onChange={(e) => setParent(e.target.value)} /><button type="button" className="button" onClick={() => void api.invoke('project:pickFolder').then((p) => p && setParent(p))}>Choose…</button></span></Row>
          {parent && folder && <Row name=""><span className="text-tertiary">Creates {parent}{sep}{folder}</span></Row>}
          {platform === 'react-native' && template === 'expo-tabs' && <Row name=""><span className="text-tertiary">The tabs template is TypeScript.</span></Row>}
          <button type="submit" hidden />
        </form>
      )}
    </Modal>
  );
}
