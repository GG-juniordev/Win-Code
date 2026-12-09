// Video playback for VideoPlayer and AVPlayer, and files the app ships in its bundle.
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { Symbol as Glyph } from './symbols';
import { Obj, type CallArg } from './values';

/** What an AVPlayer is doing, shared by every VideoPlayer that shows it. */
export interface Playback { src: string; seek: number; at: number; loop: boolean; time: number; ended: boolean }
export const playback = (p: Obj): Playback => p.f.$;
export const NOT_MEDIA = Symbol('not media');

export function makePlayer(src: string | null, loop = false) {
  return new Obj('AVPlayer', { isMuted: false, volume: 1, rate: 0, $: { src: src ?? '', seek: 0, at: 0, loop, time: 0, ended: false } satisfies Playback });
}

/** AVPlayer's methods. `changed` redraws the views that show it. */
export function playerMethod(p: Obj, name: string, args: CallArg[], seconds: (v: any) => number, changed: () => void): any {
  const s = playback(p);
  switch (name) {
    case 'play': p.f.rate = 1; s.ended = false; changed(); return undefined;
    case 'pause': p.f.rate = 0; changed(); return undefined;
    case 'seek': s.at = seconds(args[0]?.v); s.time = s.at; s.seek++; changed(); return undefined;
    case 'currentTime': return s.time;
    case 'replaceCurrentItem': s.src = args[0]?.v?.f?.url ?? ''; s.seek++; s.at = 0; changed(); return undefined;
  }
  return NOT_MEDIA;
}

/** Reads a small file from the app's bundle, for Data(contentsOf:) and String(contentsOf:). */
export function readBundle(url: string): string | null {
  const x = new XMLHttpRequest();
  x.open('GET', url, false);
  x.overrideMimeType('text/plain; charset=x-user-defined');
  try { x.send(); } catch { return null; }
  if (x.status !== 200) return null;
  let bytes = '';
  for (let i = 0; i < x.responseText.length; i++) bytes += String.fromCharCode(x.responseText.charCodeAt(i) & 255);
  return bytes;
}

const clock = (t: number) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;

/** The picture of an AVPlayer, letterboxed like iOS, with the system controls when it can be touched. */
export function Video({ player, playing, muted, volume, controls, style, onPlay, onEnded }: { player: Playback; playing: boolean; muted: boolean; volume: number; controls: boolean; style: CSSProperties; onPlay: (on: boolean) => void; onEnded: () => void }) {
  const ref = useRef<HTMLVideoElement>(null);
  const [shown, setShown] = useState(false);
  const [failed, setFailed] = useState(false);
  const [, tick] = useState(0);
  const hide = useRef(0);
  useEffect(() => {
    const v = ref.current!;
    v.muted = muted;
    v.volume = Math.max(0, Math.min(1, volume));
    if (playing && v.paused) v.play().catch(() => { if (!v.muted) { v.muted = true; v.play().catch(() => {}); } });
    if (!playing && !v.paused) v.pause();
  });
  useEffect(() => { const v = ref.current!; if (player.seek) v.currentTime = player.at; }, [player.seek]);
  useEffect(() => { setFailed(false); }, [player.src]);
  const peek = () => { setShown(true); clearTimeout(hide.current); hide.current = window.setTimeout(() => setShown(false), 3000); };
  const v = ref.current;
  return (
    <div className="sw-video" style={style} onClick={controls ? (e) => { e.stopPropagation(); if (shown) setShown(false); else peek(); } : undefined}>
      <video ref={ref} src={player.src || undefined} playsInline preload="auto" loop={player.loop} disablePictureInPicture
        onTimeUpdate={(e) => { player.time = e.currentTarget.currentTime; if (shown) tick((n) => n + 1); }} onEnded={() => { player.ended = true; onEnded(); }} onError={() => setFailed(Boolean(player.src))} />
      {failed && <p className="sw-videonote">This video can’t play in this browser. MP4 (H.264) and MOV play on iPhone.</p>}
      {controls && shown && v && (
        <div className="sw-videoctl" onClick={(e) => e.stopPropagation()}>
          <div className="sw-videorow">
            <button type="button" aria-label="Skip Back 10 Seconds" onClick={() => { v.currentTime = Math.max(0, v.currentTime - 10); peek(); }}><Glyph name="gobackward.10" size={22} weight={500} /></button>
            <button type="button" aria-label={playing ? 'Pause' : 'Play'} className="sw-videoplay" onClick={() => { onPlay(!playing); peek(); }}><Glyph name={playing ? 'pause.fill' : 'play.fill'} size={30} weight={500} /></button>
            <button type="button" aria-label="Skip Forward 10 Seconds" onClick={() => { v.currentTime = Math.min(v.duration || 0, v.currentTime + 10); peek(); }}><Glyph name="goforward.10" size={22} weight={500} /></button>
          </div>
          <div className="sw-videobar">
            <small>{clock(v.currentTime)}</small>
            <i style={{ '--p': v.duration ? v.currentTime / v.duration : 0 } as CSSProperties} onPointerDown={(e) => { const r = e.currentTarget.getBoundingClientRect(); if (v.duration) v.currentTime = ((e.clientX - r.left) / r.width) * v.duration; peek(); }} />
            <small>-{clock(Math.max(0, (v.duration || 0) - v.currentTime))}</small>
          </div>
        </div>
      )}
    </div>
  );
}
