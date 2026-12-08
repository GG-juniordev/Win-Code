// Serves the preview runtime over HTTP and relays messages between the IDE and runtimes.
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { networkInterfaces } from 'node:os';
import { extname, join, normalize, sep } from 'node:path';
import { WebSocketServer, type WebSocket } from 'ws';
import { parseRuntimeMessage, type IdeToServer, type PreviewAssets, type PreviewConfig, type ServerToIde, type ServerToRuntime } from '@shared/previewProtocol';
import type { PreviewServerInfo } from '@shared/types';
import type { SourceFile } from '@preview/ast';

const MIME: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.png': 'image/png', '.wasm': 'application/wasm', '.ttf': 'font/ttf' };
const CSP = "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: https:; connect-src 'self' ws:; font-src 'self' data:; base-uri 'none'; form-action 'none'";

interface Client { id: string; name: string; desktop: boolean; socket: WebSocket }

export interface PreviewServerOptions {
  /** Directory holding the built runtime, or the dev server's origin. */
  assets: string;
  port: number;
  onMessage: (m: ServerToIde) => void;
  onInfo: (info: PreviewServerInfo) => void;
}

export class PreviewServer {
  readonly token = randomBytes(12).toString('base64url');
  port = 0;
  lanEnabled = false;
  private servers = new Map<string, Server>();
  private wss = new WebSocketServer({ noServer: true, maxPayload: 1 << 20 });
  private clients = new Map<string, Client>();
  private nextId = 1;
  private files = new Map<string, SourceFile>();
  private config: PreviewConfig = { selected: 0, colorScheme: 'light', dynamicType: 1, selectable: false, syncState: false };
  private assets: PreviewAssets = { colors: {}, images: {} };
  private ready = false;

  constructor(private opts: PreviewServerOptions) {}

