import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { XcodeTooltip } from './Tooltip';
import { Accessibility, ChevronDown, CirclePlay, Grid2x2, Link2, MousePointer2, RefreshCw, Smartphone, SunMoon } from 'lucide-react';
import { IOS_VERSIONS, iosLabel, type IOSVersion } from '@shared/previewProtocol';
import { isRTL, RTL_PSEUDO } from '@preview/localize';
import { previewOnDevice, simulator } from './actions';
import { languageName } from './stringCatalog';
import { configure, restartPreview, runAudit } from './preview';
import { FrameworkCanvas } from './FrameworkCanvas';
import { activeTab, FRAMES, get, set, toast, useStore, type DeviceFrame } from './store';
import { contextMenu, Empty, Icon, IssueIcon, MenuButton, Segmented, Tool } from './ui';

export type Variant = { key: string; label: string; query: string; dark: boolean };
const TYPE_SIZES: [string, number][] = [['Small', 0.88], ['Large (Default)', 1], ['xxLarge', 1.24], ['Accessibility 2', 1.65]];
const clock = () => new Date().toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }).replace(/ [AP]M/, '');

function StatusIcons({ color }: { color: string }) {
  return (
    <svg width="78" height="14" viewBox="0 0 78 14" fill={color} aria-hidden>
      {[4, 6.500, 9, 12].map((h, i) => <rect key={i} x={i * 5} y={13 - h} width="3.200" height={h} rx="1" />)}
      <path d="M33.500 3c2.800 0 5.300 1.100 7.200 2.900l1.300-1.400A12.300 12.300 0 0 0 33.500 1 12.300 12.300 0 0 0 25 4.500l1.300 1.400A10.300 10.300 0 0 1 33.500 3zm0 3.600c1.800 0 3.400.7 4.600 1.800l1.300-1.400a8.600 8.600 0 0 0-11.800 0l1.300 1.400a6.700 6.700 0 0 1 4.600-1.800zm0 3.500c-1 0-1.800.4-2.500 1l2.500 2.400 2.500-2.400c-.7-.6-1.500-1-2.500-1z" />
      <rect x="49.500" y="1" width="24" height="12" rx="3.800" fill="none" stroke={color} strokeOpacity=".4" /><rect x="51" y="2.500" width="21" height="9" rx="2.500" /><path d="M75 5v4c.8-.300 1.300-1.100 1.300-2S75.800 5.300 75 5z" opacity=".45" />
    </svg>
  );
}

export function Phone({ frame, scale, variant, url }: { frame: DeviceFrame; scale: number; variant: Variant; url: string }) {
  const [time, setTime] = useState(clock);
  const rtl = useStore((s) => s.preview.language === RTL_PSEUDO || isRTL(s.preview.language));
  useEffect(() => { const t = setInterval(() => setTime(clock()), 5000); return () => clearInterval(t); }, []);
  const edge = frame.island ? 14 : frame.id.startsWith('ipad') ? 26 : 16;
  const tall = frame.id === 'iphonese' ? 88 : 0;
  const w = frame.width + edge * 2;
  const h = frame.height + edge * 2 + tall * 2;
  const ink = variant.dark ? '#fff' : '#000';
  const query = `${url}&top=${frame.top}&bottom=${frame.bottom}${variant.query}`;
  return (
    <figure className="m-0 grid justify-items-center gap-2" style={{ width: w * scale }}>
      <div style={{ width: w * scale, height: h * scale }}>
        <div className="bezel" style={{ width: w, height: h, transform: `scale(${scale})`, borderRadius: frame.radius ? frame.radius + edge : 54 }}>
          {frame.island && <><i className="bezel-button" style={{ left: -3, top: 170, height: 32 }} /><i className="bezel-button" style={{ left: -3, top: 232, height: 62 }} /><i className="bezel-button" style={{ left: -3, top: 310, height: 62 }} /><i className="bezel-button" style={{ right: -3, top: 260, height: 100 }} /></>}
          <div className="bezel-inner" style={{ borderRadius: frame.radius ? frame.radius + edge - 4 : 50 }} />
          {tall > 0 && <i style={{ position: 'absolute', bottom: 22, left: w / 2 - 30, width: 60, height: 60, borderRadius: '50%', border: '2px solid #3a3a3c' }} />}
          <div className="bezel-screen" style={{ left: edge, top: edge + tall, width: frame.width, height: frame.height, borderRadius: frame.radius }}>
            <iframe aria-label={`${frame.name} preview${variant.label ? ` (${variant.label})` : ''}`} src={query} width={frame.width} height={frame.height} sandbox="allow-scripts allow-same-origin allow-forms" />
            <div className="statusbar" dir={rtl ? 'rtl' : 'ltr'} style={{ height: frame.top, color: ink, paddingTop: frame.island ? 8 : 0, paddingInline: frame.island ? '52px 30px' : 10, fontSize: frame.island ? 17 : 12 }}><span>{time}</span><StatusIcons color={ink} /></div>
            {frame.island && <i className="island" />}
            {frame.bottom > 0 && <i className="home-indicator" style={{ background: ink }} />}
          </div>
        </div>
      </div>
      {variant.label && <figcaption className="text-[11px] text-secondary">{variant.label}</figcaption>}
    </figure>
  );
}

