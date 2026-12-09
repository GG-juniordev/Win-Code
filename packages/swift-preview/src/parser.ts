import type { Arg, Attr, Condition, Decl, Expr, FuncDecl, Param, Pattern, SourceFile, Stmt, StrPart, SwitchCase, TypeDecl, TypeRef, VarDecl } from './ast';
import { lex, SwiftSyntaxError, type Token } from './lexer';

export { SwiftSyntaxError } from './lexer';

const PREC: Record<string, number> = {
  '||': 2, '&&': 3,
  '==': 4, '!=': 4, '===': 4, '!==': 4, '<': 4, '>': 4, '<=': 4, '>=': 4,
  '??': 5, is: 6, as: 6, '...': 7, '..<': 7,
  '+': 8, '-': 8, '|': 8, '^': 8, '&+': 8, '&-': 8,
  '*': 9, '/': 9, '%': 9, '&': 9, '&*': 9, '<<': 10, '>>': 10,
};
const ASSIGN = new Set(['=', '+=', '-=', '*=', '/=', '%=', '&=', '|=', '^=']);
const MODIFIERS = new Set([
  'public', 'private', 'internal', 'fileprivate', 'open', 'package', 'static', 'final', 'lazy', 'override', 'mutating', 'nonmutating',
  'required', 'convenience', 'weak', 'unowned', 'indirect', 'nonisolated', 'isolated', 'dynamic', 'optional', 'prefix', 'postfix', 'infix', 'consuming', 'borrowing',
]);
const DECL = new Set(['let', 'var', 'func', 'struct', 'class', 'enum', 'protocol', 'extension', 'actor', 'import', 'typealias', 'init', 'deinit', 'subscript', 'case', 'associatedtype', 'operator', 'precedencegroup']);

const MODULES = new Set(['Swift', 'SwiftUI', 'Foundation', 'StoreKit', 'Combine', 'Observation', 'SwiftData', 'UIKit']);

export function parseSwift(path: string, source: string): SourceFile {
  return new Parser(source).file(path);
}

class Parser {
  private toks: Token[];
  private p = 0;
  /** False inside `if`/`for`/`switch` headers, where `{` opens the body. */
  private trailing = true;

  constructor(private src: string, from = 0, to = src.length) {
    this.toks = lex(src, from, to);
  }

  // MARK: Token helpers

  private get t() { return this.toks[this.p]; }
  private peek(n = 1) { return this.toks[Math.min(this.p + n, this.toks.length - 1)]; }
  private get end() { return this.p > 0 ? this.toks[this.p - 1].e : 0; }
  private is(v: string, tok = this.t) { return tok.v === v && tok.t !== 'str' && !tok.quoted; }
  private eat(v: string) {
    if (!this.is(v)) return false;
    this.p++;
    return true;
  }
  private expect(v: string) {
    if (!this.eat(v)) this.fail(`Expected “${v}”${this.t.t === 'eof' ? ' before the end of the file' : ` but found “${this.t.v}”`}`);
  }
  private fail(message: string): never { throw new SwiftSyntaxError(message, this.t.s); }
  private ident(): string {
    if (this.t.t !== 'id') this.fail(`Expected a name but found “${this.t.v}”`);
    return this.toks[this.p++].v;
  }
  private withTrailing<T>(allowed: boolean, f: () => T): T {
    const saved = this.trailing;
    this.trailing = allowed;
    try { return f(); } finally { this.trailing = saved; }
  }
  private attempt<T>(f: () => T | null): T | null {
    const saved = this.p;
    const trailing = this.trailing;
    try {
      const r = f();
      if (r !== null) return r;
    } catch (e) {
      if (!(e instanceof SwiftSyntaxError)) throw e;
    }
    this.p = saved;
    this.trailing = trailing;
    return null;
  }
  /** Splits a token such as `>>` or `?>` so generic lists can close. */
  private eatClose() {
    if (this.t.t === 'op' && this.t.v.startsWith('>')) {
      if (this.t.v.length === 1) this.p++;
      else this.toks[this.p] = { ...this.t, v: this.t.v.slice(1), s: this.t.s + 1 };
      return true;
    }
    return false;
  }

  // MARK: File and statements

  file(path: string): SourceFile {
    const decls: Decl[] = [];
    const stmts: Stmt[] = [];
    while (this.t.t !== 'eof') {
      if (this.eat(';')) continue;
      const st = this.stmt();
      if (st.k === 'decl' && st.d.k !== 'var') decls.push(st.d);
      else if (st.k === 'decl') { decls.push(st.d); stmts.push(st); }
      else if (st.k === 'expr' && st.e.k === 'macro') decls.push({ k: 'macro', name: st.e.name, args: st.e.args, s: st.s, z: st.e.z });
      else stmts.push(st);
    }
    return { path, decls, stmts };
  }

