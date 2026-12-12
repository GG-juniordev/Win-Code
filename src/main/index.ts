import { existsSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { copyFile, readFile, stat, writeFile } from 'node:fs/promises';
import { basename, dirname, join, normalize, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { app, BrowserWindow, dialog, ipcMain, nativeTheme, net, protocol, safeStorage, screen, shell, type IpcMainInvokeEvent } from 'electron';
import * as pty from 'node-pty';
import QRCode from 'qrcode';
import type { Api, Channel, Events } from '@shared/ipc';
import { DEFAULT_SETTINGS, type RecentProject, type Settings, type WindowRestore } from '@shared/types';
import { Builder } from './services/build';
import { GitHubActions } from './services/cloud';
import { Framed } from './services/dap';
import { Extensions } from './services/extensions';
import { DeviceManager } from './services/devices';
import { FrameworkEngine } from './services/frameworks/engine';
import { flutterSdk, nodeSdk } from './services/frameworks/sdk';
import { Git } from './services/git';
import { XcodeProject } from './services/pbxproj';
import { PreviewServer } from './services/previewServer';
import { ProcessHost } from './services/process/processHost';
import { appIcon } from './services/simulator/appIcon';
import { ViewportHost } from './services/simulator/viewportHost';
import { EmulatorManager } from './services/simulator/emulator';
import { locate, Organizer } from './services/organizer';
import { killTree, Toolchain } from './services/toolchain';
import { Tools } from './services/tools';
import { Updates } from './services/updates';
import { createProject, isApp, Workspace } from './services/workspace';
import { projectKindAt } from './services/recent';
import { Scaffolder } from './services/scaffold';
import { IconMaker } from './services/icons/iconMaker';
import { connectTo, pairByCode, QrPairing } from './services/deploy/android';
import { AppStoreConnect, checkKey } from './services/deploy/appStoreConnect';
import { installCloudflared, installLibimobiledevice, installPymobiledevice3 } from './services/deploy/ios';
import { DeployManager } from './services/deploy/runner';
import { SigningStore } from './services/deploy/signing';

// The UI is served from its own origin so module workers, WASM and CSP behave as on the web.
protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, codeCache: true } }]);

if (process.env.WINCODE_USER_DATA) app.setPath('userData', process.env.WINCODE_USER_DATA);

/** A window as it was when WinCode last closed, so the next launch reopens it. */
interface SavedWindow { project?: string; bounds?: Electron.Rectangle; maximized?: boolean; tabs?: string[]; active?: string }
interface Saved { settings: Settings; recent: RecentProject[]; trusted: string[]; previewToken?: string; bounds?: Electron.Rectangle; windows?: SavedWindow[] }
// userData lives in %APPDATA%, apart from the installed app, so updates keep it.
const storePath = join(app.getPath('userData'), 'wincode.json');
const saved: Saved = { settings: DEFAULT_SETTINGS, recent: [], trusted: [] };
try { const s = JSON.parse(readFileSync(storePath, 'utf8')); Object.assign(saved, s, { settings: { ...DEFAULT_SETTINGS, ...s.settings } }); } catch { /* First launch. */ }
/** Writes the whole file to a temporary name first, so a crash or update mid-write cannot leave half a file. */
/** Only the first WinCode process writes: a second one, quitting at once, would write back what it read. */
let primary = false;
const save = () => {
  if (!primary) return;
  saved.windows = quitting || windows.size === 0 ? saved.windows : [...windows.values()].map((w) => w.record);
  const temp = `${storePath}.tmp`;
  writeFileSync(temp, JSON.stringify(saved, null, 2));
  renameSync(temp, storePath);
};
let saveTimer: NodeJS.Timeout | null = null;
const saveSoon = () => { if (saveTimer) clearTimeout(saveTimer); saveTimer = setTimeout(() => { saveTimer = null; save(); }, 400); };

/** Set while WinCode quits, so the windows closing on the way out are reopened next time. */
let quitting = false;
let quitTimer: NodeJS.Timeout | null = null;
/** Records every open window, then keeps that record while they close. A window that refuses to close cancels the quit. */
function beginQuit() {
  if (quitting) return;
  save();
  quitting = true;
  if (quitTimer) clearTimeout(quitTimer);
  quitTimer = setTimeout(() => { quitting = false; }, 8000);
  quitTimer.unref();
}

const resources = app.isPackaged ? process.resourcesPath : join(app.getAppPath(), 'resources');
const toolchain = new Toolchain(join(resources, 'swiftui'));

