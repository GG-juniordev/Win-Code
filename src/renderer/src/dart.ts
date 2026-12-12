// Dart in the editor: brackets, indentation, comments and the snippets Flutter developers expect.
import * as monaco from 'monaco-editor';

const KEYWORDS = [
  'abstract', 'as', 'assert', 'async', 'await', 'base', 'break', 'case', 'catch', 'class', 'const', 'continue', 'covariant', 'default', 'deferred', 'do', 'dynamic', 'else', 'enum',
  'export', 'extends', 'extension', 'external', 'factory', 'false', 'final', 'finally', 'for', 'Function', 'get', 'hide', 'if', 'implements', 'import', 'in', 'interface', 'is', 'late',
  'library', 'mixin', 'new', 'null', 'on', 'operator', 'part', 'required', 'rethrow', 'return', 'sealed', 'set', 'show', 'static', 'super', 'switch', 'sync', 'this', 'throw', 'true',
  'try', 'typedef', 'var', 'void', 'when', 'while', 'with', 'yield',
];
const TYPES = ['int', 'double', 'num', 'bool', 'String', 'List', 'Map', 'Set', 'Iterable', 'Future', 'Stream', 'Object', 'Never', 'Duration', 'DateTime'];

/** Snippets, by the prefix that offers them. `$1`, `$2` and `$0` are the stops Tab moves through. */
/**
 * Monaco's built-in language modes set their own configuration the first time a file of that language opens. This sets
 * ours now and again after theirs, so brackets, indentation and comment rules stay as written here.
 */
export function keepConfiguration(language: string, builtIn: () => Promise<unknown>, conf: monaco.languages.LanguageConfiguration) {
  monaco.languages.setLanguageConfiguration(language, conf);
  monaco.languages.onLanguageEncountered(language, () => { void builtIn().then(() => monaco.languages.setLanguageConfiguration(language, conf)); });
}

export const DART_SNIPPETS: [prefix: string, label: string, body: string][] = [
  ['stless', 'Stateless widget', 'class ${1:MyWidget} extends StatelessWidget {\n  const ${1:MyWidget}({super.key});\n\n  @override\n  Widget build(BuildContext context) {\n    return ${0:const Placeholder()};\n  }\n}'],
  ['stful', 'Stateful widget', 'class ${1:MyWidget} extends StatefulWidget {\n  const ${1:MyWidget}({super.key});\n\n  @override\n  State<${1:MyWidget}> createState() => _${1:MyWidget}State();\n}\n\nclass _${1:MyWidget}State extends State<${1:MyWidget}> {\n  @override\n  Widget build(BuildContext context) {\n    return ${0:const Placeholder()};\n  }\n}'],
  ['build', 'build method', '@override\nWidget build(BuildContext context) {\n  return ${0:const Placeholder()};\n}'],
  ['initState', 'initState', '@override\nvoid initState() {\n  super.initState();\n  $0\n}'],
  ['dispose', 'dispose', '@override\nvoid dispose() {\n  $0\n  super.dispose();\n}'],
  ['setState', 'setState', 'setState(() {\n  $0\n});'],
  ['main', 'main function', 'void main() {\n  $0\n}'],
  ['runApp', 'main with runApp', "void main() {\n  runApp(const ${1:MyApp}());\n}"],
  ['importm', 'import material', "import 'package:flutter/material.dart';\n"],
  ['importc', 'import cupertino', "import 'package:flutter/cupertino.dart';\n"],
  ['class', 'class', 'class ${1:Name} {\n  $0\n}'],
  ['fn', 'function', '${1:void} ${2:name}(${3}) {\n  $0\n}'],
  ['afn', 'async function', 'Future<${1:void}> ${2:name}(${3}) async {\n  $0\n}'],
  ['if', 'if', 'if (${1:condition}) {\n  $0\n}'],
  ['ife', 'if else', 'if (${1:condition}) {\n  $2\n} else {\n  $0\n}'],
  ['for', 'for loop', 'for (var ${1:i} = 0; ${1:i} < ${2:count}; ${1:i}++) {\n  $0\n}'],
  ['forin', 'for in', 'for (final ${1:item} in ${2:items}) {\n  $0\n}'],
  ['while', 'while', 'while (${1:condition}) {\n  $0\n}'],
  ['switch', 'switch', 'switch (${1:value}) {\n  case ${2:pattern}:\n    $0\n}'],
  ['try', 'try catch', 'try {\n  $1\n} catch (${2:e}) {\n  $0\n}'],
  ['column', 'Column', 'Column(\n  children: [\n    $0\n  ],\n)'],
  ['row', 'Row', 'Row(\n  children: [\n    $0\n  ],\n)'],
  ['padding', 'Padding', 'Padding(\n  padding: const EdgeInsets.all(${1:16}),\n  child: $0,\n)'],
  ['scaffold', 'Scaffold', 'Scaffold(\n  appBar: AppBar(title: const Text(${1:\'Title\'})),\n  body: $0,\n)'],
];

