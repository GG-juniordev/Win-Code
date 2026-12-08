// Interactive React pieces used by the renderer.
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';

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
  return (
    <button type="button" role="switch" aria-checked={on} aria-label={label} disabled={disabled} className="sw-switch" style={{ background: on ? tint : 'var(--sw-track)' }} onClick={(e) => { e.stopPropagation(); onChange(!on); }}>
      <span />
    </button>
  );
}

export const LARGE_SHEET = '92%';
export function Sheet({ onClose, detent, background, children, full, handle, glass }: { onClose: () => void; detent: string; background: string; children: ReactNode; full: boolean; handle: boolean; glass: boolean }) {
  const [dy, setDy] = useState(0);
  const from = useRef<number | null>(null);
  // On iOS 26, partial sheets are glass panels that float clear of the screen edges.
  const floating = glass && !full && detent !== LARGE_SHEET;
  return (
    <div className="sw-overlay" style={{ background: full ? 'none' : 'rgba(0,0,0,.2)' }} onClick={(e) => e.target === e.currentTarget && !full && onClose()}>
      <div className="sw-sheet" data-floating={floating || undefined} style={{ height: full ? '100%' : detent, background: floating ? undefined : background, borderRadius: full ? 0 : floating ? 36 : glass ? '36px 36px 0 0' : '12px 12px 0 0', transform: `translateY(${dy}px)` }}>
        {!full && (
          <div className="sw-grab"
            onPointerDown={(e) => { from.current = e.clientY; e.currentTarget.setPointerCapture(e.pointerId); }}
            onPointerMove={(e) => from.current !== null && setDy(Math.max(0, e.clientY - from.current))}
            onPointerUp={() => { if (dy > 100) onClose(); else setDy(0); from.current = null; }}
          >{handle && <i />}</div>
        )}
        {children}
      </div>
    </div>
  );
}

export function Popup({ style, label, name, children }: Div & { label: ReactNode; name?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <div style={{ ...style, position: 'relative' }}>
      <button type="button" className="sw-button" aria-label={name} aria-haspopup="menu" aria-expanded={open} onClick={(e) => { e.stopPropagation(); setOpen(!open); }}>{label}</button>
      {open && <div className="sw-scrim" onClick={(e) => { e.stopPropagation(); setOpen(false); }} />}
      {open && <div className="sw-menu" role="menu" onClick={() => setOpen(false)}>{children}</div>}
    </div>
  );
}

export function ContextMenu({ style, children, items }: Div & { items: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <Gestures style={{ ...style, position: 'relative' }} onLongPress={() => setOpen(true)}>
      <div style={{ display: 'contents' }} onContextMenu={(e) => { e.preventDefault(); setOpen(true); }}>{children}</div>
      {open && <div className="sw-scrim" onClick={(e) => { e.stopPropagation(); setOpen(false); }} />}
      {open && <div className="sw-menu" role="menu" onClick={() => setOpen(false)}>{items}</div>}
    </Gestures>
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
  return multiline ? <textarea {...props} /> : <input {...props} autoCapitalize="off" spellCheck={false} onKeyDown={(e) => { if (e.key === 'Enter') { onSubmit?.(); ref.current?.blur(); } }} />;
}
