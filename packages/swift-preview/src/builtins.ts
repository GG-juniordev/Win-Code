// Standard library and Foundation behaviour available to previewed code.
import { graphicsMethod, NOT_DRAWN, shapeIn } from './canvas';
import { codableMethod, dataText, decodingDetail, isCodableObject, makeCoder, makeData, NOT_CODABLE, textData } from './codable';
import { compare, type Interp } from './interp';
/** The continuous value of a scroll transition phase, set by the renderer. */
export const phaseValues = new WeakMap<object, number>();
const phaseValue = (v: object) => phaseValues.get(v) ?? 0;
const nameOf = (v: any): string => (v instanceof Implicit ? v.name : '');
import { makePlayer, NOT_MEDIA, playerMethod, readBundle } from './media';
import { StreamVal } from './stream';
import {
  Binding, Closure, copy, DateVal, Dbl, Dict, EnumVal, eq, hash, Implicit, InOut, isNum, KeyPath, native, Node, num, Obj, PathVal, Range, SetVal, StateInit, Struct,
  SwiftError, Thrown, Tuple, TypeVal, UrlVal, UuidVal, type CallArg, type Ref,
} from './values';

export const MISSING = Symbol('missing');

const dbl = (v: number) => new Dbl(v);
const arg = (args: CallArg[], label: string) => args.find((a) => a.label === label)?.v;
const first = (args: CallArg[]) => args[0]?.v;

export function typeNames(v: any): string[] {
  if (v === null) return ['nil'];
  if (v === undefined) return ['Void'];
  if (typeof v === 'number') return ['Int', 'BinaryInteger', 'Numeric', 'Comparable', 'Hashable'];
  if (v instanceof Dbl) return ['Double', 'CGFloat', 'Float', 'BinaryFloatingPoint', 'FloatingPoint', 'Numeric', 'Comparable', 'Hashable'];
  if (typeof v === 'string') return ['String', 'Character', 'StringProtocol', 'Comparable', 'Hashable', 'Collection', 'Sequence'];
  if (typeof v === 'boolean') return ['Bool', 'Hashable'];
  if (Array.isArray(v)) return ['Array', 'Collection', 'Sequence', 'RandomAccessCollection'];
  if (v instanceof Struct || v instanceof Obj || v instanceof EnumVal) return [v.t];
  if (v instanceof Dict) return ['Dictionary', 'Collection', 'Sequence'];
  if (v instanceof SetVal) return ['Set', 'Collection', 'Sequence'];
  if (v instanceof Node) return [v.kind.startsWith('.') ? 'ModifiedContent' : v.kind, 'View', ...(SHAPES.has(v.kind) ? ['Shape'] : [])];
  if (v instanceof Implicit) return [v.type ?? `.${v.name}`, ...(v.type === 'Color' ? ['View', 'ShapeStyle'] : [])];
  if (v instanceof DateVal) return ['Date', 'Comparable', 'Hashable'];
  if (v instanceof UuidVal) return ['UUID', 'Hashable'];
  if (v instanceof UrlVal) return ['URL', 'Hashable'];
  if (v instanceof Range) return [v.closed ? 'ClosedRange' : 'Range', 'Sequence', 'Collection'];
  if (v instanceof Tuple) return ['Tuple'];
  if (v instanceof Closure) return ['Function'];
  if (v instanceof Binding) return ['Binding'];
  if (v instanceof TypeVal) return [`${v.name}.Type`];
  if (v instanceof PathVal) return ['Path', 'Shape', 'View'];
  return ['Value'];
}
const SHAPES = new Set(['Rectangle', 'Circle', 'Ellipse', 'Capsule', 'RoundedRectangle', 'UnevenRoundedRectangle']);

export function formatDouble(v: number): string {
  if (Number.isNaN(v)) return 'nan';
  if (!Number.isFinite(v)) return v > 0 ? 'inf' : '-inf';
  return Number.isInteger(v) && Math.abs(v) < 1e16 ? v.toFixed(1) : String(v);
}

export function describe(interp: Interp, v: any, nested = false): string {
  if (v === null) return 'nil';
  if (v === undefined) return '()';
  if (typeof v === 'string') return nested ? JSON.stringify(v) : v;
  if (typeof v === 'number' || typeof v === 'boolean') return String(v);
  if (v instanceof Dbl) return v.dec ? String(v.v) : formatDouble(v.v);
  const sub = (x: any) => describe(interp, x, true);
  if (Array.isArray(v)) return `[${v.map(sub).join(', ')}]`;
  if (v instanceof SetVal) return `[${[...v.m.values()].map(sub).join(', ')}]`;
  if (v instanceof Dict) return v.m.size ? `[${[...v.m.values()].map(([k, x]) => `${sub(k)}: ${sub(x)}`).join(', ')}]` : '[:]';
  if (v instanceof Struct || v instanceof Obj || v instanceof EnumVal) {
    const custom = interp.info(v.t)?.computed.get('description');
    if (custom) return describe(interp, interp.getMember(v, 'description'));
    if (v instanceof Struct) return `${v.t}(${Object.keys(v.f).map((k) => `${k}: ${sub(interp.getMember(v, k))}`).join(', ')})`;
    if (v instanceof Obj) return v.t;
    return v.name + (v.args.length ? `(${v.args.map((a) => (a.label ? `${a.label}: ` : '') + sub(a.v)).join(', ')})` : '');
  }
  if (v instanceof Tuple) return `(${v.items.map((x, i) => (v.labels[i] ? `${v.labels[i]}: ` : '') + sub(x)).join(', ')})`;
  if (v instanceof UuidVal || v instanceof UrlVal) return v.s;
  if (v instanceof DateVal) return new Date(v.ms).toISOString().replace('T', ' ').replace(/\..*/, ' +0000');
  if (v instanceof Range) return `${describe(interp, v.lo)}${v.closed ? '...' : '..<'}${describe(interp, v.hi)}`;
  if (v instanceof Implicit) return v.type === 'DecodingError' ? decodingDetail(v) : v.name;
  if (v instanceof TypeVal) return v.name;
  if (v instanceof Closure) return '(Function)';
  if (v instanceof Node) return v.kind;
  return String(v);
}

