# Kova — Interactive Sahfee Marketplace Demo (MIT)

**Kova** is a standalone, 100% static GitHub Pages reference marketplace demonstrating **Sahfee** live photo authenticity, 64-bit DCT perceptual hash (`pHash`) stolen-screenshot blocking, offline WebCrypto Ed25519 verification, and single-use QR / 6-digit courier PIN ownership handovers—all running directly in your browser with zero backend.

> **Live Demo (GitHub Pages):** [webthurwa.github.io/sahfee-marketplace-demo](https://webthurwa.github.io/sahfee-marketplace-demo/)

## What You Can Test Right in the Browser

1. **Zero Badges Stamped on Photos:** Listing photos stay 100% clean while carrying invisible `SAHFEE:v1:` Ed25519 receipts inside JPEG `COM` metadata.
2. **Scammer Screenshot Attack Test:** Crop, brighten, strip all EXIF/COM metadata, and re-upload a verified listing photo under a fake seller account—watch the 64-bit DCT `pHash` gate block it immediately.
3. **Browser Live Anchor Capture & Simulated Phone Handoff:** Test posting your own item with live camera verification or simulated QR handoff.
4. **In-Person QR, 6-Digit Courier PIN & Auto-Delivery Handover:** Lock items `in_transit`, verify salted 6-digit PINs (5-attempt lockout), cancel undelivered shipments, or report stolen items.
5. **Developer Integration Inspector:** Inspect simulated REST API v1 wire traces and copy-ready snippets for self-hosted Sahfee servers.

## Local Development & Static Export

```bash
npm install
npm run dev
```

Build the static GitHub Pages export (`out/`):

```bash
NEXT_PUBLIC_BASE_PATH=/sahfee-marketplace-demo npm run build
```

Automatically deployed to GitHub Pages via [`.github/workflows/pages.yml`](./.github/workflows/pages.yml).

## License

MIT License — see [`LICENSE`](./LICENSE).
