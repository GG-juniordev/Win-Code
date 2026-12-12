// The simulated phones' measurements and on-screen keyboards.
import { describe, expect, it } from 'vitest';
import { DEVICES, deviceSpec, devicesFor, keyboardInset, safeArea, screenSize, type Orientation } from '@shared/deviceSpecs';
import { keyboardLayout, keyboardModeFor, type KeyboardMode } from '@shared/keyboardLayout';

const overlaps = (a: { x: number; y: number; width: number; height: number }, b: typeof a) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

describe('device specs', () => {
  it('match the screens of the phones they imitate, in pixels', () => {
    const pixels = (id: string, platform: 'ios' | 'android' = 'ios') => { const d = deviceSpec(id, platform); return [Math.round(d.width * d.scale), Math.round(d.height * d.scale)]; };
    expect(pixels('iphone16pro')).toEqual([1206, 2622]);
    expect(pixels('iphone16promax')).toEqual([1320, 2868]);
    expect(pixels('iphone16')).toEqual([1179, 2556]);
    expect(pixels('iphonese')).toEqual([750, 1334]);
    expect(pixels('pixel9', 'android')).toEqual([1082, 2423]);
  });

  it('have unique ids, safe areas for both orientations and buttons on the frame', () => {
    expect(new Set(DEVICES.map((d) => d.id)).size).toBe(DEVICES.length);
    for (const d of DEVICES) {
      for (const o of ['portrait', 'landscape'] as Orientation[]) {
        const s = safeArea(d, o);
        const size = screenSize(d, o);
        expect(s.top + s.bottom).toBeLessThan(size.height / 3);
        expect(keyboardInset(d, o)).toBeLessThan(size.height * 0.75);
        expect(d.keyboard[o].suggestions + d.keyboard[o].bottom).toBeLessThan(d.keyboard[o].height);
      }
      for (const b of d.buttons) expect(b.top + b.length).toBeLessThan(d.height);
      // Face ID iPhones have the Dynamic Island, and the home bar needs room at the bottom.
      if (d.platform === 'ios' && !d.homeButton && !d.tablet) { expect(d.island).toBeDefined(); expect(d.safe.portrait.bottom).toBe(34); }
      if (d.platform === 'android') { expect(d.punchHole).toBeDefined(); expect(d.island).toBeUndefined(); }
    }
  });

  it('turn sideways in landscape', () => {
    const d = deviceSpec('iphone16pro');
    expect(screenSize(d, 'landscape')).toEqual({ width: 874, height: 402 });
    expect(safeArea(d, 'landscape')).toEqual({ top: 0, bottom: 21, left: 62, right: 62 });
  });

  it('fall back to the platform default for unknown or other-platform devices', () => {
    expect(deviceSpec('nope', 'ios').id).toBe('iphone16pro');
    expect(deviceSpec('iphone16pro', 'android').id).toBe('pixel9');
    expect(devicesFor('android').every((d) => d.platform === 'android')).toBe(true);
  });
});

describe('keyboard layout', () => {
  const modes: KeyboardMode[] = ['letters', 'numbers', 'symbols', 'numpad'];

  it('keeps every key on the keyboard, apart from the others', () => {
    for (const d of DEVICES) {
      for (const o of ['portrait', 'landscape'] as Orientation[]) {
        for (const mode of modes) {
          const l = keyboardLayout(d, o, { mode, shift: 'off', enter: '', email: false });
          expect(l.height).toBe(d.keyboard[o].height);
          expect(l.width).toBe(screenSize(d, o).width);
          for (const k of l.keys) {
            expect(k.x, `${d.id} ${o} ${mode} ${k.id}`).toBeGreaterThanOrEqual(0);
            expect(k.x + k.width, `${d.id} ${o} ${mode} ${k.id}`).toBeLessThanOrEqual(l.width + 0.01);
            // The globe and dictation keys sit in the strip under the keys, as on an iPhone.
            expect(k.y + k.height, `${d.id} ${o} ${mode} ${k.id}`).toBeLessThanOrEqual((k.kind === 'globe' || k.kind === 'mic' ? l.height : l.height - l.bottom) + 0.01);
            expect(k.width).toBeGreaterThan(10);
          }
          for (let i = 0; i < l.keys.length; i++) for (let j = i + 1; j < l.keys.length; j++) expect(overlaps(l.keys[i], l.keys[j]), `${d.id} ${o} ${mode} ${l.keys[i].id} ${l.keys[j].id}`).toBe(false);
          expect(new Set(l.keys.map((k) => k.id)).size).toBe(l.keys.length);
        }
      }
    }
  });

  it('has the iPhone letter rows, shift, backspace, 123, space and return', () => {
    const l = keyboardLayout(deviceSpec('iphone16pro'), 'portrait', { mode: 'letters', shift: 'off', enter: '', email: false });
    const ids = l.keys.map((k) => k.id);
    for (const c of 'qwertyuiopasdfghjklzxcvbnm') expect(ids).toContain(`char:${c}`);
    expect(ids).toEqual(expect.arrayContaining(['shift', 'backspace', 'mode:numbers', 'space', 'return']));
    expect(l.keys.find((k) => k.id === 'return')!.label).toBe('return');
    const q = l.keys.find((k) => k.id === 'char:q')!;
    const a = l.keys.find((k) => k.id === 'char:a')!;
    // The middle row is indented by half a key, as on an iPhone.
    expect(a.x).toBeGreaterThan(q.x + q.width / 3);
  });

  it('types capitals with shift, and labels return from the field', () => {
    const spec = deviceSpec('iphone16pro');
    const l = keyboardLayout(spec, 'portrait', { mode: 'letters', shift: 'on', enter: 'go', email: false });
    const h = l.keys.find((k) => k.id === 'char:h')!;
    expect([h.label, h.text]).toEqual(['H', 'H']);
    const enter = l.keys.find((k) => k.id === 'return')!;
    expect(enter.label).toBe('go');
    expect(enter.accent).toBe(true);
    const android = keyboardLayout(deviceSpec('pixel9', 'android'), 'portrait', { mode: 'letters', shift: 'off', enter: 'search', email: false });
    expect(android.keys.find((k) => k.id === 'return')!.label).toBe('⌕');
  });

  it('puts @ and . by the space bar for email fields', () => {
    const l = keyboardLayout(deviceSpec('iphone16pro'), 'portrait', { mode: 'letters', shift: 'off', enter: '', email: true });
    const ids = l.keys.map((k) => k.id);
    expect(ids).toEqual(expect.arrayContaining(['char:@', 'char:.']));
  });

  it('shows a number pad for numeric fields', () => {
    expect(keyboardModeFor('number', '')).toEqual({ mode: 'numpad', email: false });
    expect(keyboardModeFor('text', 'decimal').mode).toBe('numpad');
    expect(keyboardModeFor('tel', '').mode).toBe('numpad');
    expect(keyboardModeFor('email', '')).toEqual({ mode: 'letters', email: true });
    expect(keyboardModeFor('text', '')).toEqual({ mode: 'letters', email: false });
    const pad = keyboardLayout(deviceSpec('iphone16pro'), 'portrait', { mode: 'numpad', shift: 'off', enter: '', email: false });
    expect(pad.keys.map((k) => k.label)).toEqual(['1', '2', '3', '4', '5', '6', '7', '8', '9', '.', '0', '⌫']);
  });
});
