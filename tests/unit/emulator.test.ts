import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { avdFrom, avdHome, findSdk, parseIni, readAvds, runningEmulators, sdkCandidates, systemImages } from '../../src/main/services/simulator/androidSdk';
import { setupSteps } from '../../src/renderer/src/simulator/emulatorSteps';
import type { AndroidSdkStatus } from '@shared/emulator';
import { LINKABLE, network, NETWORKS } from '@shared/viewport';

const dirs: string[] = [];
const temp = () => { const d = mkdtempSync(join(tmpdir(), 'wincode-emulator-')); dirs.push(d); return d; };
afterEach(() => { for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true }); });

// As Android Studio writes them.
const INI = 'avd.ini.encoding=UTF-8\r\npath=PATH\r\npath.rel=avd\\Medium_Phone.avd\r\ntarget=android-37.0\r\n';
const CONFIG = [
  'AvdId=Medium_Phone_API_37.0', 'PlayStore.enabled=true', 'abi.type=x86_64', 'avd.ini.displayname=Medium Phone API 37.0', 'hw.lcd.density=420',
  'hw.lcd.height=2400', 'hw.lcd.width=1080', 'hw.ramSize=2048', 'image.sysdir.1=system-images\\android-37.0\\google_apis_playstore\\x86_64\\', 'tag.id=google_apis_playstore',
].join('\r\n');

