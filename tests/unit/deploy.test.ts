import { generateKeyPairSync, verify } from 'node:crypto';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { zipSync } from 'fflate';
import forge from 'node-forge';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { pairingPayload, steps } from '../../src/shared/deploy';
import { builtApk, gradleBuild, installProblem, jdkVersion, launcherActivity, parseMdnsServices } from '../../src/main/services/deploy/android';
import { AppStoreConnect, ascError, ascToken, checkKey, secretsFor, signingFiles } from '../../src/main/services/deploy/appStoreConnect';
import { easProfile, parseEasBuild } from '../../src/main/services/deploy/eas';
import { iosInstallProblem } from '../../src/main/services/deploy/ios';
import { readIpa, signingProblem } from '../../src/main/services/deploy/ipa';
import { installPage, itmsLink, manifest, tunnelUrl } from '../../src/main/services/deploy/ota';
import { parsePlist, parseXml, profileFromCms, writeXml } from '../../src/main/services/deploy/plist';
import { xcodeBundleId } from '../../src/main/services/deploy/runner';
import { SigningStore } from '../../src/main/services/deploy/signing';
import { WORKFLOW_VERSION, workflowFor, workflowVersion } from '../../src/main/services/deploy/workflows';

const temp = () => mkdtempSync(join(tmpdir(), 'wincode-deploy-'));

// Written by Python's plistlib in Apple's binary format: strings in ASCII and UTF-16, a long string, integers of
// several sizes, a date, data, a real, an array and booleans.
const BPLIST = 'YnBsaXN0MDDdAQIDBAUGBwgJCgsMDQ4PEBESExQVFhcYGRpTQmlnVUJ1aWx0XxATQ0ZCdW5kbGVEaXNwbGF5TmFtZV8QEkNGQnVuZGxlSWRlbnRpZmllclxDRkJ1bmRsZU5hbWVfEBpDRkJ1bmRsZVNob3J0VmVyc2lvblN0cmluZ18QD0NGQnVuZGxlVmVyc2lvblREYXRhXxASTFNSZXF1aXJlc0lQaG9uZU9TWExvbmdOYW1lWE5lZ2F0aXZlVVJhdGlvXlVJRGV2aWNlRmFtaWx5EwAAAQAAAAAAM0HIX3cgAAAAbgBDAGEAZgDpACAmFQAgAFcAZQBhAHQAaABlAHJfEBNjb20uZXhhbXBsZS53ZWF0aGVyV1dlYXRoZXJTMS4yUTdDAAECCV8QLUEgbmFtZSB0aGF0IGlzIGxvbmdlciB0aGFuIGZpZnRlZW4gY2hhcmFjdGVycxP/////////+yM/+AAAAAAAAKIbHBABEAIACAAjACcALQBDAFgAZQCCAJQAmQCuALcAwADGANUA3gDnAQQBGgEiASYBKAEsAS0BXQFmAW8BcgF0AAAAAAAAAgEAAAAAAAAAHQAAAAAAAAAAAAAAAAAAAXY=';

const PHONE = '00008110-001A2B3C4D5E801E';

/** A provisioning profile as Apple sends it: a signed message, with the property list as plain text inside. */
function profile(o: { devices?: string[]; expires?: Date; debug?: boolean; all?: boolean; team?: string; name?: string } = {}) {
  const xml = writeXml({
    Name: o.name ?? 'WinCode com.example.weather',
    TeamIdentifier: [o.team ?? 'ABCDE12345'],
    ExpirationDate: o.expires ?? new Date('2030-01-01T00:00:00Z'),
    Entitlements: { 'get-task-allow': o.debug ?? true, 'application-identifier': 'ABCDE12345.com.example.weather' },
    ...(o.all ? { ProvisionsAllDevices: true } : o.devices === undefined ? { ProvisionedDevices: [PHONE] } : o.devices.length ? { ProvisionedDevices: o.devices } : {}),
  });
  return Buffer.concat([Buffer.from([0x30, 0x82, 0x1f, 0x00, 0x06, 0x09]), randomish(40), Buffer.from(xml), randomish(300)]);
}
const randomish = (n: number) => Buffer.from(Array.from({ length: n }, (_, i) => (i * 37 + 11) & 0xff));

