import { useEffect, useState } from 'react';
import { UpdateButton } from './Updates';
import { XcodeTooltip } from './Tooltip';
import type { PreviewServerInfo } from '@shared/types';
import { ChevronDown, CircleCheck, Cloud, GitBranch, Laptop, Maximize2, Menu as MenuIcon, Minus, PanelBottom, PanelLeft, PanelRight, Play, Plus, QrCode, Smartphone, Square, Squircle, TabletSmartphone, X } from 'lucide-react';
import { issueCounts, phoneProblem, previews, qr, refreshGit, simulator } from './actions';
import { commands, mainMenu } from './commands';
import { Library } from './Library';
import { api, attempt, FRAMES, get, set, THIS_PC, useStore, type Destination } from './store';
import { previewItems, previewName } from './simulator/picker';
import { ErrorIcon, Icon, MenuButton, Popover, Tool, WarningIcon, type MenuItem } from './ui';

const run = (id: string) => () => { const c = commands[id]; if (!c.enabled || c.enabled()) c.run(); };

function destinations(): MenuItem[] {
  const s = get();
  const pick = (d: Destination): MenuItem => ({ label: d.name, checked: s.destination.kind === d.kind && s.destination.id === d.id, run: () => set({ destination: d }) });
  const ui = previews(s.project);
  const framework = Boolean(s.project?.framework);
  // Flutter and React Native apps run on either kind of phone; Swift apps on iPhones, and SwiftUI previews on any phone.
  const usable = (d: (typeof s.devices)[number]) => Boolean(s.project) && (!phoneProblem(s.project!, d) || Boolean(s.project?.usesSwiftUI));
  // Emulators are listed with the canvas's phones, where they run in exact mode.
  const phones = s.devices.filter((d) => !d.id.startsWith('emulator-'));
  return [
    { title: 'Physical Devices' },
    ...(phones.length
      ? phones.map((d) => ({
          ...pick({ kind: 'device', id: d.id, name: d.name }), icon: <Icon as={Smartphone} />, disabled: !usable(d),
          note: <span className="flex items-center gap-1.5" style={{ flex: 'none' }}>{d.state !== 'ready' && <em className="not-italic text-tertiary">{d.state === 'untrusted' ? 'Not trusted' : d.state === 'limited' ? 'Network preview' : d.state}</em>}<i className={`dot ${d.state === 'ready' ? 'ok' : 'warn'}`} /><b className="usb">{d.connection === 'usb' ? 'USB' : 'Wi-Fi'}</b></span>,
        }))
      : [{ label: 'No devices connected', disabled: true }]),
    ...(framework ? [{}, ...previewItems({ titles: true, checks: s.destination.kind === 'simulator' })] : ui ? [{}, { title: 'Preview Simulators' }, ...FRAMES.map((f) => ({ ...pick(simulator(f.id)), icon: <Icon as={f.id.startsWith('ipad') ? TabletSmartphone : Smartphone} /> }))] : [{}, { title: 'This Computer' }, { ...pick(THIS_PC), icon: <Icon as={Laptop} /> }]),
    ...(s.project?.projectFile ? [{}, { title: 'Remote' }, { ...pick({ kind: 'cloud', id: 'github', name: 'GitHub Actions (macOS)' }), icon: <Icon as={Cloud} /> }] : []),
    {}, { label: 'Manage Devices…', key: 'Ctrl+Shift+2', run: () => set({ dialog: 'devices' }) },
  ];
}

function branchMenu(close: () => void) { return <Branches close={close} />; }
function Branches({ close }: { close: () => void }) {
  const [list, setList] = useState<string[]>([]);
  const [name, setName] = useState('');
  const current = useStore((s) => s.git?.branch);
  useEffect(() => { void api.invoke('git:branches').then((b) => setList(b.local)); }, []);
  const go = async (b: string, create: boolean) => { close(); await attempt(api.invoke('git:checkout', b, create)); void refreshGit(); };
  return (
    <div style={{ width: 220 }}>
      <div className="menu-title">Branches</div>
      <div className="scroll" style={{ maxHeight: 260 }}>{list.map((b) => <button key={b} type="button" className="menu-item" onClick={() => void go(b, false)}><i style={{ width: 12, fontStyle: 'normal' }}>{b === current ? '✓' : ''}</i><Icon as={GitBranch} size={12} /><span>{b}</span></button>)}</div>
      <div className="menu-sep" />
      <form className="flex gap-1 p-1" onSubmit={(e) => { e.preventDefault(); if (name) void go(name, true); }}><input className="field flex-1" placeholder="New branch" aria-label="New branch" value={name} onChange={(e) => setName(e.target.value)} /><button className="button" disabled={!name}>Create</button></form>
    </div>
  );
}

