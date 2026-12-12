// The tools that put an app on an iPhone from Windows: libimobiledevice (or pymobiledevice3, when only it is
// installed), Apple's device service they both talk to, cloudflared for installs over the internet, and the
// Apple ID sideloaders, Sideloadly and AltServer, for apps that aren't signed.
import { existsSync, readdirSync } from 'node:fs';
import { mkdir, mkdtemp, readdir, rename, rm, writeFile, cp } from 'node:fs/promises';
import { connect } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { download, sha256 } from '../tools';
import { findOnPath } from '../toolchain';
import { runCommand, spawnCommand } from '../process/winSpawn';

/** Pinned downloads, refused when they change. */
export const IOS_DOWNLOADS = {
  // libimobiledevice and ideviceinstaller from upstream, built for Windows (mingw-w64) by L1ghtmann.
  libimobiledevice: {
    version: '1.4.0 (21d57a9)',
    url: 'https://github.com/L1ghtmann/libimobiledevice/releases/download/suite-exe-21d57a9/libimobile-suite-latest_x86_64-mingw64.tar.xz',
    sha256: '948d20c5f6460ab9d9ac6b5fdeba00ddde0c62f59882e1e1e577ed16b3ae8abe',
    size: 7559132,
  },
  cloudflared: {
    version: '2026.12.0',
    url: 'https://github.com/cloudflare/cloudflared/releases/download/2026.12.0/cloudflared-windows-amd64.exe',
    sha256: 'd0e5ea55d46d0d28e5b55029f5a960b08751594634eb75e43652aeeb0082bcba',
    size: 55584112,
  },
} as const;
export const PYMOBILEDEVICE3 = '11.75.0';

export type ImobileTool = 'idevice_id' | 'ideviceinfo' | 'ideviceinstaller' | 'idevicesyslog' | 'idevicedebug' | 'idevicepair';

/** A libimobiledevice program: the stand-in folder tests give, WinCode's own copy, or one on PATH. */
export function imobileTool(tools: string, name: ImobileTool): string | null {
  const dirs = [process.env.WINCODE_IMOBILEDEVICE, join(tools, 'libimobiledevice')].filter((d): d is string => Boolean(d));
  for (const d of dirs) for (const ext of ['.exe', '.cmd']) if (existsSync(join(d, name + ext))) return join(d, name + ext);
  return process.env.WINCODE_IMOBILEDEVICE ? null : findOnPath(`${name}.exe`);
}

export function pymobiledevice3(tools: string): string | null {
  const own = join(tools, 'pymobiledevice3', 'Scripts', 'pymobiledevice3.exe');
  return existsSync(own) ? own : process.env.WINCODE_IMOBILEDEVICE ? null : findOnPath('pymobiledevice3.exe');
}

export function cloudflared(tools: string): string | null {
  if (process.env.WINCODE_CLOUDFLARED) return process.env.WINCODE_CLOUDFLARED;
  const own = join(tools, 'cloudflared', 'cloudflared.exe');
  return existsSync(own) ? own : findOnPath('cloudflared.exe');
}

export function findPython(): string | null {
  const onPath = findOnPath('python.exe');
  // The python.exe in WindowsApps only opens the Microsoft Store.
  if (onPath && !/WindowsApps/i.test(onPath)) return onPath;
  const dir = join(process.env.LOCALAPPDATA ?? '', 'Programs', 'Python');
  const versions = existsSync(dir) ? readdirSync(dir).filter((d) => /^Python3\d+$/.test(d)).sort((a, b) => b.localeCompare(a, undefined, { numeric: true })) : [];
  return versions.map((v) => join(dir, v, 'python.exe')).find(existsSync) ?? null;
}

/** Apple's device service, from Apple Devices or iTunes, which libimobiledevice and pymobiledevice3 talk to. */
export function usbmuxdRunning(): Promise<boolean> {
  if (process.env.WINCODE_IMOBILEDEVICE) return Promise.resolve(true);
  return new Promise((resolve) => {
    const s = connect(27015, '127.0.0.1');
    const done = (ok: boolean) => { s.destroy(); resolve(ok); };
    s.setTimeout(1500, () => done(false));
    s.once('connect', () => done(true));
    s.once('error', () => done(false));
  });
}

export interface Sideloader { app: 'sideloadly' | 'altserver'; label: string; path: string }