function ipa(o: { signed?: boolean; profile?: Buffer } = {}) {
  const files: Record<string, Uint8Array> = {
    'Payload/Weather.app/Info.plist': Buffer.from(BPLIST, 'base64'),
    'Payload/Weather.app/Weather': new Uint8Array(64),
    'Payload/Weather.app/Frameworks/Lib.framework/Info.plist': Buffer.from(writeXml({ CFBundleIdentifier: 'com.other.lib' })),
  };
  if (o.signed !== false) {
    files['Payload/Weather.app/_CodeSignature/CodeResources'] = Buffer.from(writeXml({ files: {} }));
    files['Payload/Weather.app/embedded.mobileprovision'] = o.profile ?? profile();
  }
  const file = join(temp(), 'Weather.ipa');
  writeFileSync(file, zipSync(files));
  return file;
}

describe('property lists', () => {
  it('reads Apple’s binary format', () => {
    const v = parsePlist(Buffer.from(BPLIST, 'base64')) as Record<string, any>;
    expect(v.CFBundleIdentifier).toBe('com.example.weather');
    expect(v.CFBundleDisplayName).toBe('Café ☕ Weather');
    expect(v.LongName).toBe('A name that is longer than fifteen characters');
    expect(v.UIDeviceFamily).toEqual([1, 2]);
    expect(v.LSRequiresIPhoneOS).toBe(true);
    expect(v.Big).toBe(2 ** 40);
    expect(v.Negative).toBe(-5);
    expect(v.Ratio).toBe(1.5);
    expect((v.Built as Date).toISOString()).toBe('2026-12-01T12:00:00.000Z');
    expect([...(v.Data as Buffer)]).toEqual([0, 1, 2]);
  });

  it('writes XML and reads it back', () => {
    const value = { name: 'A & <B>', n: 3, r: 0.25, yes: true, no: false, list: ['x', 2], empty: {}, none: [], when: new Date('2027-05-01T10:00:00Z'), bytes: Buffer.from('hi') };
    const back = parseXml(writeXml(value)) as Record<string, any>;
    expect(back.name).toBe('A & <B>');
    expect(back).toMatchObject({ n: 3, r: 0.25, yes: true, no: false, list: ['x', 2], empty: {}, none: [] });
    expect((back.when as Date).toISOString()).toBe('2027-05-01T10:00:00.000Z');
    expect(String(back.bytes)).toBe('hi');
  });

  it('finds the property list inside a provisioning profile', () => {
    const p = profileFromCms(profile())!;
    expect(p.TeamIdentifier).toEqual(['ABCDE12345']);
    expect(p.ProvisionedDevices).toEqual([PHONE]);
    expect(profileFromCms(Buffer.from('not a profile'))).toBeNull();
  });

  it('refuses a damaged binary list rather than reading past it', () => {
    const bad = Buffer.from(BPLIST, 'base64');
    bad.writeBigUInt64BE(99_999_999n, bad.length - 24);
    expect(() => parsePlist(bad)).toThrow(/damaged/);
  });
});

describe('IPA files', () => {
  it('reads the app’s identity and profile, not an embedded framework’s', async () => {
    const info = await readIpa(ipa());
    expect(info).toMatchObject({ bundleId: 'com.example.weather', name: 'Café ☕ Weather', version: '1.2', build: '7', signed: true });
    expect(info.profile).toMatchObject({ teamId: 'ABCDE12345', kind: 'development', devices: [PHONE], allDevices: false });
  });

  it('says what keeps an app off a phone', async () => {
    expect(signingProblem(await readIpa(ipa()), PHONE)).toBeNull();
    // UDIDs are compared without dashes or case.
    expect(signingProblem(await readIpa(ipa()), PHONE.toLowerCase().replace('-', ''))).toBeNull();
    expect(signingProblem(await readIpa(ipa({ signed: false })), PHONE)).toMatch(/isn’t signed.*Sideloadly or AltServer/);
    expect(signingProblem(await readIpa(ipa({ profile: profile({ devices: ['00008030-000000000000002E'] }) })), PHONE)).toMatch(/isn’t in the app’s provisioning profile/);
    expect(signingProblem(await readIpa(ipa({ profile: profile({ expires: new Date('2020-01-01') }) })), PHONE)).toMatch(/expired/);
    expect(signingProblem(await readIpa(ipa({ profile: profile({ devices: [], debug: false }) })), PHONE)).toMatch(/App Store/);
    expect(signingProblem(await readIpa(ipa({ profile: profile({ all: true, debug: false }) })), PHONE)).toBeNull();
  });

  it('refuses files that aren’t apps', async () => {
    const dir = temp();
    writeFileSync(join(dir, 'x.ipa'), 'hello');
    await expect(readIpa(join(dir, 'x.ipa'))).rejects.toThrow(/isn’t an iPhone app/);
    writeFileSync(join(dir, 'y.ipa'), zipSync({ 'readme.txt': Buffer.from('x') }));
    await expect(readIpa(join(dir, 'y.ipa'))).rejects.toThrow(/no Payload/);
  });
});

