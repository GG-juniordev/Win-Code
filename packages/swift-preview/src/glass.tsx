// Liquid Glass surfaces, and the merged shape a GlassEffectContainer draws between them.
import { useId, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { named, nameOf } from './style';
import { Implicit, Node, num } from './values';

/** How strongly `.tint` colours glass, in percent. */
export const GLASS_TINT = 68;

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
  return { borderRadius: radius !== undefined ? num(radius) : /concentric|containerRelative/i.test(kind) ? 26 : 0 };
}

export function Surface({ shape, tint, strength = 88, clear, merge }: { shape?: any; tint?: string; strength?: number; clear?: boolean; merge?: boolean }) {
  const circle = /circle/i.test(shape instanceof Node ? shape.kind : nameOf(shape));
  return (
    <span className={`lg-surface${clear ? ' lg-clear' : ''}${circle ? ' lg-circle' : ''}`} data-merge={merge || undefined} data-tint={tint} style={{ ...corners(shape), ...(tint ? { '--lg-tint': `color-mix(in srgb, ${tint} ${strength}%, transparent)` } : {}) } as CSSProperties}>
      <i className="lg-body lg-rim" /><i className="lg-lens" />
    </span>
  );
}

// MARK: Merging

export interface Blob { x: number; y: number; w: number; h: number; r: number; tint: string }

const gaps = (a: Blob, b: Blob) => [Math.max(0, b.x - a.x - a.w, a.x - b.x - b.w), Math.max(0, b.y - a.y - a.h, a.y - b.y - b.h)];
const n = (v: number) => Math.round(v * 100) / 100;

const outline = ({ x, y, w, h, r }: Blob) => `M${n(x + r)} ${n(y)}h${n(w - 2 * r)}a${n(r)} ${n(r)} 0 0 1 ${n(r)} ${n(r)}v${n(h - 2 * r)}a${n(r)} ${n(r)} 0 0 1 ${n(-r)} ${n(r)}h${n(2 * r - w)}a${n(r)} ${n(r)} 0 0 1 ${n(-r)} ${n(-r)}v${n(2 * r - h)}a${n(r)} ${n(r)} 0 0 1 ${n(r)} ${n(-r)}Z`;

/** The liquid neck between two shapes. It thins out as their distance approaches `spacing`. */
function neck(a: Blob, b: Blob, spacing: number): string {
  const [dx, dy] = gaps(a, b);
  const turned = dy > dx;
  // Work left to right; stacked shapes are turned on their side first.
  const flip = (s: Blob): Blob => (turned ? { ...s, x: s.y, y: s.x, w: s.h, h: s.w } : s);
  const [l, r] = [flip(a), flip(b)].sort((p, q) => p.x - q.x);
  const closeness = 1 - Math.hypot(dx, dy) / Math.max(spacing, 1);
  const middle = (Math.max(l.y, r.y) + Math.min(l.y + l.h, r.y + r.h)) / 2;
  const half = (Math.min(l.h, r.h) / 2) * (0.15 + 0.75 * closeness);
  const k = (s: Blob) => s.r * (1 - Math.SQRT1_2);
  const lx = l.x + l.w - k(l);
  const rx = r.x + k(r);
  const top = [l.y + k(l), r.y + k(r)];
  const bottom = [l.y + l.h - k(l), r.y + r.h - k(r)];
  // Control points chosen so the curve passes through the neck's edge halfway across.
  const c1 = 2 * (middle - half) - (top[0] + top[1]) / 2;
  const c2 = 2 * (middle + half) - (bottom[0] + bottom[1]) / 2;
  const mx = (lx + rx) / 2;
  const p = (x: number, y: number) => (turned ? `${n(y)} ${n(x)}` : `${n(x)} ${n(y)}`);
  // Both directions stay clockwise, so overlaps add up instead of cutting holes.
  return turned
    ? `M${p(lx, bottom[0])}Q${p(mx, c2)} ${p(rx, bottom[1])}L${p(rx, top[1])}Q${p(mx, c1)} ${p(lx, top[0])}Z`
    : `M${p(lx, top[0])}Q${p(mx, c1)} ${p(rx, top[1])}L${p(rx, bottom[1])}Q${p(mx, c2)} ${p(lx, bottom[0])}Z`;
}

export interface Union { members: number[]; d: string; tints: { d: string; tint: string }[] }

/** Groups shapes closer than `spacing` and outlines each group as one shape. */
export function mergeBlobs(blobs: Blob[], spacing: number): Union[] {
  const group = blobs.map((_, i) => i);
  const links: [number, number][] = [];
  for (let i = 0; i < blobs.length; i++) for (let j = i + 1; j < blobs.length; j++) {
    if (Math.hypot(...gaps(blobs[i], blobs[j])) >= Math.max(spacing, 0.5)) continue;
    links.push([i, j]);
    const [from, to] = [group[j], group[i]];
    group.forEach((g, k) => { if (g === from) group[k] = to; });
  }
  return [...new Set(group)].flatMap((g) => {
    const members = group.flatMap((x, i) => (x === g ? [i] : []));
    if (members.length < 2) return [];
    const necks = links.filter(([i]) => group[i] === g).map(([i, j]) => ({ d: neck(blobs[i], blobs[j], spacing), tint: blobs[i].tint && blobs[j].tint && blobs[i].tint }));
    const shapes = members.map((i) => ({ d: outline(blobs[i]), tint: blobs[i].tint }));
    return [{ members, d: [...shapes, ...necks].map((s) => s.d).join(''), tints: [...necks, ...shapes].filter((s) => s.tint) }];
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
          <div className="lg-union" style={{ clipPath: `path("${u.d}")` }} />
          {u.tints.length > 0 && <svg className="lg-union-art" style={{ clipPath: `path("${u.d}")` }} aria-hidden><filter id={`${id}t${i}`} x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="7" /></filter><g filter={`url(#${id}t${i})`} opacity={GLASS_TINT / 100}>{u.tints.map((t, k) => <path key={k} d={t.d} fill={t.tint} stroke={t.tint} strokeWidth={14} />)}</g></svg>}
          <svg className="lg-union-art" aria-hidden>
            <defs>
              <filter id={`${id}${i}`} x="-30%" y="-50%" width="160%" height="220%">
                <feMorphology in="SourceAlpha" operator="erode" radius="1" result="inner" />
                <feComposite in="SourceAlpha" in2="inner" operator="out" result="ring" />
                <feFlood floodColor="#fff" floodOpacity={dark ? 0.32 : 0.7} /><feComposite in2="ring" operator="in" result="rim" />
                <feGaussianBlur in="SourceAlpha" stdDeviation="9" /><feOffset dy="6" /><feComposite in2="SourceAlpha" operator="out" result="spread" />
                <feFlood floodColor="#000" floodOpacity={dark ? 0.4 : 0.16} /><feComposite in2="spread" operator="in" />
                <feMerge><feMergeNode /><feMergeNode in="rim" /></feMerge>
              </filter>
            </defs>
            <path d={u.d} filter={`url(#${id}${i})`} />
          </svg>
        </div>
      ))}
      {children}
    </div>
  );
}
