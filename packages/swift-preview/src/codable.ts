// JSONDecoder and JSONEncoder, with synthesized and hand-written Codable conformances.
import type { TypeRef } from './ast';
import type { Interp, TypeInfo } from './interp';
import { DateVal, Dbl, Dict, EnumVal, eq, Implicit, isNum, num, Obj, SetVal, Struct, SwiftError, Thrown, TypeVal, UrlVal, UuidVal, type CallArg } from './values';

const MISSING = Symbol.for('codable.missing');
/** Seconds between 1970 and 2001, where Date's default encoding starts. */
const REFERENCE = 978_307_200;
const INTS = /^U?Int(8|16|32|64)?$/;
const DOUBLES = new Set(['Double', 'CGFloat', 'Float', 'TimeInterval', 'Decimal']);
const arg = (args: CallArg[], label: string) => args.find((a) => a.label === label)?.v;
const strategy = (coder: Obj, name: string): string => (coder.f[name] instanceof Implicit ? coder.f[name].name : '');

// MARK: Data

/** Data keeps its bytes as a binary string, so values compare and hash like any other. */
export const makeData = (bytes: Iterable<number>) => {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b & 255);
  return new Struct('Data', { bytes: s });
};
export const textData = (text: string) => makeData(new TextEncoder().encode(text));
export function dataText(d: any): string | null {
  if (!(d instanceof Struct) || d.t !== 'Data') return null;
  try { return new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(d.f.bytes as string, (c) => c.charCodeAt(0))); } catch { return null; }
}

// MARK: Errors

type Path = (string | number)[];
const where = (path: Path) => (path.length ? ` at ${path.map((p) => (typeof p === 'number' ? `[${p}]` : p)).join('.').replace(/\.\[/g, '[')}` : '');
function fail(kind: 'keyNotFound' | 'typeMismatch' | 'valueNotFound' | 'dataCorrupted', subject: any, text: string, path: Path): never {
  const context = { v: new Struct('Context', { codingPath: path.map(String), debugDescription: `${text}${where(path)}` }) };
  throw new Thrown(new Implicit(kind, kind === 'dataCorrupted' ? [context] : [{ v: subject }, context], null, 'DecodingError'));
}
export const decodingDetail = (e: Implicit): string => `${e.name}: ${e.args?.at(-1)?.v?.f?.debugDescription ?? ''}`;

// MARK: Keys

/** JSON names by property name, from CodingKeys when the type has them. */
function codingKeys(interp: Interp, info: TypeInfo): Map<string, string> | null {
  const keys = interp.info(info.nested.get('CodingKeys') ?? '');
  return keys ? new Map(keys.cases.map((c, i) => [c.name, String(interp.rawValue(keys, i))])) : null;
}
/** `.name` belongs to the enum the container was made with. */
function keyName(interp: Interp, k: any, keys?: string): string {
  const key = k instanceof Implicit && keys ? interp.staticMember(keys, k.name, null) : k;
  return key instanceof EnumVal ? String(interp.getMember(key, 'rawValue')) : String(key);
}
const camel = (s: string) => s.replace(/([^_])_+([^_])/g, (_, a: string, b: string) => a + b.toUpperCase());
const snake = (s: string) => s.replace(/([a-z0-9])([A-Z])/g, '$1_$2').replace(/([A-Z])([A-Z][a-z])/g, '$1_$2').toLowerCase();
const isRecord = (v: any): v is Record<string, any> => v !== null && typeof v === 'object' && !Array.isArray(v);
function lookup(json: Record<string, any>, key: string, coder: Obj): any {
  if (strategy(coder, 'keyDecodingStrategy') === 'convertFromSnakeCase') { const k = Object.keys(json).find((x) => camel(x) === key); return k === undefined ? undefined : json[k]; }
  return Object.hasOwn(json, key) ? json[key] : undefined;
}

// MARK: Decoding

/** `Trip.self`, `[Trip].self` and `[String: Trip].self` as they arrive at run time. */
function typeOf(v: any): TypeRef {
  if (Array.isArray(v)) return { n: 'Array', a: [typeOf(v[0])] };
  if (v instanceof Dict) { const [k, x] = [...v.m.values()][0]; return { n: 'Dictionary', a: [typeOf(k), typeOf(x)] }; }
  if (v instanceof TypeVal) return { n: v.name };
  throw new SwiftError('This type can’t be decoded in previews');
}

