// Stands in for libimobiledevice's programs in tests. The first argument names the program; one iPhone is connected.
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const dir = process.env.FAKE_STATE;
const [tool, ...args] = process.argv.slice(2);
appendFileSync(join(dir, 'imd-calls.log'), `${JSON.stringify([tool, ...args])}\n`);
const UDID = '00008110-001A2B3C4D5E801E';
const out = (s) => process.stdout.write(s);
const file = join(dir, 'imd.json');
const state = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {};

switch (tool) {
  case 'idevice_id': out(`${UDID}\n`); break;
  case 'ideviceinfo':
    if (args.includes('DeveloperModeStatus')) out(`${state.developerMode === false ? 'false' : 'true'}\n`);
    else out('DeviceName: Test iPhone\nProductType: iPhone16,1\nProductVersion: 18.2\nUniqueDeviceID: 00008110-001A2B3C4D5E801E\n');
    break;
  case 'ideviceinstaller':
    if (args[0] === '--help') { out('Usage: ideviceinstaller [OPTIONS] COMMAND\n\nCOMMANDS:\n  list                List installed apps\n  install PATH        Install app from package file specified by PATH.\n'); break; }
    if (args.includes('install')) {
      out(`Copying '${args.at(-1)}' to device... DONE.\nInstalling 'com.example.weather'\nInstall: CreatingStagingDirectory (5%)\nInstall: VerifyingApplication (45%)\nInstall: Complete\n`);
      writeFileSync(file, JSON.stringify({ ...state, installed: [...(state.installed ?? []), args.at(-1)] }));
    }
    break;
  case 'idevicedebug': out('Launching app...\n'); break;
  case 'idevicesyslog':
    out('Dec 12 10:00:00 Test-iPhone SpringBoard[58] <Notice>: Weather launched\n');
    setInterval(() => out('Dec 12 10:00:01 Test-iPhone Weather[901] <Notice>: tick\n'), 1000);
    break;
  default: out(`fake ${tool}\n`);
}
