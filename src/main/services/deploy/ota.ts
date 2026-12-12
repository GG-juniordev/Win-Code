// Installs an app over the internet, as TestFlight does without TestFlight: an install page and manifest behind a
// random address, reached over HTTPS through a Cloudflare quick tunnel, for 15 minutes or one install.
import { randomBytes } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import QRCode from 'qrcode';
import type { OtaLink } from '@shared/deploy';
import type { ManagedProcess, ProcessHost } from '../process/processHost';
import type { IpaInfo } from './ipa';
import { writeXml } from './plist';

export const OTA_MINUTES = 15;

/** The manifest iOS reads before it downloads the app. */
export function manifest(ipaUrl: string, app: Pick<IpaInfo, 'bundleId' | 'version' | 'name'>): string {
  return writeXml({
    items: [{
      assets: [{ kind: 'software-package', url: ipaUrl }],
      metadata: { 'bundle-identifier': app.bundleId, 'bundle-version': app.version, kind: 'software', title: app.name },
    }],
  });
}

export const itmsLink = (manifestUrl: string) => `itms-services://?action=download-manifest&url=${encodeURIComponent(manifestUrl)}`;

const html = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
export function installPage(app: Pick<IpaInfo, 'name' | 'version'>, link: string): string {
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Install ${html(app.name)}</title>
<style>body{font:17px -apple-system,system-ui,sans-serif;margin:0;display:grid;place-items:center;min-height:100vh;background:#f2f2f7;color:#000}main{text-align:center;padding:24px}a{display:inline-block;margin-top:18px;padding:14px 28px;border-radius:14px;background:#007aff;color:#fff;text-decoration:none;font-weight:600}p{color:#6e6e73;font-size:14px;max-width:320px}</style></head>
<body><main><h1>${html(app.name)}</h1><div>Version ${html(app.version)}</div><a href="${html(link)}">Install</a><p>After it installs, open Settings › General › VPN &amp; Device Management if iOS asks you to trust the developer.</p></main></body></html>`;
}

/** Cloudflare prints the quick tunnel's address in its log. */
export function tunnelUrl(line: string): string | null {
  return /https:\/\/[a-z\d-]+\.trycloudflare\.com/i.exec(line)?.[0] ?? null;
}

export class OtaShare {
  private server: Server | null = null;
  private tunnel: ManagedProcess | null = null;
  private timer: NodeJS.Timeout | null = null;
  readonly token = randomBytes(18).toString('base64url');
  link: OtaLink | null = null;

  constructor(private host: ProcessHost, private cloudflared: string, private ipa: string, private app: IpaInfo, private onEnd: (why: string) => void) {}

  async start(): Promise<OtaLink> {
    const size = (await stat(this.ipa)).size;
    let base = '';
    const server = createServer((req, res) => {
      const path = (req.url ?? '').split('?')[0];
      const prefix = `/${this.token}/`;
      if (!path.startsWith(prefix)) { res.writeHead(404).end(); return; }
      const name = path.slice(prefix.length);
      if (name === '' ) { res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' }).end(installPage(this.app, itmsLink(`${base}${prefix}manifest.plist`))); return; }
      if (name === 'manifest.plist') { res.writeHead(200, { 'Content-Type': 'text/xml', 'Cache-Control': 'no-store' }).end(manifest(`${base}${prefix}app.ipa`, this.app)); return; }
      if (name === 'app.ipa') {
        res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Length': size });
        const stream = createReadStream(this.ipa);
        stream.pipe(res);
        // One install: the share ends soon after the app has been downloaded whole.
        res.on('finish', () => { setTimeout(() => this.stop('The app was installed.'), 20_000); });
        return;
      }
      res.writeHead(404).end();
    });
    this.server = server;
    const port = await new Promise<number>((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', () => resolve((server.address() as { port: number }).port)); });
    const tunnel = this.host.spawn({ label: 'cloudflared', file: this.cloudflared, args: ['tunnel', '--no-autoupdate', '--url', `http://127.0.0.1:${port}`], cwd: process.cwd() });
    this.tunnel = tunnel;
    base = await new Promise<string>((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error('Cloudflare didn’t open a tunnel within 40 seconds. Check this PC’s internet connection.')), 40_000);
      const off = tunnel.onLine((line) => { const url = tunnelUrl(line); if (url) { clearTimeout(timeout); off(); resolve(url); } });
      void tunnel.exited.then((code) => { clearTimeout(timeout); reject(new Error(`cloudflared stopped (exit code ${code ?? 'unknown'})`)); });
    }).catch(async (e) => { await this.stop(); throw e; });
    const page = `${base}/${this.token}/`;
    const expiresAt = Date.now() + OTA_MINUTES * 60_000;
    this.timer = setTimeout(() => void this.stop('The install link expired.'), OTA_MINUTES * 60_000);
    const qr = `data:image/svg+xml;base64,${Buffer.from(await QRCode.toString(page, { type: 'svg', margin: 1 })).toString('base64')}`;
    this.link = { url: page, qr, expiresAt };
    return this.link;
  }

  async stop(why?: string) {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    const had = Boolean(this.server);
    // Connections kept alive would otherwise go on answering after the share has ended.
    this.server?.close();
    this.server?.closeAllConnections();
    this.server = null;
    await this.tunnel?.stop();
    this.tunnel = null;
    if (had && why) this.onEnd(why);
  }
}
