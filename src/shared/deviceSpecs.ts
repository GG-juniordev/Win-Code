// The phones the canvas imitates: screen size in points, safe areas, system bars, keyboard and buttons.
import type { PreviewPlatform } from './frameworks';

export type Orientation = 'portrait' | 'landscape';
export interface Insets { top: number; bottom: number; left: number; right: number }
export interface KeyboardMetrics {
  /** Height of the whole keyboard, which is what apps see as the bottom view inset. */
  height: number;
  /** The predictive text strip at the top, 0 for none. */
  suggestions: number;
  /** Space under the keys: the globe and dictation buttons above the home indicator, or Android's navigation bar. */
  bottom: number;
}
export interface HardwareButton { kind: 'power' | 'volumeUp' | 'volumeDown' | 'action'; side: 'left' | 'right'; top: number; length: number }

export interface DeviceSpec {
  id: string;
  name: string;
  platform: PreviewPlatform;
  /** Screen size in points (iOS) or density-independent pixels (Android), portrait. */
  width: number;
  height: number;
  scale: number;
  /** Corner radius of the screen. */
  radius: number;
  safe: Record<Orientation, Insets>;
  /** iPhone cut-out at the top of the screen, in portrait. */
  island?: { width: number; height: number; top: number };
  /** Android front camera hole, in portrait. */
  punchHole?: { size: number; top: number };
  /** Height of the system status bar, in portrait. */
  statusBar: number;
  /** iPhones without Face ID have a home button below the screen. */
  homeButton: boolean;
  keyboard: Record<Orientation, KeyboardMetrics>;
  buttons: HardwareButton[];
  /** Bezel around the screen, for drawing the device. */
  bezel: number;
  tablet?: boolean;
}

const notchless: Insets = { top: 0, bottom: 0, left: 0, right: 0 };
const proButtons: HardwareButton[] = [
  { kind: 'action', side: 'left', top: 170, length: 32 },
  { kind: 'volumeUp', side: 'left', top: 232, length: 62 },
  { kind: 'volumeDown', side: 'left', top: 310, length: 62 },
  { kind: 'power', side: 'right', top: 260, length: 100 },
];
const island = { width: 126, height: 37, top: 11 };
const iphoneKeyboard: Record<Orientation, KeyboardMetrics> = {
  portrait: { height: 336, suggestions: 45, bottom: 75 },
  landscape: { height: 209, suggestions: 38, bottom: 21 },
};