export function Canvas() {
  const framework = useStore((s) => Boolean(s.project?.framework));
  return framework ? <FrameworkCanvas /> : <SwiftCanvas />;
}

function SwiftCanvas() {
  const server = useStore((s) => s.server);
  const preview = useStore((s) => s.preview);
  const previews = useStore((s) => s.previews);
  const tab = useStore(activeTab);
  const error = useStore((s) => s.previewError);
  const unsupported = useStore((s) => s.unsupported);
  const running = useStore((s) => s.running?.preview);
  const destination = useStore((s) => s.destination);
  const latency = useStore((s) => s.latency);
  const width = useStore((s) => s.sizes.canvas);
  const trusted = useStore((s) => s.project?.trusted);
  const [variants, setVariants] = useState<'none' | 'scheme' | 'type'>('none');
  const [zoom, setZoom] = useState<number | null>(null);
  const [fit, setFit] = useState(0.6);
  const stage = useRef<HTMLDivElement>(null);
  const frame = FRAMES.find((f) => destination.kind === 'simulator' && f.id === destination.id) ?? FRAMES[0];

  useLayoutEffect(() => {
    const el = stage.current;
    if (!el) return;
    const measure = () => setFit(Math.max(0.15, Math.min(1, (el.clientHeight - 40) / (frame.height + 32 + (frame.id === 'iphonese' ? 176 : 0)), (el.clientWidth - 48) / (frame.width + 52))));
    measure();
    const o = new ResizeObserver(measure);
    o.observe(el);
    return () => o.disconnect();
  }, [frame, server, trusted]);

  const scale = zoom ?? fit;
  const step = (d: number) => setZoom(Math.max(0.15, Math.min(1.5, Math.round((scale + d) * 20) / 20)));
  const here = previews.map((p, i) => ({ ...p, i })).filter((p) => p.file === tab);
  const list: Variant[] = variants === 'scheme'
    ? [{ key: 'l', label: 'Light', query: '&scheme=light', dark: false }, { key: 'd', label: 'Dark', query: '&scheme=dark', dark: true }]
    : variants === 'type' ? TYPE_SIZES.map(([label, n]) => ({ key: label, label, query: `&type=${n}`, dark: preview.colorScheme === 'dark' }))
      : [{ key: 'main', label: '', query: '', dark: preview.colorScheme === 'dark' }];
  const phones = () => get().devices.filter((d) => d.state === 'ready');
  const onDevice = () => { const d = phones()[0]; if (d) void previewOnDevice(get().destination.kind === 'device' ? get().destination.id : d.id); else document.getElementById('qr-button')?.click(); };

  return (
    <aside className="canvas" style={{ width }} aria-label="Canvas">
      <div className="canvas-chips">
        {running ? <span className="chip" style={{ background: 'var(--success)', color: '#fff' }}>Running</span> : here.map((p) => <button key={p.i} type="button" className="chip" aria-pressed={preview.selected === p.i} onClick={() => configure({ selected: p.i })}>{p.name}</button>)}
        {!running && !here.length && previews.length > 0 && typeof preview.selected === 'number' && previews[preview.selected] && <span className="text-[11px] text-tertiary">{previews[preview.selected].name} · no previews in this file</span>}
        {latency !== null && <XcodeTooltip label="Time from the last edit to the updated preview"><span className="ml-auto px-1 text-[10px] whitespace-nowrap text-tertiary tabular-nums">{latency} ms</span></XcodeTooltip>}
      </div>
      {error && <div className="canvas-notice" role="alert"><IssueIcon severity="error" /><span className="flex-1">Preview paused: {error}</span><button type="button" className="button" onClick={restartPreview}>Resume</button></div>}
      {!error && unsupported.length > 0 && <div className="canvas-notice"><IssueIcon severity="warning" /><button type="button" className="flex-1 text-left" onClick={() => set({ navigator: 'issues', navigatorOpen: true })}>Not shown: {unsupported.slice(0, 3).join(', ')}{unsupported.length > 3 ? ` and ${unsupported.length - 3} more` : ''}</button></div>}
      <div ref={stage} className="canvas-stage" onWheel={(e) => { if (e.ctrlKey) step(e.deltaY < 0 ? 0.05 : -0.05); }}>
        {!trusted ? <Empty title="Preview Off">Trust this project to preview it.</Empty> : server && list.map((v) => <Phone key={`${frame.id}${v.key}`} frame={frame} scale={variants === 'type' ? scale * 0.7 : scale} variant={v} url={server.localUrl} />)}
      </div>
      {preview.accessibility && <Spoken />}
      <div className="canvas-bar">
        <Tool icon={CirclePlay} label="Live" on={!preview.selectable && !preview.accessibility} onClick={() => configure({ selectable: false, accessibility: false })} />
        <Tool icon={MousePointer2} label="Selectable" on={preview.selectable} disabled={Boolean(running)} onClick={() => { configure({ selectable: true, accessibility: false }); set({ inspector: 'attributes', inspectorOpen: true }); }} />
        <Tool icon={Accessibility} label="Accessibility Inspector" on={preview.accessibility} onClick={() => { set({ spoken: null }); configure({ accessibility: !preview.accessibility, selectable: false }); }} />
        <i className="bar-sep" />
        <MenuButton label="Variants" className={`tool ${variants !== 'none' ? 'on' : ''}`} items={() => [{ label: 'Single Device', checked: variants === 'none', run: () => setVariants('none') }, { label: 'Color Scheme Variants', checked: variants === 'scheme', run: () => setVariants('scheme') }, { label: 'Dynamic Type Variants', checked: variants === 'type', run: () => setVariants('type') }]}><Icon as={Grid2x2} size={15} /></MenuButton>
        <MenuButton label="Device Settings" className={`tool ${preview.language ? 'on' : ''}`} content={() => <DeviceSettings />}><Icon as={SunMoon} size={15} /></MenuButton>
        <MenuButton className="tool label-tool device" label="Preview device" items={() => FRAMES.map((f) => ({ label: f.name, checked: f.id === frame.id, run: () => set({ destination: simulator(f.id) }) }))}><span>{frame.name}</span><ChevronDown size={10} /></MenuButton>
        <MenuButton label="iOS Version" className="tool label-tool" items={() => IOS_VERSIONS.map((v) => ({ label: iosLabel(v), checked: v === preview.ios, run: () => configure({ ios: v }) }))}><span>iOS {preview.ios}</span><ChevronDown size={10} /></MenuButton>
        <span className="flex-1" />
        <XcodeTooltip label="Preview on Device"><button type="button" className="tool" aria-label="Preview on device" onClick={onDevice} onContextMenu={(e) => contextMenu(e, phones().map((d) => ({ label: d.name, run: () => void previewOnDevice(d.id) })))}><Icon as={Smartphone} size={15} /></button></XcodeTooltip>
        <Tool icon={Link2} label="Sync Device State" on={preview.syncState} onClick={() => { configure({ syncState: !preview.syncState }); toast(preview.syncState ? 'Devices now keep their own state' : 'Canvas and phone now mirror each other'); }} />
        <Tool icon={RefreshCw} size={13} label="Refresh Canvas" shortcut="Ctrl+Alt+P" onClick={restartPreview} />
        <i className="bar-sep" />
        <MenuButton label="Zoom" className="tool label-tool" align="end" items={() => [{ label: 'Zoom to Fit', checked: zoom === null, run: () => setZoom(null) }, {}, { label: 'Zoom In', run: () => step(0.1) }, { label: 'Zoom Out', run: () => step(-0.1) }, {}, ...[0.5, 0.75, 1].map((z) => ({ label: `${z * 100}%`, checked: zoom === z, run: () => setZoom(z) }))]}><span className="tabular-nums">{Math.round(scale * 100)}%</span><ChevronDown size={10} /></MenuButton>
      </div>
    </aside>
  );
}