describe('installing over the internet', () => {
  it('writes the manifest iOS reads, and the link that opens it', () => {
    const m = parseXml(manifest('https://a.trycloudflare.com/t/app.ipa', { bundleId: 'com.example.weather', version: '1.2', name: 'Weather' })) as any;
    expect(m.items[0].assets[0]).toEqual({ kind: 'software-package', url: 'https://a.trycloudflare.com/t/app.ipa' });
    expect(m.items[0].metadata).toEqual({ 'bundle-identifier': 'com.example.weather', 'bundle-version': '1.2', kind: 'software', title: 'Weather' });
    expect(itmsLink('https://a.trycloudflare.com/t/manifest.plist')).toBe('itms-services://?action=download-manifest&url=https%3A%2F%2Fa.trycloudflare.com%2Ft%2Fmanifest.plist');
    expect(installPage({ name: '<b>', version: '1' }, 'itms-services://x')).toContain('&#60;b&#62;');
  });

  it('finds the quick tunnel’s address in cloudflared’s log', () => {
    expect(tunnelUrl('2026-12-12T10:00:00Z INF |  https://quiet-river-rabbit-sun.trycloudflare.com                                 |')).toBe('https://quiet-river-rabbit-sun.trycloudflare.com');
    expect(tunnelUrl('2026-12-12T10:00:00Z INF Requesting new quick Tunnel on trycloudflare.com...')).toBeNull();
  });
});

describe('Android', () => {
  it('reads adb’s mDNS services', () => {
    const out = 'List of discovered mdns services\nadb-R5CT30ABCDE-Xyz9Qa\t_adb-tls-connect._tcp\t192.168.1.20:41235\nwincode-a1b2c3\t_adb-tls-pairing._tcp\t192.168.1.20:37099\nsomething else\n';
    expect(parseMdnsServices(out)).toEqual([
      { name: 'adb-R5CT30ABCDE-Xyz9Qa', type: 'connect', address: '192.168.1.20:41235' },
      { name: 'wincode-a1b2c3', type: 'pairing', address: '192.168.1.20:37099' },
    ]);
  });

  it('writes the QR code Android’s Wireless debugging scans', () => {
    expect(pairingPayload('wincode-a1b2c3', '123456')).toBe('WIFI:T:ADB;S:wincode-a1b2c3;P:123456;;');
  });

  it('explains install failures, offering to uninstall a copy signed by someone else', () => {
    const p = installProblem('Performing Streamed Install\nadb: failed to install app.apk: Failure [INSTALL_FAILED_UPDATE_INCOMPATIBLE: Existing package com.weather signatures do not match newer version; ignoring!]', 'com.weather');
    expect(p.message).toMatch(/signed with another key/);
    expect(p.action).toEqual({ kind: 'uninstall', appId: 'com.weather' });
    expect(installProblem('Failure [INSTALL_FAILED_USER_RESTRICTED: Install canceled by user]').message).toMatch(/Install via USB/);
    expect(installProblem('Failure [INSTALL_FAILED_NO_MATCHING_ABIS: Failed to extract native libraries, res=-113]').message).toMatch(/processor/);
    expect(installProblem('adb: device offline').message).toBe('The install failed.');
  });

  it('finds the launcher activity in resolve-activity’s answer', () => {
    expect(launcherActivity('priority=0 preferredOrder=0 match=0x108000 specificIndex=-1 isDefault=false\ncom.weather/.MainActivity\n')).toBe('com.weather/.MainActivity');
    expect(launcherActivity('No activity found\n')).toBeNull();
  });

  it('builds for the phone’s processor alone, with the JDK and SDK it found', () => {
    const g = gradleBuild('C:\\apps\\Weather', 'arm64-v8a', 'C:\\jdk', 'C:\\sdk', { PATH: 'C:\\bin' });
    expect(g.file).toBe(join('C:\\apps\\Weather', 'android', 'gradlew.bat'));
    expect(g.args).toEqual(['app:assembleDebug', '-PreactNativeArchitectures=arm64-v8a', '--console=plain']);
    expect(g.env).toMatchObject({ JAVA_HOME: 'C:\\jdk', ANDROID_HOME: 'C:\\sdk', PATH: `${join('C:\\jdk', 'bin')};C:\\bin` });
  });

  it('reads a JDK’s version from its release file', () => {
    const dir = temp();
    writeFileSync(join(dir, 'release'), 'IMPLEMENTOR="JetBrains s.r.o."\nJAVA_VERSION="21.0.6"\n');
    expect(jdkVersion(dir)).toBe(21);
    writeFileSync(join(dir, 'release'), 'JAVA_VERSION="1.8.0_421"\n');
    expect(jdkVersion(dir)).toBe(8);
    expect(jdkVersion(join(dir, 'missing'))).toBeNull();
  });

  it('picks the APK for the phone’s processor', async () => {
    const root = temp();
    const out = join(root, 'android', 'app', 'build', 'outputs', 'apk', 'debug');
    mkdirSync(out, { recursive: true });
    for (const f of ['app-armeabi-v7a-debug.apk', 'app-arm64-v8a-debug.apk', 'app-universal-debug.apk']) writeFileSync(join(out, f), 'x');
    expect(await builtApk(root, 'arm64-v8a')).toBe(join(out, 'app-arm64-v8a-debug.apk'));
    expect(await builtApk(root, 'x86_64')).toBe(join(out, 'app-universal-debug.apk'));
  });
});