function value(interp: Interp, type: TypeRef, json: any, path: Path, coder: Obj): any {
  const t = interp.info(type.n) ? type : (interp.aliases.get(type.n) ?? type);
  const n = t.n;
  if (n === 'Optional') return json === null || json === undefined ? null : value(interp, t.a![0], json, path, coder);
  const subject = new TypeVal(n);
  if (json === null || json === undefined) fail('valueNotFound', subject, `Expected ${n} but found null instead`, path);
  const expect = (ok: boolean) => { if (!ok) fail('typeMismatch', subject, `Expected to decode ${n} but found ${Array.isArray(json) ? 'an array' : isRecord(json) ? 'a dictionary' : typeof json === 'boolean' ? 'a bool' : `a ${typeof json}`} instead`, path); };
  if (n === 'String' || n === 'Character') { expect(typeof json === 'string'); return json; }
  if (n === 'Bool') { expect(typeof json === 'boolean'); return json; }
  if (INTS.test(n)) { expect(typeof json === 'number'); if (!Number.isInteger(json)) fail('dataCorrupted', subject, `Parsed JSON number <${json}> does not fit in ${n}.`, path); return json; }
  if (DOUBLES.has(n)) { expect(typeof json === 'number'); return new Dbl(json, n === 'Decimal'); }
  if (n === 'Array' || n === 'Set') {
    expect(Array.isArray(json));
    const list = (json as any[]).map((x, i) => value(interp, t.a![0], x, [...path, i], coder));
    return n === 'Set' ? new SetVal(list) : list;
  }
  if (n === 'Dictionary') {
    expect(isRecord(json));
    return new Dict(Object.entries(json).map(([k, x]): [any, any] => [INTS.test(t.a![0].n) ? Number(k) : value(interp, t.a![0], k, path, coder), value(interp, t.a![1], x, [...path, k], coder)]));
  }
  if (n === 'Date') return date(json, path, coder, expect);
  if (n === 'URL') { expect(typeof json === 'string'); return new UrlVal(json); }
  if (n === 'UUID') { expect(typeof json === 'string'); if (!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(json)) fail('dataCorrupted', subject, 'Attempted to decode UUID from invalid UUID string.', path); return new UuidVal(json.toUpperCase()); }
  if (n === 'Data') {
    expect(typeof json === 'string');
    let bytes = '';
    try { bytes = atob(json); } catch { fail('dataCorrupted', subject, 'Encountered Data is not valid Base64.', path); }
    return new Struct('Data', { bytes });
  }
  const info = interp.info(n);
  if (!info || info.kind === 'protocol' || info.kind === 'extension') throw new SwiftError(`Decoding ${n} isn’t supported in previews`);
  if (info.methods.get('init')?.some((f) => f.body && f.params.length === 1 && f.params[0].label === 'from')) {
    return interp.construct(info.name, [{ label: 'from', v: new Obj('_Decoder', { $: { json, path, coder } }) }], interp.globals, { s: 0, z: 0 });
  }
  if (info.kind === 'enum') {
    if (!info.inherits.some((i) => i === 'String' || INTS.test(i) || DOUBLES.has(i))) throw new SwiftError(`Decoding ${n} isn’t supported in previews, because it has no raw type`);
    const c = info.cases.find((_, i) => eq(interp.rawValue(info, i), json));
    if (!c) fail('dataCorrupted', subject, `Cannot initialize ${n} from invalid value ${JSON.stringify(json)}`, path);
    return new EnumVal(info.name, c.name);
  }
  expect(isRecord(json));
  const { self, stored } = interp.instance(info);
  const keys = codingKeys(interp, info);
  for (const d of stored) {
    const key = keys ? keys.get(d.name) : d.name;
    // Constants with a value are not decoded.
    if (key === undefined || (d.isLet && d.init)) continue;
    const found = lookup(json, key, coder);
    const optional = d.type?.n === 'Optional';
    if (found === undefined && !optional) fail('keyNotFound', key, `No value associated with key “${key}”`, path);
    interp.setMember(self, d.name, value(interp, d.type ?? guess(d.init), found ?? null, [...path, key], coder));
  }
  return self;
}
/** Type of a property written as `var isDone = false`. */
function guess(e: any): TypeRef {
  const n = { str: 'String', int: 'Int', float: 'Double', bool: 'Bool' }[e?.k as string];
  if (!n) throw new SwiftError('Give this property a type so previews can decode it');
  return { n };
}
function date(json: any, path: Path, coder: Obj, expect: (ok: boolean) => void): DateVal {
  const s = strategy(coder, 'dateDecodingStrategy');
  if (s === 'iso8601' || s === 'formatted') {
    expect(typeof json === 'string');
    const ms = Date.parse(json);
    if (Number.isNaN(ms) || (s === 'iso8601' && !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(Z|[+-]\d\d:?\d\d)$/.test(json))) fail('dataCorrupted', null, s === 'iso8601' ? 'Expected date string to be ISO8601-formatted.' : 'Date string does not match format expected by formatter.', path);
    return new DateVal(ms);
  }
  expect(typeof json === 'number');
  return new DateVal(s === 'millisecondsSince1970' ? json : (json + (s === 'secondsSince1970' ? 0 : REFERENCE)) * 1000);
}

