// Draws app icons with sharp (libvips): each layer once at 1024 pixels, then every size from it with a Lanczos filter,
// so small icons stay sharp. An SVG image is drawn at the size it is shown, never scaled up from a small picture.
import type Sharp from 'sharp';
import { ADAPTIVE_INSET, fillSvg, imageBox, shapeSvg, type IconFormat, type IconShape, type IconSource, type IconSpec } from '@shared/icons';

/** sharp, loaded when an icon is first drawn: a native module that failed to load would stop only the icon maker. */
let lib: Promise<typeof Sharp> | undefined;
const load = () => (lib ??= import('sharp').then((m) => m.default));

export const MASTER = 1024;
const MAX_BYTES = 40 * 1024 * 1024;
const MAX_PIXELS = 12_000;

export interface LoadedSource { info: IconSource; data: Buffer }

/** Reads an image someone chose for the icon. Throws a message for the person when it cannot be used. */
export async function loadSource(data: Buffer, name: string): Promise<LoadedSource> {
  const sharp = await load();
  if (data.length > MAX_BYTES) throw new Error(`${name} is larger than 40 MB.`);
  const meta = await sharp(data).metadata().catch(() => null);
  const format = meta?.format as IconFormat | undefined;
  if (!meta || !format || !['png', 'jpeg', 'svg', 'webp'].includes(format) || !meta.width || !meta.height) {
    throw new Error(`${name} isn’t a PNG, JPEG, SVG or WebP image.`);
  }
  if (Math.max(meta.width, meta.height) > MAX_PIXELS) throw new Error(`${name} is more than ${MAX_PIXELS} pixels across.`);
  const transparent = Boolean(meta.hasAlpha) && !(await sharp(data).stats()).isOpaque;
  const preview = format === 'svg'
    ? `data:image/svg+xml;base64,${data.toString('base64')}`
    : `data:image/png;base64,${(await sharp(data).rotate().resize(1024, 1024, { fit: 'inside', withoutEnlargement: true }).png().toBuffer()).toString('base64')}`;
  // A photo's EXIF orientation turns it; the size is as shown.
  const turned = (meta.orientation ?? 1) >= 5;
  return { info: { name, format, width: turned ? meta.height : meta.width, height: turned ? meta.width : meta.height, transparent, preview }, data };
}

/** Which square the icon is drawn on: the icon itself, or an Android adaptive layer with the icon in its middle. */
export type Canvas = 'icon' | 'adaptive';
export type Layer = 'full' | 'background' | 'foreground' | 'monochrome';

const artBox = (canvas: Canvas, size: number) => {
  const inset = canvas === 'adaptive' ? size * ADAPTIVE_INSET : 0;
  return { x: inset, y: inset, size: size - 2 * inset };
};

const blank = (sharp: typeof Sharp, size: number) => sharp({ create: { width: size, height: size, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } });

async function background(spec: IconSpec, canvas: Canvas, size: number): Promise<Buffer> {
  const sharp = await load();
  const a = artBox(canvas, size);
  return sharp(Buffer.from(fillSvg(spec.background, size, a.x, a.y, a.size))).ensureAlpha().png().toBuffer();
}

async function foreground(src: LoadedSource, spec: IconSpec, canvas: Canvas, size: number): Promise<Buffer> {
  const sharp = await load();
  const a = artBox(canvas, size);
  const box = imageBox(spec, src.info.width, src.info.height);
  const width = Math.max(1, Math.round(box.width * a.size));
  const height = Math.max(1, Math.round(box.height * a.size));
  const left = Math.round(a.x + box.x * a.size);
  const top = Math.round(a.y + box.y * a.size);
  // Only the part on the canvas is drawn onto it.
  const x0 = Math.max(0, left), y0 = Math.max(0, top);
  const x1 = Math.min(size, left + width), y1 = Math.min(size, top + height);
  if (x1 <= x0 || y1 <= y0) return blank(sharp, size).png().toBuffer();
  const image = src.info.format === 'svg'
    ? sharp(src.data, { density: Math.min(100_000, Math.max(1, (72 * width) / src.info.width)) })
    : sharp(src.data).rotate();
  const drawn = await image.resize(width, height, { fit: 'fill', kernel: 'lanczos3' }).ensureAlpha().png().toBuffer();
  const part = await sharp(drawn).extract({ left: x0 - left, top: y0 - top, width: x1 - x0, height: y1 - y0 }).png().toBuffer();
  return blank(sharp, size).composite([{ input: part, left: x0, top: y0 }]).png().toBuffer();
}

