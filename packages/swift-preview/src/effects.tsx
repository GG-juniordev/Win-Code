// Effects that depend on where a view is or what it draws: mesh gradients, scroll transitions and visual effects,
// masks, transitions when a view appears, and symbol effects.
import { useEffect, useLayoutEffect, useRef, type CSSProperties, type ReactNode } from 'react';

// MARK: Mesh gradients

type Rgba = [number, number, number, number];
const probe = typeof document === 'undefined' ? null : document.createElement('canvas').getContext('2d', { willReadFrequently: true });
function rgbaOf(css: string): Rgba {
  if (!probe) return [0, 0, 0, 1];
  probe.clearRect(0, 0, 1, 1);
  probe.fillStyle = css;
  probe.fillRect(0, 0, 1, 1);
  const [r, g, b, a] = probe.getImageData(0, 0, 1, 1).data;
  return [r, g, b, a / 255];
}
const meshes = new Map<string, string>();
/**
 * Draws a mesh gradient as an image. Points and colours are interpolated smoothly across each cell, then the
 * cells are filled in small pieces, which a browser can do quickly at any size.
 */
export function meshImage(width: number, height: number, points: [number, number][], colors: string[], smooth = true): string {
  const key = JSON.stringify([width, height, points, colors, smooth]);
  const known = meshes.get(key);
  if (known) return known;
  const c = document.createElement('canvas');
  const [W, H] = [160, 160];
  c.width = W;
  c.height = H;
  const g = c.getContext('2d')!;
  const rgba = colors.map(rgbaOf);
  const at = (i: number, j: number) => Math.min(height - 1, Math.max(0, j)) * width + Math.min(width - 1, Math.max(0, i));
  // Catmull-Rom along each axis keeps the surface smooth through the given points.
  const spline = (p0: number, p1: number, p2: number, p3: number, t: number) => 0.5 * (2 * p1 + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (-p0 + 3 * p1 - 3 * p2 + p3) * t * t * t);
  const ease = (t: number) => (smooth ? t * t * (3 - 2 * t) : t);
  const sample = (u: number, v: number) => {
    const [i, j] = [Math.min(width - 2, Math.floor(u)), Math.min(height - 2, Math.floor(v))];
    const [s, t] = [u - i, v - j];
    const pos = [0, 1].map((k) => {
      const row = (jj: number) => spline(points[at(i - 1, jj)][k], points[at(i, jj)][k], points[at(i + 1, jj)][k], points[at(i + 2, jj)][k], s);
      return spline(row(j - 1), row(j), row(j + 1), row(j + 2), t);
    });
    const [a, b] = [ease(s), ease(t)];
    const col = [0, 1, 2, 3].map((k) => (rgba[at(i, j)][k] * (1 - a) + rgba[at(i + 1, j)][k] * a) * (1 - b) + (rgba[at(i, j + 1)][k] * (1 - a) + rgba[at(i + 1, j + 1)][k] * a) * b);
    return { x: pos[0] * W, y: pos[1] * H, col };
  };
  const steps = 24;
  for (let cj = 0; cj < height - 1; cj++) for (let ci = 0; ci < width - 1; ci++) for (let y = 0; y < steps; y++) for (let x = 0; x < steps; x++) {
    const q = [[x, y], [x + 1, y], [x + 1, y + 1], [x, y + 1]].map(([dx, dy]) => sample(ci + dx / steps, cj + dy / steps));
    const m = sample(ci + (x + 0.5) / steps, cj + (y + 0.5) / steps).col;
    const fillStyle = `rgba(${Math.round(m[0])},${Math.round(m[1])},${Math.round(m[2])},${m[3].toFixed(3)})`;
    g.fillStyle = fillStyle;
    g.strokeStyle = fillStyle;
    g.beginPath();
    q.forEach((p, k) => (k ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y)));
    g.closePath();
    g.fill();
    g.stroke();
  }
  const url = `url(${c.toDataURL()})`;
  meshes.set(key, url);
  if (meshes.size > 40) meshes.delete(meshes.keys().next().value!);
  return url;
}

// MARK: Scroll position

export interface Place { scroll: DOMRect | null; self: DOMRect; screen: DOMRect; axis: 'h' | 'v' }
/**
 * Calls `style` with where the view sits, inside its scroll view and on the screen, each time either moves, and
 * applies the result straight to the element. Used by scrollTransition and visualEffect.
 */
