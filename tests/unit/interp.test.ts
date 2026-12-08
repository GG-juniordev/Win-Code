import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { Interp } from '@preview/interp';
import { parseSwift } from '@preview/parser';
import { Node, Struct } from '@preview/values';

function load(...sources: string[]) {
  const out: string[] = [];
  const errors: string[] = [];
  const state = { changes: 0 };
  const interp = new Interp({ changed: () => state.changes++, print: (t) => out.push(t), error: (m) => errors.push(m) });
  interp.setFiles(sources.map((s, i) => parseSwift(`f${i}.swift`, s)));
  return { interp, out, errors, state };
}
/** Runs a body inside a function and returns what it printed. */
function run(body: string, decls = '') {
  const { interp, out, errors } = load(`${decls}\nfunc main() {\n${body}\n}`);
  interp.run(() => interp.invoke(interp.funcs.get('main')![0], [], interp.globals));
  expect(errors).toEqual([]);
  return out.join('').trimEnd();
}

describe('interpreter', () => {
  it.each([
    ['print(7 / 2, 7.0 / 2, 7 % 3, -7 / 2)', '3 3.5 1 -3'],
    ['let x: Double = 5\nprint(x, x * 2, Int(x))', '5.0 10.0 5'],
    ['print("a\\(1 + 1)b", [1, 2], ["k": true])', 'a2b [1, 2] ["k": true]'],
    ['print([3, 1, 2].sorted(), [3, 1, 2].sorted(by: >), [1, 2, 3].reduce(0, +))', '[1, 2, 3] [3, 2, 1] 6'],
    ['print((1...5).filter { $0 % 2 == 0 }.map { "\\($0)!" }.joined(separator: ","))', '2!,4!'],
    ['for (i, c) in "ab".enumerated() { print(i, c, terminator: ";") }', '0 a;1 b;'],
    ['var a = [1, 2, 3]\nvar b = a\nb.append(4)\na[0] = 9\nprint(a, b)', '[9, 2, 3] [1, 2, 3, 4]'],
    ['var d = ["a": 1]\nd["b", default: 0] += 2\nd["a"] = nil\nprint(d)', '["b": 2]'],
    ['let n: Int? = nil\nprint(n ?? 5, n?.description ?? "none")', '5 none'],
    ['print(String(format: "%.2f|%03d", 3.14159, 7))', '3.14|007'],
    ['let s = if 1 > 2 { "a" } else { "b" }\nprint(s)', 'b'],
    ['var i = 0\nwhile true { i += 1; if i == 3 { continue }; if i > 4 { break } }\nprint(i)', '5'],
    ['print(stride(from: 0, to: 1, by: 0.5).map { $0 }, zip([1, 2], ["a", "b"]).map { "\\($0)\\($1)" })', '[0.0, 0.5] ["1a", "2b"]'],
    ['print(1234.5.formatted(), 0.25.formatted(.percent), 9.5.formatted(.currency(code: "USD")))', '1,234.5 25% $9.50'],
  ])('runs %s', (code, expected) => expect(run(code)).toBe(expected));

  it('keeps struct value semantics and class reference semantics', () => {
    expect(run(
      'var a = P(x: 1)\nvar b = a\nb.move()\nlet c = C()\nlet d = c\nd.n = 5\nprint(a.x, b.x, c.n)',
      'struct P { var x: Int; mutating func move() { x += 10 } }\nclass C { var n = 0 }',
    )).toBe('1 11 5');
  });

  it('resolves enum shorthand, raw values, associated values and mutation', () => {
    expect(run(
      'var t: Tab = .home\nif t == .home { t.next() }\nprint(t, t.rawValue, Tab.allCases.count, Tab(rawValue: "home")!, text(.failed(code: 4)))',
      `enum Tab: String, CaseIterable { case home, search = "find"; mutating func next() { self = .search } }
       enum Load { case ok, failed(code: Int) }
       func text(_ l: Load) -> String { switch l { case .ok: "ok"; case .failed(let c): "E\\(c)" } }`,
    )).toBe('search find 2 home E4');
  });

  it('supports errors, guard, defer, inout and observers', () => {
    expect(run(
      'defer { print("end") }\nvar n = 1\nbump(&n)\nlet m = M()\nm.v = 3\ndo { try risky(0) } catch E.zero { print("zero", n) } catch { print("other") }',
      `enum E: Error { case zero }
       func bump(_ n: inout Int) { n += 1 }
       func risky(_ n: Int) throws { guard n > 0 else { throw E.zero } }
       class M { var v = 0 { didSet { print(oldValue, v) } } }`,
    )).toBe('0 3\nzero 2\nend');
  });

  it('supports inheritance, protocol defaults, extensions and operators', () => {
    expect(run(
      'print(B().hi(), 4.double, V(x: 1) + V(x: 2) == V(x: 3), [V(x: 2), V(x: 1)].map(\\.x))',
      `protocol Named { var name: String { get } }
       extension Named { func hi() -> String { "hi \\(name)" } }
       class A { var base = "A"; init() {} }
       class B: A, Named { var name: String { base + "B" }; override init() { super.init(); base = "Z" } }
       extension Int { var double: Int { self * 2 } }
       struct V: Equatable { var x: Int; static func + (l: V, r: V) -> V { V(x: l.x + r.x) } }`,
    )).toBe('hi ZB 8 true [2, 1]');
  });

  it('stops infinite loops and runaway recursion', () => {
    for (const body of ['while true {}', 'loop()']) {
      const { interp, errors } = load(`func loop() { loop() }\nfunc main() { ${body} }`);
      interp.run(() => interp.invoke(interp.funcs.get('main')![0], [], interp.globals));
      expect(errors[0]).toMatch(/Stopped/);
    }
  });

  it('runs async code across suspension points', async () => {
    const { interp, out } = load(`
      func load() async throws -> Int { try await Task.sleep(for: .milliseconds(5)); return 42 }
      func main() { Task { print("start"); let v = try await load(); print("got", v) }; print("sync") }`);
    interp.run(() => interp.invoke(interp.funcs.get('main')![0], [], interp.globals));
    await new Promise((r) => setTimeout(r, 60));
    expect(out.join('')).toBe('sync\nstart\ngot 42\n');
  });
});