  private block(): Stmt[] {
    this.expect('{');
    return this.withTrailing(true, () => this.blockRest());
  }
  private blockRest(): Stmt[] {
    const out: Stmt[] = [];
    while (!this.is('}')) {
      if (this.t.t === 'eof') this.fail('Expected “}” before the end of the file');
      if (this.eat(';')) continue;
      out.push(this.stmt());
    }
    this.p++;
    return out;
  }

  /** Skips `#if` directives, keeping the first branch. */
  private directive(): boolean {
    if (!this.is('#')) return false;
    const name = this.peek().v;
    const skipLine = () => { this.p++; while (!this.t.nl && this.t.t !== 'eof') this.p++; };
    if (name === 'if' || name === 'endif') { skipLine(); return true; }
    if (name === 'else' || name === 'elseif') {
      let depth = 0;
      for (;;) {
        skipLine();
        while (!(this.is('#') && ['if', 'endif'].includes(this.peek().v)) && this.t.t !== 'eof') this.p++;
        if (this.t.t === 'eof') return true;
        if (this.peek().v === 'if') depth++;
        else if (depth-- === 0) { skipLine(); return true; }
      }
    }
    return false;
  }

  private stmt(): Stmt {
    while (this.directive()) if (this.is('}') || this.t.t === 'eof') return { k: 'expr', e: { k: 'tuple', items: [], s: this.t.s, z: this.t.s }, s: this.t.s, z: this.t.s };
    const s = this.t.s;
    const done = <T extends object>(x: T) => ({ ...x, s, z: this.end }) as T & { s: number; z: number };
    if (this.isDeclStart()) return done({ k: 'decl' as const, d: this.decl() });
    if (this.t.t === 'id' && !this.t.quoted) {
      // Labelled statements: drop the label.
      if (this.is(':', this.peek()) && ['for', 'while', 'repeat', 'switch'].includes(this.peek(2).v)) this.p += 2;
      switch (this.t.v) {
        case 'if': return done(this.ifStmt());
        case 'guard': {
          this.p++;
          const conds = this.conditions();
          this.expect('else');
          return done({ k: 'guard' as const, conds, else: this.block() });
        }
        case 'for': {
          this.p++;
          const isAwait = (this.eat('try'), this.eat('await'));
          this.eat('case');
          const p = this.pattern(true);
          this.expect('in');
          const seq = this.withTrailing(false, () => this.expr());
          const where = this.eat('where') ? this.withTrailing(false, () => this.expr()) : undefined;
          return done({ k: 'for' as const, p, seq, where, isAwait, body: this.block() });
        }
        case 'while': {
          this.p++;
          const conds = this.conditions();
          return done({ k: 'while' as const, conds, body: this.block() });
        }
        case 'repeat': {
          this.p++;
          const body = this.block();
          this.expect('while');
          return done({ k: 'repeat' as const, body, cond: this.expr() });
        }
        case 'switch': return done(this.switchStmt());
        case 'do': {
          this.p++;
          const body = this.block();
          const catches: { p?: Pattern; body: Stmt[] }[] = [];
          while (this.eat('catch')) {
            const p = this.is('{') ? undefined : this.withTrailing(false, () => this.pattern());
            catches.push({ p, body: this.block() });
          }
          return done({ k: 'do' as const, body, catches });
        }
        case 'defer': this.p++; return done({ k: 'defer' as const, body: this.block() });
        case 'return': {
          this.p++;
          const e = this.t.nl || this.is('}') || this.is(';') ? undefined : this.expr();
          return done({ k: 'return' as const, e });
        }
        case 'throw': this.p++; return done({ k: 'throw' as const, e: this.expr() });
        case 'fallthrough': this.p++; return done({ k: 'fallthrough' as const });
        case 'break':
        case 'continue': {
          const k = this.toks[this.p++].v as 'break' | 'continue';
          if (this.t.t === 'id' && !this.t.nl) this.p++;
          return done({ k });
        }
      }
    }
    return done({ k: 'expr' as const, e: this.expr() });
  }

  private ifStmt(): Omit<Extract<Stmt, { k: 'if' }>, 's' | 'z'> & { k: 'if' } {
    this.expect('if');
    const conds = this.conditions();
    const then = this.block();
    let otherwise: Stmt[] | undefined;
    if (this.eat('else')) {
      const s = this.t.s;
      otherwise = this.is('if') ? [{ ...this.ifStmt(), s, z: this.end }] : this.block();
    }
    return { k: 'if' as const, conds, then, else: otherwise };
  }