export function iterate(interp: Interp, v: any): any[] {
  if (Array.isArray(v)) return v;
  if (typeof v === 'string') return [...v];
  if (v instanceof SetVal) return [...v.m.values()];
  if (v instanceof Dict) return [...v.m.values()].map(([k, x]) => new Tuple([k, x], ['key', 'value']));
  if (v instanceof Range) {
    if (v.hi === null) throw new SwiftError('Iterating an unbounded range is not supported in previews');
    const out: any[] = [];
    const hi = num(v.hi) + (v.closed ? 1 : 0);
    if (hi - num(v.lo) > 100_000) throw new SwiftError('Stopped: this range is too large for a preview');
    for (let i = num(v.lo); i < hi; i++) out.push(i);
    return out;
  }
  if (v instanceof Binding) {
    const list = iterate(interp, v.get());
    return list.map((_, i) => new Binding(() => v.get()[i] ?? list[i], (x) => { const c = v.get(); c[i] = x; v.set(c); }));
  }
  throw new SwiftError(`${typeNames(v)[0]} is not a sequence`);
}

// MARK: Constructors

export function builtinCtor(interp: Interp, name: string, args: CallArg[]): any {
  const a = first(args);
  switch (name) {
    case 'String':
      if (arg(args, 'format') !== undefined) return format(a, args.slice(1).filter((x) => x.label !== 'locale').map((x) => x.v), interp);
      if (arg(args, 'repeating') !== undefined) return String(a).repeat(num(arg(args, 'count')));
      if (arg(args, 'localized') !== undefined) return a;
      if (args[0]?.label === 'contentsOf') { const b = bundled(a); if (b === null) throw new Thrown(new Implicit('fileReadNoSuchFile', [], null, 'CocoaError')); return dataText(new Struct('Data', { bytes: b })) ?? ''; }
      if (args[0]?.label === 'data' || args[0]?.label === 'decoding') return dataText(a) ?? (Array.isArray(a) ? dataText(makeData(a)) : null);
      if (arg(args, 'radix') !== undefined) return num(a).toString(num(arg(args, 'radix')));
      return args.length ? (Array.isArray(a) ? a.join('') : describe(interp, a)) : '';
    case 'Locale': return new Struct('_Locale', { identifier: String(arg(args, 'identifier') ?? interp.locale) });
    case 'Character': case 'Substring': case 'LocalizedStringKey': case 'LocalizedStringResource': return describe(interp, a);
    case 'Int': case 'Int64': case 'Int32': case 'UInt': case 'UInt8': {
      if (typeof a !== 'string') return Math.trunc(num(a));
      const radix = arg(args, 'radix');
      return radix !== undefined ? nanNil(parseInt(a, num(radix))) : /^[+-]?\d+$/.test(a) ? Number(a) : null;
    }
    case 'Double': case 'CGFloat': case 'Float':
      if (typeof a === 'string') return a.trim() === a && a !== '' && Number.isFinite(Number(a)) ? dbl(Number(a)) : null;
      return dbl(a === undefined ? 0 : num(a));
    case 'Decimal': return typeof a === 'string' || arg(args, 'string') ? (Number.isFinite(Number(a)) ? new Dbl(Number(a), true) : null) : new Dbl(a === undefined ? 0 : num(a), true);
    case 'NSDecimalNumber': case 'NSNumber': return a;
    case 'Data': if (arg(args, 'contentsOf') !== undefined) { const b = bundled(arg(args, 'contentsOf')); if (b === null) throw new Thrown(new Implicit('fileReadNoSuchFile', [], null, 'CocoaError')); return new Struct('Data', { bytes: b }); } return a instanceof Struct ? a : makeData(args.length ? iterate(interp, a).map(num) : []);
    case 'JSONDecoder': case 'JSONEncoder': return makeCoder(name);
    case 'AVPlayer': case 'AVQueuePlayer': { const item = arg(args, 'playerItem') ?? (Array.isArray(arg(args, 'items')) ? arg(args, 'items')[0] : undefined); return makePlayer(a instanceof UrlVal ? a.s : item?.f?.url ?? null); }
    case 'AVPlayerItem': return new Obj('AVPlayerItem', { url: a instanceof UrlVal ? a.s : '' });
    case 'AVPlayerLooper': { const p = arg(args, 'player'); if (p instanceof Obj && p.f.$) p.f.$.loop = true; return new Obj('AVPlayerLooper', {}); }
    case 'CMTime': return dbl(num(arg(args, 'seconds') ?? (args.length === 2 && arg(args, 'timescale') !== undefined ? num(a) / num(arg(args, 'timescale')) : a ?? 0)));
    case 'AsyncStream': case 'AsyncThrowingStream': {
      const s = new StreamVal((f, x) => interp.run(() => interp.call(f, x)));
      interp.call(args.at(-1)!.v, [{ v: s.continuation }]);
      return s;
    }
    case 'Bool': return typeof a === 'string' ? (a === 'true' ? true : a === 'false' ? false : null) : Boolean(a);
    case 'Array':
      if (arg(args, 'repeating') !== undefined) return Array.from({ length: num(arg(args, 'count')) }, () => copy(a));
      return args.length ? [...iterate(interp, a)] : [];
    case 'Set': case 'IndexSet': return new SetVal(args.length ? (isNum(a) ? [a] : iterate(interp, a)) : []);
    case 'Dictionary':
      if (arg(args, 'grouping') !== undefined) {
        const d = new Dict();
        const by = arg(args, 'by') ?? args[1].v;
        for (const x of iterate(interp, a)) { const k = apply(interp, by, x); d.set(k, [...(d.get(k) ?? []), x]); }
        return d;
      }
      return new Dict(args.length ? iterate(interp, a).map((t: Tuple) => [t.items[0], t.items[1]] as [any, any]) : []);
    case 'UUID': return args.length ? new UuidVal(String(a)) : new UuidVal(uuid());
    case 'URL': return a ? new UrlVal(String(a)) : null;
    case 'Date': {
      const since = arg(args, 'timeIntervalSince1970');
      const now = arg(args, 'timeIntervalSinceNow');
      return new DateVal(since !== undefined ? num(since) * 1000 : Date.now() + (now !== undefined ? num(now) * 1000 : 0));
    }
    case 'CGSize': return new Struct('CGSize', { width: dbl(num(arg(args, 'width') ?? 0)), height: dbl(num(arg(args, 'height') ?? 0)) });
    case 'CGPoint': return new Struct('CGPoint', { x: dbl(num(arg(args, 'x') ?? 0)), y: dbl(num(arg(args, 'y') ?? 0)) });
    case 'CGRect': return makeRect(num(arg(args, 'x') ?? 0), num(arg(args, 'y') ?? 0), num(arg(args, 'width') ?? 0), num(arg(args, 'height') ?? 0));
    case 'Binding': return new Binding(() => interp.call(arg(args, 'get') ?? a, []), (v) => interp.call(arg(args, 'set') ?? args[1].v, [{ v }]));
    case 'State': case 'StateObject': case 'ObservedObject': case 'Published': case 'Bindable': return new StateInit(a instanceof Closure ? interp.call(a, []) : a);
    case 'NavigationPath': return [];
    case 'Path': {
      const kind = { roundedRect: 'RoundedRectangle', ellipseIn: 'Ellipse' }[args[0]?.label ?? ''] ?? 'Rectangle';
      if (a instanceof Struct) return shapeIn(kind, a, args) ?? new PathVal();
      const p = new PathVal();
      if (a instanceof Closure) interp.call(a, [{ v: new InOut({ get: () => p, set: () => {} }) }]);
      return p;
    }
    case 'Optional': return a;
    case 'AnyView': return interp.toNode(a);
    case 'Angle': return new Implicit(args[0]?.label ?? 'zero', args.map((x) => ({ v: x.v })), null, 'Angle');
    case 'Task': {
      const fn = [...args].reverse().find((x) => x.v instanceof Closure)?.v as Closure;
      const run = async () => { interp.resetBudget(); try { await interp.callAsync(fn, []); } catch (e) { interp.report(e); } };
      setTimeout(run, 0);
      return new Struct('_Task', {});
    }
    case 'DateFormatter': case 'NumberFormatter': return new Obj(name, {});
  }
  return MISSING;
}
/** Bytes of a file in the app's bundle, given its URL or path. */
const bundled = (u: any): string | null => { const s = u instanceof UrlVal ? u.s : typeof u === 'string' ? u : ''; return s.startsWith('/bundle/') ? readBundle(s) : null; };
const nanNil = (n: number) => (Number.isNaN(n) ? null : n);
const uuid = () => (globalThis.crypto?.randomUUID?.() ?? 'xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx'.replace(/x/g, () => Math.floor(Math.random() * 16).toString(16))).toUpperCase();
export function makeRect(x: number, y: number, width: number, height: number) {
  const f = { x, y, width, height, minX: x, minY: y, maxX: x + width, maxY: y + height, midX: x + width / 2, midY: y + height / 2 };
  return new Struct('CGRect', {
    ...Object.fromEntries(Object.entries(f).map(([k, v]) => [k, dbl(v)])),
    size: new Struct('CGSize', { width: dbl(width), height: dbl(height) }),
    origin: new Struct('CGPoint', { x: dbl(x), y: dbl(y) }),
  });
}

