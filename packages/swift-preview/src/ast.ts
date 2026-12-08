// JSON-serialisable AST for the Swift subset understood by the preview engine.

/** Source offsets, used to map canvas selections back to the editor. */
export interface Span {
  s: number;
  z: number;
}

export interface TypeRef {
  /** Name, or 'Array' | 'Dictionary' | 'Optional' | 'Tuple' | 'Function' for sugar. */
  n: string;
  a?: TypeRef[];
  /** Enclosing type, for `Outer.Inner`. */
  q?: string;
  /** `some`/`any` prefix. */
  opaque?: boolean;
}

export interface Arg {
  label?: string;
  value: Expr;
}

export interface Param {
  label?: string;
  name: string;
  type?: TypeRef;
  def?: Expr;
  attrs?: string[];
  variadic?: boolean;
  inout?: boolean;
}

export type StrPart = string | { e: Expr; format?: Arg[] };

export type Expr = Span &
  (
    | { k: 'int'; v: number }
    | { k: 'float'; v: number }
    | { k: 'str'; parts: StrPart[] }
    | { k: 'bool'; v: boolean }
    /** A value the interpreter already has. Never produced by the parser. */
    | { k: 'done'; v: any }
    | { k: 'nil' }
    | { k: 'id'; name: string }
    | { k: 'typeExpr'; type: TypeRef }
    | { k: 'member'; base: Expr | null; name: string; opt?: boolean }
    | { k: 'call'; fn: Expr; args: Arg[]; opt?: boolean }
    | { k: 'index'; base: Expr; args: Arg[]; opt?: boolean }
    | { k: 'array'; items: Expr[] }
    | { k: 'dict'; items: [Expr, Expr][] }
    | { k: 'tuple'; items: Arg[] }
    | { k: 'closure'; params: Param[] | null; body: Stmt[]; isAsync?: boolean }
    | { k: 'prefix'; op: string; x: Expr }
    | { k: 'force'; x: Expr }
    | { k: 'bin'; op: string; l: Expr; r: Expr }
    | { k: 'assign'; op: string; l: Expr; r: Expr }
    | { k: 'cond'; c: Expr; a: Expr; b: Expr }
    | { k: 'cast'; op: 'is' | 'as' | 'as?' | 'as!'; x: Expr; type: TypeRef }
    | { k: 'keypath'; root?: string; path: string[] }
    | { k: 'try'; mode: '' | '?' | '!'; x: Expr }
    | { k: 'await'; x: Expr }
    | { k: 'stmt'; stmt: Stmt }
    | { k: 'macro'; name: string; args: Arg[] }
  );

export type Pattern =
  | { k: 'expr'; e: Expr }
  | { k: 'any' }
  | { k: 'bind'; name: string }
  | { k: 'case'; type?: string; name: string; args: { label?: string; p: Pattern }[] | null }
  | { k: 'tuple'; items: Pattern[] }
  | { k: 'some'; p: Pattern }
  | { k: 'is'; type: TypeRef; p?: Pattern };

export type Condition =
  | { k: 'expr'; e: Expr }
  | { k: 'let'; name: string; e: Expr }
  | { k: 'case'; p: Pattern; e: Expr }
  /** `#available` or, with `not`, `#unavailable`. No `ios` means the check does not mention iOS. */
  | { k: 'avail'; ios?: number; not: boolean };

export interface SwitchCase {
  patterns: { p: Pattern; where?: Expr }[] | null;
  body: Stmt[];
}

export type Stmt = Span &
  (
    | { k: 'expr'; e: Expr }
    | { k: 'decl'; d: Decl }
    | { k: 'if'; conds: Condition[]; then: Stmt[]; else?: Stmt[] }
    | { k: 'guard'; conds: Condition[]; else: Stmt[] }
    | { k: 'for'; p: Pattern; seq: Expr; where?: Expr; body: Stmt[]; isAwait?: boolean }
    | { k: 'while'; conds: Condition[]; body: Stmt[] }
    | { k: 'repeat'; body: Stmt[]; cond: Expr }
    | { k: 'switch'; e: Expr; cases: SwitchCase[] }
    | { k: 'do'; body: Stmt[]; catches: { p?: Pattern; body: Stmt[] }[] }
    | { k: 'return'; e?: Expr }
    | { k: 'throw'; e: Expr }
    | { k: 'defer'; body: Stmt[] }
    | { k: 'break' }
    | { k: 'continue' }
    | { k: 'fallthrough' }
  );

export interface Attr {
  name: string;
  args?: Arg[];
  /** Version from `@available(iOS …)`. */
  ios?: number;
}

export interface VarDecl extends Span {
  k: 'var';
  name: string;
  /** Names for tuple destructuring, `let (a, b) = …`. */
  names?: string[];
  isLet: boolean;
  isStatic: boolean;
  isLazy: boolean;
  attrs: Attr[];
  type?: TypeRef;
  init?: Expr;
  get?: Stmt[];
  set?: { name: string; body: Stmt[] };
  willSet?: { name: string; body: Stmt[] };
  didSet?: { name: string; body: Stmt[] };
}

export interface FuncDecl extends Span {
  k: 'func';
  name: string;
  params: Param[];
  ret?: TypeRef;
  body?: Stmt[];
  /** Setter of a subscript. */
  set?: { name: string; body: Stmt[] };
  isStatic: boolean;
  isMutating: boolean;
  isAsync: boolean;
  attrs: Attr[];
}

export interface TypeDecl extends Span {
  k: 'type';
  kind: 'struct' | 'class' | 'enum' | 'protocol' | 'extension' | 'actor';
  name: string;
  inherits: string[];
  attrs: Attr[];
  members: Decl[];
  cases: { name: string; params?: Param[]; raw?: Expr }[];
}

export type Decl =
  | VarDecl
  | FuncDecl
  | TypeDecl
  | (Span & { k: 'import'; name: string })
  | (Span & { k: 'alias'; name: string; type: TypeRef })
  | (Span & { k: 'macro'; name: string; args: Arg[] });

export interface SourceFile {
  path: string;
  decls: Decl[];
  /** Top-level statements, for main.swift style files. */
  stmts: Stmt[];
}