// MARK: Encoding

function toJson(interp: Interp, v: any, coder: Obj): any {
  if (v === null || v === undefined || ['string', 'number', 'boolean'].includes(typeof v)) return v ?? null;
  if (isNum(v)) return num(v);
  if (Array.isArray(v)) return v.map((x) => toJson(interp, x, coder));
  if (v instanceof SetVal) return [...v.m.values()].map((x) => toJson(interp, x, coder));
  if (v instanceof Dict) return Object.fromEntries([...v.m.values()].map(([k, x]) => [String(toJson(interp, k, coder)), toJson(interp, x, coder)]));
  if (v instanceof UrlVal || v instanceof UuidVal) return v.s;
  if (v instanceof DateVal) {
    const s = strategy(coder, 'dateEncodingStrategy');
    return s === 'iso8601' ? new Date(v.ms).toISOString().replace(/\.\d+/, '') : s === 'millisecondsSince1970' ? v.ms : v.ms / 1000 - (s === 'secondsSince1970' ? 0 : REFERENCE);
  }
  if (v instanceof Struct && v.t === 'Data') return btoa(v.f.bytes);
  if (v instanceof Struct || v instanceof Obj || v instanceof EnumVal) {
    const info = interp.info(v.t);
    if (info?.methods.get('encode')?.some((f) => f.body && f.params[0]?.label === 'to')) {
      const out: { json: any } = { json: {} };
      interp.callMethod(v, 'encode', [{ label: 'to', v: new Obj('_Encoder', { $: { out, coder } }) }]);
      return out.json;
    }
    if (v instanceof EnumVal && !v.args.length) return toJson(interp, interp.getMember(v, 'rawValue'), coder);
    if (info && !(v instanceof EnumVal)) {
      const keys = codingKeys(interp, info);
      const out: Record<string, any> = {};
      for (const d of interp.instance(info).stored) {
        const key = keys ? keys.get(d.name) : d.name;
        const x = interp.getMember(v, d.name);
        if (key !== undefined && x !== null && x !== undefined) out[outKey(key, coder)] = toJson(interp, x, coder);
      }
      return out;
    }
  }
  throw new SwiftError('This value can’t be encoded in previews');
}
const outKey = (key: string, coder: Obj) => (strategy(coder, 'keyEncodingStrategy') === 'convertToSnakeCase' ? snake(key) : key);
const sortKeys = (v: any): any => (Array.isArray(v) ? v.map(sortKeys) : isRecord(v) ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, sortKeys(v[k])])) : v);

