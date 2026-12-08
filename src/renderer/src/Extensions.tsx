// The Extensions window (Ctrl+Shift+X): built-in tools, installed extensions and the Open VSX marketplace.
import { useEffect, useState, type ReactNode } from 'react';
import { AlignLeft, Blocks, CircleAlert, Download, ExternalLink, Palette, Shapes, SpellCheck, WandSparkles } from 'lucide-react';
import type { ExtensionDetail, ExtensionSummary, Settings, ToolId, ToolState } from '@shared/types';
import { updateSettings } from './actions';
import { startLanguageServer } from './lsp';
import { relint } from './formatting';
import { applyExtensions } from './installed';
import { api, attempt, confirmed, get, toast, useStore } from './store';
import { redrawSymbols } from './symbolTools';
import { Check, Empty, FileIcon, FilterField, Icon, Modal, Row, Section, Segmented } from './ui';

interface BuiltIn { id: string; name: string; text: string; icon: ReactNode; settings?: (tools: ToolState[], setTools: (t: ToolState[]) => void) => ReactNode }

const tile = (as: typeof Blocks, color: string) => <span className="ext-icon" style={{ background: color }}><Icon as={as} size={18} /></span>;

const BUILT_IN: BuiltIn[] = [
  { id: 'esbenp.prettier-vscode', name: 'Prettier', text: 'Formats JSON, JavaScript, TypeScript, CSS, HTML, Markdown and YAML.', icon: tile(AlignLeft, '#1A2B34'), settings: () => <PrettierSettings /> },
  { id: 'swiftlang.swift-vscode', name: 'Swift', text: 'Completion, errors, navigation, package dependencies and tests, powered by sourcekit-lsp. Covers the older sswg.swift-lang.', icon: <FileIcon name="a.swift" size={34} />, settings: () => <SwiftInfo /> },
  { id: 'wincode.swiftformat', name: 'Swift Formatting', text: 'Formats Swift with swift-format, SwiftFormat or the built-in formatter.', icon: tile(WandSparkles, '#E0703A'), settings: (t, s) => <FormatSettings tools={t} setTools={s} /> },
  { id: 'wincode.swiftlint', name: 'SwiftLint', text: 'Shows style warnings while you type.', icon: tile(SpellCheck, '#B8862B'), settings: (t, s) => <LintSettings tools={t} setTools={s} /> },
  { id: 'wincode.swiftui-snippets', name: 'SwiftUI Snippets', text: 'Completion for views, state, previews, navigation and Liquid Glass.', icon: tile(Blocks, '#2F7BF6') },
  { id: 'wincode.sfsymbols', name: 'SF Symbols', text: 'Completes symbol names with a picture, and shows icons beside them in code.', icon: tile(Shapes, '#7A5AF8') },
  { id: 'usernamehw.errorlens', name: 'Inline Diagnostics', text: 'Shows errors and warnings at the end of the line.', icon: tile(CircleAlert, '#C93A3A'), settings: () => <InlineSettings /> },
];

function changed(id: string) {
  if (id === 'wincode.swiftlint') relint();
  if (id === 'wincode.sfsymbols') redrawSymbols();
  if (id === 'swiftlang.swift-vscode') void startLanguageServer();
  applyExtensions(get().extensions);
}
async function toggle(id: string, on: boolean) {
  const now = get().settings.disabled.filter((x) => x !== id);
  await updateSettings({ disabled: on ? now : [...now, id] });
  changed(id);
}
const Switch = ({ id, name }: { id: string; name: string }) => {
  const on = useStore((s) => !s.settings.disabled.includes(id));
  return <button type="button" role="switch" className="switch" aria-checked={on} aria-label={name} onClick={(e) => { e.stopPropagation(); void toggle(id, !on); }}><i /></button>;
};

