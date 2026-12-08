// Liquid Glass surfaces, and the merged shape a GlassEffectContainer draws between them.
import { useId, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { named, nameOf } from './style';
import { Implicit, Node, num } from './values';

export interface GlassSpec { clear: boolean; identity: boolean; interactive: boolean; tint?: any }

/** Reads a Glass value such as `.regular.tint(.blue).interactive()`. */
export function readGlass(v: any): GlassSpec {
  const out: GlassSpec = { clear: false, identity: false, interactive: false };
  let interactive: boolean | undefined;
  for (let x = v; x instanceof Implicit; x = x.base) {
    if (x.name === 'clear') out.clear = true;
    if (x.name === 'identity') out.identity = true;
    // The outermost call wins, and `.tint(nil)` removes a tint.
    if (x.name === 'tint' && x.args && !('tint' in out)) out.tint = x.args[0]?.v;
    if (x.name === 'interactive') interactive ??= x.args?.[0]?.v !== false;
  }
  return { ...out, interactive: interactive ?? false };
}

/** Corner style for a glass shape. Glass is a capsule unless told otherwise. */
function corners(shape: any): CSSProperties {
  const kind = shape instanceof Node ? shape.kind : nameOf(shape);
  if (!kind || /capsule|circle/i.test(kind)) return {};
  if (/ellipse/i.test(kind)) return { borderRadius: '50%' };
  const radius = named(shape.args ?? [], 'cornerRadius');
  return { '--lg-r': `${radius !== undefined ? num(radius) : /concentric|containerRelative/i.test(kind) ? 26 : 0}px`, borderRadius: 'var(--lg-r)' } as CSSProperties;
}

// MARK: Measuring and bending

// Measured on iOS 26.5: how far inwards glass looks at each distance from its edge, in points.
const BEND: [number, number][] = [[0, 42], [1.5, 35], [2.5, 29.5], [3.5, 24], [5, 19], [7, 13.5], [9, 10], [13.5, 4.2], [18, 1.6], [22, 0.5], [26, 0]];
const bend = (d: number) => { for (let i = 1; i < BEND.length; i++) if (d < BEND[i][0]) { const [[a, x], [b, y]] = [BEND[i - 1], BEND[i]]; return x + ((y - x) * (d - a)) / (b - a); } return 0; };
const REACH = 42;

/** Distance from a point to the edge of a rounded rectangle centred on the origin. Negative inside. */
const distance = (x: number, y: number, w: number, h: number, r: number) => { const qx = Math.abs(x) - w / 2 + r; const qy = Math.abs(y) - h / 2 + r; return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r; };

/** Which way the nearest edge of a rounded rectangle faces. */
const facing = (x: number, y: number, w: number, h: number, r: number): [number, number] => { const qx = Math.abs(x) - w / 2 + r; const qy = Math.abs(y) - h / 2 + r; const [sx, sy] = [Math.sign(x) || 1, Math.sign(y) || 1]; if (qx > 0 && qy > 0) { const l = Math.hypot(qx, qy); return [(sx * qx) / l, (sy * qy) / l]; } return qx > qy ? [sx, 0] : [0, sy]; };

// Only Chromium can bend what is behind an element. Safari shows the same glass without the curved edge.
const canBend = typeof navigator !== 'undefined' && /Chrome\/\d/.test(navigator.userAgent) && !/iPhone|iPad/.test(navigator.userAgent);
if (canBend) document.documentElement.classList.add('chromium');
const lenses = new Map<string, string>();
let defs: SVGSVGElement | null = null;

/** Makes, or reuses, the filter that bends the backdrop of a shape this size. */
function lens(w: number, h: number, r: number, thin = false): string {
  const key = `${w}x${h}x${r}${thin ? 't' : ''}`;
  const known = lenses.get(key);
  if (known) return known;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const g = canvas.getContext('2d');
  if (!g) return '';
  const image = g.createImageData(w, h);
  // Small shapes have a proportionally smaller lens, and a thin one only bends its rim.
  const k = Math.min(1, Math.min(w, h) / 60) * (thin ? 0.5 : 1);
  // The lens follows a rounder shape than the outline, so straight lines curve well before a corner.
  const round = Math.max(r, Math.min(w / 2, h / 2, r + 12));
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const [px, py] = [x + 0.5 - w / 2, y + 0.5 - h / 2];
    const d = distance(px, py, w, h, r);
    const i = (y * w + x) * 4;
    let [dx, dy] = [0, 0];
    if (d > -40 * k) {
      const [nx, ny] = facing(px, py, w, h, round);
      const amount = (bend(Math.max(0, -(d + distance(px, py, w, h, round)) / 2) / k) * k * (thin ? 0.42 : 1)) / REACH;
      dx = -nx * amount;
      dy = -ny * amount;
    }
    image.data[i] = Math.round(128 + dx * 127);
    image.data[i + 1] = Math.round(128 + dy * 127);
    image.data[i + 2] = 128;
    image.data[i + 3] = 255;
  }
  g.putImageData(image, 0, 0);
  if (!defs) {
    defs = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    defs.setAttribute('style', 'position:absolute;width:0;height:0');
    defs.setAttribute('aria-hidden', 'true');
    document.body.append(defs);
  }
  const id = `lens-${key.replace(/\./g, '_')}`;
  defs.insertAdjacentHTML('beforeend', `<filter id="${id}" filterUnits="userSpaceOnUse" x="0" y="0" width="${w}" height="${h}" color-interpolation-filters="sRGB"><feImage href="${canvas.toDataURL()}" x="0" y="0" width="${w}" height="${h}" result="map" preserveAspectRatio="none"/><feDisplacementMap in="SourceGraphic" in2="map" scale="${(REACH * 256) / 127}" xChannelSelector="R" yChannelSelector="G"/></filter>`);
  const value = `url(#${id})`;
  lenses.set(key, value);
  if (lenses.size > 80) { const [old] = lenses.keys(); lenses.delete(old); document.getElementById(`lens-${old.replace(/\./g, '_')}`)?.remove(); }
  return value;
}

