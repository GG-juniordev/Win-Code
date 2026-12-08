import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseSwift, SwiftSyntaxError } from '@preview/parser';

const expr = (code: string): any => {
  const f = parseSwift('t.swift', code);
  const st = f.stmts[0] as any;
  return st.k === 'decl' ? st.d.init : st.e;
};

describe('Swift parser', () => {
  it.each(['ContentView', 'TodoApp'])('parses the %s fixture', (name) => {
    const src = readFileSync(`tests/fixtures/TodoApp/TodoApp/${name}.swift`, 'utf8');
    const file = parseSwift(name, src);
    expect(file.decls.length).toBe(5);
    expect(file.decls.filter((d) => d.k === 'macro').length).toBe(name === 'ContentView' ? 2 : 0);
  });

  it('respects precedence and associativity', () => {
    expect(expr('let x = 1 + 2 * 3')).toMatchObject({ op: '+', r: { op: '*' } });
    expect(expr('let x = 10 - 2 - 3')).toMatchObject({ op: '-', l: { op: '-' } });
    expect(expr('let x = a ?? b ?? c')).toMatchObject({ op: '??', r: { op: '??' } });
    expect(expr('let x = a == b && !c || d')).toMatchObject({ op: '||', l: { op: '&&' } });
  });

  it('distinguishes ternaries, optional chaining and force unwraps', () => {
    expect(expr('let x = done ? .green : .red').k).toBe('cond');
    expect(expr('let x = a?.b?.count')).toMatchObject({ k: 'member', opt: true, base: { opt: true } });
    expect(expr('let x = url!.path')).toMatchObject({ k: 'member', base: { k: 'force' } });
    expect(expr('let x = try? load()')).toMatchObject({ k: 'try', mode: '?' });
  });

  it('parses nested string interpolation', () => {
    const e = expr('let x = "a \\(items.map { "\\($0)!" }.joined(separator: ", ")) b"');
    expect(e.parts).toHaveLength(3);
    expect(e.parts[1].e.k).toBe('call');
  });

  it('strips indentation from multi-line strings', () => {
    expect(expr('let x = """\n    one\n      two\n    """').parts).toEqual(['one\n  two']);
  });

  it('keeps conditions separate from bodies but allows closures in arguments', () => {
    const f = parseSwift('t', 'if items.contains(where: { $0 > 1 }) { print("yes") } else if x { y() }');
    expect(f.stmts[0]).toMatchObject({ k: 'if', else: [{ k: 'if' }] });
  });

  it('parses multiple trailing closures', () => {
    const e = expr('Button { tap() } label: { Text("Go") }');
    expect(e.args.map((a: any) => a.label)).toEqual(['{}', 'label']);
  });

  it('handles modifier chains across lines', () => {
    const f = parseSwift('t', 'Text("a")\n    .bold()\n    .padding(8)\nText("b")');
    expect(f.stmts).toHaveLength(2);
  });

  it('parses enums, switches and patterns', () => {
    const f = parseSwift('t', `
      enum Load: Equatable { case idle, loading(progress: Double), failed(String) }
      func f(_ s: Load) -> String {
        switch s {
        case .idle: return "i"
        case .loading(let p) where p > 0.5: return "half"
        case let .failed(message): return message
        default: break
        }
        return ""
      }`);
    const fn: any = f.decls[1];
    expect(fn.body[0].cases.map((c: any) => c.patterns?.[0].p.k ?? 'default')).toEqual(['case', 'case', 'case', 'default']);
  });

  it('parses accessors, generics and attributes', () => {
    const f: any = parseSwift('t', `
      final class M<T: Hashable>: ObservableObject where T: Sendable {
        @Published private(set) var a: [String: [T]] = [:]
        var b: Int { didSet { save(oldValue) } }
        var c: Int { get { 1 } set { b = newValue } }
        let d = [Int](), e = 2
        init?(x y: Int = 3, @ViewBuilder content: @escaping () -> T) async throws {}
      }`).decls[0];
    expect(f.members.map((m: any) => m.name)).toEqual(['a', 'b', 'c', 'd', 'e', 'init']);
    expect(f.members[1].didSet).toBeTruthy();
    expect(f.members[5].params[1].attrs).toContain('ViewBuilder');
  });

  it('reports the position of syntax errors', () => {
    try {
      parseSwift('t', 'struct A {\n  var x = \n}');
      expect.unreachable();
    } catch (e) {
      expect(e).toBeInstanceOf(SwiftSyntaxError);
      expect((e as SwiftSyntaxError).offset).toBeGreaterThan(15);
    }
  });
});
