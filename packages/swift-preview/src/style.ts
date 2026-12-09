// Resolves SwiftUI colours, fonts, alignments and animations to CSS.
import { animation } from './builtins';
import { meshImage } from './effects';
import { Binding, Dbl, Implicit, isNum, Node, num, Struct, type CallArg } from './values';

/** A labelled argument. `.constant(x)` becomes a binding here, because controls only know they need one when they read it. */
export const named = (args: CallArg[], label: string) => { const v = args.find((a) => a.label === label)?.v; return v instanceof Implicit && v.name === 'constant' && v.args && !v.base ? new Binding(() => v.args![0]?.v, () => {}) : v; };
export const positional = (args: CallArg[]) => args.filter((a) => !a.label).map((a) => a.v);
export const nameOf = (v: any): string => (v instanceof Implicit || v?.name ? v.name : '');

const COLORS: Record<string, [string, string]> = {
  red: ['#FF3B30', '#FF453A'], orange: ['#FF9500', '#FF9F0A'], yellow: ['#FFCC00', '#FFD60A'], green: ['#34C759', '#30D158'],
  mint: ['#00C7BE', '#63E6E2'], teal: ['#30B0C7', '#40CBE0'], cyan: ['#32ADE6', '#64D2FF'], blue: ['#007AFF', '#0A84FF'],
  indigo: ['#5856D6', '#5E5CE6'], purple: ['#AF52DE', '#BF5AF2'], pink: ['#FF2D55', '#FF375F'], brown: ['#A2845E', '#AC8E68'],
  white: ['#FFFFFF', '#FFFFFF'], black: ['#000000', '#000000'], gray: ['#8E8E93', '#8E8E93'], clear: ['transparent', 'transparent'],
  primary: ['#000000', '#FFFFFF'], secondary: ['rgba(60,60,67,.6)', 'rgba(235,235,245,.6)'], tertiary: ['rgba(60,60,67,.3)', 'rgba(235,235,245,.3)'],
  quaternary: ['rgba(60,60,67,.18)', 'rgba(235,235,245,.16)'], label: ['#000000', '#FFFFFF'], secondaryLabel: ['rgba(60,60,67,.6)', 'rgba(235,235,245,.6)'],
  separator: ['rgba(60,60,67,.29)', 'rgba(84,84,88,.6)'], background: ['#FFFFFF', '#000000'], systemBackground: ['#FFFFFF', '#000000'],
  secondarySystemBackground: ['#F2F2F7', '#1C1C1E'], tertiarySystemBackground: ['#FFFFFF', '#2C2C2E'], systemGroupedBackground: ['#F2F2F7', '#000000'],
  secondarySystemGroupedBackground: ['#FFFFFF', '#1C1C1E'], systemGray: ['#8E8E93', '#8E8E93'], systemGray2: ['#AEAEB2', '#636366'],
  systemGray3: ['#C7C7CC', '#48484A'], systemGray4: ['#D1D1D6', '#3A3A3C'], systemGray5: ['#E5E5EA', '#2C2C2E'], systemGray6: ['#F2F2F7', '#1C1C1E'],
  ultraThinMaterial: ['rgba(255,255,255,.45)', 'rgba(40,40,42,.45)'], thinMaterial: ['rgba(255,255,255,.6)', 'rgba(40,40,42,.6)'],
  regularMaterial: ['rgba(250,250,250,.75)', 'rgba(40,40,42,.75)'], thickMaterial: ['rgba(250,250,250,.88)', 'rgba(40,40,42,.88)'],
  ultraThickMaterial: ['rgba(250,250,250,.95)', 'rgba(40,40,42,.95)'], bar: ['rgba(249,249,249,.8)', 'rgba(30,30,30,.8)'],
};

export interface StyleContext {
  dark: boolean;
  tint: string;
  color?: string;
  assetColors: Record<string, { light: string; dark: string }>;
}

/** Apple adjusted the system colours in iOS 26. */
const COLORS_26: typeof COLORS = {
  red: ['#FF383C', '#FF4245'], orange: ['#FF8D28', '#FF9230'], yellow: ['#FFCC00', '#FFD600'], green: ['#34C759', '#30D158'], mint: ['#00C8B3', '#00DAC3'], teal: ['#00C3D0', '#00D2E0'],
  cyan: ['#00C0E8', '#3CD3FE'], blue: ['#0088FF', '#0091FF'], indigo: ['#6155F5', '#6D7CFF'], purple: ['#CB30E0', '#DB34F2'], pink: ['#FF2D55', '#FF375F'], brown: ['#AC7F5E', '#B78A66'],
};
let palette = COLORS;
export function usePaletteFor(ios: number) { palette = ios >= 26 ? { ...COLORS, ...COLORS_26 } : COLORS; }
export const systemColor = (name: string, dark: boolean) => palette[name]?.[dark ? 1 : 0];
export const isMaterial = (v: any) => /Material$|^bar$/.test(nameOf(v));

