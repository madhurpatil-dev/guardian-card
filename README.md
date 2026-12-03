# SafeReach

SafeReach is a standalone emergency contact card app. It lets you prepare a print-ready card, generate a QR code containing selected details, and optionally save an encrypted copy in this browser.

## Run locally

Install Node.js 26.13.0 or later, then run:

```powershell
npm install
npm run dev
```

Open the local URL printed by Vite. Use `npm run build` to create a static production build in `dist/`.

## Privacy

- Card data is processed in the browser and is not sent to a server.
- Optional saved data is encrypted with AES-GCM and PBKDF2 before being stored in browser local storage. Use HTTPS or localhost for Web Crypto.
- The QR code is intentionally limited to the card holder’s name, blood group, allergies, medications, and emergency contact name and phone. Anyone who scans it can read those details.
- Email, medical notes, and the photo are not included in the QR code.
