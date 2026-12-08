import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { strToU8, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { Extensions, parseJsonc } from '../../src/main/services/extensions';
import { parseLint } from '../../src/main/services/tools';
import { parseDependencies } from '../../src/main/services/workspace';
import { applyConfig, ignored, matcher, optionsFor } from '../../src/renderer/src/prettierConfig';
import { formatBasic, lintBasic, mask } from '../../src/renderer/src/swiftStyle';

const DEMO = 'examples/PulseGlassDemo/PulseGlassDemo';
const demo = (readdirSync(DEMO, { recursive: true }) as string[]).filter((f) => f.endsWith('.swift')).map((f) => [f, readFileSync(`${DEMO}/${f}`, 'utf8')] as const);

describe('built-in Swift formatter', () => {
  it.each(demo)('leaves well-formatted code alone: %s', (_, src) => expect(formatBasic(src)).toBe(src));
  it.each(demo)('restores flattened code without touching anything else: %s', (_, src) => {
    const { inside } = mask(src);
    const flat = src.split('\n').map((l, i) => (inside.has(i + 1) ? l : l.trim())).join('\n');
    expect(formatBasic(flat).replace(/\s+/g, '')).toBe(src.replace(/\s+/g, ''));
    expect(formatBasic(formatBasic(flat))).toBe(formatBasic(flat));
  });
  it('indents switches, chains and closures', () => {
    expect(formatBasic('func f() {\nswitch x {\ncase .a:\nprint("}")\ndefault: break\n}\nText("a")\n.padding()\nfoo(bar: {\nbaz()\n})\n}   \n\n\n\nlet y = 1')).toBe('func f() {\n    switch x {\n    case .a:\n        print("}")\n    default: break\n    }\n    Text("a")\n        .padding()\n    foo(bar: {\n        baz()\n    })\n}\n\nlet y = 1\n');
  });
});

describe('linting', () => {
  it('finds style problems but not in strings or comments', () => {
    const src = 'let a = b as! Int\nlet s = "as! try! , x"// as!\nfoo(1,2)  \nif list.count == 0{ }\n// TODO: later\nlet c = ok ? x : Y()\n';
    expect(lintBasic(src, 'a.swift').map((i) => [i.line, /\((\w+)\)$/.exec(i.message)![1]])).toEqual([[1, 'force_cast'], [3, 'comma'], [3, 'trailing_whitespace'], [4, 'empty_count'], [4, 'opening_brace'], [5, 'todo']]);
  });
  it('has few complaints about the showcase app', () => expect(demo.flatMap(([f, s]) => lintBasic(s, f)).filter((i) => !i.message.includes('line_length'))).toEqual([]));
  it('reads SwiftLint reports as warnings', () => {
    expect(parseLint('[{"line":3,"character":22,"reason":"Force casts","rule_id":"force_cast","severity":"Error","file":null}]', 'a.swift')).toEqual([{ severity: 'warning', message: 'Force casts (force_cast)', file: 'a.swift', line: 3, column: 22, source: 'lint' }]);
    expect(parseLint('not json', 'a')).toEqual([]);
  });
});

describe('Prettier settings', () => {
  const defaults = { tabWidth: 2, semi: true, singleQuote: false, trailingComma: 'all', printWidth: 80 } as const;
  it('matches globs', () => {
    expect([matcher('*.md')('docs/a.md'), matcher('src/**/*.ts')('src/a/b.ts'), matcher('src/**/*.ts')('src/b.ts'), matcher('*.{yml,yaml}')('a.yaml'), matcher('docs/*.md')('docs/x/a.md')]).toEqual([true, true, true, true, false]);
    expect([ignored('build/a.json', 'build/'), ignored('a/build/b.json', 'build'), ignored('keep.json', '*.json\n!keep.json'), ignored('x.json', '# x.json')]).toEqual([true, true, false, false]);
  });
  it('reads JSON and YAML configs with overrides and drops plugins', () => {
    expect(applyConfig(defaults, 'semi: false\nplugins: [evil]\noverrides:\n  - files: "*.md"\n    options: { tabWidth: 8 }', 'a/b.md')).toEqual({ ...defaults, semi: false, tabWidth: 8 });
    expect(applyConfig(defaults, '{ "singleQuote": true }', 'a.ts')).toEqual({ ...defaults, singleQuote: true });
  });
  it('searches up to the project root', async () => {
    const files: Record<string, string> = { 'C:\\p\\.prettierrc': '{"tabWidth":3}', 'C:\\p\\a\\package.json': '{"name":"x"}', 'C:\\p\\.prettierignore': 'dist' };
    const read = async (p: string) => files[p] ?? null;
    expect(await optionsFor('C:\\p\\a\\b\\c.json', 'C:\\p', defaults, read)).toMatchObject({ tabWidth: 3 });
    expect(await optionsFor('C:\\p\\dist\\c.json', 'C:\\p', defaults, read)).toBeNull();
  });
});

describe('package dependencies', () => {
  it('prefers resolved versions and adds declared packages', () => {
    const resolved = JSON.stringify({ pins: [{ identity: 'swift-algorithms', location: 'https://github.com/apple/swift-algorithms.git', state: { version: '1.2.0' } }] });
    const manifest = '.package(url: "https://github.com/apple/swift-algorithms", from: "1.0.0"), .package(url: "https://github.com/x/Kit.git", .upToNextMajor(from: "2.1.0")), .package(path: "../Shared")';
    expect(parseDependencies(resolved, manifest)).toEqual([{ name: 'Kit', url: 'https://github.com/x/Kit.git', version: '2.1.0' }, { name: 'Shared', version: 'local' }, { name: 'swift-algorithms', url: 'https://github.com/apple/swift-algorithms.git', version: '1.2.0' }]);
    expect(parseDependencies('', '')).toEqual([]);
  });
});

describe('extension packages', () => {
  const pack = (files: Record<string, string>) => Buffer.from(zipSync(Object.fromEntries(Object.entries(files).map(([k, v]) => [k, strToU8(v)]))));
  it('reads JSON with comments without changing strings', () => expect(parseJsonc('{ // a\n "u": "http://x,]", /* b */ "l": [1, 2, ], }')).toEqual({ u: 'http://x,]', l: [1, 2] }));
  it('keeps data, follows theme includes, and never stores code or files outside the package', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'wincode-ext-'));
    const e = new Extensions(dir);
    await e.unpack('me.test', pack({
      'extension/package.json': JSON.stringify({ displayName: '%name%', version: '1.0.0', main: './evil.js', contributes: { themes: [{ label: 'Night', uiTheme: 'vs-dark', path: './themes/night.json' }, { label: 'Bad', path: '../../secret.json' }], snippets: [{ language: 'swift', path: './s.json' }] } }),
      'extension/package.nls.json': '{"name":"Test Pack"}', 'extension/evil.js': 'process.exit()', 'secret.json': '{}',
      'extension/themes/night.json': '{"include":"./base.json","colors":{"editor.background":"#111111"}}', 'extension/themes/base.json': '{"tokenColors":[{"scope":"keyword","settings":{"foreground":"#ff0000"}}]}', 'extension/s.json': '{"Hi":{"prefix":"hi","body":"print($1)"}}',
    }));
    expect(readFileSync(join(dir, 'me.test.json'), 'utf8')).not.toContain('process.exit');
    const [x] = await e.installed();
    expect(x).toMatchObject({ name: 'Test Pack', themes: [{ label: 'Night', dark: true, colors: { 'editor.background': '#111111' }, tokenColors: [{ scope: 'keyword' }] }], snippets: [{ language: 'swift' }] });
    expect(x.themes).toHaveLength(1);
    await expect(e.unpack('me.code', pack({ 'extension/package.json': '{"main":"x.js"}' }))).rejects.toThrow('no themes, snippets or grammars');
    await expect(e.unpack('../../x', pack({}))).rejects.toThrow('Invalid extension');
    expect(await e.remove('me.test')).toEqual([]);
    rmSync(dir, { recursive: true });
  });
});
