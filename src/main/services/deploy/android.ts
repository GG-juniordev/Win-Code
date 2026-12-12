// Android phones: building a React Native app's debug APK for one phone, installing and launching it, following its
// log, and pairing phones over Wi-Fi with Android 11's Wireless Debugging.
import { randomBytes, randomInt } from 'node:crypto';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { readdir } from 'node:fs/promises';
import { join } from 'node:path';
import QRCode from 'qrcode';
import { pairingPayload, type DeployAction, type PairingState } from '@shared/deploy';
import { findAdb } from '../devices';
import type { ManagedProcess, ProcessHost } from '../process/processHost';
import { runCommand } from '../process/winSpawn';
import { findSdk } from '../simulator/androidSdk';

export { findSdk };

// MARK: Tools

/** adb, or the stand-in WINCODE_ADB names for tests. */
export const adbPath = () => process.env.WINCODE_ADB || findAdb();

export async function adb(serial: string | null, args: string[], timeout = 20_000) {
  const exe = adbPath();
  if (!exe) throw new Error('adb was not found. Install it with: winget install Google.PlatformTools');
  return runCommand(exe, serial ? ['-s', serial, ...args] : args, { timeout });
}

/** A JDK's major version, from the `release` file every JDK has. */
export function jdkVersion(home: string): number | null {
  try {
    const v = /JAVA_VERSION="([^"]+)"/.exec(readFileSync(join(home, 'release'), 'utf8'))?.[1];
    if (!v) return null;
    const [a, b] = v.split('.').map(Number);
    return a === 1 ? b : a;
  } catch {
    return null;
  }
}

/** A JDK new enough for the Android Gradle plugin (17 or later): JAVA_HOME, then Android Studio's own. */
export function findJdk(env: NodeJS.ProcessEnv = process.env): { home: string; version: number } | { problem: string } {
  const studio = [env.ProgramFiles, env.LOCALAPPDATA && join(env.LOCALAPPDATA, 'Programs')]
    .filter((d): d is string => Boolean(d))
    .flatMap((d) => [join(d, 'Android', 'Android Studio', 'jbr'), join(d, 'Android Studio', 'jbr')]);
  const candidates = [env.JAVA_HOME, ...studio].filter((d): d is string => Boolean(d) && existsSync(join(d!, 'bin', 'java.exe')));
  for (const home of candidates) {
    const version = jdkVersion(home);
    if (version && version >= 17) return { home, version };
  }
  const old = candidates.map((h) => jdkVersion(h)).find(Boolean);
  return { problem: old ? `Android builds need Java 17 or later, and this PC has Java ${old}. Install Android Studio, or set JAVA_HOME to a newer JDK.` : 'Android builds need Java 17 or later. Install Android Studio, which includes it, or a JDK, then try again.' };
}

/** The phone's main processor type, which a debug build is made for alone, as Android Studio does. */
export async function phoneAbi(serial: string): Promise<string> {
  const r = await adb(serial, ['shell', 'getprop', 'ro.product.cpu.abi'], 8000);
  return r.stdout.trim() || 'arm64-v8a';
}

// MARK: Building

export interface GradleBuild { file: string; args: string[]; cwd: string; env: NodeJS.ProcessEnv }

/** The Gradle command for a debug build for one processor type, with the JDK and SDK it needs. */
export function gradleBuild(root: string, abi: string, jdk: string, sdk: string | null, env: NodeJS.ProcessEnv = process.env): GradleBuild {
  const cwd = join(root, 'android');
  const vars: NodeJS.ProcessEnv = { ...env, JAVA_HOME: jdk, PATH: `${join(jdk, 'bin')};${env.PATH ?? env.Path ?? ''}` };
  delete vars.Path;
  if (sdk) { vars.ANDROID_HOME = sdk; vars.ANDROID_SDK_ROOT = sdk; }
  return { file: join(cwd, 'gradlew.bat'), args: ['app:assembleDebug', `-PreactNativeArchitectures=${abi}`, '--console=plain'], cwd, env: vars };
}