  async start() {
    for (let port = this.opts.port; port < this.opts.port + 50; port++) {
      try {
        await this.listen('127.0.0.1', port);
        this.port = port;
        return;
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code !== 'EADDRINUSE' && (e as NodeJS.ErrnoException).code !== 'EACCES') throw e;
      }
    }
    throw new Error('No free port for the preview server');
  }

  private listen(host: string, port: number): Promise<void> {
    return new Promise((resolve, reject) => {
      const server = createServer((req, res) => void this.http(req, res));
      server.on('upgrade', (req, socket, head) => {
        if (!this.allowed(req)) { socket.end('HTTP/1.1 403 Forbidden\r\n\r\n'); return; }
        this.wss.handleUpgrade(req, socket, head, (ws) => this.accept(ws));
      });
      server.once('error', reject);
      server.listen(port, host, () => { server.off('error', reject); server.on('error', () => {}); this.servers.set(host, server); resolve(); });
    });
  }

  /** Sockets need the session token and a same-host origin, which blocks other web pages. */
  private allowed(req: IncomingMessage): boolean {
    const url = new URL(req.url ?? '/', 'http://x');
    const given = Buffer.from(url.searchParams.get('token') ?? '');
    const expected = Buffer.from(this.token);
    const origin = req.headers.origin;
    return url.pathname === '/socket' && given.length === expected.length && timingSafeEqual(given, expected) && (!origin || new URL(origin).host === req.headers.host);
  }

  private async http(req: IncomingMessage, res: ServerResponse) {
    const path = new URL(req.url ?? '/', 'http://x').pathname;
    const file = normalize(decodeURIComponent(path === '/' ? '/preview.html' : path)).replace(/^[\\/]+/, '');
    // Only the runtime page and its hashed assets are public, never the IDE itself.
    if (req.method !== 'GET' || file.includes('..') || !(file === 'preview.html' || file.startsWith(`assets${sep}`))) { res.writeHead(404).end(); return; }
    try {
      const body = await readFile(join(this.opts.assets, file));
      res.writeHead(200, { 'content-type': MIME[extname(file)] ?? 'application/octet-stream', 'content-security-policy': CSP, 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer', 'cache-control': file === 'preview.html' ? 'no-store' : 'max-age=31536000, immutable' });
      res.end(body);
    } catch {
      res.writeHead(404).end();
    }
  }

  private accept(socket: WebSocket) {
    const client: Client = { id: `c${this.nextId++}`, name: 'Device', desktop: false, socket };
    this.clients.set(client.id, client);
    if (this.ready) this.post(client, this.snapshot());
    socket.on('message', (data) => {
      const m = parseRuntimeMessage(String(data));
      if (!m) return;
      if (m.type === 'hello') { client.name = m.name; client.desktop = m.desktop; this.changed(); }
      if (m.type === 'state' && this.config.syncState) for (const c of this.clients.values()) if (c !== client) this.post(c, m);
      this.opts.onMessage({ ...m, client: client.id, clientName: client.name, desktop: client.desktop });
    });
    socket.on('close', () => { this.clients.delete(client.id); this.changed(); });
    socket.on('error', () => socket.terminate());
  }
  private post(c: Client, m: ServerToRuntime) { if (c.socket.readyState === c.socket.OPEN) c.socket.send(JSON.stringify(m)); }
  private snapshot(): ServerToRuntime { return { type: 'reset', files: [...this.files.values()], config: this.config, assets: this.assets }; }

  send(m: IdeToServer) {
    switch (m.type) {
      case 'reset': this.files = new Map(m.files.map((f) => [f.path, f])); this.config = m.config; this.assets = m.assets; this.ready = true; break;
      case 'file': this.files.set(m.file.path, m.file); break;
      case 'removeFile': this.files.delete(m.path); break;
      case 'config': this.config = m.config; break;
    }
    const text = JSON.stringify(m);
    for (const c of this.clients.values()) {
      if (c.socket.readyState !== c.socket.OPEN) continue;
      // Phones always interact; selection belongs to the desktop canvas.
      if (!c.desktop && (m.type === 'config' || m.type === 'reset')) c.socket.send(JSON.stringify({ ...m, config: { ...m.config, selectable: false } }));
      else c.socket.send(text);
    }
  }

  /** Chooses which non-loopback addresses can reach the server. `usb` never closes existing ones. */
  async expose(scope: 'none' | 'usb' | 'all') {
    if (scope === 'none') {
      for (const [host, server] of this.servers) if (host !== '127.0.0.1') { server.close(); server.closeAllConnections(); this.servers.delete(host); }
    } else {
      for (const a of lanAddresses()) if ((scope === 'all' || a.usb) && !this.servers.has(a.address)) await this.listen(a.address, this.port).catch(() => {});
    }
    this.lanEnabled = this.servers.size > 1;
    this.changed();
  }

  url(host: string, query = '') { return `http://${host}:${this.port}/?token=${this.token}${query}`; }

  info(): PreviewServerInfo {
    const urls = this.lanEnabled ? lanAddresses().filter((a) => this.servers.has(a.address)).map((a) => ({ label: a.label, url: this.url(a.address), usb: a.usb })) : [];
    return { port: this.port, localUrl: this.url('127.0.0.1', '&canvas'), lanEnabled: this.lanEnabled, urls, clients: [...this.clients.values()].map(({ id, name, desktop }) => ({ id, name, desktop })) };
  }
  private changed() { this.opts.onInfo(this.info()); }

  stop() {
    for (const c of this.clients.values()) c.socket.terminate();
    for (const s of this.servers.values()) { s.close(); s.closeAllConnections(); }
    this.servers.clear();
  }
}

export interface LanAddress { address: string; label: string; usb: boolean }

/** Private IPv4 addresses, with an iPhone's USB hotspot (172.20.10.x) first. */
export function lanAddresses(all = networkInterfaces()): LanAddress[] {
  const out: LanAddress[] = [];
  for (const [name, list] of Object.entries(all)) {
    for (const a of list ?? []) {
      if (a.family !== 'IPv4' || a.internal || a.address.startsWith('169.254.')) continue;
      if (/vEthernet|VirtualBox|VMware|Hyper-V|WSL|Loopback/i.test(name)) continue;
      // Apple uses this range for both USB and Wi-Fi hotspots; a Wi-Fi adapter means wireless.
      const usb = /^172\.20\.10\./.test(a.address) && !/wi-?fi|wlan|wireless/i.test(name);
      out.push({ address: a.address, label: usb ? 'iPhone USB' : name, usb });
    }
  }
  return out.sort((a, b) => Number(b.usb) - Number(a.usb));
}
