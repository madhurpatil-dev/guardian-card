import { ChangeDetectorRef, Component, OnInit } from '@angular/core';
import { FormsModule } from '@angular/forms';
import QRCode from 'qrcode';
import { EmergencyCardData, EmergencyCardStorageService } from './emergency-card-storage.service';

interface CardDetail {
  label: string;
  value: string;
}

const EMPTY_CARD: EmergencyCardData = {
  fullName: '',
  bloodGroup: '',
  allergies: '',
  medications: '',
  medicalNotes: '',
  emergencyName: '',
  emergencyPhone: '',
  emergencyEmail: '',
  photoDataUrl: '',
};

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [FormsModule],
  templateUrl: './app.component.html',
})
export class AppComponent implements OnInit {
  card: EmergencyCardData = { ...EMPTY_CARD };
  passphrase = '';
  qrDataUrl = '';
  photoDataUrl = '';
  status = '';
  error = '';
  isWorking = false;
  hasSavedCard = false;

  constructor(
    private readonly storage: EmergencyCardStorageService,
    private readonly cdr: ChangeDetectorRef,
  ) {}

  ngOnInit(): void {
    try {
      this.hasSavedCard = this.storage.hasSavedCard();
    } catch {
      this.error = 'Local storage is unavailable. You can still create and download a card.';
    }
  }

  get isReady(): boolean {
    return Boolean(this.card.fullName.trim());
  }

  get medicalDetails(): CardDetail[] {
    return [
      { label: 'Allergies', value: this.card.allergies },
      { label: 'Medications', value: this.card.medications },
      { label: 'Medical notes', value: this.card.medicalNotes },
    ].filter((detail) => Boolean(detail.value.trim()));
  }

  get contactDetails(): CardDetail[] {
    return [
      { label: 'Emergency contact', value: this.card.emergencyName },
      { label: 'Phone', value: this.card.emergencyPhone },
      { label: 'Email', value: this.card.emergencyEmail },
    ].filter((detail) => Boolean(detail.value.trim()));
  }

  private get qrPayload(): string {
    return [
      'EMERGENCY CARD',
      this.card.fullName.trim() ? `Name: ${this.card.fullName.trim()}` : '',
      this.card.bloodGroup.trim() ? `Blood group: ${this.card.bloodGroup.trim()}` : '',
      this.card.allergies.trim() ? `Allergies: ${this.card.allergies.trim()}` : '',
      this.card.medications.trim() ? `Medications: ${this.card.medications.trim()}` : '',
      this.card.emergencyName.trim() ? `Emergency contact: ${this.card.emergencyName.trim()}` : '',
      this.card.emergencyPhone.trim() ? `Phone: ${this.card.emergencyPhone.trim()}` : '',
    ].filter(Boolean).join('\n');
  }

  onCardChange(): void {
    this.clearMessages();
    this.qrDataUrl = '';
  }

  async generateQr(): Promise<void> {
    this.clearMessages();
    if (!this.validate()) return;
    this.isWorking = true;
    try {
      this.qrDataUrl = await QRCode.toDataURL(this.qrPayload, {
        width: 720,
        margin: 3,
        errorCorrectionLevel: 'H',
        color: { dark: '#172746', light: '#ffffff' },
      });
      this.status = 'QR code generated. Anyone who scans it can read the included information.';
    } catch {
      this.error = 'Could not generate the QR code. Reduce the amount of text and try again.';
    } finally {
      this.isWorking = false;
      this.cdr.markForCheck();
    }
  }

  async saveEncrypted(): Promise<void> {
    this.clearMessages();
    if (!this.validate() || !this.validatePassphrase()) return;
    this.isWorking = true;
    try {
      await this.storage.save({ ...this.card, photoDataUrl: this.photoDataUrl }, this.passphrase);
      this.hasSavedCard = true;
      this.status = 'Your card is encrypted and saved only in this browser.';
      this.passphrase = '';
    } catch (error) {
      this.error = error instanceof Error ? error.message : 'Could not save your encrypted card.';
    } finally {
      this.isWorking = false;
      this.cdr.markForCheck();
    }
  }

