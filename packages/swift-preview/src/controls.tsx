// iOS controls drawn by us, so nothing opens a browser or Windows pop-up. Their look for iOS 26 or 17 and 18 comes from
// controls.css; behaviour is the same in both.
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { Surface } from './glass';
import { Floating, GlassTabBar } from './parts';

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const mod = (n: number, m: number) => ((n % m) + m) % m;
const isRtl = (el: Element) => getComputedStyle(el).direction === 'rtl';
const Chevron = ({ flip }: { flip?: boolean }) => <svg viewBox="0 0 12 20" aria-hidden className="sw-mirror"><path d={flip ? 'M10 2 2 10l8 8' : 'm2 2 8 8-8 8'} /></svg>;

// MARK: Dragging

/**
 * Follows a finger along a control. A touch that starts beside the handle waits until it clearly moves sideways,
 * so scrolling a list past a slider never changes it.
 */
function useDrag(o: { disabled?: boolean; /** Moves there as soon as it is pressed. */ jump?: boolean; grab?: (e: React.PointerEvent) => boolean; move: (e: React.PointerEvent) => void; start?: () => void; end?: () => void }) {
  const from = useRef<{ id: number; x: number; y: number; on: boolean } | null>(null);
  const [active, setActive] = useState(false);
  const begin = () => { from.current!.on = true; setActive(true); o.start?.(); };
  const stop = () => { if (from.current?.on) { setActive(false); o.end?.(); } from.current = null; };
  return {
    active,
    handlers: {
      onPointerDown: (e: React.PointerEvent) => {
        if (o.disabled || e.button !== 0 || from.current) return;
        e.stopPropagation();
        e.currentTarget.setPointerCapture(e.pointerId);
        from.current = { id: e.pointerId, x: e.clientX, y: e.clientY, on: false };
        if (o.jump || o.grab?.(e)) begin();
        if (o.jump) o.move(e);
      },
      onPointerMove: (e: React.PointerEvent) => {
        const f = from.current;
        if (!f || f.id !== e.pointerId) return;
        if (!f.on && Math.abs(e.clientX - f.x) > 5) begin();
        if (f.on) o.move(e);
      },
      onPointerUp: (e: React.PointerEvent) => {
        const f = from.current;
        if (!f || f.id !== e.pointerId) return;
        if (!f.on) { begin(); o.move(e); }
        stop();
      },
      onPointerCancel: stop,
      onClick: (e: React.MouseEvent) => e.stopPropagation(),
    },
  };
}

// MARK: Slider

export function Slider({ value, lo, hi, step, tint, disabled, label, onChange, onEditing }: { value: number; lo: number; hi: number; step?: number; tint: string; disabled: boolean; label: string; onChange: (v: number) => void; onEditing: (on: boolean) => void }) {
  const track = useRef<HTMLDivElement>(null);
  const thumb = useRef<HTMLSpanElement>(null);
  const grip = useRef(0);
  const at = hi > lo ? clamp((value - lo) / (hi - lo), 0, 1) : 0;
  const set = (v: number) => { const next = clamp(step ? Number((lo + Math.round((v - lo) / step) * step).toFixed(10)) : v, lo, hi); if (next !== value) onChange(next); };
  const { active, handlers } = useDrag({
    disabled,
    grab: (e) => { const r = thumb.current!.getBoundingClientRect(); const off = e.clientX - (r.left + r.width / 2); const near = Math.abs(off) <= r.width / 2 + 10; grip.current = near ? off : 0; return near; },
    move: (e) => {
      const r = track.current!.getBoundingClientRect();
      const w = thumb.current!.offsetWidth;
      const x = clamp((e.clientX - grip.current - r.left - w / 2) / (r.width - w), 0, 1);
      set(lo + (isRtl(track.current!) ? 1 - x : x) * (hi - lo));
    },
    start: () => onEditing(true),
    end: () => onEditing(false),
  });
  const key = (e: React.KeyboardEvent) => {
    const dir = { ArrowRight: isRtl(e.currentTarget) ? -1 : 1, ArrowLeft: isRtl(e.currentTarget) ? 1 : -1, ArrowUp: 1, ArrowDown: -1, PageUp: 10, PageDown: -10 }[e.key];
    if (disabled || (!dir && e.key !== 'Home' && e.key !== 'End')) return;
    e.preventDefault();
    set(e.key === 'Home' ? lo : e.key === 'End' ? hi : value + dir! * (step ?? (hi - lo) / 100));
  };
  return (
    <div ref={track} className="sw-slider" role="slider" tabIndex={disabled ? -1 : 0} aria-label={label} aria-valuemin={lo} aria-valuemax={hi} aria-valuenow={value} aria-disabled={disabled || undefined} data-active={active || undefined}
      style={{ '--p': at, '--tint': tint } as CSSProperties} onKeyDown={key} {...handlers}>
      <i><b /></i><span ref={thumb} className="lg"><Surface clear thin /></span>
    </div>
  );
}

