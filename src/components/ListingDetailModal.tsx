"use client";

import React, { useEffect, useState } from "react";
import QRCode from "qrcode";
import {
  AlertTriangle,
  ArrowRight,
  ArrowRightLeft,
  CheckCircle2,
  ChevronDown,
  Download,
  KeyRound,
  Lock,
  PackageCheck,
  QrCode,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  ShieldOff,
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
import { sahfeeFetch } from "@/lib/sahfee/browserClient";
import {
  dataUrlToBytes,
  extractProofFromJpeg,
  verifyProofOffline,
} from "@/lib/sahfee/cryptoClient";

interface ListingDetailModalProps {
  listing: MarketplaceListing | null;
  initialFocus?: "verify" | "handover";
  onClose: () => void;
  keySet: SahfeeKeySet | null;
  onProofUpdated: (listingId: string, updatedProof: PublicProofRecord) => void;
  onTrace: (trace: SahfeeApiTrace) => void;
  onVerifiedStepComplete: (listingId: string) => void;
  onHandoverStepComplete: () => void;
  onTestScam: (listing: MarketplaceListing) => void;
}

interface OfflineCheckResult {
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
  initialFocus = "verify",
  onClose,
  keySet,
  onProofUpdated,
  onTrace,
  onVerifiedStepComplete,
  onHandoverStepComplete,
  onTestScam,
}: ListingDetailModalProps) {
  // Progressive disclosure stage inside the item sheet
  const [stage, setStage] = useState<"details" | "handover">(
    initialFocus === "handover" ? "handover" : "details"
  );
  const [showMoreActions, setShowMoreActions] = useState(false);

  // Offline verification state
  const [offlineResult, setOfflineResult] = useState<OfflineCheckResult | null>(
    null
  );
  const [verifyingOffline, setVerifyingOffline] = useState(false);

  // Ownership handover state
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

  // Stolen toggle state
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
  const displaySeller = proof?.ownerLabel || listing.sellerHandle;

  const handleRunOfflineVerify = async () => {
    if (!proof) return;
    setVerifyingOffline(true);
    try {
      let activeKeys = keySet;
      if (!activeKeys) {
        const res = await sahfeeFetch("/api/sahfee/keys");
        const data = await res.json();
        activeKeys = data.keySet as SahfeeKeySet;
        if (data.trace) onTrace(data.trace);
      }

      const pubKey = activeKeys?.keys?.[0];
      if (!pubKey) throw new Error("Could not load Sahfee public key");

      let embeddedProof = null;
      if (listing.selfVerifyingImageDataUrl) {
        const bytes = dataUrlToBytes(listing.selfVerifyingImageDataUrl);
        embeddedProof = extractProofFromJpeg(bytes);
      }

      const proofToCheck = embeddedProof || proof.signedProof;
      const check = await verifyProofOffline(proofToCheck, pubKey);

      setOfflineResult({
        hasEmbeddedJpegReceipt: Boolean(embeddedProof),
        signatureValid: check.valid,
        latencyMs: check.latencyMs,
        keyId: proofToCheck.manifest.keyId,
        pHash: proofToCheck.manifest.pHash,
        sha256: proofToCheck.manifest.sha256,
        error: check.error,
      });

      if (check.valid) {
        onVerifiedStepComplete(listing.id);
      }
    } catch (err) {
      setOfflineResult({
        hasEmbeddedJpegReceipt: false,
        signatureValid: false,
        latencyMs: 0,
        keyId: proof.signedProof.manifest.keyId,
        pHash: proof.pHashHex,
        sha256: proof.sha256,
        error: err instanceof Error ? err.message : "Could not check photo",
      });
    } finally {
      setVerifyingOffline(false);
    }
  };

  const handleDownloadSelfVerifyingJpeg = () => {
    const src = listing.selfVerifyingImageDataUrl || listing.imagePath;
    const a = document.createElement("a");
    a.href = src;
    a.download = `${listing.id}-clean-photo.jpg`;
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

      const res = await sahfeeFetch(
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
                ? "DHL Express"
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
        width: 200,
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
      const res = await sahfeeFetch(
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
      onHandoverStepComplete();
      setTransferSuccess(
        modeUsed === "courier_pin"
          ? `Delivered! Buyer's 6-digit PIN matched. Ownership moved to ${data.proof.ownerLabel} and the PIN is now burned.`
          : modeUsed === "marketplace_auto"
            ? `Carrier marked delivered! Ownership moved automatically to ${data.proof.ownerLabel}.`
            : `Done! Ownership moved to ${data.proof.ownerLabel} and the one-time QR code is used up.`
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
      const res = await sahfeeFetch(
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
        "Delivery cancelled—item unlocked back to Active so the seller can relist."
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
      const res = await sahfeeFetch(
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
      className="fixed inset-0 z-40 flex items-center justify-center bg-slate-950/60 p-3 backdrop-blur-xs sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-label={listing.title}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="relative flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-2xl">
        {/* Clean minimal top bar */}
        <div className="flex items-center justify-between border-b border-slate-100 px-6 py-4">
          <span className="text-xs font-medium text-slate-500">
            {listing.category} · {listing.location}
          </span>
          <button
            type="button"
            onClick={onClose}
            className="rounded-full p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-900"
            aria-label="Close"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Spacious 2-column layout */}
        <div className="grid flex-1 grid-cols-1 overflow-y-auto md:grid-cols-12">
          {/* Left: Pure clean photograph */}
          <div className="bg-slate-50/70 p-6 md:col-span-6">
            <div className="relative overflow-hidden rounded-2xl border border-slate-200/80 bg-white">
              <img
                src={listing.selfVerifyingImageDataUrl || listing.imagePath}
                alt={listing.title}
                className="aspect-[4/3] w-full object-cover"
              />
              {isStolen && (
                <div className="absolute inset-x-0 bottom-0 flex items-center justify-center gap-1.5 bg-red-600 px-3 py-2 text-xs font-bold text-white">
                  <ShieldAlert className="h-4 w-4" aria-hidden="true" />
                  REPORTED STOLEN — BUYING LOCKED
                </div>
              )}
              {isInTransit && (
                <div className="absolute inset-x-0 bottom-0 flex items-center justify-center gap-1.5 bg-sky-600 px-3 py-2 text-xs font-bold text-white">
                  <Truck className="h-4 w-4" aria-hidden="true" />
                  IN TRANSIT — LOCKED FOR DELIVERY
                </div>
              )}
            </div>

            <div className="mt-3 flex items-center justify-between text-xs text-slate-500">
              <span>Clean photo · Zero watermarks or badges</span>
              {proof && (
                <button
                  type="button"
                  onClick={handleDownloadSelfVerifyingJpeg}
                  className="inline-flex items-center gap-1 font-medium text-slate-700 hover:text-slate-950"
                >
                  <Download className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Save photo</span>
                </button>
              )}
            </div>
          </div>

          {/* Right: Calm, sequential action flow */}
          <div className="flex flex-col justify-between p-6 md:col-span-6">
            <div className="space-y-5">
              {/* Item heading */}
              <div>
                <h2 className="text-xl font-bold tracking-tight text-slate-950">
                  {listing.title}
                </h2>
                <div className="mt-2 flex items-baseline gap-2.5">
                  <span
                    className={`text-2xl font-extrabold tracking-tight ${
                      isStolen ? "text-slate-400 line-through" : "text-slate-950"
                    }`}
                  >
                    ${listing.priceUsd.toLocaleString()}
                  </span>
                  <span className="text-xs text-slate-500">
                    {listing.condition} · Sold by{" "}
                    <strong className="text-slate-800">{displaySeller}</strong>
                  </span>
                </div>
              </div>

              {/* STAGE 1: Item details & ONE clear primary action (Verify Photo) */}
              {stage === "details" ? (
                <div className="space-y-4">
                  <p className="text-sm leading-relaxed text-slate-600">
                    {listing.description}
                  </p>

                  {/* Primary progressive action box */}
                  {isStolen ? (
                    <div className="rounded-2xl border border-red-200 bg-red-50 p-4 text-xs text-red-900">
                      <div className="flex items-center gap-2 font-bold text-red-700">
                        <Lock className="h-4 w-4 shrink-0" />
                        Blocked by Sahfee
                      </div>
                      <p className="mt-1 leading-relaxed">
                        The owner reported this item stolen. Checkout is locked and
                        any attempt to repost this photo is stopped automatically.
                      </p>
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          onTestScam(listing);
                        }}
                        className="mt-3 inline-flex items-center gap-1.5 rounded-xl bg-red-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-red-700"
                      >
                        <span>Test Reposting This Stolen Photo</span>
                        <ArrowRight className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ) : !proof ? (
                    <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-900">
                      <div className="flex items-center gap-2 font-bold text-amber-800">
                        <ShieldOff className="h-4 w-4 shrink-0" />
                        Unchecked Gallery Photo
                      </div>
                      <p className="mt-1 leading-relaxed">
                        This seller hasn&apos;t verified this item with the Sahfee
                        Android app yet. Always ask for a Sahfee verification link
                        before paying.
                      </p>
                    </div>
                  ) : !offlineResult ? (
                    /* Before verifying: ONE crystal-clear CTA */
                    <div className="rounded-2xl border border-slate-200 bg-slate-50/80 p-4">
                      <p className="text-xs leading-relaxed text-slate-600">
                        Sahfee never puts fakeable badges on photos. Tap below to
                        verify the invisible live proof tucked inside this image.
                      </p>
                      <button
                        type="button"
                        onClick={handleRunOfflineVerify}
                        disabled={verifyingOffline}
                        className="mt-3 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-3 text-sm font-semibold text-white transition hover:bg-emerald-700 disabled:opacity-60"
                      >
                        <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                        <span>
                          {verifyingOffline
                            ? "Checking Photo Proof…"
                            : "Verify This Photo"}
                        </span>
                      </button>
                    </div>
                  ) : (
                    /* After verifying: reveal confirmation + NEXT sequential action */
                    <div className="space-y-3">
                      <div className="rounded-2xl border border-emerald-200 bg-emerald-50/80 p-4 text-xs text-emerald-950">
                        <div className="flex items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-1.5 font-bold text-emerald-800">
                            <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                            Real Live Photo Confirmed
                          </span>
                          <span className="font-mono text-[11px] text-emerald-700">
                            {Math.max(1, Math.round(offlineResult.latencyMs))} ms
                          </span>
                        </div>
                        <p className="mt-1.5 leading-relaxed text-emerald-900/90">
                          Verified directly from the invisible receipt inside this
                          photo. Confirmed owner: <strong>{displaySeller}</strong>.
                        </p>
                        <details className="mt-2">
                          <summary className="cursor-pointer text-[11px] font-semibold text-emerald-800 hover:underline">
                            Technical proof details
                          </summary>
                          <div className="mt-2 rounded-lg bg-white/80 p-2 font-mono text-[10px] text-slate-700">
                            Proof: {proof.proofId} · pHash: {offlineResult.pHash} · Key:{" "}
                            {offlineResult.keyId}
                          </div>
                        </details>
                      </div>

                      {/* Revealed next step buttons */}
                      <div className="flex flex-col gap-2 sm:flex-row">
                        <button
                          type="button"
                          onClick={() => {
                            onClose();
                            onTestScam(listing);
                          }}
                          className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-slate-950 px-4 py-2.5 text-xs font-semibold text-white transition hover:bg-slate-800"
                        >
                          <span>Next: Try Stealing This Photo</span>
                          <ArrowRight className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setStage("handover")}
                          className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-xs font-semibold text-slate-800 transition hover:bg-slate-50"
                        >
                          <Truck className="h-3.5 w-3.5 text-emerald-600" />
                          <span>Buy &amp; Hand Over</span>
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Custody history if already transferred */}
                  {proof && proof.transferHistory.length > 0 && (
                    <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs">
                      <div className="font-semibold text-slate-700">
                        Ownership History
                      </div>
                      <ul className="mt-1.5 space-y-1 text-slate-600">
                        {proof.transferHistory.map((h, i) => (
                          <li key={`${h.transferredAt}-${i}`}>
                            {h.fromLabel} → <strong>{h.toLabel}</strong>
                            {h.carrierName ? ` (${h.carrierName})` : ""}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              ) : (
                /* STAGE 2: Clean Handover Flow (Courier PIN / Auto Delivery / In-Person QR) */
                <div className="space-y-4">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-bold text-slate-900">
                      How is this item being delivered?
                    </h3>
                    <button
                      type="button"
                      onClick={() => setStage("details")}
                      className="text-xs font-medium text-slate-500 hover:text-slate-900"
                    >
                      ← Back to item
                    </button>
                  </div>

                  {!transferClaim && (
                    <div className="grid grid-cols-3 gap-2">
                      {[
                        {
                          id: "courier_pin" as const,
                          icon: Truck,
                          title: "Courier PIN",
                        },
                        {
                          id: "marketplace_auto" as const,
                          icon: PackageCheck,
                          title: "Auto Delivery",
                        },
                        {
                          id: "in_person_qr" as const,
                          icon: QrCode,
                          title: "In-Person QR",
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
                            }}
                            className={`flex flex-col items-center gap-1 rounded-xl border p-2.5 text-center text-xs font-semibold transition ${
                              active
                                ? "border-emerald-500 bg-emerald-50 text-emerald-900"
                                : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                            }`}
                          >
                            <Icon
                              className={`h-4 w-4 ${
                                active ? "text-emerald-600" : "text-slate-400"
                              }`}
                            />
                            <span>{opt.title}</span>
                          </button>
                        );
                      })}
                    </div>
                  )}

                  {transferSuccess && (
                    <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs font-medium text-emerald-900">
                      {transferSuccess}
                    </div>
                  )}

                  {transferError && (
                    <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-xs font-medium text-red-800">
                      {transferError}
                    </div>
                  )}

                  {!transferClaim ? (
                    <div className="space-y-3 rounded-2xl border border-slate-200 bg-slate-50/70 p-4 text-xs">
                      <p className="leading-relaxed text-slate-600">
                        {handoverMode === "courier_pin"
                          ? "Locks the item In Transit so it can't be double-sold, and sends a secret 6-digit PIN privately to the buyer. At delivery, the buyer inspects the item and gives the PIN to the courier."
                          : handoverMode === "marketplace_auto"
                            ? "Locks the item In Transit when shipped. Ownership transfers automatically the moment the carrier confirms delivery."
                            : "Shows a one-time QR code for the buyer to scan in person at pickup."}
                      </p>

                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                        <input
                          type="text"
                          value={buyerHandle}
                          onChange={(e) => setBuyerHandle(e.target.value)}
                          placeholder="Buyer username"
                          aria-label="Buyer username"
                          className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-900 focus:border-emerald-500 focus:outline-none"
                        />
                        {handoverMode === "courier_pin" && (
                          <input
                            type="text"
                            value={carrierName}
                            onChange={(e) => setCarrierName(e.target.value)}
                            placeholder="Courier name"
                            aria-label="Courier name"
                            className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-900 focus:border-emerald-500 focus:outline-none"
                          />
                        )}
                      </div>

                      <button
                        type="button"
                        onClick={handleCreateTransfer}
                        disabled={creatingTransfer || isStolen}
                        className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-xs font-semibold text-white transition hover:bg-emerald-700 disabled:opacity-50"
                      >
                        <span>
                          {creatingTransfer
                            ? "Preparing Handover…"
                            : handoverMode === "courier_pin"
                              ? "Lock In Transit & Issue Buyer PIN"
                              : handoverMode === "marketplace_auto"
                                ? "Ship Order & Lock In Transit"
                                : "Show One-Time Pickup QR"}
                        </span>
                      </button>
                    </div>
                  ) : transferClaim.handoverMode === "courier_pin" ? (
                    <div className="space-y-3 rounded-2xl border border-sky-200 bg-sky-50/60 p-4 text-xs">
                      <div className="flex items-center justify-between rounded-xl border border-emerald-200 bg-white p-3">
                        <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-800">
                          <KeyRound className="h-3.5 w-3.5" />
                          Buyer&apos;s private PIN:
                        </span>
                        <span className="rounded-lg bg-slate-950 px-2.5 py-1 font-mono text-sm font-bold tracking-widest text-emerald-400">
                          {transferClaim.deliveryPin}
                        </span>
                      </div>

                      <div className="flex gap-2">
                        <input
                          type="text"
                          inputMode="numeric"
                          maxLength={6}
                          value={enteredPin}
                          onChange={(e) => setEnteredPin(e.target.value)}
                          placeholder="Courier enters 6-digit PIN"
                          className="flex-1 rounded-xl border border-slate-300 bg-white px-3 py-2 font-mono text-xs font-semibold tracking-widest text-slate-900 focus:border-emerald-500 focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick={handleRedeemClaim}
                          disabled={redeeming || enteredPin.trim().length < 6}
                          className="rounded-xl bg-slate-950 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
                        >
                          {redeeming ? "Checking…" : "Confirm"}
                        </button>
                      </div>

                      <button
                        type="button"
                        onClick={handleCancelDelivery}
                        disabled={cancelling}
                        className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500 hover:text-red-700"
                      >
                        <RotateCcw className="h-3 w-3" />
                        <span>
                          {cancelling ? "Unlocking…" : "Package returned? Cancel & unlock"}
                        </span>
                      </button>
                    </div>
                  ) : transferClaim.handoverMode === "marketplace_auto" ? (
                    <div className="space-y-3 rounded-2xl border border-sky-200 bg-sky-50/60 p-4 text-xs">
                      <p className="text-slate-700">
                        Locked <strong>In Transit</strong> ({transferClaim.claim.carrierName}{" "}
                        · {transferClaim.claim.trackingRef}). Nobody can double-sell this
                        photo while shipping.
                      </p>
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={handleRedeemClaim}
                          disabled={redeeming}
                          className="flex-1 rounded-xl bg-slate-950 px-4 py-2.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
                        >
                          {redeeming
                            ? "Delivering…"
                            : `Simulate Carrier "Delivered" → Transfer to ${buyerHandle}`}
                        </button>
                        <button
                          type="button"
                          onClick={handleCancelDelivery}
                          disabled={cancelling}
                          className="rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                        >
                          Returned
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="flex flex-col items-center gap-3 rounded-2xl border border-slate-200 bg-slate-50 p-4 sm:flex-row">
                      <img
                        src={transferClaim.qrDataUrl}
                        alt="Pickup QR code"
                        className="h-28 w-28 rounded-xl border border-slate-200 bg-white p-1.5"
                      />
                      <div className="flex-1 space-y-2 text-xs">
                        <p className="text-slate-600">
                          Buyer scans this one-time QR code at meetup:
                        </p>
                        <button
                          type="button"
                          onClick={handleRedeemClaim}
                          disabled={redeeming}
                          className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-slate-950 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
                        >
                          <ArrowRightLeft className="h-3.5 w-3.5" />
                          <span>
                            {redeeming ? "Claiming…" : `Claim as ${buyerHandle}`}
                          </span>
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Quiet progressive disclosure footer for secondary demo actions */}
            {proof && !isStolen && (
              <div className="mt-6 border-t border-slate-100 pt-3">
                <button
                  type="button"
                  onClick={() => setShowMoreActions((v) => !v)}
                  className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 transition hover:text-slate-800"
                >
                  <span>More demo actions</span>
                  <ChevronDown
                    className={`h-3.5 w-3.5 transition ${
                      showMoreActions ? "rotate-180" : ""
                    }`}
                  />
                </button>

                {showMoreActions && (
                  <div className="mt-3 space-y-2">
                    {safetyError && (
                      <p className="text-xs text-red-700">{safetyError}</p>
                    )}
                    <div className="flex flex-wrap gap-2">
                      {stage === "details" && (
                        <button
                          type="button"
                          onClick={() => setStage("handover")}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
                        >
                          <Truck className="h-3.5 w-3.5" />
                          <span>Try Courier / QR Handover</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          onTestScam(listing);
                        }}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-700 hover:border-red-200 hover:bg-red-50 hover:text-red-700"
                      >
                        <AlertTriangle className="h-3.5 w-3.5" />
                        <span>Simulate Scammer Repost</span>
                      </button>
                      <button
                        type="button"
                        onClick={handleReportStolen}
                        disabled={reportingStolen}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 bg-red-50 px-3 py-1.5 text-xs font-medium text-red-700 hover:bg-red-100 disabled:opacity-50"
                      >
                        <ShieldAlert className="h-3.5 w-3.5" />
                        <span>
                          {reportingStolen ? "Flagging…" : "Report Item Stolen"}
                        </span>
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