/** Sideloadly and AltServer, where their installers put them. */
export function sideloaders(env: NodeJS.ProcessEnv = process.env): Sideloader[] {
  const roots = [env.ProgramFiles, env['ProgramFiles(x86)'], env.LOCALAPPDATA, env.LOCALAPPDATA && join(env.LOCALAPPDATA, 'Programs')].filter((d): d is string => Boolean(d));
  const find = (folder: string, exe: string) => roots.map((r) => join(r, folder, exe)).find(existsSync);
  const out: Sideloader[] = [];
  const sideloadly = env.WINCODE_SIDELOADLY || find('Sideloadly', 'sideloadly.exe');
  if (sideloadly && existsSync(sideloadly)) out.push({ app: 'sideloadly', label: 'Open in Sideloadly', path: sideloadly });
  const altserver = find('AltServer', 'AltServer.exe');
  if (altserver) out.push({ app: 'altserver', label: 'Open AltServer', path: altserver });
  return out;
}

/** Starts the sideloader with the app, which Sideloadly reads as the app to install. */
export function openSideloader(s: Sideloader, ipa: string) {
  const child = spawnCommand(s.path, s.app === 'sideloadly' ? [ipa] : [], { detached: true, stdio: 'ignore' } as never);
  child.on('error', () => {});
  child.unref();
}

// MARK: Installing tools

/** Downloads libimobiledevice, checks it against its pinned checksum and unpacks it with Windows' own tar. */
export async function installLibimobiledevice(tools: string): Promise<string> {
  const d = IOS_DOWNLOADS.libimobiledevice;
  const data = await download(d.url, 64 << 20);
  if (sha256(data) !== d.sha256) throw new Error('The libimobiledevice download does not match its published checksum, so it was not installed');
  const temp = await mkdtemp(join(tmpdir(), 'wincode-limd-'));
  try {
    const archive = join(temp, 'suite.tar.xz');
    await writeFile(archive, data);
    await mkdir(join(temp, 'files'));
    const tar = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe');
    const r = await runCommand(tar, ['-xf', archive, '-C', join(temp, 'files')], { timeout: 120_000 });
    if (r.code !== 0) throw new Error(`The download could not be unpacked: ${r.stderr.trim()}`);
    const found = (await readdir(join(temp, 'files'), { recursive: true })).find((f) => /(^|[\\/])ideviceinstaller\.exe$/i.test(f));
    if (!found) throw new Error('The download has no ideviceinstaller');
    const target = join(tools, 'libimobiledevice');
    await rm(target, { recursive: true, force: true });
    await mkdir(dirname(target), { recursive: true });
    const from = dirname(join(temp, 'files', found));
    await rename(from, target).catch(() => cp(from, target, { recursive: true }));
    return target;
  } finally {
    await rm(temp, { recursive: true, force: true }).catch(() => {});
  }
}

/** Installs pymobiledevice3 into its own Python environment in WinCode's tools folder. */
export async function installPymobiledevice3(tools: string, onLine: (line: string) => void): Promise<string> {
  const python = findPython();
  if (!python) throw new Error('pymobiledevice3 needs Python 3.9 or later. Install it with: winget install Python.Python.3.12');
  const venv = join(tools, 'pymobiledevice3');
  const step = async (file: string, args: string[]) => {
    onLine(`> ${[file, ...args].join(' ')}`);
    const r = await runCommand(file, args, { timeout: 600_000 });
    for (const line of `${r.stdout}\n${r.stderr}`.split(/\r?\n/).filter(Boolean).slice(-20)) onLine(line);
    if (r.code !== 0) throw new Error(`Installing pymobiledevice3 failed: ${r.stderr.trim().split(/\r?\n/).at(-1) ?? `exit code ${r.code}`}`);
  };
  await step(python, ['-m', 'venv', venv]);
  await step(join(venv, 'Scripts', 'python.exe'), ['-m', 'pip', 'install', '--disable-pip-version-check', `pymobiledevice3==${PYMOBILEDEVICE3}`]);
  return join(venv, 'Scripts', 'pymobiledevice3.exe');
}

export async function installCloudflared(tools: string): Promise<string> {
  const d = IOS_DOWNLOADS.cloudflared;
  const data = await download(d.url, 96 << 20);
  if (sha256(data) !== d.sha256) throw new Error('The cloudflared download does not match its published checksum, so it was not installed');
  const dir = join(tools, 'cloudflared');
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, 'cloudflared.exe'), data);
  return join(dir, 'cloudflared.exe');
}

// MARK: Talking to the iPhone