export function ExtensionsWindow() {
  const [tab, setTab] = useState<'installed' | 'market'>('installed');
  const [selected, setSelected] = useState(BUILT_IN[0].id);
  const [filter, setFilter] = useState('');
  const [tools, setTools] = useState<ToolState[]>([]);
  const installed = useStore((s) => s.extensions);
  useEffect(() => { void api.invoke('tools:list').then(setTools); }, []);
  const match = (...t: string[]) => t.join(' ').toLowerCase().includes(filter.toLowerCase());
  const built = BUILT_IN.filter((b) => match(b.name, b.text, b.id));
  const added = installed.filter((e) => match(e.name, e.description));
  const current = BUILT_IN.find((b) => b.id === selected);
  const own = installed.find((e) => e.id === selected);
  return (
    <Modal title="Extensions" width={860} height={580}>
      <div className="grid h-full grid-cols-[300px_minmax(0,1fr)]">
        <div className="flex min-h-0 flex-col border-r border-divider">
          <div className="grid justify-items-center gap-2 p-2"><Segmented value={tab} onChange={setTab} options={[['installed', 'Installed'], ['market', 'Marketplace']]} /></div>
          {tab === 'installed' ? (
            <>
              <div className="px-2 pb-1.5"><FilterField value={filter} onChange={setFilter} placeholder="Search installed extensions" /></div>
              <div className="scroll list min-h-0 flex-1 pb-2">
                {built.length > 0 && <div className="heading">Built In</div>}
                {built.map((b) => <Item key={b.id} icon={b.icon} name={b.name} text={b.text} selected={selected === b.id} onClick={() => setSelected(b.id)} end={<Switch id={b.id} name={`${b.name} enabled`} />} />)}
                {added.length > 0 && <div className="heading">From the Marketplace</div>}
                {added.map((e) => <Item key={e.id} icon={tile(Palette, '#4B5563')} name={e.name} text={e.description} selected={selected === e.id} onClick={() => setSelected(e.id)} end={<Switch id={e.id} name={`${e.name} enabled`} />} />)}
                {!built.length && !added.length && <Empty title="No Matches" />}
              </div>
            </>
          ) : <Market onSelect={setSelected} selected={selected} />}
        </div>
        <div className="scroll min-h-0">
          {tab === 'market' ? <MarketDetail key={selected} id={selected} /> : current ? (
            <><Head icon={current.icon} name={current.name} meta={`Built in, replaces ${current.id}`.replace(/, replaces wincode.*/, '')} text={current.text} />{current.settings?.(tools, setTools) ?? <p className="p-3 text-tertiary">This extension has no settings.</p>}</>
          ) : own ? (
            <><Head icon={tile(Palette, '#4B5563')} name={own.name} meta={`${own.id} ${own.version}`} text={own.description} /><Uses id={own.id} /></>
          ) : <Empty title="No Selection" />}
        </div>
      </div>
    </Modal>
  );
}

const Item = ({ icon, name, text, selected, onClick, end }: { icon: ReactNode; name: string; text: string; selected: boolean; onClick: () => void; end?: ReactNode }) => (
  <div role="button" tabIndex={0} aria-label={name} className={`row ext-item ${selected ? 'selected' : ''}`} onClick={onClick} onKeyDown={(e) => e.key === 'Enter' && e.target === e.currentTarget && onClick()}>{icon}<span className="label"><b>{name}</b><br /><span className="meta">{text}</span></span>{end}</div>
);
const Head = ({ icon, name, meta, text, children }: { icon: ReactNode; name: string; meta: string; text: string; children?: ReactNode }) => (
  <header className="ext-head">{icon}<div className="min-w-0 flex-1"><h2>{name}</h2><p className="text-[11px] text-tertiary">{meta}</p><p className="mt-1.5 text-secondary">{text}</p>{children}</div></header>
);

// MARK: Settings of built-in extensions

const set = (patch: Partial<Settings>) => void updateSettings(patch);
const SaveToggle = () => { const on = useStore((s) => s.settings.formatOnSave); return <Check checked={on} onChange={(formatOnSave) => set({ formatOnSave })}>Format files when saving</Check>; };

function PrettierSettings() {
  const p = useStore((s) => s.settings.prettier);
  const put = (patch: Partial<typeof p>) => set({ prettier: { ...p, ...patch } });
  return (
    <div className="wide-rows">
      <Section title="Formatting"><SaveToggle />
        <Row name="Tab Width"><select className="field w-28" aria-label="Prettier tab width" value={p.tabWidth} onChange={(e) => put({ tabWidth: Number(e.target.value) })}>{[2, 3, 4, 8].map((n) => <option key={n} value={n}>{n} spaces</option>)}</select></Row>
        <Row name="Line Width"><select className="field w-28" aria-label="Prettier line width" value={p.printWidth} onChange={(e) => put({ printWidth: Number(e.target.value) })}>{[80, 100, 120, 160].map((n) => <option key={n} value={n}>{n}</option>)}</select></Row>
        <Row name="Trailing Commas"><select className="field w-28" aria-label="Prettier trailing commas" value={p.trailingComma} onChange={(e) => put({ trailingComma: e.target.value as 'all' })}><option value="all">Everywhere</option><option value="es5">ES5</option><option value="none">Never</option></select></Row>
        <Check checked={p.semi} onChange={(semi) => put({ semi })}>Semicolons</Check><Check checked={p.singleQuote} onChange={(singleQuote) => put({ singleQuote })}>Single quotes</Check>
      </Section>
      <p className="p-3 leading-relaxed text-tertiary">A .prettierrc file (JSON or YAML) or the “prettier” entry in package.json overrides these settings, and .prettierignore is respected. JavaScript configuration files are not used, because loading one would run the project’s code.</p>
    </div>
  );
}

