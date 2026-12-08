import { describe, expect, it } from 'vitest';
import { unguarded } from '@preview/availability';
import { mergeBlobs, outline, type Blob } from '@preview/glass';
import { Interp } from '@preview/interp';
import { parseSwift } from '@preview/parser';
import { findChain, formatGlass, parseGlass, setMaterial, setModifier } from '../../src/renderer/src/attributes';

describe('iOS versions', () => {
  const run = (ios: number, cond: string) => {
    const out: string[] = [];
    const interp = new Interp({ changed: () => {}, print: (t) => out.push(t.trim()), error: (m) => out.push(m) });
    interp.ios = ios;
    interp.setFiles([parseSwift('a.swift', `func main() { if ${cond} { print("yes") } else { print("no") } }`)]);
    interp.run(() => interp.ev({ k: 'call', fn: { k: 'id', name: 'main', s: 0, z: 0 }, args: [], s: 0, z: 0 }, interp.globals));
    return out[0];
  };
  it.each([
    ['#available(iOS 26, *)', 'yes', 'no', 'no'], ['#available(iOS 18.4, macOS 15.0, *)', 'yes', 'yes', 'no'], ['#available(macOS 99, *)', 'yes', 'yes', 'yes'],
    ['#unavailable(iOS 26.0.1)', 'no', 'yes', 'yes'], ['1 > 0, #available(iOS 17, *)', 'yes', 'yes', 'yes'],
  ])('evaluates %s', (cond, a, b, c) => expect([26, 18, 17].map((v) => run(v, cond))).toEqual([a, b, c]));

  it('finds iOS 26 APIs that a real build would reject', () => {
    const src = `import SwiftUI
struct A: View { var body: some View {
  Text("bad").glassEffect()
  if #available(iOS 26, *) { Text("ok").glassEffect() } else { Text("bad").buttonStyle(.glass) }
  if #unavailable(iOS 26) { Text("old") } else { GlassEffectContainer { Text("ok") } }
} }
@available(iOS 26, *) struct B: View { var body: some View { Text("ok").glassEffect() } }
func f() { guard #available(iOS 26, *) else { return }; _ = Glass.regular }`;
    const found = unguarded(parseSwift('a.swift', src), 17);
    expect(found.map((u) => [u.name, src.slice(0, u.offset).split('\n').length])).toEqual([['.glassEffect', 3], ['.buttonStyle(.glass)', 4]]);
    expect(unguarded(parseSwift('a.swift', src), 26)).toEqual([]);
  });
});

describe('glass attributes', () => {
  it.each(['', '.clear', '.regular.tint(.blue).interactive()', 'in: .circle', '.clear.tint(.red), in: .rect(cornerRadius: 14)', '.regular.tint(Color(red: 1, green: 0, blue: 0).opacity(0.5))', '.clear, in: MyShape(inner: f(in: 2))'])('round-trips (%s)', (args) => expect(formatGlass(parseGlass(args))).toBe(args));
  it('reads equivalent spellings', () => {
    expect(formatGlass(parseGlass('Glass.regular, in: Capsule()'))).toBe('');
    expect(parseGlass('.regular.interactive(false)').interactive).toBe(false);
  });
  it('edits materials without touching other backgrounds', () => {
    const src = 'import SwiftUI\nstruct A: View {\n    var body: some View {\n        Text("a")\n            .background(.blue)\n    }\n}\n';
    const chain = (s: string) => findChain(parseSwift('a.swift', s), s, s.indexOf('Text('))!;
    const apply = (s: string, e: { start: number; end: number; text: string }) => s.slice(0, e.start) + e.text + s.slice(e.end);
    const added = apply(src, setMaterial(chain(src), src, 'thinMaterial')!);
    expect(added).toContain('.background(.blue)\n            .background(.thinMaterial, in: .rect(cornerRadius: 16))');
    expect(apply(added, setMaterial(chain(added), added, 'thickMaterial')!)).toContain('.background(.blue)\n            .background(.thickMaterial, in: .rect(cornerRadius: 16))');
    expect(apply(added, setMaterial(chain(added), added, '')!)).toBe(src);
    expect(apply(src, setModifier(chain(src), src, 'glassEffect', '')!)).toContain('.background(.blue)\n            .glassEffect()');
  });
});

describe('merged glass', () => {
  const blob = (x: number, y = 0): Blob => ({ x, y, w: 40, h: 40, r: 20, tint: '' });
  it('touches at half the spacing, as iOS does', () => {
    const parts = (gap: number) => (mergeBlobs([blob(0), blob(40 + gap)], 20)[0].d.match(/M/g) ?? []).length;
    expect([2, 8, 9.500, 10.500, 14].map(parts)).toEqual([1, 1, 1, 2, 2]);
    // The outline stays on the shape where nothing is near.
    const xs = [...outline([blob(0)], 20).matchAll(/[ML](-?[\d.]+)/g)].map((m) => Number(m[1]));
    expect([Math.min(...xs), Math.max(...xs)].map((x) => Math.round(x))).toEqual([0, 40]);
  });
  it('joins shapes only when they are closer than the spacing', () => {
    expect(mergeBlobs([blob(0), blob(50), blob(200)], 20).map((u) => u.members)).toEqual([[0, 1]]);
    expect(mergeBlobs([blob(0), blob(50)], 10)).toEqual([]);
    expect(mergeBlobs([blob(0), blob(0, 50), blob(0, 100)], 20).map((u) => u.members)).toEqual([[0, 1, 2]]);
    expect(mergeBlobs([blob(0), blob(50)], 20)[0].d).not.toContain('NaN');
  });
});
