/**
 * Client-side Sahfee SDK & Perceptual Hash Utilities (MIT-compatible)
 *
 * Implements:
 * - Offline Ed25519 signature verification via WebCrypto SubtleCrypto
 * - Invisible JPEG COM segment (SAHFEE:v1:) extraction
 * - 64-bit DCT perceptual hashing matching Sahfee Server bit-for-bit
 * - Realistic scammer screenshot simulation (crop + EXIF/COM strip + JPEG recompression)
 */

import type { ProofManifest, SahfeeJwk, SignedProof } from "./types";

const MAGIC_PREFIX = "SAHFEE:v1:";
const SAMPLE_SIZE = 32;
const DCT_SIZE = 8;

export interface PHashResult {
  hex: string;
  binary: string;
  bitLength: 64;
}

export function canonicalizeManifest(manifest: ProofManifest): Uint8Array {
  const ordered = {
    capturedAt: manifest.capturedAt,
    issuer: manifest.issuer,
    itemTitle: manifest.itemTitle,
    keyId: manifest.keyId,
    livenessScore: manifest.livenessScore,
    pHash: manifest.pHash,
    proofId: manifest.proofId,
    sha256: manifest.sha256,
    version: manifest.version,
  };
  return new TextEncoder().encode(JSON.stringify(ordered));
}

