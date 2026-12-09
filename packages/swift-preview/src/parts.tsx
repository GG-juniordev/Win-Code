// Interactive React pieces used by the renderer.
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactElement, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Surface } from './glass';
import { Implicit } from './values';

type Div = { style?: CSSProperties; children?: ReactNode };

/** Measures itself, then renders content for that size. */
export function Measured({ style, render }: { style: CSSProperties; render: (w: number, h: number) => ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState<[number, number] | null>(null);
  useLayoutEffect(() => {
    const el = ref.current!;
    // offsetWidth ignores transforms, unlike getBoundingClientRect.
    const measure = () => setSize((s) => (s && s[0] === el.offsetWidth && s[1] === el.offsetHeight ? s : [el.offsetWidth, el.offsetHeight]));
    measure();
    const o = new ResizeObserver(measure);
    o.observe(el);
    return () => o.disconnect();
  }, []);
  return <div ref={ref} style={style}>{size && render(size[0], size[1])}</div>;
}

/** Clips its content to a path that depends on its size. */
export function Clipped({ style, path, children }: { style: CSSProperties; path: (w: number, h: number) => string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const latest = useRef(path);
  latest.current = path;
  const clip = () => { const el = ref.current!; el.style.clipPath = `path("${latest.current(el.offsetWidth, el.offsetHeight)}")`; };
  useLayoutEffect(clip);
  useLayoutEffect(() => { const o = new ResizeObserver(clip); o.observe(ref.current!); return () => o.disconnect(); }, []);
  return <div ref={ref} style={style}>{children}</div>;
}

/** The area under an iOS 26 tab bar. With `minimize`, scrolling down shrinks the bar, as tabBarMinimizeBehavior does. */
export function TabArea({ style, minimize, children }: { style: CSSProperties; minimize?: 'onScrollDown' | 'onScrollUp'; children: ReactNode }) {
  const [small, setSmall] = useState(false);
  const last = useRef(new WeakMap<EventTarget, number>());
  return (
    // Tapping the shrunken bar brings the whole bar back, without choosing a tab.
    <div style={style} data-min={(minimize && small) || undefined} onPointerDownCapture={small ? (e) => { if ((e.target as Element).closest('.lg-scrub')) { e.stopPropagation(); e.preventDefault(); setSmall(false); } } : undefined} onScrollCapture={minimize && ((e) => {
      const el = e.target as HTMLElement;
      if (!el.classList?.contains('sw-scroll') && !el.classList?.contains('sw-list')) return;
      const was = last.current.get(el) ?? 0;
      const d = el.scrollTop - was;
      last.current.set(el, el.scrollTop);
      if (Math.abs(d) < 2) return;
      const down = d > 0;
      setSmall(el.scrollTop > 40 && (minimize === 'onScrollDown' ? down : !down));
    })}>{children}</div>
  );
}

/** Draws again on every step of a TimelineView's schedule. */
export function Ticker({ from, every, paused, render }: { from: number; every: number; paused: boolean; render: (now: number) => ReactElement }) {
  const [, tick] = useState(0);
  useEffect(() => {
    if (paused) return;
    let id: ReturnType<typeof setTimeout>;
    const next = () => { const past = (((Date.now() - from) % every) + every) % every; id = setTimeout(() => { tick((n) => n + 1); next(); }, every - past + 1); };
    next();
    return () => clearTimeout(id);
  }, [from, every, paused]);
  return render(Date.now());
}

/** Steps through the phases of a phase animator: forever, or once each time the trigger changes. */
export function Phases({ count, seconds, trigger, render }: { count: number; seconds: (phase: number) => number; trigger?: string; render: (phase: number) => ReactElement }) {
  const [at, setAt] = useState({ phase: 0, started: trigger === undefined });
  const first = useRef(true);
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    setAt({ phase: 1 % count, started: true });
  }, [trigger, count]);
  useEffect(() => {
    if (!at.started || count < 2) return;
    if (trigger !== undefined && at.phase === 0) { setAt({ phase: 0, started: false }); return; }
    const id = setTimeout(() => setAt((a) => ({ ...a, phase: (a.phase + 1) % count })), Math.max(30, seconds(at.phase) * 1000));
    return () => clearTimeout(id);
  }, [at, count]);
  return render(at.phase % count);
}

