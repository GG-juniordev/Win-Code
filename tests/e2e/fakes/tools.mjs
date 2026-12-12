// Small stand-ins for tests. `cloudflared`: prints a quick tunnel's address as Cloudflare does, saves the local
// address it forwards to, and stays running. `sideloadly`: saves the file it was asked to open.
import { appendFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const dir = process.env.FAKE_STATE;
const [tool, ...args] = process.argv.slice(2);
if (tool === 'cloudflared') {
  writeFileSync(join(dir, 'tunnel.txt'), args[args.indexOf('--url') + 1]);
  process.stderr.write('2026-12-12T10:00:00Z INF Requesting new quick Tunnel on trycloudflare.com...\n');
  setTimeout(() => process.stderr.write('2026-12-12T10:00:01Z INF |  https://quiet-river-test.trycloudflare.com                                 |\n'), 300);
  setInterval(() => {}, 1000);
} else if (tool === 'sideloadly') {
  appendFileSync(join(dir, 'sideloadly.txt'), `${args.join(' ')}\n`);
}
