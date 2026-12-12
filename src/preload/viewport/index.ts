// Preload of each simulated phone screen. It draws the phone's system over the app, in a closed shadow root the app
// cannot reach: status bar, Dynamic Island, keyboard, home screen and gesture areas. It also reports focus, lifecycle
// and the keyboard's height to the app, and turns Alt-drags into two-finger touches.
import { contextBridge, ipcRenderer } from 'electron';
import { safeArea, screenSize } from '@shared/deviceSpecs';
import type { ChromeState, ViewportMessage } from '@shared/viewport';
import { clock, drawChrome, drawHome, silentContent } from './chrome';
import { Keyboard, type Field } from './keyboard';
import { pageMain } from './page';
import { STYLE } from './style';

// Lifecycle, haptics and the viewport tag, in the app's own world, before its scripts run.
contextBridge.executeInMainWorld({ func: pageMain });

const send = (m: ViewportMessage) => ipcRenderer.send('wincode-viewport', m);
const post = (data: Record<string, unknown>) => window.postMessage(data, '*');

let state: ChromeState | null = null;
let hidden = false;

const host = document.createElement('wincode-device');
host.setAttribute('aria-hidden', 'true');
host.style.cssText = 'position:fixed;inset:0;z-index:2147483647;pointer-events:none;display:block;contain:strict';
const root = host.attachShadow({ mode: 'closed' });
const frame = document.createElement('div');
const chrome = document.createElement('div');
const touches = document.createElement('div');
const hud = document.createElement('div');
const home = document.createElement('div');
const sleep = document.createElement('div');
const flash = document.createElement('div');
const launch = document.createElement('div');
chrome.className = 'layer';
launch.className = 'launch';
touches.className = 'layer';
hud.className = 'hud';
home.className = 'homescreen';
sleep.className = 'sleep';
flash.className = 'flash';
const style = document.createElement('style');
style.textContent = STYLE;

/** Tells the app the device's safe areas, keyboard and text size. The Flutter preview entry listens for this. */
const device = () => {
  if (!state) return;
  post({ wincode: 'device', ...safeArea(state.spec, state.config.orientation), keyboard: keyboard.offset, textScale: state.config.textScale });
};
const keyboard = new Keyboard(
  send,
  (height) => post({ wincode: 'device', keyboard: height }),
  (shown, height, duration) => {
    if (!state) return;
    const { width, height: screenHeight } = screenSize(state.spec, state.config.orientation);
    // React Native's Keyboard events, which the preview's KeyboardAvoidingView follows.
    post({ wincode: 'keyboard', phase: shown ? 'show' : 'hide', height, duration, screenWidth: width, screenHeight, platform: state.spec.platform });
  },
);
frame.append(launch, chrome, keyboard.el, touches, hud, home, sleep, flash);
root.append(style, frame);

function mount() {
  if (!document.documentElement) return;
  if (host.parentNode !== document.documentElement) document.documentElement.append(host);
}
new MutationObserver(mount).observe(document, { childList: true, subtree: false });
document.addEventListener('DOMContentLoaded', () => {
  mount();
  // Keeps the system on top if the app replaces the page's children.
  new MutationObserver(mount).observe(document.documentElement, { childList: true });
});

// MARK: Launch screen

// Until the app draws, the screen shows a launch screen rather than a blank page: Flutter compiles and loads for a few
// seconds first. Flutter's engine announces its first frame; a React Native page shows its first content in its root.
let launched = false;
function launchDone() {
  if (launched) return;
  launched = true;
  launch.classList.add('done');
  setTimeout(() => launch.remove(), 400);
}
addEventListener('flutter-first-frame', launchDone);
const flutterPage = () => !!document.querySelector('flutter-view, flt-glass-pane, script[src*="flutter"]');
const launchCheck = setInterval(() => {
  if (launched) { clearInterval(launchCheck); return; }
  if (flutterPage()) return;
  const root = document.querySelector('#root, #main, #app, [data-reactroot]');
  if (root && root.childElementCount > 0 && document.readyState !== 'loading') launchDone();
}, 150);
// A page that never says it has drawn still shows after a while, rather than a spinner forever.
setTimeout(launchDone, 120_000);

