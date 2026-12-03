import QRCode from 'qrcode';
import './style.css';

const STORAGE_KEY = 'safereach-emergency-card-v1';
const fields = ['fullName', 'bloodGroup', 'allergies', 'medications', 'medicalNotes', 'emergencyName', 'emergencyPhone', 'emergencyEmail'];
const form = document.querySelector('#card-form');
const message = document.querySelector('#message');
const photoInput = document.querySelector('#photo');
const preview = document.querySelector('#card-preview');
const photoPreview = document.querySelector('#photo-preview');
const photoPreviewWrap = document.querySelector('#photo-preview-wrap');
const qrImage = document.querySelector('#qr-image');
let photoDataUrl = '';
let qrDataUrl = '';

function cardData() {
  return Object.fromEntries(fields.map((field) => [field, document.querySelector(`#${field}`).value.trim()]));
}

function showMessage(text, kind = 'success') {
  message.textContent = text;
  message.className = `message ${kind}`;
  message.hidden = false;
}

function clearMessage() {
  message.hidden = true;
  message.textContent = '';
}

function setValue(id, value) {
  document.querySelector(`#${id}`).textContent = value;
}

function addDetail(parent, title, value) {
  if (!value) return;
  const item = document.createElement('div');
  const label = document.createElement('strong');
  const text = document.createElement('p');
  label.textContent = title;
  text.textContent = value;
  item.append(label, text);
  parent.append(item);
}

function renderCard() {
  const card = cardData();
  const isReady = Boolean(card.fullName);
  preview.classList.toggle('empty', !isReady);
  document.querySelector('.empty-state').hidden = isReady;
  document.querySelector('#card-content').hidden = !isReady;
  if (!isReady) return;

  setValue('preview-name', card.fullName);
  const blood = document.querySelector('#preview-blood');
  blood.textContent = card.bloodGroup ? `Blood group  ${card.bloodGroup}` : '';
  blood.hidden = !card.bloodGroup;

  const image = document.querySelector('#preview-photo');
  image.src = photoDataUrl;
  image.alt = `${card.fullName} photo`;
  image.hidden = !photoDataUrl;

  const medical = document.querySelector('#preview-medical');
  medical.replaceChildren();
  addDetail(medical, 'Allergies', card.allergies);
  addDetail(medical, 'Medications', card.medications);
  addDetail(medical, 'Medical notes', card.medicalNotes);
  medical.hidden = !medical.childElementCount;

  const contact = document.querySelector('#preview-contact');
  contact.replaceChildren();
  addDetail(contact, 'Emergency contact', card.emergencyName);
  addDetail(contact, 'Phone', card.emergencyPhone);
  addDetail(contact, 'Email', card.emergencyEmail);
  contact.hidden = !contact.childElementCount;
}

function payloadFor(card) {
  return [
    'EMERGENCY CARD',
    `Name: ${card.fullName}`,
    card.bloodGroup ? `Blood group: ${card.bloodGroup}` : '',
    card.allergies ? `Allergies: ${card.allergies}` : '',
    card.medications ? `Medications: ${card.medications}` : '',
    card.emergencyName ? `Emergency contact: ${card.emergencyName}` : '',
    card.emergencyPhone ? `Phone: ${card.emergencyPhone}` : '',
  ].filter(Boolean).join('\n');
}

function validateCard(card) {
  if (!card.fullName) {
    showMessage('Enter the card holder’s name before continuing.', 'error');
    document.querySelector('#fullName').focus();
    return false;
  }
  if (card.emergencyEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(card.emergencyEmail)) {
    showMessage('Enter a valid emergency contact email address.', 'error');
    document.querySelector('#emergencyEmail').focus();
    return false;
  }
  return true;
}