/** Shows the first option whose natural size fits the space, as ViewThatFits does. */
export function Fits({ style, axes, options }: { style: CSSProperties; axes: { h: boolean; v: boolean }; options: ReactNode[] }) {
  const ref = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState(0);
  const space = useRef('');
  useLayoutEffect(() => {
    const el = ref.current!;
    const check = () => {
      const inner = el.firstElementChild as HTMLElement | null;
      if (!inner) return;
      const { width, height } = el.style;
      Object.assign(el.style, { width: '100%', height: '100%' });
      const room = [el.clientWidth, el.clientHeight];
      Object.assign(el.style, { width, height });
      const key = String(axes.h ? room[0] : room[1]);
      // More or less room than last time: start again with the first option.
      if (space.current !== key) { space.current = key; if (at) { setAt(0); return; } }
      const was = [inner.style.width, inner.style.height];
      Object.assign(inner.style, { width: 'max-content', height: 'max-content' });
      const big = (axes.h && inner.offsetWidth > room[0] + 0.5) || (axes.v && room[1] > 0 && inner.offsetHeight > room[1] + 0.5);
      [inner.style.width, inner.style.height] = was;
      if (big && at < options.length - 1) setAt(at + 1);
    };
    check();
    const o = new ResizeObserver(check);
    if (el.parentElement) o.observe(el.parentElement);
    return () => o.disconnect();
  }, [at, options.length, axes.h, axes.v]);
  return <div ref={ref} style={style}>{options[Math.min(at, options.length - 1)]}</div>;
}

export interface PreferenceSink { set(id: string, value: any): void; remove(id: string): void }
/** Reports a preference value to the views above that listen for it. */
export function Prefer({ style, sinks, id, value, name, children }: { style: CSSProperties; sinks: PreferenceSink[]; id: string; value: any; name: string; children: ReactNode }) {
  useEffect(() => { for (const s of sinks) s.set(id, value); }, [name, id, sinks.length]);
  useEffect(() => () => { for (const s of sinks) s.remove(id); }, [id]);
  return <div style={style}>{children}</div>;
}

export function Pressable({ style, disabled, onPress, render, label }: { style: CSSProperties; disabled: boolean; onPress: () => void; render: (pressed: boolean) => ReactNode; label?: string }) {
  const [pressed, setPressed] = useState(false);
  return (
    <button
      type="button"
      className="sw-button"
      disabled={disabled}
      aria-label={label}
      style={style}
      onPointerDown={() => setPressed(true)}
      onPointerUp={() => setPressed(false)}
      onPointerLeave={() => setPressed(false)}
      onPointerCancel={() => setPressed(false)}
      onClick={(e) => { e.stopPropagation(); onPress(); }}
    >
      {render(pressed && !disabled)}
    </button>
  );
}

export function Lifecycle({ onAppear, onDisappear, style, children }: Div & { onAppear?: () => void; onDisappear?: () => void }) {
  const leave = useRef(onDisappear);
  leave.current = onDisappear;
  useEffect(() => {
    onAppear?.();
    return () => leave.current?.();
    // Runs once per appearance by design.
  }, []);
  return <div style={style}>{children}</div>;
}

export function Watch({ value, same, initial, onChange, style, children }: Div & { value: any; same: (a: any, b: any) => boolean; initial: boolean; onChange: (old: any, now: any) => void }) {
  const last = useRef<{ v: any } | null>(null);
  useEffect(() => {
    const prev = last.current;
    last.current = { v: value };
    if (prev ? !same(prev.v, value) : initial) onChange(prev ? prev.v : value, value);
  });
  return <div style={style}>{children}</div>;
}

