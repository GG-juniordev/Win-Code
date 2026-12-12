// A simulated phone on the canvas: the device's body and buttons, drawn here, around a native screen the main process
// places over the gap. The screen runs the app with real touch, the keyboard and the phone's system bars.
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { deviceSpec, screenSize, type HardwareButton } from '@shared/deviceSpecs';
import type { PreviewPlatform } from '@shared/frameworks';
import type { HardwareAction, Rect, ViewportConfig } from '@shared/viewport';
import { api } from '../store';
import { covered, registerViewport, unregisterViewport } from './viewports';

const LABELS: Record<HardwareButton['kind'], string> = { power: 'Side Button', volumeUp: 'Volume Up', volumeDown: 'Volume Down', action: 'Action Button' };
const ANDROID_LABELS: Record<HardwareButton['kind'], string> = { power: 'Power', volumeUp: 'Volume Up', volumeDown: 'Volume Down', action: 'Action Button' };

export function DeviceShell({ platform, url, appName, config, scale, label, stage }: {
  platform: PreviewPlatform;
  url: string;
  appName: string;
  config: ViewportConfig;
  scale: number;
  label?: string;
  /** The scrolling part of the canvas: a screen partly outside it hides behind a picture, as a native view cannot be clipped. */
  stage: React.RefObject<HTMLElement | null>;
}) {
  const screen = useRef<HTMLDivElement>(null);
  const [id, setId] = useState<string | null>(null);
  const [snapshot, setSnapshot] = useState<string | null>(null);
  const [nudge, setNudge] = useState(0);
  const frozen = useRef(false);
  const opened = useRef({ url, config });
  opened.current = { url, config };

  const spec = deviceSpec(config.device, platform);
  const { width, height } = screenSize(spec, config.orientation);
  const landscape = config.orientation === 'landscape';
  const bezel = spec.bezel;
  const chin = spec.homeButton ? 88 : 0;
  const body = landscape ? { width: width + bezel * 2 + chin * 2, height: height + bezel * 2 } : { width: width + bezel * 2, height: height + bezel * 2 + chin * 2 };
  const s = (n: number) => n * scale;

  // The screen opens once and lives as long as the shell. Device, orientation and URL changes reach it as configuration.
  useEffect(() => {
    let mine: string | null = null;
    let gone = false;
    void api.invoke('viewport:open', { url: opened.current.url, config: opened.current.config, appName }).then((v) => {
      if (gone) { void api.invoke('viewport:close', v); return; }
      mine = v;
      registerViewport(v, platform, () => setNudge((n) => n + 1));
      setId(v);
    });
    return () => { gone = true; if (mine) { unregisterViewport(mine); void api.invoke('viewport:close', mine); } };
  }, [platform]);

  const configKey = JSON.stringify(config);
  const applied = useRef({ configKey, url });
  useEffect(() => {
    if (!id || (applied.current.configKey === configKey && applied.current.url === url)) return;
    applied.current = { configKey, url };
    void api.invoke('viewport:configure', id, { ...config, url, appName }).catch(() => {});
  }, [id, configKey, url, appName]);

  // Follows the screen gap wherever the canvas moves it, and hides the native screen while IDE menus cover it.
  useLayoutEffect(() => {
    if (!id) return;
    let last = '';
    let raf = 0;
    const tick = () => {
      raf = requestAnimationFrame(tick);
      const el = screen.current;
      if (!el) return;
      const r = el.getBoundingClientRect();
      const rect: Rect = { x: r.left, y: r.top, width: r.width, height: r.height };
      const key = `${Math.round(rect.x)},${Math.round(rect.y)},${Math.round(rect.width)},${Math.round(rect.height)},${scale}`;
      if (key !== last) { last = key; void api.invoke('viewport:place', id, rect, scale).catch(() => {}); }
      const hide = covered(rect, stage.current?.getBoundingClientRect() ?? null) || document.visibilityState === 'hidden';
      if (hide !== frozen.current) {
        frozen.current = hide;
        void api.invoke('viewport:freeze', id, hide).then((picture) => { if (hide && frozen.current) setSnapshot(picture); }).catch(() => {});
        if (!hide) setSnapshot(null);
      }
    };
    tick();
    return () => cancelAnimationFrame(raf);
  }, [id, scale, stage]);

  const press = (action: HardwareAction) => { if (id) void api.invoke('viewport:hardware', id, action).catch(() => {}); };

  const button = (b: HardwareButton) => {
    const along = s(b.top);
    const length = s(b.length);
    const thick = s(4);
    // Turned on its side with the top to the left, the phone's left edge is at the bottom.
    const style: React.CSSProperties = landscape
      ? { left: along + (spec.homeButton ? s(chin) : 0), width: length, height: thick, [b.side === 'left' ? 'bottom' : 'top']: -thick + 1 }
      : { top: along + (spec.homeButton ? s(chin) : 0), height: length, width: thick, [b.side === 'left' ? 'left' : 'right']: -thick + 1 };
    const name = (platform === 'ios' ? LABELS : ANDROID_LABELS)[b.kind];
    return <button key={b.kind} type="button" className="device-button" style={style} aria-label={name} title={name} onClick={() => press(b.kind)} />;
  };

  const screenStyle: React.CSSProperties = landscape
    ? { left: s(bezel + chin), top: s(bezel), width: s(width), height: s(height) }
    : { left: s(bezel), top: s(bezel + chin), width: s(width), height: s(height) };
  const homeStyle: React.CSSProperties = landscape
    ? { right: s(chin / 2 - 28), top: s(body.height / 2 - 28), width: s(56), height: s(56) }
    : { left: s(body.width / 2 - 28), bottom: s(chin / 2 - 28), width: s(56), height: s(56) };

  return (
    <div className="flex flex-col items-center" style={{ gap: s(14) }}>
      {label && <span className="text-[11px] text-secondary">{label}</span>}
      <div
        key={nudge}
        className={`device ${platform} ${nudge ? 'nudge' : ''}`}
        data-device={spec.id}
        style={{ width: s(body.width), height: s(body.height), borderRadius: s(spec.radius + bezel), margin: `0 ${s(6)}px` }}
      >
        <div className="device-inner" style={{ inset: s(3), borderRadius: s(spec.radius + bezel - 3) }} />
        {spec.buttons.map(button)}
        <div ref={screen} className={`device-screen ${config.colorScheme}`} data-viewport={id ?? ''} style={{ ...screenStyle, borderRadius: s(spec.homeButton ? 0 : spec.radius) }}>
          {/* The launch screen, until the app's page starts and its native view covers this. */}
          <div className="device-launch" role="status" aria-label={`Starting ${appName}`}><span className="spinner" style={{ width: s(26), height: s(26) }} /></div>
          {snapshot && <img src={snapshot} alt="" draggable={false} />}
        </div>
        {spec.homeButton && <button type="button" className="device-home" style={homeStyle} aria-label="Home" title="Home (Ctrl+Shift+H)" onClick={() => press('home')} />}
      </div>
    </div>
  );
}