  private conditions(): Condition[] {
    return this.withTrailing(false, () => {
      const out: Condition[] = [];
      do {
        if (this.is('#') && (this.peek().v === 'available' || this.peek().v === 'unavailable')) {
          const not = this.peek().v === 'unavailable';
          this.p += 2;
          out.push({ k: 'avail', ios: this.iosVersion(), not });
        } else if (this.is('let') || this.is('var')) {
          this.p++;
          const s = this.t.s;
          const name = this.ident();
          if (this.eat(':')) this.type();
          out.push({ k: 'let', name, e: this.eat('=') ? this.expr() : { k: 'id', name, s, z: this.end } });
        } else if (this.eat('case')) {
          const p = this.pattern();
          this.expect('=');
          out.push({ k: 'case', p, e: this.expr() });
        } else out.push({ k: 'expr', e: this.expr() });
      } while (this.eat(','));
      return out;
    });
  }

  private switchStmt() {
    this.expect('switch');
    const e = this.withTrailing(false, () => this.expr());
    this.expect('{');
    const cases: SwitchCase[] = [];
    this.withTrailing(true, () => {
      while (!this.eat('}')) {
        while (this.eat('@')) this.ident();
        let patterns: SwitchCase['patterns'] = null;
        if (!this.eat('default')) {
          this.expect('case');
          patterns = [];
          do {
            const p = this.pattern();
            patterns.push({ p, where: this.eat('where') ? this.expr() : undefined });
          } while (this.eat(','));
        }
        this.expect(':');
        const body: Stmt[] = [];
        while (!this.is('case') && !this.is('default') && !this.is('}') && !(this.is('@') && this.peek().v === 'unknown')) {
          if (this.t.t === 'eof') this.fail('Expected “}” to close the switch');
          if (!this.eat(';')) body.push(this.stmt());
        }
        cases.push({ patterns, body });
      }
    });
    return { k: 'switch' as const, e, cases };
  }

  private pattern(binding = false): Pattern {
    if (this.eat('let') || this.eat('var')) return this.pattern(true);
    if (this.is('_')) {
      this.p++;
      return { k: 'any' };
    }
    if (this.eat('is')) return { k: 'is', type: this.type() };
    if (this.is('(')) {
      this.p++;
      const items: Pattern[] = [];
      while (!this.eat(')')) {
        if (this.t.t === 'id' && this.is(':', this.peek())) this.p += 2;
        items.push(this.pattern(binding));
        this.eat(',');
      }
      return items.length === 1 ? items[0] : { k: 'tuple', items };
    }
    const enumCase = this.attempt<Pattern>(() => {
      let type: string | undefined;
      if (this.t.t === 'id' && this.is('.', this.peek()) && /^[A-Z]/.test(this.t.v)) type = this.ident();
      while (type && this.is('.') && /^[A-Z]/.test(this.peek().v)) { this.p++; type = this.ident(); }
      if (!this.eat('.')) return null;
      const name = this.ident();
      let args: { label?: string; p: Pattern }[] | null = null;
      if (this.is('(') && !this.t.wsL) {
        this.p++;
        args = [];
        while (!this.eat(')')) {
          let label: string | undefined;
          if (this.t.t === 'id' && this.is(':', this.peek())) { label = this.ident(); this.p++; }
          args.push({ label, p: this.pattern(binding) });
          this.eat(',');
        }
      }
      if (this.eat('?')) return { k: 'some', p: { k: 'case', type, name, args } };
      return this.is('.') || (this.t.t === 'op' && this.t.v !== '=') ? null : { k: 'case', type, name, args };
    });
    if (enumCase) return enumCase;
    if (binding && this.t.t === 'id') {
      const p: Pattern = { k: 'bind', name: this.ident() };
      if (this.eat('?')) return { k: 'some', p };
      if (this.eat('as')) return { k: 'is', type: this.type(), p };
      return p;
    }
    return { k: 'expr', e: this.expr() };
  }

  // MARK: Declarations

  private isDeclStart(): boolean {
    if (this.is('@')) return true;
    if (this.t.t !== 'id' || this.t.quoted) return false;
    let n = 0;
    while (MODIFIERS.has(this.peek(n).v)) {
      n++;
      if (this.is('(', this.peek(n))) n += 3;
    }
    const tok = this.peek(n);
    if (tok.t !== 'id' || !DECL.has(tok.v) || tok.v === 'case') return false;
    const next = this.peek(n + 1);
    if (tok.v === 'init') return this.is('(', next) || this.is('?', next) || this.is('<', next);
    if (tok.v === 'deinit') return this.is('{', next);
    if (tok.v === 'subscript') return this.is('(', next);
    return next.t === 'id' || ((tok.v === 'let' || tok.v === 'var') && this.is('(', next)) || (tok.v === 'func' && next.t === 'op');
  }

