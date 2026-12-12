import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { copyFile, readFile, stat, writeFile } from 'node:fs/promises';
import { basename, dirname, join, normalize, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { app, BrowserWindow, dialog, ipcMain, nativeTheme, net, protocol, shell } from 'electron';
import * as pty from 'node-pty';
import QRCode from 'qrcode';
import type { Api, Channel, Events } from '@shared/ipc';
import { DEFAULT_SETTINGS, type RecentProject, type Settings } from '@shared/types';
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
import { locate, Organizer } from './services/organizer';
import { killTree, Toolchain } from './services/toolchain';
import { Tools } from './services/tools';
import { Updates } from './services/updates';
import { createProject, isApp, Workspace } from './services/workspace';

// The UI is served from its own origin so module workers, WASM and CSP behave as on the web.
protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, codeCache: true } }]);

if (process.env.WINCODE_USER_DATA) app.setPath('userData', process.env.WINCODE_USER_DATA);

interface Saved { settings: Settings; recent: RecentProject[]; trusted: string[]; previewToken?: string; bounds?: Electron.Rectangle }
const storePath = join(app.getPath('userData'), 'wincode.json');
const saved: Saved = { settings: DEFAULT_SETTINGS, recent: [], trusted: [] };
try { const s = JSON.parse(readFileSync(storePath, 'utf8')); Object.assign(saved, s, { settings: { ...DEFAULT_SETTINGS, ...s.settings } }); } catch { /* First launch. */ }
const save = () => writeFileSync(storePath, JSON.stringify(saved, null, 2));

let window: BrowserWindow | null = null;
const emit = <E extends keyof Events>(event: E, payload: Events[E]) => { if (window && !window.isDestroyed()) window.webContents.send(event, payload); };

const resources = app.isPackaged ? process.resourcesPath : join(app.getAppPath(), 'resources');
const toolchain = new Toolchain(join(resources, 'swiftui'));
const workspace = new Workspace(toolchain, (paths) => { emit('fs:changed', { paths }); frameworks.filesChanged(paths); });
const builder = new Builder(toolchain, workspace, emit);
const organizer = new Organizer(app.getPath('userData'), toolchain, () => workspace.project);
builder.organizer = organizer;
const git = new Git(() => workspace.root);
const cloud = new GitHubActions(() => { if (!workspace.project) throw new Error('No project is open'); return workspace.project; });
const preview = new PreviewServer({ assets: join(__dirname, '../renderer'), port: 5179, token: saved.previewToken, onLog: (text, error = false) => emit('preview:log', { text, error }), onMessage: (m) => emit('preview:message', m), onInfo: (i) => emit('preview:info', i) });
/** Flutter, Metro and Gradle run here, in a job object that ends them if WinCode does. */
const processes = new ProcessHost((text) => emit('run:output', { text, stream: 'debugger' }));
const frameworks = new FrameworkEngine(processes, workspace, emit);
/** Simulated phone screens on the canvas, for Flutter and React Native previews. */
const viewports = new ViewportHost(() => window, (e) => emit('viewport:event', e), join(__dirname, '../preload/viewport.cjs'), async (platform) => {
  const p = workspace.project;
  return p?.framework ? appIcon(p.root, p.framework, platform) : undefined;
});
ipcMain.on('wincode-viewport', viewports.receive);
const devices = new DeviceManager(preview, join(app.getPath('userData'), 'tools'), (d) => emit('devices:changed', d), (text) => emit('devices:log', { text }));

const tools = new Tools(join(app.getPath('userData'), 'tools'), toolchain);
const extensions = new Extensions(join(app.getPath('userData'), 'extensions'));
/** Formatters and linters read configuration from the project, so they wait for trust like builds do. */
const trusted = () => { if (!workspace.project?.trusted) throw new Error('Trust this project first'); return workspace.root; };

const updates = new Updates((s) => emit('update:state', s), () => saved.settings.autoUpdate);

let lsp: Framed | null = null;
function stopLsp() { const c = lsp?.child; lsp = null; if (c) killTree(c.pid); }
function startLsp(): boolean {
  stopLsp();
  const p = workspace.project;
  // Dart and TypeScript have language servers of their own; sourcekit-lsp only knows Swift.
  if (!p?.trusted || p.framework) return false;
  const flags = p.kind === 'package'
    ? toolchain.stubFlags().flatMap((f) => ['-Xswiftc', f])
    : ['--default-workspace-type', 'compilationDatabase', '--compilation-db-search-path', '.wincode'];
  const io = new Framed(toolchain.spawn('sourcekit-lsp', flags, p.root));
  io.onMessage = (m) => { if (lsp === io) emit('lsp:message', m); };
  const gone = (code: number | null) => { if (lsp === io) { lsp = null; emit('lsp:exit', { code }); } };
  io.child.on('exit', gone);
  io.child.on('error', () => gone(null));
  lsp = io;
  return true;
}

