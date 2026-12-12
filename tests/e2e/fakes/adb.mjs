// Stands in for adb in tests: phones, Wireless debugging pairing, installs and the app's log, kept in state.json in
// FAKE_STATE. Each call is appended to calls.log.
import { appendFileSync, existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const dir = process.env.FAKE_STATE;
const file = join(dir, 'adb.json');
/** WinCode asks adb several things at once, so the state is written whole and read again if it was caught mid-write. */
function load() {
  for (let i = 0; ; i++) {
    try { return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : { devices: [], mdns: [], installFail: null, apps: {} }; } catch (e) { if (i > 20) throw e; Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 25); }
  }
}
const state = load();
state.apps ??= {};
const save = () => {
  const temp = `${file}.${process.pid}`;
  writeFileSync(temp, JSON.stringify(state, null, 2));
  for (let i = 0; ; i++) { try { renameSync(temp, file); return; } catch (e) { if (i > 20) throw e; Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 25); } }
};
let args = process.argv.slice(2);
appendFileSync(join(dir, 'adb-calls.log'), `${JSON.stringify(args)}\n`);
let serial = null;
if (args[0] === '-s') { serial = args[1]; args = args.slice(2); }
const device = state.devices.find((d) => d.serial === serial);
const out = (s) => process.stdout.write(s);

switch (args[0]) {
  case 'devices':
    out('List of devices attached\n');
    for (const d of state.devices) out(`${d.serial}\tdevice${args[1] === '-l' ? ` product:${d.product} model:${d.model.replace(/ /g, '_')} device:${d.product} transport_id:1` : ''}\n`);
    out('\n');
    break;
  case 'start-server': case 'kill-server': break;
  case 'mdns':
    if (args[1] === 'check') out('mdns daemon version [Openscreen discovery 0.0.0]\n');
    else { out('List of discovered mdns services\n'); for (const s of state.mdns) out(`${s.name}\t_adb-tls-${s.type}._tcp\t${s.address}\n`); }
    break;
  case 'pair': {
    const [, address, code] = args;
    if (!/^\d{6}$/.test(code ?? '') || state.wrongCode === code) { out('Failed: Wrong password or connection was dropped.\n'); process.exit(1); }
    // Once paired, the phone says where to connect.
    const host = address.replace(/:\d+$/, '');
    state.mdns = state.mdns.filter((s) => s.type !== 'pairing');
    state.mdns.push({ name: 'adb-WIFIPHONE01-abc123', type: 'connect', address: `${host}:41235` });
    save();
    out(`Successfully paired to ${address} [guid=adb-WIFIPHONE01-abc123]\n`);
    break;
  }
  case 'connect': {
    const address = args[1];
    if (!state.mdns.some((s) => s.type === 'connect' && s.address === address)) { out(`failed to connect to '${address}': Connection refused\n`); process.exit(1); }
    if (!state.devices.some((d) => d.serial === address)) state.devices.push({ serial: address, model: 'Pixel 7a', product: 'lynx', name: 'Wi-Fi Pixel', release: '14', abi: 'arm64-v8a' });
    save();
    out(`connected to ${address}\n`);
    break;
  }
  case 'reverse':
    if (args[1] === '--remove') delete state.reverse?.[serial];
    else state.reverse = { ...state.reverse, [serial]: `${args[1]} ${args[2]}` };
    save();
    break;
  case 'install': {
    if (!device) { out('adb: device not found\n'); process.exit(1); }
    const apk = args.at(-1);
    out('Performing Streamed Install\n');
    if (state.installFail) { out(`adb: failed to install ${apk}: Failure [${state.installFail}: Existing package com.example.weather signatures do not match newer version; ignoring!]\n`); process.exit(1); }
    state.installs = [...(state.installs ?? []), { serial, apk, flags: args.slice(1, -1) }];
    state.apps[serial] = [...new Set([...(state.apps[serial] ?? []), 'com.example.weather'])];
    save();
    out('Success\n');
    break;
  }
  case 'uninstall':
    state.installFail = null;
    state.apps[serial] = (state.apps[serial] ?? []).filter((a) => a !== args[1]);
    state.uninstalled = [...(state.uninstalled ?? []), args[1]];
    save();
    out('Success\n');
    break;
  case 'shell': {
    const cmd = args.slice(1).join(' ');
    if (cmd.includes('getprop ro.build.version.release')) out(`${device?.release ?? '15'}\n${device?.name ?? 'null'}\n`);
    else if (cmd === 'getprop ro.product.cpu.abi') out(`${device?.abi ?? 'arm64-v8a'}\n`);
    else if (cmd.startsWith('cmd package resolve-activity')) out('priority=0 preferredOrder=0 match=0x108000 specificIndex=-1 isDefault=false\ncom.example.weather/.MainActivity\n');
    else if (cmd.startsWith('am start')) { state.started = [...(state.started ?? []), args.at(-1)]; save(); out(`Starting: Intent { cmp=${args.at(-1)} }\n`); }
    else if (cmd.startsWith('pidof')) out((state.started ?? []).length ? '4242\n' : '');
    else out('\n');
    break;
  }
  case 'logcat': {
    // The app's log, as logcat prints it, until adb is stopped.
    let n = 0;
    const line = () => out(`12-12 10:00:0${n % 10}.000  4242  4271 I ReactNativeJS: Running "weather" ${n++}\n`);
    line();
    setInterval(line, 500);
    break;
  }
  default:
    out(`fake adb: ${args.join(' ')}\n`);
}
