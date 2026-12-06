"use client";

import React, { useEffect, useState } from "react";
import QRCode from "qrcode";
import {
  AlertTriangle,
  ArrowRightLeft,
  ArrowUpRight,
  CheckCircle2,
  Download,
  Fingerprint,
  KeyRound,
  Lock,
  MapPin,
  QrCode,
  ShieldAlert,
  ShieldCheck,
  ShieldOff,
  Star,
  X,
} from "lucide-react";
import type { MarketplaceListing } from "@/lib/catalog";
import type {
  PublicProofRecord,
  SahfeeApiTrace,
  SahfeeKeySet,
  TransferClaim,
} from "@/lib/sahfee/types";
import {
  dataUrlToBytes,
  extractProofFromJpeg,
  verifyProofOffline,
} from "@/lib/sahfee/cryptoClient";
import { SahfeeBadgeElement } from "./SahfeeBadgeElement";

interface ListingDetailModalProps {
  listing: MarketplaceListing | null;
  onClose: () => void;
  badgeApiBase: string;
  badgeLinkBase: string;
  badgeRefreshKey: number;
  keySet: SahfeeKeySet | null;
  onProofUpdated: (listingId: string, updatedProof: PublicProofRecord) => void;
  onTrace: (trace: SahfeeApiTrace) => void;
  onTestScam: (listing: MarketplaceListing) => void;
}

interface OfflineCheckResult {
  checked: boolean;
  hasEmbeddedJpegReceipt: boolean;
  signatureValid: boolean;
  latencyMs: number;
  keyId: string;
  pHash: string;
  sha256: string;
  error?: string;
}

