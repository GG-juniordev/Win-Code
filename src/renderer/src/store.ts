// Global IDE state.
import { create } from 'zustand';
import type { Bridge } from '@shared/ipc';
import type { A11yInfo } from '@preview/a11y';
import type { PreviewConfig } from '@shared/previewProtocol';
import type { PreviewPlatform, SessionInfo } from '@shared/frameworks';
import type { Linkable, ViewportConfig } from '@shared/viewport';
import type { AndroidSdkStatus, Avd, EmulatorState } from '@shared/emulator';
import type { DeployRun } from '@shared/deploy';
import { DEFAULT_SETTINGS, type Breakpoint, type BuildReport, type Device, type FileCoverage, type FileNode, type GitStatus, type Issue, type PreviewServerInfo, type ProcessStats, type ProfileResult, type Project, type Settings, type TestCase, type InstalledExtension, type UpdateState } from '@shared/types';

declare global { interface Window { wincode: Bridge } }
export const api = window.wincode;

export const NAVIGATORS = ['project', 'source', 'bookmarks', 'find', 'issues', 'tests', 'debug', 'breakpoints', 'reports'] as const;
export type Navigator = (typeof NAVIGATORS)[number];
export type InspectorTab = 'file' | 'history' | 'help' | 'attributes';
export type Dialog = null | 'new-project' | 'new-file' | 'settings' | 'devices' | 'quick-open' | 'trust' | 'shortcuts' | 'cloud' | 'organizer' | 'update' | 'extensions' | 'scheme' | 'emulator-setup' | 'deploy';

export interface Group { tabs: string[]; active: string | null }
export interface ConsoleLine { text: string; kind: 'stdout' | 'stderr' | 'debugger' | 'event' | 'error' | 'input'; origin?: string }
export interface Frame { id: number; name: string; line: number; file?: string }
export interface Destination { kind: 'mac' | 'simulator' | 'device' | 'cloud'; id: string; name: string }
export interface Bookmark { file: string; line: number; text: string }
export interface Selection { file: string; start: number; end: number; kind: string }

export interface DeviceFrame { id: string; name: string; width: number; height: number; radius: number; top: number; bottom: number; island: boolean }
export const FRAMES: DeviceFrame[] = [
  { id: 'iphone16pro', name: 'iPhone 16 Pro', width: 402, height: 874, radius: 55, top: 62, bottom: 34, island: true },
  { id: 'iphone16promax', name: 'iPhone 16 Pro Max', width: 440, height: 956, radius: 55, top: 62, bottom: 34, island: true },
  { id: 'iphone16', name: 'iPhone 16', width: 393, height: 852, radius: 55, top: 59, bottom: 34, island: true },
  { id: 'iphonese', name: 'iPhone SE (3rd generation)', width: 375, height: 667, radius: 0, top: 20, bottom: 0, island: false },
  { id: 'ipadpro11', name: 'iPad Pro 11-inch', width: 834, height: 1210, radius: 30, top: 24, bottom: 20, island: false },
];
export const THIS_PC: Destination = { kind: 'mac', id: 'pc', name: 'My PC' };
/** Flutter and React Native apps' canvas: the phones it shows are chosen in the store's previewPlatform, viewports and emulator. */
export const PREVIEW: Destination = { kind: 'simulator', id: 'preview', name: 'Preview' };

export interface State {
  project: Project | null;
  tree: FileNode | null;
  settings: Settings;
  window: { maximized: boolean; focused: boolean };

  navigator: Navigator;
  navigatorOpen: boolean;
  inspector: InspectorTab;
  inspectorOpen: boolean;
  debugOpen: boolean;
  debugTab: 'console' | 'terminal';
  canvasOpen: boolean;
  sizes: { left: number; right: number; bottom: number; canvas: number };
  dialog: Dialog;

  groups: Group[];
  activeGroup: number;
  dirty: Record<string, boolean>;
  cursor: { file: string; line: number; column: number } | null;
  selection: Selection | null;
  blame: boolean;

  buildIssues: Issue[];
  lspIssues: Record<string, Issue[]>;
  previewIssues: Issue[];
  lintIssues: Record<string, Issue[]>;
  extensions: InstalledExtension[];
  reports: BuildReport[];
  activity: string;
  busy: boolean;

