// Types shared by the main process, preload bridge and renderer.
import type { FrameworkInfo } from './frameworks';

export type ProjectKind = 'xcodeproj' | 'package' | 'folder' | 'flutter' | 'react-native' | 'expo';

export interface FileNode {
  name: string;
  path: string;
  dir: boolean;
  children?: FileNode[];
}

export interface Target {
  name: string;
  type: 'app' | 'executable' | 'library' | 'test' | 'other';
  /** Source folders or files, absolute. */
  sources: string[];
}

export interface Project {
  root: string;
  name: string;
  kind: ProjectKind;
  /** Path of the .xcodeproj directory, for Xcode projects. */
  projectFile?: string;
  targets: Target[];
  /** True when sources import SwiftUI, so Run uses the preview engine. */
  usesSwiftUI: boolean;
  trusted: boolean;
  /** Flutter and React Native projects. */
  framework?: FrameworkInfo;
}

export interface RecentProject {
  path: string;
  name: string;
  openedAt: number;
  /** What kind of project it is, for its icon on the welcome screen. */
  kind?: ProjectKind;
}

export type TemplateId = 'ios-app' | 'showcase' | 'package' | 'cli';

/** What a window reopens as it starts: the project it had open when WinCode last closed, and its tabs. */
export interface WindowRestore { project: string; tabs?: string[]; active?: string }

/** Flutter and React Native projects, which their own tools create. */
export type ScaffoldTemplate = 'flutter-empty' | 'flutter-counter' | 'flutter-tabs' | 'expo-blank' | 'expo-tabs' | 'react-native';
export interface ScaffoldOptions {
  template: ScaffoldTemplate;
  name: string;
  /** Reverse domain such as com.example, which with the name makes the bundle ID and Android application ID. */
  organization: string;
  parent: string;
  platforms: ('ios' | 'android')[];
  /** For React Native: TypeScript or JavaScript. */
  language?: 'typescript' | 'javascript';
}

export type Severity = 'error' | 'warning' | 'note';

export interface Issue {
  severity: Severity;
  message: string;
  file?: string;
  line?: number;
  column?: number;
  source: 'build' | 'lsp' | 'preview' | 'lint' | 'test' | 'accessibility';
}

export interface BuildReport {
  id: number;
  kind: 'build' | 'run' | 'test' | 'clean' | 'cloud' | 'archive';
  title: string;
  startedAt: number;
  finishedAt?: number;
  status: 'running' | 'succeeded' | 'failed' | 'cancelled';
  log: string;
  issues: Issue[];
}

export interface FileCoverage {
  path: string;
  covered: number;
  total: number;
  /** How many times each executable line ran. */
  lines: Record<number, number>;
}

export interface TestCase {
  id: string;
  target: string;
  suite: string;
  name: string;
  file?: string;
  line?: number;
  status?: 'passed' | 'failed' | 'running' | 'skipped';
  message?: string;
  duration?: number;
}

export interface Breakpoint {
  file: string;
  line: number;
  enabled: boolean;
  condition?: string;
}

export interface GitFile {
  path: string;
  /** Single-letter index and worktree status from porcelain output. */
  index: string;
  worktree: string;
}

export interface GitStatus {
  isRepo: boolean;
  branch: string;
  ahead: number;
  behind: number;
  files: GitFile[];
}

/** One block of changes in a file, as `git diff` prints it. */
export interface GitHunk { patch: string; /** First changed line in the newer version. */ line: number; added: number; removed: number }

export interface GitCommit {
  hash: string;
  author: string;
  date: number;
  subject: string;
  refs: string;
}

export interface BlameLine {
  line: number;
  hash: string;
  author: string;
  date: number;
  summary: string;
}

export type Platform = 'ios' | 'android';

export interface Device {
  id: string;
  platform: Platform;
  name: string;
  model: string;
  osVersion: string;
  /** `limited`: Windows sees the iPhone, but Apple's device service does not. Previews still work over a network. */
  state: 'ready' | 'unauthorized' | 'offline' | 'untrusted' | 'limited';
  connection: 'usb' | 'wifi';
  tunnel: 'none' | 'active' | 'error';
  tunnelDetail?: string;
}

export interface DriverHealth {
  id: 'server' | 'adb' | 'usbmuxd' | 'hotspot' | 'pymobiledevice3';
  label: string;
  ok: boolean;
  detail: string;
}

/** A network address phones can use to open the preview. */
export interface PreviewNetwork {
  address: string;
  label: string;
  usb: boolean;
  /** Network name shown by Windows, usually the Wi-Fi name. */
  network: string;
  /** Windows network profile: 1 Domain, 2 Private, 4 Public, 0 unknown. */
  profile: number;
  firewall: 'allowed' | 'blocked' | 'no-rule' | 'unknown';
  /** Whether the server answered its own health check at this address. */
  reachable: boolean;
}