function stringify(json: any, coder: Obj): string {
  const options = new Set([coder.f.outputFormatting ?? []].flat().map((o: any) => o?.name));
  const text = JSON.stringify(options.has('sortedKeys') ? sortKeys(json) : json, null, options.has('prettyPrinted') ? 2 : undefined);
  const spaced = options.has('prettyPrinted') ? text.replace(/^(\s*"(?:[^"\\]|\\.)*"):/gm, '$1 :') : text;
  return options.has('withoutEscapingSlashes') ? spaced : spaced.replace(/\//g, '\\/');
}

// MARK: Coder objects

export function makeCoder(name: string): Obj {
  return new Obj(name, name === 'JSONDecoder' ? { dateDecodingStrategy: null, keyDecodingStrategy: null, dataDecodingStrategy: null, userInfo: new Dict() } : { outputFormatting: [], dateEncodingStrategy: null, keyEncodingStrategy: null, dataEncodingStrategy: null, userInfo: new Dict() });
}

/** Methods of the coders and of the containers that `init(from:)` and `encode(to:)` use. */
export function codableMethod(interp: Interp, v: Obj, name: string, args: CallArg[]): any {
  const a = args[0]?.v;
  if (v.t === 'JSONDecoder' && name === 'decode') {
    let json: any;
    try { json = JSON.parse(dataText(arg(args, 'from')) ?? ''); } catch { fail('dataCorrupted', null, 'The given data was not valid JSON.', []); }
    return value(interp, typeOf(a), json, [], v);
  }
  if (v.t === 'JSONEncoder' && name === 'encode') return textData(stringify(toJson(interp, a, v), v));
  const s = v.f.$;
  if (v.t === '_Decoder') {
    const keyed = name === 'container' || (name === 'nestedContainer' && arg(args, 'forKey') !== undefined);
    const json = name === 'nestedContainer' || name === 'nestedUnkeyedContainer' ? lookup(s.json, keyName(interp, arg(args, 'forKey'), s.keys), s.coder) : s.json;
    const path = json === s.json ? s.path : [...s.path, keyName(interp, arg(args, 'forKey'), s.keys)];
    if (keyed) { if (!isRecord(json)) fail('typeMismatch', new TypeVal('Dictionary'), 'Expected to decode a dictionary', path); return new Obj('_Decoder', { $: { ...s, json, path, keyed: true, keys: (arg(args, 'keyedBy') as TypeVal).name } }); }
    if (name === 'singleValueContainer') return v;
    if (name === 'unkeyedContainer' || name === 'nestedUnkeyedContainer') {
      if (!Array.isArray(json)) fail('typeMismatch', new TypeVal('Array'), 'Expected to decode an array', path);
      return new Obj('_Decoder', { isAtEnd: !json.length, count: json.length, currentIndex: 0, $: { ...s, json, path, list: true } });
    }
    if (name === 'decodeNil') return (s.keyed ? lookup(s.json, keyName(interp, arg(args, 'forKey'), s.keys), s.coder) : s.json) === null;
    if (name === 'contains') return lookup(s.json, keyName(interp, a, s.keys), s.coder) !== undefined;
    if (name === 'decode' || name === 'decodeIfPresent') {
      const type = typeOf(a);
      if (s.list) {
        const i = v.f.currentIndex as number;
        if (i >= s.json.length) fail('valueNotFound', a, 'Unkeyed container is at end.', s.path);
        const r = value(interp, type, s.json[i], [...s.path, i], s.coder);
        v.f.currentIndex = i + 1;
        v.f.isAtEnd = i + 1 >= s.json.length;
        return r;
      }
      if (!s.keyed) return value(interp, type, s.json, s.path, s.coder);
      const key = keyName(interp, arg(args, 'forKey'), s.keys);
      const found = lookup(s.json, key, s.coder);
      if (name === 'decodeIfPresent' && (found === undefined || found === null)) return null;
      if (found === undefined) fail('keyNotFound', arg(args, 'forKey'), `No value associated with key “${key}”`, s.path);
      return value(interp, type, found, [...s.path, key], s.coder);
    }
  }
  if (v.t === '_Encoder') {
    if (name === 'container' || name === 'singleValueContainer') return new Obj('_Encoder', { $: { ...s, keyed: name === 'container', keys: (arg(args, 'keyedBy') as TypeVal | undefined)?.name } });
    if (name === 'encodeNil' && !s.keyed) { s.out.json = null; return undefined; }
    if (name === 'encode' || name === 'encodeIfPresent') {
      if (!s.keyed) s.out.json = toJson(interp, a, s.coder);
      else if (name === 'encode' || a !== null) s.out.json[outKey(keyName(interp, arg(args, 'forKey'), s.keys), s.coder)] = toJson(interp, a, s.coder);
      return undefined;
    }
  }
  return MISSING;
}
export const isCodableObject = (v: any): v is Obj => v instanceof Obj && ['JSONDecoder', 'JSONEncoder', '_Decoder', '_Encoder'].includes(v.t);
export const NOT_CODABLE = MISSING;