function ToolRow({ id, name, tools, setTools }: { id: ToolId; name: string; tools: ToolState[]; setTools: (t: ToolState[]) => void }) {
  const [busy, setBusy] = useState(false);
  const t = tools.find((x) => x.id === id);
  const act = async (call: 'tools:install' | 'tools:remove') => { setBusy(true); const r = await attempt(api.invoke(call, id)); setBusy(false); if (r) { setTools(r); toast(call === 'tools:install' ? `${name} installed` : `${name} removed`); relint(); } };
  return <Row name={name}><span className="flex items-center gap-2"><i className={`dot ${t?.path ? 'ok' : ''}`} /><span className="flex-1">{busy ? 'Working…' : t?.path ? `Installed (${t.version})` : 'Not installed'}</span><button type="button" className="button" disabled={busy || !t} onClick={() => void act(t?.path ? 'tools:remove' : 'tools:install')}>{t?.path ? 'Remove' : `Install ${t?.version ?? ''}`}</button></span></Row>;
}

function FormatSettings(p: { tools: ToolState[]; setTools: (t: ToolState[]) => void }) {
  const f = useStore((s) => s.settings.swiftFormatter);
  return (
    <div className="wide-rows">
      <Section title="Formatting"><SaveToggle /><Row name="Formatter"><select className="field w-52" aria-label="Swift formatter" value={f} onChange={(e) => set({ swiftFormatter: e.target.value as typeof f })}><option value="swift-format">swift-format (Apple)</option><option value="swiftformat">SwiftFormat</option><option value="basic">Built-in, spacing only</option></select></Row></Section>
      <Section title="Tools"><ToolRow id="swiftformat" name="SwiftFormat" {...p} /></Section>
      <p className="p-3 leading-relaxed text-tertiary">swift-format comes with the Swift toolchain. If the chosen formatter is missing, the built-in one fixes indentation and spacing and changes nothing else. Configuration files in the project (.swift-format, .swiftformat) are used.</p>
    </div>
  );
}
const LintSettings = (p: { tools: ToolState[]; setTools: (t: ToolState[]) => void }) => (
  <div className="wide-rows"><Section title="Tools"><ToolRow id="swiftlint" name="SwiftLint" {...p} /></Section><p className="p-3 leading-relaxed text-tertiary">SwiftLint reads .swiftlint.yml from the project folder. Until it is installed, WinCode checks a dozen common rules itself. Downloads come from the official GitHub releases and are checked against a known checksum.</p></div>
);
function InlineSettings() {
  const v = useStore((s) => s.settings.inlineIssues);
  return <Section title="Show Messages"><Segmented value={v} onChange={(inlineIssues) => set({ inlineIssues })} options={[['all', 'All Lines'], ['line', 'Current Line'], ['errors', 'Errors Only']]} /></Section>;
}
function SwiftInfo() {
  const ready = useStore((s) => s.lspReady);
  const [version, setVersion] = useState('');
  useEffect(() => { void api.invoke('toolchain:info').then((t) => setVersion(t.version)); }, []);
  return <Section title="Language Server"><Row name="Swift">{version || 'Not found'}</Row><Row name="Status"><span className="inline-flex items-center gap-1.5"><i className={`dot ${ready ? 'ok' : ''}`} />{ready ? 'Running' : 'Starts when a trusted project is open'}</span></Row></Section>;
}

// MARK: Marketplace

function Market({ selected, onSelect }: { selected: string; onSelect: (id: string) => void }) {
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('Themes');
  const [list, setList] = useState<ExtensionSummary[] | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let live = true;
    setList(null);
    setError('');
    const t = setTimeout(() => api.invoke('extensions:search', query, category).then((r) => { if (live) setList(r); }, (e: Error) => { if (live) setError(e.message); }), query ? 350 : 0);
    return () => { live = false; clearTimeout(t); };
  }, [query, category]);
  return (
    <>
      <div className="grid gap-1.5 px-2 pb-1.5"><FilterField value={query} onChange={setQuery} placeholder="Search Open VSX" /><select className="field" aria-label="Category" value={category} onChange={(e) => setCategory(e.target.value)}><option>Themes</option><option>Snippets</option><option>Programming Languages</option><option value="">All categories</option></select></div>
      <div className="scroll list min-h-0 flex-1 pb-2" aria-label="Marketplace results">{error ? <Empty title="Not Available">{error}</Empty> : !list ? <Empty>Searching…</Empty> : list.length ? list.map((e) => <Item key={e.id} icon={tile(Blocks, '#4B5563')} name={e.name} text={`${e.publisher}, ${e.downloads.toLocaleString()} downloads`} selected={selected === e.id} onClick={() => onSelect(e.id)} />) : <Empty title="No Matches" />}</div>
    </>
  );
}

