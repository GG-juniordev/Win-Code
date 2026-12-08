// Reads what VoiceOver would say about the preview, and checks it for common problems.

export interface Place { file: string; start: number; end: number; kind: string }
export interface A11yInfo {
  label: string;
  /** Where the label comes from when nobody wrote one. */
  guessed?: 'symbol' | 'file';
  traits: string[];
  value: string;
  hint: string;
  width: number;
  height: number;
  /** Contrast ratio, or null when what is behind the text is not one solid colour. */
  contrast?: { ratio: number | null; needed: number; /** Uses Apple's default blue, which iOS adjusts itself when Increase Contrast is on. */ system?: boolean };
  problems: string[];
  at?: Place;
}
export interface A11yIssue { message: string; at: Place }

const CONTROL = 'button, input, textarea, select, [role="switch"], [data-tap]';
const ELEMENT = `${CONTROL}, [role="img"], [data-symbol], [data-asset], [data-text], strong, .sw-title`;
/** iOS sizes these itself, or gives them a larger touch area than their frame. */
const SYSTEM = '.lg-header, .lg-footer, .lg-tabs, .sw-tabs, .sw-segments, .sw-stepper, .sw-menu, .sw-alert, .sw-actions, .sw-row';
export const MIN_TARGET = 44;
const BLUES = [[0, 122, 255], [10, 132, 255], [0, 136, 255], [0, 145, 255]];