/** The APK Gradle made last: the one for the phone's processor when the build splits them by type. */
export async function builtApk(root: string, abi: string): Promise<string | null> {
  const dir = join(root, 'android', 'app', 'build', 'outputs', 'apk', 'debug');
  const apks = (await readdir(dir).catch(() => [] as string[])).filter((f) => f.endsWith('.apk')).map((f) => join(dir, f));
  if (!apks.length) return null;
  const newest = (list: string[]) => list.sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs)[0];
  return newest(apks.filter((a) => a.includes(abi))) ?? newest(apks.filter((a) => /universal/.test(a))) ?? newest(apks);
}

// MARK: Installing and launching

export interface InstallProblem { message: string; action?: DeployAction }

/** What a failed `adb install` means, in words, with what can fix it. */
export function installProblem(output: string, appId?: string): InstallProblem {
  const code = /\[?(INSTALL_[A-Z_]+|DELETE_FAILED_[A-Z_]+)/.exec(output)?.[1];
  switch (code) {
    case 'INSTALL_FAILED_UPDATE_INCOMPATIBLE':
      return { message: 'The phone has a copy of this app signed with another key, such as one from the Play Store. Uninstall it to install this build.', action: appId ? { kind: 'uninstall', appId } : undefined };
    case 'INSTALL_FAILED_INSUFFICIENT_STORAGE': return { message: 'The phone is out of storage. Free some space, then try again.' };
    case 'INSTALL_FAILED_USER_RESTRICTED':
    case 'INSTALL_FAILED_ABORTED': return { message: 'The phone refused the install. Accept the prompt on the phone; on Xiaomi phones also turn on "Install via USB" in Developer options.' };
    case 'INSTALL_FAILED_NO_MATCHING_ABIS': return { message: 'The app was built for another type of processor than this phone’s. Run it again to build for this phone.' };
    case 'INSTALL_FAILED_OLDER_SDK': return { message: 'This phone’s Android version is older than the app supports. Lower minSdkVersion, or use a newer phone.' };
    case 'INSTALL_FAILED_VERSION_DOWNGRADE': return { message: 'The phone has a newer version of this app. Uninstall it to install this build.', action: appId ? { kind: 'uninstall', appId } : undefined };
    case 'INSTALL_PARSE_FAILED_NO_CERTIFICATES': return { message: 'The APK isn’t signed. Build it again.' };
    default: {
      const line = output.split(/\r?\n/).map((l) => l.trim()).find((l) => /fail|error/i.test(l));
      return { message: line ? `The install failed: ${line.replace(/^adb: /, '')}` : 'The install failed.' };
    }
  }
}

export async function installApk(serial: string, apk: string, appId?: string): Promise<void> {
  // -r replaces the installed app, -d allows an older version, -t allows Android Studio's test-only debug builds.
  const r = await adb(serial, ['install', '-r', '-d', '-t', apk], 300_000);
  const text = `${r.stdout}\n${r.stderr}`;
  if (r.code !== 0 || !/\bSuccess\b/.test(text)) {
    const p = installProblem(text, appId);
    throw Object.assign(new Error(p.message), { action: p.action });
  }
}

/** The activity the launcher starts, from `cmd package resolve-activity --brief`. */
export function launcherActivity(output: string): string | null {
  return output.split(/\r?\n/).map((l) => l.trim()).reverse().find((l) => /^[\w.]+\/[\w.$]+$/.test(l)) ?? null;
}

export async function launchApp(serial: string, appId: string): Promise<void> {
  const resolved = launcherActivity((await adb(serial, ['shell', 'cmd', 'package', 'resolve-activity', '--brief', '-c', 'android.intent.category.LAUNCHER', appId], 10_000)).stdout);
  const r = resolved
    ? await adb(serial, ['shell', 'am', 'start', '-n', resolved], 15_000)
    : await adb(serial, ['shell', 'monkey', '-p', appId, '-c', 'android.intent.category.LAUNCHER', '1'], 15_000);
  if (r.code !== 0 || /Error|No activities found/.test(r.stdout + r.stderr)) throw new Error(`The phone couldn’t open ${appId}. Is it the app’s package name?`);
}

export async function appPid(serial: string, appId: string): Promise<number | null> {
  const r = await adb(serial, ['shell', 'pidof', '-s', appId], 8000);
  const pid = Number(r.stdout.trim().split(/\s+/)[0]);
  return Number.isInteger(pid) && pid > 0 ? pid : null;
}

/**
 * Follows the app's log on the phone. Android gives each start of the app a new process, so the log is re-attached
 * when the process changes, as Android Studio's Logcat does.
 */
export class LogcatFollower {
  private process: ManagedProcess | null = null;
  private pid: number | null = null;
  private timer: NodeJS.Timeout | null = null;
  private stopped = false;

  constructor(private host: ProcessHost, private serial: string, private appId: string, private onLine: (line: string, stream: 'stdout' | 'stderr') => void) {}

  start() { void this.check(); this.timer = setInterval(() => void this.check(), 2000); }

  private async check() {
    if (this.stopped) return;
    const pid = await appPid(this.serial, this.appId).catch(() => null);
    if (this.stopped || pid === this.pid) return;
    void this.process?.stop();
    this.process = null;
    this.pid = pid;
    if (!pid) { this.onLine(`${this.appId} isn’t running.`, 'stderr'); return; }
    const exe = adbPath();
    if (!exe) return;
    this.process = this.host.spawn({ label: 'adb logcat', file: exe, args: ['-s', this.serial, 'logcat', `--pid=${pid}`, '-v', 'threadtime', '-T', '1'], cwd: process.cwd() });
    this.process.onLine((line, stream) => this.onLine(line, stream));
  }

  async stop() {
    this.stopped = true;
    if (this.timer) clearInterval(this.timer);
    await this.process?.stop();
  }
}

// MARK: Wireless debugging

export interface MdnsService { name: string; type: 'pairing' | 'connect'; address: string }

/** `adb mdns services`: each line is an instance name, a service type and an address. */
export function parseMdnsServices(output: string): MdnsService[] {
  return output.split(/\r?\n/).flatMap((line): MdnsService[] => {
    const m = /^(\S+)\s+_adb-tls-(pairing|connect)\._tcp\.?\s+(\S+:\d+)\s*$/.exec(line.trim());
    return m ? [{ name: m[1], type: m[2] as MdnsService['type'], address: m[3] }] : [];
  });
}

export async function pairWithCode(address: string, code: string): Promise<string> {
  if (!/^[\w.:[\]-]+:\d+$/.test(address)) throw new Error('Enter the IP address and port the phone shows, such as 192.168.1.20:37099.');
  if (!/^\d{6}$/.test(code)) throw new Error('Enter the six-digit pairing code the phone shows.');
  const r = await adb(null, ['pair', address, code], 30_000);
  const text = `${r.stdout}\n${r.stderr}`;
  if (!/Successfully paired/i.test(text)) throw new Error(/Wrong password|protocol fault|Failed/i.test(text) ? 'Pairing failed. Check the code, which changes each time the phone shows it, and try again.' : `Pairing failed: ${text.trim() || 'adb gave no answer'}`);
  return text.trim();
}

export async function connectTo(address: string): Promise<string> {
  const r = await adb(null, ['connect', address], 20_000);
  const text = `${r.stdout}\n${r.stderr}`.trim();
  if (!/connected to/i.test(text) || /failed|unable|cannot/i.test(text)) throw new Error(`Couldn’t connect to ${address}: ${text || 'adb gave no answer'}`);
  return text;
}

/** A phone adb is connected to at this host already, over Wi-Fi. */
async function connectedAt(host: string): Promise<string | null> {
  const out = (await adb(null, ['devices'], 8000).catch(() => ({ stdout: '' }))).stdout;
  const line = out.split(/\r?\n/).find((l) => l.startsWith(`${host}:`) && /\sdevice\b/.test(l));
  return line ? line.split(/\s+/)[0] : null;
}

/**
 * After pairing, the phone advertises where to connect over mDNS, and adb often connects by itself. Returns the
 * address, or null when the phone didn't say.
 */
export async function connectNear(host: string, stopped: () => boolean = () => false, tries = 10): Promise<string | null> {
  for (let i = 0; i < tries && !stopped(); i++) {
    const already = await connectedAt(host);
    if (already) return already;
    const services = parseMdnsServices((await adb(null, ['mdns', 'services'], 10_000).catch(() => ({ stdout: '' }))).stdout);
    const service = services.find((s) => s.type === 'connect' && s.address.startsWith(`${host}:`));
    if (service) { await connectTo(service.address); return service.address; }
    await new Promise((r) => setTimeout(r, 1000));
  }
  return null;
}

/** Pairs with a code, then connects. */
export async function pairByCode(address: string, code: string): Promise<PairingState> {
  await pairWithCode(address.trim(), code.trim());
  const connected = await connectNear(address.trim().replace(/:\d+$/, ''), () => false, 6);
  return connected
    ? { phase: 'paired', address: connected, message: `Paired. The phone is connected over Wi-Fi at ${connected}.` }
    : { phase: 'connecting', message: 'Paired. Now enter the IP address and port shown at the top of the phone’s Wireless debugging screen.' };
}

/**
 * Pairs a phone that scans a QR code, as Android Studio does: the code names an mDNS service and its password; adb
 * finds the phone advertising that service, pairs with it, and then connects to it.
 */
export class QrPairing {
  readonly name = `wincode-${randomBytes(3).toString('hex')}`;
  readonly password = String(randomInt(100000, 1000000));
  private timer: NodeJS.Timeout | null = null;
  private done = false;
  state: PairingState = { phase: 'idle' };

  constructor(private emit: (s: PairingState) => void, private timeout = 180_000) {}

  async start(): Promise<PairingState> {
    const mdns = await adb(null, ['mdns', 'check'], 10_000).catch(() => null);
    if (mdns && /unavailable|error/i.test(`${mdns.stdout}${mdns.stderr}`)) return this.set({ phase: 'failed', message: 'adb can’t look for phones on the network on this PC. Pair with a code instead.' });
    const qr = `data:image/svg+xml;base64,${Buffer.from(await QRCode.toString(pairingPayload(this.name, this.password), { type: 'svg', margin: 1 })).toString('base64')}`;
    this.set({ phase: 'waiting', qr, name: this.name, message: 'On the phone, open Developer options › Wireless debugging › Pair device with QR code, and scan this.' });
    const started = Date.now();
    const poll = async () => {
      if (this.done) return;
      if (Date.now() - started > this.timeout) { this.set({ phase: 'failed', message: 'No phone scanned the code. Make sure the phone and this PC are on the same Wi-Fi, then try again.' }); return; }
      const found = parseMdnsServices((await adb(null, ['mdns', 'services'], 10_000).catch(() => ({ stdout: '' }))).stdout);
      const service = found.find((s) => s.type === 'pairing' && s.name === this.name);
      if (!service) { this.timer = setTimeout(() => void poll(), 1000); return; }
      try {
        this.set({ phase: 'pairing', message: 'Pairing…' });
        await pairWithCode(service.address, this.password);
        this.set({ phase: 'connecting', message: 'Connecting…' });
        const address = await connectNear(service.address.replace(/:\d+$/, ''), () => this.done);
        if (!address) throw new Error('The phone paired, but didn’t say where to connect. Enter the address its Wireless debugging screen shows.');
        this.set({ phase: 'paired', address, message: `Paired. The phone is connected over Wi-Fi at ${address}.` });
      } catch (e) {
        this.set({ phase: 'failed', message: (e as Error).message });
      }
    };
    void poll();
    return this.state;
  }

  private set(s: PairingState): PairingState {
    this.state = s;
    if (s.phase === 'paired' || s.phase === 'failed') this.done = true;
    this.emit(s);
    return s;
  }

  cancel() {
    this.done = true;
    if (this.timer) clearTimeout(this.timer);
    this.set({ phase: 'idle' });
  }
}

