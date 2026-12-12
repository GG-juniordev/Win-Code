import { useEffect, useState } from 'react';
import { XcodeTooltip } from './Tooltip';
import { Clock, FileText, HelpCircle, SlidersHorizontal, Trash2 } from 'lucide-react';
import type { GitCommit } from '@shared/types';
import { findChain, formatGlass, materialOf, parseGlass, setMaterial, setModifier, setText, type Chain, type Edit, type GlassArgs } from './attributes';
import { docFor } from './editor';
import { hoverAt } from './lsp';
import { openTab } from './navigate';
import { astOf } from './preview';
import { activeTab, api, baseName, isFile, set, useStore, type InspectorTab } from './store';
import { ago, Check, Commit, Empty, FileIcon, Icon, MenuButton, NumberField, Path, Row, Section } from './ui';

const TABS: [InspectorTab, typeof Clock, string][] = [['file', FileText, 'File'], ['history', Clock, 'History'], ['help', HelpCircle, 'Quick Help'], ['attributes', SlidersHorizontal, 'Attributes']];


const FILE_TYPES: Record<string, string> = { swift: 'Swift Source', dart: 'Dart Source', typescript: 'TypeScript Source', javascript: 'JavaScript Source', json: 'JSON', yaml: 'YAML', markdown: 'Markdown Text', xml: 'XML', plaintext: 'Plain Text', html: 'HTML', css: 'CSS', kotlin: 'Kotlin Source', java: 'Java Source' };
export function Inspectors() {
  const tab = useStore((s) => s.inspector);
  const file = useStore(activeTab);
  const View = { file: FileInspector, history: HistoryInspector, help: HelpInspector, attributes: AttributesInspector }[tab];
  return (
    <>
      <div className="tabstrip" style={{ justifyContent: 'center', gap: 10 }} role="tablist" aria-label="Inspectors">
        {TABS.map(([id, I, title]) => <XcodeTooltip key={id} label={title}><button type="button" role="tab" aria-selected={id === tab} aria-label={`${title} inspector`} onClick={() => set({ inspector: id })}><Icon as={I} size={14} /></button></XcodeTooltip>)}
      </div>
      <div className="fill scroll">{isFile(file) || tab === 'attributes' ? <View file={file ?? ''} /> : <Empty title="No Selection" />}</div>
    </>
  );
}

function FileInspector({ file }: { file: string }) {
  const project = useStore((s) => s.project)!;
  const [stat, setStat] = useState<{ size: number; mtime: number; ctime: number } | null>(null);
  const dirty = useStore((s) => s.dirty[file]);
  useEffect(() => { setStat(null); void api.invoke('fs:stat', file).then(setStat, () => {}); }, [file, dirty]);
  const targets = project.targets.filter((t) => t.sources.some((s) => file === s || file.startsWith(`${s}\\`)));
  const doc = docFor(file)?.model;
  return (
    <>
      <Section title="Identity and Type">
        <Row name="Name"><span className="flex items-center gap-1.5"><FileIcon name={baseName(file)} />{baseName(file)}</span></Row>
        <Row name="Type">{doc ? (FILE_TYPES[doc.getLanguageId()] ?? doc.getLanguageId()) : 'File'}</Row>
        <Row name="Location"><Path path={file.slice(project.root.length + 1)} /></Row>
        <Row name="Full Path"><Path path={file} /><br /><button type="button" className="text-accent" onClick={() => void api.invoke('app:reveal', file)}>Show in Explorer</button></Row>
      </Section>
      <Section title="Target Membership">{project.targets.length ? project.targets.map((t) => <label key={t.name} className="flex items-center gap-1.5 pl-2"><input type="checkbox" className="checkbox" readOnly checked={targets.includes(t)} tabIndex={-1} style={{ pointerEvents: 'none' }} />{t.name}</label>) : <span className="pl-2 text-tertiary">No targets</span>}</Section>
      <Section title="Text Settings"><Row name="Encoding">UTF-8</Row><Row name="Line Endings">{doc ? (doc.getEOL() === '\n' ? 'macOS / Unix (LF)' : 'Windows (CRLF)') : '—'}</Row><Row name="Lines">{doc?.getLineCount() ?? '—'}</Row></Section>
      {stat && <Section title="Details"><Row name="Size">{stat.size.toLocaleString()} bytes</Row><Row name="Modified">{new Date(stat.mtime).toLocaleString()}</Row><Row name="Created">{new Date(stat.ctime).toLocaleString()}</Row></Section>}
    </>
  );
}

