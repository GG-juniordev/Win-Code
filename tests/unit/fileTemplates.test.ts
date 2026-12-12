// The files the navigator's + button and New File… make: in the project's own language, not always Swift.
import { describe, expect, it } from 'vitest';
import { defaultTemplate, fileName, quickFile, templatesFor } from '../../src/renderer/src/fileTemplates';
import type { FrameworkInfo } from '@shared/frameworks';
import type { FileNode, Project, ProjectKind } from '@shared/types';

const project = (kind: ProjectKind, extra: Partial<FrameworkInfo> = {}, swiftUI = false): Project => ({
  root: 'C:\\app', name: 'app', kind, targets: [], usesSwiftUI: swiftUI, trusted: true,
  framework: kind === 'flutter' || kind === 'react-native' || kind === 'expo' ? ({ framework: kind, name: 'app', ...extra } as FrameworkInfo) : undefined,
});
const folder = (path: string, names: string[]): FileNode => ({ name: path.split('\\').pop()!, path, dir: true, children: names.map((n) => ({ name: n, path: `${path}\\${n}`, dir: false })) } as FileNode);
const tree = (names: string[]) => folder('C:\\app', names);

describe('file templates', () => {
  it('offers Dart widgets in Flutter apps, in lib', () => {
    const list = templatesFor(project('flutter'));
    expect(list[0]).toMatchObject({ title: 'Stateless Widget', ext: 'dart', folder: 'lib' });
    expect(list.some((t) => t.ext === 'swift')).toBe(false);
    expect(list[0].body('ProfileCard')).toContain('class ProfileCard extends StatelessWidget');
    expect(defaultTemplate(project('flutter'), list)).toBe(0);
  });

  it('offers TypeScript components when the app uses TypeScript, and screens for Expo Router', () => {
    const ts = templatesFor(project('react-native'), tree(['tsconfig.json', 'App.tsx']));
    expect(ts[0]).toMatchObject({ title: 'Component', ext: 'tsx' });
    expect(templatesFor(project('react-native', { entry: 'index.js' }), tree(['App.js']))[0].ext).toBe('jsx');
    const router = templatesFor(project('expo', { router: true }), tree(['tsconfig.json']));
    expect(router[0]).toMatchObject({ title: 'Screen (Route)', ext: 'tsx', folder: 'app' });
    expect(templatesFor(project('expo'))[1].body('use-cart')).toContain('export function useCart()');
    expect(templatesFor(project('expo'))[1].body('cart')).toContain('export function useCart()');
    expect(templatesFor(project('expo'))[1].body('useCart')).toContain('export function useCart');
  });

  it('keeps Swift and Xcode’s files for Swift apps, starting from a SwiftUI view', () => {
    const list = templatesFor(project('xcodeproj', {}, true));
    expect(list.map((t) => t.ext)).toContain('xcstrings');
    expect(defaultTemplate(project('xcodeproj', {}, true), list)).toBe(0);
    expect(list[defaultTemplate(project('package'), templatesFor(project('package')))].title).toBe('Swift File');
  });

  it('names files the way each language does', () => {
    expect(fileName.snake('ProfileCard')).toBe('profile_card');
    expect(fileName.snake('my-widget 2')).toBe('my_widget_2');
    expect(fileName.pascal('profile_card')).toBe('ProfileCard');
  });

  it('makes a file like those beside it with the + button', () => {
    expect(quickFile(project('flutter'), null, folder('C:\\app\\lib', ['main.dart']))).toMatchObject({ base: 'new_file', ext: 'dart' });
    expect(quickFile(project('react-native'), tree(['tsconfig.json']), folder('C:\\app\\src', ['App.tsx', 'theme.ts', 'Button.tsx']))).toMatchObject({ base: 'NewComponent', ext: 'tsx' });
    expect(quickFile(project('expo'), tree([]), folder('C:\\app\\utils', ['format.js']))).toMatchObject({ base: 'newFile', ext: 'js' });
    // An empty folder takes the project's language.
    expect(quickFile(project('flutter'), null, folder('C:\\app\\lib\\widgets', [])).ext).toBe('dart');
    expect(quickFile(project('xcodeproj'), null, folder('C:\\app\\Sources', []))).toEqual({ base: 'File', ext: 'swift', body: 'import Foundation\n' });
    expect(quickFile(project('folder'), null, folder('C:\\app', ['notes.md'])).ext).toBe('txt');
  });
});
