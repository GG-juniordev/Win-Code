// Reshapes a recorded call tree for the Time Profiler.
import type { ProfileNode } from '@shared/types';

export interface CallNode { key: string; name: string; file?: string; line?: number; self: number; total: number; children: CallNode[] }

const total = (n: ProfileNode): number => n.weight + n.children.reduce((s, c) => s + total(c), 0);

/** Folds code outside the project into whatever called it. */
export function hideSystem(root: ProfileNode, mine: (n: ProfileNode) => boolean): ProfileNode {
  const fold = (n: ProfileNode): ProfileNode => {
    let weight = n.weight;
    const children: ProfileNode[] = [];
    for (const c of n.children.map(fold)) {
      if (mine(c)) { children.push(c); continue; }
      weight += c.weight;
      children.push(...c.children);
    }
    return { ...n, weight, children: merge(children) };
  };
  const out = fold(root);
  // Time with no project code below it stays visible as one row.
  return out.weight ? { ...out, weight: 0, children: [...out.children, { name: 'System', weight: out.weight, children: [] }] } : out;
}

function merge(list: ProfileNode[]): ProfileNode[] {
  const out = new Map<string, ProfileNode>();
  for (const n of list) {
    const key = `${n.name}|${n.file ?? ''}`;
    const was = out.get(key);
    out.set(key, was ? { ...was, weight: was.weight + n.weight, children: merge([...was.children, ...n.children]) } : n);
  }
  return [...out.values()];
}

/** Starts from the functions doing the work, with their callers below. */
export function invert(root: ProfileNode): ProfileNode {
  const out: ProfileNode = { name: '', weight: 0, children: [] };
  const walk = (n: ProfileNode, callers: ProfileNode[]) => {
    if (n.weight && n !== root) {
      // Every row carries the weight at its deepest caller, so totals add up.
      let at = out;
      for (const c of [n, ...[...callers].reverse()]) {
        let next = at.children.find((x) => x.name === c.name && x.file === c.file);
        if (!next) at.children.push((next = { name: c.name, file: c.file, line: c.line, weight: 0, children: [] }));
        at = next;
      }
      at.weight += n.weight;
    }
    for (const c of n.children) walk(c, n === root ? [] : [...callers, n]);
  };
  walk(root, []);
  return out;
}

export function callTree(root: ProfileNode, key = ''): CallNode[] {
  return root.children
    .map((n): CallNode => { const k = `${key}/${n.name}|${n.file ?? ''}`; return { key: k, name: n.name, file: n.file, line: n.line, self: n.weight, total: total(n), children: callTree(n, k) }; })
    .filter((n) => n.total > 0)
    .sort((a, b) => b.total - a.total);
}

/** Rows to open at first: the most expensive path, while it stays dominant. */
export function heaviest(list: CallNode[]): Set<string> {
  const out = new Set<string>();
  for (let n = list[0]; n && out.size < 12; n = n.children[0]) { out.add(n.key); if (!n.children[0] || n.children[0].total < n.total * 0.4) break; }
  return out;
}
