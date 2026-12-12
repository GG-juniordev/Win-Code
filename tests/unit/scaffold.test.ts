import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import type { ScaffoldOptions } from '../../src/shared/types';
import { bundleId, folderName, identifiers, problem, scaffoldPlan } from '../../src/main/services/scaffold';
import { projectKindAt } from '../../src/main/services/recent';

const base: ScaffoldOptions = { template: 'flutter-counter', name: 'My App', organization: 'com.example', parent: 'C:\\Projects', platforms: ['ios', 'android'] };
const tools = { flutter: 'C:\\flutter\\bin\\flutter.bat', node: 'C:\\Program Files\\nodejs\\node.exe' };

describe('project names', () => {
  it('names a project as each tool expects', () => {
    expect(identifiers('My App')).toEqual({ snake: 'my_app', pascal: 'MyApp', kebab: 'my-app', lower: 'myapp' });
    expect(identifiers('shoppingList')).toMatchObject({ snake: 'shopping_list', pascal: 'ShoppingList' });
    expect(identifiers('2Do List!')).toMatchObject({ snake: 'do_list', pascal: 'DoList' });
  });
  it('gives each framework its own folder and bundle ID', () => {
    expect(folderName(base)).toBe('my_app');
    expect(folderName({ ...base, template: 'expo-blank' })).toBe('my-app');
    expect(folderName({ ...base, template: 'react-native' })).toBe('MyApp');
    expect(bundleId(base)).toBe('com.example.my_app');
    expect(bundleId({ ...base, template: 'expo-tabs' })).toBe('com.example.myapp');
  });
  it('explains options that cannot make a project', () => {
    expect(problem(base)).toBeNull();
    expect(problem({ ...base, name: '  ' })).toMatch(/product name/);
    expect(problem({ ...base, name: 'class' })).toMatch(/Dart keyword/);
    expect(problem({ ...base, name: 'Flutter' })).toMatch(/Dart keyword or a package/);
    expect(problem({ ...base, organization: 'example' })).toMatch(/reverse domain/);
    expect(problem({ ...base, platforms: [] })).toMatch(/platform/);
    expect(problem({ ...base, template: 'react-native', name: 'React' })).toMatch(/clashes/);
    expect(problem({ ...base, template: 'expo-tabs', language: 'javascript' })).toMatch(/TypeScript only/);
  });
});

describe('scaffold plans', () => {
  it('creates Flutter apps with web for the preview, and the empty template when asked', () => {
    const { dir, steps } = scaffoldPlan({ ...base, platforms: ['android'] }, tools);
    expect(dir).toBe('C:\\Projects\\my_app');
    expect(steps[0].args).toEqual(['create', '--org', 'com.example', '--project-name', 'my_app', '--platforms', 'android,web', '--no-pub', dir]);
    expect(steps[1].args).toEqual(['pub', 'get']);
    expect(scaffoldPlan({ ...base, template: 'flutter-empty' }, tools).steps[0].args).toContain('--empty');
  });
  it('creates Expo apps from the template for the language, then adds web support', () => {
    const js = scaffoldPlan({ ...base, template: 'expo-blank', language: 'javascript' }, tools);
    expect(js.steps[0].file).toBe('C:\\Program Files\\nodejs\\npx.cmd');
    expect(js.steps[0].args).toEqual(['--yes', 'create-expo-app@latest', 'my-app', '--template', 'blank', '--yes']);
    expect(scaffoldPlan({ ...base, template: 'expo-blank', language: 'typescript' }, tools).steps[0].args).toContain('blank-typescript');
    expect(scaffoldPlan({ ...base, template: 'expo-tabs' }, tools).steps[0].args).toContain('tabs');
    expect(js.steps[1].args).toEqual(['expo', 'install', 'react-dom', 'react-native-web', '@expo/metro-runtime']);
    expect(js.steps[0].env?.PATH?.startsWith('C:\\Program Files\\nodejs;')).toBe(true);
  });
  it('creates bare React Native apps with their package name', () => {
    const { dir, steps } = scaffoldPlan({ ...base, template: 'react-native' }, tools);
    expect(steps[0].args).toEqual(['--yes', '@react-native-community/cli@latest', 'init', 'MyApp', '--package-name', 'com.example.myapp', '--directory', dir, '--pm', 'npm', '--skip-git-init', '--install-pods', 'false']);
    expect(steps[1].file).toBe('C:\\Program Files\\nodejs\\npm.cmd');
  });
});

describe('recent project kinds', () => {
  const root = mkdtempSync(join(tmpdir(), 'wincode-recent-'));
  afterAll(() => rmSync(root, { recursive: true, force: true }));
  const folder = (name: string, files: Record<string, string>) => {
    const d = join(root, name);
    mkdirSync(d, { recursive: true });
    for (const [f, text] of Object.entries(files)) { mkdirSync(join(d, f, '..'), { recursive: true }); writeFileSync(join(d, f), text); }
    return d;
  };
  it('tells frameworks apart by their files', () => {
    expect(projectKindAt(folder('f', { 'pubspec.yaml': 'name: f' }))).toBe('flutter');
    expect(projectKindAt(folder('e', { 'package.json': '{"dependencies":{"expo":"~54.0.0","react-native":"0.81.0"}}' }))).toBe('expo');
    expect(projectKindAt(folder('r', { 'package.json': '{"dependencies":{"react-native":"0.81.0"}}' }))).toBe('react-native');
    expect(projectKindAt(folder('p', { 'Package.swift': '' }))).toBe('package');
    expect(projectKindAt(join(folder('x', { 'App.xcodeproj/project.pbxproj': '' }), 'App.xcodeproj'))).toBe('xcodeproj');
    expect(projectKindAt(folder('n', { 'package.json': 'not json' }))).toBe('folder');
  });
});
