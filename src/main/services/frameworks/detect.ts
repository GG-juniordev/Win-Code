// Recognises Flutter, React Native and Expo projects and reads what they are made of.
import { existsSync } from 'node:fs';
import { readdir, readFile } from 'node:fs/promises';
import { isAbsolute, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse as parseYaml } from 'yaml';
import type { FrameworkDependency, FrameworkInfo, PackageManager, TargetPlatform } from '@shared/frameworks';
import type { Issue } from '@shared/types';

const read = (file: string) => readFile(file, 'utf8').catch(() => null);
const json = async (file: string): Promise<any> => { const t = await read(file); if (t === null) return null; try { return JSON.parse(t); } catch { return null; } };
const yaml = async (file: string): Promise<any> => { const t = await read(file); if (t === null) return null; try { return parseYaml(t); } catch { return null; } };

const PLATFORM_FOLDERS: TargetPlatform[] = ['ios', 'android', 'web', 'windows', 'macos', 'linux'];

/** Returns null for anything that is not a Flutter or React Native project, such as Swift projects. */
export async function detectFramework(root: string): Promise<FrameworkInfo | null> {
  const pubspec = await yaml(join(root, 'pubspec.yaml'));
  if (pubspec?.dependencies?.flutter?.sdk === 'flutter') return flutterInfo(root, pubspec);
  const pkg = await json(join(root, 'package.json'));
  if (pkg && (pkg.dependencies?.['react-native'] || pkg.devDependencies?.['react-native'])) return reactNativeInfo(root, pkg);
  return null;
}

async function folders(root: string, names: TargetPlatform[]): Promise<TargetPlatform[]> {
  const present = new Set((await readdir(root, { withFileTypes: true }).catch(() => [])).filter((e) => e.isDirectory()).map((e) => e.name));
  return names.filter((n) => present.has(n));
}

const deps = (map: Record<string, unknown> | undefined, dev: boolean): FrameworkDependency[] =>
  Object.entries(map ?? {}).map(([name, v]) => ({ name, dev, version: typeof v === 'string' ? v : v && typeof v === 'object' ? ('sdk' in v ? `sdk: ${(v as any).sdk}` : 'path' in v ? `path: ${(v as any).path}` : 'git' in v ? 'git' : 'hosted' in v ? String((v as any).version ?? 'hosted') : '') : String(v ?? 'any') }));

// MARK: Flutter

async function flutterInfo(root: string, pubspec: any): Promise<FrameworkInfo> {
  const pbx = await read(join(root, 'ios', 'Runner.xcodeproj', 'project.pbxproj'));
  return {
    framework: 'flutter',
    name: String(pubspec.name ?? ''),
    version: pubspec.version ? String(pubspec.version) : undefined,
    platforms: await folders(root, PLATFORM_FOLDERS),
    constraints: { dart: pubspec.environment?.sdk ? String(pubspec.environment.sdk) : undefined, flutter: pubspec.environment?.flutter ? String(pubspec.environment.flutter) : undefined },
    dependencies: [...deps(pubspec.dependencies, false), ...deps(pubspec.dev_dependencies, true)],
    bundleId: pbx ? bundleIdFromPbxproj(pbx) : undefined,
    applicationId: await applicationId(root),
    entry: 'lib/main.dart',
    warnings: await flutterPluginWarnings(root, Object.keys(pubspec.dependencies ?? {})),
  };
}

/**
 * Plugins that do nothing on the web, which the preview is. Reads each direct dependency's pubspec through the package
 * configuration `flutter pub get` writes, so it needs no network and no Flutter process.
 */
export async function flutterPluginWarnings(root: string, direct: string[]): Promise<Issue[]> {
  const config = await json(join(root, '.dart_tool', 'package_config.json'));
  if (!config?.packages) return [];
  const base = join(root, '.dart_tool');
  const out: Issue[] = [];
  for (const p of config.packages as { name: string; rootUri: string }[]) {
    if (!direct.includes(p.name)) continue;
    const dir = p.rootUri.startsWith('file:') ? fileURLToPath(p.rootUri) : resolve(base, decodeURIComponent(p.rootUri));
    const platforms = (await yaml(join(dir, 'pubspec.yaml')))?.flutter?.plugin?.platforms;
    if (platforms && typeof platforms === 'object' && !('web' in platforms)) {
      const list = Object.keys(platforms).map((k) => ({ ios: 'iOS', android: 'Android', macos: 'macOS', windows: 'Windows', linux: 'Linux' })[k] ?? k).join(', ');
      out.push({ severity: 'warning', source: 'preview', file: join(root, 'pubspec.yaml'), message: `${p.name} has no web version, so it does nothing in the preview. It works on ${list}: run on a phone to try it.` });
    }
  }
  return out;
}

