// Serves the preview runtime over HTTP and relays messages between the IDE and runtimes.
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { networkInterfaces } from 'node:os';
import { extname, join, normalize, sep } from 'node:path';
import { WebSocketServer, type WebSocket } from 'ws';
import { parseRuntimeMessage, type IdeToServer, type PreviewAssets, type PreviewConfig, type ServerToIde, type ServerToRuntime } from '@shared/previewProtocol';
import type { PreviewNetwork, PreviewServerInfo } from '@shared/types';
import type { SourceFile } from '@preview/ast';
import { firewallFor, type Adapter, type WindowsState } from './windows';

const MIME: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.png': 'image/png', '.wasm': 'application/wasm', '.ttf': 'font/ttf' };
/** Kinds of files an app may ship in its bundle that the preview can use. */
const BUNDLE: Record<string, string> = {
  '.mp4': 'video/mp4', '.m4v': 'video/x-m4v', '.mov': 'video/quicktime', '.mp3': 'audio/mpeg', '.m4a': 'audio/mp4', '.wav': 'audio/wav', '.aac': 'audio/aac', '.caf': 'audio/x-caf',
  '.json': 'application/json', '.txt': 'text/plain; charset=utf-8', '.csv': 'text/csv; charset=utf-8', '.geojson': 'application/geo+json', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp', '.pdf': 'application/pdf',
};
export const isBundleFile = (name: string) => extname(name).toLowerCase() in BUNDLE;
const CSP = "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: https:; connect-src 'self' ws:; font-src 'self' data:; base-uri 'none'; form-action 'none'";

interface Client { id: string; name: string; desktop: boolean; address: string; alive: boolean; socket: WebSocket }

/** Close code telling a phone that its link is no longer valid. */
export const BAD_LINK = 4401;
const isLocal = (address: string) => address.startsWith('127.');

export interface PreviewServerOptions {
  /** Directory holding the built runtime, or the dev server's origin. */
  assets: string;
  port: number;
  /** Secret part of the phone link. Reusing it keeps Home Screen icons working after a restart. */
  token?: string;
  onLog: (text: string, error?: boolean) => void;
  onMessage: (m: ServerToIde) => void;
  onInfo: (info: PreviewServerInfo) => void;
}

export class PreviewServer {
  token: string;
  port = 0;
  /** Networks a phone could use, best first. */
  networks: PreviewNetwork[] = [];
  private server: Server | null = null;
  private instance = randomBytes(8).toString('hex');
  private heartbeat: NodeJS.Timeout | null = null;
  private logBudget = 60;
  private wss = new WebSocketServer({ noServer: true, maxPayload: 1 << 20 });
  private clients = new Map<string, Client>();
  private nextId = 1;
  private files = new Map<string, SourceFile>();
  private config: PreviewConfig = { ios: 26, selected: 0, colorScheme: 'light', dynamicType: 1, selectable: false, syncState: false, language: '', accessibility: false };
  private assets: PreviewAssets = { colors: {}, images: {} };
  /** Bundle files by name, with their paths on disk. */
  private bundle = new Map<string, string>();
  private ready = false;

  constructor(private opts: PreviewServerOptions) { this.token = opts.token ?? newToken(); }

