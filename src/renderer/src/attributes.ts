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
