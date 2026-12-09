// Tree-walking interpreter for the Swift subset used in SwiftUI previews.
import { Store, STOREKIT, storeKitSource } from './storekit';
import type { Profiler } from './profiler';
import { keyOf, LOCALIZED, LOCALIZED_LABELS, translate, type Strings } from './localize';
import type { Arg, Attr, Condition, Expr, FuncDecl, Param, Pattern, SourceFile, Span, Stmt, TypeDecl, TypeRef, VarDecl } from './ast';
import { builtinCtor, builtinFunction, builtinMember, builtinMethod, builtinStatic, describe, iterate, MISSING, typeNames, usesSecond } from './builtins';
import { disambiguate, shortName } from './scopes';
import {
  Binding, Box, Cell, Closure, copy, Dbl, decode, Dict, encode, EnumVal, eq, Implicit, InOut, isNum, KeyPath, Lazy, Node, num, Obj, Range, Scope, SetVal,
  StateInit, Struct, SwiftError, Thrown, Tuple, TypeVal, type CallArg, type Env, type Ref,
} from './values';

const CHAIN_NIL = Symbol('nil');
const STATE_WRAPPERS = new Set(['State', 'StateObject', 'FocusState', 'GestureState', 'AppStorage', 'SceneStorage', 'Bindable']);
const ENV_WRAPPERS = new Set(['Environment', 'EnvironmentObject']);
const STEP_LIMIT = 4_000_000;
const DOUBLE_TYPES = new Set(['Double', 'CGFloat', 'Float', 'TimeInterval', 'Decimal']);

type Signal = undefined | 'break' | 'continue' | 'fallthrough' | { ret: any };

export interface TypeInfo {
  name: string;
  kind: TypeDecl['kind'];
  inherits: string[];
  file: string;
  stored: VarDecl[];
  computed: Map<string, VarDecl>;
  methods: Map<string, FuncDecl[]>;
  statics: Map<string, VarDecl>;
  staticMethods: Map<string, FuncDecl[]>;
  cells: Map<string, Cell>;
  cases: TypeDecl['cases'];
  /** Types declared inside this one, by the name written in the source. */
  nested: Map<string, string>;
  isMain: boolean;
}

export interface PreviewInfo {
  name: string;
  file: string;
  build: () => Node[];
  layout: 'device' | 'fit';
  size?: [number, number];
}

export interface Host {
  changed(): void;
  print(text: string): void;
  error(message: string): void;
}

export class Interp {
  types = new Map<string, TypeInfo>();
  funcs = new Map<string, FuncDecl[]>();
  aliases = new Map<string, TypeRef>();
  globals = new Scope(null);
  previews: PreviewInfo[] = [];
  /** View state keyed by `structural path + '.' + property name`. */
  store = new Map<string, Box>();
  private files = new Map<string, SourceFile>();
  private funcFile = new WeakMap<object, string>();
  private steps = 0;
  private depth = 0;
  private initKeys = new WeakMap<object, string>();
  /** Types the app declares with @propertyWrapper. */
  private wrappers = new Set<string>();
  /** Contents of UserDefaults. */
  readonly defaults = new Map<string, any>();
  /** Addresses of the files the app ships, by name. */
  bundle: Record<string, string> = {};

  constructor(readonly host: Host) {}

  // MARK: Loading

  setFiles(files: SourceFile[]) {
    this.files = new Map(files.map((f) => [f.path, f]));
    this.link();
  }
  /** Starts the app afresh: globals, static properties and singletons get their first values again. */
  restart() { this.link(); }
  updateFile(file: SourceFile) { this.files.set(file.path, file); this.link(); }
  removeFile(path: string) { this.files.delete(path); this.link(); }

  private link() {
    this.types.clear();
    this.wrappers.clear();
    this.funcs.clear();
    this.aliases.clear();
    this.globals = new Scope(null);
    this.previews = [];
    const files = [...this.files.values()];
    for (const file of disambiguate(files.some((f) => f.decls.some((d) => d.k === 'import' && d.name === STOREKIT)) ? [storeKit(files), ...files] : files)) {
      for (const d of file.decls) {
        if (d.k === 'type') this.addType(d, file.path);
        else if (d.k === 'alias') this.aliases.set(d.name, d.type);
        else if (d.k === 'func') { push(this.funcs, d.name, d); this.funcFile.set(d, file.path); }
        else if (d.k === 'var' && d.name) {
          const scope = new Scope(this.globals, file.path);
          let cell: Cell | undefined;
          const real = () => (cell ??= new Cell(d.init ? copy(this.coerce(this.ev(d.init, scope), d.type)) : null));
          this.globals.def(d.name, new Cell(undefined, d.get
            ? { get: () => this.runGetter(d.get!, scope, d.type), set: () => {} }
            : { get: () => real().v, set: (v) => { real().v = v; this.host.changed(); } }));
        } else if (d.k === 'macro' && d.name === 'Preview') this.addPreview(d.args, file.path);
      }
    }
    for (const info of this.types.values()) {
      if (!info.inherits.includes('PreviewProvider')) continue;
      const decl = info.statics.get('previews');
      if (decl?.get) this.previews.push({ name: info.name.replace(/_?Previews$/, '') || 'Preview', file: info.file, layout: 'device', build: () => this.buildBody(decl.get!, this.typeScope(info)) });
    }
  }

  private addPreview(args: Arg[], file: string) {
    const nameArg = args.find((a) => !a.label)?.value;
    const body = [...args].reverse().find((a) => a.value.k === 'closure')?.value;
    if (body?.k !== 'closure') return;
    const traits = args.filter((a) => a.label === 'traits' || (!a.label && a.value !== nameArg)).map((a) => a.value);
    const fixed = traits.find((t) => t.k === 'call' && t.fn.k === 'member' && t.fn.name === 'fixedLayout');
    const size = fixed?.k === 'call' ? (fixed.args.map((a) => (a.value.k === 'int' || a.value.k === 'float' ? a.value.v : 300)) as [number, number]) : undefined;
    this.previews.push({
      name: nameArg?.k === 'str' ? nameArg.parts.join('') : `Preview ${this.previews.filter((p) => p.file === file).length + 1}`,
      file,
      layout: size || traits.some((t) => t.k === 'member' && t.name === 'sizeThatFitsLayout') ? 'fit' : 'device',
      size,
      build: () => this.buildBody(body.body, new Scope(this.globals, file)),
    });
  }

  private addType(d: TypeDecl, file: string) {
    const name = this.aliases.get(d.name)?.n ?? d.name;
    let info = this.types.get(name);
    if (!info) {
      info = {
        name, kind: d.kind, inherits: [], file, stored: [], computed: new Map(), methods: new Map(), statics: new Map(),
        staticMethods: new Map(), cells: new Map(), cases: [], nested: new Map(), isMain: false,
      };
      this.types.set(name, info);
    }
    if (d.kind !== 'extension') { info.kind = d.kind; info.file = file; info.inherits.unshift(...d.inherits); }
    else info.inherits.push(...d.inherits);
    info.cases.push(...d.cases);
    if (d.attrs.some((a) => a.name === 'main')) info.isMain = true;
    if (d.attrs.some((a) => a.name === 'propertyWrapper')) this.wrappers.add(name);
    for (const m of d.members) {
      if (m.k === 'type') { this.addType(m, file); if (m.kind !== 'extension') info.nested.set(shortName(m.name), m.name); }
      else if (m.k === 'alias') { if (m.type.n !== m.name) this.aliases.set(m.name, m.type); }
      else if (m.k === 'func') {
        this.funcFile.set(m, file);
        push(m.isStatic ? info.staticMethods : info.methods, m.name, m);
      } else if (m.k === 'var') {
        if (m.isStatic) info.statics.set(m.name, m);
        else if (m.get) info.computed.set(m.name, m);
        else if (d.kind !== 'protocol') info.stored.push(m);
      }
    }
  }

  // MARK: Type lookup

  info(name: string): TypeInfo | undefined { return this.types.get(name) ?? this.types.get(this.aliases.get(name)?.n ?? ''); }

  conforms(name: string, to: string, seen = new Set<string>()): boolean {
    if (name === to) return true;
    if (seen.has(name)) return false;
    seen.add(name);
    return this.info(name)?.inherits.some((i) => this.conforms(i, to, seen)) ?? false;
  }
  private *lineage(names: string[], seen = new Set<string>()): Generator<TypeInfo> {
    for (const n of names) {
      if (seen.has(n)) continue;
      seen.add(n);
      const info = this.info(n);
      if (info) { yield info; yield* this.lineage(info.inherits, seen); }
    }
  }
  private names(v: any): string[] {
    return v instanceof Struct || v instanceof Obj || v instanceof EnumVal ? [v.t] : typeNames(v);
  }
  findMethod(names: string[], name: string, args: CallArg[] | null): FuncDecl | undefined {
    for (const t of this.lineage(names)) {
      const list = t.methods.get(name)?.filter((f) => f.body);
      const f = list && pick(list, args);
      if (f) return f;
    }
    return undefined;
  }
  private findComputed(names: string[], name: string): { d: VarDecl; t: TypeInfo } | undefined {
    for (const t of this.lineage(names)) {
      const d = t.computed.get(name);
      if (d && t.kind !== 'protocol') return { d, t };
      if (d?.get?.length) return { d, t };
    }
    return undefined;
  }
  private storedDecl(t: string, name: string): VarDecl | undefined {
    for (const i of this.lineage([t])) {
      const d = i.stored.find((x) => x.name === name);
      if (d) return d;
    }
    return undefined;
  }
  private allStored(t: string): VarDecl[] {
    return [...this.lineage([t])].filter((i) => i.kind !== 'protocol').reverse().flatMap((i) => i.stored);
  }
  isView(v: any): boolean {
    return v instanceof Node || (v instanceof Struct && (this.conforms(v.t, 'View') || this.conforms(v.t, 'Shape'))) || (v instanceof Implicit && v.type === 'Color');
  }

  // MARK: Entry points