  /** Skips an availability list such as `(iOS 26.0, macOS 26, *)` and returns its iOS version. */
  private iosVersion(): number | undefined {
    const from = this.p;
    this.skipBalanced();
    const at = this.toks.slice(from, this.p).findIndex((t) => t.v === 'iOS');
    const v = at < 0 ? NaN : parseFloat(this.toks[from + at + 1].v);
    return Number.isNaN(v) ? undefined : v;
  }

  private attrs(): Attr[] {
    const out: Attr[] = [];
    while (this.eat('@')) {
      let name = this.ident();
      while (this.eat('.')) name = this.ident();
      if (this.is('<')) this.generics();
      let args: Arg[] | undefined;
      let ios: number | undefined;
      if (this.is('(') && !this.t.wsL) {
        if (name === 'available') ios = this.iosVersion();
        else if (['objc', 'convention', 'attached', 'freestanding'].includes(name)) this.skipBalanced();
        else args = this.args();
      }
      out.push({ name, args, ios });
    }
    return out;
  }

  private decl(): Decl {
    const s = this.t.s;
    const attrs = this.attrs();
    const mods = new Set<string>();
    while (MODIFIERS.has(this.t.v) || (this.is('class') && ['func', 'var', 'let'].includes(this.peek().v))) {
      mods.add(this.t.v === 'class' ? 'static' : this.t.v);
      this.p++;
      if (this.is('(')) this.skipBalanced();
      attrs.push(...this.attrs());
    }
    const isStatic = mods.has('static');
    const kw = this.ident();
    const span = () => ({ s, z: this.end });
    switch (kw) {
      case 'import': {
        let name = this.ident();
        while (this.eat('.')) name += '.' + this.ident();
        return { k: 'import', name, ...span() };
      }
      case 'typealias':
      case 'associatedtype': {
        const name = this.ident();
        this.generics();
        if (this.eat(':')) this.type();
        const type = this.eat('=') ? this.type() : { n: name };
        this.whereClause();
        return { k: 'alias', name, type, ...span() };
      }
      case 'let':
      case 'var': return this.varDecl(kw === 'let', isStatic, mods.has('lazy'), attrs, s);
      case 'func':
      case 'init':
      case 'subscript':
      case 'deinit': {
        let name = kw === 'func' ? (this.t.t === 'op' ? this.toks[this.p++].v : this.ident()) : kw;
        if (kw === 'init' && (this.eat('?') || this.eat('!'))) name = 'init';
        this.generics();
        const params = kw === 'deinit' ? [] : this.params();
        // `subscript(id: Int)` is used as `x[3]`: only a separate label is written by the caller.
        if (kw === 'subscript') for (const p of params) if (p.label === p.name) p.label = undefined;
        let isAsync = false;
        for (;;) {
          if (this.eat('async')) isAsync = true;
          else if (this.eat('throws') || this.eat('rethrows')) { if (this.is('(')) this.skipBalanced(); }
          else break;
        }
        const ret = this.eat('->') ? this.type() : undefined;
        this.whereClause();
        let body: Stmt[] | undefined;
        let set: FuncDecl['set'];
        if (this.is('{')) {
          if (kw === 'subscript') { const x = this.accessors(); body = x.get ?? []; set = x.set; } else body = this.block();
        }
        const f: FuncDecl = { k: 'func', name, params, ret, body, set, isStatic, isMutating: mods.has('mutating'), isAsync, attrs, ...span() };
        return f;
      }
      case 'struct':
      case 'class':
      case 'enum':
      case 'protocol':
      case 'extension':
      case 'actor': return this.typeDecl(kw, attrs, s);
    }
    return this.fail(`“${kw}” declarations are not supported here`);
  }

  private typeDecl(kind: TypeDecl['kind'], attrs: Attr[], s: number): TypeDecl {
    let name = this.ident();
    while (this.eat('.')) name = this.ident();
    this.generics();
    const inherits: string[] = [];
    if (this.eat(':')) do { this.attrs(); inherits.push(this.type().n); } while (this.eat(',') || this.eat('&'));
    this.whereClause();
    this.expect('{');
    const members: Decl[] = [];
    const cases: TypeDecl['cases'] = [];
    this.withTrailing(true, () => {
      while (!this.eat('}')) {
        if (this.eat(';') || this.directive()) continue;
        if (this.t.t === 'eof') this.fail(`Expected “}” to close ${name}`);
        if (this.is('indirect') && this.peek().v === 'case') this.p++;
        if (kind === 'enum' && this.eat('case')) {
          do {
            const c: TypeDecl['cases'][number] = { name: this.ident() };
            if (this.is('(')) c.params = this.params();
            if (this.eat('=')) c.raw = this.expr();
            cases.push(c);
          } while (this.eat(','));
        } else if (this.is('#')) {
          const e = this.primary();
          if (e.k === 'macro') members.push({ k: 'macro', name: e.name, args: e.args, s: e.s, z: e.z });
        } else members.push(this.decl());
      }
    });
    return { k: 'type', kind, name, inherits, attrs, members, cases, s, z: this.end };
  }