  tests: TestCase[] | null;
  coverage: FileCoverage[];
  testError: string;
  breakpoints: Breakpoint[];
  breakpointsOn: boolean;
  bookmarks: Bookmark[];

  running: { name: string; debug: boolean; preview: boolean; pid: number } | null;
  paused: { threadId: number; frames: Frame[]; frame: number; reason: string } | null;
  stats: ProcessStats[];
  frames: { fps: number; render: number }[];
  recording: boolean;
  update: UpdateState;
  /** Counts crash reports saved since launch, so the Organizer can refresh. */
  crashes: number;
  /** Element under the pointer in the Accessibility Inspector. */
  spoken: A11yInfo | null;
  profile: ProfileResult | null;
  console: ConsoleLine[];

  destination: Destination;
  devices: Device[];
  server: PreviewServerInfo | null;
  preview: PreviewConfig;
  /** Languages the project has translations for. */
  languages: string[];
  previews: { name: string; file: string }[];
  previewError: string;
  unsupported: string[];
  latency: number | null;
  /** The Flutter or React Native app WinCode is running, in the preview or on a phone. */
  session: SessionInfo | null;
  /** Problems reported by the running session, and the project’s framework warnings. */
  sessionIssues: Issue[];
  /** Which platform the canvas imitates for Flutter and React Native projects. */
  previewPlatform: PreviewPlatform | 'both';
  /** How each simulated phone is set up: device, orientation, appearance and text size. */
  viewports: Record<PreviewPlatform, ViewportConfig>;
  /** Settings the two phones share: changing one phone's changes the other's. The rest are set for each phone. */
  linked: Record<Linkable, boolean>;
  /** The Android Emulator virtual device the Android phone runs on instead of the simulated one: exact mode. */
  emulator: string | null;
  /** The Android SDK as last checked, for offering the emulator or explaining how to set it up. */
  androidSdk: AndroidSdkStatus | null;
  avds: Avd[];
  /** Emulators this window started or uses, by virtual device name. */
  emulators: Record<string, EmulatorState>;
  /** The app running on the emulator in exact mode, beside any preview in `session`. */
  exactSession: SessionInfo | null;
  /** The last run on a physical phone. */
  deploy: DeployRun | null;
  /** What the Devices window shows on its right: a phone, Android pairing or iPhone setup. */
  devicesPane: 'device' | 'pair' | 'iphone';
  /** The Icon Composer covers the window, over the project or the welcome screen. */
  composerOpen: boolean;

  git: GitStatus | null;
  lspReady: boolean;
  toast: { text: string; error: boolean } | null;
  question: (Question & { answer: (a: Answer) => void }) | null;
}

const VIEWPORT_DEFAULTS: Record<PreviewPlatform, ViewportConfig> = {
  ios: { device: 'iphone16pro', platform: 'ios', orientation: 'portrait', colorScheme: 'light', textScale: 1, locale: 'en-US', network: 'wifi', softwareKeyboard: true, showTouches: true },
  android: { device: 'pixel9', platform: 'android', orientation: 'portrait', colorScheme: 'light', textScale: 1, locale: 'en-US', network: 'wifi', softwareKeyboard: true, showTouches: true },
};
function storedViewports(): Record<PreviewPlatform, ViewportConfig> {
  try {
    const s = JSON.parse(localStorage.getItem('viewports') ?? '{}');
    return { ios: { ...VIEWPORT_DEFAULTS.ios, ...s.ios, platform: 'ios' }, android: { ...VIEWPORT_DEFAULTS.android, ...s.android, platform: 'android' } };
  } catch { return VIEWPORT_DEFAULTS; }
}
const LINKED: Record<Linkable, boolean> = { orientation: true, colorScheme: true, textScale: true, locale: true, network: true };
const stored = <T,>(key: string, fallback: T): T => { try { return { ...fallback, ...JSON.parse(localStorage.getItem(key) ?? '{}') }; } catch { return fallback; } };