describe('view evaluation', () => {
  const fixture = ['ContentView', 'TodoApp'].map((f) => readFileSync(`tests/fixtures/TodoApp/TodoApp/${f}.swift`, 'utf8'));
  const env = { values: {}, objects: {} };
  const body = (interp: Interp, v: Struct) => interp.toNodes(interp.getMember(v, 'body'));

  it('builds the fixture preview and mutates state through bindings', () => {
    const { interp, errors, state } = load(...fixture);
    expect(interp.previews.map((p) => p.name)).toEqual(['Preview 1', 'Row']);
    const [root] = interp.previews[0].build();
    const view = root.args[0].v as Struct;
    interp.attach(view, 'root', env);
    const [tree] = body(interp, view);
    expect(tree.kind).toBe('.tint');
    expect(tree.child!.kind).toBe('NavigationStack');
    const before = state.changes;
    const items = interp.ev({ k: 'id', name: '$items', s: 0, z: 0 }, interp.selfScope(view));
    const item = interp.memberBinding(interp.index(items, [{ v: 0 }], { s: 0, z: 0 }, interp.globals), 'isDone');
    item.set(true);
    expect(state.changes).toBeGreaterThan(before);
    expect(interp.getMember(view, 'remaining')).toBe(0);
    expect(errors).toEqual([]);
  });

  it('keeps state across hot reloads unless the initial value changes', () => {
    const src = (init: number, label: string) => `struct V: View { @State var n = ${init}; var body: some View { Text("${label}") } }\n#Preview { V() }`;
    const { interp } = load(src(0, 'a'));
    const mount = () => {
      const v = interp.previews[0].build()[0].args[0].v as Struct;
      interp.attach(v, 'p', env);
      return v;
    };
    interp.setMember(mount(), 'n', 7);
    interp.updateFile(parseSwift('f0.swift', src(0, 'b')));
    expect(interp.getMember(mount(), 'n')).toBe(7);
    interp.updateFile(parseSwift('f0.swift', src(1, 'b')));
    expect(interp.getMember(mount(), 'n')).toBe(1);
  });

  it('turns unknown modifiers into nodes and runs View extensions', () => {
    const { interp } = load('extension View { func card() -> some View { padding(4).background(.red) } }\n#Preview { Text("x").card().shiny(2) }');
    const [n] = interp.previews[0].build();
    const kinds: string[] = [];
    for (let x: Node | undefined = n; x; x = x.child) kinds.push(x.kind);
    expect(kinds).toEqual(['.shiny', '.background', '.padding', 'Text']);
  });
});

