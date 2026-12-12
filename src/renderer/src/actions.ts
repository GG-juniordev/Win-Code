// Project, build, run and debug actions, and the events that drive them.
import { frameworkLabel, type PreviewPlatform, type SessionInfo } from '@shared/frameworks';
import type { BuildReport, Device, Project, TestCase } from '@shared/types';
import type { DeployRun } from '@shared/deploy';
import { applySettings, closeDoc, ensureDoc, openDocs, reloadDoc, saveAll, settle, unsavedFiles } from './editor';
import { startLanguageServer } from './lsp';
import { custom, openFile, openTab } from './navigate';
import { configure, resetPreview, savedIOS, showProfile } from './preview';
import { refreshEmulators } from './simulator/emulators';
import { allIssues, api, attempt, baseName, FRAMES, get, isFile, log, PREVIEW, set, THIS_PC, toast, useStore, type Destination, type Frame } from './store';

// MARK: Projects

interface Session { groups: ReturnType<typeof get>['groups']; breakpoints: ReturnType<typeof get>['breakpoints']; bookmarks: ReturnType<typeof get>['bookmarks'] }
const sessionKey = (root: string) => `session:${root.toLowerCase()}`;

/** Opens a project in this window, with the tabs it had: those given, when WinCode reopens a window, or those it had last time. */
export async function openProject(path: string, restore?: { tabs?: string[]; active?: string }) {
  if (!(await settle(unsavedFiles()))) return;
  const project = await attempt(api.invoke('project:open', path));
  if (!project) return;
  for (const d of openDocs()) closeDoc(d.path);
  let session: Partial<Session> = {};
  try { session = JSON.parse(localStorage.getItem(sessionKey(project.root)) ?? '{}'); } catch { /* Start fresh. */ }
  set({
    project, tree: await api.invoke('fs:tree'), dialog: project.trusted ? null : 'trust', groups: [{ tabs: [], active: null }], activeGroup: 0, buildIssues: [], lspIssues: {}, previewIssues: [], lintIssues: {}, reports: [], tests: null, coverage: [], testError: '', console: [],
    running: null, recording: false, profile: null, paused: null, selection: null, navigator: 'project', breakpoints: session.breakpoints ?? [], bookmarks: session.bookmarks ?? [], activity: 'Ready', canvasOpen: previews(project), destination: defaultDestination(project),
    session: null, exactSession: null, sessionIssues: project.framework?.warnings ?? [],
    preview: { ...get().preview, selected: 0, selectable: false, accessibility: false, language: '', ios: savedIOS(project.root) },
  });
  void refreshGit();
  if (project.framework) void refreshEmulators();
  if (project.trusted) await ready(project);
  void api.invoke('debug:setBreakpoints', get().breakpoints);
  const tabs = restore?.tabs ?? session.groups?.[0]?.tabs ?? [];
  const active = restore?.active ?? session.groups?.[0]?.active ?? null;
  await reopen(tabs);
  const tab = active && get().groups[0].tabs.includes(active) ? active : tabs.length ? get().groups[0].tabs.at(-1) : defaultFile();
  if (tab) { if (isFile(tab)) void openFile(tab); else openTab(tab); }
}

/** Opens tabs again quietly, leaving out files deleted or moved since. */
async function reopen(tabs: string[]) {
  for (const t of tabs) {
    if (t === 'settings:') { if (get().project?.projectFile) openTab(t); continue; }
    if (!isFile(t)) continue;
    try {
      if (custom.test(t)) { await api.invoke('fs:stat', t); openTab(t); }
      else openTab((await ensureDoc(t)).path);
    } catch { /* Gone since. */ }
  }
}