const PROFILES: Record<number, string> = { 1: 'Domain', 2: 'Private', 4: 'Public' };

/** What stands between the phone and the server, most serious first. */
function serverStatus(n: PreviewServerInfo['urls'][number] | undefined, port: number): { level: 'ok' | 'warn' | 'bad'; text: string } {
  if (!n) return { level: 'bad', text: 'This PC isn’t on a network. Join the same Wi-Fi as the phone, or connect the iPhone’s cable and turn on Personal Hotspot.' };
  const at = `http://${n.address}:${port}`;
  const kind = PROFILES[n.profile] ?? 'Private';
  if (!n.reachable) return { level: 'bad', text: `The server isn’t answering on ${at}. Another program may be using port ${port}. Close it and restart WinCode.` };
  if (n.firewall === 'blocked') return { level: 'bad', text: `Windows Firewall is blocking WinCode on ${kind} networks. In Windows Security, choose Firewall & network protection > Allow an app through firewall, then tick ${kind} for WinCode.` };
  if (n.firewall === 'allowed') return { level: 'ok', text: `Server running on ${at}. Windows Firewall allows it on this network.` };
  return { level: 'warn', text: `Server running on ${at}. Make sure Windows Firewall allows WinCode on ${kind} networks.` };
}

/** QR code, address and connection status for opening the preview on a phone. */
function QrContent({ message }: { message?: string }) {
  const server = useStore((s) => s.server);
  const iphone = useStore((s) => s.devices.find((d) => d.platform === 'ios' && d.connection === 'usb'));
  const [pick, setPick] = useState('');
  const [image, setImage] = useState('');
  const [copied, setCopied] = useState(false);
  const options = server?.urls ?? [];
  const shown = options.find((o) => o.address === pick) ?? options[0];
  const url = shown?.url;
  useEffect(() => { void api.invoke('preview:check'); }, []);
  useEffect(() => {
    let live = true;
    setImage('');
    setCopied(false);
    if (url) void api.invoke('preview:qr', url).then((i) => { if (live) setImage(i); });
    return () => { live = false; };
  }, [url]);
  const phones = server?.clients.filter((c) => !c.desktop) ?? [];
  const status = serverStatus(shown, server?.port ?? 0);
  const copy = async () => { if (await attempt(navigator.clipboard.writeText(url!).then(() => true))) setCopied(true); };
  return (
    <div className="grid gap-2 p-2 text-[11px]" style={{ width: 268 }}>
      <b className="text-center text-[13px]">Preview on Device</b>
      {shown && (
        <>
          <div className="grid place-items-center rounded-md bg-white" style={{ height: 220 }}>{image && <img src={image} width={208} height={208} alt="QR code for the preview address" />}</div>
          <select className="field" aria-label="Network" value={shown.address} onChange={(e) => setPick(e.target.value)}>{options.map((o) => <option key={o.address} value={o.address}>{o.label} ({o.address})</option>)}</select>
          <div className="flex items-center gap-1"><input className="field min-w-0 flex-1" readOnly aria-label="Preview address" value={url} onFocus={(e) => e.target.select()} /><button type="button" className="button" onClick={() => void copy()}>{copied ? 'Copied' : 'Copy URL'}</button></div>
          <p className="text-secondary">{message ?? 'Scan with the phone’s camera.'} {shown.usb ? 'While the hotspot is on, Windows may use the phone’s mobile data.' : <>The phone must be on {shown.network ? <b className="font-medium">{shown.network}</b> : 'the same network as this PC'}.</>}</p>
        </>
      )}
      <p role="status" aria-label="Server status" className="flex items-start gap-1.5 rounded-md border border-divider p-1.5"><i className={`dot mt-1 ${status.level}`} style={{ flex: 'none' }} /><span className="min-w-0 select-text break-words">{status.text}</span></p>
      {iphone && !options.some((o) => o.usb) && <p className="flex items-start gap-1.5 rounded-md border border-divider p-1.5"><i className="dot warn mt-1" style={{ flex: 'none' }} /><span>{iphone.name} is plugged in. To preview over the cable, turn on Personal Hotspot.{iphone.state === 'limited' && ' If USB Tethering doesn’t appear, install Apple Devices from the Microsoft Store and tap Trust on the phone.'}</span></p>}
      <p aria-label="Connected clients" className="flex items-center gap-1.5"><i className={`dot ${phones.length ? 'ok' : ''}`} style={{ flex: 'none' }} /><span className="flex-1">{phones.length ? `Connected: ${phones.map((p) => `${p.name} (${p.address})`).join(', ')}` : 'No phones connected yet'}</span><XcodeTooltip label="Disconnect phones and make old links stop working"><button type="button" className="button" onClick={() => void api.invoke('preview:resetLink')}>Reset Link</button></XcodeTooltip></p>
    </div>
  );
}