function Uses({ id }: { id: string }) {
  const own = useStore((s) => s.extensions.find((e) => e.id === id));
  const theme = useStore((s) => s.settings.theme);
  if (!own) return null;
  const remove = async () => {
    if (!(await confirmed({ title: `Remove ${own.name}?`, action: 'Remove', danger: true }))) return;
    if (own.themes.some((t) => `x-${t.id.replace(/[^a-z0-9-]/gi, '-')}` === theme)) await updateSettings({ theme: 'default' });
    const list = await attempt(api.invoke('extensions:remove', id));
    if (list) applyExtensions(list);
  };
  return (
    <>
      {own.themes.length > 0 && <Section title="Themes">{own.themes.map((t) => { const name = `x-${t.id.replace(/[^a-z0-9-]/gi, '-')}`; return <div key={t.id} className="flex items-center gap-2"><span className="theme-chip" style={{ background: t.colors['editor.background'] ?? (t.dark ? '#1f1f24' : '#fff'), color: t.colors['editor.foreground'] ?? (t.dark ? '#ddd' : '#222') }}>Aa</span><span className="flex-1">{t.label}</span><button type="button" className="button" disabled={theme === name} onClick={() => void updateSettings({ theme: name, appearance: t.dark ? 'dark' : 'light' })}>{theme === name ? 'In Use' : 'Use Theme'}</button></div>; })}</Section>}
      {own.snippets.length > 0 && <Section title="Snippets">{[...new Set(own.snippets.map((s) => s.language))].map((l) => <span key={l}>{l}: {own.snippets.filter((s) => s.language === l).reduce((n, s) => n + Object.keys(s.items).length, 0)}</span>)}</Section>}
      {own.grammars.length > 0 && <Section title="Languages"><span>{own.grammars.map((g) => g.language).join(', ')}</span></Section>}
      <div className="p-3"><button type="button" className="button danger" onClick={() => void remove()}>Remove Extension</button></div>
    </>
  );
}

function MarketDetail({ id }: { id: string }) {
  const own = useStore((s) => s.extensions.some((e) => e.id === id));
  const built = BUILT_IN.find((b) => b.id === id);
  const [d, setDetail] = useState<ExtensionDetail | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!id.includes('.') || id.startsWith('wincode.')) return;
    let live = true;
    api.invoke('extensions:detail', id).then((r) => { if (live) setDetail(r); }, (e: Error) => { if (live) setError(e.message); });
    return () => { live = false; };
  }, [id]);
  if (id.startsWith('wincode.')) return <Empty title="No Selection">Choose an extension to see what it adds.</Empty>;
  if (error) return <Empty title="Not Available">{error}</Empty>;
  if (!d) return <Empty>Loading…</Empty>;
  const install = async () => { setBusy(true); const list = await attempt(api.invoke('extensions:install', id)); setBusy(false); if (list) { applyExtensions(list); toast(`${d.name} installed`); } };
  return (
    <>
      <Head icon={d.icon ? <img src={d.icon} alt="" width={42} height={42} className="self-start rounded-lg object-contain" style={{ height: 42 }} /> : tile(Blocks, '#4B5563')} name={d.name} meta={`${d.id} ${d.version}${d.license ? `, ${d.license}` : ''}`} text={d.description}>
        <div className="mt-3 flex gap-2">
          {built ? <span className="text-success">Built into WinCode</span> : own ? <span className="text-success">Installed</span> : d.provides.length > 0 && <button type="button" className="button primary" disabled={busy} onClick={() => void install()}><Download size={12} />{busy ? 'Installing…' : 'Install'}</button>}
          <button type="button" className="button" onClick={() => void api.invoke('app:openExternal', d.homepage)}><ExternalLink size={12} />Open Website</button>
        </div>
      </Head>
      {!built && <Section title="What WinCode Uses">{d.provides.length ? <span>{d.provides.join(', ')}</span> : <span className="text-warning">Not supported. This extension is made of code for VS Code, which WinCode doesn’t run.</span>}{d.provides.length > 0 && d.hasCode && <span className="text-tertiary">Its other features need VS Code and are left out.</span>}</Section>}
      {own && <Uses id={id} />}
    </>
  );
}
