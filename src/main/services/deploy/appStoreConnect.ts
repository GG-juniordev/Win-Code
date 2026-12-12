// Signing for iPhones, set up from Windows with an App Store Connect API key: a development certificate, the phones,
// the app's bundle ID and a provisioning profile, which a cloud build then signs the app with.
import { createPrivateKey, generateKeyPairSync, randomBytes, sign } from 'node:crypto';
import forge from 'node-forge';
import { profileFromCms } from './plist';

export interface AscKey { issuerId: string; keyId: string; /** The .p8 file's text. */ privateKey: string }

const b64url = (b: Buffer | string) => Buffer.from(b).toString('base64url');

/** The token App Store Connect asks for: ES256, signed with the key, for at most 20 minutes. */
export function ascToken(key: AscKey, now = Date.now()): string {
  const header = { alg: 'ES256', kid: key.keyId, typ: 'JWT' };
  const iat = Math.floor(now / 1000);
  const claims = { iss: key.issuerId, iat, exp: iat + 19 * 60, aud: 'appstoreconnect-v1' };
  const body = `${b64url(JSON.stringify(header))}.${b64url(JSON.stringify(claims))}`;
  const signature = sign('sha256', Buffer.from(body), { key: createPrivateKey(key.privateKey), dsaEncoding: 'ieee-p1363' });
  return `${body}.${b64url(signature)}`;
}

/** Checks a key before it is saved, with words for what is wrong. */
export function checkKey(key: AscKey): string | null {
  if (!/^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i.test(key.issuerId.trim())) return 'The Issuer ID is a long code with dashes, shown above the keys in App Store Connect › Users and Access › Integrations.';
  if (!/^[A-Z\d]{10}$/.test(key.keyId.trim())) return 'The Key ID is 10 letters and digits, shown next to the key.';
  try {
    const k = createPrivateKey(key.privateKey);
    if (k.asymmetricKeyType !== 'ec') return 'This isn’t an App Store Connect key. Choose the AuthKey_….p8 file you downloaded.';
  } catch {
    return 'This isn’t an App Store Connect key. Choose the AuthKey_….p8 file you downloaded.';
  }
  return null;
}

interface Resource { id: string; type: string; attributes: Record<string, any> }
type Fetch = typeof fetch;

export class AppStoreConnect {
  static base = 'https://api.appstoreconnect.apple.com/v1';
  constructor(private key: AscKey, private fetcher: Fetch = fetch, private base = process.env.WINCODE_ASC_URL || AppStoreConnect.base) {}