const terminals = new Map<number, pty.IPty>();
let nextTerminal = 1;

function closeProject() {
  viewports.closeAll();
  void frameworks.stopAll();
  builder.stop();
  stopLsp();
  for (const t of terminals.values()) t.kill();
  terminals.clear();
  workspace.close();
}

type Handlers = { [C in Channel]: (...args: Parameters<Api[C]>) => ReturnType<Api[C]> | Promise<ReturnType<Api[C]>> };

const handlers: Handlers = {
  'window:minimize': () => window?.minimize(),
  'window:toggleMaximize': () => (window?.isMaximized() ? window.unmaximize() : window?.maximize()),
  'window:close': () => window?.close(),
  'update:get': () => updates.get(),
  'update:check': () => updates.check(),
  'update:download': () => updates.download(),
  'update:install': () => updates.install(),
  'app:openExternal': (url) => { if (/^https:\/\//.test(url)) void shell.openExternal(url); },
  'app:reveal': (path) => shell.showItemInFolder(workspace.inside(path)),

  'settings:get': () => saved.settings,
  'settings:set': (patch) => { saved.settings = { ...saved.settings, ...patch }; nativeTheme.themeSource = saved.settings.appearance; save(); return saved.settings; },
  'toolchain:info': () => toolchain.info(),

  'project:recent': () => saved.recent.filter((r) => existsSync(r.path)),
  'project:pick': async () => (await dialog.showOpenDialog(window!, { title: 'Open a Project', properties: ['openDirectory'] })).filePaths[0] ?? null,
  'project:pickFolder': async () => (await dialog.showOpenDialog(window!, { title: 'Choose a Location', properties: ['openDirectory', 'createDirectory'] })).filePaths[0] ?? null,
  'project:open': async (path) => {
    closeProject();
    const p = await workspace.open(path, false);
    if (saved.trusted.includes(p.root)) { p.trusted = true; await workspace.refresh(); }
    saved.recent = [{ path: p.projectFile ?? p.root, name: p.name, openedAt: Date.now() }, ...saved.recent.filter((r) => r.path !== (p.projectFile ?? p.root))].slice(0, 20);
    save();
    return p;
  },
  'project:trust': async () => {
    const p = workspace.project!;
    p.trusted = true;
    if (!saved.trusted.includes(p.root)) saved.trusted.push(p.root);
    save();
    return workspace.refresh();
  },
  'project:refresh': () => workspace.refresh(),
  'project:close': closeProject,
  'project:create': async (template, name, parent, prefix) => {
    const path = await createProject(template, name, parent, prefix);
    // Projects created here contain only our own template code.
    saved.trusted.push(isApp(template) ? dirname(path) : path);
    save();
    return path;
  },
  'project:settings': async () => {
    const p = workspace.project;
    return p?.projectFile ? new XcodeProject(await readFile(join(p.projectFile, 'project.pbxproj'), 'utf8'), p.root).settings() : {};
  },
  'project:setSetting': async (configuration, key, value) => {
    const p = workspace.project;
    if (!p?.projectFile) throw new Error('Only Xcode projects have build settings');
    const file = join(p.projectFile, 'project.pbxproj');
    await writeFile(file, new XcodeProject(await readFile(file, 'utf8'), p.root).withSetting(configuration, key, value));
  },

  'project:dependencies': () => workspace.dependencies(),

  'tools:list': () => tools.list(),
  'tools:install': (id) => tools.install(id),
  'tools:remove': (id) => tools.remove(id),
  'tools:format': (text, path, formatter) => tools.format(text, workspace.inside(path), trusted(), formatter),
  'tools:lint': (text, path) => tools.lint(text, workspace.inside(path), trusted()),
  'extensions:installed': () => extensions.installed(),
  'extensions:search': (query, category) => extensions.search(query, category),
  'extensions:detail': (id) => extensions.detail(id),
  'extensions:install': (id) => extensions.install(id),
  'extensions:remove': (id) => extensions.remove(id),

  'fs:tree': () => workspace.tree(),
  'fs:read': (path) => workspace.read(path),
  'fs:readDataUrl': (path) => workspace.readDataUrl(path),
  'fs:write': (path, content) => workspace.write(path, content),
  'fs:create': async (path, dir, content) => { await workspace.create(path, dir, content); await workspace.refresh(); },
  'fs:rename': async (from, to) => { await workspace.rename(from, to); await workspace.refresh(); },
  'fs:trash': async (path) => {
    const full = workspace.inside(path);
    if (full === workspace.root) throw new Error('The project folder cannot be deleted here');
    await shell.trashItem(full);
    await workspace.refresh();
  },
  'fs:stat': async (path) => { const s = await stat(workspace.inside(path)); return { size: s.size, mtime: s.mtimeMs, ctime: s.birthtimeMs }; },
  'fs:catalog': (catalog) => workspace.catalog(catalog),
  'fs:importImage': async (imageset, scale) => {
    const dir = workspace.inside(imageset);
    const source = (await dialog.showOpenDialog(window!, { title: 'Choose an Image', filters: [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'svg', 'pdf'] }], properties: ['openFile'] })).filePaths[0];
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
  'search:find': (o) => workspace.find(o),
  'search:replace': (o, r, files) => workspace.replace(o, r, files),

  'lsp:stop': stopLsp,
  'lsp:start': startLsp,
  'lsp:send': (m) => lsp?.send(m as object),

  'build:build': () => builder.build(),
  'build:clean': () => builder.clean(),
  'build:run': (debug, args) => builder.run(debug, args),
  'build:profile': (args) => builder.run(false, args, true),
  'profile:stop': () => builder.profiler.stop(),
  'build:stop': () => builder.stop(),
  'build:input': (text) => builder.input(text),
  'test:list': (coverage) => builder.listTests(coverage),
  'test:run': (filter, coverage) => builder.test(filter, coverage),
  'debug:setBreakpoints': (b) => builder.setBreakpoints(b),
  'debug:request': (c, a) => builder.debugRequest(c, a ?? {}),

  'pty:start': (cols, rows) => {
    const id = nextTerminal++;
    const t = pty.spawn('powershell.exe', ['-NoLogo'], { name: 'xterm-256color', cols, rows, cwd: workspace.root, env: toolchain.env as Record<string, string> });
    terminals.set(id, t);
    t.onData((data) => emit('pty:data', { id, data }));
    t.onExit(() => { terminals.delete(id); emit('pty:exit', { id }); });
    return id;
  },
  'pty:write': (id, data) => terminals.get(id)?.write(data),
  'pty:resize': (id, cols, rows) => { if (cols > 1 && rows > 1) terminals.get(id)?.resize(cols, rows); },
  'pty:kill': (id) => terminals.get(id)?.kill(),

  'git:status': () => git.status(),
  'git:init': () => git.init(),
  'git:stage': (p) => git.stage(p),
  'git:unstage': (p) => git.unstage(p),
  'git:discard': (p) => git.discard(p),
  'git:hunks': (p, s) => git.hunks(workspace.inside(p), s),
  'git:applyHunk': (p, h, a) => git.applyHunk(workspace.inside(p), h, a),
  'git:commit': (m) => git.commit(m),
  'git:show': (p, r) => git.show(p, r),
  'git:log': (p) => git.log(p),
  'git:commitDiff': (h) => git.commitDiff(h),
  'git:branches': () => git.branches(),
  'git:checkout': (b, c) => git.checkout(b, c),
  'git:pull': () => git.pull(),
  'git:push': () => git.push(),
  'git:blame': (p) => git.blame(p),

  'preview:info': () => preview.info(),
  'preview:check': () => devices.refresh(),
  'preview:resetLink': () => { saved.previewToken = preview.resetLink(); save(); },
  'preview:qr': (url) => QRCode.toDataURL(url, { margin: 1, width: 360 }),
  'preview:send': (m) => preview.send(m),

  'devices:list': () => devices.devices,
  'devices:health': () => devices.health(),
  'devices:launch': (id) => devices.launch(id),
  'devices:startLog': (id) => devices.startLog(id),
  'devices:stopLog': () => devices.stopLog(),

  'build:archive': () => builder.archive(),
  'organizer:list': () => organizer.list(),
  'organizer:size': (id) => organizer.size(id),
  'organizer:remove': (kind, id) => organizer.remove(kind, id),
  'organizer:reveal': async (id) => { const a = (await organizer.list()).archives.find((x) => x.id === id); if (a) await shell.openPath(a.path); },
  'organizer:importCrash': async () => {
    const [file] = (await dialog.showOpenDialog(window!, { title: 'Import Crash Report', filters: [{ name: 'iPhone crash reports', extensions: ['ips'] }], properties: ['openFile'] })).filePaths;
    return file ? organizer.importIps(file) : null;
  },
  'organizer:locate': (file) => locate(workspace.root, file),

  'cloud:status': () => cloud.status(),
  'cloud:installWorkflow': () => cloud.install(),
  'cloud:start': (signed) => cloud.start(signed),
  'cloud:runs': () => cloud.runs(),
  'cloud:log': (id) => cloud.log(id),
  'cloud:download': (id) => cloud.download(id),

  'framework:info': () => frameworks.info(),
  'framework:sdk': async () => { const f = frameworks.info(); return f ? (f.framework === 'flutter' ? flutterSdk() : nodeSdk()) : null; },
  'session:start': (o) => frameworks.start(o),
  'session:stop': (id) => frameworks.stop(id),
  'session:reload': (id, full) => frameworks.reload(id, full),
  'session:list': () => frameworks.list(),
  'viewport:open': (o) => viewports.open(o),
  'viewport:place': (id, rect, scale) => viewports.place(id, rect, scale),
  'viewport:configure': (id, patch) => viewports.configure(id, patch),
  'viewport:reload': (id) => viewports.reload(id),
  'viewport:hardware': (id, action) => viewports.hardware(id, action),
  'viewport:freeze': (id, frozen) => viewports.freeze(id, frozen),
  'viewport:close': (id) => viewports.close(id),
};

for (const [channel, handler] of Object.entries(handlers)) {
  ipcMain.handle(channel, async (event, ...args) => {
    // Only the IDE's own page may call in; the embedded preview frame may not.
    if (event.senderFrame !== window?.webContents.mainFrame) throw new Error('Not allowed');
    try {
      return { ok: true, value: await (handler as (...a: unknown[]) => unknown)(...args) };
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : String(e) };
    }
  });
}

