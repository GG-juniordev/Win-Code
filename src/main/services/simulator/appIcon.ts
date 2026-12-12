// Finds the app's icon in a Flutter or React Native project, for the simulated home screen.
import { readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';
import type { FrameworkInfo, PreviewPlatform } from '@shared/frameworks';

const MAX = 2 * 1024 * 1024;

async function candidates(root: string, info: FrameworkInfo, platform: PreviewPlatform): Promise<string[]> {
  const ios = ['ios/Runner/Assets.xcassets/AppIcon.appiconset/Icon-App-60x60@3x.png', 'ios/Runner/Assets.xcassets/AppIcon.appiconset/Icon-App-1024x1024@1x.png'];
  const android = ['android/app/src/main/res/mipmap-xxxhdpi/ic_launcher.png', 'android/app/src/main/res/mipmap-xxhdpi/ic_launcher.png'];
  const own: string[] = [];
  if (info.framework === 'flutter') own.push('web/icons/Icon-192.png', 'web/favicon.png');
  else {
    try {
      const expo = JSON.parse(await readFile(join(root, 'app.json'), 'utf8')).expo ?? {};
      const adaptive = expo.android?.adaptiveIcon?.foregroundImage;
      for (const p of platform === 'android' && adaptive ? [adaptive, expo.icon] : [expo.ios?.icon, expo.icon]) if (typeof p === 'string') own.push(p);
    } catch { /* No app.json. */ }
    own.push('assets/icon.png');
  }
  return platform === 'ios' ? [...ios, ...own, ...android] : [...android, ...own, ...ios];
}

/** The icon as a data URL, or undefined when the project has none. */
export async function appIcon(root: string, info: FrameworkInfo, platform: PreviewPlatform): Promise<string | undefined> {
  for (const rel of await candidates(root, info, platform)) {
    const file = join(root, rel.replace(/^\.\//, ''));
    const s = await stat(file).catch(() => null);
    if (!s?.isFile() || s.size > MAX || !/\.png$/i.test(file)) continue;
    return `data:image/png;base64,${(await readFile(file)).toString('base64')}`;
  }
  return undefined;
}