// MARK: Drawing

function render() {
  if (!state) return;
  const s = state;
  frame.className = s.spec.platform;
  frame.style.setProperty('--ink-top', s.dark.top || s.home ? '#fff' : '#000');
  frame.style.setProperty('--ink-bottom', s.dark.bottom ? '#fff' : '#000');
  if (s.spec.platform === 'android' && s.home) frame.style.setProperty('--ink-top', '#1b1b1f');
  chrome.innerHTML = drawChrome(s);
  if (!launched) {
    frame.style.setProperty('--launch-bg', s.config.colorScheme === 'dark' ? '#000' : '#fff');
    frame.style.setProperty('--launch-ink', s.config.colorScheme === 'dark' ? '#fff' : '#000');
    launch.innerHTML = '<div class="spinner"></div>';
  }
  home.innerHTML = drawHome(s);
  home.classList.toggle('on', s.home && !s.asleep);
  sleep.classList.toggle('on', s.asleep);
  keyboard.update(s);
  bindZones();
  pressed(s);
  const nowHidden = s.asleep || s.home;
  if (nowHidden !== hidden) {
    hidden = nowHidden;
    // The app goes to the background, as on a phone; its keyboard goes away with it.
    if (hidden) { keyboard.close(); (deepActive() as HTMLElement | null)?.blur?.(); }
    post({ wincode: 'lifecycle', hidden });
  }
  device();
}

let lastPressed = 0;
let hudTimer = 0;
/** The on-screen response to a hardware button: the volume level, or silent mode in the Dynamic Island. */
function pressed(s: ChromeState) {
  if (!s.pressed || s.pressed.at === lastPressed) return;
  lastPressed = s.pressed.at;
  clearTimeout(hudTimer);
  const { width, height } = screenSize(s.spec, s.config.orientation);
  if (s.pressed.button === 'action') {
    const island = chrome.querySelector<HTMLElement>('[data-island]');
    if (island && s.config.orientation === 'portrait') {
      const w = Math.min(width - 40, 250);
      island.innerHTML = silentContent(s.silent);
      island.style.width = `${w}px`;
      island.style.left = `${(width - w) / 2}px`;
      island.classList.add('open');
      hudTimer = window.setTimeout(() => render(), 1600);
      return;
    }
  }
  const tall = Math.min(160, height * 0.25);
  const level = s.pressed.button === 'action' ? (s.silent ? 0 : 16) : s.volume;
  if (s.spec.platform === 'ios') hud.style.cssText = `left:7px;top:${Math.round(height * 0.24)}px;height:${tall}px`;
  else hud.style.cssText = `right:10px;top:${Math.round(height * 0.3)}px;height:${tall + 12}px`;
  hud.innerHTML = `<div class="fill" style="height:${(level / 16) * 100}%"></div>`;
  hud.classList.add('on');
  hudTimer = window.setTimeout(() => hud.classList.remove('on'), 1500);
}
setInterval(() => { const t = chrome.querySelector('.time'); if (t && state && !/&nbsp;/.test(t.innerHTML)) t.textContent = state.spec.platform === 'ios' ? clock() : clock().replace(/^(\d+)/, () => String(new Date().getHours())); }, 15_000);

// MARK: System gestures

