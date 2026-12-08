// The Library (+): SwiftUI views, modifiers and Liquid Glass templates to drag or insert into code.
import { XcodeTooltip } from './Tooltip';
import { useState } from 'react';
import { Blocks, Droplets, SlidersHorizontal } from 'lucide-react';
import { active, insertSnippet, LIBRARY_MIME, monaco } from './editor';
import { LIBRARY, type Group, type LibraryItem } from './libraryItems';
import { get, toast } from './store';
import { enabled } from './formatting';
import { SymbolBrowser } from './symbolTools';
import { FilterField, Icon, Popover, Segmented } from './ui';

const ICONS = { 'Liquid Glass': Droplets, Views: Blocks, Modifiers: SlidersHorizontal };

export function Library({ anchor, onClose }: { anchor: DOMRect; onClose: () => void }) {
  const [filter, setFilter] = useState('');
  const [dragging, setDragging] = useState(false);
  const [tab, setTab] = useState<'code' | 'symbols'>('code');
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
        <div className="grid place-items-center pt-1 pb-0.5"><Segmented value={tab} onChange={setTab} options={[['code', 'Views and Modifiers'], ['symbols', 'Symbols']]} /></div>
        {tab === 'symbols' ? <SymbolBrowser onUse={onClose} /> : <><div className="p-1"><FilterField value={filter} onChange={setFilter} placeholder="Search the Library" /></div>
        <div className="scroll min-h-0 flex-1">
          {(['Liquid Glass', 'Views', 'Modifiers'] as Group[]).map((g) => {
            const rows = items.filter((i) => i.group === g);
            return rows.length > 0 && (
              <section key={g} aria-label={g}>
                <div className="menu-title">{g}</div>
                {rows.map((i) => (
                  <XcodeTooltip key={i.name} label={`${i.code}\n\nDrag into the editor, or click to insert at the cursor`}><button type="button" draggable className="flex w-full items-center gap-2.5 rounded-md px-2 py-1 text-left hover:bg-accent hover:text-white" onClick={() => insert(i)}
                    onDragStart={(e) => { e.dataTransfer.setData(LIBRARY_MIME, i.code); e.dataTransfer.setData('text/plain', i.code); e.dataTransfer.effectAllowed = 'copy'; setTimeout(() => setDragging(true)); }} onDragEnd={onClose}>
                    <Icon as={ICONS[g]} size={18} /><span className="min-w-0 flex-1"><b className="block font-medium">{i.name}</b><span className="block truncate text-[10.5px] opacity-70">{i.detail}</span></span>
                  </button></XcodeTooltip>
                ))}
              </section>
            );
          })}
          {!items.length && <p className="p-4 text-center text-tertiary">No matches</p>}
        </div></>}
      </div>
    </Popover>
  );
}

// MARK: Completion

