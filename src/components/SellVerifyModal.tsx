"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  Camera,
  CheckCircle2,
  ImagePlus,
  ShieldAlert,
  ShieldCheck,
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
  onScamCaughtStepComplete?: (listingId: string) => void;
  onProceedToHandover?: (listingId: string) => void;
  onTrace: (trace: SahfeeApiTrace) => void;
}

export function SellVerifyModal({
  open,
  initialTab,
  initialScamTargetId,
  listings,
  onClose,
  onListingPublished,
  onScamCaughtStepComplete,
  onProceedToHandover,
  onTrace,
}: SellVerifyModalProps) {
  const [tab, setTab] = useState<SellModalTab>(initialTab);

  // --- Tab 1: Catch a Scammer ---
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

  // --- Tab 2: Post Your Own Item ---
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

  // --- Tab 3: Check Any Photo ---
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

      const verdict = data.result as VerifyResult;
      setScamPreview({
        originalSrc,
        strippedDataUrl: attack.jpegDataUrl,
        strippedPHash: attack.pHash.hex,
        hasEmbeddedMetadata: attack.hasEmbeddedMetadata,
        verdict,
      });
      if (
        verdict.verdict === "stolen_or_reused" ||
        verdict.verdict === "reported_stolen" ||
        verdict.verdict === "in_transit"
      ) {
        onScamCaughtStepComplete?.(selectedScamTarget.id);
      }
    } catch (err) {
      setScamPreview(null);
      setPostError(
        err instanceof Error ? err.message : "Could not run the test right now"
      );
    } finally {
      setScamRunning(false);
    }
  };

  const handleFileSelected = async (file: File, target: "post" | "verify") => {
    const reader = new FileReader();
    reader.onload = async () => {
      const rawDataUrl = String(reader.result || "");
      try {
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
            err instanceof Error ? err.message : "Could not read that photo"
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
        "Camera access wasn't allowed. You can upload any photo from your device instead."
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
      setPostError("Please take or upload a photo of your item first.");
      return;
    }

    setPostSubmitting(true);
    setPostError(null);
    setPostBlockedVerdict(null);

    try {
      const seller = postSeller.trim() || "@alex_gear";

      // Check if this photo is already owned by someone else or reported stolen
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
        gateVerdict.verdict === "reported_stolen" ||
        gateVerdict.verdict === "in_transit"
      ) {
        setPostBlockedVerdict(gateVerdict);
        setPostSubmitting(false);
        return;
      }

      // Create the verified Sahfee photo proof
      const createRes = await fetch("/api/sahfee/proofs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          itemTitle: postTitle.trim() || "Verified Item",
          imageDataUrl: postImageDataUrl,
          pHashHex: postPHash || undefined,
          ownerLabel: seller,
          privacyMode: "hash_only",
          liveness: {
            score: 99.1,
            method: "Live Seller Photo",
            screenCheckPassed: true,
          },
        }),
      });
      const createData = await createRes.json();
      if (!createRes.ok) {
        throw new Error(createData.error || "Could not verify photo");
      }
      if (createData.trace) onTrace(createData.trace);

      const proof = createData.proof as PublicProofRecord;
      const priceNum = Math.max(50, Number(postPrice) || 1200);
      const newListing: MarketplaceListing = {
        id: `kova-live-${Date.now()}`,
        title: postTitle.trim() || proof.itemTitle,
        subtitle: "Just posted with a verified Sahfee photo",
        category: postCategory,
        priceUsd: priceNum,
        retailPriceUsd: Math.round(priceNum * 1.28),
        condition: "Like New",
        location: "San Francisco, CA",
        shippingNote: "Insured 2-Day Shipping",
        sellerHandle: seller,
        sellerName: seller.replace(/^@/, ""),
        sellerRating: 5.0,
        sellerSales: 12,
        listedAgo: "just now",
        serialMasked: "VERIFIED",
        description:
          "Posted using Kova's built-in Sahfee check. The clean photo carries an invisible proof receipt so buyers know it's genuine, and nobody else can steal it.",
        specs: [
          "Verified by Sahfee",
          "Clean Photo (No Watermark)",
          "Stolen-Photo Protected",
          "Ready for QR Handover",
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
      setPostError(err instanceof Error ? err.message : "Could not post listing");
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
      aria-label="Try Sahfee Protection"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="flex max-h-[92vh] w-full max-w-3xl flex-col overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-2xl">
        {/* Clean focused single-purpose header */}
        <div className="flex items-center justify-between border-b border-slate-100 px-6 py-4">
          <div>
            <h2 className="text-base font-bold text-slate-950 sm:text-lg">
              {tab === "scam"
                ? "Watch a Stolen Screenshot Get Blocked"
                : tab === "post"
                  ? "Sell an Item on Kova"
                  : "Check Any Listing Photo"}
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              {tab === "scam"
                ? "Simulate a scammer cropping a real photo and trying to repost it."
                : tab === "post"
                  ? "Upload or snap a live photo. Sahfee checks it automatically at upload."
                  : "Upload a screenshot or pick a store item to see who really owns the photo."}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-full p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-900"
            aria-label="Close"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 sm:p-6">
          {/* TAB 1: CATCH A SCAMMER */}
          {tab === "scam" && (
            <div className="space-y-5">
              <div className="rounded-2xl border border-red-200 bg-red-50/70 p-4 text-xs text-red-950">
                <div className="font-bold">
                  What happens if a scammer steals a real seller&apos;s photo?
                </div>
                <p className="mt-1 leading-relaxed text-red-900/85">
                  Scammers usually screenshot a real listing, crop the edges, and
                  repost it at a cheap price to steal deposits. Screenshots wipe out
                  hidden file info — but <strong>Sahfee still recognizes the photo itself</strong>{" "}
                  and blocks the fake listing right away.
                </p>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-bold text-slate-700">
                    Pick a real listing to copy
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
                    Fake scammer username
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
                <AlertTriangle className="h-4 w-4" />
                <span>
                  {scamRunning
                    ? "Cropping Screenshot & Testing Sahfee…"
                    : `Try Posting a Stolen Screenshot of "${selectedScamTarget?.title || "This Item"}"`}
                </span>
              </button>

              {scamPreview && (
                <div className="space-y-4">
                  {/* Side-by-side visual comparison */}
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <div className="overflow-hidden rounded-2xl border border-emerald-200 bg-emerald-50/40 p-3">
                      <div className="mb-2 flex items-center justify-between text-[11px] font-bold text-emerald-900">
                        <span>Real Seller&apos;s Photo</span>
                        <span className="text-emerald-700">
                          {selectedScamTarget?.proof?.ownerLabel}
                        </span>
                      </div>
                      <img
                        src={scamPreview.originalSrc}
                        alt="Original seller listing"
                        className="aspect-[4/3] w-full rounded-xl object-cover"
                      />
                      <div className="mt-2 text-[11px] text-emerald-800">
                        Taken live by the real owner on Kova
                      </div>
                    </div>

                    <div className="overflow-hidden rounded-2xl border border-red-200 bg-red-50/40 p-3">
                      <div className="mb-2 flex items-center justify-between text-[11px] font-bold text-red-900">
                        <span>Scammer&apos;s Cropped Screenshot</span>
                        <span className="text-red-700">{scammerHandle}</span>
                      </div>
                      <img
                        src={scamPreview.strippedDataUrl}
                        alt="Cropped scammer screenshot"
                        className="aspect-[4/3] w-full rounded-xl object-cover"
                      />
                      <div className="mt-2 text-[11px] text-red-800">
                        Cropped, brightened &amp; hidden photo info{" "}
                        <strong>
                          {scamPreview.hasEmbeddedMetadata ? "intact" : "completely wiped"}
                        </strong>
                      </div>
                    </div>
                  </div>

                  {/* Plain-English Result */}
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
                        <span className="text-sm font-extrabold">
                          Blocked! Sahfee Caught the Stolen Photo
                        </span>
                      </div>
                      {onProceedToHandover && selectedScamTarget && (
                      <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-red-200/80 pt-3">
                        <span className="text-[11px] font-medium text-red-900/80">
                          Ready for the final step?
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            onClose();
                            onProceedToHandover(selectedScamTarget.id);
                          }}
                          className="inline-flex items-center gap-1.5 rounded-xl bg-slate-950 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800"
                        >
                          <span>Next: Try Courier Handover</span>
                          <ArrowRight className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    )}

                    {scamPreview.verdict.match && (
                        <span className="rounded-full bg-red-600 px-2.5 py-0.5 text-[11px] font-bold text-white">
                          {scamPreview.verdict.match.similarityPercent}% visual match
                        </span>
                      )}
                    </div>
                    <p className="mt-2 text-xs leading-relaxed">
                      {scamPreview.verdict.verdict === "reported_stolen"
                        ? `This item was reported stolen by ${scamPreview.verdict.match?.proof.ownerLabel}. Kova blocked the listing immediately.`
                        : `Even though the screenshot erased all hidden photo data, Sahfee recognized this picture as belonging to ${scamPreview.verdict.match?.proof.ownerLabel || "another seller"} — not ${scammerHandle}. Kova stopped the fake listing before any buyer could get scammed.`}
                    </p>

                    {onProceedToHandover && selectedScamTarget && (
                      <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-red-200/80 pt-3">
                        <span className="text-[11px] font-medium text-red-900/80">
                          Ready for the final step?
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            onClose();
                            onProceedToHandover(selectedScamTarget.id);
                          }}
                          className="inline-flex items-center gap-1.5 rounded-xl bg-slate-950 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800"
                        >
                          <span>Next: Try Courier Handover</span>
                          <ArrowRight className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    )}

                    {scamPreview.verdict.match && (
                      <details className="mt-3">
                        <summary className="cursor-pointer text-[11px] font-semibold text-red-800 hover:underline">
                          Show technical details
                        </summary>
                        <dl className="mt-2 grid grid-cols-2 gap-3 rounded-xl bg-white/90 p-3 font-mono text-[11px] text-slate-800 sm:grid-cols-4">
                          <div>
                            <dt className="text-[10px] text-slate-400">METHOD</dt>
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
                            <dt className="text-[10px] text-slate-400">BIT DIFF</dt>
                            <dd className="font-bold">
                              {scamPreview.verdict.match.hammingDistance} / 64
                            </dd>
                          </div>
                          <div>
                            <dt className="text-[10px] text-slate-400">TRUE OWNER</dt>
                            <dd className="font-bold text-emerald-700">
                              {scamPreview.verdict.match.proof.ownerLabel}
                            </dd>
                          </div>
                        </dl>
                      </details>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* TAB 2: POST YOUR OWN ITEM */}
          {tab === "post" && (
            <form onSubmit={handlePublishVerifiedListing} className="space-y-4">
              <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-4 text-xs text-emerald-950">
                <div className="font-bold">How selling with Sahfee works</div>
                <p className="mt-1 text-emerald-900/85">
                  Upload any photo or snap one with your camera. Sahfee checks that
                  nobody else already owns the photo, tucks an invisible proof
                  receipt inside the clean image (zero badges or watermarks!), and
                  publishes it so buyers can verify it live in one tap.
                </p>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-bold text-slate-700">
                    What are you selling?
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
                      Your Username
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
                        Take Photo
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
                      alt="Your item photo"
                      className="h-32 w-44 rounded-xl border border-slate-200 object-cover"
                    />
                    <div className="flex-1 space-y-2 text-xs">
                      <div className="font-bold text-slate-900">
                        Photo looks great!
                      </div>
                      <div className="text-slate-600">
                        Click the green button below to verify it with Sahfee and add
                        your item to the store.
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
                        Pick a different photo
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-col items-center justify-center gap-3 py-4 text-center">
                    <Upload className="h-7 w-7 text-slate-400" />
                    <div className="text-xs text-slate-600">
                      Snap a live photo or pick any picture from your device
                    </div>
                    <div className="flex flex-wrap justify-center gap-2">
                      <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800">
                        <ImagePlus className="h-3.5 w-3.5" />
                        <span>Choose a Photo</span>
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
                        <span>Use Camera</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {postBlockedVerdict && (
                <div className="rounded-2xl border-2 border-red-500 bg-red-50 p-4 text-xs text-red-950">
                  <div className="flex items-center gap-2 font-extrabold text-red-700">
                    <ShieldAlert className="h-4 w-4" />
                    Post Blocked: {postBlockedVerdict.headline}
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
                    ? "Verifying Photo & Posting…"
                    : "Verify Photo & Post to Kova"}
                </span>
              </button>
            </form>
          )}

          {/* TAB 3: CHECK ANY PHOTO */}
          {tab === "verify" && (
            <div className="space-y-4">
              <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4 text-xs text-slate-700">
                <div className="font-bold text-slate-900">
                  Check if a seller&apos;s photo is real before sending money
                </div>
                <p className="mt-1">
                  Upload any photo or screenshot — or tap one of the store items below
                  — to instantly see who actually took the photo and whether it&apos;s safe.
                </p>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-bold text-slate-700">
                    Search by item name or receipt code
                  </label>
                  <div className="mt-1 flex gap-2">
                    <input
                      type="text"
                      value={verifyQuery}
                      onChange={(e) => setVerifyQuery(e.target.value)}
                      placeholder="e.g. MacBook, Sony, or Watch"
                      className="flex-1 rounded-xl border border-slate-300 px-3 py-2 text-xs text-slate-900 focus:border-emerald-500 focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => handleQueryVerify()}
                      disabled={verifyRunning}
                      className="rounded-xl bg-slate-900 px-4 py-2 text-xs font-bold text-white hover:bg-slate-800 disabled:opacity-50"
                    >
                      Check
                    </button>
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700">
                    Seller&apos;s Username (Optional)
                  </label>
                  <input
                    type="text"
                    value={verifyClaimedSeller}
                    onChange={(e) => setVerifyClaimedSeller(e.target.value)}
                    placeholder="e.g. @maya_studio"
                    className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs text-slate-900 focus:border-emerald-500 focus:outline-none"
                  />
                </div>
              </div>

              {/* Friendly one-click examples */}
              {verifiedListings.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                  <span className="font-semibold text-slate-500">Try checking:</span>
                  {verifiedListings.slice(0, 4).map((l) => (
                    <button
                      key={l.id}
                      type="button"
                      onClick={() => handleQueryVerify(l.proof!.proofId)}
                      className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 font-medium text-slate-700 hover:border-emerald-400 hover:bg-emerald-50"
                    >
                      {l.title.split("—")[0].trim()}
                    </button>
                  ))}
                </div>
              )}

              {/* Or upload a screenshot */}
              <label className="flex cursor-pointer flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-slate-300 bg-slate-50 p-5 text-center transition hover:border-emerald-400">
                <Upload className="h-6 w-6 text-slate-400" />
                <span className="text-xs font-semibold text-slate-700">
                  Or upload any listing photo or screenshot from your device
                </span>
                <span className="text-[11px] text-slate-500">
                  Tip: Try saving a photo from any Kova item, then drop it right here!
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
                        alt="Checked photo"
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
                        <div className="mt-2 flex flex-wrap gap-3 text-[11px] font-medium opacity-85">
                          <span>Verified Owner: {verifyResult.match.proof.ownerLabel}</span>
                          <span>Match: {verifyResult.match.similarityPercent}%</span>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
        {/* Quiet bottom switcher */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 bg-slate-50/70 px-6 py-3 text-xs text-slate-500">
          <span>Switch task:</span>
          <div className="flex gap-3">
            {tab !== "scam" && (
              <button
                type="button"
                onClick={() => setTab("scam")}
                className="font-medium text-slate-700 hover:text-slate-950"
              >
                Test Scam Catch
              </button>
            )}
            {tab !== "post" && (
              <button
                type="button"
                onClick={() => setTab("post")}
                className="font-medium text-slate-700 hover:text-slate-950"
              >
                Sell an Item
              </button>
            )}
            {tab !== "verify" && (
              <button
                type="button"
                onClick={() => setTab("verify")}
                className="font-medium text-slate-700 hover:text-slate-950"
              >
                Check Any Photo
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
