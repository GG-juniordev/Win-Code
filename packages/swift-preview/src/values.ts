// Runtime values. Int is a JS number, String a JS string, Bool a JS boolean,
// nil is null and Void is undefined. Everything else uses the classes below.
import type { Param, Span, Stmt } from './ast';

/** Double, CGFloat, Float and Decimal. Decimals print without a trailing “.0” and drop rounding noise. */
export class Dbl { constructor(readonly v: number, readonly dec = false) {} }
export class Struct {
  boxes?: Record<string, Box>;
  env?: Env;
  constructor(readonly t: string, readonly f: Record<string, any>) {}
}
let nextId = 1;
export class Obj {
  readonly id = nextId++;
  constructor(readonly t: string, readonly f: Record<string, any>) {}
}
export class EnumVal { constructor(readonly t: string, readonly name: string, readonly args: CallArg[] = []) {} }
/** `.name`, `.name(args)` or a static member of a built-in type, resolved by whoever consumes it. */
export class Implicit {
  constructor(readonly name: string, readonly args: CallArg[] | null = null, readonly base: Implicit | null = null, readonly type?: string) {}
}
export class Tuple { constructor(readonly items: any[], readonly labels: (string | undefined)[] = []) {} }
export class Range { constructor(readonly lo: any, readonly hi: any, readonly closed: boolean) {} }
export class DateVal { constructor(readonly ms: number) {} }
export class UuidVal { constructor(readonly s: string) {} }
export class UrlVal { constructor(readonly s: string) {} }
export class KeyPath { constructor(readonly path: string[], readonly root?: string) {} }
export class TypeVal { constructor(readonly name: string) {} }
export class Binding { constructor(readonly get: () => any, readonly set: (v: any) => void) {} }
export class InOut { constructor(readonly ref: Ref) {} }
export class Lazy { constructor(readonly make: () => any) {} }
export class StateInit { constructor(readonly v: any) {} }
export class Dict {
  readonly m = new Map<string, [any, any]>();
  constructor(items: Iterable<[any, any]> = []) { for (const [k, v] of items) this.set(k, v); }
  get(k: any) { return this.m.get(hash(k))?.[1] ?? null; }
  set(k: any, v: any) { this.m.set(hash(k), [k, v]); }
}
export class SetVal {
  readonly m = new Map<string, any>();
  constructor(items: Iterable<any> = []) { for (const v of items) this.m.set(hash(v), v); }
}
export class PathVal {
  d = '';
  constructor(d = '') { this.d = d; }
}

export interface Ref { get(): any; set(v: any): void }
export interface CallArg { label?: string; v: any }
export interface Env {
  values: Record<string, any>;
  objects: Record<string, Obj>;
}

export class Box {
  initKey = '';
  constructor(public v: any, readonly changed: () => void) {}
  set(v: any) { this.v = v; this.changed(); }
}

export class Cell {
  constructor(public v: any, readonly ref?: Ref) {}
  get() { return this.ref ? this.ref.get() : this.v; }
  set(v: any) { if (this.ref) this.ref.set(v); else this.v = v; }
}

export class Scope {
  readonly vars = new Map<string, Cell>();
  self: Cell | undefined;
  type: string | undefined;
  file: string;
  constructor(readonly parent: Scope | null, file = parent?.file ?? '') {
    this.self = parent?.self;
    this.type = parent?.type;
    this.file = file;
  }
  find(name: string): Cell | undefined {
    for (let s: Scope | null = this; s; s = s.parent) {
      const c = s.vars.get(name);
      if (c) return c;
    }
    return undefined;
  }
  def(name: string, v: any) { this.vars.set(name, v instanceof Cell ? v : new Cell(v)); }
}

export class Closure {
  /** Evaluate the body as a view builder. */
  builder = false;
  native?: (args: CallArg[]) => any;
  constructor(readonly params: Param[] | null, readonly body: Stmt[], readonly scope: Scope, readonly isAsync = false) {}
}
export const native = (f: (...args: any[]) => any) => {
  const c = new Closure(null, [], new Scope(null));
  c.native = (args) => f(...args.map((a) => a.v));
  return c;
};

