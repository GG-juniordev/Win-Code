// Exercises the services against the real Swift toolchain and git.
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Builder, compilerCrash, onlyCrashed, parseIssues, parseTestLine, parseTestList } from '../../src/main/services/build';
import { Git } from '../../src/main/services/git';
import { XcodeProject } from '../../src/main/services/pbxproj';
import { run, Toolchain } from '../../src/main/services/toolchain';
import { createProject, SELF_CHECK, Workspace } from '../../src/main/services/workspace';
import { LIBRARY } from '../../src/renderer/src/libraryItems';
import { callTree, hideSystem, invert } from '../../src/renderer/src/profile';
import { findTests } from '../../src/renderer/src/tests';

const toolchain = new Toolchain(resolve('resources/swiftui'));
const events: [string, any][] = [];
const workspace = new Workspace(toolchain, () => {});
const builder = new Builder(toolchain, workspace, (e, p) => events.push([e, p]));
const output = () => events.filter(([e, p]) => e === 'run:output' && p.stream === 'stdout').map(([, p]) => p.text).join('');
let dir = '';

beforeAll(async () => { dir = await mkdtemp(join(tmpdir(), 'wincode-test-')); });
afterAll(async () => { builder.dispose(); workspace.close(); await rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }).catch(() => {}); });

describe('SwiftUI stubs', () => {
  it('type-check the Liquid Glass fixture and every Library item', async () => {
    const file = join(dir, 'Library.swift');
    const items = LIBRARY.map((i, n) => `struct Item${n}: View {\n    var body: some View {\n${i.code.startsWith('.') ? `Text("x")\n${i.code}` : i.code}\n    }\n}`);
    await writeFile(file, `import SwiftUI\n${items.join('\n')}\n`);
    const r = await toolchain.run('swiftc', ['-typecheck', '-parse-as-library', '-swift-version', '5', ...toolchain.stubFlags(), file, resolve('tests/fixtures/Glass.swift'), resolve('tests/fixtures/Controls.swift'), resolve('tests/fixtures/Shop.swift')]);
    expect(r.stderr).not.toContain('error:');
    expect(r.code).toBe(0);
  });
  it.each(['examples/PulseGlassDemo', 'tests/fixtures/Atlas', 'tests/fixtures/Lumen'])('type-check %s without warnings', async (root) => {
    const files = (await readdir(root, { recursive: true })).filter((f) => f.endsWith('.swift')).map((f) => resolve(root, f));
    const r = await toolchain.run('swiftc', ['-typecheck', '-parse-as-library', '-swift-version', '5', ...SELF_CHECK, ...toolchain.stubFlags(), ...files], dir);
    expect(r.stderr.match(/.*(error|warning): .*/g) ?? []).toEqual([]);
    expect(r.code).toBe(0);
  });
});

describe('compiler crashes', () => {
  it('are shown where they happened, as a warning', () => {
    const log = String.raw`Assertion failed: LocalDiscriminator == InvalidDiscriminator && "LocalDiscriminator is set multiple times", file C:\swift\lib\AST\Decl.cpp, line 4122
Stack dump:
3.	While walking into 'PhotosView' (at C:\App\Views\PhotosView.swift:3:1)
9.	While verifying closure expression at [C:\App\Views\PhotosView.swift:12:38 - line:34:21] RangeText="{ $photo in"
error: compile command failed due to exception 29 (use -v to see invocation)`;
    expect(compilerCrash(log)).toMatchObject({ file: String.raw`C:\App\Views\PhotosView.swift`, line: 12, column: 38 });
    expect(parseIssues(log).map((i) => [i.severity, i.line])).toEqual([['warning', 12]]);
    expect(onlyCrashed(log)).toBe(true);
  });
});