describe('bugs found by PulseGlassDemo', () => {
  const value = (src: string) => run(src.split('---')[1], src.split('---')[0]);

  it('keeps nested types with the same name apart', () => {
    expect(value(`
      struct A { enum Filter: String, CaseIterable { case one, two }; var f: Filter = .two; var all: Int { Filter.allCases.count } }
      struct B { enum Filter: String, CaseIterable { case x }; var f = Filter.x; var all: Int { Filter.allCases.count } }
      struct Root { enum Tab: Int { case home = 3 }; var tab: Root.Tab = .home }
      extension B { func label() -> String { f == .x ? "ex" : "?" } }
      ---
      print(A().f, A().all, B().f, B().all, B().label(), A.Filter(rawValue: "one")!, Root().tab.rawValue)`)).toBe('two 2 x 1 ex one 3');
  });
  it('maps optionals', () => expect(value('---let a: Int? = 4; let b: Int? = nil; print(a.map { $0 * 2 } ?? 0, b.map { $0 * 2 } ?? -1, b?.description ?? "none")')).toBe('8 -1 none'));
  it('reads rawValue without self and creates nested enums from raw values', () => expect(value('struct W { enum K: Int { case a = 1, b, c; var next: Int { rawValue + 1 } } }---print(W.K(rawValue: 3)!, W.K.b.next, W.K(rawValue: 9) == nil)')).toBe('c 3 true'));
  it('gives nested closures their own $1', () => expect(value('---let g = ["b": [3, 1], "a": [2]].sorted { $0.key < $1.key }.map { ($0.key, $0.value.sorted { $0 < $1 }) }; print(g[1].1)')).toBe('[1, 3]'));
  it('continues implicit members', () => expect(value('struct P { var n: Int; static let all = [P(n: 5), P(n: 6)] }; func show(_ p: P) -> Int { p.n }---print(show(.all[1]))')).toBe('6'));
});

describe('async code', () => {
  it('returns implicitly, waits along chains, switches on awaited values and catches errors', async () => {
    const { interp, out, errors } = load(`
enum E: Error { case bad }
struct Box { var n: Int; func next() async -> Box { Box(n: n + 1) } }
func list() async -> [Box] { [Box(n: 3), Box(n: 4)] }
func none() async -> Box? { nil }
func fail() async throws -> [Int] { throw E.bad }
func main() { Task {
  print(await list().first!.n, await list()[1].next().next().n, await none()?.n ?? -1)
  switch await list().count { case 2: print("two"); default: print("other") }
  print((try? await fail().first) ?? 9)
  do { _ = try await fail().count } catch { print("caught") }
  for await x in list() where x.n > 3 { print(x.n) }
} }`);
    interp.run(() => interp.invoke(interp.funcs.get('main')![0], [], interp.globals));
    await new Promise((r) => setTimeout(r, 60));
    expect(errors).toEqual([]);
    expect(out.join('')).toBe('3 6 -1\ntwo\n9\ncaught\n4\n');
  });
});
