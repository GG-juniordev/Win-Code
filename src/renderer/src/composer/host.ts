// What Liquid Composer asks of the app it runs in, answered by WinCode: saving files where the person chooses,
// showing problems, and keeping each project's icon document with the project. The web app downloaded files, used
// window.alert and kept one document in the browser.
import { atom } from 'nanostores';
import { api, baseName, confirmed, toast } from '../store';
import { renderIconToCanvas } from './engine/IconRenderer';
import type { ComposedArt } from '@shared/icons';
import type { BackgroundConfig, Layer } from './types';
import { $layers } from './store/iconStore';

/** The project the open document belongs to, or null for the document kept in WinCode itself. */
export const $project = atom<string | null>(null);

/** A message shown on the composer's toolbar for a few seconds. */
export const $notice = atom<{ text: string; error: boolean } | null>(null);
let noticeTimer = 0;

export function notify(text: string, error = false) {
  $notice.set({ text, error });
  window.clearTimeout(noticeTimer);
  noticeTimer = window.setTimeout(() => $notice.set(null), error ? 8000 : 4000);
  toast(text, error);
}

export const report = (err: unknown) => notify(err instanceof Error ? err.message : String(err), true);

// A problem with the artwork is out of date once the artwork changes.
$layers.listen(() => { if ($notice.get()?.error) { window.clearTimeout(noticeTimer); $notice.set(null); } });

const FILTERS: Record<string, { name: string; extensions: string[] }> = {
  png: { name: 'PNG image', extensions: ['png'] },
  jpg: { name: 'JPEG image', extensions: ['jpg', 'jpeg'] },
  zip: { name: 'ZIP archive', extensions: ['zip'] },
};

/** Asks where to save `blob`, then saves it. */
export async function saveBlob(blob: Blob, name: string) {
  try {
    const ext = name.split('.').pop()!.toLowerCase();
    const path = await api.invoke('file:saveAs', name, new Uint8Array(await blob.arrayBuffer()), FILTERS[ext] ? [FILTERS[ext]] : []);
    if (path) notify(`Saved ${baseName(path)}`);
  } catch (err) { report(err); }
}

export const ask = (title: string, message: string, action: string, danger = false) => confirmed({ title, message, action, danger });

/** A canvas as PNG bytes. */
const png = (canvas: HTMLCanvasElement) => new Promise<Uint8Array>((resolve, reject) => canvas.toBlob((b) => (b ? void b.arrayBuffer().then((a) => resolve(new Uint8Array(a))) : reject(new Error('The icon could not be drawn.'))), 'image/png'));

/** The size app icons are drawn at before they are scaled down, so the smallest stay sharp. */
const ART_SIZE = 2048;

/**
 * The icon as WinCode writes it into apps: square and unmasked with its background, the artwork alone, and the
 * background alone, lit from above as iOS lights icons. Phones cut icons to their shape and add their own edge.
 */
export async function composedArt(layers: Layer[], background: BackgroundConfig): Promise<ComposedArt> {
  const draw = async (l: Layer[], bare: boolean | 'square') => {
    const canvas = document.createElement('canvas');
    await renderIconToCanvas(canvas, { layers: l, background, lightAngle: 90, appearanceMode: 'default', size: ART_SIZE }, bare);
    return canvas;
  };
  const square = await png(await draw(layers, 'square'));
  const foreground = await png(await draw(layers, true));
  const plate = await draw([], 'square');
  return { square, foreground, background: await png(plate), color: middleColor(plate) };
}

/** The colour in the middle of a canvas, as #rrggbb, for config files that take one colour. */
function middleColor(canvas: HTMLCanvasElement): string {
  const [r, g, b] = canvas.getContext('2d')!.getImageData(canvas.width >> 1, canvas.height >> 1, 1, 1).data;
  return `#${[r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('')}`;
}
