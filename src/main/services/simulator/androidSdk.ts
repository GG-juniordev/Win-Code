// Finds the Android SDK, its emulator and the virtual devices Android Studio made, as Android Studio itself does.
import { execFile } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { dirname, isAbsolute, join } from 'node:path';
import type { AndroidSdkStatus, Avd } from '@shared/emulator';
import { findAdb } from '../devices';
import { findOnPath } from '../toolchain';

type Env = NodeJS.ProcessEnv;
const isDir = (p: string) => { try { return statSync(p).isDirectory(); } catch { return false; } };

/** Where an SDK may be, most likely first: the variables Android tools read, then where Android Studio installs it. */
export function sdkCandidates(env: Env = process.env, adb: string | null = null): string[] {
  const local = env.LOCALAPPDATA ?? join(homedir(), 'AppData', 'Local');
  return [
    env.ANDROID_HOME, env.ANDROID_SDK_ROOT,
    join(local, 'Android', 'Sdk'),
    // adb from the SDK, on the PATH, is in its platform-tools folder.
    adb && /[\\/]platform-tools[\\/]adb(\.exe)?$/i.test(adb) ? dirname(dirname(adb)) : undefined,
    'C:\\Android\\Sdk', 'C:\\Android\\android-sdk',
    env['ProgramFiles(x86)'] ? join(env['ProgramFiles(x86)'], 'Android', 'android-sdk') : undefined,
  ].filter((p): p is string => Boolean(p));
}

export const emulatorIn = (sdk: string) => join(sdk, 'emulator', process.platform === 'win32' ? 'emulator.exe' : 'emulator');

/** Folders only an SDK has. platform-tools alone is not one: winget installs adb that way, without the rest. */
const isSdk = (p: string) => ['emulator', 'platforms', 'system-images', 'cmdline-tools', 'build-tools', 'licenses'].some((d) => isDir(join(p, d)));

/** The SDK folder: the first that has the emulator, or else the first that is an SDK at all. */
export function findSdk(env: Env = process.env, adb: string | null = null): string | null {
  const found = sdkCandidates(env, adb).filter(isSdk);
  return found.find((s) => existsSync(emulatorIn(s))) ?? found[0] ?? null;
}

/** Where virtual devices live, following the same variables as the emulator. */
export function avdHome(env: Env = process.env): string {
  if (env.ANDROID_AVD_HOME) return env.ANDROID_AVD_HOME;
  const user = env.ANDROID_USER_HOME ?? env.ANDROID_EMULATOR_HOME ?? (env.ANDROID_SDK_HOME ? join(env.ANDROID_SDK_HOME, '.android') : join(env.USERPROFILE ?? homedir(), '.android'));
  return join(user, 'avd');
}