export interface DragInfo { x: number; y: number; startX: number; startY: number; dx: number; dy: number }

export function Gestures({ style, children, onTap, taps = 1, onLongPress, holdMs = 500, drag }: Div & {
  onTap?: () => void;
  taps?: number;
  onLongPress?: () => void;
  holdMs?: number;
  drag?: { min: number; changed: (d: DragInfo) => void; ended: (d: DragInfo) => void };
}) {
  const start = useRef<{ x: number; y: number; ox: number; oy: number; active: boolean; timer?: number } | null>(null);
  const suppress = useRef(false);
  const info = (e: React.PointerEvent): DragInfo => {
    const s = start.current!;
    return { x: e.clientX - s.ox, y: e.clientY - s.oy, startX: s.x - s.ox, startY: s.y - s.oy, dx: e.clientX - s.x, dy: e.clientY - s.y };
  };
  const finish = (e: React.PointerEvent) => {
    const s = start.current;
    if (!s) return;
    window.clearTimeout(s.timer);
    if (s.active) { suppress.current = true; drag?.ended(info(e)); }
    start.current = null;
  };
  return (
    <div
      style={{ ...style, touchAction: drag ? 'none' : undefined, cursor: 'default' }}
      data-tap={onTap ? '' : undefined}
      onPointerDown={(e) => {
        suppress.current = false;
        const r = e.currentTarget.getBoundingClientRect();
        start.current = { x: e.clientX, y: e.clientY, ox: r.left, oy: r.top, active: false };
        if (onLongPress) start.current.timer = window.setTimeout(() => { suppress.current = true; onLongPress(); }, holdMs);
        if (drag) { e.currentTarget.setPointerCapture(e.pointerId); if (drag.min === 0) { start.current.active = true; drag.changed(info(e)); } }
      }}
      onPointerMove={(e) => {
        const s = start.current;
        if (!s) return;
        const d = Math.hypot(e.clientX - s.x, e.clientY - s.y);
        if (d > 10) window.clearTimeout(s.timer);
        if (drag && (s.active || d >= drag.min)) { s.active = true; drag.changed(info(e)); }
      }}
      onPointerUp={finish}
      onPointerCancel={finish}
      onClick={(e) => {
        if (!onTap) return;
        e.stopPropagation();
        if (!suppress.current && e.detail % taps === 0) onTap();
      }}
    >
      {children}
    </div>
  );
}

/** List row with trailing swipe actions. */
export function SwipeRow({ style, children, actions }: Div & { actions: { label: ReactNode; color: string; run: () => void }[] }) {
  const [x, setX] = useState(0);
  const from = useRef<{ x: number; y: number; at: number; on: boolean } | null>(null);
  const width = actions.length * 74;
  // Positions are measured from the trailing edge, which is on the left in right-to-left layouts.
  const dir = useRef(1);
  return (
    <div style={{ ...style, position: 'relative', overflow: 'hidden', touchAction: 'pan-y' }}
      onPointerDown={(e) => { dir.current = getComputedStyle(e.currentTarget).direction === 'rtl' ? -1 : 1; from.current = { x: e.clientX, y: e.clientY, at: x, on: false }; }}
      onPointerMove={(e) => {
        const f = from.current;
        if (!f || !e.buttons) return;
        const dx = (e.clientX - f.x) * dir.current;
        if (!f.on && Math.abs(dx) > 8 && Math.abs(dx) > Math.abs(e.clientY - f.y)) { f.on = true; e.currentTarget.setPointerCapture(e.pointerId); }
        if (f.on) setX(Math.min(0, Math.max(-width - 20, f.at + dx)));
      }}
      onPointerUp={() => { if (from.current?.on) setX(x < -width / 2 ? -width : 0); from.current = null; }}
      onClickCapture={(e) => { if (x !== 0 && !(e.target as Element).closest('[data-swipe]')) { e.stopPropagation(); setX(0); } }}
    >
      <div style={{ position: 'absolute', insetInlineEnd: 0, top: 0, bottom: 0, width: -x, display: 'flex', overflow: 'hidden' }} data-swipe>
        {actions.map((a, i) => (
          <button key={i} type="button" className="sw-button" style={{ flex: 1, background: a.color, color: '#fff', fontSize: 15, justifyContent: 'center', minWidth: 0 }} onClick={() => { setX(0); a.run(); }}>{a.label}</button>
        ))}
      </div>
      <div style={{ transform: `translateX(${x * dir.current}px)`, transition: from.current?.on ? 'none' : 'transform .25s' }}>{children}</div>
    </div>
  );
}

