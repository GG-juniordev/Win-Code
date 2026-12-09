// SF Symbols in the editor: completion with pictures, small icons beside names, and a browser.
import { XcodeTooltip } from './Tooltip';
import { useMemo, useState } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { glyph, Symbol, symbolNames } from '@preview/symbols';
import { active, insertSnippet, listeners, monaco, openDocs } from './editor';
import { enabled } from './formatting';
import { toast } from './store';
import { FilterField } from './ui';

const ID = 'wincode.sfsymbols';
/** Matches the string after `systemName:` or `systemImage:` up to the caret. */
const OPEN = /\b(?:systemName|systemImage):\s*"([\w.]*)$/;

const svg = (name: string, color: string) => `data:image/svg+xml;base64,${btoa(renderToStaticMarkup(<Symbol name={name} size={40} weight={400} />).replace(/ (style|class)="[^"]*"/g, '').replace(/width="24" height="24"/, 'width="48" height="48"').replace(/currentColor/g, color))}`;
const variants = (list: string[]) => list.flatMap((n) => (/\.fill|^(chevron|xmark|plus$|minus$|checkmark$|arrow\.(up|down|left|right)$|ellipsis$|magnifyingglass$|line\.|list\.)/.test(n) ? [n] : [n, `${n}.fill`]));

let opened = false;
/** The pictures are in the details pane, which Monaco keeps closed until it is opened once. */
function showDetails() {
  if (opened) return;
  const t = setInterval(() => {
    if (!document.querySelector('.suggest-widget.visible .monaco-list-row.focused')) return;
    clearInterval(t);
    if (!document.querySelector('.suggest-details-container .suggest-details')?.checkVisibility()) active.editor?.trigger('symbols', 'toggleSuggestionDetails', {});
    opened = true;
  }, 40);
  setTimeout(() => clearInterval(t), 2000);
}

export function setupSymbols() {
  monaco.languages.registerCompletionItemProvider('swift', {
    triggerCharacters: ['"', '.'],
    provideCompletionItems(model, pos) {
      const typed = OPEN.exec(model.getLineContent(pos.lineNumber).slice(0, pos.column - 1));
      if (!typed || !enabled(ID)) return { suggestions: [] };
      showDetails();
      const rest = /^[\w.]*/.exec(model.getLineContent(pos.lineNumber).slice(pos.column - 1))![0].length;
      const range = new monaco.Range(pos.lineNumber, pos.column - typed[1].length, pos.lineNumber, pos.column + rest);
      return { suggestions: variants(symbolNames()).map((name) => ({ label: { label: name, description: 'SF Symbol' }, kind: monaco.languages.CompletionItemKind.Constant, insertText: name, filterText: name, range, sortText: name.startsWith(typed[1]) ? `0${name}` : `1${name}` })) };
    },
    resolveCompletionItem: (item) => {
      const name = typeof item.label === 'string' ? item.label : item.label.label;
      return { ...item, documentation: { value: `![${name}](${svg(name, document.documentElement.dataset.appearance === 'light' ? '#1d1d1f' : '#f5f5f7')})\n\nWinCode’s stand-in for Apple’s symbol. A real iPhone shows the original.` } };
    },
  });

  // A small picture after each symbol name in the code.
  const shown = new Map<string, string[]>();
  const styled = new Set<string>();
  const sheet = document.head.appendChild(document.createElement('style'));
  const draw = (path: string, model: monaco.editor.ITextModel) => {
    if (!path.endsWith('.swift') || model.isDisposed()) return;
    const out: monaco.editor.IModelDeltaDecoration[] = [];
    if (enabled(ID)) for (const m of model.getValue().matchAll(/\b(?:systemName|systemImage):\s*"([\w.]+)"/g)) {
      const name = m[1];
      if (!glyph(name)) continue;
      const cls = `sf-${name.replace(/\W/g, '-')}`;
      if (!styled.has(cls)) { styled.add(cls); sheet.sheet!.insertRule(`.${cls} { -webkit-mask: url("${svg(name, '#000')}") center / 12px no-repeat; background: var(--text-secondary); }`); }
      const at = model.getPositionAt(m.index + m[0].length);
      // Monaco places the caret by counting characters, so the picture is exactly three of them wide, with no padding.
      out.push({ range: new monaco.Range(at.lineNumber, at.column, at.lineNumber, at.column), options: { after: { content: '   ', inlineClassName: cls }, showIfCollapsed: true } });
    }
    shown.set(path, model.deltaDecorations(shown.get(path) ?? [], out));
  };
  const timers = new Map<string, number>();
  const later = (path: string, model: monaco.editor.ITextModel) => { clearTimeout(timers.get(path)); timers.set(path, window.setTimeout(() => draw(path, model), 250)); };
  listeners.opened.add(later);
  listeners.changed.add(later);
  listeners.closed.add((path) => { shown.delete(path); });
  redrawSymbols = () => { for (const d of openDocs()) draw(d.path, d.model); };
}
export let redrawSymbols = () => {};

/** Puts a symbol where the caret is: into an open `systemName` string, or as a new Image. */
function use(name: string): boolean {
  const editor = active.editor;
  const model = editor?.getModel();
  const pos = editor?.getPosition();
  if (!editor || !model || !pos || model.getLanguageId() !== 'swift') { toast('Open a Swift file first', true); return false; }
  for (const m of model.getLineContent(pos.lineNumber).matchAll(/\b(?:systemName|systemImage):\s*"([^"]*)"/g)) {
    const from = m.index + m[0].lastIndexOf(m[1] + '"') + 1;
    if (pos.column < m.index + 1 || pos.column > m.index + m[0].length + 1) continue;
    editor.executeEdits('symbols', [{ range: new monaco.Range(pos.lineNumber, from, pos.lineNumber, from + m[1].length), text: name }]);
    editor.focus();
    return true;
  }
  insertSnippet(editor, `Image(systemName: "${name}")`, pos.lineNumber);
  return true;
}

export function SymbolBrowser({ onUse }: { onUse: () => void }) {
  const [query, setQuery] = useState('');
  const [over, setOver] = useState('');
  const names = useMemo(() => variants(symbolNames()).sort(), []);
  const list = names.filter((n) => query.toLowerCase().split(/\s+/).every((q) => n.includes(q)));
  return (
    <>
      <div className="p-1"><FilterField value={query} onChange={setQuery} placeholder="Search symbols" /></div>
      <div className="scroll symbol-grid" role="group" aria-label="Symbols">{list.map((n) => <XcodeTooltip key={n} label={n}><button type="button" aria-label={n} onMouseEnter={() => setOver(n)} onFocus={() => setOver(n)} onClick={() => { if (use(n)) onUse(); }}><Symbol name={n} size={18} weight={400} /></button></XcodeTooltip>)}{!list.length && <p className="col-span-full p-4 text-center text-tertiary">No look-alike for “{query}”. The name still works on a real iPhone if Apple has it.</p>}</div>
      <p className="truncate border-t border-divider px-2 py-1.5 text-center text-[11px] text-secondary">{over || `${list.length} symbols`}</p>
    </>
  );
}
