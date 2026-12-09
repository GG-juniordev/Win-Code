// The page shown in the desktop canvas and on phones. It receives parsed files over a
// WebSocket, interprets them, and reports logs, state and selections back to the IDE.
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import type { PreviewAssets, PreviewConfig, RuntimeToServer, ServerToRuntime } from '@shared/previewProtocol';
import { audit, elementAt, inspect } from './a11y';
import { timers } from './builtins';
import { Interp } from './interp';
import { isRTL, RTL_PSEUDO } from './localize';
import { Profiler } from './profiler';
import { PurchaseSheet, type Asking } from './PurchaseSheet';
import { Renderer } from './render';
import { NO_STORE } from './storekit';
import { repeatChanges, styles } from './effects';
import { takeAnimation, usePaletteFor } from './style';
import { Node, SwiftError } from './values';
import './runtime.css';
import './liquid-glass.css';
import './controls.css';

const params = new URLSearchParams(location.search);
const desktop = params.has('canvas');
const root = createRoot(document.getElementById('root')!);

let socket: WebSocket | null = null;
/** Fixed overrides used by the canvas to show variants side by side. */
const override: Partial<PreviewConfig> = {
  ...(params.has('scheme') ? { colorScheme: params.get('scheme') as 'light' | 'dark' } : {}),
  ...(params.has('type') ? { dynamicType: Number(params.get('type')) } : {}),
};
let config: PreviewConfig = { selected: 0, colorScheme: 'light', dynamicType: 1, selectable: false, syncState: false, ios: 26, language: '', accessibility: false };
/** Views carry their source location while selecting, inspecting or auditing. */
let marking = false;
let assets: PreviewAssets = { colors: {}, images: {} };
let loaded = false;
let scheduled = false;
let rendering = false;
let streak = 0;
let generation = 0;
let pendingSentAt = 0;
let lastError = '';
let renderTime = 0;
let sentState = new Map<string, string>();

const send = (m: RuntimeToServer) => { if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify(m)); };

const interp = new Interp({
  changed: () => schedule(),
  print: (text) => send({ type: 'log', level: 'print', text }),
  error: (text) => send({ type: 'log', level: 'error', text }),
});
let asking: Asking | null = null;
interp.shop.changed = () => schedule();
interp.shop.ask = (product, trial) => new Promise((resolve) => {
  asking?.answer(false);
  asking = { product, trial, price: (p) => interp.shop.price(p), answer: (yes) => { asking = null; send({ type: 'log', level: 'event', text: `${yes ? 'Simulated purchase of' : 'Cancelled purchase of'} ${product.name}` }); schedule(); resolve(yes); } };
  schedule();
});
const renderer = new Renderer(interp, (text) => send({ type: 'log', level: 'event', text }));

function safeArea() {
  if (desktop) return { top: Number(params.get('top') ?? 0), bottom: Number(params.get('bottom') ?? 0) };
  const probe = document.createElement('div');
  probe.style.cssText = 'position:fixed;padding-top:env(safe-area-inset-top);padding-bottom:env(safe-area-inset-bottom)';
  document.body.append(probe);
  const css = getComputedStyle(probe);
  const out = { top: parseFloat(css.paddingTop) || 0, bottom: parseFloat(css.paddingBottom) || 0 };
  probe.remove();
  return out;
}

function schedule() {
  // Writes made while evaluating a body must not trigger another pass.
  if (scheduled || rendering || !loaded) return;
  scheduled = true;
  const run = () => { scheduled = false; render(); };
  // A view that changes state every time it appears would otherwise freeze the page.
  if (++streak > 30) setTimeout(run, 30); else queueMicrotask(run);
  if (streak === 1) setTimeout(() => { streak = 0; }, 0);
}

function nodes(): { nodes: Node[]; layout: 'device' | 'fit'; size?: [number, number]; path: string } | null {
  const app = [...interp.types.values()].find((t) => t.isMain && interp.conforms(t.name, 'App'));
  const preview = config.selected === 'app' ? undefined : interp.previews[config.selected] ?? interp.previews[0];
  if (preview) return { nodes: preview.build(), layout: preview.layout, size: preview.size, path: `preview:${preview.name}` };
  if (!app) return null;
  const instance = interp.construct(app.name, [], interp.globals, { s: 0, z: 0 });
  interp.attach(instance, 'app', { values: {}, objects: {} });
  return { nodes: interp.toNodes(interp.getMember(instance, 'body')), layout: 'device', path: 'app' };
}

