// Reads Apple's property lists, binary and XML, and writes XML ones: an app's Info.plist is binary, a provisioning
// profile and an install manifest are XML.

export type PlistValue = string | number | boolean | Date | Buffer | PlistValue[] | { [key: string]: PlistValue } | null;

export function parsePlist(data: Buffer): PlistValue {
  if (data.subarray(0, 8).toString('latin1') === 'bplist00') return parseBinary(data);
  return parseXml(data.toString('utf8'));
}

// MARK: Binary

function parseBinary(buf: Buffer): PlistValue {
  const trailer = buf.subarray(buf.length - 32);
  const offsetSize = trailer[6];
  const refSize = trailer[7];
  const count = Number(trailer.readBigUInt64BE(8));
  const top = Number(trailer.readBigUInt64BE(16));
  const tableAt = Number(trailer.readBigUInt64BE(24));
  if (!offsetSize || !refSize || count > 1_000_000 || tableAt >= buf.length) throw new Error('This property list is damaged');
  const uint = (at: number, size: number) => { let v = 0; for (let i = 0; i < size; i++) v = v * 256 + buf[at + i]; return v; };
  const offsets = Array.from({ length: count }, (_, i) => uint(tableAt + i * offsetSize, offsetSize));
  const depth = { n: 0 };

  const read = (ref: number): PlistValue => {
    if (ref >= count) throw new Error('This property list is damaged');
    if (++depth.n > 512) throw new Error('This property list is nested too deeply');
    try { return object(offsets[ref]); } finally { depth.n--; }
  };
  // Lengths of 15 or more are written as an integer object after the marker.
  const length = (at: number, low: number): [number, number] => {
    if (low !== 0xf) return [low, at + 1];
    const size = 1 << (buf[at + 1] & 0xf);
    return [uint(at + 2, size), at + 2 + size];
  };
  const object = (at: number): PlistValue => {
    const marker = buf[at];
    const high = marker >> 4;
    const low = marker & 0xf;
    switch (high) {
      case 0x0: return low === 0x8 ? false : low === 0x9 ? true : null;
      case 0x1: {
        const size = 1 << low;
        return size === 8 ? Number(buf.readBigInt64BE(at + 1)) : uint(at + 1, size);
      }
      case 0x2: return low === 2 ? buf.readFloatBE(at + 1) : buf.readDoubleBE(at + 1);
      case 0x3: return new Date((buf.readDoubleBE(at + 1) + 978307200) * 1000);
      case 0x4: { const [n, start] = length(at, low); return Buffer.from(buf.subarray(start, start + n)); }
      case 0x5: { const [n, start] = length(at, low); return buf.subarray(start, start + n).toString('latin1'); }
      case 0x6: {
        const [n, start] = length(at, low);
        const swapped = Buffer.from(buf.subarray(start, start + n * 2));
        swapped.swap16();
        return swapped.toString('utf16le');
      }
      case 0x8: return uint(at + 1, low + 1);
      case 0xa: {
        const [n, start] = length(at, low);
        return Array.from({ length: n }, (_, i) => read(uint(start + i * refSize, refSize)));
      }
      case 0xd: {
        const [n, start] = length(at, low);
        const out: Record<string, PlistValue> = {};
        for (let i = 0; i < n; i++) out[String(read(uint(start + i * refSize, refSize)))] = read(uint(start + (n + i) * refSize, refSize));
        return out;
      }
      default: throw new Error(`This property list has an object WinCode can’t read (${marker.toString(16)})`);
    }
  };
  return read(top);
}

// MARK: XML