  /** Runs an event handler or other top-level work with a fresh step budget. */
  run<T>(f: () => T, fallback?: T): T | undefined {
    this.steps = 0;
    this.depth = 0;
    try {
      return f();
    } catch (e) {
      this.report(e);
      return fallback;
    }
  }
  report(e: unknown) {
    if (e instanceof Thrown) this.host.error(`Uncaught error: ${describe(this, e.value)}`);
    else if (e instanceof RangeError) this.host.error('Stopped: too much recursion');
    else this.host.error(e instanceof Error ? e.message : String(e));
  }
  resetBudget() { this.steps = 0; this.depth = 0; }
  private tick(node: Span, scope: Scope) {
    if (++this.steps > STEP_LIMIT) throw new SwiftError('Stopped: this code ran for too long. Check for an infinite loop.', scope.file, node.s);
  }
  private fail(message: string, node: Span, scope: Scope): never { throw new SwiftError(message, scope.file, node.s); }

  // MARK: View state

  /** Connects a view's property wrappers to persistent storage for its position in the tree. */
  attach(view: Struct, path: string, env: Env) {
    view.env = env;
    view.boxes = {};
    for (const d of this.allStored(view.t)) {
      const wrapper = d.attrs.find((a) => STATE_WRAPPERS.has(a.name));
      if (!wrapper) continue;
      const shared = wrapper.name === 'AppStorage' || wrapper.name === 'SceneStorage';
      const key = shared ? `@storage.${wrapper.args?.[0]?.value.k === 'str' ? (wrapper.args[0].value as any).parts.join('') : d.name}` : `${path}.${d.name}`;
      const passedIn = !(view.f[d.name] instanceof Lazy);
      const initKey = passedIn ? 'passed' : this.initKey(d);
      let box = this.store.get(key);
      // Editing a property's initial value resets it; other edits keep the live state.
      if (!box || box.initKey !== initKey || (wrapper.name === 'Bindable' && passedIn && box.v !== view.f[d.name])) {
        box = new Box(copy(force(view.f[d.name] ?? null)), () => this.host.changed());
        box.initKey = initKey;
        this.store.set(key, box);
      }
      view.boxes[d.name] = box;
    }
  }
  private initKey(d: VarDecl): string {
    let k = this.initKeys.get(d);
    if (k === undefined) {
      k = JSON.stringify([d.init, d.type], (key, v) => ((key === 's' || key === 'z') && typeof v === 'number' ? undefined : v)) ?? '';
      this.initKeys.set(d, k);
    }
    return k;
  }
  encodeState(): Map<string, any> {
    const out = new Map<string, any>();
    for (const [k, b] of this.store) {
      const v = encode(b.v);
      if (v !== undefined) out.set(k, v);
    }
    return out;
  }
  applyState(key: string, value: unknown) {
    const box = this.store.get(key);
    if (box) box.set(decode(value, box.v));
  }

  // MARK: Construction

  construct(name: string, args: CallArg[], scope: Scope, node: Span): any {
    const alias = this.aliases.get(name);
    if (alias && !this.types.has(name)) return this.construct(alias.n, args, scope, node);
    const info = this.types.get(name);
    if (!info || info.kind === 'extension' || info.kind === 'protocol') {
      const custom = info && info.methods.get('init') && pick(info.methods.get('init')!, args);
      if (custom) {
        const self = new Cell(null);
        const s = new Scope(this.globals, info!.file);
        s.self = self;
        s.type = name;
        this.invoke(custom, args, s);
        return self.v;
      }
      const v = builtinCtor(this, name, args);
      return v === MISSING ? new Node(name, args, undefined, node, scope.file) : v;
    }
    if (info.kind === 'enum') {
      const raw = args[0]?.v;
      const c = info.cases.find((x, i) => eq(this.rawValue(info, i), raw));
      return c ? new EnumVal(name, c.name) : null;
    }
    const { self, f, scope: ts, stored } = this.instance(info);
    const init = this.findInit(info, args);
    if (init) {
      const r = this.invoke(init, args, ts);
      return r === null ? null : ts.self!.v;
    }
    // Memberwise initialiser: match labels in order, then trailing closures.
    const free = stored.filter((d) => !(d.isLet && d.init) && !d.attrs.some((a) => ENV_WRAPPERS.has(a.name)));
    const used = new Set<VarDecl>();
    for (const a of args) {
      const d = a.label && a.label !== '{}' ? free.find((x) => x.name === a.label) : free.find((x) => !used.has(x) && isFunctionType(x));
      if (!d) this.fail(`${name} has no parameter named “${a.label ?? '_'}”`, node, scope);
      used.add(d);
      const isBinding = d.attrs.some((x) => x.name === 'Binding');
      const w = this.wrapperOf(d);
      if (w) f[d.name] = this.wrapped(d, w, [a], ts);
      else if (a.v instanceof Closure && d.attrs.some((x) => x.name === 'ViewBuilder')) {
        a.v.builder = true;
        f[d.name] = isFunctionType(d) ? a.v : this.call(a.v, []);
      } else f[d.name] = isBinding ? (a.v instanceof Implicit ? builtinStatic(this, 'Binding', a.v.name, a.v.args) : a.v) : copy(this.coerce(a.v, d.type));
    }
    const missing = free.find((d) => !(d.name in f));
    if (missing) this.fail(`Missing argument for parameter “${missing.name}” in call to ${name}`, node, scope);
    return self;
  }
  /** A new value with only its default property values. */
  instance(info: TypeInfo) {
    const f: Record<string, any> = {};
    const self = info.kind === 'class' || info.kind === 'actor' ? new Obj(info.name, f) : new Struct(info.name, f);
    const scope = this.typeScope(info);
    scope.self = new Cell(self);
    const stored = this.allStored(info.name);
    for (const d of stored) this.initField(d, f, scope);
    return { self, f, scope, stored };
  }
  /** The app's own property wrapper on a property, such as `@Clamped(0...10)`. */
  private wrapperOf(d: VarDecl | undefined) { return this.wrappers.size ? d?.attrs.find((a) => this.wrappers.has(a.name)) : undefined; }
  private wrapped(d: VarDecl, w: Attr, value: CallArg[], scope: Scope): any {
    return this.construct(w.name, [...value.map((x) => ({ label: 'wrappedValue', v: copy(this.coerce(x.v, d.type)) })), ...this.args(w.args ?? [], scope)], scope, d);
  }
  private initField(d: VarDecl, f: Record<string, any>, scope: Scope) {
    const w = this.wrapperOf(d);
    if (w) {
      if (d.init || w.args?.length || d.type?.n === 'Optional') f[d.name] = this.wrapped(d, w, d.init ? [{ v: this.ev(d.init, scope) }] : w.args?.length ? [] : [{ v: null }], scope);
      return;
    }
    if (d.init) {
      const make = () => copy(this.coerce(this.ev(d.init!, scope), d.type));
      if (d.isLazy || d.attrs.some((a) => STATE_WRAPPERS.has(a.name))) f[d.name] = new Lazy(make);
      else f[d.name] = make();
    } else if (d.type?.n === 'Optional' || d.attrs.some((a) => a.name === 'FocusState')) f[d.name] = d.type?.n === 'Bool' ? false : null;
    else if (d.attrs.some((a) => a.name === 'Namespace')) f[d.name] = 'namespace';
  }
  private findInit(info: TypeInfo, args: CallArg[]): FuncDecl | undefined {
    for (const t of this.lineage([info.name])) {
      if (t.kind === 'protocol') continue;
      const f = t.methods.get('init') && pick(t.methods.get('init')!, args);
      if (f) return f;
    }
    return undefined;
  }
  typeScope(info: TypeInfo): Scope {
    const s = new Scope(this.globals, info.file);
    s.type = info.name;
    s.self = undefined;
    return s;
  }
  rawValue(info: TypeInfo, index: number): any {
    const c = info.cases[index];
    if (c.raw) return this.ev(c.raw, this.typeScope(info));
    if (!info.inherits.includes('Int')) return c.name;
    for (let i = index, n = 0; i >= 0; i--, n++) if (info.cases[i].raw) return num(this.ev(info.cases[i].raw!, this.typeScope(info))) + n;
    return index;
  }

  /** Applies a declared type: resolves `.member` shorthand and literal conversions. */
  coerce(v: any, type: TypeRef | undefined): any {
    if (!type || v === null || v === undefined) return v;
    const n = this.info(type.n) ? type.n : (this.aliases.get(type.n)?.n ?? type.n);
    if (n === 'Optional') return v instanceof Implicit && v.name === 'none' ? null : this.coerce(v, type.a![0]);
    if (typeof v === 'number') return DOUBLE_TYPES.has(n) ? new Dbl(v, n === 'Decimal') : v;
    if (v instanceof Dbl) return n === 'Decimal' && !v.dec ? new Dbl(v.v, true) : v;
    if (v instanceof Implicit && !v.base) {
      if (v.type && v.type !== n) return v;
      if (DOUBLE_TYPES.has(n)) return new Dbl(num(v));
      const r = this.staticMember(n, v.name, v.args);
      return r === MISSING ? new Implicit(v.name, v.args, null, n) : r;
    }
    // `.samples[0]` or `.shared.name`: the first member belongs to the expected type, the rest to its value.
    if (v instanceof Implicit && v.base && this.info(n)) {
      const base = this.coerce(v.base, type);
      if (base instanceof Implicit) return v;
      return v.name === '[]' ? this.index(base, v.args!, { s: 0, z: 0 }, this.globals) : v.args ? this.callMethod(base, v.name, v.args) : this.getMember(base, v.name);
    }
    if (Array.isArray(v)) {
      if (n === 'Set') return new SetVal(v.map((x) => this.coerce(x, type.a?.[0])));
      return n === 'Array' && type.a ? v.map((x) => this.coerce(x, type.a![0])) : v;
    }
    if (v instanceof Dict && type.a?.length === 2) return new Dict([...v.m.values()].map(([k, x]) => [this.coerce(k, type.a![0]), this.coerce(x, type.a![1])]));
    if (v instanceof Tuple && n === 'Tuple') return new Tuple(v.items.map((x, i) => this.coerce(x, type.a?.[i])), v.labels);
    return v;
  }
  /** Gives `.member` operands the type of the value on the other side. */
  private coerceLike(v: any, like: any): any {
    if (v instanceof Implicit && !v.type && (like instanceof EnumVal || like instanceof Struct || like instanceof Obj)) return this.coerce(v, { n: like.t });
    return v;
  }

