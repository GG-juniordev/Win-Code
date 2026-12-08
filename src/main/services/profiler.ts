// Records where a running program spends its time, by sampling it with LLDB.
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ProfileNode, ProfileResult } from '@shared/types';
import SCRIPT from './sample.py?raw';
import type { Toolchain } from './toolchain';

/** LLDB keeps children in an object; the rest of WinCode uses a list. */
const tidy = (n: any): ProfileNode => ({ name: n.name, file: n.file ?? undefined, line: n.line ?? undefined, weight: n.weight, children: Object.values(n.children).map(tidy) });

export class Profiler {
  private stopFile = '';
  constructor(private toolchain: Toolchain) {}
  get recording() { return Boolean(this.stopFile); }

  async record(pid: number, name: string, seconds = 60): Promise<ProfileResult> {
    if (this.stopFile) throw new Error('A recording is already running');
    const dir = await mkdtemp(join(tmpdir(), 'wincode-profile-'));
    const at = (f: string) => join(dir, f).replace(/\\/g, '/');
    this.stopFile = at('stop');
    try {
      await writeFile(at('wincode_sample.py'), SCRIPT);
      const child = this.toolchain.spawn('lldb', ['--no-lldbinit', '-b', '-O', `command script import "${at('wincode_sample.py')}"`, '-O', `script wincode_sample.record(lldb.debugger, ${Number(pid)}, ${Number(seconds)}, ${JSON.stringify(at('out.json'))}, ${JSON.stringify(at('stop'))})`], dir);
      child.stdin.end();
      child.stdout.resume();
      let errors = '';
      child.stderr.on('data', (d) => { errors = (errors + d).slice(-2000); });
      await new Promise<void>((resolve) => { const give = setTimeout(() => child.kill(), (seconds + 30) * 1000); child.on('error', () => resolve()); child.on('close', () => { clearTimeout(give); resolve(); }); });
      const text = await readFile(at('out.json'), 'utf8').catch(() => '');
      if (!text) throw new Error(`The profiler stopped early. ${errors.trim().split('\n').at(-1) ?? ''}`.trim());
      const r = JSON.parse(text);
      if (r.error) throw new Error(`The program could not be profiled: ${r.error}`);
      return { name, kind: 'program', unit: 'samples', seconds: r.seconds, samples: r.samples, root: tidy(r.root) };
    } finally {
      this.stopFile = '';
      await rm(dir, { recursive: true, force: true, maxRetries: 5 }).catch(() => {});
    }
  }
  async stop() { if (this.stopFile) await writeFile(this.stopFile, ''); }
}