/** Sends an event to every window, for what all of them show: devices, updates. */
const broadcast = <E extends keyof Events>(event: E, payload: Events[E]) => { for (const w of windows.values()) w.emit(event, payload); };
let lastFocused: ProjectWindow | null = null;
/** The window the phone preview reports to: the one used last. */
const owner = () => (lastFocused && windows.has(lastFocused.id) ? lastFocused : [...windows.values()].at(-1) ?? null);

const preview = new PreviewServer({ assets: join(__dirname, '../renderer'), port: 5179, token: saved.previewToken, onLog: (text, error = false) => owner()?.emit('preview:log', { text, error }), onMessage: (m) => owner()?.emit('preview:message', m), onInfo: (i) => broadcast('preview:info', i) });
const devices = new DeviceManager(preview, join(app.getPath('userData'), 'tools'), (d) => broadcast('devices:changed', d), (text) => broadcast('devices:log', { text }));
const toolsDir = join(app.getPath('userData'), 'tools');
const tools = new Tools(toolsDir, toolchain);
/** The App Store Connect key and what WinCode made with it, read once the app is ready, when safeStorage can decrypt. */
let signingStore: SigningStore | null = null;
const signing = () => (signingStore ??= new SigningStore(join(app.getPath('userData'), 'signing.bin'), safeStorage));
/** Android's QR pairing, which one phone at a time scans. */
let pairing: QrPairing | null = null;
/** Links WinCode opens outside: web pages, and the Microsoft Store page of Apple Devices. */
const externalLink = (url: string) => /^https:\/\//.test(url) || url === 'ms-windows-store://pdp/?productid=9NP83LWLPZ9K';
const extensions = new Extensions(join(app.getPath('userData'), 'extensions'));
const updates = new Updates((s) => broadcast('update:state', s), () => saved.settings.autoUpdate);
const scaffolder = new Scaffolder();

/** Where a project path opens from: the folder holding an .xcodeproj, or the folder itself. */
const rootOf = (path: string) => resolve(path.toLowerCase().endsWith('.xcodeproj') ? dirname(path) : path).toLowerCase();

/**
 * One WinCode window and everything it runs: its project, editor files, builds, Flutter and Metro, phone screens,
 * terminals and language server. Each has its own job object, so closing a window ends its processes and no others.
 */
class ProjectWindow {
  readonly window: BrowserWindow;
  readonly id: number;
  readonly emit = <E extends keyof Events>(event: E, payload: Events[E]) => { if (!this.window.isDestroyed()) this.window.webContents.send(event, payload); };
  readonly workspace: Workspace;
  readonly builder: Builder;
  readonly organizer: Organizer;
  readonly git: Git;
  readonly cloud: GitHubActions;
  /** Flutter, Metro and Gradle run here, in a job object that ends them if the window or WinCode does. */
  readonly processes: ProcessHost;
  readonly frameworks: FrameworkEngine;
  /** Simulated phone screens on the canvas, for Flutter and React Native previews. */
  readonly viewports: ViewportHost;
  /** Android Emulator virtual devices for exact mode, started in the window's job object. */
  readonly emulators: EmulatorManager;
  /** The app icon editor's image and settings. */
  readonly icons: IconMaker;
  /** Runs on phones: building, signing, installing and launching. */
  readonly deploy: DeployManager;
  lsp: Framed | null = null;
  readonly terminals = new Map<number, pty.IPty>();
  /** What the next launch reopens. Tabs come from the window's page as they change. */
  record: SavedWindow;
  /** Asked for once by the page as it starts. */
  private restore: WindowRestore | null;

