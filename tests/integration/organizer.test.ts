// Archives, crash capture and iPhone crash symbolication with the real toolchain.
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { strToU8, zipSync } from 'fflate';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Builder } from '../../src/main/services/build';
import { locate, Organizer, parseIps, readMachO } from '../../src/main/services/organizer';
import { Toolchain } from '../../src/main/services/toolchain';
import { createProject, Workspace } from '../../src/main/services/workspace';

const toolchain = new Toolchain(resolve('resources/swiftui'));
const events: [string, any][] = [];
const workspace = new Workspace(toolchain, () => {});
const builder = new Builder(toolchain, workspace, (e, p) => events.push([e, p]));
let dir = '';
let organizer: Organizer;
beforeAll(async () => { dir = await mkdtemp(join(tmpdir(), 'wincode-org-')); builder.organizer = organizer = new Organizer(join(dir, 'data'), toolchain, () => workspace.project); });
afterAll(async () => { builder.dispose(); workspace.close(); await rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }).catch(() => {}); });

describe('organizer', () => {
  it('captures crashes with and without the debugger', async () => {
    const root = await createProject('cli', 'Crashy', dir, 'com.example');
    const main = join(root, 'Sources/Crashy/main.swift');
    await writeFile(main, 'func pick(_ list: [Int], _ i: Int) -> Int {\n  list[i]\n}\nprint(pick([1, 2], CommandLine.arguments.count + 5))\n');
    await workspace.open(root, true);
    for (const debug of [false, true]) {
      events.length = 0;
      expect((await builder.run(debug, [])).status).toBe('succeeded');
      const crash = () => events.find(([e]) => e === 'crash:saved')?.[1];
      await expect.poll(crash, { timeout: 30_000 }).toBeDefined();
      const frames = crash().threads.find((t: any) => t.crashed).frames;
      expect(frames.find((f: any) => f.name.startsWith('pick'))).toMatchObject({ line: 2, file: expect.stringContaining('main.swift') });
      if (!debug) { const out = events.filter(([e]) => e === 'run:output').map(([, p]) => p.text).join(''); expect(out).not.toContain('Press space'); await expect.poll(() => events.some(([e]) => e === 'run:exited'), { timeout: 5000 }).toBe(true); }
      expect(crash()).toMatchObject({ reason: 'Index out of range', source: debug ? 'debugger' : 'program' });
      expect(frames.filter((f: any) => f.file).every((f: any) => !f.file.includes('`'))).toBe(true);
      builder.stop();
    }
    expect((await organizer.list()).crashes).toHaveLength(2);
    expect((await locate(root, '/Users/runner/work/Crashy/main.swift'))?.toLowerCase()).toBe(main.replace(/\//g, '\\').toLowerCase());
  });

  it('archives a release build and measures it', async () => {
    const r = await builder.archive();
    expect(r.log).toContain('-c release');
    expect(r.status).toBe('succeeded');
    const [a] = (await organizer.list()).archives;
    expect(a).toMatchObject({ name: 'Crashy', kind: 'windows' });
    const size = await organizer.size(a.id);
    expect(size.files[0].name).toBe('Crashy.exe');
    expect(size.kinds.reduce((n, k) => n + k.size, 0)).toBe(size.total);
    expect(size.kinds.map((k) => k.name)).toContain('Program Code');
    await organizer.remove('archive', a.id);
    expect((await organizer.list()).archives).toEqual([]);
    await expect(organizer.remove('archive', '../../x')).rejects.toThrow();
  });

  it('turns an iPhone crash report into code locations', async () => {
    const cloud = join(workspace.root, '.wincode/cloud/42');
    const dsym = join(cloud, 'ipa/dSYMs/Demo.app.dSYM');
    await mkdir(join(cloud, 'ipa/dSYMs'), { recursive: true });
    const source = join(dir, 'Feed.c');
    await writeFile(source, 'int load(int x) {\n  int *p = 0;\n  return *p + x;\n}\nint start(void) { return load(2); }\n');
    const object = join(dir, 'Feed.o');
    expect((await toolchain.run('clang', ['-target', 'arm64-apple-ios17.0', '-g', '-O0', '-c', source, '-o', object], dir)).code).toBe(0);
    // Windows tools cannot link or make dSYMs for Apple platforms. An object file has the same format and debug
    // information, and its 24-byte build version record can be replaced with a UUID record of the same size.
    const binary = await readFile(object);
    let at = 32;
    while (binary.readUInt32LE(at) !== 0x32) at += binary.readUInt32LE(at + 4);
    binary.writeUInt32LE(0x1b, at);
    Buffer.from('00112233445566778899aabbccddeeff', 'hex').copy(binary, at + 8);
    await mkdir(join(dsym, 'Contents/Resources/DWARF'), { recursive: true });
    await writeFile(join(dsym, 'Contents/Resources/DWARF/Demo'), binary);
    const [{ uuid, arch }] = await readMachO(join(dsym, 'Contents/Resources/DWARF/Demo'));
    expect([uuid, arch]).toEqual(['00112233445566778899aabbccddeeff', 'arm64']);
    const address = 16;
    const dashed = uuid.toUpperCase().replace(/(.{8})(.{4})(.{4})(.{4})(.{12})/, '$1-$2-$3-$4-$5');
    const report = (id: string) => `${JSON.stringify({ app_name: 'Demo', app_version: '1.2', bug_type: '309', timestamp: '2026-12-01 10:00:00.00 +0000' })}\n${JSON.stringify({ modelCode: 'iPhone15,2', osVersion: { train: 'iPhone OS 26.1' }, captureTime: '2026-12-01 09:59:58.1234 +0000', faultingThread: 1, exception: { type: 'EXC_BAD_ACCESS', signal: 'SIGSEGV' }, termination: { indicator: 'Segmentation fault: 11' }, usedImages: [{ uuid: id, name: 'Demo', base: 4300000000 }, { uuid: 'aa', name: 'UIKitCore' }], threads: [{ queue: 'com.apple.main-thread', frames: [{ imageIndex: 1, imageOffset: 5, symbol: 'UIApplicationMain' }] }, { frames: [{ imageIndex: 0, imageOffset: address }] }] })}`;
    await writeFile(join(dir, 'a.ips'), report(dashed));
    const crash = await organizer.importIps(join(dir, 'a.ips'));
    expect(crash).toMatchObject({ app: 'Demo', version: '1.2', device: 'iPhone15,2, iPhone OS 26.1', reason: 'Segmentation fault: 11. EXC_BAD_ACCESS (SIGSEGV)', createdAt: Date.parse('2026-12-01T09:59:58Z') });
    expect(crash.note).toBeUndefined();
    expect(crash.threads[1]).toMatchObject({ crashed: true, frames: [{ name: 'load', file: expect.stringContaining('Feed.c'), line: 3 }] });
    expect(crash.threads[0].frames[0].name).toBe('UIApplicationMain');

    await writeFile(join(dir, 'b.ips'), report('00000000-0000-0000-0000-000000000000'));
    const other = await organizer.importIps(join(dir, 'b.ips'));
    expect(other.note).toContain('No debug symbols match');
    expect(other.threads[1].frames[0].name).toBe(`Demo + ${address}`);
    expect(() => parseIps('hello')).toThrow('not an iPhone crash report');

    await writeFile(join(cloud, 'ipa/Demo.ipa'), zipSync({ 'Payload/Demo.app/Demo': new Uint8Array(9000), 'Payload/Demo.app/Assets.car': new Uint8Array(4000), 'Payload/Demo.app/fr.lproj/Localizable.strings': strToU8('hi'), 'Payload/Demo.app/Frameworks/X.framework/X': new Uint8Array(100) }));
    const size = await organizer.size('cloud-42');
    expect(size).toMatchObject({ total: 13102, kinds: [{ name: 'Program Code', size: 9000 }, { name: 'Asset Catalog', size: 4000 }, { name: 'Frameworks', size: 100 }, { name: 'Translations', size: 2 }] });
    expect(size.download).toBe((await readFile(join(cloud, 'ipa/Demo.ipa'))).length);
  });
});