function base64UrlToBytes(b64url: string): Uint8Array {
  const normalized = b64url.replace(/-/g, "+").replace(/_/g, "/");
  const padded = normalized + "=".repeat((4 - (normalized.length % 4)) % 4);
  if (typeof Buffer !== "undefined") {
    return new Uint8Array(Buffer.from(padded, "base64"));
  }
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export function dataUrlToBytes(dataUrl: string): Uint8Array {
  const base64 = dataUrl.includes(",") ? dataUrl.split(",")[1] : dataUrl;
  if (typeof Buffer !== "undefined") {
    return new Uint8Array(Buffer.from(base64, "base64"));
  }
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

/**
 * Extracts an invisibly embedded SAHFEE:v1 SignedProof from JPEG COM marker bytes.
 */
export function extractProofFromJpeg(jpegBytes: Uint8Array): SignedProof | null {
  if (
    !jpegBytes ||
    jpegBytes.length < 4 ||
    jpegBytes[0] !== 0xff ||
    jpegBytes[1] !== 0xd8
  ) {
    return null;
  }

  let offset = 2;
  while (offset + 4 <= jpegBytes.length) {
    if (jpegBytes[offset] !== 0xff) break;
    while (offset < jpegBytes.length && jpegBytes[offset] === 0xff) offset++;
    if (offset >= jpegBytes.length) break;

    const marker = jpegBytes[offset++];
    if (marker === 0xda || marker === 0xd9) break;
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;

    if (offset + 2 > jpegBytes.length) break;
    const length = (jpegBytes[offset] << 8) | jpegBytes[offset + 1];
    if (length < 2 || offset + length > jpegBytes.length) break;

    if (marker === 0xfe) {
      const text = new TextDecoder().decode(
        jpegBytes.subarray(offset + 2, offset + length)
      );
      if (text.startsWith(MAGIC_PREFIX)) {
        try {
          const parsed = JSON.parse(text.slice(MAGIC_PREFIX.length));
          if (
            parsed?.manifest?.proofId &&
            parsed?.signature &&
            parsed?.algorithm === "Ed25519"
          ) {
            return parsed as SignedProof;
          }
        } catch {
          return null;
        }
      }
    }
    offset += length;
  }
  return null;
}

/**
 * Verifies a SignedProof completely offline using standard WebCrypto Ed25519
 * against a public JWK from /.well-known/sahfee-keys.json.
 */
export async function verifyProofOffline(
  signedProof: SignedProof,
  publicKeyJwk: SahfeeJwk
): Promise<{ valid: boolean; latencyMs: number; error?: string }> {
  const start = performance.now();
  if (
    !signedProof ||
    signedProof.algorithm !== "Ed25519" ||
    !signedProof.manifest ||
    !signedProof.signature
  ) {
    return { valid: false, latencyMs: 0, error: "Malformed SignedProof payload" };
  }

  const subtle = globalThis.crypto?.subtle;
  if (!subtle) {
    return {
      valid: false,
      latencyMs: 0,
      error: "WebCrypto SubtleCrypto unavailable",
    };
  }

  try {
    const key = await subtle.importKey(
      "jwk",
      publicKeyJwk as JsonWebKey,
      { name: "Ed25519" },
      false,
      ["verify"]
    );
    const payload = canonicalizeManifest(signedProof.manifest);
    const signature = base64UrlToBytes(signedProof.signature);
    const valid = await subtle.verify(
      { name: "Ed25519" },
      key,
      signature.buffer as ArrayBuffer,
      payload.buffer as ArrayBuffer
    );
    return {
      valid,
      latencyMs: Math.round((performance.now() - start) * 100) / 100,
    };
  } catch (err) {
    return {
      valid: false,
      latencyMs: Math.round((performance.now() - start) * 100) / 100,
      error: err instanceof Error ? err.message : "Ed25519 verify failed",
    };
  }
}

export function computeDCTPHashFromMatrix(matrix: number[][]): PHashResult {
  const N = SAMPLE_SIZE;
  const coefficients: number[] = [];

  const c: number[][] = [];
  for (let u = 0; u < DCT_SIZE; u++) {
    c[u] = [];
    for (let x = 0; x < N; x++) {
      c[u][x] = Math.cos(((2 * x + 1) * u * Math.PI) / (2 * N));
    }
  }

  for (let u = 0; u < DCT_SIZE; u++) {
    for (let v = 0; v < DCT_SIZE; v++) {
      let sum = 0;
      for (let x = 0; x < N; x++) {
        for (let y = 0; y < N; y++) {
          sum += matrix[x][y] * c[u][x] * c[v][y];
        }
      }
      const alphaU = u === 0 ? 1 / Math.sqrt(N) : Math.sqrt(2 / N);
      const alphaV = v === 0 ? 1 / Math.sqrt(N) : Math.sqrt(2 / N);
      coefficients.push(sum * alphaU * alphaV);
    }
  }

  const acCoefficients = coefficients.slice(1);
  const sorted = [...acCoefficients].sort((a, b) => a - b);
  const median =
    sorted.length % 2 === 0
      ? (sorted[sorted.length / 2 - 1] + sorted[sorted.length / 2]) / 2
      : sorted[Math.floor(sorted.length / 2)];

  let binary = "";
  for (let i = 0; i < coefficients.length; i++) {
    binary += coefficients[i] > median ? "1" : "0";
  }

  let hex = "";
  for (let i = 0; i < binary.length; i += 4) {
    hex += parseInt(binary.slice(i, i + 4), 2).toString(16);
  }

  return { hex, binary, bitLength: 64 };
}

export function computePHashFromRGBA(
  data: Uint8ClampedArray | Uint8Array,
  srcWidth: number,
  srcHeight: number
): PHashResult {
  const matrix: number[][] = [];
  const xRatio = srcWidth / SAMPLE_SIZE;
  const yRatio = srcHeight / SAMPLE_SIZE;

  for (let targetY = 0; targetY < SAMPLE_SIZE; targetY++) {
    matrix[targetY] = [];
    for (let targetX = 0; targetX < SAMPLE_SIZE; targetX++) {
      const srcX = Math.min(Math.floor(targetX * xRatio), srcWidth - 1);
      const srcY = Math.min(Math.floor(targetY * yRatio), srcHeight - 1);
      const idx = (srcY * srcWidth + srcX) * 4;
      matrix[targetY][targetX] =
        0.299 * data[idx] + 0.587 * data[idx + 1] + 0.114 * data[idx + 2];
    }
  }

  return computeDCTPHashFromMatrix(matrix);
}

export function hexToBinaryPHash(hex: string): string {
  const cleanHex = hex
    .replace(/^phash_/, "")
    .replace(/[^0-9a-fA-F]/g, "")
    .slice(0, 16);
  let binary = "";
  for (let i = 0; i < cleanHex.length; i++) {
    binary += parseInt(cleanHex[i], 16).toString(2).padStart(4, "0");
  }
  return binary.padEnd(64, "0");
}

export function computeHammingDistance(hashA: string, hashB: string): number {
  const binA =
    hashA.length === 64 && /^[01]+$/.test(hashA)
      ? hashA
      : hexToBinaryPHash(hashA);
  const binB =
    hashB.length === 64 && /^[01]+$/.test(hashB)
      ? hashB
      : hexToBinaryPHash(hashB);
  let dist = 0;
  for (let i = 0; i < 64; i++) {
    if (binA[i] !== binB[i]) dist++;
  }
  return dist;
}

/**
 * Loads any image URL or Data URL in the browser and computes its visual 64-bit DCT pHash
 * plus a clean JPEG Data URL (for sending to Sahfee APIs).
 */
export async function processImageInBrowser(
  src: string,
  options?: { maxWidth?: number; quality?: number }
): Promise<{ pHash: PHashResult; jpegDataUrl: string }> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      try {
        const maxWidth = options?.maxWidth ?? 960;
        const scale = img.naturalWidth > maxWidth ? maxWidth / img.naturalWidth : 1;
        const width = Math.max(32, Math.round(img.naturalWidth * scale));
        const height = Math.max(32, Math.round(img.naturalHeight * scale));

        const fullCanvas = document.createElement("canvas");
        fullCanvas.width = width;
        fullCanvas.height = height;
        const fullCtx = fullCanvas.getContext("2d");
        if (!fullCtx) throw new Error("Canvas 2D context unavailable");
        fullCtx.drawImage(img, 0, 0, width, height);
        const jpegDataUrl = fullCanvas.toDataURL("image/jpeg", options?.quality ?? 0.88);

        const hashCanvas = document.createElement("canvas");
        hashCanvas.width = SAMPLE_SIZE;
        hashCanvas.height = SAMPLE_SIZE;
        const hashCtx = hashCanvas.getContext("2d", { willReadFrequently: true });
        if (!hashCtx) throw new Error("Canvas 2D context unavailable");
        hashCtx.drawImage(fullCanvas, 0, 0, SAMPLE_SIZE, SAMPLE_SIZE);
        const imageData = hashCtx.getImageData(0, 0, SAMPLE_SIZE, SAMPLE_SIZE);
        const pHash = computePHashFromRGBA(imageData.data, SAMPLE_SIZE, SAMPLE_SIZE);

        resolve({ pHash, jpegDataUrl });
      } catch (err) {
        reject(err);
      }
    };
    img.onerror = () => reject(new Error("Failed to decode image in browser"));
    img.src = src;
  });
}