describe('command line tool', () => {
  it('builds, runs and streams output while the program is alive', async () => {
    const root = await createProject('cli', 'Tool', dir, 'com.example');
    await writeFile(join(root, 'Sources/Tool/main.swift'), 'import Foundation\nprint("ready")\nThread.sleep(forTimeInterval: 1.5)\nlet total = [1, 2, 3].reduce(0, +)\nprint("total", total)\n');
    await workspace.open(root, true);
    expect(workspace.project!.targets).toMatchObject([{ name: 'Tool', type: 'executable' }]);
    const r = await builder.run(false, []);
    expect(r.log.slice(-600)).toContain('Build complete');
    expect(r.status).toBe('succeeded');
    await expect.poll(output, { timeout: 8000 }).toContain('ready');
    expect(events.some(([e]) => e === 'run:exited')).toBe(false);
    await expect.poll(() => events.some(([e]) => e === 'run:exited'), { timeout: 8000 }).toBe(true);
    expect(output()).toContain('total 6');
  });

  it('stops at a breakpoint and reads Swift variables', async () => {
    events.length = 0;
    await builder.setBreakpoints([{ file: join(workspace.root, 'Sources/Tool/main.swift'), line: 5, enabled: true }]);
    await builder.run(true, []);
    const stopped = () => events.find(([e, p]) => e === 'debug:event' && p.event === 'stopped')?.[1].body;
    await expect.poll(stopped, { timeout: 30_000 }).toMatchObject({ reason: 'breakpoint' });
    // Prints must reach the console before the program exits.
    await expect.poll(output, { timeout: 5000 }).toContain('ready');
    const { stackFrames } = (await builder.debugRequest('stackTrace', { threadId: stopped().threadId })) as any;
    const value = (await builder.debugRequest('evaluate', { expression: 'total * 7', frameId: stackFrames[0].id, context: 'watch' })) as any;
    expect(value.result).toBe('42');
    await builder.debugRequest('continue', { threadId: stopped().threadId });
    await expect.poll(() => events.some(([e]) => e === 'run:exited'), { timeout: 10_000 }).toBe(true);
  });

  it('profiles a busy program and reports its gauges', async () => {
    events.length = 0;
    await writeFile(join(workspace.root, 'Sources/Tool/main.swift'), 'import Foundation\n\nstruct Cruncher {\n    @inline(never) func primes(below n: Int) -> Int {\n        var count = 0\n        for i in 2..<n where isPrime(i) { count += 1 }\n        return count\n    }\n\n    @inline(never) func isPrime(_ n: Int) -> Bool {\n        var d = 2\n        while d * d <= n {\n            if n % d == 0 { return false }\n            d += 1\n        }\n        return true\n    }\n}\n\nlet end = Date().addingTimeInterval(6)\nvar total = 0\nwhile Date() < end { total += Cruncher().primes(below: 60_000 + total % 7) }\nprint("done", total > 0)\n');
    const r = await builder.run(false, [], true);
    expect(r.status).toBe('succeeded');
    const result = () => events.find(([e]) => e === 'profile:result')?.[1];
    await expect.poll(result, { timeout: 30_000 }).toBeDefined();
    expect(result().error).toBeUndefined();
    expect(result().samples).toBeGreaterThan(100);
    const mine = callTree(hideSystem(result().root, (n) => Boolean(n.file?.endsWith('main.swift'))));
    const path = [];
    for (let n = mine[0]; n; n = n.children[0]) path.push(n.name);
    expect(path).toEqual(['main', 'Cruncher.primes(below:)', 'Cruncher.isPrime(_:)']);
    expect(callTree(invert(hideSystem(result().root, (n) => Boolean(n.file?.endsWith('main.swift')))))[0]).toMatchObject({ name: 'Cruncher.isPrime(_:)', line: 10, children: [{ name: 'Cruncher.primes(below:)' }] });
    // Being profiled must not stop the program from finishing.
    await expect.poll(output, { timeout: 10_000 }).toContain('done true');
    const stats = events.filter(([e]) => e === 'run:stats').map(([, s]) => s);
    expect(stats.length).toBeGreaterThan(2);
    expect(Math.max(...stats.map((s) => s.cpu))).toBeGreaterThan(30);
    expect(stats.at(-1)).toMatchObject({ connections: [], read: expect.any(Number), threads: expect.any(Number) });
  });

  it('reports compiler errors with locations', async () => {
    await writeFile(join(workspace.root, 'Sources/Tool/main.swift'), 'let x: Int = "no"\n');
    const r = await builder.build();
    expect(r.status).toBe('failed');
    expect(r.issues.find((i) => i.severity === 'error')).toMatchObject({ line: 1, message: expect.stringContaining('cannot convert') });
  });
});

