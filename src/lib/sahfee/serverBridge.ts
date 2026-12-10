/**
 * Sahfee Server-to-Server Integration Bridge
 *
 * Demonstrates how a real marketplace backend integrates Sahfee REST API v1:
 * - Calls live SAHFEE_API_URL (default: https://app.sahfee.tech) for all operations
 * - Keeps seller `ownerSecret` values safely on the marketplace server
 * - Returns structured HTTP trace telemetry for the live Integration Inspector
 * - Falls back seamlessly to a real local Ed25519 + 64-bit pHash verifier if upstream is unreachable
 */

import crypto from "node:crypto";
import type {
  CaptureSession,
  CaptureSessionPendingPhoto,
  LivenessSummary,
  PublicProofRecord,
  SahfeeApiTrace,
  SahfeeHealthStatus,
  SahfeeKeySet,
  TransferClaim,
  TransferMode,
  VerifyResult,
} from "./types";
import {
  fallbackCancelTransfer,
  fallbackCompleteCaptureSession,
  fallbackCreateCaptureSession,
  fallbackCreateProof,
  fallbackCreateTransfer,
  fallbackGetCaptureSession,
  fallbackGetProof,
  fallbackListProofs,
  fallbackRedeemClaim,
  fallbackReportStolen,
  fallbackVerify,
  getFallbackKeySet,
  getRememberedOwnerSecret,
  rememberOwnerSecret,
} from "./fallbackEngine";

export const SAHFEE_API_URL = (
  process.env.SAHFEE_API_URL ||
  process.env.NEXT_PUBLIC_SAHFEE_API_URL ||
  "https://app.sahfee.tech"
).replace(/\/$/, "");

export const SAHFEE_WEB_URL = (
  process.env.NEXT_PUBLIC_SAHFEE_WEB_URL || "https://sahfee.tech"
).replace(/\/$/, "");

const UPSTREAM_TIMEOUT_MS = 4500;

function makeTraceId(): string {
  return `trc_${crypto.randomBytes(4).toString("hex")}`;
}

async function fetchWithTimeout(
  url: string,
  init?: RequestInit,
  timeoutMs = UPSTREAM_TIMEOUT_MS
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      ...init,
      signal: controller.signal,
      cache: "no-store",
    });
  } finally {
    clearTimeout(timer);
  }
}

export async function checkSahfeeHealth(): Promise<SahfeeHealthStatus> {
  const start = Date.now();
  const checkedAt = new Date().toISOString();
  try {
    const [discoveryRes, keysRes] = await Promise.all([
      fetchWithTimeout(`${SAHFEE_API_URL}/api/v1`, { method: "GET" }, 3500),
      fetchWithTimeout(
        `${SAHFEE_API_URL}/.well-known/sahfee-keys.json`,
        { method: "GET" },
        3500
      ),
    ]);

    if (!discoveryRes.ok || !keysRes.ok) {
      throw new Error(`HTTP ${discoveryRes.status}/${keysRes.status}`);
    }

    const keySet = (await keysRes.json()) as SahfeeKeySet;
    return {
      mode: "live",
      apiBaseUrl: SAHFEE_API_URL,
      webUrl: SAHFEE_WEB_URL,
      latencyMs: Date.now() - start,
      issuer: keySet.issuer || SAHFEE_API_URL,
      keyId: keySet.keys?.[0]?.kid || "sahfee-ed25519",
      checkedAt,
    };
  } catch (err) {
    const fallbackKeys = getFallbackKeySet(SAHFEE_API_URL);
    return {
      mode: "fallback",
      apiBaseUrl: SAHFEE_API_URL,
      webUrl: SAHFEE_WEB_URL,
      latencyMs: Date.now() - start,
      issuer: fallbackKeys.issuer,
      keyId: fallbackKeys.keys[0]?.kid || "sahfee-demo-fallback-ed25519",
      reason:
        err instanceof Error
          ? `${SAHFEE_API_URL} unreachable (${err.message})`
          : `${SAHFEE_API_URL} unreachable`,
      checkedAt,
    };
  }
}

