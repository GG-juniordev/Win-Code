// The on-screen keyboard of a simulated phone. It slides up when a text field takes focus, reports its height to the app
// frame by frame as iOS and Android do, and types through the main process as real key input.
import { keyboardLayout, keyboardModeFor, type Key, type KeyboardMode, type ShiftState } from '@shared/keyboardLayout';
import type { ChromeState, ViewportMessage } from '@shared/viewport';

export interface Field { type: string; inputMode: string; enter: string; autocapitalize: string; element: Element }

const THEMES = {
  ios: {
    light: { '--kb-bg': 'rgba(208,211,217,.96)', '--key': '#fff', '--key-ink': '#000', '--key-special': '#abb0ba', '--key-pressed': '#d4d6db', '--key-radius': '6px', '--key-shadow': '0 1px 0 rgba(0,0,0,.3)', '--accent': '#0a84ff', '--accent-ink': '#fff', '--separator': 'rgba(0,0,0,.15)' },
    dark: { '--kb-bg': 'rgba(43,43,45,.96)', '--key': '#6b6b6e', '--key-ink': '#fff', '--key-special': '#464648', '--key-pressed': '#8e8e91', '--key-radius': '6px', '--key-shadow': '0 1px 0 rgba(0,0,0,.6)', '--accent': '#0a84ff', '--accent-ink': '#fff', '--separator': 'rgba(255,255,255,.15)' },
  },
  android: {
    light: { '--kb-bg': '#eef0f6', '--key': '#ffffff', '--key-ink': '#1b1b1f', '--key-special': '#d8dee9', '--key-pressed': '#e3e6ee', '--key-radius': '7px', '--key-shadow': 'none', '--accent': '#0b57d0', '--accent-ink': '#fff', '--separator': 'transparent' },
    dark: { '--kb-bg': '#1f1f23', '--key': '#3c3d42', '--key-ink': '#e4e4e8', '--key-special': '#2c2d31', '--key-pressed': '#55565c', '--key-radius': '7px', '--key-shadow': 'none', '--accent': '#a8c7fa', '--accent-ink': '#062e6f', '--separator': 'transparent' },
  },
};

const ease = (p: number) => 1 - (1 - p) ** 4;

export class Keyboard {
  readonly el: HTMLElement;
  /** How far the keyboard has slid up, in points: what the app sees as its bottom inset. */
  offset = 0;
  private state: ChromeState | null = null;
  private field: Field | null = null;
  private mode: KeyboardMode = 'letters';
  private shift: ShiftState = 'off';
  private keys: Key[] = [];
  private raf = 0;
  private lastShift = 0;
  private repeat = 0;
  private callout: HTMLElement | null = null;
  /** What the keys were last drawn for, so typing only redraws them when shift or the layout changes. */
  private drawn = '';

  constructor(private send: (m: ViewportMessage) => void, private inset: (height: number) => void, private phase: (shown: boolean, height: number, duration: number) => void) {
    this.el = document.createElement('div');
    this.el.className = 'keyboard';
    this.el.style.visibility = 'hidden';
    // Taps on the keyboard must not take focus from the text field, or move the app underneath.
    for (const type of ['touchstart', 'mousedown']) this.el.addEventListener(type, (e) => e.preventDefault(), { passive: false });
    this.el.addEventListener('pointerdown', (e) => this.down(e));
    this.el.addEventListener('pointerup', (e) => this.up(e));
    this.el.addEventListener('pointercancel', () => this.release());
  }

  get shown() { return this.field !== null; }
  private get height() { return this.state ? this.state.spec.keyboard[this.state.config.orientation].height : 0; }

  update(state: ChromeState) {
    const before = this.state;
    this.state = state;
    const platform = state.spec.platform;
    const theme = THEMES[platform][state.config.colorScheme];
    for (const [k, v] of Object.entries(theme)) this.el.style.setProperty(k, v);
    if (!state.config.softwareKeyboard && this.field) { this.close(); return; }
    const resized = before && (before.spec.id !== state.spec.id || before.config.orientation !== state.config.orientation);
    if (this.field) {
      this.draw();
      if (resized) { this.offset = this.height; this.place(); this.inset(this.offset); this.phase(true, this.height, 0); }
    }
  }

  /** Called when focus moves: shows the keyboard for a text field, hides it otherwise. */
  focus(field: Field | null) {
    if (!this.state || !this.state.config.softwareKeyboard) field = null;
    const was = this.field;
    this.field = field;
    if (field) {
      if (!was || was.element !== field.element) {
        const { mode } = keyboardModeFor(field.type, field.inputMode);
        this.mode = mode;
        this.shift = this.autoShift() ? 'on' : 'off';
      }
      this.draw();
      if (!was) this.slide(this.height);
    } else if (was) this.slide(0);
  }

  close() { this.field = null; this.drawn = ''; this.slide(0); }

  private slide(to: number) {
    cancelAnimationFrame(this.raf);
    const from = this.offset;
    const duration = this.state?.spec.platform === 'android' ? 220 : 280;
    this.el.style.visibility = 'visible';
    this.phase(to > 0, to > 0 ? to : this.height, duration);
    this.send({ type: 'keyboard', shown: to > 0 });
    const start = performance.now();
    const step = (now: number) => {
      // A frame's time is when the frame began, which can be a moment before the slide did: below 0, the easing would
      // give the app a negative inset, which Flutter's scaffolds cannot lay out.
      const p = Math.min(1, Math.max(0, (now - start) / duration));
      this.offset = from + (to - from) * ease(p);
      this.place();
      this.inset(Math.round(this.offset * 100) / 100);
      if (p < 1) this.raf = requestAnimationFrame(step);
      else if (to === 0) this.el.style.visibility = 'hidden';
    };
    this.raf = requestAnimationFrame(step);
  }