function render() {
  const started = performance.now();
  const p = interp.profile;
  if (p) { p.renders++; p.measure('Draw Screen', undefined, undefined, draw); } else draw();
  renderTime = performance.now() - started;
}

function draw() {
  const animation = takeAnimation();
  const html = document.documentElement;
  const dark = config.colorScheme === 'dark';
  html.classList.toggle('dark', dark);
  html.classList.toggle('ios26', config.ios >= 26);
  usePaletteFor(config.ios);
  interp.ios = config.ios;
  const pseudo = config.language === RTL_PSEUDO;
  interp.locale = (pseudo ? '' : config.language) || (assets.sourceLanguage && assets.sourceLanguage !== 'en' ? assets.sourceLanguage : 'en-US');
  const rtl = pseudo || isRTL(interp.locale);
  html.dir = rtl ? 'rtl' : 'ltr';
  html.lang = interp.locale;
  html.style.background = dark ? '#000' : '#fff';
  if (!config.accessibility) focus.remove();
  // A repeating animation goes back and forth between the styles before and after this drawing, so remember them.
  const before = animation?.repeat ? styles() : null;
  if (animation && !animation.repeat) {
    html.style.setProperty('--t', animation.timing);
    html.classList.add('animating');
    const g = ++generation;
    setTimeout(() => { if (g === generation) html.classList.remove('animating'); }, parseFloat(animation.timing) * 1000 + 100);
  }
  let error = '';
  rendering = true;
  try {
    interp.resetBudget();
    const found = nodes();
    if (!found) {
      flushSync(() => root.render(<div className="sw-message">Add a #Preview or an @main App to see it here.</div>));
    } else {
      const { layout, size, path } = found;
      const safe = layout === 'fit' ? { top: 0, bottom: 0 } : safeArea();
      const tree = renderer.render(found.nodes, { dark, scale: config.dynamicType, safe, selectable: config.selectable || config.accessibility || marking, assets, ios: config.ios, rtl }, path);
      // From here React runs onAppear and onChange handlers, whose changes must count.
      rendering = false;
      const box = layout === 'fit' ? <div className="sw-fit" style={{ width: size?.[0] ?? '100%', height: size?.[1] ?? '100%' }}>{tree}</div> : tree;
      flushSync(() => root.render(<div className={`sw-screen ${layout}${config.selectable || config.accessibility ? ' selecting' : ''}`} key={path} style={{ background: renderer.dark ? '#000' : '#fff' }}>{box}{asking && <PurchaseSheet {...asking} />}</div>));
      if (before && animation?.repeat) repeatChanges(before, animation.timing, animation.repeat);
      html.classList.toggle('dark', renderer.dark);
      html.style.background = renderer.dark ? '#000' : '#fff';
    }
  } catch (e) {
    // Keep the last good tree on screen and report the problem to the IDE.
    error = e instanceof SwiftError && e.file ? `${e.file}:${e.offset}: ${e.message}` : e instanceof RangeError ? 'Stopped: too much recursion' : e instanceof Error ? e.message : String(e);
    if (!document.querySelector('.sw-screen')) root.render(<div className="sw-message"><b>Preview stopped</b>{e instanceof Error ? e.message : error}</div>);
  } finally {
    rendering = false;
  }
  if (pendingSentAt || error !== lastError || !desktop) send({ type: 'rendered', sentAt: pendingSentAt, previews: interp.previews.map(({ name, file }) => ({ name, file })), unsupported: [...renderer.unsupported], error: error || undefined });
  pendingSentAt = 0;
  lastError = error;
  if (config.syncState) publishState();
}

/** Sends state that changed since the last render so other runtimes can mirror it. */
function publishState() {
  for (const [key, value] of interp.encodeState()) {
    const json = JSON.stringify(value);
    if (sentState.get(key) === json) continue;
    const isNew = !sentState.has(key);
    sentState.set(key, json);
    const dot = key.lastIndexOf('.');
    if (!isNew) send({ type: 'state', change: { path: key.slice(0, dot), name: key.slice(dot + 1), value } });
  }
}

function receive(m: ServerToRuntime) {
  switch (m.type) {
    case 'reset':
      config = { ...m.config, ...override, selectable: desktop && m.config.selectable, accessibility: desktop && m.config.accessibility };
      assets = m.assets;
      interp.setStrings(assets.strings ?? {});
      interp.shop.config = assets.store ?? NO_STORE;
      interp.bundle = Object.fromEntries(Object.entries(assets.bundle ?? {}).map(([name, url]) => [name, `${url}?token=${encodeURIComponent(params.get('token') ?? '')}`]));
      interp.setFiles(m.files);
      loaded = true;
      pendingSentAt = Date.now();
      break;
    case 'file':
      interp.updateFile(m.file);
      pendingSentAt = m.sentAt;
      break;
    case 'strings':
      assets = { ...assets, strings: m.strings, sourceLanguage: m.sourceLanguage };
      interp.setStrings(m.strings);
      pendingSentAt = Date.now();
      break;
    case 'store': assets = { ...assets, store: m.store }; interp.shop.config = m.store; break;
    case 'resetPurchases':
      asking = null;
      interp.shop.reset();
      return;
    case 'removeFile': interp.removeFile(m.path); break;
    case 'config':
      if (!m.config.syncState) sentState = new Map();
      config = { ...m.config, ...override, selectable: desktop && m.config.selectable, accessibility: desktop && m.config.accessibility };
      pendingSentAt = Date.now();
      break;
    case 'audit': {
      if (!desktop) return;
      marking = true;
      render();
      try { send({ type: 'audit', ...audit() }); } finally { marking = false; }
      break;
    }
    case 'monitor': if (desktop) monitor(m.on); return;
    case 'profile':
      if (!desktop) return;
      if (m.on) interp.profile = new Profiler();
      else if (interp.profile) { const x = interp.profile; interp.profile = null; send({ type: 'profile', seconds: (performance.now() - x.startedAt) / 1000, renders: x.renders, root: x.result() }); }
      return;
    case 'restart':
      timers.forEach((t) => clearInterval(t));
      timers.clear();
      interp.store.clear();
      interp.restart();
      renderer.resetLocal();
      sentState = new Map();
      flushSync(() => root.render(null));
      break;
    case 'state': {
      if (!config.syncState) return;
      const key = `${m.change.path}.${m.change.name}`;
      sentState.set(key, JSON.stringify(m.change.value));
      interp.applyState(key, m.change.value);
      break;
    }
  }
  schedule();
}

/** Counts frames for the Debug navigator. A slow view body shows up as missed frames. */
let frames = 0;
let counting = 0;
function monitor(on: boolean) {
  cancelAnimationFrame(frames);
  clearInterval(counting);
  if (!on) return;
  let n = 0;
  let from = performance.now();
  const tick = () => { n++; frames = requestAnimationFrame(tick); };
  frames = requestAnimationFrame(tick);
  counting = window.setInterval(() => { const now = performance.now(); send({ type: 'perf', fps: (n * 1000) / (now - from), render: renderTime }); n = 0; from = now; }, 1000);
}

function deviceName() {
  const ua = navigator.userAgent;
  if (desktop) return 'Canvas';
  if (/iPhone/.test(ua)) return 'iPhone';
  if (/iPad/.test(ua)) return 'iPad';
  return /Android [\d.]+; ([^;)]+)/.exec(ua)?.[1] ?? 'Browser';
}

let retry = 0;
function connect() {
  clearTimeout(retry);
  // Always the host that served this page: the PC's address on the phone, loopback in the canvas.
  const url = `${location.protocol === 'https:' ? 'wss:' : 'ws:'}//${location.host}/socket?token=${encodeURIComponent(params.get('token') ?? '')}`;
  const ws = new WebSocket(url);
  socket = ws;
  ws.onopen = () => send({ type: 'hello', name: deviceName(), desktop });
  ws.onmessage = (e) => receive(JSON.parse(e.data));
  ws.onclose = (e) => {
    if (socket !== ws) return;
    if (e.code === 4401) { root.render(<div className="sw-message"><b>This link no longer works</b>Scan the QR code in WinCode again.</div>); return; }
    if (!loaded) root.render(<div className="sw-message"><b>Waiting for WinCode…</b>Keep WinCode open and stay on the same network as {location.hostname}.</div>);
    retry = window.setTimeout(connect, 800);
  };
}
// iOS freezes background pages and can leave a dead socket that still looks open.
let hiddenAt = 0;
document.addEventListener('visibilitychange', () => {
  if (document.hidden) hiddenAt = Date.now();
  else if (!desktop && hiddenAt && Date.now() - hiddenAt > 3000) { const old = socket; connect(); old?.close(); }
});

// Accessibility Inspector: shows what VoiceOver would say about the view under the pointer.
const focus = document.createElement('div');
focus.className = 'sw-focus';
function inspecting(target: Element | null, click: boolean) {
  const el = elementAt(target);
  if (!el) { focus.remove(); return; }
  const info = inspect(el);
  const r = el.getBoundingClientRect();
  Object.assign(focus.style, { left: `${r.left - 3}px`, top: `${r.top - 3}px`, width: `${r.width + 6}px`, height: `${r.height + 6}px` });
  focus.classList.toggle('bad', info.problems.length > 0);
  document.body.append(focus);
  send({ type: 'a11y', info });
  if (click && info.at) send({ type: 'select', ...info.at });
}
let hovered: Element | null = null;
addEventListener('pointermove', (e) => { if (config.accessibility && e.target !== hovered) { hovered = e.target as Element; inspecting(hovered, false); } }, true);

// Selectable mode: clicks choose a view in the editor instead of interacting.
for (const type of ['click', 'pointerdown', 'pointerup'] as const) {
  addEventListener(type, (e) => {
    if (!config.selectable && !config.accessibility) return;
    e.stopPropagation();
    e.preventDefault();
    if (type !== 'click') return;
    if (config.accessibility) { inspecting(e.target as Element, true); return; }
    const el = (e.target as Element).closest<HTMLElement>('[data-s]');
    document.querySelectorAll('.sw-selected').forEach((x) => x.classList.remove('sw-selected'));
    if (!el) return;
    el.classList.add('sw-selected');
    send({ type: 'select', file: el.dataset.file!, start: Number(el.dataset.s), end: Number(el.dataset.z), kind: el.dataset.kind! });
  }, true);
}
// Interactive glass reacts where it is touched. Safari only reports :active on some elements, so track it here.
let pressed: HTMLElement | null = null;
const track = (e: PointerEvent) => {
  const el = pressed ?? (e.target as Element).closest?.<HTMLElement>('.lg-interactive');
  if (!el) return;
  const r = el.getBoundingClientRect();
  el.style.setProperty('--lg-x', `${e.clientX - r.left}px`);
  el.style.setProperty('--lg-y', `${e.clientY - r.top}px`);
};
addEventListener('pointerdown', (e) => { if (config.selectable || config.accessibility) return; pressed = (e.target as Element).closest?.<HTMLElement>('.lg-interactive') ?? null; pressed?.setAttribute('data-pressed', ''); track(e); }, true);
addEventListener('pointermove', track, { capture: true, passive: true });
for (const type of ['pointerup', 'pointercancel'] as const) addEventListener(type, () => { pressed?.removeAttribute('data-pressed'); pressed = null; }, true);
addEventListener('error', (e) => send({ type: 'log', level: 'error', text: e.message }));
addEventListener('unhandledrejection', (e) => interp.report(e.reason));
addEventListener('resize', schedule);
// The canvas is a separate page, so WinCode's shortcuts have to be passed on while it has the focus.
if (desktop) addEventListener('keydown', ({ key, code, ctrlKey, altKey, shiftKey, target }) => {
  const typing = (target as Element).closest?.('input, textarea') && ctrlKey && !altKey && /^[acvxyz]$/i.test(key);
  if ((ctrlKey || altKey || /^F\d+$/.test(key)) && !typing) parent.postMessage({ wincodeKey: { key, code, ctrlKey, altKey, shiftKey } }, '*');
});
document.addEventListener('gesturestart', (e) => e.preventDefault());
connect();