  staticMember(type: string, name: string, args: CallArg[] | null): any {
    for (const info of this.lineage([type])) {
      const c = info.cases.find((x) => x.name === name);
      if (c) return new EnumVal(info.name, name, (args ?? []).map((a, i) => ({ label: c.params?.[i]?.label, v: this.coerce(a.v, c.params?.[i]?.type) })));
      const fn = args && info.staticMethods.get(name) && pick(info.staticMethods.get(name)!, args);
      if (fn) return this.invoke(fn, args!, this.typeScope(info));
      const d = info.statics.get(name);
      if (d) {
        let v: any;
        if (d.get) v = this.runGetter(d.get, this.typeScope(info), d.type);
        else {
          let cell = info.cells.get(name);
          if (!cell) info.cells.set(name, (cell = new Cell(d.init ? this.coerce(this.ev(d.init, this.typeScope(info)), d.type ?? { n: info.name }) : null)));
          v = cell.v;
        }
        return args ? this.call(v, args) : v;
      }
      if (info.kind === 'enum' && name === 'allCases') return info.cases.map((x) => new EnumVal(info.name, x.name));
    }
    return builtinStatic(this, type, name, args);
  }

  // MARK: Calls

  call(fn: any, args: CallArg[]): any {
    if (!(fn instanceof Closure)) {
      if (fn instanceof Struct || fn instanceof Obj) return this.callMethod(fn, 'callAsFunction', args);
      if (fn instanceof TypeVal) return this.construct(fn.name, args, this.globals, { s: 0, z: 0 });
      throw new SwiftError(`Cannot call a value of type ${typeNames(fn)[0]}`);
    }
    if (fn.native) return fn.native(args);
    if (fn.isAsync || hasAwait(fn.body)) return this.callAsync(fn, args);
    const scope = this.closureScope(fn, args);
    if (fn.builder) return group(this.buildBody(fn.body, scope));
    if (fn.body.length === 1 && fn.body[0].k === 'expr') return this.ev(fn.body[0].e, scope);
    // Single `if`/`switch` expression bodies yield the value of the chosen branch.
    if (fn.body.length === 1 && (fn.body[0].k === 'if' || fn.body[0].k === 'switch')) return this.stmtValue(fn.body[0], scope);
    const r = this.exec(fn.body, scope);
    return isRet(r) ? r.ret : undefined;
  }

  private closureScope(fn: Closure, args: CallArg[]): Scope {
    const scope = new Scope(fn.scope);
    if (fn.params) {
      const values = fn.params.length > 1 && args.length === 1 && args[0].v instanceof Tuple ? args[0].v.items : args.map((a) => a.v);
      fn.params.forEach((p, i) => {
        const v = values[i];
        if (p.name.startsWith('$') && v instanceof Binding) scope.def(p.name.slice(1), new Cell(undefined, v));
        else if (v instanceof InOut) scope.def(p.name, new Cell(undefined, v.ref));
        else scope.def(p.name, p.type ? this.coerce(v, p.type) : v);
      });
    } else if (args.length === 1 && args[0].v instanceof Tuple && usesSecond(fn.body)) args[0].v.items.forEach((v, i) => scope.def(`$${i}`, v));
    else args.forEach((a, i) => scope.def(`$${i}`, a.v instanceof InOut ? new Cell(undefined, a.v.ref) : a.v));
    return scope;
  }

  /** Evaluates a view-builder closure and returns its views. */
  build(fn: any, args: any[] = []): Node[] {
    if (fn instanceof Closure) {
      if (fn.native) return this.toNodes(fn.native(args.map((v) => ({ v }))));
      return this.buildBody(fn.body, this.closureScope(fn, args.map((v) => ({ v }))));
    }
    return this.toNodes(fn);
  }
  buildBody(body: Stmt[], scope: Scope): Node[] {
    const out: Node[] = [];
    const r = this.exec(body, scope, out);
    return isRet(r) ? this.toNodes(r.ret) : out;
  }
  toNodes(v: any): Node[] {
    if (v === null || v === undefined) return [];
    if (Array.isArray(v)) return v.flatMap((x) => this.toNodes(x));
    return [this.toNode(v)];
  }
  toNode(v: any): Node {
    if (v instanceof Node) return v;
    if (v instanceof Implicit && (v.type === 'Color' || !v.type)) return new Node('Color', [{ v }]);
    if (v instanceof Struct) return new Node('_User', [{ v }]);
    return new Node('_Unsupported', [{ v: typeNames(v)[0] }]);
  }

  private params(params: Param[], args: CallArg[], scope: Scope, self: Scope) {
    const given = matchArgs(params, args)!;
    params.forEach((p, i) => {
      const g = given[i];
      if (p.variadic) scope.def(p.name, (g as CallArg[]).map((a) => this.coerce(a.v, p.type)));
      else if (g) {
        const v = (g as CallArg).v;
        if (v instanceof InOut) scope.def(p.name, new Cell(undefined, v.ref));
        else {
          if (v instanceof Closure && p.attrs?.includes('ViewBuilder')) v.builder = true;
          scope.def(p.name, v instanceof Closure && p.attrs?.includes('autoclosure') ? v : copy(this.coerce(v, p.type)));
        }
      } else scope.def(p.name, p.def ? this.coerce(this.ev(p.def, self), p.type) : null);
    });
  }

  /** Products and purchases for StoreKit code. */
  readonly shop = new Store();
  /** Set while the Time Profiler records. */
  profile: Profiler | null = null;
  invoke(fn: FuncDecl, args: CallArg[], self: Scope): any {
    if (!this.profile) return this.call1(fn, args, self);
    return this.profile.measure(`${self.type ? `${self.type.split('.').at(-1)}.` : ''}${fn.name}(${fn.params.map((p) => `${p.label ?? '_'}:`).join('')})`, this.funcFile.get(fn) ?? self.file, fn.s, () => this.call1(fn, args, self));
  }
  private call1(fn: FuncDecl, args: CallArg[], self: Scope): any {
    if (++this.depth > 400) throw new SwiftError(`Stopped: ${fn.name} recursed too deeply`, self.file, fn.s);
    try {
      const scope = new Scope(self, this.funcFile.get(fn) ?? self.file);
      this.params(fn.params, args, scope, self);
      const body = fn.body ?? [];
      if (fn.isAsync && body.length === 1 && body[0].k === 'expr') return this.evAsync(body[0].e, scope).then((v) => copy(this.coerce(v, fn.ret)));
      if (fn.isAsync) return this.execAsync(body, scope).then((r) => (isRet(r) ? this.coerce(r.ret, fn.ret) : undefined));
      return this.runGetter(body, scope, fn.ret, fn.attrs.some((a) => a.name === 'ViewBuilder') || (fn.name === 'body' && this.isModifierBody(self)));
    } finally {
      this.depth--;
    }
  }
  private isModifierBody(s: Scope) { return Boolean(s.type && this.conforms(s.type, 'ViewModifier')); }

  /** Runs a function or getter body, honouring implicit returns and view builders. */
  private runGetter(body: Stmt[], scope: Scope, type?: TypeRef, builder = false): any {
    if (builder || (type?.opaque && ['View', 'Scene'].includes(type.n))) return group(this.buildBody(body, scope));
    if (body.length === 1 && body[0].k === 'expr') return copy(this.coerce(this.ev(body[0].e, scope), type));
    if (body.length === 1 && (body[0].k === 'if' || body[0].k === 'switch')) return copy(this.coerce(this.stmtValue(body[0], scope), type));
    const r = this.exec(body, scope);
    return isRet(r) ? copy(this.coerce(r.ret, type)) : undefined;
  }
  /** Value of an `if` or `switch` used as an expression. */
  private stmtValue(st: Stmt, scope: Scope): any {
    const branch = st.k === 'if' ? this.chooseIf(st, scope) : st.k === 'switch' ? this.chooseCase(st, scope) : null;
    if (!branch) return undefined;
    const { body, scope: inner } = branch;
    const last = body[body.length - 1];
    if (body.length === 1 && (last.k === 'if' || last.k === 'switch')) return this.stmtValue(last, inner);
    if (body.length === 1 && last.k === 'expr') return this.ev(last.e, inner);
    const r = this.exec(body, inner);
    return isRet(r) ? r.ret : undefined;
  }

  selfScope(self: any, ref?: Ref): Scope {
    const t = this.names(self)[0];
    const info = this.info(t);
    const s = new Scope(this.globals, info?.file ?? '');
    s.type = t;
    s.self = ref ? new Cell(undefined, { get: ref.get, set: ref.set }) : new Cell(self);
    return s;
  }

  callMethod(base: any, name: string, args: CallArg[], ref?: Ref, node?: Span, file = ''): any {
    if (base instanceof TypeVal) {
      if (name === 'init') return this.construct(base.name, args, this.globals, node ?? { s: 0, z: 0 });
      const r = this.staticMember(base.name, name, args);
      if (r !== MISSING) return r;
      // `Outer.Inner(…)` creates a nested type.
      if (/^[A-Z]/.test(name) && this.info(name)) return this.construct(name, args, this.globals, node ?? { s: 0, z: 0 });
      return new Implicit(name, args, null, base.name);
    }
    const names = this.names(base);
    const fn = this.findMethod(names, name, args);
    if (fn) {
      const scope = this.selfScope(base);
      for (const t of this.lineage(names)) if (t.methods.get(name)?.includes(fn)) scope.file = t.file;
      const r = this.invoke(fn, args, scope);
      if (fn.isMutating && ref) ref.set(scope.self!.v);
      return r;
    }
    if (base instanceof Struct || base instanceof Obj) {
      const v = this.getMember(base, name, true);
      if (v instanceof Closure || v instanceof Struct) return this.call(v, args);
    }
    if (base instanceof Binding && name !== 'animation' && name !== 'transaction') return this.callMethod(base.get(), name, args, base, node, file);
    const r = builtinMethod(this, base, name, args, ref);
    if (r !== MISSING) return r;
    if (this.isView(base)) return new Node('.' + name, args, this.toNode(base), node, file);
    if (base instanceof Implicit) return new Implicit(name, args, base, base.type);
    throw new SwiftError(`${names[0]} has no method “${name}” in the preview engine`, file, node?.s);
  }

