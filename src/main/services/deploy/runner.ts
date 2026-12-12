// Runs the open app on a phone, one step at a time, reporting each: on Android, building, installing and launching
// it and following its log; on iPhone, signing it, building it in the cloud, downloading and installing it.
import { existsSync, readFileSync } from 'node:fs';
import { mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import type { DeployAction, DeployRun, DeployStepId, IosSetup, OtaLink, StepStatus } from '@shared/deploy';
import { steps as makeSteps } from '@shared/deploy';
import type { SessionInfo } from '@shared/frameworks';
import type { Project, Device } from '@shared/types';
import type { GitHubActions } from '../cloud';
import { parseToolOutput } from '../frameworks/diagnostics';
import type { FrameworkEngine } from '../frameworks/engine';
import { freePort } from '../frameworks/engine';
import { findNode } from '../frameworks/sdk';
import type { ManagedProcess, ProcessHost } from '../process/processHost';
import { download } from '../tools';
import { adb, builtApk, findJdk, findSdk, gradleBuild, installApk, launchApp, LogcatFollower, phoneAbi } from './android';
import { AppStoreConnect, secretsFor, signingFiles } from './appStoreConnect';
import { EasBuildProvider } from './eas';
import { cloudflared, developerMode, installIpa, launchOnPhone, openSideloader, phoneTools, pymobiledevice3, sideloaders, usbmuxdRunning, imobileTool, findPython } from './ios';
import { readIpa, signingProblem } from './ipa';
import { OtaShare } from './ota';
import type { SigningStore } from './signing';

export interface DeployOptions {
  /** Make the Android project of an Expo app first, with `expo prebuild`. */
  prebuild?: boolean;
  /** Install this .ipa rather than building one. */
  ipa?: string;
}

export interface DeployDeps {
  host: ProcessHost;
  project: () => Project | null;
  devices: () => Device[];
  engine: FrameworkEngine;
  cloud: () => GitHubActions;
  tools: string;
  signing: SigningStore;
  emit: (run: DeployRun) => void;
  output: (runId: string, stream: 'stdout' | 'stderr', lines: string[]) => void;
}

class Cancelled extends Error { constructor() { super('Cancelled'); } }
/** A failure with something the person can do about it. */
class Stop extends Error { constructor(message: string, readonly actions: DeployAction[] = []) { super(message); } }

let next = 1;

/** The bundle ID an Xcode project's app builds with. */
export function xcodeBundleId(projectFile: string): string | null {
  try {
    const text = readFileSync(join(projectFile, 'project.pbxproj'), 'utf8');
    return [...text.matchAll(/PRODUCT_BUNDLE_IDENTIFIER = "?([\w.-]+)"?;/g)].map((m) => m[1]).find((id) => !/tests?$/i.test(id)) ?? null;
  } catch {
    return null;
  }
}

class Run {
  readonly info: DeployRun;
  private aborted = false;
  private processes = new Set<ManagedProcess>();
  private stops: (() => Promise<void> | void)[] = [];
  cloudRun?: number;
  easBuild?: string;

  constructor(private deps: DeployDeps, device: Device, ids: DeployStepId[], labels: Partial<Record<DeployStepId, string>> = {}) {
    this.info = { id: `d${next++}`, deviceId: device.id, deviceName: device.name, platform: device.platform as 'ios' | 'android', state: 'running', steps: makeSteps(ids, labels), actions: [], startedAt: Date.now() };
  }

  emit() { this.deps.emit(structuredClone(this.info)); }
  log(text: string, stream: 'stdout' | 'stderr' = 'stdout') { this.deps.output(this.info.id, stream, text.replace(/\r\n/g, '\n').replace(/\n$/, '').split('\n')); }
  check() { if (this.aborted) throw new Cancelled(); }
  get cancelled() { return this.aborted; }

  step(id: DeployStepId, status: StepStatus, detail?: string) {
    const s = this.info.steps.find((x) => x.id === id);
    if (!s) return;
    s.status = status;
    s.detail = detail;
    this.emit();
  }
  /** Runs one step: running, then done with the detail `f` returns, or failed with its error. */
  async do<T>(id: DeployStepId, f: () => Promise<T>, done?: (v: T) => string | undefined): Promise<T> {
    this.check();
    this.step(id, 'running');
    try {
      const v = await f();
      this.check();
      this.step(id, 'done', done?.(v));
      return v;
    } catch (e) {
      if (!(e instanceof Cancelled) && !this.aborted) this.step(id, 'failed', (e as Error).message);
      throw e;
    }
  }
  skip(id: DeployStepId, detail?: string) { this.step(id, 'skipped', detail); }

  spawn(label: string, file: string, args: string[], cwd: string, env?: NodeJS.ProcessEnv) {
    const p = this.deps.host.spawn({ label, file, args, cwd, env });
    this.processes.add(p);
    void p.exited.then(() => this.processes.delete(p));
    p.onLine((line, stream) => this.log(line, stream));
    return p;
  }
  onStop(f: () => Promise<void> | void) { this.stops.push(f); }

  finish(state: DeployRun['state'], message?: string, actions: DeployAction[] = []) {
    this.info.state = state;
    this.info.message = message;
    this.info.actions = actions;
    for (const s of this.info.steps) {
      if (s.status === 'pending') s.status = 'skipped';
      else if (s.status === 'running') s.status = state === 'failed' ? 'failed' : state === 'done' ? 'done' : 'skipped';
    }
    this.emit();
  }

  async stop() {
    this.aborted = true;
    await Promise.all([...this.processes].map((p) => p.stop()));
    for (const f of this.stops.splice(0)) await Promise.resolve(f()).catch(() => {});
  }
}

export class DeployManager {
  private runs = new Map<string, Run>();
  private ota: OtaShare | null = null;

  constructor(private deps: DeployDeps) {}

  list(): DeployRun[] { return [...this.runs.values()].map((r) => structuredClone(r.info)); }

  async setup(): Promise<IosSetup> {
    const t = this.deps.tools;
    const project = this.deps.project();
    const eas = project?.framework?.framework === 'expo' && existsSync(join(project.root, 'eas.json'));
    let cloudProblem: string | undefined;
    if (project && !eas) cloudProblem = (await this.deps.cloud().status().catch((e) => ({ ready: false, problem: (e as Error).message }))).problem;
    const side = sideloaders();
    return {
      libimobiledevice: imobileTool(t, 'ideviceinstaller') ?? undefined,
      pymobiledevice3: pymobiledevice3(t) ?? undefined,
      python: findPython() ?? undefined,
      usbmuxd: await usbmuxdRunning(),
      cloudflared: cloudflared(t) ?? undefined,
      sideloadly: side.find((s) => s.app === 'sideloadly')?.path,
      altserver: side.find((s) => s.app === 'altserver')?.path,
      signing: this.deps.signing.status(),
      cloudProblem,
      cloudProvider: eas ? 'eas' : 'github',
    };
  }

  /** Starts running the app on a phone. Another run on the same phone stops first. */
  async start(deviceId: string, o: DeployOptions = {}): Promise<DeployRun> {
    const device = this.deps.devices().find((d) => d.id === deviceId);
    if (!device) throw new Error('That phone is no longer connected');
    const project = this.deps.project();
    if (!project) throw new Error('Open a project first');
    if (!project.trusted) throw new Error('Trust this project first, because building it runs its build scripts');
    for (const r of this.runs.values()) if (r.info.deviceId === deviceId && r.info.state === 'running') await this.cancel(r.info.id);
    const run = device.platform === 'android' ? this.android(device, project, o) : this.ios(device, project, o);
    this.runs.set(run.info.id, run);
    run.emit();
    return structuredClone(run.info);
  }

  async cancel(id: string) {
    const r = this.runs.get(id);
    if (!r) return;
    const was = r.info.state;
    // A run that is following the app's log has done its work; stopping it isn't cancelling it.
    const following = r.info.steps.find((s) => s.id === 'logs')?.status === 'running';
    const { cloudRun, easBuild } = r;
    await r.stop();
    if (cloudRun) await this.deps.cloud().cancel(cloudRun);
    if (easBuild) await new EasBuildProvider(this.deps.project()?.root ?? '.').cancel(easBuild);
    if (was === 'running') r.finish(following ? 'done' : 'cancelled', following ? 'Stopped. The app stays on the phone; run it again to reconnect.' : 'Stopped.');
  }

  async stopAll() {
    await Promise.all([...this.runs.keys()].map((id) => this.cancel(id)));
    await this.ota?.stop();
  }

  private async fail(run: Run, e: unknown) {
    if (e instanceof Cancelled || run.cancelled) return;
    const err = e as Error & { action?: DeployAction };
    const actions = e instanceof Stop ? e.actions : err.action ? [err.action] : [];
    await run.stop().catch(() => {});
    run.finish('failed', err.message, actions);
  }

  // MARK: Android

  private android(device: Device, project: Project, o: DeployOptions): Run {
    const f = project.framework;
    if (f?.framework === 'flutter') return this.flutterAndroid(device);
    const run = new Run(this.deps, device, ['check', 'metro', 'build', 'install', 'launch', 'logs'], { build: 'Building the debug app', install: 'Installing on the phone', logs: 'Streaming the app’s log' });
    void (async () => {
      if (!f) throw new Stop('WinCode runs Flutter, React Native and Expo apps on Android phones. Swift apps run on iPhones.');
      const root = project.root;
      const { abi, jdk, sdk, appId } = await run.do('check', async () => {
        if (device.state !== 'ready') throw new Stop(device.state === 'unauthorized' ? `Allow USB debugging on ${device.name}: unlock it and tap Allow.` : `${device.name} isn’t ready. Unlock it and connect it again.`);
        if (!existsSync(join(root, 'node_modules'))) throw new Stop(`This project’s packages aren’t installed. Run ${f.packageManager ?? 'npm'} install, then try again.`);
        if (!existsSync(join(root, 'android', 'gradlew.bat'))) {
          if (f.framework !== 'expo') throw new Stop('This project has no android folder to build. Add it with React Native’s template, then try again.');
          if (!o.prebuild) throw new Stop('This Expo app has no android folder yet. WinCode can make one with expo prebuild, which writes android/ from app.json.', [{ kind: 'prebuild' }]);
          await this.prebuild(run, root);
        }
        const jdk = findJdk();
        if ('problem' in jdk) throw new Stop(jdk.problem, [{ kind: 'open-url', url: 'https://developer.android.com/studio', label: 'Get Android Studio' }]);
        const sdk = findSdk();
        if (!sdk) throw new Stop('The Android SDK wasn’t found. Install Android Studio, or set ANDROID_HOME.', [{ kind: 'open-url', url: 'https://developer.android.com/studio', label: 'Get Android Studio' }]);
        const appId = f.applicationId;
        if (!appId) throw new Stop('WinCode couldn’t find the app’s package name (applicationId) in android/app/build.gradle.');
        return { abi: await phoneAbi(device.id), jdk: jdk.home, sdk, appId };
      }, (v) => `${device.connection === 'usb' ? 'USB' : 'Wi-Fi'} · ${v.abi}`);

      await run.do('metro', () => this.deviceMetro(run, device, project), (port) => `Port ${port}, reached from the phone as localhost:8081`);

      const apk = await run.do('build', async () => {
        const g = gradleBuild(root, abi, jdk, sdk);
        run.log(`> gradlew ${g.args.join(' ')}`);
        const lines: string[] = [];
        const p = run.spawn('Gradle', g.file, g.args, g.cwd, g.env);
        p.onLine((line) => { lines.push(line); if (lines.length > 600) lines.shift(); const task = /^> Task (:\S+)/.exec(line)?.[1]; if (task) run.step('build', 'running', task); });
        const code = await p.exited;
        run.check();
        if (code !== 0) {
          const first = parseToolOutput(lines.join('\n'), root).find((i) => i.severity === 'error');
          const wrong = /\* What went wrong:\n([\s\S]*?)\n\n/.exec(lines.join('\n'))?.[1]?.trim();
          throw new Stop(first?.message ?? wrong ?? `Gradle stopped with exit code ${code}. See the console.`);
        }
        const apk = await builtApk(root, abi);
        if (!apk) throw new Stop('Gradle finished, but made no APK in android/app/build/outputs/apk/debug.');
        return apk;
      }, (a) => a.split(/[\\/]/).at(-1));

      await run.do('install', () => installApk(device.id, apk, appId), () => appId);
      await run.do('launch', () => launchApp(device.id, appId));
      run.step('logs', 'running', appId);
      const follower = new LogcatFollower(this.deps.host, device.id, appId, (line, stream) => run.log(line, stream));
      follower.start();
      run.onStop(() => follower.stop());
      run.info.state = 'running';
      run.info.message = `Running on ${device.name}. Saved changes reload with Fast Refresh.`;
      run.emit();
    })().catch((e) => this.fail(run, e));
    return run;
  }

  /** Expo writes the native project from app.json. */
  private async prebuild(run: Run, root: string) {
    const node = findNode();
    if (!node) throw new Stop('Node.js was not found. Install it with: winget install OpenJS.NodeJS.LTS');
    let cli: string;
    try { cli = createRequire(join(root, 'package.json')).resolve('expo/bin/cli'); } catch { throw new Stop('Expo is not installed in this project. Run npm install, then try again.'); }
    run.step('check', 'running', 'Making the android folder with expo prebuild…');
    const p = run.spawn('expo prebuild', node, [cli, 'prebuild', '--platform', 'android', '--no-install'], root, { ...process.env, EXPO_NO_TELEMETRY: '1', CI: '1' });
    const code = await p.exited;
    run.check();
    if (code !== 0) throw new Stop(`expo prebuild stopped with exit code ${code}. See the console.`);
  }

  /** Metro for the phone, with the project's own configuration, reached by the phone through adb reverse. */
  private async deviceMetro(run: Run, device: Device, project: Project): Promise<number> {
    const node = findNode();
    if (!node) throw new Stop('Node.js was not found. Install it with: winget install OpenJS.NodeJS.LTS');
    const locate = createRequire(join(project.root, 'package.json')).resolve;
    const expo = project.framework?.framework === 'expo';
    let cli: string;
    try { cli = locate(expo ? 'expo/bin/cli' : 'react-native/cli.js'); } catch { throw new Stop(`${expo ? 'Expo' : 'React Native'} is not installed in this project. Run npm install, then try again.`); }
    const port = await freePort();
    const env: NodeJS.ProcessEnv = { ...process.env, BROWSER: 'none', EXPO_NO_TELEMETRY: '1', FORCE_COLOR: '0', RCT_METRO_PORT: String(port) };
    delete env.CI;
    const args = expo ? [cli, 'start', '--port', String(port), '--host', 'localhost'] : [cli, 'start', '--port', String(port), '--host', '127.0.0.1'];
    const p = run.spawn('Metro', node, args, project.root, env);
    for (const started = Date.now(); ; await new Promise((r) => setTimeout(r, 400))) {
      run.check();
      if (!p.running) throw new Stop('Metro stopped as it started. See the console.');
      if (Date.now() - started > 180_000) throw new Stop('Metro didn’t start within three minutes.');
      const ok = await fetch(`http://127.0.0.1:${port}/status`, { signal: AbortSignal.timeout(1500) }).then((r) => r.text()).then((t) => t.includes('packager-status:running'), () => false);
      if (ok) break;
    }
    // Debug builds ask localhost:8081 for their JavaScript; adb carries that port to Metro's.
    const r = await adb(device.id, ['reverse', 'tcp:8081', `tcp:${port}`], 10_000);
    if (r.code !== 0) throw new Stop(`adb reverse failed: ${(r.stderr || r.stdout).trim()}`);
    run.onStop(() => { void adb(device.id, ['reverse', '--remove', 'tcp:8081'], 5000).catch(() => {}); });
    return port;
  }

  /** Flutter builds, installs, launches and hot reloads the app itself, through its daemon. */
  private flutterAndroid(device: Device): Run {
    const run = new Run(this.deps, device, ['check', 'build', 'logs'], { build: 'Building, installing and launching', logs: 'Running with hot reload' });
    void (async () => {
      await run.do('check', async () => {
        if (device.state !== 'ready') throw new Stop(device.state === 'unauthorized' ? `Allow USB debugging on ${device.name}: unlock it and tap Allow.` : `${device.name} isn’t ready. Unlock it and connect it again.`);
        if (!this.deps.project()?.framework?.platforms.includes('android')) throw new Stop('This project has no Android app. Add one with: flutter create --platforms=android .');
      }, () => device.connection === 'usb' ? 'USB' : 'Wi-Fi');
      run.step('build', 'running', 'Starting flutter run…');
      const session = await this.deps.engine.start({ mode: 'device', platforms: ['android'], deviceId: device.id, deviceName: device.name });
      run.info.sessionId = session.id;
      run.emit();
      const follow = (s: SessionInfo) => {
        if (s.id !== session.id || run.info.state !== 'running') return;
        const build = run.info.steps.find((x) => x.id === 'build')!;
        if (s.state === 'starting' && build.status === 'running') run.step('build', 'running', s.message);
        else if (s.state === 'running' && build.status === 'running') {
          run.step('build', 'done');
          run.info.message = `Running on ${device.name}. Saved changes hot reload.`;
          run.step('logs', 'running', 'Saved changes hot reload');
        } else if (s.state === 'failed') { off(); run.finish('failed', s.message ?? 'flutter run stopped'); }
        else if (s.state === 'stopped') { off(); run.finish('done', 'The app stopped.'); }
      };
      const off = this.deps.engine.watch(follow);
      run.onStop(async () => { off(); await this.deps.engine.stop(session.id); });
      // States the session reported before WinCode started following it.
      const now = this.deps.engine.list().find((x) => x.id === session.id);
      if (now) follow(now);
    })().catch((e) => this.fail(run, e));
    return run;
  }

  // MARK: iPhone

  private ios(device: Device, project: Project, o: DeployOptions): Run {
    const local = Boolean(o.ipa);
    const eas = !local && project.framework?.framework === 'expo' && existsSync(join(project.root, 'eas.json'));
    const ids: DeployStepId[] = local ? ['check', 'verify', 'install', 'launch'] : ['check', 'signing', 'build', 'download', 'verify', 'install', 'launch'];
    const run = new Run(this.deps, device, ids, { build: eas ? 'Building with EAS' : 'Building on GitHub Actions', download: 'Downloading the IPA', install: 'Installing on iPhone' });
    void (async () => {
      const tools = await run.do('check', async () => {
        if (device.state === 'untrusted') throw new Stop(`Unlock ${device.name} and tap Trust, then enter its passcode.`);
        if (device.state === 'limited') throw new Stop('Windows sees the iPhone, but Apple’s device service doesn’t. Install Apple Devices from the Microsoft Store, open it once, and tap Trust on the iPhone.', [{ kind: 'open-url', url: 'ms-windows-store://pdp/?productid=9NP83LWLPZ9K', label: 'Get Apple Devices' }]);
        if (!(await usbmuxdRunning())) throw new Stop('Apple’s device service isn’t running. Install Apple Devices from the Microsoft Store and open it once.', [{ kind: 'open-url', url: 'ms-windows-store://pdp/?productid=9NP83LWLPZ9K', label: 'Get Apple Devices' }]);
        const t = phoneTools(this.deps.tools);
        // Without an installer, the app can still be built and opened in a sideloader.
        if (!t && local) throw new Stop('Installing on an iPhone needs libimobiledevice. WinCode can download it.', [{ kind: 'install-tools' }]);
        if (t && (await developerMode(t, device.id)) === false) throw new Stop(`Turn on Developer Mode on ${device.name}: Settings › Privacy & Security › Developer Mode. The iPhone restarts; confirm when it asks.`);
        return t;
      }, () => `${device.connection === 'usb' ? 'USB' : 'Wi-Fi'} · iOS ${device.osVersion || '?'}`);

      let ipa = o.ipa;
      if (!ipa) {
        const key = this.deps.signing.key;
        const signed = Boolean(key) || eas;
        await this.sign(run, project, device, eas);
        const result = eas ? await this.easBuild(run, project) : await this.githubBuild(run, project, signed);
        ipa = result;
      }

      const info = await run.do('verify', async () => {
        const i = await readIpa(ipa!);
        if (i.signed && i.profile) { const p = signingProblem(i, device.id); if (p) throw new Stop(p, [{ kind: 'show-file', path: ipa! }]); }
        return i;
      }, (i) => (i.signed ? `${i.bundleId} · ${i.profile?.name ?? 'signed'}` : `${i.bundleId} · not signed`));
      run.info.ipa = ipa;

      if (!info.signed || !info.profile) {
        // An unsigned app goes to Sideloadly or AltServer, which sign it with the person's Apple ID.
        run.skip('install', 'Not signed');
        run.skip('launch');
        const side = sideloaders();
        const actions: DeployAction[] = [...side.map((s) => ({ kind: 'open-with' as const, app: s.app, label: s.label })), { kind: 'show-file', path: ipa! }, { kind: 'signing-setup' }];
        const how = side.length
          ? `The app is built but not signed. Open it in ${side.map((s) => s.app === 'sideloadly' ? 'Sideloadly' : 'AltServer').join(' or ')}, sign in with your Apple ID and install it on ${device.name}. With a free Apple ID it runs for 7 days.`
          : `The app is built but not signed. Install it with Sideloadly (sideloadly.io) or AltServer (altstore.io), which sign it with your Apple ID, or set up signing with an App Store Connect key to install it directly.`;
        run.finish('done', how, actions);
        return;
      }
      if (!tools) throw new Stop('The app is ready, but installing it needs libimobiledevice. WinCode can download it.', [{ kind: 'install-tools' }, { kind: 'show-file', path: ipa }]);
      await run.do('install', () => installIpa(tools, device.id, ipa!, (line) => run.log(line)), () => `${info.name} ${info.version}`);
      const launched = await launchOnPhone(tools, device.id, info.bundleId).catch(() => false);
      if (launched) run.step('launch', 'done');
      else run.skip('launch', `Tap ${info.name} on the Home Screen`);
      run.finish('done', launched ? `${info.name} is running on ${device.name}.` : `${info.name} is installed on ${device.name}. iOS ${parseInt(device.osVersion, 10) >= 17 ? '17 and later only lets' : 'only lets'} Xcode open apps over USB, so open it on the phone.`);
    })().catch((e) => this.fail(run, e));
    return run;
  }

  /** Makes the certificate and a profile with this phone, and gives them to GitHub, unless that was done already. */
  private async sign(run: Run, project: Project, device: Device, eas: boolean) {
    const key = this.deps.signing.key;
    if (eas) { run.skip('signing', key ? 'EAS signs with your App Store Connect key' : 'EAS manages signing'); return; }
    if (!key) { run.skip('signing', 'No App Store Connect key: building an unsigned app for Sideloadly or AltServer'); return; }
    await run.do('signing', async () => {
      const bundleId = project.framework?.bundleId ?? (project.projectFile ? xcodeBundleId(project.projectFile) : null);
      if (!bundleId) throw new Stop('WinCode couldn’t find the app’s bundle ID. Set PRODUCT_BUNDLE_IDENTIFIER in the Xcode project, or ios.bundleIdentifier in app.json.');
      const status = await this.deps.cloud().status();
      if (!status.repo) throw new Stop(status.problem ?? 'This project needs a GitHub repository for cloud builds.');
      const devices = [...new Set([...(this.deps.signing.repo(status.repo)?.devices ?? []), device.id])].sort();
      const cert = this.deps.signing.certificate;
      const last = this.deps.signing.repo(status.repo);
      const same = last && cert && last.bundleId === bundleId && last.certificate === cert.id && last.devices.join() === devices.join() && new Date(cert.expires).getTime() > Date.now() + 86_400_000;
      if (same) return 'Up to date';
      run.step('signing', 'running', 'Asking App Store Connect for a certificate and profile…');
      const asc = new AppStoreConnect(key);
      const phones = devices.map((udid) => ({ udid, name: this.deps.devices().find((d) => d.id === udid)?.name ?? 'iPhone' }));
      const files = await signingFiles(asc, { identifier: bundleId, appName: project.name, phones, saved: cert });
      run.step('signing', 'running', 'Adding the signing secrets to GitHub…');
      await this.deps.cloud().setSecrets(secretsFor(files));
      await this.deps.signing.remember({ teamId: files.teamId, certificate: files.certificate, repo: [status.repo, { bundleId, devices, certificate: files.certificate.id, profileName: files.profileName, at: Date.now() }] });
      return `${files.profileName} · ${devices.length} phone${devices.length === 1 ? '' : 's'}`;
    }, (d) => d);
  }

  private async githubBuild(run: Run, project: Project, signed: boolean): Promise<string> {
    const cloud = this.deps.cloud();
    const id = await run.do('build', async () => {
      const status = await cloud.status();
      if (!status.ready) {
        const actions: DeployAction[] = status.workflowInstalled && !(await cloud.outdated()) ? [] : [{ kind: 'open-url', url: 'wincode:cloud', label: status.workflowInstalled ? 'Update the Workflow' : 'Add the Workflow' }];
        throw new Stop(status.problem ?? 'GitHub Actions isn’t ready.', actions);
      }
      const behind = await cloud.unpushed();
      if (behind) run.log(behind, 'stderr');
      const since = Date.now();
      await cloud.start(signed, true);
      const started = await cloud.findRun(since);
      run.cloudRun = started.id;
      for (;;) {
        run.check();
        const r = await cloud.run(started.id);
        const minutes = Math.floor((Date.now() - since) / 60_000);
        run.step('build', 'running', `${r.status === 'queued' ? 'Waiting for a Mac' : 'Building'} · ${minutes} min${behind ? ' · builds the last pushed commit' : ''}`);
        if (r.status === 'completed') {
          if (r.conclusion !== 'success') {
            const tail = await cloud.log(started.id).then((l) => l.split(/\r?\n/).filter((x) => /error|fail/i.test(x)).slice(-6).join('\n')).catch(() => '');
            if (tail) run.log(tail, 'stderr');
            throw new Stop(`The cloud build ${r.conclusion === 'cancelled' ? 'was cancelled' : 'failed'}. Its log is in the console and on GitHub.`, [{ kind: 'open-url', url: r.url, label: 'Open on GitHub' }]);
          }
          run.cloudRun = undefined;
          return started.id;
        }
        await new Promise((res) => setTimeout(res, 10_000));
      }
    }, () => (signed ? 'Signed' : 'Unsigned'));
    return run.do('download', async () => {
      const dir = await cloud.downloadArtifact(id, signed ? 'ipa' : 'ipa-unsigned');
      const ipa = (await readdir(dir, { recursive: true })).find((f) => String(f).endsWith('.ipa'));
      if (!ipa) throw new Stop('The build finished without an .ipa.');
      return join(dir, String(ipa));
    }, (p) => p.split(/[\\/]/).at(-1));
  }

  private async easBuild(run: Run, project: Project): Promise<string> {
    const eas = new EasBuildProvider(project.root);
    const url = await run.do('build', async () => {
      const c = await eas.check();
      if ('problem' in c) throw new Stop(c.problem);
      const key = this.deps.signing.key;
      // eas-cli reads the key from a file as it starts the build, so the file exists only while it does.
      const keyDir = key ? await mkdtemp(join(tmpdir(), 'wincode-eas-')) : null;
      let b;
      try {
        const keyFile = keyDir && key ? join(keyDir, `AuthKey_${key.keyId}.p8`) : null;
        if (keyFile && key) await writeFile(keyFile, key.privateKey, { mode: 0o600 });
        b = await eas.start(c.profile, key && keyFile ? { path: keyFile, keyId: key.keyId, issuerId: key.issuerId, teamId: this.deps.signing.status().teamId } : undefined);
      } finally {
        if (keyDir) await rm(keyDir, { recursive: true, force: true }).catch(() => {});
      }
      run.easBuild = b.id;
      for (const since = Date.now(); ;) {
        run.check();
        const v = await eas.view(b.id);
        if (v.status === 'FINISHED' && v.url) { run.easBuild = undefined; return v.url; }
        if (['ERRORED', 'CANCELED', 'CANCELLED'].includes(v.status)) throw new Stop(`The EAS build ${v.status === 'ERRORED' ? 'failed' : 'was cancelled'}${v.error ? `: ${v.error}` : '.'}`);
        run.step('build', 'running', `${v.status === 'IN_QUEUE' || v.status === 'NEW' ? 'Waiting in the queue' : 'Building'} · ${Math.floor((Date.now() - since) / 60_000)} min`);
        await new Promise((res) => setTimeout(res, 15_000));
      }
    });
    return run.do('download', async () => {
      const dir = join(project.root, '.wincode', 'cloud');
      await mkdir(dir, { recursive: true });
      const file = join(dir, `eas-${Date.now()}.ipa`);
      await writeFile(file, await download(url, 1 << 30));
      return file;
    }, (p) => p.split(/[\\/]/).at(-1));
  }

  // MARK: Actions

  async action(runId: string, a: DeployAction): Promise<void> {
    const run = this.runs.get(runId);
    if (a.kind === 'open-with' && run?.info.ipa) {
      const s = sideloaders().find((x) => x.app === a.app);
      if (!s) throw new Error(`${a.app === 'sideloadly' ? 'Sideloadly' : 'AltServer'} isn’t installed`);
      openSideloader(s, run.info.ipa);
      return;
    }
    if (a.kind === 'uninstall' && run) {
      const r = await adb(run.info.deviceId, ['uninstall', a.appId], 60_000);
      if (!/Success/.test(r.stdout)) throw new Error(`Couldn’t uninstall ${a.appId}: ${(r.stdout + r.stderr).trim()}`);
      await this.start(run.info.deviceId);
      return;
    }
    if (a.kind === 'prebuild' && run) { await this.start(run.info.deviceId, { prebuild: true }); return; }
    throw new Error('WinCode can’t do that here');
  }

  /** Shares a built app over the internet for 15 minutes or one install, behind a QR code. */
  async shareOta(ipa: string, onEnd: (why: string) => void): Promise<OtaLink> {
    const exe = cloudflared(this.deps.tools);
    if (!exe) throw new Error('Installing over the internet needs cloudflared. Download it from the iPhone setup list first.');
    const info = await readIpa(ipa);
    if (!info.signed || !info.profile) throw new Error('Only signed apps install over the internet. Set up signing, then build again.');
    if (info.profile.kind === 'app-store') throw new Error('App Store builds install only through TestFlight.');
    await this.ota?.stop();
    this.ota = new OtaShare(this.deps.host, exe, ipa, info, onEnd);
    return this.ota.start();
  }
  async stopOta() { await this.ota?.stop(); this.ota = null; }
}