function format(pattern: string, values: any[], interp: Interp): string {
  let i = 0;
  return String(pattern).replace(/%(-|0|\+)?(\d+)?(?:\.(\d+))?(?:l{0,2})([dfs@xXg%])/g, (_, flag, width, precision, type) => {
    if (type === '%') return '%';
    const v = values[i++];
    let s: string;
    if (type === 'f') s = num(v).toFixed(precision === undefined ? 6 : Number(precision));
    else if (type === 'd') s = String(Math.trunc(num(v)));
    else if (type === 'x' || type === 'X') s = type === 'x' ? num(v).toString(16) : num(v).toString(16).toUpperCase();
    else s = describe(interp, v);
    if (flag === '+' && num(v) >= 0) s = '+' + s;
    return !width ? s : flag === '-' ? s.padEnd(Number(width)) : s.padStart(Number(width), flag === '0' ? '0' : ' ');
  });
}

// MARK: Static members

export function builtinStatic(interp: Interp, type: string, name: string, args: CallArg[] | null): any {
  const a = args ?? [];
  switch (type) {
    case 'Int': case 'Double': case 'CGFloat': case 'Float': case 'Bool': {
      if (name === 'random') {
        if (type === 'Bool') return Math.random() < 0.5;
        const r = first(a) as Range;
        const lo = num(r.lo);
        const hi = num(r.hi);
        return type === 'Int' ? lo + Math.floor(Math.random() * (hi - lo + (r.closed ? 1 : 0))) : dbl(lo + Math.random() * (hi - lo));
      }
      const n = num(new Implicit(name));
      return Number.isNaN(n) ? MISSING : type === 'Int' ? n : dbl(n);
    }
    case 'CMTime': return name === 'zero' ? dbl(0) : name === 'indefinite' ? dbl(Infinity) : MISSING;
    case 'Date': return name === 'now' ? new DateVal(Date.now()) : MISSING;
    case 'Binding': return name === 'constant' ? new Binding(() => first(a), () => {}) : MISSING;
    case 'CGSize': case 'CGPoint': case 'CGRect': return name === 'zero' ? builtinCtor(interp, type, []) : MISSING;
    case 'Task':
      if (name === 'sleep') {
        const v = first(a);
        const ms = arg(a, 'nanoseconds') !== undefined ? num(v) / 1e6 : v instanceof Implicit ? duration(v) : num(v) * 1000;
        return new Promise((r) => setTimeout(r, ms));
      }
      return name === 'isCancelled' ? false : MISSING;
    case 'Timer':
      if (name === 'scheduledTimer') {
        const every = num(arg(a, 'withTimeInterval') ?? 1) * 1000;
        const t = new Obj('Timer', {});
        const id = setInterval(() => {
          interp.run(() => interp.call(a[a.length - 1].v, [{ v: t }]));
          if (!arg(a, 'repeats')) clearInterval(id);
        }, Math.max(16, every));
        timers.add(id);
        t.f.$id = { id };
        return t;
      }
      return MISSING;
    case 'DispatchQueue': return name === 'main' || name === 'global' ? new Struct('_Queue', {}) : MISSING;
    case 'DispatchTime': return dbl(0);
    case 'Locale': return new Struct('_Locale', { identifier: interp.locale });
    case 'Calendar': case 'UserDefaults': case 'FileManager': case 'Bundle': return name === 'main' || name === 'standard' || name === 'current' || name === 'default' ? new Struct(`_${type}`, {}) : MISSING;
    case 'ContentUnavailableView': {
      if (name !== 'search') return MISSING;
      const text = String(arg(a, 'text') ?? '');
      return new Node('ContentUnavailableView', [{ v: text ? `No Results for “${text}”` : 'No Results' }, { label: 'systemImage', v: 'magnifyingglass' }, { label: 'description', v: new Node('Text', [{ v: 'Check the spelling or try a new search.' }]) }]);
    }
    case 'AsyncStream': case 'AsyncThrowingStream': {
      if (name !== 'makeStream') return MISSING;
      const s = new StreamVal((f, x) => interp.run(() => interp.call(f, x)));
      return new Tuple([s, s.continuation], ['stream', 'continuation']);
    }
    case 'MainActor': return name === 'run' ? interp.call(a[a.length - 1].v, []) : MISSING;
  }
  return MISSING;
}
/** Live timers, cleared when the preview restarts. */
export const timers = new Set<ReturnType<typeof setInterval>>();
const duration = (v: Implicit) => num(first(v.args ?? [])) * ({ seconds: 1000, milliseconds: 1, microseconds: 0.001, nanoseconds: 1e-6 }[v.name] ?? 1000);

