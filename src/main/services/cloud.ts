// Builds iOS apps remotely. GitHub Actions is the first provider.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, relative } from 'node:path';
import type { CloudRun, CloudStatus, Project } from '@shared/types';
import { WORKFLOW, WORKFLOW_VERSION, workflowFor, workflowVersion } from './deploy/workflows';
import { runCommand } from './process/winSpawn';
import { findOnPath } from './toolchain';

/** The GitHub CLI, or the stand-in WINCODE_GH names for tests. */
export const ghPath = () => process.env.WINCODE_GH || findOnPath('gh.exe') || 'gh';

export interface CloudBuildProvider {
  status(): Promise<CloudStatus>;
  /** Writes provider configuration into the project and returns its path. */
  install(): Promise<string>;
  start(signed: boolean, ipa?: boolean): Promise<void>;
  runs(): Promise<CloudRun[]>;
  log(id: number): Promise<string>;
  /** Downloads a finished build and returns the folder. */
  download(id: number): Promise<string>;
}

export class GitHubActions implements CloudBuildProvider {
  constructor(private project: () => Project) {}

  private async gh(args: string[], input?: string): Promise<string> {
    const r = await runCommand(ghPath(), args, { cwd: this.project().root, env: { ...process.env, GH_PROMPT_DISABLED: '1', NO_COLOR: '1' }, input, timeout: 300_000 });
    if (r.code !== 0) throw new Error((r.stderr || r.stdout).trim() || 'GitHub CLI failed');
    return r.stdout;
  }
  private get file() { return join(this.project().root, '.github', 'workflows', WORKFLOW); }

  async status(): Promise<CloudStatus> {
    const workflowInstalled = (await readFile(this.file, 'utf8').catch(() => '')) !== '';
    const fail = (problem: string): CloudStatus => ({ ready: false, workflowInstalled, problem });
    if (!this.project().projectFile && !this.project().framework) return fail('Cloud builds need an Xcode, Flutter or React Native project');
    if ((await runCommand(ghPath(), ['--version'], { timeout: 20_000 })).code !== 0) return fail('Install the GitHub CLI: winget install GitHub.cli');
    if ((await runCommand(ghPath(), ['auth', 'status'], { timeout: 20_000 })).code !== 0) return fail('Sign in to GitHub with: gh auth login');
    let repo: string;
    try { repo = JSON.parse(await this.gh(['repo', 'view', '--json', 'nameWithOwner'])).nameWithOwner; } catch { return fail('This project has no GitHub repository yet. Create one with: gh repo create'); }
    if (!workflowInstalled) return { ...fail('Add the build workflow to this project'), repo };
    if (await this.outdated()) return { ...fail('Update the build workflow: WinCode has a newer one that also builds for iPhones'), repo };
    const pushed = await this.gh(['workflow', 'view', WORKFLOW]).then(() => true, () => false);
    return pushed ? { ready: true, repo, workflowInstalled } : { ...fail('Commit and push the build workflow to the default branch'), repo };
  }

  /** True when the project's workflow is older than the one WinCode writes. */
  async outdated(): Promise<boolean> {
    const text = await readFile(this.file, 'utf8').catch(() => '');
    return Boolean(text) && workflowVersion(text) < WORKFLOW_VERSION;
  }

  /** The workflow for this project: Flutter's, React Native's or Expo's, or an Xcode project's. */
  async text(): Promise<string> {
    const p = this.project();
    const f = p.framework;
    if (f) return workflowFor({ kind: f.framework, packageManager: f.packageManager });
    // The project's path from the repository's root, which is where the runner checks it out.
    const project = p.projectFile ? relative(p.root, p.projectFile).replace(/\\/g, '/').replace(/\.xcodeproj$/, '') : p.name;
    return workflowFor({ kind: 'swift', project, scheme: p.targets.find((t) => t.type === 'app')?.name ?? p.name });
  }

  async install() {
    await mkdir(dirname(this.file), { recursive: true });
    await writeFile(this.file, await this.text());
    return this.file;
  }

  private async branch() {
    return (await runCommand('git', ['branch', '--show-current'], { cwd: this.project().root })).stdout.trim() || 'main';
  }

