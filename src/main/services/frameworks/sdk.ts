// Finds the Flutter SDK and Node.js that Flutter and React Native projects need.
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { SdkInfo } from '@shared/frameworks';
import { findOnPath } from '../toolchain';
import { runCommand } from '../process/winSpawn';

/** Places the Flutter install guide suggests, after PATH and FLUTTER_ROOT. */
export function findFlutter(env = process.env): string | null {
  const home = env.USERPROFILE ?? '';
  const candidates = [
    env.FLUTTER_ROOT && join(env.FLUTTER_ROOT, 'bin', 'flutter.bat'),
    join(env.LOCALAPPDATA ?? '', 'flutter', 'bin', 'flutter.bat'),
    join(home, 'develop', 'flutter', 'bin', 'flutter.bat'),
    join(home, 'flutter', 'bin', 'flutter.bat'),
    'C:\\src\\flutter\\bin\\flutter.bat',
    'C:\\flutter\\bin\\flutter.bat',
  ];
  return findOnPath('flutter.bat') ?? candidates.find((c): c is string => Boolean(c) && existsSync(c as string)) ?? null;
}

/** Parses `flutter --version --machine`, which can print notices before its JSON. */
export function parseFlutterVersion(stdout: string): { flutter: string; dart: string; root: string } | null {
  const start = stdout.indexOf('{');
  const end = stdout.lastIndexOf('}');
  if (start < 0 || end < start) return null;
  try {
    const v = JSON.parse(stdout.slice(start, end + 1));
    return { flutter: String(v.flutterVersion ?? v.frameworkVersion ?? ''), dart: String(v.dartSdkVersion ?? '').split(' ')[0], root: String(v.flutterRoot ?? '') };
  } catch {
    return null;
  }
}

let flutterCache: { path: string; info: Promise<SdkInfo> } | null = null;
export function flutterSdk(): Promise<SdkInfo> {
  const bat = findFlutter();
  if (!bat) return Promise.resolve({ found: false, version: '', path: '', problem: 'Flutter was not found. Install it from https://docs.flutter.dev/get-started/install/windows, or with: winget install Google.Flutter' });
  if (flutterCache?.path === bat) return flutterCache.info;
  // The first run after installing or upgrading Flutter builds its tool, which takes a while.
  const info = runCommand(bat, ['--version', '--machine'], { timeout: 180_000, env: flutterEnv() }).then((r): SdkInfo => {
    const v = parseFlutterVersion(r.stdout);
    return v ? { found: true, version: v.flutter, companion: v.dart, path: v.root || dirname(dirname(bat)) } : { found: false, version: '', path: dirname(dirname(bat)), problem: (r.stderr || r.stdout).trim().split('\n').slice(-3).join('\n') || 'Flutter did not report its version' };
  });
  flutterCache = { path: bat, info };
  void info.then((i) => { if (!i.found && flutterCache?.info === info) flutterCache = null; });
  return info;
}

/** Keeps Flutter from asking questions or printing colour codes into WinCode's console. */
export function flutterEnv(base: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  return { ...base, FLUTTER_SUPPRESS_ANALYTICS: 'true', NO_COLOR: '1', TERM: 'dumb' };
}

/** Compares dotted versions such as 3.19.0 and 3.7.12. */
export function atLeast(version: string, minimum: string): boolean {
  const a = version.split(/[.+-]/).map((n) => Number.parseInt(n, 10) || 0);
  const b = minimum.split('.').map(Number);
  for (let i = 0; i < b.length; i++) if ((a[i] ?? 0) !== b[i]) return (a[i] ?? 0) > b[i];
  return true;
}

export function findNode(): string | null {
  return findOnPath('node.exe') ?? [join(process.env.ProgramFiles ?? 'C:\\Program Files', 'nodejs', 'node.exe'), join(process.env.LOCALAPPDATA ?? '', 'Programs', 'nodejs', 'node.exe')].find(existsSync) ?? null;
}

export async function nodeSdk(): Promise<SdkInfo> {
  const node = findNode();
  if (!node) return { found: false, version: '', path: '', problem: 'Node.js was not found. Install it with: winget install OpenJS.NodeJS.LTS' };
  const r = await runCommand(node, ['--version'], { timeout: 10_000 });
  return { found: r.code === 0, version: r.stdout.trim().replace(/^v/, ''), path: dirname(node), problem: r.code === 0 ? undefined : r.stderr.trim() };
}