  private varDecl(isLet: boolean, isStatic: boolean, isLazy: boolean, attrs: Attr[], s: number): VarDecl {
    let names: string[] | undefined;
    let name = '';
    if (this.eat('(')) {
      names = [];
      while (!this.eat(')')) { names.push(this.ident()); this.eat(','); }
    } else name = this.ident();
    const v: VarDecl = { k: 'var', name, names, isLet, isStatic, isLazy, attrs, s, z: 0 };
    if (this.eat(':')) v.type = this.type();
    if (this.eat('=')) v.init = this.expr();
    if (this.is('{') && (!this.t.nl || !v.init)) Object.assign(v, this.accessors());
    if (this.is(',') && !names) {
      // `var a = 1, b = 2`: rewrite the comma so the next declaration parses on its own.
      const at = this.t;
      this.toks.splice(this.p, 1, { ...at, t: 'id', v: isLet ? 'let' : 'var', nl: true });
    }
    v.z = this.end;
    return v;
  }

  private accessors(): Pick<VarDecl, 'get' | 'set' | 'willSet' | 'didSet'> {
    this.expect('{');
    return this.withTrailing(true, () => {
      const out: Pick<VarDecl, 'get' | 'set' | 'willSet' | 'didSet'> = {};
      const isAccessor = () => {
        let n = 0;
        while (['mutating', 'nonmutating', 'private'].includes(this.peek(n).v)) n++;
        const next = this.peek(n + 1).v;
        return ['get', 'set', 'willSet', 'didSet'].includes(this.peek(n).v) && ['{', '(', '}', 'get', 'set', 'async', 'throws'].includes(next);
      };
      if (!isAccessor()) return { get: this.blockRest() };
      while (!this.eat('}')) {
        while (['mutating', 'nonmutating', 'private'].includes(this.t.v)) this.p++;
        const kind = this.ident() as 'get' | 'set' | 'willSet' | 'didSet';
        let name = kind === 'didSet' ? 'oldValue' : 'newValue';
        if (this.eat('(')) { name = this.ident(); this.expect(')'); }
        while (this.eat('async') || this.eat('throws'));
        if (!this.is('{')) continue;
        const body = this.block();
        if (kind === 'get') out.get = body;
        else out[kind] = { name, body };
      }
      return out;
    });
  }

  private params(): Param[] {
    this.expect('(');
    const out: Param[] = [];
    while (!this.eat(')')) {
      const attrs = this.attrs().map((a) => a.name);
      let label: string | undefined;
      let name = '';
      if (this.t.t === 'id' && (this.is(':', this.peek()) || (this.peek().t === 'id' && this.is(':', this.peek(2))))) {
        label = name = this.ident();
        if (this.t.t === 'id') name = this.ident();
        if (label === '_') label = undefined;
        this.expect(':');
      }
      while (this.is('@')) attrs.push(...this.attrs().map((a) => a.name));
      const isInout = this.eat('inout');
      const type = this.type();
      const variadic = this.eat('...');
      const def = this.eat('=') ? this.withTrailing(true, () => this.expr()) : undefined;
      out.push({ label, name, type, def, attrs, variadic, inout: isInout });
      if (!this.is(')')) this.expect(',');
    }
    return out;
  }

  private generics() {
    if (!this.is('<')) return;
    let depth = 0;
    do {
      if (this.is('<')) { depth++; this.p++; }
      else if (this.eatClose()) depth--;
      else if (this.t.t === 'eof') this.fail('Expected “>”');
      else this.p++;
    } while (depth > 0);
  }
  private whereClause() {
    if (this.eat('where')) while (!this.is('{') && !(this.t.nl && !this.is(',', this.toks[this.p - 1])) && this.t.t !== 'eof') this.p++;
  }
  private skipBalanced() {
    let depth = 0;
    do {
      if (this.is('(')) depth++;
      if (this.is(')')) depth--;
      if (this.t.t === 'eof') this.fail('Expected “)”');
      this.p++;
    } while (depth > 0);
  }

  // MARK: Types

