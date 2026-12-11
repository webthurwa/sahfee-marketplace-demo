# SAHFEE-MARKETPLACE-DEMO (KOVA) DEVELOPER & AGENT DIRECTIVES

> **Brand Name:** **Sahfee** (demo storefront: **Kova**, statically hosted on GitHub Pages at `https://webthurwa.github.io/sahfee-marketplace-demo/`; never hardcode retired `sahfee.tech` domains or `@sahfee.tech` emails).  
> **Living Architecture Wiki (MANDATORY):** Always read and update [../sahfee/docs/WIKI.md](../sahfee/docs/WIKI.md) whenever demo flows, browser engine behavior, or integration snippets change.

## Non-Negotiable Rules
1. **5-Repository Parity (`sahfee`, `sahfee-android`, `sahfee-ios`, `sahfee-web`, `sahfee-marketplace-demo`):** Keep `src/lib/sahfee/browserClient.ts`, `src/lib/sahfee/cryptoClient.ts`, `src/components/SellVerifyModal.tsx`, and `src/components/IntegrationInspectorDrawer.tsx` 100% aligned with `../sahfee` REST API v1 contracts and `../sahfee/docs/WIKI.md`.
2. **100% Static GitHub Pages Export (`output: "export"`):** Kova runs completely in-browser via WebCrypto Ed25519 + 64-bit DCT pHash (`src/lib/sahfee/browserClient.ts`) with zero backend required. Never introduce server-only API routes or hardcoded `sahfee.tech` URLs.
3. **Zero Badges Stamped on Photos:** Keep listing photos 100% clean (no watermarks or decorative stickers); render verification controls outside the photo frame.
4. **Update the Living Wiki:** Before finishing any task here, ensure [../sahfee/docs/WIKI.md](../sahfee/docs/WIKI.md) reflects the latest demo capabilities and factual invariants.