function bytesToBase64(bytes) {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function base64ToBytes(value) {
  return Uint8Array.from(atob(value), (character) => character.charCodeAt(0));
}

function arrayBuffer(bytes) {
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
}

function cryptoApi() {
  if (!globalThis.crypto?.subtle) throw new Error('Secure encrypted storage requires HTTPS or localhost in a supported browser.');
  return globalThis.crypto;
}

function localStore() {
  try {
    return globalThis.localStorage;
  } catch {
    throw new Error('Browser storage is unavailable. Check your browser privacy settings.');
  }
}

async function deriveKey(passphrase, salt, api) {
  const material = await api.subtle.importKey('raw', new TextEncoder().encode(passphrase), 'PBKDF2', false, ['deriveKey']);
  return api.subtle.deriveKey(
    { name: 'PBKDF2', salt, iterations: 210000, hash: 'SHA-256' },
    material,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

async function saveCard() {
  clearMessage();
  const card = cardData();
  const passphrase = document.querySelector('#passphrase').value;
  if (!validateCard(card)) return;
  if (passphrase.length < 12) {
    showMessage('Use a passphrase with at least 12 characters to encrypt this card.', 'error');
    document.querySelector('#passphrase').focus();
    return;
  }
  try {
    const api = cryptoApi();
    const salt = api.getRandomValues(new Uint8Array(16));
    const iv = api.getRandomValues(new Uint8Array(12));
    const key = await deriveKey(passphrase, arrayBuffer(salt), api);
    const plaintext = new TextEncoder().encode(JSON.stringify({ ...card, photoDataUrl }));
    const ciphertext = await api.subtle.encrypt({ name: 'AES-GCM', iv }, key, plaintext);
    localStore().setItem(STORAGE_KEY, JSON.stringify({
      version: 1,
      salt: bytesToBase64(salt),
      iv: bytesToBase64(iv),
      ciphertext: bytesToBase64(new Uint8Array(ciphertext)),
    }));
    document.querySelector('#passphrase').value = '';
    updateVaultActions();
    showMessage('Your card is encrypted and saved only in this browser.');
  } catch (error) {
    showMessage(error instanceof Error ? error.message : 'Could not save your encrypted card.', 'error');
  }
}

function sanitizeCard(value) {
  if (!value || typeof value !== 'object') throw new Error('The saved card data is invalid.');
  const clean = Object.fromEntries(fields.map((field) => [field, typeof value[field] === 'string' ? value[field].slice(0, 1000) : '']));
  clean.photoDataUrl = typeof value.photoDataUrl === 'string' && value.photoDataUrl.startsWith('data:image/jpeg;base64,')
    ? value.photoDataUrl.slice(0, 1_000_000)
    : '';
  return clean;
}

async function openSavedCard() {
  clearMessage();
  const passphrase = document.querySelector('#passphrase').value;
  if (!passphrase) {
    showMessage('Enter the passphrase you used to save your card.', 'error');
    document.querySelector('#passphrase').focus();
    return;
  }
  try {
    const raw = localStore().getItem(STORAGE_KEY);
    if (!raw) throw new Error('No encrypted card is saved on this device.');
    const saved = JSON.parse(raw);
    if (saved.version !== 1 || !saved.salt || !saved.iv || !saved.ciphertext) throw new Error('The saved card data is invalid.');
    const api = cryptoApi();
    const key = await deriveKey(passphrase, arrayBuffer(base64ToBytes(saved.salt)), api);
    const decrypted = await api.subtle.decrypt(
      { name: 'AES-GCM', iv: arrayBuffer(base64ToBytes(saved.iv)) },
      key,
      arrayBuffer(base64ToBytes(saved.ciphertext)),
    );
    const card = sanitizeCard(JSON.parse(new TextDecoder().decode(decrypted)));
    fields.forEach((field) => { document.querySelector(`#${field}`).value = card[field]; });
    photoDataUrl = card.photoDataUrl;
    syncPhotoPreview();
    renderCard();
    document.querySelector('#passphrase').value = '';
    clearQr();
    showMessage('Saved emergency card unlocked.');
  } catch (error) {
    showMessage(error instanceof Error && error.name === 'OperationError'
      ? 'Could not unlock the saved card. Check the passphrase and try again.'
      : error instanceof Error ? error.message : 'Could not unlock the saved card.', 'error');
  }
}

function updateVaultActions() {
  try {
    const saved = Boolean(localStore().getItem(STORAGE_KEY));
    document.querySelector('#open-card').hidden = !saved;
    document.querySelector('#delete-card').hidden = !saved;
  } catch (error) {
    showMessage(error instanceof Error ? error.message : 'Browser storage is unavailable.', 'error');
  }
}

function removeSavedCard() {
  try {
    localStore().removeItem(STORAGE_KEY);
    updateVaultActions();
    showMessage('The encrypted card was removed from this browser.');
  } catch (error) {
    showMessage(error instanceof Error ? error.message : 'Could not remove the saved card.', 'error');
  }
}

function clearQr() {
  qrDataUrl = '';
  document.querySelector('#qr-preview').hidden = true;
  document.querySelector('#download-qr').hidden = true;
}

function syncPhotoPreview() {
  photoPreview.src = photoDataUrl;
  photoPreviewWrap.hidden = !photoDataUrl;
  document.querySelector('#remove-photo').hidden = !photoDataUrl;
}

async function resizePhoto(file) {
  const sourceUrl = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = sourceUrl;
    await image.decode();
    const size = Math.min(480, image.naturalWidth, image.naturalHeight);
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Photo processing is unavailable in this browser.');
    const side = Math.min(image.naturalWidth, image.naturalHeight);
    context.drawImage(image, (image.naturalWidth - side) / 2, (image.naturalHeight - side) / 2, side, side, 0, 0, size, size);
    return canvas.toDataURL('image/jpeg', 0.88);
  } finally {
    URL.revokeObjectURL(sourceUrl);
  }
}

form.addEventListener('input', () => {
  clearMessage();
  renderCard();
  clearQr();
});

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  clearMessage();
  const card = cardData();
  if (!validateCard(card)) return;
  const button = form.querySelector('[type="submit"]');
  button.disabled = true;
  button.textContent = 'Creating QR code…';
  try {
    qrDataUrl = await QRCode.toDataURL(payloadFor(card), {
      width: 720,
      margin: 3,
      errorCorrectionLevel: 'H',
      color: { dark: '#172746', light: '#ffffff' },
    });
    qrImage.src = qrDataUrl;
    document.querySelector('#qr-preview').hidden = false;
    document.querySelector('#download-qr').hidden = false;
    showMessage('QR code generated. Anyone who scans it can read the included information.');
  } catch {
    showMessage('Could not generate the QR code. Reduce the amount of text and try again.', 'error');
  } finally {
    button.disabled = false;
    button.innerHTML = 'Generate QR code <span aria-hidden="true">↗</span>';
  }
});