export interface PreviewServerInfo {
  port: number;
  /** URL for the desktop canvas; always loopback. */
  localUrl: string;
  /** Phone-reachable URLs, most preferred first. */
  urls: (PreviewNetwork & { url: string })[];
  clients: { id: string; name: string; desktop: boolean; address: string }[];
}

export interface CloudRun {
  id: number;
  title: string;
  status: 'queued' | 'in_progress' | 'completed';
  conclusion: string;
  branch: string;
  createdAt: string;
  url: string;
}

export interface CloudStatus {
  ready: boolean;
  repo?: string;
  workflowInstalled: boolean;
  problem?: string;
}

export interface SearchHit {
  file: string;
  line: number;
  column: number;
  length: number;
  text: string;
}

export interface SearchOptions {
  query: string;
  caseSensitive: boolean;
  regex: boolean;
  wholeWord: boolean;
}

export interface ToolchainInfo {
  found: boolean;
  version: string;
  swift: string;
  lspAvailable: boolean;
  debuggerAvailable: boolean;
  stubsAvailable: boolean;
}

export interface ProcessStats {
  pid: number;
  cpu: number;
  memory: number;
  threads: number;
  /** Bytes read and written per second. Windows counts some network and device traffic here too. */
  read: number;
  write: number;
  connections: { remote: string; state: string }[];
}

export interface UpdateState {
  status: 'idle' | 'checking' | 'none' | 'available' | 'downloading' | 'ready' | 'error';
  current: string;
  version?: string;
  notes?: string;
  date?: string;
  size?: number;
  percent?: number;
  message?: string;
}

export interface Archive { id: string; name: string; kind: 'windows' | 'ios'; createdAt: number; path: string }
export interface SizeReport { total: number; /** Compressed size, for builds that come as one file. */ download?: number; kinds: { name: string; size: number }[]; files: { name: string; size: number }[] }
export interface CrashFrame { name: string; image: string; file?: string; line?: number }
export interface CrashReport {
  id: string;
  app: string;
  version?: string;
  source: 'program' | 'debugger' | 'device';
  createdAt: number;
  device?: string;
  reason: string;
  note?: string;
  threads: { name: string; crashed: boolean; frames: CrashFrame[] }[];
  raw: string;
}

/** One function in a recorded call tree. Weight is its own time, without what it calls. */
export interface ProfileNode { name: string; file?: string; line?: number; weight: number; children: ProfileNode[] }
export interface ProfileResult { name: string; kind: 'program' | 'preview'; unit: 'samples' | 'ms'; seconds: number; /** Samples taken, or screens drawn. */ samples: number; root: ProfileNode }

export type ToolId = 'swiftlint' | 'swiftformat';
export interface ToolState { id: ToolId; version: string; /** Where it is installed, if it is. */ path?: string }
export type SwiftFormatter = 'swift-format' | 'swiftformat' | 'basic';
export interface PrettierOptions { tabWidth: number; semi: boolean; singleQuote: boolean; trailingComma: 'all' | 'es5' | 'none'; printWidth: number }

export interface ExtensionSummary { id: string; name: string; publisher: string; description: string; version: string; downloads: number }
/** `provides` lists the parts WinCode can use; `hasCode` marks extensions whose code it does not run. */
export interface ExtensionDetail extends ExtensionSummary { icon?: string; license?: string; homepage: string; provides: string[]; hasCode: boolean }
export interface ExtensionTheme { id: string; label: string; dark: boolean; colors: Record<string, string>; tokenColors: { scope?: string | string[]; settings?: { foreground?: string } }[] }
export interface InstalledExtension {
  id: string;
  name: string;
  description: string;
  version: string;
  themes: ExtensionTheme[];
  snippets: { language: string; items: Record<string, { prefix?: string | string[]; body?: string | string[]; description?: string }> }[];
  grammars: { language: string; scope: string; grammar: any; extensions: string[] }[];
}

export interface PackageDependency { name: string; url?: string; version?: string }

export interface Settings {
  /** Extensions that were switched off, built-in or installed. */
  disabled: string[];
  prettier: PrettierOptions;
  swiftFormatter: SwiftFormatter;
  inlineIssues: 'all' | 'line' | 'errors';
  appearance: 'dark' | 'light' | 'system';
  theme: string;
  fontSize: number;
  minimap: boolean;
  wordWrap: boolean;
  tabWidth: number;
  formatOnSave: boolean;
  lineNumbers: boolean;
  coverage: boolean;
  autoUpdate: boolean;
}

export const DEFAULT_SETTINGS: Settings = {
  disabled: [],
  prettier: { tabWidth: 2, semi: true, singleQuote: false, trailingComma: 'all', printWidth: 80 },
  swiftFormatter: 'swift-format',
  inlineIssues: 'all',
  appearance: 'dark',
  theme: 'default',
  fontSize: 12,
  minimap: true,
  wordWrap: false,
  tabWidth: 4,
  formatOnSave: false,
  lineNumbers: true,
  coverage: false,
  autoUpdate: true,
};
