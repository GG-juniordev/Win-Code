// Opening, closing and moving between editor tabs.
import { closeDoc, docFor, ensureDoc, monaco, settle } from './editor';
import { attempt, get, isFile, set } from './store';

/** A position to reveal once the file's editor is mounted. */
export const reveal: { target: { path: string; line: number; column: number; end?: monaco.IPosition } | null; apply: (() => void) | null } = { target: null, apply: null };

const back: { tab: string; line: number }[] = [];
const forward: { tab: string; line: number }[] = [];
const here = () => { const s = get(); const tab = s.groups[s.activeGroup].active; return tab ? { tab, line: s.cursor?.file === tab ? s.cursor.line : 1 } : null; };
const remember = () => { const h = here(); if (h && (back.at(-1)?.tab !== h.tab || back.at(-1)?.line !== h.line)) back.push(h); forward.length = 0; };

export function openTab(tab: string, group = get().activeGroup) {
  set((s) => ({ activeGroup: group, groups: s.groups.map((g, i) => (i === group ? { tabs: g.tabs.includes(tab) ? g.tabs : [...g.tabs, tab], active: tab } : g)) }));
}

/** Files shown by WinCode's own viewers rather than the code editor. */
export const custom = /\.(xcassets|png|jpe?g|gif|webp|svg)$/i;

export async function openFile(path: string, line?: number, column = 1, end?: monaco.IPosition) {
  remember();
  if (!custom.test(path)) {
    const doc = await attempt(ensureDoc(path));
    if (!doc) return;
    path = doc.path;
  }
  if (line) reveal.target = { path, line, column, end };
  openTab(path);
  if (line) requestAnimationFrame(() => reveal.apply?.());
}

export function go(direction: 'back' | 'forward') {
  const [from, to] = direction === 'back' ? [back, forward] : [forward, back];
  const target = from.pop();
  const h = here();
  if (!target) return;
  if (h) to.push(h);
  if (isFile(target.tab)) reveal.target = { path: target.tab, line: target.line, column: 1 };
  openTab(target.tab);
  requestAnimationFrame(() => reveal.apply?.());
}

export async function closeTab(tab: string, group = get().activeGroup) {
  if (get().dirty[tab] && get().groups.filter((g) => g.tabs.includes(tab)).length === 1 && !(await settle([tab]))) return;
  set((s) => {
    const groups = s.groups.map((g, i) => {
      if (i !== group) return g;
      const at = g.tabs.indexOf(tab);
      const tabs = g.tabs.filter((t) => t !== tab);
      return { tabs, active: g.active === tab ? tabs[Math.min(at, tabs.length - 1)] ?? null : g.active };
    });
    const kept = groups.filter((g, i) => g.tabs.length > 0 || (i === 0 && groups.every((x) => !x.tabs.length)));
    return { groups: kept.length ? kept : [{ tabs: [], active: null }], activeGroup: Math.min(s.activeGroup, Math.max(0, kept.length - 1)) };
  });
  if (isFile(tab) && !get().groups.some((g) => g.tabs.includes(tab))) closeDoc(tab);
}

export function splitEditor() {
  const s = get();
  const g = s.groups[s.activeGroup];
  if (!g.active || s.groups.length >= 3) return;
  set({ groups: [...s.groups.slice(0, s.activeGroup + 1), { tabs: [g.active], active: g.active }, ...s.groups.slice(s.activeGroup + 1)], activeGroup: s.activeGroup + 1 });
}

/** Selects a source range given as character offsets. */
export async function revealOffsets(path: string, start: number, end: number) {
  const doc = docFor(path) ?? (await attempt(ensureDoc(path)));
  if (!doc) return;
  // Previews count characters with CRLF intact, which matches the model's own text.
  const a = doc.model.getPositionAt(start);
  const b = doc.model.getPositionAt(end);
  await openFile(doc.path, a.lineNumber, a.column, b);
}