let zoneStart: { x: number; y: number; zone: string } | null = null;
function bindZones() {
  for (const z of chrome.querySelectorAll<HTMLElement>('[data-zone]')) {
    z.addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); z.setPointerCapture(e.pointerId); zoneStart = { x: e.clientX, y: e.clientY, zone: z.dataset.zone! }; });
    z.addEventListener('pointermove', (e) => {
      if (!zoneStart) return;
      e.stopPropagation();
      const dx = e.clientX - zoneStart.x;
      const dy = e.clientY - zoneStart.y;
      if (zoneStart.zone === 'home' && dy < -50) { zoneStart = null; send({ type: 'home' }); return; }
      const arrow = chrome.querySelector<HTMLElement>('[data-back]');
      if (arrow && zoneStart.zone.startsWith('back')) {
        const pull = zoneStart.zone === 'back-left' ? dx : -dx;
        arrow.style.top = `${e.clientY}px`;
        arrow.style.left = zoneStart.zone === 'back-left' ? `${Math.min(pull, 60) - 18}px` : '';
        arrow.style.right = zoneStart.zone === 'back-right' ? `${Math.min(pull, 60) - 18}px` : '';
        arrow.style.opacity = String(Math.min(1, pull / 60));
      }
    });
    const end = (e: PointerEvent) => {
      if (!zoneStart) return;
      e.stopPropagation();
      const dx = e.clientX - zoneStart.x;
      const pull = zoneStart.zone === 'back-left' ? dx : -dx;
      if (zoneStart.zone.startsWith('back') && pull > 60) back();
      const arrow = chrome.querySelector<HTMLElement>('[data-back]');
      if (arrow) arrow.style.opacity = '0';
      zoneStart = null;
    };
    z.addEventListener('pointerup', end);
    z.addEventListener('pointercancel', end);
  }
}

/** Android's back: closes the keyboard first, then goes back in the app. */
function back() {
  if (keyboard.shown) { (deepActive() as HTMLElement | null)?.blur?.(); keyboard.close(); return; }
  post({ wincode: 'back' });
}

home.addEventListener('click', (e) => { if ((e.target as Element).closest('[data-app]')) send({ type: 'resume' }); });
sleep.addEventListener('click', () => send({ type: 'resume' }));
for (const el of [home, sleep]) el.addEventListener('touchstart', (e) => e.stopPropagation(), { passive: true });

// MARK: Touches

const circles = new Map<number, HTMLElement>();
function circle(id: number, x: number, y: number) {
  let c = circles.get(id);
  if (!c) { c = document.createElement('div'); c.className = 'touch'; touches.append(c); circles.set(id, c); }
  c.style.left = `${x}px`;
  c.style.top = `${y}px`;
}
function lift(id: number) {
  const c = circles.get(id);
  if (!c) return;
  circles.delete(id);
  c.classList.add('up');
  setTimeout(() => c.remove(), 150);
}

/**
 * Alt-drag pinches and rotates, and Shift+Alt-drag pans, with two fingers, as Option does in Xcode's Simulator. The
 * fingers start 80 points apart around where the drag began and mirror each other around it, so any element can be
 * pinched. The mouse's own touch is held back from the app, and the main process sends the two touches instead.
 */