/** Reopens the project this window had when WinCode last closed. */
export async function restoreWindow() {
  const r = await api.invoke('window:restore').catch(() => null);
  if (r) await openProject(r.project, r);
}
async function ready(_project: Project) {
  await Promise.all([startLanguageServer(), resetPreview()]);
}
export async function trustProject() {
  const project = await attempt(api.invoke('project:trust'));
  if (!project) return;
  set({ project: { ...project }, dialog: null });
  await ready(project);
}
/** SwiftUI, Flutter and React Native projects show their app on the canvas. */
export const previews = (project: Project | null | undefined) => Boolean(project?.usesSwiftUI || project?.framework);
export const simulator = (id: string): Destination => ({ kind: 'simulator', id, name: FRAMES.find((f) => f.id === id)!.name });
/** Where a project runs when no phone is chosen: Flutter and React Native apps on the canvas's phones, SwiftUI apps on a frame. */
export const defaultDestination = (project: Project | null | undefined): Destination => (project?.framework ? PREVIEW : previews(project) ? simulator(FRAMES[0].id) : THIS_PC);

function defaultFile(): string | null {
  const files: string[] = [];
  const walk = (n: NonNullable<ReturnType<typeof get>['tree']>) => { for (const c of n.children ?? []) if (c.dir) walk(c); else files.push(c.path); };
  const tree = get().tree;
  if (tree) walk(tree);
  // Flutter and React Native projects open on their entry point, or else the App component of React Native templates.
  const entry = get().project?.framework?.entry.replace(/\//g, '\\').toLowerCase();
  if (entry) return files.find((f) => f.toLowerCase().endsWith(`\\${entry}`)) ?? files.find((f) => /[\\/]App\.[jt]sx?$/.test(f)) ?? null;
  return files.find((f) => /ContentView\.swift$/.test(f)) ?? files.find((f) => /main\.swift$/.test(f)) ?? files.find((f) => f.endsWith('.swift')) ?? null;
}
export async function closeProject() {
  if (!(await settle(unsavedFiles()))) return;
  for (const d of openDocs()) closeDoc(d.path);
  void api.invoke('project:close');
  set({ project: null, tree: null, groups: [{ tabs: [], active: null }], activeGroup: 0, running: null, paused: null, git: null, dialog: null, session: null, exactSession: null, emulators: {}, sessionIssues: [] });
}
export async function refreshTree() {
  const root = get().project?.root;
  if (!root) return;
  // Files can change while another project is opening; its own tree is loaded separately.
  const tree = await api.invoke('fs:tree').catch(() => null);
  if (tree && get().project?.root === root && tree.path === root) set({ tree });
}
let gitTimer = 0;
export function refreshGit(): Promise<void> {
  clearTimeout(gitTimer);
  return new Promise((resolve) => { gitTimer = window.setTimeout(async () => { if (get().project) set({ git: await api.invoke('git:status').catch(() => null) }); resolve(); }, 150); });
}

// MARK: Build and run

const name = () => get().project?.name ?? '';
function failed(r: BuildReport | undefined) {
  if (r?.status !== 'failed') return false;
  const first = r.issues.find((i) => i.severity === 'error' && i.file);
  set({ navigator: 'issues', navigatorOpen: true });
  if (first) void openFile(first.file!, first.line, first.column);
  return true;
}
async function job<T>(activity: string, f: () => Promise<T>): Promise<T | undefined> {
  if (get().busy) { toast('A build is already running'); return undefined; }
  await attempt(saveAll());
  set({ busy: true, activity });
  try { return await attempt(f()); } finally { set({ busy: false }); }
}

export async function build() {
  const r = await job(`Building ${name()}…`, () => api.invoke('build:build'));
  if (!r) { set({ activity: 'Ready' }); return; }
  set({ activity: r.status === 'succeeded' ? 'Build Succeeded' : r.status === 'cancelled' ? 'Build Cancelled' : 'Build Failed' });
  failed(r);
}
export async function clean() {
  const r = await job(`Cleaning ${name()}…`, () => api.invoke('build:clean'));
  set({ activity: r?.status === 'succeeded' ? 'Clean Finished' : 'Clean Failed' });
}

export const runArgs = (): string[] => { try { return JSON.parse(localStorage.getItem(`args:${get().project?.root}`) ?? '[]'); } catch { return []; } };
export const debugEnabled = () => localStorage.getItem(`debug:${get().project?.root}`) !== 'false';

export async function runApp() {
  const { project, destination } = get();
  if (!project) return;
  if (destination.kind === 'cloud') { set({ dialog: 'cloud' }); return; }
  if (project.framework) { await runFramework(project); return; }
  if (get().running) await stopApp();
  set({ console: [], debugOpen: true, debugTab: 'console', stats: [] });
  const r = await job(`Building ${project.name}…`, () => api.invoke('build:run', debugEnabled(), runArgs()));
  if (!r || r.status !== 'succeeded') { set({ activity: r?.status === 'cancelled' ? 'Build Cancelled' : 'Build Failed' }); failed(r); return; }
  if (!project.usesSwiftUI) return;
  // SwiftUI apps run in the preview engine, on the canvas and any connected phone.
  set({ running: { name: project.name, debug: false, preview: true, pid: 0 }, canvasOpen: true, activity: `Running ${project.name} on ${destination.name}` });
  await api.invoke('preview:send', { type: 'restart' });
  configure({ selected: 'app', selectable: false, accessibility: false });
  if (destination.kind === 'device') await previewOnDevice(destination.id);
}

// MARK: Flutter and React Native

const live = (s: SessionInfo | null): s is SessionInfo => Boolean(s && s.state !== 'stopped' && s.state !== 'failed');
/** Why a phone cannot run this project yet, or null when it can. */
export function phoneProblem(project: Project, device: Device): string | null {
  if (!project.framework && device.platform === 'android') return 'Swift apps run on iPhones. Choose an iPhone, or a Flutter or React Native project for Android.';
  if (!project.framework && !project.projectFile && !project.usesSwiftUI) return 'This project has no iPhone app to install.';
  if (device.platform === 'android' && device.state === 'unauthorized') return `Allow USB debugging on ${device.name}: unlock it and tap Allow.`;
  if (device.platform === 'android' && device.state !== 'ready') return `${device.name} isn’t ready. Unlock it and connect it again.`;
  return null;
}

// MARK: Running on a phone

const deployLive = () => get().deploy?.state === 'running';

/** Builds, installs and launches the app on a phone, with each step in the Run on Device window. */
export async function runOnPhone(deviceId: string, o?: { prebuild?: boolean; ipa?: string }) {
  const project = get().project;
  const device = get().devices.find((d) => d.id === deviceId);
  if (!project || !device) { toast('That phone is no longer connected', true); return; }
  const problem = phoneProblem(project, device);
  if (problem) { toast(problem, true); return; }
  await attempt(saveAll());
  set({ console: [], debugOpen: true, debugTab: 'console', dialog: 'deploy' });
  const run = await attempt(api.invoke('deploy:run', deviceId, o));
  if (run) showDeploy(run);
}

/** Installs an .ipa the person picks on an iPhone. */
export async function installIpaOn(deviceId: string) {
  const ipa = await attempt(api.invoke('deploy:pickIpa'));
  if (ipa) await runOnPhone(deviceId, { ipa });
}

function showDeploy(run: DeployRun) {
  const current = get().deploy;
  // Events from a replaced run arrive after the new one has started.
  if (current && current.id !== run.id && current.state === 'running' && run.startedAt < current.startedAt) return;
  const step = run.steps.find((s) => s.status === 'running');
  const activity = run.state === 'running'
    ? step?.id === 'logs' ? `Running ${name()} on ${run.deviceName}` : `${step?.label ?? 'Starting'}… · ${run.deviceName}`
    : run.state === 'done' ? (run.message?.split('. ')[0] ?? `Finished on ${run.deviceName}`) : run.state === 'failed' ? `Run on ${run.deviceName} Failed` : `Stopped on ${run.deviceName}`;
  set({ deploy: run, activity, ...(run.sessionId ? {} : { running: run.state === 'running' ? { name: name(), debug: false, preview: false, pid: 0 } : live(get().session) ? get().running : null }) });
  // Flutter's own session reports its failure.
  if (run.state === 'failed' && current?.state === 'running' && !run.sessionId && get().dialog !== 'deploy') toast(run.message ?? 'The run failed', true);
}
/** The emulator the Android phone runs on, when the canvas shows Android in exact mode. */
function exactAvd(): string | null {
  const { previewPlatform, emulator, destination } = get();
  return destination.kind === 'simulator' && emulator && previewPlatform !== 'ios' ? emulator : null;
}
const shownPlatforms = (): PreviewPlatform[] => { const p = get().previewPlatform; return p === 'both' ? ['ios', 'android'] : [p]; };

async function runFramework(project: Project) {
  const { destination } = get();
  if (destination.kind === 'device') { await runOnPhone(destination.id); return; }
  await attempt(saveAll());
  set({ console: [], debugOpen: true, debugTab: 'console', canvasOpen: true });
  const avd = exactAvd();
  // In exact mode the Android phone is the emulator, so only the iPhone, if shown, needs a preview server.
  const platforms = shownPlatforms().filter((p) => !(avd && p === 'android'));
  const current = get().session;
  if (platforms.length) {
    const session = await attempt(api.invoke('session:start', { mode: 'preview', platforms }));
    if (session) showSession(session);
  } else if (live(current)) await attempt(api.invoke('session:stop', current.id));
  if (avd) await runOnEmulator(avd);
  else await stopExact();
}

/** Starts the virtual device, and leaves it running for the next run, as Android Studio does. */
export async function bootEmulator(avd: string) {
  return attempt(api.invoke('emulator:boot', avd));
}

/** Runs the app on the emulator, starting it first if it isn't running. */
async function runOnEmulator(avd: string) {
  const project = get().project;
  const info = project?.framework;
  if (!info) return;
  const state = await bootEmulator(avd);
  if (!state?.serial || get().emulator !== avd) return;
  if (info.framework !== 'flutter') {
    toast(`WinCode can’t install ${frameworkLabel(info.framework)} apps on the Android Emulator yet. It shows Android, and the iPhone preview keeps running.`);
    return;
  }
  if (!info.platforms.includes('android')) {
    toast('This project has no Android app to install on the emulator. Add one with: flutter create --platforms=android .', true);
    return;
  }
  const current = get().exactSession;
  if (live(current) && current.deviceId === state.serial) return;
  const session = await attempt(api.invoke('session:start', { mode: 'device', platforms: ['android'], deviceId: state.serial, deviceName: state.displayName }));
  if (session) showSession(session);
}

async function stopExact() {
  const s = get().exactSession;
  if (live(s)) await attempt(api.invoke('session:stop', s.id));
}

/**
 * After the canvas changes what it shows while the app runs, starts what is missing: a preview server for a platform
 * added, or the app on the emulator. A Flutter preview hot reloads one page per server, so each platform gets one.
 */
export function followCanvas() {
  const { session, exactSession, project } = get();
  if (!project?.framework || !(live(session) || live(exactSession))) return;
  const avd = exactAvd();
  const platforms = shownPlatforms().filter((p) => !(avd && p === 'android'));
  const previewing = live(session) && session.mode === 'preview' ? session : null;
  const missing = platforms.some((p) => !previewing || (previewing.urls ? !previewing.urls[p] : !previewing.platforms.includes(p)));
  if (missing) { void runApp(); return; }
  if (avd && !(live(exactSession) && get().emulators[avd]?.serial === exactSession.deviceId)) void runOnEmulator(avd);
  if (!avd) void stopExact();
}

/** Applies saved changes to the running app. A full restart also resets its state. */
export async function hotReload(full: boolean) {
  const sessions = [get().session, get().exactSession].filter(live);
  if (!sessions.length) { await runApp(); return; }
  const running = sessions.filter((s) => s.state === 'running');
  if (!running.length) return;
  await attempt(saveAll());
  await Promise.all(running.map((s) => attempt(api.invoke('session:reload', s.id, full))));
}
export const canReload = () => [get().session, get().exactSession].some((s) => Boolean(s && s.state === 'running' && s.supportsReload));
/** An app run on the Android Emulator for exact mode, rather than on a phone that is plugged in. */
const onEmulator = (s: SessionInfo) => s.mode === 'device' && Boolean(s.deviceId?.startsWith('emulator-')) && !get().devices.some((d) => d.id === s.deviceId && get().destination.id === d.id);

function showSession(s: SessionInfo) {
  if (onEmulator(s)) { showExact(s); return; }
  const current = get().session;
  // Events from a session that was replaced arrive after the new one has started.
  if (current && current.id !== s.id && live(current) && s.startedAt < current.startedAt) return;
  const where = s.mode === 'device' ? s.deviceName ?? 'phone' : 'Preview';
  const activity = {
    starting: s.message ?? `Starting ${name()}…`,
    reloading: s.message ?? `Reloading ${name()}…`,
    running: s.reloadMs !== undefined ? `Running ${name()} on ${where} · reloaded in ${s.reloadMs} ms` : `Running ${name()} on ${where}`,
    stopped: `Finished running ${name()}`,
    failed: `${name()} stopped: ${s.message ?? 'see the console'}`,
  }[s.state];
  set({ session: s, activity, running: live(s) || live(get().exactSession) ? { name: name(), debug: false, preview: false, pid: 0 } : null });
  if (s.state === 'failed' && current?.state !== 'failed') {
    toast(s.message ?? `${name()} stopped`, true);
    if (get().sessionIssues.some((i) => i.severity === 'error')) set({ navigator: 'issues', navigatorOpen: true });
  }
}

/** The app on the emulator, beside the iPhone preview: the Activity viewer speaks for whichever changed last. */
function showExact(s: SessionInfo) {
  const current = get().exactSession;
  if (current && current.id !== s.id && live(current) && s.startedAt < current.startedAt) return;
  const where = s.deviceName ?? 'Android Emulator';
  const activity = {
    starting: s.message ?? `Installing ${name()} on ${where}…`,
    reloading: s.message ?? `Reloading ${name()}…`,
    running: s.reloadMs !== undefined ? `Running ${name()} on ${where} · reloaded in ${s.reloadMs} ms` : `Running ${name()} on ${where}`,
    stopped: `Finished running ${name()} on ${where}`,
    failed: `${name()} stopped: ${s.message ?? 'see the console'}`,
  }[s.state];
  const preview = get().session;
  set({ exactSession: s, activity, running: live(s) || live(preview) ? { name: name(), debug: false, preview: false, pid: 0 } : null });
  if (s.state === 'failed' && current?.state !== 'failed') toast(s.message ?? `${name()} stopped on ${where}`, true);
}

/** Keeps a release build in the Organizer. */
export async function archive() {
  const r = await job(`Archiving ${name()}…`, () => api.invoke('build:archive'));
  if (r?.status === 'succeeded') set({ activity: 'Archive Succeeded', dialog: 'organizer' });
  else { set({ activity: r?.status === 'cancelled' ? 'Build Cancelled' : 'Archive Failed' }); failed(r); }
}

/** Records where time goes: in the compiled program, or in the preview engine for SwiftUI apps. */
export async function toggleProfile() {
  const { project, recording, running } = get();
  if (!project) return;
  if (recording) {
    if (project.usesSwiftUI) void api.invoke('preview:send', { type: 'profile', on: false });
    else { set({ activity: 'Reading Samples…' }); await api.invoke('profile:stop'); }
    return;
  }
  if (project.usesSwiftUI) {
    if (!running) await runApp();
    if (!get().running) return;
    await api.invoke('preview:send', { type: 'profile', on: true });
  } else {
    if (running) await stopApp();
    set({ console: [], debugOpen: true, debugTab: 'console', stats: [], recording: true });
    const r = await job(`Building ${project.name} for Profiling…`, () => api.invoke('build:profile', runArgs()));
    if (r?.status !== 'succeeded') { set({ recording: false, activity: r?.status === 'cancelled' ? 'Build Cancelled' : 'Build Failed' }); failed(r); return; }
  }
  set({ recording: true, navigator: 'debug', navigatorOpen: true, activity: `Recording ${project.name}…` });
}

/** Phones waiting for a QR scan show it in the toolbar popover. */
export const qr: { show: ((message: string) => void) | null } = { show: null };
export async function previewOnDevice(id: string) {
  const device = get().devices.find((d) => d.id === id);
  if (!device) { toast('That device is no longer connected', true); return; }
  const r = await attempt(api.invoke('devices:launch', id));
  if (!r) return;
  const usb = device.connection === 'usb' ? ' (USB)' : '';
  if (r.opened) { set({ activity: `Running ${name()} on ${device.name}${usb}` }); return; }
  set({ activity: `Waiting for ${device.name}${usb}` });
  qr.show?.(r.message);
}

export async function stopApp() {
  const session = get().session;
  const exact = get().exactSession;
  const run = get().deploy;
  if (run && deployLive()) {
    await attempt(api.invoke('deploy:cancel', run.id));
    if (!live(get().session) && !live(get().exactSession)) return;
  }
  if (live(session) || live(exact)) {
    // The emulator keeps running, as in Android Studio, so the next run needn't boot it again.
    await Promise.all([session, exact].filter(live).map((s) => attempt(api.invoke('session:stop', s.id))));
    return;
  }
  if (get().running?.preview) {
    if (get().recording) void api.invoke('preview:send', { type: 'profile', on: false });
    set({ running: null, activity: `Finished running ${name()}` });
    configure({ selected: 0 });
    return;
  }
  await api.invoke('build:stop');
}

let listing: Promise<void> | null = null;
export const loadTests = () => (listing ??= listTests().finally(() => { listing = null; }));
async function listTests() {
  set({ testError: '' });
  const tests = await api.invoke('test:list', get().settings.coverage).catch((e: Error) => { set({ testError: e.message }); return [] as TestCase[]; });
  set({ tests });
}
export async function runTests(filter?: string) {
  if (get().busy) { toast('Wait for the current build or test to finish'); return; }
  // New or renamed tests have to be listed before their results can be shown.
  if (!get().tests?.length || (filter && !get().tests!.some((t) => t.id.startsWith(filter)))) { set({ activity: 'Building Tests…' }); await loadTests(); }
  if (get().testError) { set({ activity: 'Test Failed' }); return; }
  set((s) => ({ navigator: 'tests', navigatorOpen: true, tests: s.tests?.map((t) => (!filter || t.id.startsWith(filter) ? { ...t, status: 'running', message: undefined } : t)) ?? null }));
  const r = await job(`Testing ${name()}…`, () => api.invoke('test:run', filter, get().settings.coverage));
  set((s) => ({ activity: r?.status === 'succeeded' ? 'Test Succeeded' : 'Test Failed', tests: s.tests?.map((t) => (t.status === 'running' ? { ...t, status: undefined } : t)) ?? null }));
}

// MARK: Debugging

export async function debugStep(command: 'continue' | 'next' | 'stepIn' | 'stepOut' | 'pause') {
  const { paused } = get();
  if (command === 'pause') {
    const t = (await attempt(api.invoke('debug:request', 'threads'))) as { threads: { id: number }[] } | undefined;
    if (t?.threads[0]) await attempt(api.invoke('debug:request', 'pause', { threadId: t.threads[0].id }));
    return;
  }
  if (!paused) return;
  await attempt(api.invoke('debug:request', command, { threadId: paused.threadId }));
}
async function stopped(body: { threadId: number; reason: string; description?: string }) {
  const r = (await api.invoke('debug:request', 'stackTrace', { threadId: body.threadId, levels: 60 }).catch(() => null)) as { stackFrames: any[] } | null;
  const frames: Frame[] = (r?.stackFrames ?? []).map((f) => ({ id: f.id, name: f.name, line: f.line, file: f.source?.path }));
  const root = get().project!.root.toLowerCase();
  // Crashes stop inside the runtime; show the nearest frame in the project.
  const at = Math.max(0, frames.findIndex((f) => f.file?.toLowerCase().startsWith(root)));
  set({ paused: { threadId: body.threadId, frames, frame: at, reason: body.description || body.reason }, navigator: 'debug', navigatorOpen: true, debugOpen: true, activity: `Paused ${name()}` });
  if (frames[at]?.file) void openFile(frames[at].file!, frames[at].line);
}
export function selectFrame(i: number) {
  set((s) => (s.paused ? { paused: { ...s.paused, frame: i } } : s));
  const f = get().paused?.frames[i];
  if (f?.file?.toLowerCase().startsWith(get().project!.root.toLowerCase())) void openFile(f.file, f.line);
}
export async function consoleInput(text: string) {
  log(`${text}\n`, 'input');
  const { paused } = get();
  if (!paused) { await api.invoke('build:input', `${text}\n`); return; }
  const r = (await api.invoke('debug:request', 'evaluate', { expression: text, frameId: paused.frames[paused.frame]?.id, context: 'repl' }).catch((e: Error) => ({ error: e.message }))) as { result?: string; error?: string };
  log(`${(r.error ?? r.result ?? '').trimEnd()}\n`, r.error ? 'error' : 'debugger');
}

function syncBreakpoints() {
  const { breakpoints, breakpointsOn } = get();
  void api.invoke('debug:setBreakpoints', breakpointsOn ? breakpoints : []);
}
export function toggleBreakpoint(file: string, line: number) {
  set((s) => ({ breakpoints: s.breakpoints.some((b) => b.file === file && b.line === line) ? s.breakpoints.filter((b) => b.file !== file || b.line !== line) : [...s.breakpoints, { file, line, enabled: true }] }));
  syncBreakpoints();
}
export function updateBreakpoint(file: string, line: number, patch: { enabled?: boolean; condition?: string }) {
  set((s) => ({ breakpoints: s.breakpoints.map((b) => (b.file === file && b.line === line ? { ...b, ...patch } : b)) }));
  syncBreakpoints();
}
export function toggleAllBreakpoints() { set((s) => ({ breakpointsOn: !s.breakpointsOn })); syncBreakpoints(); }
export function toggleBookmark(file: string, line: number, text: string) {
  set((s) => ({ bookmarks: s.bookmarks.some((b) => b.file === file && b.line === line) ? s.bookmarks.filter((b) => b.file !== file || b.line !== line) : [...s.bookmarks, { file, line, text: text.trim() }] }));
}

export async function updateSettings(patch: Partial<ReturnType<typeof get>['settings']>) {
  set({ settings: await api.invoke('settings:set', patch) });
  applySettings();
}

// MARK: Events

export function setupEvents() {
  api.on('window:state', (window) => set({ window }));
  api.on('build:report', (r) => set((s) => ({ reports: [r, ...s.reports.filter((x) => x.id !== r.id)].slice(0, 50), ...(r.finishedAt && r.kind !== 'clean' ? { buildIssues: r.issues } : {}) })));
  api.on('build:output', ({ id, text }) => set((s) => ({ reports: s.reports.map((r) => (r.id === id ? { ...r, log: r.log + text } : r)) })));
  api.on('run:started', (r) => set({ running: { ...r, preview: false }, activity: `Running ${r.name} on My PC` }));
  api.on('run:output', ({ text, stream }) => {
    // LLDB repeats its setup commands and stop banners, which the UI already shows.
    if (stream === 'debugger' && /^\(lldb\) |^Running |^Breakpoint \d|^\(int\) \$|To get started|^For more information|^-{5}/m.test(text)) return;
    log(text, stream);
  });
  api.on('run:exited', ({ code }) => {
    if (code !== null && code !== 0) log(`Program ended with exit code: ${code}\n`, 'debugger');
    else if (code === 0) log('Program ended with exit code: 0\n', 'debugger');
    set({ running: null, paused: null, activity: `Finished running ${name()}` });
  });
  api.on('run:stats', (x) => set((s) => ({ stats: [...s.stats, x].slice(-40) })));
  api.on('debug:event', ({ event, body }) => {
    if (event === 'stopped') void stopped(body);
    if (event === 'continued') set({ paused: null, activity: `Running ${name()} on My PC` });
  });
  api.on('profile:result', (r) => { if ('error' in r) { set({ recording: false }); toast(r.error, true); } else showProfile(r); });
  api.on('update:state', (update) => set({ update }));
  void api.invoke('update:get').then((update) => set({ update }));
  api.on('crash:saved', (c) => { set((s) => ({ crashes: s.crashes + 1 })); log(`${c.app} crashed: ${c.reason}. The report is in Window › Organizer.\n`, 'error'); });
  api.on('test:coverage', (files) => set((s) => ({ coverage: files.length ? files : s.coverage })));
  api.on('test:update', (t) => set((s) => ({ tests: s.tests?.map((x) => (x.id === t.id ? t : x)) ?? null })));
  api.on('devices:changed', (devices) => set((s) => ({ devices, ...(s.destination.kind === 'device' && !devices.some((d) => d.id === s.destination.id) ? { destination: defaultDestination(s.project) } : {}) })));
  api.on('session:state', showSession);
  api.on('deploy:progress', showDeploy);
  api.on('deploy:output', ({ runId, stream, lines }) => { if (get().deploy?.id === runId || !get().deploy) log(`${lines.join('\n')}\n`, stream, 'deploy'); });
  // Output can arrive before the session's first state, so only a different live session's events are ignored.
  const mine = (id: string) => { const c = get().session; return !c || c.id === id || !live(c) || get().exactSession?.id === id; };
  api.on('session:output', ({ id, stream, lines }) => { if (mine(id)) log(`${lines.join('\n')}\n`, stream, get().project?.framework?.framework === 'flutter' ? 'flutter' : 'metro'); });
  api.on('session:issues', ({ id, issues }) => { if (mine(id)) set({ sessionIssues: [...(get().project?.framework?.warnings ?? []), ...issues] }); });
  void api.invoke('devices:list').then((devices) => set({ devices }));

  let structural = 0;
  api.on('fs:changed', ({ paths }) => {
    for (const p of paths) void reloadDoc(p);
    void refreshGit();
    clearTimeout(structural);
    structural = window.setTimeout(async () => {
      const before = JSON.stringify(get().tree);
      await refreshTree();
      const changed = before !== JSON.stringify(get().tree);
      if (changed && get().project?.trusted) {
        const project = await api.invoke('project:refresh').catch(() => null);
        // Installing packages can settle a framework warning.
        if (project) set((s) => ({ project, sessionIssues: [...(project.framework?.warnings ?? []), ...s.sessionIssues.filter((i) => !s.project?.framework?.warnings.includes(i))] }));
      }
      if (changed || paths.some((p) => /\.xcassets\\/.test(p)) || paths.some((p) => p.endsWith('.swift') && !openDocs().some((d) => d.path === p))) void resetPreview();
    }, 250);
  });

  // Persist layout and per-project session.
  let last = '';
  useStore.subscribe((s) => {
    if (!s.project) return;
    const session = JSON.stringify({ groups: s.groups, breakpoints: s.breakpoints, bookmarks: s.bookmarks });
    if (session !== last) { last = session; localStorage.setItem(sessionKey(s.project.root), session); }
  });
  // The window's tabs, for the next launch to reopen.
  let remembered = '';
  let timer = 0;
  useStore.subscribe((s) => {
    if (!s.project) return;
    const g = s.groups[s.activeGroup] ?? s.groups[0];
    const tabs = [...new Set(s.groups.flatMap((x) => x.tabs))].filter((t) => isFile(t) || t === 'settings:');
    const key = JSON.stringify([tabs, g.active]);
    if (key === remembered) return;
    remembered = key;
    clearTimeout(timer);
    timer = window.setTimeout(() => void api.invoke('window:remember', tabs, g.active ?? undefined).catch(() => {}), 300);
  });
}

export const issueCounts = (s: Parameters<typeof allIssues>[0]) => { const l = allIssues(s); return { errors: l.filter((i) => i.severity === 'error').length, warnings: l.filter((i) => i.severity === 'warning').length }; };
export { baseName };
