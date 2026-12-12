// Creates Flutter and React Native projects with their own tools, so they match what `flutter create` and the React Native
// and Expo CLIs make anywhere else, then adds what WinCode's previews need.
import type { ChildProcessWithoutNullStreams } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { readFile, rm, unlink, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import type { ScaffoldOptions, ScaffoldTemplate } from '@shared/types';
import { killTree } from './toolchain';
import { spawnCommand } from './process/winSpawn';
import { LineSplitter } from './process/text';
import { findFlutter, findNode, flutterEnv } from './frameworks/sdk';

const DART_RESERVED = new Set(['abstract', 'as', 'assert', 'async', 'await', 'break', 'case', 'catch', 'class', 'const', 'continue', 'default', 'deferred', 'do', 'dynamic', 'else', 'enum', 'export', 'extends', 'external', 'factory', 'false', 'final', 'finally', 'for', 'get', 'if', 'implements', 'import', 'in', 'is', 'library', 'new', 'null', 'operator', 'part', 'rethrow', 'return', 'set', 'static', 'super', 'switch', 'this', 'throw', 'true', 'try', 'typedef', 'var', 'void', 'while', 'with', 'yield', 'flutter', 'test']);

const words = (name: string) => name.normalize('NFKD').replace(/[^\w\s-]/g, '').split(/[\s_-]+|(?<=[a-z0-9])(?=[A-Z])/).filter(Boolean);

/** The names each tool wants for a product name such as "My App": my_app for Flutter, MyApp for React Native, my-app for Expo. */
export function identifiers(name: string) {
  const w = words(name);
  const snake = w.join('_').toLowerCase().replace(/^\d+_?/, '');
  const pascal = w.map((x) => x[0].toUpperCase() + x.slice(1)).join('').replace(/^\d+/, '');
  const kebab = w.join('-').toLowerCase();
  return { snake, pascal, kebab, lower: pascal.toLowerCase() };
}

export const isFlutter = (t: ScaffoldTemplate) => t.startsWith('flutter-');
export const isExpo = (t: ScaffoldTemplate) => t.startsWith('expo-');

/** The folder a project gets, named as its tool names it. */
export function folderName(o: Pick<ScaffoldOptions, 'template' | 'name'>) {
  const id = identifiers(o.name);
  return isFlutter(o.template) ? id.snake : isExpo(o.template) ? id.kebab : id.pascal;
}

/** The iOS bundle ID and Android application ID. */
export function bundleId(o: Pick<ScaffoldOptions, 'template' | 'name' | 'organization'>) {
  const id = identifiers(o.name);
  return `${o.organization}.${isFlutter(o.template) ? id.snake : id.lower}`;
}

/** Why the options can't make a project, or null when they can. */
export function problem(o: ScaffoldOptions): string | null {
  const id = identifiers(o.name);
  if (!o.name.trim()) return 'Enter a product name.';
  if (!(isFlutter(o.template) ? id.snake : id.pascal)) return 'The product name needs at least one letter.';
  if (isFlutter(o.template) && DART_RESERVED.has(id.snake)) return `“${id.snake}” is a Dart keyword or a package Flutter uses. Choose another name.`;
  if (!isFlutter(o.template) && /^(React|ReactNative|Test|App)$/i.test(id.pascal) && !isExpo(o.template)) return `“${id.pascal}” clashes with a name React Native uses. Choose another name.`;
  if (!/^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$/i.test(o.organization)) return 'The organization identifier is a reverse domain, such as com.example.';
  if (!o.parent) return 'Choose where to save the project.';
  if (!o.platforms.length) return 'Choose at least one platform.';
  if (o.template === 'expo-tabs' && o.language === 'javascript') return 'The Expo tabs template is TypeScript only.';
  return null;
}

interface Step { file: string; args: string[]; cwd: string; note: string; env?: NodeJS.ProcessEnv }

/** The commands that create a project, in order. Exported for tests. */
export function scaffoldPlan(o: ScaffoldOptions, tools: { flutter: string; node: string }): { dir: string; steps: Step[] } {
  const dir = join(o.parent, folderName(o));
  const id = identifiers(o.name);
  const npx = join(dirname(tools.node), 'npx.cmd');
  const env = { ...process.env, PATH: `${dirname(tools.node)};${process.env.PATH ?? ''}`, CI: '1', npm_config_yes: 'true', NO_COLOR: '1' };
  if (isFlutter(o.template)) {
    // The web platform is always there: it is what the canvas previews run on.
    const platforms = [...o.platforms, 'web'].join(',');
    const args = ['create', '--org', o.organization, '--project-name', id.snake, '--platforms', platforms, '--no-pub'];
    if (o.template === 'flutter-empty') args.push('--empty');
    args.push(dir);
    return { dir, steps: [
      { file: tools.flutter, args, cwd: o.parent, note: 'Creating the Flutter project…', env: flutterEnv() },
      { file: tools.flutter, args: ['pub', 'get'], cwd: dir, note: 'Getting packages…', env: flutterEnv() },
    ] };
  }
  if (isExpo(o.template)) {
    const template = o.template === 'expo-tabs' ? 'tabs' : o.language === 'javascript' ? 'blank' : 'blank-typescript';
    return { dir, steps: [
      { file: npx, args: ['--yes', 'create-expo-app@latest', id.kebab, '--template', template, '--yes'], cwd: o.parent, note: 'Creating the Expo project…', env },
      // Expo's blank templates leave out the packages its web support, and so the preview, uses.
      { file: npx, args: ['expo', 'install', 'react-dom', 'react-native-web', '@expo/metro-runtime'], cwd: dir, note: 'Adding web support for the preview…', env },
    ] };
  }
  const npm = join(dirname(tools.node), 'npm.cmd');
  return { dir, steps: [
    { file: npx, args: ['--yes', '@react-native-community/cli@latest', 'init', id.pascal, '--package-name', bundleId(o), '--directory', dir, '--pm', 'npm', '--skip-git-init', '--install-pods', 'false'], cwd: o.parent, note: 'Creating the React Native project…', env },
    // React DOM must match the project's React exactly; the version is filled in once the project exists.
    { file: npm, args: ['install', 'react-dom@{react}', 'react-native-web'], cwd: dir, note: 'Adding web support for the preview…', env },
  ] };
}

/** Starts one project creation at a time; cancelling stops its tool and removes the folder it began. */
export class Scaffolder {
  private child: ChildProcessWithoutNullStreams | null = null;
  private cancelled = false;

  async start(o: ScaffoldOptions, onLine: (line: string) => void): Promise<string> {
    if (this.child) throw new Error('A project is already being created');
    const why = problem(o);
    if (why) throw new Error(why);
    const flutter = isFlutter(o.template) ? findFlutter() : null;
    const node = isFlutter(o.template) ? null : findNode();
    if (isFlutter(o.template) && !flutter) throw new Error('Flutter was not found. Install it with: winget install Google.Flutter');
    if (!isFlutter(o.template) && !node) throw new Error('Node.js was not found. Install it with: winget install OpenJS.NodeJS.LTS');
    const plan = scaffoldPlan(o, { flutter: flutter ?? '', node: node ?? '' });
    if (existsSync(plan.dir) && readdirSync(plan.dir).length) throw new Error(`${plan.dir} already exists. Choose another name or location.`);
    const created = !existsSync(plan.dir);
    this.cancelled = false;
    try {
      for (const [i, step] of plan.steps.entries()) {
        if (i === 1 && !isFlutter(o.template)) await this.prepare(o, plan.dir, step);
        onLine(`▸ ${step.note}`);
        await this.run(step, onLine);
      }
      await this.finish(o, plan.dir);
      onLine('▸ Done.');
      return plan.dir;
    } catch (e) {
      // Only a folder this creation started is removed, never one that was there already.
      if (created && existsSync(plan.dir)) await rm(plan.dir, { recursive: true, force: true, maxRetries: 3 }).catch(() => {});
      throw this.cancelled ? new Error('Cancelled') : e;
    }
  }

  cancel() { this.cancelled = true; const c = this.child; if (c) killTree(c.pid); }

  private run(step: Step, onLine: (line: string) => void): Promise<void> {
    return new Promise((resolve, reject) => {
      if (this.cancelled) { reject(new Error('Cancelled')); return; }
      const child = spawnCommand(step.file, step.args, { cwd: step.cwd, env: step.env });
      this.child = child;
      const out = new LineSplitter();
      const err = new LineSplitter();
      const tail: string[] = [];
      const take = (lines: string[]) => { for (const l of lines) if (l.trim()) { onLine(l); tail.push(l); if (tail.length > 12) tail.shift(); } };
      child.stdout.on('data', (b: Buffer) => take(out.push(b.toString())));
      child.stderr.on('data', (b: Buffer) => take(err.push(b.toString())));
      child.on('error', (e) => { this.child = null; reject(e); });
      child.on('close', (code) => {
        take(out.end()); take(err.end());
        this.child = null;
        if (this.cancelled) reject(new Error('Cancelled'));
        else if (code === 0) resolve();
        else reject(new Error(`${step.note.replace(/…$/, '')} failed:\n${tail.slice(-6).join('\n')}`));
      });
    });
  }

  /** Fills in what the second step needs from the project the first made. */
  private async prepare(o: ScaffoldOptions, dir: string, step: Step) {
    if (o.template !== 'react-native') return;
    const pkg = JSON.parse(await readFile(join(dir, 'package.json'), 'utf8'));
    const react = String(pkg.dependencies?.react ?? 'latest').replace(/^[\^~]/, '');
    step.args = step.args.map((a) => a.replace('{react}', react));
  }

  /** Sets identifiers and platforms the tools don't, and writes WinCode's own template code. */
  private async finish(o: ScaffoldOptions, dir: string) {
    const id = identifiers(o.name);
    if (o.template === 'flutter-tabs') {
      await writeFile(join(dir, 'lib', 'main.dart'), tabbedApp(o.name));
      if (existsSync(join(dir, 'test', 'widget_test.dart'))) await writeFile(join(dir, 'test', 'widget_test.dart'), tabbedTest(id.snake));
    }
    if (isExpo(o.template)) {
      const file = join(dir, 'app.json');
      const app = JSON.parse(await readFile(file, 'utf8'));
      const expo = app.expo ?? (app.expo = {});
      expo.name = o.name;
      expo.ios = { ...expo.ios, bundleIdentifier: bundleId(o) };
      expo.android = { ...expo.android, package: bundleId(o) };
      expo.platforms = [...o.platforms, 'web'];
      await writeFile(file, JSON.stringify(app, null, 2) + '\n');
    }
    if (o.template === 'react-native') {
      if (!o.platforms.includes('ios')) await rm(join(dir, 'ios'), { recursive: true, force: true });
      if (!o.platforms.includes('android')) await rm(join(dir, 'android'), { recursive: true, force: true });
      const app = JSON.parse(await readFile(join(dir, 'app.json'), 'utf8').catch(() => '{}'));
      await writeFile(join(dir, 'app.json'), JSON.stringify({ ...app, name: app.name ?? id.pascal, displayName: o.name }, null, 2) + '\n');
      if (o.language === 'javascript') await toJavaScript(dir);
    }
  }
}

/** React Native's template is TypeScript; a JavaScript project gets the same starter screen without types. */
async function toJavaScript(dir: string) {
  for (const f of ['App.tsx', 'tsconfig.json']) await unlink(join(dir, f)).catch(() => {});
  await writeFile(join(dir, 'App.js'), JS_APP);
  const test = join(dir, '__tests__', 'App.test.tsx');
  if (existsSync(test)) { await unlink(test); await writeFile(join(dir, '__tests__', 'App.test.js'), JS_TEST); }
}

const JS_APP = `import React from 'react';
import { SafeAreaView, ScrollView, StatusBar, StyleSheet, Text, useColorScheme, View } from 'react-native';

export default function App() {
  const dark = useColorScheme() === 'dark';
  const color = dark ? '#fff' : '#000';
  return (
    <SafeAreaView style={[styles.screen, { backgroundColor: dark ? '#000' : '#f2f2f7' }]}>
      <StatusBar barStyle={dark ? 'light-content' : 'dark-content'} />
      <ScrollView contentInsetAdjustmentBehavior="automatic">
        <View style={styles.body}>
          <Text style={[styles.title, { color }]}>Welcome</Text>
          <Text style={[styles.text, { color }]}>Edit App.js, then save to see your changes.</Text>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  body: { padding: 24, gap: 8 },
  title: { fontSize: 32, fontWeight: '700' },
  text: { fontSize: 17 },
});
`;

const JS_TEST = `import React from 'react';
import ReactTestRenderer from 'react-test-renderer';
import App from '../App';

test('renders correctly', async () => {
  await ReactTestRenderer.act(() => {
    ReactTestRenderer.create(<App />);
  });
});
`;

const dartString = (s: string) => `'${s.replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/\$/g, '\\$')}'`;

function tabbedApp(title: string) {
  return `import 'package:flutter/material.dart';

void main() {
  runApp(const MyApp());
}

class MyApp extends StatelessWidget {
  const MyApp({super.key});

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      title: ${dartString(title)},
      theme: ThemeData(colorScheme: ColorScheme.fromSeed(seedColor: Colors.indigo)),
      darkTheme: ThemeData(colorScheme: ColorScheme.fromSeed(seedColor: Colors.indigo, brightness: Brightness.dark)),
      home: const HomePage(),
    );
  }
}

class HomePage extends StatefulWidget {
  const HomePage({super.key});

  @override
  State<HomePage> createState() => _HomePageState();
}

class _HomePageState extends State<HomePage> {
  int _tab = 0;

  static const _pages = [
    _Page(icon: Icons.home_outlined, title: 'Home', text: 'Your app starts here.'),
    _Page(icon: Icons.search, title: 'Search', text: 'Find what you need.'),
    _Page(icon: Icons.person_outline, title: 'Profile', text: 'Your account and settings.'),
  ];

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: Text(_pages[_tab].title)),
      body: IndexedStack(index: _tab, children: _pages),
      bottomNavigationBar: NavigationBar(
        selectedIndex: _tab,
        onDestinationSelected: (i) => setState(() => _tab = i),
        destinations: const [
          NavigationDestination(icon: Icon(Icons.home_outlined), selectedIcon: Icon(Icons.home), label: 'Home'),
          NavigationDestination(icon: Icon(Icons.search), label: 'Search'),
          NavigationDestination(icon: Icon(Icons.person_outline), selectedIcon: Icon(Icons.person), label: 'Profile'),
        ],
      ),
    );
  }
}

class _Page extends StatelessWidget {
  const _Page({required this.icon, required this.title, required this.text});

  final IconData icon;
  final String title;
  final String text;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return Center(
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          Icon(icon, size: 64, color: theme.colorScheme.primary),
          const SizedBox(height: 16),
          Text(title, style: theme.textTheme.headlineSmall),
          const SizedBox(height: 4),
          Text(text, style: theme.textTheme.bodyMedium),
        ],
      ),
    );
  }
}
`;
}

function tabbedTest(pkg: string) {
  return `import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

import 'package:${pkg}/main.dart';

void main() {
  testWidgets('switches tabs', (tester) async {
    await tester.pumpWidget(const MyApp());
    expect(find.text('Your app starts here.'), findsOneWidget);

    await tester.tap(find.text('Search'));
    await tester.pumpAndSettle();
    expect(find.text('Find what you need.'), findsOneWidget);
  });
}
`;
}