export function ListingDetailModal({
  listing,
  onClose,
  badgeApiBase,
  badgeLinkBase,
  badgeRefreshKey,
  keySet,
  onProofUpdated,
  onTrace,
  onTestScam,
}: ListingDetailModalProps) {
  const [activeTab, setActiveTab] = useState<"overview" | "transfer" | "safety">(
    "overview"
  );
  const [offlineResult, setOfflineResult] = useState<OfflineCheckResult | null>(
    null
  );
  const [verifyingOffline, setVerifyingOffline] = useState(false);

  // Ownership transfer state
  const [creatingTransfer, setCreatingTransfer] = useState(false);
  const [transferClaim, setTransferClaim] = useState<{
    claim: TransferClaim;
    claimUrl: string;
    qrDataUrl: string;
  } | null>(null);
  const [buyerHandle, setBuyerHandle] = useState("@jordan_buys");
  const [redeeming, setRedeeming] = useState(false);
  const [transferError, setTransferError] = useState<string | null>(null);
  const [transferSuccess, setTransferSuccess] = useState<string | null>(null);

  // Report stolen state
  const [reportingStolen, setReportingStolen] = useState(false);
  const [safetyError, setSafetyError] = useState<string | null>(null);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    if (listing) {
      window.addEventListener("keydown", onKeyDown);
    }
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [listing, onClose]);

  if (!listing) return null;

  const proof = listing.proof;
  const isStolen = proof?.status === "reported_stolen";
  const displaySeller = proof?.ownerLabel || listing.sellerHandle;

  const handleRunOfflineVerify = async () => {
    if (!proof) return;
    setVerifyingOffline(true);
    try {
      let activeKeys = keySet;
      if (!activeKeys) {
        const res = await fetch("/api/sahfee/keys");
        const data = await res.json();
        activeKeys = data.keySet as SahfeeKeySet;
        if (data.trace) onTrace(data.trace);
      }

      const pubKey = activeKeys?.keys?.[0];
      if (!pubKey) {
        throw new Error("No Ed25519 public JWK available");
      }

      // Inspect actual clean JPEG bytes for embedded SAHFEE:v1 COM receipt
      let embeddedProof = null;
      if (listing.selfVerifyingImageDataUrl) {
        const bytes = dataUrlToBytes(listing.selfVerifyingImageDataUrl);
        embeddedProof = extractProofFromJpeg(bytes);
      }

      const proofToCheck = embeddedProof || proof.signedProof;
      const check = await verifyProofOffline(proofToCheck, pubKey);

      setOfflineResult({
        checked: true,
        hasEmbeddedJpegReceipt: Boolean(embeddedProof),
        signatureValid: check.valid,
        latencyMs: check.latencyMs,
        keyId: proofToCheck.manifest.keyId,
        pHash: proofToCheck.manifest.pHash,
        sha256: proofToCheck.manifest.sha256,
        error: check.error,
      });
    } catch (err) {
      setOfflineResult({
        checked: true,
        hasEmbeddedJpegReceipt: false,
        signatureValid: false,
        latencyMs: 0,
        keyId: proof.signedProof.manifest.keyId,
        pHash: proof.pHashHex,
        sha256: proof.sha256,
        error: err instanceof Error ? err.message : "Offline check failed",
      });
    } finally {
      setVerifyingOffline(false);
    }
  };

  const handleDownloadSelfVerifyingJpeg = () => {
    const src = listing.selfVerifyingImageDataUrl || listing.imagePath;
    const a = document.createElement("a");
    a.href = src;
    a.download = `${listing.id}-${proof?.proofId || "photo"}.jpg`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  const handleCreateTransfer = async () => {
    if (!proof) return;
    setCreatingTransfer(true);
    setTransferError(null);
    setTransferSuccess(null);
    try {
      const res = await fetch(
        `/api/sahfee/proofs/${encodeURIComponent(proof.proofId)}/transfer`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ttlHours: 48 }),
        }
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to generate transfer");
      if (data.trace) onTrace(data.trace);

      const qrDataUrl = await QRCode.toDataURL(data.claimUrl, {
        width: 220,
        margin: 1,
        color: { dark: "#0f172a", light: "#ffffff" },
      });
      setTransferClaim({
        claim: data.claim,
        claimUrl: data.claimUrl,
        qrDataUrl,
      });
    } catch (err) {
      setTransferError(
        err instanceof Error ? err.message : "Could not generate transfer link"
      );
    } finally {
      setCreatingTransfer(false);
    }
  };

  const handleRedeemClaim = async () => {
    if (!transferClaim) return;
    setRedeeming(true);
    setTransferError(null);
    try {
      const res = await fetch(
        `/api/sahfee/claims/${encodeURIComponent(transferClaim.claim.token)}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            buyerLabel: buyerHandle.trim() || "@jordan_buys",
          }),
        }
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to claim custody");
      if (data.trace) onTrace(data.trace);

      onProofUpdated(listing.id, data.proof as PublicProofRecord);
      setTransferClaim(null);
      setTransferSuccess(
        `Custody transferred to ${data.proof.ownerLabel}. The single-use token is now burned and <sahfee-badge> updated live.`
      );
    } catch (err) {
      setTransferError(
        err instanceof Error ? err.message : "Failed to redeem claim"
      );
    } finally {
      setRedeeming(false);
    }
  };

  const handleReportStolen = async () => {
    if (!proof) return;
    setReportingStolen(true);
    setSafetyError(null);
    try {
      const res = await fetch(
        `/api/sahfee/proofs/${encodeURIComponent(proof.proofId)}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "report_stolen" }),
        }
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to report stolen");
      if (data.trace) onTrace(data.trace);
      onProofUpdated(listing.id, data.proof as PublicProofRecord);
    } catch (err) {
      setSafetyError(
        err instanceof Error ? err.message : "Failed to report stolen"
      );
    } finally {
      setReportingStolen(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center bg-slate-950/65 p-3 backdrop-blur-xs sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-label={listing.title}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="relative flex max-h-[92vh] w-full max-w-5xl flex-col overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-2xl">
        {/* Top bar */}
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5 sm:px-6">
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-700">
              {listing.category}
            </span>
            <span className="text-xs text-slate-400">·</span>
            <span className="font-mono text-xs text-slate-500">
              {proof ? proof.proofId : "Unverified Listing"}
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl p-1.5 text-slate-500 transition hover:bg-slate-100 hover:text-slate-900"
            aria-label="Close listing modal"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Content */}
        <div className="grid flex-1 grid-cols-1 overflow-y-auto lg:grid-cols-12">
          {/* Left column: photo + offline cryptographic verification */}
          <div className="border-b border-slate-200 bg-slate-50/70 p-5 lg:col-span-6 lg:border-b-0 lg:border-r sm:p-6">
            <div className="relative overflow-hidden rounded-2xl border border-slate-200 bg-white">
              <img
                src={listing.selfVerifyingImageDataUrl || listing.imagePath}
                alt={listing.title}
                className="aspect-[4/3] w-full object-cover"
              />
              {isStolen && (
                <div className="absolute inset-x-0 bottom-0 flex items-center justify-center gap-2 bg-red-600 px-4 py-2 text-xs font-bold text-white">
                  <ShieldAlert className="h-4 w-4" aria-hidden="true" />
                  REPORTED STOLEN BY VERIFIED OWNER — DO NOT BUY
                </div>
              )}
            </div>

            {proof ? (
              <div className="mt-4 space-y-3">
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={handleRunOfflineVerify}
                    disabled={verifyingOffline}
                    className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2.5 text-xs font-semibold text-white transition hover:bg-emerald-700 disabled:opacity-60"
                  >
                    <KeyRound className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>
                      {verifyingOffline
                        ? "Verifying Ed25519…"
                        : "Verify Offline (WebCrypto Ed25519)"}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={handleDownloadSelfVerifyingJpeg}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-100"
                    title="Download clean JPEG with invisible SAHFEE:v1 COM signature"
                  >
                    <Download className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Clean JPEG</span>
                  </button>
                </div>

                {/* Offline cryptographic proof panel */}
                {offlineResult && (
                  <div
                    className={`rounded-2xl border p-4 text-xs ${
                      offlineResult.signatureValid
                        ? "border-emerald-300 bg-emerald-50/90 text-emerald-950"
                        : "border-red-300 bg-red-50 text-red-950"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 font-bold">
                        {offlineResult.signatureValid ? (
                          <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                        ) : (
                          <ShieldAlert className="h-4 w-4 text-red-600" />
                        )}
                        {offlineResult.signatureValid
                          ? "Ed25519 Signature Valid (Offline WebCrypto)"
                          : "Signature Verification Failed"}
                      </span>
                      <span className="rounded-full bg-white/80 px-2 py-0.5 font-mono text-[11px] font-semibold">
                        {offlineResult.latencyMs} ms
                      </span>
                    </div>
                    <p className="mt-1.5 text-[11px] leading-relaxed opacity-85">
                      {offlineResult.hasEmbeddedJpegReceipt
                        ? "Extracted invisible SAHFEE:v1: receipt directly from this JPEG's COM marker (zero visible watermarks) and verified locally against /.well-known/sahfee-keys.json."
                        : "Verified canonical manifest signature locally in your browser using public Ed25519 JWK from /.well-known/sahfee-keys.json."}
                    </p>
                    <dl className="mt-3 grid grid-cols-2 gap-2 rounded-xl bg-white/80 p-2.5 font-mono text-[10px] text-slate-700">
                      <div>
                        <dt className="text-slate-400">KEY ID</dt>
                        <dd className="truncate font-semibold">{offlineResult.keyId}</dd>
                      </div>
                      <div>
                        <dt className="text-slate-400">64-BIT DCT pHASH</dt>
                        <dd className="font-semibold">{offlineResult.pHash}</dd>
                      </div>
                      <div className="col-span-2">
                        <dt className="text-slate-400">SHA-256 DIGEST</dt>
                        <dd className="truncate font-semibold">{offlineResult.sha256}</dd>
                      </div>
                    </dl>
                  </div>
                )}

                {/* Quick metadata summary */}
                <div className="grid grid-cols-3 gap-2 rounded-2xl border border-slate-200 bg-white p-3 text-center">
                  <div>
                    <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                      Liveness
                    </div>
                    <div className="mt-0.5 text-sm font-bold text-slate-900">
                      {proof.liveness.score}%
                    </div>
                  </div>
                  <div className="border-x border-slate-100">
                    <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                      64-Bit pHash
                    </div>
                    <div className="mt-0.5 font-mono text-xs font-bold text-slate-900">
                      {proof.pHashHex.slice(0, 8)}…
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                      Transfers
                    </div>
                    <div className="mt-0.5 text-sm font-bold text-slate-900">
                      {proof.transferCount}
                    </div>
                  </div>
                </div>
              </div>
            ) : (
              <div className="mt-4 rounded-2xl border border-amber-300 bg-amber-50 p-4 text-xs text-amber-900">
                <div className="flex items-center gap-2 font-bold">
                  <ShieldOff className="h-4 w-4 text-amber-600" />
                  No Sahfee Live Photo Proof Attached
                </div>
                <p className="mt-1 leading-relaxed text-amber-800">
                  This seller uploaded a standard gallery photo. Kova advises buyers
                  not to send deposits until the seller completes a 5-second live
                  Sahfee capture.
                </p>
              </div>
            )}
          </div>

          {/* Right column: listing details & interactive lifecycle tabs */}
          <div className="flex flex-col p-5 lg:col-span-6 sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              {proof ? (
                <SahfeeBadgeElement
                  proofId={proof.proofId}
                  apiBase={badgeApiBase}
                  linkBase={badgeLinkBase}
                  theme="light"
                  refreshKey={badgeRefreshKey}
                />
              ) : (
                <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-300 bg-amber-50 px-3 py-1 text-xs font-semibold text-amber-800">
                  <ShieldOff className="h-3.5 w-3.5" />
                  Unverified Upload
                </span>
              )}

              {listing.proofUrl && (
                <a
                  href={listing.proofUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 hover:text-emerald-800"
                >
                  <span>Open on Sahfee</span>
                  <ArrowUpRight className="h-3.5 w-3.5" />
                </a>
              )}
            </div>

            <h2 className="mt-3 text-xl font-extrabold tracking-tight text-slate-950 sm:text-2xl">
              {listing.title}
            </h2>
            <p className="mt-1 text-sm text-slate-600">{listing.subtitle}</p>

            <div className="mt-3 flex items-baseline gap-3">
              <span
                className={`text-3xl font-extrabold tracking-tight ${
                  isStolen ? "text-slate-400 line-through" : "text-slate-950"
                }`}
              >
                ${listing.priceUsd.toLocaleString()}
              </span>
              <span className="text-sm text-slate-400 line-through">
                ${listing.retailPriceUsd.toLocaleString()}
              </span>
              <span className="rounded-md bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-600">
                {listing.shippingNote}
              </span>
            </div>

            {/* Interactive Sahfee tabs */}
            <div className="mt-5 flex gap-1.5 border-b border-slate-200 pb-3">
              <button
                type="button"
                onClick={() => setActiveTab("overview")}
                className={`rounded-xl px-3 py-1.5 text-xs font-semibold transition ${
                  activeTab === "overview"
                    ? "bg-slate-900 text-white"
                    : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                }`}
              >
                Buyer Overview
              </button>
              {proof && (
                <>
                  <button
                    type="button"
                    onClick={() => setActiveTab("transfer")}
                    className={`inline-flex items-center gap-1 rounded-xl px-3 py-1.5 text-xs font-semibold transition ${
                      activeTab === "transfer"
                        ? "bg-emerald-600 text-white"
                        : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                    }`}
                  >
                    <QrCode className="h-3.5 w-3.5" />
                    <span>Transfer Custody</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTab("safety")}
                    className={`inline-flex items-center gap-1 rounded-xl px-3 py-1.5 text-xs font-semibold transition ${
                      activeTab === "safety"
                        ? "bg-red-600 text-white"
                        : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                    }`}
                  >
                    <ShieldAlert className="h-3.5 w-3.5" />
                    <span>Trust & Safety</span>
                  </button>
                </>
              )}
            </div>

            {/* Tab panels */}
            <div className="mt-4 flex-1 space-y-4">
              {activeTab === "overview" && (
                <>
                  <p className="text-sm leading-relaxed text-slate-700">
                    {listing.description}
                  </p>

                  <div className="grid grid-cols-2 gap-2">
                    {listing.specs.map((spec) => (
                      <div
                        key={spec}
                        className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-700"
                      >
                        {spec}
                      </div>
                    ))}
                  </div>

                  {/* Seller & Custody Card */}
                  <div className="rounded-2xl border border-slate-200 p-4">
                    <div className="flex items-center justify-between">
                      <div>
                        <div className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                          Verified Current Custodian
                        </div>
                        <div className="mt-0.5 flex items-center gap-2 text-sm font-bold text-slate-900">
                          <span>{displaySeller}</span>
                          <span className="inline-flex items-center gap-0.5 text-xs font-semibold text-amber-600">
                            <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400" />
                            {listing.sellerRating.toFixed(2)} ({listing.sellerSales} sales)
                          </span>
                        </div>
                      </div>
                      <span className="inline-flex items-center gap-1 text-xs text-slate-500">
                        <MapPin className="h-3.5 w-3.5" />
                        {listing.location}
                      </span>
                    </div>

                    {proof && proof.transferHistory.length > 0 && (
                      <div className="mt-3 border-t border-slate-100 pt-3">
                        <div className="text-[11px] font-semibold text-slate-500">
                          Verified Custody Chain
                        </div>
                        <ul className="mt-1.5 space-y-1 text-xs text-slate-700">
                          {proof.transferHistory.map((h, i) => (
                            <li
                              key={`${h.transferredAt}-${i}`}
                              className="flex items-center justify-between rounded-lg bg-amber-50/70 px-2.5 py-1.5"
                            >
                              <span>
                                <strong>{h.fromLabel}</strong> →{" "}
                                <strong>{h.toLabel}</strong>
                              </span>
                              <span className="font-mono text-[10px] text-slate-500">
                                {new Date(h.transferredAt).toLocaleTimeString()}
                              </span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </div>

                  {/* Action bar */}
                  <div className="flex flex-wrap gap-2.5 pt-2">
                    {isStolen ? (
                      <div className="flex w-full items-center gap-2 rounded-xl border border-red-300 bg-red-50 px-4 py-3 text-xs font-semibold text-red-800">
                        <Lock className="h-4 w-4 shrink-0" />
                        Checkout disabled by Kova Trust &amp; Safety — Sahfee proof is flagged reported_stolen.
                      </div>
                    ) : (
                      <>
                        {proof && (
                          <button
                            type="button"
                            onClick={() => setActiveTab("transfer")}
                            className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-slate-900 px-4 py-3 text-xs font-semibold text-white transition hover:bg-slate-800"
                          >
                            <ArrowRightLeft className="h-4 w-4" />
                            <span>Simulate Purchase &amp; QR Custody Transfer</span>
                          </button>
                        )}
                        {proof && (
                          <button
                            type="button"
                            onClick={() => {
                              onClose();
                              onTestScam(listing);
                            }}
                            className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-semibold text-red-700 transition hover:bg-red-100"
                          >
                            <AlertTriangle className="h-4 w-4" />
                            <span>Try Stealing Photo</span>
                          </button>
                        )}
                      </>
                    )}
                  </div>
                </>
              )}

              {activeTab === "transfer" && proof && (
                <div className="space-y-4">
                  <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-4 text-xs text-emerald-950">
                    <div className="flex items-center gap-1.5 font-bold">
                      <ShieldCheck className="h-4 w-4 text-emerald-600" />
                      Single-Use Ownership Transfer (Zero Blockchain)
                    </div>
                    <p className="mt-1 leading-relaxed text-emerald-900/85">
                      When an item sells on Kova, the seller mints a single-use
                      expiring transfer link via{" "}
                      <code className="font-mono font-semibold">
                        POST /api/v1/proofs/{proof.proofId}/transfer
                      </code>
                      . Once the buyer claims it, custody moves atomically and the
                      seller&apos;s secret is rotated.
                    </p>
                  </div>

                  {transferSuccess && (
                    <div className="rounded-xl border border-emerald-300 bg-emerald-50 p-3.5 text-xs font-medium text-emerald-900">
                      {transferSuccess}
                    </div>
                  )}

                  {transferError && (
                    <div className="rounded-xl border border-red-300 bg-red-50 p-3.5 text-xs font-medium text-red-800">
                      {transferError}
                    </div>
                  )}

                  {!transferClaim ? (
                    <button
                      type="button"
                      onClick={handleCreateTransfer}
                      disabled={creatingTransfer || isStolen}
                      className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-3 text-sm font-semibold text-white transition hover:bg-emerald-700 disabled:opacity-50"
                    >
                      <QrCode className="h-4 w-4" />
                      <span>
                        {creatingTransfer
                          ? "Minting Single-Use Transfer Token…"
                          : isStolen
                            ? "Blocked — Stolen Items Cannot Be Transferred"
                            : "Step 1: Generate Single-Use QR Transfer"}
                      </span>
                    </button>
                  ) : (
                    <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4">
                      <div className="flex flex-col items-center gap-4 sm:flex-row">
                        <img
                          src={transferClaim.qrDataUrl}
                          alt="Sahfee ownership transfer QR code"
                          className="h-36 w-36 rounded-xl border border-slate-200 bg-white p-2"
                        />
                        <div className="min-w-0 flex-1 space-y-2.5 text-xs">
                          <div className="font-bold text-slate-900">
                            Single-Use Transfer Ready
                          </div>
                          <p className="text-slate-600">
                            At pickup or delivery, the buyer scans this QR code or
                            redeems the token inside Kova:
                          </p>
                          <div className="truncate rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-[11px] text-slate-700">
                            {transferClaim.claimUrl}
                          </div>

                          <div className="flex flex-col gap-2 pt-1 sm:flex-row">
                            <input
                              type="text"
                              value={buyerHandle}
                              onChange={(e) => setBuyerHandle(e.target.value)}
                              placeholder="@buyer_handle"
                              aria-label="Buyer handle"
                              className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-900 focus:border-emerald-500 focus:outline-none"
                            />
                            <button
                              type="button"
                              onClick={handleRedeemClaim}
                              disabled={redeeming}
                              className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
                            >
                              <ArrowRightLeft className="h-3.5 w-3.5" />
                              <span>
                                {redeeming ? "Claiming…" : "Step 2: Claim as Buyer"}
                              </span>
                            </button>
                          </div>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {activeTab === "safety" && proof && (
                <div className="space-y-4">
                  <div className="rounded-2xl border border-red-200 bg-red-50/70 p-4 text-xs text-red-950">
                    <div className="flex items-center gap-1.5 font-bold">
                      <ShieldAlert className="h-4 w-4 text-red-600" />
                      Global Stolen-Item Kill Switch
                    </div>
                    <p className="mt-1 leading-relaxed text-red-900/85">
                      If a verified owner reports this item lost or stolen via{" "}
                      <code className="font-mono font-semibold">
                        PATCH /api/v1/proofs/{proof.proofId}
                      </code>
                      , every embedded{" "}
                      <code className="font-mono">&lt;sahfee-badge&gt;</code> across
                      partner marketplaces turns red immediately and pHash lookups
                      block resale attempts.
                    </p>
                  </div>

                  {safetyError && (
                    <div className="rounded-xl border border-red-300 bg-red-50 p-3 text-xs text-red-800">
                      {safetyError}
                    </div>
                  )}

                  {isStolen ? (
                    <div className="space-y-3">
                      <div className="rounded-xl border border-red-300 bg-red-100/70 p-3.5 text-xs font-semibold text-red-900">
                        Status is currently <code>reported_stolen</code>. Try running
                        a scammer repost test to watch Sahfee block even cropped
                        screenshots of this stolen item!
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          onTestScam(listing);
                        }}
                        className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 py-3 text-xs font-semibold text-white hover:bg-slate-800"
                      >
                        <Fingerprint className="h-4 w-4" />
                        <span>Test Reposting This Stolen Item Photo</span>
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={handleReportStolen}
                      disabled={reportingStolen}
                      className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-red-600 px-4 py-3 text-xs font-semibold text-white transition hover:bg-red-700 disabled:opacity-50"
                    >
                      <ShieldAlert className="h-4 w-4" />
                      <span>
                        {reportingStolen
                          ? "Flagging Across Sahfee Registry…"
                          : "Simulate Owner Reporting This Item Stolen"}
                      </span>
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