  type(): TypeRef {
    this.attrs();
    if (this.eat('some') || this.eat('any')) return { ...this.type(), opaque: true };
    while (['inout', 'borrowing', 'consuming', 'sending', 'isolated'].includes(this.t.v)) this.p++;
    let t: TypeRef;
    if (this.eat('[')) {
      const a = this.type();
      if (this.eat(':')) t = { n: 'Dictionary', a: [a, this.type()] };
      else t = { n: 'Array', a: [a] };
      this.expect(']');
    } else if (this.eat('(')) {
      const a: TypeRef[] = [];
      while (!this.eat(')')) {
        if (this.t.t === 'id' && (this.is(':', this.peek()) || this.is(':', this.peek(2)))) while (!this.eat(':')) this.p++;
        a.push(this.type());
        this.eat('...');
        if (!this.is(')')) this.expect(',');
      }
      t = a.length === 1 && !this.is('->') && !this.is('async') && !this.is('throws') ? a[0] : { n: 'Tuple', a };
    } else {
      t = { n: this.ident() };
      const args = this.typeArgs();
      if (args) t.a = args;
      while (this.is('.') && this.peek().t === 'id') {
        this.p++;
        t = { q: t.n, n: this.ident() };
        const inner = this.typeArgs();
        if (inner) t.a = inner;
      }
    }
    while (!this.t.wsL && this.t.t === 'op' && /^[?!]/.test(this.t.v)) {
      if (this.t.v.length > 1) this.toks[this.p] = { ...this.t, v: this.t.v.slice(1), s: this.t.s + 1 };
      else this.p++;
      t = { n: 'Optional', a: [t] };
    }
    while (this.is('&') && this.peek().t === 'id') { this.p++; this.type(); }
    if (this.is('->') || this.is('async') || this.is('throws')) {
      while (this.eat('async') || this.eat('throws'));
      if (this.eat('->')) t = { n: 'Function', a: [this.type()] };
    }
    return t;
  }
  private typeArgs(): TypeRef[] | undefined {
    if (!this.is('<')) return undefined;
    this.p++;
    const out: TypeRef[] = [];
    do out.push(this.type()); while (this.eat(','));
    if (!this.eatClose()) this.fail('Expected “>”');
    return out;
  }

  // MARK: Expressions

  expr(): Expr {
    const s = this.t.s;
    for (const [kw, build] of [
      ['try', (x: Expr, mode: string) => ({ k: 'try', mode, x })],
      ['await', (x: Expr) => ({ k: 'await', x })],
    ] as [string, (x: Expr, mode: string) => object][]) {
      if (!this.is(kw)) continue;
      this.p++;
      const mode = kw === 'try' && this.t.t === 'op' && !this.t.wsL && (this.is('?') || this.is('!')) ? this.toks[this.p++].v : '';
      const x = this.expr();
      return { ...build(x, mode), s, z: this.end } as Expr;
    }
    const l = this.ternary();
    if (this.t.t === 'op' && ASSIGN.has(this.t.v)) {
      const op = this.toks[this.p++].v;
      const r = this.expr();
      return { k: 'assign', op, l, r, s, z: this.end };
    }
    return l;
  }

  private ternary(): Expr {
    const s = this.t.s;
    const c = this.binary(0);
    if (this.t.t === 'op' && this.t.v === '?' && this.t.wsL) {
      this.p++;
      const a = this.withTrailing(this.trailing, () => this.expr());
      this.expect(':');
      const b = this.expr();
      return { k: 'cond', c, a, b, s, z: this.end };
    }
    return c;
  }

  private binary(min: number): Expr {
    const s = this.t.s;
    let l = this.unary();
    for (;;) {
      const op = this.t;
      const prec = (op.t === 'op' || (op.t === 'id' && !op.nl)) && !op.quoted ? PREC[op.v] : undefined;
      if (prec === undefined || prec <= min) return l;
      // A newline followed by a prefix operator (`-x`, `&y`) starts a new statement.
      if (op.nl && op.t === 'op' && !op.wsR) return l;
      this.p++;
      if (op.v === 'is' || op.v === 'as') {
        let kind: 'is' | 'as' | 'as?' | 'as!' = op.v;
        if (op.v === 'as' && !this.t.wsL && (this.is('?') || this.is('!'))) kind = `as${this.toks[this.p++].v}` as 'as?' | 'as!';
        l = { k: 'cast', op: kind, x: l, type: this.type(), s, z: this.end };
        continue;
      }
      if (op.v === '...' && (this.is(']') || this.is(')') || this.is('{') || this.is(',') || this.is(':') || this.t.nl || this.t.t === 'eof')) {
        l = { k: 'bin', op: '...', l, r: { k: 'nil', s: op.e, z: op.e }, s, z: this.end };
        continue;
      }
      // `??` is right-associative.
      const r = this.binary(op.v === '??' ? prec - 1 : prec);
      l = { k: 'bin', op: op.v, l, r, s, z: this.end };
    }
  }

