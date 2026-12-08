// Language and Foundation features the Atlas test app showed were missing.
import { describe, expect, it } from 'vitest';
import { Interp } from '@preview/interp';
import { parseSwift } from '@preview/parser';

async function run(body: string, decls = '') {
  const out: string[] = [];
  const interp = new Interp({ changed: () => {}, print: (t) => out.push(t), error: (m) => out.push(`ERROR ${m}\n`) });
  interp.setFiles([parseSwift('a.swift', `${decls}\nfunc main() async {\n${body}\n}`)]);
  await interp.run(() => interp.invoke(interp.funcs.get('main')![0], [], interp.globals));
  return out.join('').trimEnd().split('\n');
}

describe('Codable', () => {
  const types = `
    struct Page: Codable { enum Kind: String, Codable { case a, b }; let kind: Kind; var tags: [String: [Int]]; var note: String?; var at: Date; var price: Decimal; let version = 2 }
    struct Keyed: Codable { enum CodingKeys: String, CodingKey { case name = "full_name" }; var name: String; var cached = 5 }
    struct Other: Codable { enum CodingKeys: String, CodingKey { case name = "n" }; var name: String }
    struct Manual: Codable {
      var width: Int; var label: String
      enum CodingKeys: CodingKey { case size, label }
      init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        width = try c.decode(Int.self, forKey: .size) * 2
        label = try c.decodeIfPresent(String.self, forKey: .label) ?? "none"
      }
      func encode(to encoder: Encoder) throws { var c = encoder.container(keyedBy: CodingKeys.self); try c.encode(width, forKey: .size) }
    }
    func load<T: Decodable>(_ type: T.Type, _ json: String) throws -> T { try JSONDecoder().decode(type, from: Data(json.utf8)) }`;

  it('decodes and encodes synthesized types', async () => expect(await run(`
    let d = JSONDecoder(); d.dateDecodingStrategy = .iso8601
    let p = try! d.decode([Page].self, from: Data("""
    [{"kind": "b", "tags": {"x": [1, 2]}, "at": "2026-01-02T03:04:05Z", "price": 10}]
    """.utf8))[0]
    print(p.kind, p.tags["x"]!, p.note ?? "nil", p.price, p.version)
    let e = JSONEncoder(); e.dateEncodingStrategy = .iso8601; e.outputFormatting = [.sortedKeys]
    print(String(data: try! e.encode(p), encoding: .utf8)!)
  `, types)).toEqual(['b [1, 2] nil 10 2', '{"at":"2026-01-02T03:04:05Z","kind":"b","price":10,"tags":{"x":[1,2]},"version":2}']));

  it('follows CodingKeys of the right type and hand-written conformances', async () => expect(await run(`
    let k = try! load(Keyed.self, "{\\"full_name\\": \\"Ada\\"}")
    let o = try! load(Other.self, "{\\"n\\": \\"Bo\\"}")
    let m = try! load(Manual.self, "{\\"size\\": 4}")
    print(k.name, k.cached, o.name, m.width, m.label)
    print(String(data: try! JSONEncoder().encode(m), encoding: .utf8)!)
  `, types)).toEqual(['Ada 5 Bo 8 none', '{"size":8}']));

  it('explains what is wrong with the data', async () => expect(await run(`
    for json in ["{}", "{\\"n\\": 3}", "{\\"n\\": null}", "oops"] {
      do { _ = try load(Other.self, json) }
      catch DecodingError.keyNotFound(let key, _) { print("missing") }
      catch let error as DecodingError { print(error, "/", error.localizedDescription) }
      catch { print("other") }
    }`, types)).toEqual([
    'missing',
    'typeMismatch: Expected to decode String but found a number instead at n / The data couldn’t be read because it isn’t in the correct format.',
    'valueNotFound: Expected String but found null instead at n / The data couldn’t be read because it is missing.',
    'dataCorrupted: The given data was not valid JSON. / The data couldn’t be read because it isn’t in the correct format.',
  ]));

  it('converts snake case and dates both ways', async () => expect(await run(`
    let d = JSONDecoder(); d.keyDecodingStrategy = .convertFromSnakeCase; d.dateDecodingStrategy = .secondsSince1970
    let r = try! d.decode(Row.self, from: "{\\"first_name\\": \\"Ada\\", \\"born_at\\": 60}".data(using: .utf8)!)
    let e = JSONEncoder(); e.keyEncodingStrategy = .convertToSnakeCase; e.dateEncodingStrategy = .secondsSince1970
    print(r.firstName, String(decoding: try! e.encode(r), as: UTF8.self))
  `, 'struct Row: Codable { var firstName: String; var bornAt: Date }')).toEqual(['Ada {"first_name":"Ada","born_at":60}']));
});