  getMember(base: any, name: string, quiet = false): any {
    if (base instanceof Struct || base instanceof Obj) {
      const d = this.storedDecl(base.t, name);
      if (d) return this.getField(base, d);
      // Values handed to the app that act like wrapped properties, such as `configuration.isOn`.
      if (base.f[`$${name}`] instanceof Binding) return base.f[`$${name}`].get();
      if (name in base.f) return base.f[name];
      const w = name[0] === '$' ? this.storedDecl(base.t, name.slice(1)) : undefined;
      if (this.wrapperOf(w)) return this.getMember(base.f[w!.name], 'projectedValue');
      if (name === 'self') return base;
    }
    if (base instanceof TypeVal) {
      if (name === 'self') return base;
      if (this.types.has(name) && /^[A-Z]/.test(name)) return new TypeVal(name);
      const r = this.staticMember(base.name, name, null);
      if (r !== MISSING) return r;
      return /^[A-Z]/.test(name) ? new TypeVal(name) : new Implicit(name, null, null, base.name);
    }
    if (base instanceof Binding) {
      if (name === 'wrappedValue') return base.get();
      if (name === 'projectedValue') return base;
      if (name === 'id') return this.getMember(base.get(), 'id');
      return this.memberBinding(base, name);
    }
    const names = this.names(base);
    const c = this.findComputed(names, name);
    if (c) {
      const get = () => this.runGetter(c.d.get!, this.selfScope(base), c.d.type);
      return this.profile ? this.profile.measure(`${c.t.name.split('.').at(-1)}.${name}`, c.t.file, c.d.s, get) : get();
    }
    if (base instanceof EnumVal && name === 'rawValue') {
      const info = this.info(base.t)!;
      return this.rawValue(info, info.cases.findIndex((x) => x.name === base.name));
    }
    const fn = this.findMethod(names, name, null);
    if (fn) return bound((args) => this.callMethod(base, name, args));
    const v = builtinMember(this, base, name);
    if (v !== MISSING) return v;
    if (base instanceof Implicit) return new Implicit(name, null, base, base.type);
    if (quiet) return undefined;
    throw new SwiftError(`${names[0]} has no member “${name}” in the preview engine`);
  }
  memberBinding(b: Binding, name: string): Binding {
    return new Binding(
      () => this.getMember(b.get(), name),
      (v) => {
        const owner = b.get();
        this.setMember(owner, name, v);
        if (!(owner instanceof Obj)) b.set(owner);
      },
    );
  }

  private getField(s: Struct | Obj, d: VarDecl): any {
    const box = s instanceof Struct ? s.boxes?.[d.name] : undefined;
    if (box) return box.v;
    for (const a of d.attrs) {
      if (a.name === 'Binding') { const b = s.f[d.name]; return b instanceof Binding ? b.get() : b; }
      if (ENV_WRAPPERS.has(a.name)) return this.envValue(s as Struct, a.name, a.args, d);
    }
    if (!(d.name in s.f)) this.initField(d, s.f, Object.assign(this.typeScope(this.info(s.t)!), { self: new Cell(s) }));
    if (s.f[d.name] instanceof Lazy) s.f[d.name] = force(s.f[d.name]);
    if (this.wrapperOf(d)) return this.getMember(s.f[d.name], 'wrappedValue');
    return s.f[d.name];
  }
  private envValue(s: Struct, wrapper: string, args: Arg[] | undefined, d: VarDecl): any {
    const arg = args?.[0]?.value;
    if (arg?.k === 'keypath') {
      const name = arg.path[0];
      if (s.env && name in s.env.values) return s.env.values[name];
      const c = this.findComputed(['EnvironmentValues'], name);
      return c ? this.runGetter(c.d.get!, this.selfScope(new Struct('EnvironmentValues', { $env: s.env })), c.d.type) : null;
    }
    const type = arg?.k === 'member' && arg.base?.k === 'id' ? arg.base.name : d.type?.n === 'Optional' ? d.type.a![0].n : d.type?.n;
    const found = Object.entries(s.env?.objects ?? {}).find(([t]) => type && this.conforms(t, type))?.[1];
    if (!found && d.type?.n !== 'Optional') throw new SwiftError(`No ${wrapper === 'EnvironmentObject' ? 'ObservableObject' : 'Observable object'} of type ${type} found. Add .${wrapper === 'EnvironmentObject' ? 'environmentObject' : 'environment'}(_:) to the preview.`);
    return found ?? null;
  }

  setMember(base: any, name: string, v: any) {
    if (base === null) return;
    if (base instanceof Binding) { if (name === 'wrappedValue') base.set(v); else this.memberBinding(base, name).set(v); return; }
    if (base instanceof TypeVal) {
      this.staticMember(base.name, name, null);
      for (const i of this.lineage([base.name])) { const c = i.cells.get(name); if (c) { c.v = v; this.host.changed(); return; } }
      return;
    }
    if (!(base instanceof Struct || base instanceof Obj)) throw new SwiftError(`Cannot assign to “${name}”`);
    const d = this.storedDecl(base.t, name);
    if (!d) {
      const c = this.findComputed([base.t], name);
      if (!c) { if (base.f[`$${name}`] instanceof Binding) base.f[`$${name}`].set(v); else base.f[name] = v; if (base instanceof Obj) this.host.changed(); return; }
      const scope = new Scope(this.selfScope(base));
      scope.def(c.d.set?.name ?? 'newValue', this.coerce(v, c.d.type));
      if (c.d.set) this.exec(c.d.set.body, scope);
      return;
    }
    const value = copy(this.coerce(v, d.type));
    const box = base instanceof Struct ? base.boxes?.[name] : undefined;
    const old = d.didSet || d.willSet ? copy(this.getField(base, d)) : undefined;
    const w = this.wrapperOf(d);
    const observe = (o: VarDecl['didSet'], arg: any) => {
      if (!o) return;
      const scope = new Scope(this.selfScope(base));
      scope.def(o.name, arg);
      this.exec(o.body, scope);
    };
    if (old !== undefined) observe(d.willSet, value);
    if (w && d.name in base.f) this.setMember(base.f[d.name], 'wrappedValue', value);
    else if (w) base.f[d.name] = this.wrapped(d, w, [{ v: value }], this.selfScope(base));
    else if (box) box.set(value);
    else if (d.attrs.some((a) => a.name === 'Binding') && !(value instanceof Binding)) (base.f[name] as Binding).set(value);
    else base.f[name] = value;
    if (old !== undefined) observe(d.didSet, old);
    if (base instanceof Obj) this.host.changed();
  }

  // MARK: References

  /** Resolves an assignable expression. */
  ref(e: Expr, scope: Scope): Ref {
    switch (e.k) {
      case 'id': {
        const cell = e.name === 'self' ? scope.self : scope.find(e.name);
        if (cell && !(cell === this.globals.vars.get(e.name) && this.selfHas(scope, e.name))) return cell;
        if (e.name.startsWith('_') && e.name.length > 1 && scope.self) {
          const self = scope.self.get();
          return { get: () => self.f[e.name.slice(1)], set: (v) => { self.f[e.name.slice(1)] = v instanceof StateInit ? v.v : v; } };
        }
        if (scope.self && this.selfHas(scope, e.name)) return this.memberRef(scope.self, e.name);
        if (scope.type && this.staticMember(scope.type, e.name, null) !== MISSING) return this.memberRef({ get: () => new TypeVal(scope.type!), set() {} }, e.name);
        break;
      }
      case 'member':
        if (e.base) {
          if (e.name.startsWith('_') && e.base.k === 'id' && e.base.name === 'self') return this.ref({ ...e.base, name: e.name }, scope);
          return this.memberRef(this.ref(e.base, scope), e.name);
        }
        break;
      case 'index': {
        const base = this.ref(e.base, scope);
        const args = this.args(e.args, scope);
        return {
          get: () => this.index(base.get(), args, e, scope),
          set: (v) => {
            const c = base.get();
            const i = args[0].v;
            if (c instanceof Dict) { if (v === null) c.m.delete(hashOf(c, i)); else c.set(i, v); }
            else if (Array.isArray(c)) {
              if (!(num(i) >= 0 && num(i) < c.length)) this.fail('Index out of range', e, scope);
              c[num(i)] = v;
            } else if (c instanceof Struct && c.t === 'EnvironmentValues') c.f.$set?.(args[0].v, v);
            else this.setIndex(c, args, v);
            base.set(c);
          },
        };
      }
      case 'force': return this.ref(e.x, scope);
      case 'tuple': return { get: () => this.ev(e, scope), set: (v: Tuple) => e.items.forEach((x, i) => this.ref(x.value, scope).set(v.items[i])) };
    }
    const v = this.ev(e, scope);
    return { get: () => v, set() {} };
  }
  private memberRef(base: Ref, name: string): Ref {
    return {
      get: () => this.getMember(base.get(), name),
      set: (v) => {
        const owner = base.get();
        if (owner instanceof Tuple) owner.items[/^\d+$/.test(name) ? Number(name) : owner.labels.indexOf(name)] = v;
        else this.setMember(owner, name, v);
        // Value types write back through the chain so the owning storage is notified.
        if (owner instanceof Struct || owner instanceof Tuple) if (!(owner instanceof Struct && owner.boxes?.[name])) base.set(owner);
      },
    };
  }
  private selfHas(scope: Scope, name: string): boolean {
    const self = scope.self?.get();
    if (self === undefined || self === null) return false;
    if (self instanceof EnumVal && name === 'rawValue') return true;
    if ((self instanceof Struct || self instanceof Obj) && (this.storedDecl(self.t, name) || name in self.f)) return true;
    const names = this.names(self);
    if (this.findComputed(names, name) || this.findMethod(names, name, null)) return true;
    return !(self instanceof Struct || self instanceof Obj) && !(self instanceof Node) && builtinMember(this, self, name) !== MISSING;
  }