  private unary(): Expr {
    const s = this.t.s;
    if (this.is('try') || this.is('await')) return this.expr();
    if (this.t.t === 'op' && ['-', '+', '!', '~', '&', '...', '..<'].includes(this.t.v)) {
      const op = this.toks[this.p++].v;
      const x = op.length > 1 ? this.binary(7) : this.unary();
      if (op === '-' && (x.k === 'int' || x.k === 'float')) return { ...x, v: -x.v, s };
      return { k: 'prefix', op, x, s, z: this.end };
    }
    return this.postfix(this.primary());
  }

  private postfix(x: Expr): Expr {
    const s = x.s;
    let opt = false;
    for (;;) {
      const t = this.t;
      if (t.t === 'op' && !t.wsL && t.v === '?' && !t.nl) {
        this.p++;
        opt = true;
        continue;
      }
      if (t.t === 'op' && !t.wsL && t.v === '!' && !t.nl) {
        this.p++;
        x = { k: 'force', x, s, z: this.end };
        continue;
      }
      if (this.is('.') && (this.peek().t === 'id' || this.peek().t === 'int')) {
        this.p++;
        const name = this.toks[this.p++].v;
        // `StoreKit.Transaction` names a module, not a value.
        x = x.k === 'id' && MODULES.has(x.name) && /^[A-Z]/.test(name) ? { k: 'id', name, s, z: this.end } : { k: 'member', base: x, name, opt, s, z: this.end };
        opt = false;
        if (this.is('<')) this.attempt(() => (this.typeArgs(), this.is('(') ? true : null));
        continue;
      }
      if (this.is('(') && !t.nl && !t.wsL) {
        const args = this.args();
        x = { k: 'call', fn: x, args, opt, s, z: this.end };
        opt = false;
        this.trailingClosures(x);
        continue;
      }
      if (this.is('[') && !t.nl && !t.wsL) {
        this.p++;
        const args = this.argList(']');
        x = { k: 'index', base: x, args, opt, s, z: this.end };
        opt = false;
        continue;
      }
      if (this.is('{') && this.trailing && !t.nl && (x.k === 'id' || x.k === 'member' || x.k === 'typeExpr')) {
        x = { k: 'call', fn: x, args: [], opt, s, z: this.end };
        opt = false;
        this.trailingClosures(x);
        continue;
      }
      return x;
    }
  }

  private trailingClosures(call: Expr & { k: 'call' }) {
    if (!this.trailing || !this.is('{') || this.t.nl) return;
    call.args.push({ label: '{}', value: this.closure() });
    while (this.t.t === 'id' && this.is(':', this.peek()) && this.is('{', this.peek(2))) {
      const label = this.ident();
      this.p++;
      call.args.push({ label, value: this.closure() });
    }
    call.z = this.end;
  }

  private args(): Arg[] {
    this.expect('(');
    return this.argList(')');
  }
  private argList(close: string): Arg[] {
    return this.withTrailing(true, () => {
      const out: Arg[] = [];
      while (!this.eat(close)) {
        let label: string | undefined;
        if (this.t.t === 'id' && this.is(':', this.peek())) { label = this.ident(); this.p++; }
        // Operators passed as functions, e.g. `reduce(0, +)`.
        if (this.t.t === 'op' && [',', ')'].includes(this.peek().v)) {
          out.push({ label, value: { k: 'id', name: this.t.v, s: this.t.s, z: this.t.e } });
          this.p++;
        } else out.push({ label, value: this.expr() });
        if (!this.is(close)) this.expect(',');
      }
      return out;
    });
  }

  private closure(): Expr & { k: 'closure' } {
    const s = this.t.s;
    this.expect('{');
    return this.withTrailing(true, () => {
      let isAsync = false;
      const params = this.attempt<Param[]>(() => {
        while (this.is('@')) this.attrs();
        if (this.eat('[')) { while (!this.eat(']')) { if (this.t.t === 'eof' || this.is('}')) return null; this.p++; } }
        const list: Param[] = [];
        if (this.eat('(')) {
          while (!this.eat(')')) {
            const name = this.ident();
            const inner = this.t.t === 'id' ? this.ident() : name;
            const isInout = this.is(':') && this.peek().v === 'inout';
            const type = this.eat(':') ? this.type() : undefined;
            list.push({ name: inner, type, inout: isInout });
            if (!this.is(')')) this.expect(',');
          }
        } else while (this.t.t === 'id' && !this.is('in') && !this.is('async') && !this.is('throws')) {
          list.push({ name: this.ident() });
          if (!this.eat(',')) break;
        }
        while (this.is('async') || this.is('throws')) { if (this.is('async')) isAsync = true; this.p++; }
        if (this.eat('->')) this.type();
        return this.eat('in') ? list : null;
      });
      const body = this.blockRest();
      return { k: 'closure', params, body, isAsync, s, z: this.end };
    });
  }

