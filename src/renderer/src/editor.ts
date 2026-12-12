// Monaco setup: Swift and Dart grammars, themes and the set of open documents.
import * as monaco from 'monaco-editor';
import EditorWorker from 'monaco-editor/editor/editor.worker?worker';
import CssWorker from 'monaco-editor/language/css/css.worker?worker';
import HtmlWorker from 'monaco-editor/language/html/html.worker?worker';
import JsonWorker from 'monaco-editor/language/json/json.worker?worker';
import TsWorker from 'monaco-editor/language/typescript/ts.worker?worker';
import { createOnigScanner, createOnigString, loadWASM } from 'vscode-oniguruma';
import onigUrl from 'vscode-oniguruma/release/onig.wasm?url';
import { INITIAL, Registry, type IGrammar, type StateStack } from 'vscode-textmate';
import dartGrammar from 'tm-grammars/grammars/dart.json';
import swiftGrammar from 'tm-grammars/grammars/swift.json';
import { keepConfiguration, setupDart } from './dart';
import { api, ask, attempt, get, set, toast } from './store';
import { monacoTheme, palette, THEMES } from './themes';

const workers: Record<string, new () => Worker> = { css: CssWorker, html: HtmlWorker, json: JsonWorker, javascript: TsWorker, typescript: TsWorker };
self.MonacoEnvironment = { getWorker: (_, label) => new (workers[label] ?? EditorWorker)() };

export { monaco };

// MARK: Grammar

const SCOPES: [RegExp, string][] = [
  [/^(comment|punctuation\.definition\.comment)/, 'comment'],
  [/^(punctuation\.section\.embedded|meta\.embedded|source\.(swift|dart)$)/, ''],
  // Dart marks every class name as support.class, and annotations such as @override as a storage type.
  [/^support\.class\.dart/, 'type'],
  [/^storage\.type\.annotation/, 'attribute'],
  [/^string\.regexp/, 'regexp'],
  [/^(string|punctuation\.definition\.string|constant\.character\.escape)/, 'string'],
  [/^constant\.numeric/, 'number'],
  [/^(storage\.modifier\.attribute|punctuation\.definition\.attribute|meta\.attribute|entity\.name\.function\.macro|support\.function\.macro)/, 'attribute'],
  [/^(meta\.preprocessor|keyword\.control\.import\.preprocessor|punctuation\.definition\.preprocessor)/, 'preprocessor'],
  [/^(keyword\.operator|punctuation)/, ''],
  [/^(keyword|storage|constant\.language|variable\.language)/, 'keyword'],
  [/^entity\.name\.(function)/, 'declaration'],
  [/^(support\.type|support\.class)/, 'type.defaultLibrary'],
  [/^(entity\.name\.type|entity\.other\.inherited-class)/, 'type'],
  [/^support\.function/, 'function.defaultLibrary'],
];
/** Reduces a TextMate scope stack to one of the theme's token names. */
export function tokenName(scopes: string[]): string {
  for (let i = scopes.length - 1; i >= 0; i--) for (const [re, name] of SCOPES) if (re.test(scopes[i])) return name;
  return '';
}

class LineState implements monaco.languages.IState {
  constructor(readonly stack: StateStack) {}
  clone() { return new LineState(this.stack); }
  equals(o: monaco.languages.IState) { return o instanceof LineState && o.stack.equals(this.stack); }
}

const grammars = new Map<string, any>([['source.swift', swiftGrammar], ['source.dart', dartGrammar]]);
let registry: Promise<Registry> | null = null;
async function loadGrammar(scope: string): Promise<IGrammar | null> {
  registry ??= fetch(onigUrl).then((r) => r.arrayBuffer()).then(loadWASM).then(() => new Registry({ onigLib: Promise.resolve({ createOnigScanner, createOnigString }), loadGrammar: async (s) => grammars.get(s) ?? null }));
  return (await registry).loadGrammar(scope);
}
const tokens = (grammar: IGrammar): monaco.languages.TokensProvider => ({
  getInitialState: () => new LineState(INITIAL),
  tokenize: (line, state) => {
    const r = grammar.tokenizeLine(line, (state as LineState).stack, 500);
    return { tokens: r.tokens.map((t) => ({ startIndex: t.startIndex, scopes: tokenName(t.scopes) })), endState: new LineState(r.ruleStack) };
  },
});
/** Colours a language with a TextMate grammar from an extension. Swift and Dart keep their own. */
export async function addGrammar(language: string, scope: string, grammar: any, extensions: string[]) {
  if (language === 'swift' || language === 'dart' || grammars.has(scope)) return;
  grammars.set(scope, grammar);
  if (!monaco.languages.getLanguages().some((l) => l.id === language)) monaco.languages.register({ id: language, extensions });
  for (const e of extensions) LANGUAGES[e.replace(/^\./, '').toLowerCase()] ??= language;
  const g = await loadGrammar(scope).catch(() => null);
  if (g) monaco.languages.setTokensProvider(language, tokens(g));
  for (const d of docs.values()) if (d.model.getLanguageId() === 'plaintext' && LANGUAGES[d.path.split('.').at(-1)!.toLowerCase()] === language) monaco.editor.setModelLanguage(d.model, language);
}

