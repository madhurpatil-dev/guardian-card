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

interface EncryptedCard {
  version: 1;
  salt: string;
  iv: string;
  ciphertext: string;
}

const STORAGE_KEY = 'guardian-card-emergency-card-v1';
const LEGACY_STORAGE_KEY = 'safereach-emergency-card-v1';

@Injectable({ providedIn: 'root' })
export class EmergencyCardStorageService {
  async save(card: EmergencyCardData, passphrase: string): Promise<void> {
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
    storage.setItem(STORAGE_KEY, JSON.stringify(payload));
    storage.removeItem(LEGACY_STORAGE_KEY);
  }

  async load(passphrase: string): Promise<EmergencyCardData | null> {
    const storage = this.storage();
    const savedKey = storage.getItem(STORAGE_KEY) ? STORAGE_KEY : LEGACY_STORAGE_KEY;
    const serialized = storage.getItem(savedKey);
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
      if (savedKey === LEGACY_STORAGE_KEY) {
        storage.setItem(STORAGE_KEY, serialized);
        storage.removeItem(LEGACY_STORAGE_KEY);
      }
      return card;
    } catch {
      throw new Error('Could not unlock the saved card. Check the passphrase and try again.');
    }
  }

  hasSavedCard(): boolean {
    const storage = this.storage();
    return Boolean(storage.getItem(STORAGE_KEY) || storage.getItem(LEGACY_STORAGE_KEY));
  }

  remove(): void {
    const storage = this.storage();
    storage.removeItem(STORAGE_KEY);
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
