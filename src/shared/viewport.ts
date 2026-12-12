// What the IDE, the main process and each device screen's preload say to each other about a simulated phone.
import type { DeviceSpec, Orientation } from './deviceSpecs';
import type { PreviewPlatform } from './frameworks';

export type ColorScheme = 'light' | 'dark';

/** Network conditions a phone can be put under, as with Xcode's Network Link Conditioner or the emulator's cellular settings. */
export type NetworkProfile = 'wifi' | 'lte' | '3g' | 'edge' | 'offline';
export interface NetworkCondition {
  id: NetworkProfile;
  name: string;
  /** Round trip added to each request, in milliseconds. */
  latency: number;
  /** Bytes per second, -1 for no limit. */
  download: number;
  upload: number;
  offline: boolean;
  /** What the status bar shows instead of Wi-Fi bars. */
  badge: string;
}
export const NETWORKS: NetworkCondition[] = [
  { id: 'wifi', name: 'Wi-Fi', latency: 0, download: -1, upload: -1, offline: false, badge: '' },
  { id: 'lte', name: 'LTE', latency: 50, download: (12 * 1024 * 1024) / 8, upload: (6 * 1024 * 1024) / 8, offline: false, badge: 'LTE' },
  { id: '3g', name: '3G', latency: 300, download: (1.6 * 1024 * 1024) / 8, upload: (768 * 1024) / 8, offline: false, badge: '3G' },
  { id: 'edge', name: 'Edge', latency: 800, download: (240 * 1024) / 8, upload: (200 * 1024) / 8, offline: false, badge: 'E' },
  { id: 'offline', name: 'Offline', latency: 0, download: 0, upload: 0, offline: true, badge: '' },
];
export const network = (id: NetworkProfile | undefined) => NETWORKS.find((n) => n.id === id) ?? NETWORKS[0];

/** Languages a phone can be set to. The first is the default. */
export const LOCALES: [string, string][] = [
  ['en-US', 'English (US)'], ['en-GB', 'English (UK)'], ['fr-FR', 'French'], ['de-DE', 'German'], ['es-ES', 'Spanish'], ['it-IT', 'Italian'],
  ['pt-BR', 'Portuguese (Brazil)'], ['nl-NL', 'Dutch'], ['ja-JP', 'Japanese'], ['zh-Hans-CN', 'Chinese (Simplified)'], ['ko-KR', 'Korean'],
  ['ar-SA', 'Arabic'], ['he-IL', 'Hebrew'], ['hi-IN', 'Hindi'], ['ru-RU', 'Russian'], ['tr-TR', 'Turkish'],
];

/** Settings that both phones can share. Shared, a change to one phone's setting changes the other's. */
export const LINKABLE = ['orientation', 'colorScheme', 'textScale', 'locale', 'network'] as const;
export type Linkable = (typeof LINKABLE)[number];
export const LINKABLE_NAMES: Record<Linkable, string> = { orientation: 'Orientation', colorScheme: 'Appearance', textScale: 'Text Size', locale: 'Language', network: 'Network' };

/** How one simulated phone is set up. The IDE keeps it; the user changes it from the canvas or with Simulator shortcuts. */
export interface ViewportConfig {
  device: string;
  platform: PreviewPlatform;
  orientation: Orientation;
  colorScheme: ColorScheme;
  /** Text size, as the Dynamic Type or Font size setting: 1 is the default. */
  textScale: number;
  /** Language and region, such as fr-FR. Apps restart when it changes, as on a phone. */
  locale: string;
  network: NetworkProfile;
  /** Off means a hardware keyboard is connected, as in Simulator: no keyboard slides up when typing. */
  softwareKeyboard: boolean;
  /** Circles where touches land. */
  showTouches: boolean;
}

export interface ViewportOpen { url: string; config: ViewportConfig; appName: string }
export interface Rect { x: number; y: number; width: number; height: number }

export type HardwareAction = 'power' | 'volumeUp' | 'volumeDown' | 'action' | 'home' | 'back' | 'screenshot' | 'rotateLeft' | 'rotateRight' | 'keyboard';

/** What a simulated phone tells the IDE. */
export type ViewportEvent = { id: string } & (
  | { type: 'config'; config: ViewportConfig }
  | { type: 'status'; asleep: boolean; home: boolean; keyboard: boolean }
  /** A shortcut typed while the phone had focus, for the IDE to run. */
  | { type: 'shortcut'; key: string; code: string; ctrlKey: boolean; altKey: boolean; shiftKey: boolean }
  | { type: 'screenshot'; path: string }
  | { type: 'crashed'; reason: string }
  /** The app asked for a haptic, which the device frame shows as a nudge. */
  | { type: 'haptic' }
);

/** Everything a phone screen's preload needs to draw the system around the app. */
export interface ChromeState {
  spec: DeviceSpec;
  config: ViewportConfig;
  appName: string;
  /** The app's icon as a data URL, for the home screen. */
  icon?: string;
  /** Whether the app is dark at the top and bottom of the screen, so the status bar and home indicator stay readable. */
  dark: { top: boolean; bottom: boolean };
  asleep: boolean;
  home: boolean;
  silent: boolean;
  /** 0 to 16, as on an iPhone. */
  volume: number;
  /** Which hardware button was pressed last, for its on-screen response. */
  pressed?: { button: 'volumeUp' | 'volumeDown' | 'action'; at: number };
}

/** What a phone screen's preload asks the main process to do. */
export type ViewportMessage =
  | { type: 'insert'; text: string }
  | { type: 'key'; key: 'Backspace' | 'Enter' }
  /** Touch points in page coordinates, for gestures with more than one finger. */
  | { type: 'touch'; phase: 'start' | 'move' | 'end'; points: { x: number; y: number }[] }
  | { type: 'home' }
  | { type: 'back' }
  | { type: 'resume' }
  | { type: 'keyboard'; shown: boolean }
  | { type: 'haptic' };