const entities: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const unescape = (s: string) => s.replace(/&(#x[\da-f]+|#\d+|\w+);/gi, (m, e: string) => (e[0] === '#' ? String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : Number(e.slice(1))) : entities[e] ?? m));

export function parseXml(text: string): PlistValue {
  const tokens = [...text.replace(/<!--[\s\S]*?-->/g, '').replace(/<\?[\s\S]*?\?>|<!DOCTYPE[^>]*>/g, '').matchAll(/<(\/?)(\w+)(?:\s+[^>]*?)?\s*(\/?)>|([^<]+)/g)];
  let i = 0;
  const skip = () => { while (i < tokens.length && tokens[i][4] !== undefined && !tokens[i][4].trim()) i++; };
  const textUntil = (tag: string) => {
    let s = '';
    while (i < tokens.length && !(tokens[i][1] === '/' && tokens[i][2] === tag)) s += tokens[i++][4] ?? '';
    i++;
    return unescape(s);
  };
  const value = (): PlistValue => {
    skip();
    const t = tokens[i++];
    if (!t || t[4] !== undefined) throw new Error('This property list is damaged');
    const [, , tag, selfClosing] = t;
    if (tag === 'plist') { const v = value(); skip(); i++; return v; }
    if (selfClosing) return tag === 'true' ? true : tag === 'false' ? false : tag === 'dict' ? {} : tag === 'array' ? [] : tag === 'string' ? '' : null;
    switch (tag) {
      case 'true': textUntil('true'); return true;
      case 'false': textUntil('false'); return false;
      case 'string': return textUntil('string');
      case 'integer': return Number(textUntil('integer'));
      case 'real': return Number(textUntil('real'));
      case 'date': return new Date(textUntil('date').trim());
      case 'data': return Buffer.from(textUntil('data').replace(/\s/g, ''), 'base64');
      case 'array': {
        const out: PlistValue[] = [];
        for (skip(); tokens[i] && !(tokens[i][1] === '/' && tokens[i][2] === 'array'); skip()) out.push(value());
        i++;
        return out;
      }
      case 'dict': {
        const out: Record<string, PlistValue> = {};
        for (skip(); tokens[i] && !(tokens[i][1] === '/' && tokens[i][2] === 'dict'); skip()) {
          if (tokens[i][2] !== 'key') throw new Error('This property list is damaged');
          i++;
          const key = textUntil('key');
          out[key] = value();
        }
        i++;
        return out;
      }
      default: throw new Error(`This property list has a <${tag}> WinCode can’t read`);
    }
  };
  return value();
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export function writeXml(value: PlistValue): string {
  const write = (v: PlistValue, pad: string): string => {
    if (v === null) return `${pad}<string></string>`;
    if (typeof v === 'string') return `${pad}<string>${esc(v)}</string>`;
    if (typeof v === 'boolean') return `${pad}<${v}/>`;
    if (typeof v === 'number') return Number.isInteger(v) ? `${pad}<integer>${v}</integer>` : `${pad}<real>${v}</real>`;
    if (v instanceof Date) return `${pad}<date>${v.toISOString().replace(/\.\d+Z$/, 'Z')}</date>`;
    if (Buffer.isBuffer(v)) return `${pad}<data>${v.toString('base64')}</data>`;
    if (Array.isArray(v)) return v.length ? `${pad}<array>\n${v.map((x) => write(x, `${pad}\t`)).join('\n')}\n${pad}</array>` : `${pad}<array/>`;
    const entries = Object.entries(v);
    return entries.length ? `${pad}<dict>\n${entries.map(([k, x]) => `${pad}\t<key>${esc(k)}</key>\n${write(x, `${pad}\t`)}`).join('\n')}\n${pad}</dict>` : `${pad}<dict/>`;
  };
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
${write(value, '')}
</plist>
`;
}

/** A provisioning profile is a signed message around an XML property list; the list itself is plain text inside it. */
export function profileFromCms(data: Buffer): Record<string, PlistValue> | null {
  const text = data.toString('latin1');
  const start = text.indexOf('<?xml');
  const end = text.indexOf('</plist>', start);
  if (start < 0 || end < 0) return null;
  const v = parseXml(Buffer.from(text.slice(start, end + 8), 'latin1').toString('utf8'));
  return v && typeof v === 'object' && !Array.isArray(v) && !(v instanceof Date) && !Buffer.isBuffer(v) ? v : null;
}
