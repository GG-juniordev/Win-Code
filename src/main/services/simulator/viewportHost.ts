// Simulated phone screens. Each is a WebContentsView laid over its place on the canvas, set up through the Chrome DevTools
// Protocol to behave like a phone: its screen size and pixel density, real touch input, safe areas, light or dark
// appearance. Its preload draws the system around the app: status bar, Dynamic Island, keyboard and gestures.
import { app, session, shell, WebContentsView, type BrowserWindow, type IpcMainEvent, type WebContents } from 'electron';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { deviceSpec, safeArea, screenSize, type DeviceSpec } from '@shared/deviceSpecs';
import { previewUrl } from '@shared/frameworks';
import { LOCALES, network, type ChromeState, type HardwareAction, type Rect, type ViewportConfig, type ViewportEvent, type ViewportMessage, type ViewportOpen } from '@shared/viewport';

const PARTITION = 'persist:wincode-preview';
/** Shortcuts that edit text, which belong to the app when the phone has focus. */
const EDITING = /^(a|c|v|x|z|y|backspace|delete|arrowleft|arrowright|arrowup|arrowdown|home|end)$/;
const VOLUME_STEPS = 16;

interface Viewport {
  id: string;
  view: WebContentsView;
  wc: WebContents;
  config: ViewportConfig;
  spec: DeviceSpec;
  /** The preview's address without the device settings, which are added when it loads. */
  url: string;
  appName: string;
  icon?: string;
  rect: Rect;
  scale: number;
  frozen: boolean;
  asleep: boolean;
  home: boolean;
  keyboard: boolean;
  silent: boolean;
  volume: number;
  pressed?: ChromeState['pressed'];
  dark: { top: boolean; bottom: boolean };
  sampler?: NodeJS.Timeout;
  /** The network is slowed or cut, so it must be restored when set back to Wi-Fi. */
  throttled?: boolean;
  /** The app's page has begun: until then the view stays hidden, and the canvas shows the launch screen behind it. */
  ready: boolean;
  /** The emulation being sent, so that the next one waits for it. */
  emulation?: Promise<void>;
  /** Another emulation is queued behind it, which will send the latest settings. */
  queued?: boolean;
}

let next = 1;

/** What shows while the app starts, as a phone's launch screen: white, or black in dark mode. */
const launchColor = (c: ViewportConfig) => (c.colorScheme === 'dark' ? '#000000' : '#ffffff');

export class ViewportHost {
  private viewports = new Map<string, Viewport>();
  private bySender = new Map<number, Viewport>();
  private prepared = false;

  constructor(
    private window: () => BrowserWindow | null,
    private emit: (e: ViewportEvent) => void,
    private preload: string,
    private icon: (platform: ViewportConfig['platform']) => Promise<string | undefined>,
  ) {}

  /** The preload's messages arrive here, from any phone screen. */
  receive = (e: IpcMainEvent, m: ViewportMessage) => {
    const v = this.bySender.get(e.sender.id);
    if (v) void this.message(v, m).catch(() => {});
  };

  private prepare() {
    if (this.prepared) return;
    this.prepared = true;
    const s = session.fromPartition(PARTITION);
    // Apps in the preview get no camera, microphone, location or notifications: Windows would ask on WinCode's behalf.
    s.setPermissionRequestHandler((_, permission, done) => done(permission === 'clipboard-sanitized-write'));
    s.setPermissionCheckHandler((_, permission) => permission === 'clipboard-sanitized-write');
  }

