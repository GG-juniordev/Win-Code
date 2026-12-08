// Connects installed extensions to the editor: themes, snippets and grammars.
import type { ExtensionTheme, InstalledExtension } from '@shared/types';
import { addGrammar, applySettings, monaco } from './editor';
import { enabled } from './formatting';
import { api, get, set } from './store';
import { monacoTheme, THEMES, type Palette } from './themes';

// Scopes that stand for each of WinCode's syntax colours, best match first.
const SCOPES: Partial<Record<keyof Palette, string[]>> = {
  keyword: ['keyword.control', 'keyword', 'storage.type', 'storage'], string: ['string.quoted', 'string'], comment: ['comment'], number: ['constant.numeric', 'constant'], attribute: ['storage.modifier.attribute', 'meta.attribute', 'entity.other.attribute-name', 'storage.modifier', 'keyword'],
  type: ['support.type', 'support.class', 'entity.name.type', 'storage.type'], projectType: ['entity.name.type', 'entity.name.class', 'entity.name', 'support.type'], call: ['support.function', 'entity.name.function'], projectCall: ['entity.name.function', 'support.function'],
  declaration: ['entity.name.function', 'variable'], preprocessor: ['meta.preprocessor', 'keyword.control'], url: ['markup.underline.link', 'string'],
};
const hex = (c: unknown): string | undefined => { const m = typeof c === 'string' && /^#([0-9a-f]{3,8})$/i.exec(c); if (!m) return undefined; const h = m[1].length < 6 ? [...m[1].slice(0, 3)].map((x) => x + x).join('') : m[1].slice(0, 6); return h.toUpperCase(); };

/** Maps a VS Code theme onto WinCode's palette. */
export function toPalette(t: ExtensionTheme): Palette {
  const fg = hex(t.colors['editor.foreground']) ?? hex(t.tokenColors.find((r) => !r.scope)?.settings?.foreground) ?? (t.dark ? 'DFDFE0' : '262626');
  const bg = hex(t.colors['editor.background']) ?? (t.dark ? '1F1F24' : 'FFFFFF');
  const find = (wanted: string[]): string => {
    for (const w of wanted) {
      let best: { length: number; color: string } | null = null;
      for (const r of t.tokenColors) for (const scope of [r.scope ?? []].flat().flatMap((s) => s.split(',')).map((s) => s.trim())) {
        const color = hex(r.settings?.foreground);
        // A rule applies to its scope and everything below it. The most specific rule wins, then the last one.
        if (color && (w === scope || w.startsWith(`${scope}.`)) && scope.length >= (best?.length ?? 0)) best = { length: scope.length, color };
      }
      if (best) return best.color;
    }
    return fg;
  };
  // Selection and line colours are often translucent, which the palette cannot hold, so blend them.
  const over = (c: unknown, fallback: string) => {
    const h = hex(c);
    if (!h) return fallback;
    const alpha = typeof c === 'string' && c.length === 9 ? parseInt(c.slice(7), 16) / 255 : 1;
    return [0, 2, 4].map((i) => Math.round(parseInt(h.slice(i, i + 2), 16) * alpha + parseInt(bg.slice(i, i + 2), 16) * (1 - alpha)).toString(16).padStart(2, '0')).join('').toUpperCase();
  };
  return {
    bg, fg, line: over(t.colors['editor.lineHighlightBackground'], bg), selection: over(t.colors['editor.selectionBackground'], t.dark ? '2E4D7B' : 'A4CDFF'), gutter: hex(t.colors['editorLineNumber.foreground']) ?? (t.dark ? '747478' : 'A6A6A6'),
    ...(Object.fromEntries(Object.entries(SCOPES).map(([k, list]) => [k, find(list!)])) as Omit<Palette, 'bg' | 'fg' | 'line' | 'selection' | 'gutter' | 'size'>),
  };
}

const BUILT_IN = THEMES.length;
const name = (id: string) => `x-${id.replace(/[^a-z0-9-]/gi, '-')}`;

/** Rebuilds the list of themes after extensions are installed, removed or switched. */
export function applyExtensions(list: InstalledExtension[]) {
  THEMES.length = BUILT_IN;
  const on = list.filter((e) => enabled(e.id));
  for (const e of on) for (const t of e.themes) {
    const p = toPalette(t);
    const id = name(t.id);
    THEMES.push({ id, name: t.label, dark: p, light: p });
    monaco.editor.defineTheme(`${id}-dark`, monacoTheme(p, t.dark));
    monaco.editor.defineTheme(`${id}-light`, monacoTheme(p, t.dark));
  }
  for (const e of on) for (const g of e.grammars) void addGrammar(g.language, g.scope, g.grammar, g.extensions);
  set({ extensions: list });
  applySettings();
}

const LANGUAGE: Record<string, string> = { 'objective-c': 'objective-c', shellscript: 'shell', jsonc: 'json', typescriptreact: 'typescript', javascriptreact: 'javascript' };
export function setupExtensions() {
  void api.invoke('extensions:installed').then(applyExtensions);
  monaco.languages.registerCompletionItemProvider('*', {
    provideCompletionItems(model, pos) {
      const word = model.getWordUntilPosition(pos);
      const language = model.getLanguageId();
      const range = new monaco.Range(pos.lineNumber, word.startColumn, pos.lineNumber, pos.column);
      return { suggestions: get().extensions.filter((e) => enabled(e.id)).flatMap((e) => e.snippets.filter((s) => (LANGUAGE[s.language] ?? s.language) === language).flatMap((s) => Object.entries(s.items).flatMap(([title, item]) => [item.prefix ?? []].flat().map((prefix) => ({
        label: { label: prefix, description: e.name }, detail: title, documentation: item.description, kind: monaco.languages.CompletionItemKind.Snippet, range, insertText: [item.body ?? ''].flat().join('\n'), insertTextRules: monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet,
      }))))) };
    },
  });
}
