/**
 * Sahfee REST API v1 & Marketplace Integration Types
 * Matches OpenAPI 3.1 contract in webthurwa/sahfee (docs/openapi.yaml)
 */

export type ProofStatus = "verified" | "in_transit" | "transferred" | "reported_stolen";

export type TransferMode = "in_person" | "delivery";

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
  mode?: TransferMode;
  carrierName?: string;
  trackingRef?: string;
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
  mode: TransferMode;
  pinRequired: boolean;
  failedAttempts?: number;
  maxAttempts?: number;
  carrierName?: string;
  trackingRef?: string;
  buyerHint?: string;
  expiresAt: string;
  createdAt: string;
}

export type VerifyVerdict =
  | "authentic"
  | "in_transit"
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
  method: "GET" | "POST" | "PATCH" | "DELETE";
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

export type CaptureSessionStatus = "pending" | "completed" | "expired";

export interface CaptureSessionPendingPhoto {
  pHashHex: string;
  sha256?: string;
  label?: string;
}

export interface CaptureSession {
  sessionId: string;
  itemTitle: string;
  ownerLabel: string;
  marketplaceName?: string;
  pendingPhotos: CaptureSessionPendingPhoto[];
  status: CaptureSessionStatus;
  createdAt: string;
  expiresAt: string;
  completedAt?: string;
  masterProofId?: string;
  attachedProofIds?: string[];
  proofUrl?: string;
  masterProof?: PublicProofRecord;
  attachedProofs?: PublicProofRecord[];
  matchSummary?: {
    matchedCount: number;
    rejectedCount: number;
    averageSimilarity: number;
  };
}
