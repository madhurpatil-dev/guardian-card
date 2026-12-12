import { ChangeDetectorRef, Component, OnInit, ViewChild, ElementRef } from '@angular/core';
import { FormsModule } from '@angular/forms';
import QRCode from 'qrcode';
import { EmergencyCardData, EmergencyCardStorageService, ProfileMetadata } from './emergency-card-storage.service';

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

type ViewMode = 'editor' | 'responder';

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
  profiles: ProfileMetadata[] = [];
  currentProfileId: string | null = null;
  viewMode: ViewMode = 'editor';
  responderProfileId: string | null = null;
  showProfileModal = false;
  editingProfileId: string | null = null;
  newProfileName = '';
  responderPassphrase = '';
  responderCard: EmergencyCardData | null = null;

  @ViewChild('responderModal') responderModal!: ElementRef<HTMLDialogElement>;
  @ViewChild('profileModal') profileModal!: ElementRef<HTMLDialogElement>;

  constructor(
    private readonly storage: EmergencyCardStorageService,
    private readonly cdr: ChangeDetectorRef,
  ) {}

  ngOnInit(): void {
    try {
      this.hasSavedCard = this.storage.hasSavedCard();
      this.profiles = this.storage.getProfiles();
      this.currentProfileId = this.storage.getCurrentProfileId();
      if (this.currentProfileId) {
        this.loadCurrentProfile();
      }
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

  get responderMedicalDetails(): CardDetail[] {
    if (!this.responderCard) return [];
    return [
      { label: 'Allergies', value: this.responderCard.allergies },
      { label: 'Medications', value: this.responderCard.medications },
      { label: 'Medical notes', value: this.responderCard.medicalNotes },
    ].filter((detail) => Boolean(detail.value.trim()));
  }

  get responderContactDetails(): CardDetail[] {
    if (!this.responderCard) return [];
    return [
      { label: 'Emergency contact', value: this.responderCard.emergencyName },
      { label: 'Phone', value: this.responderCard.emergencyPhone },
      { label: 'Email', value: this.responderCard.emergencyEmail },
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
      const profileId = this.editingProfileId || this.currentProfileId;
      const savedProfileId = await this.storage.save(
        { ...this.card, photoDataUrl: this.photoDataUrl },
        this.passphrase,
        profileId || undefined
      );
      this.profiles = this.storage.getProfiles();
      this.currentProfileId = savedProfileId;
      this.editingProfileId = null;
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
    if (!this.currentProfileId) {
      this.error = 'No profile selected to unlock.';
      return;
    }
    this.isWorking = true;
    try {
      const card = await this.storage.load(this.passphrase, this.currentProfileId);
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

  async loadCurrentProfile(): Promise<void> {
    if (!this.currentProfileId) return;
    this.status = `Selected profile: ${this.getCurrentProfileName()}. Enter passphrase to unlock.`;
  }

  getCurrentProfileName(): string {
    const profile = this.profiles.find(p => p.id === this.currentProfileId);
    return profile?.name || 'Unknown';
  }

  async selectProfile(profileId: string): Promise<void> {
    this.currentProfileId = profileId;
    this.storage.setCurrentProfileId(profileId);
    this.card = { ...EMPTY_CARD };
    this.photoDataUrl = '';
    this.qrDataUrl = '';
    this.passphrase = '';
    this.clearMessages();
    await this.loadCurrentProfile();
  }

  openProfileModal(profileId: string | null = null): void {
    this.editingProfileId = profileId;
    if (profileId) {
      const profile = this.profiles.find(p => p.id === profileId);
      this.newProfileName = profile?.name || '';
    } else {
      this.newProfileName = '';
    }
    this.showProfileModal = true;
    const dialog = this.profileModal.nativeElement;
    if (dialog && !dialog.open) dialog.showModal();
  }

  closeProfileModal(): void {
    this.showProfileModal = false;
    this.editingProfileId = null;
    this.newProfileName = '';
    const dialog = this.profileModal.nativeElement;
    if (dialog?.open) dialog.close();
  }

  async saveProfile(): Promise<void> {
    if (!this.newProfileName.trim()) {
      this.error = 'Enter a profile name.';
      return;
    }
    this.isWorking = true;
    try {
      if (this.editingProfileId) {
        // Rename existing profile
        const index = await this.storage.getIndex();
        const profile = index.profiles.find(p => p.id === this.editingProfileId);
        if (profile) {
          profile.name = this.newProfileName.trim();
          await this.storage.saveIndex(index);
          this.profiles = this.storage.getProfiles();
          this.status = 'Profile renamed.';
        }
      } else {
        // Create new profile
        const index = await this.storage.getIndex();
        const id = crypto.randomUUID();
        index.profiles.push({
          id,
          name: this.newProfileName.trim(),
          bloodGroup: '',
          hasPhoto: false,
          updatedAt: Date.now(),
        });
        index.currentProfileId = id;
        await this.storage.saveIndex(index);
        this.profiles = this.storage.getProfiles();
        this.currentProfileId = id;
        this.card = { ...EMPTY_CARD, fullName: this.newProfileName.trim() };
        this.photoDataUrl = '';
        this.qrDataUrl = '';
        this.status = 'New profile created. Add details and save to encrypt.';
      }
      this.closeProfileModal();
    } catch (error) {
      this.error = error instanceof Error ? error.message : 'Could not save profile.';
    } finally {
      this.isWorking = false;
      this.cdr.markForCheck();
    }
  }

  async deleteProfile(profileId: string): Promise<void> {
    if (!confirm('Delete this profile? This cannot be undone.')) return;
    this.clearMessages();
    this.isWorking = true;
    try {
      await this.storage.remove(profileId);
      this.profiles = this.storage.getProfiles();
      this.currentProfileId = this.storage.getCurrentProfileId();
      if (this.currentProfileId) {
        await this.loadCurrentProfile();
      } else {
        this.card = { ...EMPTY_CARD };
        this.photoDataUrl = '';
        this.qrDataUrl = '';
      }
      this.hasSavedCard = this.profiles.length > 0;
      this.status = 'Profile deleted.';
    } catch {
      this.error = 'Could not delete the profile.';
    } finally {
      this.isWorking = false;
      this.cdr.markForCheck();
    }
  }

  async openResponderView(profileId: string): Promise<void> {
    this.responderProfileId = profileId;
    this.responderPassphrase = '';
    this.responderCard = null;
    this.viewMode = 'responder';
    const dialog = this.responderModal.nativeElement;
    if (dialog) dialog.showModal();
  }

  closeResponderView(): void {
    const dialog = this.responderModal.nativeElement;
    if (dialog) dialog.close();
    this.viewMode = 'editor';
    this.responderProfileId = null;
    this.responderCard = null;
    this.responderPassphrase = '';
  }

  async unlockResponderCard(): Promise<void> {
    this.clearMessages();
    if (!this.responderPassphrase) {
      this.error = 'Enter the passphrase used to save this profile.';
      return;
    }
    if (!this.responderProfileId) return;
    this.isWorking = true;
    try {
      const card = await this.storage.load(this.responderPassphrase, this.responderProfileId);
      if (!card) {
        this.error = 'Could not unlock. Check the passphrase.';
      } else {
        this.responderCard = card;
        this.responderPassphrase = '';
        this.status = 'Profile unlocked for responder view.';
      }
    } catch (error) {
      this.error = error instanceof Error ? error.message : 'Could not unlock the profile.';
    } finally {
      this.isWorking = false;
      this.cdr.markForCheck();
    }
  }

  printResponderCard(): void {
    if (!this.responderCard) return;
    this.clearMessages();
    window.print();
  }

  clearSavedCard(): void {
    try {
      this.storage.removeAll();
      this.profiles = [];
      this.currentProfileId = null;
      this.hasSavedCard = false;
      this.card = { ...EMPTY_CARD };
      this.photoDataUrl = '';
      this.qrDataUrl = '';
      this.passphrase = '';
      this.status = 'All saved cards were removed from this browser.';
    } catch {
      this.error = 'Could not remove the saved cards.';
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
      this.error = 'Enter the card holder&rsquo;s name to create an emergency card.';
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