// What the IDE, the main process and each device screen's preload say to each other about a simulated phone.
import type { DeviceSpec, Orientation } from './deviceSpecs';
import type { PreviewPlatform } from './frameworks';

export type ColorScheme = 'light' | 'dark';

/** How one simulated phone is set up. The IDE keeps it; the user changes it from the canvas or with Simulator shortcuts. */
export interface ViewportConfig {
  device: string;
  platform: PreviewPlatform;
  orientation: Orientation;
  colorScheme: ColorScheme;
  /** Text size, as the Dynamic Type or Font size setting: 1 is the default. */
  textScale: number;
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
