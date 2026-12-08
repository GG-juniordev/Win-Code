// Talks to Apple's usbmuxd service to find iPhones and read their details.
import { connect, type Socket } from 'node:net';

type Plist = string | number | boolean | Buffer | Plist[] | { [k: string]: Plist };
type Dict = { [k: string]: Plist };

const escapeXml = (s: string) => s.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]!);
const unescapeXml = (s: string) => s.replace(/&(#x?[\da-f]+|\w+);/gi, (m, e: string) => (e[0] === '#' ? String.fromCodePoint(e[1] === 'x' ? parseInt(e.slice(2), 16) : Number(e.slice(1))) : { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }[e] ?? m));

export function toPlist(d: Record<string, string | number>): Buffer {
  const body = Object.entries(d).map(([k, v]) => `<key>${k}</key>${typeof v === 'number' ? `<integer>${v}</integer>` : `<string>${escapeXml(v)}</string>`}`).join('');
  return Buffer.from(`<?xml version="1.0" encoding="UTF-8"?><plist version="1.0"><dict>${body}</dict></plist>`);
}

export function fromPlist(xml: string): Plist {
  const tokens = [...xml.matchAll(/<(\/?)(dict|array|key|string|integer|real|true|false|data|date)\s*(\/?)>([^<]*)/g)];
  let i = 0;
  const value = (): Plist => {
    const [, , tag, empty, text] = tokens[i++];
    if (tag === 'true' || tag === 'false') return tag === 'true';
    if (tag === 'dict' || tag === 'array') {
      const dict: Dict = Object.create(null);
      const list: Plist[] = [];
      if (!empty) while (i < tokens.length && !(tokens[i][1] && tokens[i][2] === tag)) {
        if (tag === 'array') { list.push(value()); continue; }
        const key = unescapeXml(tokens[i][4]);
        i += 2;
        dict[key] = value();
      }
      if (!empty) i++;
      return tag === 'dict' ? dict : list;
    }
    if (!empty) i++;
    if (tag === 'integer' || tag === 'real') return Number(text);
    return tag === 'data' ? Buffer.from(text.replace(/\s/g, ''), 'base64') : unescapeXml(text);
  };
  if (!tokens.length) throw new Error('Invalid property list');
  return value();
}

/** Buffers a socket so callers can read exact byte counts. */
class Reader {
  private buffer = Buffer.alloc(0);
  private wake: (() => void) | null = null;
  private closed = false;
  constructor(socket: Socket) {
    const end = () => { this.closed = true; this.wake?.(); };
    socket.on('data', (d: Buffer) => { this.buffer = Buffer.concat([this.buffer, d]); this.wake?.(); });
    socket.on('close', end);
    socket.on('error', end);
  }
  async read(n: number): Promise<Buffer> {
    if (n > 1 << 20) throw new Error('Device sent an oversized message');
    while (this.buffer.length < n) {
      if (this.closed) throw new Error('The device connection closed');
      await new Promise<void>((r) => { this.wake = r; });
    }
    const out = this.buffer.subarray(0, n);
    this.buffer = this.buffer.subarray(n);
    return out;
  }
}

export interface AppleDevice { udid: string; name: string; model: string; osVersion: string; paired: boolean; usb: boolean }

export class Usbmux {
  constructor(private port = 27015, private host = '127.0.0.1') {}

  private async session<T>(f: (socket: Socket, reader: Reader) => Promise<T>): Promise<T> {
    const socket = connect(this.port, this.host);
    socket.setTimeout(4000, () => socket.destroy());
    const reader = new Reader(socket);
    try {
      await new Promise<void>((resolve, reject) => { socket.once('connect', resolve); socket.once('error', reject); });
      return await f(socket, reader);
    } finally {
      socket.destroy();
    }
  }
  private async request(socket: Socket, reader: Reader, message: Record<string, string | number>): Promise<Dict> {
    const body = toPlist({ ClientVersionString: 'wincode', ProgName: 'wincode', ...message });
    const head = Buffer.alloc(16);
    [16 + body.length, 1, 8, 1].forEach((v, i) => head.writeUInt32LE(v, i * 4));
    socket.write(Buffer.concat([head, body]));
    const length = (await reader.read(16)).readUInt32LE(0);
    return fromPlist((await reader.read(length - 16)).toString()) as Dict;
  }

  async available(): Promise<boolean> { return this.session(async () => true).catch(() => false); }

  async devices(): Promise<AppleDevice[]> {
    const list = await this.session((s, r) => this.request(s, r, { MessageType: 'ListDevices' }));
    const out: AppleDevice[] = [];
    for (const d of (list.DeviceList ?? []) as Dict[]) {
      const p = d.Properties as Dict;
      const udid = String(p.SerialNumber);
      const info = await this.lockdown(Number(d.DeviceID ?? p.DeviceID)).catch(() => ({}) as Dict);
      const pair = await this.session((s, r) => this.request(s, r, { MessageType: 'ReadPairRecord', PairRecordID: udid })).catch(() => ({}) as Dict);
      out.push({ udid, name: String(info.DeviceName ?? 'iPhone'), model: modelName(String(info.ProductType ?? '')), osVersion: String(info.ProductVersion ?? ''), paired: pair.PairRecordData !== undefined, usb: p.ConnectionType !== 'Network' });
    }
    return out;
  }

  /** Reads the values lockdownd shares before pairing. */
  private lockdown(id: number): Promise<Dict> {
    return this.session(async (socket, reader) => {
      const port = 62078;
      const ok = await this.request(socket, reader, { MessageType: 'Connect', DeviceID: id, PortNumber: ((port & 0xff) << 8) | (port >> 8) });
      if (ok.Number !== 0) throw new Error('Could not reach the device');
      const out: Dict = {};
      for (const Key of ['DeviceName', 'ProductType', 'ProductVersion']) {
        const body = toPlist({ Label: 'wincode', Request: 'GetValue', Key });
        const head = Buffer.alloc(4);
        head.writeUInt32BE(body.length);
        socket.write(Buffer.concat([head, body]));
        const reply = fromPlist((await reader.read((await reader.read(4)).readUInt32BE())).toString()) as Dict;
        if (reply.Value !== undefined) out[Key] = reply.Value;
      }
      return out;
    });
  }
}

const MODELS: Record<string, string> = {
  'iPhone14,7': 'iPhone 14', 'iPhone14,8': 'iPhone 14 Plus', 'iPhone15,2': 'iPhone 14 Pro', 'iPhone15,3': 'iPhone 14 Pro Max', 'iPhone15,4': 'iPhone 15', 'iPhone15,5': 'iPhone 15 Plus', 'iPhone16,1': 'iPhone 15 Pro', 'iPhone16,2': 'iPhone 15 Pro Max',
  'iPhone17,1': 'iPhone 16 Pro', 'iPhone17,2': 'iPhone 16 Pro Max', 'iPhone17,3': 'iPhone 16', 'iPhone17,4': 'iPhone 16 Plus', 'iPhone17,5': 'iPhone 16e', 'iPhone18,1': 'iPhone 17 Pro', 'iPhone18,2': 'iPhone 17 Pro Max', 'iPhone18,3': 'iPhone 17', 'iPhone18,4': 'iPhone Air',
};
export const modelName = (id: string) => MODELS[id] ?? (id || 'iPhone');