/** key=value lines, as in the emulator's .ini files. */
export function parseIni(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const line of text.split(/\r?\n/)) {
    const m = /^\s*([^#=\s][^=]*?)\s*=\s*(.*?)\s*$/.exec(line);
    if (m) out[m[1]] = m[2];
  }
  return out;
}

const num = (v: string | undefined, fallback: number) => { const n = Number.parseFloat(v ?? ''); return Number.isFinite(n) ? n : fallback; };
const TAGS: Record<string, string> = { google_apis_playstore: 'Google Play', google_apis: 'Google APIs', default: 'Android', google_atd: 'Google ATD', aosp_atd: 'AOSP ATD', 'android-automotive': 'Automotive', 'android-wear': 'Wear OS', 'android-tv': 'TV', 'google-tv': 'Google TV' };

/** A virtual device from its .ini file beside the folder, and the config.ini inside it. */
export function avdFrom(name: string, ini: Record<string, string>, config: Record<string, string>): Avd {
  const target = /android-([\w.]+)/.exec(ini.target ?? config['image.sysdir.1'] ?? '')?.[1] ?? '';
  const tag = (config['tag.id'] ?? 'default').split(',')[0];
  const ram = /^(\d+)\s*([MG])?/i.exec(config['hw.ramSize'] ?? '');
  return {
    name,
    displayName: config['avd.ini.displayname'] || `${name.replace(/_/g, ' ')}`,
    api: target,
    width: num(config['hw.lcd.width'], 1080),
    height: num(config['hw.lcd.height'], 2400),
    density: num(config['hw.lcd.density'], 420),
    tag: TAGS[tag] ?? tag,
    abi: config['abi.type'] ?? '',
    ram: ram ? Number(ram[1]) * (ram[2]?.toUpperCase() === 'G' ? 1024 : 1) : 0,
  };
}

/** The virtual devices in a folder, by name. A device whose files are missing is left out, as the emulator would refuse it. */
export function readAvds(home: string): Avd[] {
  if (!isDir(home)) return [];
  const avds: Avd[] = [];
  for (const file of readdirSync(home)) {
    if (!file.toLowerCase().endsWith('.ini')) continue;
    const name = file.slice(0, -4);
    try {
      const ini = parseIni(readFileSync(join(home, file), 'utf8'));
      const folder = [ini.path, ini['path.rel'] && join(dirname(home), ini['path.rel']), join(home, `${name}.avd`)].find((p) => p && isAbsolute(p) && isDir(p));
      if (!folder) continue;
      const config = existsSync(join(folder, 'config.ini')) ? parseIni(readFileSync(join(folder, 'config.ini'), 'utf8')) : {};
      avds.push(avdFrom(name, ini, config));
    } catch { /* A device being created or deleted. */ }
  }
  return avds.sort((a, b) => a.displayName.localeCompare(b.displayName));
}

/** Installed system images, as sdkmanager names them: system-images;android-35;google_apis;x86_64. */
export function systemImages(sdk: string): string[] {
  const root = join(sdk, 'system-images');
  const out: string[] = [];
  const list = (p: string) => (isDir(p) ? readdirSync(p) : []);
  for (const api of list(root)) for (const tag of list(join(root, api))) for (const abi of list(join(root, api, tag))) {
    if (existsSync(join(root, api, tag, abi, 'system.img')) || existsSync(join(root, api, tag, abi, 'source.properties'))) out.push(`system-images;${api};${tag};${abi}`);
  }
  // Newest first.
  return out.sort((a, b) => num(b.split(';')[1].replace('android-', ''), 0) - num(a.split(';')[1].replace('android-', ''), 0));
}

let accelCache: { emulator: string; result: { ok: boolean; detail: string } } | null = null;
/** Whether the emulator can use the CPU's virtualization: without it, it refuses to start x86 images. */
export function checkAcceleration(emulator: string): Promise<{ ok: boolean; detail: string }> {
  if (accelCache?.emulator === emulator) return Promise.resolve(accelCache.result);
  return new Promise((resolve) => {
    execFile(emulator, ['-accel-check'], { timeout: 20_000, windowsHide: true }, (error, stdout) => {
      const lines = String(stdout).split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !/^accel:?$/.test(l) && l !== '0');
      const result = { ok: !error, detail: lines.join(' ') };
      accelCache = { emulator, result };
      resolve(result);
    });
  });
}

/** Where a running emulator writes how to reach it: its serial, gRPC port and token. */
export function discoveryDirs(env: Env = process.env): string[] {
  const local = env.LOCALAPPDATA ?? join(homedir(), 'AppData', 'Local');
  return [...new Set([join(local, 'Temp', 'avd', 'running'), join(env.TEMP ?? tmpdir(), 'avd', 'running'), join(tmpdir(), 'avd', 'running')])];
}

export interface RunningEmulator { pid: number; serial: string; avd: string; grpcPort: number; token?: string }

/** Running emulators, from their discovery files. Files of emulators that have ended are left behind at times. */
export function runningEmulators(env: Env = process.env): RunningEmulator[] {
  const out: RunningEmulator[] = [];
  for (const dir of discoveryDirs(env)) {
    if (!isDir(dir)) continue;
    for (const file of readdirSync(dir)) {
      const m = /^pid_(\d+)\.ini$/.exec(file);
      if (!m) continue;
      try {
        const ini = parseIni(readFileSync(join(dir, file), 'utf8'));
        const port = Number(ini['port.serial']);
        const grpc = Number(ini['grpc.port']);
        if (!port || !grpc || !alive(Number(m[1]))) continue;
        // avd.id is the name the emulator was started with; avd.name is the name Android Studio shows.
        out.push({ pid: Number(m[1]), serial: `emulator-${port}`, avd: ini['avd.id'] ?? ini['avd.name'] ?? '', grpcPort: grpc, token: ini['grpc.token'] || undefined });
      } catch { /* Being written. */ }
    }
  }
  return out;
}

function alive(pid: number) { try { process.kill(pid, 0); return true; } catch (e) { return (e as NodeJS.ErrnoException).code === 'EPERM'; } }

/** Everything the canvas needs to offer the emulator, or to explain how to set it up. */
export async function sdkStatus(env: Env = process.env): Promise<AndroidSdkStatus> {
  const adb = findAdb();
  const sdk = findSdk(env, adb ?? findOnPath('adb.exe'));
  const emulator = sdk && existsSync(emulatorIn(sdk)) ? emulatorIn(sdk) : null;
  const home = avdHome(env);
  const images = sdk ? systemImages(sdk) : [];
  const avds = readAvds(home);
  const acceleration = emulator && avds.length ? await checkAcceleration(emulator) : null;
  const problem = !sdk ? 'no-sdk' : !emulator ? 'no-emulator' : !avds.length ? 'no-avd' : acceleration && !acceleration.ok ? 'no-acceleration' : null;
  return { sdk, emulator, adb, avdHome: home, images, acceleration, problem };
}
