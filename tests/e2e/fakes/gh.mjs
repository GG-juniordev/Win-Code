// Stands in for the GitHub CLI in tests: a repository, the WinCode workflow, a run that finishes at once, and its
// artifact, which is the .ipa in FAKE_STATE/build.ipa.
import { appendFileSync, copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const dir = process.env.FAKE_STATE;
const args = process.argv.slice(2);
appendFileSync(join(dir, 'gh-calls.log'), `${JSON.stringify(args)}\n`);
const file = join(dir, 'gh.json');
const state = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : { runs: [], secrets: [] };
const save = () => writeFileSync(file, JSON.stringify(state, null, 2));
const out = (s) => process.stdout.write(s);
const view = (r) => ({ databaseId: r.id, displayTitle: 'WinCode iOS build', status: 'completed', conclusion: 'success', headBranch: 'main', createdAt: r.createdAt, url: `https://github.com/dana/weather/actions/runs/${r.id}` });

const [a, b] = args;
if (a === '--version') out('gh version 2.80.0 (2026-11-01)\n');
else if (a === 'auth') out('github.com\n  ✓ Logged in to github.com\n');
else if (a === 'repo' && b === 'view') out(JSON.stringify({ nameWithOwner: 'dana/weather' }));
else if (a === 'workflow' && b === 'view') out('WinCode iOS build - wincode-ios.yml\n');
else if (a === 'workflow' && b === 'run') {
  state.runs.push({ id: 9000 + state.runs.length + 1, createdAt: new Date().toISOString(), inputs: args.filter((x, i) => args[i - 1] === '-f') });
  save();
  process.stderr.write('✓ Created workflow_dispatch event for wincode-ios.yml at main\n');
} else if (a === 'run' && b === 'list') out(JSON.stringify([...state.runs].reverse().map(view)));
else if (a === 'run' && b === 'view' && args.includes('--json')) out(JSON.stringify(view(state.runs.find((r) => r.id === Number(args[2])))));
else if (a === 'run' && b === 'view') out('build\tArchive\t** ARCHIVE SUCCEEDED **\n');
else if (a === 'run' && b === 'download') {
  const to = args[args.indexOf('--dir') + 1];
  const name = args[args.indexOf('--name') + 1];
  mkdirSync(to, { recursive: true });
  copyFileSync(join(dir, 'build.ipa'), join(to, name === 'ipa' ? 'Weather.ipa' : 'Weather-unsigned.ipa'));
} else if (a === 'run' && b === 'cancel') out('✓ Request to cancel workflow submitted.\n');
else if (a === 'secret' && b === 'set') {
  let body = '';
  process.stdin.on('data', (c) => { body += c; });
  process.stdin.on('end', () => { state.secrets.push({ name: args[2], length: body.length }); save(); });
} else { process.stderr.write(`fake gh: ${args.join(' ')}\n`); process.exit(1); }