photoInput.addEventListener('change', async () => {
  clearMessage();
  const file = photoInput.files?.[0];
  photoInput.value = '';
  if (!file) return;
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
    showMessage('Choose a JPG, PNG, or WebP photo.', 'error');
    return;
  }
  if (file.size > 8 * 1024 * 1024) {
    showMessage('Choose a photo smaller than 8 MB.', 'error');
    return;
  }
  try {
    photoDataUrl = await resizePhoto(file);
    syncPhotoPreview();
    renderCard();
    clearQr();
    showMessage('Photo added. It was processed only in this browser.');
  } catch (error) {
    showMessage(error instanceof Error ? error.message : 'Could not process the selected photo.', 'error');
  }
});

document.querySelector('#remove-photo').addEventListener('click', () => {
  photoDataUrl = '';
  syncPhotoPreview();
  renderCard();
  clearQr();
});

document.querySelector('#print-card').addEventListener('click', () => {
  clearMessage();
  if (!validateCard(cardData())) return;
  window.print();
});

document.querySelector('#download-qr').addEventListener('click', () => {
  if (!qrDataUrl) return;
  const link = document.createElement('a');
  link.href = qrDataUrl;
  link.download = 'safereach-emergency-card-qr.png';
  link.click();
});

document.querySelector('#clear-form').addEventListener('click', () => {
  form.reset();
  photoDataUrl = '';
  syncPhotoPreview();
  renderCard();
  clearQr();
  clearMessage();
});

document.querySelector('#save-card').addEventListener('click', saveCard);
document.querySelector('#open-card').addEventListener('click', openSavedCard);
document.querySelector('#delete-card').addEventListener('click', removeSavedCard);

renderCard();
updateVaultActions();