function QrButton() {
  const [state, setState] = useState<{ rect: DOMRect; message?: string } | null>(null);
  const phones = useStore((s) => s.server?.clients.filter((c) => !c.desktop).length ?? 0);
  useEffect(() => {
    qr.show = (message) => setState({ rect: document.getElementById('qr-button')!.getBoundingClientRect(), message });
    return () => { qr.show = null; };
  }, []);
  return (
    <>
      <XcodeTooltip label="Preview on Device"><button id="qr-button" type="button" className={`tool ${phones ? 'on' : ''}`} aria-label="Preview on Device" onClick={(e) => setState({ rect: e.currentTarget.getBoundingClientRect() })}><Icon as={QrCode} size={15} /></button></XcodeTooltip>
      {state && <Popover anchor={state.rect} align="end" onClose={() => setState(null)}><QrContent message={state.message} /></Popover>}
    </>
  );
}

function LibraryButton() {
  const [rect, setRect] = useState<DOMRect | null>(null);
  return (
    <>
      <XcodeTooltip label="Library" shortcut="Ctrl+Shift+L"><button id="library-button" type="button" className="tool" aria-label="Library" onClick={(e) => setRect(e.currentTarget.getBoundingClientRect())}><Icon as={Plus} size={15} /></button></XcodeTooltip>
      {rect && <Library anchor={rect} onClose={() => setRect(null)} />}
    </>
  );
}

function Activity() {
  const activity = useStore((s) => s.activity);
  const busy = useStore((s) => s.busy);
  const build = useStore((s) => s.buildIssues);
  const lsp = useStore((s) => s.lspIssues);
  const preview = useStore((s) => s.previewIssues);
  const session = useStore((s) => s.sessionIssues);
  const lint = useStore((s) => s.lintIssues);
  const toast = useStore((s) => s.toast);
  const { errors, warnings } = issueCounts({ buildIssues: build, lspIssues: lsp, previewIssues: preview, lintIssues: lint, sessionIssues: session });
  const show = () => set({ navigator: 'issues', navigatorOpen: true });
  return (
    <div className="capsule activity" role="status" aria-label="Activity">
      {!toast && !busy && /Succeeded$/.test(activity) && <CircleCheck size={13} className="text-success" aria-hidden />}{(toast ? toast.error : !busy && /Failed$/.test(activity)) && <ErrorIcon size={12} />}
      <XcodeTooltip label={toast?.text ?? activity}><span className={toast?.error ? 'text-error' : ''}>{toast?.text ?? activity}</span></XcodeTooltip>
      {errors > 0 && <button type="button" className="count error" aria-label={`${errors} errors`} onClick={show}><ErrorIcon size={11} />{errors}</button>}
      {warnings > 0 && <button type="button" className="count warning" aria-label={`${warnings} warnings`} onClick={show}><WarningIcon size={11} />{warnings}</button>}
      {busy && <i className="progress" />}
    </div>
  );
}