/** Chooses the iOS version the canvas and connected phones imitate. */
export function IOSPicker({ className = 'field w-full' }: { className?: string }) {
  const ios = useStore((s) => s.preview.ios);
  return <select className={className} aria-label="Preview iOS" value={ios} onChange={(e) => configure({ ios: Number(e.target.value) as IOSVersion })}>{IOS_VERSIONS.map((v) => <option key={v} value={v}>{iosLabel(v)}</option>)}</select>;
}

/** What VoiceOver would say about the view under the pointer. */
function Spoken() {
  const s = useStore((x) => x.spoken);
  const row = (name: string, value: React.ReactNode) => <><dt>{name}</dt><dd>{value}</dd></>;
  return (
    <section className="spoken" aria-label="Accessibility">
      <div className="flex items-center gap-2"><b className="flex-1 truncate">{s ? s.label || 'No Label' : 'Point at a view'}</b><button type="button" className="button" onClick={runAudit}>Audit Screen</button></div>
      {s && <dl>
        {row('Traits', s.traits.join(', '))}
        {s.value && row('Value', s.value)}{s.hint && row('Hint', s.hint)}
        {row('Size', `${s.width} × ${s.height}`)}
        {s.contrast && row('Contrast', s.contrast.ratio === null ? 'Check by eye: the background is not a solid color' : `${s.contrast.ratio.toFixed(1)} to 1 (needs ${s.contrast.needed})`)}
      </dl>}
      {s?.problems.map((p) => <p key={p} className="flex gap-1.5"><IssueIcon severity="warning" /><span>{p}</span></p>)}
    </section>
  );
}

function DeviceSettings() {
  const preview = useStore((s) => s.preview);
  const languages = useStore((s) => s.languages);
  return (
    <div className="grid gap-2 p-2" style={{ width: 230 }}>
      <b>Canvas Device Settings</b>
      <div className="inspector-row"><span className="name">Color Scheme</span><Segmented value={preview.colorScheme} onChange={(colorScheme) => configure({ colorScheme })} options={[['light', 'Light'], ['dark', 'Dark']]} /></div>
      <div className="inspector-row"><span className="name">Dynamic Type</span><select className="field" aria-label="Dynamic Type" value={preview.dynamicType} onChange={(e) => configure({ dynamicType: Number(e.target.value) })}>{TYPE_SIZES.map(([l, n]) => <option key={l} value={n}>{l}</option>)}</select></div>
      <div className="inspector-row"><span className="name">Language</span><select className="field" aria-label="Language" value={preview.language} onChange={(e) => configure({ language: e.target.value })}><option value="">App Language</option>{languages.map((l) => <option key={l} value={l}>{languageName(l)}</option>)}<option value={RTL_PSEUDO}>Right-to-Left Pseudolanguage</option></select></div>
    </div>
  );
}