describe('language features', () => {
  it('runs custom property wrappers', async () => expect(await run(`
    var m = Mix(); m.level += 40; print(m.level, m.$level)
    m.level = -3; print(m.level, Mix(level: 4).level, m.name)
    let copy = m; m.level = 7; print(copy.level, m.level)
  `, `
    @propertyWrapper struct Limit { private var v: Int; let r: ClosedRange<Int>
      init(wrappedValue: Int, _ r: ClosedRange<Int>) { self.r = r; v = min(max(wrappedValue, r.lowerBound), r.upperBound) }
      var wrappedValue: Int { get { v } set { v = min(max(newValue, r.lowerBound), r.upperBound) } }
      var projectedValue: String { "\\(v) of \\(r.upperBound)" } }
    @propertyWrapper struct Upper { var wrappedValue: String { didSet { wrappedValue = wrappedValue.uppercased() } }; init(wrappedValue: String) { self.wrappedValue = wrappedValue.uppercased() } }
    struct Mix { @Limit(0...10) var level = 5; @Upper var name = "mix" }`)).toEqual(['10 10 of 10', '0 4 MIX', '0 7']));

  it('writes through custom subscripts', async () => expect(await run(`
    var b = Board(); b[2] = "x"; b[name: "two"]? += "y"; b[name: "no"]? += "z"; print(b.cells, b[2])
  `, `struct Board { var cells = ["a", "b", "c"]
      subscript(i: Int) -> String { get { cells[i] } set { cells[i] = newValue } }
      subscript(name n: String) -> String? { get { n == "two" ? cells[2] : nil } set { if let newValue { cells[2] = newValue } } } }`)).toEqual(['["a", "b", "xy"] xy']));

  it('compares with nil without calling a custom ==', async () => expect(await run('let a: P? = P(id: 1); let b: P? = nil; print(a == nil, b == nil, a != nil, a == b, a == P(id: 1))', 'struct P { var id: Int; static func == (x: P, y: P) -> Bool { x.id == y.id } }')).toEqual(['false true true false true']));

  it('keeps decimals exact', async () => expect(await run('let a: Decimal = 0.1; let b: Decimal = 0.2; print(a + b, Decimal(3) * 2, [a, b].reduce(0, +))\nprint(0.1 + 0.2 == 0.3)')).toEqual(['0.3 6 0.3', 'false']));

  it('streams values, stops early and passes errors on', async () => expect(await run(`
    for await n in count(3) { print(n) }
    for await n in count(9) { if n == 2 { break } }
    let risky = AsyncThrowingStream<Int, Error> { c in c.yield(7); c.finish(throwing: Bad.oops) }
    do { for try await n in risky { print(n) } } catch { print("caught", error) }
  `, `enum Bad: Error { case oops }
    func count(_ to: Int) -> AsyncStream<Int> { AsyncStream { c in c.onTermination = { print("end", $0) }; for i in 1...to { c.yield(i) }; if to < 5 { c.finish() } } }`)).toEqual(['end finished', '1', '2', '3', 'end cancelled', '7', 'caught oops']));

  it('remembers UserDefaults, counts and compares', async () => expect(await run(`
    let d = UserDefaults.standard; d.set([1, 2], forKey: "a"); print(d.array(forKey: "a") ?? [], d.integer(forKey: "b"), d.string(forKey: "c") ?? "nil")
    print([1, 2, 3].count(where: { $0 > 1 }), "a".localizedCompare("B") == .orderedAscending, 12345.formatted(.number.grouping(.never)))
    print(Failure.offline.localizedDescription)
  `, 'enum Failure: LocalizedError { case offline; var errorDescription: String? { "No connection" } }')).toEqual(['[1, 2] 0 nil', '2 true 12345', 'No connection']));
});