/** A built-in view, modifier (kind starts with a dot) or other constructed SwiftUI value. */
export class Node {
  key?: string;
  constructor(readonly kind: string, readonly args: CallArg[], readonly child?: Node, readonly span?: Span, readonly file = '') {}
}

export class SwiftError extends Error {
  constructor(message: string, readonly file = '', readonly offset = 0) { super(message); }
}
export class Thrown { constructor(readonly value: any) {} }

/** Copies value types so that assignment has Swift's value semantics. */
export function copy(v: any): any {
  if (Array.isArray(v)) return v.map(copy);
  if (v instanceof Struct) {
    const f: Record<string, any> = {};
    for (const k in v.f) f[k] = copy(v.f[k]);
    const s = new Struct(v.t, f);
    s.boxes = v.boxes;
    s.env = v.env;
    return s;
  }
  if (v instanceof Dict) return new Dict([...v.m.values()].map(([k, x]) => [k, copy(x)]));
  if (v instanceof SetVal) return new SetVal(v.m.values());
  if (v instanceof PathVal) return new PathVal(v.d);
  return v;
}

export const isNum = (v: any): v is number | Dbl => typeof v === 'number' || v instanceof Dbl;
export const num = (v: any): number => (typeof v === 'number' ? v : v instanceof Dbl ? v.v : v instanceof Implicit ? implicitNumber(v) : NaN);
function implicitNumber(v: Implicit): number {
  switch (v.name) {
    case 'infinity': return Infinity;
    case 'pi': return Math.PI;
    case 'zero': return 0;
    case 'max': return Number.MAX_SAFE_INTEGER;
    case 'min': return Number.MIN_SAFE_INTEGER;
    case 'greatestFiniteMagnitude': return Number.MAX_VALUE;
    default: return NaN;
  }
}

export function eq(a: any, b: any): boolean {
  if (a === b) return true;
  if (a === null || b === null || a === undefined || b === undefined) return false;
  if (isNum(a) && (isNum(b) || b instanceof Implicit)) return num(a) === num(b);
  if (a instanceof Implicit && isNum(b)) return num(a) === num(b);
  if (a instanceof EnumVal && b instanceof Implicit) return a.name === b.name && eqArgs(a.args, b.args ?? []);
  if (a instanceof Implicit && b instanceof EnumVal) return eq(b, a);
  if (a.constructor !== b.constructor) return false;
  if (Array.isArray(a)) return a.length === b.length && a.every((x, i) => eq(x, b[i]));
  if (a instanceof Struct) return a.t === b.t && Object.keys(a.f).every((k) => eq(a.f[k], b.f[k]));
  if (a instanceof EnumVal) return a.t === b.t && a.name === b.name && eqArgs(a.args, b.args);
  if (a instanceof Implicit) return a.name === b.name && eqArgs(a.args ?? [], b.args ?? []) && eq(a.base, b.base);
  if (a instanceof Tuple) return a.items.length === b.items.length && a.items.every((x, i) => eq(x, b.items[i]));
  if (a instanceof Range) return a.closed === b.closed && eq(a.lo, b.lo) && eq(a.hi, b.hi);
  if (a instanceof DateVal) return a.ms === b.ms;
  if (a instanceof UuidVal || a instanceof UrlVal) return a.s === b.s;
  if (a instanceof TypeVal) return a.name === b.name;
  if (a instanceof Dict) return a.m.size === b.m.size && [...a.m].every(([h, [, v]]) => b.m.has(h) && eq(v, b.m.get(h)![1]));
  if (a instanceof SetVal) return a.m.size === b.m.size && [...a.m.keys()].every((h) => b.m.has(h));
  if (a instanceof Node) return a.kind === b.kind && eqArgs(a.args, b.args);
  return false;
}
const eqArgs = (a: CallArg[], b: CallArg[]) => a.length === b.length && a.every((x, i) => eq(x.v, b[i].v));