  async unlockSavedCard(): Promise<void> {
    this.clearMessages();
    if (!this.passphrase) {
      this.error = 'Enter the passphrase used to save your card.';
      return;
    }
    this.isWorking = true;
    try {
      const card = await this.storage.load(this.passphrase);
      if (!card) {
        this.error = 'No encrypted card is saved on this device.';
      } else {
        this.card = { ...card };
        this.photoDataUrl = card.photoDataUrl;
        this.passphrase = '';
        this.qrDataUrl = '';
        this.status = 'Saved emergency card unlocked.';
      }
    } catch (error) {
      this.error = error instanceof Error ? error.message : 'Could not unlock the saved card.';
    } finally {
      this.isWorking = false;
      this.cdr.markForCheck();
    }
  }

  clearSavedCard(): void {
    try {
      this.storage.remove();
      this.hasSavedCard = false;
      this.status = 'The encrypted card was removed from this browser.';
    } catch {
      this.error = 'Could not remove the saved card.';
    }
  }

  printCard(): void {
    this.clearMessages();
    if (!this.validate()) return;
    window.print();
  }

  downloadQr(): void {
    if (!this.qrDataUrl) return;
    const link = document.createElement('a');
    link.href = this.qrDataUrl;
    link.download = 'guardian-card-emergency-card-qr.png';
    link.click();
  }

  async onPhotoSelected(event: Event): Promise<void> {
    this.clearMessages();
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      this.error = 'Choose a JPG, PNG, or WebP photo.';
      return;
    }
    if (file.size > 8 * 1024 * 1024) {
      this.error = 'Choose a photo smaller than 8 MB.';
      return;
    }
    this.isWorking = true;
    try {
      this.photoDataUrl = await this.resizePhoto(file);
      this.status = 'Photo added to the card. It is processed only in this browser.';
    } catch {
      this.error = 'The selected photo could not be processed.';
    } finally {
      this.isWorking = false;
    }
  }

  removePhoto(): void {
    this.photoDataUrl = '';
    this.status = 'Photo removed from the card.';
  }

  reset(): void {
    this.card = { ...EMPTY_CARD };
    this.photoDataUrl = '';
    this.qrDataUrl = '';
    this.passphrase = '';
    this.clearMessages();
  }

  private validate(): boolean {
    if (!this.card.fullName.trim()) {
      this.error = 'Enter the card holder’s name to create an emergency card.';
      return false;
    }
    if (this.card.emergencyEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(this.card.emergencyEmail)) {
      this.error = 'Enter a valid emergency contact email address.';
      return false;
    }
    return true;
  }

  private validatePassphrase(): boolean {
    if (this.passphrase.length < 12) {
      this.error = 'Use a passphrase with at least 12 characters to encrypt the saved card.';
      return false;
    }
    return true;
  }

  private clearMessages(): void {
    this.status = '';
    this.error = '';
  }

  private resizePhoto(file: File): Promise<string> {
    return new Promise((resolve, reject) => {
      const image = new Image();
      const sourceUrl = URL.createObjectURL(file);
      image.onload = () => {
        URL.revokeObjectURL(sourceUrl);
        const size = Math.min(480, image.naturalWidth, image.naturalHeight);
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const context = canvas.getContext('2d');
        if (!context) return reject(new Error('Canvas unavailable'));
        const side = Math.min(image.naturalWidth, image.naturalHeight);
        context.drawImage(image, (image.naturalWidth - side) / 2, (image.naturalHeight - side) / 2, side, side, 0, 0, size, size);
        resolve(canvas.toDataURL('image/jpeg', 0.88));
      };
      image.onerror = () => {
        URL.revokeObjectURL(sourceUrl);
        reject(new Error('Invalid image'));
      };
      image.src = sourceUrl;
    });
  }
}
