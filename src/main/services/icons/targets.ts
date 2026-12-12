// Where a project keeps its app icons, and every file the icon maker writes there: the iOS icon set and its
// Contents.json, Android's launcher icons and adaptive layers, Expo's images and app.json, and Flutter's web icons.
import { existsSync, statSync } from 'node:fs';
import { readdir, readFile } from 'node:fs/promises';
import { basename, dirname, extname, isAbsolute, join, relative } from 'node:path';
import { ANDROID_DENSITIES, IOS_ICONS, iosContents, iosFileName, type IconFile, type IconShape, type IconSpec, type IconTarget, type IconTargetId } from '@shared/icons';
import type { Project } from '@shared/types';
import type { Canvas, Layer } from './render';

export interface PngRecipe { path: string; canvas: Canvas; layer: Layer; px: number; shape?: IconShape; inset?: number; opaque?: boolean }
export interface TextRecipe { path: string; text: string }
export interface RemoveRecipe { path: string; remove: true }
export type Recipe = PngRecipe | TextRecipe | RemoveRecipe;

export interface TargetPlan { target: IconTarget; recipes: Recipe[] }

/** Android's legacy icons sit in its 48 dp grid with a 2 dp margin, as Android Studio draws them. */
const LEGACY_INSET = 2 / 48;
const SKIP = new Set(['build', '.build', 'DerivedData', 'Pods', 'node_modules', '.git', '.wincode', '.dart_tool', '.gradle', '.expo', 'android']);

const isDir = (p: string) => { try { return statSync(p).isDirectory(); } catch { return false; } };
const read = (p: string) => readFile(p, 'utf8').catch(() => null);
const slash = (p: string) => p.split('\\').join('/');

/** Asset catalogs under `dir`, at most `depth` folders down. */
async function catalogs(dir: string, depth: number): Promise<string[]> {
  const out: string[] = [];
  const walk = async (d: string, left: number) => {
    for (const e of await readdir(d, { withFileTypes: true }).catch(() => [])) {
      if (!e.isDirectory() || SKIP.has(e.name) || e.name.startsWith('.')) continue;
      const p = join(d, e.name);
      if (e.name.endsWith('.xcassets')) out.push(p);
      else if (left > 0 && !e.name.endsWith('.xcodeproj') && !e.name.endsWith('.appiconset')) await walk(p, left - 1);
    }
  };
  await walk(dir, depth);
  return out.sort();
}

/** The icon set's name the Xcode project builds with: AppIcon unless its build settings say otherwise. */
async function appIconName(pbxproj: string | undefined): Promise<string> {
  const text = pbxproj ? await read(pbxproj) : null;
  return /ASSETCATALOG_COMPILER_APPICON_NAME\s*=\s*"?([\w-]+)"?;/.exec(text ?? '')?.[1] ?? 'AppIcon';
}

/** The iOS icon set for the project, which may not exist yet, or null when it has no iOS app. */
export async function iosIconSet(project: Project): Promise<string | null> {
  const { root, kind } = project;
  if (kind === 'flutter') return isDir(join(root, 'ios')) ? join(root, 'ios', 'Runner', 'Assets.xcassets', 'AppIcon.appiconset') : null;
  if (kind === 'react-native' || kind === 'expo') {
    const ios = join(root, 'ios');
    if (!isDir(ios)) return null;
    const xcodeproj = (await readdir(ios).catch(() => [] as string[])).find((n) => n.endsWith('.xcodeproj'));
    const name = await appIconName(xcodeproj && join(ios, xcodeproj, 'project.pbxproj'));
    const found = await catalogs(ios, 2);
    const best = found.find((c) => isDir(join(c, `${name}.appiconset`))) ?? found.find((c) => basename(c) === 'Images.xcassets') ?? found[0];
    if (best) return join(best, `${name}.appiconset`);
    return xcodeproj ? join(ios, basename(xcodeproj, '.xcodeproj'), 'Images.xcassets', `${name}.appiconset`) : null;
  }
  const name = await appIconName(project.projectFile && join(project.projectFile, 'project.pbxproj'));
  const found = await catalogs(root, 3);
  const best = found.find((c) => isDir(join(c, `${name}.appiconset`))) ?? found.find((c) => basename(c) === 'Assets.xcassets') ?? found[0];
  if (best) return join(best, `${name}.appiconset`);
  // An Xcode project keeps its app's files in a folder named after it.
  return kind === 'xcodeproj' ? join(root, project.name, 'Assets.xcassets', `${name}.appiconset`) : null;
}

