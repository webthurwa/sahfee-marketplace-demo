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
  LivenessSummary,
  PublicProofRecord,
  SahfeeApiTrace,
  SahfeeHealthStatus,
  SahfeeKeySet,
  TransferClaim,
  VerifyResult,
} from "./types";
import {
  fallbackCreateProof,
  fallbackCreateTransfer,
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
  const requestPreview = {
    itemTitle: input.itemTitle,
    ownerLabel: input.ownerLabel,
    pHashHex: input.pHashHex,
    imageDataUrl: `[JPEG base64 · ${Math.round(input.imageDataUrl.length / 1024)} KB]`,
    liveness: input.liveness,
  };

  try {
    const res = await fetchWithTimeout(upstreamUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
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
  ttlHours = 48
): Promise<{ claim: TransferClaim; claimUrl: string; trace: SahfeeApiTrace }> {
  const start = Date.now();
  const ownerSecret = getRememberedOwnerSecret(proofId);
  if (!ownerSecret) {
    throw new Error(
      "Seller control secret is only held for proofs created in this demo session. Click 'Re-sync Demo Proofs' to create a fresh proof."
    );
  }

  const upstreamUrl = `${SAHFEE_API_URL}/api/v1/proofs/${encodeURIComponent(
    proofId
  )}/transfer`;

  try {
    const res = await fetchWithTimeout(upstreamUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ownerSecret, ttlHours }),
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || `Upstream HTTP ${res.status}`);
    }
    return {
      claim: data.claim as TransferClaim,
      claimUrl: data.claimUrl as string,
      trace: {
        id: makeTraceId(),
        timestamp: new Date().toISOString(),
        method: "POST",
        endpoint: `/api/v1/proofs/${proofId}/transfer`,
        upstreamUrl,
        status: res.status,
        latencyMs: Date.now() - start,
        mode: "live",
        summary: `Generated single-use ownership transfer token for ${proofId}`,
        requestBody: { ownerSecret: "[server-managed secret]", ttlHours },
        responseBody: {
          token: data.claim.token,
          claimUrl: data.claimUrl,
          expiresAt: data.claim.expiresAt,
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
      issuerOrigin: SAHFEE_API_URL,
    });
    return {
      claim: created.claim,
      claimUrl: created.claimUrl,
      trace: {
        id: makeTraceId(),
        timestamp: new Date().toISOString(),
        method: "POST",
        endpoint: `/api/v1/proofs/${proofId}/transfer`,
        upstreamUrl,
        status: 201,
        latencyMs: Date.now() - start,
        mode: "fallback",
        summary: `Generated single-use ownership transfer token for ${proofId} (fallback)`,
        requestBody: { ownerSecret: "[server-managed secret]", ttlHours },
        responseBody: {
          token: created.claim.token,
          claimUrl: created.claimUrl,
          expiresAt: created.claim.expiresAt,
        },
      },
    };
  }
}

export async function redeemSahfeeClaim(
  token: string,
  buyerLabel: string
): Promise<{ proof: PublicProofRecord; trace: SahfeeApiTrace }> {
  const start = Date.now();
  const upstreamUrl = `${SAHFEE_API_URL}/api/v1/claims/${encodeURIComponent(token)}`;

  try {
    const res = await fetchWithTimeout(upstreamUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ buyerLabel }),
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
        summary: `Custody transferred to ${data.proof.ownerLabel} (transfer #${data.proof.transferCount})`,
        requestBody: { buyerLabel },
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
    if (msg.includes("expired") || msg.includes("already used")) {
      throw err;
    }
    const redeemed = fallbackRedeemClaim({ token, buyerLabel });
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
        summary: `Custody transferred to ${redeemed.proof.ownerLabel} (transfer #${redeemed.proof.transferCount})`,
        requestBody: { buyerLabel },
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