export async function fetchSahfeePublicKeys(): Promise<{
  keySet: SahfeeKeySet;
  trace: SahfeeApiTrace;
}> {
  const start = Date.now();
  const upstreamUrl = `${SAHFEE_API_URL}/.well-known/sahfee-keys.json`;
  try {
    const res = await fetchWithTimeout(upstreamUrl, { method: "GET" });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const keySet = (await res.json()) as SahfeeKeySet;
    return {
      keySet,
      trace: {
        id: makeTraceId(),
        timestamp: new Date().toISOString(),
        method: "GET",
        endpoint: "/.well-known/sahfee-keys.json",
        upstreamUrl,
        status: res.status,
        latencyMs: Date.now() - start,
        mode: "live",
        summary: `Fetched ${keySet.keys.length} live Ed25519 public key(s)`,
        responseBody: {
          issuer: keySet.issuer,
          keyIds: keySet.keys.map((k) => k.kid),
        },
      },
    };
  } catch {
    const keySet = getFallbackKeySet(SAHFEE_API_URL);
    return {
      keySet,
      trace: {
        id: makeTraceId(),
        timestamp: new Date().toISOString(),
        method: "GET",
        endpoint: "/.well-known/sahfee-keys.json",
        upstreamUrl,
        status: 200,
        latencyMs: Date.now() - start,
        mode: "fallback",
        summary: `Served local Ed25519 JWKS (${SAHFEE_API_URL} unreachable)`,
        responseBody: {
          issuer: keySet.issuer,
          keyIds: keySet.keys.map((k) => k.kid),
        },
      },
    };
  }
}