const settle = new WeakMap<Element, number>();
/** iOS uses a lighter recipe for small glass such as buttons, and bends light at every edge. */
function fit(el: HTMLElement) {
  const body = el.firstElementChild as HTMLElement;
  const [w, h] = [body.offsetWidth, body.offsetHeight];
  el.toggleAttribute('data-small', w * h < 9000);
  const r = parseFloat(getComputedStyle(el).getPropertyValue('--lg-r') || '9999');
  // Apple's corners start curving earlier than a circle does, when there is room for it.
  el.toggleAttribute('data-smooth', r > 0 && r * 1.528 <= Math.min(w, h) / 2);
  if (!canBend) return;
  // While a shape is changing size it goes without a lens, because each size needs its own.
  el.style.removeProperty('--lg-bend');
  clearTimeout(settle.get(el));
  const apply = () => { if (el.isConnected && w > 8 && h > 8 && w * h < 400_000) el.style.setProperty('--lg-bend', lens(w, h, Math.round(Math.min(r, w / 2, h / 2)), el.classList.contains('lg-thin'))); };
  if (lenses.has(`${w}x${h}x${Math.round(Math.min(r, w / 2, h / 2))}${el.classList.contains('lg-thin') ? 't' : ''}`) || !settle.has(el)) { settle.set(el, 0); apply(); } else settle.set(el, window.setTimeout(apply, 120));
}
const sizes = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver((list) => list.forEach((e) => fit(e.target as HTMLElement)));

export function Surface({ shape, tint, clear, merge, thin }: { shape?: any; tint?: string; clear?: boolean; merge?: boolean; thin?: boolean }) {
  const ref = useRef<HTMLSpanElement>(null);
  const circle = /circle/i.test(shape instanceof Node ? shape.kind : nameOf(shape));
  const style = { ...corners(shape), ...(tint ? { '--lg-tint': tint, '--lg-rim': 'rgba(255, 255, 255, .24)' } : {}) } as CSSProperties;
  useLayoutEffect(() => { const el = ref.current!; fit(el); sizes?.observe(el); return () => sizes?.unobserve(el); }, [JSON.stringify(style), circle]);
  return <span ref={ref} className={`lg-surface${clear ? ' lg-clear' : ''}${thin ? ' lg-thin' : ''}${circle ? ' lg-circle' : ''}`} data-merge={merge || undefined} data-tint={tint} style={style}><i className="lg-body lg-rim" /></span>;
}

