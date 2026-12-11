// Types for Flutter and React Native projects, shared by the main process and the renderer.
import type { Issue } from './types';

export type Framework = 'flutter' | 'react-native' | 'expo';
export type TargetPlatform = 'ios' | 'android' | 'web' | 'windows' | 'macos' | 'linux';
export type PackageManager = 'npm' | 'pnpm' | 'yarn' | 'bun';

export interface FrameworkDependency { name: string; version: string; dev: boolean }

export interface FrameworkInfo {
  framework: Framework;
  /** Package name: `name` in pubspec.yaml or package.json. */
  name: string;
  /** The app's own version, if it declares one. */
  version?: string;
  /** Platform folders the project has, such as `ios/` and `android/`. */
  platforms: TargetPlatform[];
  /** Versions the project asks for, as written: Dart SDK and Flutter constraints, or React Native and Expo. */
  constraints: { dart?: string; flutter?: string; reactNative?: string; expo?: string; react?: string };
  dependencies: FrameworkDependency[];
  packageManager?: PackageManager;
  /** React Native's New Architecture. */
  newArch?: boolean;
  bundleId?: string;
  applicationId?: string;
  /** File the app starts from, relative to the project root. */
  entry: string;
  /** Expo Router apps keep their screens in `app/`. */
  router?: boolean;
  /** Things that will not work in a preview, such as plugins without a web version. */
  warnings: Issue[];
}

export interface SdkInfo {
  found: boolean;
  version: string;
  /** Folder of the SDK or of the Node.js install. */
  path: string;
  /** Dart for Flutter, npm for Node. */
  companion?: string;
  problem?: string;
}

export type SessionMode = 'preview' | 'device';
export type PreviewPlatform = 'ios' | 'android';

export interface SessionInfo {
  id: string;
  mode: SessionMode;
  framework: Framework;
  state: 'starting' | 'running' | 'reloading' | 'stopped' | 'failed';
  /** Where a preview is served. */
  url?: string;
  /** Where each platform's preview is served, when they have servers of their own. Flutter's web server hot reloads only the page that connected last, so each visible platform gets one. */
  urls?: Partial<Record<PreviewPlatform, string>>;
  /** Platforms a preview imitates. Empty for a device run. */
  platforms: PreviewPlatform[];
  deviceId?: string;
  deviceName?: string;
  startedAt: number;
  /** What the toolchain is doing now, or why it stopped. */
  message?: string;
  supportsReload: boolean;
  /** Time the last reload took. */
  reloadMs?: number;
  /** Goes up each time viewports should load the page again. */
  generation?: number;
}

export interface SessionStart { mode: SessionMode; platforms: PreviewPlatform[]; deviceId?: string; deviceName?: string }

/** Safe areas a viewport passes to the app it shows. */
export interface ViewportInsets { top: number; bottom: number; left: number; right: number }

/** Address of a preview for one viewport. Flutter's entry point and the React Native host page both read these parameters. */
export function previewUrl(base: string, platform: PreviewPlatform, insets: ViewportInsets, extra: Record<string, string | number> = {}): string {
  const url = new URL(base);
  url.searchParams.set('wincode_platform', platform);
  for (const [k, v] of Object.entries({ top: insets.top, bottom: insets.bottom, left: insets.left, right: insets.right, ...extra })) url.searchParams.set(k, String(v));
  return url.href;
}

export const frameworkLabel = (f: Framework) => (f === 'flutter' ? 'Flutter' : f === 'expo' ? 'Expo' : 'React Native');
