// Builds the installer and publishes it on GitHub with the files installed copies need to update themselves.
// Usage: set the version in package.json, commit, then: pnpm release notes.md
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';

const run = (cmd, args, quiet) => execFileSync(cmd, args, { encoding: 'utf8', stdio: quiet ? 'pipe' : 'inherit', shell: cmd === 'pnpm' });
const stop = (why) => { console.error(why); process.exit(1); };

const notes = process.argv[2];
if (!notes || !existsSync(notes)) stop('Give the release notes as a Markdown file: pnpm release notes.md');
const { version } = JSON.parse(readFileSync('package.json', 'utf8'));
const tag = `v${version}`;
if (run('git', ['status', '--porcelain'], true).trim()) stop('Commit your changes first');
if (run('git', ['ls-remote', '--tags', 'origin', tag], true).trim()) stop(`${tag} already exists. Raise the version in package.json.`);

run('pnpm', ['dist']);
const files = [`release/WinCode-Setup-${version}.exe`, `release/WinCode-Setup-${version}.exe.blockmap`, 'release/latest.yml'];
for (const f of files) if (!existsSync(f)) stop(`${f} was not built`);
if (!readFileSync('release/latest.yml', 'utf8').startsWith(`version: ${version}`)) stop('latest.yml belongs to another version');

run('git', ['push', 'origin', 'HEAD']);
run('git', ['tag', '-f', tag]);
run('git', ['push', 'origin', tag]);
// Uploading to a draft first means nobody is offered an update whose files are still on their way.
run('gh', ['release', 'create', tag, ...files, '--verify-tag', '--draft', '--title', `WinCode ${tag}`, '--notes-file', notes]);
run('gh', ['release', 'edit', tag, '--draft=false', '--latest']);
