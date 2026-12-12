// Tells what kind of project a recent path is, for its icon, without opening it.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { ProjectKind } from '@shared/types';

export function projectKindAt(path: string): ProjectKind {
  if (path.toLowerCase().endsWith('.xcodeproj')) return 'xcodeproj';
  if (existsSync(join(path, 'pubspec.yaml'))) return 'flutter';
  if (existsSync(join(path, 'package.json'))) {
    try {
      const pkg = JSON.parse(readFileSync(join(path, 'package.json'), 'utf8'));
      const deps = { ...pkg.dependencies, ...pkg.devDependencies };
      if (deps.expo) return 'expo';
      if (deps['react-native']) return 'react-native';
    } catch { /* Not readable: a plain folder. */ }
  }
  if (existsSync(join(path, 'Package.swift'))) return 'package';
  try { if (readdirSync(path).some((f) => f.endsWith('.xcodeproj'))) return 'xcodeproj'; } catch { /* Gone since. */ }
  return 'folder';
}