export function Switch({ on, tint, disabled, onChange, label }: { on: boolean; tint: string; disabled: boolean; onChange: (v: boolean) => void; label: string }) {
  const from = useRef<number | null>(null);
  const slid = useRef(false);
  return (
    <button type="button" role="switch" aria-checked={on} aria-label={label} disabled={disabled} className="sw-switch" style={{ background: on ? tint : 'var(--sw-track)' }}
      onPointerDown={(e) => { e.stopPropagation(); slid.current = false; from.current = e.clientX; e.currentTarget.setPointerCapture(e.pointerId); }}
      onPointerMove={(e) => {
        if (from.current === null) return;
        const d = (e.clientX - from.current) * (getComputedStyle(e.currentTarget).direction === 'rtl' ? -1 : 1);
        if (Math.abs(d) < 12 || d > 0 === on) return;
        slid.current = true;
        from.current = e.clientX;
        onChange(d > 0);
      }}
      onPointerUp={() => { from.current = null; }} onPointerCancel={() => { from.current = null; }}
      onClick={(e) => { e.stopPropagation(); if (!slid.current) onChange(!on); slid.current = false; }}>
      <span />
    </button>
  );
}

export const LARGE_SHEET = '92%';
export function Sheet({ onClose, detents, background, children, full, handle, glass }: { onClose: () => void; detents: string[]; background: string; children: ReactNode; full: boolean; handle: boolean; glass: boolean }) {
  const [dy, setDy] = useState(0);
  const [level, setLevel] = useState(0);
  const from = useRef<number | null>(null);
  const detent = detents[Math.min(level, detents.length - 1)];
  // On iOS 26, partial sheets are glass panels that float clear of the screen edges.
  const floating = glass && !full && detent !== LARGE_SHEET;
  const drop = () => {
    if (from.current === null) return;
    from.current = null;
    setDy(0);
    if (dy < -50 && level < detents.length - 1) setLevel(level + 1);
    else if (dy > 100 && level > 0) setLevel(level - 1);
    else if (dy > 100) onClose();
  };
  return (
    <div className="sw-overlay" style={{ background: full ? 'none' : 'rgba(0,0,0,.2)' }} onClick={(e) => e.target === e.currentTarget && !full && onClose()}>
      <div className="sw-sheet" data-floating={floating || undefined} style={{ height: full ? '100%' : `calc(${detent} + ${Math.max(0, -dy)}px)`, maxHeight: full ? undefined : LARGE_SHEET, background: floating ? undefined : background, borderRadius: full ? 0 : floating ? 36 : glass ? '36px 36px 0 0' : '12px 12px 0 0', transform: `translateY(${Math.max(0, dy)}px)`, transition: from.current === null ? 'height .35s cubic-bezier(.25, .8, .3, 1), transform .3s' : 'none' }}>
        {!full && (
          <div className="sw-grab"
            onPointerDown={(e) => { from.current = e.clientY; e.currentTarget.setPointerCapture(e.pointerId); }}
            onPointerMove={(e) => from.current !== null && setDy(Math.max(level < detents.length - 1 ? -600 : 0, e.clientY - from.current))}
            onPointerUp={drop} onPointerCancel={drop}
          >{handle && <i />}</div>
        )}
        {children}
      </div>
    </div>
  );
}