// MARK: Global functions

const MATH1: Record<string, (x: number) => number> = { sqrt: Math.sqrt, sin: Math.sin, cos: Math.cos, tan: Math.tan, floor: Math.floor, ceil: Math.ceil, round: Math.round, exp: Math.exp, log: Math.log, log2: Math.log2, log10: Math.log10, trunc: Math.trunc, asin: Math.asin, acos: Math.acos, atan: Math.atan };
const MATH2: Record<string, (x: number, y: number) => number> = { pow: Math.pow, atan2: Math.atan2, fmod: (x, y) => x % y, hypot: Math.hypot };
const FUNCTIONS = new Set(['print', 'debugPrint', 'min', 'max', 'abs', 'zip', 'withAnimation', 'withTransaction', 'fatalError', 'precondition', 'assert', 'stride', 'swap', 'type', 'String.format', 'NSLog', 'dump', '_storeKit']);
const OPERATORS = new Set(['+', '-', '*', '/', '<', '>', '==', '%', '<=', '>=']);

/** Calls a global function, or returns it as a value when `args` is null. */
export function builtinFunction(interp: Interp, name: string, args: CallArg[] | null): any {
  if (OPERATORS.has(name)) return native((a, b) => interp.arith(name, a, b, { s: 0, z: 0 }, interp.globals));
  if (!(name in MATH1) && !(name in MATH2) && !FUNCTIONS.has(name)) return MISSING;
  if (!args) return native((...v) => builtinFunction(interp, name, v.map((x) => ({ v: x }))));
  const a = first(args);
  if (name in MATH1) return dbl(MATH1[name](num(a)));
  if (name in MATH2) return dbl(MATH2[name](num(a), num(args[1].v)));
  const values = args.filter((x) => !x.label).map((x) => x.v);
  switch (name) {
    case '_storeKit': interp.shop.locale = interp.locale; return interp.shop.call(values[0], values[1], values[2]);
    case 'print': case 'debugPrint': case 'NSLog': case 'dump':
      interp.host.print(values.map((v) => describe(interp, v, name === 'debugPrint')).join(arg(args, 'separator') ?? ' ') + (arg(args, 'terminator') ?? '\n'));
      return undefined;
    case 'min': return values.reduce((x, y) => (compare(interp, y, x) < 0 ? y : x));
    case 'max': return values.reduce((x, y) => (compare(interp, y, x) > 0 ? y : x));
    case 'abs': return a instanceof Dbl ? dbl(Math.abs(a.v)) : Math.abs(num(a));
    case 'zip': { const r = iterate(interp, args[1].v); return iterate(interp, a).slice(0, r.length).map((x, i) => new Tuple([x, r[i]])); }
    case 'withAnimation': case 'withTransaction': {
      const fn = args.find((x) => x.v instanceof Closure)!.v;
      const was = animation.current;
      animation.current = args[0].v instanceof Closure ? new Implicit('default') : args[0].v;
      try { return interp.call(fn, []); } finally { if (was) animation.current = was; }
    }
    case 'fatalError': throw new SwiftError(`Fatal error: ${a ?? ''}`);
    case 'precondition': case 'assert': if (!a) throw new SwiftError(`${name} failed: ${args[1]?.v ?? ''}`); return undefined;
    case 'stride': {
      const step = num(arg(args, 'by'));
      const through = arg(args, 'through');
      const to = num(through ?? arg(args, 'to'));
      const float = args.some((x) => x.v instanceof Dbl);
      const out: any[] = [];
      for (let x = num(a), n = 0; step !== 0 && n < 100_000 && (step > 0 ? x < to : x > to) || (through !== undefined && x === to && n < 100_000); x = num(a) + step * ++n) out.push(float ? dbl(x) : x);
      return out;
    }
    case 'swap': { const [x, y] = [a.ref as Ref, args[1].v.ref as Ref]; const t = x.get(); x.set(y.get()); y.set(t); return undefined; }
    case 'type': return new TypeVal(typeNames(a)[0]);
    case 'String.format': return format(a, args.slice(1).map((x) => x.v), interp);
  }
  return MISSING;
}
/** Animation requested by the latest `withAnimation`, read by the renderer. */
export const animation: { current: any } = { current: null };

// MARK: Members