  constructor(restore: SavedWindow, bounds: Partial<Electron.Rectangle>) {
    this.record = { ...restore };
    this.restore = restore.project ? { project: restore.project, tabs: restore.tabs, active: restore.active } : null;
    this.window = new BrowserWindow({
      width: 1440, height: 900, ...bounds, minWidth: 900, minHeight: 560, frame: false, show: false, backgroundColor: nativeTheme.shouldUseDarkColors ? '#1F1F24' : '#FFFFFF', title: 'WinCode',
      webPreferences: { preload: join(__dirname, '../preload/index.cjs'), contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: false },
    });
    this.id = this.window.id;
    this.workspace = new Workspace(toolchain, (paths) => { this.emit('fs:changed', { paths }); this.frameworks.filesChanged(paths); });
    this.builder = new Builder(toolchain, this.workspace, this.emit);
    this.organizer = new Organizer(app.getPath('userData'), toolchain, () => this.workspace.project);
    this.builder.organizer = this.organizer;
    this.git = new Git(() => this.workspace.root);
    this.cloud = new GitHubActions(() => { if (!this.workspace.project) throw new Error('No project is open'); return this.workspace.project; });
    this.processes = new ProcessHost((text) => this.emit('run:output', { text, stream: 'debugger' }));
    this.frameworks = new FrameworkEngine(this.processes, this.workspace, this.emit);
    this.viewports = new ViewportHost(() => (this.window.isDestroyed() ? null : this.window), (e) => this.emit('viewport:event', e), join(__dirname, '../preload/viewport.cjs'), async (platform) => {
      const p = this.workspace.project;
      return p?.framework ? appIcon(p, platform) : undefined;
    });

    this.icons = new IconMaker(() => this.workspace.project);
    const flush = (runId: string, stream: 'stdout' | 'stderr', lines: string[]) => this.emit('deploy:output', { runId, stream, lines });
    this.deploy = new DeployManager({
      host: this.processes, project: () => this.workspace.project, devices: () => devices.devices, engine: this.frameworks, cloud: () => this.cloud, tools: toolsDir,
      get signing() { return signing(); },
      emit: (run) => this.emit('deploy:progress', run), output: flush,
    });
    this.emulators = new EmulatorManager(this.processes, (s) => this.emit('emulator:state', s), (f) => this.emit('emulator:frame', f), (text) => this.emit('run:output', { text, stream: 'debugger' }));

    const w = this.window;
    const state = () => this.emit('window:state', { maximized: w.isMaximized(), focused: w.isFocused() });
    for (const e of ['maximize', 'unmaximize', 'focus', 'blur']) w.on(e as 'focus', state);
    w.on('focus', () => { lastFocused = this; });
    const place = () => { if (!w.isDestroyed()) { this.record.maximized = w.isMaximized(); if (!w.isMaximized() && !w.isMinimized()) this.record.bounds = w.getBounds(); saveSoon(); } };
    for (const e of ['resize', 'move', 'maximize', 'unmaximize']) w.on(e as 'resize', place);
    w.once('ready-to-show', () => { if (restore.maximized) w.maximize(); w.show(); });
    // The page can still refuse to close, to ask about unsaved changes, so the window stays listed until it has closed.
    w.on('close', place);
    w.on('closed', () => {
      if (!quitting) {
        // A window closed while others stay open is not reopened next time; the last one is.
        if (windows.size > 1) windows.delete(this.id);
        save();
      }
      windows.delete(this.id);
      if (lastFocused === this) lastFocused = null;
      this.dispose();
    });
    w.webContents.setWindowOpenHandler(({ url }) => { if (/^https:\/\//.test(url)) void shell.openExternal(url); return { action: 'deny' }; });
    w.webContents.on('will-navigate', (e) => e.preventDefault());
    w.webContents.session.setPermissionRequestHandler((_, permission, done) => done(permission === 'clipboard-sanitized-write'));
    if (process.env.ELECTRON_RENDERER_URL) void w.loadURL(process.env.ELECTRON_RENDERER_URL);
    else void w.loadURL('app://wincode/index.html');
  }

  /** What the page reopens as it starts, once: a later reload of the page starts at the welcome screen. */
  takeRestore() { const r = this.restore; this.restore = null; return r; }

  get projectPath() { const p = this.workspace.project; return p ? p.projectFile ?? p.root : undefined; }

  focus() { if (this.window.isMinimized()) this.window.restore(); this.window.focus(); }

  stopLsp() { const c = this.lsp?.child; this.lsp = null; if (c) killTree(c.pid); }
  startLsp(): boolean {
    this.stopLsp();
    const p = this.workspace.project;
    // Dart and TypeScript have language servers of their own; sourcekit-lsp only knows Swift.
    if (!p?.trusted || p.framework) return false;
    const flags = p.kind === 'package'
      ? toolchain.stubFlags().flatMap((f) => ['-Xswiftc', f])
      : ['--default-workspace-type', 'compilationDatabase', '--compilation-db-search-path', '.wincode'];
    const io = new Framed(toolchain.spawn('sourcekit-lsp', flags, p.root));
    io.onMessage = (m) => { if (this.lsp === io) this.emit('lsp:message', m); };
    const gone = (code: number | null) => { if (this.lsp === io) { this.lsp = null; this.emit('lsp:exit', { code }); } };
    io.child.on('exit', gone);
    io.child.on('error', () => gone(null));
    this.lsp = io;
    return true;
  }

  closeProject() {
    this.viewports.closeAll();
    void this.deploy.stopAll();
    void this.frameworks.stopAll().then(() => this.emulators.stopAll());
    this.builder.stop();
    this.stopLsp();
    for (const t of this.terminals.values()) t.kill();
    this.terminals.clear();
    this.workspace.close();
    this.record = { ...this.record, project: undefined, tabs: undefined, active: undefined };
    saveSoon();
  }

  private disposed = false;
  /** Ends everything the window started. Flutter and Metro get a moment to stop cleanly; the job object ends the rest. */
  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.viewports.closeAll();
    this.builder.dispose();
    this.stopLsp();
    for (const t of this.terminals.values()) t.kill();
    this.terminals.clear();
    this.workspace.close();
    this.emulators.dispose();
    void this.deploy.stopAll();
    const end = () => this.processes.dispose();
    if (quitting) end();
    // The emulator saves its state for a quick boot next time if it has a moment to.
    else void Promise.race([this.frameworks.stopAll().then(() => this.emulators.stopAll()), new Promise((r) => setTimeout(r, 12_000))]).finally(end);
  }
}

const windows = new Map<number, ProjectWindow>();
ipcMain.on('wincode-viewport', (e, m) => { for (const w of windows.values()) w.viewports.receive(e, m); });

/** Opens a window, a little below and right of the one in front, as other editors do. */
function openWindow(restore: SavedWindow = {}): ProjectWindow {
  nativeTheme.themeSource = saved.settings.appearance;
  let bounds: Partial<Electron.Rectangle> = restore.bounds ?? {};
  const front = owner();
  if (!restore.bounds && front && !front.window.isDestroyed()) {
    const b = front.window.getBounds();
    const area = screen.getDisplayMatching(b).workArea;
    bounds = { width: b.width, height: b.height, x: Math.min(b.x + 30, area.x + area.width - b.width), y: Math.min(b.y + 30, area.y + area.height - b.height) };
  } else if (!restore.bounds && saved.bounds) bounds = saved.bounds;
  // A display that has gone since last time would put the window out of reach.
  if (bounds.x !== undefined && bounds.y !== undefined && !screen.getAllDisplays().some((d) => { const a = d.workArea; return bounds.x! < a.x + a.width && bounds.x! + (bounds.width ?? 0) > a.x && bounds.y! < a.y + a.height && bounds.y! + 40 > a.y; })) bounds = { width: bounds.width, height: bounds.height };
  const w = new ProjectWindow(restore, bounds);
  windows.set(w.id, w);
  lastFocused = w;
  saveSoon();
  return w;
}

/** The window that has a project open already, if any. */
const windowWith = (path: string) => [...windows.values()].find((w) => w.workspace.project && resolve(w.workspace.project.root).toLowerCase() === rootOf(path));

/** Formatters and linters read configuration from the project, so they wait for trust like builds do. */
const trustedRoot = (w: ProjectWindow) => { if (!w.workspace.project?.trusted) throw new Error('Trust this project first'); return w.workspace.root; };

let nextTerminal = 1;

type Handlers = { [C in Channel]: (w: ProjectWindow, ...args: Parameters<Api[C]>) => ReturnType<Api[C]> | Promise<ReturnType<Api[C]>> };

const handlers: Handlers = {
  'window:minimize': (w) => w.window.minimize(),
  'window:toggleMaximize': (w) => (w.window.isMaximized() ? w.window.unmaximize() : w.window.maximize()),
  'window:close': (w) => w.window.close(),
  'update:get': (w) => updates.get(),
  'update:check': (w) => updates.check(),
  'update:download': (w) => updates.download(),
  'update:install': () => { beginQuit(); updates.install(); },
  'app:quit': () => app.quit(),
  'app:openExternal': (w, url) => { if (externalLink(url)) void shell.openExternal(url); },
  'app:reveal': (w, path) => shell.showItemInFolder(w.workspace.inside(path)),

  'settings:get': (w) => saved.settings,
  'settings:set': (w, patch) => { saved.settings = { ...saved.settings, ...patch }; nativeTheme.themeSource = saved.settings.appearance; save(); return saved.settings; },
  'toolchain:info': (w) => toolchain.info(),

  'project:recent': () => saved.recent.filter((r) => existsSync(r.path)).map((r) => ({ ...r, kind: r.kind ?? projectKindAt(r.path) })),
  'project:forget': (_, path) => { saved.recent = saved.recent.filter((r) => r.path !== path); save(); },
  // Only paths in the recent list, which WinCode itself opened.
  'project:revealRecent': (_, path) => { if (saved.recent.some((r) => r.path === path)) shell.showItemInFolder(path); },
  'project:pick': async (w) => (await dialog.showOpenDialog(w.window, { title: 'Open a Project', properties: ['openDirectory'] })).filePaths[0] ?? null,
  'project:pickFolder': async (w) => (await dialog.showOpenDialog(w.window, { title: 'Choose a Location', properties: ['openDirectory', 'createDirectory'] })).filePaths[0] ?? null,
  'project:open': async (w, path) => {
    // A project open in another window comes to the front there instead.
    const other = windowWith(path);
    if (other && other !== w) { other.focus(); return null; }
    w.closeProject();
    const p = await w.workspace.open(path, false);
    if (saved.trusted.includes(p.root)) { p.trusted = true; await w.workspace.refresh(); }
    const at = p.projectFile ?? p.root;
    saved.recent = [{ path: at, name: p.name, openedAt: Date.now(), kind: p.kind }, ...saved.recent.filter((r) => r.path !== at)].slice(0, 20);
    w.record = { ...w.record, project: at };
    save();
    return p;
  },
  'window:new': (_, path) => {
    const other = path ? windowWith(path) : undefined;
    if (other) other.focus();
    else openWindow(path ? { project: path } : {});
  },
  'window:restore': (w) => w.takeRestore(),
  'window:remember': (w, tabs, active) => { if (!w.workspace.project) return; w.record = { ...w.record, tabs, active }; saveSoon(); },
  'project:scaffold': (w, o) => {
    const path = scaffolder.start(o, (line) => w.emit('scaffold:output', { line }));
    // Projects created here hold only what Flutter's and React Native's own templates write.
    return path.then((p) => { saved.trusted.push(p); save(); return p; });
  },
  'project:cancelScaffold': () => scaffolder.cancel(),
  'project:trust': async (w) => {
    const p = w.workspace.project!;
    p.trusted = true;
    if (!saved.trusted.includes(p.root)) saved.trusted.push(p.root);
    save();
    return w.workspace.refresh();
  },
  'project:refresh': (w) => w.workspace.refresh(),
  'project:close': (w) => w.closeProject(),
  'project:create': async (w, template, name, parent, prefix) => {
    const path = await createProject(template, name, parent, prefix);
    // Projects created here contain only our own template code.
    saved.trusted.push(isApp(template) ? dirname(path) : path);
    save();
    return path;
  },
  'project:settings': async (w) => {
    const p = w.workspace.project;
    return p?.projectFile ? new XcodeProject(await readFile(join(p.projectFile, 'project.pbxproj'), 'utf8'), p.root).settings() : {};
  },
  'project:setSetting': async (w, configuration, key, value) => {
    const p = w.workspace.project;
    if (!p?.projectFile) throw new Error('Only Xcode projects have build settings');
    const file = join(p.projectFile, 'project.pbxproj');
    await writeFile(file, new XcodeProject(await readFile(file, 'utf8'), p.root).withSetting(configuration, key, value));
  },

  'project:dependencies': (w) => w.workspace.dependencies(),

  'tools:list': (w) => tools.list(),
  'tools:install': (w, id) => tools.install(id),
  'tools:remove': (w, id) => tools.remove(id),
  'tools:format': (w, text, path, formatter) => tools.format(text, w.workspace.inside(path), trustedRoot(w), formatter),
  'tools:lint': (w, text, path) => tools.lint(text, w.workspace.inside(path), trustedRoot(w)),
  'extensions:installed': (w) => extensions.installed(),
  'extensions:search': (w, query, category) => extensions.search(query, category),
  'extensions:detail': (w, id) => extensions.detail(id),
  'extensions:install': (w, id) => extensions.install(id),
  'extensions:remove': (w, id) => extensions.remove(id),

  'fs:tree': (w) => w.workspace.tree(),
  'fs:read': (w, path) => w.workspace.read(path),
  'fs:readDataUrl': (w, path) => w.workspace.readDataUrl(path),
  'fs:write': (w, path, content) => w.workspace.write(path, content),
  'fs:create': async (w, path, dir, content) => { await w.workspace.create(path, dir, content); await w.workspace.refresh(); },
  'fs:rename': async (w, from, to) => { await w.workspace.rename(from, to); await w.workspace.refresh(); },
  'fs:trash': async (w, path) => {
    const full = w.workspace.inside(path);
    if (full === w.workspace.root) throw new Error('The project folder cannot be deleted here');
    await shell.trashItem(full);
    await w.workspace.refresh();
  },
  'fs:stat': async (w, path) => { const s = await stat(w.workspace.inside(path)); return { size: s.size, mtime: s.mtimeMs, ctime: s.birthtimeMs }; },
  'fs:catalog': (w, catalog) => w.workspace.catalog(catalog),
  'fs:importImage': async (w, imageset, scale) => {
    const dir = w.workspace.inside(imageset);
    const source = (await dialog.showOpenDialog(w.window, { title: 'Choose an Image', filters: [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'svg', 'pdf'] }], properties: ['openFile'] })).filePaths[0];
    if (!source) return false;
    const contents = join(dir, 'Contents.json');
    const json = JSON.parse(await readFile(contents, 'utf8'));
    const name = basename(source);
    await copyFile(source, join(dir, name));
    const slot = json.images?.find((i: any) => (i.scale ?? '') === scale);
    if (slot) slot.filename = name;
    else (json.images ??= []).push({ idiom: 'universal', filename: name, ...(scale ? { scale } : {}) });
    await writeFile(contents, JSON.stringify(json, null, 2) + '\n');
    return true;
  },
  'search:find': (w, o) => w.workspace.find(o),
  'search:replace': (w, o, r, files) => w.workspace.replace(o, r, files),

