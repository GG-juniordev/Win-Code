// What an .ipa holds: the app's identity, and whether, and for which iPhones, it is signed.
import { readFile, stat } from 'node:fs/promises';
import { unzipSync } from 'fflate';
import { parsePlist, profileFromCms, type PlistValue } from './plist';

export interface IpaInfo {
  bundleId: string;
  name: string;
  version: string;
  build: string;
  /** False when the app has no signature, as a build for Sideloadly or AltServer has. */
  signed: boolean;
  profile?: {
    name: string;
    teamId: string;
    expires: Date;
    /** Phones the app installs on. Absent for profiles that allow any phone of the team's company. */
    devices?: string[];
    allDevices: boolean;
    kind: 'development' | 'ad-hoc' | 'enterprise' | 'app-store';
  };
}

const str = (v: PlistValue | undefined) => (typeof v === 'string' ? v : '');
const dict = (v: PlistValue | undefined): Record<string, PlistValue> => (v && typeof v === 'object' && !Array.isArray(v) && !(v instanceof Date) && !Buffer.isBuffer(v) ? v : {});

export async function readIpa(file: string): Promise<IpaInfo> {
  if ((await stat(file)).size > 4 * 2 ** 30) throw new Error('This app is larger than 4 GB, which WinCode can’t read');
  const data = new Uint8Array(await readFile(file));
  let entries: Record<string, Uint8Array>;
  // The app's own Info.plist and profile sit directly in Payload/<Name>.app/.
  const own = (name: string) => /^Payload\/[^/]+\.app\/(Info\.plist|embedded\.mobileprovision|_CodeSignature\/CodeResources)$/.test(name);
  try { entries = unzipSync(data, { filter: (f) => own(f.name) }); } catch { throw new Error('This file isn’t an iPhone app (.ipa)'); }
  const find = (suffix: string) => Object.entries(entries).find(([n]) => n.endsWith(suffix))?.[1];
  const plist = find('/Info.plist');
  if (!plist) throw new Error('This file isn’t an iPhone app: it has no Payload/*.app/Info.plist');
  const info = dict(parsePlist(Buffer.from(plist)));
  const out: IpaInfo = {
    bundleId: str(info.CFBundleIdentifier),
    name: str(info.CFBundleDisplayName) || str(info.CFBundleName) || 'App',
    version: str(info.CFBundleShortVersionString) || '1.0',
    build: str(info.CFBundleVersion) || '1',
    signed: Boolean(find('_CodeSignature/CodeResources')),
  };
  const raw = find('/embedded.mobileprovision');
  const profile = raw && profileFromCms(Buffer.from(raw));
  if (profile) {
    const ent = dict(profile.Entitlements);
    const devices = Array.isArray(profile.ProvisionedDevices) ? profile.ProvisionedDevices.map(String) : undefined;
    const allDevices = profile.ProvisionsAllDevices === true;
    out.profile = {
      name: str(profile.Name),
      teamId: Array.isArray(profile.TeamIdentifier) ? String(profile.TeamIdentifier[0] ?? '') : '',
      expires: profile.ExpirationDate instanceof Date ? profile.ExpirationDate : new Date(0),
      devices,
      allDevices,
      kind: allDevices ? 'enterprise' : !devices ? 'app-store' : ent['get-task-allow'] === true ? 'development' : 'ad-hoc',
    };
  }
  return out;
}

const normal = (udid: string) => udid.replace(/-/g, '').toLowerCase();

/** Why this app can't be installed on the phone, or null when its signature allows it. */
export function signingProblem(ipa: IpaInfo, udid: string, now = new Date()): string | null {
  if (!ipa.signed || !ipa.profile) return 'This app isn’t signed, so an iPhone won’t install it. Set up signing, or open it in Sideloadly or AltServer, which sign it with your Apple ID.';
  const p = ipa.profile;
  if (p.expires.getTime() < now.getTime()) return `The app’s provisioning profile “${p.name}” expired on ${p.expires.toLocaleDateString()}. Build it again to get a new one.`;
  if (p.kind === 'app-store') return 'This build is for the App Store and TestFlight, which install it; it won’t install from a PC. Build for development or ad hoc.';
  if (p.allDevices) return null;
  if (!p.devices?.some((d) => normal(d) === normal(udid))) return `This phone isn’t in the app’s provisioning profile “${p.name}”. WinCode adds it when you set up signing; then build again.`;
  return null;
}
