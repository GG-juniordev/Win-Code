import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import sharp from 'sharp';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanSpec, IconMaker } from '../../src/main/services/icons/iconMaker';
import { composedLayer, cut, layer, loadComposed, loadSource, sized } from '../../src/main/services/icons/render';
import { projectPlans } from '../../src/main/services/icons/targets';
import { appIcon } from '../../src/main/services/simulator/appIcon';
import { DEFAULT_ICON, fillGeometry, hexColor, imageBox, IOS_ICONS, iosContents, safeScale, SAFE_ZONE, type IconSpec } from '@shared/icons';
import type { FrameworkInfo } from '@shared/frameworks';
import type { Project, ProjectKind } from '@shared/types';

const dirs: string[] = [];
const temp = () => { const d = mkdtempSync(join(tmpdir(), 'wincode-icons-')); dirs.push(d); return d; };
afterEach(() => { for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true }); });

const put = (root: string, rel: string, text: string) => { mkdirSync(dirname(join(root, rel)), { recursive: true }); writeFileSync(join(root, rel), text); };
const project = (root: string, kind: ProjectKind, extra: Partial<Project> = {}): Project => ({
  root, name: 'Demo', kind, targets: [], usesSwiftUI: false, trusted: true,
  framework: kind === 'flutter' || kind === 'react-native' || kind === 'expo' ? ({ framework: kind, name: 'demo' } as FrameworkInfo) : undefined, ...extra,
});
const size = async (file: string) => { const m = await sharp(file).metadata(); return { width: m.width, height: m.height, channels: m.channels }; };
const pixel = async (file: string, x: number, y: number) => {
  const { data, info } = await sharp(file).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const i = (y * info.width + x) * 4;
  return [data[i], data[i + 1], data[i + 2], data[i + 3]];
};

