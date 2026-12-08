// One formatting pipeline for every language, and live Swift linting.
import type { Issue } from '@shared/types';
import { active, listeners, monaco, openDocs, pathOf, setFormatter } from './editor';
import { optionsFor, PRETTIER_LANGUAGES } from './prettierConfig';
import PrettierWorker from './prettier.worker?worker';
import { api, attempt, get, set, toast } from './store';
import { formatBasic, lintBasic } from './swiftStyle';

export const enabled = (id: string) => !get().settings.disabled.includes(id);

// MARK: Prettier

let worker: Worker | null = null;
let nextId = 1;
const waiting = new Map<number, { resolve: (text: string) => void; reject: (e: Error) => void }>();
/** Prettier is large, so it loads in a worker the first time it is needed. */
function prettier(text: string, parser: string, options: Record<string, unknown>): Promise<string> {
  if (!worker) {
    worker = new PrettierWorker();
    worker.onmessage = (e: MessageEvent<{ id: number; text?: string; error?: string }>) => {
      const w = waiting.get(e.data.id);
      waiting.delete(e.data.id);
      if (e.data.error !== undefined) w?.reject(new Error(e.data.error)); else w?.resolve(e.data.text!);
    };
  }
  return new Promise((resolve, reject) => { const id = nextId++; waiting.set(id, { resolve, reject }); worker!.postMessage({ id, text, parser, options }); });
}

// MARK: Formatting

const extension = (path: string) => path.split('.').at(-1)!.toLowerCase();
/** The name of the formatter for a file, or null when nothing can format it. */
export function formatterFor(path: string): string | null {
  const ext = extension(path);
  if (ext === 'swift') return enabled('wincode.swiftformat') ? { 'swift-format': 'swift-format', swiftformat: 'SwiftFormat', basic: 'Built-in formatter' }[get().settings.swiftFormatter] : null;
  return PRETTIER_LANGUAGES[ext] && enabled('esbenp.prettier-vscode') ? 'Prettier' : null;
}

const read = (path: string) => api.invoke('fs:read', path).catch(() => null);
async function formatted(text: string, path: string): Promise<string | null> {
  const s = get();
  const ext = extension(path);
  if (ext === 'swift') return (await api.invoke('tools:format', text, path, s.settings.swiftFormatter)) ?? formatBasic(text, s.settings.tabWidth);
  const options = await optionsFor(path, s.project!.root, s.settings.prettier, read);
  return options && prettier(text, PRETTIER_LANGUAGES[ext], { ...options, endOfLine: 'lf' });
}

/** Formats a document with one undoable edit that leaves unchanged lines, and the cursor, alone. */
export async function formatModel(model: monaco.editor.ITextModel): Promise<boolean> {
  const path = pathOf(model);
  if (!path || !formatterFor(path)) return false;
  const version = model.getVersionId();
  const before = model.getValue(monaco.editor.EndOfLinePreference.LF);
  const after = await formatted(before, path);
  // Typing during a slow format wins over the format.
  if (after === null || after === before || model.isDisposed() || model.getVersionId() !== version) return after !== null;
  const [a, b] = [before.split('\n'), after.split('\n')];
  let top = 0;
  while (top < a.length && top < b.length && a[top] === b[top]) top++;
  let end = 0;
  while (end < a.length - top && end < b.length - top && a[a.length - 1 - end] === b[b.length - 1 - end]) end++;
  // Replace whole lines from the last one that matched, so the edit stays valid at either end of the file.
  const last = a.length - end;
  const range = top > 0 ? new monaco.Range(top, model.getLineMaxColumn(top), last, model.getLineMaxColumn(Math.max(1, last))) : new monaco.Range(1, 1, Math.max(1, last), last ? model.getLineMaxColumn(last) : 1);
  const lines = b.slice(top, b.length - end);
  const removesTop = !top && !lines.length;
  const text = top > 0 ? (lines.length ? `\n${lines.join('\n')}` : '') : last ? lines.join('\n') : `${lines.join('\n')}\n`;
  model.pushStackElement();
  model.pushEditOperations(active.editor?.getModel() === model ? active.editor.getSelections() : [], [removesTop ? { range: new monaco.Range(1, 1, last + 1, 1), text: '' } : { range, text }], () => null);
  model.pushStackElement();
  return true;
}

export async function formatActive() {
  const model = active.editor?.getModel();
  const path = model && pathOf(model);
  if (!model || !path) return;
  const name = formatterFor(path);
  if (!name) { toast(`No formatter for .${extension(path)} files is turned on`, true); return; }
  const ok = await attempt(formatModel(model));
  if (ok) toast(`Formatted with ${name}`);
  else if (ok === false) toast('Prettier is set to ignore this file');
}

// MARK: Linting

const timers = new Map<string, number>();
async function lint(path: string, model: monaco.editor.ITextModel) {
  const project = get().project;
  if (!project?.trusted || !enabled('wincode.swiftlint') || model.isDisposed()) return;
  const version = model.getVersionId();
  const text = model.getValue();
  const issues: Issue[] = (await api.invoke('tools:lint', text, path).catch(() => null)) ?? lintBasic(text, path);
  if (model.isDisposed() || model.getVersionId() !== version || get().project?.root !== project.root) return;
  // Editors indent blank lines as you type, so space there is not worth a warning. Formatting removes it.
  // Space after the caret is usually about to be typed on.
  const caret = active.editor?.getModel() === model ? active.editor.getPosition()?.lineNumber : 0;
  const quiet = (i: Issue) => i.message.endsWith('(trailing_whitespace)') && (i.line === caret || !i.line || i.line > model.getLineCount() || !model.getLineContent(i.line).trim());
  set((s) => ({ lintIssues: { ...s.lintIssues, [path]: issues.filter((i) => !quiet(i)) } }));
}
const soon = (path: string, model: monaco.editor.ITextModel, ms: number) => {
  if (!path.endsWith('.swift')) return;
  clearTimeout(timers.get(path));
  timers.set(path, window.setTimeout(() => void lint(path, model), ms));
};
export function relint() {
  if (!enabled('wincode.swiftlint')) { set({ lintIssues: {} }); return; }
  for (const d of openDocs()) soon(d.path, d.model, 0);
}

export function setupFormatting() {
  setFormatter(async (model) => { await formatModel(model); });
  listeners.opened.add((path, model) => soon(path, model, 300));
  listeners.changed.add((path, model) => soon(path, model, 700));
  listeners.changed.add((path) => { if (get().coverage.some((f) => f.path === path && Object.keys(f.lines).length)) set((s) => ({ coverage: s.coverage.map((f) => (f.path === path ? { ...f, lines: {} } : f)) })); });
  listeners.closed.add((path) => set((s) => { const lintIssues = { ...s.lintIssues }; delete lintIssues[path]; return { lintIssues }; }));
}
