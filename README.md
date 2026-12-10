# Kova — Sahfee Reference Marketplace Demo (`demo.sahfee.tech`)

Standalone MIT-licensed reference marketplace demonstrating how a high-value peer-to-peer tech & gear platform integrates **Sahfee** (`https://app.sahfee.tech`) end-to-end:

- **Drop-In `<sahfee-badge>` Verification Web Component** (`/embed.js`) rendered outside listing photos (live photo capture happens natively in the Sahfee Android app; web surfaces are strictly for verification and handover)
- **Cross-Device Desktop-to-Phone QR Handoff** (`POST /api/v1/sessions` → `GET /api/v1/sessions/:id` → `POST /api/v1/sessions/:id/complete`) with automatic pre-verified photo detection, scannable `sahfee://session` QR + live polling, demo phone scan simulator, and non-blocking standard upload fallback (zero raw photo storage by default via `privacyMode: "hash_only"`)
- **Upload-Time Stolen-Photo Interception** (`POST /api/v1/verify`) with a live **Scammer Attack Simulator** that crops 8%, shifts brightness, strips 100% of EXIF & `SAHFEE:v1:` JPEG metadata, and recompresses at 72% JPEG quality — then gets blocked via 64-bit DCT pHash matching
- **Offline Browser Ed25519 Verification** using standard WebCrypto SubtleCrypto against `/.well-known/sahfee-keys.json` and invisible JPEG COM (`SAHFEE:v1:`) extraction
- **Single-Use QR Ownership Transfer** (`POST /api/v1/proofs/:id/transfer` → `POST /api/v1/claims/:token`) updating custody live with zero blockchain
- **Global Stolen-Item Kill Switch** (`PATCH /api/v1/proofs/:id` with `action: "report_stolen"`)
- **Live Developer Integration Inspector** showing real-time HTTP wire logs, latencies, JSON payloads, and copy-ready snippets

---

## Architecture

```
Browser (Kova Storefront @ demo.sahfee.tech)
  ├── <sahfee-badge> Web Component ──────▶ GET /embed.js + /api/v1/proofs/:id
  ├── Offline WebCrypto Ed25519 ─────────▶ GET /.well-known/sahfee-keys.json
  └── Marketplace Backend (/api/sahfee/*) ─▶ Live https://app.sahfee.tech/api/v1/*
        • Holds seller `ownerSecret` server-side (never exposed to browser)
        • Automatically falls back to a genuine local Ed25519 + 64-bit pHash verifier
          if upstream app.sahfee.tech is temporarily unreachable
```

---

## Quickstart (Local Development)

### Option A: Connect to Live `https://app.sahfee.tech`

```bash
cp .env.local.example .env.local
npm install
npm run dev
```

Open [http://localhost:3001](http://localhost:3001).

### Option B: Run Side-by-Side Against Local Open-Source `sahfee` Server

1. Start the open-source `sahfee` server on port `3000`:
   ```bash
   cd ../sahfee && npm run dev
   ```
2. Point this marketplace demo at `http://localhost:3000`:
   ```bash
   SAHFEE_API_URL=http://localhost:3000 NEXT_PUBLIC_SAHFEE_API_URL=http://localhost:3000 npm run dev
   ```
3. Open [http://localhost:3001](http://localhost:3001) — the top ribbon will display **`Live API: localhost:3000`**.

---

## Deploying to `demo.sahfee.tech` (Firebase App Hosting on `sah-fee`)

`firebase.json`, `.firebaserc`, and `apphosting.yaml` are pre-configured as an isolated second App Hosting backend (`sahfee-marketplace-demo`) on project `sah-fee`. Because `firebase.json` contains **only** the `apphosting` block for `sahfee-marketplace-demo`, deploying from this repo never touches `sahfee-marketing`, Firestore rules, or any classic Firebase Hosting sites on `sah-fee`.

### Deploy from Source

```bash
npx -y firebase-tools@latest apphosting:backends:create \
  --project sah-fee \
  --backend sahfee-marketplace-demo \
  --primary-region us-central1

npx -y firebase-tools@latest deploy --project sah-fee --only apphosting
```

*(Alternatively, push this repo to GitHub and connect it under **Firebase Console → App Hosting → Create backend → `sahfee-marketplace-demo`** for automatic `git push` deploys.)*

Then attach `demo.sahfee.tech` under **Firebase Console → App Hosting → `sahfee-marketplace-demo` → Domains → Add custom domain**.

---

## Verification Commands

```bash
npm run typecheck
npm run lint
npm run build
```
