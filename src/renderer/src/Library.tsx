// The Library (+): SwiftUI views, modifiers and Liquid Glass templates to drag or insert into code.
import { useState } from 'react';
import { Blocks, Droplets, SlidersHorizontal } from 'lucide-react';
import { active, insertSnippet, LIBRARY_MIME, monaco } from './editor';
import { LIBRARY, type Group, type LibraryItem } from './libraryItems';
import { get, toast } from './store';
import { FilterField, Icon, Popover } from './ui';

const ICONS = { 'Liquid Glass': Droplets, Views: Blocks, Modifiers: SlidersHorizontal };

export function Library({ anchor, onClose }: { anchor: DOMRect; onClose: () => void }) {
  const [filter, setFilter] = useState('');
  const [dragging, setDragging] = useState(false);
  const q = filter.trim().toLowerCase();
  const items = LIBRARY.filter((i) => `${i.name} ${i.detail} ${i.group}`.toLowerCase().includes(q));
  const insert = (i: LibraryItem) => {
    const editor = active.editor;
    if (!editor?.getModel() || editor.getModel()!.getLanguageId() !== 'swift') { toast('Open a Swift file first', true); return; }
    onClose();
    insertSnippet(editor, i.code, editor.getPosition()!.lineNumber);
  };
  return (
    // Hidden rather than closed while dragging, because removing the dragged element would cancel the drag.
    <Popover anchor={anchor} align="end" onClose={onClose} hidden={dragging}>
      <div className="flex flex-col" style={{ width: 320, height: 430 }} role="dialog" aria-label="Library">
        <div className="p-1"><FilterField value={filter} onChange={setFilter} placeholder="Search the Library" /></div>
        <div className="scroll min-h-0 flex-1">
          {(['Liquid Glass', 'Views', 'Modifiers'] as Group[]).map((g) => {
            const rows = items.filter((i) => i.group === g);
            return rows.length > 0 && (
              <section key={g} aria-label={g}>
                <div className="menu-title">{g}</div>
                {rows.map((i) => (
                  <button key={i.name} type="button" draggable className="flex w-full items-center gap-2.5 rounded-md px-2 py-1 text-left hover:bg-accent hover:text-white" title={`${i.code}\n\nDrag into the editor, or click to insert at the cursor`} onClick={() => insert(i)}
                    onDragStart={(e) => { e.dataTransfer.setData(LIBRARY_MIME, i.code); e.dataTransfer.setData('text/plain', i.code); e.dataTransfer.effectAllowed = 'copy'; setTimeout(() => setDragging(true)); }} onDragEnd={onClose}>
                    <Icon as={ICONS[g]} size={18} /><span className="min-w-0 flex-1"><b className="block font-medium">{i.name}</b><span className="block truncate text-[10.5px] opacity-70">{i.detail}</span></span>
                  </button>
                ))}
              </section>
            );
          })}
          {!items.length && <p className="p-4 text-center text-tertiary">No matches</p>}
        </div>
      </div>
    </Popover>
  );
}

// MARK: Completion

const MEMBERS: [string, string][] = [
  ['glassEffect', 'glassEffect()'], ['glassEffect clear', 'glassEffect(.clear)'], ['glassEffect tinted', 'glassEffect(.regular.tint(.${1:blue}).interactive())'],
  ['glassEffect circle', 'glassEffect(.regular, in: .circle)'], ['glassEffect rounded', 'glassEffect(.regular, in: .rect(cornerRadius: ${1:16}))'],
  ['buttonStyle glass', 'buttonStyle(.glass)'], ['buttonStyle glassProminent', 'buttonStyle(.glassProminent)'],
];
const VIEWS: [string, string][] = [
  ['GlassEffectContainer', 'GlassEffectContainer(spacing: ${1:20}) {\n\t$0\n}'], ['if #available(iOS 26.0, *)', 'if #available(iOS 26.0, *) {\n\t$1\n} else {\n\t$2\n}'],
];

/** Adds Liquid Glass snippets next to the language server's completions. */
export function registerSnippets() {
  monaco.languages.registerCompletionItemProvider('swift', {
    triggerCharacters: ['.'],
    provideCompletionItems(model, pos) {
      if (!get().project?.usesSwiftUI) return { suggestions: [] };
      const word = model.getWordUntilPosition(pos);
      const before = model.getLineContent(pos.lineNumber).slice(0, word.startColumn - 1);
      // Modifiers follow a call or start a line; elsewhere a dot means an enum case or property.
      const member = /(^\s*|[)}])\.$/.test(before);
      if (!member && !(word.word && /^\s*$/.test(before))) return { suggestions: [] };
      return { suggestions: (member ? MEMBERS : VIEWS).map(([label, insertText]) => ({
        label: { label, description: 'Liquid Glass' }, kind: monaco.languages.CompletionItemKind.Snippet, insertText, insertTextRules: monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet,
        documentation: 'Requires iOS 26', range: new monaco.Range(pos.lineNumber, word.startColumn, pos.lineNumber, pos.column),
      })) };
    },
  });
}