/** Files under `root` a plan touches, each marked if it is there already. */
const files = (root: string, recipes: Recipe[]): IconFile[] =>
  recipes.map((r) => ({ path: slash(relative(root, join(root, r.path))), exists: existsSync(join(root, r.path)), ...('remove' in r ? { removed: true } : {}) }));

function target(root: string, id: IconTargetId, name: string, folder: string, recipes: Recipe[], notes: string[] = []): TargetPlan {
  return { target: { id, name, folder: slash(relative(root, folder)) || '.', files: files(root, recipes), notes }, recipes };
}

// MARK: iOS

export async function iosPlan(root: string, set: string): Promise<TargetPlan> {
  const rel = (f: string) => relative(root, join(set, f));
  const recipes: Recipe[] = [];
  const seen = new Set<string>();
  for (const i of IOS_ICONS) {
    const file = iosFileName(i.size, i.scale);
    if (seen.has(file)) continue;
    seen.add(file);
    recipes.push({ path: rel(file), canvas: 'icon', layer: 'full', px: Math.round(i.size * i.scale), opaque: true });
  }
  // Images the old set listed and the new one does not would be left unassigned, which Xcode warns about.
  try {
    const old = JSON.parse((await read(join(set, 'Contents.json'))) ?? '{}') as { images?: { filename?: string }[] };
    for (const img of old.images ?? []) {
      const f = img.filename;
      if (f && !seen.has(f) && !f.includes('/') && !f.includes('\\') && existsSync(join(set, f))) { seen.add(f); recipes.push({ path: rel(f), remove: true }); }
    }
  } catch { /* Not JSON: replaced. */ }
  recipes.push({ path: rel('Contents.json'), text: iosContents() });
  const catalog = dirname(set);
  if (!existsSync(join(catalog, 'Contents.json'))) recipes.push({ path: relative(root, join(catalog, 'Contents.json')), text: `${JSON.stringify({ info: { version: 1, author: 'xcode' } }, null, 2)}\n` });
  return target(root, 'ios', 'iOS', set, recipes);
}

// MARK: Android

const adaptiveXml = (background: string, foreground: string, monochrome?: string) => `<?xml version="1.0" encoding="utf-8"?>
<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
    <background android:drawable="${background}" />
    <foreground android:drawable="${foreground}" />${monochrome ? `\n    <monochrome android:drawable="${monochrome}" />` : ''}
</adaptive-icon>
`;

/** `<application …>` with `attr` added after its android:icon, spaced as that is, or first when it has none. */
function addAttribute(manifest: string, attr: string): string {
  return manifest.replace(/<application\b[^>]*>/, (tag) => {
    const icon = /(\s+)android:icon="[^"]*"/.exec(tag);
    return icon ? tag.replace(icon[0], `${icon[0]}${icon[1]}${attr}`) : tag.replace(/^<application\b/, `<application ${attr}`);
  });
}