  async open(o: ViewportOpen): Promise<string> {
    const win = this.window();
    if (!win) throw new Error('WinCode has no window');
    this.prepare();
    const view = new WebContentsView({
      webPreferences: { partition: PARTITION, preload: this.preload, sandbox: true, contextIsolation: true, nodeIntegration: false, spellcheck: false, backgroundThrottling: false },
    });
    view.setBackgroundColor(launchColor(o.config));
    view.setVisible(false);
    win.contentView.addChildView(view);
    const id = `v${next++}`;
    const spec = deviceSpec(o.config.device, o.config.platform);
    const v: Viewport = {
      id, view, wc: view.webContents, config: { ...o.config, device: spec.id }, spec, url: o.url, appName: o.appName, rect: { x: 0, y: 0, width: 0, height: 0 }, scale: 1,
      ready: false, frozen: false, asleep: false, home: false, keyboard: false, silent: false, volume: 8, dark: { top: o.config.colorScheme === 'dark', bottom: o.config.colorScheme === 'dark' },
    };
    this.viewports.set(id, v);
    this.bySender.set(v.wc.id, v);
    this.guard(v);
    v.wc.debugger.attach('1.3');
    // A new view has no page, and CDP's emulation waits for one, so a blank page comes first.
    await v.wc.loadURL('about:blank').catch(() => {});
    await this.emulateSoon(v);
    v.wc.on('did-finish-load', () => this.sendChrome(v));
    v.wc.on('dom-ready', () => {
      if (!/^https?:/.test(v.wc.getURL())) return;
      v.ready = true;
      if (!v.frozen && v.rect.width > 1) v.view.setVisible(true);
    });
    void this.load(v);
    void this.icon(v.config.platform).then((icon) => { v.icon = icon; this.sendChrome(v); });
    v.sampler = setInterval(() => void this.sample(v), 1000);
    return id;
  }

  /** Keeps the app on its own server, and sends links elsewhere to the browser, as tapping one on a phone opens Safari. */
  private guard(v: Viewport) {
    const origin = () => new URL(v.url).origin;
    v.wc.on('will-navigate', (e, url) => { if (new URL(url).origin !== origin()) { e.preventDefault(); if (/^https?:/.test(url)) void shell.openExternal(url); } });
    v.wc.setWindowOpenHandler(({ url }) => { if (/^https?:/.test(url)) void shell.openExternal(url); return { action: 'deny' }; });
    v.wc.on('before-input-event', (e, input) => { if (this.shortcut(v, input)) e.preventDefault(); });
    v.wc.on('render-process-gone', (_, d) => this.emit({ id: v.id, type: 'crashed', reason: d.reason }));
  }

  private cdp<T = any>(v: Viewport, method: string, params: Record<string, unknown> = {}): Promise<T> {
    if (v.wc.isDestroyed() || !v.wc.debugger.isAttached()) return Promise.reject(new Error('The phone screen closed'));
    return v.wc.debugger.sendCommand(method, params) as Promise<T>;
  }

  private size(v: Viewport) { return screenSize(v.spec, v.config.orientation); }

  /** Sends the emulation one at a time, with the latest settings. */
  private emulateSoon(v: Viewport): Promise<void> {
    if (v.queued && v.emulation) return v.emulation;
    v.queued = true;
    v.emulation = (v.emulation ?? Promise.resolve()).then(() => { v.queued = false; return this.emulate(v); }).catch(() => {});
    return v.emulation;
  }