function HistoryInspector({ file }: { file: string }) {
  const git = useStore((s) => s.git);
  const [log, setLog] = useState<GitCommit[] | null>(null);
  useEffect(() => { setLog(null); if (git?.isRepo) void api.invoke('git:log', file).then(setLog, () => setLog([])); }, [file, git]);
  if (!git?.isRepo) return <Empty title="No Repository" />;
  if (log && !log.length) return <Empty title="No History">This file hasn’t been committed yet.</Empty>;
  return <div className="list py-1">{log?.map((c) => <button key={c.hash} type="button" className="row wrap" style={{ paddingLeft: 8 }} onClick={() => openTab(`commit:${c.hash}`)}><span className="label"><b>{c.author}</b> <span className="meta">{ago(c.date)}</span><br />{c.subject}</span></button>)}</div>;
}

function HelpInspector({ file }: { file: string }) {
  const cursor = useStore((s) => s.cursor);
  const [text, setText] = useState('');
  useEffect(() => {
    if (cursor?.file !== file) return;
    let live = true;
    const t = setTimeout(() => void hoverAt(file, cursor.line, cursor.column).then((h) => { if (live) setText(h); }), 250);
    return () => { live = false; clearTimeout(t); };
  }, [file, cursor]);
  if (!text) return <Empty title="No Quick Help">Click a symbol in the editor to read about it.</Empty>;
  // Declarations arrive as fenced code followed by prose.
  return <div className="grid gap-2 p-3 select-text">{text.split(/```(?:swift)?\n?/).map((p, i) => p.trim() && (i % 2 ? <div key={i}><b className="text-[11px] text-secondary">Declaration</b><pre className="mt-1 whitespace-pre-wrap rounded-md bg-control p-2 font-mono text-[11px]">{p.trim()}</pre></div> : <p key={i} className="whitespace-pre-wrap leading-normal">{p.replace(/[*#`_]/g, '').replace(/^-{3,}$/gm, '').trim()}</p>))}</div>;
}

// MARK: Attributes

const FONTS = ['largeTitle', 'title', 'title2', 'title3', 'headline', 'subheadline', 'body', 'callout', 'footnote', 'caption', 'caption2'];
const WEIGHTS = ['ultraLight', 'thin', 'light', 'regular', 'medium', 'semibold', 'bold', 'heavy', 'black'];
const COLORS = ['primary', 'secondary', 'red', 'orange', 'yellow', 'green', 'mint', 'teal', 'cyan', 'blue', 'indigo', 'purple', 'pink', 'brown', 'gray', 'black', 'white'];
const EXTRA: [string, string, string][] = [
  ['Padding', 'padding', ''], ['Background', 'background', '.blue'], ['Corner Radius', 'clipShape', 'RoundedRectangle(cornerRadius: 12)'], ['Opacity', 'opacity', '0.5'], ['Shadow', 'shadow', 'radius: 4'], ['Border', 'border', '.gray'], ['Frame', 'frame', 'width: 100, height: 100'],
  ['Fill Width', 'frame', 'maxWidth: .infinity'], ['Rotation', 'rotationEffect', '.degrees(45)'], ['Scale', 'scaleEffect', '1.2'], ['Offset', 'offset', 'x: 0, y: 8'], ['Line Limit', 'lineLimit', '1'], ['Tint', 'tint', '.orange'], ['Disabled', 'disabled', 'true'], ['Accessibility Label', 'accessibilityLabel', '"Label"'],
];

