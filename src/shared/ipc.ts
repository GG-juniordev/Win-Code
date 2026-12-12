import type {
  Archive, BlameLine, Breakpoint, BuildReport, CloudRun, CloudStatus, CrashReport, Device, DriverHealth, ExtensionDetail, ExtensionSummary, FileCoverage, FileNode, GitCommit, GitHunk, GitStatus,
  InstalledExtension, Issue, PackageDependency, PreviewServerInfo, ProcessStats, ProfileResult, Project, RecentProject, ScaffoldOptions, WindowRestore, SearchHit, SearchOptions, Settings, SizeReport, SwiftFormatter, TemplateId, TestCase, ToolchainInfo, ToolId, ToolState, UpdateState,
} from './types';
import type { ServerToIde, IdeToServer } from './previewProtocol';
import type { FrameworkInfo, SdkInfo, SessionInfo, SessionStart } from './frameworks';
import type { HardwareAction, Rect, ViewportConfig, ViewportEvent, ViewportOpen } from './viewport';
import type { AndroidSdkStatus, Avd, EmulatorFrame, EmulatorKey, EmulatorState, EmulatorTouch } from './emulator';
import type { ComposedArt, ComposerState, IconResult, IconTargetId } from './icons';
import type { DeployAction, DeployRun, IosSetup, OtaLink, PairingState, SigningStatus } from './deploy';

/** Request/response calls from the renderer to the main process. */
export interface Api {
  'window:minimize': () => void;
  'window:toggleMaximize': () => void;
  'window:close': () => void;
  /** Opens another window, empty or with a project. A project open in a window already comes to the front there. */
  'window:new': (project?: string) => void;
  /** What this window reopens as it starts, once. */
  'window:restore': () => WindowRestore | null;
  /** The window's open tabs, for the next launch to reopen. */
  'window:remember': (tabs: string[], active?: string) => void;
  'update:get': () => UpdateState;
  'update:check': () => UpdateState;
  'update:download': () => void;
  'update:install': () => void;
  'app:openExternal': (url: string) => void;
  'app:reveal': (path: string) => void;
  'app:quit': () => void;

  'settings:get': () => Settings;
  'settings:set': (patch: Partial<Settings>) => Settings;
  'toolchain:info': () => ToolchainInfo;

  'project:recent': () => RecentProject[];
  'project:pick': () => string | null;
  'project:pickFolder': () => string | null;
  /** Null when the project is open in another window, which comes to the front instead. */
  'project:open': (path: string) => Project | null;
  'project:forget': (path: string) => void;
  'project:revealRecent': (path: string) => void;
  'project:trust': () => Project;
  'project:refresh': () => Project;
  'project:close': () => void;
  'project:create': (template: TemplateId, name: string, parent: string, bundlePrefix: string) => string;
  /** Creates a Flutter or React Native project with its own tools, and returns its folder. Progress comes as scaffold:output. */
  'project:scaffold': (o: ScaffoldOptions) => string;
  'project:cancelScaffold': () => void;
  'project:settings': () => Record<string, Record<string, string>>;
  'project:setSetting': (configuration: string, key: string, value: string | null) => void;

  'project:dependencies': () => PackageDependency[];

  'tools:list': () => ToolState[];
  'tools:install': (id: ToolId) => ToolState[];
  'tools:remove': (id: ToolId) => ToolState[];
  /** Null when the formatter or linter is not installed. */
  'tools:format': (text: string, path: string, formatter: SwiftFormatter) => string | null;
  'tools:lint': (text: string, path: string) => Issue[] | null;
  'extensions:installed': () => InstalledExtension[];
  'extensions:search': (query: string, category: string) => ExtensionSummary[];
  'extensions:detail': (id: string) => ExtensionDetail;
  'extensions:install': (id: string) => InstalledExtension[];
  'extensions:remove': (id: string) => InstalledExtension[];

  'fs:tree': () => FileNode;
  'fs:read': (path: string) => string;
  'fs:readDataUrl': (path: string) => string;
  'fs:write': (path: string, content: string) => void;
  'fs:create': (path: string, dir: boolean, content?: string) => void;
  'fs:rename': (from: string, to: string) => void;
  'fs:trash': (path: string) => void;
  'fs:stat': (path: string) => { size: number; mtime: number; ctime: number };
  'fs:catalog': (catalog: string) => { name: string; path: string; contents: any }[];
  'fs:importImage': (imageset: string, scale: string) => boolean;
  'search:find': (options: SearchOptions) => SearchHit[];
  'search:replace': (options: SearchOptions, replacement: string, files: string[]) => number;

  'lsp:start': () => boolean;
  'lsp:stop': () => void;
  'lsp:send': (message: unknown) => void;