/** One layer of the icon, `size` pixels square, as PNG. */
export async function layer(src: LoadedSource | null, spec: IconSpec, canvas: Canvas, which: Layer, size = MASTER): Promise<Buffer> {
  const sharp = await load();
  if (which === 'background') return background(spec, canvas, size);
  const fg = src ? await foreground(src, spec, canvas, size) : await blank(sharp, size).png().toBuffer();
  if (which === 'foreground') return fg;
  if (which === 'monochrome') {
    // Android tints the outline itself: white wherever the image is, see-through elsewhere.
    const alpha = await sharp(fg).extractChannel(3).png().toBuffer();
    return sharp({ create: { width: size, height: size, channels: 3, background: '#ffffff' } }).joinChannel(alpha).png().toBuffer();
  }
  return sharp(await background(spec, canvas, size)).composite([{ input: fg }]).png().toBuffer();
}

/** Cuts an image to a shape, inset by `inset` of its width on each side. */
export async function cut(image: Buffer, shape: IconShape, inset = 0): Promise<Buffer> {
  const sharp = await load();
  const { width = MASTER } = await sharp(image).metadata();
  return sharp(image).composite([{ input: Buffer.from(shapeSvg(shape, width, inset)), blend: 'dest-in' }]).png().toBuffer();
}

/** `image` at `px` pixels square. `opaque` drops the alpha channel, which App Store icons must not have. */
export async function sized(image: Buffer, px: number, opaque = false): Promise<Buffer> {
  const sharp = await load();
  let s = sharp(image).resize(px, px, { kernel: 'lanczos3' });
  if (opaque) s = s.flatten({ background: '#000000' }).removeAlpha();
  return s.png({ compressionLevel: 9, adaptiveFiltering: true }).toBuffer();
}

/** The three PNGs of a composed icon, read and checked once. */
export interface ComposedLayers { square: Buffer; foreground: Buffer; background: Buffer }

/** Checks the Icon Composer's PNGs: square, at most 4096 pixels, and PNG. */
export async function loadComposed(art: { square: Uint8Array; foreground: Uint8Array; background: Uint8Array }): Promise<ComposedLayers> {
  const sharp = await load();
  const out: Partial<ComposedLayers> = {};
  for (const key of ['square', 'foreground', 'background'] as const) {
    const data = Buffer.from(art[key]);
    if (data.length > MAX_BYTES) throw new Error('The icon is too large.');
    const meta = await sharp(data).metadata().catch(() => null);
    if (meta?.format !== 'png' || !meta.width || meta.width !== meta.height || meta.width > 4096) throw new Error('The Icon Composer sent an image WinCode can’t use.');
    out[key] = data;
  }
  return out as ComposedLayers;
}

/**
 * One layer of a composed icon, `size` pixels square. On an adaptive canvas the icon fills the middle 72 of 108 dp,
 * as a launcher shows it, and the background is stretched to the edges, which launchers reveal as icons move.
 */
export async function composedLayer(art: ComposedLayers, canvas: Canvas, which: Layer, size = MASTER): Promise<Buffer> {
  const sharp = await load();
  const a = artBox(canvas, size);
  const fit = (image: Buffer, px: number) => sharp(image).resize(px, px, { kernel: 'lanczos3' }).ensureAlpha().png().toBuffer();
  const placed = async (image: Buffer) => (a.x ? blank(sharp, size).composite([{ input: await fit(image, Math.round(a.size)), left: Math.round(a.x), top: Math.round(a.y) }]).png().toBuffer() : fit(image, size));
  if (which === 'background') return fit(art.background, size);
  const fg = await placed(art.foreground);
  if (which === 'foreground') return fg;
  if (which === 'monochrome') {
    const alpha = await sharp(fg).extractChannel(3).png().toBuffer();
    return sharp({ create: { width: size, height: size, channels: 3, background: '#ffffff' } }).joinChannel(alpha).png().toBuffer();
  }
  if (canvas === 'icon') return fit(art.square, size);
  return sharp(await fit(art.background, size)).composite([{ input: await placed(art.square) }]).png().toBuffer();
}
