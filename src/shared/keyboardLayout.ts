// Where each key of the simulated iPhone and Android keyboards goes. The screen's preload draws from this, and tests tap from it.
import type { DeviceSpec, Orientation } from './deviceSpecs';

export type KeyboardMode = 'letters' | 'numbers' | 'symbols' | 'numpad';
export type ShiftState = 'off' | 'on' | 'lock';
export type KeyKind = 'char' | 'shift' | 'backspace' | 'mode' | 'space' | 'return' | 'globe' | 'mic' | 'hide';

export interface Key {
  id: string;
  kind: KeyKind;
  label: string;
  /** Text the key types. */
  text?: string;
  /** Layout the key switches to. */
  mode?: KeyboardMode;
  x: number;
  y: number;
  width: number;
  height: number;
  /** Drawn in the darker colour of keys that do not type. */
  special: boolean;
  /** Drawn in the accent colour, as a return key that says Go or Done. */
  accent: boolean;
}

export interface KeyboardOptions {
  mode: KeyboardMode;
  shift: ShiftState;
  /** What the field's enterkeyhint asks the return key to say. */
  enter?: string;
  /** Email fields put @ and . next to the space bar. */
  email?: boolean;
}

export interface KeyboardLayout { width: number; height: number; suggestions: number; bottom: number; keys: Key[] }

const ENTER_IOS: Record<string, string> = { done: 'done', go: 'go', next: 'next', search: 'search', send: 'send', previous: 'return', enter: 'return' };
const ENTER_ANDROID: Record<string, string> = { done: '✓', go: '→', next: '→', search: '⌕', send: '➤', previous: '←', enter: '⏎' };
const ACCENT = new Set(['done', 'go', 'search', 'send']);

const ROWS: Record<'ios' | 'android', Record<Exclude<KeyboardMode, 'numpad'>, string[]>> = {
  ios: {
    letters: ['qwertyuiop', 'asdfghjkl', 'zxcvbnm'],
    numbers: ['1234567890', '-/:;()$&@"', ".,?!'"],
    symbols: ['[]{}#%^*+=', '_\\|~<>€£¥•', ".,?!'"],
  },
  android: {
    letters: ['qwertyuiop', 'asdfghjkl', 'zxcvbnm'],
    numbers: ['1234567890', '@#$_&-+()/', '*"\':;!?'],
    symbols: ['~`|•√π÷×¶∆', '£¢€¥^°={}\\', '%©®™✓[]'],
  },
};