  'build:build': () => BuildReport;
  'build:clean': () => BuildReport;
  'build:run': (debug: boolean, args: string[]) => BuildReport;
  /** Builds for release, runs without the debugger and records until the program or the recording stops. */
  'build:profile': (args: string[]) => BuildReport;
  'profile:stop': () => void;
  'build:stop': () => void;
  'build:input': (text: string) => void;
  'test:list': (coverage: boolean) => TestCase[];
  'test:run': (filter: string | undefined, coverage: boolean) => BuildReport;

  'debug:setBreakpoints': (breakpoints: Breakpoint[]) => void;
  'debug:request': (command: string, args?: unknown) => unknown;

  'pty:start': (cols: number, rows: number) => number;
  'pty:write': (id: number, data: string) => void;
  'pty:resize': (id: number, cols: number, rows: number) => void;
  'pty:kill': (id: number) => void;

  'git:status': () => GitStatus;
  'git:init': () => void;
  'git:stage': (paths: string[]) => void;
  'git:unstage': (paths: string[]) => void;
  'git:discard': (paths: string[]) => void;
  'git:hunks': (path: string, staged: boolean) => GitHunk[];
  /** Fails when the file changed since the hunk was read. */
  'git:applyHunk': (path: string, patch: string, action: 'stage' | 'unstage' | 'revert') => void;
  'git:commit': (message: string) => void;
  'git:show': (path: string, ref: string) => string;
  'git:log': (path?: string) => GitCommit[];
  'git:commitDiff': (hash: string) => string;
  'git:branches': () => { current: string; local: string[]; remote: string[]; tags: string[]; stashes: string[] };
  'git:checkout': (branch: string, create: boolean) => void;
  'git:pull': () => string;
  'git:push': () => string;
  'git:blame': (path: string) => BlameLine[];

  'preview:info': () => PreviewServerInfo;
  /** Looks at the networks, firewall and USB devices again. */
  'preview:check': () => void;
  'preview:resetLink': () => void;
  'preview:qr': (url: string) => string;
  'preview:send': (message: IdeToServer) => void;

  'devices:list': () => Device[];
  'devices:health': () => DriverHealth[];
  'devices:launch': (id: string) => { opened: boolean; message: string };
  'devices:startLog': (id: string) => void;
  'devices:stopLog': () => void;

  'build:archive': () => BuildReport;
  'organizer:list': () => { archives: Archive[]; crashes: CrashReport[] };
  'organizer:size': (id: string) => SizeReport;
  'organizer:remove': (kind: 'archive' | 'crash', id: string) => void;
  'organizer:reveal': (id: string) => void;
  /** Asks for an .ips file. Null when cancelled. */
  'organizer:importCrash': () => CrashReport | null;
  'organizer:locate': (file: string) => string | null;

  'cloud:status': () => CloudStatus;
  'cloud:installWorkflow': () => string;
  'cloud:start': (signed: boolean) => void;
  'cloud:runs': () => CloudRun[];
  'cloud:log': (id: number) => string;
  'cloud:download': (id: number) => string;

  /** The open project's Flutter or React Native details, or null for other projects. */
  'framework:info': () => FrameworkInfo | null;
  /** Flutter for Flutter projects, Node.js for React Native ones. */
  'framework:sdk': () => SdkInfo | null;
  'session:start': (o: SessionStart) => SessionInfo;
  'session:stop': (id: string) => void;
  /** Hot reload, or hot restart when `full` is true. */
  'session:reload': (id: string, full: boolean) => void;
  'session:list': () => SessionInfo[];

  /** Opens a simulated phone screen showing a preview. Returns its id. */
  'viewport:open': (o: ViewportOpen) => string;
  /** Where the screen sits in the window, and how much the canvas scales it. */
  'viewport:place': (id: string, rect: Rect, scale: number) => void;
  'viewport:configure': (id: string, patch: Partial<ViewportConfig> & { url?: string; appName?: string }) => void;
  'viewport:reload': (id: string) => void;
  /** Presses a hardware button or runs a Simulator command. A screenshot returns where it was saved. */
  'viewport:hardware': (id: string, action: HardwareAction) => string | void;
  /** Hides the screen behind a picture of itself while an IDE menu or dialog covers it. Returns the picture. */
  'viewport:freeze': (id: string, frozen: boolean) => string | null;
  'viewport:close': (id: string) => void;