export interface PhoneTools { installer: 'ideviceinstaller' | 'pymobiledevice3'; path: string; info?: string; debug?: string }

export function phoneTools(tools: string): PhoneTools | null {
  const installer = imobileTool(tools, 'ideviceinstaller');
  if (installer) return { installer: 'ideviceinstaller', path: installer, info: imobileTool(tools, 'ideviceinfo') ?? undefined, debug: imobileTool(tools, 'idevicedebug') ?? undefined };
  const py = pymobiledevice3(tools);
  return py ? { installer: 'pymobiledevice3', path: py } : null;
}

/** False when the phone runs iOS 16 or later with Developer Mode off, which keeps it from opening development builds. */
export async function developerMode(t: PhoneTools, udid: string): Promise<boolean | null> {
  const r = t.installer === 'ideviceinstaller'
    ? t.info ? await runCommand(t.info, ['-u', udid, '-q', 'com.apple.security.mac.amfi', '-k', 'DeveloperModeStatus'], { timeout: 10_000 }) : null
    : await runCommand(t.path, ['amfi', 'developer-mode-status', '--udid', udid], { timeout: 20_000 });
  if (!r || r.code !== 0) return null;
  const v = r.stdout.trim().toLowerCase();
  return v === 'true' ? true : v === 'false' ? false : null;
}

/** What a failed install means, from the installation service's error names. */
export function iosInstallProblem(output: string): string {
  const text = output.replace(/\s+/g, ' ');
  if (/ApplicationVerificationFailed|0xe8008015|0xe800801c/i.test(text)) return 'The iPhone refused the app’s signature: the phone may not be in its provisioning profile, or the certificate was revoked. Set up signing again, then rebuild.';
  if (/DeviceOSVersionTooLow|MinimumOSVersion/i.test(text)) return 'The app needs a newer iOS than this iPhone has.';
  if (/Password ?protected|DeviceLocked|0xe8000085/i.test(text)) return 'Unlock the iPhone, then try again.';
  if (/InvalidHostID|PairingDialogResponsePending|not paired|No device found/i.test(text)) return 'The iPhone isn’t paired with this PC. Unlock it, tap Trust, and enter its passcode.';
  if (/DeveloperMode|0xe8008021/i.test(text)) return 'Turn on Developer Mode: Settings › Privacy & Security › Developer Mode, then restart the iPhone.';
  if (/AlreadyInstalled.*?Downgrade|ApplicationAlreadyInstalled/i.test(text)) return 'A newer version of this app is on the iPhone. Delete it, then try again.';
  if (/Insufficient|not enough space|0xe8008001/i.test(text)) return 'The iPhone is out of storage.';
  const line = output.split(/\r?\n/).map((l) => l.trim()).find((l) => /error|fail/i.test(l));
  return line ? `The install failed: ${line}` : 'The install failed.';
}

/** Whether this ideviceinstaller takes commands (`install`), as 1.2 does, or options (`-i`), as 1.1 does. */
async function commandStyle(installer: string): Promise<boolean> {
  const r = await runCommand(installer, ['--help'], { timeout: 10_000 });
  return /^\s*install\s/m.test(`${r.stdout}\n${r.stderr}`);
}

export async function installIpa(t: PhoneTools, udid: string, ipa: string, onLine: (line: string) => void): Promise<void> {
  const args = t.installer === 'pymobiledevice3'
    ? ['apps', 'install', ipa, '--udid', udid]
    : (await commandStyle(t.path)) ? ['-u', udid, 'install', ipa] : ['-u', udid, '-i', ipa];
  onLine(`> ${t.installer} ${args.join(' ')}`);
  const r = await runCommand(t.path, args, { timeout: 600_000 });
  const out = `${r.stdout}\n${r.stderr}`;
  for (const line of out.split(/\r?\n/).filter(Boolean).slice(-30)) onLine(line);
  if (r.code !== 0 || (/\bERROR\b|failed/i.test(out) && !/Complete|DONE/i.test(out))) throw new Error(iosInstallProblem(out));
}

/** Opens the app with libimobiledevice's debugger. iOS 17 and later only allow that through a developer tunnel, so it can fail where the install worked. */
export async function launchOnPhone(t: PhoneTools, udid: string, bundleId: string): Promise<boolean> {
  if (!t.debug) return false;
  const r = await runCommand(t.debug, ['-u', udid, '--detach', 'run', bundleId], { timeout: 30_000 });
  return r.code === 0;
}
