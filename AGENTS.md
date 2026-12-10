# SAHFEE-MARKETPLACE-DEMO (KOVA) DEVELOPER & AGENT DIRECTIVES

> **Brand Name:** **Sahfee** (demo storefront: **Kova** at `demo.sahfee.tech`; never refer to Sahfee as `sahfee.tech`).  
> **Living Architecture Wiki (MANDATORY):** Always read and update [../sahfee/docs/WIKI.md](../sahfee/docs/WIKI.md) whenever demo flows, API proxy routes, fallback behavior, or integration snippets change.

## Non-Negotiable Rules
1. **5-Repository Parity (`sahfee`, `sahfee-android`, `sahfee-ios`, `sahfee-web`, `sahfee-marketplace-demo`):** Keep `src/lib/sahfee/serverBridge.ts`, `src/lib/sahfee/fallbackEngine.ts`, `src/components/SellVerifyModal.tsx`, and `src/components/IntegrationInspectorDrawer.tsx` 100% aligned with `../sahfee` REST API v1 contracts and `../sahfee/docs/WIKI.md`.
2. **Verification-Only Web / Zero Browser Camera Capture:** Never call `getUserMedia` or embed browser camera capture (`Permissions-Policy: camera=()`). Desktop uploads demonstrate Path A (pre-verified photo recognition), Path B (Cross-Device Phone QR Handoff via `POST /api/v1/sessions`), and Path C (non-blocking unverified upload screened by `POST /api/v1/verify`).
3. **Zero Badges Stamped on Photos:** Keep listing photos 100% clean (no watermarks or decorative stickers); render verification controls outside the photo frame.
4. **Update the Living Wiki:** Before finishing any task here, ensure [../sahfee/docs/WIKI.md](../sahfee/docs/WIKI.md) reflects the latest demo capabilities and factual invariants.
