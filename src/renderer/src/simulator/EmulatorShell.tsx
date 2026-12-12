// The Android phone in exact mode: an Android Emulator virtual device, its screen mirrored into the device frame.
// Touches, typing and the side buttons go to the emulator; the canvas's settings reach it through adb.
import { useEffect, useRef, useState } from 'react';
import type { EmulatorFrame, EmulatorKey } from '@shared/emulator';
import { bootEmulator } from '../actions';
import { api, useStore } from '../store';
import { onFrame } from './emulators';

const BEZEL = 16;
const RADIUS = 42;
/** Side buttons, as on a Pixel, as fractions of the phone's height. */
const BUTTONS: { key: EmulatorKey; label: string; top: number; length: number }[] = [
  { key: 'Power', label: 'Power', top: 0.23, length: 0.06 },
  { key: 'AudioVolumeUp', label: 'Volume Up', top: 0.33, length: 0.06 },
  { key: 'AudioVolumeDown', label: 'Volume Down', top: 0.395, length: 0.06 },
];
const KEYS: Record<string, EmulatorKey> = { Backspace: 'Backspace', Enter: 'Enter', Tab: 'Tab', Delete: 'Delete', ArrowLeft: 'ArrowLeft', ArrowRight: 'ArrowRight', ArrowUp: 'ArrowUp', ArrowDown: 'ArrowDown', Escape: 'GoBack' };

/** The phone's size in density-independent points, as the canvas lays phones out. */
export function emulatorSize(avd: { width: number; height: number; density: number } | undefined, landscape: boolean) {
  const d = (avd?.density ?? 420) / 160;
  const w = Math.round((avd?.width ?? 1080) / d);
  const h = Math.round((avd?.height ?? 2400) / d);
  const screen = landscape ? { width: h, height: w } : { width: w, height: h };
  return { screen, body: { width: screen.width + BEZEL * 2, height: screen.height + BEZEL * 2 } };
}