  'lsp:stop': (w) => w.stopLsp(),
  'lsp:start': (w) => w.startLsp(),
  'lsp:send': (w, m) => w.lsp?.send(m as object),

  'build:build': (w) => w.builder.build(),
  'build:clean': (w) => w.builder.clean(),
  'build:run': (w, debug, args) => w.builder.run(debug, args),
  'build:profile': (w, args) => w.builder.run(false, args, true),
  'profile:stop': (w) => w.builder.profiler.stop(),
  'build:stop': (w) => w.builder.stop(),
  'build:input': (w, text) => w.builder.input(text),
  'test:list': (w, coverage) => w.builder.listTests(coverage),
  'test:run': (w, filter, coverage) => w.builder.test(filter, coverage),
  'debug:setBreakpoints': (w, b) => w.builder.setBreakpoints(b),
  'debug:request': (w, c, a) => w.builder.debugRequest(c, a ?? {}),

  'pty:start': (w, cols, rows) => {
    const id = nextTerminal++;
    const t = pty.spawn('powershell.exe', ['-NoLogo'], { name: 'xterm-256color', cols, rows, cwd: w.workspace.root, env: toolchain.env as Record<string, string> });
    w.terminals.set(id, t);
    t.onData((data) => w.emit('pty:data', { id, data }));
    t.onExit(() => { w.terminals.delete(id); w.emit('pty:exit', { id }); });
    return id;
  },
  'pty:write': (w, id, data) => w.terminals.get(id)?.write(data),
  'pty:resize': (w, id, cols, rows) => { if (cols > 1 && rows > 1) w.terminals.get(id)?.resize(cols, rows); },
  'pty:kill': (w, id) => w.terminals.get(id)?.kill(),

