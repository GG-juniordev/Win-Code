export class SwiftSyntaxError extends Error {
  constructor(message: string, readonly offset: number) {
    super(message);
  }
}

export interface RawStrPart {
  text?: string;
  /** Source range of an interpolation, excluding its parentheses. */
  code?: [number, number];
}

export interface Token {
  t: 'id' | 'int' | 'float' | 'str' | 'op' | 'punct' | 'eof';
  v: string;
  s: number;
  e: number;
  /** A newline precedes this token. */
  nl: boolean;
  /** Whitespace (or an opening delimiter) precedes / follows. */
  wsL: boolean;
  wsR: boolean;
  /** Identifier was written in backticks. */
  quoted?: boolean;
  parts?: RawStrPart[];
}

const ID_START = /[\p{L}_$]/u;
const ID_PART = /[\p{L}\p{N}_$]/u;
const OPS = new Set('/=-+!*%<>&|^~?.');
const isSpace = (c: string | undefined) => c === undefined || /\s/.test(c);

export function lex(src: string, from = 0, to = src.length): Token[] {
  const out: Token[] = [];
  let i = from;
  let nl = true;
  const push = (t: Token['t'], v: string, s: number, extra: Partial<Token> = {}) => {
    const before = s <= from ? undefined : src[s - 1];
    const after = i >= to ? undefined : src[i];
    out.push({
      t, v, s, e: i, nl,
      wsL: isSpace(before) || '([{,;:'.includes(before!),
      wsR: isSpace(after) || ')]},;:'.includes(after!),
      ...extra,
    });
    nl = false;
  };

  while (i < to) {
    const c = src[i];
    if (c === '\n') { nl = true; i++; continue; }
    if (/\s/.test(c)) { i++; continue; }
    if (c === '/' && src[i + 1] === '/') {
      while (i < to && src[i] !== '\n') i++;
      continue;
    }
    if (c === '/' && src[i + 1] === '*') {
      let depth = 1;
      const start = i;
      i += 2;
      while (i < to && depth > 0) {
        if (src.startsWith('/*', i)) { depth++; i += 2; }
        else if (src.startsWith('*/', i)) { depth--; i += 2; }
        else { if (src[i] === '\n') nl = true; i++; }
      }
      if (depth) throw new SwiftSyntaxError('Unterminated comment', start);
      continue;
    }
    const s = i;
    const raw = /^(#*)"/.exec(src.slice(i, i + 8));
    if (raw) {
      const parts = lexString(raw[1].length);
      push('str', '', s, { parts });
      continue;
    }
    if (c === '`') {
      i = src.indexOf('`', i + 1) + 1;
      if (i <= 0) throw new SwiftSyntaxError('Unterminated identifier', s);
      push('id', src.slice(s + 1, i - 1), s, { quoted: true });
      continue;
    }
    if (ID_START.test(c)) {
      while (i < to && ID_PART.test(src[i])) i++;
      push('id', src.slice(s, i), s);
      continue;
    }
    if (/[0-9]/.test(c)) {
      const m = /^(0x[\da-fA-F_]+|0b[01_]+|0o[0-7_]+|\d[\d_]*(\.\d[\d_]*)?([eE][+-]?\d+)?)/.exec(src.slice(i, Math.min(to, i + 80)))!;
      i += m[0].length;
      const isFloat = Boolean(m[2] || m[3]);
      push(isFloat ? 'float' : 'int', m[0].replace(/_/g, ''), s);
      continue;
    }
    if (OPS.has(c)) {
      // Postfix ? and ! bind one at a time; a leading dot is member access unless it is a range.
      if (c === '.' && src[i + 1] !== '.') i++;
      else if ((c === '?' || c === '!') && !isSpace(src[i - 1]) && i > from && !'([{,:'.includes(src[i - 1]) && src[i + 1] !== '=' && src[i + 1] !== '?') i++;
      else {
        while (i < to && OPS.has(src[i])) {
          if (i > s && src[i] === '.' && src[s] !== '.') break;
          if (i > s && src[s] !== '.' && (src.startsWith('//', i) || src.startsWith('/*', i))) break;
          i++;
        }
        // `=-1`, `&&!x` and `<-` style runs: keep only a known operator and re-lex the rest.
        const run = src.slice(s, i);
        if (!KNOWN.has(run)) {
          const known = [3, 2, 1].map((n) => run.slice(0, n)).find((r) => KNOWN.has(r));
          if (known) i = s + known.length;
        }
      }
      push('op', src.slice(s, i), s);
      continue;
    }
    i++;
    if ('(){}[],;:@#\\'.includes(c)) push('punct', c, s);
    else throw new SwiftSyntaxError(`Unexpected character “${c}”`, s);
  }
  i = to;
  out.push({ t: 'eof', v: '', s: to, e: to, nl: true, wsL: true, wsR: true });
  return out;

  function lexString(hashes: number): RawStrPart[] {
    const start = i;
    i += hashes;
    const multi = src.startsWith('"""', i);
    const close = (multi ? '"""' : '"') + '#'.repeat(hashes);
    const escape = '\\' + '#'.repeat(hashes);
    i += multi ? 3 : 1;
    const parts: RawStrPart[] = [];
    let text = '';
    for (;;) {
      if (i >= to || (!multi && src[i] === '\n')) throw new SwiftSyntaxError('Unterminated string literal', start);
      if (src.startsWith(close, i)) { i += close.length; break; }
      if (src.startsWith(escape, i)) {
        i += escape.length;
        const c = src[i++];
        if (c === '(') {
          const codeStart = i;
          i = skipInterpolation(i);
          parts.push({ text }, { code: [codeStart, i] });
          text = '';
          i++;
        } else if (c === 'u') {
          const end = src.indexOf('}', i);
          const code = parseInt(src.slice(i + 1, end), 16);
          if (end < 0 || !(code <= 0x10ffff)) throw new SwiftSyntaxError('Invalid unicode escape', i);
          text += String.fromCodePoint(code);
          i = end + 1;
        } else if (c === '\n') {
          // Line continuation in a multi-line string.
        } else text += ({ n: '\n', t: '\t', r: '\r', '0': '\0' } as Record<string, string>)[c] ?? c;
        continue;
      }
      if (src[i] !== '\r') text += src[i];
      i++;
    }
    parts.push({ text });
    return multi ? dedent(parts) : parts;
  }

  function skipInterpolation(p: number): number {
    let depth = 1;
    while (p < to) {
      const c = src[p];
      if (c === '"') {
        const saved = i;
        i = p;
        lexString(0);
        p = i;
        i = saved;
        continue;
      }
      if (c === '(') depth++;
      if (c === ')' && --depth === 0) return p;
      p++;
    }
    throw new SwiftSyntaxError('Unterminated string interpolation', p);
  }
}

/** Removes the closing delimiter's indentation and the outer newlines of a multi-line string. */
function dedent(parts: RawStrPart[]): RawStrPart[] {
  const last = parts[parts.length - 1].text ?? '';
  const indent = last.slice(last.lastIndexOf('\n') + 1);
  return parts.map((part, n) => {
    if (part.text === undefined) return part;
    let text = part.text;
    if (n === parts.length - 1) text = text.slice(0, Math.max(0, text.lastIndexOf('\n')));
    if (indent) text = text.split('\n' + indent).join('\n');
    if (n === 0) text = text.replace(/^\n/, '');
    if (n === 0 && parts.length === 1 && indent && text.startsWith(indent)) text = text.slice(indent.length);
    return { text };
  });
}

const KNOWN = new Set([
  '=', '==', '===', '!=', '!==', '<', '>', '<=', '>=', '+', '-', '*', '/', '%', '&&', '||', '!', '?', '??', '&', '|', '^', '~',
  '+=', '-=', '*=', '/=', '%=', '&=', '|=', '^=', '...', '..<', '->', '<<', '>>', '&+', '&-', '&*', '.',
]);
