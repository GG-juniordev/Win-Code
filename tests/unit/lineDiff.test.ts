import { describe, expect, it } from 'vitest';
import { lineDiff } from '../../src/renderer/src/lineDiff';

const diff = (a: string, b: string) => lineDiff(a.split(''), b.split('')).map((c) => `${c.kind} ${c.from}-${c.to} ${c.old.join('')}`);

describe('line diff', () => {
  it('finds additions, changes and deletions', () => {
    expect(diff('abcdef', 'abXcdef')).toEqual(['added 3-3 ']);
    expect(diff('abcdef', 'abef')).toEqual(['deleted 3-2 cd']);
    expect(diff('abcdef', 'abZdeYf')).toEqual(['changed 3-3 c', 'added 6-6 ']);
    expect(diff('', 'ab')).toEqual(['added 1-2 ']);
    expect(diff('abc', 'abc')).toEqual([]);
  });
  it('always describes how to get from one text to the other', () => {
    let seed = 7;
    const random = (n: number) => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n; };
    for (let t = 0; t < 400; t++) {
      const [a, b] = [0, 1].map(() => Array.from({ length: random(14) }, () => 'abc'[random(3)]));
      const back = [...b];
      for (const c of lineDiff(a, b).reverse()) back.splice(c.from - 1, c.to - c.from + 1, ...c.old);
      expect(back).toEqual(a);
    }
  });
});