const PANEL = new Implicit('rect', [{ label: 'cornerRadius', v: 26 }]);
/**
 * A menu or pop-up drawn by us, inside the phone's screen. Browser pop-ups such as <select> ignore the canvas's zoom and
 * would open somewhere else in the window. It hangs from the screen itself, so no list or card can cut it off.
 * Menus close when an item is chosen; dialogs stay until you tap outside. `lift` is the view a context menu belongs to.
 */
export function Floating({ anchor, label, role, lift, onClose, children }: { anchor: DOMRect; label?: string; role: 'menu' | 'listbox' | 'dialog'; lift?: Element; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const copy = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState<CSSProperties>({ visibility: 'hidden' });
  const screen = document.querySelector<HTMLElement>('.sw-screen')!;
  const box = screen.getBoundingClientRect();
  const dialog = role === 'dialog';
  useLayoutEffect(() => {
    const el = ref.current!;
    const place = () => {
      const s = screen.getBoundingClientRect();
      const a = { left: anchor.left - s.left, right: anchor.right - s.left, top: anchor.top - s.top, bottom: anchor.bottom - s.top };
      const [top, bottom] = [12 + (s.height > 500 ? 47 : 0), s.height - 24];
      const list = el.lastElementChild as HTMLElement;
      const [w, h] = [el.offsetWidth, list.scrollHeight];
      const [below, above] = [bottom - a.bottom - 6, a.top - top - 6];
      const down = h <= below || below >= above;
      // A dialog shows all of itself, over its button if it must. A long menu scrolls instead.
      const height = Math.min(h, dialog ? bottom - top : Math.max(88, down ? below : above));
      const y = down ? a.bottom + 6 : a.top - 6 - height;
      // Pop-ups line up with the end of their button, or its start on the other half of the screen.
      const end = (a.left + a.right) / 2 > s.width / 2;
      setAt({ left: Math.max(10, Math.min(end ? a.right - w : a.left, s.width - w - 10)), top: Math.max(Math.min(top, y), Math.min(y, bottom - height)), maxHeight: height, transformOrigin: `${end ? 'right' : 'left'} ${down ? 'top' : 'bottom'}` });
    };
    place();
    if (lift && copy.current && !copy.current.firstChild) copy.current.append(lift.cloneNode(true));
    const o = new ResizeObserver(place);
    if (dialog && el.lastElementChild?.firstElementChild) o.observe(el.lastElementChild.firstElementChild);
    return () => o.disconnect();
  }, [anchor]);
  // Hidden elements cannot take the focus, so this waits until the panel has its place.
  const ready = at.visibility !== 'hidden';
  useEffect(() => {
    if (!ready) return;
    const el = ref.current!;
    const chosen = dialog ? null : el.querySelector<HTMLElement>('[aria-selected="true"]');
    (chosen ?? el).focus({ preventScroll: true });
    chosen?.scrollIntoView({ block: 'nearest' });
  }, [ready]);
  const move = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') { e.stopPropagation(); onClose(); return; }
    const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    if (!step || dialog) return;
    e.preventDefault();
    const list = [...ref.current!.querySelectorAll('button')];
    list[(list.indexOf(document.activeElement as HTMLButtonElement) + step + list.length) % list.length]?.focus();
  };
  // React passes events from here to whatever opened the menu, which must not react to them.
  const own = (e: React.SyntheticEvent) => e.stopPropagation();
  const glass = document.documentElement.classList.contains('ios26');
  return createPortal(
    <div className="sw-float" onClick={own} onPointerDown={own} onPointerMove={own} onPointerUp={own}>
      <div className="sw-scrim" data-dim={lift ? '' : undefined} onPointerDown={onClose} onContextMenu={(e) => { e.preventDefault(); onClose(); }} />
      {lift && <div ref={copy} className="sw-lift" inert aria-hidden style={{ left: anchor.left - box.left, top: anchor.top - box.top, width: anchor.width, height: anchor.height }} />}
      {/* Items keep their clicks to themselves, so the menu listens first. It closes a moment later, because React would
          otherwise remove the item before its own handler runs. */}
      <div ref={ref} className={`sw-menu${glass ? ' lg' : ''}${document.documentElement.classList.contains('dark') ? ' lg-dark' : ''}`} role={role} aria-label={label} tabIndex={-1} style={at} onKeyDown={move} onClickCapture={dialog ? undefined : () => setTimeout(onClose)}>
        {glass && <Surface shape={PANEL} />}
        <div className="sw-menulist">{children}</div>
      </div>
    </div>,
    screen,
  );
}