/**
 * Monaco measures characters once, when the first editor opens. If a web font arrives later, the caret drifts further
 * from the text with every column, so measure again whenever fonts finish loading.
 */
function keepFontsMeasured() {
  const again = () => monaco.editor.remeasureFonts();
  const family = getComputedStyle(document.documentElement).getPropertyValue('--code-font');
  // Asking for both weights starts the download now, instead of when the first line of code is drawn.
  void Promise.allSettled([document.fonts.load(`12px ${family}`), document.fonts.load(`bold 12px ${family}`)]).then(again);
  void document.fonts.ready.then(again);
  document.fonts.addEventListener('loadingdone', again);
  setTimeout(again, 250);
}

export function setupEditor() {
  keepFontsMeasured();
  monaco.languages.register({ id: 'swift', extensions: ['.swift'] });
  keepConfiguration('swift', () => import('monaco-editor/languages/definitions/swift/swift'), {
    comments: { lineComment: '//', blockComment: ['/*', '*/'] },
    brackets: [['{', '}'], ['[', ']'], ['(', ')']],
    autoClosingPairs: [{ open: '{', close: '}' }, { open: '[', close: ']' }, { open: '(', close: ')' }, { open: '"', close: '"', notIn: ['string'] }, { open: '/*', close: '*/' }],
    surroundingPairs: [{ open: '{', close: '}' }, { open: '[', close: ']' }, { open: '(', close: ')' }, { open: '"', close: '"' }],
    indentationRules: { increaseIndentPattern: /[{(\[][^})\]]*$|^\s*(case .*|default):$/, decreaseIndentPattern: /^\s*[})\]]/ },
    wordPattern: /[@#]?[\p{L}_$][\p{L}\p{N}_$]*/u,
  });
  void loadGrammar('source.swift').then((g) => { if (g) monaco.languages.setTokensProvider('swift', tokens(g)); });
  setupDart();
  void loadGrammar('source.dart').then((g) => { if (g) monaco.languages.setTokensProvider('dart', tokens(g)); });
  for (const t of THEMES) {
    monaco.editor.defineTheme(`${t.id}-dark`, monacoTheme(t.dark, true));
    monaco.editor.defineTheme(`${t.id}-light`, monacoTheme(t.light, false));
  }
}

export const isDark = () => { const a = get().settings.appearance; return a === 'dark' || (a === 'system' && matchMedia('(prefers-color-scheme: dark)').matches); };

/** Dart is always indented by two spaces, as `dart format` writes it; other languages follow the setting. */
export const tabSizeFor = (language: string) => (language === 'dart' ? 2 : get().settings.tabWidth);

export function applySettings() {
  const s = get().settings;
  const dark = isDark();
  document.documentElement.dataset.appearance = dark ? 'dark' : 'light';
  // An extension's theme may have been removed.
  const theme = THEMES.some((t) => t.id === s.theme) ? s.theme : 'default';
  monaco.editor.setTheme(`${theme}-${dark ? 'dark' : 'light'}`);
  for (const m of monaco.editor.getModels()) m.updateOptions({ tabSize: tabSizeFor(m.getLanguageId()), insertSpaces: true });
}

