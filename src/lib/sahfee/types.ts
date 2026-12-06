/**
 * Sahfee REST API v1 & Marketplace Integration Types
 * Matches OpenAPI 3.1 contract at https://app.sahfee.tech/api/v1
 */

export type ProofStatus = "verified" | "transferred" | "reported_stolen";

export interface LivenessSummary {
  score: number;
  method: string;
  screenCheckPassed: boolean;
  verifiedAt: string;
}

export interface ProofManifest {
  version: "1";
  proofId: string;
  capturedAt: string;
  sha256: string;
  pHash: string;
  itemTitle: string;
  livenessScore: number;
  issuer: string;
  keyId: string;
}

export interface SignedProof {
  manifest: ProofManifest;
  algorithm: "Ed25519";
  signature: string;
}

export interface TransferHistoryEntry {
  fromLabel: string;
  toLabel: string;
  transferredAt: string;
}

export interface PublicProofRecord {
  proofId: string;
  itemTitle: string;
  imageUrl: string;
  mimeType: string;
  sha256: string;
  pHashHex: string;
  pHashBinary: string;
  capturedAt: string;
  status: ProofStatus;
  liveness: LivenessSummary;
  ownerId: string;
  ownerLabel: string;
  transferCount: number;
  transferHistory: TransferHistoryEntry[];
  signedProof: SignedProof;
}

export interface TransferClaim {
  token: string;
  proofId: string;
  itemTitle: string;
  imageUrl: string;
  sellerLabel: string;
  expiresAt: string;
  createdAt: string;
}

export type VerifyVerdict =
  | "authentic"
  | "stolen_or_reused"
  | "reported_stolen"
  | "unverified";

export interface VerifyMatchDetails {
  proof: PublicProofRecord;
  matchSource: "embedded_signature" | "phash_match" | "id_lookup";
  signatureValid: boolean;
  similarityPercent: number;
  hammingDistance: number;
  sellerMismatch: boolean;
}

export interface VerifyResult {
  verdict: VerifyVerdict;
  headline: string;
  summary: string;
  queryPHash?: string;
  match?: VerifyMatchDetails;
  suggestions?: string[];
}

export interface SahfeeJwk {
  kty: string;
  crv: string;
  x: string;
  kid?: string;
  use?: string;
  alg?: string;
}

export interface SahfeeKeySet {
  issuer: string;
  keys: SahfeeJwk[];
}

export type SahfeeMode = "live" | "fallback";

export interface SahfeeApiTrace {
  id: string;
  timestamp: string;
  method: "GET" | "POST" | "PATCH";
  endpoint: string;
  upstreamUrl: string;
  status: number;
  latencyMs: number;
  mode: SahfeeMode;
  summary: string;
  requestBody?: Record<string, unknown>;
  responseBody?: Record<string, unknown>;
}

export interface SahfeeHealthStatus {
  mode: SahfeeMode;
  apiBaseUrl: string;
  webUrl: string;
  latencyMs: number;
  issuer: string;
  keyId: string;
  reason?: string;
  checkedAt: string;
}