export function keyboardLayout(spec: DeviceSpec, orientation: Orientation, o: KeyboardOptions): KeyboardLayout {
  const android = spec.platform === 'android';
  const m = spec.keyboard[orientation];
  const width = orientation === 'portrait' ? spec.width : spec.height;
  // Keys stay clear of the rounded corners and the camera in landscape.
  const side = orientation === 'landscape' ? spec.safe.landscape.left : android ? 4 : 3;
  const usable = width - side * 2;
  const gap = android ? 5 : orientation === 'landscape' ? 5 : 6;
  const vgap = android ? 10 : orientation === 'landscape' ? 7 : 12;
  const top = m.suggestions + (android ? 8 : 8);
  const area = m.height - m.suggestions - m.bottom - 12;
  const keys: Key[] = [];
  const add = (k: Omit<Key, 'special' | 'accent'> & Partial<Pick<Key, 'special' | 'accent'>>) => keys.push({ special: false, accent: false, ...k });

  if (o.mode === 'numpad') {
    const h = (m.height - m.bottom - 12 - 3 * vgap) / 4;
    const w = (usable - 2 * gap) / 3;
    const labels = ['1', '2', '3', '4', '5', '6', '7', '8', '9', android ? ',' : '.', '0', '⌫'];
    labels.forEach((label, i) => {
      const x = side + (i % 3) * (w + gap);
      const y = 8 + Math.floor(i / 3) * (h + vgap);
      if (label === '⌫') add({ id: 'backspace', kind: 'backspace', label, x, y, width: w, height: h, special: true });
      else add({ id: `char:${label}`, kind: 'char', label, text: label, x, y, width: w, height: h });
    });
    return { width, height: m.height, suggestions: 0, bottom: m.bottom, keys };
  }

  const h = (area - 3 * vgap) / 4;
  const unit = (usable - 9 * gap) / 10;
  const rowY = (r: number) => top + r * (h + vgap);
  const rows = ROWS[android ? 'android' : 'ios'][o.mode];
  const upper = o.mode === 'letters' && o.shift !== 'off';
  const char = (c: string, x: number, y: number, w: number) => {
    const t = upper ? c.toUpperCase() : c;
    add({ id: `char:${c}`, kind: 'char', label: t, text: t, x, y, width: w, height: h });
  };

  // Top row: ten keys across.
  [...rows[0]].forEach((c, i) => char(c, side + i * (unit + gap), rowY(0), unit));
  // Second row: Android and the iPhone's letters are nine keys, centred; the iPhone's numbers are ten.
  const second = [...rows[1]];
  const indent = side + (usable - (second.length * unit + (second.length - 1) * gap)) / 2;
  second.forEach((c, i) => char(c, indent + i * (unit + gap), rowY(1), unit));

  // Third row: a wide key at each end, the characters between.
  const wide = android ? unit * 1.5 : unit * 1.27;
  const third = [...rows[2]];
  const left = o.mode === 'letters'
    ? { id: 'shift', kind: 'shift' as const, label: o.shift === 'lock' ? '⇪' : '⇧' }
    : o.mode === 'numbers'
      ? { id: 'mode:symbols', kind: 'mode' as const, label: android ? '=\\<' : '#+=', mode: 'symbols' as const }
      : { id: 'mode:numbers', kind: 'mode' as const, label: android ? '?123' : '123', mode: 'numbers' as const };
  add({ ...left, x: side, y: rowY(2), width: wide, height: h, special: true, accent: left.kind === 'shift' && o.shift !== 'off' && android });
  add({ id: 'backspace', kind: 'backspace', label: '⌫', x: side + usable - wide, y: rowY(2), width: wide, height: h, special: true });
  const between = usable - 2 * wide - 2 * gap * (o.mode === 'letters' || android ? 1.5 : 2);
  const cw = Math.min(o.mode === 'letters' || android ? unit : unit * 1.4, (between - (third.length - 1) * gap) / third.length);
  const start = side + (usable - (third.length * cw + (third.length - 1) * gap)) / 2;
  third.forEach((c, i) => char(c, start + i * (cw + gap), rowY(2), cw));

  // Bottom row: the layout switch, the space bar and return, with punctuation on Android and in email fields.
  const y = rowY(3);
  const enter = o.enter && o.enter !== 'enter' ? o.enter : '';
  const returnLabel = android ? ENTER_ANDROID[enter] ?? '⏎' : ENTER_IOS[enter] ?? 'return';
  const mode = o.mode === 'letters'
    ? { id: 'mode:numbers', label: android ? '?123' : '123', mode: 'numbers' as const }
    : { id: 'mode:letters', label: 'ABC', mode: 'letters' as const };
  let x = side;
  const modeW = android ? unit * 1.5 : unit * 2.35;
  add({ id: mode.id, kind: 'mode', label: mode.label, mode: mode.mode, x, y, width: modeW, height: h, special: true });
  x += modeW + gap;
  const returnW = android ? unit * 1.5 : unit * 2.6;
  const extras = android ? [','] : [];
  for (const c of extras) { add({ id: `char:${c}`, kind: 'char', label: c, text: c, x, y, width: unit, height: h, special: true }); x += unit + gap; }
  const after = android ? ['.'] : o.email ? ['@', '.'] : [];
  const spaceW = side + usable - x - returnW - gap - after.length * (unit + gap);
  add({ id: 'space', kind: 'space', label: android ? '' : 'space', text: ' ', x, y, width: spaceW, height: h });
  x += spaceW + gap;
  for (const c of after) { add({ id: `char:${c}`, kind: 'char', label: c, text: c, x, y, width: unit, height: h, special: android }); x += unit + gap; }
  add({ id: 'return', kind: 'return', label: returnLabel, x, y, width: returnW, height: h, special: true, accent: android || ACCENT.has(enter) });

  // Under the keys on Face ID iPhones: the globe and dictation buttons.
  if (!android && m.bottom > 30) {
    const by = m.height - m.bottom + 10;
    add({ id: 'globe', kind: 'globe', label: '🌐︎', x: side + 14, y: by, width: 40, height: 40, special: true });
    add({ id: 'mic', kind: 'mic', label: '🎙︎', x: side + usable - 54, y: by, width: 40, height: 40, special: true });
  }
  return { width, height: m.height, suggestions: m.suggestions, bottom: m.bottom, keys };
}

/** The keyboard a field asks for, from its type and inputmode. */
export function keyboardModeFor(type: string, inputMode: string): { mode: KeyboardMode; email: boolean } {
  const t = type.toLowerCase();
  const im = inputMode.toLowerCase();
  if (im === 'numeric' || im === 'decimal' || im === 'tel' || t === 'number' || t === 'tel') return { mode: 'numpad', email: false };
  return { mode: 'letters', email: t === 'email' || im === 'email' };
}