describe('library tests', () => {
  it('runs Swift Testing and XCTest with exact failures and coverage', async () => {
    const root = await createProject('package', 'Lib', dir, 'com.example');
    const file = join(root, 'Tests/LibTests/Failing.swift');
    const source = join(root, 'Sources/Lib/Grade.swift');
    await writeFile(source, 'func grade(_ n: Int) -> String {\n  if n > 50 {\n    return "A"\n  }\n  return "B"\n}\n');
    await writeFile(file, 'import Testing\nimport XCTest\n@testable import Lib\n@Suite struct Maths {\n  @Test("Shown name") func wrong() {\n    let total = 4\n    #expect(total == 5, "because")\n  }\n  @Test(.disabled()) func later() {}\n}\nfinal class Old: XCTestCase {\n  func testGrade() {\n    XCTAssertEqual(grade(90), "B")\n  }\n  func testGradeTwice() {}\n}\n');
    await workspace.open(root, true);
    const tests = await builder.listTests(true);
    expect(tests.map((t) => t.name).sort()).toEqual(['greeting()', 'later()', 'testGrade', 'testGradeTwice', 'wrong()']);
    // The diamonds find the same names from the source alone.
    expect(findTests(await readFile(file, 'utf8')).filter((t) => !t.suite).map((t) => `LibTests.${t.name}`).sort()).toEqual(tests.map((t) => t.id).filter((id) => !id.includes('greeting')).sort());
    events.length = 0;
    const r = await builder.test(undefined, true);
    expect(r.status).toBe('failed');
    const done = () => Object.fromEntries(events.filter(([e]) => e === 'test:update').map(([, t]) => [t.name, t.status]));
    expect(done()).toEqual({ 'greeting()': 'passed', 'wrong()': 'failed', 'later()': 'skipped', testGrade: 'failed', testGradeTwice: 'passed' });
    expect(r.issues.filter((i) => i.source === 'test').map((i) => [i.line, i.message]).sort()).toEqual([
      [13, 'XCTAssertEqual failed: ("A") is not equal to ("B") - '], [7, 'Expectation failed: total == 5 (because, total → 4)'],
    ]);
    expect(r.issues.filter((i) => i.source === 'test').every((i) => i.file?.endsWith('Failing.swift'))).toBe(true);
    const coverage = events.find(([e]) => e === 'test:coverage')![1];
    expect(coverage.find((f: any) => f.path.endsWith('Grade.swift'))?.lines).toMatchObject({ 3: 1, 5: 0 });
    expect(coverage.some((f: any) => /Tests/.test(f.path.slice(root.length)))).toBe(false);
    events.length = 0;
    await builder.test('LibTests.Old/testGrade', false);
    expect(done()).toEqual({ testGrade: 'failed' });
  });
});

describe('iOS app project', () => {
  it('creates, type-checks and edits an Xcode project', async () => {
    const path = await createProject('ios-app', 'Demo', dir, 'com.example');
    await workspace.open(path, true);
    expect(workspace.project).toMatchObject({ name: 'Demo', kind: 'xcodeproj', usesSwiftUI: true, targets: [{ name: 'Demo', type: 'app' }] });
    const r = await builder.build();
    expect(r.issues).toEqual([]);
    expect(r.status).toBe('succeeded');
    const file = join(path, 'project.pbxproj');
    const before = await readFile(file, 'utf8');
    const p = new XcodeProject(before, workspace.root);
    expect(p.settings().Debug.PRODUCT_BUNDLE_IDENTIFIER).toBe('com.example.Demo');
    const after = p.withSetting('Debug', 'MARKETING_VERSION', '2.5 beta');
    expect(new XcodeProject(after, workspace.root).settings().Debug.MARKETING_VERSION).toBe('2.5 beta');
    expect(new XcodeProject(after, workspace.root).settings().Release.MARKETING_VERSION).toBe('1.0');
    expect(after.split('\n').filter((l, i) => l !== before.split('\n')[i])).toHaveLength(1);
  });
  it('keeps file access inside the project', () => {
    expect(() => workspace.inside('..\\other')).toThrow(/outside/);
    expect(() => workspace.inside('C:\\Windows\\win.ini')).toThrow(/outside/);
  });
});

