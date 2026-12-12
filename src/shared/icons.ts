// The app icon: what the icon maker edits, the shapes phones cut icons to, and the sizes each platform asks for.
// The editor's previews and the exported images are both laid out by the functions here, so they agree.

export type IconFill =
  | { kind: 'solid'; color: string }
  /** `angle` as in CSS: 0 runs bottom to top, 90 left to right, 180 top to bottom. */
  | { kind: 'linear'; from: string; to: string; angle: number }
  | { kind: 'radial'; from: string; to: string };

export interface IconSpec {
  background: IconFill;
  /** The size of the square the image is fitted into, as a fraction of the icon's width. */
  scale: number;
  /** How far the image's centre is from the icon's, as fractions of its width and height. */
  x: number;
  y: number;
}

export const DEFAULT_ICON: IconSpec = { background: { kind: 'linear', from: '#4c8bf5', to: '#7b5cf5', angle: 160 }, scale: 0.6, x: 0, y: 0 };

export type IconFormat = 'png' | 'jpeg' | 'svg' | 'webp';

export interface IconSource {
  name: string;
  format: IconFormat;
  /** Its size in pixels; an SVG's own size at 72 dots per inch. */
  width: number;
  height: number;
  /** True when some pixels are see-through, so the image's outline can be Android's monochrome layer. */
  transparent: boolean;
  /** A data URL for the editor's previews, at most 1024 pixels across. */
  preview: string;
}

export type IconShape = 'ios' | 'circle' | 'rounded' | 'squircle';

export const SHAPES: { id: IconShape; name: string }[] = [
  { id: 'ios', name: 'iOS' },
  { id: 'circle', name: 'Android Circle' },
  { id: 'rounded', name: 'Android Rounded Square' },
  { id: 'squircle', name: 'Android Squircle' },
];

/** A superellipse, |x|⁵ + |y|⁵ = 1, which is close to the continuous corners iOS cuts icons to. */
function superellipse(n = 5, points = 240) {
  const out: string[] = [];
  for (let i = 0; i < points; i++) {
    const t = (i / points) * 2 * Math.PI;
    const c = Math.cos(t), s = Math.sin(t);
    const x = 50 + 50 * Math.sign(c) * Math.abs(c) ** (2 / n);
    const y = 50 + 50 * Math.sign(s) * Math.abs(s) ** (2 / n);
    out.push(`${i ? 'L' : 'M'}${x.toFixed(2)},${y.toFixed(2)}`);
  }
  return `${out.join(' ')} Z`;
}

/** Each shape as an SVG path in a 100-unit square. Android's are the masks its launchers offer. */
export const SHAPE_PATHS: Record<IconShape, string> = {
  ios: superellipse(),
  circle: 'M50,0 A50,50 0 1,1 50,100 A50,50 0 1,1 50,0 Z',
  rounded: 'M50,0 L88,0 C94.6,0 100,5.4 100,12 L100,88 C100,94.6 94.6,100 88,100 L12,100 C5.4,100 0,94.6 0,88 L0,12 C0,5.4 5.4,0 12,0 Z',
  squircle: 'M50,0 C10,0 0,10 0,50 C0,90 10,100 50,100 C90,100 100,90 100,50 C100,10 90,0 50,0 Z',
};

/**
 * Android's adaptive icons are 108 dp layers of which a launcher shows the middle 72, cut to its shape. Everything
 * inside the middle 66 dp circle shows whatever the shape, so it is the safe zone, drawn as a guide in the editor.
 */
export const ADAPTIVE_INSET = 18 / 108;
export const SAFE_ZONE = 66 / 72;

/** Where the image goes, in fractions of the icon from its top left: fitted inside the square `scale` gives. */
export function imageBox(spec: IconSpec, width: number, height: number) {
  const fit = spec.scale / Math.max(width, height, 1);
  const w = width * fit, h = height * fit;
  return { x: 0.5 + spec.x - w / 2, y: 0.5 + spec.y - h / 2, width: w, height: h };
}

/** The largest scale at which the whole image, centred, stays inside the safe zone. */
export function safeScale(width: number, height: number) {
  const r = Math.min(width, height) / Math.max(width, height, 1);
  return Math.round((SAFE_ZONE / Math.sqrt(1 + r * r)) * 1000) / 1000;
}

export type FillGeometry =
  | { kind: 'solid'; color: string }
  | { kind: 'linear'; from: string; to: string; x1: number; y1: number; x2: number; y2: number }
  | { kind: 'radial'; from: string; to: string; cx: number; cy: number; r: number };

/**
 * A fill laid out over the icon's square at `x`, `y`, `size`, in the same units: a gradient spans the icon, as CSS
 * would draw it, and carries on past its edges, which Android's layers have.
 */
export function fillGeometry(fill: IconFill, x: number, y: number, size: number): FillGeometry {
  const cx = x + size / 2, cy = y + size / 2;
  if (fill.kind === 'solid') return fill;
  if (fill.kind === 'radial') return { kind: 'radial', from: fill.from, to: fill.to, cx, cy, r: (size / 2) * Math.SQRT2 };
  const a = (fill.angle * Math.PI) / 180;
  const dx = Math.sin(a), dy = -Math.cos(a);
  const half = (size / 2) * (Math.abs(dx) + Math.abs(dy));
  return { kind: 'linear', from: fill.from, to: fill.to, x1: cx - dx * half, y1: cy - dy * half, x2: cx + dx * half, y2: cy + dy * half };
}

