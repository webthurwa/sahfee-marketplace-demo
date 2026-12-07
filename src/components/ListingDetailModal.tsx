"use client";

import React, { useEffect, useState } from "react";
import QRCode from "qrcode";
import {
  AlertTriangle,
  ArrowRightLeft,
  ArrowUpRight,
  CheckCircle2,
  Download,
  KeyRound,
  Lock,
  MapPin,
  PackageCheck,
  QrCode,
  RotateCcw,
  SearchCheck,
  ShieldAlert,
  ShieldCheck,
  ShieldOff,
  Star,
  Truck,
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

interface ListingDetailModalProps {
  listing: MarketplaceListing | null;
  onClose: () => void;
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

  // Ownership handover state (supports Courier PIN, Marketplace Auto-Release, and In-Person QR)
  const [handoverMode, setHandoverMode] = useState<
    "courier_pin" | "marketplace_auto" | "in_person_qr"
  >("courier_pin");
  const [carrierName, setCarrierName] = useState("Local Courier / DHL");
  const [creatingTransfer, setCreatingTransfer] = useState(false);
  const [transferClaim, setTransferClaim] = useState<{
    claim: TransferClaim;
    claimUrl: string;
    qrDataUrl: string;
    deliveryPin?: string;
    handoverMode: "courier_pin" | "marketplace_auto" | "in_person_qr";
  } | null>(null);
  const [buyerHandle, setBuyerHandle] = useState("@jordan_buys");
  const [enteredPin, setEnteredPin] = useState("");
  const [redeeming, setRedeeming] = useState(false);
  const [cancelling, setCancelling] = useState(false);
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
  const isInTransit = proof?.status === "in_transit";
  const isTransferred = proof?.status === "transferred";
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
        throw new Error("Could not load Sahfee verification key");
      }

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
        error: err instanceof Error ? err.message : "Could not check photo right now",
      });
    } finally {
      setVerifyingOffline(false);
    }
  };

  const handleDownloadSelfVerifyingJpeg = () => {
    const src = listing.selfVerifyingImageDataUrl || listing.imagePath;
    const a = document.createElement("a");
    a.href = src;
    a.download = `${listing.id}-verified-photo.jpg`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  const handleCreateTransfer = async () => {
    if (!proof) return;
    setCreatingTransfer(true);
    setTransferError(null);
    setTransferSuccess(null);
    setEnteredPin("");
    try {
      const isDelivery = handoverMode !== "in_person_qr";
      const requirePin = handoverMode === "courier_pin";
      const trackingRef = isDelivery
        ? `TRK-${Math.floor(100000 + Math.random() * 900000)}`
        : undefined;

      const res = await fetch(
        `/api/sahfee/proofs/${encodeURIComponent(proof.proofId)}/transfer`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            ttlHours: isDelivery ? 168 : 48,
            mode: isDelivery ? "delivery" : "in_person",
            requirePin,
            carrierName: isDelivery
              ? handoverMode === "marketplace_auto"
                ? "DHL Express (Marketplace Tracking)"
                : carrierName.trim() || "Local Courier"
              : undefined,
            trackingRef,
            buyerHint: buyerHandle.trim() || "@jordan_buys",
          }),
        }
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not start handover");
      if (data.trace) onTrace(data.trace);
      if (data.proof) {
        onProofUpdated(listing.id, data.proof as PublicProofRecord);
      }

      const qrDataUrl = await QRCode.toDataURL(data.claimUrl, {
        width: 220,
        margin: 1,
        color: { dark: "#0f172a", light: "#ffffff" },
      });
      setTransferClaim({
        claim: data.claim,
        claimUrl: data.claimUrl,
        qrDataUrl,
        deliveryPin: data.deliveryPin,
        handoverMode,
      });
    } catch (err) {
      setTransferError(
        err instanceof Error ? err.message : "Could not start handover"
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
            ...(transferClaim.claim.pinRequired
              ? { deliveryPin: enteredPin.trim() }
              : {}),
          }),
        }
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not complete handover");
      if (data.trace) onTrace(data.trace);

      onProofUpdated(listing.id, data.proof as PublicProofRecord);
      const modeUsed = transferClaim.handoverMode;
      setTransferClaim(null);
      setEnteredPin("");
      setTransferSuccess(
        modeUsed === "courier_pin"
          ? `Confirmed! Buyer's 6-digit PIN matched. Ownership moved to ${data.proof.ownerLabel} and the PIN is now permanently burned.`
          : modeUsed === "marketplace_auto"
            ? `Carrier marked parcel delivered! Kova automatically transferred ownership to ${data.proof.ownerLabel} with zero extra steps.`
            : `Done! Ownership just moved to ${data.proof.ownerLabel}. The one-time QR code is now used up.`
      );
    } catch (err) {
      setTransferError(
        err instanceof Error ? err.message : "Could not complete transfer"
      );
    } finally {
      setRedeeming(false);
    }
  };

  const handleCancelDelivery = async () => {
    if (!transferClaim || !proof) return;
    setCancelling(true);
    setTransferError(null);
    try {
      const res = await fetch(
        `/api/sahfee/claims/${encodeURIComponent(transferClaim.claim.token)}`,
        {
          method: "DELETE",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ proofId: proof.proofId }),
        }
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not cancel delivery");
      if (data.trace) onTrace(data.trace);
      if (data.proof) {
        onProofUpdated(listing.id, data.proof as PublicProofRecord);
      }
      setTransferClaim(null);
      setTransferSuccess(
        "Delivery cancelled — item unlocked back to Active so the seller can relist it."
      );
    } catch (err) {
      setTransferError(
        err instanceof Error ? err.message : "Could not cancel delivery"
      );
    } finally {
      setCancelling(false);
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
      if (!res.ok) throw new Error(data.error || "Could not flag item");
      if (data.trace) onTrace(data.trace);
      onProofUpdated(listing.id, data.proof as PublicProofRecord);
    } catch (err) {
      setSafetyError(
        err instanceof Error ? err.message : "Could not mark item as stolen"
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
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-700">
              {listing.category}
            </span>
            <span className="text-xs text-slate-400">·</span>
            <span className="text-xs font-medium text-slate-500">
              {isStolen
                ? "Blocked — Reported Stolen"
                : proof
                  ? "Protected by Sahfee"
                  : "Standard Photo (Not Verified)"}
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl p-1.5 text-slate-500 transition hover:bg-slate-100 hover:text-slate-900"
            aria-label="Close item details"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Content */}
        <div className="grid flex-1 grid-cols-1 overflow-y-auto lg:grid-cols-12">
          {/* Left column: photo + simple instant proof check */}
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
                  REPORTED STOLEN BY OWNER — DO NOT BUY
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
                    className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2.5 text-xs font-bold text-white transition hover:bg-emerald-700 disabled:opacity-60"
                  >
                    <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                    <span>
                      {verifyingOffline
                        ? "Checking Photo Proof…"
                        : "Check Photo Proof Now"}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={handleDownloadSelfVerifyingJpeg}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-100"
                    title="Download this clean photo (it still keeps its invisible Sahfee proof inside!)"
                  >
                    <Download className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Save Photo</span>
                  </button>
                </div>

                {/* Friendly proof confirmation card */}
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
                          ? "Real Seller Photo Confirmed"
                          : "Photo Check Failed"}
                      </span>
                      <span className="rounded-full bg-white/80 px-2 py-0.5 text-[11px] font-semibold">
                        Checked in {Math.max(1, Math.round(offlineResult.latencyMs))} ms
                      </span>
                    </div>
                    <p className="mt-1.5 text-xs leading-relaxed opacity-90">
                      {offlineResult.hasEmbeddedJpegReceipt
                        ? `Sahfee never puts badges on photos so scammers can't fake them. We just checked the invisible receipt hidden inside this clean photo—it's genuine and belongs to ${displaySeller}.`
                        : `Sahfee checked the original proof record for this photo right in your browser. Current verified owner: ${displaySeller}.`}
                    </p>

                    <details className="mt-2.5">
                      <summary className="cursor-pointer text-[11px] font-semibold text-emerald-800 hover:underline">
                        Show technical details
                      </summary>
                      <dl className="mt-2 grid grid-cols-2 gap-2 rounded-xl bg-white/80 p-2.5 font-mono text-[10px] text-slate-700">
                        <div>
                          <dt className="text-slate-400">PROOF ID</dt>
                          <dd className="font-semibold">{proof.proofId}</dd>
                        </div>
                        <div>
                          <dt className="text-slate-400">VISUAL FINGERPRINT</dt>
                          <dd className="font-semibold">{offlineResult.pHash}</dd>
                        </div>
                        <div className="col-span-2">
                          <dt className="text-slate-400">SIGNING KEY</dt>
                          <dd className="truncate font-semibold">{offlineResult.keyId}</dd>
                        </div>
                      </dl>
                    </details>
                  </div>
                )}

                {/* Plain-English trust summary */}
                <div className="grid grid-cols-3 gap-2 rounded-2xl border border-slate-200 bg-white p-3 text-center">
                  <div>
                    <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                      Live Camera
                    </div>
                    <div className="mt-0.5 text-xs font-bold text-emerald-700">
                      Passed ({Math.round(proof.liveness.score)}%)
                    </div>
                  </div>
                  <div className="border-x border-slate-100">
                    <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                      Status
                    </div>
                    <div
                      className={`mt-0.5 text-xs font-bold ${
                        isStolen
                          ? "text-red-600"
                          : isInTransit
                            ? "text-sky-600"
                            : isTransferred
                              ? "text-amber-600"
                              : "text-slate-900"
                      }`}
                    >
                      {isStolen
                        ? "Stolen"
                        : isInTransit
                          ? "In Transit"
                          : isTransferred
                            ? "Transferred"
                            : "Active"}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                      Past Transfers
                    </div>
                    <div className="mt-0.5 text-xs font-bold text-slate-900">
                      {proof.transferCount}
                    </div>
                  </div>
                </div>
              </div>
            ) : (
              <div className="mt-4 rounded-2xl border border-amber-300 bg-amber-50 p-4 text-xs text-amber-900">
                <div className="flex items-center gap-2 font-bold">
                  <ShieldOff className="h-4 w-4 text-amber-600" />
                  This photo isn&apos;t verified yet
                </div>
                <p className="mt-1 leading-relaxed text-amber-800">
                  The seller uploaded a regular photo from their gallery instead of
                  taking a live Sahfee photo. Before paying, ask the seller to snap a
                  5-second live photo so you know they really have the item.
                </p>
              </div>
            )}
          </div>

          {/* Right column: listing details & simple interactive tabs */}
          <div className="flex flex-col p-5 lg:col-span-6 sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              {isStolen ? (
                <span className="inline-flex items-center gap-1.5 rounded-full border border-red-300 bg-red-50 px-3 py-1 text-xs font-semibold text-red-800">
                  <ShieldAlert className="h-3.5 w-3.5" />
                  Reported Stolen · Blocked
                </span>
              ) : proof ? (
                <button
                  type="button"
                  onClick={handleRunOfflineVerify}
                  className="inline-flex items-center gap-1.5 rounded-full border border-slate-300 bg-slate-50 px-3 py-1 text-xs font-semibold text-slate-800 transition hover:border-emerald-400 hover:bg-emerald-50 hover:text-emerald-800"
                >
                  <SearchCheck className="h-3.5 w-3.5 text-emerald-600" />
                  <span>
                    {offlineResult?.signatureValid
                      ? "Verified Live by You Just Now"
                      : "Never trust a sticker · Tap to verify photo"}
                  </span>
                </button>
              ) : (
                <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-300 bg-amber-50 px-3 py-1 text-xs font-semibold text-amber-800">
                  <ShieldOff className="h-3.5 w-3.5" />
                  Unchecked Gallery Photo
                </span>
              )}

              {listing.proofUrl && (
                <a
                  href={listing.proofUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 hover:text-emerald-800"
                >
                  <span>Check on Sahfee</span>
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

            {/* Plain-English tabs */}
            <div className="mt-5 flex flex-wrap gap-1.5 border-b border-slate-200 pb-3">
              <button
                type="button"
                onClick={() => setActiveTab("overview")}
                className={`rounded-xl px-3 py-1.5 text-xs font-semibold transition ${
                  activeTab === "overview"
                    ? "bg-slate-900 text-white"
                    : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                }`}
              >
                Item Details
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
                    <span>Hand Over to Buyer</span>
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
                    <span>Report Stolen</span>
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

                  {/* Seller Card */}
                  <div className="rounded-2xl border border-slate-200 p-4">
                    <div className="flex items-center justify-between">
                      <div>
                        <div className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                          Current Verified Owner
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
                          Ownership History
                        </div>
                        <ul className="mt-1.5 space-y-1 text-xs text-slate-700">
                          {proof.transferHistory.map((h, i) => (
                            <li
                              key={`${h.transferredAt}-${i}`}
                              className="flex items-center justify-between rounded-lg bg-amber-50/70 px-2.5 py-1.5"
                            >
                              <span>
                                Passed from <strong>{h.fromLabel}</strong> to{" "}
                                <strong>{h.toLabel}</strong>
                              </span>
                              <span className="text-[10px] text-slate-500">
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
                        Buying is locked because the owner reported this item stolen.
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
                            <span>Try Courier Delivery or QR Handover</span>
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
                            <span>Test Fake Repost</span>
                          </button>
                        )}
                      </>
                    )}
                  </div>
                </>
              )}

              {activeTab === "transfer" && proof && (
                <div className="space-y-4">
                  {/* Handover method selector */}
                  {!transferClaim && (
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                      {[
                        {
                          id: "courier_pin" as const,
                          icon: Truck,
                          title: "Courier + 6-Digit PIN",
                          desc: "Works with any rider or courier (no app needed)",
                        },
                        {
                          id: "marketplace_auto" as const,
                          icon: PackageCheck,
                          title: "Shipped (Auto)",
                          desc: "Marketplace auto-transfers when carrier delivers",
                        },
                        {
                          id: "in_person_qr" as const,
                          icon: QrCode,
                          title: "In-Person QR",
                          desc: "Buyer scans QR at local meetup",
                        },
                      ].map((opt) => {
                        const Icon = opt.icon;
                        const active = handoverMode === opt.id;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => {
                              setHandoverMode(opt.id);
                              setTransferError(null);
                              setTransferSuccess(null);
                            }}
                            className={`rounded-xl border p-3 text-left transition ${
                              active
                                ? "border-emerald-500 bg-emerald-50/70 ring-1 ring-emerald-500/30"
                                : "border-slate-200 bg-white hover:bg-slate-50"
                            }`}
                          >
                            <Icon
                              className={`h-4 w-4 ${
                                active ? "text-emerald-600" : "text-slate-500"
                              }`}
                            />
                            <div className="mt-1.5 text-xs font-bold text-slate-900">
                              {opt.title}
                            </div>
                            <div className="mt-0.5 text-[11px] leading-snug text-slate-600">
                              {opt.desc}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  )}

                  <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-3.5 text-xs text-emerald-950">
                    <div className="flex items-center gap-1.5 font-bold">
                      <ShieldCheck className="h-4 w-4 text-emerald-600" />
                      {handoverMode === "courier_pin"
                        ? "Third-Party Courier Delivery (Like Uber / Amazon PIN)"
                        : handoverMode === "marketplace_auto"
                          ? "Shipped Order Auto-Handover (Escrow / Carrier Webhook)"
                          : "In-Person Meetup QR Handover"}
                    </div>
                    <p className="mt-1 leading-relaxed text-emerald-900/85">
                      {handoverMode === "courier_pin"
                        ? "When the seller hands the package to a courier, Sahfee locks the item In Transit so it can't be double-sold, and sends a secret 6-digit PIN privately to the buyer. When the courier arrives, the buyer inspects the item and shares the PIN to finish handover."
                        : handoverMode === "marketplace_auto"
                          ? "When an order ships via DHL/FedEx/UPS, Kova locks the item In Transit. The moment the carrier reports Delivered and escrow releases, Kova completes the Sahfee transfer automatically—zero extra steps."
                          : "At an in-person meetup, the seller shows a one-time QR code. The buyer scans it and ownership moves immediately."}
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
                    <div className="space-y-3">
                      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                        <div>
                          <label className="block text-[11px] font-bold text-slate-600">
                            Buyer Username
                          </label>
                          <input
                            type="text"
                            value={buyerHandle}
                            onChange={(e) => setBuyerHandle(e.target.value)}
                            placeholder="@jordan_buys"
                            className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-900 focus:border-emerald-500 focus:outline-none"
                          />
                        </div>
                        {handoverMode === "courier_pin" && (
                          <div>
                            <label className="block text-[11px] font-bold text-slate-600">
                              Courier / Rider
                            </label>
                            <input
                              type="text"
                              value={carrierName}
                              onChange={(e) => setCarrierName(e.target.value)}
                              placeholder="e.g. Uber Package / Fargo / Rider"
                              className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-900 focus:border-emerald-500 focus:outline-none"
                            />
                          </div>
                        )}
                      </div>

                      <button
                        type="button"
                        onClick={handleCreateTransfer}
                        disabled={creatingTransfer || isStolen}
                        className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-3 text-sm font-semibold text-white transition hover:bg-emerald-700 disabled:opacity-50"
                      >
                        {handoverMode === "in_person_qr" ? (
                          <QrCode className="h-4 w-4" />
                        ) : (
                          <Truck className="h-4 w-4" />
                        )}
                        <span>
                          {creatingTransfer
                            ? "Locking Item & Preparing Handover…"
                            : isStolen
                              ? "Blocked — Stolen items cannot be handed over"
                              : handoverMode === "courier_pin"
                                ? "Step 1: Hand to Courier (Lock In Transit & Issue Buyer PIN)"
                                : handoverMode === "marketplace_auto"
                                  ? "Step 1: Ship Order (Lock In Transit via Carrier)"
                                  : "Step 1: Show Seller's One-Time QR Code"}
                        </span>
                      </button>
                    </div>
                  ) : transferClaim.handoverMode === "courier_pin" ? (
                    <div className="space-y-3 rounded-2xl border border-sky-200 bg-sky-50/60 p-4 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1.5 font-bold text-sky-900">
                          <Truck className="h-4 w-4 text-sky-600" />
                          Item Locked In Transit ({transferClaim.claim.carrierName})
                        </span>
                        <span className="font-mono text-[11px] text-sky-700">
                          {transferClaim.claim.trackingRef}
                        </span>
                      </div>

                      {/* Simulated private buyer SMS / app notification */}
                      <div className="rounded-xl border border-emerald-300 bg-white p-3">
                        <div className="flex items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-emerald-800">
                            <KeyRound className="h-3.5 w-3.5" />
                            Sent Privately to Buyer ({buyerHandle}) Only:
                          </span>
                          <span className="rounded-lg bg-slate-950 px-2.5 py-1 font-mono text-sm font-extrabold tracking-widest text-emerald-400">
                            {transferClaim.deliveryPin}
                          </span>
                        </div>
                        <p className="mt-1 text-[11px] text-slate-600">
                          Neither the seller nor the courier knows this PIN. Sahfee stores only a salted hash and locks after 5 wrong guesses.
                        </p>
                      </div>

                      {/* Courier confirmation input */}
                      <div className="space-y-2 pt-1">
                        <label className="block text-[11px] font-bold text-slate-700">
                          Step 2 (At Delivery): Courier enters buyer&apos;s 6-digit PIN
                        </label>
                        <div className="flex flex-col gap-2 sm:flex-row">
                          <input
                            type="text"
                            inputMode="numeric"
                            maxLength={6}
                            value={enteredPin}
                            onChange={(e) => setEnteredPin(e.target.value)}
                            placeholder="Enter 6-digit PIN (try wrong PIN too!)"
                            className="flex-1 rounded-xl border border-slate-300 bg-white px-3 py-2 font-mono text-xs font-semibold tracking-widest text-slate-900 focus:border-emerald-500 focus:outline-none"
                          />
                          <button
                            type="button"
                            onClick={handleRedeemClaim}
                            disabled={redeeming || enteredPin.trim().length < 6}
                            className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
                          >
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            <span>
                              {redeeming ? "Checking PIN…" : "Confirm Delivery"}
                            </span>
                          </button>
                        </div>
                      </div>

                      <div className="flex items-center justify-between border-t border-sky-200/80 pt-2.5 text-[11px]">
                        <span className="text-slate-600">
                          Package refused or returned undelivered?
                        </span>
                        <button
                          type="button"
                          onClick={handleCancelDelivery}
                          disabled={cancelling}
                          className="inline-flex items-center gap-1 font-semibold text-red-700 hover:underline disabled:opacity-50"
                        >
                          <RotateCcw className="h-3 w-3" />
                          <span>{cancelling ? "Unlocking…" : "Cancel & Unlock Item"}</span>
                        </button>
                      </div>
                    </div>
                  ) : transferClaim.handoverMode === "marketplace_auto" ? (
                    <div className="space-y-3 rounded-2xl border border-sky-200 bg-sky-50/60 p-4 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1.5 font-bold text-sky-900">
                          <PackageCheck className="h-4 w-4 text-sky-600" />
                          Shipped · Locked In Transit
                        </span>
                        <span className="font-mono text-[11px] text-sky-700">
                          {transferClaim.claim.carrierName} · {transferClaim.claim.trackingRef}
                        </span>
                      </div>
                      <p className="text-slate-700">
                        Kova is listening to carrier delivery tracking. While in
                        transit, nobody can repost this photo on another listing.
                      </p>
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={handleRedeemClaim}
                          disabled={redeeming}
                          className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
                        >
                          <PackageCheck className="h-4 w-4 text-emerald-400" />
                          <span>
                            {redeeming
                              ? "Processing Carrier Webhook…"
                              : `Step 2: Simulate Carrier "Delivered" Webhook → Auto-Transfer to ${buyerHandle}`}
                          </span>
                        </button>
                        <button
                          type="button"
                          onClick={handleCancelDelivery}
                          disabled={cancelling}
                          className="inline-flex items-center gap-1 rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50"
                        >
                          <RotateCcw className="h-3.5 w-3.5" />
                          <span>Returned</span>
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4">
                      <div className="flex flex-col items-center gap-4 sm:flex-row">
                        <img
                          src={transferClaim.qrDataUrl}
                          alt="One-time handover QR code"
                          className="h-36 w-36 rounded-xl border border-slate-200 bg-white p-2"
                        />
                        <div className="min-w-0 flex-1 space-y-2.5 text-xs">
                          <div className="font-bold text-slate-900">
                            Ready for in-person pickup!
                          </div>
                          <p className="text-slate-600">
                            At pickup, the buyer scans this QR code with their
                            phone. Try pretending to be the buyer below:
                          </p>

                          <div className="flex flex-col gap-2 pt-1 sm:flex-row">
                            <input
                              type="text"
                              value={buyerHandle}
                              onChange={(e) => setBuyerHandle(e.target.value)}
                              placeholder="Buyer name (e.g. @jordan)"
                              aria-label="Buyer username"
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
                                {redeeming
                                  ? "Claiming…"
                                  : "Step 2: Claim as Buyer"}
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
                      Instant Stolen-Item Alert
                    </div>
                    <p className="mt-1 leading-relaxed text-red-900/85">
                      If an item is ever lost or stolen, the real owner can flip one
                      switch. Checkout locks across the marketplace, every live
                      verification check turns red, and anyone trying to repost the
                      photo gets blocked automatically at upload.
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
                        This item is now marked stolen! Try reposting a cropped
                        screenshot of it below to watch Sahfee block the thief.
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          onTestScam(listing);
                        }}
                        className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 py-3 text-xs font-semibold text-white hover:bg-slate-800"
                      >
                        <AlertTriangle className="h-4 w-4" />
                        <span>Try Reposting This Stolen Item</span>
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
                          ? "Turning On Stolen Alert…"
                          : "Try Marking This Item as Stolen"}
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