describe('Android SDK', () => {
  it('reads the emulator’s .ini files', () => {
    expect(parseIni('a=1\n# note\n  b.c = two words \nempty=\n')).toEqual({ a: '1', 'b.c': 'two words', empty: '' });
  });

  it('describes a virtual device as Android Studio does', () => {
    const avd = avdFrom('Medium_Phone_API_37.0', parseIni(INI), parseIni(CONFIG));
    expect(avd).toEqual({ name: 'Medium_Phone_API_37.0', displayName: 'Medium Phone API 37.0', api: '37.0', width: 1080, height: 2400, density: 420, tag: 'Google Play', abi: 'x86_64', ram: 2048 });
    // Without a display name, from the name.
    expect(avdFrom('Pixel_9_API_35', { target: 'android-35' }, { 'hw.ramSize': '2G' })).toMatchObject({ displayName: 'Pixel 9 API 35', api: '35', ram: 2048, tag: 'Android' });
  });

  it('lists the virtual devices in a folder, leaving out ones whose files are gone', () => {
    const home = temp();
    const avd = join(home, 'Medium_Phone.avd');
    mkdirSync(avd);
    writeFileSync(join(avd, 'config.ini'), CONFIG);
    writeFileSync(join(home, 'Medium_Phone_API_37.0.ini'), INI.replace('PATH', avd));
    writeFileSync(join(home, 'Gone.ini'), INI.replace('PATH', join(home, 'Gone.avd')).replace('path.rel=avd\\Medium_Phone.avd', 'path.rel=avd\\Gone.avd'));
    expect(readAvds(home).map((a) => a.displayName)).toEqual(['Medium Phone API 37.0']);
    expect(readAvds(join(home, 'missing'))).toEqual([]);
  });

  it('finds the SDK where Android tools look, preferring one with the emulator', () => {
    const local = temp();
    const studio = join(local, 'Android', 'Sdk');
    mkdirSync(join(studio, 'emulator'), { recursive: true });
    writeFileSync(join(studio, 'emulator', 'emulator.exe'), '');
    const other = temp();
    mkdirSync(join(other, 'platforms'));
    expect(sdkCandidates({ ANDROID_HOME: other, LOCALAPPDATA: local })[0]).toBe(other);
    // ANDROID_HOME without an emulator loses to Android Studio's SDK, which has one.
    expect(findSdk({ ANDROID_HOME: other, LOCALAPPDATA: local })).toBe(studio);
    expect(findSdk({ LOCALAPPDATA: temp() })).toBeNull();
    // A folder with adb only, as winget installs it, is not an SDK.
    const winget = temp();
    mkdirSync(join(winget, 'platform-tools'));
    expect(findSdk({ ANDROID_HOME: winget, LOCALAPPDATA: temp() })).toBeNull();
    // adb from an SDK on the PATH points at its SDK.
    expect(sdkCandidates({ LOCALAPPDATA: local }, 'D:\\Android\\platform-tools\\adb.exe')).toContain('D:\\Android');
  });

  it('follows the variables that move the virtual devices', () => {
    expect(avdHome({ ANDROID_AVD_HOME: 'D:\\avds' })).toBe('D:\\avds');
    expect(avdHome({ ANDROID_USER_HOME: 'D:\\android' })).toBe(join('D:\\android', 'avd'));
    expect(avdHome({ USERPROFILE: 'C:\\Users\\me' })).toBe(join('C:\\Users\\me', '.android', 'avd'));
  });

  it('lists installed system images, newest first', () => {
    const sdk = temp();
    for (const [api, tag] of [['android-34', 'google_apis'], ['android-36', 'google_apis_playstore']]) {
      mkdirSync(join(sdk, 'system-images', api, tag, 'x86_64'), { recursive: true });
      writeFileSync(join(sdk, 'system-images', api, tag, 'x86_64', 'system.img'), '');
    }
    expect(systemImages(sdk)).toEqual(['system-images;android-36;google_apis_playstore;x86_64', 'system-images;android-34;google_apis;x86_64']);
  });

  it('reads running emulators from their discovery files, skipping ones that ended', () => {
    const local = temp();
    const dir = join(local, 'Temp', 'avd', 'running');
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, `pid_${process.pid}.ini`), 'port.serial=5580\nport.adb=5581\navd.id=Medium_Phone_API_37.0\navd.name=Medium Phone API 37.0\ngrpc.port=8554\ngrpc.token=secret\n');
    writeFileSync(join(dir, 'pid_999999.ini'), 'port.serial=5554\navd.name=Old\ngrpc.port=8555\n');
    expect(runningEmulators({ LOCALAPPDATA: local, TEMP: join(local, 'Temp') })).toEqual([{ pid: process.pid, serial: 'emulator-5580', avd: 'Medium_Phone_API_37.0', grpcPort: 8554, token: 'secret' }]);
  });

  it('explains what to set up first, with commands for what it found', () => {
    const base: AndroidSdkStatus = { sdk: 'C:\\Sdk', emulator: 'C:\\Sdk\\emulator\\emulator.exe', adb: 'adb.exe', avdHome: 'C:\\Users\\me\\.android\\avd', images: [], acceleration: null, problem: null };
    expect(setupSteps({ ...base, sdk: null, emulator: null, problem: 'no-sdk' }).title).toBe('Install the Android SDK');
    expect(setupSteps({ ...base, emulator: null, problem: 'no-emulator' }).intro).toContain('C:\\Sdk');
    const avd = setupSteps({ ...base, problem: 'no-avd', images: ['system-images;android-36;google_apis;x86_64'] });
    expect(avd.title).toBe('Create a virtual device');
    expect(JSON.stringify(avd.steps)).toContain('create avd -n Pixel_9 -k \\"system-images;android-36;google_apis;x86_64\\"');
    expect(setupSteps({ ...base, problem: 'no-acceleration', acceleration: { ok: false, detail: 'WHPX is not enabled' } }).intro).toContain('WHPX is not enabled');
  });
});

describe('phone settings', () => {
  it('offers network conditions from Wi-Fi to offline', () => {
    expect(NETWORKS.map((n) => n.id)).toEqual(['wifi', 'lte', '3g', 'edge', 'offline']);
    expect(network(undefined).id).toBe('wifi');
    expect(network('offline').offline).toBe(true);
    // Slower conditions are slower.
    expect(network('edge').download).toBeLessThan(network('3g').download);
  });

  it('can share orientation, appearance, text size, language and network between phones', () => {
    expect([...LINKABLE]).toEqual(['orientation', 'colorScheme', 'textScale', 'locale', 'network']);
  });
});