/**
 * Simulates a real marketplace scammer stealing a listing photo:
 * crops 8% off the borders, shifts brightness slightly, strips ALL EXIF/COM SAHFEE:v1 metadata,
 * and recompresses at 70% JPEG quality (just like WhatsApp / Facebook Marketplace screenshots).
 */
export async function createScammerScreenshot(
  src: string
): Promise<{ jpegDataUrl: string; pHash: PHashResult; hasEmbeddedMetadata: boolean }> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      try {
        const cropX = Math.round(img.naturalWidth * 0.04);
        const cropY = Math.round(img.naturalHeight * 0.04);
        const cropW = Math.max(64, img.naturalWidth - cropX * 2);
        const cropH = Math.max(64, img.naturalHeight - cropY * 2);

        const canvas = document.createElement("canvas");
        canvas.width = Math.min(820, cropW);
        canvas.height = Math.round((canvas.width / cropW) * cropH);
        const ctx = canvas.getContext("2d");
        if (!ctx) throw new Error("Canvas context unavailable");

        ctx.filter = "contrast(1.04) brightness(1.02)";
        ctx.drawImage(img, cropX, cropY, cropW, cropH, 0, 0, canvas.width, canvas.height);

        const jpegDataUrl = canvas.toDataURL("image/jpeg", 0.72);
        const bytes = dataUrlToBytes(jpegDataUrl);
        const hasEmbeddedMetadata = extractProofFromJpeg(bytes) !== null;

        const hashCanvas = document.createElement("canvas");
        hashCanvas.width = SAMPLE_SIZE;
        hashCanvas.height = SAMPLE_SIZE;
        const hashCtx = hashCanvas.getContext("2d", { willReadFrequently: true });
        if (!hashCtx) throw new Error("Canvas context unavailable");
        hashCtx.drawImage(canvas, 0, 0, SAMPLE_SIZE, SAMPLE_SIZE);
        const pHash = computePHashFromRGBA(
          hashCtx.getImageData(0, 0, SAMPLE_SIZE, SAMPLE_SIZE).data,
          SAMPLE_SIZE,
          SAMPLE_SIZE
        );

        resolve({ jpegDataUrl, pHash, hasEmbeddedMetadata });
      } catch (err) {
        reject(err);
      }
    };
    img.onerror = () => reject(new Error("Failed to create scammer screenshot"));
    img.src = src;
  });
}
