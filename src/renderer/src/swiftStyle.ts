// Built-in Swift formatter and style rules, used when SwiftFormat or SwiftLint is not installed.
// The formatter changes only indentation and blank space.
import type { Issue } from '@shared/types';

/** Replaces strings and comments with spaces (or `x` in strings), keeping every offset. */
export function mask(source: string): { code: string; /** Lines that start inside a multi-line string or comment. */ inside: Set<number> } {
  let out = '';
  const inside = new Set<number>();
  let line = 1;
  const eat = (to: number, from: number, fill: string) => {
    for (let i = from; i < to; i++) { if (source[i] === '\n') { out += '\n'; line++; inside.add(line); } else out += fill; }
    return to;
  };
  /** End of a string that starts at `i`, skipping nested strings in interpolations. */
  const stringEnd = (i: number): number => {
    let hashes = 0;
    while (source[i] === '#') { hashes++; i++; }
    const quote = source.startsWith('"""', i) ? '"""' : '"';
    const close = quote + '#'.repeat(hashes);
    const escape = `\\${'#'.repeat(hashes)}`;
    for (i += quote.length; i < source.length;) {
      if (source.startsWith(close, i)) return i + close.length;
      if (quote === '"' && source[i] === '\n') return i;
      if (source.startsWith(`${escape}(`, i)) {
        i += escape.length + 1;
        for (let depth = 1; i < source.length && depth; i++) {
          if (source[i] === '"') i = stringEnd(i) - 1;
          else if (source[i] === '(') depth++;
          else if (source[i] === ')') depth--;
        }
      } else i += source.startsWith(escape, i) ? escape.length + 1 : 1;
    }
    return source.length;
  };
  for (let i = 0; i < source.length;) {
    if (source.startsWith('//', i)) { const end = source.indexOf('\n', i); i = eat(end < 0 ? source.length : end, i, ' '); }
    else if (source.startsWith('/*', i)) {
      let depth = 0;
      let end = i;
      do { if (source.startsWith('/*', end)) { depth++; end += 2; } else if (source.startsWith('*/', end)) { depth--; end += 2; } else end++; } while (depth && end < source.length);
      i = eat(Math.min(end, source.length), i, ' ');
    } else if (source[i] === '"' || /^#+"/.test(source.slice(i, i + 5))) i = eat(Math.min(stringEnd(i), source.length), i, 'x');
    else { if (source[i] === '\n') line++; out += source[i++]; }
  }
  return { code: out, inside };
}

interface Frame { base: number; inner: number; isSwitch: boolean }

export function formatBasic(source: string, unit = 4): string {
  const text = source.replace(/\r\n/g, '\n');
  const { code, inside } = mask(text);
  const codeLines = code.split('\n');
  const out: string[] = [];
  const stack: Frame[] = [];
  let before: { indent: number; text: string; depth: number; joined: boolean } | null = null;
  text.split('\n').forEach((raw, n) => {
    const masked = codeLines[n];
    if (inside.has(n + 1)) out.push(raw);
    else if (!raw.trim()) { if (out.length && out.at(-1) !== '') out.push(''); return; }
    if (!raw.trim()) return;
    const body = raw.trim();
    const c = masked.trim();
    let indent = stack.at(-1)?.inner ?? 0;
    let joined = false;
    const closers = /^[)\]}]*/.exec(c)![0].length;
    if (closers) indent = (stack[Math.max(0, stack.length - closers)] ?? { base: 0 }).base;
    else if (stack.at(-1)?.isSwitch && /^(case\b|default\s*:|@unknown\b)/.test(c)) indent = stack.at(-1)!.base;
    else if (before && before.depth === stack.length && c) {
      const chained = c.startsWith('.');
      const operator = /^(&&|\|\||\?\?|[?:+*]|->|-(?!\d)|==|!=)\s/.test(c);
      if (chained) { indent = /^[)\]}]/.test(before.text) || before.text.startsWith('.') ? before.indent : /[,:[({]$|\breturn$/.test(before.text) ? indent : before.indent + unit; joined = !/^[)\]}]/.test(before.text); }
      else if (operator) { indent = before.joined ? before.indent : before.indent + unit; joined = true; }
    }
    if (!inside.has(n + 1)) out.push(' '.repeat(indent) + body);
    // Brackets opened on this line share one level of indentation.
    for (const ch of c) {
      if ('([{'.includes(ch)) stack.push({ base: indent, inner: indent + unit, isSwitch: ch === '{' && /\bswitch\b[^{]*\{$/.test(c) });
      else if (')]}'.includes(ch)) stack.pop();
    }
    if (c) before = { indent, text: c, depth: stack.length, joined };
  });
  while (out.at(-1) === '') out.pop();
  return `${out.join('\n')}\n`;
}

// MARK: Style rules

const RULES: [string, RegExp, string][] = [
  ['force_cast', /\bas!/g, 'Force casts crash when the type is different. Use as? instead.'],
  ['force_try', /\btry!/g, 'Force tries crash when an error is thrown. Use do/catch or try? instead.'],
  ['empty_count', /\.count\s*(==\s*0|>\s*0|!=\s*0)(?![\d.])/g, 'Use isEmpty instead of comparing count to zero'],
  ['comma', /,(?=[^\s\n])/g, 'Add a space after the comma'],
  ['colon', /\w\s+:\s(?=[A-Z[(])/g, 'Put the colon next to the name'],
  ['opening_brace', /[\w)\]>]\{(?!\w*\})/g, 'Add a space before the opening brace'],
  ['trailing_semicolon', /;[ \t]*$/gm, 'Lines do not need a semicolon at the end'],
  ['redundant_void_return', /->\s*(Void|\(\))\s*\{/g, 'Functions return Void without saying so'],
  ['return_arrow_whitespace', /\S->|->\S/g, 'Put spaces around ->'],
];

export function lintBasic(source: string, file: string): Issue[] {
  const text = source.replace(/\r\n/g, '\n');
  const { code, inside } = mask(text);
  const starts = [0];
  for (let i = 0; i < text.length; i++) if (text[i] === '\n') starts.push(i + 1);
  const out: Issue[] = [];
  const add = (rule: string, message: string, line: number, column = 1) => out.push({ severity: 'warning', message: `${message} (${rule})`, file, line, column, source: 'lint' });
  for (const [rule, pattern, message] of RULES) for (const m of code.matchAll(pattern)) {
    let line = starts.length;
    while (starts[line - 1] > m.index) line--;
    // A ternary's colon has spaces on both sides.
    if (rule === 'colon' && /\?/.test(code.slice(starts[line - 1], m.index))) continue;
    add(rule, message, line, m.index - starts[line - 1] + 1);
  }
  text.split('\n').forEach((l, i) => {
    if (l.length > 160) add('line_length', `This line has ${l.length} characters; the limit is 160`, i + 1, 161);
    if (/[ \t]+$/.test(l) && !inside.has(i + 1)) add('trailing_whitespace', 'Remove the space at the end of the line', i + 1, l.trimEnd().length + 1);
    const todo = /\/\/.*\b(TODO|FIXME)\b:?\s*(.*)/.exec(l);
    if (todo) add('todo', `${todo[1]}: ${todo[2] || 'finish this'}`, i + 1, l.indexOf(todo[1]) + 1);
  });
  return out.sort((a, b) => a.line! - b.line!);
}
