// The canvas for Flutter and React Native projects: the running app on simulated phones, as iOS, Android or both.
import { useLayoutEffect, useRef, useState } from 'react';
import { Camera, ChevronDown, Flame, RotateCcw, RotateCw, Smartphone } from 'lucide-react';
import { XcodeTooltip } from './Tooltip';
import { deviceSpec, devicesFor, screenSize } from '@shared/deviceSpecs';
import { frameworkLabel, type PreviewPlatform } from '@shared/frameworks';
import { hotReload, runApp } from './actions';
import { DeviceShell } from './simulator/DeviceShell';
import { pressAll, updateViewport } from './simulator/viewports';
import { set, useStore } from './store';
import { Empty, IssueIcon, MenuButton, Segmented, Tool, type MenuItem } from './ui';

const GAP = 16;
const TEXT_SIZES: [number, string][] = [[0.82, 'Extra Small'], [0.88, 'Small'], [1, 'Default'], [1.12, 'Large'], [1.24, 'Extra Large'], [1.53, 'Accessibility Large'], [2, 'Accessibility Extra Large']];

export function FrameworkCanvas() {
  const session = useStore((s) => s.session);
  const info = useStore((s) => s.project!.framework!);
  const framework = info.framework;
  const trusted = useStore((s) => s.project!.trusted);
  const platform = useStore((s) => s.previewPlatform);
  const viewports = useStore((s) => s.viewports);
  const width = useStore((s) => s.sizes.canvas);
  const [zoom, setZoom] = useState<number | null>(null);
  const [fit, setFit] = useState(0.6);
  const stage = useRef<HTMLDivElement>(null);

  const shown: PreviewPlatform[] = platform === 'both' ? ['ios', 'android'] : [platform];
  const outer = (p: PreviewPlatform) => {
    const c = viewports[p];
    const spec = deviceSpec(c.device, p);
    const size = screenSize(spec, c.orientation);
    const chin = spec.homeButton ? 176 : 0;
    const landscape = c.orientation === 'landscape';
    return { width: size.width + spec.bezel * 2 + (landscape ? chin : 0) + 12, height: size.height + spec.bezel * 2 + (landscape ? 0 : chin) + (platform === 'both' ? 30 : 0) };
  };
  const tallest = Math.max(...shown.map((p) => outer(p).height));
  const widest = shown.reduce((w, p) => w + outer(p).width, 0) + (shown.length - 1) * GAP;

  useLayoutEffect(() => {
    const el = stage.current;
    if (!el) return;
    const measure = () => setFit(Math.max(0.15, Math.min(1, (el.clientHeight - 32) / tallest, (el.clientWidth - 40) / widest)));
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
  const each = (patch: Partial<typeof viewports.ios>) => { for (const p of shown) updateViewport(p, patch); };
  const first = viewports[shown[0]];
  const devices = (p: PreviewPlatform): MenuItem[] => devicesFor(p).map((d) => ({ label: d.name, checked: viewports[p].device === d.id, run: () => updateViewport(p, { device: d.id }) }));

  /** The Simulator's settings for the phones shown: device, appearance, text size, keyboard and touches. */
  const deviceMenu = (): MenuItem[] => [
    ...(shown.length > 1 ? shown.map((p) => ({ label: p === 'ios' ? 'iOS Device' : 'Android Device', items: devices(p) })) : devices(shown[0])),
    {},
    { label: 'Appearance', items: [{ label: 'Light', checked: first.colorScheme === 'light', run: () => each({ colorScheme: 'light' }) }, { label: 'Dark', checked: first.colorScheme === 'dark', run: () => each({ colorScheme: 'dark' }) }] },
    { label: 'Text Size', items: TEXT_SIZES.map(([v, name]) => ({ label: name, checked: Math.abs(first.textScale - v) < 0.01, run: () => each({ textScale: v }) })) },
    {},
    { label: 'Software Keyboard', key: 'Ctrl+K', checked: first.softwareKeyboard, run: () => each({ softwareKeyboard: !first.softwareKeyboard }) },
    { label: 'Show Touches', checked: first.showTouches, run: () => each({ showTouches: !first.showTouches }) },
    {},
    { label: 'Home', key: 'Ctrl+Shift+H', run: () => pressAll('home') },
    { label: 'Lock', key: 'Ctrl+L', run: () => pressAll('power') },
    ...(shown.includes('android') ? [{ label: 'Back', key: 'Esc', run: () => pressAll('back', 'android') }] : []),
  ];

  let body: React.ReactNode;
  if (!trusted) body = <Empty title="Preview Off">Trust this project to preview it.</Empty>;
  else if (live && session.mode === 'device') body = <Empty title={`Running on ${session.deviceName ?? 'your phone'}`}>Saved changes reach the phone with hot reload.</Empty>;
  else if (url) {
    // A Flutter page must wait for its own platform's server: on another's, it would take that server's hot reloads from the page there.
    const source = (p: PreviewPlatform) => (session!.urls ? (session!.urls[p] ?? (session!.platforms.length > 1 ? undefined : url)) : url);
    body = <div className="flex items-start" style={{ gap: GAP * scale }}>{shown.filter((p) => source(p)).map((p) => <DeviceShell key={`${p}${session!.id}`} platform={p} url={source(p)!} appName={info.name} config={viewports[p]} scale={scale} stage={stage} label={platform === 'both' ? (p === 'ios' ? 'iOS' : 'Android') : undefined} />)}</div>;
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
        <MenuButton className="tool label-tool device" label="Device" items={deviceMenu}><Smartphone size={13} strokeWidth={1.5} aria-hidden /><span>{shown.length > 1 ? 'Devices' : deviceSpec(first.device, shown[0]).name}</span><ChevronDown size={10} /></MenuButton>
        <span className="flex-1" />
        <Tool icon={RotateCw} size={13} label="Rotate" disabled={!url} onClick={() => each({ orientation: first.orientation === 'portrait' ? 'landscape' : 'portrait' })} />
        <Tool icon={Camera} size={13} label="Save Screen to Desktop" disabled={!url} onClick={() => pressAll('screenshot')} />
        <i className="bar-sep" />
        <Tool icon={Flame} label="Hot Reload" shortcut="Ctrl+Shift+R" disabled={!reloadable} onClick={() => void hotReload(false)} />
        <Tool icon={RotateCcw} size={13} label="Hot Restart" shortcut="Ctrl+Alt+Shift+R" disabled={!reloadable} onClick={() => void hotReload(true)} />
        <i className="bar-sep" />
        <MenuButton label="Zoom" className="tool label-tool" align="end" items={() => [{ label: 'Zoom to Fit', checked: zoom === null, run: () => setZoom(null) }, {}, { label: 'Zoom In', run: () => step(0.1) }, { label: 'Zoom Out', run: () => step(-0.1) }, {}, ...[0.5, 0.75, 1].map((z) => ({ label: `${z * 100}%`, checked: zoom === z, run: () => setZoom(z) }))]}><span className="tabular-nums">{Math.round(scale * 100)}%</span><ChevronDown size={10} /></MenuButton>
      </div>
    </aside>
  );
}