export async function androidPlan(root: string, res: string, manifestPath: string | null, spec: IconSpec, transparent: boolean): Promise<TargetPlan> {
  const notes: string[] = [];
  let manifest = manifestPath ? await read(manifestPath) : null;
  const iconAttr = /android:icon="@(\w+)\/([\w.]+)"/.exec(manifest ?? '');
  const name = iconAttr?.[1] === 'mipmap' ? iconAttr[2] : 'ic_launcher';
  if (iconAttr && iconAttr[1] !== 'mipmap') notes.push(`AndroidManifest.xml uses @${iconAttr[1]}/${iconAttr[2]} for the icon. Change android:icon to @mipmap/${name} to use the new one.`);
  const roundAttr = /android:roundIcon="@mipmap\/([\w.]+)"/.exec(manifest ?? '');
  const round = roundAttr?.[1] ?? `${name}_round`;
  const solid = spec.background.kind === 'solid';
  const rel = (...p: string[]) => relative(root, join(res, ...p));
  const recipes: Recipe[] = [];

  for (const [density, k] of ANDROID_DENSITIES) {
    const folder = `mipmap-${density}`;
    const pngs: PngRecipe[] = [
      { path: rel(folder, `${name}.png`), canvas: 'icon', layer: 'full', shape: 'rounded', inset: LEGACY_INSET, px: Math.round(48 * k) },
      { path: rel(folder, `${round}.png`), canvas: 'icon', layer: 'full', shape: 'circle', inset: LEGACY_INSET, px: Math.round(48 * k) },
      { path: rel(folder, `${name}_foreground.png`), canvas: 'adaptive', layer: 'foreground', px: Math.round(108 * k) },
    ];
    if (!solid) pngs.push({ path: rel(folder, `${name}_background.png`), canvas: 'adaptive', layer: 'background', px: Math.round(108 * k) });
    if (transparent) pngs.push({ path: rel(folder, `${name}_monochrome.png`), canvas: 'adaptive', layer: 'monochrome', px: Math.round(108 * k) });
    recipes.push(...pngs);
    // The same resource as WebP, as Android Studio writes them, would be a duplicate resource that fails the build.
    const ours = new Set(pngs.map((p) => basename(p.path, '.png')));
    for (const f of await readdir(join(res, folder)).catch(() => [] as string[])) {
      if (ours.has(basename(f, extname(f))) && extname(f).toLowerCase() !== '.png') recipes.push({ path: rel(folder, f), remove: true });
    }
  }

  const background = solid ? `@color/${name}_background` : `@mipmap/${name}_background`;
  const xml = adaptiveXml(background, `@mipmap/${name}_foreground`, transparent ? `@mipmap/${name}_monochrome` : undefined);
  const anydpi = ['mipmap-anydpi-v26', ...(isDir(join(res, 'mipmap-anydpi')) ? ['mipmap-anydpi'] : [])];
  for (const folder of anydpi) recipes.push({ path: rel(folder, `${name}.xml`), text: xml }, { path: rel(folder, `${round}.xml`), text: xml });

  if (solid) {
    const color = spec.background.kind === 'solid' ? spec.background.color : '#000000';
    // A colour of that name elsewhere in values/ is changed where it is; two would fail the build.
    let placed = false;
    for (const f of (await readdir(join(res, 'values')).catch(() => [] as string[])).filter((f) => f.endsWith('.xml')).sort()) {
      const text = await read(join(res, 'values', f));
      const re = new RegExp(`(<color\\s+name="${name}_background"\\s*>)[^<]*(</color>)`);
      if (text && re.test(text)) { recipes.push({ path: rel('values', f), text: text.replace(re, `$1${color.toUpperCase()}$2`) }); placed = true; break; }
    }
    if (!placed) recipes.push({ path: rel('values', `${name}_background.xml`), text: `<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="${name}_background">${color.toUpperCase()}</color>\n</resources>\n` });
  }

  if (manifest && manifestPath) {
    const before = manifest;
    if (!iconAttr) manifest = addAttribute(manifest, `android:icon="@mipmap/${name}"`);
    if (!roundAttr && (!iconAttr || iconAttr[1] === 'mipmap')) manifest = addAttribute(manifest, `android:roundIcon="@mipmap/${round}"`);
    if (manifest !== before) recipes.push({ path: relative(root, manifestPath), text: manifest });
  }
  return target(root, 'android', 'Android', res, recipes, notes);
}

// MARK: Expo

const indentOf = (text: string) => /\n([ \t]+)"/.exec(text)?.[1] ?? '  ';