// MARK: React Native

async function reactNativeInfo(root: string, pkg: any): Promise<FrameworkInfo> {
  const all = { ...pkg.devDependencies, ...pkg.dependencies } as Record<string, string>;
  const names = new Set((await readdir(root).catch(() => [])) as string[]);
  const expo = Boolean(all.expo) || [...names].some((n) => /^app\.config\.(js|ts|mjs|cjs)$/.test(n));
  const app = (await json(join(root, 'app.json')))?.expo ?? {};
  const gradle = await read(join(root, 'android', 'gradle.properties'));
  const arch = gradle && /^\s*newArchEnabled\s*=\s*(true|false)/m.exec(gradle)?.[1];
  const pbx = await iosProject(root);
  const warnings: Issue[] = [];
  const missing = ['react-native-web', 'react-dom'].filter((d) => !all[d]);
  if (missing.length) warnings.push({ severity: 'warning', source: 'preview', file: join(root, 'package.json'), message: `The preview runs your app with React Native for Web, which needs ${missing.join(' and ')}. Install with: ${expo ? 'npx expo install' : 'npm install'} ${missing.join(' ')}${expo && !all['@expo/metro-runtime'] ? ' @expo/metro-runtime' : ''}` });
  return {
    framework: expo ? 'expo' : 'react-native',
    name: String(pkg.name ?? ''),
    version: pkg.version ? String(pkg.version) : app.version,
    platforms: await folders(root, ['ios', 'android', 'web', 'windows', 'macos']),
    constraints: { reactNative: all['react-native'], expo: all.expo, react: all.react },
    dependencies: [...deps(pkg.dependencies, false), ...deps(pkg.devDependencies, true)],
    packageManager: packageManager(names),
    // The New Architecture is on by default from React Native 0.76.
    newArch: arch ? arch === 'true' : app.newArchEnabled ?? minor(all['react-native']) >= 76,
    bundleId: app.ios?.bundleIdentifier ?? (pbx ? bundleIdFromPbxproj(pbx) : undefined),
    applicationId: app.android?.package ?? (await applicationId(root)),
    entry: reactNativeEntry(root, pkg, names),
    router: Boolean(all['expo-router']),
    warnings,
  };
}

export function packageManager(files: Set<string>): PackageManager {
  if (files.has('pnpm-lock.yaml')) return 'pnpm';
  if (files.has('yarn.lock')) return 'yarn';
  if (files.has('bun.lockb') || files.has('bun.lock')) return 'bun';
  return 'npm';
}

/** Minor version of a 0.x range such as `^0.76.3`, or 0 when it is not one. */
const minor = (range: string | undefined) => Number(/0\.(\d+)/.exec(range ?? '')?.[1] ?? 0);

function reactNativeEntry(root: string, pkg: any, names: Set<string>): string {
  if (typeof pkg.main === 'string' && pkg.main) return pkg.main;
  for (const f of ['index.tsx', 'index.ts', 'index.js']) if (names.has(f)) return f;
  return existsSync(join(root, 'App.tsx')) ? 'App.tsx' : 'index.js';
}

async function iosProject(root: string): Promise<string | null> {
  const dir = (await readdir(join(root, 'ios')).catch(() => [])).find((n) => n.endsWith('.xcodeproj'));
  return dir ? read(join(root, 'ios', dir, 'project.pbxproj')) : null;
}

/** The app's bundle identifier, skipping values that are only build-setting references. */
export function bundleIdFromPbxproj(text: string): string | undefined {
  for (const m of text.matchAll(/PRODUCT_BUNDLE_IDENTIFIER = "?([^";]+)"?;/g)) if (!m[1].includes('$') && !/Tests$/i.test(m[1])) return m[1];
  return undefined;
}

export async function applicationId(root: string): Promise<string | undefined> {
  for (const f of ['build.gradle.kts', 'build.gradle']) {
    const t = await read(join(root, 'android', 'app', f));
    if (!t) continue;
    return /\bapplicationId\s*=?\s*["']([^"']+)["']/.exec(t)?.[1] ?? /\bnamespace\s*=?\s*["']([^"']+)["']/.exec(t)?.[1];
  }
  return undefined;
}

/** Resolves a path written in tool output, which may be relative to the project, absolute, or a file URL. */
export function projectPath(root: string, path: string): string {
  if (path.startsWith('file:')) return fileURLToPath(path);
  return isAbsolute(path) ? resolve(path) : resolve(root, path);
}