  'git:status': (w) => w.git.status(),
  'git:init': (w) => w.git.init(),
  'git:stage': (w, p) => w.git.stage(p),
  'git:unstage': (w, p) => w.git.unstage(p),
  'git:discard': (w, p) => w.git.discard(p),
  'git:hunks': (w, p, s) => w.git.hunks(w.workspace.inside(p), s),
  'git:applyHunk': (w, p, h, a) => w.git.applyHunk(w.workspace.inside(p), h, a),
  'git:commit': (w, m) => w.git.commit(m),
  'git:show': (w, p, r) => w.git.show(p, r),
  'git:log': (w, p) => w.git.log(p),
  'git:commitDiff': (w, h) => w.git.commitDiff(h),
  'git:branches': (w) => w.git.branches(),
  'git:checkout': (w, b, c) => w.git.checkout(b, c),
  'git:pull': (w) => w.git.pull(),
  'git:push': (w) => w.git.push(),
  'git:blame': (w, p) => w.git.blame(p),

  'preview:info': (w) => preview.info(),
  'preview:check': (w) => devices.refresh(),
  'preview:resetLink': (w) => { saved.previewToken = preview.resetLink(); save(); },
  'preview:qr': (w, url) => QRCode.toDataURL(url, { margin: 1, width: 360 }),
  'preview:send': (w, m) => { lastFocused = w; preview.send(m); },