describe('git', () => {
  it('stages, commits, branches and blames', async () => {
    const root = await mkdtemp(join(dir, 'repo-'));
    const git = new Git(() => root);
    await git.init();
    await run('git', ['config', 'user.email', 'test@example.com'], { cwd: root });
    await run('git', ['config', 'user.name', 'Test'], { cwd: root });
    await writeFile(join(root, 'a b.txt'), 'one\n');
    expect((await git.status()).files).toEqual([{ path: 'a b.txt', index: '.', worktree: '?' }]);
    await git.stage(['a b.txt']);
    await git.unstage(['a b.txt']);
    await git.stage(['a b.txt']);
    await git.commit('First "commit"');
    await writeFile(join(root, 'a b.txt'), 'one\ntwo\n');
    expect((await git.status()).files[0]).toMatchObject({ worktree: 'M' });
    expect(await git.show(join(root, 'a b.txt'), 'HEAD')).toBe('one\n');
    await git.checkout('feature', true);
    expect((await git.branches()).local.sort()).toEqual(['feature', 'main']);
    expect((await git.log())[0].subject).toBe('First "commit"');
    expect((await git.blame(join(root, 'a b.txt')))[0]).toMatchObject({ line: 1, author: 'Test' });
  });
});

describe('reviewing changes', () => {
  it.each(['false', 'true'])('stages, unstages and reverts single hunks with core.autocrlf %s', async (crlf) => {
    const root = await mkdtemp(join(dir, 'hunks-'));
    const git = new Git(() => root);
    const file = join(root, 'a b.swift');
    const eol = crlf === 'true' ? '\r\n' : '\n';
    const text = (patch: Record<number, string> = {}) => Array.from({ length: 30 }, (_, i) => patch[i] ?? `línea ${i}`).join(eol);
    await git.init();
    for (const [k, v] of [['user.email', 'test@example.com'], ['user.name', 'Test'], ['core.autocrlf', crlf], ['diff.noprefix', 'true']]) await run('git', ['config', k, v], { cwd: root });
    await writeFile(file, text());
    await git.stage(['a b.swift']);
    await git.commit('First');
    await writeFile(file, text({ 3: 'changed', 15: `same${eol}added`, 29: 'end' }));
    const hunks = await git.hunks(file, false);
    expect(hunks.map((h) => [h.line, h.added, h.removed])).toEqual([[4, 1, 1], [16, 2, 1], [31, 1, 1]]);
    await git.applyHunk(file, hunks[1].patch, 'stage');
    expect((await git.hunks(file, true)).map((h) => h.added)).toEqual([2]);
    expect((await git.show(file, '')).split('\n')[15].trim()).toBe('same');
    await git.applyHunk(file, (await git.hunks(file, false))[0].patch, 'revert');
    expect(await readFile(file, 'utf8')).toBe(text({ 15: `same${eol}added`, 29: 'end' }));
    await git.applyHunk(file, (await git.hunks(file, true))[0].patch, 'unstage');
    expect(await git.hunks(file, true)).toEqual([]);
    expect(await git.hunks(file, false)).toHaveLength(2);
    await expect(git.applyHunk(file, '@@ -1 +1 @@\n-a\n+b\n', 'revert')).rejects.toThrow('has changed');
  });
});

describe('parsers', () => {
  it('parses diagnostics and test output', () => {
    expect(parseIssues('C:\\a b\\x.swift:3:5: error: bad\n  |  `- error: bad\nC:\\a b\\x.swift:3:5: error: bad\n')).toHaveLength(1);
    expect(parseTestList('LibTests.MathTests/testAdd\nLibTests.free()\nBuild complete!')).toMatchObject([{ suite: 'MathTests', name: 'testAdd' }, { suite: 'LibTests', name: 'free()' }]);
    expect(parseTestLine("Test Case 'MathTests.testAdd' passed (0.002 seconds)")).toMatchObject({ suite: 'MathTests', name: 'testAdd', status: 'passed' });
  });
});