export function builtinMember(interp: Interp, v: any, name: string): any {
  if (typeof v === 'string') {
    switch (name) {
      case 'count': return [...v].length;
      case 'isEmpty': return v === '';
      case 'capitalized': return v.replace(/\S+/g, (w) => w[0].toUpperCase() + w.slice(1).toLowerCase());
      case 'first': return [...v][0] ?? null;
      case 'last': return [...v].at(-1) ?? null;
      case 'isNumber': return /^\p{N}+$/u.test(v);
      case 'isLetter': return /^\p{L}$/u.test(v);
      case 'isWhitespace': return /^\s$/.test(v);
      case 'isUppercase': return v !== v.toLowerCase();
      case 'isLowercase': return v !== v.toUpperCase();
      case 'description': return v;
      case 'utf8': return [...new TextEncoder().encode(v)];
      case 'indices': return new Range(0, [...v].length, false);
      case 'startIndex': return 0;
      case 'endIndex': return [...v].length;
    }
  }
  if (isNum(v)) {
    const n = num(v);
    switch (name) {
      case 'description': return describe(interp, v);
      case 'magnitude': return v instanceof Dbl ? dbl(Math.abs(n)) : Math.abs(n);
      case 'isNaN': return Number.isNaN(n);
      case 'doubleValue': return dbl(n);
      case 'decimalValue': return new Dbl(n, true);
      case 'intValue': return Math.trunc(n);
      case 'stringValue': return String(n);
      case 'isInfinite': return !Number.isFinite(n) && !Number.isNaN(n);
    }
  }
  if (typeof v === 'boolean' && name === 'description') return String(v);
  if (v instanceof Range) {
    if (name === 'lowerBound') return v.lo;
    if (name === 'upperBound') return v.hi;
  }
  if (Array.isArray(v) || v instanceof SetVal || v instanceof Dict || v instanceof Range) {
    if (v instanceof Dict) {
      if (name === 'keys') return [...v.m.values()].map(([k]) => k);
      if (name === 'values') return [...v.m.values()].map(([, x]) => x);
    }
    const size = Array.isArray(v) ? v.length : v instanceof Range ? num(v.hi) - num(v.lo) + (v.closed ? 1 : 0) : v.m.size;
    switch (name) {
      case 'count': return size;
      case 'isEmpty': return size === 0;
      case 'first': return size ? iterate(interp, v)[0] : null;
      case 'last': return size ? iterate(interp, v).at(-1) : null;
      case 'indices': return new Range(0, size, false);
      case 'startIndex': return 0;
      case 'endIndex': return size;
      case 'lazy': return v;
    }
  }
  if (v instanceof Tuple) {
    const i = /^\d+$/.test(name) ? Number(name) : v.labels.indexOf(name);
    if (i >= 0 && i < v.items.length) return v.items[i];
  }
  if (v instanceof UuidVal && name === 'uuidString') return v.s;
  if (v instanceof UrlVal) {
    if (name === 'absoluteString') return v.s;
    if (name === 'host') return /^\w+:\/\/([^/:]+)/.exec(v.s)?.[1] ?? null;
    if (name === 'lastPathComponent') return v.s.split('/').at(-1);
  }
  if (v instanceof DateVal) {
    if (name === 'timeIntervalSince1970') return dbl(v.ms / 1000);
    if (name === 'timeIntervalSinceNow') return dbl((v.ms - Date.now()) / 1000);
  }
  if (v instanceof Struct && v.t === 'Data') {
    if (name === 'count') return v.f.bytes.length;
    if (name === 'isEmpty') return !v.f.bytes;
  }
  if (name === 'localizedDescription') {
    // LocalizedError supplies the text; decoding errors use Foundation's.
    if ((v instanceof EnumVal || v instanceof Struct) && interp.info(v.t)?.computed.has('errorDescription')) { const text = interp.getMember(v, 'errorDescription'); if (text !== null) return text; }
    if (v instanceof Implicit && v.type === 'DecodingError') return `The data couldn’t be read because it ${v.name === 'keyNotFound' || v.name === 'valueNotFound' ? 'is missing' : 'isn’t in the correct format'}.`;
  }
  if (v instanceof EnumVal) {
    if (name === 'hashValue') return hash(v).length;
    if (name === 'localizedDescription') return describe(interp, v);
  }
  if (v instanceof Implicit && v.type === 'Angle') {
    const n = num(first(v.args ?? []) ?? 0);
    if (name === 'degrees') return dbl(v.name === 'radians' ? (n * 180) / Math.PI : n);
    if (name === 'radians') return dbl(v.name === 'radians' ? n : (n * Math.PI) / 180);
  }
  if (v instanceof Implicit && v.type === 'ScrollTransitionPhase') {
    if (name === 'isIdentity') return v.name === 'identity';
    if (name === 'value') return dbl(phaseValue(v));
  }
  if (v instanceof Implicit && name === 'description') return v.type === 'Angle' ? `${num(first(v.args ?? []) ?? 0)}°` : v.name;
  if (name === 'objectWillChange' && v instanceof Obj) return new Struct('_Publisher', {});
  if (name === 'self') return v;
  if (name === 'hashValue') return hash(v).length;
  if (name === 'localizedDescription') return describe(interp, v);
  return MISSING;
}

// MARK: Methods

/** Applies a closure, key path or function value to arguments. */
function apply(interp: Interp, fn: any, ...args: any[]): any {
  if (fn instanceof KeyPath) return fn.path.filter((p) => p !== 'self').reduce((v, p) => interp.getMember(v, p), args[0]);
  return interp.call(fn, args.map((v) => ({ v })));
}

export function builtinMethod(interp: Interp, v: any, name: string, args: CallArg[], ref?: Ref): any {
  const a = first(args);
  const fn = [...args].reverse().find((x) => x.v instanceof Closure || x.v instanceof KeyPath)?.v;
  if (typeof v === 'boolean' && name === 'toggle') { ref?.set(!v); return undefined; }
  if (name === 'formatted') return formatted(interp, v, a);
  if (typeof v === 'string') {
    const r = stringMethod(v, name, args, a, ref);
    if (r !== MISSING) return r;
  }
  if (isNum(v)) {
    switch (name) {
      case 'rounded': {
        const rule = a instanceof Implicit ? a.name : '';
        return dbl(rule === 'up' ? Math.ceil(num(v)) : rule === 'down' ? Math.floor(num(v)) : rule === 'towardZero' ? Math.trunc(num(v)) : Math.sign(num(v)) * Math.round(Math.abs(num(v))));
      }
      case 'round': ref?.set(dbl(Math.round(num(v)))); return undefined;
      case 'negate': ref?.set(v instanceof Dbl ? dbl(-v.v) : -v); return undefined;
      case 'isMultiple': return num(v) % num(a) === 0;
      case 'squareRoot': return dbl(Math.sqrt(num(v)));
      case 'truncatingRemainder': return dbl(num(v) % num(a));
      case 'advanced': return v instanceof Dbl ? dbl(v.v + num(a)) : v + num(a);
    }
  }
  if (Array.isArray(v) || v instanceof SetVal || v instanceof Dict || v instanceof Range || typeof v === 'string') {
    const r = collectionMethod(interp, v, name, args, a, fn, ref);
    if (r !== MISSING) return r;
  }
  // Collections were handled above, so this is Optional.map on a value that is present.
  if ((name === 'map' || name === 'flatMap') && fn && args.length === 1 && !(v instanceof Binding) && !(v instanceof Node)) return apply(interp, fn, v);
  if (v instanceof DateVal) {
    if (name === 'addingTimeInterval' || name === 'operator+') return new DateVal(v.ms + num(a) * 1000);
    if (name === 'operator-') return a instanceof DateVal ? dbl((v.ms - a.ms) / 1000) : new DateVal(v.ms - num(a) * 1000);
    if (name === 'timeIntervalSince') return dbl((v.ms - a.ms) / 1000);
  }
  if (v instanceof PathVal && pathMethod(v, name, args)) return undefined;
  if (v instanceof Struct) {
    if (v.t === '_Queue' && (name === 'async' || name === 'asyncAfter')) {
      const delay = arg(args, 'deadline');
      setTimeout(() => interp.run(() => interp.call(fn, [])), name === 'asyncAfter' ? queueDelay(delay) : 0);
      return undefined;
    }
    if (v.t === '_Task' || v.t === '_Publisher') { if (name === 'send') interp.host.changed(); return undefined; }
    if (v.t === '_UserDefaults') {
      const key = arg(args, 'forKey');
      if (name === 'set') { if (a === null) interp.defaults.delete(key); else interp.defaults.set(key, copy(a)); return undefined; }
      if (name === 'removeObject') { interp.defaults.delete(key); return undefined; }
      const found = copy(interp.defaults.get(key) ?? null);
      return found ?? (name === 'bool' ? false : name === 'integer' ? 0 : name === 'double' || name === 'float' ? dbl(0) : null);
    }
    if (v.t === '_Bundle') {
      const resource = String(arg(args, 'forResource') ?? a ?? '');
      const ext = arg(args, 'withExtension') ?? arg(args, 'ofType');
      const file = ext ? `${resource}.${String(ext).replace(/^\./, '')}` : resource;
      const url = interp.bundle[file];
      if (name === 'url') return url ? new UrlVal(url) : null;
      if (name === 'path') return url ?? null;
      if (name === 'object') return null;
    }
    if (v.t === '_Effect') return new Struct('_Effect', { ops: [...v.f.ops, [name, args]] });
    if (v.t === 'GeometryProxy' && name === 'frame') {
      const space = arg(args, 'in') ?? a;
      const frames = v.f.$frames;
      const size = v.f.size?.f;
      return frames?.[nameOf(space)] ?? frames?.global ?? makeRect(0, 0, num(size?.width ?? 0), num(size?.height ?? 0));
    }
    if (v.t === 'GraphicsContext') { const r = graphicsMethod((f, x) => interp.call(f, x), v, name, args); if (r !== NOT_DRAWN) return r; }
  }
  if (isCodableObject(v)) { const r = codableMethod(interp, v, name, args); if (r !== NOT_CODABLE) return r; }
  if (v instanceof Obj && v.t === 'AVPlayer') { const r = playerMethod(v, name, args, (x) => num(x), () => interp.host.changed()); if (r !== NOT_MEDIA) return r; }
  if (v instanceof Obj && v.t === '_Continuation') {
    const s = v.f.$.stream as StreamVal;
    if (name === 'yield') { s.push(a); return undefined; }
    if (name === 'finish') { s.finish('finished', arg(args, 'throwing') ? new Thrown(a) : undefined); return undefined; }
  }
  if (v instanceof Node && name === 'path' && args[0]?.label === 'in') { const p = shapeIn(v.kind, a, v.args); if (p) return p; }
  if (v instanceof Obj && v.t === 'Timer' && name === 'invalidate') { clearInterval(v.f.$id?.id); return undefined; }
  if (v instanceof Binding && name === 'animation') return v;
  if (v instanceof Implicit) {
    if (v.name === 'now' && name === 'operator+') return new Implicit('now', [{ v: a }]);
    // `Color.red.frame(…)` uses a colour as a view; `Color.red.opacity(…)` stays a colour.
    if (v.type === 'Color' && !['opacity', 'mix', 'gradient'].includes(name)) return new Node('.' + name, args, interp.toNode(v));
  }
  if (name === 'hash') return undefined;
  return MISSING;
}
const queueDelay = (d: any) => (d instanceof Implicit ? num(first(d.args ?? []) ?? 0) * 1000 : num(d) * 1000) || 0;