export function Placed({ style, base, axis, children }: { style: (p: Place) => CSSProperties; base: CSSProperties; axis?: 'h' | 'v'; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const latest = useRef(style);
  latest.current = style;
  const measure = useRef<() => void>(() => {});
  useLayoutEffect(() => {
    const el = ref.current!;
    const scroller = (dir?: 'h' | 'v') => {
      for (let p = el.parentElement; p; p = p.parentElement) {
        if (!p.classList.contains('sw-scroll') && !p.classList.contains('sw-list')) continue;
        const s = getComputedStyle(p);
        const h = /(auto|scroll)/.test(s.overflowX);
        if (!dir || (dir === 'h' ? h : /(auto|scroll)/.test(s.overflowY))) return { el: p, axis: (h ? 'h' : 'v') as 'h' | 'v' };
      }
      return null;
    };
    const host = scroller(axis);
    const screen = document.querySelector('.sw-screen') ?? document.body;
    let frame = 0;
    const apply = () => {
      frame = 0;
      // The element's own transform must not count, so measure its untransformed box.
      const was = el.style.transform;
      el.style.transform = 'none';
      const self = el.getBoundingClientRect();
      el.style.transform = was;
      Object.assign(el.style, latest.current({ scroll: host?.el.getBoundingClientRect() ?? null, self, screen: screen.getBoundingClientRect(), axis: host?.axis ?? 'v' }));
    };
    const later = () => { if (!frame) frame = requestAnimationFrame(apply); };
    measure.current = apply;
    apply();
    const targets = [host?.el, ...(host ? [scroller(host.axis === 'h' ? 'v' : 'h')?.el] : [])].filter(Boolean) as HTMLElement[];
    for (const t of targets) t.addEventListener('scroll', later, { passive: true });
    const o = new ResizeObserver(later);
    o.observe(el);
    return () => { cancelAnimationFrame(frame); for (const t of targets) t.removeEventListener('scroll', later); o.disconnect(); };
  }, []);
  // A redraw may change what the closure returns, so measure again the same way.
  useLayoutEffect(() => measure.current());
  return <div ref={ref} style={base}>{children}</div>;
}

/** How far a view has left the visible part of its scroll view: 0 when fully visible, towards -1 before it and 1 after. */
export function phaseOf(p: Place): number {
  if (!p.scroll) return 0;
  const [lo, hi, a, b] = p.axis === 'h' ? [p.scroll.left, p.scroll.right, p.self.left, p.self.right] : [p.scroll.top, p.scroll.bottom, p.self.top, p.self.bottom];
  const size = Math.max(1, b - a);
  if (a < lo - 0.5) return -Math.min(1, (lo - a) / size);
  if (b > hi + 0.5) return Math.min(1, (b - hi) / size);
  return 0;
}

// MARK: Masks

/**
 * Shows its content through the shape of `mask`. The mask is laid out invisibly in the same place, then painted
 * onto a canvas (text, images, shapes and filled boxes) whose picture becomes a CSS mask.
 */
export function Masked({ style, mask, children }: { style: CSSProperties; mask: ReactNode; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const host = ref.current!;
    const art = host.lastElementChild as HTMLElement;
    const shown = host.firstElementChild as HTMLElement;
    let frame = 0;
    const paint = () => {
      frame = 0;
      const box = host.getBoundingClientRect();
      if (!box.width || !box.height) return;
      const scale = Math.min(3, devicePixelRatio || 1);
      const c = document.createElement('canvas');
      c.width = Math.ceil(box.width * scale);
      c.height = Math.ceil(box.height * scale);
      const g = c.getContext('2d')!;
      g.scale(scale, scale);
      g.translate(-box.left, -box.top);
      drawMask(g, art);
      const url = `url(${c.toDataURL()})`;
      Object.assign(shown.style, { maskImage: url, webkitMaskImage: url, maskSize: '100% 100%', webkitMaskSize: '100% 100%', maskRepeat: 'no-repeat', webkitMaskRepeat: 'no-repeat' });
    };
    const later = () => { if (!frame) frame = requestAnimationFrame(paint); };
    paint();
    void document.fonts?.ready.then(later);
    const o = new ResizeObserver(later);
    o.observe(host);
    o.observe(art);
    const m = new MutationObserver(later);
    m.observe(art, { subtree: true, childList: true, characterData: true, attributes: true });
    return () => { cancelAnimationFrame(frame); o.disconnect(); m.disconnect(); };
  }, []);
  return (
    <div ref={ref} style={{ ...style, position: 'relative', display: 'grid' }}>
      <div style={{ gridArea: '1/1', display: 'grid', minWidth: 0, minHeight: 0 }}>{children}</div>
      <div aria-hidden style={{ gridArea: '1/1', display: 'grid', minWidth: 0, minHeight: 0, visibility: 'hidden', pointerEvents: 'none' }}>{mask}</div>
    </div>
  );
}

