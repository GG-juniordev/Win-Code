// EAS Build, Expo's cloud build service, for Expo apps that are set up for it: eas.json and a signed-in eas-cli.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { runCommand } from '../process/winSpawn';
import { findOnPath } from '../toolchain';

export function easPath(root: string): string | null {
  if (process.env.WINCODE_EAS) return process.env.WINCODE_EAS;
  const local = join(root, 'node_modules', '.bin', 'eas.cmd');
  return existsSync(local) ? local : findOnPath('eas.cmd');
}

/** The eas.json build profile for a phone: one with the development client, or internal distribution, not a simulator one. */
export function easProfile(easJson: string): string | null {
  let builds: Record<string, any>;
  try { builds = JSON.parse(easJson)?.build ?? {}; } catch { return null; }
  const usable = Object.entries(builds).filter(([, b]) => !b?.ios?.simulator);
  const pick = usable.find(([, b]) => b?.developmentClient) ?? usable.find(([, b]) => b?.distribution === 'internal');
  return pick?.[0] ?? null;
}

export interface EasBuild { id: string; status: string; url?: string; error?: string }

export const parseEasBuild = (json: any): EasBuild => {
  const b = Array.isArray(json) ? json[0] : json;
  return { id: b?.id, status: String(b?.status ?? 'NEW').toUpperCase(), url: b?.artifacts?.buildUrl ?? b?.artifacts?.applicationArchiveUrl, error: b?.error?.message };
};

export class EasBuildProvider {
  constructor(private root: string) {}

  private get exe() { return easPath(this.root); }
  private async eas(args: string[], env: NodeJS.ProcessEnv = {}) {
    const exe = this.exe;
    if (!exe) throw new Error('eas-cli isn’t installed. Install it with: npm install -g eas-cli');
    const r = await runCommand(exe, args, { cwd: this.root, env: { ...process.env, EAS_NO_VCS: '1', EXPO_NO_TELEMETRY: '1', ...env }, timeout: 600_000 });
    if (r.code !== 0) throw new Error((r.stderr || r.stdout).trim().split(/\r?\n/).filter(Boolean).at(-1) ?? 'eas-cli failed');
    return r.stdout;
  }

  /** The profile to build with, or why EAS can't build this app. */
  async check(): Promise<{ profile: string } | { problem: string }> {
    const file = join(this.root, 'eas.json');
    if (!existsSync(file)) return { problem: 'This Expo app has no eas.json. Run eas build:configure once to use EAS Build.' };
    const profile = easProfile(readFileSync(file, 'utf8'));
    if (!profile) return { problem: 'eas.json has no build profile for a phone. Add one with "developmentClient": true or "distribution": "internal".' };
    if (!this.exe) return { problem: 'eas-cli isn’t installed. Install it with: npm install -g eas-cli' };
    const who = await runCommand(this.exe, ['whoami'], { cwd: this.root, timeout: 30_000 });
    if (who.code !== 0) return { problem: 'Sign in to Expo with: eas login' };
    return { profile };
  }

  /** Starts a build without waiting for it. An App Store Connect key lets EAS sign it without asking for an Apple ID. */
  async start(profile: string, key?: { path: string; keyId: string; issuerId: string; teamId?: string }): Promise<EasBuild> {
    const env: NodeJS.ProcessEnv = key ? { EXPO_ASC_API_KEY_PATH: key.path, EXPO_ASC_KEY_ID: key.keyId, EXPO_ASC_ISSUER_ID: key.issuerId, ...(key.teamId ? { EXPO_APPLE_TEAM_ID: key.teamId } : {}) } : {};
    return parseEasBuild(JSON.parse(await this.eas(['build', '--platform', 'ios', '--profile', profile, '--non-interactive', '--no-wait', '--json'], env)));
  }
  async view(id: string): Promise<EasBuild> { return parseEasBuild(JSON.parse(await this.eas(['build:view', id, '--json']))); }
  async cancel(id: string) { await this.eas(['build:cancel', id]).catch(() => ''); }
}