function formatted(interp: Interp, v: any, style: any): string {
  let names: Implicit[] = [];
  for (let s = style; s instanceof Implicit; s = s.base) names = [s, ...names];
  const find = (n: string) => names.find((s) => s.name === n);
  if (v instanceof DateVal) {
    const pick = (l: string) => (style instanceof Implicit ? names.flatMap((s) => s.args ?? []).find((x) => x.label === l)?.v?.name : undefined);
    const date = pick('date');
    const time = pick('time');
    const opts: Intl.DateTimeFormatOptions = {};
    if (date !== 'omitted') opts.dateStyle = ({ numeric: 'short', abbreviated: 'medium', long: 'long', complete: 'full' } as any)[date] ?? 'short';
    if (time !== 'omitted') opts.timeStyle = 'short';
    return new Intl.DateTimeFormat(interp.locale, opts).format(v.ms);
  }
  if (isNum(v)) {
    const opts: Intl.NumberFormatOptions = {};
    const precision = find('precision')?.args?.[0]?.v;
    if (precision instanceof Implicit) {
      const p = first(precision.args ?? []);
      opts.minimumFractionDigits = p instanceof Range ? num(p.lo ?? 0) : num(p);
      opts.maximumFractionDigits = p instanceof Range ? num(p.hi) : num(p);
    }
    if (find('percent')) return new Intl.NumberFormat(interp.locale, { style: 'percent', maximumFractionDigits: 2, ...opts }).format(v instanceof Dbl ? v.v : v / 100);
    if (find('grouping')?.args?.[0]?.v?.name === 'never') opts.useGrouping = false;
    const currency = find('currency');
    if (currency) return new Intl.NumberFormat(interp.locale, { style: 'currency', currency: String(first(currency.args!)), ...opts }).format(num(v));
    return new Intl.NumberFormat(interp.locale, { maximumFractionDigits: 6, ...opts }).format(num(v));
  }
  if (Array.isArray(v)) return new Intl.ListFormat(interp.locale).format(v.map((x) => describe(interp, x)));
  return describe(interp, v);
}

function stringMethod(v: string, name: string, args: CallArg[], a: any, ref?: Ref): any {
  switch (name) {
    case 'uppercased': return v.toUpperCase();
    case 'lowercased': return v.toLowerCase();
    case 'hasPrefix': return v.startsWith(a);
    case 'hasSuffix': return v.endsWith(a);
    case 'contains': return typeof a === 'string' ? v.includes(a) : MISSING;
    case 'localizedCaseInsensitiveContains': case 'localizedStandardContains': return v.toLowerCase().includes(String(a).toLowerCase());
    case 'trimmingCharacters': return v.trim();
    case 'data': return textData(v);
    case 'compare': case 'localizedCompare': case 'localizedStandardCompare': case 'caseInsensitiveCompare': case 'localizedCaseInsensitiveCompare': {
      const c = name === 'compare' ? (v < a ? -1 : v > a ? 1 : 0) : v.localeCompare(a, undefined, { numeric: name === 'localizedStandardCompare', sensitivity: /[Ii]nsensitive/.test(name) ? 'accent' : 'variant' });
      return new Implicit(c < 0 ? 'orderedAscending' : c > 0 ? 'orderedDescending' : 'orderedSame');
    }
    case 'replacingOccurrences': return v.split(a).join(arg(args, 'with'));
    case 'replacing': return v.split(a).join(args[1].v);
    case 'components': return v.split(a);
    case 'split': return typeof (arg(args, 'separator') ?? a) === 'string' ? v.split(arg(args, 'separator') ?? a).filter(Boolean) : MISSING;
    case 'padding': return v.padEnd(num(arg(args, 'toLength')), arg(args, 'withPad')).slice(0, num(arg(args, 'toLength')));
    case 'append': ref?.set(v + a); return undefined;
    case 'removeAll': if (!args.length) { ref?.set(''); return undefined; } return MISSING;
    case 'removeLast': ref?.set([...v].slice(0, -(a === undefined ? 1 : num(a))).join('')); return [...v].at(-1) ?? null;
    case 'removeFirst': ref?.set([...v].slice(a === undefined ? 1 : num(a)).join('')); return [...v][0] ?? null;
    case 'prefix': return typeof a === 'number' ? [...v].slice(0, a).join('') : MISSING;
    case 'suffix': return typeof a === 'number' ? [...v].slice(-a).join('') : MISSING;
    case 'dropFirst': return [...v].slice(a === undefined ? 1 : num(a)).join('');
    case 'dropLast': return [...v].slice(0, -(a === undefined ? 1 : num(a))).join('');
    case 'index': return args.some((x) => x.label === 'offsetBy') ? num(a) + num(arg(args, 'offsetBy')) : MISSING;
  }
  return MISSING;
}