function drawMask(g: CanvasRenderingContext2D, root: HTMLElement) {
  const walk = (el: Element, alpha: number) => {
    const s = getComputedStyle(el);
    const a = alpha * Number(s.opacity || 1);
    if (s.display === 'none' || a <= 0) return;
    g.globalAlpha = a;
    const r = el.getBoundingClientRect();
    const background = s.backgroundColor;
    if (background && !/rgba\(.*, 0\)$|transparent/.test(background)) {
      g.fillStyle = background;
      g.beginPath();
      g.roundRect(r.left, r.top, r.width, r.height, parseFloat(s.borderTopLeftRadius) || 0);
      g.fill();
    }
    if (el instanceof HTMLImageElement && el.complete) g.drawImage(el, r.left, r.top, r.width, r.height);
    if (el instanceof SVGPathElement) {
      const svg = el.ownerSVGElement!.getBoundingClientRect();
      g.save();
      g.translate(svg.left, svg.top);
      g.fillStyle = '#000';
      if (s.fill !== 'none') g.fill(new Path2D(el.getAttribute('d') ?? ''));
      if (s.stroke !== 'none') { g.lineWidth = parseFloat(s.strokeWidth) || 1; g.strokeStyle = '#000'; g.stroke(new Path2D(el.getAttribute('d') ?? '')); }
      g.restore();
    }
    for (const n of el.childNodes) {
      if (n.nodeType === Node.ELEMENT_NODE) walk(n as Element, a);
      else if (n.nodeType === Node.TEXT_NODE && n.textContent?.trim()) drawText(g, n as Text, s, a);
    }
  };
  walk(root, 1);
}
function drawText(g: CanvasRenderingContext2D, text: Text, s: CSSStyleDeclaration, alpha: number) {
  g.globalAlpha = alpha;
  g.fillStyle = '#000';
  g.font = `${s.fontStyle} ${s.fontWeight} ${s.fontSize} ${s.fontFamily}`;
  g.textBaseline = 'alphabetic';
  if ('letterSpacing' in g) (g as any).letterSpacing = s.letterSpacing === 'normal' ? '0px' : s.letterSpacing;
  // Draw each character where the browser put it, so wrapping and alignment match exactly.
  const range = document.createRange();
  const content = text.textContent ?? '';
  const m = g.measureText('M');
  for (let i = 0; i < content.length; i++) {
    if (!content[i].trim()) continue;
    range.setStart(text, i);
    range.setEnd(text, i + 1);
    const r = range.getBoundingClientRect();
    if (!r.width) continue;
    const ascent = m.fontBoundingBoxAscent ?? m.actualBoundingBoxAscent;
    const descent = m.fontBoundingBoxDescent ?? m.actualBoundingBoxDescent;
    g.fillText(content[i], r.left, r.top + (r.height - ascent - descent) / 2 + ascent);
  }
}

// MARK: Appearing and changing

/** Keyframes for a SwiftUI transition, from where an inserted view starts. */
export type Frame = { opacity?: number; transform?: string; filter?: string };
/** Plays a transition when the view first appears during an animated change. */
export function Enter({ style, from, children }: { style: CSSProperties; from: Frame | null; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const root = document.documentElement;
    if (!from || !root.classList.contains('animating') || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const timing = getComputedStyle(root).getPropertyValue('--t').trim().split(/\s+(?![^(]*\))/);
    const ms = (parseFloat(timing[0]) || 0.35) * 1000;
    ref.current?.animate([{ opacity: 1, transform: 'none', filter: 'none', ...from }, { opacity: 1, transform: 'none', filter: 'none' }], { duration: ms, easing: timing[1] ?? 'ease', delay: (parseFloat(timing[2]) || 0) * 1000, fill: 'backwards' });
  }, []);
  return <div ref={ref} style={style}>{children}</div>;
}

// MARK: Repeating animations

/** The inline style of every element on the screen. */
export function styles(): Map<Element, string> {
  const out = new Map<Element, string>();
  for (const e of document.querySelectorAll('.sw-screen [style]')) out.set(e, e.getAttribute('style') ?? '');
  return out;
}
const ANIMATED = ['transform', 'translate', 'rotate', 'scale', 'opacity', 'filter', 'background-color', 'color', 'width', 'height', 'box-shadow', 'border-radius', 'margin-top', 'margin-left', 'inset'];
const looping = new WeakMap<Element, Animation>();
/**
 * Plays the style changes of the latest drawing as a repeating animation, as `repeatForever` does: each changed
 * element moves between its old and new style, reversing each time when `reverse` is set.
 */