export function Toolbar() {
  const project = useStore((s) => s.project);
  const branch = useStore((s) => (s.git?.isRepo ? s.git.branch : ''));
  const destination = useStore((s) => s.destination);
  // The canvas's phones, which the destination names for Flutter and React Native projects.
  const previewing = useStore((s) => (s.project?.framework && s.destination.kind === 'simulator' ? previewName(s) : null));
  const running = useStore((s) => s.running);
  const busy = useStore((s) => s.busy);
  const maximized = useStore((s) => s.window.maximized);
  const nav = useStore((s) => s.navigatorOpen);
  const insp = useStore((s) => s.inspectorOpen);
  const debug = useStore((s) => s.debugOpen);
  const composer = useStore((s) => s.composerOpen);
  return (
    <header className="toolbar" onDoubleClick={(e) => e.target === e.currentTarget && void api.invoke('window:toggleMaximize')}>
      <MenuButton label="Menu" items={mainMenu}><Icon as={MenuIcon} size={15} /></MenuButton>
      {project && (
        <>
          <Tool icon={PanelLeft} label="Hide or Show the Navigator" shortcut="Ctrl+0" on={nav} onClick={run('navigator')} />
          <XcodeTooltip label="Stop" shortcut="Ctrl+."><button type="button" className="tool" aria-label="Stop" disabled={!running && !busy} onClick={run('stop')}><Square size={12} fill="currentColor" /></button></XcodeTooltip>
          <XcodeTooltip label="Run" shortcut="Ctrl+R"><button type="button" className="tool" aria-label="Run" disabled={busy} onClick={run('run')}><Play size={15} fill="currentColor" strokeWidth={1.5} /></button></XcodeTooltip>
          <div className="toolbar-title"><b>{project.name}</b>{branch && <MenuButton className="" label="Branch" content={branchMenu}><Icon as={GitBranch} size={10} />{branch}</MenuButton>}</div>
        </>
      )}
      <div className="flex-1" />
      {project && (
        <>
          <div className="capsule scheme">
            <XcodeTooltip label="Edit Scheme" shortcut="Ctrl+Shift+,"><button type="button" onClick={run('scheme')}><b className="font-medium">{project.name}</b></button></XcodeTooltip>
            <span className="text-tertiary">›</span>
            <MenuButton className="" label="Destination" items={destinations}>{destination.kind === 'device' && <i className="dot ok" />}<Icon as={destination.kind === 'mac' ? Laptop : destination.kind === 'cloud' ? Cloud : Smartphone} size={12} />{previewing ?? destination.name}<ChevronDown size={10} /></MenuButton>
          </div>
          <Activity />
        </>
      )}
      <div className="flex-1" />
      {project && (
        <>
          {project.usesSwiftUI && <QrButton />}
          <LibraryButton />
          <Tool icon={PanelBottom} label="Hide or Show the Debug Area" shortcut="Ctrl+Shift+Y" on={debug} onClick={run('debugArea')} />
          <Tool icon={PanelRight} label="Hide or Show the Inspectors" shortcut="Ctrl+Alt+0" on={insp} onClick={run('inspector')} />
        </>
      )}
      <Tool icon={Squircle} label="Icon Composer" shortcut="Ctrl+Alt+I" on={composer} onClick={run('iconComposer')} />
      <UpdateButton />
      <div className="window-buttons">
        <button type="button" aria-label="Minimize" onClick={() => void api.invoke('window:minimize')}><Minus size={14} strokeWidth={1.2} /></button>
        <button type="button" aria-label={maximized ? 'Restore' : 'Maximize'} onClick={() => void api.invoke('window:toggleMaximize')}>{maximized ? <Maximize2 size={12} strokeWidth={1.3} /> : <Square size={11} strokeWidth={1.4} />}</button>
        <button type="button" aria-label="Close" onClick={() => void api.invoke('window:close')}><X size={15} strokeWidth={1.2} /></button>
      </div>
    </header>
  );
}