/** Stable string identity used for dictionary keys, sets, ForEach ids and picker tags. */
export function hash(v: any): string {
  if (v === null || v === undefined) return 'nil';
  if (typeof v === 'string') return 's' + v;
  if (isNum(v)) return 'n' + num(v);
  if (typeof v === 'boolean') return 'b' + v;
  if (v instanceof UuidVal || v instanceof UrlVal) return 'u' + v.s;
  if (v instanceof DateVal) return 'd' + v.ms;
  if (v instanceof EnumVal || v instanceof Implicit) return 'e' + v.name + (v.args?.length ? `(${v.args.map((a) => hash(a.v)).join()})` : '');
  if (v instanceof Struct) return `t${v.t}{${Object.keys(v.f).map((k) => hash(v.f[k])).join()}}`;
  if (v instanceof Obj) return 'o' + v.id;
  if (Array.isArray(v)) return `[${v.map(hash).join()}]`;
  if (v instanceof Tuple) return `(${v.items.map(hash).join()})`;
  if (v instanceof SetVal) return `S${[...v.m.keys()].sort().join()}`;
  if (v instanceof Dict) return `D${[...v.m].map(([h, [, x]]) => h + hash(x)).sort().join()}`;
  return '?';
}

// MARK: State serialisation, used to mirror state between the canvas and a phone.

export function encode(v: any, depth = 0): any {
  if (depth > 12) return undefined;
  const sub = (x: any) => encode(x, depth + 1);
  const fields = (f: Record<string, any>) => Object.fromEntries(Object.entries(f).map(([k, x]) => [k, sub(x)]).filter(([, x]) => x !== undefined));
  if (v === null || ['string', 'number', 'boolean'].includes(typeof v)) return v;
  if (v instanceof Dbl) return { $: 'd', v: Number.isFinite(v.v) ? v.v : String(v.v), ...(v.dec && { c: 1 }) };
  if (Array.isArray(v)) return v.map(sub);
  if (v instanceof Struct) return { $: 's', t: v.t, f: fields(v.f) };
  if (v instanceof Obj) return { $: 'o', t: v.t, f: fields(v.f) };
  if (v instanceof EnumVal) return { $: 'e', t: v.t, n: v.name, a: v.args.map((a) => [a.label ?? null, sub(a.v)]) };
  if (v instanceof UuidVal) return { $: 'u', v: v.s };
  if (v instanceof UrlVal) return { $: 'l', v: v.s };
  if (v instanceof DateVal) return { $: 't', v: v.ms };
  if (v instanceof Dict) return { $: 'D', v: [...v.m.values()].map(([k, x]) => [sub(k), sub(x)]) };
  if (v instanceof SetVal) return { $: 'S', v: [...v.m.values()].map(sub) };
  if (v instanceof Tuple) return { $: 'T', v: v.items.map(sub), l: v.labels };
  return undefined;
}

/** Decodes a mirrored value. Class instances are updated in place to keep their identity. */
export function decode(x: any, current?: any): any {
  if (x === null || typeof x !== 'object') return x;
  if (Array.isArray(x)) return x.map((v) => decode(v));
  const fields = (f: any, into: Record<string, any> = {}) => {
    for (const k of Object.keys(f ?? {})) if (k !== '__proto__') into[k] = decode(f[k], into[k]);
    return into;
  };
  switch (x.$) {
    case 'd': return new Dbl(Number(x.v), Boolean(x.c));
    case 's': return new Struct(String(x.t), fields(x.f));
    case 'o': {
      if (current instanceof Obj && current.t === x.t) { fields(x.f, current.f); return current; }
      return new Obj(String(x.t), fields(x.f));
    }
    case 'e': return new EnumVal(String(x.t), String(x.n), (x.a ?? []).map(([l, v]: any) => ({ label: l ?? undefined, v: decode(v) })));
    case 'u': return new UuidVal(String(x.v));
    case 'l': return new UrlVal(String(x.v));
    case 't': return new DateVal(Number(x.v));
    case 'D': return new Dict(x.v.map(([k, v]: any) => [decode(k), decode(v)]));
    case 'S': return new SetVal(x.v.map((v: any) => decode(v)));
    case 'T': return new Tuple(x.v.map((v: any) => decode(v)), (x.l ?? []).map((l: any) => l ?? undefined));
    default: return null;
  }
}
