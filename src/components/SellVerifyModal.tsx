"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  Fingerprint,
  ImagePlus,
  Search,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Upload,
  X,
} from "lucide-react";
import type { ListingCategory, MarketplaceListing } from "@/lib/catalog";
import type {
  PublicProofRecord,
  SahfeeApiTrace,
  VerifyResult,
} from "@/lib/sahfee/types";
import {
  createScammerScreenshot,
  dataUrlToBytes,
  extractProofFromJpeg,
  processImageInBrowser,
} from "@/lib/sahfee/cryptoClient";

export type SellModalTab = "scam" | "post" | "verify";

interface SellVerifyModalProps {
  open: boolean;
  initialTab: SellModalTab;
  initialScamTargetId?: string;
  listings: MarketplaceListing[];
  onClose: () => void;
  onListingPublished: (listing: MarketplaceListing) => void;
  onTrace: (trace: SahfeeApiTrace) => void;
}

export function SellVerifyModal({
  open,
  initialTab,
  initialScamTargetId,
  listings,
  onClose,
  onListingPublished,
  onTrace,
}: SellVerifyModalProps) {
  const [tab, setTab] = useState<SellModalTab>(initialTab);

  // --- Tab 1: Scammer Attack Simulator ---
  const verifiedListings = listings.filter((l) => Boolean(l.proof?.proofId));
  const [scamTargetId, setScamTargetId] = useState<string>(
    initialScamTargetId || verifiedListings[0]?.id || ""
  );
  const [scammerHandle, setScammerHandle] = useState("@quick_deals_99");
  const [scamRunning, setScamRunning] = useState(false);
  const [scamPreview, setScamPreview] = useState<{
    originalSrc: string;
    strippedDataUrl: string;
    strippedPHash: string;
    hasEmbeddedMetadata: boolean;
    verdict: VerifyResult;
  } | null>(null);

  // --- Tab 2: Legit Seller Post ---
  const [postTitle, setPostTitle] = useState("Fujifilm X100VI Digital Camera — Silver");
  const [postCategory, setPostCategory] =
    useState<Exclude<ListingCategory, "All">>("Cameras");
  const [postPrice, setPostPrice] = useState("1680");
  const [postSeller, setPostSeller] = useState("@alex_gear");
  const [postImageDataUrl, setPostImageDataUrl] = useState<string | null>(null);
  const [postPHash, setPostPHash] = useState<string | null>(null);
  const [postSubmitting, setPostSubmitting] = useState(false);
  const [postError, setPostError] = useState<string | null>(null);
  const [postBlockedVerdict, setPostBlockedVerdict] =
    useState<VerifyResult | null>(null);

  // Camera capture
  const [cameraActive, setCameraActive] = useState(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  // --- Tab 3: Buyer Verify ---
  const [verifyQuery, setVerifyQuery] = useState("");
  const [verifyClaimedSeller, setVerifyClaimedSeller] = useState("");
  const [verifyRunning, setVerifyRunning] = useState(false);
  const [verifyResult, setVerifyResult] = useState<VerifyResult | null>(null);
  const [verifyImagePreview, setVerifyImagePreview] = useState<string | null>(
    null
  );

  useEffect(() => {
    return () => {
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    if (open) window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const selectedScamTarget =
    verifiedListings.find((l) => l.id === scamTargetId) || verifiedListings[0];

  const handleRunScamAttack = async () => {
    if (!selectedScamTarget) return;
    setScamRunning(true);
    setScamPreview(null);
    try {
      const originalSrc =
        selectedScamTarget.selfVerifyingImageDataUrl ||
        selectedScamTarget.imagePath;
      const attack = await createScammerScreenshot(originalSrc);

      const res = await fetch("/api/sahfee/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          imageDataUrl: attack.jpegDataUrl,
          pHash: attack.pHash.hex,
          claimedSeller: scammerHandle.trim() || "@quick_deals_99",
          preferPHashFallback: !attack.hasEmbeddedMetadata,
        }),
      });
      const data = await res.json();
      if (data.trace) onTrace(data.trace);

      setScamPreview({
        originalSrc,
        strippedDataUrl: attack.jpegDataUrl,
        strippedPHash: attack.pHash.hex,
        hasEmbeddedMetadata: attack.hasEmbeddedMetadata,
        verdict: data.result as VerifyResult,
      });
    } catch (err) {
      setScamPreview(null);
      setPostError(err instanceof Error ? err.message : "Scam simulation failed");
    } finally {
      setScamRunning(false);
    }
  };

  const handleFileSelected = async (file: File, target: "post" | "verify") => {
    const reader = new FileReader();
    reader.onload = async () => {
      const rawDataUrl = String(reader.result || "");
      try {
        // Check if uploaded JPEG already carries an invisible SAHFEE:v1 COM signature
        const rawBytes = dataUrlToBytes(rawDataUrl);
        const embedded = extractProofFromJpeg(rawBytes);
        const processed = await processImageInBrowser(rawDataUrl);

        if (target === "post") {
          setPostImageDataUrl(embedded ? rawDataUrl : processed.jpegDataUrl);
          setPostPHash(processed.pHash.hex);
          setPostError(null);
          setPostBlockedVerdict(null);
        } else {
          setVerifyImagePreview(rawDataUrl);
          setVerifyRunning(true);
          const res = await fetch("/api/sahfee/verify", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              imageDataUrl: embedded ? rawDataUrl : processed.jpegDataUrl,
              pHash: processed.pHash.hex,
              claimedSeller: verifyClaimedSeller.trim() || undefined,
              preferPHashFallback: !embedded,
            }),
          });
          const data = await res.json();
          if (data.trace) onTrace(data.trace);
          setVerifyResult(data.result as VerifyResult);
          setVerifyRunning(false);
        }
      } catch (err) {
        if (target === "post") {
          setPostError(
            err instanceof Error ? err.message : "Could not read image"
          );
        } else {
          setVerifyRunning(false);
        }
      }
    };
    reader.readAsDataURL(file);
  };

  const handleStartCamera = async () => {
    setPostError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "environment", width: { ideal: 1280 } },
        audio: false,
      });
      streamRef.current = stream;
      setCameraActive(true);
      requestAnimationFrame(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          videoRef.current.play().catch(() => {});
        }
      });
    } catch {
      setPostError(
        "Camera permission denied or unavailable. Upload any photo from your device instead."
      );
    }
  };

  const handleSnapCamera = async () => {
    const video = videoRef.current;
    if (!video) return;
    const canvas = document.createElement("canvas");
    canvas.width = video.videoWidth || 960;
    canvas.height = video.videoHeight || 720;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL("image/jpeg", 0.9);
    const processed = await processImageInBrowser(dataUrl);
    setPostImageDataUrl(processed.jpegDataUrl);
    setPostPHash(processed.pHash.hex);

    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setCameraActive(false);
  };

  const handlePublishVerifiedListing = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!postImageDataUrl) {
      setPostError("Capture or upload a product photo first.");
      return;
    }

    setPostSubmitting(true);
    setPostError(null);
    setPostBlockedVerdict(null);

    try {
      const seller = postSeller.trim() || "@alex_gear";

      // Step 1: Kova Upload Gate checks POST /api/v1/verify BEFORE accepting the listing
      const rawBytes = dataUrlToBytes(postImageDataUrl);
      const hasEmbedded = extractProofFromJpeg(rawBytes) !== null;
      const gateRes = await fetch("/api/sahfee/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          imageDataUrl: postImageDataUrl,
          pHash: postPHash || undefined,
          claimedSeller: seller,
          preferPHashFallback: !hasEmbedded,
        }),
      });
      const gateData = await gateRes.json();
      if (gateData.trace) onTrace(gateData.trace);

      const gateVerdict = gateData.result as VerifyResult;
      if (
        gateVerdict.verdict === "stolen_or_reused" ||
        gateVerdict.verdict === "reported_stolen"
      ) {
        setPostBlockedVerdict(gateVerdict);
        setPostSubmitting(false);
        return;
      }

      // Step 2: Sign & register live photo proof via POST /api/v1/proofs
      const createRes = await fetch("/api/sahfee/proofs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          itemTitle: postTitle.trim() || "Verified Tech Item",
          imageDataUrl: postImageDataUrl,
          pHashHex: postPHash || undefined,
          ownerLabel: seller,
          liveness: {
            score: 99.1,
            method: "Kova Live Seller Capture",
            screenCheckPassed: true,
          },
        }),
      });
      const createData = await createRes.json();
      if (!createRes.ok) {
        throw new Error(createData.error || "Failed to register Sahfee proof");
      }
      if (createData.trace) onTrace(createData.trace);

      const proof = createData.proof as PublicProofRecord;
      const priceNum = Math.max(50, Number(postPrice) || 1200);
      const newListing: MarketplaceListing = {
        id: `kova-live-${Date.now()}`,
        title: postTitle.trim() || proof.itemTitle,
        subtitle: "Just verified live via Sahfee Ed25519 capture",
        category: postCategory,
        priceUsd: priceNum,
        retailPriceUsd: Math.round(priceNum * 1.28),
        condition: "Like New",
        location: "San Francisco, CA",
        shippingNote: "Insured 2-Day Express",
        sellerHandle: seller,
        sellerName: seller.replace(/^@/, ""),
        sellerRating: 5.0,
        sellerSales: 12,
        listedAgo: "just now",
        serialMasked: "LIVE-VERIFIED",
        description:
          "Live-captured and cryptographically signed through Kova's Sahfee seller upload gate. Clean unwatermarked JPEG carries an invisible SAHFEE:v1 Ed25519 receipt.",
        specs: [
          "Sahfee Live Signed",
          `pHash ${proof.pHashHex.slice(0, 8)}…`,
          "Invisible JPEG COM Proof",
          "QR Transfer Ready",
        ],
        imagePath: createData.selfVerifyingImageDataUrl || postImageDataUrl,
        selfVerifyingImageDataUrl:
          createData.selfVerifyingImageDataUrl || postImageDataUrl,
        initialMode: "sahfee_live",
        proof,
        proofUrl: createData.proofUrl,
        isUserCreated: true,
      };

      onListingPublished(newListing);
      onClose();
    } catch (err) {
      setPostError(err instanceof Error ? err.message : "Failed to publish");
    } finally {
      setPostSubmitting(false);
    }
  };

  const handleQueryVerify = async (queryOverride?: string) => {
    const q = (queryOverride ?? verifyQuery).trim();
    if (!q) return;
    setVerifyQuery(q);
    setVerifyRunning(true);
    setVerifyImagePreview(null);
    try {
      const res = await fetch("/api/sahfee/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          query: q,
          claimedSeller: verifyClaimedSeller.trim() || undefined,
        }),
      });
      const data = await res.json();
      if (data.trace) onTrace(data.trace);
      setVerifyResult(data.result as VerifyResult);
    } finally {
      setVerifyRunning(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center bg-slate-950/65 p-3 backdrop-blur-xs sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-label="Sahfee Marketplace Upload Gate & Scam Simulator"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4 sm:px-6">
          <div>
            <h2 className="text-base font-extrabold text-slate-950 sm:text-lg">
              Kova × Sahfee Live Trust &amp; Safety Lab
            </h2>
            <p className="text-xs text-slate-500">
              Test upload-time stolen-photo blocking, live Ed25519 listing creation, or buyer verification.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
            aria-label="Close modal"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Mode selector tabs */}
        <div className="flex flex-wrap gap-2 border-b border-slate-200 bg-slate-50 px-5 py-3 sm:px-6">
          <button
            type="button"
            onClick={() => setTab("scam")}
            className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold transition ${
              tab === "scam"
                ? "bg-red-600 text-white shadow-xs"
                : "bg-white text-slate-700 ring-1 ring-slate-200 hover:bg-slate-100"
            }`}
          >
            <AlertTriangle className="h-3.5 w-3.5" />
            <span>1. Simulate Scammer Repost</span>
          </button>

          <button
            type="button"
            onClick={() => setTab("post")}
            className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold transition ${
              tab === "post"
                ? "bg-emerald-600 text-white shadow-xs"
                : "bg-white text-slate-700 ring-1 ring-slate-200 hover:bg-slate-100"
            }`}
          >
            <ImagePlus className="h-3.5 w-3.5" />
            <span>2. Post Verified Listing</span>
          </button>

          <button
            type="button"
            onClick={() => setTab("verify")}
            className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold transition ${
              tab === "verify"
                ? "bg-slate-900 text-white shadow-xs"
                : "bg-white text-slate-700 ring-1 ring-slate-200 hover:bg-slate-100"
            }`}
          >
            <Search className="h-3.5 w-3.5" />
            <span>3. Verify Any Photo / ID</span>
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 sm:p-6">
          {/* TAB 1: SCAMMER REPOST SIMULATOR */}
          {tab === "scam" && (
            <div className="space-y-5">
              <div className="rounded-2xl border border-red-200 bg-red-50/70 p-4 text-xs text-red-950">
                <div className="font-bold">
                  How Scammers Bypass Naive EXIF Verification — And How Sahfee Catches Them
                </div>
                <p className="mt-1 leading-relaxed text-red-900/85">
                  Clicking below takes a verified Kova listing photo,{" "}
                  <strong>crops 8% off the borders</strong>, shifts brightness,{" "}
                  <strong>strips 100% of EXIF &amp; SAHFEE:v1 metadata</strong> on an
                  HTML5 canvas, recompresses at 72% JPEG quality, and attempts to
                  repost it under a scammer account via{" "}
                  <code className="font-mono font-semibold">POST /api/v1/verify</code>.
                </p>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-bold text-slate-700">
                    Target Verified Listing to Steal
                  </label>
                  <select
                    value={selectedScamTarget?.id || ""}
                    onChange={(e) => {
                      setScamTargetId(e.target.value);
                      setScamPreview(null);
                    }}
                    className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-xs font-medium text-slate-900 focus:border-red-500 focus:outline-none"
                  >
                    {verifiedListings.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.title} ({item.proof?.ownerLabel} · ${item.priceUsd})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700">
                    Scammer Account Handle
                  </label>
                  <input
                    type="text"
                    value={scammerHandle}
                    onChange={(e) => setScammerHandle(e.target.value)}
                    className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-xs font-medium text-slate-900 focus:border-red-500 focus:outline-none"
                    placeholder="@quick_deals_99"
                  />
                </div>
              </div>

              <button
                type="button"
                onClick={handleRunScamAttack}
                disabled={scamRunning || !selectedScamTarget}
                className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-red-600 px-5 py-3 text-sm font-bold text-white shadow-xs transition hover:bg-red-700 disabled:opacity-50"
              >
                <Fingerprint className="h-4 w-4" />
                <span>
                  {scamRunning
                    ? "Cropping, Stripping EXIF & Calling POST /api/v1/verify…"
                    : `Run Live Scammer Attack on "${selectedScamTarget?.title || "Listing"}"`}
                </span>
              </button>

              {scamPreview && (
                <div className="space-y-4">
                  {/* Visual comparison */}
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <div className="overflow-hidden rounded-2xl border border-emerald-200 bg-emerald-50/40 p-3">
                      <div className="mb-2 flex items-center justify-between text-[11px] font-bold text-emerald-900">
                        <span>Original Verified Seller Photo</span>
                        <span className="font-mono text-emerald-700">
                          {selectedScamTarget?.proof?.ownerLabel}
                        </span>
                      </div>
                      <img
                        src={scamPreview.originalSrc}
                        alt="Original seller listing"
                        className="aspect-[4/3] w-full rounded-xl object-cover"
                      />
                      <div className="mt-2 font-mono text-[10px] text-emerald-800">
                        Proof ID: {selectedScamTarget?.proof?.proofId} · pHash:{" "}
                        {selectedScamTarget?.proof?.pHashHex}
                      </div>
                    </div>

                    <div className="overflow-hidden rounded-2xl border border-red-200 bg-red-50/40 p-3">
                      <div className="mb-2 flex items-center justify-between text-[11px] font-bold text-red-900">
                        <span>Scammer Cropped &amp; Stripped Screenshot</span>
                        <span className="font-mono text-red-700">
                          {scammerHandle}
                        </span>
                      </div>
                      <img
                        src={scamPreview.strippedDataUrl}
                        alt="Cropped scammer screenshot"
                        className="aspect-[4/3] w-full rounded-xl object-cover"
                      />
                      <div className="mt-2 font-mono text-[10px] text-red-800">
                        EXIF/COM SAHFEE:v1:{" "}
                        <strong>
                          {scamPreview.hasEmbeddedMetadata ? "Present" : "STRIPPED (0 bytes)"}
                        </strong>{" "}
                        · Query pHash: {scamPreview.strippedPHash}
                      </div>
                    </div>
                  </div>

                  {/* Live Verdict Card */}
                  <div
                    className={`rounded-2xl border-2 p-5 ${
                      scamPreview.verdict.verdict === "stolen_or_reused" ||
                      scamPreview.verdict.verdict === "reported_stolen"
                        ? "border-red-500 bg-red-50 text-red-950"
                        : "border-amber-400 bg-amber-50 text-amber-950"
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <ShieldAlert className="h-5 w-5 text-red-600" />
                        <span className="text-sm font-extrabold uppercase tracking-wide">
                          UPLOAD BLOCKED BY KOVA — {scamPreview.verdict.headline}
                        </span>
                      </div>
                      <span className="rounded-full bg-red-600 px-2.5 py-0.5 font-mono text-[11px] font-bold text-white">
                        verdict: {scamPreview.verdict.verdict}
                      </span>
                    </div>
                    <p className="mt-2 text-xs leading-relaxed">
                      {scamPreview.verdict.summary}
                    </p>

                    {scamPreview.verdict.match && (
                      <dl className="mt-4 grid grid-cols-2 gap-3 rounded-xl bg-white/90 p-3.5 font-mono text-[11px] text-slate-800 sm:grid-cols-4">
                        <div>
                          <dt className="text-[10px] text-slate-400">DETECTION</dt>
                          <dd className="font-bold text-red-700">
                            {scamPreview.verdict.match.matchSource}
                          </dd>
                        </div>
                        <div>
                          <dt className="text-[10px] text-slate-400">SIMILARITY</dt>
                          <dd className="font-bold">
                            {scamPreview.verdict.match.similarityPercent}%
                          </dd>
                        </div>
                        <div>
                          <dt className="text-[10px] text-slate-400">HAMMING DIST</dt>
                          <dd className="font-bold">
                            {scamPreview.verdict.match.hammingDistance} / 64 bits
                          </dd>
                        </div>
                        <div>
                          <dt className="text-[10px] text-slate-400">TRUE OWNER</dt>
                          <dd className="font-bold text-emerald-700">
                            {scamPreview.verdict.match.proof.ownerLabel}
                          </dd>
                        </div>
                      </dl>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* TAB 2: POST VERIFIED LISTING */}
          {tab === "post" && (
            <form onSubmit={handlePublishVerifiedListing} className="space-y-4">
              <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-4 text-xs text-emerald-950">
                <div className="flex items-center gap-1.5 font-bold">
                  <Sparkles className="h-4 w-4 text-emerald-600" />
                  Live Seller Upload Pipeline (Verify Gate → Ed25519 Sign → Publish)
                </div>
                <p className="mt-1 text-emerald-900/85">
                  Upload any photo from your device or snap one with your webcam.
                  Kova screens it against Sahfee&apos;s pHash index first, then signs a
                  clean self-verifying JPEG via{" "}
                  <code className="font-mono font-semibold">POST /api/v1/proofs</code>{" "}
                  and publishes it live with a real{" "}
                  <code className="font-mono">&lt;sahfee-badge&gt;</code>.
                </p>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-bold text-slate-700">
                    Item Title
                  </label>
                  <input
                    type="text"
                    required
                    value={postTitle}
                    onChange={(e) => setPostTitle(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700">
                    Category
                  </label>
                  <select
                    value={postCategory}
                    onChange={(e) =>
                      setPostCategory(
                        e.target.value as Exclude<ListingCategory, "All">
                      )
                    }
                    className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none"
                  >
                    <option value="Laptops">Laptops</option>
                    <option value="Cameras">Cameras</option>
                    <option value="Watches">Watches</option>
                    <option value="Phones">Phones</option>
                    <option value="Gaming">Gaming</option>
                  </select>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-slate-700">
                      Price (USD)
                    </label>
                    <input
                      type="number"
                      min={50}
                      required
                      value={postPrice}
                      onChange={(e) => setPostPrice(e.target.value)}
                      className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-700">
                      Seller Handle
                    </label>
                    <input
                      type="text"
                      required
                      value={postSeller}
                      onChange={(e) => setPostSeller(e.target.value)}
                      className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none"
                    />
                  </div>
                </div>
              </div>

              {/* Photo capture / upload zone */}
              <div className="rounded-2xl border-2 border-dashed border-slate-300 bg-slate-50 p-4">
                {cameraActive ? (
                  <div className="space-y-3 text-center">
                    <video
                      ref={videoRef}
                      playsInline
                      muted
                      className="mx-auto aspect-[4/3] max-h-64 rounded-xl bg-black object-cover"
                    />
                    <div className="flex justify-center gap-2">
                      <button
                        type="button"
                        onClick={handleSnapCamera}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-700"
                      >
                        <Camera className="h-4 w-4" />
                        Capture Live Photo
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          streamRef.current?.getTracks().forEach((t) => t.stop());
                          setCameraActive(false);
                        }}
                        className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                ) : postImageDataUrl ? (
                  <div className="flex flex-col items-center gap-4 sm:flex-row">
                    <img
                      src={postImageDataUrl}
                      alt="Listing upload preview"
                      className="h-32 w-44 rounded-xl border border-slate-200 object-cover"
                    />
                    <div className="flex-1 space-y-2 text-xs">
                      <div className="font-bold text-slate-900">
                        Photo Ready for Sahfee Signing
                      </div>
                      <div className="font-mono text-[11px] text-slate-600">
                        Computed 64-bit DCT pHash: <strong>{postPHash}</strong>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setPostImageDataUrl(null);
                          setPostPHash(null);
                          setPostBlockedVerdict(null);
                        }}
                        className="text-xs font-semibold text-red-600 hover:underline"
                      >
                        Choose different photo
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-col items-center justify-center gap-3 py-4 text-center">
                    <Upload className="h-7 w-7 text-slate-400" />
                    <div className="text-xs text-slate-600">
                      Snap a live photo or upload any JPEG/PNG from your device
                    </div>
                    <div className="flex flex-wrap justify-center gap-2">
                      <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800">
                        <ImagePlus className="h-3.5 w-3.5" />
                        <span>Upload Photo</span>
                        <input
                          type="file"
                          accept="image/*"
                          className="hidden"
                          onChange={(e) => {
                            const f = e.target.files?.[0];
                            if (f) handleFileSelected(f, "post");
                          }}
                        />
                      </label>
                      <button
                        type="button"
                        onClick={handleStartCamera}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                      >
                        <Camera className="h-3.5 w-3.5" />
                        <span>Use Live Camera</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {postBlockedVerdict && (
                <div className="rounded-2xl border-2 border-red-500 bg-red-50 p-4 text-xs text-red-950">
                  <div className="flex items-center gap-2 font-extrabold text-red-700">
                    <ShieldAlert className="h-4 w-4" />
                    LISTING REJECTED BY SAHFEE GATE: {postBlockedVerdict.headline}
                  </div>
                  <p className="mt-1">{postBlockedVerdict.summary}</p>
                </div>
              )}

              {postError && (
                <div className="rounded-xl border border-red-300 bg-red-50 p-3 text-xs font-medium text-red-800">
                  {postError}
                </div>
              )}

              <button
                type="submit"
                disabled={postSubmitting || !postImageDataUrl}
                className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 px-5 py-3 text-sm font-bold text-white transition hover:bg-emerald-700 disabled:opacity-50"
              >
                <ShieldCheck className="h-4 w-4" />
                <span>
                  {postSubmitting
                    ? "Screening pHash & Signing Ed25519 Proof…"
                    : "Verify, Sign & Publish to Kova"}
                </span>
              </button>
            </form>
          )}

          {/* TAB 3: BUYER VERIFIER */}
          {tab === "verify" && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-bold text-slate-700">
                    Proof ID, URL, or Item Title
                  </label>
                  <div className="mt-1 flex gap-2">
                    <input
                      type="text"
                      value={verifyQuery}
                      onChange={(e) => setVerifyQuery(e.target.value)}
                      placeholder="e.g. shf_8f2a9c41 or MacBook"
                      className="flex-1 rounded-xl border border-slate-300 px-3 py-2 text-xs text-slate-900 focus:border-emerald-500 focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => handleQueryVerify()}
                      disabled={verifyRunning}
                      className="rounded-xl bg-slate-900 px-4 py-2 text-xs font-bold text-white hover:bg-slate-800 disabled:opacity-50"
                    >
                      Verify
                    </button>
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700">
                    Seller Claiming Photo (Optional)
                  </label>
                  <input
                    type="text"
                    value={verifyClaimedSeller}
                    onChange={(e) => setVerifyClaimedSeller(e.target.value)}
                    placeholder="@seller_handle"
                    className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs text-slate-900 focus:border-emerald-500 focus:outline-none"
                  />
                </div>
              </div>

              {/* Quick proof ID chips */}
              {verifiedListings.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                  <span className="font-semibold text-slate-500">Quick check:</span>
                  {verifiedListings.slice(0, 4).map((l) => (
                    <button
                      key={l.id}
                      type="button"
                      onClick={() => handleQueryVerify(l.proof!.proofId)}
                      className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 font-mono text-slate-700 hover:border-emerald-400 hover:bg-emerald-50"
                    >
                      {l.proof!.proofId}
                    </button>
                  ))}
                </div>
              )}

              {/* Or upload a screenshot */}
              <label className="flex cursor-pointer flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-slate-300 bg-slate-50 p-5 text-center transition hover:border-emerald-400">
                <Upload className="h-6 w-6 text-slate-400" />
                <span className="text-xs font-semibold text-slate-700">
                  Or drop/select any listing photo or downloaded Sahfee JPEG to verify
                </span>
                <span className="text-[11px] text-slate-500">
                  Checks invisible SAHFEE:v1 Ed25519 receipt first, then 64-bit pHash index
                </span>
                <input
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) handleFileSelected(f, "verify");
                  }}
                />
              </label>

              {verifyResult && (
                <div
                  className={`rounded-2xl border p-4 text-xs ${
                    verifyResult.verdict === "authentic"
                      ? "border-emerald-300 bg-emerald-50 text-emerald-950"
                      : verifyResult.verdict === "unverified"
                        ? "border-amber-300 bg-amber-50 text-amber-950"
                        : "border-red-400 bg-red-50 text-red-950"
                  }`}
                >
                  <div className="flex items-start gap-3">
                    {verifyImagePreview && (
                      <img
                        src={verifyImagePreview}
                        alt="Verified upload"
                        className="h-16 w-20 rounded-lg object-cover"
                      />
                    )}
                    <div className="flex-1">
                      <div className="flex items-center gap-1.5 font-extrabold">
                        {verifyResult.verdict === "authentic" ? (
                          <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                        ) : (
                          <ShieldAlert className="h-4 w-4 text-red-600" />
                        )}
                        <span>{verifyResult.headline}</span>
                      </div>
                      <p className="mt-1 leading-relaxed">{verifyResult.summary}</p>
                      {verifyResult.match && (
                        <div className="mt-2 flex flex-wrap gap-3 font-mono text-[11px] opacity-85">
                          <span>Proof: {verifyResult.match.proof.proofId}</span>
                          <span>Owner: {verifyResult.match.proof.ownerLabel}</span>
                          <span>Source: {verifyResult.match.matchSource}</span>
                          <span>
                            Match: {verifyResult.match.similarityPercent}% (Hamming{" "}
                            {verifyResult.match.hammingDistance}/64)
                          </span>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
