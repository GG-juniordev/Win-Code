// Running the app on a phone: the run's steps and what to do next, pairing Android phones over Wi-Fi, and what an
// iPhone needs from this PC, GitHub and Apple.
import { useEffect, useState } from 'react';
import { Check as CheckIcon, Circle, LoaderCircle, Minus, X } from 'lucide-react';
import type { DeployAction, DeployRun, DeployStep, IosSetup, OtaLink, PairingState } from '@shared/deploy';
import { api, attempt, set, toast, useStore } from './store';
import { Empty, Icon, Modal, Row, Section, Segmented } from './ui';

const close = () => set({ dialog: null });
/** An error from the main process, without Electron's wrapping. */
const cleanError = (e: unknown) => String((e as Error)?.message ?? e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');

// MARK: A run's progress

function StepIcon({ status }: { status: DeployStep['status'] }) {
  if (status === 'done') return <Icon as={CheckIcon} size={14} className="text-success" />;
  if (status === 'running') return <Icon as={LoaderCircle} size={14} className="spin text-accent" />;
  if (status === 'failed') return <Icon as={X} size={14} className="text-error" />;
  if (status === 'skipped') return <Icon as={Minus} size={14} className="text-tertiary" />;
  return <Icon as={Circle} size={10} className="text-tertiary" />;
}

export function Steps({ run }: { run: DeployRun }) {
  return (
    <ol className="deploy-steps" aria-label="Steps">
      {run.steps.map((s) => (
        <li key={s.id} data-status={s.status} aria-label={`${s.label}: ${s.status}`}>
          <span className="deploy-icon"><StepIcon status={s.status} /></span>
          <span className="min-w-0"><span className={s.status === 'pending' ? 'text-tertiary' : ''}>{s.label}</span>{s.detail && <span className="deploy-detail select-text">{s.detail}</span>}</span>
        </li>
      ))}
    </ol>
  );
}

const actionLabel = (a: DeployAction): string => {
  switch (a.kind) {
    case 'open-with': return a.label;
    case 'show-file': return 'Show in Explorer';
    case 'signing-setup': return 'Set Up Signing…';
    case 'prebuild': return 'Make the Android Folder';
    case 'uninstall': return 'Uninstall the Old App';
    case 'open-url': return a.label;
    case 'install-tools': return 'Download libimobiledevice';
  }
};

export async function runAction(run: DeployRun, a: DeployAction) {
  if (a.kind === 'signing-setup') { set({ dialog: 'devices', devicesPane: 'iphone' }); return; }
  if (a.kind === 'open-url' && a.url === 'wincode:cloud') { set({ dialog: 'cloud' }); return; }
  if (a.kind === 'install-tools') {
    toast('Downloading libimobiledevice…');
    if (await attempt(api.invoke('ios:installTool', 'libimobiledevice'))) { toast('libimobiledevice is installed.'); void attempt(api.invoke('deploy:run', run.deviceId, run.ipa ? { ipa: run.ipa } : undefined)); }
    return;
  }
  await attempt(api.invoke('deploy:action', run.id, a));
}

export function DeployDialog() {
  const run = useStore((s) => s.deploy);
  const [ota, setOta] = useState<OtaLink | null>(null);
  const [sharing, setSharing] = useState(false);
  useEffect(() => api.on('ios:otaEnded', ({ message }) => { setOta(null); toast(message); }), []);
  if (!run) return <Modal title="Run on Device" width={520}><Empty>Choose a phone in the toolbar, then click Run.</Empty></Modal>;
  const share = async () => {
    setSharing(true);
    const link = await attempt(api.invoke('ios:ota', run.ipa!));
    setSharing(false);
    if (link) setOta(link);
  };
  const running = run.state === 'running';
  const signedIpa = run.platform === 'ios' && run.ipa && run.steps.find((s) => s.id === 'verify')?.status === 'done' && !/not signed/.test(run.steps.find((s) => s.id === 'verify')?.detail ?? '');
  return (
    <Modal title={`Run on ${run.deviceName}`} width={560} onClose={() => { if (ota) void api.invoke('ios:otaStop'); close(); }} footer={<>
      <span className="flex-1" />
      {running && <button type="button" className="button" onClick={() => void api.invoke('deploy:cancel', run.id)}>Stop</button>}
      {!running && <button type="button" className="button" onClick={() => void attempt(api.invoke('deploy:run', run.deviceId, run.ipa && run.steps[1]?.id === 'verify' ? { ipa: run.ipa } : undefined))}>Run Again</button>}
      <button type="button" className="button primary" onClick={() => { if (ota) void api.invoke('ios:otaStop'); close(); }}>{running ? 'Hide' : 'Done'}</button>
    </>}>
      <div className="p-4">
        <Steps run={run} />
        {run.message && <p role={run.state === 'failed' ? 'alert' : 'status'} className={`deploy-message select-text ${run.state === 'failed' ? 'text-error' : ''}`}>{run.message}</p>}
        {(run.actions.length > 0 || signedIpa) && (
          <div className="mt-3 flex flex-wrap gap-2">
            {run.actions.map((a, i) => <button key={i} type="button" className={`button ${i === 0 ? 'primary' : ''}`} onClick={() => void runAction(run, a)}>{actionLabel(a)}</button>)}
            {signedIpa && !ota && <button type="button" className="button" disabled={sharing} onClick={() => void share()}>{sharing ? 'Opening a Link…' : 'Install Over the Internet…'}</button>}
          </div>
        )}
        {ota && (
          <div className="deploy-ota">
            <img src={ota.qr} alt="Install link QR code" width={150} height={150} />
            <div className="min-w-0">
              <b>Scan with the iPhone’s Camera</b>
              <p className="text-secondary">Opens an install page. The link works for one install, until {new Date(ota.expiresAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}.</p>
              <code className="select-text break-all text-[11px]">{ota.url}</code>
              <div className="mt-2"><button type="button" className="button" onClick={() => { void api.invoke('ios:otaStop'); setOta(null); }}>Stop Sharing</button></div>
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
}

// MARK: Pairing Android phones

export function PairAndroid() {
  const [mode, setMode] = useState<'qr' | 'code'>('qr');
  const [state, setState] = useState<PairingState & { error?: string }>({ phase: 'idle' });
  const [address, setAddress] = useState('');
  const [code, setCode] = useState('');
  const [connect, setConnect] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const off = api.on('android:pairing', setState);
    return () => { off(); void api.invoke('android:pairCancel'); };
  }, []);
  useEffect(() => {
    if (mode === 'qr') void attempt(api.invoke('android:pairQr')).then((s) => s && setState(s));
    else { void api.invoke('android:pairCancel'); setState({ phase: 'idle' }); }
  }, [mode]);
  // Errors show here rather than in the toolbar, which the welcome window doesn't have.
  const failed = (e: unknown) => setState((s) => ({ ...s, phase: s.phase === 'connecting' ? 'connecting' : 'failed', error: cleanError(e) }));
  const pair = async () => {
    setBusy(true);
    try { setState(await api.invoke('android:pairCode', address, code)); } catch (e) { failed(e); } finally { setBusy(false); }
  };
  const join = async () => {
    setBusy(true);
    try { await api.invoke('android:connect', connect); setState({ phase: 'paired', address: connect, message: `Connected to ${connect}.` }); } catch (e) { failed(e); } finally { setBusy(false); }
  };
  return (
    <Section title="Pair an Android Phone over Wi-Fi">
      <p className="text-secondary">The phone and this PC must be on the same Wi-Fi. On the phone, turn on Developer options › Wireless debugging (Android 11 or later).</p>
      <div className="my-2"><Segmented value={mode} onChange={setMode} options={[['qr', 'QR Code'], ['code', 'Pairing Code']]} /></div>
      {mode === 'qr' && (
        <div className="flex items-start gap-3">
          {state.qr && state.phase === 'waiting' ? <img src={state.qr} alt="Pairing QR code" width={150} height={150} className="rounded bg-white p-1" /> : <div style={{ width: 150, height: 150 }} className="grid place-items-center rounded border border-divider">{state.phase === 'paired' ? <Icon as={CheckIcon} size={28} className="text-success" /> : <Icon as={LoaderCircle} size={20} className="spin" />}</div>}
          <div className="min-w-0">
            <p role="status" className={state.phase === 'failed' ? 'text-error' : ''}>{state.message ?? 'Making a code…'}</p>
            {state.name && state.phase === 'waiting' && <p className="mt-1 text-[11px] text-tertiary">This PC appears to the phone as <span className="select-text" data-testid="pairing-name">{state.name}</span>.</p>}
            {(state.phase === 'failed' || state.phase === 'paired') && <button type="button" className="button mt-2" onClick={() => void attempt(api.invoke('android:pairQr')).then((s) => s && setState(s))}>Pair Another Phone</button>}
          </div>
        </div>
      )}
      {mode === 'code' && (
        <div className="grid gap-2">
          <p className="text-secondary">Tap Pair device with pairing code. Enter the address and code the phone shows.</p>
          <Row name="Address"><input className="field" aria-label="Pairing address" placeholder="192.168.1.20:37099" value={address} onChange={(e) => setAddress(e.target.value)} /></Row>
          <Row name="Code"><input className="field" aria-label="Pairing code" placeholder="123456" inputMode="numeric" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} /></Row>
          <div className="pl-[86px]"><button type="button" className="button primary" disabled={busy || !address || code.length !== 6} onClick={() => void pair()}>Pair</button></div>
          {state.phase === 'connecting' && (
            <>
              <p role="status">{state.message}</p>
              <Row name="Connect"><input className="field" aria-label="Connect address" placeholder="192.168.1.20:41235" value={connect} onChange={(e) => setConnect(e.target.value)} /></Row>
              <div className="pl-[86px]"><button type="button" className="button primary" disabled={busy || !connect} onClick={() => void join()}>Connect</button></div>
            </>
          )}
          {state.phase === 'paired' && <p role="status" className="text-success">{state.message}</p>}
          {state.error && <p role="alert" className="text-error">{state.error}</p>}
        </div>
      )}
    </Section>
  );
}

// MARK: iPhone setup

function Item({ ok, optional, title, detail, children }: { ok: boolean; optional?: boolean; title: string; detail: string; children?: React.ReactNode }) {
  return (
    <div className="flex items-start gap-2 py-1" aria-label={`${title}: ${ok ? 'ready' : 'not set up'}`}>
      <i className={`dot mt-1 ${ok ? 'ok' : optional ? '' : 'warn'}`} />
      <span className="min-w-0 flex-1"><b className="font-medium">{title}</b><br /><span className="select-text break-words text-[11px] text-secondary">{detail}</span></span>
      {children}
    </div>
  );
}

export function IphoneSetup() {
  const [setup, setSetup] = useState<IosSetup | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [issuer, setIssuer] = useState('');
  const [keyId, setKeyId] = useState('');
  const [error, setError] = useState<string | null>(null);
  /** Runs a request, showing its error here: the welcome window has no toolbar for toasts. */
  const call = async <T,>(p: Promise<T>): Promise<T | undefined> => { setError(null); try { return await p; } catch (e) { setError(cleanError(e)); return undefined; } };
  const load = () => void call(api.invoke('ios:setup')).then((s) => s && setSetup(s));
  useEffect(load, []);
  if (!setup) return <Section title="iPhone Setup"><p className="text-secondary">Checking…</p></Section>;
  const install = async (tool: 'libimobiledevice' | 'pymobiledevice3' | 'cloudflared') => {
    setBusy(tool);
    const s = await call(api.invoke('ios:installTool', tool));
    setBusy(null);
    if (s) { setSetup(s); toast(`${tool} is installed.`); }
  };
  const save = async () => {
    setBusy('signing');
    const s = await call(api.invoke('ios:signingSetup', issuer, keyId));
    setBusy(null);
    if (s) { toast('Signing is set up. WinCode makes the certificate and profile on the next run.'); load(); }
  };
  const s = setup.signing;
  return (
    <Section title="iPhone Setup">
      {error && <p role="alert" className="select-text pb-1 text-error">{error}</p>}
      <Item ok={setup.usbmuxd} title="Apple device service" detail={setup.usbmuxd ? 'Running. libimobiledevice reaches the iPhone through it.' : 'Install Apple Devices from the Microsoft Store and open it once, then tap Trust on the iPhone.'}>
        {!setup.usbmuxd && <button type="button" className="button" onClick={() => void api.invoke('app:openExternal', 'ms-windows-store://pdp/?productid=9NP83LWLPZ9K')}>Get Apple Devices</button>}
      </Item>
      <Item ok={Boolean(setup.libimobiledevice || setup.pymobiledevice3)} title="Installer" detail={setup.libimobiledevice ? `libimobiledevice: ${setup.libimobiledevice}` : setup.pymobiledevice3 ? `pymobiledevice3: ${setup.pymobiledevice3}` : 'libimobiledevice installs apps over USB. WinCode downloads a pinned Windows build (8 MB).'}>
        {!setup.libimobiledevice && <button type="button" className="button" disabled={Boolean(busy)} onClick={() => void install('libimobiledevice')}>{busy === 'libimobiledevice' ? 'Downloading…' : 'Download'}</button>}
        {!setup.libimobiledevice && !setup.pymobiledevice3 && setup.python && <button type="button" className="button" disabled={Boolean(busy)} onClick={() => void install('pymobiledevice3')}>{busy === 'pymobiledevice3' ? 'Installing…' : 'Use pymobiledevice3'}</button>}
      </Item>
      <Item ok={!setup.cloudProblem} title={setup.cloudProvider === 'eas' ? 'EAS Build' : 'GitHub Actions'} detail={setup.cloudProblem ?? (setup.cloudProvider === 'eas' ? 'Builds this Expo app on Expo’s Macs.' : 'Builds the app on a GitHub Mac from the last pushed commit.')}>
        {setup.cloudProblem && setup.cloudProvider === 'github' && <button type="button" className="button" onClick={() => set({ dialog: 'cloud' })}>Set Up…</button>}
      </Item>
      <Item ok={s.configured} title="Signing" detail={s.configured ? `App Store Connect key ${s.keyId}${s.teamId ? ` · team ${s.teamId}` : ''}. WinCode makes a development certificate and a profile with your iPhones, and adds them to the repository’s secrets.` : 'Without a key, WinCode builds an unsigned app to install with Sideloadly or AltServer. With one (a paid Apple Developer account), it signs and installs the app itself.'}>
        {s.configured && <button type="button" className="button" onClick={() => void call(api.invoke('ios:signingClear')).then(load)}>Remove Key</button>}
      </Item>
      {!s.configured && (
        <div className="grid gap-1.5 pb-2 pl-4">
          <p className="text-[11px] text-secondary">In App Store Connect › Users and Access › Integrations, create a key with the Admin role and download its .p8 file. WinCode keeps it encrypted for your Windows account.</p>
          <Row name="Issuer ID"><input className="field" aria-label="Issuer ID" placeholder="57246542-96fe-1a63-e053-0824d011072a" value={issuer} onChange={(e) => setIssuer(e.target.value)} /></Row>
          <Row name="Key ID"><input className="field" aria-label="Key ID" placeholder="2X9R4HXF34" value={keyId} onChange={(e) => setKeyId(e.target.value.toUpperCase())} /></Row>
          <div className="pl-[86px]"><button type="button" className="button primary" disabled={!issuer || !keyId || busy === 'signing' || !s.encryptionAvailable} onClick={() => void save()}>{busy === 'signing' ? 'Checking the Key…' : 'Choose the .p8 File…'}</button></div>
        </div>
      )}
      <Item ok={Boolean(setup.sideloadly || setup.altserver)} optional title="Sideloadly or AltServer" detail={setup.sideloadly || setup.altserver ? `Found ${[setup.sideloadly && 'Sideloadly', setup.altserver && 'AltServer'].filter(Boolean).join(' and ')}, for apps that aren’t signed.` : 'Optional: they install unsigned apps with a free Apple ID, for 7 days at a time.'}>
        {!setup.sideloadly && !setup.altserver && <button type="button" className="button" onClick={() => void api.invoke('app:openExternal', 'https://sideloadly.io/')}>Get Sideloadly</button>}
      </Item>
      <Item ok={Boolean(setup.cloudflared)} optional title="Install over the internet" detail={setup.cloudflared ? 'cloudflared opens a temporary HTTPS link for signed apps.' : 'Optional: cloudflared opens a temporary HTTPS link, so a signed app installs from a QR code without a cable.'}>
        {!setup.cloudflared && <button type="button" className="button" disabled={Boolean(busy)} onClick={() => void install('cloudflared')}>{busy === 'cloudflared' ? 'Downloading…' : 'Download'}</button>}
      </Item>
    </Section>
  );
}