export async function createSahfeeProof(input: {
  itemTitle: string;
  imageDataUrl: string;
  pHashHex?: string;
  ownerLabel?: string;
  privacyMode?: "hash_only" | "standard";
  liveness?: Partial<LivenessSummary>;
}): Promise<{
  proof: PublicProofRecord;
  proofUrl: string;
  selfVerifyingImageDataUrl: string;
  duplicate?: boolean;
  trace: SahfeeApiTrace;
}> {
  const start = Date.now();
  const upstreamUrl = `${SAHFEE_API_URL}/api/v1/proofs`;
  const payload = {
    ...input,
    privacyMode: input.privacyMode || "hash_only",
  };
  const requestPreview = {
    itemTitle: payload.itemTitle,
    ownerLabel: payload.ownerLabel,
    privacyMode: payload.privacyMode,
    pHashHex: payload.pHashHex,
    imageDataUrl: `[JPEG base64 · ${Math.round(payload.imageDataUrl.length / 1024)} KB]`,
    liveness: payload.liveness,
  };

  try {
    const res = await fetchWithTimeout(upstreamUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const data = await res.json();

    if (res.status === 409) {
      // Duplicate already registered on live server — look it up via /api/v1/verify so demo can reuse it cleanly
      const verify = await verifySahfeeInput({
        pHash: input.pHashHex,
        imageDataUrl: input.imageDataUrl,
      });
      if (verify.result.match?.proof) {
        const matched = verify.result.match.proof;
        return {
          proof: matched,
          proofUrl: `${SAHFEE_API_URL}/p/${matched.proofId}`,
          selfVerifyingImageDataUrl: input.imageDataUrl,
          duplicate: true,
          trace: {
            id: makeTraceId(),
            timestamp: new Date().toISOString(),
            method: "POST",
            endpoint: "/api/v1/proofs",
            upstreamUrl,
            status: 409,
            latencyMs: Date.now() - start,
            mode: "live",
            summary: `Duplicate pHash rejected (409) — linked existing proof ${matched.proofId}`,
            requestBody: requestPreview,
            responseBody: { error: data.error, existingProofId: matched.proofId },
          },
        };
      }
      throw new Error(data.error || "Duplicate photo detected");
    }

    if (!res.ok) {
      throw new Error(data.error || `Upstream HTTP ${res.status}`);
    }

    if (data.proof?.proofId && data.ownerSecret) {
      rememberOwnerSecret(data.proof.proofId, data.ownerSecret);
    }

    return {
      proof: data.proof as PublicProofRecord,
      proofUrl: data.proofUrl || `${SAHFEE_API_URL}/p/${data.proof.proofId}`,
      selfVerifyingImageDataUrl:
        data.selfVerifyingImageDataUrl || input.imageDataUrl,
      trace: {
        id: makeTraceId(),
        timestamp: new Date().toISOString(),
        method: "POST",
        endpoint: "/api/v1/proofs",
        upstreamUrl,
        status: res.status,
        latencyMs: Date.now() - start,
        mode: "live",
        summary: `Signed live Ed25519 proof ${data.proof.proofId} & embedded JPEG COM receipt`,
        requestBody: requestPreview,
        responseBody: {
          proofId: data.proof.proofId,
          pHashHex: data.proof.pHashHex,
          ownerLabel: data.proof.ownerLabel,
          keyId: data.proof.signedProof?.manifest?.keyId,
          ownerSecret: "[stored securely on marketplace server]",
        },
      },
    };
  } catch (err) {
    // Only fall back on network/reachability errors, not intentional 400/409 errors from live server
    const msg = err instanceof Error ? err.message : "";
    if (msg.includes("Duplicate") || msg.includes("exceeds")) {
      throw err;
    }

    try {
      const created = fallbackCreateProof({
        ...input,
        issuerOrigin: SAHFEE_API_URL,
      });
      return {
        proof: created.proof,
        proofUrl: created.proofUrl,
        selfVerifyingImageDataUrl: created.selfVerifyingImageDataUrl,
        trace: {
          id: makeTraceId(),
          timestamp: new Date().toISOString(),
          method: "POST",
          endpoint: "/api/v1/proofs",
          upstreamUrl,
          status: 201,
          latencyMs: Date.now() - start,
          mode: "fallback",
          summary: `Signed local fallback Ed25519 proof ${created.proof.proofId} (live API unreachable)`,
          requestBody: requestPreview,
          responseBody: {
            proofId: created.proof.proofId,
            pHashHex: created.proof.pHashHex,
            ownerLabel: created.proof.ownerLabel,
            keyId: created.proof.signedProof.manifest.keyId,
          },
        },
      };
    } catch (fallbackErr) {
      if (
        fallbackErr instanceof Error &&
        fallbackErr.message.includes("Duplicate")
      ) {
        const verified = fallbackVerify({
          pHash: input.pHashHex,
          imageDataUrl: input.imageDataUrl,
        });
        if (verified.match?.proof) {
          return {
            proof: verified.match.proof,
            proofUrl: `${SAHFEE_API_URL}/p/${verified.match.proof.proofId}`,
            selfVerifyingImageDataUrl: input.imageDataUrl,
            duplicate: true,
            trace: {
              id: makeTraceId(),
              timestamp: new Date().toISOString(),
              method: "POST",
              endpoint: "/api/v1/proofs",
              upstreamUrl,
              status: 409,
              latencyMs: Date.now() - start,
              mode: "fallback",
              summary: `Duplicate pHash rejected (409) — linked existing proof ${verified.match.proof.proofId}`,
              requestBody: requestPreview,
              responseBody: { existingProofId: verified.match.proof.proofId },
            },
          };
        }
      }
      throw fallbackErr;
    }
  }
}

export async function getSahfeeProof(proofId: string): Promise<{
  proof: PublicProofRecord | null;
  mode: "live" | "fallback";
}> {
  const upstreamUrl = `${SAHFEE_API_URL}/api/v1/proofs/${encodeURIComponent(proofId)}`;
  try {
    const res = await fetchWithTimeout(upstreamUrl, { method: "GET" });
    if (res.status === 404) return { proof: null, mode: "live" };
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    return { proof: data.proof as PublicProofRecord, mode: "live" };
  } catch {
    return { proof: fallbackGetProof(proofId), mode: "fallback" };
  }
}

export async function listSahfeeProofs(limit = 30): Promise<{
  proofs: PublicProofRecord[];
  mode: "live" | "fallback";
}> {
  const upstreamUrl = `${SAHFEE_API_URL}/api/v1/proofs?limit=${limit}`;
  try {
    const res = await fetchWithTimeout(upstreamUrl, { method: "GET" });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    return { proofs: (data.proofs || []) as PublicProofRecord[], mode: "live" };
  } catch {
    return { proofs: fallbackListProofs(limit), mode: "fallback" };
  }
}

export async function verifySahfeeInput(input: {
  imageDataUrl?: string;
  pHash?: string;
  query?: string;
  claimedSeller?: string;
  preferPHashFallback?: boolean;
}): Promise<{ result: VerifyResult; trace: SahfeeApiTrace }> {
  const start = Date.now();
  const upstreamUrl = `${SAHFEE_API_URL}/api/v1/verify`;

  // Note: On Sahfee Server, when `imageDataUrl` has NO embedded SAHFEE:v1 COM signature,
  // server-side computePHashFromDataUrl hashes raw compressed bytes. Sending `pHash` (computed
  // visually via 32x32 DCT on client canvas) when no embedded signature is present guarantees
  // true perceptual matching across cropping & recompression!
  const payload: Record<string, string | undefined> = {
    claimedSeller: input.claimedSeller,
  };
  if (input.preferPHashFallback && input.pHash) {
    payload.pHash = input.pHash;
  } else if (input.imageDataUrl) {
    payload.imageDataUrl = input.imageDataUrl;
  } else if (input.pHash) {
    payload.pHash = input.pHash;
  } else if (input.query) {
    payload.query = input.query;
  }

  const requestPreview = {
    ...(payload.pHash ? { pHash: payload.pHash } : {}),
    ...(payload.query ? { query: payload.query } : {}),
    ...(payload.claimedSeller ? { claimedSeller: payload.claimedSeller } : {}),
    ...(payload.imageDataUrl
      ? {
          imageDataUrl: `[JPEG base64 · ${Math.round(
            payload.imageDataUrl.length / 1024
          )} KB]`,
        }
      : {}),
  };

  try {
    const res = await fetchWithTimeout(upstreamUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    if (!res.ok) throw new Error(`Upstream HTTP ${res.status}`);
    let result = (await res.json()) as VerifyResult;

    // If imageDataUrl had stripped metadata and server byte-hash missed, automatically follow up with visual pHash
    if (
      result.verdict === "unverified" &&
      input.imageDataUrl &&
      input.pHash &&
      !input.preferPHashFallback
    ) {
      const pHashRes = await fetchWithTimeout(upstreamUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          pHash: input.pHash,
          claimedSeller: input.claimedSeller,
        }),
      });
      if (pHashRes.ok) {
        result = (await pHashRes.json()) as VerifyResult;
      }
    }

    return {
      result,
      trace: {
        id: makeTraceId(),
        timestamp: new Date().toISOString(),
        method: "POST",
        endpoint: "/api/v1/verify",
        upstreamUrl,
        status: res.status,
        latencyMs: Date.now() - start,
        mode: "live",
        summary: `Verdict: ${result.verdict}${
          result.match
            ? ` via ${result.match.matchSource} (${result.match.similarityPercent}% · Hamming ${result.match.hammingDistance}/64)`
            : ""
        }`,
        requestBody: requestPreview,
        responseBody: {
          verdict: result.verdict,
          headline: result.headline,
          queryPHash: result.queryPHash,
          match: result.match
            ? {
                proofId: result.match.proof.proofId,
                ownerLabel: result.match.proof.ownerLabel,
                matchSource: result.match.matchSource,
                similarityPercent: result.match.similarityPercent,
                hammingDistance: result.match.hammingDistance,
                sellerMismatch: result.match.sellerMismatch,
                signatureValid: result.match.signatureValid,
              }
            : undefined,
        },
      },
    };
  } catch {
    const result = fallbackVerify(input);
    return {
      result,
      trace: {
        id: makeTraceId(),
        timestamp: new Date().toISOString(),
        method: "POST",
        endpoint: "/api/v1/verify",
        upstreamUrl,
        status: 200,
        latencyMs: Date.now() - start,
        mode: "fallback",
        summary: `Verdict: ${result.verdict}${
          result.match
            ? ` via ${result.match.matchSource} (${result.match.similarityPercent}% · Hamming ${result.match.hammingDistance}/64)`
            : ""
        }`,
        requestBody: requestPreview,
        responseBody: {
          verdict: result.verdict,
          headline: result.headline,
          queryPHash: result.queryPHash,
          match: result.match
            ? {
                proofId: result.match.proof.proofId,
                ownerLabel: result.match.proof.ownerLabel,
                matchSource: result.match.matchSource,
                similarityPercent: result.match.similarityPercent,
                hammingDistance: result.match.hammingDistance,
                sellerMismatch: result.match.sellerMismatch,
                signatureValid: result.match.signatureValid,
              }
            : undefined,
        },
      },
    };
  }
}