const fade = (css: string, opacity: number) => `color-mix(in srgb, ${css} ${Math.max(0, Math.min(1, opacity)) * 100}%, transparent)`;

/** CSS colour for a SwiftUI colour-like value, or undefined when it is not one. */
export function color(v: any, c: StyleContext): string | undefined {
  if (v instanceof Implicit) {
    if (v.base) {
      // `.background.secondary` is the next level of grouped colours; `.foreground.secondary` the next level of text.
      if (v.base instanceof Implicit && !v.base.base && ['background', 'foreground'].includes(v.base.name) && ['secondary', 'tertiary', 'quaternary'].includes(v.name)) {
        return v.base.name === 'foreground' ? systemColor(v.name, c.dark) : systemColor(`${v.name === 'quaternary' ? 'tertiary' : v.name}SystemBackground`, c.dark);
      }
      const base = color(v.base, c);
      if (v.name === 'opacity' && base) return fade(base, num(v.args![0].v));
      return base;
    }
    if (v.name === 'accentColor' || v.name === 'tint') return c.tint;
    if (v.name === 'foreground') return c.color;
    if (v.name === 'color' || v.name === 'init') return colorCtor(v.args ?? [], c);
    return systemColor(v.name, c.dark);
  }
  if (v instanceof Node) {
    if (v.kind === 'Color') return colorCtor(v.args, c);
    if (v.kind === '.opacity' && v.child) { const base = color(v.child, c); return base && fade(base, num(v.args[0].v)); }
    if (v.kind === 'AnyShapeStyle' || v.kind === 'UIColor') return colorCtor(v.args, c);
  }
  return undefined;
}

function colorCtor(args: CallArg[], c: StyleContext): string | undefined {
  const n = (l: string, d = 0) => num(named(args, l) ?? d);
  const alpha = n('opacity', 1);
  if (named(args, 'red') !== undefined) return `rgba(${['red', 'green', 'blue'].map((k) => Math.round(n(k) * 255)).join(',')},${alpha})`;
  if (named(args, 'white') !== undefined) { const w = Math.round(n('white') * 255); return `rgba(${w},${w},${w},${alpha})`; }
  if (named(args, 'hue') !== undefined) {
    const [s, v] = [n('saturation'), n('brightness')];
    const l = v * (1 - s / 2);
    const sl = l === 0 || l === 1 ? 0 : (v - l) / Math.min(l, 1 - l);
    return `hsla(${n('hue') * 360},${sl * 100}%,${l * 100}%,${alpha})`;
  }
  const a = args[0]?.v;
  if (typeof a === 'string') return c.assetColors[a]?.[c.dark ? 'dark' : 'light'] ?? systemColor('gray', c.dark);
  return color(a, c);
}

const POINTS: Record<string, [number, number]> = {
  zero: [0, 0], center: [0.5, 0.5], top: [0.5, 0], bottom: [0.5, 1], leading: [0, 0.5], trailing: [1, 0.5],
  topLeading: [0, 0], topTrailing: [1, 0], bottomLeading: [0, 1], bottomTrailing: [1, 1],
};
export function unitPoint(v: any): [number, number] {
  if (v instanceof Node || (v instanceof Implicit && v.args?.length)) return [num(named(v.args!, 'x')), num(named(v.args!, 'y'))];
  return POINTS[nameOf(v)] ?? [0.5, 0.5];
}