// MARK: Merging

export interface Blob { x: number; y: number; w: number; h: number; r: number; tint: string }

const gap = (a: Blob, b: Blob) => Math.hypot(Math.max(0, b.x - a.x - a.w, a.x - b.x - b.w), Math.max(0, b.y - a.y - a.h, a.y - b.y - b.h));
const n = (v: number) => Math.round(v * 100) / 100;

/** Outline of several shapes flowing together. They reach for each other within `spacing`, and touch at half of it, as on iOS. */
export function outline(blobs: Blob[], spacing: number): string {
  const x0 = Math.floor(Math.min(...blobs.map((b) => b.x))) - 2;
  const y0 = Math.floor(Math.min(...blobs.map((b) => b.y))) - 2;
  const wide = Math.max(...blobs.map((b) => b.x + b.w)) + 2 - x0;
  const high = Math.max(...blobs.map((b) => b.y + b.h)) + 2 - y0;
  const step = wide * high > 120_000 ? 3 : wide * high > 40_000 ? 2 : 1;
  const [cols, rows] = [Math.ceil(wide / step) + 1, Math.ceil(high / step) + 1];
  const field = new Float32Array(cols * rows);
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
    let d = Infinity;
    let [gx, gy] = [0, 0];
    for (const b of blobs) {
      const [px, py] = [x0 + i * step - b.x - b.w / 2, y0 + j * step - b.y - b.h / 2];
      const next = distance(px, py, b.w, b.h, b.r);
      const [nx, ny] = facing(px, py, b.w, b.h, b.r);
      // Edges pull hardest when they face each other, which keeps the neck slim.
      const pull = (Math.max(0, spacing - Math.abs(d - next)) / spacing) ** 2 * ((1 - gx * nx - gy * ny) / 2);
      if (next < d) [gx, gy] = [nx, ny];
      d = Math.min(d, next) - (pull * spacing) / 4;
    }
    // A point exactly on the edge would make the outline ambiguous.
    field[j * cols + i] = d || 1e-4;
  }
  // Marching squares: cross every cell from where the edge enters to where it leaves, keeping the inside on the right.
  const at = (i: number, j: number) => field[j * cols + i];
  const next = new Map<string, string>();
  const points = new Map<string, [number, number]>();
  const cross = (i: number, j: number, across: boolean) => {
    const key = `${i},${j},${across ? 'h' : 'v'}`;
    if (!points.has(key)) { const a = at(i, j); const t = a / (a - at(across ? i + 1 : i, across ? j : j + 1)); points.set(key, [x0 + (i + (across ? t : 0)) * step, y0 + (j + (across ? 0 : t)) * step]); }
    return key;
  };
  for (let j = 0; j + 1 < rows; j++) for (let i = 0; i + 1 < cols; i++) {
    const c = [at(i, j) < 0, at(i + 1, j) < 0, at(i + 1, j + 1) < 0, at(i, j + 1) < 0];
    const edge = [() => cross(i, j, true), () => cross(i + 1, j, false), () => cross(i, j + 1, true), () => cross(i, j, false)];
    // The edge leaves the cell where inside turns to outside, going clockwise, and enters at the change before it.
    for (let k = 0; k < 4; k++) if (c[k] && !c[(k + 1) % 4]) { let m = (k + 3) % 4; while (c[m] === c[(m + 1) % 4] || c[m]) m = (m + 3) % 4; next.set(edge[m](), edge[k]()); }
  }
  let d = '';
  while (next.size) {
    const [start] = next.keys();
    let count = 0;
    for (let k: string | undefined = start; k && next.has(k); count++) { const [x, y] = points.get(k)!; d += `${count ? 'L' : 'M'}${n(x)} ${n(y)}`; const to: string = next.get(k)!; next.delete(k); k = to; }
    d += 'Z';
  }
  return d;
}

export interface Union { members: number[]; d: string; small: boolean; tints: { d: string; tint: string }[] }