  async request<T = { data: Resource | Resource[] }>(method: string, path: string, body?: unknown): Promise<T> {
    const r = await this.fetcher(`${this.base}${path}`, {
      method,
      headers: { Authorization: `Bearer ${ascToken(this.key)}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(60_000),
    });
    if (r.status === 204) return undefined as T;
    const json = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(ascError(r.status, json));
    return json as T;
  }
  private async list(path: string): Promise<Resource[]> { return (await this.request<{ data: Resource[] }>('GET', path)).data; }

  /** A development certificate of WinCode's that Apple still lists, or a new one made from a new private key. */
  async certificate(saved?: SavedCertificate): Promise<SavedCertificate> {
    if (saved && new Date(saved.expires).getTime() > Date.now() + 86_400_000) {
      const still = await this.request<{ data: Resource }>('GET', `/certificates/${encodeURIComponent(saved.id)}`).then(() => true, () => false);
      if (still) return saved;
    }
    const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
    const keyPem = privateKey.export({ type: 'pkcs1', format: 'pem' }).toString();
    const csr = forge.pki.createCertificationRequest();
    csr.publicKey = forge.pki.publicKeyFromPem(publicKey.export({ type: 'spki', format: 'pem' }).toString());
    csr.setSubject([{ name: 'commonName', value: 'WinCode Development' }, { name: 'countryName', value: 'US' }]);
    csr.sign(forge.pki.privateKeyFromPem(keyPem), forge.md.sha256.create());
    const created = await this.request<{ data: Resource }>('POST', '/certificates', {
      data: { type: 'certificates', attributes: { certificateType: 'DEVELOPMENT', csrContent: forge.pki.certificationRequestToPem(csr) } },
    });
    const a = created.data.attributes;
    return { id: created.data.id, keyPem, certificate: a.certificateContent, expires: a.expirationDate ?? new Date(Date.now() + 365 * 86_400_000).toISOString(), name: a.name ?? a.displayName ?? 'Apple Development' };
  }

  /** Registers the phones Apple doesn't know yet, and returns the ids of all of them. */
  async devices(phones: { udid: string; name: string }[]): Promise<string[]> {
    const ids: string[] = [];
    for (const p of phones) {
      const found = (await this.list(`/devices?filter[udid]=${encodeURIComponent(p.udid)}&limit=5`)).find((d) => d.attributes.udid?.toLowerCase() === p.udid.toLowerCase());
      if (found) {
        if (found.attributes.status === 'DISABLED') await this.request('PATCH', `/devices/${found.id}`, { data: { type: 'devices', id: found.id, attributes: { status: 'ENABLED' } } });
        ids.push(found.id);
        continue;
      }
      const name = p.name.replace(/[^\w .'-]/g, '').slice(0, 50) || 'iPhone';
      ids.push((await this.request<{ data: Resource }>('POST', '/devices', { data: { type: 'devices', attributes: { name, udid: p.udid, platform: 'IOS' } } })).data.id);
    }
    return ids;
  }

  async bundleId(identifier: string, appName: string): Promise<string> {
    const found = (await this.list(`/bundleIds?filter[identifier]=${encodeURIComponent(identifier)}&limit=200`)).find((b) => b.attributes.identifier === identifier);
    if (found) return found.id;
    const name = `${appName} WinCode`.replace(/[^A-Za-z\d ]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60) || 'WinCode App';
    return (await this.request<{ data: Resource }>('POST', '/bundleIds', { data: { type: 'bundleIds', attributes: { identifier, name, platform: 'IOS' } } })).data.id;
  }

  /** A new development profile for the app, the certificate and the phones, in place of WinCode's last one. */
  async profile(bundleId: string, identifier: string, certificate: string, devices: string[]): Promise<{ name: string; content: string }> {
    const name = `WinCode ${identifier}`.slice(0, 100);
    for (const old of await this.list(`/profiles?filter[name]=${encodeURIComponent(name)}&limit=50`)) if (old.attributes.name === name) await this.request('DELETE', `/profiles/${old.id}`);
    const created = await this.request<{ data: Resource }>('POST', '/profiles', {
      data: {
        type: 'profiles',
        attributes: { name, profileType: 'IOS_APP_DEVELOPMENT' },
        relationships: {
          bundleId: { data: { type: 'bundleIds', id: bundleId } },
          certificates: { data: [{ type: 'certificates', id: certificate }] },
          devices: { data: devices.map((id) => ({ type: 'devices', id })) },
        },
      },
    });
    return { name, content: created.data.attributes.profileContent };
  }
}

export interface SavedCertificate { id: string; keyPem: string; /** Base64 DER. */ certificate: string; expires: string; name: string }

export function ascError(status: number, json: any): string {
  const e = json?.errors?.[0];
  const detail = [e?.title, e?.detail].filter(Boolean).join(': ');
  if (status === 401) return 'App Store Connect refused the key. Check the Issuer ID and Key ID, and that the key hasn’t been revoked.';
  if (status === 403) return `This key can’t do that${detail ? ` (${detail})` : ''}. Create a key with the Admin role in App Store Connect › Users and Access › Integrations.`;
  if (status === 409 && /certificate/i.test(detail)) return `Apple allows only a few development certificates, and this team has them all. Revoke one you don’t use at developer.apple.com › Certificates, then try again. (${detail})`;
  if (status === 429) return 'App Store Connect is limiting requests. Wait a minute, then try again.';
  return `App Store Connect: ${detail || `error ${status}`}`;
}

/** The certificate and its key in one password-protected file, as `security import` on macOS reads it. */
export function makeP12(cert: SavedCertificate, password: string): Buffer {
  const der = Buffer.from(cert.certificate, 'base64');
  const certificate = forge.pki.certificateFromAsn1(forge.asn1.fromDer(forge.util.createBuffer(der.toString('binary'))));
  const p12 = forge.pkcs12.toPkcs12Asn1(forge.pki.privateKeyFromPem(cert.keyPem), [certificate], password, { algorithm: '3des', friendlyName: cert.name });
  return Buffer.from(forge.asn1.toDer(p12).getBytes(), 'binary');
}

export interface SigningFiles {
  teamId: string;
  profileName: string;
  /** Base64 of each, as the workflow's secrets hold them. */
  p12: string;
  password: string;
  profile: string;
  certificate: SavedCertificate;
}

/** Everything a cloud build needs to sign the app for these phones. */
export async function signingFiles(asc: AppStoreConnect, o: { identifier: string; appName: string; phones: { udid: string; name: string }[]; saved?: SavedCertificate }): Promise<SigningFiles> {
  const certificate = await asc.certificate(o.saved);
  const devices = await asc.devices(o.phones);
  const bundle = await asc.bundleId(o.identifier, o.appName);
  const profile = await asc.profile(bundle, o.identifier, certificate.id, devices);
  const plist = profileFromCms(Buffer.from(profile.content, 'base64'));
  const team = Array.isArray(plist?.TeamIdentifier) ? String(plist!.TeamIdentifier[0]) : '';
  if (!team) throw new Error('Apple’s provisioning profile has no team in it. Try again.');
  const password = randomBytes(18).toString('base64url');
  return { teamId: team, profileName: profile.name, p12: makeP12(certificate, password).toString('base64'), password, profile: profile.content, certificate };
}

/** The secrets the WinCode workflow reads, by name. */
export const secretsFor = (f: SigningFiles): Record<string, string> => ({
  APPLE_CERTIFICATE_P12_BASE64: f.p12,
  APPLE_CERTIFICATE_PASSWORD: f.password,
  APPLE_PROVISIONING_PROFILE_BASE64: f.profile,
  APPLE_TEAM_ID: f.teamId,
});