/** An SVG document of `size` pixels filled with `fill`, the icon's square being at `x`, `y`, `art` within it. */
export function fillSvg(fill: IconFill, size: number, x = 0, y = 0, art = size): string {
  const g = fillGeometry(fill, x, y, art);
  const n = (v: number) => v.toFixed(3);
  const paint = g.kind === 'solid' ? g.color : 'url(#fill)';
  const defs = g.kind === 'linear'
    ? `<linearGradient id="fill" gradientUnits="userSpaceOnUse" x1="${n(g.x1)}" y1="${n(g.y1)}" x2="${n(g.x2)}" y2="${n(g.y2)}"><stop offset="0" stop-color="${g.from}"/><stop offset="1" stop-color="${g.to}"/></linearGradient>`
    : g.kind === 'radial'
      ? `<radialGradient id="fill" gradientUnits="userSpaceOnUse" cx="${n(g.cx)}" cy="${n(g.cy)}" r="${n(g.r)}"><stop offset="0" stop-color="${g.from}"/><stop offset="1" stop-color="${g.to}"/></radialGradient>`
      : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}"><defs>${defs}</defs><rect width="${size}" height="${size}" fill="${paint}"/></svg>`;
}

/** An SVG document of `size` pixels with `shape` in black, inset by `inset` of the size on each side. */
export function shapeSvg(shape: IconShape, size: number, inset = 0): string {
  const k = 1 - 2 * inset;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 100 100"><path transform="translate(${inset * 100} ${inset * 100}) scale(${k})" d="${SHAPE_PATHS[shape]}" fill="#000"/></svg>`;
}

/** A colour as #rrggbb, or null when it is not one. */
export function hexColor(text: string): string | null {
  const t = text.trim().replace(/^#?/, '#').toLowerCase();
  if (/^#[0-9a-f]{6}$/.test(t)) return t;
  if (/^#[0-9a-f]{3}$/.test(t)) return `#${[...t.slice(1)].map((c) => c + c).join('')}`;
  return null;
}

// MARK: Sizes

export type IosIdiom = 'iphone' | 'ipad' | 'ios-marketing';

/** Every iPhone and iPad size, as Flutter's and Xcode's own icon sets list them. */
export const IOS_ICONS: { idiom: IosIdiom; size: number; scale: 1 | 2 | 3 }[] = [
  ...([[20, [2, 3]], [29, [1, 2, 3]], [40, [2, 3]], [60, [2, 3]]] as const).flatMap(([size, scales]) => scales.map((scale) => ({ idiom: 'iphone' as const, size, scale }))),
  ...([[20, [1, 2]], [29, [1, 2]], [40, [1, 2]], [76, [1, 2]], [83.5, [2]]] as const).flatMap(([size, scales]) => scales.map((scale) => ({ idiom: 'ipad' as const, size, scale }))),
  { idiom: 'ios-marketing', size: 1024, scale: 1 },
];

export const iosFileName = (size: number, scale: number) => `Icon-App-${size}x${size}@${scale}x.png`;

/** The asset catalog's Contents.json for IOS_ICONS. */
export function iosContents(): string {
  const images = IOS_ICONS.map((i) => ({ size: `${i.size}x${i.size}`, idiom: i.idiom, filename: iosFileName(i.size, i.scale), scale: `${i.scale}x` }));
  return `${JSON.stringify({ images, info: { version: 1, author: 'xcode' } }, null, 2)}\n`;
}

/** Android's screen densities, as multiples of mdpi. Launcher icons are 48 dp; adaptive layers 108 dp. */
export const ANDROID_DENSITIES: [string, number][] = [['mdpi', 1], ['hdpi', 1.5], ['xhdpi', 2], ['xxhdpi', 3], ['xxxhdpi', 4]];

// MARK: Writing to a project

export type IconTargetId = 'ios' | 'android' | 'expo' | 'web';

export interface IconFile {
  /** Relative to the project, with forward slashes. */
  path: string;
  /** True when the file is there already, and will be replaced or changed. */
  exists: boolean;
  /** An image the old icon set listed that the new one does not: it is removed. */
  removed?: boolean;
}

export interface IconTarget {
  id: IconTargetId;
  name: string;
  /** The folder most of it goes to, relative to the project. */
  folder: string;
  files: IconFile[];
  /** Things the person should know, such as a config file WinCode cannot change. */
  notes: string[];
}

export interface IconResult {
  written: number;
  removed: number;
  notes: string[];
  /** The phones on the canvas show the new icon on their home screens. */
  shown: boolean;
}

// MARK: Icons from the Icon Composer

/**
 * An icon drawn by the Icon Composer, as three 1024-pixel PNGs: the whole icon square and unmasked, as iOS and the
 * stores want it (phones cut it to their own shape); its artwork alone, on a see-through background; and the
 * background alone. Android's adaptive layers and monochrome icon are made from the last two.
 */
export interface ComposedArt {
  square: Uint8Array;
  foreground: Uint8Array;
  background: Uint8Array;
  /** The background's main colour, for config files that take one colour, such as Expo's adaptive icon. */
  color: string;
}

/** Where a composed icon goes: the open project's targets, and the saved Icon Composer document, if any. */
export interface ComposerState {
  project: string | null;
  /** The project's Icon Composer document, a zipped .icon, as it was last saved. */
  document: Uint8Array | null;
  targets: IconTarget[];
}