  /** Runs the setter of a subscript the app declares. */
  private setIndex(base: any, args: CallArg[], v: any) {
    const fn = base === null ? undefined : this.findMethod(this.names(base), 'subscript', args);
    if (!fn?.set) return;
    const scope = new Scope(this.selfScope(base));
    this.params(fn.params, args, scope, scope);
    scope.def(fn.set.name, copy(this.coerce(v, fn.ret)));
    this.exec(fn.set.body, scope);
  }
  index(base: any, args: CallArg[], node: Span, scope: Scope): any {
    const i = args[0]?.v;
    if (base instanceof Implicit) return new Implicit('[]', args, base, base.type);
    if (base instanceof Binding) {
      return new Binding(() => this.index(base.get(), args, node, scope), (v) => {
        const c = base.get();
        if (c instanceof Dict) { if (v === null) c.m.delete(hashOf(c, i)); else c.set(i, v); } else if (Array.isArray(c)) c[num(i)] = v; else this.setIndex(c, args, v);
        base.set(c);
      });
    }
    if (base instanceof Dict) return base.get(i) ?? args.find((a) => a.label === 'default')?.v ?? null;
    if (i instanceof KeyPath) return i.path.reduce((v, p) => this.getMember(v, p), base);
    if (Array.isArray(base) || typeof base === 'string') {
      const list = typeof base === 'string' ? [...base] : base;
      if (i instanceof Range) {
        const lo = i.lo === null ? 0 : num(i.lo);
        const hi = i.hi === null ? list.length : num(i.hi) + (i.closed ? 1 : 0);
        if (lo < 0 || hi > list.length || lo > hi) this.fail('Range is out of bounds', node, scope);
        const part = list.slice(lo, hi);
        return typeof base === 'string' ? part.join('') : part;
      }
      const n = num(i);
      if (!(n >= 0 && n < list.length)) this.fail(`Index ${n} is out of range (count is ${list.length})`, node, scope);
      return list[n];
    }
    if (base instanceof Struct && base.t === 'EnvironmentValues') {
      const key = (i as TypeVal)?.name;
      const env = base.f.$env as Env | undefined;
      return env && `key:${key}` in env.values ? env.values[`key:${key}`] : this.staticMember(key, 'defaultValue', null);
    }
    const sub = this.findMethod(this.names(base), 'subscript', args);
    if (sub) return this.invoke(sub, args, this.selfScope(base));
    return this.fail(`${typeNames(base)[0]} cannot be indexed`, node, scope);
  }

  // MARK: Expressions

  ev(e: Expr, scope: Scope): any {
    const v = this.raw(e, scope);
    return v === CHAIN_NIL ? null : v;
  }

  private raw(e: Expr, scope: Scope): any {
    this.tick(e, scope);
    switch (e.k) {
      case 'int': return e.v;
      case 'float': return new Dbl(e.v);
      case 'bool': return e.v;
      case 'done': return e.v;
      case 'nil': return null;
      case 'str': return e.parts.length === 1 && typeof e.parts[0] === 'string' ? e.parts[0] : e.parts.map((p) => {
        if (typeof p === 'string') return p;
        const v = this.ev(p.e, scope);
        if (!p.format) return describe(this, v);
        const spec = p.format.find((a) => a.label === 'specifier');
        if (spec) return builtinFunction(this, 'String.format', [{ v: this.ev(spec.value, scope) }, { v }]);
        const format = p.format.find((a) => a.label === 'format');
        return describe(this, format ? this.callMethod(v, 'formatted', [{ v: this.ev(format.value, scope) }]) : v);
      }).join('');
      case 'id': return this.ident(e.name, e, scope);
      case 'typeExpr': return new TypeVal(e.type.n);
      case 'array': return e.items.map((x) => copy(this.ev(x, scope)));
      case 'dict': return new Dict(e.items.map(([k, v]) => [this.ev(k, scope), copy(this.ev(v, scope))]));
      case 'tuple': return e.items.length ? new Tuple(e.items.map((x) => copy(this.ev(x.value, scope))), e.items.map((x) => x.label)) : undefined;
      case 'closure': return new Closure(e.params, e.body, scope, e.isAsync);
      case 'keypath': return new KeyPath(e.path, e.root);
      case 'member': {
        if (!e.base) return new Implicit(e.name);
        if (e.base.k === 'id' && e.base.name === 'super') return this.getMember(scope.self!.get(), e.name);
        const base = this.raw(e.base, scope);
        if (base === CHAIN_NIL || (base === null && e.opt)) return CHAIN_NIL;
        if (base === null) this.fail(`Unexpectedly found nil while reading “${e.name}”`, e, scope);
        return this.located(() => this.getMember(base, e.name), e, scope);
      }
      case 'index': {
        const base = this.raw(e.base, scope);
        if (base === CHAIN_NIL || (base === null && e.opt)) return CHAIN_NIL;
        return this.index(base, this.args(e.args, scope), e, scope);
      }
      case 'call': return this.located(() => this.evalCall(e, scope), e, scope);
      case 'force': {
        const v = this.ev(e.x, scope);
        if (v === null) this.fail('Unexpectedly found nil while unwrapping an Optional value', e, scope);
        return v;
      }
      case 'prefix': {
        if (e.op === '&') return new InOut(this.ref(e.x, scope));
        const v = this.ev(e.x, scope);
        if (e.op === '!') return !v;
        if (e.op === '-') return v instanceof Dbl ? new Dbl(-v.v) : isNum(v) ? -v : new Dbl(-num(v));
        if (e.op === '...') return new Range(null, v, true);
        if (e.op === '..<') return new Range(null, v, false);
        if (e.op === '~') return ~num(v);
        return v;
      }
      case 'bin': return this.binary(e.op, e, scope);
      case 'cond': return this.ev(e.c, scope) ? this.ev(e.a, scope) : this.ev(e.b, scope);
      case 'assign': {
        if (e.l.k === 'id' && e.l.name === '_') { this.ev(e.r, scope); return undefined; }
        const ref = this.ref(e.l, scope);
        let v = this.ev(e.r, scope);
        // `name? += "x"` does nothing when the chain is nil.
        if (e.op !== '=' && ref.get() === null) return undefined;
        if (e.op !== '=') v = this.arith(e.op.slice(0, -1), ref.get(), v, e, scope);
        else if (v instanceof Implicit) v = this.coerceLike(v, ref.get());
        else if (typeof v === 'number' && ref.get() instanceof Dbl) v = new Dbl(v);
        this.located(() => ref.set(copy(v)), e, scope);
        return undefined;
      }
      case 'cast': {
        const v = this.ev(e.x, scope);
        if (e.op === 'as') return this.coerce(v, e.type);
        const ok = this.isType(v, e.type);
        if (e.op === 'is') return ok;
        if (!ok && e.op === 'as!') this.fail(`Could not cast value to ${e.type.n}`, e, scope);
        return ok ? v : null;
      }
      case 'try': {
        if (e.mode !== '?') return this.ev(e.x, scope);
        try { return this.ev(e.x, scope); } catch (err) { if (err instanceof Thrown) return null; throw err; }
      }
      case 'await': return this.ev(e.x, scope);
      case 'stmt': return this.stmtValue(e.stmt, scope);
      case 'macro': return undefined;
    }
  }

  private located<T>(f: () => T, node: Span, scope: Scope): T {
    try {
      return f();
    } catch (e) {
      if (e instanceof SwiftError && !e.file) throw new SwiftError(e.message, scope.file, node.s);
      throw e;
    }
  }

  isType(v: any, type: TypeRef): boolean {
    if (v === null) return type.n === 'Optional';
    if (type.n === 'Any' || type.n === 'AnyObject') return true;
    if (type.n === 'Optional') return this.isType(v, type.a![0]);
    return this.names(v).some((n) => this.conforms(n, type.n)) || (DOUBLE_TYPES.has(type.n) && v instanceof Dbl);
  }

  private ident(name: string, node: Span, scope: Scope): any {
    if (name === 'self') return scope.self ? scope.self.get() : scope.type ? new TypeVal(scope.type) : undefined;
    if (name === 'Self' && scope.type) return new TypeVal(scope.type);
    const cell = scope.find(name);
    const isGlobal = cell !== undefined && cell === this.globals.vars.get(name);
    if (cell && !isGlobal) return cell.get();
    if (name[0] === '$' && name.length > 1) {
      const n = name.slice(1);
      const local = scope.find(n);
      if (local?.ref instanceof Binding) return local.ref;
      const self = scope.self?.get();
      if (self instanceof Struct || self instanceof Obj) {
        const d = this.storedDecl(self.t, n);
        if (this.wrapperOf(d)) return this.getMember(self.f[n], 'projectedValue');
        const direct = d?.attrs.some((a) => a.name === 'Binding') && self.f[n];
        if (direct instanceof Binding) return direct;
        return new Binding(() => this.getMember(self, n), (v) => this.setMember(self, n, v));
      }
      if (local) return new Binding(() => local.get(), (v) => { local.set(v); this.host.changed(); });
    }
    if (this.selfHas(scope, name)) return this.getMember(scope.self!.get(), name);
    if (cell) return cell.get();
    if (scope.type) {
      const v = this.info(scope.type) ? this.staticMember(scope.type, name, null) : MISSING;
      if (v !== MISSING && v !== undefined && !/^[A-Z]/.test(name)) return v;
    }
    if (this.funcs.has(name)) return bound((args) => this.callGlobal(name, args));
    if (/^[A-Z]/.test(name)) return new TypeVal(name);
    const f = builtinFunction(this, name, null);
    if (f !== MISSING) return f;
    return this.fail(`Cannot find “${name}” in scope`, node, scope);
  }

  private callGlobal(name: string, args: CallArg[]): any {
    const fn = pick(this.funcs.get(name)!, args);
    if (!fn) throw new SwiftError(`No version of ${name} accepts these arguments`);
    return this.invoke(fn, args, new Scope(this.globals, this.funcFile.get(fn)));
  }

