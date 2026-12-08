// Gives nested types unique names when their short name is ambiguous, so two views can each
// have an `enum Filter`, and a nested `enum Tab` does not replace SwiftUI's Tab.
import type { SourceFile, TypeDecl } from './ast';

const SWIFTUI = new Set([
  'Tab', 'Section', 'Image', 'Text', 'Label', 'Color', 'Path', 'State', 'Binding', 'Button', 'List', 'Form', 'Menu', 'Link', 'Group', 'Grid', 'Toggle', 'Slider', 'Picker', 'Stepper', 'Gauge', 'Divider', 'Spacer', 'Circle', 'Rectangle', 'Capsule',
  'Font', 'Gradient', 'Shape', 'View', 'Task', 'Date', 'URL', 'Timer', 'Set', 'Array', 'String', 'Int', 'Double', 'Bool', 'Result', 'Edge', 'Axis', 'Angle', 'Animation', 'Layout', 'Glass', 'Optional', 'Dictionary', 'Data', 'Error', 'Range',
]);
export const SEPARATOR = '·';
/** The name a developer wrote, without the prefix added here. */
export const shortName = (name: string) => name.slice(name.lastIndexOf(SEPARATOR) + 1);

const done = new WeakMap<SourceFile, { signature: string; file: SourceFile }>();

type Names = Map<string, string>;

export function disambiguate(files: SourceFile[]): SourceFile[] {
  const count = new Map<string, number>();
  const each = (list: unknown[], f: (d: TypeDecl, outer: string[]) => void, outer: string[] = []) => {
    for (const d of list as TypeDecl[]) if (d.k === 'type') { if (d.kind !== 'extension') f(d, outer); each(d.members, f, [...outer, d.name]); }
  };
  for (const file of files) each(file.decls, (d) => count.set(d.name, (count.get(d.name) ?? 0) + 1));
  /** Renamed types by the type that contains them. */
  const inside = new Map<string, Names>();
  for (const file of files) each(file.decls, (d, outer) => {
    if (!outer.length || ((count.get(d.name) ?? 0) < 2 && !SWIFTUI.has(d.name))) return;
    const parent = outer.at(-1)!;
    if (!inside.has(parent)) inside.set(parent, new Map());
    inside.get(parent)!.set(d.name, `${parent}${SEPARATOR}${d.name}`);
  });
  if (!inside.size) return files;

  const dotted = (name: string): string => {
    const parts = name.split('.');
    for (let i = 0; i + 1 < parts.length; i++) { const to = inside.get(parts[i])?.get(parts[i + 1]); if (to) return [to, ...parts.slice(i + 2)].join('.'); }
    return name;
  };
  const visit = (node: any, names: Names, parent: string): any => {
    if (!node || typeof node !== 'object') return node;
    if (Array.isArray(node)) return node.map((x) => visit(x, names, parent));
    if (node.k === 'type') {
      const own = new Map([...names, ...(inside.get(node.name) ?? [])]);
      const renamed = (node.kind !== 'extension' && inside.get(parent)?.get(node.name)) || dotted(names.get(node.name) ?? node.name);
      return { ...node, name: renamed, inherits: node.inherits.map((n: string) => names.get(n) ?? dotted(n)), members: visit(node.members, own, node.name), cases: visit(node.cases, own, node.name) };
    }
    // `Outer.Inner` used as a value.
    if (node.k === 'member' && node.base?.k === 'id' && inside.get(node.base.name)?.has(node.name)) return { k: 'id', name: inside.get(node.base.name)!.get(node.name), s: node.s, z: node.z };
    const out: any = {};
    for (const key of Object.keys(node)) out[key] = visit(node[key], names, parent);
    if (node.k === 'id' && names.has(node.name)) out.name = names.get(node.name);
    // Type references have `n` instead of `k`.
    if (typeof node.n === 'string') out.n = (node.q ? inside.get(node.q)?.get(node.n) : names.get(node.n)) ?? node.n;
    return out;
  };
  // Files that did not change keep their result, so an edit only rewrites one file.
  const signature = JSON.stringify([...inside].map(([k, v]) => [k, [...v]]));
  return files.map((f) => {
    const known = done.get(f);
    if (known?.signature === signature) return known.file;
    const file = { ...f, decls: visit(f.decls, new Map(), ''), stmts: visit(f.stmts, new Map(), '') };
    done.set(f, { signature, file });
    return file;
  });
}
