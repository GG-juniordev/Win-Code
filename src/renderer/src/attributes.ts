// Finds a view's modifier chain in the source and edits it in place.
import type { Expr, SourceFile } from '@preview/ast';

export interface Modifier { name: string; start: number; end: number; args: string }
export interface Chain { base: string; baseStart: number; baseEnd: number; text: { start: number; end: number; value: string } | null; modifiers: Modifier[]; end: number }

type Call = Expr & { k: 'call' };

function visit(node: unknown, f: (e: Call) => void) {
  if (!node || typeof node !== 'object') return;
  const n = node as { k?: string; fn?: unknown };
  if (n.k === 'call' && n.fn) f(node as Call);
  for (const v of Object.values(node)) if (typeof v === 'object') visit(v, f);
}

/** The longest call chain starting at `start`, i.e. the selected view and all its modifiers. */
export function findChain(file: SourceFile, source: string, start: number): Chain | null {
  let outer: Call | null = null;
  visit(file, (c) => { if (c.s === start && (!outer || c.z > (outer as Call).z)) outer = c; });
  if (!outer) return null;
  const modifiers: Modifier[] = [];
  let e: Expr = outer as Call;
  while (e.k === 'call' && e.fn.k === 'member' && e.fn.base) {
    const base: Expr = e.fn.base;
    const segment = source.slice(base.z, e.z);
    const open = segment.indexOf('(');
    modifiers.unshift({ name: e.fn.name, start: base.z, end: e.z, args: open < 0 ? '' : segment.slice(open + 1, segment.lastIndexOf(')')).trim() });
    e = base;
  }
  if (e.k !== 'call') return null;
  const first = e.args[0];
  const literal = first && !first.label && first.value.k === 'str' && first.value.parts.every((p) => typeof p === 'string') ? first.value : null;
  return {
    base: e.fn.k === 'id' ? e.fn.name : 'View', baseStart: e.s, baseEnd: e.z, modifiers, end: (outer as Call).z,
    text: literal ? { start: literal.s, end: literal.z, value: literal.parts.join('') } : null,
  };
}

export interface Edit { start: number; end: number; text: string }

const quote = (s: string) => `"${s.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n')}"`;
export const setText = (c: Chain, value: string): Edit | null => (c.text ? { start: c.text.start, end: c.text.end, text: quote(value) } : null);

/** Sets, adds or (with null) removes a modifier. */
export function setModifier(c: Chain, source: string, name: string, args: string | null): Edit | null {
  const found = [...c.modifiers].reverse().find((m) => m.name === name);
  if (args === null) return found ? { start: found.start, end: found.end, text: '' } : null;
  if (found) {
    const lead = /^\s*/.exec(source.slice(found.start, found.end))![0];
    return { start: found.start, end: found.end, text: `${lead}.${name}(${args})` };
  }
  // New modifiers go on their own line, aligned with existing ones or indented once.
  const lineStart = source.lastIndexOf('\n', c.baseStart - 1) + 1;
  const indent = /^[ \t]*/.exec(source.slice(lineStart))![0];
  const last = c.modifiers.at(-1);
  const lead = last && /^\s*\n/.test(source.slice(last.start, last.end)) ? /^\s*/.exec(source.slice(last.start, last.end))![0] : `\n${indent}    `;
  // Layout changes the meaning of later modifiers, so text styling is inserted next to the view.
  const at = ['font', 'fontWeight', 'bold', 'italic', 'lineLimit', 'multilineTextAlignment'].includes(name) ? c.baseEnd : c.end;
  return { start: at, end: at, text: `${lead}.${name}(${args})` };
}

// MARK: Glass and materials

export interface GlassArgs { clear: boolean; tint: string; interactive: boolean; /** Shape as written, or '' for the default capsule. */ shape: string }

/** Reads the arguments of `.glassEffect(…)`. */
export function parseGlass(args: string): GlassArgs {
  // The shape is the last argument, so everything after a top-level `in:` belongs to it.
  let depth = 0;
  let at = -1;
  for (let i = 0; i < args.length && at < 0; i++) {
    if (args[i] === '(') depth++;
    else if (args[i] === ')') depth--;
    else if (!depth && /^in\s*:/.test(args.slice(i)) && !/\w/.test(args[i - 1] ?? '')) at = i;
  }
  const glass = (at < 0 ? args : args.slice(0, at)).replace(/,\s*$/, '').trim();
  const shape = at < 0 ? '' : args.slice(at).replace(/^in\s*:\s*/, '').trim();
  return { clear: /^(Glass)?\s*\.clear\b/.test(glass), tint: /\.tint\(((?:[^()]|\((?:[^()]|\([^()]*\))*\))*)\)/.exec(glass)?.[1].trim() ?? '', interactive: /\.interactive\(\s*(true\s*)?\)/.test(glass), shape: /^(\.capsule|Capsule\(\))$/.test(shape) ? '' : shape };
}
export function formatGlass(g: GlassArgs): string {
  const glass = `${g.clear ? '.clear' : '.regular'}${g.tint ? `.tint(${g.tint})` : ''}${g.interactive ? '.interactive()' : ''}`;
  return [...(glass === '.regular' ? [] : [glass]), ...(g.shape ? [`in: ${g.shape}`] : [])].join(', ');
}

const MATERIAL = /^\.(ultraThin|thin|regular|thick|ultraThick)Material\b/;
/** The material behind a view. Other backgrounds, such as colours, are left alone. */
export const materialOf = (c: Chain) => [...c.modifiers].reverse().find((m) => m.name === 'background' && MATERIAL.test(m.args));
export function setMaterial(c: Chain, source: string, name: string): Edit | null {
  const now = materialOf(c);
  if (!name) return now ? { start: now.start, end: now.end, text: '' } : null;
  if (now) return { start: now.start, end: now.end, text: source.slice(now.start, now.end).replace(/\.(ultraThin|thin|regular|thick|ultraThick)Material\b/, `.${name}`) };
  return setModifier({ ...c, modifiers: c.modifiers.map((m) => (m.name === 'background' ? { ...m, name: '' } : m)) }, source, 'background', `.${name}, in: .rect(cornerRadius: 16)`);
}
