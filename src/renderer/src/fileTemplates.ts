// The kinds of file a project makes: Swift and Xcode's files for Swift projects, Dart for Flutter, and TypeScript or
// JavaScript components for React Native and Expo. The navigator's + button and File › New File… both use these.
import type { FileNode, Project } from '@shared/types';

export interface FileTemplate {
  title: string;
  /** Without the dot. Empty for a file without an extension. */
  ext: string;
  body: (name: string) => string;
  /** The project folder files of this kind usually go in, such as lib for Dart or __tests__ for tests. */
  folder?: string;
}

const pascal = (s: string) => s.replace(/(^|[^A-Za-z0-9]+)([A-Za-z0-9])/g, (_, __, c: string) => c.toUpperCase()).replace(/^\d/, '_$&') || 'NewFile';
/** A hook's name: cart, use-cart and useCart all become useCart. */
const hook = (s: string) => { const p = pascal(s); return `use${/^Use[A-Z0-9]/.test(p) ? p.slice(3) : p}`; };
const snake =(s: string) => s.replace(/([a-z0-9])([A-Z])/g, '$1_$2').replace(/[^A-Za-z0-9]+/g, '_').replace(/^_|_$/g, '').toLowerCase() || 'new_file';

const COMMON: FileTemplate[] = [
  { title: 'JSON File', ext: 'json', body: () => '{\n}\n' },
  { title: 'Markdown File', ext: 'md', body: (n) => `# ${n}\n` },
  { title: 'Empty File', ext: '', body: () => '' },
];

const SWIFT: FileTemplate[] = [
  { title: 'SwiftUI View', ext: 'swift', body: (n) => `import SwiftUI\n\nstruct ${pascal(n)}: View {\n    var body: some View {\n        Text("Hello, World!")\n    }\n}\n\n#Preview {\n    ${pascal(n)}()\n}\n` },
  { title: 'Swift File', ext: 'swift', body: () => 'import Foundation\n' },
  { title: 'Observable Model', ext: 'swift', body: (n) => `import Foundation\nimport Observation\n\n@Observable\nfinal class ${pascal(n)} {\n}\n` },
  { title: 'Swift Testing Suite', ext: 'swift', body: (n) => `import Testing\n\n@Suite struct ${pascal(n)} {\n    @Test func example() {\n        #expect(true)\n    }\n}\n` },
  { title: 'String Catalog', ext: 'xcstrings', body: () => '{\n  "sourceLanguage" : "en",\n  "strings" : {\n\n  },\n  "version" : "1.0"\n}' },
  { title: 'StoreKit Configuration', ext: 'storekit', body: () => '' },
  { title: 'Asset Catalog', ext: 'xcassets', body: () => '' },
];

const DART: FileTemplate[] = [
  { title: 'Stateless Widget', ext: 'dart', folder: 'lib', body: (n) => `import 'package:flutter/material.dart';\n\nclass ${pascal(n)} extends StatelessWidget {\n  const ${pascal(n)}({super.key});\n\n  @override\n  Widget build(BuildContext context) {\n    return const Placeholder();\n  }\n}\n` },
  { title: 'Stateful Widget', ext: 'dart', folder: 'lib', body: (n) => `import 'package:flutter/material.dart';\n\nclass ${pascal(n)} extends StatefulWidget {\n  const ${pascal(n)}({super.key});\n\n  @override\n  State<${pascal(n)}> createState() => _${pascal(n)}State();\n}\n\nclass _${pascal(n)}State extends State<${pascal(n)}> {\n  @override\n  Widget build(BuildContext context) {\n    return const Placeholder();\n  }\n}\n` },
  { title: 'Dart File', ext: 'dart', folder: 'lib', body: () => '' },
  { title: 'Widget Test', ext: 'dart', folder: 'test', body: (n) => `import 'package:flutter_test/flutter_test.dart';\n\nvoid main() {\n  testWidgets('${n.replace(/'/g, '')}', (tester) async {\n  });\n}\n` },
];