export function editorOptions(): monaco.editor.IStandaloneEditorConstructionOptions {
  const s = get().settings;
  const size = palette(s.theme, isDark()).size ?? s.fontSize;
  return {
    fontSize: size, lineHeight: Math.round(size * 1.45), fontFamily: getComputedStyle(document.documentElement).getPropertyValue('--code-font'), fontLigatures: false, minimap: { enabled: s.minimap, renderCharacters: false, maxColumn: 90 },
    wordWrap: s.wordWrap ? 'on' : 'off', lineNumbers: s.lineNumbers ? 'on' : 'off', automaticLayout: true, scrollBeyondLastLine: true, smoothScrolling: true, glyphMargin: true, lineDecorationsWidth: 8, lineNumbersMinChars: 3,
    renderLineHighlight: 'all', roundedSelection: false, renderWhitespace: 'none', cursorBlinking: 'blink', 'semanticHighlighting.enabled': true, occurrencesHighlight: 'singleFile', stickyScroll: { enabled: false }, guides: { indentation: false, bracketPairs: false },
    bracketPairColorization: { enabled: false }, overviewRulerBorder: false, hideCursorInOverviewRuler: true, scrollbar: { verticalScrollbarSize: 6, horizontalScrollbarSize: 6, useShadows: false }, padding: { top: 4 }, fixedOverflowWidgets: true, folding: true, showFoldingControls: 'mouseover',
    suggest: { showStatusBar: false, preview: false }, unicodeHighlight: { ambiguousCharacters: false }, contextmenu: true, dropIntoEditor: { enabled: false }, tabSize: s.tabWidth,
  };
}

// MARK: Documents

interface Doc { path: string; model: monaco.editor.ITextModel; savedVersion: number }
const docs = new Map<string, Doc>();
const opening = new Map<string, Promise<Doc>>();
const key = (path: string) => path.toLowerCase();

export const listeners = {
  opened: new Set<(path: string, model: monaco.editor.ITextModel) => void>(),
  changed: new Set<(path: string, model: monaco.editor.ITextModel) => void>(),
  closed: new Set<(path: string) => void>(),
  saved: new Set<(path: string) => void>(),
};

const LANGUAGES: Record<string, string> = { swift: 'swift', dart: 'dart', arb: 'json', json: 'json', md: 'markdown', yml: 'yaml', yaml: 'yaml', xml: 'xml', plist: 'xml', storyboard: 'xml', xib: 'xml', entitlements: 'xml', html: 'html', css: 'css', js: 'javascript', mjs: 'javascript', cjs: 'javascript', jsx: 'javascript', ts: 'typescript', tsx: 'typescript', scss: 'scss', less: 'less', htm: 'html', markdown: 'markdown', jsonc: 'json', storekit: 'json', xcstrings: 'json', c: 'c', h: 'cpp', cpp: 'cpp', m: 'objective-c', sh: 'shell', ps1: 'powershell' };
export const languageFor = (path: string) => LANGUAGES[path.split('.').at(-1)!.toLowerCase()] ?? 'plaintext';

export const pathOf = (model: monaco.editor.ITextModel): string | null => [...docs.values()].find((d) => d.model === model)?.path ?? null;
export const docFor = (path: string) => docs.get(key(path));
export const openDocs = () => [...docs.values()];

export function ensureDoc(path: string): Promise<Doc> {
  const k = key(path);
  const existing = docs.get(k);
  if (existing) return Promise.resolve(existing);
  let p = opening.get(k);
  if (!p) {
    p = api.invoke('fs:read', path).then((text) => {
      const model = monaco.editor.createModel(text, languageFor(path), monaco.Uri.file(path));
      model.updateOptions({ tabSize: tabSizeFor(model.getLanguageId()), insertSpaces: true, bracketColorizationOptions: { enabled: false, independentColorPoolPerBracketType: false } });
      // Monaco defaults to CRLF on Windows; Swift projects use LF unless the file already differs.
      if (!text.includes('\r\n')) model.setEOL(monaco.editor.EndOfLineSequence.LF);
      const doc: Doc = { path, model, savedVersion: model.getAlternativeVersionId() };
      docs.set(k, doc);
      model.onDidChangeContent(() => { markDirty(doc); listeners.changed.forEach((f) => f(path, model)); });
      listeners.opened.forEach((f) => f(path, model));
      return doc;
    }).finally(() => opening.delete(k));
    opening.set(k, p);
  }
  return p;
}
function markDirty(d: Doc) {
  const dirty = d.model.getAlternativeVersionId() !== d.savedVersion;
  if (Boolean(get().dirty[d.path]) !== dirty) set((s) => ({ dirty: { ...s.dirty, [d.path]: dirty } }));
}

export async function saveDoc(path: string) {
  const d = docFor(path);
  if (!d || !get().dirty[d.path]) return;
  if (get().settings.formatOnSave) await format(d.model).catch(() => {});
  const version = d.model.getAlternativeVersionId();
  await api.invoke('fs:write', d.path, d.model.getValue());
  d.savedVersion = version;
  markDirty(d);
  listeners.saved.forEach((f) => f(d.path));
}
export const saveAll = async () => { for (const d of docs.values()) await saveDoc(d.path); };

export let format: (model: monaco.editor.ITextModel) => Promise<void> = async () => {};
export const setFormatter = (f: typeof format) => { format = f; };