  async start() {
    for (let port = this.opts.port; port < this.opts.port + 50; port++) {
      try {
        const server = await this.listen(port);
        this.port = port;
        // Windows lets two programs share a port when one picks a specific address, so make sure we answer.
        if (await this.reachable('127.0.0.1')) {
          this.server = server;
          this.heartbeat = setInterval(() => this.beat(), 4000);
          await this.setNetworks(null);
          return;
        }
        server.close();
        server.closeAllConnections();
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code !== 'EADDRINUSE' && (e as NodeJS.ErrnoException).code !== 'EACCES') throw e;
      }
    }
    throw new Error('No free port for the preview server');
  }

  /** Listens on every network, so phones connect over Wi-Fi or USB as soon as either appears. */
  private listen(port: number): Promise<Server> {
    return new Promise((resolve, reject) => {
      const server = createServer((req, res) => void this.http(req, res).catch(() => res.destroy()));
      server.on('upgrade', (req, socket, head) => {
        socket.on('error', () => socket.destroy());
        const url = parseUrl(req.url);
        if (url?.pathname !== '/socket') { socket.end('HTTP/1.1 404 Not Found\r\n\r\n'); return; }
        const address = req.socket.remoteAddress ?? '';
        this.wss.handleUpgrade(req, socket, head, (ws) => {
          if (this.valid(url.searchParams.get('token') ?? '')) { this.accept(ws, address); return; }
          // Browsers hide rejected handshakes from the page, so say why with a close code instead.
          ws.on('error', () => ws.terminate());
          ws.close(BAD_LINK, 'Invalid link');
          this.log(`${address} used an old or incomplete link. Scan the QR code again.`, true);
        });
      });
      server.once('error', reject);
      server.listen(port, '0.0.0.0', () => { server.off('error', reject); server.on('error', () => {}); resolve(server); });
    });
  }

  private valid(token: string): boolean {
    const given = Buffer.from(token);
    const expected = Buffer.from(this.token);
    return given.length === expected.length && timingSafeEqual(given, expected);
  }

  /** Anyone on the network can send requests, so cap how much they can write to the console. */
  private log(text: string, error = false) {
    if (this.logBudget <= 0) return;
    this.opts.onLog(--this.logBudget ? text.slice(0, 300) : 'Too many requests; hiding some.', error);
  }

  private beat() {
    this.logBudget = Math.min(60, this.logBudget + 10);
    // A locked or unplugged phone never closes its socket, so drop the ones that stop answering.
    for (const c of this.clients.values()) {
      if (!c.alive) { c.socket.terminate(); continue; }
      c.alive = false;
      c.socket.ping();
    }
  }

  private async http(req: IncomingMessage, res: ServerResponse) {
    const address = req.socket.remoteAddress ?? '';
    const path = parseUrl(req.url)?.pathname ?? '';
    // Log the path only: the query holds the link's secret.
    // Skip the canvas and our own health checks.
    if (!isLocal(address) && !(path === '/health' && address === req.socket.localAddress)) res.on('finish', () => this.log(`${address} ${req.method} ${path} → ${res.statusCode}`, res.statusCode >= 400 && path !== '/favicon.ico' && !path.startsWith('/apple-touch-icon')));
    // Nothing served here is secret; project code only travels over the socket, which needs the token.
    res.setHeader('access-control-allow-origin', '*');
    if (req.method === 'OPTIONS') { res.writeHead(204, { 'access-control-allow-methods': 'GET, HEAD, OPTIONS', 'access-control-allow-headers': '*' }).end(); return; }
    if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405).end(); return; }
    if (path === '/health') {
      res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store', 'x-wincode-instance': this.instance });
      res.end(JSON.stringify({ status: 'ok', clients: this.phones().length, port: this.port }));
      return;
    }
    if (path.startsWith('/bundle/')) { await this.bundled(req, res, safeDecode(path.slice(8))); return; }
    const file = normalize(['/', '/preview', '/preview/'].includes(path) ? '/preview.html' : safeDecode(path)).replace(/^[\\/]+/, '');
    // Only the runtime page and its hashed assets are public, never the IDE itself.
    if (file.includes('..') || !(file === 'preview.html' || file.startsWith(`assets${sep}`))) { res.writeHead(404).end(); return; }
    try {
      const body = await readFile(join(this.opts.assets, file));
      res.writeHead(200, { 'content-type': MIME[extname(file)] ?? 'application/octet-stream', 'content-security-policy': CSP, 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer', 'cache-control': file === 'preview.html' ? 'no-store' : 'max-age=31536000, immutable' });
      res.end(req.method === 'HEAD' ? undefined : body);
    } catch {
      res.writeHead(404).end();
    }
  }

  /** Serves a file the app ships, in parts when asked, as video players do. It is project content, so it needs the link's secret. */
  private async bundled(req: IncomingMessage, res: ServerResponse, name: string) {
    const file = this.bundle.get(name);
    if (!this.valid(parseUrl(req.url)?.searchParams.get('token') ?? '') || !file || !isBundleFile(name)) { res.writeHead(404).end(); return; }
    const size = (await stat(file)).size;
    const range = /^bytes=(\d*)-(\d*)$/.exec(String(req.headers.range ?? ''));
    let [start, end] = [0, size - 1];
    if (range) {
      [start, end] = range[1] ? [Number(range[1]), range[2] ? Math.min(Number(range[2]), size - 1) : size - 1] : [Math.max(0, size - Number(range[2])), size - 1];
      if (start > end || start >= size) { res.writeHead(416, { 'content-range': `bytes */${size}` }).end(); return; }
    }
    res.writeHead(range ? 206 : 200, { 'content-type': BUNDLE[extname(name).toLowerCase()], 'content-length': end - start + 1, 'accept-ranges': 'bytes', ...(range ? { 'content-range': `bytes ${start}-${end}/${size}` } : {}), 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
    if (req.method === 'HEAD') { res.end(); return; }
    createReadStream(file, { start, end }).on('error', () => res.destroy()).pipe(res);
  }

  /** Asks /health at an address and checks that this server, not another program, replied. */
  async reachable(address: string): Promise<boolean> {
    try {
      const r = await fetch(`http://${address}:${this.port}/health`, { signal: AbortSignal.timeout(2000) });
      await r.arrayBuffer();
      return r.headers.get('x-wincode-instance') === this.instance;
    } catch {
      return false;
    }
  }

  /** Refreshes the networks phones can use, with what Windows says about each one. */
  async setNetworks(windows: WindowsState | null) {
    const next = await Promise.all(lanAddresses(undefined, windows?.adapters).map(async (a) => ({ ...a, firewall: firewallFor(a.profile, windows), reachable: await this.reachable(a.address) })));
    if (JSON.stringify(next) === JSON.stringify(this.networks)) return;
    this.networks = next;
    this.changed();
  }

  private accept(socket: WebSocket, address: string) {
    const client: Client = { id: `c${this.nextId++}`, name: '', desktop: false, address, alive: true, socket };
    this.clients.set(client.id, client);
    if (this.ready) this.post(client, this.snapshot());
    socket.on('pong', () => { client.alive = true; });
    socket.on('message', (data) => {
      client.alive = true;
      const m = parseRuntimeMessage(String(data));
      if (!m) return;
      if (m.type === 'hello') { const first = !client.name; client.name = m.name || 'Device'; client.desktop = m.desktop; if (first && !m.desktop) this.log(`${client.name} connected from ${address}`); this.changed(); }
      if (m.type === 'state' && this.config.syncState) for (const c of this.clients.values()) if (c !== client) this.post(c, m);
      this.opts.onMessage({ ...m, client: client.id, clientName: client.name || 'Device', desktop: client.desktop });
    });
    socket.on('close', () => { this.clients.delete(client.id); if (client.name && !client.desktop) this.log(`${client.name} disconnected (${address})`); this.changed(); });
    socket.on('error', () => socket.terminate());
  }
  /** Connected phones that have introduced themselves. */
  private phones() { return [...this.clients.values()].filter((c) => c.name && !c.desktop); }
  private post(c: Client, m: ServerToRuntime) { if (c.socket.readyState === c.socket.OPEN) c.socket.send(JSON.stringify(m)); }
  private snapshot(): ServerToRuntime { return { type: 'reset', files: [...this.files.values()], config: this.config, assets: this.assets }; }

  send(m: IdeToServer) {
    switch (m.type) {
      case 'reset': {
        this.files = new Map(m.files.map((f) => [f.path, f]));
        this.config = m.config;
        // Clients get addresses, never paths on this computer.
        this.bundle = new Map(Object.entries(m.assets.bundle ?? {}).filter(([n]) => isBundleFile(n)));
        this.assets = { ...m.assets, bundle: Object.fromEntries([...this.bundle.keys()].map((n) => [n, `/bundle/${encodeURIComponent(n)}`])) };
        m = { ...m, assets: this.assets };
        this.ready = true;
        break;
      }
      case 'file': this.files.set(m.file.path, m.file); break;
      case 'removeFile': this.files.delete(m.path); break;
      case 'config': this.config = m.config; break;
      // Phones that connect later need the latest versions too.
      case 'strings': this.assets = { ...this.assets, strings: m.strings, sourceLanguage: m.sourceLanguage }; break;
      case 'store': this.assets = { ...this.assets, store: m.store }; break;
    }
    const text = JSON.stringify(m);
    for (const c of this.clients.values()) {
      if (c.socket.readyState !== c.socket.OPEN) continue;
      // Phones always interact; selection belongs to the desktop canvas.
      if (!c.desktop && (m.type === 'config' || m.type === 'reset')) c.socket.send(JSON.stringify({ ...m, config: { ...m.config, selectable: false } }));
      else c.socket.send(text);
    }
  }

  /** Makes old links and Home Screen icons stop working, and disconnects the phones using them. */
  resetLink(): string {
    this.token = newToken();
    for (const c of this.clients.values()) if (!c.desktop || !isLocal(c.address)) c.socket.close(BAD_LINK, 'Link was reset');
    this.changed();
    return this.token;
  }

  url(host: string) { return `http://${host}:${this.port}/preview?token=${this.token}`; }

  info(): PreviewServerInfo {
    return {
      port: this.port,
      localUrl: `${this.url('127.0.0.1')}&canvas`,
      urls: this.networks.map((n) => ({ ...n, url: this.url(n.address) })),
      clients: [...this.clients.values()].filter((c) => c.name).map(({ id, name, desktop, address }) => ({ id, name, desktop, address })),
    };
  }
  private changed() { this.opts.onInfo(this.info()); }

  stop() {
    if (this.heartbeat) clearInterval(this.heartbeat);
    for (const c of this.clients.values()) c.socket.terminate();
    this.server?.close();
    this.server?.closeAllConnections();
    this.server = null;
  }
}

const newToken = () => randomBytes(12).toString('base64url');
const parseUrl = (url = '/') => { try { return new URL(url, 'http://x'); } catch { return null; } };
const safeDecode = (path: string) => { try { return decodeURIComponent(path); } catch { return ''; } };

// Networks that exist only inside this PC, by adapter description, name or hardware address.
const VIRTUAL = /vEthernet|VirtualBox|VMware|Hyper-V|WSL|Loopback|Docker|Npcap/i;
const VIRTUAL_MAC = /^(0a:00:27|08:00:27|00:50:56|00:0c:29|00:15:5d)/i;
const VPN = /VPN|TAP-|Wintun|WireGuard|Tailscale|ZeroTier|OpenVPN/i;

/** IPv4 addresses a phone could reach, best first: USB tethering, then networks with a router. */
export function lanAddresses(all = networkInterfaces(), adapters: Adapter[] = []): PreviewNetwork[] {
  const out: (PreviewNetwork & { rank: number })[] = [];
  for (const [name, list] of Object.entries(all)) {
    for (const a of list ?? []) {
      if (a.family !== 'IPv4' || a.internal || a.address.startsWith('169.254.')) continue;
      const info = adapters.find((x) => x.address === a.address);
      const text = `${name} ${info?.description ?? ''}`;
      if (VIRTUAL.test(text) || VIRTUAL_MAC.test(a.mac ?? '')) continue;
      const wifi = /wi-?fi|wlan|wireless|802\.11/i.test(text);
      // Apple uses 172.20.10.x for both USB and Wi-Fi hotspots; a Wi-Fi adapter means wireless.
      const usb = /Apple Mobile Device Ethernet/i.test(text) || (a.address.startsWith('172.20.10.') && !wifi);
      const rank = usb ? 0 : VPN.test(text) ? 4 : info && !info.gateway ? 3 : wifi ? 1 : 2;
      out.push({ address: a.address, label: usb ? 'USB Tethering' : wifi ? 'Wi-Fi' : name, usb, network: info?.network ?? '', profile: info?.profile ?? 0, firewall: 'unknown', reachable: true, rank });
    }
  }
  return out.sort((a, b) => a.rank - b.rank).map(({ rank: _, ...a }) => a);
}