export async function createSahfeeTransfer(
  proofId: string,
  options?: {
    ttlHours?: number;
    mode?: TransferMode;
    requirePin?: boolean;
    carrierName?: string;
    trackingRef?: string;
    buyerHint?: string;
  }
): Promise<{
  claim: TransferClaim;
  claimUrl: string;
  proof?: PublicProofRecord;
  deliveryPin?: string;
  trace: SahfeeApiTrace;
}> {
  const start = Date.now();
  const ownerSecret = getRememberedOwnerSecret(proofId);
  if (!ownerSecret) {
    throw new Error(
      "Seller control secret is only held for proofs created in this demo session. Click 'Reset Demo' to refresh."
    );
  }

  const mode: TransferMode = options?.mode === "delivery" ? "delivery" : "in_person";
  const requirePin =
    mode === "delivery" ? options?.requirePin !== false : Boolean(options?.requirePin);
  const ttlHours = options?.ttlHours ?? (mode === "delivery" ? 168 : 48);

  const upstreamUrl = `${SAHFEE_API_URL}/api/v1/proofs/${encodeURIComponent(
    proofId
  )}/transfer`;

  const bodyPayload = {
    ownerSecret,
    ttlHours,
    mode,
    requirePin,
    carrierName: options?.carrierName,
    trackingRef: options?.trackingRef,
    buyerHint: options?.buyerHint,
  };

  const requestPreview = {
    ownerSecret: "[server-managed secret]",
    mode,
    requirePin,
    ...(options?.carrierName ? { carrierName: options.carrierName } : {}),
    ...(options?.trackingRef ? { trackingRef: options.trackingRef } : {}),
    ttlHours,
  };

  try {
    const res = await fetchWithTimeout(upstreamUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(bodyPayload),
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || `Upstream HTTP ${res.status}`);
    }
    return {
      claim: data.claim as TransferClaim,
      claimUrl: data.claimUrl as string,
      proof: data.proof as PublicProofRecord | undefined,
      deliveryPin: data.deliveryPin as string | undefined,
      trace: {
        id: makeTraceId(),
        timestamp: new Date().toISOString(),
        method: "POST",
        endpoint: `/api/v1/proofs/${proofId}/transfer`,
        upstreamUrl,
        status: res.status,
        latencyMs: Date.now() - start,
        mode: "live",
        summary:
          mode === "delivery"
            ? `Locked ${proofId} in_transit (${requirePin ? "6-digit buyer PIN hashed server-side" : "marketplace auto-release"})`
            : `Generated single-use QR transfer token for ${proofId}`,
        requestBody: requestPreview,
        responseBody: {
          token: data.claim.token,
          mode: data.claim.mode,
          pinRequired: data.claim.pinRequired,
          proofStatus: data.proof?.status,
          deliveryPin: data.deliveryPin
            ? "[returned once to marketplace -> sent privately to buyer]"
            : undefined,
        },
      },
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : "";
    if (msg.includes("stolen") || msg.includes("Only the verified")) {
      throw err;
    }
    const created = fallbackCreateTransfer({
      proofId,
      ownerSecret,
      ttlHours,
      mode,
      requirePin,
      carrierName: options?.carrierName,
      trackingRef: options?.trackingRef,
      buyerHint: options?.buyerHint,
      issuerOrigin: SAHFEE_API_URL,
    });
    return {
      claim: created.claim,
      claimUrl: created.claimUrl,
      proof: created.proof,
      deliveryPin: created.deliveryPin,
      trace: {
        id: makeTraceId(),
        timestamp: new Date().toISOString(),
        method: "POST",
        endpoint: `/api/v1/proofs/${proofId}/transfer`,
        upstreamUrl,
        status: 201,
        latencyMs: Date.now() - start,
        mode: "fallback",
        summary:
          mode === "delivery"
            ? `Locked ${proofId} in_transit (${requirePin ? "6-digit buyer PIN hashed server-side" : "marketplace auto-release"})`
            : `Generated single-use QR transfer token for ${proofId}`,
        requestBody: requestPreview,
        responseBody: {
          token: created.claim.token,
          mode: created.claim.mode,
          pinRequired: created.claim.pinRequired,
          proofStatus: created.proof.status,
          deliveryPin: created.deliveryPin
            ? "[returned once to marketplace -> sent privately to buyer]"
            : undefined,
        },
      },
    };
  }
}

