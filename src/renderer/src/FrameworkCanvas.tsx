// The canvas for Flutter and React Native projects: the running app's preview in a phone frame, as iOS, Android or both.
import { useLayoutEffect, useRef, useState } from 'react';
import { ChevronDown, Flame, RotateCcw } from 'lucide-react';
import { XcodeTooltip } from './Tooltip';
import { frameworkLabel, type PreviewPlatform } from '@shared/frameworks';
import { hotReload, runApp, simulator } from './actions';
import { Phone, type Variant } from './Canvas';
import { FRAMES, set, useStore, type DeviceFrame } from './store';
import { Empty, IssueIcon, MenuButton, Segmented, Tool } from './ui';

/** Stands in for Android phones until the canvas draws Android's own system bars. */
const ANDROID: DeviceFrame = { id: 'pixel9', name: 'Pixel 9', width: 412, height: 923, radius: 44, top: 52, bottom: 24, island: false };
const PLAIN: Variant = { key: 'main', label: '', query: '', dark: false };
const GAP = 16;

const withPlatform = (url: string, platform: PreviewPlatform) => { const u = new URL(url); u.searchParams.set('wincode_platform', platform); return u.href; };

export function FrameworkCanvas() {
  const session = useStore((s) => s.session);
  const framework = useStore((s) => s.project!.framework!.framework);
  const trusted = useStore((s) => s.project!.trusted);
  const destination = useStore((s) => s.destination);
  const platform = useStore((s) => s.previewPlatform);
  const width = useStore((s) => s.sizes.canvas);
  const [zoom, setZoom] = useState<number | null>(null);
  const [fit, setFit] = useState(0.6);
  const stage = useRef<HTMLDivElement>(null);

  const iphone = FRAMES.find((f) => destination.kind === 'simulator' && f.id === destination.id) ?? FRAMES[0];
  const shown: [PreviewPlatform, DeviceFrame][] = platform === 'both' ? [['ios', iphone], ['android', ANDROID]] : [[platform, platform === 'ios' ? iphone : ANDROID]];
  const tallest = Math.max(...shown.map(([, f]) => f.height + 32 + (f.id === 'iphonese' ? 176 : 0)));
  const widest = shown.reduce((w, [, f]) => w + f.width + 52, 0) + (shown.length - 1) * GAP;

  useLayoutEffect(() => {
    const el = stage.current;
    if (!el) return;
    const measure = () => setFit(Math.max(0.15, Math.min(1, (el.clientHeight - 40) / tallest, (el.clientWidth - 48) / widest)));
    measure();
    const o = new ResizeObserver(measure);
    o.observe(el);
    return () => o.disconnect();
  }, [tallest, widest, trusted]);

  const scale = zoom ?? fit;
  const step = (d: number) => setZoom(Math.max(0.15, Math.min(1.5, Math.round((scale + d) * 20) / 20)));
  const live = session && session.state !== 'stopped' && session.state !== 'failed';
  const url = live && session.mode === 'preview' ? session.url : undefined;
  const reloadable = session?.state === 'running' && session.supportsReload;
  const choose = (p: PreviewPlatform | 'both') => {
    localStorage.setItem('previewPlatform', p);
    set({ previewPlatform: p });
    // A Flutter preview hot reloads only one page per server, so showing both platforms starts a server for each.
    if (p === 'both' && live && session.mode === 'preview' && session.urls && !(session.urls.ios && session.urls.android)) void runApp();
  };
  const label = frameworkLabel(framework);

  let body: React.ReactNode;
  if (!trusted) body = <Empty title="Preview Off">Trust this project to preview it.</Empty>;
  else if (live && session.mode === 'device') body = <Empty title={`Running on ${session.deviceName ?? 'your phone'}`}>Saved changes reach the phone with hot reload.</Empty>;
  else if (url) {
    // A Flutter page must wait for its own platform's server: on another's, it would take that server's hot reloads from the page there.
    const source = (p: PreviewPlatform) => (session!.urls ? (session!.urls[p] ?? (session!.platforms.length > 1 ? undefined : url)) : url);
    body = <div className="flex items-start" style={{ gap: GAP * scale }}>{shown.filter(([p]) => source(p)).map(([p, f]) => <Phone key={`${p}${f.id}${session!.generation ?? 0}`} frame={f} scale={scale} variant={{ ...PLAIN, label: platform === 'both' ? (p === 'ios' ? 'iOS' : 'Android') : '' }} url={withPlatform(source(p)!, p)} />)}</div>;
  }
  else if (live) body = <Empty title={`Starting ${label}…`}>{session.message ?? 'The first build takes longest.'}</Empty>;
  else body = <Empty title="No Preview"><span>Run the app to preview it as iOS and Android.</span><button type="button" className="button mt-2" onClick={() => void runApp()}>Run</button></Empty>;

  return (
    <aside className="canvas" style={{ width }} aria-label="Canvas">
      <div className="canvas-chips">
        {live && <span className="chip" style={{ background: session.state === 'running' ? 'var(--success)' : 'var(--capsule)', color: session.state === 'running' ? '#fff' : undefined }}>{session.state === 'running' ? 'Running' : session.state === 'reloading' ? 'Reloading' : 'Starting'}</span>}
        <span className="text-[11px] text-tertiary">{label}</span>
        {session?.reloadMs !== undefined && live && <XcodeTooltip label="Time the last hot reload took"><span className="ml-auto px-1 text-[10px] whitespace-nowrap text-tertiary tabular-nums">{session.reloadMs} ms</span></XcodeTooltip>}
      </div>
      {session?.state === 'failed' && <div className="canvas-notice" role="alert"><IssueIcon severity="error" /><span className="flex-1">{session.message ?? 'The app stopped.'}</span><button type="button" className="button" onClick={() => void runApp()}>Run Again</button></div>}
      <div ref={stage} className="canvas-stage" onWheel={(e) => { if (e.ctrlKey) step(e.deltaY < 0 ? 0.05 : -0.05); }}>{body}</div>
      <div className="canvas-bar">
        <Segmented value={platform} onChange={choose} options={[['ios', 'iOS', 'Preview as iOS'], ['android', 'Android', 'Preview as Android'], ['both', 'Both', 'Preview as iOS and Android side by side']]} />
        {platform !== 'android' && <MenuButton className="tool label-tool device" label="Preview iPhone" items={() => FRAMES.map((f) => ({ label: f.name, checked: f.id === iphone.id, run: () => set({ destination: simulator(f.id) }) }))}><span>{iphone.name}</span><ChevronDown size={10} /></MenuButton>}
        <span className="flex-1" />
        <Tool icon={Flame} label="Hot Reload" shortcut="Ctrl+Shift+R" disabled={!reloadable} onClick={() => void hotReload(false)} />
        <Tool icon={RotateCcw} size={13} label="Hot Restart" shortcut="Ctrl+Alt+Shift+R" disabled={!reloadable} onClick={() => void hotReload(true)} />
        <i className="bar-sep" />
        <MenuButton label="Zoom" className="tool label-tool" align="end" items={() => [{ label: 'Zoom to Fit', checked: zoom === null, run: () => setZoom(null) }, {}, { label: 'Zoom In', run: () => step(0.1) }, { label: 'Zoom Out', run: () => step(-0.1) }, {}, ...[0.5, 0.75, 1].map((z) => ({ label: `${z * 100}%`, checked: zoom === z, run: () => setZoom(z) }))]}><span className="tabular-nums">{Math.round(scale * 100)}%</span><ChevronDown size={10} /></MenuButton>
      </div>
    </aside>
  );
}