  'devices:list': (w) => devices.devices,
  'devices:health': (w) => devices.health(),
  'devices:launch': (w, id) => devices.launch(id),
  'devices:startLog': (w, id) => devices.startLog(id),
  'devices:stopLog': (w) => devices.stopLog(),

  'build:archive': (w) => w.builder.archive(),
  'organizer:list': (w) => w.organizer.list(),
  'organizer:size': (w, id) => w.organizer.size(id),
  'organizer:remove': (w, kind, id) => w.organizer.remove(kind, id),
  'organizer:reveal': async (w, id) => { const a = (await w.organizer.list()).archives.find((x) => x.id === id); if (a) await shell.openPath(a.path); },
  'organizer:importCrash': async (w) => {
    const [file] = (await dialog.showOpenDialog(w.window, { title: 'Import Crash Report', filters: [{ name: 'iPhone crash reports', extensions: ['ips'] }], properties: ['openFile'] })).filePaths;
    return file ? w.organizer.importIps(file) : null;
  },
  'organizer:locate': (w, file) => locate(w.workspace.root, file),

  'cloud:status': (w) => w.cloud.status(),
  'cloud:installWorkflow': (w) => w.cloud.install(),
  'cloud:start': (w, signed) => w.cloud.start(signed),
  'cloud:runs': (w) => w.cloud.runs(),
  'cloud:log': (w, id) => w.cloud.log(id),
  'cloud:download': (w, id) => w.cloud.download(id),

