import { createServer } from 'node:net';
import { describe, expect, it } from 'vitest';
import { workflow } from '../../src/main/services/cloud';
import { parseAdbDevices } from '../../src/main/services/devices';
import { lanAddresses } from '../../src/main/services/previewServer';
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
    expect(r).toEqual([{ address: '172.20.10.2', label: 'iPhone USB', usb: true }, { address: '192.168.1.4', label: 'Wi-Fi', usb: false }]);
    expect(lanAddresses({ 'Wi-Fi': v4('172.20.10.4') })[0].usb).toBe(false);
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