  /** Arguments of a call. Literals that `callee` would localize are looked up in the String Catalog. */
  args(list: Arg[], scope: Scope, callee?: string): CallArg[] {
    const lookup = callee !== undefined && this.hasStrings && !this.types.has(callee);
    return list.map((a, i) => ({ label: a.label, v: lookup && ((i === 0 && !a.label && LOCALIZED.has(callee)) || (a.label && LOCALIZED_LABELS.has(a.label))) ? this.localized(a.value, scope) : this.ev(a.value, scope) }));
  }
  private strings: Strings = {};
  private hasStrings = false;
  setStrings(s: Strings) { this.strings = s; this.hasStrings = Object.keys(s).length > 0; }
  private localized(e: Expr, scope: Scope): any {
    if (e.k === 'cond') return this.localized(this.ev(e.c, scope) ? e.a : e.b, scope);
    if (e.k !== 'str') return this.ev(e, scope);
    const values = e.parts.flatMap((p) => {
      if (typeof p === 'string') return [];
      // `\(n, specifier:)` and `\(n, format:)` format the value; plain numbers also choose the plural form.
      const v = this.ev(p.e, scope);
      return [{ text: p.format ? this.raw({ ...e, parts: [p] }, scope) : isNum(v) ? builtinMethod(this, v, 'formatted', []) : describe(this, v), number: isNum(v) ? num(v) : undefined }];
    });
    return translate(this.strings, keyOf(e), this.locale, values) ?? this.raw(e, scope);
  }

  private evalCall(e: Expr & { k: 'call' }, scope: Scope): any {
    const fn = e.fn;
    if (fn.k === 'member') {
      if (!fn.base) return new Implicit(fn.name, this.args(e.args, scope));
      if (fn.base.k === 'id' && fn.base.name === 'super') return this.superCall(fn.name, this.args(e.args, scope), scope);
      const base = this.raw(fn.base, scope);
      if (base === CHAIN_NIL || (base === null && fn.opt)) return CHAIN_NIL;
      if (base === null && (fn.name === 'map' || fn.name === 'flatMap')) return null;
      if (base === null) this.fail(`Unexpectedly found nil while calling “${fn.name}”`, e, scope);
      const args = this.args(e.args, scope, base instanceof Node || base instanceof Struct ? fn.name : undefined);
      // Only value types need a reference, so mutations reach their storage.
      const needsRef = !(base instanceof Node) && !(base instanceof TypeVal) && !(base instanceof Obj);
      const span = { s: e.s, z: e.z };
      return this.callMethod(base, fn.name, args, needsRef && isLvalue(fn.base) ? this.ref(fn.base, scope) : undefined, span, scope.file);
    }
    if (fn.k === 'typeExpr') return this.construct(fn.type.n, this.args(e.args, scope), scope, e);
    if (fn.k === 'id') {
      const name = fn.name;
      const cell = scope.find(name);
      if (!cell) {
        const self = scope.self?.get();
        if (self !== undefined && self !== null) {
          const names = this.names(self);
          const has = this.lineageHasMethod(names, name);
          if (has || ((self instanceof Struct || self instanceof Obj) && this.storedDecl(self.t, name))) return this.callMethod(self, name, this.args(e.args, scope), scope.self, e, scope.file);
          if (!/^[A-Z]/.test(name) && !this.funcs.has(name) && !(self instanceof Struct || self instanceof Obj || self instanceof Node)) {
            const r = builtinMethod(this, self, name, this.args(e.args, scope), scope.self);
            if (r !== MISSING) return r;
          }
        }
        if (scope.type && this.info(scope.type)?.staticMethods.has(name)) return this.staticMember(scope.type, name, this.args(e.args, scope));
        if (this.funcs.has(name)) return this.callGlobal(name, this.args(e.args, scope));
        if (name === 'Self' && scope.type) return this.construct(scope.type, this.args(e.args, scope), scope, e);
        if (/^[A-Z]/.test(name) && name !== 'NSLocalizedString') return this.construct(name, this.args(e.args, scope, name), scope, e);
        const r = builtinFunction(this, name, this.args(e.args, scope, name));
        if (r !== MISSING) return r;
        if (this.isView(self)) return this.callMethod(self, name, this.args(e.args, scope), undefined, e, scope.file);
      }
    }
    const f = this.raw(fn, scope);
    if (f === CHAIN_NIL || (f === null && e.opt)) return CHAIN_NIL;
    return this.call(f, this.args(e.args, scope));
  }
  private lineageHasMethod(names: string[], name: string) {
    for (const t of this.lineage(names)) if (t.methods.has(name)) return true;
    return false;
  }
  private superCall(name: string, args: CallArg[], scope: Scope): any {
    const parent = this.info(scope.type ?? '')?.inherits.map((i) => this.info(i)).find((i) => i?.kind === 'class');
    const fn = parent && [...this.lineage([parent.name])].map((t) => t.methods.get(name) && pick(t.methods.get(name)!, args)).find(Boolean);
    if (!fn) return undefined;
    const s = this.typeScope(parent!);
    s.self = scope.self;
    return this.invoke(fn, args, s);
  }

  private binary(op: string, e: Expr & { k: 'bin' }, scope: Scope): any {
    if (op === '&&') return this.ev(e.l, scope) && this.ev(e.r, scope);
    if (op === '||') return this.ev(e.l, scope) || this.ev(e.r, scope);
    const l = this.ev(e.l, scope);
    if (op === '??') return l === null || l === undefined ? this.ev(e.r, scope) : l;
    return this.arith(op, l, this.ev(e.r, scope), e, scope);
  }

  arith(op: string, l: any, r: any, node: Span, scope: Scope): any {
    if (op === '...' || op === '..<') return new Range(l, r, op === '...');
    // Comparing with nil never reaches the type's own `==`.
    if ((op === '==' || op === '!=') && (l === null || r === null)) return (l === r) === (op === '==');
    const custom = (l instanceof Struct || r instanceof Struct || l instanceof EnumVal || l instanceof Obj) && this.operator(op, l, r);
    if (custom) return custom.v;
    switch (op) {
      case '==': return eq(this.coerceLike(l, r), this.coerceLike(r, l));
      case '!=': return !this.arith('==', l, r, node, scope);
      case '===': return l === r;
      case '!==': return l !== r;
      case '<': return compare(this, l, r) < 0;
      case '>': return compare(this, l, r) > 0;
      case '<=': return compare(this, l, r) <= 0;
      case '>=': return compare(this, l, r) >= 0;
    }
    if (op === '+') {
      if (typeof l === 'string' && typeof r === 'string') return l + r;
      if (Array.isArray(l)) return [...l, ...iterate(this, r)];
      if (l instanceof Node && r instanceof Node) return new Node('_TextConcat', [{ v: l }, { v: r }], undefined, node, scope.file);
    }
    const a = num(l);
    const b = num(r);
    if (!isNum(l) && !(l instanceof Implicit) || !isNum(r) && !(r instanceof Implicit)) {
      const d = builtinMethod(this, l, `operator${op}`, [{ v: r }]);
      if (d !== MISSING) return d;
      this.fail(`Cannot apply “${op}” to ${typeNames(l)[0]} and ${typeNames(r)[0]}`, node, scope);
    }
    const fractional = (v: any) => v instanceof Dbl || (v instanceof Implicit && (v.name === 'pi' || v.name === 'infinity'));
    const float = fractional(l) || fractional(r);
    let v: number;
    switch (op) {
      case '+': case '&+': v = a + b; break;
      case '-': case '&-': v = a - b; break;
      case '*': case '&*': v = a * b; break;
      case '/':
        if (!float && b === 0) this.fail('Division by zero', node, scope);
        v = float ? a / b : Math.trunc(a / b);
        break;
      case '%':
        if (b === 0) this.fail('Division by zero in remainder operation', node, scope);
        v = a % b;
        break;
      case '&': v = a & b; break;
      case '|': v = a | b; break;
      case '^': v = a ^ b; break;
      case '<<': v = a << b; break;
      case '>>': v = a >> b; break;
      default: return this.fail(`The “${op}” operator is not supported`, node, scope);
    }
    if (!float && !Number.isSafeInteger(v)) this.fail('Arithmetic overflow', node, scope);
    const dec = (l instanceof Dbl && l.dec) || (r instanceof Dbl && r.dec);
    return float ? new Dbl(dec ? Number(v.toPrecision(15)) : v, dec) : v;
  }
  private operator(op: string, l: any, r: any): { v: any } | null {
    const names = [...this.names(l ?? r), ...this.names(r ?? l)];
    for (const t of this.lineage(names)) {
      const f = t.staticMethods.get(op)?.find((x) => x.params.length === 2 && x.body);
      if (f) return { v: this.invoke(f, [l, r].map((v, i) => ({ label: f.params[i].label, v })), this.typeScope(t)) };
    }
    if (op === '>' || op === '<=' || op === '>=') {
      const less = op === '<=' ? this.operator('<', r, l) : op === '>' ? this.operator('<', r, l) : this.operator('<', l, r);
      if (less) return { v: op === '>' ? less.v : !less.v };
    }
    return null;
  }

  // MARK: Statements

  /** iOS release being previewed. Each one stands for its latest update, so 18 passes a check for 18.4. */
  ios = 26;
  /** Language and region used for translations, numbers and dates. */
  locale = 'en-US';
  private available(c: Condition & { k: 'avail' }): boolean { return (c.ios === undefined || Math.floor(c.ios) <= this.ios) !== c.not; }

  private conds(list: Condition[], scope: Scope): boolean {
    for (const c of list) {
      if (c.k === 'avail') { if (!this.available(c)) return false; continue; }
      if (c.k === 'expr') { if (!this.ev(c.e, scope)) return false; }
      else if (c.k === 'let') {
        const v = this.ev(c.e, scope);
        if (v === null || v === undefined) return false;
        scope.def(c.name, copy(v));
      } else if (!this.match(c.p, this.ev(c.e, scope), scope)) return false;
    }
    return true;
  }

