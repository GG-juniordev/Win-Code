// The Android Emulator, for exact mode: the Android phone on the canvas runs the real Android system instead of the
// simulated one. WinCode finds the Android SDK and its virtual devices, starts and stops them, and mirrors the screen.

/** What WinCode found of the Android SDK, and what is missing for the emulator to run. */
export interface AndroidSdkStatus {
  /** The SDK folder, if one was found. */
  sdk: string | null;
  emulator: string | null;
  adb: string | null;
  /** Folder holding the virtual devices. */
  avdHome: string;
  /** System images installed, as sdkmanager names them, for creating a virtual device. */
  images: string[];
  /** Whether the PC can run the emulator at full speed: Windows Hypervisor Platform or AEHD. Null when not checked. */
  acceleration: { ok: boolean; detail: string } | null;
  /** The first thing to fix, or null when the emulator can run. */
  problem: 'no-sdk' | 'no-emulator' | 'no-avd' | 'no-acceleration' | null;
}

/** An Android Virtual Device, as Android Studio's Device Manager lists it. */
export interface Avd {
  /** The name the emulator knows it by, such as Pixel_9_API_35. */
  name: string;
  /** As Android Studio shows it, such as "Pixel 9 API 35". */
  displayName: string;
  api: string;
  /** Screen size in pixels, portrait, and density in dpi. */
  width: number;
  height: number;
  density: number;
  /** Google Play, Google APIs or plain Android. */
  tag: string;
  abi: string;
  /** Its configured memory, in megabytes. */
  ram: number;
}

export type EmulatorPhase = 'starting' | 'booting' | 'ready' | 'stopping' | 'stopped' | 'failed';

/** A running emulator, as the canvas shows it. */
export interface EmulatorState {
  avd: string;
  displayName: string;
  phase: EmulatorPhase;
  /** adb's name for it, such as emulator-5554. */
  serial?: string;
  /** What it is doing, or why it stopped. */
  message?: string;
  /** Started by another program, such as Android Studio: WinCode uses it but leaves it running. */
  external?: boolean;
  /** Screen size in pixels, portrait. */
  width: number;
  height: number;
  density: number;
  startedAt: number;
}

/** One picture of the emulator's screen, scaled to the size the canvas draws it. RGBA, row by row. */
export interface EmulatorFrame {
  avd: string;
  width: number;
  height: number;
  /** Quarter turns the picture is rotated by, counterclockwise, as the phone is turned. */
  rotation: 0 | 1 | 2 | 3;
  data: Uint8Array;
}

/** Keys the emulator's hardware buttons and navigation send, as W3C key names the emulator understands. */
export type EmulatorKey = 'GoBack' | 'GoHome' | 'AppSwitch' | 'Power' | 'AudioVolumeUp' | 'AudioVolumeDown' | 'Enter' | 'Backspace' | 'Delete' | 'Tab' | 'Escape' | 'ArrowLeft' | 'ArrowRight' | 'ArrowUp' | 'ArrowDown';

/** A finger on the emulator's screen, as a fraction of the screen as drawn: 0 to 1 across and down. */
export interface EmulatorTouch { phase: 'down' | 'move' | 'up'; x: number; y: number; id?: number }