  /** Screen size, pixel density, touch, safe areas and appearance of the device the viewport imitates. */
  private async emulate(v: Viewport) {
    const { width, height } = this.size(v);
    const portrait = v.config.orientation === 'portrait';
    await this.cdp(v, 'Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
    await this.cdp(v, 'Emulation.setEmitTouchEventsForMouse', { enabled: true, configuration: 'mobile' });
    await this.cdp(v, 'Emulation.setDeviceMetricsOverride', {
      width, height, deviceScaleFactor: v.spec.scale, mobile: true, scale: v.scale, screenWidth: width, screenHeight: height,
      screenOrientation: portrait ? { type: 'portraitPrimary', angle: 0 } : { type: 'landscapePrimary', angle: 90 },
    });
    // CSS env(safe-area-inset-*) then holds the phone's safe areas, which react-native-safe-area-context reads.
    await this.cdp(v, 'Emulation.setSafeAreaInsetsOverride', { insets: safeArea(v.spec, v.config.orientation) }).catch(() => {});
    await this.cdp(v, 'Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: v.config.colorScheme }, { name: 'prefers-reduced-motion', value: 'no-preference' }] });
    // The phone's language: navigator.language, which Flutter and React Native read for the app's locale, and Intl.
    const locale = v.config.locale || LOCALES[0][0];
    await this.cdp(v, 'Emulation.setUserAgentOverride', { userAgent: v.wc.getUserAgent(), acceptLanguage: `${locale},${locale.split('-')[0]};q=0.9` }).catch(() => {});
    await this.cdp(v, 'Emulation.setLocaleOverride', { locale: locale.replace(/-/g, '_') }).catch(() => {});
    await this.throttle(v);
  }

  /** Slows or cuts the phone's network, as Xcode's Network Link Conditioner does. Wi-Fi is the PC's own speed. */
  private async throttle(v: Viewport) {
    const n = network(v.config.network);
    if (n.id === 'wifi' && !v.throttled) return;
    if (!v.throttled) await this.cdp(v, 'Network.enable', {});
    v.throttled = n.id !== 'wifi';
    await this.cdp(v, 'Network.emulateNetworkConditions', { offline: n.offline, latency: n.latency, downloadThroughput: n.download, uploadThroughput: n.upload });
  }

  private load(v: Viewport) {
    const insets = safeArea(v.spec, v.config.orientation);
    return v.wc.loadURL(previewUrl(v.url, v.config.platform, insets, { textScale: v.config.textScale })).catch(() => {});
  }

  place(id: string, rect: Rect, scale: number) {
    const v = this.get(id);
    const r = { x: Math.round(rect.x), y: Math.round(rect.y), width: Math.max(1, Math.round(rect.width)), height: Math.max(1, Math.round(rect.height)) };
    v.rect = r;
    v.view.setBounds(r);
    v.view.setBorderRadius(Math.round(v.spec.radius * scale));
    if (Math.abs(scale - v.scale) > 0.001) { v.scale = scale; void this.emulateSoon(v); }
    if (!v.frozen && v.ready && !v.view.getVisible()) v.view.setVisible(true);
  }

  async configure(id: string, patch: Partial<ViewportConfig> & { url?: string; appName?: string }) {
    const v = this.get(id);
    const before = v.config;
    const { url, appName, ...config } = patch;
    v.config = { ...v.config, ...config };
    v.spec = deviceSpec(v.config.device, v.config.platform);
    v.config.device = v.spec.id;
    if (appName) v.appName = appName;
    if (before.colorScheme !== v.config.colorScheme) v.view.setBackgroundColor(launchColor(v.config));
    if (before.device !== v.config.device || before.orientation !== v.config.orientation || before.colorScheme !== v.config.colorScheme || before.locale !== v.config.locale) await this.emulateSoon(v);
    if (before.network !== v.config.network) await this.throttle(v).catch(() => {});
    if (before.platform !== v.config.platform) void this.icon(v.config.platform).then((icon) => { v.icon = icon; this.sendChrome(v); });
    if (url !== undefined && url !== v.url) { v.url = url; await this.load(v); }
    // A phone restarts its apps when its language changes, and the app reads its locale as it starts.
    else if (before.locale !== v.config.locale) await this.load(v);
    if (!v.config.softwareKeyboard && v.keyboard) v.keyboard = false;
    this.sendChrome(v);
    this.emit({ id, type: 'config', config: v.config });
  }

  /**
   * Reads the app's icon again, after the icon maker wrote a new one, and with `home` shows it on each awake phone's
   * home screen, as a phone shows an app after installing it. Returns whether a phone shows it.
   */
  async refreshIcons(home: boolean): Promise<boolean> {
    let shown = false;
    await Promise.all([...this.viewports.values()].map(async (v) => {
      v.icon = await this.icon(v.config.platform).catch(() => undefined);
      if (home && !v.asleep) { v.home = true; shown = true; }
      this.sendChrome(v);
      this.status(v);
    }));
    return shown;
  }

  /** Loads the app again, as after a React Native reload. */
  reload(id: string) { void this.load(this.get(id)); }

  async hardware(id: string, action: HardwareAction): Promise<string | void> {
    const v = this.get(id);
    switch (action) {
      case 'power': v.asleep = !v.asleep; break;
      case 'home': if (!v.asleep) v.home = true; break;
      case 'back': v.wc.send('wincode-command', 'back'); return;
      case 'volumeUp': case 'volumeDown':
        v.volume = Math.max(0, Math.min(VOLUME_STEPS, v.volume + (action === 'volumeUp' ? 1 : -1)));
        v.pressed = { button: action, at: Date.now() };
        break;
      case 'action': v.silent = !v.silent; v.pressed = { button: 'action', at: Date.now() }; break;
      case 'keyboard': await this.configure(id, { softwareKeyboard: !v.config.softwareKeyboard }); return;
      case 'rotateLeft': case 'rotateRight': await this.configure(id, { orientation: v.config.orientation === 'portrait' ? 'landscape' : 'portrait' }); return;
      case 'screenshot': return this.screenshot(v);
    }
    this.sendChrome(v);
    this.status(v);
  }

  /**
   * A screenshot at the phone's own resolution. Chromium takes it by changing the emulation for a moment, and after
   * that maps input through no zoom, so taps on a shrunken phone would land off where they are drawn: the emulation is
   * sent again. Smaller pictures come from capturePage, which leaves the emulation alone.
   */
  private async full(v: Viewport, params: Record<string, unknown>) {
    try {
      return await this.cdp<{ data: string }>(v, 'Page.captureScreenshot', params);
    } finally {
      void this.emulateSoon(v);
    }
  }

  /**
   * The screen as the canvas shows it. A capture covers the phone's whole screen size in points, with the zoomed
   * drawing in its top-left corner and black around it, so only the view's own size is taken.
   */
  private drawn(v: Viewport) {
    return v.wc.capturePage({ x: 0, y: 0, width: v.rect.width, height: v.rect.height }).catch(() => null);
  }

  /** Saves the screen as Simulator does: full resolution, with the status bar, on the desktop. */
  private async screenshot(v: Viewport): Promise<string> {
    const { width, height } = this.size(v);
    const shot = await this.full(v, { format: 'png', clip: { x: 0, y: 0, width, height, scale: 1 }, captureBeyondViewport: false });
    // Named as Simulator names them, in local time: "2026-12-11 at 22.33.56".
    const d = new Date();
    const two = (n: number) => String(n).padStart(2, '0');
    const stamp = `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} at ${two(d.getHours())}.${two(d.getMinutes())}.${two(d.getSeconds())}`;
    const file = join(app.getPath('desktop'), `Simulator Screenshot - ${v.spec.name} - ${stamp}.png`);
    await writeFile(file, Buffer.from(shot.data, 'base64'));
    v.wc.send('wincode-command', 'flash');
    this.emit({ id: v.id, type: 'screenshot', path: file });
    return file;
  }

  /**
   * The IDE's menus and dialogs cannot draw over a native view, so while one covers the screen the view hides behind
   * a picture of itself. Returns the picture when freezing.
   */
  async freeze(id: string, frozen: boolean): Promise<string | null> {
    const v = this.get(id);
    if (v.frozen === frozen) return null;
    v.frozen = frozen;
    if (!frozen) { if (v.ready) v.view.setVisible(true); return null; }
    const shot = await this.drawn(v);
    // The IDE may have closed its menu while the picture was taken.
    if (v.frozen) v.view.setVisible(false);
    return shot && !shot.isEmpty() ? `data:image/jpeg;base64,${shot.toJPEG(85).toString('base64')}` : null;
  }

  close(id: string) {
    const v = this.viewports.get(id);
    if (!v) return;
    this.viewports.delete(id);
    this.bySender.delete(v.wc.id);
    if (v.sampler) clearInterval(v.sampler);
    this.window()?.contentView.removeChildView(v.view);
    if (!v.wc.isDestroyed()) v.wc.close();
  }

  closeAll() { for (const id of [...this.viewports.keys()]) this.close(id); }

  private get(id: string): Viewport {
    const v = this.viewports.get(id);
    if (!v) throw new Error('That phone screen has closed');
    return v;
  }

  private chrome(v: Viewport): ChromeState {
    return { spec: v.spec, config: v.config, appName: v.appName, icon: v.icon, dark: v.dark, asleep: v.asleep, home: v.home, silent: v.silent, volume: v.volume, pressed: v.pressed };
  }

  private sendChrome(v: Viewport) { if (!v.wc.isDestroyed()) v.wc.send('wincode-chrome', this.chrome(v)); }
  private status(v: Viewport) { this.emit({ id: v.id, type: 'status', asleep: v.asleep, home: v.home, keyboard: v.keyboard }); }

  private async message(v: Viewport, m: ViewportMessage) {
    switch (m.type) {
      case 'insert': await this.cdp(v, 'Input.insertText', { text: m.text }); break;
      case 'key': {
        const k = m.key === 'Enter' ? { key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13 } : { key: 'Backspace', code: 'Backspace', windowsVirtualKeyCode: 8, nativeVirtualKeyCode: 8 };
        // Enter also types a line break into multi-line fields, as a real key press would.
        await this.cdp(v, 'Input.dispatchKeyEvent', m.key === 'Enter' ? { type: 'keyDown', ...k, text: '\r', unmodifiedText: '\r' } : { type: 'rawKeyDown', ...k });
        await this.cdp(v, 'Input.dispatchKeyEvent', { type: 'keyUp', ...k });
        break;
      }
      case 'touch': {
        const type = m.phase === 'start' ? 'touchStart' : m.phase === 'move' ? 'touchMove' : 'touchEnd';
        // Touches are in the view's own pixels, which the canvas scales: the page's points times its zoom.
        const touchPoints = m.phase === 'end' ? [] : m.points.map((p, i) => ({ x: p.x * v.scale, y: p.y * v.scale, id: i + 1, radiusX: 12 * v.scale, radiusY: 12 * v.scale, force: 1 }));
        await this.cdp(v, 'Input.dispatchTouchEvent', { type, touchPoints, modifiers: 0 });
        break;
      }
      case 'home': if (!v.asleep && !v.home) { v.home = true; this.sendChrome(v); this.status(v); } break;
      case 'resume': if (v.asleep || v.home) { v.asleep = false; v.home = false; this.sendChrome(v); this.status(v); } break;
      case 'back': v.wc.send('wincode-command', 'back'); break;
      case 'keyboard': if (v.keyboard !== m.shown) { v.keyboard = m.shown; this.status(v); } break;
      case 'haptic': this.emit({ id: v.id, type: 'haptic' }); break;
    }
  }

  /** Simulator's shortcuts work on the phone; other Ctrl and Alt shortcuts go to the IDE, so Run and Save still work there. */
  private shortcut(v: Viewport, input: Electron.Input): boolean {
    if (input.type !== 'keyDown') return false;
    const key = input.key.toLowerCase();
    const run = (a: HardwareAction) => { void this.hardware(v.id, a); return true; };
    if (input.control && !input.alt && !input.shift && key === 'k') return run('keyboard');
    if (input.control && !input.alt && !input.shift && key === 'l') return run('power');
    if (input.control && input.shift && !input.alt && key === 'h') return run('home');
    if (input.control && input.alt && (key === 'arrowleft' || key === 'arrowright')) return run(key === 'arrowleft' ? 'rotateLeft' : 'rotateRight');
    if (v.config.platform === 'android' && key === 'escape' && !input.control && !input.alt) return run('back');
    if (!input.control && !input.alt && !/^f\d+$/.test(key)) return false;
    if (input.control && !input.alt && EDITING.test(key)) return false;
    if (['control', 'alt', 'shift', 'meta', 'altgraph'].includes(key)) return false;
    this.emit({ id: v.id, type: 'shortcut', key: input.key, code: input.code, ctrlKey: input.control, altKey: input.alt, shiftKey: input.shift });
    return true;
  }

  /** Reads how dark the top and bottom of the screen are, so the status bar and home indicator stay readable on the app. */
  private async sample(v: Viewport) {
    if (v.frozen || v.asleep || v.home || !v.view.getVisible() || v.wc.isLoading()) return;
    const { height } = this.size(v);
    const shot = await this.drawn(v);
    if (!shot || shot.isEmpty()) return;
    const image = shot.resize({ width: 48 });
    const { width: w, height: h } = image.getSize();
    const px = image.toBitmap();
    const band = (from: number, to: number) => {
      let sum = 0;
      let n = 0;
      for (let y = Math.max(0, Math.floor(from * h)); y < Math.min(h, Math.ceil(to * h)); y++) {
        for (let x = 0; x < w; x++) {
          const i = (y * w + x) * 4;
          sum += 0.0722 * px[i] + 0.7152 * px[i + 1] + 0.2126 * px[i + 2];
          n++;
        }
      }
      return n ? sum / n : 255;
    };
    const bar = v.spec.statusBar / height;
    const top = band(0, bar);
    const bottom = band(1 - 30 / height, 1);
    // Some hysteresis, so the bars do not flicker on mid-grey backgrounds.
    const dark = { top: v.dark.top ? top < 150 : top < 110, bottom: v.dark.bottom ? bottom < 150 : bottom < 110 };
    if (dark.top !== v.dark.top || dark.bottom !== v.dark.bottom) { v.dark = dark; this.sendChrome(v); }
  }
}

