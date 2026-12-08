// Source control through the git command line.
import { relative } from 'node:path';
import type { BlameLine, GitCommit, GitHunk, GitStatus } from '@shared/types';
import { run } from './toolchain';

export function parseStatus(out: string): GitStatus {
  const s: GitStatus = { isRepo: true, branch: '', ahead: 0, behind: 0, files: [] };
  const parts = out.split('\0');
  for (let i = 0; i < parts.length; i++) {
    const p = parts[i];
    if (p.startsWith('# branch.head ')) s.branch = p.slice(14);
    else if (p.startsWith('# branch.ab ')) { const m = /\+(\d+) -(\d+)/.exec(p)!; s.ahead = Number(m[1]); s.behind = Number(m[2]); }
    else if (p.startsWith('1 ') || p.startsWith('u ')) s.files.push({ index: p[2], worktree: p[3], path: p.split(' ').slice(p[0] === '1' ? 8 : 10).join(' ') });
    else if (p.startsWith('2 ')) { s.files.push({ index: p[2], worktree: p[3], path: p.split(' ').slice(9).join(' ') }); i++; }
    else if (p.startsWith('? ')) s.files.push({ index: '.', worktree: '?', path: p.slice(2) });
  }
  return s;
}

export function parseBlame(out: string): BlameLine[] {
  const lines: BlameLine[] = [];
  const commits = new Map<string, { author: string; date: number; summary: string }>();
  let hash = '';
  let line = 0;
  for (const l of out.split('\n')) {
    const head = /^([0-9a-f]{40}) \d+ (\d+)/.exec(l);
    if (head) { hash = head[1]; line = Number(head[2]); if (!commits.has(hash)) commits.set(hash, { author: '', date: 0, summary: '' }); continue; }
    const c = commits.get(hash);
    if (!c) continue;
    if (l.startsWith('author ')) c.author = l.slice(7);
    else if (l.startsWith('author-time ')) c.date = Number(l.slice(12)) * 1000;
    else if (l.startsWith('summary ')) c.summary = l.slice(8);
    else if (l.startsWith('\t')) lines.push({ line, hash, ...c });
  }
  return lines;
}

/** Splits a one-file diff into its header and hunks. */
export function parseHunks(diff: string): { header: string; hunks: GitHunk[] } {
  const [header, ...rest] = diff.split(/^(?=@@ -)/m);
  return { header, hunks: rest.map((patch) => {
    const lines = patch.split('\n').slice(1);
    const start = Number(/\+(\d+)/.exec(patch)?.[1] ?? 1);
    const first = lines.findIndex((l) => /^[+-]/.test(l));
    return { patch, line: Math.max(1, start + Math.max(0, first)), added: lines.filter((l) => l.startsWith('+')).length, removed: lines.filter((l) => l.startsWith('-')).length };
  }) };
}

export class Git {
  constructor(private root: () => string) {}