  match(p: Pattern, v: any, scope: Scope): boolean {
    switch (p.k) {
      case 'any': return true;
      case 'bind': scope.def(p.name, copy(v)); return true;
      case 'some': return v !== null && this.match(p.p, v, scope);
      case 'is': return this.isType(v, p.type) && (!p.p || this.match(p.p, v, scope));
      case 'tuple': return v instanceof Tuple && p.items.every((x, i) => this.match(x, v.items[i], scope));
      case 'expr': {
        const x = this.ev(p.e, scope);
        if (x instanceof Range && isNum(v)) {
          const n = num(v);
          return (x.lo === null || n >= num(x.lo)) && (x.hi === null || (x.closed ? n <= num(x.hi) : n < num(x.hi)));
        }
        return eq(this.coerceLike(x, v), v);
      }
      case 'case': {
        if (v === null) return p.name === 'none';
        if (p.name === 'some' && p.args && !(v instanceof EnumVal)) return this.match(p.args[0].p, v, scope);
        if (v instanceof Tuple && v.labels[0] === '$result') return v.labels[1] === p.name && (!p.args || this.match(p.args[0].p, v.items[0], scope));
        if (v instanceof EnumVal && this.info(v.t)?.cases.some((c) => c.name === p.name)) {
          if (v.name !== p.name) return false;
          if (!p.args) return true;
          if (p.args.length === 1 && v.args.length > 1) return this.match(p.args[0].p, new Tuple(v.args.map((a) => a.v), v.args.map((a) => a.label)), scope);
          return p.args.every((a, i) => this.match(a.p, v.args[i]?.v ?? null, scope));
        }
        if (v instanceof Implicit) return v.name === p.name && (!p.args || p.args.every((a, i) => this.match(a.p, v.args?.[i]?.v ?? null, scope)));
        return eq(this.coerceLike(new Implicit(p.name), v), v);
      }
    }
  }

  private chooseIf(st: Stmt & { k: 'if' }, scope: Scope) {
    const inner = new Scope(scope);
    if (this.conds(st.conds, inner)) return { body: st.then, scope: inner, key: 'T' };
    return st.else ? { body: st.else, scope: new Scope(scope), key: 'F' } : null;
  }
  private chooseCase(st: Stmt & { k: 'switch' }, scope: Scope) {
    const v = this.ev(st.e, scope);
    for (let i = 0; i < st.cases.length; i++) {
      const c = st.cases[i];
      const inner = new Scope(scope);
      if (!c.patterns || c.patterns.some((x) => this.match(x.p, v, inner) && (!x.where || this.ev(x.where, inner)))) return { body: c.body, scope: inner, key: String(i), index: i };
    }
    return null;
  }

  /** Executes statements. With `out`, view expressions are collected as a view builder would. */
  exec(body: Stmt[], scope: Scope, out?: Node[]): Signal {
    const defers: Stmt[][] = [];
    try {
      for (let i = 0; i < body.length; i++) {
        const r = this.stmt(body[i], scope, defers, out, i);
        if (r) return r;
      }
      return undefined;
    } finally {
      for (const d of defers.reverse()) this.exec(d, new Scope(scope));
    }
  }

  private emit(out: Node[], nodes: Node[], key: string) {
    if (nodes.length === 1 && !nodes[0].key) { nodes[0].key = key; out.push(nodes[0]); return; }
    const g = new Node('Group', nodes.map((v) => ({ v })));
    g.key = key;
    out.push(g);
  }

  private stmt(st: Stmt, scope: Scope, defers: Stmt[][], out: Node[] | undefined, i: number): Signal {
    this.tick(st, scope);
    const branch = (b: { body: Stmt[]; scope: Scope; key: string } | null): Signal => {
      if (!b) return undefined;
      if (!out) return this.exec(b.body, b.scope);
      const nodes: Node[] = [];
      const r = this.exec(b.body, b.scope, nodes);
      if (!r) { const g = new Node('Group', nodes.map((v) => ({ v }))); g.key = `${i}${b.key}`; out.push(g); }
      return r;
    };
    switch (st.k) {
      case 'expr': {
        const v = this.ev(st.e, scope);
        if (out && v !== undefined && v !== null && (this.isView(v) || Array.isArray(v) || v instanceof Implicit)) this.emit(out, this.toNodes(v), String(i));
        return undefined;
      }
      case 'decl': this.localDecl(st.d, scope); return undefined;
      case 'if': return branch(this.chooseIf(st, scope));
      case 'guard': return this.conds(st.conds, scope) ? undefined : this.exec(st.else, new Scope(scope));
      case 'switch': {
        let b = this.chooseCase(st, scope);
        let r = branch(b);
        while (r === 'fallthrough' && b && b.index + 1 < st.cases.length) {
          b = { ...b, index: b.index + 1, body: st.cases[b.index + 1].body };
          r = branch(b);
        }
        return r === 'break' ? undefined : r;
      }
      case 'for': {
        for (const v of iterate(this, this.ev(st.seq, scope))) {
          const inner = new Scope(scope);
          if (!this.match(st.p, v, inner) || (st.where && !this.ev(st.where, inner))) continue;
          const r = this.exec(st.body, inner);
          if (r === 'break') break;
          if (isRet(r)) return r;
        }
        return undefined;
      }
      case 'while':
        for (;;) {
          const inner = new Scope(scope);
          if (!this.conds(st.conds, inner)) return undefined;
          const r = this.exec(st.body, inner);
          if (r === 'break') return undefined;
          if (isRet(r)) return r;
        }
      case 'repeat':
        do {
          const r = this.exec(st.body, new Scope(scope));
          if (r === 'break') return undefined;
          if (isRet(r)) return r;
        } while (this.ev(st.cond, scope));
        return undefined;
      case 'do':
        try {
          return this.exec(st.body, new Scope(scope), out);
        } catch (e) {
          return this.exec(this.catchBody(st, e, scope).body, this.caught!, out);
        }
      case 'return': return { ret: st.e ? this.ev(st.e, scope) : undefined };
      case 'throw': throw new Thrown(this.ev(st.e, scope));
      case 'defer': defers.push(st.body); return undefined;
      case 'break': return 'break';
      case 'continue': return 'continue';
      case 'fallthrough': return 'fallthrough';
    }
  }
  private caught: Scope | undefined;
  private catchBody(st: Stmt & { k: 'do' }, e: unknown, scope: Scope) {
    if (e instanceof Thrown) {
      for (const c of st.catches) {
        const inner = new Scope(scope);
        inner.def('error', e.value);
        if (!c.p || this.match(c.p, e.value, inner)) { this.caught = inner; return c; }
      }
    }
    throw e;
  }

  private localDecl(d: import('./ast').Decl, scope: Scope) {
    if (d.k === 'var') this.defineVar(d, d.init ? this.ev(d.init, scope) : null, scope);
    else if (d.k === 'func') {
      const c = bound((args) => this.invoke(d, args, scope));
      scope.def(d.name, c);
    } else if (d.k === 'type') this.addType(d, scope.file);
  }
  private defineVar(d: VarDecl, v: any, scope: Scope) {
    if (d.names) d.names.forEach((n, i) => n !== '_' && scope.def(n, (v as Tuple).items[i]));
    else if (d.get) scope.def(d.name, new Cell(undefined, { get: () => this.runGetter(d.get!, scope, d.type), set() {} }));
    else if (v instanceof Binding) scope.def(d.name, v);
    else scope.def(d.name, copy(this.coerce(v, d.type)));
  }

  // MARK: Async

  // Async code runs through these variants so `await` can suspend. Statements without
  // `await` use the synchronous interpreter.

  async callAsync(fn: Closure, args: CallArg[]): Promise<any> {
    const scope = this.closureScope(fn, args);
    if (fn.body.length === 1 && fn.body[0].k === 'expr') return this.evAsync(fn.body[0].e, scope);
    const r = await this.execAsync(fn.body, scope);
    return isRet(r) ? r.ret : undefined;
  }

  async execAsync(body: Stmt[], scope: Scope): Promise<Signal> {
    const defers: Stmt[][] = [];
    try {
      for (const st of body) {
        const r = hasAwait(st) ? await this.stmtAsync(st, scope) : this.stmt(st, scope, defers, undefined, 0);
        if (r) return r;
      }
      return undefined;
    } finally {
      for (const d of defers.reverse()) this.exec(d, new Scope(scope));
    }
  }

  private async condsAsync(list: Condition[], scope: Scope): Promise<boolean> {
    for (const c of list) {
      if (c.k === 'avail') { if (!this.available(c)) return false; continue; }
      const v = await this.evAsync(c.e, scope);
      if (c.k === 'expr' ? !v : c.k === 'let' ? v === null || v === undefined : !this.match(c.p, v, scope)) return false;
      if (c.k === 'let') scope.def(c.name, v);
    }
    return true;
  }

  private async stmtAsync(st: Stmt, scope: Scope): Promise<Signal> {
    switch (st.k) {
      case 'expr': await this.evAsync(st.e, scope); return undefined;
      case 'decl': if (st.d.k === 'var' && st.d.init) this.defineVar(st.d, await this.evAsync(st.d.init, scope), scope); else this.localDecl(st.d, scope); return undefined;
      case 'return': return { ret: st.e ? await this.evAsync(st.e, scope) : undefined };
      case 'if': {
        const inner = new Scope(scope);
        if (await this.condsAsync(st.conds, inner)) return this.execAsync(st.then, inner);
        return st.else ? this.execAsync(st.else, new Scope(scope)) : undefined;
      }
      case 'guard': return (await this.condsAsync(st.conds, scope)) ? undefined : this.execAsync(st.else, new Scope(scope));
      case 'switch': {
        let choice = st;
        if (hasAwait(st.e)) {
          // `switch await …` waits for the value, then matches it.
          scope = new Scope(scope);
          scope.def('#switch', await this.evAsync(st.e, scope));
          choice = { ...st, e: { k: 'id', name: '#switch', s: st.e.s, z: st.e.z } };
        }
        const b = this.chooseCase(choice, scope);
        const r = b ? await this.execAsync(b.body, b.scope) : undefined;
        return r === 'break' ? undefined : r;
      }
      case 'while':
        for (;;) {
          const inner = new Scope(scope);
          if (!(await this.condsAsync(st.conds, inner))) return undefined;
          const r = await this.execAsync(st.body, inner);
          if (r === 'break') return undefined;
          if (isRet(r)) return r;
        }
      case 'for': {
        const seq = await this.evAsync(st.seq, scope);
        // Sequences that never end, such as Transaction.updates, deliver values as they happen.
        for await (const v of seq?.[Symbol.asyncIterator] ? (seq as AsyncIterable<any>) : iterate(this, seq)) {
          this.resetBudget();
          const inner = new Scope(scope);
          if (!this.match(st.p, v, inner) || (st.where && !this.ev(st.where, inner))) continue;
          const r = await this.execAsync(st.body, inner);
          if (r === 'break') break;
          if (isRet(r)) return r;
        }
        return undefined;
      }
      case 'do':
        try {
          return await this.execAsync(st.body, new Scope(scope));
        } catch (e) {
          const c = this.catchBody(st, e, scope);
          return this.execAsync(c.body, this.caught!);
        }
      default: return this.stmt(st, scope, [], undefined, 0);
    }
  }

