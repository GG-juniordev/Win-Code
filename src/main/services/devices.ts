// Finds phones over USB, connects them to the preview server and streams their logs.
import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { connect } from 'node:net';
import { join } from 'node:path';
import type { Device, DriverHealth } from '@shared/types';
import type { PreviewServer } from './previewServer';
import { runCommand, spawnCommand } from './process/winSpawn';
import { imobileTool, pymobiledevice3 } from './deploy/ios';
import { findOnPath, killTree } from './toolchain';
import { modelName, Usbmux } from './usbmux';
import { applePhones, WindowsProbe, type WindowsState } from './windows';

export function findAdb(): string | null {
  // Tests stand in for adb with a script.
  if (process.env.WINCODE_ADB) return process.env.WINCODE_ADB;
  const local = process.env.LOCALAPPDATA ?? '';
  const winget = join(local, 'Microsoft', 'WinGet', 'Packages');
  const packages = existsSync(winget) ? readdirSync(winget).filter((d) => d.startsWith('Google.PlatformTools')).map((d) => join(winget, d, 'platform-tools', 'adb.exe')) : [];
  return findOnPath('adb.exe') ?? [...packages, join(local, 'Android', 'Sdk', 'platform-tools', 'adb.exe')].find(existsSync) ?? null;
}

export function parseAdbDevices(out: string): Device[] {
  return out.split(/\r?\n/).slice(1).flatMap((line): Device[] => {
    const m = /^(\S+)\s+(device|unauthorized|offline|authorizing|no permissions)\b(.*)$/.exec(line);
    if (!m) return [];
    const model = /\bmodel:(\S+)/.exec(m[3])?.[1]?.replace(/_/g, ' ') ?? 'Android device';
    return [{
      id: m[1], platform: 'android', name: model, model, osVersion: '', state: m[2] === 'device' ? 'ready' : m[2] === 'offline' ? 'offline' : 'unauthorized',
      connection: /:\d+$|_adb-tls/.test(m[1]) ? 'wifi' : 'usb', tunnel: 'none',
    }];
  });
}

const portOpen = (port: number) => new Promise<boolean>((resolve) => {
  const s = connect(port, '127.0.0.1');
  s.once('connect', () => { s.destroy(); resolve(true); });
  s.once('error', () => resolve(false));
});

export class DeviceManager {
  devices: Device[] = [];
  private timer: NodeJS.Timeout | null = null;
  private polling: Promise<void> | null = null;
  private stopped = false;
  private details = new Map<string, { name: string; osVersion: string }>();
  private tunnels = new Map<string, Pick<Device, 'tunnel' | 'tunnelDetail'>>();
  private log: ChildProcess | null = null;
  /** True when no adb server was running, so the one we start is ours to stop. */
  private ownsAdb: boolean | null = null;

  constructor(private server: PreviewServer, private tools: string, private onChange: (d: Device[]) => void, private onLog: (text: string) => void, private mux = new Usbmux(), private probe = new WindowsProbe()) {}