  async start(signed: boolean, ipa = false) {
    const text = await readFile(this.file, 'utf8').catch(() => '');
    // Workflows from before version 2 have no ipa input, and GitHub refuses inputs a workflow doesn't declare.
    const inputs = ['-f', `signed=${signed}`, ...(workflowVersion(text) >= 2 ? ['-f', `ipa=${ipa || signed}`] : [])];
    await this.gh(['workflow', 'run', WORKFLOW, '--ref', await this.branch(), ...inputs]);
  }

  /** The run `start` began: the newest one of the workflow created after `since`. */
  async findRun(since: number, timeout = 60_000): Promise<CloudRun> {
    for (const started = Date.now(); Date.now() - started < timeout;) {
      const run = (await this.runs()).find((r) => Date.parse(r.createdAt) >= since - 5000);
      if (run) return run;
      await new Promise((r) => setTimeout(r, 3000));
    }
    throw new Error('GitHub didn’t start the build. Open the repository’s Actions tab to see why.');
  }
  async run(id: number): Promise<CloudRun> {
    const r = JSON.parse(await this.gh(['run', 'view', String(Number(id)), '--json', 'databaseId,displayTitle,status,conclusion,headBranch,createdAt,url']));
    return { id: r.databaseId, title: r.displayTitle, status: r.status === 'completed' || r.status === 'in_progress' ? r.status : 'queued', conclusion: r.conclusion, branch: r.headBranch, createdAt: r.createdAt, url: r.url };
  }
  async cancel(id: number) { await this.gh(['run', 'cancel', String(Number(id))]).catch(() => ''); }

  /** Downloads one artifact of a run into its own folder and returns the folder. */
  async downloadArtifact(id: number, name: string): Promise<string> {
    const dir = join(this.project().root, '.wincode', 'cloud', String(Number(id)));
    await mkdir(dir, { recursive: true });
    await this.gh(['run', 'download', String(Number(id)), '--name', name, '--dir', dir]);
    return dir;
  }

  /** Sets repository secrets, each passed to gh on its standard input rather than its command line. */
  async setSecrets(secrets: Record<string, string>) {
    for (const [name, value] of Object.entries(secrets)) await this.gh(['secret', 'set', name], value);
  }

  /** Commits that are not on GitHub yet, or changed files: the cloud builds what was pushed. */
  async unpushed(): Promise<string | null> {
    const root = this.project().root;
    const dirty = (await runCommand('git', ['status', '--porcelain', '--untracked-files=no'], { cwd: root })).stdout.trim();
    const ahead = (await runCommand('git', ['rev-list', '--count', '@{u}..HEAD'], { cwd: root })).stdout.trim();
    if (Number(ahead) > 0) return `${ahead} commit${ahead === '1' ? '' : 's'} on this PC aren’t pushed yet; the cloud builds what is on GitHub.`;
    if (dirty) return 'Some changes aren’t committed; the cloud builds the last pushed commit.';
    return null;
  }
  async runs(): Promise<CloudRun[]> {
    const list = JSON.parse(await this.gh(['run', 'list', '--workflow', WORKFLOW, '--limit', '20', '--json', 'databaseId,displayTitle,status,conclusion,headBranch,createdAt,url']));
    return list.map((r: any) => ({ id: r.databaseId, title: r.displayTitle, status: r.status === 'completed' || r.status === 'in_progress' ? r.status : 'queued', conclusion: r.conclusion, branch: r.headBranch, createdAt: r.createdAt, url: r.url }));
  }
  async log(id: number) { return this.gh(['run', 'view', String(Number(id)), '--log']); }
  async download(id: number) {
    const dir = join(this.project().root, '.wincode', 'cloud', String(Number(id)));
    await mkdir(dir, { recursive: true });
    await this.gh(['run', 'download', String(Number(id)), '--dir', dir]);
    return dir;
  }

  get workflowFile() { return this.file; }
}

/** The Swift workflow, kept for callers that name the project and scheme. */
export const workflow = (project: string, scheme: string) => workflowFor({ kind: 'swift', project, scheme });