  private primary(): Expr {
    const t = this.t;
    const s = t.s;
    const at = <T extends object>(x: T) => ({ ...x, s, z: this.end }) as T & { s: number; z: number };
    switch (t.t) {
      case 'int': this.p++; return at({ k: 'int' as const, v: Number(t.v) });
      case 'float': this.p++; return at({ k: 'float' as const, v: Number(t.v) });
      case 'str': {
        this.p++;
        const parts: StrPart[] = [];
        for (const part of t.parts!) {
          if (part.text !== undefined) { if (part.text) parts.push(part.text); continue; }
          const sub = new Parser(this.src, part.code![0], part.code![1]);
          const e = sub.expr();
          parts.push(sub.eat(',') ? { e, format: sub.interpolationArgs() } : { e });
        }
        return at({ k: 'str' as const, parts });
      }
      case 'op':
        if (t.v === '.' && this.peek().t === 'id') {
          this.p++;
          const name = this.ident();
          return at({ k: 'member' as const, base: null, name });
        }
        break;
      case 'punct':
        if (t.v === '(') {
          this.p++;
          const items = this.argList(')');
          if (items.length === 1 && !items[0].label) return { ...items[0].value };
          return at({ k: 'tuple' as const, items });
        }
        if (t.v === '[') return this.collection();
        if (t.v === '{') return this.closure();
        if (t.v === '\\') {
          this.p++;
          const root = this.t.t === 'id' ? this.ident() : undefined;
          const path: string[] = [];
          while (this.is('.') || this.is('?') || this.is('!')) {
            // `\.0` reads the first element of a tuple.
            if (this.toks[this.p++].v === '.') path.push(this.t.t === 'int' ? this.toks[this.p++].v : this.ident());
          }
          return at({ k: 'keypath' as const, root, path });
        }
        if (t.v === '#') {
          this.p++;
          const name = this.ident();
          const call = at({ k: 'call' as const, fn: at({ k: 'id' as const, name }), args: [] as Arg[] });
          if (this.is('(') && !this.t.nl) call.args = this.args();
          this.trailingClosures(call);
          return at({ k: 'macro' as const, name, args: call.args });
        }
        break;
      case 'id': {
        if (!t.quoted) {
          if (t.v === 'true' || t.v === 'false') { this.p++; return at({ k: 'bool' as const, v: t.v === 'true' }); }
          if (t.v === 'nil') { this.p++; return at({ k: 'nil' as const }); }
          if (t.v === 'if') { const st = this.ifStmt(); return at({ k: 'stmt' as const, stmt: at(st) as Stmt }); }
          if (t.v === 'switch') { const st = this.switchStmt(); return at({ k: 'stmt' as const, stmt: at(st) as Stmt }); }
          if (['in', 'else', 'where', 'case', 'default', 'catch'].includes(t.v)) this.fail(`Unexpected “${t.v}”`);
        }
        this.p++;
        if (this.is('<') && !this.t.wsL && /^[A-Z]/.test(t.v)) {
          const a = this.attempt(() => {
            const args = this.typeArgs()!;
            return ['(', '.', ')', '{', ','].includes(this.t.v) ? args : null;
          });
          if (a) return at({ k: 'typeExpr' as const, type: { n: t.v, a } });
        }
        return at({ k: 'id' as const, name: t.v });
      }
    }
    return this.fail(t.t === 'eof' ? 'Expected an expression before the end of the file' : `Expected an expression but found “${t.v}”`);
  }

  /** Remaining arguments of `\(value, specifier: "%.2f")`. */
  interpolationArgs(): Arg[] {
    const out: Arg[] = [];
    do {
      let label: string | undefined;
      if (this.t.t === 'id' && this.is(':', this.peek())) { label = this.ident(); this.p++; }
      out.push({ label, value: this.expr() });
    } while (this.eat(','));
    return out;
  }

  private collection(): Expr {
    const s = this.t.s;
    // `[Int]()` and `[String: Int]()` are type expressions.
    const type = this.attempt(() => {
      const ref = this.type();
      return this.is('(') && !this.t.wsL ? ref : null;
    });
    if (type) return { k: 'typeExpr', type, s, z: this.end };
    this.expect('[');
    return this.withTrailing(true, () => {
      if (this.eat(':')) {
        this.expect(']');
        return { k: 'dict', items: [], s, z: this.end } as Expr;
      }
      const items: Expr[] = [];
      const pairs: [Expr, Expr][] = [];
      while (!this.eat(']')) {
        const key = this.expr();
        if (this.eat(':')) pairs.push([key, this.expr()]);
        else items.push(key);
        if (!this.is(']')) this.expect(',');
      }
      return (pairs.length ? { k: 'dict', items: pairs, s, z: this.end } : { k: 'array', items, s, z: this.end }) as Expr;
    });
  }
}