/** CSS `background` value for any ShapeStyle. */
export function fill(v: any, c: StyleContext): string | undefined {
  if (v instanceof Node && v.kind === 'MeshGradient') {
    const a = v.args;
    const points = ((named(a, 'points') ?? []) as any[]).map((p) => (Array.isArray(p) ? [num(p[0]), num(p[1])] : [num(p?.f?.x ?? 0), num(p?.f?.y ?? 0)]) as [number, number]);
    const colors = ((named(a, 'colors') ?? []) as any[]).map((x) => color(x, c) ?? 'transparent');
    const [w, h] = [num(named(a, 'width') ?? 2), num(named(a, 'height') ?? 2)];
    if (points.length !== w * h || colors.length !== w * h) return undefined;
    return `${meshImage(w, h, points, colors, named(a, 'smoothsColors') !== false)} center / 100% 100%`;
  }
  const flat = color(v, c);
  const gradient = v instanceof Implicit && v.name === 'gradient' ? `linear-gradient(color-mix(in srgb, ${color(v.base, c)} 82%, white), ${color(v.base, c)})` : undefined;
  if (gradient) return gradient;
  if (flat) return flat;
  const kind = v instanceof Node ? v.kind : v instanceof Implicit ? v.name[0].toUpperCase() + v.name.slice(1) : '';
  const args: CallArg[] = v?.args ?? [];
  if (!/Gradient$/.test(kind)) return undefined;
  const stops = gradientStops(args, c);
  if (kind === 'Gradient') return `linear-gradient(${stops})`;
  if (kind === 'LinearGradient') {
    const [x0, y0] = unitPoint(named(args, 'startPoint'));
    const [x1, y1] = unitPoint(named(args, 'endPoint'));
    const [dx, dy] = [x1 - x0, y1 - y0];
    if (dx && dy) return `linear-gradient(to ${dy > 0 ? 'bottom' : 'top'} ${dx > 0 ? 'right' : 'left'}, ${stops})`;
    return `linear-gradient(to ${dx ? (dx > 0 ? 'right' : 'left') : dy >= 0 ? 'bottom' : 'top'}, ${stops})`;
  }
  const [cx, cy] = unitPoint(named(args, 'center')).map((n) => n * 100);
  if (kind === 'AngularGradient') return `conic-gradient(from 90deg at ${cx}% ${cy}%, ${stops})`;
  return `radial-gradient(circle ${num(named(args, 'endRadius') ?? 100)}px at ${cx}% ${cy}%, ${stops})`;
}
/** Colours of a gradient with their positions from 0 to 1. */
export function gradientColors(args: CallArg[], c: StyleContext): [string, number][] {
  const inner = named(args, 'gradient');
  if (inner) return gradientColors(inner.args, c);
  const stops = named(args, 'stops') as any[] | undefined;
  if (stops) return stops.map((s) => [color(named(s.args, 'color'), c) ?? 'transparent', num(named(s.args, 'location'))]);
  const colors = (named(args, 'colors') ?? []) as any[];
  return colors.map((x, i) => [color(x, c) ?? 'transparent', colors.length > 1 ? i / (colors.length - 1) : 0]);
}
function gradientStops(args: CallArg[], c: StyleContext): string {
  const inner = named(args, 'gradient');
  if (inner) return gradientStops(inner.args, c);
  const stops = named(args, 'stops');
  if (stops) return (stops as any[]).map((s) => `${color(named(s.args, 'color'), c)} ${num(named(s.args, 'location')) * 100}%`).join(', ');
  const colors = (named(args, 'colors') ?? []) as any[];
  return (colors.length === 1 ? [colors[0], colors[0]] : colors).map((x) => color(x, c) ?? 'transparent').join(', ');
}

// MARK: Fonts

export interface FontSpec {
  size: number;
  weight: number;
  line: number;
  family?: string;
  italic?: boolean;
  tabular?: boolean;
}
const TEXT_STYLES: Record<string, [number, number, number]> = {
  largeTitle: [34, 400, 41], title: [28, 400, 34], title2: [22, 400, 28], title3: [20, 400, 25], headline: [17, 600, 22], body: [17, 400, 22],
  callout: [16, 400, 21], subheadline: [15, 400, 20], footnote: [13, 400, 18], caption: [12, 400, 16], caption2: [11, 400, 13],
};
const WEIGHTS: Record<string, number> = { ultraLight: 100, thin: 200, light: 300, regular: 400, medium: 500, semibold: 600, bold: 700, heavy: 800, black: 900 };
const DESIGNS: Record<string, string> = { monospaced: 'ui-monospace, "SF Mono", "JetBrains Mono Variable", monospace', serif: 'ui-serif, "New York", Georgia, serif', rounded: 'ui-rounded, "SF Pro Rounded", "Inter Variable", system-ui' };