const SPREAD = 40;
let pinch: { mode: 'pinch' | 'pan'; origin: { x: number; y: number }; points: { x: number; y: number }[] } | null = null;
const twoFingers = (p: NonNullable<typeof pinch>, x: number, y: number) => {
  if (p.mode === 'pan') return [{ x: x - SPREAD, y }, { x: x + SPREAD, y }];
  const a = { x: x + SPREAD, y };
  return [a, { x: 2 * p.origin.x - a.x, y: 2 * p.origin.y - a.y }];
};
const hold = (e: Event) => { e.preventDefault(); e.stopImmediatePropagation(); };
addEventListener('pointerdown', (e) => {
  if (e.pointerType === 'touch' && e.altKey && !pinch) {
    hold(e);
    pinch = { mode: e.shiftKey ? 'pan' : 'pinch', origin: { x: e.clientX, y: e.clientY }, points: [] };
    pinch.points = twoFingers(pinch, e.clientX, e.clientY);
    send({ type: 'touch', phase: 'start', points: pinch.points });
    pinch.points.forEach((p, i) => circle(-1 - i, p.x, p.y));
    return;
  }
  if (state?.config.showTouches && e.pointerType === 'touch') circle(e.pointerId, e.clientX, e.clientY);
}, { capture: true });
addEventListener('pointermove', (e) => {
  if (pinch && e.altKey) {
    hold(e);
    pinch.points = twoFingers(pinch, e.clientX, e.clientY);
    send({ type: 'touch', phase: 'move', points: pinch.points });
    pinch.points.forEach((p, i) => circle(-1 - i, p.x, p.y));
    return;
  }
  if (circles.has(e.pointerId)) circle(e.pointerId, e.clientX, e.clientY);
}, { capture: true });
const up = (e: PointerEvent) => {
  if (pinch && e.altKey) {
    hold(e);
    send({ type: 'touch', phase: 'end', points: [] });
    lift(-1);
    lift(-2);
    pinch = null;
    return;
  }
  lift(e.pointerId);
};
addEventListener('pointerup', up, { capture: true });
addEventListener('pointercancel', up, { capture: true });
for (const type of ['touchstart', 'touchmove', 'touchend', 'touchcancel']) addEventListener(type, (e) => { if ((e as TouchEvent).altKey) hold(e); }, { capture: true, passive: false });
// Letting go of Alt mid-pinch lifts both fingers.
addEventListener('keyup', (e) => { if (pinch && e.key === 'Alt') { send({ type: 'touch', phase: 'end', points: [] }); lift(-1); lift(-2); pinch = null; } }, { capture: true });

// MARK: Focus and the keyboard

/** The focused element, looking inside shadow roots, where Flutter keeps its text fields. */
function deepActive(): Element | null {
  let el: Element | null = document.activeElement;
  while (el?.shadowRoot?.activeElement) el = el.shadowRoot.activeElement;
  return el;
}
const TEXT_TYPES = new Set(['', 'text', 'search', 'email', 'url', 'tel', 'password', 'number']);
function editable(el: Element | null): Field | null {
  if (!el) return null;
  const input = el as HTMLInputElement;
  const isInput = el.tagName === 'INPUT' && TEXT_TYPES.has((input.type || '').toLowerCase());
  if (!isInput && el.tagName !== 'TEXTAREA' && !(el as HTMLElement).isContentEditable) return null;
  if (input.readOnly || input.disabled) return null;
  const attr = (name: string) => el.getAttribute(name) ?? '';
  return { element: el, type: isInput ? (input.type || 'text').toLowerCase() : 'text', inputMode: attr('inputmode'), enter: attr('enterkeyhint'), autocapitalize: attr('autocapitalize') || 'sentences' };
}
let focusTimer = 0;
const refocus = () => {
  clearTimeout(focusTimer);
  // Flutter moves focus between its own elements while editing, so the keyboard waits a moment before closing.
  focusTimer = window.setTimeout(() => { if (!hidden) keyboard.focus(editable(deepActive())); }, 40);
};
document.addEventListener('focusin', refocus, true);
document.addEventListener('focusout', refocus, true);

// MARK: Messages

addEventListener('message', (e) => {
  const d = e.data;
  if (e.origin !== location.origin || !d || typeof d !== 'object') return;
  // The app's preview entry asks for the device once it can listen.
  if (d.wincode === 'ready') { device(); if (keyboard.shown) keyboard.focus(editable(deepActive())); }
  if (d.wincode === 'haptic') send({ type: 'haptic' });
});

ipcRenderer.on('wincode-chrome', (_, s: ChromeState) => { state = s; mount(); render(); });
ipcRenderer.on('wincode-command', (_, command: string) => {
  if (command === 'back') back();
  if (command === 'flash') { flash.classList.remove('go'); void flash.offsetWidth; flash.classList.add('go'); }
});