export async function expoPlan(root: string, spec: IconSpec, transparent: boolean): Promise<TargetPlan> {
  const notes: string[] = [];
  const appJson = join(root, 'app.json');
  const text = await read(appJson);
  let json: Record<string, any> | null = null;
  try { json = text ? JSON.parse(text) : null; } catch { notes.push('app.json isn’t valid JSON, so WinCode left it as it is.'); }
  const expo: Record<string, any> | null = json ? (json.expo ?? (json.name || json.slug ? json : null)) : null;
  const folder = isDir(join(root, 'assets', 'images')) ? './assets/images' : './assets';
  const inProject = (p: unknown): p is string => typeof p === 'string' && /\.png$/i.test(p) && !isAbsolute(p) && !slash(relative(root, join(root, p))).startsWith('..');
  const icon = inProject(expo?.icon) ? expo!.icon : `${folder}/icon.png`;
  const adaptive = expo?.android?.adaptiveIcon ?? {};
  const fg = inProject(adaptive.foregroundImage) ? adaptive.foregroundImage : `${folder}/adaptive-icon.png`;
  const bg = inProject(adaptive.backgroundImage) ? adaptive.backgroundImage : `${folder}/adaptive-icon-background.png`;
  const mono = inProject(adaptive.monochromeImage) ? adaptive.monochromeImage : `${folder}/adaptive-icon-monochrome.png`;
  const solid = spec.background.kind === 'solid';
  const clean = (p: string) => p.replace(/^\.\//, '');
  const recipes: Recipe[] = [
    { path: clean(icon), canvas: 'icon', layer: 'full', px: 1024, opaque: true },
    { path: clean(fg), canvas: 'adaptive', layer: 'foreground', px: 1024 },
  ];
  if (!solid) recipes.push({ path: clean(bg), canvas: 'adaptive', layer: 'background', px: 1024 });
  if (transparent) recipes.push({ path: clean(mono), canvas: 'adaptive', layer: 'monochrome', px: 1024 });

  if (expo && text) {
    expo.icon = icon;
    if (expo.ios?.icon !== undefined) expo.ios.icon = icon;
    expo.android ??= {};
    if (expo.android.icon !== undefined) expo.android.icon = icon;
    const next: Record<string, any> = { ...adaptive, foregroundImage: fg };
    if (solid) { next.backgroundColor = spec.background.kind === 'solid' ? spec.background.color.toUpperCase() : undefined; delete next.backgroundImage; }
    else { next.backgroundImage = bg; next.backgroundColor ??= spec.background.kind === 'solid' ? undefined : spec.background.from.toUpperCase(); }
    if (transparent) next.monochromeImage = mono; else delete next.monochromeImage;
    expo.android.adaptiveIcon = next;
    recipes.push({ path: 'app.json', text: `${JSON.stringify(json, null, indentOf(text))}${text.endsWith('\n') ? '\n' : ''}` });
  } else if (!text) {
    const config = ['app.config.ts', 'app.config.js', 'app.config.mjs', 'app.config.cjs'].find((f) => existsSync(join(root, f)));
    notes.push(`${config ?? 'The app config'} sets the icon in code: point icon to ${icon} and android.adaptiveIcon.foregroundImage to ${fg}.`);
  }
  return target(root, 'expo', 'Expo', join(root, clean(folder)), recipes, notes);
}

// MARK: Flutter web

export function webPlan(root: string): TargetPlan {
  const recipes: Recipe[] = [
    { path: join('web', 'icons', 'Icon-192.png'), canvas: 'icon', layer: 'full', px: 192, opaque: true },
    { path: join('web', 'icons', 'Icon-512.png'), canvas: 'icon', layer: 'full', px: 512, opaque: true },
    // Maskable icons are cut to the browser's shape, like Android's adaptive icons.
    { path: join('web', 'icons', 'Icon-maskable-192.png'), canvas: 'adaptive', layer: 'full', px: 192, opaque: true },
    { path: join('web', 'icons', 'Icon-maskable-512.png'), canvas: 'adaptive', layer: 'full', px: 512, opaque: true },
    { path: join('web', 'favicon.png'), canvas: 'icon', layer: 'full', shape: 'ios', px: 32 },
  ];
  return target(root, 'web', 'Web', join(root, 'web'), recipes);
}

// MARK: Everything for a project

/** Every place the project keeps app icons, with the files each gets. */
export async function projectPlans(project: Project, spec: IconSpec, transparent: boolean): Promise<TargetPlan[]> {
  const { root, kind } = project;
  const out: TargetPlan[] = [];
  const set = await iosIconSet(project);
  if (set) out.push(await iosPlan(root, set));
  const res = join(root, 'android', 'app', 'src', 'main', 'res');
  const manifest = join(root, 'android', 'app', 'src', 'main', 'AndroidManifest.xml');
  if (['flutter', 'react-native', 'expo'].includes(kind) && (isDir(res) || existsSync(manifest))) out.push(await androidPlan(root, res, existsSync(manifest) ? manifest : null, spec, transparent));
  if (kind === 'expo') out.push(await expoPlan(root, spec, transparent));
  if (kind === 'flutter' && isDir(join(root, 'web'))) out.push(webPlan(root));
  return out;
}

/** Icons for any project, in a folder of their own: an iOS icon set, Android resources, and the store icons. */
export async function folderPlans(folder: string, spec: IconSpec, transparent: boolean): Promise<TargetPlan[]> {
  const ios = await iosPlan(folder, join(folder, 'ios', 'AppIcon.appiconset'));
  ios.recipes.push({ path: join('ios', 'App Store.png'), canvas: 'icon', layer: 'full', px: 1024, opaque: true });
  const android = await androidPlan(folder, join(folder, 'android', 'res'), null, spec, transparent);
  // Google Play cuts its 512-pixel icon itself.
  android.recipes.push({ path: join('android', 'Play Store.png'), canvas: 'icon', layer: 'full', px: 512, opaque: true });
  for (const p of [ios, android]) p.target.files = files(folder, p.recipes);
  return [ios, android];
}