describe('App Store Connect', () => {
  const ec = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const key = { issuerId: '57246542-96fe-1a63-e053-0824d011072a', keyId: '2X9R4HXF34', privateKey: ec.privateKey.export({ type: 'pkcs8', format: 'pem' }).toString() };

  it('signs a 20-minute ES256 token with the key', () => {
    const now = Date.UTC(2026, 11, 12, 10, 0, 0);
    const [h, c, sig] = ascToken(key, now).split('.');
    expect(JSON.parse(Buffer.from(h, 'base64url').toString())).toEqual({ alg: 'ES256', kid: '2X9R4HXF34', typ: 'JWT' });
    const claims = JSON.parse(Buffer.from(c, 'base64url').toString());
    expect(claims).toEqual({ iss: key.issuerId, iat: now / 1000, exp: now / 1000 + 19 * 60, aud: 'appstoreconnect-v1' });
    expect(Buffer.from(sig, 'base64url')).toHaveLength(64);
    expect(verify('sha256', Buffer.from(`${h}.${c}`), { key: ec.publicKey, dsaEncoding: 'ieee-p1363' }, Buffer.from(sig, 'base64url'))).toBe(true);
  });

  it('checks a key before keeping it', () => {
    expect(checkKey(key)).toBeNull();
    expect(checkKey({ ...key, issuerId: 'abc' })).toMatch(/Issuer ID/);
    expect(checkKey({ ...key, keyId: 'short' })).toMatch(/Key ID/);
    expect(checkKey({ ...key, privateKey: generateKeyPairSync('rsa', { modulusLength: 1024 }).privateKey.export({ type: 'pkcs8', format: 'pem' }).toString() })).toMatch(/isn’t an App Store Connect key/);
    expect(checkKey({ ...key, privateKey: 'nonsense' })).toMatch(/isn’t an App Store Connect key/);
  });

  it('explains Apple’s refusals', () => {
    expect(ascError(401, {})).toMatch(/refused the key/);
    expect(ascError(403, { errors: [{ title: 'Forbidden', detail: 'role' }] })).toMatch(/Admin role/);
    expect(ascError(409, { errors: [{ title: 'There is a problem with the request entity', detail: 'You already have a current Development certificate' }] })).toMatch(/Revoke one/);
  });

  it('makes a certificate, registers the phone, the bundle ID and a profile, and packs them for the workflow', async () => {
    const ca = forge.pki.privateKeyFromPem(generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey.export({ type: 'pkcs1', format: 'pem' }).toString());
    const calls: { method: string; path: string; body?: any }[] = [];
    const reply = (status: number, body: unknown) => new Response(status === 204 ? null : JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
    const fake = (async (url: string, init: RequestInit) => {
      const path = url.replace('https://asc.test/v1', '');
      const body = init.body ? JSON.parse(String(init.body)) : undefined;
      calls.push({ method: init.method!, path, body });
      expect(String((init.headers as Record<string, string>).Authorization)).toMatch(/^Bearer ey/);
      if (init.method === 'POST' && path === '/certificates') {
        const csr = forge.pki.certificationRequestFromPem(body.data.attributes.csrContent);
        expect(csr.verify()).toBe(true);
        const cert = forge.pki.createCertificate();
        cert.publicKey = csr.publicKey!;
        cert.serialNumber = '01';
        cert.validity.notBefore = new Date();
        cert.validity.notAfter = new Date(Date.now() + 365 * 86_400_000);
        cert.setSubject([{ name: 'commonName', value: 'Apple Development: Test (ABCDE12345)' }]);
        cert.setIssuer([{ name: 'commonName', value: 'Test CA' }]);
        cert.sign(ca, forge.md.sha256.create());
        const der = Buffer.from(forge.asn1.toDer(forge.pki.certificateToAsn1(cert)).getBytes(), 'binary').toString('base64');
        return reply(201, { data: { id: 'CERT1', type: 'certificates', attributes: { certificateContent: der, expirationDate: '2027-12-12T00:00:00Z', name: 'Apple Development: Test' } } });
      }
      if (path.startsWith('/devices?')) return reply(200, { data: [] });
      if (init.method === 'POST' && path === '/devices') return reply(201, { data: { id: 'DEV1', type: 'devices', attributes: {} } });
      if (path.startsWith('/bundleIds?')) return reply(200, { data: [{ id: 'B0', type: 'bundleIds', attributes: { identifier: 'com.example.weather.widget' } }] });
      if (init.method === 'POST' && path === '/bundleIds') return reply(201, { data: { id: 'B1', type: 'bundleIds', attributes: {} } });
      if (path.startsWith('/profiles?')) return reply(200, { data: [{ id: 'OLD', type: 'profiles', attributes: { name: 'WinCode com.example.weather' } }] });
      if (init.method === 'DELETE') return reply(204, null);
      if (init.method === 'POST' && path === '/profiles') return reply(201, { data: { id: 'P1', type: 'profiles', attributes: { profileContent: profile().toString('base64') } } });
      return reply(404, { errors: [{ title: 'Not found' }] });
    }) as unknown as typeof fetch;

    const files = await signingFiles(new AppStoreConnect(key, fake, 'https://asc.test/v1'), { identifier: 'com.example.weather', appName: 'Weather!', phones: [{ udid: PHONE, name: 'Dana’s iPhone' }] });
    expect(calls.map((c) => `${c.method} ${c.path.split('?')[0]}`)).toEqual(['POST /certificates', 'GET /devices', 'POST /devices', 'GET /bundleIds', 'POST /bundleIds', 'GET /profiles', 'DELETE /profiles/OLD', 'POST /profiles']);
    expect(calls[2].body.data.attributes).toEqual({ name: 'Danas iPhone', udid: PHONE, platform: 'IOS' });
    expect(calls[4].body.data.attributes).toEqual({ identifier: 'com.example.weather', name: 'Weather WinCode', platform: 'IOS' });
    expect(calls[7].body.data.relationships).toEqual({ bundleId: { data: { type: 'bundleIds', id: 'B1' } }, certificates: { data: [{ type: 'certificates', id: 'CERT1' }] }, devices: { data: [{ type: 'devices', id: 'DEV1' }] } });
    expect(files.teamId).toBe('ABCDE12345');
    expect(files.profileName).toBe('WinCode com.example.weather');

    // The .p12 opens with its password and holds the certificate and the key that matches it.
    const p12 = forge.pkcs12.pkcs12FromAsn1(forge.asn1.fromDer(forge.util.createBuffer(Buffer.from(files.p12, 'base64').toString('binary'))), files.password);
    const cert = p12.getBags({ bagType: forge.pki.oids.certBag })[forge.pki.oids.certBag]![0].cert!;
    const keyBag = p12.getBags({ bagType: forge.pki.oids.pkcs8ShroudedKeyBag })[forge.pki.oids.pkcs8ShroudedKeyBag]![0].key as forge.pki.rsa.PrivateKey;
    expect((cert.publicKey as forge.pki.rsa.PublicKey).n.equals(keyBag.n)).toBe(true);
    expect(Object.keys(secretsFor(files)).sort()).toEqual(['APPLE_CERTIFICATE_P12_BASE64', 'APPLE_CERTIFICATE_PASSWORD', 'APPLE_PROVISIONING_PROFILE_BASE64', 'APPLE_TEAM_ID']);

    // A phone Apple knows already isn't registered again, and a saved certificate that Apple still lists is used again.
    calls.length = 0;
    const known = (async (url: string, init: RequestInit) => {
      const path = url.replace('https://asc.test/v1', '');
      calls.push({ method: init.method!, path });
      if (path === '/certificates/CERT1') return reply(200, { data: { id: 'CERT1', type: 'certificates', attributes: {} } });
      if (path.startsWith('/devices?')) return reply(200, { data: [{ id: 'DEV1', type: 'devices', attributes: { udid: PHONE.toLowerCase(), status: 'ENABLED' } }] });
      if (path.startsWith('/bundleIds?')) return reply(200, { data: [{ id: 'B1', type: 'bundleIds', attributes: { identifier: 'com.example.weather' } }] });
      if (path.startsWith('/profiles?')) return reply(200, { data: [] });
      if (init.method === 'POST' && path === '/profiles') return reply(201, { data: { id: 'P2', type: 'profiles', attributes: { profileContent: profile().toString('base64') } } });
      return reply(404, { errors: [{ title: 'Not found' }] });
    }) as unknown as typeof fetch;
    await signingFiles(new AppStoreConnect(key, known, 'https://asc.test/v1'), { identifier: 'com.example.weather', appName: 'Weather', phones: [{ udid: PHONE, name: 'iPhone' }], saved: files.certificate });
    expect(calls.map((c) => `${c.method} ${c.path.split('?')[0]}`)).toEqual(['GET /certificates/CERT1', 'GET /devices', 'GET /bundleIds', 'GET /profiles', 'POST /profiles']);
  });
});

describe('signing store', () => {
  const crypt = { isEncryptionAvailable: () => true, encryptString: (s: string) => Buffer.from(s).reverse(), decryptString: (b: Buffer) => Buffer.from(b).reverse().toString() };

  it('keeps the key encrypted, and forgets the certificate when the key is another team’s', async () => {
    const file = join(temp(), 'signing.bin');
    const store = new SigningStore(file, crypt);
    await store.setKey({ issuerId: 'i1', keyId: 'K1', privateKey: 'secret-key' });
    await store.remember({ teamId: 'T1', certificate: { id: 'C', keyPem: 'k', certificate: 'c', expires: '2030-01-01', name: 'n' } });
    const { readFileSync } = await import('node:fs');
    expect(readFileSync(file).includes(Buffer.from('secret-key'))).toBe(false);
    const again = new SigningStore(file, crypt);
    expect(again.status()).toEqual({ configured: true, issuerId: 'i1', keyId: 'K1', teamId: 'T1', encryptionAvailable: true });
    expect(again.certificate?.id).toBe('C');
    await again.setKey({ issuerId: 'i2', keyId: 'K2', privateKey: 'other' });
    expect(again.certificate).toBeUndefined();
    await again.clear();
    expect(new SigningStore(file, crypt).status().configured).toBe(false);
  });

  it('won’t keep a key Windows can’t encrypt', async () => {
    const store = new SigningStore(join(temp(), 'signing.bin'), { ...crypt, isEncryptionAvailable: () => false });
    await expect(store.setKey({ issuerId: 'i', keyId: 'K', privateKey: 'p' })).rejects.toThrow(/can’t encrypt/);
  });
});

describe('cloud workflows', () => {
  it('writes valid workflows that build signed and unsigned IPAs for each kind of project', () => {
    for (const kind of ['swift', 'flutter', 'react-native', 'expo'] as const) {
      const text = workflowFor({ kind, project: 'My App', scheme: 'My App', packageManager: 'yarn' });
      expect(workflowVersion(text)).toBe(WORKFLOW_VERSION);
      const y = parse(text);
      expect(Object.keys(y.on.workflow_dispatch.inputs)).toEqual(['signed', 'ipa']);
      const device = y.jobs.device;
      const names = device.steps.map((s: any) => s.name ?? s.uses);
      expect(names).toEqual(expect.arrayContaining(['Install signing files', 'Sign the app target', 'Archive', 'Export the signed app', 'Package the unsigned app']));
      const upload = device.steps.find((s: any) => s.uses === 'actions/upload-artifact@v4');
      expect(upload.with.name).toBe("${{ inputs.signed && 'ipa' || 'ipa-unsigned' }}");
      const archive = device.steps.find((s: any) => s.name === 'Archive').run;
      expect(archive).toContain('xcodebuild "$BUILD_KIND" "$BUILD_PATH" -scheme "$SCHEME"');
    }
    const swift = parse(workflowFor({ kind: 'swift', project: 'My App', scheme: 'My App' }));
    expect(swift.env).toMatchObject({ PROJECT: 'My App.xcodeproj', BUILD_KIND: '-project', BUILD_PATH: 'My App.xcodeproj' });
    expect(swift.jobs.simulator.if).toBe('${{ !inputs.signed && !inputs.ipa }}');
    expect(workflowFor({ kind: 'flutter' })).toContain('flutter build ios --config-only --release --no-codesign');
    expect(workflowFor({ kind: 'expo' })).toContain('npx expo prebuild --platform ios --no-install');
    expect(workflowFor({ kind: 'react-native', packageManager: 'yarn' })).toContain('yarn install --frozen-lockfile');
    expect(workflowFor({ kind: 'react-native' })).not.toContain('expo prebuild');
  });

  it('tells an old workflow from a current one', () => {
    expect(workflowVersion('')).toBe(0);
    expect(workflowVersion('# Created by WinCode.\nname: WinCode iOS build\n')).toBe(1);
  });
});

describe('the rest', () => {
  it('finds the app’s bundle ID in an Xcode project', () => {
    const dir = join(temp(), 'App.xcodeproj');
    mkdirSync(dir);
    writeFileSync(join(dir, 'project.pbxproj'), 'PRODUCT_BUNDLE_IDENTIFIER = com.example.AppTests;\nPRODUCT_BUNDLE_IDENTIFIER = "com.example.App";\n');
    expect(xcodeBundleId(dir)).toBe('com.example.App');
  });

  it('picks the EAS profile for a phone', () => {
    expect(easProfile(JSON.stringify({ build: { sim: { ios: { simulator: true }, developmentClient: true }, development: { developmentClient: true, distribution: 'internal' }, production: {} } }))).toBe('development');
    expect(easProfile(JSON.stringify({ build: { preview: { distribution: 'internal' }, production: {} } }))).toBe('preview');
    expect(easProfile(JSON.stringify({ build: { production: {} } }))).toBeNull();
    expect(parseEasBuild([{ id: 'b1', status: 'finished', artifacts: { buildUrl: 'https://expo.dev/a.ipa' } }])).toEqual({ id: 'b1', status: 'FINISHED', url: 'https://expo.dev/a.ipa', error: undefined });
  });

  it('explains iPhone install failures', () => {
    expect(iosInstallProblem('ERROR: Install failed. Got error "ApplicationVerificationFailed" with code 0xe8008015')).toMatch(/refused the app’s signature/);
    expect(iosInstallProblem('ERROR: Could not connect to lockdownd: Password protected (-17)')).toMatch(/Unlock the iPhone/);
    expect(iosInstallProblem('No device found.')).toMatch(/isn’t paired/);
  });

  it('starts every step pending', () => {
    expect(steps(['check', 'build'], { build: 'Building on GitHub Actions' })).toEqual([
      { id: 'check', label: 'Checking the phone', status: 'pending' },
      { id: 'build', label: 'Building on GitHub Actions', status: 'pending' },
    ]);
  });
});