export function Popup({ style, label, name, children }: Div & { label: ReactNode; name?: string }) {
  const [anchor, setAnchor] = useState<DOMRect | null>(null);
  return (
    <div style={style}>
      <button type="button" className="sw-button" aria-label={name} aria-haspopup="menu" aria-expanded={Boolean(anchor)} onClick={(e) => { e.stopPropagation(); setAnchor(e.currentTarget.getBoundingClientRect()); }}>{label}</button>
      {anchor && <Floating anchor={anchor} label={name} role="menu" onClose={() => setAnchor(null)}>{children}</Floating>}
    </div>
  );
}

/** SwiftUI's menu picker: the current choice with arrows, opening a list with a checkmark. */
export function PickerMenu({ title, color, disabled, at, options, onPick }: { title: string; color: string; disabled: boolean; at: number; options: { key: string; text: string; view: ReactNode }[]; onPick: (i: number) => void }) {
  const [anchor, setAnchor] = useState<DOMRect | null>(null);
  return (
    <>
      <button type="button" className="sw-pick" role="combobox" aria-label={title} aria-haspopup="listbox" aria-expanded={Boolean(anchor)} aria-valuetext={options[at]?.text} disabled={disabled} style={{ color }} onClick={(e) => { e.stopPropagation(); setAnchor(e.currentTarget.getBoundingClientRect()); }}>
        <span>{options[at]?.text ?? ''}</span><svg viewBox="0 0 12 16" aria-hidden><path d="m3 6 3-3 3 3M3 10l3 3 3-3" /></svg>
      </button>
      {anchor && <Floating anchor={anchor} label={title} role="listbox" onClose={() => setAnchor(null)}>{options.map((o, i) => <button key={o.key} type="button" role="option" aria-selected={i === at} className="sw-menuitem" onClick={() => onPick(i)}><svg viewBox="0 0 16 16" aria-hidden style={{ visibility: i === at ? 'visible' : 'hidden' }}><path d="m3 8.500 3.400 3.500L13 4.500" /></svg>{o.view}</button>)}</Floating>}
    </>
  );
}

export function ContextMenu({ style, children, items }: Div & { items: ReactNode }) {
  const [anchor, setAnchor] = useState<DOMRect | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  const open = () => setAnchor((ref.current!.firstElementChild ?? ref.current!).getBoundingClientRect());
  return (
    <Gestures style={style} onLongPress={open}>
      <div ref={ref} style={{ display: 'contents' }} onContextMenu={(e) => { e.preventDefault(); open(); }}>{children}</div>
      {anchor && <Floating anchor={anchor} role="menu" lift={ref.current?.firstElementChild ?? undefined} onClose={() => setAnchor(null)}>{items}</Floating>}
    </Gestures>
  );
}

// MARK: Tab bar

/**
 * Chooses a tab with the finger itself. Phones swallow the click that ends a scroll, which made tabs seem dead.
 * Clicks still work for keyboards and assistive tools.
 */
export function tapped(choose: () => void) {
  let start: [number, number] | null = null;
  return {
    onPointerDown: (e: React.PointerEvent) => { start = [e.clientX, e.clientY]; },
    onPointerUp: (e: React.PointerEvent) => { if (start && e.button === 0 && Math.hypot(e.clientX - start[0], e.clientY - start[1]) < 16) choose(); start = null; },
    onClick: (e: React.MouseEvent) => { if (e.detail === 0) choose(); },
  };
}

