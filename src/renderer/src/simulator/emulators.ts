// The IDE's side of exact mode: which Android Emulator virtual devices exist, which run, and the pictures they send.
import type { EmulatorFrame } from '@shared/emulator';
import { api, get, set } from '../store';

const frameListeners = new Map<string, (f: EmulatorFrame) => void>();
/** Calls `f` with each picture of the emulator's screen. Returns a function that stops the calls. */
export function onFrame(avd: string, f: (frame: EmulatorFrame) => void) {
  frameListeners.set(avd, f);
  return () => { if (frameListeners.get(avd) === f) frameListeners.delete(avd); };
}

let checking: Promise<void> | null = null;
/** Looks for the Android SDK and its virtual devices again, as after installing them. */
export function refreshEmulators(): Promise<void> {
  checking ??= Promise.all([api.invoke('emulator:status'), api.invoke('emulator:avds'), api.invoke('emulator:list')])
    .then(([androidSdk, avds, list]) => {
      set({ androidSdk, avds, emulators: Object.fromEntries(list.map((e) => [e.avd, e])) });
      // A virtual device deleted in Android Studio is no longer the one the Android phone runs on.
      const chosen = get().emulator;
      if (chosen && androidSdk.sdk && !avds.some((a) => a.name === chosen)) chooseEmulator(null);
    })
    .catch(() => {})
    .finally(() => { checking = null; });
  return checking;
}

export function setupEmulatorEvents() {
  api.on('emulator:state', (s) => set((st) => ({ emulators: { ...st.emulators, [s.avd]: s } })));
  api.on('emulator:frame', (f) => frameListeners.get(f.avd)?.(f));
}

/** Makes the Android phone on the canvas run on a virtual device, or the simulated phone again with null. */
export function chooseEmulator(avd: string | null) {
  set({ emulator: avd });
  if (avd) localStorage.setItem('emulator', avd);
  else localStorage.removeItem('emulator');
}

export const avdLabel = (avd: string) => get().avds.find((a) => a.name === avd)?.displayName ?? avd.replace(/_/g, ' ');
export const running = (avd: string | null) => { const e = avd ? get().emulators[avd] : undefined; return Boolean(e && !['stopped', 'failed'].includes(e.phase)); };