export async function redeemSahfeeClaim(
  token: string,
  buyerLabel: string,
  deliveryPin?: string
): Promise<{ proof: PublicProofRecord; trace: SahfeeApiTrace }> {
  const start = Date.now();
  const upstreamUrl = `${SAHFEE_API_URL}/api/v1/claims/${encodeURIComponent(token)}`;

  try {
    const res = await fetchWithTimeout(upstreamUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ buyerLabel, deliveryPin }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || `Upstream HTTP ${res.status}`);
    if (data.proof?.proofId && data.newOwnerSecret) {
      rememberOwnerSecret(data.proof.proofId, data.newOwnerSecret);
    }
    return {
      proof: data.proof as PublicProofRecord,
      trace: {
        id: makeTraceId(),
        timestamp: new Date().toISOString(),
        method: "POST",
        endpoint: `/api/v1/claims/${token.slice(0, 18)}…`,
        upstreamUrl,
        status: res.status,
        latencyMs: Date.now() - start,
        mode: "live",
        summary: `Ownership transferred to ${data.proof.ownerLabel} (transfer #${data.proof.transferCount})`,
        requestBody: {
          buyerLabel,
          ...(deliveryPin ? { deliveryPin: "••••••" } : {}),
        },
        responseBody: {
          proofId: data.proof.proofId,
          status: data.proof.status,
          ownerLabel: data.proof.ownerLabel,
          transferCount: data.proof.transferCount,
        },
      },
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : "";
    if (msg.includes("expired") || msg.includes("already used") || msg.includes("PIN")) {
      throw err;
    }
    const redeemed = fallbackRedeemClaim({ token, buyerLabel, deliveryPin });
    return {
      proof: redeemed.proof,
      trace: {
        id: makeTraceId(),
        timestamp: new Date().toISOString(),
        method: "POST",
        endpoint: `/api/v1/claims/${token.slice(0, 18)}…`,
        upstreamUrl,
        status: 200,
        latencyMs: Date.now() - start,
        mode: "fallback",
        summary: `Ownership transferred to ${redeemed.proof.ownerLabel} (transfer #${redeemed.proof.transferCount})`,
        requestBody: {
          buyerLabel,
          ...(deliveryPin ? { deliveryPin: "••••••" } : {}),
        },
        responseBody: {
          proofId: redeemed.proof.proofId,
          status: redeemed.proof.status,
          ownerLabel: redeemed.proof.ownerLabel,
          transferCount: redeemed.proof.transferCount,
        },
      },
    };
  }
}