const MEMBERS: [string, string][] = [
  ['sheet', 'sheet(isPresented: \\$${1:isPresented}) {\n\t$0\n}'], ['alert', 'alert("${1:Title}", isPresented: \\$${2:isPresented}) {\n\tButton("OK") { }\n} message: {\n\tText("${3:Message}")\n}'], ['toolbar', 'toolbar {\n\tToolbarItem(placement: .${1:primaryAction}) {\n\t\t$0\n\t}\n}'],
  ['onChange', 'onChange(of: ${1:value}) { oldValue, newValue in\n\t$0\n}'], ['frame fill width', 'frame(maxWidth: .infinity, alignment: .${1:leading})'], ['background material', 'background(.ultraThinMaterial, in: .rect(cornerRadius: ${1:16}))'],
  ['glassEffect', 'glassEffect()'], ['glassEffect clear', 'glassEffect(.clear)'], ['glassEffect tinted', 'glassEffect(.regular.tint(.${1:blue}).interactive())'],
  ['glassEffect circle', 'glassEffect(.regular, in: .circle)'], ['glassEffect rounded', 'glassEffect(.regular, in: .rect(cornerRadius: ${1:16}))'],
  ['buttonStyle glass', 'buttonStyle(.glass)'], ['buttonStyle glassProminent', 'buttonStyle(.glassProminent)'],
];
const VIEWS: [string, string][] = [
  ['VStack', 'VStack(spacing: ${1:8}) {\n\t$0\n}'], ['HStack', 'HStack(spacing: ${1:8}) {\n\t$0\n}'], ['ZStack', 'ZStack {\n\t$0\n}'], ['ScrollView', 'ScrollView {\n\tVStack {\n\t\t$0\n\t}\n}'],
  ['List', 'List(${1:items}) { ${2:item} in\n\t$0\n}'], ['ForEach', 'ForEach(${1:items}) { ${2:item} in\n\t$0\n}'], ['Button', 'Button("${1:Title}") {\n\t$0\n}'], ['Image symbol', 'Image(systemName: "${1:star}")'],
  ['Toggle', 'Toggle("${1:Title}", isOn: \\$${2:isOn})'], ['TextField', 'TextField("${1:Title}", text: \\$${2:text})'], ['Slider', 'Slider(value: \\$${1:value}, in: ${2:0...1})'], ['Picker', 'Picker("${1:Title}", selection: \\$${2:selection}) {\n\tForEach(${3:options}, id: \\\\.self) { Text(\\$0) }\n}'],
  ['NavigationStack', 'NavigationStack {\n\t$0\n\t.navigationTitle("${1:Title}")\n}'], ['NavigationLink', 'NavigationLink("${1:Title}") {\n\t$0\n}'], ['TabView', 'TabView {\n\tTab("${1:Home}", systemImage: "${2:house}") {\n\t\t$0\n\t}\n}'],
  ['@State', '@State private var ${1:name} = ${2:value}'], ['@Binding', '@Binding var ${1:name}: ${2:Type}'], ['@Environment', '@Environment(\\\\.${1:dismiss}) private var ${1:dismiss}'], ['@Observable class', '@Observable\nfinal class ${1:Model} {\n\t$0\n}'],
  ['struct View', 'struct ${1:MyView}: View {\n\tvar body: some View {\n\t\t$0\n\t}\n}'], ['#Preview', '#Preview {\n\t${1:ContentView}()\n}'],
  ['GlassEffectContainer', 'GlassEffectContainer(spacing: ${1:20}) {\n\t$0\n}'], ['if #available(iOS 26.0, *)', 'if #available(iOS 26.0, *) {\n\t$1\n} else {\n\t$2\n}'],
];

/** Adds SwiftUI snippets next to the language server's completions. */
export function registerSnippets() {
  monaco.languages.registerCompletionItemProvider('swift', {
    triggerCharacters: ['.'],
    provideCompletionItems(model, pos) {
      if (!get().project?.usesSwiftUI || !enabled('wincode.swiftui-snippets')) return { suggestions: [] };
      const word = model.getWordUntilPosition(pos);
      // Snippets such as @State and #Preview start with a symbol that can belong to the word or stand before it.
      const before = model.getLineContent(pos.lineNumber).slice(0, word.startColumn - 1);
      // Modifiers follow a call or start a line; elsewhere a dot means an enum case or property.
      const member = /(^\s*|[)}])\.$/.test(before);
      if (!member && !(word.word && /^\s*$/.test(before))) return { suggestions: [] };
      return { suggestions: (member ? MEMBERS : VIEWS).map(([label, insertText]) => ({
        label: { label, description: /glass/i.test(insertText) ? 'Liquid Glass' : 'SwiftUI snippet' }, kind: monaco.languages.CompletionItemKind.Snippet, insertText, insertTextRules: monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet,
        documentation: /glass/i.test(insertText) ? 'Requires iOS 26' : undefined, range: new monaco.Range(pos.lineNumber, word.startColumn, pos.lineNumber, pos.column),
      })) };
    },
  });
}
