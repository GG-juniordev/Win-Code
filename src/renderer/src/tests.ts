// Finds Swift Testing and XCTest functions in source code for the editor's test diamonds.
import type { TestCase } from '@shared/types';
import { mask } from './swiftStyle';

export interface FoundTest { /** Name without the target, such as `Suite/adds()`. */ name: string; line: number; suite: boolean }

export function findTests(source: string): FoundTest[] {
  if (!/@Test\b|@Suite\b|XCTestCase\b/.test(source)) return [];
  const { code } = mask(source);
  const out: FoundTest[] = [];
  const lineAt = (i: number) => code.slice(0, i).split('\n').length;
  const stack: ({ name: string; xc: boolean; from: number } | null)[] = [];
  const classes = new Set([...code.matchAll(/\bclass\s+(\w+)\s*:\s*[^{]*\bXCTestCase\b/g)].map((m) => m[1]));
  let pending: { name: string; xc: boolean; at: number; suite: boolean } | null = null;
  // Attributes can sit on earlier lines, with arguments, so remember whether one is waiting for a declaration.
  let test = false;
  let suite = false;
  const token = /@(\w+)|\b(struct|class|actor|enum|extension)\s+([\w.]+)|\bfunc\s+(\w+|`[^`]+`)\s*(?:<[^>]*>)?\s*\(|\b(?:var|let|init|import|typealias)\b|[{}(]/g;
  const skip = (i: number) => { let depth = 1; while (i < code.length && depth) { if (code[i] === '(') depth++; if (code[i] === ')') depth--; i++; } return i; };
  for (let m = token.exec(code); m; m = token.exec(code)) {
    const types = stack.filter((s) => s !== null);
    if (m[1]) { if (m[1] === 'Test') test = true; if (m[1] === 'Suite') suite = true; }
    else if (m[2]) {
      // `class func` and `class var` are not types.
      if (m[2] === 'class' && /^(func|var|let)$/.test(m[3])) { token.lastIndex = m.index + 5; continue; }
      pending = { name: m[3].replace(/\./g, '/'), xc: classes.has(m[3]), at: m.index, suite };
      test = suite = false;
    } else if (m[4]) {
      const end = skip(token.lastIndex);
      const list = code.slice(token.lastIndex, end - 1);
      const labels: string[] = [];
      let depth = 0;
      let part = '';
      for (const c of `${list},`) { if ('([{<'.includes(c)) depth++; if (')]}>'.includes(c)) depth--; if (c === ',' && depth <= 0) { if (part.trim()) labels.push(`${/^\s*(?:@\w+\s+)*(\w+|`[^`]+`)/.exec(part)?.[1] ?? '_'}:`); part = ''; } else part += c; }
      const name = types.map((t) => t.name).join('/');
      const xc = types.at(-1)?.xc && /^test/.test(m[4]) && !labels.length;
      if (test || xc) out.push({ name: `${name ? `${name}/` : ''}${m[4]}${test ? `(${labels.join('')})` : ''}`, line: lineAt(m.index), suite: false });
      test = suite = false;
      token.lastIndex = end;
    } else if (m[0] === '(') token.lastIndex = skip(token.lastIndex);
    else if (m[0] === '{') {
      stack.push(pending ? { name: pending.name, xc: pending.xc, from: out.length } : null);
      if (pending) out.push({ name: stack.filter((s) => s !== null).map((s) => s.name).join('/'), line: lineAt(pending.at), suite: true });
      pending = null;
    } else if (m[0] === '}') {
      const t = stack.pop();
      // A type is a suite only when it holds tests.
      if (t && out.length === t.from + 1) out.pop();
    } else test = suite = false;
  }
  return out;
}

/** Tests from the last listing that a diamond stands for. */
export function matching(tests: TestCase[], target: string, t: FoundTest): TestCase[] {
  const id = `${target}.${t.name}`;
  return tests.filter((x) => (t.suite ? x.id.startsWith(`${id}/`) : x.id === id));
}
export const statusOf = (list: TestCase[]): TestCase['status'] => list.some((t) => t.status === 'running') ? 'running' : list.some((t) => t.status === 'failed') ? 'failed' : list.some((t) => t.status === 'passed') ? 'passed' : undefined;
export const targetOf = (path: string) => /\\Tests\\([^\\]+)\\/i.exec(path)?.[1] ?? '';
