import { Injectable } from '@angular/core';

export interface EmergencyCardData {
  fullName: string;
  bloodGroup: string;
  allergies: string;
  medications: string;
  medicalNotes: string;
  emergencyName: string;
  emergencyPhone: string;
  emergencyEmail: string;
  photoDataUrl: string;
}

export interface ProfileMetadata {
  id: string;
  name: string;
  bloodGroup: string;
  hasPhoto: boolean;
  updatedAt: number;
}

interface EncryptedCard {
  version: 1;
  salt: string;
  iv: string;
  ciphertext: string;
}

interface ProfilesIndex {
  version: 1;
  profiles: ProfileMetadata[];
  currentProfileId: string | null;
}

const PROFILES_INDEX_KEY = 'guardian-card-profiles-index-v1';
const PROFILE_PREFIX = 'guardian-card-profile-';
const LEGACY_STORAGE_KEY = 'safereach-emergency-card-v1';

@Injectable({ providedIn: 'root' })
export class EmergencyCardStorageService {
  async save(card: EmergencyCardData, passphrase: string, profileId?: string): Promise<string> {
    const cryptoApi = this.cryptoApi();
    const salt = cryptoApi.getRandomValues(new Uint8Array(16));
    const iv = cryptoApi.getRandomValues(new Uint8Array(12));
    const key = await this.deriveKey(passphrase, this.asBuffer(salt), cryptoApi);
    const encoded = new TextEncoder().encode(JSON.stringify(card));
    const ciphertext = await cryptoApi.subtle.encrypt({ name: 'AES-GCM', iv }, key, encoded);
    const payload: EncryptedCard = {
      version: 1,
      salt: this.toBase64(salt),
      iv: this.toBase64(iv),
      ciphertext: this.toBase64(new Uint8Array(ciphertext)),
    };
    const storage = this.storage();

    // Generate profile ID if not provided
    const id = profileId || crypto.randomUUID();
    const profileKey = `${PROFILE_PREFIX}${id}`;

    storage.setItem(profileKey, JSON.stringify(payload));

    // Update index
    const index = await this.getIndex();
    const now = Date.now();
    const existingProfile = index.profiles.find(p => p.id === id);

    const metadata: ProfileMetadata = {
      id,
      name: card.fullName,
      bloodGroup: card.bloodGroup,
      hasPhoto: Boolean(card.photoDataUrl),
      updatedAt: now,
    };

    if (existingProfile) {
      index.profiles = index.profiles.map(p => p.id === id ? metadata : p);
    } else {
      index.profiles = [...index.profiles, metadata];
    }
    index.currentProfileId = id;
    await this.saveIndex(index);

    return id;
  }

  async load(passphrase: string, profileId: string): Promise<EmergencyCardData | null> {
    const storage = this.storage();
    const profileKey = `${PROFILE_PREFIX}${profileId}`;
    const serialized = storage.getItem(profileKey);
    if (!serialized) return null;

    try {
      const payload = JSON.parse(serialized) as EncryptedCard;
      if (payload.version !== 1 || !payload.salt || !payload.iv || !payload.ciphertext) {
        throw new Error('Invalid saved card');
      }
      const cryptoApi = this.cryptoApi();
      const key = await this.deriveKey(passphrase, this.asBuffer(this.fromBase64(payload.salt)), cryptoApi);
      const decrypted = await cryptoApi.subtle.decrypt(
        { name: 'AES-GCM', iv: this.asBuffer(this.fromBase64(payload.iv)) },
        key,
        this.asBuffer(this.fromBase64(payload.ciphertext)),
      );
      const card = this.sanitize(JSON.parse(new TextDecoder().decode(decrypted)));

      // Update current profile in index
      const index = await this.getIndex();
      index.currentProfileId = profileId;
      await this.saveIndex(index);

      return card;
    } catch {
      throw new Error('Could not unlock the saved card. Check the passphrase and try again.');
    }
  }

  async getIndex(): Promise<ProfilesIndex> {
    const storage = this.storage();
    const serialized = storage.getItem(PROFILES_INDEX_KEY);
    if (!serialized) {
      return { version: 1, profiles: [], currentProfileId: null };
    }
    try {
      return JSON.parse(serialized) as ProfilesIndex;
    } catch {
      return { version: 1, profiles: [], currentProfileId: null };
    }
  }

