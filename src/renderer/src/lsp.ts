// Language server client: connects sourcekit-lsp to Monaco.
import type * as lsp from 'vscode-languageserver-protocol';
import { docFor, ensureDoc, listeners, monaco, openDocs, pathOf, setFormatter } from './editor';
import { openFile } from './navigate';
import { api, get, set } from './store';

type Model = monaco.editor.ITextModel;

export const toUri = (path: string) => 'file:///' + path.replace(/\\/g, '/').split('/').map((p, i) => (i === 0 ? p : encodeURIComponent(p))).join('/');
export const fromUri = (uri: string) => {
  const path = decodeURIComponent(uri.replace(/^file:\/\/\//, '')).replace(/\//g, '\\');
  return path[0].toUpperCase() + path.slice(1);
};
const range = (r: lsp.Range): monaco.IRange => ({ startLineNumber: r.start.line + 1, startColumn: r.start.character + 1, endLineNumber: r.end.line + 1, endColumn: r.end.character + 1 });
const position = (p: monaco.IPosition): lsp.Position => ({ line: p.lineNumber - 1, character: p.column - 1 });
const toRange = (r: monaco.IRange): lsp.Range => ({ start: { line: r.startLineNumber - 1, character: r.startColumn - 1 }, end: { line: r.endLineNumber - 1, character: r.endColumn - 1 } });
const markdown = (c: lsp.Hover['contents']) => (Array.isArray(c) ? c : [c]).map((x) => ({ value: typeof x === 'string' ? x : 'language' in x ? `\`\`\`${x.language}\n${x.value}\n\`\`\`` : x.value }));

let nextId = 1;
let ready = false;
let restarts = 0;
const pending = new Map<number, { resolve: (v: any) => void; reject: (e: Error) => void }>();
const versions = new Map<string, number>();
let legend: monaco.languages.SemanticTokensLegend = { tokenTypes: [], tokenModifiers: [] };

const send = (m: object) => void api.invoke('lsp:send', { jsonrpc: '2.0', ...m });
const notify = (method: string, params: unknown) => send({ method, params });
function request<T>(method: string, params: unknown, token?: monaco.CancellationToken): Promise<T> {
  const id = nextId++;
  token?.onCancellationRequested(() => { if (pending.has(id)) notify('$/cancelRequest', { id }); });
  return new Promise((resolve, reject) => { pending.set(id, { resolve, reject }); send({ id, method, params }); });
}
/** Requests for a document resolve to null when the server is not ready or fails. */
async function ask<T>(method: string, model: Model, params: object = {}, token?: monaco.CancellationToken): Promise<T | null> {
  const path = pathOf(model);
  if (!ready || !path) return null;
  return request<T>(method, { textDocument: { uri: toUri(path) }, ...params }, token).catch(() => null);
}

const isSwift = (path: string) => path.toLowerCase().endsWith('.swift');
function didOpen(path: string, model: Model) {
  if (!ready || !isSwift(path)) return;
  versions.set(path, 1);
  notify('textDocument/didOpen', { textDocument: { uri: toUri(path), languageId: 'swift', version: 1, text: model.getValue() } });
}

export async function startLanguageServer() {
  ready = false;
  pending.forEach((p) => p.reject(new Error('Language server restarted')));
  pending.clear();
  versions.clear();
  set({ lspReady: false, lspIssues: {} });
  const project = get().project;
  if (!project || !(await api.invoke('lsp:start').catch(() => false))) return;
  const init = await request<lsp.InitializeResult>('initialize', {
    processId: null, rootUri: toUri(project.root), workspaceFolders: [{ uri: toUri(project.root), name: project.name }],
    capabilities: {
      textDocument: {
        synchronization: { didSave: true }, completion: { completionItem: { snippetSupport: true, documentationFormat: ['markdown'], resolveSupport: { properties: ['documentation', 'detail'] } } }, hover: { contentFormat: ['markdown'] },
        documentSymbol: { hierarchicalDocumentSymbolSupport: true }, semanticTokens: { requests: { full: true }, formats: ['relative'], tokenTypes: [], tokenModifiers: [] }, codeAction: { codeActionLiteralSupport: { codeActionKind: { valueSet: ['quickfix', 'refactor'] } } },
        publishDiagnostics: { relatedInformation: true }, signatureHelp: { signatureInformation: { documentationFormat: ['markdown'] } }, rename: {},
      },
      workspace: { applyEdit: true, workspaceFolders: true, semanticTokens: { refreshSupport: true } },
    },
  }).catch(() => null);
  if (!init || get().project?.root !== project.root) return;
  const l = init.capabilities.semanticTokensProvider?.legend;
  if (l) legend = l;
  notify('initialized', {});
  ready = true;
  set({ lspReady: true });
  for (const d of openDocs()) didOpen(d.path, d.model);
}

const SEVERITY = ['error', 'error', 'warning', 'note', 'note'] as const;

function receive(m: any) {
  if (m.method === 'textDocument/publishDiagnostics') {
    const path = fromUri(m.params.uri);
    const known = docFor(path)?.path ?? path;
    set((s) => ({ lspIssues: { ...s.lspIssues, [known]: m.params.diagnostics.map((d: lsp.Diagnostic) => ({ severity: SEVERITY[d.severity ?? 1], message: typeof d.message === 'string' ? d.message : '', file: known, line: d.range.start.line + 1, column: d.range.start.character + 1, source: 'lsp' })).filter((i: any) => i.severity !== 'note') } }));
    const doc = docFor(path);
    if (doc) monaco.editor.setModelMarkers(doc.model, 'swift', m.params.diagnostics.map((d: lsp.Diagnostic) => ({ ...range(d.range), message: d.message, severity: d.severity === 1 ? monaco.MarkerSeverity.Error : d.severity === 2 ? monaco.MarkerSeverity.Warning : monaco.MarkerSeverity.Info })));
  } else if (m.method === 'workspace/applyEdit') {
    void applyEdit(m.params.edit).then(() => send({ id: m.id, result: { applied: true } }));
  } else if (m.method && m.id !== undefined) {
    if (m.method === 'workspace/semanticTokens/refresh') refresh.fire();
    send({ id: m.id, result: m.method === 'workspace/configuration' ? m.params.items.map(() => null) : null });
  } else if (m.id !== undefined) {
    const p = pending.get(m.id);
    pending.delete(m.id);
    if (m.error) p?.reject(new Error(m.error.message)); else p?.resolve(m.result);
  }
}
const refresh = new monaco.Emitter<void>();

async function applyEdit(edit: lsp.WorkspaceEdit) {
  const all: [string, lsp.TextEdit[]][] = Object.entries(edit.changes ?? {});
  for (const c of edit.documentChanges ?? []) if ('edits' in c) all.push([c.textDocument.uri, c.edits as lsp.TextEdit[]]);
  for (const [uri, edits] of all) (await ensureDoc(fromUri(uri))).model.pushEditOperations([], edits.map((e) => ({ range: range(e.range), text: e.newText })), () => null);
}

export interface SymbolNode { name: string; kind: number; line: number; endLine: number; children: SymbolNode[] }
export async function symbols(path: string): Promise<SymbolNode[]> {
  const doc = docFor(path);
  const list = doc && (await ask<lsp.DocumentSymbol[]>('textDocument/documentSymbol', doc.model));
  const map = (s: lsp.DocumentSymbol): SymbolNode => ({ name: s.name, kind: s.kind, line: s.selectionRange.start.line + 1, endLine: s.range.end.line + 1, children: (s.children ?? []).map(map) });
  return (list ?? []).map(map);
}
export async function workspaceSymbols(query: string): Promise<{ name: string; container: string; file: string; line: number }[]> {
  if (!ready || !query) return [];
  const r = await request<lsp.SymbolInformation[]>('workspace/symbol', { query }).catch(() => null);
  return (r ?? []).slice(0, 60).map((s) => ({ name: s.name, container: s.containerName ?? '', file: fromUri(s.location.uri), line: s.location.range.start.line + 1 }));
}
export async function hoverAt(path: string, line: number, column: number): Promise<string> {
  const doc = docFor(path);
  const h = doc && (await ask<lsp.Hover>('textDocument/hover', doc.model, { position: { line: line - 1, character: column - 1 } }));
  return h ? markdown(h.contents).map((c) => c.value).join('\n\n') : '';
}

export function setupLanguageServer() {
  api.on('lsp:message', receive);
  api.on('lsp:exit', () => {
    ready = false;
    set({ lspReady: false });
    // Restart after a crash, but give up if it keeps failing.
    if (get().project?.trusted && restarts++ < 5) setTimeout(() => void startLanguageServer(), 1500);
  });
  listeners.opened.add(didOpen);
  listeners.changed.add((path, model) => {
    if (!ready || !isSwift(path)) return;
    const version = (versions.get(path) ?? 1) + 1;
    versions.set(path, version);
    notify('textDocument/didChange', { textDocument: { uri: toUri(path), version }, contentChanges: [{ text: model.getValue() }] });
  });
  listeners.closed.add((path) => { if (ready && isSwift(path)) notify('textDocument/didClose', { textDocument: { uri: toUri(path) } }); });
  listeners.saved.add((path) => { if (ready && isSwift(path)) notify('textDocument/didSave', { textDocument: { uri: toUri(path) } }); });

  const L = monaco.languages;
  const K = L.CompletionItemKind;
  const kinds = [K.Text, K.Text, K.Method, K.Function, K.Constructor, K.Field, K.Variable, K.Class, K.Interface, K.Module, K.Property, K.Unit, K.Value, K.Enum, K.Keyword, K.Snippet, K.Color, K.File, K.Reference, K.Folder, K.EnumMember, K.Constant, K.Struct, K.Event, K.Operator, K.TypeParameter];

  L.registerCompletionItemProvider('swift', {
    triggerCharacters: ['.', '(', '@', '#'],
    async provideCompletionItems(model, pos, _ctx, token) {
      const r = await ask<lsp.CompletionList>('textDocument/completion', model, { position: position(pos) }, token);
      const word = model.getWordUntilPosition(pos);
      const fallback = new monaco.Range(pos.lineNumber, word.startColumn, pos.lineNumber, pos.column);
      return {
        incomplete: r?.isIncomplete ?? false,
        suggestions: (r?.items ?? []).map((i): monaco.languages.CompletionItem => ({
          label: { label: i.label, description: i.detail }, kind: kinds[i.kind ?? 1], insertText: i.textEdit?.newText ?? i.insertText ?? i.label, filterText: i.filterText, sortText: i.sortText, documentation: i.documentation as any,
          insertTextRules: i.insertTextFormat === 2 ? L.CompletionItemInsertTextRule.InsertAsSnippet : undefined, range: i.textEdit && 'range' in i.textEdit ? range(i.textEdit.range) : fallback, tags: i.deprecated ? [1] : undefined,
        })),
      };
    },
  });
  L.registerHoverProvider('swift', { async provideHover(model, pos, token) { const h = await ask<lsp.Hover>('textDocument/hover', model, { position: position(pos) }, token); return h && { contents: markdown(h.contents), range: h.range && range(h.range) }; } });
  L.registerSignatureHelpProvider('swift', {
    signatureHelpTriggerCharacters: ['(', ','],
    async provideSignatureHelp(model, pos, token) {
      const s = await ask<lsp.SignatureHelp>('textDocument/signatureHelp', model, { position: position(pos) }, token);
      return s && { value: { activeSignature: s.activeSignature ?? 0, activeParameter: s.activeParameter ?? 0, signatures: s.signatures.map((x) => ({ label: x.label, documentation: x.documentation as any, parameters: (x.parameters ?? []) as any })) }, dispose() {} };
    },
  });
  const locate = async (r: lsp.Location | lsp.Location[] | lsp.LocationLink[] | null): Promise<monaco.languages.Location[]> => {
    const out: monaco.languages.Location[] = [];
    for (const l of (Array.isArray(r) ? r : r ? [r] : []) as any[]) {
      const path = fromUri(l.uri ?? l.targetUri);
      // Peek views need a model for every location; files outside the project are skipped.
      const doc = await ensureDoc(path).catch(() => null);
      if (doc) out.push({ uri: doc.model.uri, range: range(l.range ?? l.targetSelectionRange) });
    }
    return out;
  };
  const where = (method: string) => async (model: Model, pos: monaco.Position, ...rest: any[]) => locate(await ask(method, model, { position: position(pos), ...(method.endsWith('references') ? { context: { includeDeclaration: true } } : {}) }, rest.at(-1)));
  L.registerDefinitionProvider('swift', { provideDefinition: where('textDocument/definition') });
  L.registerTypeDefinitionProvider('swift', { provideTypeDefinition: where('textDocument/typeDefinition') });
  L.registerImplementationProvider('swift', { provideImplementation: where('textDocument/implementation') });
  L.registerReferenceProvider('swift', { provideReferences: where('textDocument/references') });
  L.registerDocumentHighlightProvider('swift', { async provideDocumentHighlights(model, pos, token) { return (await ask<lsp.DocumentHighlight[]>('textDocument/documentHighlight', model, { position: position(pos) }, token))?.map((h) => ({ range: range(h.range), kind: (h.kind ?? 1) - 1 })); } });
  L.registerFoldingRangeProvider('swift', { async provideFoldingRanges(model, _c, token) { return (await ask<lsp.FoldingRange[]>('textDocument/foldingRange', model, {}, token))?.map((f) => ({ start: f.startLine + 1, end: f.endLine + 1 })); } });
  L.registerRenameProvider('swift', {
    async provideRenameEdits(model, pos, newName) {
      const path = pathOf(model);
      const edit = await request<lsp.WorkspaceEdit>('textDocument/rename', { textDocument: { uri: toUri(path!) }, position: position(pos), newName });
      await applyEdit(edit ?? {});
      return { edits: [] };
    },
  });
  const edits = (list: lsp.TextEdit[] | null) => (list ?? []).map((e) => ({ range: range(e.range), text: e.newText }));
  const options = () => ({ options: { tabSize: get().settings.tabWidth, insertSpaces: true } });
  L.registerDocumentFormattingEditProvider('swift', { async provideDocumentFormattingEdits(model, _o, token) { return edits(await ask('textDocument/formatting', model, options(), token)); } });
  L.registerDocumentRangeFormattingEditProvider('swift', { async provideDocumentRangeFormattingEdits(model, r, _o, token) { return edits(await ask('textDocument/rangeFormatting', model, { range: toRange(r), ...options() }, token)); } });
  setFormatter(async (model) => { model.pushEditOperations([], edits(await ask('textDocument/formatting', model, options())), () => null); });
  monaco.editor.registerCommand('wincode.codeAction', async (_, action: lsp.CodeAction) => {
    if (action.edit) await applyEdit(action.edit);
    if (action.command) await request('workspace/executeCommand', { command: action.command.command, arguments: action.command.arguments }).catch(() => {});
  });
  L.registerCodeActionProvider('swift', {
    async provideCodeActions(model, r, ctx, token) {
      const diagnostics = ctx.markers.map((m) => ({ range: toRange(m), message: m.message, severity: m.severity === monaco.MarkerSeverity.Error ? 1 : 2 }));
      const list = await ask<lsp.CodeAction[]>('textDocument/codeAction', model, { range: toRange(r), context: { diagnostics } }, token);
      return { actions: (list ?? []).map((a) => ({ title: a.title, kind: a.kind, command: { id: 'wincode.codeAction', title: a.title, arguments: [a] } })), dispose() {} };
    },
  });
  L.registerDocumentSemanticTokensProvider('swift', {
    onDidChange: refresh.event,
    getLegend: () => legend,
    async provideDocumentSemanticTokens(model, _l, token) { const r = await ask<lsp.SemanticTokens>('textDocument/semanticTokens/full', model, {}, token); return r && { data: new Uint32Array(r.data) }; },
    releaseDocumentSemanticTokens() {},
  });
  monaco.editor.registerEditorOpener({
    openCodeEditor(_source, resource, at) {
      const doc = openDocs().find((d) => d.model.uri.toString() === resource.toString());
      if (!doc) return false;
      const line = at && ('startLineNumber' in at ? at.startLineNumber : at.lineNumber);
      const column = at && ('startColumn' in at ? at.startColumn : at.column);
      void openFile(doc.path, line, column);
      return true;
    },
  });
}