export const DEVICES: DeviceSpec[] = [
  {
    id: 'iphone16pro', name: 'iPhone 16 Pro', platform: 'ios', width: 402, height: 874, scale: 3, radius: 55, bezel: 14,
    safe: { portrait: { top: 62, bottom: 34, left: 0, right: 0 }, landscape: { top: 0, bottom: 21, left: 62, right: 62 } },
    island, statusBar: 54, homeButton: false, keyboard: iphoneKeyboard, buttons: proButtons,
  },
  {
    id: 'iphone16promax', name: 'iPhone 16 Pro Max', platform: 'ios', width: 440, height: 956, scale: 3, radius: 55, bezel: 14,
    safe: { portrait: { top: 62, bottom: 34, left: 0, right: 0 }, landscape: { top: 0, bottom: 21, left: 62, right: 62 } },
    island, statusBar: 54, homeButton: false, keyboard: { portrait: { height: 346, suggestions: 45, bottom: 75 }, landscape: { height: 209, suggestions: 38, bottom: 21 } }, buttons: proButtons,
  },
  {
    id: 'iphone16', name: 'iPhone 16', platform: 'ios', width: 393, height: 852, scale: 3, radius: 55, bezel: 14,
    safe: { portrait: { top: 59, bottom: 34, left: 0, right: 0 }, landscape: { top: 0, bottom: 21, left: 59, right: 59 } },
    island, statusBar: 54, homeButton: false, keyboard: iphoneKeyboard, buttons: proButtons,
  },
  {
    id: 'iphonese', name: 'iPhone SE (3rd generation)', platform: 'ios', width: 375, height: 667, scale: 2, radius: 0, bezel: 16,
    safe: { portrait: { top: 20, bottom: 0, left: 0, right: 0 }, landscape: notchless },
    statusBar: 20, homeButton: true,
    keyboard: { portrait: { height: 260, suggestions: 44, bottom: 0 }, landscape: { height: 200, suggestions: 38, bottom: 0 } },
    buttons: [{ kind: 'volumeUp', side: 'left', top: 150, length: 46 }, { kind: 'volumeDown', side: 'left', top: 210, length: 46 }, { kind: 'action', side: 'left', top: 100, length: 26 }, { kind: 'power', side: 'right', top: 150, length: 60 }],
  },
  {
    id: 'ipadpro11', name: 'iPad Pro 11-inch', platform: 'ios', width: 834, height: 1210, scale: 2, radius: 30, bezel: 26, tablet: true,
    safe: { portrait: { top: 24, bottom: 20, left: 0, right: 0 }, landscape: { top: 24, bottom: 20, left: 0, right: 0 } },
    statusBar: 24, homeButton: false,
    keyboard: { portrait: { height: 365, suggestions: 55, bottom: 20 }, landscape: { height: 443, suggestions: 55, bottom: 20 } },
    buttons: [{ kind: 'power', side: 'right', top: 40, length: 60 }, { kind: 'volumeUp', side: 'right', top: 140, length: 50 }, { kind: 'volumeDown', side: 'right', top: 200, length: 50 }],
  },
  {
    id: 'pixel9', name: 'Pixel 9', platform: 'android', width: 412, height: 923, scale: 2.625, radius: 44, bezel: 16,
    safe: { portrait: { top: 52, bottom: 24, left: 0, right: 0 }, landscape: { top: 24, bottom: 24, left: 52, right: 0 } },
    punchHole: { size: 22, top: 15 }, statusBar: 52, homeButton: false,
    keyboard: { portrait: { height: 320, suggestions: 48, bottom: 24 }, landscape: { height: 220, suggestions: 40, bottom: 24 } },
    buttons: [{ kind: 'power', side: 'right', top: 210, length: 56 }, { kind: 'volumeUp', side: 'right', top: 300, length: 110 }],
  },
  {
    id: 'galaxys25', name: 'Galaxy S25', platform: 'android', width: 360, height: 780, scale: 3, radius: 40, bezel: 14,
    safe: { portrait: { top: 40, bottom: 24, left: 0, right: 0 }, landscape: { top: 24, bottom: 24, left: 40, right: 0 } },
    punchHole: { size: 18, top: 13 }, statusBar: 40, homeButton: false,
    keyboard: { portrait: { height: 300, suggestions: 44, bottom: 24 }, landscape: { height: 210, suggestions: 38, bottom: 24 } },
    buttons: [{ kind: 'volumeUp', side: 'right', top: 150, length: 100 }, { kind: 'power', side: 'right', top: 270, length: 50 }],
  },
];

export const DEFAULT_DEVICE: Record<PreviewPlatform, string> = { ios: 'iphone16pro', android: 'pixel9' };
export const deviceSpec = (id: string | undefined, platform: PreviewPlatform = 'ios'): DeviceSpec => DEVICES.find((d) => d.id === id && d.platform === platform) ?? DEVICES.find((d) => d.id === DEFAULT_DEVICE[platform])!;
export const devicesFor = (platform: PreviewPlatform) => DEVICES.filter((d) => d.platform === platform);

/** Screen size in points for an orientation. */
export const screenSize = (d: DeviceSpec, o: Orientation) => (o === 'portrait' ? { width: d.width, height: d.height } : { width: d.height, height: d.width });
export const safeArea = (d: DeviceSpec, o: Orientation): Insets => d.safe[o];
/** The bottom inset apps see while the keyboard is up: the keyboard covers the bottom safe area rather than adding to it. */
export const keyboardInset = (d: DeviceSpec, o: Orientation) => d.keyboard[o].height;
