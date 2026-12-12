// The canvas for Flutter and React Native projects: the running app on simulated phones, as iOS, Android or both. The
// Android phone can instead be an Android Emulator virtual device: exact mode. Settings the phones share stay in step.
import { useLayoutEffect, useRef, useState } from 'react';
import { Camera, ChevronDown, Flame, LinkInterlocked, LinkOff, RotateCcw, RotateCw, Smartphone } from 'lucide-react';
import { XcodeTooltip } from './Tooltip';
import { deviceSpec, screenSize } from '@shared/deviceSpecs';
import { frameworkLabel, type PreviewPlatform } from '@shared/frameworks';
import { LINKABLE, LINKABLE_NAMES, LOCALES, NETWORKS, type Linkable, type ViewportConfig } from '@shared/viewport';
import { canReload, hotReload, runApp } from './actions';
import { DeviceShell } from './simulator/DeviceShell';
import { EmulatorSetup } from './simulator/EmulatorSetup';
import { EmulatorShell, emulatorSize } from './simulator/EmulatorShell';
import { avdLabel, chooseEmulator } from './simulator/emulators';
import { previewItems, previewName, showPlatforms } from './simulator/picker';
import { linkSetting, pressAll, updateViewport } from './simulator/viewports';
import { api, get, toast, useStore } from './store';
import { Empty, IssueIcon, MenuButton, Segmented, Tool, type MenuItem } from './ui';

const GAP = 16;
const TEXT_SIZES: [number, string][] = [[0.82, 'Extra Small'], [0.88, 'Small'], [1, 'Default'], [1.12, 'Large'], [1.24, 'Extra Large'], [1.53, 'Accessibility Large'], [2, 'Accessibility Extra Large']];
const NAME: Record<PreviewPlatform, string> = { ios: 'iOS', android: 'Android' };

/** The choices for one setting, each setting the value on `apply`'s phones. */
function choices(key: Linkable, value: ViewportConfig, apply: (patch: Partial<ViewportConfig>) => void): MenuItem[] {
  switch (key) {
    case 'orientation': return [['portrait', 'Portrait'], ['landscape', 'Landscape']].map(([v, label]) => ({ label, checked: value.orientation === v, run: () => apply({ orientation: v as ViewportConfig['orientation'] }) }));
    case 'colorScheme': return [['light', 'Light'], ['dark', 'Dark']].map(([v, label]) => ({ label, checked: value.colorScheme === v, run: () => apply({ colorScheme: v as ViewportConfig['colorScheme'] }) }));
    case 'textScale': return TEXT_SIZES.map(([v, label]) => ({ label, checked: Math.abs(value.textScale - v) < 0.01, run: () => apply({ textScale: v }) }));
    case 'locale': return LOCALES.map(([v, label]) => ({ label, checked: (value.locale || 'en-US') === v, run: () => apply({ locale: v }) }));
    case 'network': return NETWORKS.map((n) => ({ label: n.name, checked: (value.network ?? 'wifi') === n.id, run: () => apply({ network: n.id }) }));
  }
}