const SNAP = 'translate .5s cubic-bezier(.22, 1.25, .36, 1), scale .45s cubic-bezier(.22, 1.25, .36, 1), background .25s, box-shadow .25s';

/**
 * The iOS 26 tab bar, also used for segmented pickers. Press and slide: a glass lens (or plain pill) follows the finger,
 * and the choice is made when it is let go.
 */
export function GlassTabBar({ className, tint, ink, at, onPick, surface, lens, tabs, role = 'tab', inset = 4, label, disabled, style }: { className: string; tint?: string; ink?: string; at: number; onPick: (i: number) => void; surface?: ReactNode; lens: ReactNode; tabs: { key: string; color?: string; content: ReactNode; name?: string }[]; role?: 'tab' | 'radio'; inset?: number; label?: string; disabled?: boolean; style?: CSSProperties }) {
  const bar = useRef<HTMLDivElement>(null);
  const pill = useRef<HTMLElement>(null);
  const live = useRef({ at, onPick, lens: Boolean(lens) });
  live.current = { at, onPick, lens: Boolean(lens) };
  const drag = useRef<{ id: number; from: number; on: boolean; target: number; x: number; v: number; last: number; time: number; frame: number } | null>(null);
  const buttons = () => [...bar.current!.querySelectorAll<HTMLElement>(':scope > button')];
  /** Where the lens rests for a tab, as a distance from its place in the layout. */
  const rest = (i: number) => { const b = buttons()[i]; return b && pill.current ? b.offsetLeft - pill.current.offsetLeft : 0; };
  const settle = (animate: boolean) => {
    const p = pill.current;
    if (!p) return;
    p.style.transition = !animate ? 'none' : lens ? SNAP : 'translate .25s cubic-bezier(.25, .8, .3, 1)';
    p.style.translate = `${rest(live.current.at)}px 0`;
    p.style.scale = '1';
    for (const b of buttons()) { b.style.removeProperty('--near'); b.removeAttribute('data-over'); }
  };
  const before = useRef(-1);
  useLayoutEffect(() => {
    if (!drag.current?.on) settle(before.current >= 0 && before.current !== at);
    before.current = at;
  });
  useEffect(() => { const o = new ResizeObserver(() => { if (!drag.current?.on) settle(false); }); o.observe(bar.current!); return () => { o.disconnect(); cancelAnimationFrame(drag.current?.frame ?? 0); }; }, []);

  const nearest = (x: number) => { const all = buttons().map((b) => { const r = b.getBoundingClientRect(); return Math.abs(r.left + r.width / 2 - x); }); return all.indexOf(Math.min(...all)); };
  const step = (now: number) => {
    const d = drag.current;
    const p = pill.current;
    if (!d?.on || !p) return;
    // A damped spring pulls the lens to the finger; its speed stretches the drop.
    const dt = Math.min(0.032, (now - d.time) / 1000 || 0.016);
    d.time = now;
    d.v += ((d.target - d.x) * 620 - d.v * 38) * dt;
    d.x += d.v * dt;
    const stretch = Math.min(0.2, Math.abs(d.v) / 4200);
    p.style.translate = `${d.x}px 0`;
    if (live.current.lens) p.style.scale = `${1.08 + stretch} ${Math.max(0.8, 0.94 + 0.1 * (1 - stretch * 5) - stretch * 0.6)}`;
    const middle = p.offsetLeft + d.x + p.offsetWidth / 2;
    for (const b of buttons()) b.style.setProperty('--near', String(Math.max(0, 1 - Math.abs(b.offsetLeft + b.offsetWidth / 2 - middle) / (b.offsetWidth * 0.8)).toFixed(3)));
    d.frame = requestAnimationFrame(step);
  };
  const aim = (x: number) => {
    const p = pill.current!;
    const b = bar.current!;
    const r = b.getBoundingClientRect();
    // The canvas can be zoomed, so convert screen distances back to points.
    const left = ((x - r.left) / r.width) * b.offsetWidth - p.offsetWidth / 2;
    return Math.max(inset, Math.min(b.offsetWidth - p.offsetWidth - inset, left)) - p.offsetLeft;
  };
  const end = (e: React.PointerEvent, choose: boolean) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    cancelAnimationFrame(d.frame);
    drag.current = null;
    bar.current!.removeAttribute('data-dragging');
    if (choose) { const i = nearest(e.clientX); if (i !== live.current.at || (!d.on && role === 'tab')) live.current.onPick(i); }
    requestAnimationFrame(() => { if (!drag.current) settle(true); });
  };
  return (
    <div ref={bar} className={`${className} lg-scrub`} role={role === 'radio' ? 'radiogroup' : undefined} aria-label={label} style={{ ...style, '--tab-tint': tint, '--tab-ink': ink } as CSSProperties} onClick={(e) => { if (role === 'radio') e.stopPropagation(); }}
      onPointerDown={(e) => { if (e.button !== 0 || drag.current || disabled) return; if (role === 'radio') e.stopPropagation(); e.currentTarget.setPointerCapture(e.pointerId); drag.current = { id: e.pointerId, from: e.clientX, on: false, target: 0, x: rest(live.current.at), v: 0, last: live.current.at, time: performance.now(), frame: 0 }; }}
      onPointerMove={(e) => {
        const d = drag.current;
        if (!d || d.id !== e.pointerId) return;
        if (!d.on) {
          if (Math.abs(e.clientX - d.from) < 5) return;
          d.on = true;
          d.time = performance.now();
          bar.current!.setAttribute('data-dragging', '');
          if (pill.current) pill.current.style.transition = 'background .2s, box-shadow .2s';
          d.frame = requestAnimationFrame(step);
        }
        d.target = aim(e.clientX);
        const i = nearest(e.clientX);
        if (i !== d.last || !bar.current!.querySelector('[data-over]')) { d.last = i; buttons().forEach((b, k) => b.toggleAttribute('data-over', k === i)); }
      }}
      onPointerUp={(e) => end(e, true)} onPointerCancel={(e) => end(e, false)}
    >
      {surface}
      {at >= 0 && <i ref={pill} className="lg-pill" style={{ width: `calc((100% - ${inset * 2}px) / ${tabs.length})` }}>{lens}</i>}
      {tabs.map((t, i) => <button key={t.key} type="button" role={role} aria-label={t.name} {...(role === 'tab' ? { 'aria-selected': i === at } : { 'aria-checked': i === at })} disabled={disabled} style={{ color: t.color }} onClick={(e) => { if (e.detail === 0) onPick(i); }}>{t.content}</button>)}
    </div>
  );
}