  async saveIndex(index: ProfilesIndex): Promise<void> {
    const storage = this.storage();
    storage.setItem(PROFILES_INDEX_KEY, JSON.stringify(index));
  }

  getProfiles(): ProfileMetadata[] {
    const storage = this.storage();
    const serialized = storage.getItem(PROFILES_INDEX_KEY);
    if (!serialized) return [];
    try {
      const index = JSON.parse(serialized) as ProfilesIndex;
      return index.profiles;
    } catch {
      return [];
    }
  }

  getCurrentProfileId(): string | null {
    const storage = this.storage();
    const serialized = storage.getItem(PROFILES_INDEX_KEY);
    if (!serialized) return null;
    try {
      const index = JSON.parse(serialized) as ProfilesIndex;
      return index.currentProfileId;
    } catch {
      return null;
    }
  }

  setCurrentProfileId(profileId: string): void {
    const storage = this.storage();
    const serialized = storage.getItem(PROFILES_INDEX_KEY);
    if (serialized) {
      try {
        const index = JSON.parse(serialized) as ProfilesIndex;
        index.currentProfileId = profileId;
        storage.setItem(PROFILES_INDEX_KEY, JSON.stringify(index));
      } catch {
        // Ignore parse errors
      }
    }
  }

  hasSavedCard(): boolean {
    const storage = this.storage();
    return Boolean(storage.getItem(PROFILES_INDEX_KEY) || storage.getItem(LEGACY_STORAGE_KEY));
  }

  async remove(profileId: string): Promise<void> {
    const storage = this.storage();
    const profileKey = `${PROFILE_PREFIX}${profileId}`;
    storage.removeItem(profileKey);

    const index = await this.getIndex();
    index.profiles = index.profiles.filter(p => p.id !== profileId);
    if (index.currentProfileId === profileId) {
      index.currentProfileId = index.profiles[0]?.id || null;
    }
    await this.saveIndex(index);
  }

  async removeAll(): Promise<void> {
    const storage = this.storage();
    const index = await this.getIndex();
    for (const profile of index.profiles) {
      storage.removeItem(`${PROFILE_PREFIX}${profile.id}`);
    }
    storage.removeItem(PROFILES_INDEX_KEY);
    storage.removeItem(LEGACY_STORAGE_KEY);
  }

  private async deriveKey(passphrase: string, salt: ArrayBuffer, cryptoApi: Crypto): Promise<CryptoKey> {
    const material = await cryptoApi.subtle.importKey('raw', new TextEncoder().encode(passphrase), 'PBKDF2', false, ['deriveKey']);
    return cryptoApi.subtle.deriveKey(
      { name: 'PBKDF2', salt, iterations: 210000, hash: 'SHA-256' },
      material,
      { name: 'AES-GCM', length: 256 },
      false,
      ['encrypt', 'decrypt'],
    );
  }

  private sanitize(value: unknown): EmergencyCardData {
    if (!value || typeof value !== 'object') throw new Error('Invalid saved card');
    const data = value as Record<string, unknown>;
    const field = (key: keyof EmergencyCardData): string => typeof data[key] === 'string' ? data[key].slice(0, 1000) : '';
    return {
      fullName: field('fullName'),
      bloodGroup: field('bloodGroup'),
      allergies: field('allergies'),
      medications: field('medications'),
      medicalNotes: field('medicalNotes'),
      emergencyName: field('emergencyName'),
      emergencyPhone: field('emergencyPhone'),
      emergencyEmail: field('emergencyEmail'),
      photoDataUrl: field('photoDataUrl'),
    };
  }

  private cryptoApi(): Crypto {
    if (!globalThis.crypto?.subtle) throw new Error('Encrypted storage is not supported by this browser.');
    return globalThis.crypto;
  }

  private storage(): Storage {
    if (!globalThis.localStorage) throw new Error('Local storage is unavailable in this browser.');
    return globalThis.localStorage;
  }

  private toBase64(value: Uint8Array): string {
    return btoa(String.fromCharCode(...value));
  }

  private fromBase64(value: string): Uint8Array {
    return Uint8Array.from(atob(value), (character) => character.charCodeAt(0));
  }

  private asBuffer(value: Uint8Array): ArrayBuffer {
    return value.buffer.slice(value.byteOffset, value.byteOffset + value.byteLength) as ArrayBuffer;
  }
}