/** Groups shapes close enough to influence each other, and outlines each group together. */
export function mergeBlobs(blobs: Blob[], spacing: number): Union[] {
  const group = blobs.map((_, i) => i);
  for (let i = 0; i < blobs.length; i++) for (let j = i + 1; j < blobs.length; j++) {
    if (gap(blobs[i], blobs[j]) >= Math.max(spacing, 0.5)) continue;
    const [from, to] = [group[j], group[i]];
    group.forEach((g, k) => { if (g === from) group[k] = to; });
  }
  return [...new Set(group)].flatMap((g) => {
    const members = group.flatMap((x, i) => (x === g ? [i] : []));
    if (members.length < 2) return [];
    const own = members.map((i) => blobs[i]);
    const d = outline(own, Math.max(spacing, 1));
    const same = own.every((b) => b.tint === own[0].tint);
    return [{ members, d, small: own.every((b) => b.w * b.h < 9000), tints: same ? (own[0].tint ? [{ d, tint: own[0].tint }] : []) : own.filter((b) => b.tint).map((b) => ({ d: outline([b], 1), tint: b.tint })) }];
  });
}

export function GlassGroup({ style, spacing, dark, children }: { style: CSSProperties; spacing: number; dark: boolean; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [unions, setUnions] = useState<Union[]>([]);
  const id = useId();
  const measure = () => {
    const root = ref.current;
    if (!root) return;
    const at = root.getBoundingClientRect();
    const items = [...root.querySelectorAll<HTMLElement>('.lg-surface[data-merge]')].filter((e) => e.closest('.lg-group') === root);
    const next = mergeBlobs(items.map((e) => {
      const b = (e.classList.contains('lg-circle') ? e.firstElementChild! : e).getBoundingClientRect();
      const css = getComputedStyle(e).borderTopLeftRadius;
      const most = Math.min(b.width, b.height) / 2;
      return { x: b.left - at.left, y: b.top - at.top, w: b.width, h: b.height, r: css.endsWith('%') ? most : Math.min(parseFloat(css) || 0, most), tint: e.dataset.tint ?? '' };
    }), spacing);
    const merged = new Set(next.flatMap((u) => u.members));
    items.forEach((e, i) => e.toggleAttribute('data-merged', merged.has(i)));
    setUnions((now) => (JSON.stringify(now) === JSON.stringify(next) ? now : next));
  };
  useLayoutEffect(measure);
  useLayoutEffect(() => {
    const root = ref.current!;
    const o = new ResizeObserver(measure);
    o.observe(root);
    root.addEventListener('transitionend', measure);
    return () => { o.disconnect(); root.removeEventListener('transitionend', measure); };
  }, [spacing]);
  return (
    <div ref={ref} className={`lg lg-group${dark ? ' lg-dark' : ''}`} style={style}>
      {unions.map((u, i) => (
        <div key={`u${i}`} style={{ display: 'contents' }}>
          <div className="lg-union" data-small={u.small || undefined} style={{ clipPath: `path("${u.d}")` }} />
          <svg className="lg-union-art" aria-hidden>
            <defs>
              <clipPath id={`${id}c${i}`}><path d={u.d} /></clipPath>
              <filter id={`${id}s${i}`} x="-40%" y="-80%" width="180%" height="300%"><feGaussianBlur in="SourceAlpha" stdDeviation="18" /><feOffset dy="8" /><feComposite in2="SourceAlpha" operator="out" /><feComponentTransfer><feFuncA type="linear" slope={dark ? 0.06 : 0.13} /></feComponentTransfer></filter>
              {u.tints.length > 1 && <filter id={`${id}t${i}`} x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="7" /></filter>}
            </defs>
            <path d={u.d} filter={`url(#${id}s${i})`} />
            <g clipPath={`url(#${id}c${i})`}>
              <g filter={u.tints.length > 1 ? `url(#${id}t${i})` : undefined}>{u.tints.map((t, k) => <path key={k} d={t.d} fill={t.tint} stroke={u.tints.length > 1 ? t.tint : undefined} strokeWidth={14} />)}</g>
              <path d={u.d} fill="none" stroke="#fff" strokeOpacity={dark ? 0.16 : 0.32} strokeWidth={2} />
            </g>
          </svg>
        </div>
      ))}
      {children}
    </div>
  );
}