  /** Evaluates an awaited expression step by step, so `await load().first` waits before reading `first`. */
  private async chain(e: Expr, scope: Scope): Promise<any> {
    if (e.k === 'force') return this.ev({ ...e, x: await this.settled(e.x, scope) } as Expr, scope);
    if (e.k === 'try') return e.mode === '?' ? this.chain(e.x, scope).catch((err) => { if (err instanceof Thrown) return null; throw err; }) : this.chain(e.x, scope);
    if ((e.k === 'member' || e.k === 'index') && e.base) return this.ev({ ...e, base: await this.settled(e.base, scope) } as Expr, scope);
    if (e.k === 'bin' && e.op === '??') return (await this.chain(e.l, scope)) ?? this.chain(e.r, scope);
    if (e.k === 'bin' && e.op !== '&&' && e.op !== '||') return this.ev({ ...e, l: await this.settled(e.l, scope), r: await this.settled(e.r, scope) }, scope);
    if (e.k === 'call') {
      const args: Arg[] = [];
      for (const a of e.args) args.push({ ...a, value: await this.settled(a.value, scope) });
      return this.ev({ ...e, args, fn: e.fn.k === 'member' && e.fn.base ? { ...e.fn, base: await this.settled(e.fn.base, scope) } : e.fn }, scope);
    }
    return this.ev(e, scope);
  }
  /** The same expression, with any call inside it already run and its result waited for. */
  private async settled(e: Expr, scope: Scope): Promise<Expr> {
    for (let x: Expr | null = e; ; x = x.k === 'member' || x.k === 'index' ? x.base : x.k === 'force' ? x.x : null) {
      if (!x) return e;
      if (x.k === 'call') break;
    }
    return { k: 'done', v: await this.chain(e, scope), s: e.s, z: e.z };
  }
  private async evAsync(e: Expr, scope: Scope): Promise<any> {
    if (!hasAwait(e)) return this.ev(e, scope);
    switch (e.k) {
      case 'await': {
        const v = await (hasAwait(e.x) ? this.evAsync(e.x, scope) : this.chain(e.x, scope));
        this.steps = 0;
        this.depth = 0;
        return v;
      }
      case 'try':
        if (e.mode !== '?') return this.evAsync(e.x, scope);
        try { return await this.evAsync(e.x, scope); } catch (err) { if (err instanceof Thrown) return null; throw err; }
      case 'assign': {
        const v = await this.evAsync(e.r, scope);
        const ref = this.ref(e.l, scope);
        ref.set(copy(e.op === '=' ? v : this.arith(e.op.slice(0, -1), ref.get(), v, e, scope)));
        return undefined;
      }
      case 'cond': return (await this.evAsync(e.c, scope)) ? this.evAsync(e.a, scope) : this.evAsync(e.b, scope);
      case 'bin':
        if (e.op === '??') return (await this.evAsync(e.l, scope)) ?? this.evAsync(e.r, scope);
        if (e.op === '&&') return (await this.evAsync(e.l, scope)) && this.evAsync(e.r, scope);
        if (e.op === '||') return (await this.evAsync(e.l, scope)) || this.evAsync(e.r, scope);
        return this.arith(e.op, await this.evAsync(e.l, scope), await this.evAsync(e.r, scope), e, scope);
      case 'tuple': return new Tuple(await Promise.all(e.items.map((x) => this.evAsync(x.value, scope))), e.items.map((x) => x.label));
      case 'array': return Promise.all(e.items.map((x) => this.evAsync(x, scope)));
      case 'member': return e.base ? this.getMember(await this.evAsync(e.base, scope), e.name) : this.ev(e, scope);
      case 'call': {
        const inner = new Scope(scope);
        // Evaluate awaited arguments first, then run the call with their results in place.
        const args = await Promise.all(e.args.map(async (a, i) => {
          if (!hasAwait(a.value)) return a;
          inner.def(`#${i}`, await this.evAsync(a.value, scope));
          return { label: a.label, value: { k: 'id' as const, name: `#${i}`, s: a.value.s, z: a.value.z } };
        }));
        let fn = e.fn;
        if (fn.k === 'member' && fn.base && hasAwait(fn.base)) {
          inner.def('#base', await this.evAsync(fn.base, scope));
          fn = { ...fn, base: { k: 'id', name: '#base', s: fn.s, z: fn.z } };
        }
        return this.ev({ ...e, fn, args }, inner);
      }
      default: return this.ev(e, scope);
    }
  }
}

// MARK: Helpers

const isRet = (s: Signal): s is { ret: any } => typeof s === 'object';
const isLvalue = (e: Expr): boolean => e.k === 'id' ? !/^[A-Z]/.test(e.name) : e.k === 'member' ? e.base !== null && isLvalue(e.base) : e.k === 'index' ? isLvalue(e.base) : e.k === 'force' && isLvalue(e.x);
const isFunctionType = (d: VarDecl): boolean => d.type?.n === 'Function' || (d.type?.n === 'Optional' && d.type.a?.[0].n === 'Function') || d.attrs.some((a) => a.name === 'ViewBuilder');
const force = (v: any) => (v instanceof Lazy ? v.make() : v);
const group = (nodes: Node[]) => (nodes.length === 1 ? nodes[0] : new Node('Group', nodes.map((v) => ({ v }))));
const hashOf = (d: Dict, k: any) => [...d.m].find(([, [x]]) => eq(x, k))?.[0] ?? '';
const bound = (f: (args: CallArg[]) => any) => {
  const c = new Closure(null, [], new Scope(null));
  c.native = f;
  return c;
};
function push<K, V>(m: Map<K, V[]>, k: K, v: V) {
  const l = m.get(k);
  if (l) l.push(v); else m.set(k, [v]);
}

const awaitCache = new WeakMap<object, boolean>();
/** True when the node contains an `await` outside nested closures and functions. */
/** The simulated StoreKit, without types the app declares itself. */
function storeKit(files: SourceFile[]): SourceFile {
  const own = new Set(files.flatMap((f) => f.decls.flatMap((d) => (d.k === 'type' && d.kind !== 'extension' ? [d.name] : []))));
  const source = storeKitSource();
  return own.size && source.decls.some((d) => d.k === 'type' && own.has(d.name)) ? { ...source, decls: source.decls.filter((d) => d.k !== 'type' || !own.has(d.name)) } : source;
}

function hasAwait(n: any): boolean {
  if (!n || typeof n !== 'object') return false;
  let r = awaitCache.get(n);
  if (r === undefined) {
    r = n.k === 'await' || n.isAwait === true || (n.k !== 'closure' && n.k !== 'func' && n.k !== 'type' && Object.values(n).some(hasAwait));
    awaitCache.set(n, r);
  }
  return r;
}

/** Matches call arguments to parameters, or returns null when they do not fit. */
function matchArgs(params: Param[], args: CallArg[]): (CallArg | CallArg[] | undefined)[] | null {
  const out: (CallArg | CallArg[] | undefined)[] = params.map((p) => (p.variadic ? [] : undefined));
  let pi = 0;
  for (let ai = 0; ai < args.length; ai++) {
    const a = args[ai];
    if (a.label === '{}') {
      while (pi < params.length && !acceptsClosure(params[pi])) pi++;
      if (pi >= params.length) return null;
      out[pi++] = a;
      continue;
    }
    for (;;) {
      const p = params[pi];
      if (!p) return null;
      if (p.variadic && (out[pi] as CallArg[]).length > 0 && a.label === undefined) break;
      if (p.label === a.label) break;
      if (!p.def && !p.variadic && !(acceptsClosure(p) && p.type?.n === 'Optional')) return null;
      pi++;
    }
    if (params[pi].variadic) (out[pi] as CallArg[]).push(a);
    else out[pi++] = a;
  }
  return params.every((p, i) => out[i] !== undefined || p.def) ? out : null;
}
const acceptsClosure = (p: Param) => p.type?.n === 'Function' || (p.type?.n === 'Optional' && p.type.a?.[0].n === 'Function') || Boolean(p.attrs?.includes('ViewBuilder'));

function pick(list: FuncDecl[], args: CallArg[] | null): FuncDecl | undefined {
  if (!args) return list[0];
  const fits = list.filter((f) => matchArgs(f.params, args));
  if (fits.length < 2) return fits[0];
  // Prefer the overload whose parameter types look like the arguments.
  const score = (f: FuncDecl) => f.params.reduce((n, p, i) => n + (args[i] && typeNames(args[i].v).includes(p.type?.n ?? '') ? 1 : 0), 0);
  return fits.reduce((a, b) => (score(b) > score(a) ? b : a));
}

export function compare(interp: Interp, l: any, r: any): number {
  if (typeof l === 'string' && typeof r === 'string') return l < r ? -1 : l > r ? 1 : 0;
  if (Array.isArray(l) && Array.isArray(r)) {
    for (let i = 0; i < Math.min(l.length, r.length); i++) { const c = compare(interp, l[i], r[i]); if (c) return c; }
    return l.length - r.length;
  }
  if (l instanceof Tuple && r instanceof Tuple) return compare(interp, l.items, r.items);
  if (l instanceof EnumVal && r instanceof EnumVal) {
    const order = interp.info(l.t)!.cases.map((c) => c.name);
    return order.indexOf(l.name) - order.indexOf(r.name);
  }
  if (l?.ms !== undefined) return l.ms - r.ms;
  if (l instanceof Struct) {
    const z = { s: 0, z: 0 };
    const scope = new Scope(null);
    if (interp.info(l.t)?.staticMethods.has('<')) return interp.arith('<', l, r, z, scope) ? -1 : interp.arith('<', r, l, z, scope) ? 1 : 0;
  }
  return num(l) - num(r);
}
