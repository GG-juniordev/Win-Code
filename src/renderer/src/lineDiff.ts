// Line-by-line differences for the editor's change bars.

/** Lines `from`–`to` of the new text (1-based, inclusive) replaced `old`. Deletions have `to` one less than `from`. */
export interface LineChange { kind: 'added' | 'changed' | 'deleted'; from: number; to: number; old: string[] }

export function lineDiff(before: string[], after: string[]): LineChange[] {
  let top = 0;
  while (top < before.length && top < after.length && before[top] === after[top]) top++;
  let end = 0;
  while (end < before.length - top && end < after.length - top && before[before.length - 1 - end] === after[after.length - 1 - end]) end++;
  const a = before.slice(top, before.length - end);
  const b = after.slice(top, after.length - end);
  const same = matches(a, b);
  const out: LineChange[] = [];
  let i = 0;
  let j = 0;
  for (const [x, y] of [...same, [a.length, b.length]]) {
    if (x > i || y > j) out.push({ kind: x === i ? 'added' : y === j ? 'deleted' : 'changed', from: top + j + 1, to: top + y, old: a.slice(i, x) });
    i = x + 1;
    j = y + 1;
  }
  return out;
}

/** Pairs of unchanged lines, from Myers' shortest edit script. Very different texts count as fully changed. */
function matches(a: string[], b: string[], limit = 1500): [number, number][] {
  if (!a.length || !b.length) return [];
  const max = Math.min(limit, a.length + b.length);
  const at = new Int32Array(2 * max + 3);
  const history: Int32Array[] = [];
  for (let d = 0; d <= max; d++) {
    history.push(at.slice(max + 1 - d - 1, max + 1 + d + 2));
    for (let k = -d; k <= d; k += 2) {
      const o = max + 1 + k;
      let x = k === -d || (k !== d && at[o - 1] < at[o + 1]) ? at[o + 1] : at[o - 1] + 1;
      let y = x - k;
      while (x < a.length && y < b.length && a[x] === b[y]) { x++; y++; }
      at[o] = x;
      if (x >= a.length && y >= b.length) return walk(history, a.length, b.length);
    }
  }
  return [];
}
function walk(history: Int32Array[], x: number, y: number): [number, number][] {
  const out: [number, number][] = [];
  for (let d = history.length - 1; d >= 0; d--) {
    // Each saved row starts at diagonal -d - 1.
    const was = (k: number) => history[d][k + d + 1];
    const k = x - y;
    const from = k === -d || (k !== d && was(k - 1) < was(k + 1)) ? k + 1 : k - 1;
    const px = d ? was(from) : 0;
    const py = d ? px - from : 0;
    while (x > px && y > py) out.push([--x, --y]);
    x = px;
    y = py;
  }
  return out.reverse();
}