let ready = false;

export function setupDart() {
  if (ready) return;
  ready = true;
  monaco.languages.register({ id: 'dart', extensions: ['.dart'], aliases: ['Dart'] });
  keepConfiguration('dart', () => import('monaco-editor/languages/definitions/dart/dart'), {
    comments: { lineComment: '//', blockComment: ['/*', '*/'] },
    brackets: [['{', '}'], ['[', ']'], ['(', ')']],
    autoClosingPairs: [
      { open: '{', close: '}' }, { open: '[', close: ']' }, { open: '(', close: ')' },
      { open: "'", close: "'", notIn: ['string', 'comment'] }, { open: '"', close: '"', notIn: ['string', 'comment'] }, { open: '/**', close: ' */', notIn: ['string'] },
    ],
    surroundingPairs: [{ open: '{', close: '}' }, { open: '[', close: ']' }, { open: '(', close: ')' }, { open: '<', close: '>' }, { open: "'", close: "'" }, { open: '"', close: '"' }],
    indentationRules: { increaseIndentPattern: /^((?!\/\/).)*(\{[^}"'`]*|\([^)"'`]*|\[[^\]"'`]*)$/, decreaseIndentPattern: /^\s*[}\])].*$/ },
    onEnterRules: [
      // Doc comments go on with /// on the next line.
      { beforeText: /^\s*\/\/\/.*$/, action: { indentAction: monaco.languages.IndentAction.None, appendText: '/// ' } },
      { beforeText: /^\s*\/\*\*(?!\/)([^*]|\*(?!\/))*$/, afterText: /^\s*\*\/$/, action: { indentAction: monaco.languages.IndentAction.IndentOutdent, appendText: ' * ' } },
      { beforeText: /^\s*\/\*\*(?!\/)([^*]|\*(?!\/))*$/, action: { indentAction: monaco.languages.IndentAction.None, appendText: ' * ' } },
      { beforeText: /^(\t|( {2}))* \*( ([^*]|\*(?!\/))*)?$/, action: { indentAction: monaco.languages.IndentAction.None, appendText: '* ' } },
    ],
    folding: { markers: { start: /^\s*\/\/\s*#?region\b/, end: /^\s*\/\/\s*#?endregion\b/ } },
    wordPattern: /(-?\d*\.\d\w*)|([^`~!@#%^&*()\-=+[{\]}\\|;:'",.<>/?\s]+)/g,
  });
  monaco.languages.registerCompletionItemProvider('dart', {
    provideCompletionItems(model, position) {
      const word = model.getWordUntilPosition(position);
      const range = new monaco.Range(position.lineNumber, word.startColumn, position.lineNumber, word.endColumn);
      const { Keyword, Class, Snippet } = monaco.languages.CompletionItemKind;
      const rule = monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet;
      return {
        suggestions: [
          ...DART_SNIPPETS.map(([prefix, label, body]) => ({ label: { label: prefix, description: label }, kind: Snippet, insertText: body, insertTextRules: rule, documentation: { value: '```dart\n' + body.replace(/\$\{\d+:([^}]*)\}|\$\d/g, '$1') + '\n```' }, range, sortText: `0${prefix}` })),
          ...KEYWORDS.map((k) => ({ label: k, kind: Keyword, insertText: k, range, sortText: `1${k}` })),
          ...TYPES.map((t) => ({ label: t, kind: Class, insertText: t, range, sortText: `2${t}` })),
        ],
      };
    },
  });
}