export const weight = (v: any) => WEIGHTS[nameOf(v)] ?? 400;
export const design = (v: any): string | undefined => DESIGNS[nameOf(v)];
export function textStyle(name: string, scale: number): FontSpec {
  const [size, w, line] = TEXT_STYLES[name] ?? TEXT_STYLES.body;
  return { size: size * scale, weight: w, line: line / size };
}
export function font(v: any, scale: number): FontSpec | undefined {
  if (!(v instanceof Implicit)) return undefined;
  if (v.base) {
    const f = font(v.base, scale);
    if (!f) return undefined;
    if (v.name === 'weight') return { ...f, weight: weight(v.args?.[0]?.v) };
    if (v.name === 'bold') return { ...f, weight: 700 };
    if (v.name === 'italic') return { ...f, italic: true };
    if (v.name === 'monospaced') return { ...f, family: DESIGNS.monospaced };
    if (v.name === 'monospacedDigit') return { ...f, tabular: true };
    return f;
  }
  if (v.name === 'system' || v.name === 'custom') {
    const args = v.args ?? [];
    const size = named(args, 'size');
    const base = size !== undefined ? { size: num(size), weight: 400, line: 1.2 } : textStyle(nameOf(args[0]?.v), scale);
    const w = named(args, 'weight');
    return { ...base, weight: w ? weight(w) : base.weight, family: v.name === 'custom' ? `"${String(args[0].v).replace(/["\\]/g, '')}"` : design(named(args, 'design')) };
  }
  return textStyle(v.name, scale);
}

// MARK: Layout and motion

export type Align = 'start' | 'center' | 'end';
export function alignment(v: any): [Align, Align] {
  if (v instanceof Node) return [side(named(v.args, 'horizontal')), side(named(v.args, 'vertical'))];
  const n = nameOf(v).toLowerCase();
  return [n.includes('leading') ? 'start' : n.includes('trailing') ? 'end' : 'center', n.startsWith('top') ? 'start' : n.startsWith('bottom') ? 'end' : 'center'];
}
export const side = (v: any): Align => (['leading', 'top'].includes(nameOf(v)) ? 'start' : ['trailing', 'bottom'].includes(nameOf(v)) ? 'end' : 'center');

export function edges(v: any): { t: boolean; r: boolean; b: boolean; l: boolean } {
  const set = (Array.isArray(v) ? v : [v]).map(nameOf);
  const has = (...n: string[]) => n.some((x) => set.includes(x)) || set.includes('all');
  return { t: has('top', 'vertical'), b: has('bottom', 'vertical'), l: has('leading', 'horizontal'), r: has('trailing', 'horizontal') };
}

export function angle(v: any): number {
  if (!(v instanceof Implicit) || v.name === 'zero') return 0;
  const n = num(v.args?.[0]?.v ?? 0);
  return v.name === 'radians' ? (n * 180) / Math.PI : n;
}

/** CSS transition timing for an Animation value, or null for none. */
export function transition(v: any): string | null {
  if (v === null || v === undefined) return null;
  let delay = 0;
  let base = v;
  while (base instanceof Implicit && base.base) {
    if (base.name === 'delay') delay = num(base.args![0].v);
    base = base.base;
  }
  const args: CallArg[] = base?.args ?? [];
  const duration = num(named(args, 'duration') ?? named(args, 'response') ?? (isNum(args[0]?.v) ? args[0].v : new Dbl(0.35)));
  const name = nameOf(base);
  const damping = named(args, 'bounce') !== undefined ? 1 - num(named(args, 'bounce')) : num(named(args, 'dampingFraction') ?? (name === 'bouncy' ? 0.7 : 1));
  const curve = name === 'linear' ? 'linear' : name === 'easeIn' ? 'ease-in' : name === 'easeOut' ? 'ease-out' : name === 'easeInOut' ? 'ease-in-out'
    : damping < 0.95 ? `cubic-bezier(.3, ${(1 + (1 - damping) * 1.6).toFixed(2)}, .5, 1)` : 'cubic-bezier(.25, .8, .3, 1)';
  return `${duration}s ${curve} ${delay}s`;
}
/** How an animation repeats: `repeatForever` and `repeatCount`, or null when it plays once. */
export function repeatOf(v: any): { count: number; reverse: boolean } | null {
  for (let x = v; x instanceof Implicit; x = x.base) {
    if (x.name !== 'repeatForever' && x.name !== 'repeatCount') continue;
    const args = x.args ?? [];
    return { count: x.name === 'repeatForever' ? Infinity : num(args.find((a) => !a.label)?.v ?? 1), reverse: named(args, 'autoreverses') !== false };
  }
  return null;
}
/** The animation of the latest withAnimation, with how it repeats, consumed by the next drawing. */
export function takeAnimation(): { timing: string; repeat: ReturnType<typeof repeatOf> } | null {
  const t = transition(animation.current);
  const repeat = repeatOf(animation.current);
  animation.current = null;
  return t ? { timing: t, repeat } : null;
}

export const sizeOf = (v: any): [number, number] => (v instanceof Struct ? [num(v.f.width), num(v.f.height)] : [0, 0]);