  start() { void this.refresh(); this.timer = setInterval(() => void this.refresh(), 2500); }
  stop() {
    this.stopped = true;
    if (this.timer) clearInterval(this.timer);
    this.stopLog();
    this.probe.stop();
    const adb = this.ownsAdb && !process.env.WINCODE_ADB && findAdb();
    if (adb) spawn(adb, ['kill-server'], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
  }

  refresh(): Promise<void> { return (this.polling ??= this.poll().catch(() => {}).finally(() => { this.polling = null; })); }
  private async poll() {
    // Each source reports on its own, so a slow adb cannot hide an iPhone's network.
    const windows = this.probe.query(this.server.port).then(async (w) => { if (!this.stopped) await this.server.setNetworks(w); return w; });
    const [android, apple] = await Promise.all([this.android(), windows.then((w) => this.apple(w))]);
    const next = [...android, ...apple];
    for (const id of this.tunnels.keys()) if (!next.some((d) => d.id === id)) this.tunnels.delete(id);
    for (const d of next) Object.assign(d, this.tunnels.get(d.id));
    if (!this.stopped && JSON.stringify(next) !== JSON.stringify(this.devices)) { this.devices = next; this.onChange(next); }
  }

  private async android(): Promise<Device[]> {
    const adb = findAdb();
    if (!adb) return [];
    this.ownsAdb ??= !(await portOpen(5037));
    const list = parseAdbDevices((await runCommand(adb, ['devices', '-l'], { timeout: 8000 })).stdout);
    for (const d of list) {
      if (d.state !== 'ready') continue;
      let info = this.details.get(d.id);
      if (!info) {
        const r = await runCommand(adb, ['-s', d.id, 'shell', 'getprop ro.build.version.release; settings get global device_name'], { timeout: 5000 });
        const [osVersion = '', name = ''] = r.stdout.split(/\r?\n/);
        info = { osVersion, name: name && name !== 'null' ? name : d.model };
        if (r.code === 0) this.details.set(d.id, info);
      }
      Object.assign(d, info);
    }
    return list;
  }

  /** Apple's service knows the most, then libimobiledevice, then Windows' own USB list, which needs no Apple software. */
  private async apple(windows: WindowsState | null): Promise<Device[]> {
    const list = await this.mux.devices().catch(() => []);
    const out: Device[] = list.map((d) => ({ id: d.udid, platform: 'ios', name: d.name, model: d.model, osVersion: d.osVersion, state: d.paired ? 'ready' : 'untrusted', connection: d.usb ? 'usb' : 'wifi', tunnel: 'none' }));
    if (!out.length) out.push(...(await this.libimobiledevice()));
    const key = (id: string) => id.replace(/-/g, '').toLowerCase();
    for (const p of applePhones(windows?.usb ?? [])) {
      if (out.some((d) => key(d.id) === key(p.udid))) continue;
      const model = p.productType ? modelName(p.productType) : p.family;
      out.push({ id: p.udid, platform: 'ios', name: model, model, osVersion: '', state: 'limited', connection: 'usb', tunnel: 'none' });
    }
    return out;
  }
  private async libimobiledevice(): Promise<Device[]> {
    const ids = imobileTool(this.tools, 'idevice_id');
    const info = imobileTool(this.tools, 'ideviceinfo');
    if (!ids) return [];
    const r = await runCommand(ids, ['-l'], { timeout: 5000 });
    return Promise.all(r.stdout.split(/\s+/).filter((l) => /^[\da-f-]{25,40}$/i.test(l)).map(async (id): Promise<Device> => {
      const out = info ? await runCommand(info, ['-u', id], { timeout: 5000 }) : null;
      const value = (k: string) => new RegExp(`^${k}: (.*?)\\r?$`, 'm').exec(out?.stdout ?? '')?.[1] ?? '';
      return { id, platform: 'ios', name: value('DeviceName') || 'iPhone', model: modelName(value('ProductType')), osVersion: value('ProductVersion'), state: out?.code === 0 ? 'ready' : 'untrusted', connection: 'usb', tunnel: 'none' };
    }));
  }

  private setTunnel(id: string, tunnel: Device['tunnel'], tunnelDetail?: string) {
    this.tunnels.set(id, { tunnel, tunnelDetail });
    this.devices = this.devices.map((d) => (d.id === id ? { ...d, tunnel, tunnelDetail } : d));
    this.onChange(this.devices);
  }

  /** Connects a phone to the preview server and opens it where the platform allows. */
  async launch(id: string): Promise<{ opened: boolean; message: string }> {
    const d = this.devices.find((x) => x.id === id);
    if (!d) throw new Error('That device is no longer connected');
    if (d.platform === 'android') {
      if (d.state !== 'ready') throw new Error('Unlock the phone and allow USB debugging, then try again');
      const adb = findAdb()!;
      const port = `tcp:${this.server.port}`;
      const r = await runCommand(adb, ['-s', id, 'reverse', port, port], { timeout: 8000 });
      if (r.code !== 0) { this.setTunnel(id, 'error', r.stderr.trim()); throw new Error(`USB port forwarding failed: ${r.stderr.trim()}`); }
      this.setTunnel(id, 'active', `adb reverse ${port}`);
      const url = this.server.url('127.0.0.1');
      const open = await runCommand(adb, ['-s', id, 'shell', `am start -a android.intent.action.VIEW -d '${url}'`], { timeout: 8000 });
      const ok = open.code === 0 && !/Error/.test(open.stdout + open.stderr);
      return { opened: ok, message: ok ? `Opened on ${d.name}` : 'Scan this with the phone to open the preview' };
    }
    // iOS cannot be told to open a link over USB, so the first launch is a QR scan.
    await this.refresh();
    const best = this.server.networks[0];
    if (!best) return { opened: false, message: `Turn on Personal Hotspot on ${d.name}, or connect this PC and the phone to the same Wi-Fi.` };
    this.setTunnel(id, best.usb ? 'active' : 'none', `${best.label} ${best.address}`);
    return { opened: false, message: `Scan this with ${d.name}. Add it to the Home Screen to open it with one tap next time.` };
  }

  async health(): Promise<DriverHealth[]> {
    const adb = findAdb();
    const mux = await this.mux.available();
    const best = this.server.networks[0];
    const usb = this.server.networks.find((a) => a.usb);
    const py = this.pymobiledevice();
    const limd = imobileTool(this.tools, 'ideviceinstaller');
    return [
      { id: 'server', label: 'Preview server', ok: Boolean(best?.reachable) && best?.firewall !== 'blocked', detail: !best ? 'This PC is not connected to a network' : `${best.reachable ? 'Running' : 'Not answering'} on http://${best.address}:${this.server.port}${best.firewall === 'blocked' ? ', but Windows Firewall blocks it' : ''}` },
      { id: 'adb', label: 'Android Debug Bridge', ok: Boolean(adb), detail: adb ?? 'Install with: winget install Google.PlatformTools' },
      { id: 'usbmuxd', label: 'Apple device service (usbmuxd)', ok: mux, detail: mux ? 'Listening on 127.0.0.1:27015' : 'Previews work without it. For the phone’s name, iOS version and logs, install “Apple Devices” from the Microsoft Store and open it once' },
      { id: 'hotspot', label: 'iPhone USB network', ok: Boolean(usb), detail: usb ? usb.address : 'Connect an iPhone and turn on Personal Hotspot' },
      { id: 'pymobiledevice3', label: 'iPhone tools', ok: Boolean(limd || py), detail: limd ?? py ?? 'Optional: download libimobiledevice from iPhone Setup to install apps and see iPhone logs' },
    ];
  }
  private pymobiledevice(): string | null {
    return pymobiledevice3(this.tools);
  }

  startLog(id: string) {
    this.stopLog();
    const d = this.devices.find((x) => x.id === id);
    if (!d) throw new Error('That device is no longer connected');
    if (d.state === 'limited') throw new Error('iPhone logs need Apple Devices from the Microsoft Store. Open it once, then tap Trust on the phone');
    const syslog = d.platform === 'ios' ? imobileTool(this.tools, 'idevicesyslog') : null;
    const tool = d.platform === 'android' ? findAdb() : syslog ?? this.pymobiledevice();
    if (!tool) throw new Error('iPhone logs need libimobiledevice or pymobiledevice3. Download one from the iPhone setup list.');
    const args = d.platform === 'android' ? ['-s', id, 'logcat', '-T', '100', '-v', 'time'] : syslog ? ['-u', id] : ['syslog', 'live', '--udid', id];
    const child = spawnCommand(tool, args, {});
    child.stdout.on('data', (b: Buffer) => this.onLog(b.toString('utf8')));
    child.stderr.on('data', (b: Buffer) => this.onLog(b.toString('utf8')));
    child.on('error', (e) => this.onLog(`${e.message}\n`));
    this.log = child;
  }
  stopLog() { if (this.log) killTree(this.log.pid); this.log = null; }
}
