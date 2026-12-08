// Finds phones over USB, connects them to the preview server and streams their logs.
import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { connect } from 'node:net';
import { join } from 'node:path';
import type { Device, DriverHealth } from '@shared/types';
import { lanAddresses, type PreviewServer } from './previewServer';
import { findOnPath, killTree, run } from './toolchain';
import { Usbmux } from './usbmux';

export function findAdb(): string | null {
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
  private busy = false;
  private stopped = false;
  private details = new Map<string, { name: string; osVersion: string }>();
  private tunnels = new Map<string, Pick<Device, 'tunnel' | 'tunnelDetail'>>();
  private log: ChildProcess | null = null;
  /** True when no adb server was running, so the one we start is ours to stop. */
  private ownsAdb: boolean | null = null;

  constructor(private server: PreviewServer, private tools: string, private onChange: (d: Device[]) => void, private onLog: (text: string) => void, private mux = new Usbmux()) {}

  start() { void this.poll(); this.timer = setInterval(() => void this.poll(), 2500); }
  stop() {
    this.stopped = true;
    if (this.timer) clearInterval(this.timer);
    this.stopLog();
    const adb = this.ownsAdb && findAdb();
    if (adb) spawn(adb, ['kill-server'], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
  }

  private async poll() {
    if (this.busy) return;
    this.busy = true;
    try {
      const next = [...(await this.android()), ...(await this.apple())];
      for (const id of this.tunnels.keys()) if (!next.some((d) => d.id === id)) this.tunnels.delete(id);
      for (const d of next) Object.assign(d, this.tunnels.get(d.id));
      if (!this.stopped && JSON.stringify(next) !== JSON.stringify(this.devices)) { this.devices = next; this.onChange(next); }
    } finally {
      this.busy = false;
    }
  }

  private async android(): Promise<Device[]> {
    const adb = findAdb();
    if (!adb) return [];
    this.ownsAdb ??= !(await portOpen(5037));
    const list = parseAdbDevices((await run(adb, ['devices', '-l'], { timeout: 8000 })).stdout);
    for (const d of list) {
      if (d.state !== 'ready') continue;
      let info = this.details.get(d.id);
      if (!info) {
        const r = await run(adb, ['-s', d.id, 'shell', 'getprop ro.build.version.release; settings get global device_name'], { timeout: 5000 });
        const [osVersion = '', name = ''] = r.stdout.split(/\r?\n/);
        info = { osVersion, name: name && name !== 'null' ? name : d.model };
        if (r.code === 0) this.details.set(d.id, info);
      }
      Object.assign(d, info);
    }
    return list;
  }

  private async apple(): Promise<Device[]> {
    const list = await this.mux.devices().catch(() => []);
    return list.map((d) => ({ id: d.udid, platform: 'ios', name: d.name, model: d.model, osVersion: d.osVersion, state: d.paired ? 'ready' : 'untrusted', connection: d.usb ? 'usb' : 'wifi', tunnel: 'none' }));
  }

  private setTunnel(id: string, tunnel: Device['tunnel'], tunnelDetail?: string) {
    this.tunnels.set(id, { tunnel, tunnelDetail });
    this.devices = this.devices.map((d) => (d.id === id ? { ...d, tunnel, tunnelDetail } : d));
    this.onChange(this.devices);
  }

  /** Connects a phone to the preview server and opens it where the platform allows. */
  async launch(id: string): Promise<{ opened: boolean; url: string; message: string }> {
    const d = this.devices.find((x) => x.id === id);
    if (!d) throw new Error('That device is no longer connected');
    if (d.platform === 'android') {
      if (d.state !== 'ready') throw new Error('Unlock the phone and allow USB debugging, then try again');
      const adb = findAdb()!;
      const port = `tcp:${this.server.port}`;
      const r = await run(adb, ['-s', id, 'reverse', port, port], { timeout: 8000 });
      if (r.code !== 0) { this.setTunnel(id, 'error', r.stderr.trim()); throw new Error(`USB port forwarding failed: ${r.stderr.trim()}`); }
      this.setTunnel(id, 'active', `adb reverse ${port}`);
      const url = this.server.url('127.0.0.1');
      const open = await run(adb, ['-s', id, 'shell', `am start -a android.intent.action.VIEW -d '${url}'`], { timeout: 8000 });
      const ok = open.code === 0 && !/Error/.test(open.stdout + open.stderr);
      return { opened: ok, url, message: ok ? `Opened on ${d.name}` : 'Open the link on the phone to start the preview' };
    }
    // iOS cannot be told to open a link over USB, so the first launch is a QR scan.
    const usb = lanAddresses().find((a) => a.usb);
    if (!usb) {
      this.setTunnel(id, 'none', 'Personal Hotspot is off');
      return { opened: false, url: '', message: `Turn on Personal Hotspot on ${d.name} to preview over the cable, or use the network QR code` };
    }
    await this.server.expose('usb');
    this.setTunnel(id, 'active', `USB hotspot ${usb.address}`);
    return { opened: false, url: this.server.url(usb.address), message: `Scan this with ${d.name}. Add it to the Home Screen to open it with one tap next time.` };
  }

  async health(): Promise<DriverHealth[]> {
    const adb = findAdb();
    const mux = await this.mux.available();
    const usb = lanAddresses().find((a) => a.usb);
    const py = this.pymobiledevice();
    return [
      { id: 'adb', label: 'Android Debug Bridge', ok: Boolean(adb), detail: adb ?? 'Install with: winget install Google.PlatformTools' },
      { id: 'usbmuxd', label: 'Apple device service (usbmuxd)', ok: mux, detail: mux ? 'Listening on 127.0.0.1:27015' : 'Install “Apple Devices” from the Microsoft Store and open it once' },
      { id: 'hotspot', label: 'iPhone USB network', ok: Boolean(usb), detail: usb ? usb.address : 'Connect an iPhone and turn on Personal Hotspot' },
      { id: 'pymobiledevice3', label: 'iPhone device logs', ok: Boolean(py), detail: py ?? 'Optional: install pymobiledevice3 to see iPhone system logs' },
    ];
  }
  private pymobiledevice(): string | null {
    const bundled = join(this.tools, 'pymobiledevice3', 'Scripts', 'pymobiledevice3.exe');
    return existsSync(bundled) ? bundled : findOnPath('pymobiledevice3.exe');
  }

  startLog(id: string) {
    this.stopLog();
    const d = this.devices.find((x) => x.id === id);
    if (!d) throw new Error('That device is no longer connected');
    const tool = d.platform === 'android' ? findAdb() : this.pymobiledevice();
    if (!tool) throw new Error('Device logs need pymobiledevice3, which is not installed');
    const child = spawn(tool, d.platform === 'android' ? ['-s', id, 'logcat', '-T', '100', '-v', 'time'] : ['syslog', 'live', '--udid', id], { windowsHide: true });
    child.stdout.on('data', (b: Buffer) => this.onLog(b.toString('utf8')));
    child.stderr.on('data', (b: Buffer) => this.onLog(b.toString('utf8')));
    child.on('error', (e) => this.onLog(`${e.message}\n`));
    this.log = child;
  }
  stopLog() { if (this.log) killTree(this.log.pid); this.log = null; }
}