// MARK: Segmented picker

export function Segments({ label, at, glass, dark, disabled, options, onPick, style }: { label: string; at: number; glass: boolean; dark: boolean; disabled: boolean; options: { key: string; content: ReactNode }[]; onPick: (i: number) => void; style: CSSProperties }) {
  return (
    <GlassTabBar className={`sw-segments${glass ? ' lg' : ''}${dark ? ' lg-dark' : ''}`} role="radio" inset={2} label={label} disabled={disabled} at={at} onPick={onPick} style={style}
      lens={glass && <Surface clear thin />} tabs={options} />
  );
}

// MARK: Wheel

const STEP = 18;
const ROW = 34;
const RADIUS = ROW / ((STEP * Math.PI) / 180);
const SLOTS = [-5, -4, -3, -2, -1, 0, 1, 2, 3, 4, 5];

/** One column of a wheel picker: a drum that spins under the finger and stops on a row. */
export function Wheel({ count, at, loop, label, text, render, onPick, disabled, width, align = 'center' }: {
  count: number; at: number; loop?: boolean; label: string; text: (i: number) => string; render?: (i: number) => ReactNode; onPick: (i: number) => void; disabled?: boolean; width?: number | string; align?: 'start' | 'center' | 'end';
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [base, setBase] = useState(at);
  const s = useRef({ pos: at, frame: 0, busy: false, drag: null as { id: number; y: number; from: number; moved: boolean; trail: [number, number][] } | null, timer: 0 }).current;
  const live = useRef({ at, count, loop, onPick, disabled });
  live.current = { at, count, loop, onPick, disabled };

  const draw = () => {
    ref.current?.querySelectorAll<HTMLElement>('[data-i]').forEach((el) => {
      const off = Number(el.dataset.i) - s.pos;
      el.style.visibility = Math.abs(off * STEP) < 88 ? 'visible' : 'hidden';
      el.style.transform = `rotateX(${-off * STEP}deg) translateZ(${RADIUS}px)`;
      el.style.opacity = String(Math.max(0.12, Math.abs(off) < 0.5 ? 1 : 0.62 - Math.abs(off) * 0.11));
    });
    const near = Math.round(s.pos);
    setBase((b) => (b === near ? b : near));
  };
  const spin = (target: number, seconds: number) => {
    cancelAnimationFrame(s.frame);
    const { loop: endless, count: n } = live.current;
    const to = endless ? target : clamp(target, 0, n - 1);
    const from = s.pos;
    const began = performance.now();
    s.busy = true;
    const tick = (now: number) => {
      const t = clamp((now - began) / (seconds * 1000), 0, 1);
      s.pos = from + (to - from) * (1 - (1 - t) ** 3);
      draw();
      if (t < 1) { s.frame = requestAnimationFrame(tick); return; }
      s.busy = false;
      const i = mod(to, live.current.count);
      if (i !== live.current.at) live.current.onPick(i);
      // The app may refuse or adjust the value, so line up with what it kept.
      s.timer = window.setTimeout(follow, 60);
    };
    s.frame = requestAnimationFrame(tick);
  };
  const follow = () => {
    if (s.busy || s.drag) return;
    const { at: want, count: n, loop: endless } = live.current;
    let d = want - s.pos;
    if (endless) d = mod(d + n / 2, n) - n / 2;
    if (Math.abs(d) > 0.01) spin(Math.round(s.pos + d), 0.3);
  };
  useLayoutEffect(draw);
  useEffect(follow, [at, count]);
  useEffect(() => {
    const el = ref.current!;
    const wheel = (e: WheelEvent) => {
      if (live.current.disabled) return;
      e.preventDefault();
      cancelAnimationFrame(s.frame);
      s.busy = true;
      s.pos += clamp(e.deltaY, -120, 120) / 70;
      if (!live.current.loop) s.pos = clamp(s.pos, 0, live.current.count - 1);
      draw();
      clearTimeout(s.timer);
      s.timer = window.setTimeout(() => spin(Math.round(s.pos), 0.2), 110);
    };
    el.addEventListener('wheel', wheel, { passive: false });
    return () => { el.removeEventListener('wheel', wheel); cancelAnimationFrame(s.frame); clearTimeout(s.timer); };
  }, []);

  const end = (e: React.PointerEvent, cancelled: boolean) => {
    const d = s.drag;
    if (!d || d.id !== e.pointerId) return;
    s.drag = null;
    if (!d.moved && !cancelled) {
      // A tap on a visible row brings it to the middle.
      const r = e.currentTarget.getBoundingClientRect();
      const off = Math.asin(clamp((e.clientY - r.top - r.height / 2) / RADIUS, -0.99, 0.99)) / ((STEP * Math.PI) / 180);
      spin(Math.round(s.pos + off), 0.3);
      return;
    }
    const first = d.trail.find(([t]) => e.timeStamp - t < 90);
    const speed = first && e.timeStamp > first[0] ? ((first[1] - e.clientY) / ROW / (e.timeStamp - first[0])) * 1000 : 0;
    const to = Math.round(s.pos + speed * 0.28);
    spin(to, clamp(0.25 + Math.abs(to - s.pos) * 0.07, 0.25, 1.5));
  };
  return (
    <div ref={ref} className="sw-wheel" role="spinbutton" tabIndex={disabled ? -1 : 0} aria-label={label} aria-valuenow={at} aria-valuetext={text(at)} aria-disabled={disabled || undefined} style={{ width, flex: width ? 'none' : 1, opacity: disabled ? 0.4 : undefined }}
      onKeyDown={(e) => { const by = { ArrowUp: -1, ArrowDown: 1, PageUp: -5, PageDown: 5 }[e.key]; if (by && !disabled) { e.preventDefault(); e.stopPropagation(); spin(Math.round(s.pos) + by, 0.18); } }}
      onPointerDown={(e) => { if (disabled || e.button !== 0) return; e.stopPropagation(); e.currentTarget.setPointerCapture(e.pointerId); cancelAnimationFrame(s.frame); clearTimeout(s.timer); s.busy = false; s.drag = { id: e.pointerId, y: e.clientY, from: s.pos, moved: false, trail: [[e.timeStamp, e.clientY]] }; }}
      onPointerMove={(e) => {
        const d = s.drag;
        if (!d || d.id !== e.pointerId) return;
        if (!d.moved && Math.abs(e.clientY - d.y) < 4) return;
        d.moved = true;
        d.trail = [...d.trail.filter(([t]) => e.timeStamp - t < 90), [e.timeStamp, e.clientY]];
        const to = d.from + (d.y - e.clientY) / ROW;
        const inside = loop ? to : clamp(to, 0, count - 1);
        s.pos = inside + (to - inside) * 0.3;
        draw();
      }}
      onPointerUp={(e) => end(e, false)} onPointerCancel={(e) => end(e, true)} onClick={(e) => e.stopPropagation()}>
      <div style={{ transform: `translateZ(${-RADIUS}px)` }}>
        {SLOTS.map((k) => base + k).map((i) => (loop || (i >= 0 && i < count)) && <span key={i} data-i={i} aria-hidden style={{ justifyContent: align }}>{render ? render(mod(i, count)) : text(mod(i, count))}</span>)}
      </div>
    </div>
  );
}
export const Wheels = ({ children, label, style }: { children: ReactNode; label: string; style?: CSSProperties }) => <div className="sw-wheels" role="group" aria-label={label} style={style} dir="ltr">{children}</div>;

// MARK: Dates

export interface DateProps { title: string; value: number; lo: number; hi: number; date: boolean; time: boolean; locale: string; tint: string; disabled: boolean; onChange: (ms: number) => void }
const daysIn = (y: number, m: number) => new Date(y, m + 1, 0).getDate();
const startOfDay = (ms: number) => new Date(ms).setHours(0, 0, 0, 0);
const DAY = 86_400_000;
/** Same time on another day. Days that do not exist become the month's last day. */
function onDay(ms: number, y: number, m: number, d: number) {
  const x = new Date(ms);
  x.setFullYear(y, m, Math.min(d, daysIn(y, m)));
  return x.getTime();
}
/** First day of the week: 0 is Sunday. */
function weekStart(locale: string): number {
  const l = new Intl.Locale(locale) as Intl.Locale & { getWeekInfo?: () => { firstDay: number }; weekInfo?: { firstDay: number } };
  return ((l.getWeekInfo?.() ?? l.weekInfo)?.firstDay ?? 7) % 7;
}
const hour12 = (locale: string) => Boolean(new Intl.DateTimeFormat(locale, { hour: 'numeric' }).resolvedOptions().hour12);

/** Columns in the order the language writes dates, or one column of days when the time is shown as well. */
export function DateWheels({ title, value, lo, hi, date, time, locale, disabled, onChange }: DateProps) {
  const now = useRef(value);
  now.current = value;
  const set = (ms: number) => { const to = clamp(ms, lo, hi); now.current = to; onChange(to); };
  const d = new Date(value);
  const part = (o: Intl.DateTimeFormatOptions) => { const f = new Intl.DateTimeFormat(locale, o); return (ms: number) => f.format(ms); };
  const half = hour12(locale);
  const columns: ReactNode[] = [];
  if (date && time) {
    const first = startOfDay(Math.max(lo, new Date(1900, 0, 1).getTime()));
    const last = startOfDay(Math.min(hi, new Date(2200, 0, 1).getTime()));
    const f = part({ weekday: 'short', month: 'short', day: 'numeric' });
    // Noon avoids landing on the wrong day when clocks change.
    const day = (i: number) => new Date(first + i * DAY + DAY / 2);
    columns.push(<Wheel key="day" label={`${title}, day`} width={132} align="end" disabled={disabled} count={Math.round((last - first) / DAY) + 1} at={Math.round((startOfDay(value) - first) / DAY)} text={(i) => (startOfDay(day(i).getTime()) === startOfDay(Date.now()) ? new Intl.RelativeTimeFormat(locale, { numeric: 'auto' }).format(0, 'day').replace(/^./, (c) => c.toLocaleUpperCase(locale)) : f(day(i).getTime()))} onPick={(i) => { const x = day(i); set(onDay(now.current, x.getFullYear(), x.getMonth(), x.getDate())); }} />);
  } else if (date) {
    const month = part({ month: 'long' });
    const [y0, y1] = [lo > -Infinity ? new Date(lo).getFullYear() : 1, hi < Infinity ? new Date(hi).getFullYear() : 9999];
    for (const p of new Intl.DateTimeFormat(locale, { dateStyle: 'long' }).formatToParts(value)) {
      if (p.type === 'month') columns.push(<Wheel key="m" label={`${title}, month`} width={124} align="start" loop disabled={disabled} count={12} at={d.getMonth()} text={(i) => month(new Date(2000, i, 1).getTime())} onPick={(i) => { const x = new Date(now.current); set(onDay(now.current, x.getFullYear(), i, x.getDate())); }} />);
      if (p.type === 'day') columns.push(<Wheel key="d" label={`${title}, day`} width={48} loop disabled={disabled} count={31} at={d.getDate() - 1} text={(i) => String(i + 1)} onPick={(i) => { const x = new Date(now.current); set(onDay(now.current, x.getFullYear(), x.getMonth(), i + 1)); }} />);
      if (p.type === 'year') columns.push(<Wheel key="y" label={`${title}, year`} width={66} disabled={disabled} count={y1 - y0 + 1} at={d.getFullYear() - y0} text={(i) => String(y0 + i)} onPick={(i) => { const x = new Date(now.current); set(onDay(now.current, y0 + i, x.getMonth(), x.getDate())); }} />);
    }
  }
  if (time) {
    const at = (h: number, m: number) => { const x = new Date(now.current); x.setHours(h, m); set(x.getTime()); };
    const noon = new Intl.DateTimeFormat(locale, { hour: 'numeric', hour12: true });
    const name = (h: number) => noon.formatToParts(new Date(2000, 0, 1, h)).find((p) => p.type === 'dayPeriod')?.value ?? (h < 12 ? 'AM' : 'PM');
    columns.push(
      <Wheel key="h" label={`${title}, hour`} width={48} loop disabled={disabled} count={half ? 12 : 24} at={half ? d.getHours() % 12 : d.getHours()} text={(i) => (half ? String(i || 12) : String(i).padStart(2, '0'))} onPick={(i) => { const x = new Date(now.current); at(half ? i + (x.getHours() >= 12 ? 12 : 0) : i, x.getMinutes()); }} />,
      <Wheel key="min" label={`${title}, minute`} width={48} loop disabled={disabled} count={60} at={d.getMinutes()} text={(i) => String(i).padStart(2, '0')} onPick={(i) => at(new Date(now.current).getHours(), i)} />,
    );
    if (half) columns.push(<Wheel key="ap" label={`${title}, AM or PM`} width={52} disabled={disabled} count={2} at={d.getHours() >= 12 ? 1 : 0} text={(i) => name(i * 12)} onPick={(i) => { const x = new Date(now.current); at((x.getHours() % 12) + i * 12, x.getMinutes()); }} />);
  }
  return <Wheels label={title}>{columns}</Wheels>;
}

/** A month with a switcher for month and year. */
export function Calendar(p: DateProps) {
  const { value, lo, hi, locale, tint, disabled, onChange } = p;
  const chosen = new Date(value);
  const [shown, setShown] = useState([chosen.getFullYear(), chosen.getMonth()]);
  const [wheels, setWheels] = useState(false);
  useEffect(() => setShown([chosen.getFullYear(), chosen.getMonth()]), [chosen.getFullYear(), chosen.getMonth()]);
  const [y, m] = shown;
  const go = (by: number) => { const x = new Date(y, m + by, 1); setShown([x.getFullYear(), x.getMonth()]); };
  const first = weekStart(locale);
  const blank = mod(new Date(y, m, 1).getDay() - first, 7);
  const name = new Intl.DateTimeFormat(locale, { month: 'long', year: 'numeric' }).format(new Date(y, m, 1));
  const week = new Intl.DateTimeFormat(locale, { weekday: 'short' });
  const month = new Intl.DateTimeFormat(locale, { month: 'long' });
  const spoken = new Intl.DateTimeFormat(locale, { dateStyle: 'full' });
  const [y0, y1] = [lo > -Infinity ? new Date(lo).getFullYear() : 1, hi < Infinity ? new Date(hi).getFullYear() : 9999];
  const swipe = useRef<number | null>(null);
  return (
    <div className="sw-calendar" role="group" aria-label={p.title} style={{ '--tint': tint, opacity: disabled ? 0.4 : undefined, pointerEvents: disabled ? 'none' : undefined } as CSSProperties}>
      <header>
        <button type="button" aria-expanded={wheels} data-open={wheels || undefined} onClick={() => setWheels(!wheels)}><strong>{name}</strong><Chevron /></button>
        {!wheels && <><button type="button" aria-label="Previous Month" disabled={new Date(y, m, 1).getTime() <= lo} onClick={() => go(-1)}><Chevron flip /></button><button type="button" aria-label="Next Month" disabled={new Date(y, m + 1, 1).getTime() > hi} onClick={() => go(1)}><Chevron /></button></>}
      </header>
      {wheels ? (
        <Wheels label="Month and year">
          <Wheel label="Month" width={140} loop count={12} at={m} text={(i) => month.format(new Date(2000, i, 1))} onPick={(i) => setShown(([a]) => [a, i])} />
          <Wheel label="Year" width={90} count={y1 - y0 + 1} at={clamp(y, y0, y1) - y0} text={(i) => String(y0 + i)} onPick={(i) => setShown(([, b]) => [y0 + i, b])} />
        </Wheels>
      ) : (
        <div className="sw-days" onPointerDown={(e) => { swipe.current = e.clientX; }} onPointerUp={(e) => { const d = e.clientX - (swipe.current ?? e.clientX); swipe.current = null; if (Math.abs(d) > 50) go((d < 0 ? 1 : -1) * (isRtl(e.currentTarget) ? -1 : 1)); }}>
          {Array.from({ length: 7 }, (_, i) => <small key={`w${i}`} aria-hidden>{week.format(new Date(2023, 0, 1 + ((first + i) % 7))).toLocaleUpperCase(locale).replace('.', '')}</small>)}
          {Array.from({ length: daysIn(y, m) }, (_, i) => {
            const at = new Date(y, m, i + 1).getTime();
            const on = at === startOfDay(value);
            const today = at === startOfDay(Date.now());
            return <button key={`${y}-${m}-${i}`} type="button" aria-label={spoken.format(at)} aria-pressed={on} aria-current={today ? 'date' : undefined} disabled={at + DAY - 1 < lo || at > hi} style={i ? undefined : { gridColumnStart: blank + 1 }} onClick={() => onChange(clamp(onDay(value, y, m, i + 1), lo, hi))}><span>{new Intl.NumberFormat(locale).format(i + 1)}</span></button>;
          })}
        </div>
      )}
    </div>
  );
}

/** The compact style: a pill for the date and one for the time, each with its own pop-up. */
export function DatePills(p: DateProps) {
  const [open, setOpen] = useState<{ kind: 'date' | 'time'; anchor: DOMRect } | null>(null);
  const pill = (kind: 'date' | 'time', text: string) => (
    <button type="button" className="sw-date" disabled={p.disabled} aria-label={`${p.title}, ${text}`} aria-haspopup="dialog" aria-expanded={open?.kind === kind} style={open?.kind === kind ? { color: p.tint } : undefined} onClick={(e) => { e.stopPropagation(); setOpen({ kind, anchor: e.currentTarget.getBoundingClientRect() }); }}>{text}</button>
  );
  return (
    <div className="sw-dates">
      {p.date && pill('date', new Intl.DateTimeFormat(p.locale, { dateStyle: 'medium' }).format(p.value))}
      {p.time && pill('time', new Intl.DateTimeFormat(p.locale, { timeStyle: 'short' }).format(p.value))}
      {open && <Floating anchor={open.anchor} label={p.title} role="dialog" onClose={() => setOpen(null)}>{open.kind === 'date' ? <Calendar {...p} /> : <DateWheels {...p} date={false} />}</Floating>}
    </div>
  );
}

// MARK: Colours

export type Rgba = [r: number, g: number, b: number, a: number];
/** Reads any CSS colour as numbers: 0 to 255, and 0 to 1 for opacity. */
export function rgba(css: string): Rgba {
  const c = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!;
  c.fillStyle = css;
  const hex = /^#(..)(..)(..)$/.exec(c.fillStyle);
  if (hex) return [...hex.slice(1).map((x) => parseInt(x, 16)), 1] as unknown as Rgba;
  const plain = /^rgba\((\d+), (\d+), (\d+), ([\d.]+)\)$/.exec(c.fillStyle);
  if (plain) return plain.slice(1).map(Number) as unknown as Rgba;
  c.fillRect(0, 0, 1, 1);
  const [r, g, b, a] = c.getImageData(0, 0, 1, 1).data;
  return [r, g, b, a / 255];
}
const css = ([r, g, b, a]: Rgba) => `rgba(${r}, ${g}, ${b}, ${a})`;
const solid = ([r, g, b]: Rgba) => `rgb(${r}, ${g}, ${b})`;
const hexOf = (c: Rgba) => c.slice(0, 3).map((x) => x.toString(16).padStart(2, '0')).join('').toUpperCase();
const parse = (list: string) => list.split(' ').map((h) => [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)));
const DARK = parse('00374A 011D57 11053B 2E063D 3C071B 5C0701 5A1C00 583300 563D00 666100 4F5504 263E0F');
const PURE = parse('00A1D8 0061FE 4D22B2 982ABC B92D5D FF4015 FF6A00 FFAB01 FDC700 FEFB41 D9EC37 76BB40');
const PALE = parse('CBF0FF D3E2FF D9C9FE EFCAFE F9D3E0 FFDBD8 FFE2D6 FFECD4 FFF2D5 FEFCDD F7FADB DFEED4');
/** The system palette: a row of greys, then every hue from dark to pale. */
const GRID: number[][] = [
  ...Array.from({ length: 12 }, (_, i) => { const v = Math.round(255 * (1 - i / 11)); return [v, v, v]; }),
  ...Array.from({ length: 9 }, (_, row) => PURE.map((pure, i) => pure.map((v, k) => Math.round(row <= 4 ? DARK[i][k] + ((v - DARK[i][k]) * row) / 4 : v + ((PALE[i][k] - v) * (row - 4)) / 4)))).flat(),
];
function fromHsl(h: number, l: number): number[] {
  const f = (n: number) => { const k = (n + h / 30) % 12; return Math.round(255 * (l - Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1)))); };
  return [f(0), f(8), f(4)];
}