export function FrameworkCanvas() {
  const session = useStore((s) => s.session);
  const exactSession = useStore((s) => s.exactSession);
  const info = useStore((s) => s.project!.framework!);
  const framework = info.framework;
  const trusted = useStore((s) => s.project!.trusted);
  const platform = useStore((s) => s.previewPlatform);
  const viewports = useStore((s) => s.viewports);
  const linked = useStore((s) => s.linked);
  const emulator = useStore((s) => s.emulator);
  const sdk = useStore((s) => s.androidSdk);
  const avds = useStore((s) => s.avds);
  const emulators = useStore((s) => s.emulators);
  const width = useStore((s) => s.sizes.canvas);
  // Followed so the device button's name changes with the virtual devices found.
  useStore((s) => s.avds.length);
  const [zoom, setZoom] = useState<number | null>(null);
  const [fit, setFit] = useState(0.6);
  const stage = useRef<HTMLDivElement>(null);

  const shown: PreviewPlatform[] = platform === 'both' ? ['ios', 'android'] : [platform];
  const both = shown.length > 1;
  // Exact mode: the Android phone is the emulator. Until the SDK and a virtual device are there, the canvas says how to get them.
  const exact = emulator && shown.includes('android') ? emulator : null;
  const exactAvd = exact ? avds.find((a) => a.name === exact) : undefined;
  const setupNeeded = Boolean(exact && sdk && (sdk.problem === 'no-sdk' || sdk.problem === 'no-emulator' || !exactAvd));
  const outer = (p: PreviewPlatform) => {
    const c = viewports[p];
    const landscape = c.orientation === 'landscape';
    const label = both ? 30 : 0;
    if (p === 'android' && exact) {
      if (setupNeeded) return { width: 300, height: 600 + label };
      const { body } = emulatorSize(exactAvd ?? emulators[exact], landscape);
      return { width: body.width + 12, height: body.height + label };
    }
    const spec = deviceSpec(c.device, p);
    const size = screenSize(spec, c.orientation);
    const chin = spec.homeButton ? 176 : 0;
    return { width: size.width + spec.bezel * 2 + (landscape ? chin : 0) + 12, height: size.height + spec.bezel * 2 + (landscape ? 0 : chin) + label };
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
  const isLive = (s: typeof session) => Boolean(s && s.state !== 'stopped' && s.state !== 'failed');
  const live = isLive(session) ? session : null;
  const exactLive = isLive(exactSession) ? exactSession : null;
  const url = live && live.mode === 'preview' ? live.url : undefined;
  const reloadable = canReload();
  const label = frameworkLabel(framework);
  const simulated = shown.filter((p) => !(p === 'android' && exact));

  /** One phone's device and settings. A shared setting changes on both phones; the menu says which are shared. */
  const phoneMenu = (p: PreviewPlatform): MenuItem[] => {
    const c = viewports[p];
    const sim = !(p === 'android' && exact);
    return [
      ...previewItems({ only: p }),
      {},
      ...LINKABLE.map((k) => ({ label: LINKABLE_NAMES[k], note: both && linked[k] ? <em className="not-italic text-tertiary" style={{ flex: 'none' }}>Linked</em> : undefined, items: choices(k, c, (patch) => updateViewport(p, patch)) })),
      {},
      ...(sim
        ? [
            { label: 'Software Keyboard', key: both ? undefined : 'Ctrl+K', checked: c.softwareKeyboard, run: () => updateViewport(p, { softwareKeyboard: !c.softwareKeyboard }) },
            { label: 'Show Touches', checked: c.showTouches, run: () => updateViewport(p, { showTouches: !c.showTouches }) },
            {},
            { label: 'Home', run: () => pressAll('home', p) },
            { label: 'Lock', run: () => pressAll('power', p) },
            ...(p === 'android' ? [{ label: 'Back', run: () => pressAll('back', 'android') }] : []),
          ]
        : [
            { label: 'Home', run: () => void api.invoke('emulator:key', exact!, 'GoHome').catch(() => {}) },
            { label: 'Back', run: () => void api.invoke('emulator:key', exact!, 'GoBack').catch(() => {}) },
            { label: 'Recent Apps', run: () => void api.invoke('emulator:key', exact!, 'AppSwitch').catch(() => {}) },
            {},
            { label: `Stop ${avdLabel(exact!)}`, disabled: !emulators[exact!] || ['stopped', 'failed', 'stopping'].includes(emulators[exact!].phase), run: () => void api.invoke('emulator:stop', exact!).catch((e) => toast(String(e), true)) },
          ]),
    ];
  };

  /** Both phones: each one's device, settings shared or each phone's own, and which settings are shared. */
  const bothMenu = (): MenuItem[] => [
    { label: 'iOS Device', items: previewItems({ only: 'ios' }) },
    { label: 'Android Device', items: previewItems({ only: 'android' }) },
    {},
    ...LINKABLE.map((k): MenuItem => (linked[k]
      ? { label: LINKABLE_NAMES[k], items: choices(k, viewports.ios, (patch) => updateViewport('ios', patch)) }
      : { label: LINKABLE_NAMES[k], items: shown.map((p) => ({ label: NAME[p], items: choices(k, viewports[p], (patch) => updateViewport(p, patch)) })) })),
    {},
    {
      label: 'Link Settings', items: [
        ...LINKABLE.map((k) => ({ label: LINKABLE_NAMES[k], checked: linked[k], run: () => linkSetting([k], !linked[k]) })),
        {},
        { label: 'Link All', disabled: LINKABLE.every((k) => linked[k]), run: () => linkSetting([...LINKABLE], true) },
        { label: 'Unlink All', disabled: LINKABLE.every((k) => !linked[k]), run: () => linkSetting([...LINKABLE], false) },
      ],
    },
    {},
    { label: 'Home', key: 'Ctrl+Shift+H', run: () => { pressAll('home'); if (exact) void api.invoke('emulator:key', exact, 'GoHome').catch(() => {}); } },
    { label: 'Lock', key: 'Ctrl+L', run: () => pressAll('power') },
  ];
  const allLinked = LINKABLE.every((k) => linked[k]);

  const rotate = () => { for (const p of shown) updateViewport(p, { orientation: viewports[p].orientation === 'portrait' ? 'landscape' : 'portrait' }); };
  const screenshot = () => {
    if (simulated.length) pressAll('screenshot');
    if (exact) void api.invoke('emulator:screenshot', exact).then((path) => toast(`Saved “${path.split(/[\\/]/).at(-1)}” to the desktop`)).catch((e) => toast(e instanceof Error ? e.message : String(e), true));
  };

  let body: React.ReactNode;
  // A Flutter page must wait for its own platform's server: on another's, it would take that server's hot reloads from the page there.
  const source = (p: PreviewPlatform) => (!url ? undefined : live!.urls ? (live!.urls[p] ?? (live!.platforms.length > 1 ? undefined : url)) : url);
  const phone = (p: PreviewPlatform) => {
    const name = both ? (p === 'ios' ? 'iOS' : exact ? `Android · ${avdLabel(exact)}` : 'Android') : undefined;
    if (p === 'android' && exact) {
      if (setupNeeded) return <div key="setup" className="emulator-setup-card" style={{ width: 300 * scale, minHeight: 600 * scale }}><EmulatorSetup compact onSimulated={() => chooseEmulator(null)} /></div>;
      return <EmulatorShell key={`emulator-${exact}`} avd={exact} scale={scale} label={name} />;
    }
    const src = source(p);
    return src ? <DeviceShell key={`${p}${live!.id}`} platform={p} url={src} appName={info.name} config={viewports[p]} scale={scale} stage={stage} label={name} /> : null;
  };
  const phones = trusted ? shown.map(phone).filter(Boolean) : [];
  if (!trusted) body = <Empty title="Preview Off">Trust this project to preview it.</Empty>;
  else if (live && live.mode === 'device') body = <Empty title={`Running on ${live.deviceName ?? 'your phone'}`}>Saved changes reach the phone with hot reload.</Empty>;
  else if (phones.length) body = <div className="flex items-start" style={{ gap: GAP * scale }}>{phones}</div>;
  else if (live) body = <Empty title={`Starting ${label}…`}>{live.message ?? 'The first build takes longest.'}</Empty>;
  else body = <Empty title="No Preview"><span>Run the app to preview it as iOS and Android.</span><button type="button" className="button mt-2" onClick={() => void runApp()}>Run</button></Empty>;

  const chip = live ?? exactLive;
  const failed = session?.state === 'failed' ? session : exactSession?.state === 'failed' && !exactLive ? exactSession : null;
  const reloadMs = live?.reloadMs ?? exactLive?.reloadMs;

  return (
    <aside className="canvas" style={{ width }} aria-label="Canvas">
      <div className="canvas-chips">
        {chip && <span className="chip" style={{ background: chip.state === 'running' ? 'var(--success)' : 'var(--capsule)', color: chip.state === 'running' ? '#fff' : undefined }}>{chip.state === 'running' ? 'Running' : chip.state === 'reloading' ? 'Reloading' : 'Starting'}</span>}
        <span className="text-[11px] text-tertiary">{label}</span>
        {exact && <span className="chip" title="The Android phone runs on the Android Emulator">Exact</span>}
        {reloadMs !== undefined && chip && <XcodeTooltip label="Time the last hot reload took"><span className="ml-auto px-1 text-[10px] whitespace-nowrap text-tertiary tabular-nums">{reloadMs} ms</span></XcodeTooltip>}
      </div>
      {failed && <div className="canvas-notice" role="alert"><IssueIcon severity="error" /><span className="flex-1">{failed.message ?? 'The app stopped.'}</span><button type="button" className="button" onClick={() => void runApp()}>Run Again</button></div>}
      <div ref={stage} className="canvas-stage" onWheel={(e) => { if (e.ctrlKey) step(e.deltaY < 0 ? 0.05 : -0.05); }}>{body}</div>
      <div className="canvas-bar">
        <Segmented value={platform} onChange={showPlatforms} options={[['ios', 'iOS', 'Preview as iOS'], ['android', 'Android', 'Preview as Android'], ['both', 'Both', 'Preview as iOS and Android side by side']]} />
        <MenuButton className="tool label-tool device" label="Device" items={() => (both ? bothMenu() : phoneMenu(shown[0]))}><Smartphone size={13} strokeWidth={1.5} aria-hidden /><span className="truncate">{previewName(get())}</span><ChevronDown size={10} /></MenuButton>
        {both && <Tool icon={allLinked ? LinkInterlocked : LinkOff} size={13} label={allLinked ? 'Unlink Settings' : 'Link Settings'} on={allLinked} onClick={() => linkSetting([...LINKABLE], !allLinked)} />}
        <span className="flex-1" />
        <Tool icon={RotateCw} size={13} label="Rotate" disabled={!phones.length} onClick={rotate} />
        <Tool icon={Camera} size={13} label="Save Screen to Desktop" disabled={!phones.length} onClick={screenshot} />
        <i className="bar-sep" />
        <Tool icon={Flame} label="Hot Reload" shortcut="Ctrl+Shift+R" disabled={!reloadable} onClick={() => void hotReload(false)} />
        <Tool icon={RotateCcw} size={13} label="Hot Restart" shortcut="Ctrl+Alt+Shift+R" disabled={!reloadable} onClick={() => void hotReload(true)} />
        <i className="bar-sep" />
        <MenuButton label="Zoom" className="tool label-tool" align="end" items={() => [{ label: 'Zoom to Fit', checked: zoom === null, run: () => setZoom(null) }, {}, { label: 'Zoom In', run: () => step(0.1) }, { label: 'Zoom Out', run: () => step(-0.1) }, {}, ...[0.5, 0.75, 1].map((z) => ({ label: `${z * 100}%`, checked: zoom === z, run: () => setZoom(z) }))]}><span className="tabular-nums">{Math.round(scale * 100)}%</span><ChevronDown size={10} /></MenuButton>
      </div>
    </aside>
  );
}