/** Text input that keeps the caret stable while the bound value round-trips through Swift. */
export function Field({ value, onChange, multiline, focused, onFocus, onSubmit, style, ...rest }: {
  value: string;
  onChange: (v: string) => void;
  multiline?: boolean;
  focused?: boolean;
  onFocus?: (on: boolean) => void;
  onSubmit?: () => void;
  style: CSSProperties;
  type?: string;
  placeholder?: string;
  disabled?: boolean;
  inputMode?: 'numeric' | 'decimal' | 'email' | 'tel' | 'url' | 'text';
}) {
  const ref = useRef<any>(null);
  useEffect(() => {
    if (focused === undefined) return;
    if (focused && document.activeElement !== ref.current) ref.current?.focus();
    if (!focused && document.activeElement === ref.current) ref.current?.blur();
  }, [focused]);
  const props = {
    ...rest, ref, value, style, className: 'sw-field',
    onChange: (e: { target: { value: string } }) => onChange(e.target.value),
    onFocus: () => onFocus?.(true),
    onBlur: () => onFocus?.(false),
  };
  return multiline ? <textarea {...props} /> : <input {...props} autoCapitalize="off" autoComplete="off" spellCheck={false} onKeyDown={(e) => { if (e.key === 'Enter') { onSubmit?.(); ref.current?.blur(); } }} />;
}