function collectionMethod(interp: Interp, v: any, name: string, args: CallArg[], a: any, fn: any, ref?: Ref): any {
  const list = () => iterate(interp, v);
  const call = (...x: any[]) => apply(interp, fn, ...x);
  const n = () => (a === undefined ? 1 : num(a));
  const tupled = (x: any) => (v instanceof Dict && fn instanceof Closure && (fn.params ? fn.params.length === 2 : usesSecond(fn.body)) ? call(x.items[0], x.items[1]) : call(x));
  switch (name) {
    case 'map': return list().map(tupled);
    case 'compactMap': return list().map(tupled).filter((x) => x !== null && x !== undefined);
    case 'flatMap': return list().flatMap((x) => iterate(interp, tupled(x)));
    case 'forEach': list().forEach(tupled); return undefined;
    case 'filter': {
      const r = list().filter((x) => tupled(x));
      return v instanceof Dict ? new Dict(r.map((t: Tuple) => [t.items[0], t.items[1]] as [any, any])) : v instanceof SetVal ? new SetVal(r) : typeof v === 'string' ? r.join('') : r;
    }
    case 'reduce':
      if (args[0].label === 'into') {
        let acc = copy(a);
        const slot = new InOut({ get: () => acc, set: (x) => { acc = x; } });
        list().forEach((x) => call(slot, x));
        return acc;
      }
      return list().reduce((acc, x) => call(acc, x), a);
    case 'sorted': return [...list()].sort(sorter(interp, args, fn));
    case 'sort': ref?.set([...list()].sort(sorter(interp, args, fn))); return undefined;
    case 'reversed': { const r = [...list()].reverse(); return r; }
    case 'reverse': ref?.set([...list()].reverse()); return undefined;
    case 'shuffled': return shuffle(list());
    case 'shuffle': ref?.set(shuffle(list())); return undefined;
    case 'randomElement': return list().length ? list()[Math.floor(Math.random() * list().length)] : null;
    case 'contains':
      if (fn) return list().some((x) => tupled(x));
      if (v instanceof SetVal) return v.m.has(hash(a));
      if (v instanceof Range) return num(a) >= num(v.lo ?? -Infinity) && (v.hi === null || (v.closed ? num(a) <= num(v.hi) : num(a) < num(v.hi)));
      return list().some((x) => eq(x, a));
    case 'count': return fn ? list().filter((x) => tupled(x)).length : MISSING;
    case 'allSatisfy': return list().every((x) => tupled(x));
    case 'first': return fn ? (list().find((x) => tupled(x)) ?? null) : MISSING;
    case 'last': return fn ? ([...list()].reverse().find((x) => tupled(x)) ?? null) : MISSING;
    case 'firstIndex': { const i = list().findIndex((x) => (fn ? call(x) : eq(x, a))); return i < 0 ? null : i; }
    case 'lastIndex': { const i = list().findLastIndex((x) => (fn ? call(x) : eq(x, a))); return i < 0 ? null : i; }
    case 'min': case 'max': {
      if (!list().length) return null;
      const less = (x: any, y: any) => (fn ? call(x, y) : compare(interp, x, y) < 0);
      return list().reduce((x, y) => (name === 'min' ? (less(y, x) ? y : x) : less(x, y) ? y : x));
    }
    case 'enumerated': return list().map((x, i) => new Tuple([i, x], ['offset', 'element']));
    case 'joined': return list().every(Array.isArray) && list().length ? list().flat() : list().join(arg(args, 'separator') ?? '');
    case 'prefix': return fn ? takeWhile(list(), call) : list().slice(0, n());
    case 'suffix': return n() ? list().slice(-n()) : [];
    case 'dropFirst': return list().slice(n());
    case 'dropLast': return n() ? list().slice(0, -n()) : list();
    case 'distance': return num(arg(args, 'to')) - num(arg(args, 'from'));
    case 'index': return args[0]?.label === 'after' ? num(a) + 1 : args[0]?.label === 'before' ? num(a) - 1 : MISSING;
    case 'mapValues': return new Dict([...(v as Dict).m.values()].map(([k, x]) => [k, call(x)]));
    case 'split': return splitBy(list(), call);
  }
  const done = (x: any = v) => { ref?.set(x); };
  if (Array.isArray(v)) {
    switch (name) {
      case 'append':
        if (args[0].label === 'contentsOf') v.push(...iterate(interp, a).map(copy));
        else v.push(copy(like(interp, a, v)));
        done();
        return undefined;
      case 'insert': v.splice(num(arg(args, 'at')), 0, ...(args[0].label === 'contentsOf' ? iterate(interp, a) : [copy(like(interp, a, v))])); done(); return undefined;
      case 'remove': {
        if (a instanceof SetVal) { const at = new Set([...a.m.values()].map(num)); done(v.filter((_, i) => !at.has(i))); return undefined; }
        if (!(num(a) >= 0 && num(a) < v.length)) throw new SwiftError('Index out of range');
        const [r] = v.splice(num(a), 1);
        done();
        return r;
      }
      case 'removeAll': done(fn ? v.filter((x) => !call(x)) : []); return undefined;
      case 'removeLast': case 'popLast': case 'removeFirst': {
        if (!v.length) { if (name === 'popLast') return null; throw new SwiftError(`Can't remove items from an empty collection`); }
        const r = name === 'removeFirst' ? v.splice(0, n())[0] : v.splice(v.length - (name === 'popLast' ? 1 : n()))[0];
        done();
        return a === undefined ? r : undefined;
      }
      case 'swapAt': { const [i, j] = [num(a), num(args[1].v)]; [v[i], v[j]] = [v[j], v[i]]; done(); return undefined; }
      case 'move': {
        const from = [...(a as SetVal).m.values()].map(num).sort((x, y) => x - y);
        const to = num(arg(args, 'toOffset'));
        const moved = from.map((i) => v[i]);
        const keep = (lo: number, hi: number) => v.slice(lo, hi).filter((_, i) => !from.includes(i + lo));
        done([...keep(0, to), ...moved, ...keep(to, v.length)]);
        return undefined;
      }
    }
  }
  if (v instanceof SetVal) {
    const other = () => new SetVal(iterate(interp, a));
    switch (name) {
      case 'insert': { const had = v.m.has(hash(a)); v.m.set(hash(a), a); done(); return new Tuple([!had, a], ['inserted', 'memberAfterInsert']); }
      case 'remove': { const r = v.m.get(hash(a)) ?? null; v.m.delete(hash(a)); done(); return r; }
      case 'removeAll': done(new SetVal()); return undefined;
      case 'union': return new SetVal([...v.m.values(), ...other().m.values()]);
      case 'intersection': { const o = other(); return new SetVal([...v.m].filter(([h]) => o.m.has(h)).map(([, x]) => x)); }
      case 'subtracting': { const o = other(); return new SetVal([...v.m].filter(([h]) => !o.m.has(h)).map(([, x]) => x)); }
      case 'isSubset': { const o = other(); return [...v.m.keys()].every((h) => o.m.has(h)); }
    }
  }
  if (v instanceof Dict) {
    if (name === 'removeValue') { const r = v.get(a); v.m.delete(hash(a)); done(); return r; }
    if (name === 'removeAll') { done(new Dict()); return undefined; }
    if (name === 'updateValue') { const r = v.get(arg(args, 'forKey')); v.set(arg(args, 'forKey'), a); done(); return r; }
  }
  return MISSING;
}
/** Closures nested inside have a `$1` of their own. */
const refersToSecond = (n: any): boolean => Boolean(n) && typeof n === 'object' && (n.k === 'id' ? n.name === '$1' : !(n.k === 'closure' && !n.params) && Object.values(n).some(refersToSecond));
const secondCache = new WeakMap<object, boolean>();
/** True when a closure body without named parameters refers to `$1`. */
export function usesSecond(body: object): boolean {
  let r = secondCache.get(body);
  if (r === undefined) secondCache.set(body, (r = refersToSecond(body)));
  return r;
}
const like = (interp: Interp, v: any, list: any[]) => (v instanceof Implicit && list.length ? interp.coerce(v, { n: typeNames(list[0])[0] }) : typeof v === 'number' && list[0] instanceof Dbl ? dbl(v) : v);
function sorter(interp: Interp, args: CallArg[], fn: any) {
  const by = args.find((x) => x.v instanceof Closure)?.v;
  if (by && !(fn instanceof KeyPath)) return (x: any, y: any) => (apply(interp, by, x, y) ? -1 : apply(interp, by, y, x) ? 1 : 0);
  return (x: any, y: any) => compare(interp, x, y);
}
function shuffle(list: any[]) {
  const r = [...list];
  for (let i = r.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [r[i], r[j]] = [r[j], r[i]]; }
  return r;
}
function takeWhile(list: any[], f: (x: any) => boolean) {
  const end = list.findIndex((x) => !f(x));
  return end < 0 ? list : list.slice(0, end);
}
function splitBy(list: any[], f: (x: any) => boolean) {
  const out: any[][] = [[]];
  for (const x of list) if (f(x)) out.push([]); else out.at(-1)!.push(x);
  return out.filter((p) => p.length);
}