export function EmulatorShell({ avd: name, scale, label }: { avd: string; scale: number; label?: string }) {
  const avd = useStore((s) => s.avds.find((a) => a.name === name));
  const state = useStore((s) => s.emulators[name]);
  const config = useStore((s) => s.viewports.android);
  const session = useStore((s) => s.exactSession);
  const canvas = useRef<HTMLCanvasElement>(null);
  const picture = useRef<HTMLCanvasElement | null>(null);
  const [now, setNow] = useState(Date.now());
  const landscape = config.orientation === 'landscape';
  const { screen, body } = emulatorSize(avd ?? state, landscape);
  const s = (n: number) => n * scale;
  const ready = state?.phase === 'ready';
  const busy = state && ['starting', 'booting', 'stopping'].includes(state.phase);

  // Time since it started, while it boots: a cold boot takes a minute or two.
  useEffect(() => { if (!busy) return; const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, [busy]);

  // The settings the canvas shares with the iPhone, on the emulator.
  const settings = JSON.stringify({ orientation: config.orientation, colorScheme: config.colorScheme, textScale: config.textScale, locale: config.locale, network: config.network });
  useEffect(() => { if (ready) void api.invoke('emulator:settings', name, JSON.parse(settings)).catch(() => {}); }, [ready, name, settings]);

  // Pictures at the size drawn, in device pixels.
  const across = Math.round(s(landscape ? screen.height : screen.width) * devicePixelRatio);
  useEffect(() => {
    if (!ready) return;
    void api.invoke('emulator:mirror', name, across).catch(() => {});
    return () => { void api.invoke('emulator:mirror', name, 0).catch(() => {}); };
  }, [ready, name, across]);

  useEffect(() => onFrame(name, (f: EmulatorFrame) => {
    const out = canvas.current;
    if (!out) return;
    const src = (picture.current ??= document.createElement('canvas'));
    if (src.width !== f.width || src.height !== f.height) { src.width = f.width; src.height = f.height; }
    src.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(f.data.buffer as ArrayBuffer, f.data.byteOffset, f.data.byteLength), f.width, f.height), 0, 0);
    const ctx = out.getContext('2d')!;
    const turned = f.width < f.height && out.width > out.height;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    // Turned sideways, Android draws upright for the person holding the phone, which is a quarter turn on its panel.
    if (turned) { ctx.translate(0, out.height); ctx.rotate(-Math.PI / 2); ctx.drawImage(src, 0, 0, out.height, out.width); }
    else ctx.drawImage(src, 0, 0, out.width, out.height);
  }), [name]);

  /** Where a pointer is, as a fraction of the panel upright, which is how the emulator takes touches. */
  const at = (e: React.PointerEvent) => {
    const r = e.currentTarget.getBoundingClientRect();
    const dx = (e.clientX - r.left) / r.width;
    const dy = (e.clientY - r.top) / r.height;
    return landscape ? { x: 1 - dy, y: dx } : { x: dx, y: dy };
  };
  const touch = (phase: 'down' | 'move' | 'up', e: React.PointerEvent) => { void api.invoke('emulator:touch', name, { phase, ...at(e) }).catch(() => {}); };
  const key = (k: EmulatorKey) => { void api.invoke('emulator:key', name, k).catch(() => {}); };
  const onKey = (e: React.KeyboardEvent) => {
    // Shortcuts with Ctrl or Alt are the IDE's.
    if (e.ctrlKey || e.altKey || e.metaKey) return;
    if (KEYS[e.key]) { e.preventDefault(); key(KEYS[e.key]); }
    else if (e.key.length === 1) { e.preventDefault(); void api.invoke('emulator:type', name, e.key).catch(() => {}); }
  };

  const screenStyle: React.CSSProperties = { left: s(BEZEL), top: s(BEZEL), width: s(screen.width), height: s(screen.height), borderRadius: s(RADIUS) };
  const title = avd?.displayName ?? state?.displayName ?? name.replace(/_/g, ' ');
  let overlay: React.ReactNode = null;
  if (!state || state.phase === 'stopped' || state.phase === 'failed') {
    overlay = (
      <div className="emulator-idle">
        <b>{title}</b>
        {state?.phase === 'failed' ? <p role="alert">{state.message}</p> : <p>Android Emulator{avd ? ` · API ${avd.api}` : ''}</p>}
        <button type="button" className="button" onClick={() => void bootEmulator(name)}>{state?.phase === 'failed' ? 'Try Again' : 'Start'}</button>
      </div>
    );
  } else if (busy) {
    overlay = <div className="emulator-idle" role="status" aria-label={state.message ?? 'Starting'}><span className="spinner" style={{ width: s(26), height: s(26) }} /><p>{state.message}</p>{state.phase !== 'stopping' && <p className="tabular-nums">{Math.max(0, Math.round((now - state.startedAt) / 1000))} s</p>}</div>;
  }
  const building = ready && session && session.state === 'starting';

  return (
    <div className="flex flex-col items-center" style={{ gap: s(14) }}>
      {label && <span className="text-[11px] text-secondary">{label}</span>}
      <div className="device android emulator" data-avd={name} style={{ width: s(body.width), height: s(body.height), borderRadius: s(RADIUS + BEZEL), margin: `0 ${s(6)}px` }}>
        <div className="device-inner" style={{ inset: s(3), borderRadius: s(RADIUS + BEZEL - 3) }} />
        {BUTTONS.map((b) => {
          const along = s(b.top * body.height);
          const length = s(b.length * body.height);
          const thick = s(4);
          const style: React.CSSProperties = landscape ? { left: along, width: length, height: thick, top: -thick + 1 } : { top: along, height: length, width: thick, right: -thick + 1 };
          return <button key={b.key} type="button" className="device-button" style={style} aria-label={b.label} title={b.label} disabled={!ready} onClick={() => key(b.key)} />;
        })}
        <div className="device-screen emulator-screen" style={screenStyle}>
          <canvas
            ref={canvas} width={Math.round(s(screen.width) * devicePixelRatio)} height={Math.round(s(screen.height) * devicePixelRatio)}
            tabIndex={0} aria-label={`${title} screen`} data-ready={ready ? 'true' : 'false'}
            onPointerDown={(e) => { if (!ready) return; e.currentTarget.setPointerCapture(e.pointerId); e.currentTarget.focus(); touch('down', e); }}
            onPointerMove={(e) => { if (ready && e.buttons) touch('move', e); }}
            onPointerUp={(e) => { if (ready) touch('up', e); }}
            onPointerCancel={(e) => { if (ready) touch('up', e); }}
            onKeyDown={onKey}
          />
          {overlay}
          {building && <div className="emulator-building" role="status">{session.message ?? 'Building…'}</div>}
        </div>
      </div>
    </div>
  );
}
