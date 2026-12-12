// Keeps the App Store Connect key, the development certificate WinCode made with it, and what it last gave GitHub,
// encrypted with Windows' data protection through Electron's safeStorage.
import { existsSync, readFileSync } from 'node:fs';
import { mkdir, rename, rm, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import type { SigningStatus } from '@shared/deploy';
import type { AscKey, SavedCertificate } from './appStoreConnect';

export interface Crypt { isEncryptionAvailable(): boolean; encryptString(s: string): Buffer; decryptString(b: Buffer): string }

/** What was given to a repository last, so an unchanged setup isn't sent again. */
export interface RepoSigning { bundleId: string; devices: string[]; certificate: string; profileName: string; at: number }

interface Stored { key?: AscKey; teamId?: string; certificate?: SavedCertificate; repos?: Record<string, RepoSigning> }

export class SigningStore {
  private data: Stored = {};

  constructor(private file: string, private crypt: Crypt) {
    try {
      if (existsSync(file) && crypt.isEncryptionAvailable()) this.data = JSON.parse(crypt.decryptString(readFileSync(file)));
    } catch {
      // A file this user's Windows account can't decrypt, such as one copied from another PC, is ignored.
      this.data = {};
    }
  }

  get key() { return this.data.key; }
  get certificate() { return this.data.certificate; }
  repo(name: string): RepoSigning | undefined { return this.data.repos?.[name]; }

  status(): SigningStatus {
    const k = this.data.key;
    return { configured: Boolean(k), issuerId: k?.issuerId, keyId: k?.keyId, teamId: this.data.teamId, encryptionAvailable: this.crypt.isEncryptionAvailable() };
  }

  async setKey(key: AscKey) {
    // A new key may belong to another team, whose certificate this isn't.
    const sameTeam = this.data.key?.issuerId === key.issuerId;
    this.data = sameTeam ? { ...this.data, key } : { key };
    await this.save();
  }
  async remember(patch: { teamId?: string; certificate?: SavedCertificate; repo?: [string, RepoSigning] }) {
    if (patch.teamId) this.data.teamId = patch.teamId;
    if (patch.certificate) this.data.certificate = patch.certificate;
    if (patch.repo) this.data.repos = { ...this.data.repos, [patch.repo[0]]: patch.repo[1] };
    await this.save();
  }
  async clear() { this.data = {}; await rm(this.file, { force: true }); }

  private async save() {
    if (!this.crypt.isEncryptionAvailable()) throw new Error('Windows can’t encrypt the key for this account, so WinCode won’t store it.');
    await mkdir(dirname(this.file), { recursive: true });
    const temp = `${this.file}.tmp`;
    await writeFile(temp, this.crypt.encryptString(JSON.stringify(this.data)));
    await rename(temp, this.file);
  }
}