export async function cancelSahfeeTransfer(
  proofId: string,
  token: string
): Promise<{ proof: PublicProofRecord; trace: SahfeeApiTrace }> {
  const start = Date.now();
  const ownerSecret = getRememberedOwnerSecret(proofId);
  if (!ownerSecret) {
    throw new Error("Seller control secret unavailable for this session.");
  }

  const upstreamUrl = `${SAHFEE_API_URL}/api/v1/claims/${encodeURIComponent(token)}`;

  try {
    const res = await fetchWithTimeout(upstreamUrl, {
      method: "DELETE",
      headers: {
        "Content-Type": "application/json",
        "x-sahfee-owner-secret": ownerSecret,
      },
      body: JSON.stringify({ ownerSecret }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || `Upstream HTTP ${res.status}`);
    return {
      proof: data.proof as PublicProofRecord,
      trace: {
        id: makeTraceId(),
        timestamp: new Date().toISOString(),
        method: "DELETE",
        endpoint: `/api/v1/claims/${token.slice(0, 18)}…`,
        upstreamUrl,
        status: res.status,
        latencyMs: Date.now() - start,
        mode: "live",
        summary: `Cancelled undelivered in_transit handover and unlocked ${proofId}`,
        responseBody: { proofId: data.proof.proofId, status: data.proof.status },
      },
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : "";
    if (msg.includes("Only the current")) throw err;
    const cancelled = fallbackCancelTransfer({ token, ownerSecret });
    return {
      proof: cancelled.proof,
      trace: {
        id: makeTraceId(),
        timestamp: new Date().toISOString(),
        method: "DELETE",
        endpoint: `/api/v1/claims/${token.slice(0, 18)}…`,
        upstreamUrl,
        status: 200,
        latencyMs: Date.now() - start,
        mode: "fallback",
        summary: `Cancelled undelivered in_transit handover and unlocked ${proofId}`,
        responseBody: {
          proofId: cancelled.proof.proofId,
          status: cancelled.proof.status,
        },
      },
    };
  }
}

export async function reportSahfeeStolen(
  proofId: string
): Promise<{ proof: PublicProofRecord; trace: SahfeeApiTrace }> {
  const start = Date.now();
  const ownerSecret = getRememberedOwnerSecret(proofId);
  if (!ownerSecret) {
    throw new Error(
      "Seller control secret unavailable for this proof in the current session."
    );
  }

  const upstreamUrl = `${SAHFEE_API_URL}/api/v1/proofs/${encodeURIComponent(proofId)}`;

  try {
    const res = await fetchWithTimeout(upstreamUrl, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "report_stolen", ownerSecret }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || `Upstream HTTP ${res.status}`);
    return {
      proof: data.proof as PublicProofRecord,
      trace: {
        id: makeTraceId(),
        timestamp: new Date().toISOString(),
        method: "PATCH",
        endpoint: `/api/v1/proofs/${proofId}`,
        upstreamUrl,
        status: res.status,
        latencyMs: Date.now() - start,
        mode: "live",
        summary: `Flagged ${proofId} as reported_stolen across the Sahfee network`,
        requestBody: { action: "report_stolen", ownerSecret: "[server-managed]" },
        responseBody: {
          proofId: data.proof.proofId,
          status: data.proof.status,
        },
      },
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : "";
    if (msg.includes("Only the current")) throw err;
    const updated = fallbackReportStolen({ proofId, ownerSecret });
    return {
      proof: updated,
      trace: {
        id: makeTraceId(),
        timestamp: new Date().toISOString(),
        method: "PATCH",
        endpoint: `/api/v1/proofs/${proofId}`,
        upstreamUrl,
        status: 200,
        latencyMs: Date.now() - start,
        mode: "fallback",
        summary: `Flagged ${proofId} as reported_stolen (fallback)`,
        requestBody: { action: "report_stolen", ownerSecret: "[server-managed]" },
        responseBody: {
          proofId: updated.proofId,
          status: updated.status,
        },
      },
    };
  }
}

export async function createSahfeeCaptureSession(input: {
  itemTitle: string;
  ownerLabel: string;
  marketplaceName?: string;
  ttlMinutes?: number;
  pendingPhotos?: CaptureSessionPendingPhoto[];
}): Promise<{
  session: CaptureSession;
  deepLinkUrl: string;
  handoffUrl: string;
  trace: SahfeeApiTrace;
}> {
  const start = Date.now();
  const upstreamUrl = `${SAHFEE_API_URL}/api/v1/sessions`;
  const requestPreview = {
    itemTitle: input.itemTitle,
    ownerLabel: input.ownerLabel,
    marketplaceName: input.marketplaceName || "Kova",
    pendingPhotoCount: input.pendingPhotos?.length || 0,
  };

  try {
    const res = await fetchWithTimeout(upstreamUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...input, marketplaceName: input.marketplaceName || "Kova" }),
    });
    if (!res.ok) throw new Error(`Upstream HTTP ${res.status}`);
    const data = await res.json();
    return {
      session: data.session as CaptureSession,
      deepLinkUrl: data.deepLinkUrl as string,
      handoffUrl: data.handoffUrl as string,
      trace: {
        id: makeTraceId(),
        timestamp: new Date().toISOString(),
        method: "POST",
        endpoint: "/api/v1/sessions",
        upstreamUrl,
        status: res.status,
        latencyMs: Date.now() - start,
        mode: "live",
        summary: `Started desktop-to-phone QR handoff session ${data.session.sessionId}`,
        requestBody: requestPreview,
        responseBody: {
          sessionId: data.session.sessionId,
          deepLinkUrl: data.deepLinkUrl,
          expiresAt: data.session.expiresAt,
        },
      },
    };
  } catch {
    const created = fallbackCreateCaptureSession({
      ...input,
      marketplaceName: input.marketplaceName || "Kova",
      issuerOrigin: SAHFEE_API_URL,
    });
    return {
      ...created,
      trace: {
        id: makeTraceId(),
        timestamp: new Date().toISOString(),
        method: "POST",
        endpoint: "/api/v1/sessions",
        upstreamUrl,
        status: 201,
        latencyMs: Date.now() - start,
        mode: "fallback",
        summary: `Started local desktop-to-phone QR handoff session ${created.session.sessionId}`,
        requestBody: requestPreview,
        responseBody: {
          sessionId: created.session.sessionId,
          deepLinkUrl: created.deepLinkUrl,
          expiresAt: created.session.expiresAt,
        },
      },
    };
  }
}

