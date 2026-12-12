// Creates real projects with Flutter's and Expo's own tools, as the New Project assistant does.
// Flutter runs when it is installed; Expo needs the network, so it runs with WINCODE_NETWORK=1.
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { detectFramework } from '../../src/main/services/frameworks/detect';
import { findFlutter, findNode, flutterEnv } from '../../src/main/services/frameworks/sdk';
import { runCommand } from '../../src/main/services/process/winSpawn';
import { Scaffolder } from '../../src/main/services/scaffold';

let parent = '';
beforeAll(async () => { parent = await mkdtemp(join(tmpdir(), 'wincode-scaffold-')); });
afterAll(async () => { await rm(parent, { recursive: true, force: true, maxRetries: 5 }); });

describe.skipIf(!findFlutter())('Flutter projects', () => {
  it('creates a tabbed app whose own test passes', async () => {
    const lines: string[] = [];
    const dir = await new Scaffolder().start({ template: 'flutter-tabs', name: 'Tab Demo', organization: 'com.wincode.test', parent, platforms: ['android'] }, (l) => lines.push(l));
    expect(dir).toBe(join(parent, 'tab_demo'));
    expect(lines[0]).toBe('▸ Creating the Flutter project…');
    expect(existsSync(join(dir, 'android'))).toBe(true);
    expect(existsSync(join(dir, 'web'))).toBe(true);
    expect(existsSync(join(dir, 'ios'))).toBe(false);
    expect(await readFile(join(dir, 'lib', 'main.dart'), 'utf8')).toContain('NavigationBar(');
    expect(await readFile(join(dir, 'android', 'app', 'build.gradle.kts'), 'utf8').catch(() => readFile(join(dir, 'android', 'app', 'build.gradle'), 'utf8'))).toContain('com.wincode.test.tab_demo');
    const info = await detectFramework(dir);
    expect(info?.framework).toBe('flutter');
    const test = await runCommand(findFlutter()!, ['test'], { cwd: dir, env: flutterEnv(), timeout: 300_000 });
    expect(test.stdout + test.stderr).toMatch(/All tests passed/);
  }, 600_000);

  it('refuses a folder that is already there, and leaves it alone', async () => {
    await expect(new Scaffolder().start({ template: 'flutter-empty', name: 'Tab Demo', organization: 'com.wincode.test', parent, platforms: ['android'] }, () => {})).rejects.toThrow(/already exists/);
    expect(existsSync(join(parent, 'tab_demo', 'lib', 'main.dart'))).toBe(true);
  });

  it('stops when cancelled, and removes the folder it began', async () => {
    const s = new Scaffolder();
    const lines: string[] = [];
    const run = s.start({ template: 'flutter-counter', name: 'Stopped', organization: 'com.wincode.test', parent, platforms: ['ios'] }, (l) => { lines.push(l); });
    await new Promise((r) => setTimeout(r, 1500));
    s.cancel();
    await expect(run).rejects.toThrow('Cancelled');
    expect(existsSync(join(parent, 'stopped'))).toBe(false);
  }, 120_000);
});

describe.skipIf(!process.env.WINCODE_NETWORK || !findNode())('Expo projects', () => {
  it('creates a JavaScript app with web support and the chosen identifiers', async () => {
    const dir = await new Scaffolder().start({ template: 'expo-blank', name: 'Expo Demo', organization: 'com.wincode.test', parent, platforms: ['ios', 'android'], language: 'javascript' }, () => {});
    expect(existsSync(join(dir, 'App.js'))).toBe(true);
    const app = JSON.parse(await readFile(join(dir, 'app.json'), 'utf8')).expo;
    expect(app.ios.bundleIdentifier).toBe('com.wincode.test.expodemo');
    expect(app.android.package).toBe('com.wincode.test.expodemo');
    expect(app.platforms).toEqual(['ios', 'android', 'web']);
    const info = await detectFramework(dir);
    expect(info?.framework).toBe('expo');
    expect(info?.warnings).toEqual([]);
  }, 900_000);

  it('creates a bare React Native app in JavaScript, for Android only', async () => {
    const dir = await new Scaffolder().start({ template: 'react-native', name: 'Bare Demo', organization: 'com.wincode.test', parent, platforms: ['android'], language: 'javascript' }, () => {});
    expect(dir).toBe(join(parent, 'BareDemo'));
    expect(existsSync(join(dir, 'App.js'))).toBe(true);
    expect(existsSync(join(dir, 'App.tsx'))).toBe(false);
    expect(existsSync(join(dir, 'ios'))).toBe(false);
    const pkg = JSON.parse(await readFile(join(dir, 'package.json'), 'utf8'));
    // React DOM has to match React exactly.
    expect(pkg.dependencies['react-dom'].replace(/^[\^~]/, '')).toBe(pkg.dependencies.react.replace(/^[\^~]/, ''));
    const info = await detectFramework(dir);
    expect(info?.framework).toBe('react-native');
    expect(info?.applicationId).toBe('com.wincode.test.baredemo');
    expect(info?.warnings).toEqual([]);
  }, 900_000);
});