const BUTTON_STYLES = ['plain', 'bordered', 'borderedProminent', 'borderless', 'glass', 'glassProminent'];
const MATERIALS = ['ultraThinMaterial', 'thinMaterial', 'regularMaterial', 'thickMaterial', 'ultraThickMaterial'];
const shapeKind = (s: string) => (!s ? 'capsule' : /^(\.circle|Circle\(\))$/.test(s) ? 'circle' : /^(\.rect|RoundedRectangle)\(cornerRadius:/.test(s) ? 'rounded' : 'custom');

function AttributesInspector() {
  const selection = useStore((s) => s.selection);
  const previews = useStore((s) => s.previews);
  const latency = useStore((s) => s.latency);
  void previews;
  void latency;
  const [, redraw] = useState(0);
  const doc = selection && docFor(selection.file);
  const read = () => {
    const source = doc?.model.getValue() ?? '';
    const ast = doc && astOf(selection!.file, source);
    return { source, chain: ast ? findChain(ast, source, selection!.start) : null };
  };
  const { chain } = read();
  if (!chain || !doc) return <Empty title="No Selection">Choose Selectable below the canvas, then click a view to edit it.</Empty>;

  // Edits are worked out when they happen, because the code may have changed since this was drawn.
  const apply = (make: (c: Chain, source: string) => Edit | null) => {
    const now = read();
    const e = now.chain && make(now.chain, now.source);
    if (!e) return;
    const from = doc.model.getPositionAt(e.start);
    const to = doc.model.getPositionAt(e.end);
    doc.model.pushStackElement();
    doc.model.pushEditOperations([], [{ range: { startLineNumber: from.lineNumber, startColumn: from.column, endLineNumber: to.lineNumber, endColumn: to.column }, text: e.text }], () => null);
    doc.model.pushStackElement();
    redraw((n) => n + 1);
  };
  const mod = (name: string) => [...chain.modifiers].reverse().find((m) => m.name === name)?.args;
  const put = (name: string, args: string | null) => apply((c, s) => setModifier(c, s, name, args));
  const choice = (label: string, name: string, options: string[]) => {
    const now = mod(name);
    const value = now?.replace(/^\.|^Color\./, '') ?? '';
    return <Row name={label}><select className="field w-full" aria-label={label} value={value} onChange={(e) => put(name, e.target.value ? `.${e.target.value}` : null)}><option value="">Inherited</option>{value && !options.includes(value) && <option value={value}>{now}</option>}{options.map((o) => <option key={o}>{o}</option>)}</select></Row>;
  };
  const frame = mod('frame') ?? '';
  const dimension = (k: string) => new RegExp(`\\b${k}: ([\\d.]+)`).exec(frame)?.[1] ?? '';
  const setFrame = (k: 'width' | 'height', v: string) => {
    const next = { width: dimension('width'), height: dimension('height'), [k]: /^\d+(\.\d+)?$/.test(v) ? v : '' };
    const args = (['width', 'height'] as const).filter((x) => next[x]).map((x) => `${x}: ${next[x]}`).join(', ');
    put('frame', args || null);
  };
  const pad = mod('padding');
  const glassArgs = mod('glassEffect');
  const glass = parseGlass(glassArgs ?? '');
  const setGlass = (patch: Partial<GlassArgs>) => apply((c, s) => setModifier(c, s, 'glassEffect', formatGlass({ ...parseGlass([...c.modifiers].reverse().find((m) => m.name === 'glassEffect')?.args ?? ''), ...patch })));
  const tint = glass.tint.replace(/^\.|^Color\./, '');
  const shape = shapeKind(glass.shape);
  const radius = /cornerRadius:\s*([\d.]+)/.exec(glass.shape)?.[1] ?? '';
  return (
    <>
      <Section title={chain.base}>
        {chain.text && <Row name="Text"><Commit value={chain.text.value} label="Text" className="field w-full" onCommit={(v) => apply((c) => setText(c, v))} /></Row>}
        {choice('Font', 'font', FONTS)}{choice('Weight', 'fontWeight', WEIGHTS)}{choice('Color', mod('foregroundColor') !== undefined ? 'foregroundColor' : 'foregroundStyle', COLORS)}
        {chain.base === 'Button' && choice('Button Style', 'buttonStyle', BUTTON_STYLES)}
      </Section>
      <Section title="Glass / Material">
        <Row name="Liquid Glass"><Check checked={glassArgs !== undefined} onChange={(on) => put('glassEffect', on ? '' : null)}>Glass Effect</Check></Row>
        {glassArgs !== undefined && <>
          <Row name="Style"><select className="field w-full" aria-label="Glass Style" value={glass.clear ? 'clear' : 'regular'} onChange={(e) => setGlass({ clear: e.target.value === 'clear' })}><option value="regular">Regular</option><option value="clear">Clear</option></select></Row>
          <Row name="Tint"><select className="field w-full" aria-label="Glass Tint" value={tint} onChange={(e) => setGlass({ tint: e.target.value && `.${e.target.value}` })}><option value="">None</option>{tint && !COLORS.includes(tint) && <option value={tint}>{glass.tint}</option>}{COLORS.map((c) => <option key={c}>{c}</option>)}</select></Row>
          <Row name="Shape"><select className="field w-full" aria-label="Glass Shape" value={shape} onChange={(e) => setGlass({ shape: { capsule: '', circle: '.circle', rounded: `.rect(cornerRadius: ${radius || 16})` }[e.target.value] ?? glass.shape })}><option value="capsule">Capsule</option><option value="circle">Circle</option><option value="rounded">Rounded Rectangle</option>{shape === 'custom' && <option value="custom">{glass.shape}</option>}</select></Row>
          {shape === 'rounded' && radius && <Row name="Radius"><NumberField value={radius} label="Glass Radius" onCommit={(v) => { if (/^\d+(\.\d+)?$/.test(v)) setGlass({ shape: glass.shape.replace(/cornerRadius:\s*[\d.]+/, `cornerRadius: ${v}`) }); }} /></Row>}
          <Row name="Touch"><Check checked={glass.interactive} onChange={(interactive) => setGlass({ interactive })}>Interactive</Check></Row>
        </>}
        <Row name="Material"><select className="field w-full" aria-label="Material" value={materialOf(chain)?.args.match(/^\.(\w+)/)?.[1] ?? ''} onChange={(e) => apply((c, s) => setMaterial(c, s, e.target.value))}><option value="">None</option>{MATERIALS.map((m) => <option key={m}>{m}</option>)}</select></Row>
      </Section>
      <Section title="Padding"><Row name="Amount"><NumberField value={pad === undefined ? '' : pad || '16'} label="Padding" onCommit={(v) => put('padding', v === '' ? null : /^\d+(\.\d+)?$/.test(v) ? v : pad ?? '')} /></Row></Section>
      <Section title="Frame"><Row name="Width"><NumberField value={dimension('width')} label="Width" onCommit={(v) => setFrame('width', v)} /></Row><Row name="Height"><NumberField value={dimension('height')} label="Height" onCommit={(v) => setFrame('height', v)} /></Row></Section>
      <Section title="Modifiers">
        {chain.modifiers.map((m, i) => <div key={i} className="flex items-center gap-1.5 font-mono text-[11px]"><XcodeTooltip label={`.${m.name}(${m.args})`}><span className="flex-1 truncate">.{m.name}({m.args})</span></XcodeTooltip><button type="button" aria-label={`Remove ${m.name}`} className="text-tertiary hover:text-error" onClick={() => apply((c) => { const x = c.modifiers[i]; return x?.name === m.name ? { start: x.start, end: x.end, text: '' } : null; })}><Trash2 size={11} /></button></div>)}
        <MenuButton className="button" items={() => EXTRA.map(([label, name, args]) => ({ label, run: () => apply((c, s) => ({ start: c.end, end: c.end, text: setModifier({ ...c, modifiers: c.modifiers.filter((m) => m.name !== name) }, s, name, args)!.text })) }))}>Add Modifier</MenuButton>
      </Section>
    </>
  );
}