export async function getSahfeeCaptureSession(
  sessionId: string
): Promise<{ session: CaptureSession | null; mode: "live" | "fallback" }> {
  const upstreamUrl = `${SAHFEE_API_URL}/api/v1/sessions/${encodeURIComponent(sessionId)}`;
  try {
    const res = await fetchWithTimeout(upstreamUrl, { method: "GET" });
    if (res.status === 404) {
      const local = fallbackGetCaptureSession(sessionId);
      return { session: local, mode: local ? "fallback" : "live" };
    }
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    return { session: data.session as CaptureSession, mode: "live" };
  } catch {
    return { session: fallbackGetCaptureSession(sessionId), mode: "fallback" };
  }
}

export async function completeSahfeeCaptureSession(
  sessionId: string,
  input: {
    anchor: {
      imageDataUrl: string;
      pHashHex?: string;
      liveness?: Partial<LivenessSummary>;
    };
    ownerLabel?: string;
  }
): Promise<{
  session: CaptureSession;
  masterProof: PublicProofRecord;
  attachedProofs: PublicProofRecord[];
  proofUrl: string;
  selfVerifyingImageDataUrl: string;
  trace: SahfeeApiTrace;
}> {
  const start = Date.now();
  const upstreamUrl = `${SAHFEE_API_URL}/api/v1/sessions/${encodeURIComponent(sessionId)}/complete`;
  const requestPreview = {
    sessionId,
    ownerLabel: input.ownerLabel,
    anchorPHash: input.anchor.pHashHex,
    liveness: input.anchor.liveness,
  };

  try {
    const res = await fetchWithTimeout(upstreamUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
    });
    const data = await res.json();
    if (!res.ok) {
      if (res.status === 404) throw new Error("NOT_FOUND_UPSTREAM");
      throw new Error(data.error || `Upstream HTTP ${res.status}`);
    }
    if (data.masterProof?.proofId && data.ownerSecret) {
      rememberOwnerSecret(data.masterProof.proofId, data.ownerSecret);
    }
    return {
      session: data.session as CaptureSession,
      masterProof: data.masterProof as PublicProofRecord,
      attachedProofs: (data.attachedProofs || []) as PublicProofRecord[],
      proofUrl: data.proofUrl as string,
      selfVerifyingImageDataUrl:
        (data.selfVerifyingImageDataUrl as string) || input.anchor.imageDataUrl,
      trace: {
        id: makeTraceId(),
        timestamp: new Date().toISOString(),
        method: "POST",
        endpoint: `/api/v1/sessions/${sessionId}/complete`,
        upstreamUrl,
        status: res.status,
        latencyMs: Date.now() - start,
        mode: "live",
        summary: `Completed QR handoff ${sessionId} → live proof ${data.masterProof.proofId}`,
        requestBody: requestPreview,
        responseBody: {
          sessionId,
          status: data.session.status,
          masterProofId: data.masterProof.proofId,
          attachedCount: (data.attachedProofs || []).length,
        },
      },
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : "";
    if (msg.includes("Duplicate") || msg.includes("expired") || msg.includes("already been")) {
      throw err;
    }
    const completed = fallbackCompleteCaptureSession({
      sessionId,
      anchor: input.anchor,
      ownerLabel: input.ownerLabel,
      issuerOrigin: SAHFEE_API_URL,
    });
    return {
      ...completed,
      trace: {
        id: makeTraceId(),
        timestamp: new Date().toISOString(),
        method: "POST",
        endpoint: `/api/v1/sessions/${sessionId}/complete`,
        upstreamUrl,
        status: 201,
        latencyMs: Date.now() - start,
        mode: "fallback",
        summary: `Completed local QR handoff ${sessionId} → live proof ${completed.masterProof.proofId}`,
        requestBody: requestPreview,
        responseBody: {
          sessionId,
          status: completed.session.status,
          masterProofId: completed.masterProof.proofId,
        },
      },
    };
  }
}
