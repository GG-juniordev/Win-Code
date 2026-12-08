// Tooltips in the style of macOS and Xcode. Nothing in WinCode uses the browser's own `title` tooltips.
import { cloneElement, useEffect, useLayoutEffect, useRef, useState, type ReactElement } from 'react';
import { createPortal } from 'react-dom';

const DELAY = 450;
/** Moving straight from one labelled control to the next. */
const NEXT = 80;
const FADE = 120;
const EDGE = 6;

/** Names a control on hover. Works on disabled controls too. */
export function XcodeTooltip({ label, shortcut, children }: { label?: string | null; shortcut?: string; children: ReactElement<any> }) {
  if (!label) return children;
  // Screen readers already hear a control's own name, so only say what is new.
  const described = children.props['aria-label'] === label ? undefined : label;
  return cloneElement(children, { 'data-tip': label, 'data-tip-key': shortcut, 'aria-description': described, 'aria-keyshortcuts': shortcut?.replace(/Ctrl/g, 'Control') });
}

interface Shown { label: string; shortcut?: string; target: DOMRect; x: number; leaving: boolean }

/** Shows one tooltip at a time for the whole window. */
export function TooltipHost() {
  const [tip, setTip] = useState<Shown | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState<{ left: number; top: number } | null>(null);

  useEffect(() => {
    let over: HTMLElement | null = null;
    let timer = 0;
    let clear = 0;
    let visible = false;
    let hiddenAt = -Infinity;
    let x = 0;
    const hide = (fade: boolean) => {
      clearTimeout(timer);
      if (!visible) return;
      visible = false;
      hiddenAt = fade ? performance.now() : -Infinity;
      clearTimeout(clear);
      if (!fade) { setTip(null); return; }
      setTip((t) => t && { ...t, leaving: true });
      clear = window.setTimeout(() => setTip(null), FADE);
    };
    const show = (el: HTMLElement) => {
      // Buttons whose menu is open, and elements removed while waiting, stay quiet.
      if (!el.isConnected || el.getAttribute('aria-expanded') === 'true') return;
      clearTimeout(clear);
      visible = true;
      setAt(null);
      setTip({ label: el.dataset.tip!, shortcut: el.dataset.tipKey, target: el.getBoundingClientRect(), x, leaving: false });
    };
    const enter = (e: PointerEvent) => {
      const target = e.target instanceof Element ? e.target : null;
      // Monaco and the terminal set `title` themselves. Take it over before the browser shows it.
      const foreign = target?.closest<HTMLElement>('[title]');
      if (foreign?.dataset) { if (foreign.title) foreign.dataset.tip = foreign.title; foreign.removeAttribute('title'); }
      const el = target?.closest<HTMLElement>('[data-tip]') ?? null;
      if (el === over) return;
      over = el;
      const quick = visible || performance.now() - hiddenAt < 300;
      hide(true);
      if (el && !e.buttons) timer = window.setTimeout(() => show(el), quick ? NEXT : DELAY);
    };
    const track = (e: PointerEvent) => { x = e.clientX; };
    const leave = () => { over = null; hide(true); };
    // A pressed control keeps quiet until the pointer leaves it.
    // Focus moving inside the page also arrives here as a blur; only the window losing it counts.
    const dismiss = (e: Event) => { if (e.type !== 'blur' || e.target === window) hide(false); };
    addEventListener('pointerover', enter, true);
    addEventListener('pointermove', track, { capture: true, passive: true });
    document.documentElement.addEventListener('pointerleave', leave);
    for (const type of ['mousedown', 'pointerdown', 'keydown', 'wheel', 'dragstart', 'blur'] as const) addEventListener(type, dismiss, { capture: true, passive: true });
    return () => {
      removeEventListener('pointerover', enter, true);
      removeEventListener('pointermove', track, true);
      document.documentElement.removeEventListener('pointerleave', leave);
      for (const type of ['mousedown', 'pointerdown', 'keydown', 'wheel', 'dragstart', 'blur'] as const) removeEventListener(type, dismiss, true);
      clearTimeout(timer);
      clearTimeout(clear);
    };
  }, []);

  useLayoutEffect(() => {
    if (!tip || at || !box.current) return;
    const { offsetWidth: w, offsetHeight: h } = box.current;
    const r = tip.target;
    // Rows and other wide things are labelled where the pointer is.
    const middle = r.width > 140 ? Math.min(Math.max(tip.x, r.left), r.right) : r.left + r.width / 2;
    setAt({ left: Math.round(Math.max(EDGE, Math.min(middle - w / 2, innerWidth - w - EDGE))), top: Math.round(r.bottom + 5 + h <= innerHeight - EDGE ? r.bottom + 5 : Math.max(EDGE, r.top - h - 5)) });
  }, [tip, at]);

  return tip && createPortal(
    <div ref={box} className={`tooltip ${tip.leaving ? 'leaving' : ''}`} role="tooltip" style={at ?? { left: 0, top: 0, visibility: 'hidden', animation: 'none' }}><span>{tip.label}</span>{tip.shortcut && <kbd>{tip.shortcut}</kbd>}</div>,
    document.body,
  );
}