export function repeatChanges(before: Map<Element, string>, timing: string, repeat: { count: number; reverse: boolean }) {
  const [duration, easing, delay] = timing.split(/\s+(?![^(]*\))/);
  const was = document.createElement('div');
  for (const [el, old] of before) {
    if (!el.isConnected) continue;
    const now = el.getAttribute('style') ?? '';
    if (now === old) continue;
    was.setAttribute('style', old);
    const style = (el as HTMLElement).style;
    const from: Record<string, string> = {};
    const to: Record<string, string> = {};
    for (const p of ANIMATED) {
      const [a, b] = [was.style.getPropertyValue(p), style.getPropertyValue(p)];
      if (a === b) continue;
      const key = p.replace(/-(\w)/g, (_, c: string) => c.toUpperCase());
      from[key] = a || (p === 'opacity' ? '1' : p === 'transform' ? 'none' : '');
      to[key] = b || (p === 'opacity' ? '1' : p === 'transform' ? 'none' : '');
    }
    if (!Object.keys(to).length) continue;
    looping.get(el)?.cancel();
    looping.set(el, el.animate([from, to], { duration: (parseFloat(duration) || 0.35) * 1000, easing: easing ?? 'ease', delay: (parseFloat(delay) || 0) * 1000, iterations: repeat.count, direction: repeat.reverse ? 'alternate' : 'normal', fill: 'backwards' }));
  }
}

// MARK: Zoom transitions

/** Where each zoom source was when it was last touched, as pushing a page removes it. */
const sources = new Map<string, { rect: DOMRect; radius: string; at: number }>();
if (typeof document !== 'undefined') {
  document.addEventListener('pointerdown', (e) => {
    const el = (e.target as Element).closest?.('[data-zoom-source]') as HTMLElement | null;
    if (el) sources.set(el.dataset.zoomSource!, { rect: el.getBoundingClientRect(), radius: getComputedStyle(el.firstElementChild ?? el).borderRadius, at: Date.now() });
  }, true);
}
/** A page pushed with navigationTransition(.zoom): it grows out of the view that was tapped. */
export function Zoom({ style, source, children }: { style: CSSProperties; source: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const from = sources.get(source);
    const page = ref.current?.closest('.lg-nav') as HTMLElement | null;
    if (!from || !page || Date.now() - from.at > 2000 || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    sources.delete(source);
    const to = page.getBoundingClientRect();
    const [sx, sy] = [from.rect.width / to.width, from.rect.height / to.height];
    page.style.animation = 'none';
    page.animate([
      { transformOrigin: '0 0', transform: `translate(${from.rect.left - to.left}px, ${from.rect.top - to.top}px) scale(${sx}, ${sy})`, clipPath: `inset(0 round ${parseFloat(from.radius) / Math.min(sx, sy) || 0}px)`, opacity: 0.6 },
      { transformOrigin: '0 0', transform: 'none', clipPath: 'inset(0 round 0px)', opacity: 1 },
    ], { duration: 450, easing: 'cubic-bezier(.22, 1, .36, 1)' });
  }, []);
  return <div ref={ref} style={style}>{children}</div>;
}

/** A view that has been removed, playing its transition backwards while its space closes. */
export function Exit({ style, to, ms, collapse, children }: { style: CSSProperties; to: Frame | null; ms: number; collapse?: 'h' | 'v'; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = ref.current!;
    const timing = getComputedStyle(document.documentElement).getPropertyValue('--t').trim().split(/\s+(?![^(]*\))/);
    const size = collapse === 'v' ? { height: `${el.offsetHeight}px` } : collapse === 'h' ? { width: `${el.offsetWidth}px` } : {};
    const gone = collapse === 'v' ? { height: '0px', marginBlock: '-4px' } : collapse === 'h' ? { width: '0px', marginInline: '-4px' } : {};
    el.animate([{ opacity: 1, transform: 'none', filter: 'none', ...size }, { opacity: 1, transform: 'none', filter: 'none', ...(to ?? { opacity: 0 }), ...gone }], { duration: ms, easing: timing[1] ?? 'ease', fill: 'forwards' });
  }, []);
  return <div ref={ref} aria-hidden inert style={{ ...style, pointerEvents: 'none', overflow: collapse ? 'hidden' : undefined, minWidth: 0, minHeight: 0 }}>{children}</div>;
}

/** Replays a CSS animation, such as a symbol's bounce, each time `value` changes after the first time. */
export function Bump({ style, value, effect, children }: { style: CSSProperties; value: string; effect: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const first = useRef(true);
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    const el = ref.current!;
    el.removeAttribute('data-bump');
    void el.offsetWidth;
    el.setAttribute('data-bump', effect);
  }, [value]);
  return <div ref={ref} style={style} onAnimationEnd={(e) => { if (e.target === e.currentTarget) e.currentTarget.removeAttribute('data-bump'); }}>{children}</div>;
}