function pathMethod(p: PathVal, name: string, args: CallArg[]): boolean {
  const pt = (v: any) => `${num(v.f.x)} ${num(v.f.y)}`;
  const a = first(args);
  switch (name) {
    case 'move': p.d += `M${pt(a)}`; return true;
    case 'addLine': p.d += `L${pt(a)}`; return true;
    case 'addLines': p.d += (a as any[]).map((v, i) => `${i ? 'L' : 'M'}${pt(v)}`).join(''); return true;
    case 'addQuadCurve': p.d += `Q${pt(arg(args, 'control'))} ${pt(a)}`; return true;
    case 'addCurve': p.d += `C${pt(arg(args, 'control1'))} ${pt(arg(args, 'control2'))} ${pt(a)}`; return true;
    case 'addRect': { const f = a.f; p.d += `M${num(f.minX)} ${num(f.minY)}H${num(f.maxX)}V${num(f.maxY)}H${num(f.minX)}Z`; return true; }
    case 'addEllipse': {
      const f = a.f;
      const [rx, ry] = [num(f.width) / 2, num(f.height) / 2];
      p.d += `M${num(f.minX)} ${num(f.midY)}a${rx} ${ry} 0 1 0 ${rx * 2} 0a${rx} ${ry} 0 1 0 ${-rx * 2} 0Z`;
      return true;
    }
    case 'addArc': {
      const c = arg(args, 'center');
      const r = num(arg(args, 'radius'));
      const rad = (v: any) => (v instanceof Implicit ? (num(first(v.args ?? []) ?? 0) * (v.name === 'radians' ? 1 : Math.PI / 180)) : 0);
      const s = rad(arg(args, 'startAngle'));
      const e = rad(arg(args, 'endAngle'));
      const clockwise = Boolean(arg(args, 'clockwise'));
      const at = (t: number) => `${num(c.f.x) + r * Math.cos(t)} ${num(c.f.y) + r * Math.sin(t)}`;
      const turn = 2 * Math.PI;
      let sweep = clockwise ? s - e : e - s;
      const full = Math.abs(sweep) >= turn;
      sweep = full ? turn : ((sweep % turn) + turn) % turn;
      const dir = clockwise ? -1 : 1;
      const mid = s + (dir * sweep) / 2;
      const flag = clockwise ? 0 : 1;
      p.d += `${p.d ? 'L' : 'M'}${at(s)}A${r} ${r} 0 0 ${flag} ${at(mid)}A${r} ${r} 0 0 ${flag} ${at(s + dir * sweep)}`;
      return true;
    }
    case 'addRoundedRect': p.d += shapeIn('RoundedRectangle', a, args)?.d ?? ''; return true;
    case 'addPath': p.d += a instanceof PathVal ? a.d : ''; return true;
    case 'closeSubpath': p.d += 'Z'; return true;
  }
  return false;
}

export { Thrown };