  /** What WinCode found of the Android SDK, emulator and virtual devices, and what to set up. */
  'emulator:status': () => AndroidSdkStatus;
  'emulator:avds': () => Avd[];
  /** Emulators this window started or uses. */
  'emulator:list': () => EmulatorState[];
  /** Starts a virtual device, or uses it if it runs already. Resolves once Android has booted. */
  'emulator:boot': (avd: string) => EmulatorState;
  'emulator:stop': (avd: string) => void;
  /** Sends the screen at `width` pixels across, as `emulator:frame` events, or stops with 0. */
  'emulator:mirror': (avd: string, width: number) => void;
  'emulator:touch': (avd: string, touch: EmulatorTouch) => void;
  'emulator:key': (avd: string, key: EmulatorKey) => void;
  'emulator:type': (avd: string, text: string) => void;
  /** Saves the screen at full resolution to the desktop. Returns the file. */
  'emulator:screenshot': (avd: string) => string;
  'emulator:settings': (avd: string, settings: Pick<ViewportConfig, 'orientation' | 'colorScheme' | 'textScale' | 'locale' | 'network'>) => void;
  /** The Icon Composer's document for the open project, and the places its icon would go. */
  'composer:state': () => ComposerState;
  /** Keeps the Icon Composer's document, a zipped .icon, with `project` if it is still the open one. */
  'composer:save': (project: string, document: Uint8Array) => void;
  /** Writes a composed icon into the open project. */
  'composer:export': (art: ComposedArt, targets: IconTargetId[]) => IconResult;
  /** Writes every size of a composed icon into a folder the person picks. Null when they cancel. */
  'composer:exportTo': (art: ComposedArt) => (IconResult & { folder: string }) | null;
  /** Saves bytes the renderer made, such as an exported image, where the person chooses. Null when they cancel. */
  'file:saveAs': (name: string, data: Uint8Array, filters: { name: string; extensions: string[] }[]) => string | null;

  /** Builds, installs and launches the open app on a phone. Progress comes as `deploy:progress` events. */
  'deploy:run': (deviceId: string, o?: { prebuild?: boolean; ipa?: string }) => DeployRun;
  'deploy:cancel': (runId: string) => void;
  'deploy:list': () => DeployRun[];
  /** Does what a run offers, such as opening its app in Sideloadly or uninstalling an app that blocks the install. */
  'deploy:action': (runId: string, action: DeployAction) => void;
  /** Asks for an .ipa to install. Null when cancelled. */
  'deploy:pickIpa': () => string | null;
  /** Shows a QR code for Android's "Pair device with QR code". Progress comes as `android:pairing` events. */
  'android:pairQr': () => PairingState;
  'android:pairCancel': () => void;
  /** Pairs with the address and six-digit code from Android's "Pair device with pairing code". */
  'android:pairCode': (address: string, code: string) => PairingState;
  /** Connects to a paired phone at the address its Wireless debugging screen shows. */
  'android:connect': (address: string) => string;
  /** What this PC has of the tools that install apps on iPhones, and whether signing is set up. */
  'ios:setup': () => IosSetup;
  'ios:installTool': (tool: 'libimobiledevice' | 'pymobiledevice3' | 'cloudflared') => IosSetup;
  /** Saves an App Store Connect API key, asking for its .p8 file, after checking Apple accepts it. Null when cancelled. */
  'ios:signingSetup': (issuerId: string, keyId: string) => SigningStatus | null;
  'ios:signingClear': () => SigningStatus;
  /** Shares a signed app over the internet behind a QR code, for 15 minutes or one install. */
  'ios:ota': (ipa: string) => OtaLink;
  'ios:otaStop': () => void;
}

/** Events pushed from the main process to the renderer. */
export interface Events {
  'window:state': { maximized: boolean; focused: boolean };
  'fs:changed': { paths: string[] };
  'lsp:message': unknown;
  'lsp:exit': { code: number | null };
  'build:report': BuildReport;
  'build:output': { id: number; text: string };
  'run:started': { pid: number; debug: boolean; name: string };
  'run:output': { text: string; stream: 'stdout' | 'stderr' | 'debugger' };
  'run:exited': { code: number | null };
  'run:stats': ProcessStats;
  'debug:event': { event: string; body: any };
  'test:update': TestCase;
  'test:coverage': FileCoverage[];
  'crash:saved': CrashReport;
  'update:state': UpdateState;
  'profile:result': ProfileResult | { error: string };
  'pty:data': { id: number; data: string };
  'pty:exit': { id: number };
  'preview:message': ServerToIde;
  'preview:info': PreviewServerInfo;
  'preview:log': { text: string; error: boolean };
  'devices:changed': Device[];
  'devices:log': { text: string };
  'session:state': SessionInfo;
  'session:output': { id: string; stream: 'stdout' | 'stderr'; lines: string[] };
  'session:issues': { id: string; issues: Issue[] };
  'viewport:event': ViewportEvent;
  'emulator:state': EmulatorState;
  'emulator:frame': EmulatorFrame;
  'scaffold:output': { line: string };
  'deploy:progress': DeployRun;
  'deploy:output': { runId: string; stream: 'stdout' | 'stderr'; lines: string[] };
  'android:pairing': PairingState;
  'ios:otaEnded': { message: string };
}

export type Channel = keyof Api;
export type EventName = keyof Events;

export interface Bridge {
  invoke<C extends Channel>(channel: C, ...args: Parameters<Api[C]>): Promise<ReturnType<Api[C]>>;
  on<E extends EventName>(event: E, listener: (payload: Events[E]) => void): () => void;
}