  private async git(args: string[], input?: string): Promise<string> {
    const r = await run('git', ['-c', 'core.quotepath=off', ...args], { cwd: this.root(), input, env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GIT_OPTIONAL_LOCKS: '0' } });
    if (r.code !== 0) throw new Error((r.stderr || r.stdout).trim().replace(/^(fatal|error): /, '') || 'Git failed');
    return r.stdout;
  }
  private rel(path: string) { return relative(this.root(), path).replace(/\\/g, '/'); }

  async status(): Promise<GitStatus> {
    const none: GitStatus = { isRepo: false, branch: '', ahead: 0, behind: 0, files: [] };
    try {
      // Only treat the project as a repository when it has its own, not a parent folder's.
      if ((await this.git(['rev-parse', '--show-prefix'])).trim()) return none;
      return parseStatus(await this.git(['status', '--porcelain=v2', '--branch', '-z', '--untracked-files=all']));
    } catch {
      return none;
    }
  }
  async init() { await this.git(['init', '-b', 'main']); }
  async stage(paths: string[]) { await this.git(['add', '-A', '--', ...paths]); }
  async unstage(paths: string[]) {
    const hasHead = await this.git(['rev-parse', '--verify', 'HEAD']).then(() => true, () => false);
    await this.git(hasHead ? ['restore', '--staged', '--', ...paths] : ['rm', '--cached', '-r', '-q', '--', ...paths]);
  }
  async discard(paths: string[]) { await this.git(['restore', '--worktree', '--', ...paths]); }
  private diff(path: string, staged: boolean) { return this.git(['diff', '--no-color', '--no-ext-diff', '--no-textconv', '--src-prefix=a/', '--dst-prefix=b/', ...(staged ? ['--cached'] : []), '--', this.rel(path)]).then(parseHunks); }
  async hunks(path: string, staged: boolean) { return (await this.diff(path, staged)).hunks; }
  async applyHunk(path: string, patch: string, action: 'stage' | 'unstage' | 'revert') {
    const { header, hunks } = await this.diff(path, action === 'unstage');
    // Only a hunk git itself just produced is applied, never text from the window.
    const hunk = hunks.find((h) => h.patch === patch);
    if (!hunk) throw new Error('This file has changed. Review the changes again.');
    // New and deleted files have no second version to patch, so file modes stay out of it.
    await this.git(['apply', '--whitespace=nowarn', ...(action === 'revert' ? ['-R'] : action === 'unstage' ? ['--cached', '-R'] : ['--cached']), '-'], header + hunk.patch);
  }
  async commit(message: string) {
    if (!message.trim()) throw new Error('Enter a commit message');
    await this.git(['commit', '-F', '-'], message);
  }
  async show(path: string, ref: string) {
    if (!/^(HEAD|[0-9a-f]{7,40}\^?|)$/.test(ref)) throw new Error('Invalid revision');
    return this.git(['show', `${ref}:${this.rel(path)}`]).catch(() => '');
  }
  async log(path?: string): Promise<GitCommit[]> {
    const out = await this.git(['log', '-200', '--format=%H%x1f%an%x1f%at%x1f%s%x1f%D%x1e', ...(path ? ['--follow', '--', this.rel(path)] : [])]).catch(() => '');
    return out.split('\x1e').map((l) => l.trim()).filter(Boolean).map((l) => { const [hash, author, date, subject, refs] = l.split('\x1f'); return { hash, author, date: Number(date) * 1000, subject, refs: refs ?? '' }; });
  }
  async commitDiff(hash: string) {
    if (!/^[0-9a-f]{7,40}$/.test(hash)) throw new Error('Invalid revision');
    return this.git(['show', '--stat', '--patch', '--format=%B', hash]);
  }
  async branches() {
    const list = async (args: string[]) => (await this.git(args).catch(() => '')).split('\n').map((l) => l.trim()).filter(Boolean);
    const [current] = await list(['branch', '--show-current']);
    return {
      current: current ?? '', local: await list(['branch', '--format=%(refname:short)']), remote: (await list(['branch', '-r', '--format=%(refname:short)'])).filter((r) => r.includes('/')),
      tags: await list(['tag', '--sort=-creatordate']), stashes: await list(['stash', 'list', '--format=%gs']),
    };
  }
  async checkout(branch: string, create: boolean) {
    if (branch.startsWith('-')) throw new Error('Invalid branch name');
    await this.git(create ? ['switch', '-c', branch] : ['switch', branch]);
  }
  async pull() { return this.git(['pull', '--ff-only']); }
  async push() {
    const upstream = await this.git(['rev-parse', '--abbrev-ref', '@{upstream}']).then(() => true, () => false);
    return this.git(upstream ? ['push'] : ['push', '-u', 'origin', 'HEAD']);
  }
  async blame(path: string) { return parseBlame(await this.git(['blame', '--line-porcelain', '--', this.rel(path)]).catch(() => '')); }
}