export function closeDoc(path: string) {
  const d = docFor(path);
  if (!d) return;
  docs.delete(key(path));
  d.model.dispose();
  set((s) => { const dirty = { ...s.dirty }; delete dirty[d.path]; return { dirty }; });
  listeners.closed.forEach((f) => f(d.path));
}

/** Reloads a file changed outside the editor, unless it has unsaved edits here. */
export async function reloadDoc(path: string) {
  const d = docFor(path);
  if (!d || get().dirty[d.path]) return;
  const text = await api.invoke('fs:read', path).catch(() => null);
  if (text === null || text === d.model.getValue() || get().dirty[d.path]) return;
  d.model.pushEditOperations([], [{ range: d.model.getFullModelRange(), text }], () => null);
  d.savedVersion = d.model.getAlternativeVersionId();
  markDirty(d);
}

/** The focused editor, used by menu commands. */
export const active: { editor: monaco.editor.IStandaloneCodeEditor | null } = { editor: null };
export const trigger = (action: string) => { active.editor?.focus(); active.editor?.trigger('menu', action, null); };

/** Offers to save files before they close. Returns false if the user wants to keep working. */
export async function settle(paths: string[]): Promise<boolean> {
  const unsaved = paths.filter((p) => get().dirty[p]);
  if (!unsaved.length) return true;
  const answer = await ask({ title: unsaved.length === 1 ? `Save changes to ${unsaved[0].split('\\').at(-1)}?` : `Save changes to ${unsaved.length} files?`, message: 'Your changes will be lost if you don’t save them.', action: 'Save', other: 'Don’t Save' });
  if (answer !== 'action') return answer === 'other';
  for (const p of unsaved) if (!(await attempt(saveDoc(p).then(() => true)))) return false;
  return true;
}
export const unsavedFiles = () => Object.keys(get().dirty).filter((p) => get().dirty[p]);

// MARK: Library snippets

export const LIBRARY_MIME = 'application/x-wincode-library';

/** Inserts a view or modifier from the Library near a line without splitting the code around it. */
export function insertSnippet(editor: monaco.editor.IStandaloneCodeEditor, code: string, line: number) {
  const model = editor.getModel()!;
  const unit = ' '.repeat(get().settings.tabWidth);
  const text = (n: number) => model.getLineContent(n);
  const indent = (n: number) => /^\s*/.exec(text(n))![0];
  const depth = (n: number) => { let d = 0; for (const c of text(n).replace(/\/\/.*|"(?:\\.|[^"\\])*"/g, '')) d += '([{'.includes(c) ? 1 : ')]}'.includes(c) ? -1 : 0; return d; };
  const chained = (n: number) => n >= 1 && n <= model.getLineCount() && /^\s*\./.test(text(n));
  let outside = 0;
  for (let n = 1; n < line; n++) outside += depth(n);
  if (!text(line).trim() && outside <= 0 || line === 1 || /^\s*import\b/.test(text(line))) { toast('Click or drop inside a view’s body', true); return; }

  const isModifier = code.startsWith('.');
  const blank = !text(line).trim();
  let start = line;
  while (start > 1 && !text(start).trim()) start--;
  while (chained(start) && start > 1) start--;
  const opens = /(\{|\bin)\s*$/.test(text(start));
  let end = start;
  let lead = indent(start);
  if (opens && !isModifier) lead += unit;
  else {
    // Step over the whole statement and the modifiers that follow it.
    const finish = (n: number) => { for (let d = depth(n); d > 0 && n < model.getLineCount();) d += depth(++n); return n; };
    end = finish(start);
    const closes = /^\s*[})]/.test(text(end));
    while (chained(end + 1)) end = finish(end + 1);
    if (isModifier && !closes) lead += unit;
  }
  const body = code.split('\n').map((l) => lead + l.replace(/^( {4})+/, (x) => unit.repeat(x.length / 4))).join('\n');
  const fills = blank && !isModifier;
  const range = fills ? new monaco.Range(line, 1, line, model.getLineMaxColumn(line)) : new monaco.Range(end, model.getLineMaxColumn(end), end, model.getLineMaxColumn(end));
  editor.pushUndoStop();
  editor.executeEdits('library', [{ range, text: fills ? body : `\n${body}` }]);
  editor.pushUndoStop();
  const first = fills ? line : end + 1;
  const last = first + body.split('\n').length - 1;
  editor.setSelection(new monaco.Range(first, lead.length + 1, last, model.getLineMaxColumn(last)));
  editor.revealLineInCenterIfOutsideViewport(first);
  editor.focus();
}