type RGBA = [number, number, number, number];
/** Reads a computed colour. Browsers report `rgb()`, `rgba()` or `color(srgb …)`. */
export function readColor(css: string): RGBA | null {
  const n = css.match(/[\d.]+(?:e-?\d+)?%?/g)?.map((x) => (x.endsWith('%') ? parseFloat(x) / 100 : parseFloat(x)));
  if (!n) return null;
  if (css.startsWith('rgb')) return [n[0], n[1], n[2], n[3] ?? 1];
  return css.startsWith('color(srgb') ? [n[0] * 255, n[1] * 255, n[2] * 255, n[3] ?? 1] : null;
}
export const over = (top: RGBA, below: RGBA): RGBA => { const a = top[3]; return [0, 1, 2].map((i) => top[i] * a + below[i] * (1 - a)).concat(1) as RGBA; };
export function ratio(a: RGBA, b: RGBA): number {
  const light = ([r, g, bl]: RGBA) => [r, g, bl].map((v) => { const c = v / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }).reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0);
  const [x, y] = [light(a), light(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}

/** Runs with every element reachable by hit testing, because backgrounds normally ignore touches. */
function probing<T>(work: () => T): T {
  const style = document.createElement('style');
  style.textContent = '* { pointer-events: auto !important; }';
  document.head.append(style);
  try { return work(); } finally { style.remove(); }
}
const opacity = (e: Element | null): number => { let o = 1; for (; e; e = e.parentElement) o *= parseFloat(getComputedStyle(e).opacity); return o; };

function contrast(el: HTMLElement, x: number, y: number): A11yInfo['contrast'] | undefined {
  const css = getComputedStyle(el);
  const size = parseFloat(css.fontSize);
  // Apple's guideline: 4.5 to 1 for regular text up to 17 points, 3 to 1 for larger or bold text.
  const needed = size >= 18 || Number(css.fontWeight) >= 700 ? 3 : 4.5;
  const stack = document.elementsFromPoint(x, y);
  const from = stack.findIndex((e) => e === el || el.contains(e));
  const ink = readColor(css.color);
  // Covered by something else, or scrolled out of sight.
  if (from !== 0) return undefined;
  if (!ink || css.backgroundImage !== 'none') return { ratio: null, needed };
  const layers: RGBA[] = [];
  for (const e of stack) {
    const s = getComputedStyle(e);
    if (s.backdropFilter && s.backdropFilter !== 'none') return { ratio: null, needed };
    if (s.backgroundImage !== 'none' || s.filter !== 'none' || e.matches('img, video, canvas') || (e instanceof SVGElement && !el.contains(e))) return { ratio: null, needed };
    const c = readColor(s.backgroundColor);
    if (!c) return { ratio: null, needed };
    const a = c[3] * opacity(e);
    if (a > 0) layers.push([c[0], c[1], c[2], a]);
    if (a >= 0.999) break;
  }
  const back = layers.reverse().reduce<RGBA>((below, top) => over(top, below), [255, 255, 255, 1]);
  const blue = (c: RGBA) => BLUES.some((b) => b.every((v, i) => Math.abs(v - c[i]) < 2));
  return { needed, system: blue(ink) || blue(back), ratio: ratio(over([ink[0], ink[1], ink[2], ink[3] * opacity(el)], back), back) };
}

const place = (e: Element): Place | undefined => { const m = e.closest<HTMLElement>('[data-s]'); return m ? { file: m.dataset.file!, start: Number(m.dataset.s), end: Number(m.dataset.z), kind: m.dataset.kind! } : undefined; };
const note = (e: Element, name: string) => e.closest<HTMLElement>(`[data-a11y-${name}]`)?.getAttribute(`data-a11y-${name}`) ?? '';

/** The element VoiceOver would focus: a control with everything in it, or a piece of text or an image. */
export function elementAt(target: Element | null): HTMLElement | null {
  const named = target?.closest<HTMLElement>('[role="img"][aria-label]');
  const found = target?.closest<HTMLElement>(CONTROL) ?? named ?? target?.closest<HTMLElement>(ELEMENT) ?? null;
  return found?.closest('[aria-hidden="true"]') ? null : found;
}

function read(el: HTMLElement): A11yInfo {
  const r = el.getBoundingClientRect();
  const inputs = el as HTMLInputElement;
  const control = el.matches(CONTROL);
  const disabled = Boolean(inputs.disabled);
  const image = el.matches('[data-symbol], [data-asset]') ? el : el.querySelector<HTMLElement>('[data-symbol], [data-asset]');
  const inner = [...el.querySelectorAll('[role="img"][aria-label]')].map((e) => e.getAttribute('aria-label')).join(', ');
  const written = el.getAttribute('aria-label') || (el.textContent ?? '').trim() || inner || inputs.placeholder || '';
  const label = written || image?.dataset.symbol?.replace(/\./g, ' ') || image?.dataset.asset || '';
  const guessed = written || !image ? undefined : image.dataset.symbol ? 'symbol' : 'file';
  const role = el.getAttribute('role');
  const traits = [
    role === 'switch' ? 'Switch' : role === 'tab' ? 'Tab' : inputs.type === 'range' ? 'Adjustable' : el.matches('input, textarea') ? 'Text Field' : control ? 'Button' : image ? 'Image' : el.matches('.sw-title, strong') ? 'Header' : 'Static Text',
    ...(el.getAttribute('aria-checked') === 'true' || el.getAttribute('aria-selected') === 'true' ? ['Selected'] : []), ...(disabled ? ['Disabled'] : []), ...note(el, 'traits').split(',').filter(Boolean),
  ];
  const info: A11yInfo = { label, guessed, traits, value: note(el, 'value') || (role === 'switch' ? (el.getAttribute('aria-checked') === 'true' ? 'On' : 'Off') : el.matches('input, textarea') ? inputs.value : ''), hint: note(el, 'hint'), width: Math.round(r.width), height: Math.round(r.height), problems: [], at: place(el) };

  const text = el.matches('[data-text]') ? el : el.querySelector<HTMLElement>('[data-text]') ?? ((el.textContent ?? '').trim() && !el.children.length ? el : null);
  if (text && !disabled) {
    const t = text.getBoundingClientRect();
    info.contrast = contrast(text, t.x + t.width / 2, t.y + t.height / 2);
    if (info.contrast?.ratio && info.contrast.ratio < info.contrast.needed && !(control && info.contrast.system)) info.problems.push(`The text “${(text.textContent ?? '').slice(0, 40)}” has a contrast of ${info.contrast.ratio.toFixed(1)} to 1. It needs ${info.contrast.needed} to 1.`);
  }
  if (control && !label) info.problems.push('This control has no label. Add .accessibilityLabel.');
  else if (control && guessed === 'symbol') info.problems.push(`This button only shows a symbol, so VoiceOver guesses a name from “${image!.dataset.symbol}”. Add .accessibilityLabel.`);
  else if (guessed === 'file') info.problems.push(`VoiceOver reads this image by its file name, “${label}”. Add .accessibilityLabel, or use Image(decorative:).`);
  if (control && !disabled && el.matches('.sw-button, [data-tap]') && !el.closest(SYSTEM) && (info.width < MIN_TARGET || info.height < MIN_TARGET)) info.problems.push(`The touch target is ${info.width} × ${info.height} points. Make it at least ${MIN_TARGET} × ${MIN_TARGET}.`);
  return info;
}
export const inspect = (el: HTMLElement) => probing(() => read(el));

/** Checks everything on screen. Rows made by the same code are reported once. */
export function audit(): { issues: A11yIssue[]; checked: number; /** Text on pictures, gradients or glass. */ manual: number } {
  return probing(() => {
    const seen = new Set<string>();
    const done = new Set<Element>();
    const issues: A11yIssue[] = [];
    let manual = 0;
    const add = (info: A11yInfo, problems: string[]) => {
      for (const message of problems) {
        const key = `${info.at?.file}:${info.at?.start}:${message.replace(/“[^”]*”|[\d.]+/g, '')}`;
        if (info.at && !seen.has(key)) { seen.add(key); issues.push({ message, at: info.at }); }
      }
    };
    for (const e of document.querySelectorAll(ELEMENT)) {
      const el = elementAt(e);
      const r = el?.getBoundingClientRect();
      if (!el || done.has(el) || !r!.width || r!.bottom < 0 || r!.top > innerHeight || r!.right < 0 || r!.left > innerWidth) continue;
      done.add(el);
      const info = read(el);
      if (info.contrast?.ratio === null) manual++;
      add(info, info.problems);
    }
    // Controls can hold several texts, and each needs enough contrast.
    for (const t of document.querySelectorAll<HTMLElement>('[data-text]')) if (!done.has(t) && elementAt(t)?.querySelector('[data-text]') !== t && !t.closest('[aria-hidden="true"], :disabled')) { const info = read(t); add(info, info.problems.filter((p) => p.startsWith('The text'))); }
    return { issues, checked: done.size, manual };
  });
}