function scripts(ts: boolean): FileTemplate[] {
  const x = ts ? 'tsx' : 'jsx';
  const s = ts ? 'ts' : 'js';
  return [
    { title: 'Component', ext: x, folder: 'components', body: (n) => `import { StyleSheet, Text, View } from 'react-native';\n\nexport default function ${pascal(n)}() {\n  return (\n    <View style={styles.container}>\n      <Text>${pascal(n)}</Text>\n    </View>\n  );\n}\n\nconst styles = StyleSheet.create({\n  container: { flex: 1, alignItems: 'center', justifyContent: 'center' },\n});\n` },
    { title: 'Hook', ext: s, folder: 'hooks', body: (n) => `import { useState } from 'react';\n\nexport function ${hook(n)}() {\n  const [value, setValue] = useState(${ts ? 'null as unknown' : 'null'});\n  return { value, setValue };\n}\n` },
    { title: ts ? 'TypeScript File' : 'JavaScript File', ext: s, body: () => '' },
    { title: 'Test', ext: s, folder: '__tests__', body: (n) => `test('${n.replace(/'/g, '')}', () => {\n  expect(true).toBe(true);\n});\n` },
  ];
}

const has = (tree: FileNode | null, name: string) => Boolean(tree?.children?.some((c) => c.name === name));
const typescript = (project: Project, tree: FileNode | null) => has(tree, 'tsconfig.json') || /\.tsx?$/.test(project.framework?.entry ?? '');

/** The file kinds the project makes, its own first. */
export function templatesFor(project: Project | null, tree: FileNode | null = null): FileTemplate[] {
  const f = project?.framework?.framework;
  if (f === 'flutter') return [...DART, ...COMMON];
  if (f === 'react-native' || f === 'expo') {
    const list = scripts(typescript(project!, tree));
    // Expo Router apps keep each screen in app/, named by its route.
    if (project!.framework!.router) list.unshift({ title: 'Screen (Route)', ext: typescript(project!, tree) ? 'tsx' : 'jsx', folder: 'app', body: (n) => `import { Text, View } from 'react-native';\n\nexport default function ${pascal(n)}Screen() {\n  return (\n    <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>\n      <Text>${pascal(n)}</Text>\n    </View>\n  );\n}\n` });
    return [...list, ...COMMON];
  }
  if (project && (project.kind === 'xcodeproj' || project.kind === 'package' || project.usesSwiftUI)) return [...SWIFT, ...COMMON];
  // A plain folder may hold Swift files.
  return [{ title: 'Swift File', ext: 'swift', body: () => 'import Foundation\n' }, ...COMMON];
}

/** The template to start from: a SwiftUI view in SwiftUI apps, otherwise the first of the project's own. */
export function defaultTemplate(project: Project | null, list: FileTemplate[]): number {
  if (project?.usesSwiftUI && !project.framework) return 0;
  if (!project?.framework && project?.kind !== 'folder') return Math.max(0, list.findIndex((t) => t.title === 'Swift File'));
  return 0;
}

const SOURCE = /\.(swift|dart|tsx?|jsx?|kt|java|m|mm|c|cpp|h)$/i;

/**
 * What the navigator's + button makes in a folder: a file like those beside it, or the project's own kind, named as
 * that language names files (new_file.dart, NewFile.tsx, File.swift).
 */
export function quickFile(project: Project | null, tree: FileNode | null, folder: FileNode | null): { base: string; ext: string; body: string } {
  const counts = new Map<string, number>();
  for (const c of folder?.children ?? []) if (!c.dir && SOURCE.test(c.name)) { const e = c.name.split('.').pop()!.toLowerCase(); counts.set(e, (counts.get(e) ?? 0) + 1); }
  const beside = [...counts].sort((a, b) => b[1] - a[1])[0]?.[0];
  const f = project?.framework?.framework;
  const ext = beside ?? (f === 'flutter' ? 'dart' : f ? (typescript(project!, tree) ? 'tsx' : 'js') : project?.kind === 'folder' && !project.usesSwiftUI ? 'txt' : 'swift');
  if (ext === 'swift') return { base: 'File', ext, body: 'import Foundation\n' };
  if (ext === 'dart') return { base: 'new_file', ext, body: '' };
  if (ext === 'txt') return { base: 'Untitled', ext, body: '' };
  return { base: /^(tsx|jsx)$/.test(ext) ? 'NewComponent' : 'newFile', ext, body: '' };
}

export const fileName = { pascal, snake };