function createWindow() {
  nativeTheme.themeSource = saved.settings.appearance;
  window = new BrowserWindow({
    width: 1440, height: 900, ...saved.bounds, minWidth: 900, minHeight: 560, frame: false, show: false, backgroundColor: nativeTheme.shouldUseDarkColors ? '#1F1F24' : '#FFFFFF', title: 'WinCode',
    webPreferences: { preload: join(__dirname, '../preload/index.cjs'), contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: false },
  });
  const state = () => emit('window:state', { maximized: window!.isMaximized(), focused: window!.isFocused() });
  for (const e of ['maximize', 'unmaximize', 'focus', 'blur']) window.on(e as 'focus', state);
  window.once('ready-to-show', () => window!.show());
  window.on('close', () => { if (!window!.isMaximized()) { saved.bounds = window!.getBounds(); save(); } });
  window.on('closed', () => { viewports.closeAll(); window = null; });
  window.webContents.setWindowOpenHandler(({ url }) => { if (/^https:\/\//.test(url)) void shell.openExternal(url); return { action: 'deny' }; });
  window.webContents.on('will-navigate', (e) => e.preventDefault());
  window.webContents.session.setPermissionRequestHandler((_, permission, done) => done(permission === 'clipboard-sanitized-write'));
  if (process.env.ELECTRON_RENDERER_URL) void window.loadURL(process.env.ELECTRON_RENDERER_URL);
  else void window.loadURL('app://wincode/index.html');
}

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => { if (window?.isMinimized()) window.restore(); window?.focus(); });
  void app.whenReady().then(async () => {
    const ui = join(__dirname, '../renderer');
    protocol.handle('app', (req) => {
      const file = normalize(join(ui, decodeURIComponent(new URL(req.url).pathname)));
      return file.startsWith(ui + sep) ? net.fetch(pathToFileURL(file).href) : new Response(null, { status: 404 });
    });
    await preview.start();
    if (saved.previewToken !== preview.token) { saved.previewToken = preview.token; save(); }
    devices.start();
    createWindow();
    updates.start();
  });
  app.on('window-all-closed', () => app.quit());
  app.on('will-quit', () => { updates.stop(); closeProject(); builder.dispose(); devices.stop(); preview.stop(); processes.dispose(); });
}
