// Finds iOS 26 APIs used without an availability check. The Windows compiler cannot report
// these, so without this they would only fail in a real iOS build.
import type { Condition, SourceFile } from './ast';

const NEEDS_26 = new Set(['glassEffect', 'glassEffectID', 'glassEffectUnion', 'glassEffectTransition', 'GlassEffectContainer', 'Glass', 'ToolbarSpacer']);

export interface Unguarded { name: string; ios: number; offset: number }

export function unguarded(file: SourceFile, minimum: number): Unguarded[] {
  const out: Unguarded[] = [];
  if (minimum >= 26) return out;
  const note = (name: string, offset: number) => out.push({ name, ios: 26, offset });
  /** iOS version guaranteed when the conditions pass, or with `no`, when they fail. */
  const checked = (conds: Condition[], no: boolean) => (no && conds.length > 1 ? 0 : Math.max(0, ...conds.map((c) => (c.k === 'avail' && c.not === no ? c.ios ?? 0 : 0))));
  const walk = (node: any, ios: number) => {
    if (!node || typeof node !== 'object' || ios >= 26) return;
    if (Array.isArray(node)) {
      let now = ios;
      for (const x of node) { walk(x, now); if (x?.k === 'guard') now = Math.max(now, checked(x.conds, false)); }
      return;
    }
    for (const a of node.attrs ?? []) ios = Math.max(ios, a.ios ?? 0);
    if (node.k === 'if') {
      walk(node.conds, ios);
      walk(node.then, Math.max(ios, checked(node.conds, false)));
      walk(node.else, Math.max(ios, checked(node.conds, true)));
      return;
    }
    if (ios >= 26) return;
    if (node.k === 'member' && node.base && NEEDS_26.has(node.name)) note(`.${node.name}`, node.base.z);
    if (node.k === 'id' && NEEDS_26.has(node.name)) note(node.name, node.s);
    if (node.k === 'call' && node.fn.k === 'member' && node.fn.name === 'buttonStyle') {
      const style = node.args[0]?.value;
      const name = style?.k === 'call' ? style.fn.name : style?.name;
      if (name === 'glass' || name === 'glassProminent') note(`.buttonStyle(.${name})`, style.s);
    }
    for (const v of Object.values(node)) if (typeof v === 'object') walk(v, ios);
  };
  walk(file, minimum);
  return out;
}
