// Finds the app's icon in a Flutter or React Native project, for the simulated home screen. It looks where the icon
// maker writes icons, so a new icon shows as soon as it is written.
import { readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';
import type { PreviewPlatform } from '@shared/frameworks';
import type { Project } from '@shared/types';
import { iosIconSet } from '../icons/targets';

const MAX = 2 * 1024 * 1024;
/** The home screen draws icons about 60 points across, so a picture near 180 pixels is sharp and small. */
const WANTED = 180;

/** Images in the iOS icon set, the one nearest the size the home screen draws first. */
async function iosCandidates(project: Project): Promise<string[]> {
  const set = await iosIconSet(project);
  if (!set) return [];
  try {
    const { images = [] } = JSON.parse(await readFile(join(set, 'Contents.json'), 'utf8')) as { images?: { filename?: string; size?: string; scale?: string }[] };
    const px = (i: { size?: string; scale?: string }) => parseFloat(i.size ?? '0') * (parseFloat(i.scale ?? '1') || 1);
    return images.filter((i) => i.filename).sort((a, b) => Math.abs(px(a) - WANTED) - Math.abs(px(b) - WANTED)).map((i) => join(set, i.filename!));
  } catch {
    return [];
  }
}

/** Android's launcher icons, by the names the manifest gives them; round first, as the simulated launcher is. */
async function androidCandidates(root: string): Promise<string[]> {
  const main = join(root, 'android', 'app', 'src', 'main');
  const manifest = await readFile(join(main, 'AndroidManifest.xml'), 'utf8').catch(() => '');
  const name = /android:icon="@mipmap\/([\w.]+)"/.exec(manifest)?.[1] ?? 'ic_launcher';
  const round = /android:roundIcon="@mipmap\/([\w.]+)"/.exec(manifest)?.[1] ?? `${name}_round`;
  return ['xxxhdpi', 'xxhdpi'].flatMap((d) => [round, name].map((n) => join(main, 'res', `mipmap-${d}`, `${n}.png`)));
}

async function candidates(project: Project, platform: PreviewPlatform): Promise<string[]> {
  const { root, framework } = project;
  const own: string[] = [];
  if (framework?.framework === 'flutter') own.push('web/icons/Icon-192.png', 'web/favicon.png');
  else {
    try {
      const json = JSON.parse(await readFile(join(root, 'app.json'), 'utf8'));
      const expo = json.expo ?? json;
      for (const p of [platform === 'ios' ? expo.ios?.icon : expo.android?.icon, expo.icon]) if (typeof p === 'string') own.push(p);
    } catch { /* No app.json. */ }
    own.push('assets/icon.png', 'assets/images/icon.png');
  }
  const ownFiles = own.map((rel) => join(root, rel.replace(/^\.\//, '')));
  const ios = await iosCandidates(project);
  const android = await androidCandidates(root);
  return platform === 'ios' ? [...ios, ...ownFiles, ...android] : [...android, ...ownFiles, ...ios];
}

/** The icon as a data URL, or undefined when the project has none. */
export async function appIcon(project: Project, platform: PreviewPlatform): Promise<string | undefined> {
  for (const file of await candidates(project, platform)) {
    const s = await stat(file).catch(() => null);
    if (!s?.isFile() || s.size > MAX || !/\.png$/i.test(file)) continue;
    return `data:image/png;base64,${(await readFile(file)).toString('base64')}`;
  }
  return undefined;
}
