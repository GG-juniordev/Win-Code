// Finds, downloads and installs new versions from WinCode's GitHub releases.
// electron-updater checks each download against the SHA-512 in the release's latest.yml.
import { app } from 'electron';
import electronUpdater, { type AppUpdater, type UpdateInfo } from 'electron-updater';
import type { UpdateState } from '@shared/types';

const FIRST = 15_000;
const EVERY = 6 * 60 * 60_000;

export class Updates {
  private state: UpdateState = { status: 'idle', current: app.getVersion() };
  private updater: AppUpdater | null = null;
  private quiet = true;
  private timer: NodeJS.Timeout | null = null;

  constructor(private emit: (s: UpdateState) => void, private automatic: () => boolean) {}

  start() {
    // Tests run with their own data folder and only talk to a server on this PC.
    const local = /^http:\/\/127\.0\.0\.1:\d+\/?$/.exec(process.env.WINCODE_UPDATE_URL ?? '')?.[0];
    if (!app.isPackaged || (process.env.WINCODE_USER_DATA && !local)) return;
    const u = electronUpdater.autoUpdater;
    if (local) u.setFeedURL({ provider: 'generic', url: local });
    u.autoDownload = false;
    u.autoInstallOnAppQuit = true;
    u.allowDowngrade = false;
    u.logger = null;
    u.on('update-available', (i) => this.set({ status: 'available', ...describe(i) }));
    u.on('update-not-available', () => this.set({ status: 'none' }));
    u.on('download-progress', (p) => this.set({ status: 'downloading', percent: Math.round(p.percent) }));
    u.on('update-downloaded', (i) => this.set({ status: 'ready', ...describe(i) }));
    this.updater = u;
    const look = () => { if (this.automatic()) void this.check(true); };
    setTimeout(look, local ? 500 : FIRST);
    this.timer = setInterval(look, EVERY);
  }
  stop() { if (this.timer) clearInterval(this.timer); }
  get() { return this.state; }

  private set(patch: Partial<UpdateState>) { this.state = { ...this.state, message: undefined, ...patch }; this.emit(this.state); }
  /** Background checks stay silent when the PC is offline or GitHub is busy. */
  private failed(e: unknown, back: UpdateState['status']) {
    const text = e instanceof Error ? e.message : String(e);
    this.set(this.quiet ? { status: back } : { status: 'error', message: /ENOTFOUND|ECONN|ETIMEDOUT|ERR_INTERNET|ERR_NETWORK|ERR_NAME/.test(text) ? 'WinCode could not reach GitHub. Check your connection and try again.' : /404|latest\.yml/.test(text) ? 'The newest release has no update files yet. Try again later.' : /sha512|checksum/i.test(text) ? 'The download was damaged, so it was not installed. Try again.' : text.split('\n')[0].slice(0, 300) });
  }

  async check(quiet = false): Promise<UpdateState> {
    if (['checking', 'downloading', 'ready'].includes(this.state.status)) return this.state;
    this.quiet = quiet;
    if (!this.updater) { this.set({ status: 'error', message: 'Updates only work in the installed app.' }); return this.state; }
    const before = this.state.status === 'available' ? 'available' : 'idle';
    this.set({ status: 'checking' });
    await this.updater.checkForUpdates().catch((e) => this.failed(e, before));
    return this.state;
  }
  async download() {
    if (!this.updater || !['available', 'error'].includes(this.state.status) || !this.state.version) return;
    this.quiet = false;
    this.set({ status: 'downloading', percent: 0 });
    await this.updater.downloadUpdate().catch((e) => this.failed(e, 'available'));
  }
  /** Closes WinCode, installs without questions into the same folder, and opens it again. */
  install() { if (this.state.status === 'ready') this.updater?.quitAndInstall(true, true); }
}

function describe(i: UpdateInfo): Pick<UpdateState, 'version' | 'notes' | 'size' | 'date'> {
  const notes = Array.isArray(i.releaseNotes) ? i.releaseNotes.map((n) => n.note ?? '').join('\n') : i.releaseNotes ?? '';
  return { version: i.version, notes: notes.slice(0, 60_000), size: i.files?.[0]?.size, date: i.releaseDate };
}