  private place() { this.el.style.transform = `translateY(${this.height - this.offset}px)`; }

  private draw() {
    const s = this.state;
    if (!s || !this.field) return;
    const options = { mode: this.mode, shift: this.shift, enter: this.field.enter, email: keyboardModeFor(this.field.type, this.field.inputMode).email };
    const key = JSON.stringify([s.spec.id, s.config.orientation, s.config.colorScheme, options]);
    if (key === this.drawn) return;
    this.drawn = key;
    const layout = keyboardLayout(s.spec, s.config.orientation, options);
    this.keys = layout.keys;
    this.el.style.width = `${layout.width}px`;
    this.el.style.height = `${layout.height}px`;
    this.place();
    const suggestions = layout.suggestions ? `<div class="suggestions" style="height:${layout.suggestions}px">${s.spec.platform === 'ios' ? '<span></span><span></span><span></span>' : '<span>☺</span><span>⚙</span><span>⋯</span><span>🎙︎</span>'}</div>` : '';
    this.el.innerHTML = suggestions + layout.keys.map((k) => `<div class="key ${k.special ? 'special' : ''} ${k.accent ? 'accent' : ''} ${k.kind}" data-id="${k.id}" data-kind="${k.kind}" style="left:${k.x}px;top:${k.y}px;width:${k.width}px;height:${k.height}px">${k.label.replace(/</g, '&lt;')}</div>`).join('');
  }

  /** The key under the finger, by where it is: keys may be redrawn between pressing and lifting. */
  private keyAt(e: PointerEvent): Key | undefined {
    const r = this.el.getBoundingClientRect();
    const x = e.clientX - r.left;
    const y = e.clientY - r.top;
    return this.keys.find((k) => x >= k.x - 3 && x < k.x + k.width + 3 && y >= k.y - 5 && y < k.y + k.height + 5);
  }

  private down(e: PointerEvent) {
    e.preventDefault();
    e.stopPropagation();
    const k = this.keyAt(e);
    if (!k) return;
    // The keyboard follows the finger until it lifts, whatever is redrawn under it.
    this.el.setPointerCapture(e.pointerId);
    this.release();
    this.el.querySelector(`[data-id="${CSS.escape(k.id)}"]`)?.classList.add('pressed');
    if (k.kind === 'char') this.showCallout(k);
    if (k.kind === 'backspace') {
      this.send({ type: 'key', key: 'Backspace' });
      // Held down, backspace repeats, as on a phone.
      const again = (delay: number) => { this.repeat = window.setTimeout(() => { this.send({ type: 'key', key: 'Backspace' }); again(90); }, delay); };
      again(450);
    }
  }

  private up(e: PointerEvent) {
    e.preventDefault();
    e.stopPropagation();
    const k = this.keyAt(e);
    this.release();
    if (!k) return;
    switch (k.kind) {
      case 'char': case 'space':
        this.send({ type: 'insert', text: k.text! });
        if (this.shift === 'on') this.shift = 'off';
        if (k.kind === 'space' && this.mode !== 'letters' && this.mode !== 'numpad') this.mode = 'letters';
        // The field's text changes a moment later, and decides whether the next letter is a capital.
        setTimeout(() => { if (this.mode === 'letters' && this.shift === 'off' && this.autoShift()) this.shift = 'on'; this.draw(); }, 30);
        break;
      case 'shift': {
        const now = Date.now();
        this.shift = this.shift === 'lock' ? 'off' : now - this.lastShift < 320 ? 'lock' : this.shift === 'on' ? 'off' : 'on';
        this.lastShift = now;
        break;
      }
      case 'mode': this.mode = k.mode!; this.shift = 'off'; break;
      case 'return': this.send({ type: 'key', key: 'Enter' }); break;
      case 'backspace': setTimeout(() => { if (this.mode === 'letters' && this.shift === 'off' && this.autoShift()) { this.shift = 'on'; this.draw(); } }, 30); return;
      default: return;
    }
    this.draw();
  }

  private release() {
    clearTimeout(this.repeat);
    this.callout?.remove();
    this.callout = null;
    for (const p of this.el.querySelectorAll('.pressed')) p.classList.remove('pressed');
  }

  private showCallout(k: Key) {
    const c = document.createElement('div');
    c.className = 'callout';
    const w = k.width + (this.state?.spec.platform === 'ios' ? 20 : 8);
    const h = k.height + (this.state?.spec.platform === 'ios' ? 54 : 8);
    c.style.cssText = `left:${k.x - (w - k.width) / 2}px;top:${k.y - h + (this.state?.spec.platform === 'ios' ? k.height : -6)}px;width:${w}px;height:${h}px`;
    c.textContent = k.label;
    this.el.append(c);
    this.callout = c;
  }

  /** Whether the next letter starts a sentence, in a field that capitalises sentences. */
  private autoShift(): boolean {
    const f = this.field;
    if (!f) return false;
    const cap = f.autocapitalize.toLowerCase();
    if (cap === 'none' || cap === 'off' || ['email', 'url', 'password', 'search'].includes(f.type)) return false;
    const el = f.element as HTMLInputElement;
    if (typeof el.value !== 'string') return cap === 'sentences' || cap === 'on' || cap === 'words' || cap === 'characters';
    const before = el.value.slice(0, el.selectionStart ?? el.value.length);
    if (cap === 'characters') return true;
    if (cap === 'words') return before === '' || /\s$/.test(before);
    return before.trim() === '' || /[.!?]\s+$/.test(before);
  }
}