function Channel({ label, value, max, background, onChange }: { label: string; value: number; max: number; background: string; onChange: (v: number) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const { handlers } = useDrag({ jump: true, move: (e) => { const r = ref.current!.getBoundingClientRect(); onChange(clamp((e.clientX - r.left - 16) / (r.width - 32), 0, 1) * max); } });
  return (
    <div ref={ref} className="sw-channel" role="slider" tabIndex={0} aria-label={label} aria-valuemin={0} aria-valuemax={max} aria-valuenow={Math.round(value)} style={{ '--p': value / max, '--fill': background } as CSSProperties}
      onKeyDown={(e) => { const by = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[e.key]; if (by) { e.preventDefault(); onChange(clamp(value + by, 0, max)); } }} {...handlers}><span /></div>
  );
}

const TABS = ['Grid', 'Spectrum', 'Sliders'];
export function ColorWell({ title, value, opacity, glass, dark, disabled, onChange }: { title: string; value: string; opacity: boolean; glass: boolean; dark: boolean; disabled: boolean; onChange: (c: Rgba) => void }) {
  const [anchor, setAnchor] = useState<DOMRect | null>(null);
  const [tab, setTab] = useState(0);
  const area = useRef<HTMLDivElement>(null);
  const c = rgba(value);
  const paint = (rgb: number[]) => onChange([rgb[0], rgb[1], rgb[2], c[3]]);
  const spectrum = useDrag({ jump: true, move: (e) => { const r = area.current!.getBoundingClientRect(); paint(fromHsl(clamp((e.clientX - r.left) / r.width, 0, 1) * 359.9, 1 - clamp((e.clientY - r.top) / r.height, 0, 1))); } });
  // Where the colour sits in the spectrum.
  const [top, low] = [Math.max(c[0], c[1], c[2]), Math.min(c[0], c[1], c[2])];
  const hue = top === low ? 0 : ((top === c[0] ? (c[1] - c[2]) / (top - low) + 6 : top === c[1] ? (c[2] - c[0]) / (top - low) + 2 : (c[0] - c[1]) / (top - low) + 4) % 6) / 6;
  return (
    <>
      <button type="button" className="sw-color" aria-label={`${title}, #${hexOf(c)}`} aria-haspopup="dialog" aria-expanded={Boolean(anchor)} disabled={disabled} onClick={(e) => { e.stopPropagation(); setAnchor(e.currentTarget.getBoundingClientRect()); }}><i style={{ '--fill': css(c) } as CSSProperties} /></button>
      {anchor && (
        <Floating anchor={anchor} label={title} role="dialog" onClose={() => setAnchor(null)}>
          <div className="sw-colors" dir="ltr">
            <header><strong>Colors</strong><button type="button" aria-label="Close" onClick={() => setAnchor(null)}><svg viewBox="0 0 12 12" aria-hidden><path d="m2 2 8 8M10 2l-8 8" /></svg></button></header>
            <Segments label="Color picker" at={tab} glass={glass} dark={dark} disabled={false} onPick={setTab} style={{}} options={TABS.map((t) => ({ key: t, content: t }))} />
            <div className="sw-colorarea">
              {tab === 0 && <div className="sw-grid">{GRID.map((g, i) => <button key={i} type="button" aria-label={`#${hexOf([...g, 1] as unknown as Rgba)}`} aria-pressed={g.every((v, k) => v === c[k])} style={{ background: `rgb(${g.join()})` }} onClick={() => paint(g)} />)}</div>}
              {tab === 1 && <div ref={area} className="sw-spectrum" aria-label="Spectrum" role="application" {...spectrum.handlers}><span style={{ left: `${hue * 100}%`, top: `${(1 - (top + low) / 510) * 100}%`, background: solid(c) }} /></div>}
              {tab === 2 && ['Red', 'Green', 'Blue'].map((name, i) => {
                const end = (v: number) => solid(c.map((x, k) => (k === i ? v : x)) as unknown as Rgba);
                return <div key={name} className="sw-mix"><small>{name}</small><Channel label={name} value={c[i]} max={255} background={`linear-gradient(to right, ${end(0)}, ${end(255)})`} onChange={(v) => paint(c.map((x, k) => (k === i ? Math.round(v) : x)))} /><output>{c[i]}</output></div>;
              })}
            </div>
            {opacity && <div className="sw-mix"><small>Opacity</small><Channel label="Opacity" value={c[3] * 100} max={100} background={`linear-gradient(to right, transparent, ${solid(c)})`} onChange={(v) => onChange([c[0], c[1], c[2], Math.round(v) / 100])} /><output>{Math.round(c[3] * 100)}%</output></div>}
            <footer><i style={{ '--fill': css(c) } as CSSProperties} /><span>#{hexOf(c)}</span></footer>
          </div>
        </Floating>
      )}
    </>
  );
}