export const useStore = create<State>(() => ({
  project: null, tree: null, settings: DEFAULT_SETTINGS, window: { maximized: false, focused: true },
  navigator: 'project', navigatorOpen: true, inspector: 'file', inspectorOpen: true, debugOpen: true, debugTab: 'console', canvasOpen: true,
  sizes: stored('sizes', { left: 250, right: 260, bottom: 190, canvas: 420 }), dialog: null,
  groups: [{ tabs: [], active: null }], activeGroup: 0, dirty: {}, cursor: null, selection: null, blame: false,
  buildIssues: [], lspIssues: {}, previewIssues: [], lintIssues: {}, extensions: [], reports: [], activity: 'Ready', busy: false,
  tests: null, coverage: [], testError: '', breakpoints: [], breakpointsOn: true, bookmarks: [],
  running: null, paused: null, stats: [], frames: [], recording: false, update: { status: 'idle', current: '' }, crashes: 0, spoken: null, profile: null, console: [],
  destination: THIS_PC, devices: [], server: null, preview: { ios: 26, selected: 0, colorScheme: 'light', dynamicType: 1, selectable: false, syncState: false, language: '', accessibility: false }, languages: [], previews: [], previewError: '', unsupported: [], latency: null,
  session: null, sessionIssues: [], previewPlatform: (localStorage.getItem('previewPlatform') as PreviewPlatform | 'both' | null) ?? 'ios', viewports: storedViewports(),
  linked: stored('linked', LINKED), emulator: localStorage.getItem('emulator'), androidSdk: null, avds: [], emulators: {}, exactSession: null, deploy: null, devicesPane: 'device', composerOpen: false,
  git: null, lspReady: false, toast: null, question: null,
}));

export const get = useStore.getState;
export const set = useStore.setState;

/** A question shown as a macOS-style alert. */
export interface Question { title: string; message?: string; action: string; /** Second choice, such as Don’t Save. */ other?: string; danger?: boolean }
type Answer = 'action' | 'other' | 'cancel';
let last: Promise<unknown> = Promise.resolve();
/** Questions queue up, so closing several files asks about one at a time. */
export function ask(q: Question): Promise<Answer> {
  const next = last.then(() => new Promise<Answer>((resolve) => {
    set({ question: { ...q, answer: (a) => { set({ question: null }); resolve(a); } } });
  }));
  last = next;
  return next;
}
export const confirmed = async (q: Question) => (await ask(q)) === 'action';

let toastTimer = 0;
export function toast(text: string, error = false) {
  set({ toast: { text, error } });
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => set({ toast: null }), error ? 7000 : 3500);
}
/** Runs an async action, showing failures to the user instead of dropping them. */
export function attempt<T>(p: Promise<T>): Promise<T | undefined> {
  return p.catch((e) => { toast(e instanceof Error ? e.message : String(e), true); return undefined; });
}

export function log(text: string, kind: ConsoleLine['kind'], origin?: string) {
  set((s) => {
    const last = s.console.at(-1);
    if (last && last.kind === kind && last.origin === origin && !last.text.endsWith('\n') && last.text.length < 20_000) return { console: [...s.console.slice(0, -1), { ...last, text: last.text + text }] };
    return { console: [...s.console, { text, kind, origin }].slice(-3000) };
  });
}

// Selectors return stable primitives or stored references, so derived lists are computed by callers.
export const allIssues = (s: Pick<State, 'buildIssues' | 'lspIssues' | 'previewIssues' | 'lintIssues'> & { sessionIssues?: Issue[] }): Issue[] => {
  const live = Object.values(s.lspIssues).flat();
  const covered = new Set(Object.keys(s.lspIssues).map((f) => f.toLowerCase()));
  // The language server is fresher than the last build for files it has checked.
  return [...live, ...s.buildIssues.filter((i) => i.severity !== 'note' && (i.source === 'test' || !(i.file && covered.has(i.file.toLowerCase())))), ...s.previewIssues, ...(s.sessionIssues ?? []), ...Object.values(s.lintIssues).flat()];
};

export const activeTab = (s: State): string | null => s.groups[s.activeGroup]?.active ?? null;
export const isFile = (tab: string | null): tab is string => tab !== null && /^[A-Za-z]:\\/.test(tab);
export const baseName = (p: string) => p.split(/[\\/]/).at(-1) ?? p;
export const dirName = (p: string) => p.replace(/[\\/][^\\/]*$/, '');
