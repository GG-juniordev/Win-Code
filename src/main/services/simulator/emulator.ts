// Runs Android Emulator virtual devices for exact mode: starts them headless in the window's job object, waits for
// Android to boot, mirrors the screen over the emulator's gRPC API and sends touch, keys and settings back.
import { writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { dirname, join } from 'node:path';
import type * as GrpcTypes from '@grpc/grpc-js';
import type { Avd, EmulatorFrame, EmulatorKey, EmulatorState, EmulatorTouch } from '@shared/emulator';
import { network, type ViewportConfig } from '@shared/viewport';
import type { ManagedProcess, ProcessHost } from '../process/processHost';
import { run } from '../toolchain';
import { readAvds, avdHome, runningEmulators, sdkStatus } from './androidSdk';

/** The settings exact mode keeps in step with the simulated iPhone. */
export type EmulatorSettings = Pick<ViewportConfig, 'orientation' | 'colorScheme' | 'textScale' | 'locale' | 'network'> & { appId?: string };

type Client = GrpcTypes.Client & Record<string, (...a: unknown[]) => unknown>;
interface Instance {
  avd: Avd;
  state: EmulatorState;
  process?: ManagedProcess;
  client?: Client;
  metadata?: GrpcTypes.Metadata;
  stream?: GrpcTypes.ClientReadableStream<unknown>;
  /** Touches go down one stream, so they reach the phone in the order the canvas sent them. */
  input?: GrpcTypes.ClientWritableStream<unknown>;
  /** The width the canvas draws the screen at, in pixels, for the frames it is sent. */
  mirrorWidth: number;
  pending?: EmulatorFrame;
  lastSent: number;
  timer?: NodeJS.Timeout;
  applied: Partial<EmulatorSettings>;
  wanted?: EmulatorSettings;
  ready: Promise<EmulatorState>;
  /** Lines the emulator printed last, to explain a failure. */
  errors: string[];
}

const ROTATIONS: Record<string, 0 | 1 | 2 | 3> = { PORTRAIT: 0, LANDSCAPE: 1, REVERSE_PORTRAIT: 2, REVERSE_LANDSCAPE: 3 };
const FRAME_INTERVAL = 1000 / 30;
const BOOT_TIMEOUT = 8 * 60_000;
const delay = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Loaded on first use: gRPC is only needed once an emulator runs. */
let grpcModules: Promise<{ grpc: typeof GrpcTypes; loader: typeof import('@grpc/proto-loader') }> | null = null;
const loadGrpc = () => (grpcModules ??= Promise.all([import('@grpc/grpc-js'), import('@grpc/proto-loader')]).then(([grpc, loader]) => ({ grpc, loader })));
const services = new Map<string, Promise<new (address: string, credentials: GrpcTypes.ChannelCredentials, options?: object) => Client>>();

/** The emulator's controller service, from the .proto file of the installed emulator, so it always matches its version. */
function controller(emulator: string) {
  const lib = join(dirname(emulator), 'lib');
  let s = services.get(lib);
  if (!s) {
    s = loadGrpc().then(({ grpc, loader }) => {
      const def = loader.loadSync(join(lib, 'emulator_controller.proto'), { keepCase: true, longs: Number, enums: String, defaults: true, includeDirs: [lib] });
      const pkg = grpc.loadPackageDefinition(def) as unknown as { android: { emulation: { control: { EmulatorController: new (...a: unknown[]) => Client } } } };
      return pkg.android.emulation.control.EmulatorController;
    });
    services.set(lib, s);
  }
  return s;
}

const open = (port: number) => new Promise<boolean>((resolve) => {
  const server = createServer().once('error', () => resolve(false)).once('listening', () => server.close(() => resolve(true)));
  server.listen(port, '127.0.0.1');
});

/** Ports for a new emulator: its console, with adb's on the next port, and its gRPC server. */
async function freePorts(): Promise<{ console: number; grpc: number }> {
  const running = runningEmulators();
  const taken = new Set(running.map((e) => Number(e.serial.slice('emulator-'.length))));
  const grpcTaken = new Set(running.map((e) => e.grpcPort));
  // Console and adb ports come in pairs: 5554 and 5555, 5556 and 5557. adb finds emulators by itself only up to 5585.
  for (let port = 5554; port <= 5584; port += 2) {
    if (taken.has(port) || !(await open(port)) || !(await open(port + 1))) continue;
    // gRPC on 8554 for 5554, as Android Studio numbers them, or the next free port.
    for (let grpc = 8554 + (port - 5554); grpc < 8554 + 200; grpc++) if (!grpcTaken.has(grpc) && (await open(grpc))) return { console: port, grpc };
  }
  throw new Error('No free port for the Android Emulator: 16 emulators are running. Close one, then try again.');
}

export class EmulatorManager {
  private instances = new Map<string, Instance>();

  constructor(
    private processes: ProcessHost,
    private onState: (s: EmulatorState) => void,
    private onFrame: (f: EmulatorFrame) => void,
    private log: (text: string) => void = () => {},
  ) {}

  status() { return sdkStatus(); }
  avds() { return readAvds(avdHome()); }
  list(): EmulatorState[] { return [...this.instances.values()].map((i) => ({ ...i.state })); }

  /** Starts the virtual device, or uses it if it is already running, and resolves once Android has booted. */
  boot(name: string): Promise<EmulatorState> {
    const existing = this.instances.get(name);
    if (existing && !['stopped', 'failed'].includes(existing.state.phase)) return existing.ready;
    const avd = this.avds().find((a) => a.name === name);
    if (!avd) return Promise.reject(new Error(`There is no virtual device named ${name}. Create it in Android Studio’s Device Manager.`));
    const instance: Instance = {
      avd, mirrorWidth: 0, lastSent: 0, applied: {}, errors: [], ready: Promise.resolve(null as never),
      state: { avd: name, displayName: avd.displayName, phase: 'starting', message: `Starting ${avd.displayName}…`, width: avd.width, height: avd.height, density: avd.density, startedAt: Date.now() },
    };
    this.instances.set(name, instance);
    instance.ready = this.start(instance).catch((e: Error) => {
      // A failure after the user stopped it is not a failure.
      if (instance.state.phase !== 'stopping' && instance.state.phase !== 'stopped') this.update(instance, { phase: 'failed', message: e.message });
      throw e;
    });
    instance.ready.catch(() => {});
    this.update(instance, {});
    return instance.ready;
  }

  private async start(i: Instance): Promise<EmulatorState> {
    const sdk = await sdkStatus();
    if (!sdk.emulator) throw new Error(sdk.sdk ? 'The Android SDK has no emulator. Install it from Android Studio’s SDK Manager, under SDK Tools.' : 'The Android SDK isn’t installed. Install Android Studio, and open it once to set up the SDK.');
    if (!sdk.adb) throw new Error('adb isn’t installed. Install the Android SDK Platform-Tools from Android Studio’s SDK Manager.');
    let found = runningEmulators().find((e) => e.avd === i.avd.name);
    if (found) {
      // Started by Android Studio or a terminal: WinCode uses it and leaves it running when done.
      this.update(i, { external: true, serial: found.serial, phase: 'booting', message: `Connecting to ${i.avd.displayName}…` });
    } else {
      const ports = await freePorts();
      const serial = `emulator-${ports.console}`;
      this.update(i, { serial });
      this.log(`Starting the Android Emulator: ${i.avd.displayName}\n`);
      // -no-window: the canvas shows the screen. A token keeps other programs on the PC from controlling it.
      const p = this.processes.spawn({
        label: 'Android Emulator', file: sdk.emulator, cwd: dirname(sdk.emulator),
        args: ['-avd', i.avd.name, '-port', String(ports.console), '-grpc', String(ports.grpc), '-grpc-use-token', '-no-window', '-no-audio', '-no-boot-anim'],
        env: sdk.sdk ? { ...process.env, ANDROID_HOME: sdk.sdk, ANDROID_SDK_ROOT: sdk.sdk } : process.env,
      });
      i.process = p;
      p.onLine((line) => {
        if (/\b(ERROR|FATAL|PANIC)\b/.test(line)) { i.errors.push(line.replace(/^.*?\|\s*/, '').trim()); i.errors.splice(0, i.errors.length - 3); }
      });
      void p.exited.then((code) => {
        this.disconnect(i);
        if (i.state.phase === 'stopping' || i.state.phase === 'stopped') this.update(i, { phase: 'stopped', message: undefined });
        else this.update(i, { phase: i.state.phase === 'ready' ? 'stopped' : 'failed', message: i.state.phase === 'ready' ? `${i.avd.displayName} closed` : this.explain(i, code) });
      });
      // The emulator writes where its gRPC server is once it has started it.
      const deadline = Date.now() + 90_000;
      while (!(found = runningEmulators().find((e) => e.serial === serial))) {
        if (!p.running) throw new Error(this.explain(i, p.exitCode ?? null));
        if (Date.now() > deadline) throw new Error('The Android Emulator didn’t start. Open the virtual device in Android Studio to see why.');
        await delay(500);
      }
      // QEMU, the emulator itself, starts in the launcher's job, so it ends with the window even if WinCode crashes.
      // This checks it, and adds it should an emulator version start it outside. The discovery file is named after it.
      this.processes.adopt(found.pid, 'the Android Emulator');
      this.update(i, { phase: 'booting', message: `Booting Android ${i.avd.api}…` });
    }
    await this.connect(i, sdk.emulator, found.grpcPort, found.token);
    await this.waitForBoot(i, sdk.adb);
    this.update(i, { phase: 'ready', message: undefined });
    if (i.wanted) await this.apply(i, i.wanted).catch(() => {});
    if (i.mirrorWidth) this.stream(i);
    return { ...i.state };
  }

  private explain(i: Instance, code: number | null) {
    const error = i.errors.at(-1);
    if (error && /acceleration|hypervisor|WHPX|AEHD|HAXM/i.test(error)) return 'The Android Emulator needs hardware acceleration. Turn on Windows Hypervisor Platform in Windows Features, then restart the PC.';
    if (error && /system image|kernel/i.test(error)) return `${i.avd.displayName}’s system image is missing. Install it again from Android Studio’s Device Manager.`;
    return error ? `The Android Emulator stopped: ${error}` : `The Android Emulator stopped${code === null ? '' : ` (exit code ${code})`}.`;
  }

  private async connect(i: Instance, emulator: string, port: number, token?: string) {
    const [{ grpc }, Controller] = await Promise.all([loadGrpc(), controller(emulator)]);
    i.client = new Controller(`127.0.0.1:${port}`, grpc.credentials.createInsecure(), { 'grpc.max_receive_message_length': 64 << 20 });
    i.metadata = new grpc.Metadata();
    if (token) i.metadata.set('authorization', `Bearer ${token}`);
  }

  private async waitForBoot(i: Instance, adb: string) {
    const deadline = Date.now() + BOOT_TIMEOUT;
    for (;;) {
      if (i.state.phase === 'stopping' || i.state.phase === 'stopped') throw new Error('Stopped');
      if (i.process && !i.process.running) throw new Error(this.explain(i, i.process.exitCode ?? null));
      const r = await run(adb, ['-s', i.state.serial!, 'shell', 'getprop', 'sys.boot_completed'], { timeout: 10_000 });
      if (r.stdout.trim() === '1') return;
      if (Date.now() > deadline) throw new Error(`${i.avd.displayName} didn’t finish booting in 8 minutes.`);
      await delay(1500);
    }
  }

  private update(i: Instance, patch: Partial<EmulatorState>) {
    i.state = { ...i.state, ...patch };
    this.onState({ ...i.state });
  }

  private call<T = unknown>(i: Instance, method: string, arg: object): Promise<T> {
    const c = i.client;
    if (!c) return Promise.reject(new Error('The emulator isn’t running'));
    return new Promise((resolve, reject) => { c[method](arg, i.metadata, (e: Error | null, r: T) => (e ? reject(e) : resolve(r))); });
  }

  /** Stops the virtual device. One that another program started stays running. */
  async stop(name: string) {
    const i = this.instances.get(name);
    if (!i || i.state.phase === 'stopped') return;
    this.update(i, { phase: 'stopping', message: `Stopping ${i.avd.displayName}…` });
    this.disconnect(i);
    if (i.process?.running) {
      const sdk = await sdkStatus();
      // Asked to close, the emulator saves its state for a quick boot next time, which takes a few seconds.
      await i.process.stop(() => { if (sdk.adb) void run(sdk.adb, ['-s', i.state.serial!, 'emu', 'kill'], { timeout: 10_000 }); }, 20_000);
    }
    this.update(i, { phase: 'stopped', message: undefined });
  }

  async stopAll() { await Promise.all([...this.instances.keys()].map((n) => this.stop(n))); }

  private disconnect(i: Instance) {
    i.stream?.cancel();
    i.stream = undefined;
    i.input?.end();
    i.input = undefined;
    clearTimeout(i.timer);
    i.client?.close();
    i.client = undefined;
  }

  /** Sends the screen to the canvas at `width` pixels across the panel held upright, or stops sending it with 0. */
  mirror(name: string, width: number) {
    const i = this.instances.get(name);
    if (!i) return;
    const w = Math.max(0, Math.min(Math.round(width), i.avd.width));
    if (w === i.mirrorWidth && (i.stream || !w)) return;
    i.mirrorWidth = w;
    i.stream?.cancel();
    i.stream = undefined;
    if (w && i.state.phase === 'ready') this.stream(i);
  }

  private stream(i: Instance) {
    if (!i.client || !i.mirrorWidth) return;
    // Android turns its picture on the panel for landscape, so the picture is always upright portrait; the canvas
    // turns it. The emulator scales it to fit both sizes, and sends one each time the screen changes.
    const [w, h] = [i.mirrorWidth, Math.round((i.mirrorWidth * i.avd.height) / i.avd.width)];
    const call = i.client.streamScreenshot({ format: 'RGBA8888', width: w, height: h }, i.metadata) as GrpcTypes.ClientReadableStream<{ format: { width: number; height: number; rotation?: { rotation?: string } }; image: Uint8Array }>;
    i.stream = call;
    call.on('data', (img) => {
      i.pending = { avd: i.avd.name, width: img.format.width, height: img.format.height, rotation: ROTATIONS[img.format.rotation?.rotation ?? 'PORTRAIT'] ?? 0, data: img.image };
      // At most 30 pictures a second reach the canvas; one in between is replaced by the next.
      const wait = FRAME_INTERVAL - (Date.now() - i.lastSent);
      if (wait <= 0) this.flush(i);
      else i.timer ??= setTimeout(() => { i.timer = undefined; this.flush(i); }, wait);
    });
    call.on('error', () => { if (i.stream === call) i.stream = undefined; });
  }

  private flush(i: Instance) {
    if (!i.pending) return;
    i.lastSent = Date.now();
    this.onFrame(i.pending);
    i.pending = undefined;
  }

  /** A finger on the screen, in fractions of the screen in its natural, upright orientation. */
  async touch(name: string, t: EmulatorTouch) {
    const i = this.ready(name);
    const x = Math.round(Math.min(1, Math.max(0, t.x)) * i.avd.width);
    const y = Math.round(Math.min(1, Math.max(0, t.y)) * i.avd.height);
    const event = { touch_event: { touches: [{ x, y, identifier: t.id ?? 0, pressure: t.phase === 'up' ? 0 : 512, expiration: 'NEVER_EXPIRE' }] } };
    // Calls of their own could overtake each other, and a lift that overtook a move would leave the finger down.
    this.inputStream(i).write(event);
  }

  private inputStream(i: Instance) {
    if (i.input) return i.input;
    if (!i.client) throw new Error('The emulator isn’t running');
    const input = i.client.streamInputEvent(i.metadata, () => { if (i.input === input) i.input = undefined; }) as GrpcTypes.ClientWritableStream<unknown>;
    input.on('error', () => { if (i.input === input) i.input = undefined; });
    i.input = input;
    return input;
  }

  async key(name: string, key: EmulatorKey) { await this.call(this.ready(name), 'sendKey', { eventType: 'keypress', key }); }

  /** Types text. The emulator types ASCII only; other characters go through adb, which takes them one by one. */
  async type(name: string, text: string) {
    const i = this.ready(name);
    if (/^[\x20-\x7e\n\t]*$/.test(text)) { await this.call(i, 'sendKey', { text }); return; }
    const sdk = await sdkStatus();
    if (sdk.adb) await run(sdk.adb, ['-s', i.state.serial!, 'shell', 'input', 'text', text.replace(/ /g, '%s').replace(/(["'\\$`&|;<>()*?!#~])/g, '\\$1')], { timeout: 10_000 });
  }

  private ready(name: string) {
    const i = this.instances.get(name);
    if (!i || i.state.phase !== 'ready') throw new Error('The emulator isn’t ready');
    return i;
  }

  /** Saves the screen at full resolution to a folder, named as the simulated phones' screenshots are. Returns the file. */
  async screenshot(name: string, folder: string): Promise<string> {
    const i = this.ready(name);
    const shot = await this.call<{ image: Uint8Array }>(i, 'getScreenshot', { format: 'PNG' });
    const d = new Date();
    const two = (n: number) => String(n).padStart(2, '0');
    const stamp = `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} at ${two(d.getHours())}.${two(d.getMinutes())}.${two(d.getSeconds())}`;
    const file = join(folder, `Emulator Screenshot - ${i.avd.displayName} - ${stamp}.png`);
    await writeFile(file, shot.image);
    return file;
  }

  /** Puts the device in the canvas's appearance, text size, orientation, language and network. */
  async settings(name: string, s: EmulatorSettings) {
    const i = this.instances.get(name);
    if (!i) return;
    i.wanted = s;
    if (i.state.phase === 'ready') await this.apply(i, s);
  }

  private async apply(i: Instance, s: EmulatorSettings) {
    const sdk = await sdkStatus();
    if (!sdk.adb) return;
    const serial = i.state.serial!;
    const shell = (...a: string[]) => run(sdk.adb!, ['-s', serial, 'shell', ...a], { timeout: 15_000 });
    const emu = (...a: string[]) => run(sdk.adb!, ['-s', serial, 'emu', ...a], { timeout: 15_000 });
    const was = i.applied;
    i.applied = { ...s };
    if (was.colorScheme !== s.colorScheme) await shell('cmd', 'uimode', 'night', s.colorScheme === 'dark' ? 'yes' : 'no');
    if (was.textScale !== s.textScale) await shell('settings', 'put', 'system', 'font_scale', String(s.textScale));
    if (was.orientation !== s.orientation) {
      await shell('settings', 'put', 'system', 'accelerometer_rotation', '0');
      await shell('settings', 'put', 'system', 'user_rotation', s.orientation === 'landscape' ? '1' : '0');
    }
    // Android 13 and later set an app's language without changing the whole phone's, which needs no root.
    if (s.appId && (was.locale !== s.locale || was.appId !== s.appId)) await shell('cmd', 'locale', 'set-app-locales', s.appId, '--locales', s.locale || 'en-US');
    if (was.network !== s.network) {
      const n = network(s.network);
      const [speed, latency] = ({ wifi: ['full', 'none'], lte: ['lte', 'none'], '3g': ['umts', 'umts'], edge: ['edge', 'edge'], offline: ['full', 'none'] } as const)[n.id];
      await emu('network', 'speed', speed);
      await emu('network', 'delay', latency);
      if (n.offline || was.network === 'offline') await shell('cmd', 'connectivity', 'airplane-mode', n.offline ? 'enable' : 'disable');
    }
  }

  /** Ends emulators WinCode started, at once, for when WinCode quits. The job object ends any that are left. */
  dispose() { for (const i of this.instances.values()) this.disconnect(i); }
}