  'framework:info': (w) => w.frameworks.info(),
  'framework:sdk': async (w) => { const f = w.frameworks.info(); return f ? (f.framework === 'flutter' ? flutterSdk() : nodeSdk()) : null; },
  'session:start': (w, o) => w.frameworks.start(o),
  'session:stop': (w, id) => w.frameworks.stop(id),
  'session:reload': (w, id, full) => w.frameworks.reload(id, full),
  'session:list': (w) => w.frameworks.list(),
  'viewport:open': (w, o) => w.viewports.open(o),
  'viewport:place': (w, id, rect, scale) => w.viewports.place(id, rect, scale),
  'viewport:configure': (w, id, patch) => w.viewports.configure(id, patch),
  'viewport:reload': (w, id) => w.viewports.reload(id),
  'viewport:hardware': (w, id, action) => w.viewports.hardware(id, action),
  'viewport:freeze': (w, id, frozen) => w.viewports.freeze(id, frozen),
  'viewport:close': (w, id) => w.viewports.close(id),
  'emulator:status': (w) => w.emulators.status(),
  'emulator:avds': (w) => w.emulators.avds(),
  'emulator:list': (w) => w.emulators.list(),
  'emulator:boot': (w, avd) => w.emulators.boot(avd),
  'emulator:stop': (w, avd) => w.emulators.stop(avd),
  'emulator:mirror': (w, avd, width) => w.emulators.mirror(avd, width),
  'emulator:touch': (w, avd, t) => w.emulators.touch(avd, t),
  'emulator:key': (w, avd, key) => w.emulators.key(avd, key),
  'emulator:type': (w, avd, text) => w.emulators.type(avd, text),
  'emulator:screenshot': (w, avd) => w.emulators.screenshot(avd, app.getPath('desktop')),
  'emulator:settings': (w, avd, s) => w.emulators.settings(avd, { ...s, appId: w.frameworks.info()?.applicationId }),
  'deploy:run': (w, deviceId, o) => w.deploy.start(deviceId, o ?? {}),
  'deploy:cancel': (w, id) => w.deploy.cancel(id),
  'deploy:list': (w) => w.deploy.list(),
  'deploy:action': async (w, id, a) => {
    const run = w.deploy.list().find((r) => r.id === id);
    // Only files and links the run itself offered.
    if (a.kind === 'show-file') { if (run?.actions.some((x) => x.kind === 'show-file' && x.path === a.path)) shell.showItemInFolder(a.path); return; }
    if (a.kind === 'open-url') { if (externalLink(a.url)) void shell.openExternal(a.url); return; }
    await w.deploy.action(id, a);
  },
  'deploy:pickIpa': async (w) => (await dialog.showOpenDialog(w.window, { title: 'Choose an iPhone App', filters: [{ name: 'iPhone apps', extensions: ['ipa'] }], properties: ['openFile'] })).filePaths[0] ?? null,
  'android:pairQr': async (w) => {
    pairing?.cancel();
    const p = new QrPairing((s) => { if (pairing === p) broadcast('android:pairing', s); });
    pairing = p;
    const state = await p.start();
    void devices.refresh();
    return state;
  },
  'android:pairCancel': (w) => { pairing?.cancel(); pairing = null; },
  'android:pairCode': async (w, address, code) => { const s = await pairByCode(address, code); void devices.refresh(); return s; },
  'android:connect': async (w, address) => {
    if (!/^[\w.:[\]-]+:\d+$/.test(address.trim())) throw new Error('Enter the IP address and port the phone shows, such as 192.168.1.20:41235.');
    const r = await connectTo(address.trim());
    void devices.refresh();
    return r;
  },
  'ios:setup': (w) => w.deploy.setup(),
  'ios:installTool': async (w, tool) => {
    if (tool === 'libimobiledevice') await installLibimobiledevice(toolsDir);
    else if (tool === 'cloudflared') await installCloudflared(toolsDir);
    else if (tool === 'pymobiledevice3') await installPymobiledevice3(toolsDir, (line) => w.emit('run:output', { text: `${line}\n`, stream: 'debugger' }));
    else throw new Error('Unknown tool');
    return w.deploy.setup();
  },
  'ios:signingSetup': async (w, issuerId, keyId) => {
    const r = await dialog.showOpenDialog(w.window, { title: 'Choose the App Store Connect Key', filters: [{ name: 'App Store Connect key', extensions: ['p8'] }], properties: ['openFile'] });
    const file = r.filePaths[0];
    if (!file) return null;
    if ((await stat(file)).size > 16_384) throw new Error('This isn’t an App Store Connect key. Choose the AuthKey_….p8 file you downloaded.');
    const key = { issuerId: issuerId.trim(), keyId: keyId.trim(), privateKey: await readFile(file, 'utf8') };
    const problem = checkKey(key);
    if (problem) throw new Error(problem);
    // One small request proves Apple accepts the key before it is kept.
    await new AppStoreConnect(key).request('GET', '/bundleIds?limit=1');
    await signing().setKey(key);
    return signing().status();
  },
  'ios:signingClear': async (w) => { await signing().clear(); return signing().status(); },
  'ios:ota': (w, ipa) => w.deploy.shareOta(ipa, (message) => w.emit('ios:otaEnded', { message })),
  'ios:otaStop': (w) => w.deploy.stopOta(),
  'composer:state': (w) => w.icons.composer(),
  'composer:save': (w, root, data) => w.icons.saveComposer(String(root), new Uint8Array(data)),
  'composer:export': async (w, art, targets) => {
    const result = await w.icons.exportComposed(art, targets);
    // The phones on the canvas go to their home screens, where the new icon is.
    const shown = await w.viewports.refreshIcons(true);
    return { ...result, shown };
  },
  'composer:exportTo': async (w, art) => {
    const r = await dialog.showOpenDialog(w.window, { title: 'Choose a Folder for the Icons', properties: ['openDirectory', 'createDirectory'] });
    const folder = r.filePaths[0];
    return folder ? { ...(await w.icons.exportComposedTo(folder, art)), shown: false, folder } : null;
  },
  'file:saveAs': async (w, name, data, filters) => {
    if (data.length > 512 * 1024 * 1024) throw new Error('This file is too large to save.');
    const safe = name.replace(/[\\/:*?"<>|]/g, '-').slice(0, 120) || 'Untitled';
    const r = await dialog.showSaveDialog(w.window, { defaultPath: join(app.getPath('downloads'), safe), filters: filters.slice(0, 4) });
    if (r.canceled || !r.filePath) return null;
    await writeFile(r.filePath, data);
    return r.filePath;
  },
};

for (const [channel, handler] of Object.entries(handlers)) {
  ipcMain.handle(channel, async (event: IpcMainInvokeEvent, ...args) => {
    // Only a window's own page may call in; its preview frames and phone screens may not.
    const w = windows.get(BrowserWindow.fromWebContents(event.sender)?.id ?? -1);
    if (!w || event.senderFrame !== w.window.webContents.mainFrame) throw new Error('Not allowed');
    try {
      return { ok: true, value: await (handler as (...a: unknown[]) => unknown)(w, ...args) };
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : String(e) };
    }
  });
}

/** The windows to open at launch: those open when WinCode last closed, whose projects still exist. */
function restoreWindows() {
  const exists = (p: string) => { try { return statSync(p).isDirectory(); } catch { return false; } };
  const previous = (saved.windows ?? []).filter((w) => w.project && exists(w.project));
  // Two windows on one project would fight over its processes.
  const unique = previous.filter((w, i) => previous.findIndex((o) => rootOf(o.project!) === rootOf(w.project!)) === i);
  if (!unique.length) { openWindow({ bounds: saved.windows?.[0]?.bounds ?? saved.bounds, maximized: saved.windows?.[0]?.maximized }); return; }
  for (const w of unique) openWindow(w);
}

if (!app.requestSingleInstanceLock()) app.quit();
else {
  primary = true;
  app.on('second-instance', () => { const w = owner(); if (w) w.focus(); else openWindow(); });
  void app.whenReady().then(async () => {
    const ui = join(__dirname, '../renderer');
    protocol.handle('app', (req) => {
      const file = normalize(join(ui, decodeURIComponent(new URL(req.url).pathname)));
      return file.startsWith(ui + sep) ? net.fetch(pathToFileURL(file).href) : new Response(null, { status: 404 });
    });
    await preview.start();
    if (saved.previewToken !== preview.token) { saved.previewToken = preview.token; save(); }
    devices.start();
    if (process.env.WINCODE_NO_RESTORE) openWindow();
    else restoreWindows();
    updates.start();
  });
  // Quitting, by any route, keeps every open window for next time, as updating does.
  app.on('before-quit', beginQuit);
  app.on('window-all-closed', () => app.quit());
  app.on('will-quit', () => {
    if (saveTimer) clearTimeout(saveTimer);
    quitting = true;
    save();
    updates.stop();
    for (const w of windows.values()) w.dispose();
    scaffolder.cancel();
    devices.stop();
    preview.stop();
  });
}