/** A see-through PNG with a red dot in the middle, as a logo would be. */
const LOGO = () => sharp({ create: { width: 400, height: 400, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
  .composite([{ input: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="400" height="400"><circle cx="200" cy="200" r="150" fill="#ff0000"/></svg>') }]).png().toBuffer();
const SOLID: IconSpec = { background: { kind: 'solid', color: '#00ff00' }, scale: 0.6, x: 0, y: 0 };

const FLUTTER_MANIFEST = `<manifest xmlns:android="http://schemas.android.com/apk/res/android">
    <application
        android:label="demo"
        android:name="\${applicationName}"
        android:icon="@mipmap/ic_launcher">
    </application>
</manifest>
`;

describe('layout', () => {
  it('fits the image in the square its scale gives, around its centre', () => {
    expect(imageBox({ ...DEFAULT_ICON, scale: 0.5 }, 200, 100)).toEqual({ x: 0.25, y: 0.375, width: 0.5, height: 0.25 });
    const moved = imageBox({ ...DEFAULT_ICON, scale: 0.5, x: 0.1, y: -0.1 }, 100, 100);
    for (const [k, v] of Object.entries({ x: 0.35, y: 0.15, width: 0.5, height: 0.5 })) expect(moved[k as keyof typeof moved]).toBeCloseTo(v);
  });

  it('keeps a whole image inside the safe zone', () => {
    // A square's corners touch the circle.
    expect(safeScale(100, 100)).toBeCloseTo(SAFE_ZONE / Math.SQRT2, 2);
    const s = safeScale(300, 100);
    expect(Math.hypot(s, s / 3)).toBeLessThanOrEqual(SAFE_ZONE + 0.001);
  });

  it('runs a gradient the way CSS does', () => {
    const ends = (angle: number, at: number) => {
      const g = fillGeometry({ kind: 'linear', from: '#000000', to: '#ffffff', angle }, at, at, 100);
      return g.kind === 'linear' ? [g.x1, g.y1, g.x2, g.y2].map((v) => Math.round(v * 1000) / 1000 + 0) : [];
    };
    expect(ends(180, 0)).toEqual([50, 0, 50, 100]);
    expect(ends(90, 10)).toEqual([10, 60, 110, 60]);
    // Corner to corner at 45°, as CSS stretches a gradient to reach the corners.
    expect(ends(45, 0)).toEqual([0, 100, 100, 0]);
  });

  it('reads colours and settings, bringing them back in range', () => {
    expect(hexColor('F0a')).toBe('#ff00aa');
    expect(hexColor('#12345')).toBeNull();
    expect(cleanSpec({ scale: 9, x: -4, background: { kind: 'solid', color: 'nope' } })).toEqual({ background: { kind: 'solid', color: '#4c8bf5' }, scale: 2, x: -1, y: 0 });
  });

  it('lists every iPhone and iPad size, and the App Store icon', () => {
    const contents = JSON.parse(iosContents());
    expect(contents.images).toHaveLength(IOS_ICONS.length);
    expect(contents.images).toContainEqual({ size: '60x60', idiom: 'iphone', filename: 'Icon-App-60x60@3x.png', scale: '3x' });
    expect(contents.images).toContainEqual({ size: '83.5x83.5', idiom: 'ipad', filename: 'Icon-App-83.5x83.5@2x.png', scale: '2x' });
    expect(contents.images).toContainEqual({ size: '1024x1024', idiom: 'ios-marketing', filename: 'Icon-App-1024x1024@1x.png', scale: '1x' });
  });
});

describe('drawing', () => {
  it('turns away files that are not images, and reads PNG and SVG', async () => {
    await expect(loadSource(Buffer.from('hello'), 'notes.txt')).rejects.toThrow('isn’t a PNG, JPEG, SVG or WebP image');
    const png = await loadSource(await LOGO(), 'logo.png');
    expect(png.info).toMatchObject({ format: 'png', width: 400, height: 400, transparent: true });
    expect(png.info.preview).toMatch(/^data:image\/png;base64,/);
    const svg = await loadSource(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24"><rect x="4" y="4" width="16" height="16" fill="#00f"/></svg>'), 'mark.svg');
    expect(svg.info).toMatchObject({ format: 'svg', width: 24, height: 24, transparent: true });
    const jpg = await loadSource(await sharp({ create: { width: 30, height: 20, channels: 3, background: '#808080' } }).jpeg().toBuffer(), 'photo.jpg');
    expect(jpg.info).toMatchObject({ format: 'jpeg', width: 30, height: 20, transparent: false });
  });

  it('draws the image over the background, and cuts it to a shape', async () => {
    const src = await loadSource(await LOGO(), 'logo.png');
    const dir = temp();
    const full = await layer(src, SOLID, 'icon', 'full', 256);
    writeFileSync(join(dir, 'full.png'), full);
    expect(await pixel(join(dir, 'full.png'), 128, 128)).toEqual([255, 0, 0, 255]);
    expect(await pixel(join(dir, 'full.png'), 2, 2)).toEqual([0, 255, 0, 255]);
    writeFileSync(join(dir, 'round.png'), await cut(full, 'circle'));
    expect((await pixel(join(dir, 'round.png'), 2, 2))[3]).toBe(0);
    expect(await pixel(join(dir, 'round.png'), 128, 128)).toEqual([255, 0, 0, 255]);
  });

  it('draws an SVG sharp at any size, not scaled up from its own', async () => {
    const svg = await loadSource(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"><rect x="0" y="0" width="4" height="8" fill="#000"/><rect x="4" y="0" width="4" height="8" fill="#fff"/></svg>'), 'tiny.svg');
    const dir = temp();
    writeFileSync(join(dir, 'big.png'), await layer(svg, { ...SOLID, scale: 1 }, 'icon', 'foreground', 512));
    // The edge between the halves stays a hard edge at 512 pixels: no blur from enlarging an 8-pixel picture.
    expect((await pixel(join(dir, 'big.png'), 250, 256)).slice(0, 3)).toEqual([0, 0, 0]);
    expect((await pixel(join(dir, 'big.png'), 262, 256)).slice(0, 3)).toEqual([255, 255, 255]);
  });

  it('makes App Store icons without an alpha channel', async () => {
    const src = await loadSource(await LOGO(), 'logo.png');
    const dir = temp();
    writeFileSync(join(dir, 'a.png'), await sized(await layer(src, SOLID, 'icon', 'full'), 40, true));
    expect(await size(join(dir, 'a.png'))).toEqual({ width: 40, height: 40, channels: 3 });
  });
});

describe('writing into projects', () => {
  const maker = (p: Project) => new IconMaker(() => p);

  it('puts every size into a Flutter app for iOS, Android and the web', async () => {
    const root = temp();
    put(root, 'ios/Runner.xcodeproj/project.pbxproj', '');
    put(root, 'ios/Runner/Assets.xcassets/AppIcon.appiconset/Contents.json', JSON.stringify({ images: [{ filename: 'Icon-App-20x20@2x.png' }] }));
    put(root, 'android/app/src/main/AndroidManifest.xml', FLUTTER_MANIFEST);
    put(root, 'android/app/src/main/res/mipmap-hdpi/ic_launcher.png', 'old');
    put(root, 'web/index.html', '');
    const p = project(root, 'flutter');
    const m = maker(p);
    expect((await m.state()).targets.map((t) => t.id)).toEqual(['ios', 'android', 'web']);
    await m.import(await LOGO(), 'logo.png');
    const result = await m.export(SOLID, ['ios', 'android', 'web']);
    expect(result.written).toBeGreaterThan(40);

    const set = join(root, 'ios/Runner/Assets.xcassets/AppIcon.appiconset');
    expect(JSON.parse(readFileSync(join(set, 'Contents.json'), 'utf8')).images).toHaveLength(IOS_ICONS.length);
    expect(await size(join(set, 'Icon-App-60x60@3x.png'))).toEqual({ width: 180, height: 180, channels: 3 });
    expect(await size(join(set, 'Icon-App-83.5x83.5@2x.png'))).toMatchObject({ width: 167 });
    expect(await size(join(set, 'Icon-App-1024x1024@1x.png'))).toEqual({ width: 1024, height: 1024, channels: 3 });

    const res = join(root, 'android/app/src/main/res');
    for (const [d, px] of [['mdpi', 48], ['hdpi', 72], ['xhdpi', 96], ['xxhdpi', 144], ['xxxhdpi', 192]] as const) {
      expect(await size(join(res, `mipmap-${d}/ic_launcher.png`))).toMatchObject({ width: px, height: px });
      expect(await size(join(res, `mipmap-${d}/ic_launcher_round.png`))).toMatchObject({ width: px });
      expect(await size(join(res, `mipmap-${d}/ic_launcher_foreground.png`))).toMatchObject({ width: (px * 108) / 48 });
      // The logo has see-through pixels, so it is the themed icon's outline too.
      expect(existsSync(join(res, `mipmap-${d}/ic_launcher_monochrome.png`))).toBe(true);
    }
    // A round icon has see-through corners.
    expect((await pixel(join(res, 'mipmap-xxxhdpi/ic_launcher_round.png'), 4, 4))[3]).toBe(0);
    const xml = readFileSync(join(res, 'mipmap-anydpi-v26/ic_launcher.xml'), 'utf8');
    expect(xml).toContain('<background android:drawable="@color/ic_launcher_background" />');
    expect(xml).toContain('<foreground android:drawable="@mipmap/ic_launcher_foreground" />');
    expect(xml).toContain('<monochrome android:drawable="@mipmap/ic_launcher_monochrome" />');
    expect(readFileSync(join(res, 'mipmap-anydpi-v26/ic_launcher_round.xml'), 'utf8')).toBe(xml);
    expect(readFileSync(join(res, 'values/ic_launcher_background.xml'), 'utf8')).toContain('<color name="ic_launcher_background">#00FF00</color>');
    // Android 7.1 launchers use the round icon the manifest names.
    expect(readFileSync(join(root, 'android/app/src/main/AndroidManifest.xml'), 'utf8')).toContain('android:icon="@mipmap/ic_launcher"\n        android:roundIcon="@mipmap/ic_launcher_round">');

    expect(await size(join(root, 'web/icons/Icon-512.png'))).toMatchObject({ width: 512 });
    expect(await size(join(root, 'web/icons/Icon-maskable-192.png'))).toMatchObject({ width: 192 });

    // The simulated home screen shows the new icon.
    expect(await appIcon(p, 'ios')).toBe(`data:image/png;base64,${readFileSync(join(set, 'Icon-App-60x60@3x.png')).toString('base64')}`);
    expect(await appIcon(p, 'android')).toBe(`data:image/png;base64,${readFileSync(join(res, 'mipmap-xxxhdpi/ic_launcher_round.png')).toString('base64')}`);

    // The editor opens as it was left.
    const again = await maker(p).state();
    expect(again.spec).toEqual(SOLID);
    expect(again.source).toMatchObject({ name: 'logo.png', width: 400 });
  });

  it('finds a React Native app’s icon set, and tidies what would break the build', async () => {
    const root = temp();
    put(root, 'ios/Demo.xcodeproj/project.pbxproj', 'ASSETCATALOG_COMPILER_APPICON_NAME = AppIcon;');
    put(root, 'ios/Demo/Images.xcassets/AppIcon.appiconset/Contents.json', JSON.stringify({ images: [{ filename: 'old-icon.png', idiom: 'universal' }] }));
    put(root, 'ios/Demo/Images.xcassets/AppIcon.appiconset/old-icon.png', 'old');
    put(root, 'ios/Pods/Other/Images.xcassets/AppIcon.appiconset/Contents.json', '{}');
    put(root, 'android/app/src/main/AndroidManifest.xml', '<manifest><application android:icon="@mipmap/launcher" android:roundIcon="@mipmap/launcher_round"></application></manifest>');
    put(root, 'android/app/src/main/res/mipmap-xhdpi/launcher.webp', 'old');
    put(root, 'android/app/src/main/res/values/colors.xml', '<resources>\n  <color name="launcher_background">#123456</color>\n</resources>\n');
    const p = project(root, 'react-native');
    const plans = await projectPlans(p, SOLID, false);
    expect(plans.map((t) => t.target.folder)).toEqual(['ios/Demo/Images.xcassets/AppIcon.appiconset', 'android/app/src/main/res']);
    expect(plans[0].target.files).toContainEqual({ path: 'ios/Demo/Images.xcassets/AppIcon.appiconset/old-icon.png', exists: true, removed: true });
    expect(plans[1].target.files).toContainEqual({ path: 'android/app/src/main/res/mipmap-xhdpi/launcher.webp', exists: true, removed: true });

    const m = maker(p);
    await m.import(await sharp({ create: { width: 64, height: 64, channels: 3, background: '#ff0000' } }).png().toBuffer(), 'square.png');
    const result = await m.export(SOLID, ['ios', 'android']);
    expect(result.removed).toBe(2);
    expect(existsSync(join(root, 'ios/Demo/Images.xcassets/AppIcon.appiconset/old-icon.png'))).toBe(false);
    expect(existsSync(join(root, 'android/app/src/main/res/mipmap-xhdpi/launcher.webp'))).toBe(false);
    expect(existsSync(join(root, 'android/app/src/main/res/mipmap-xhdpi/launcher.png'))).toBe(true);
    expect(existsSync(join(root, 'android/app/src/main/res/mipmap-xhdpi/launcher_round.png'))).toBe(true);
    // The colour is changed where the app has it, and an opaque image gets no monochrome layer.
    expect(readFileSync(join(root, 'android/app/src/main/res/values/colors.xml'), 'utf8')).toContain('<color name="launcher_background">#00FF00</color>');
    expect(existsSync(join(root, 'android/app/src/main/res/values/launcher_background.xml'))).toBe(false);
    expect(readFileSync(join(root, 'android/app/src/main/res/mipmap-anydpi-v26/launcher.xml'), 'utf8')).not.toContain('monochrome');
    expect(existsSync(join(root, 'ios/Pods/Other/Images.xcassets/AppIcon.appiconset/Icon-App-20x20@2x.png'))).toBe(false);
    expect(await appIcon(p, 'ios')).toMatch(/^data:image\/png;base64,/);
  });

  it('writes an Expo app’s images and points app.json at them', async () => {
    const root = temp();
    put(root, 'app.json', '{\n    "expo": {\n        "name": "Demo",\n        "icon": "./assets/images/app-icon.png",\n        "android": { "package": "com.demo" }\n    }\n}\n');
    mkdirSync(join(root, 'assets/images'), { recursive: true });
    const m = maker(project(root, 'expo'));
    expect((await m.state()).targets.map((t) => t.id)).toEqual(['expo']);
    await m.import(await LOGO(), 'logo.png');
    await m.export({ ...SOLID, background: { kind: 'linear', from: '#112233', to: '#445566', angle: 90 } }, ['expo']);
    const text = readFileSync(join(root, 'app.json'), 'utf8');
    expect(text).toMatch(/^\{\n {4}"expo"/);
    expect(JSON.parse(text).expo).toEqual({
      name: 'Demo', icon: './assets/images/app-icon.png',
      android: {
        package: 'com.demo',
        adaptiveIcon: { foregroundImage: './assets/images/adaptive-icon.png', backgroundImage: './assets/images/adaptive-icon-background.png', backgroundColor: '#112233', monochromeImage: './assets/images/adaptive-icon-monochrome.png' },
      },
    });
    expect(await size(join(root, 'assets/images/app-icon.png'))).toEqual({ width: 1024, height: 1024, channels: 3 });
    expect(await size(join(root, 'assets/images/adaptive-icon.png'))).toMatchObject({ width: 1024, channels: 4 });
    expect(await size(join(root, 'assets/images/adaptive-icon-background.png'))).toMatchObject({ width: 1024 });
  });

  it('says what to change when an Expo app sets its icon in code', async () => {
    const root = temp();
    put(root, 'app.config.ts', 'export default {};');
    const [expo] = await projectPlans(project(root, 'expo'), SOLID, false);
    expect(expo.target.notes[0]).toContain('app.config.ts sets the icon in code');
    expect(expo.target.files.map((f) => f.path)).toEqual(['assets/icon.png', 'assets/adaptive-icon.png']);
  });

  it('finds a Swift app’s asset catalog, or makes one where Xcode would', async () => {
    const root = temp();
    put(root, 'Demo.xcodeproj/project.pbxproj', 'ASSETCATALOG_COMPILER_APPICON_NAME = AppIcon;');
    put(root, 'Demo/Assets.xcassets/Contents.json', '{}');
    put(root, 'Demo/Assets.xcassets/AppIcon.appiconset/Contents.json', JSON.stringify({ images: [{ idiom: 'universal', platform: 'ios', size: '1024x1024' }] }));
    const [ios] = await projectPlans(project(root, 'xcodeproj', { projectFile: join(root, 'Demo.xcodeproj') }), SOLID, false);
    expect(ios.target.folder).toBe('Demo/Assets.xcassets/AppIcon.appiconset');

    const bare = temp();
    put(bare, 'Demo.xcodeproj/project.pbxproj', '');
    const [made] = await projectPlans(project(bare, 'xcodeproj', { projectFile: join(bare, 'Demo.xcodeproj') }), SOLID, false);
    expect(made.target.folder).toBe('Demo/Assets.xcassets/AppIcon.appiconset');
    expect(made.target.files.map((f) => f.path)).toContain('Demo/Assets.xcassets/Contents.json');
    // A Swift package has no app to put an icon in.
    expect(await projectPlans(project(temp(), 'package'), SOLID, false)).toEqual([]);
  });

  it('writes every icon into a folder for any project', async () => {
    const root = temp();
    const m = maker(project(temp(), 'package'));
    await m.import(await LOGO(), 'logo.png');
    const r = await m.exportTo(root, SOLID);
    expect(r.written).toBeGreaterThan(40);
    expect(await size(join(root, 'ios/App Store.png'))).toEqual({ width: 1024, height: 1024, channels: 3 });
    expect(await size(join(root, 'android/Play Store.png'))).toMatchObject({ width: 512 });
    expect(existsSync(join(root, 'android/res/mipmap-anydpi-v26/ic_launcher.xml'))).toBe(true);
  });

  it('refuses to export without an image', async () => {
    const root = temp();
    put(root, 'android/app/src/main/AndroidManifest.xml', FLUTTER_MANIFEST);
    await expect(maker(project(root, 'flutter')).export(SOLID, ['android'])).rejects.toThrow('Choose an image');
  });
});

describe('icons from the Icon Composer', () => {
  /** The composer's three PNGs: a blue background with a red dot, the dot alone, and the background alone. */
  const art = async (px = 512) => {
    const dot = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${px}" height="${px}"><circle cx="${px / 2}" cy="${px / 2}" r="${px / 4}" fill="#ff0000"/></svg>`);
    const background = await sharp({ create: { width: px, height: px, channels: 4, background: '#0000ff' } }).png().toBuffer();
    const foreground = await sharp(dot).png().toBuffer();
    const square = await sharp(background).composite([{ input: foreground }]).png().toBuffer();
    return { square: new Uint8Array(square), foreground: new Uint8Array(foreground), background: new Uint8Array(background), color: '#0000ff' };
  };

  it('turns away images that are not square PNGs', async () => {
    const good = await art();
    const wide = new Uint8Array(await sharp({ create: { width: 20, height: 10, channels: 4, background: '#fff' } }).png().toBuffer());
    await expect(loadComposed({ ...good, square: wide })).rejects.toThrow('can’t use');
    await expect(loadComposed({ ...good, foreground: new Uint8Array([1, 2, 3]) })).rejects.toThrow('can’t use');
    await expect(loadComposed(good)).resolves.toBeTruthy();
  });

  it('lays the layers out as launchers show them', async () => {
    const layers = await loadComposed(await art());
    const d = temp();
    const save = async (name: string, b: Buffer) => { writeFileSync(join(d, name), b); return join(d, name); };
    // The whole icon is the composer's square, as it is.
    const full = await save('full.png', await composedLayer(layers, 'icon', 'full', 108));
    expect(await pixel(full, 54, 54)).toEqual([255, 0, 0, 255]);
    expect(await pixel(full, 2, 2)).toEqual([0, 0, 255, 255]);
    // On an adaptive layer the icon fills the middle 72 of 108: the dot's edge moves in, the corners stay clear.
    const fg = await save('fg.png', await composedLayer(layers, 'adaptive', 'foreground', 108));
    expect((await pixel(fg, 54, 54))[0]).toBe(255);
    expect((await pixel(fg, 30, 54))[3]).toBe(0);
    expect((await pixel(fg, 2, 2))[3]).toBe(0);
    // The background reaches the edges, which launchers show as icons move.
    const bg = await save('bg.png', await composedLayer(layers, 'adaptive', 'background', 108));
    expect(await pixel(bg, 1, 1)).toEqual([0, 0, 255, 255]);
    // The monochrome layer is white wherever the artwork is.
    const mono = await save('mono.png', await composedLayer(layers, 'adaptive', 'monochrome', 108));
    expect(await pixel(mono, 54, 54)).toEqual([255, 255, 255, 255]);
    expect((await pixel(mono, 2, 2))[3]).toBe(0);
  });

  it('writes a composed icon into a Flutter app, and keeps the document with the project', async () => {
    const root = temp();
    put(root, 'pubspec.yaml', 'name: demo\n');
    put(root, 'ios/Runner/Assets.xcassets/AppIcon.appiconset/Contents.json', '{ "images": [] }');
    put(root, 'android/app/src/main/AndroidManifest.xml', '<manifest><application android:icon="@mipmap/ic_launcher"></application></manifest>');
    const p = project(root, 'flutter');
    const m = new IconMaker(() => p);
    const state = await m.composer();
    expect(state).toMatchObject({ project: root, document: null });
    expect(state.targets.map((t) => t.id)).toEqual(['ios', 'android']);
    const result = await m.exportComposed(await art(), ['ios', 'android']);
    expect(result.written).toBeGreaterThan(40);
    const set = join(root, 'ios/Runner/Assets.xcassets/AppIcon.appiconset');
    expect(await size(join(set, 'Icon-App-1024x1024@1x.png'))).toEqual({ width: 1024, height: 1024, channels: 3 });
    const res = join(root, 'android/app/src/main/res');
    // A composed background is a picture, not one colour.
    expect(existsSync(join(res, 'mipmap-xxxhdpi/ic_launcher_background.png'))).toBe(true);
    expect(existsSync(join(res, 'mipmap-xxxhdpi/ic_launcher_monochrome.png'))).toBe(true);
    expect(readFileSync(join(res, 'mipmap-anydpi-v26/ic_launcher.xml'), 'utf8')).toContain('@mipmap/ic_launcher_background');

    await m.saveComposer(root, new Uint8Array([80, 75, 3, 4]));
    expect([...(await m.composer()).document!]).toEqual([80, 75, 3, 4]);
    expect(readFileSync(join(root, '.wincode/.gitignore'), 'utf8')).toBe('*\n');
    // A save meant for a project that is no longer open is dropped.
    await m.saveComposer(join(root, 'other'), new Uint8Array([1]));
    expect([...(await m.composer()).document!]).toEqual([80, 75, 3, 4]);
  });

  it('has nothing to write into without a project', async () => {
    const m = new IconMaker(() => null);
    expect(await m.composer()).toEqual({ project: null, document: null, targets: [] });
    const d = temp();
    const r = await m.exportComposedTo(d, await art());
    expect(r.written).toBeGreaterThan(40);
    expect(await size(join(d, 'ios', 'App Store.png'))).toEqual({ width: 1024, height: 1024, channels: 3 });
  });
});
