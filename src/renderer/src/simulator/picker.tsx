// One list of the phones a Flutter or React Native app previews on. The toolbar's destination menu and the canvas's
// device menu both show it and both change the same state: which platforms the canvas shows, each phone's device, and
// whether the Android phone runs on the Android Emulator.
import { Columns2, MonitorSmartphone, Smartphone, TabletSmartphone } from 'lucide-react';
import { deviceSpec, devicesFor } from '@shared/deviceSpecs';
import type { PreviewPlatform } from '@shared/frameworks';
import { followCanvas } from '../actions';
import { get, PREVIEW, set, type State } from '../store';
import { Icon, type MenuItem } from '../ui';
import { avdLabel, chooseEmulator, refreshEmulators } from './emulators';
import { updateViewport } from './viewports';

const PLATFORM_NAME: Record<PreviewPlatform, string> = { ios: 'iOS', android: 'Android' };

/** Shows iOS, Android or both on the canvas, and previews there. */
export function showPlatforms(p: PreviewPlatform | 'both') {
  localStorage.setItem('previewPlatform', p);
  set({ previewPlatform: p, destination: PREVIEW, canvasOpen: true });
  followCanvas();
}

/** A simulated phone. Android's runs on the simulated phone again, rather than the emulator. */
export function pickSimulated(platform: PreviewPlatform, device: string) {
  updateViewport(platform, { device });
  if (platform === 'android') chooseEmulator(null);
  const shown = get().previewPlatform;
  if (shown !== 'both' && shown !== platform) showPlatforms(platform);
  else { set({ destination: PREVIEW, canvasOpen: true }); followCanvas(); }
}

/** A virtual device of the Android Emulator, for the Android phone: exact mode. */
export function pickEmulator(avd: string) {
  chooseEmulator(avd);
  const shown = get().previewPlatform;
  if (shown === 'ios') showPlatforms('android');
  else { set({ destination: PREVIEW, canvasOpen: true }); followCanvas(); }
}

const shownPlatforms = (s: Pick<State, 'previewPlatform'>): PreviewPlatform[] => (s.previewPlatform === 'both' ? ['ios', 'android'] : [s.previewPlatform]);

/** What the canvas previews on, as the toolbar names it: "iPhone 16 Pro", or "iPhone 16 Pro + Pixel 9". */
export function previewName(s: Pick<State, 'previewPlatform' | 'viewports' | 'emulator'> = get()): string {
  const name = (p: PreviewPlatform) => (p === 'android' && s.emulator ? avdLabel(s.emulator) : deviceSpec(s.viewports[p].device, p).name);
  return shownPlatforms(s).map(name).join(' + ');
}

/** Why the emulator can't be offered, for a menu. */
function emulatorProblem(s: State): string | null {
  if (!s.androidSdk) return 'Looking for the Android SDK…';
  switch (s.androidSdk.problem) {
    case 'no-sdk': return 'Android SDK not installed';
    case 'no-emulator': return 'Android Emulator not installed';
    case 'no-avd': return 'No virtual devices';
    default: return null;
  }
}

/**
 * The phones of one platform, or of both with section titles. `checks` marks the ones in use: in the toolbar only while
 * the destination is the preview, as a phone plugged in is chosen instead.
 */
export function previewItems(o: { only?: PreviewPlatform; titles?: boolean; checks?: boolean } = {}): MenuItem[] {
  const s = get();
  void refreshEmulators();
  const checks = o.checks ?? true;
  const shown = shownPlatforms(s);
  const on = (p: PreviewPlatform) => checks && shown.includes(p);
  const items: MenuItem[] = [];
  for (const p of o.only ? [o.only] : (['ios', 'android'] as const)) {
    if (o.titles) items.push({ title: `${PLATFORM_NAME[p]} Simulators` });
    for (const d of devicesFor(p)) {
      items.push({
        label: d.name, icon: o.titles ? <Icon as={d.tablet ? TabletSmartphone : Smartphone} /> : undefined,
        checked: on(p) && s.viewports[p].device === d.id && !(p === 'android' && s.emulator),
        run: () => pickSimulated(p, d.id),
      });
    }
    if (p === 'android') {
      items.push(o.titles ? { title: 'Android Emulators' } : {});
      const problem = emulatorProblem(s);
      if (problem || !s.avds.length) items.push({ label: problem ?? 'No virtual devices', disabled: true });
      for (const a of problem ? [] : s.avds) {
        const e = s.emulators[a.name];
        const up = e && !['stopped', 'failed'].includes(e.phase);
        items.push({
          label: a.displayName, icon: o.titles ? <Icon as={MonitorSmartphone} /> : undefined, checked: on('android') && s.emulator === a.name, run: () => pickEmulator(a.name),
          note: <span className="flex items-center gap-1.5" style={{ flex: 'none' }}><em className="not-italic text-tertiary">{up ? (e.phase === 'ready' ? 'Running' : 'Starting') : `API ${a.api}`}</em>{up && <i className={`dot ${e.phase === 'ready' ? 'ok' : 'warn'}`} />}</span>,
        });
      }
      if (problem && s.androidSdk) items.push({ label: 'Set Up Android Emulator…', run: () => set({ dialog: 'emulator-setup' }) });
    }
    if (o.titles && p === 'ios') items.push({});
  }
  if (!o.only) {
    items.push({}, { label: 'iOS and Android Side by Side', icon: o.titles ? <Icon as={Columns2} /> : undefined, checked: checks && s.previewPlatform === 'both', run: () => showPlatforms('both') });
  }
  return items;
}
