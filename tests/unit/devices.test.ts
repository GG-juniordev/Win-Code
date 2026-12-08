import { createServer } from 'node:net';
import { describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import { workflow } from '../../src/main/services/cloud';
import { parseAdbDevices } from '../../src/main/services/devices';
import { BAD_LINK, lanAddresses, PreviewServer } from '../../src/main/services/previewServer';
import { applePhones, firewallFor, type WindowsState } from '../../src/main/services/windows';
import { fromPlist, Usbmux } from '../../src/main/services/usbmux';
import { parseRuntimeMessage } from '@shared/previewProtocol';

describe('device discovery', () => {
  it('parses adb output', () => {
    const out = 'List of devices attached\r\nR5CT1 device product:a model:Pixel_8 device:x transport_id:1\r\nABC unauthorized usb:1-1\r\n192.168.1.5:5555 offline\r\n\r\n';
    expect(parseAdbDevices(out).map((d) => [d.id, d.name, d.state, d.connection])).toEqual([['R5CT1', 'Pixel 8', 'ready', 'usb'], ['ABC', 'Android device', 'unauthorized', 'usb'], ['192.168.1.5:5555', 'Android device', 'offline', 'wifi']]);
  });

  it('reads iPhone details from a simulated usbmuxd', async () => {
    const plist = (body: string) => Buffer.from(`<plist version="1.0"><dict>${body}</dict></plist>`);
    const values: Record<string, string> = { DeviceName: 'Alex&apos;s iPhone', ProductType: 'iPhone16,1', ProductVersion: '18.2' };
    const server = createServer((s) => {
      let tunnel = false;
      s.on('error', () => {});
      s.on('data', (d) => {
        if (tunnel) {
          const key = /<key>Key<\/key><string>(\w+)/.exec(d.toString())![1];
          const body = plist(`<key>Value</key><string>${values[key]}</string>`);
          const head = Buffer.alloc(4);
          head.writeUInt32BE(body.length);
          s.write(Buffer.concat([head, body]));
          return;
        }
        const type = /<key>MessageType<\/key><string>(\w+)/.exec(d.toString())![1];
        const body = type === 'ListDevices'
          ? plist('<key>DeviceList</key><array><dict><key>DeviceID</key><integer>3</integer><key>Properties</key><dict><key>ConnectionType</key><string>USB</string><key>SerialNumber</key><string>00008130-1</string></dict></dict></array>')
          : type === 'Connect' ? plist('<key>MessageType</key><string>Result</string><key>Number</key><integer>0</integer>') : plist('<key>PairRecordData</key><data>AAAA</data>');
        if (type === 'Connect') { tunnel = true; expect(d.toString()).toContain('<integer>32498</integer>'); }
        const head = Buffer.alloc(16);
        head.writeUInt32LE(16 + body.length, 0);
        s.write(Buffer.concat([head, body]));
      });
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    const list = await new Usbmux((server.address() as { port: number }).port).devices();
    server.close();
    expect(list).toEqual([{ udid: '00008130-1', name: "Alex's iPhone", model: 'iPhone 15 Pro', osVersion: '18.2', paired: true, usb: true }]);
  });

  it('prefers the iPhone USB network and skips virtual adapters', () => {
    const v4 = (address: string) => [{ address, family: 'IPv4', internal: false }] as any;
    const r = lanAddresses({ 'Wi-Fi': v4('192.168.1.4'), 'vEthernet (WSL)': v4('172.30.0.1'), 'Ethernet 3': v4('172.20.10.2') });
    expect(r.map((a) => [a.address, a.label, a.usb])).toEqual([['172.20.10.2', 'USB Tethering', true], ['192.168.1.4', 'Wi-Fi', false]]);
    expect(lanAddresses({ 'Wi-Fi': v4('172.20.10.4') })[0].usb).toBe(false);
  });

  it('never offers a VirtualBox network that Windows calls Ethernet 2', () => {
    const net = (address: string, mac: string) => [{ address, mac, family: 'IPv4', internal: false }] as any;
    const pc = { 'Ethernet 2': net('192.168.56.1', '0a:00:27:00:00:0f'), 'Ethernet': net('10.0.0.5', 'aa:00:00:00:00:01'), 'Wi-Fi': net('192.168.1.4', 'a8:41:f4:cf:21:71') };
    expect(lanAddresses(pc).map((a) => a.address)).toEqual(['192.168.1.4', '10.0.0.5']);
    const adapter = { gateway: true, network: 'Home', profile: 4 };
    const named = lanAddresses({ 'Ethernet 2': net('192.168.56.1', ''), 'Ethernet 5': net('172.20.10.3', '') }, [{ ...adapter, address: '192.168.56.1', description: 'VirtualBox Host-Only Ethernet Adapter' }, { ...adapter, address: '172.20.10.3', description: 'Apple Mobile Device Ethernet' }]);
    expect(named.map((a) => [a.address, a.usb, a.network])).toEqual([['172.20.10.3', true, 'Home']]);
  });

  it('recognises an iPhone 14 Pro from the Windows USB list alone', () => {
    const usb = [{ id: 'USB\\VID_05AC&PID_12A8\\00008120001608440142201E', hardware: 'USB\\VID_05AC&PID_12A8&REV_1502' }, { id: 'USB\\VID_05AC&PID_024F\\5&1', hardware: 'USB\\VID_05AC&PID_024F&REV_0100' }];
    expect(applePhones(usb)).toEqual([{ udid: '00008120-001608440142201E', family: 'iPhone', productType: 'iPhone15,2' }]);
  });

  it('reads firewall rules the way Windows applies them', () => {
    const w = (rules: WindowsState['rules'], extra = {}): WindowsState => ({ usb: [], adapters: [], rules, firewallOn: 7, blockAll: 0, ...extra });
    expect(firewallFor(4, w([{ allow: true, profiles: 4 }]))).toBe('allowed');
    expect(firewallFor(2, w([{ allow: true, profiles: 4 }]))).toBe('no-rule');
    expect(firewallFor(4, w([{ allow: true, profiles: 7 }, { allow: false, profiles: 4 }]))).toBe('blocked');
    expect(firewallFor(4, w([{ allow: true, profiles: 7 }], { blockAll: 4 }))).toBe('blocked');
    expect(firewallFor(4, w([], { firewallOn: 3 }))).toBe('allowed');
    expect(firewallFor(4, null)).toBe('unknown');
  });
});

describe('preview server', () => {
  const make = (port = 5400) => new PreviewServer({ assets: 'src/renderer', port, onLog: () => {}, onMessage: () => {}, onInfo: () => {} });

  it('reports health, allows other origins and survives malformed requests', async () => {
    const s = make();
    await s.start();
    const base = `http://127.0.0.1:${s.port}`;
    const health = await fetch(`${base}/health`);
    expect(await health.json()).toEqual({ status: 'ok', clients: 0, port: s.port });
    expect(health.headers.get('access-control-allow-origin')).toBe('*');
    expect((await fetch(`${base}/preview`)).status).toBe(200);
    for (const bad of ['/%E0%A4%A', '/..%2f..%2fpackage.json', '/index.html', '/assets/..%5c..%5cindex.html']) expect((await fetch(base + bad)).status).toBe(404);
    const open = (token: string, origin: string) => new Promise<number>((resolve) => {
      const ws = new WebSocket(`ws://127.0.0.1:${s.port}/socket?token=${token}`, { origin });
      ws.on('open', () => { if (token === s.token) ws.send('{"type":"hello","name":"iPhone","desktop":false}', () => setTimeout(() => { resolve(s.info().clients.length); ws.close(); }, 100)); });
      ws.on('close', (code) => resolve(code));
    });
    expect(await open('wrong', 'http://elsewhere')).toBe(BAD_LINK);
    expect(await open(s.token, 'null')).toBe(1);
    s.stop();
  });

  it('moves to another port when a program already answers on loopback', async () => {
    const other = createServer((c) => c.end('HTTP/1.1 200 OK\r\ncontent-length: 0\r\n\r\n'));
    await new Promise<void>((r) => other.listen(5460, '127.0.0.1', r));
    const s = make(5460);
    await s.start();
    expect(s.port).toBe(5461);
    s.stop();
    other.close();
  });
});

describe('untrusted input', () => {
  it('rejects malformed runtime messages', () => {
    for (const bad of ['', '{', 'null', '{"type":"log","level":"x","text":"a"}', '{"type":"select","file":1}', '{"type":"reset"}']) expect(parseRuntimeMessage(bad)).toBeNull();
    expect(parseRuntimeMessage('{"type":"log","level":"print","text":"hi","extra":1}')).toEqual({ type: 'log', level: 'print', text: 'hi' });
  });
  it('parses nested plists and quotes workflow names', () => {
    expect(fromPlist('<plist><dict><key>a</key><array><integer>1</integer><string>x</string></array><key>b</key><true/><key>c</key><dict/></dict></plist>')).toMatchObject({ a: [1, 'x'], b: true });
    expect(workflow("It's", 'App')).toContain("PROJECT: 'It''s.xcodeproj'");
  });
});
