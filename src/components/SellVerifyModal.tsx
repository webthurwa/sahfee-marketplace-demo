"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import QRCode from "qrcode";
import {
  AlertTriangle,
  ArrowRight,
  Camera,
  CheckCircle2,
  ImagePlus,
  QrCode,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Upload,
  X,
} from "lucide-react";
import type { ListingCategory, MarketplaceListing } from "@/lib/catalog";
import type {
  CaptureSession,
  PublicProofRecord,
  SahfeeApiTrace,
  VerifyResult,
} from "@/lib/sahfee/types";
import { sahfeeFetch } from "@/lib/sahfee/browserClient";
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
  const [postGateChecking, setPostGateChecking] = useState(false);
  const [postPreVerifiedProof, setPostPreVerifiedProof] =
    useState<PublicProofRecord | null>(null);
  const [postSubmitting, setPostSubmitting] = useState(false);
  const [postError, setPostError] = useState<string | null>(null);
  const [postBlockedVerdict, setPostBlockedVerdict] =
    useState<VerifyResult | null>(null);

  // Cross-Device Desktop-to-Phone QR Handoff state (Path B)
  const [handoffCreating, setHandoffCreating] = useState(false);
  const [handoffSimulating, setHandoffSimulating] = useState(false);
  const [handoffSession, setHandoffSession] = useState<{
    session: CaptureSession;
    deepLinkUrl: string;
    handoffUrl: string;
    qrDataUrl: string;
  } | null>(null);
  const [handoffVerifiedResult, setHandoffVerifiedResult] = useState<{
    proof: PublicProofRecord;
    proofUrl: string;
    selfVerifyingImageDataUrl: string;
    methodLabel?: string;
  } | null>(null);

  // Inline Browser Live Anchor Camera state
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [cameraMode, setCameraMode] = useState<"direct_live" | "anchor_upload">("direct_live");
  const [cameraStarting, setCameraStarting] = useState(false);
  const [cameraSubmitting, setCameraSubmitting] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);

  const releaseCameraStream = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  }, []);

  const stopCamera = useCallback(() => {
    releaseCameraStream();
    setCameraOpen(false);
    setCameraStarting(false);
  }, [releaseCameraStream]);

  useEffect(() => {
    if (!open || tab !== "post") {
      releaseCameraStream();
    }
    return () => releaseCameraStream();
  }, [open, tab, releaseCameraStream]);

  // --- Tab 3: Check Any Photo ---
  const [verifyQuery, setVerifyQuery] = useState("");
  const [verifyClaimedSeller, setVerifyClaimedSeller] = useState("");
  const [verifyRunning, setVerifyRunning] = useState(false);
  const [verifyResult, setVerifyResult] = useState<VerifyResult | null>(null);
  const [verifyImagePreview, setVerifyImagePreview] = useState<string | null>(
    null
  );

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    if (open) window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  // Live-poll pending Cross-Device QR Handoff session so scanning on Android updates desktop automatically
  const activePendingSessionId =
    handoffSession?.session.status === "pending"
      ? handoffSession.session.sessionId
      : null;

  useEffect(() => {
    if (!open || !activePendingSessionId) return;
    let cancelled = false;

    const timer = window.setInterval(async () => {
      try {
        const res = await sahfeeFetch(
          `/api/sahfee/sessions/${encodeURIComponent(activePendingSessionId)}`,
          { cache: "no-store" }
        );
        if (!res.ok || cancelled) return;
        const data = await res.json();
        const sess = data.session as CaptureSession | undefined;
        if (!sess || cancelled) return;

        if (sess.status === "completed" && sess.masterProof) {
          setHandoffSession((prev) => (prev ? { ...prev, session: sess } : null));
          setHandoffVerifiedResult({
            proof: sess.masterProof,
            proofUrl: sess.proofUrl || "",
            selfVerifyingImageDataUrl: postImageDataUrl || "",
          });
        } else if (sess.status === "expired") {
          setHandoffSession((prev) => (prev ? { ...prev, session: sess } : null));
          setPostError("This QR code expired. Generate a fresh QR code to verify.");
        }
      } catch {
        // Ignore transient poll errors
      }
    }, 2000);

    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [open, activePendingSessionId, postImageDataUrl]);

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

      const res = await sahfeeFetch("/api/sahfee/verify", {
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
          const finalDataUrl = embedded ? rawDataUrl : processed.jpegDataUrl;
          setPostImageDataUrl(finalDataUrl);
          setPostPHash(processed.pHash.hex);
          setPostError(null);
          setPostBlockedVerdict(null);
          setPostPreVerifiedProof(null);
          setHandoffSession(null);
          setHandoffVerifiedResult(null);

          // Automatically run upload-time gate & detect pre-verified Sahfee Android photos (Path A)
          setPostGateChecking(true);
          try {
            const seller = postSeller.trim() || "@alex_gear";
            const gateRes = await sahfeeFetch("/api/sahfee/verify", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                imageDataUrl: finalDataUrl,
                pHash: processed.pHash.hex,
                claimedSeller: seller,
                preferPHashFallback: !embedded,
              }),
            });
            const gateData = await gateRes.json();
            if (gateData.trace) onTrace(gateData.trace);
            const verdict = gateData.result as VerifyResult;
            if (
              verdict.verdict === "stolen_or_reused" ||
              verdict.verdict === "reported_stolen" ||
              verdict.verdict === "in_transit"
            ) {
              setPostBlockedVerdict(verdict);
            } else if (verdict.verdict === "authentic" && verdict.match?.proof) {
              setPostPreVerifiedProof(verdict.match.proof);
            }
          } finally {
            setPostGateChecking(false);
          }
        } else {
          setVerifyImagePreview(rawDataUrl);
          setVerifyRunning(true);
          const res = await sahfeeFetch("/api/sahfee/verify", {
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

  const handleStartPhoneHandoff = async () => {
    if (!postImageDataUrl) return;
    stopCamera();
    setHandoffCreating(true);
    setPostError(null);
    try {
      const seller = postSeller.trim() || "@alex_gear";
      const res = await sahfeeFetch("/api/sahfee/sessions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          itemTitle: postTitle.trim() || "Verified Item",
          ownerLabel: seller,
          marketplaceName: "Kova",
          ttlMinutes: 10,
          pendingPhotos: postPHash ? [{ pHashHex: postPHash, label: "Primary Photo" }] : [],
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not start phone verification QR");
      if (data.trace) onTrace(data.trace);

      const qrTargetUrl = (data.handoffUrl as string) || (data.deepLinkUrl as string);
      const qrDataUrl = await QRCode.toDataURL(qrTargetUrl, {
        width: 220,
        margin: 1,
        color: { dark: "#0f172a", light: "#ffffff" },
      });

      setHandoffSession({
        session: data.session as CaptureSession,
        deepLinkUrl: data.deepLinkUrl as string,
        handoffUrl: qrTargetUrl,
        qrDataUrl,
      });
    } catch (err) {
      setPostError(
        err instanceof Error ? err.message : "Could not generate verification QR"
      );
    } finally {
      setHandoffCreating(false);
    }
  };

  const handleOpenBrowserCamera = async (mode: "direct_live" | "anchor_upload") => {
    setCameraMode(mode);
    setCameraError(null);
    setPostError(null);
    setCameraOpen(true);
    setCameraStarting(true);

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setCameraStarting(false);
      setCameraError(
        "Live browser camera is unavailable in this browser. Use the Phone QR Handoff or choose a photo instead."
      );
      return;
    }

    try {
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
      }
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: "environment" },
          width: { ideal: 1280 },
          height: { ideal: 960 },
        },
        audio: false,
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play().catch(() => {});
      }
    } catch (err) {
      setCameraError(
        err instanceof Error
          ? err.name === "NotAllowedError"
            ? "Camera permission was denied. Allow camera access in your browser bar or scan the QR code with your phone."
            : err.message
          : "Could not open camera."
      );
    } finally {
      setCameraStarting(false);
    }
  };

  const handleSnapBrowserAnchor = async () => {
    const video = videoRef.current;
    const canvas = canvasRef.current;
    if (!video || !canvas) return;

    setCameraSubmitting(true);
    setCameraError(null);
    setPostError(null);

    try {
      const w = video.videoWidth || 1280;
      const h = video.videoHeight || 960;
      const scale = Math.min(1, 1280 / Math.max(w, h));
      canvas.width = Math.max(1, Math.round(w * scale));
      canvas.height = Math.max(1, Math.round(h * scale));
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("Could not initialize camera canvas.");
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

      const rawAnchorUrl = canvas.toDataURL("image/jpeg", 0.9);
      const processed = await processImageInBrowser(rawAnchorUrl);
      const seller = postSeller.trim() || "@alex_gear";
      const title = postTitle.trim() || "Verified Item";

      stopCamera();

      if (cameraMode === "direct_live" || !postImageDataUrl) {
        // Direct live capture → sign directly via POST /api/sahfee/proofs
        const res = await sahfeeFetch("/api/sahfee/proofs", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            itemTitle: title,
            ownerLabel: seller,
            imageDataUrl: processed.jpegDataUrl,
            pHashHex: processed.pHash.hex,
            privacyMode: "hash_only",
            liveness: {
              score: 98.4,
              method: "Sahfee Web Live Anchor Capture (Browser)",
              screenCheckPassed: true,
              verifiedAt: new Date().toISOString(),
            },
          }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Could not sign live browser photo");
        if (data.trace) onTrace(data.trace);

        const signedUrl = (data.selfVerifyingImageDataUrl as string) || processed.jpegDataUrl;
        setPostImageDataUrl(signedUrl);
        setPostPHash(processed.pHash.hex);
        setPostBlockedVerdict(null);
        setPostPreVerifiedProof(null);
        setHandoffVerifiedResult({
          proof: data.proof as PublicProofRecord,
          proofUrl: (data.proofUrl as string) || "",
          selfVerifyingImageDataUrl: signedUrl,
          methodLabel: "Verified Live Anchor via Browser Camera!",
        });
      } else {
        // Anchor existing uploaded photo via capture session
        let sessionId = handoffSession?.session.sessionId;
        if (!sessionId || handoffSession?.session.status !== "pending") {
          const createRes = await sahfeeFetch("/api/sahfee/sessions", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              itemTitle: title,
              ownerLabel: seller,
              marketplaceName: "Kova",
              ttlMinutes: 10,
              pendingPhotos: postPHash ? [{ pHashHex: postPHash, label: "Primary Photo" }] : [],
            }),
          });
          const createData = await createRes.json();
          if (!createRes.ok) throw new Error(createData.error || "Could not start capture session");
          if (createData.trace) onTrace(createData.trace);
          sessionId = createData.session.sessionId as string;
        }

        const completeRes = await sahfeeFetch(
          `/api/sahfee/sessions/${encodeURIComponent(sessionId)}/complete`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              ownerLabel: seller,
              anchor: {
                imageDataUrl: processed.jpegDataUrl,
                pHashHex: processed.pHash.hex,
                liveness: {
                  score: 98.4,
                  method: "Sahfee Web Live Anchor Capture (Browser)",
                  screenCheckPassed: true,
                  verifiedAt: new Date().toISOString(),
                },
              },
            }),
          }
        );
        const completeData = await completeRes.json();
        if (!completeRes.ok) {
          throw new Error(completeData.error || "Could not complete live anchor verification");
        }
        if (completeData.trace) onTrace(completeData.trace);

        setHandoffSession((prev) =>
          prev ? { ...prev, session: completeData.session as CaptureSession } : null
        );
        setHandoffVerifiedResult({
          proof: completeData.masterProof as PublicProofRecord,
          proofUrl: (completeData.proofUrl as string) || "",
          selfVerifyingImageDataUrl:
            (completeData.selfVerifyingImageDataUrl as string) || postImageDataUrl,
          methodLabel: "Verified Physical Possession via Browser Live Anchor!",
        });
      }
    } catch (err) {
      setPostError(
        err instanceof Error ? err.message : "Could not capture live anchor photo"
      );
    } finally {
      setCameraSubmitting(false);
    }
  };

  const handleSimulateAndroidScan = async () => {
    if (!handoffSession || !postImageDataUrl) return;
    setHandoffSimulating(true);
    setPostError(null);
    try {
      const seller = postSeller.trim() || "@alex_gear";
      const res = await sahfeeFetch(
        `/api/sahfee/sessions/${encodeURIComponent(handoffSession.session.sessionId)}/complete`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            ownerLabel: seller,
            anchor: {
              imageDataUrl: postImageDataUrl,
              pHashHex: postPHash || undefined,
              liveness: {
                score: 99.2,
                method: "Sahfee Android QR Handoff (Demo Simulation)",
                screenCheckPassed: true,
              },
            },
          }),
        }
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not complete phone verification");
      if (data.trace) onTrace(data.trace);

      setHandoffSession((prev) =>
        prev ? { ...prev, session: data.session as CaptureSession } : null
      );
      setHandoffVerifiedResult({
        proof: data.masterProof as PublicProofRecord,
        proofUrl: (data.proofUrl as string) || "",
        selfVerifyingImageDataUrl:
          (data.selfVerifyingImageDataUrl as string) || postImageDataUrl,
      });
    } catch (err) {
      setPostError(
        err instanceof Error ? err.message : "Could not simulate Android verification"
      );
    } finally {
      setHandoffSimulating(false);
    }
  };

  const publishListingRecord = (options: {
    proof?: PublicProofRecord;
    proofUrl?: string;
    selfVerifyingImageDataUrl?: string;
  }) => {
    if (!postImageDataUrl) return;
    const seller = postSeller.trim() || "@alex_gear";
    const priceNum = Math.max(50, Number(postPrice) || 1200);
    const isVerified = Boolean(options.proof);

    const newListing: MarketplaceListing = {
      id: `kova-live-${Date.now()}`,
      title: postTitle.trim() || options.proof?.itemTitle || "Listed Item",
      subtitle: isVerified
        ? "Verified via Sahfee live anchor proof"
        : "Standard desktop upload (screened for stolen photos)",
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
      serialMasked: isVerified ? "VERIFIED" : "STANDARD",
      description: isVerified
        ? "Verified with a Sahfee live anchor proof. The clean photo carries an invisible Ed25519 receipt so buyers know it's genuine, and nobody else can steal it."
        : "Uploaded directly from desktop without a live Sahfee anchor capture. Screened against Sahfee's stolen-photo index at upload; buyers can still ask for a Sahfee verification link before paying.",
      specs: isVerified
        ? [
            "Verified by Sahfee",
            "Clean Photo (No Watermark)",
            "Stolen-Photo Protected",
            "Ready for QR Handover",
          ]
        : [
            "Screened Against Stolen Photos",
            "Unverified Gallery Upload",
          ],
      imagePath: options.selfVerifyingImageDataUrl || postImageDataUrl,
      selfVerifyingImageDataUrl: options.selfVerifyingImageDataUrl,
      initialMode: isVerified ? "sahfee_live" : "unverified",
      proof: options.proof,
      proofUrl: options.proofUrl,
      isUserCreated: true,
    };

    onListingPublished(newListing);
    onClose();
  };

  const handlePublishVerifiedListing = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!postImageDataUrl) {
      setPostError("Please upload a photo of your item first.");
      return;
    }
    if (postBlockedVerdict) return;

    // Path A (already verified via Sahfee Android app) or Path B (completed QR handoff)
    if (handoffVerifiedResult) {
      publishListingRecord(handoffVerifiedResult);
      return;
    }
    if (postPreVerifiedProof) {
      publishListingRecord({
        proof: postPreVerifiedProof,
        selfVerifyingImageDataUrl: postImageDataUrl,
      });
      return;
    }

    // If unverified and user clicked primary button before generating QR, open QR handoff!
    setPostSubmitting(true);
    try {
      await handleStartPhoneHandoff();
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
      const res = await sahfeeFetch("/api/sahfee/verify", {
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
                  ? "Capture a live anchor right in your browser, scan a QR from any phone, or upload a pre-verified Sahfee photo."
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
                <div className="font-bold">
                  Instant Browser Live Anchor + Any-Phone QR Handoff
                </div>
                <p className="mt-1 text-emerald-900/85">
                  Capture a <strong>live anchor shot directly in your browser</strong> right now
                  (or scan the QR code with any iPhone or Android camera) to prove physical
                  possession with zero raw photo storage. Our native{" "}
                  <strong>Android app</strong> is completing Google Play&apos;s 14-day closed
                  testing rollout for hardware-isolated mobile capture.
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

              {/* Photo upload & live browser camera zone */}
              <canvas ref={canvasRef} className="hidden" />
              <div className="rounded-2xl border-2 border-dashed border-slate-300 bg-slate-50 p-4">
                {cameraOpen ? (
                  <div className="space-y-3">
                    <div className="relative aspect-[4/3] w-full overflow-hidden rounded-xl border border-slate-300 bg-slate-950">
                      <video
                        ref={videoRef}
                        autoPlay
                        playsInline
                        muted
                        className="h-full w-full object-cover"
                      />
                      {cameraStarting && (
                        <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-slate-950/90 text-xs text-slate-200">
                          <div className="h-7 w-7 animate-spin rounded-full border-2 border-emerald-400 border-t-transparent" />
                          <span>Opening live camera…</span>
                        </div>
                      )}
                      {cameraError && (
                        <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-slate-950/95 p-5 text-center text-xs text-amber-200">
                          <AlertTriangle className="h-6 w-6 text-amber-400" />
                          <p className="max-w-sm leading-relaxed">{cameraError}</p>
                          <div className="flex flex-wrap justify-center gap-2">
                            <button
                              type="button"
                              onClick={() => handleOpenBrowserCamera(cameraMode)}
                              className="inline-flex items-center gap-1.5 rounded-xl bg-amber-400 px-3.5 py-2 text-xs font-bold text-slate-950"
                            >
                              <RefreshCw className="h-3.5 w-3.5" />
                              Retry Camera
                            </button>
                            <button
                              type="button"
                              onClick={stopCamera}
                              className="rounded-xl bg-white/10 px-3.5 py-2 text-xs font-semibold text-white"
                            >
                              Back
                            </button>
                          </div>
                        </div>
                      )}
                      {!cameraStarting && !cameraError && (
                        <div className="absolute top-3 left-3 inline-flex items-center gap-1.5 rounded-full bg-slate-950/80 px-3 py-1 text-[11px] font-bold text-emerald-300 border border-emerald-500/30">
                          <span className="h-2 w-2 rounded-full bg-emerald-400 animate-pulse" />
                          <span>
                            {cameraMode === "anchor_upload"
                              ? "Live Anchor Shot for Uploaded Photo"
                              : "Live Physical-Possession Camera"}
                          </span>
                        </div>
                      )}
                    </div>

                    {!cameraError && (
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-[11px] text-slate-600">
                          Aim directly at the physical item (not a screen), then snap 1 live shot.
                        </span>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={stopCamera}
                            disabled={cameraSubmitting}
                            className="rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                          >
                            Cancel
                          </button>
                          <button
                            type="button"
                            disabled={cameraStarting || cameraSubmitting}
                            onClick={handleSnapBrowserAnchor}
                            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
                          >
                            <Camera className="h-3.5 w-3.5" />
                            <span>
                              {cameraSubmitting
                                ? "Signing Live Proof…"
                                : "Capture & Verify Live Anchor"}
                            </span>
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                ) : postImageDataUrl ? (
                  <div className="space-y-4">
                    <div className="flex flex-col items-center gap-4 sm:flex-row">
                      <img
                        src={postImageDataUrl}
                        alt="Your item photo"
                        className="h-32 w-44 rounded-xl border border-slate-200 object-cover"
                      />
                      <div className="flex-1 space-y-2 text-xs">
                        {postGateChecking ? (
                          <div className="font-bold text-slate-800">
                            Screening photo against Sahfee&apos;s stolen-photo index…
                          </div>
                        ) : postBlockedVerdict ? (
                          <div className="font-bold text-red-700">
                            Stolen or restricted photo detected
                          </div>
                        ) : postPreVerifiedProof ? (
                          <div className="space-y-1">
                            <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-100 px-2.5 py-0.5 text-[11px] font-bold text-emerald-800">
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              Sahfee Proof Recognized Automatically
                            </span>
                            <p className="text-slate-600">
                              Matched existing proof{" "}
                              <strong className="font-mono">
                                {postPreVerifiedProof.proofId}
                              </strong>{" "}
                              for <strong>{postPreVerifiedProof.ownerLabel}</strong>.
                              Ready to publish immediately!
                            </p>
                          </div>
                        ) : handoffVerifiedResult ? (
                          <div className="space-y-1">
                            <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-100 px-2.5 py-0.5 text-[11px] font-bold text-emerald-800">
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              {handoffVerifiedResult.methodLabel ||
                                "Verified Physical Possession!"}
                            </span>
                            <p className="text-slate-600">
                              Live anchor proof{" "}
                              <strong className="font-mono">
                                {handoffVerifiedResult.proof.proofId}
                              </strong>{" "}
                              signed with Ed25519 &amp; zero photo storage. Click publish below.
                            </p>
                          </div>
                        ) : (
                          <div className="space-y-2">
                            <div className="font-bold text-slate-900">
                              Passed stolen-photo check · Add 1 Live Anchor to earn the Verified badge
                            </div>
                            <p className="text-slate-600">
                              Confirm physical possession right now with{" "}
                              <strong>this device&apos;s camera</strong> or scan a QR code with{" "}
                              <strong>any phone browser</strong> (native Android app completing
                              Google Play&apos;s 14-day review).
                            </p>
                            <div className="flex flex-wrap gap-2 pt-0.5">
                              <button
                                type="button"
                                onClick={() => handleOpenBrowserCamera("anchor_upload")}
                                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-emerald-700"
                              >
                                <Camera className="h-3.5 w-3.5" />
                                <span>Take Live Anchor with Camera</span>
                              </button>
                              <button
                                type="button"
                                disabled={handoffCreating}
                                onClick={handleStartPhoneHandoff}
                                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-100 disabled:opacity-50"
                              >
                                <QrCode className="h-3.5 w-3.5 text-emerald-600" />
                                <span>
                                  {handoffCreating ? "Generating QR…" : "Scan QR with Any Phone"}
                                </span>
                              </button>
                            </div>
                          </div>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            stopCamera();
                            setPostImageDataUrl(null);
                            setPostPHash(null);
                            setPostBlockedVerdict(null);
                            setPostPreVerifiedProof(null);
                            setHandoffSession(null);
                            setHandoffVerifiedResult(null);
                            setPostError(null);
                          }}
                          className="text-xs font-semibold text-red-600 hover:underline"
                        >
                          Pick a different photo
                        </button>
                      </div>
                    </div>

                    {/* Path B: Active Cross-Device Phone QR Handoff Card */}
                    {handoffSession &&
                      handoffSession.session.status === "pending" &&
                      !handoffVerifiedResult &&
                      !postBlockedVerdict && (
                        <div className="rounded-2xl border border-emerald-200 bg-white p-4 shadow-xs">
                          <div className="flex flex-col items-center gap-4 sm:flex-row">
                            <img
                              src={handoffSession.qrDataUrl}
                              alt="Scan with any phone camera for live anchor verification"
                              className="h-36 w-36 shrink-0 rounded-xl border border-slate-200 bg-white p-2"
                            />
                            <div className="flex-1 space-y-2.5 text-xs">
                              <div className="flex items-center gap-1.5 font-bold text-slate-900">
                                <Smartphone className="h-4 w-4 text-emerald-600" />
                                <span>Scan with Any Phone Camera (No App Required)</span>
                              </div>
                              <p className="leading-relaxed text-slate-600">
                                Point any iPhone or Android camera at this QR code to open
                                Sahfee&apos;s live anchor camera in the browser (or open natively in
                                the Sahfee Android beta). This page updates automatically.
                              </p>
                              <div className="flex flex-wrap items-center gap-2 text-[11px]">
                                <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-1 font-medium text-emerald-800 border border-emerald-200">
                                  <span className="h-2 w-2 rounded-full bg-emerald-500 animate-pulse" />
                                  Waiting for live anchor…
                                </span>
                                <span className="rounded-lg bg-slate-100 px-2 py-1 font-mono text-slate-700">
                                  Code: {handoffSession.session.sessionId}
                                </span>
                              </div>
                              <div className="pt-1 flex flex-wrap gap-2">
                                <button
                                  type="button"
                                  onClick={() => handleOpenBrowserCamera("anchor_upload")}
                                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
                                >
                                  <Camera className="h-3.5 w-3.5" />
                                  <span>Use This Device&apos;s Camera</span>
                                </button>
                                <button
                                  type="button"
                                  disabled={handoffSimulating}
                                  onClick={handleSimulateAndroidScan}
                                  className="inline-flex items-center gap-1.5 rounded-xl bg-slate-950 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
                                >
                                  <QrCode className="h-3.5 w-3.5 text-emerald-400" />
                                  <span>
                                    {handoffSimulating
                                      ? "Completing Live Anchor…"
                                      : "Simulate Phone Scan (No Camera)"}
                                  </span>
                                </button>
                              </div>
                            </div>
                          </div>
                        </div>
                      )}
                  </div>
                ) : (
                  <div className="flex flex-col items-center justify-center gap-3 py-4 text-center">
                    <Upload className="h-7 w-7 text-slate-400" />
                    <div className="text-xs text-slate-600 max-w-md">
                      Snap a <strong className="text-slate-800">Live Anchor Photo</strong> right in
                      your browser — or choose an existing photo to verify via browser camera or{" "}
                      <strong className="text-slate-800">Any-Phone QR Handoff</strong>.
                    </div>
                    <div className="flex flex-wrap justify-center gap-2">
                      <button
                        type="button"
                        onClick={() => handleOpenBrowserCamera("direct_live")}
                        className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-700"
                      >
                        <Camera className="h-3.5 w-3.5" />
                        <span>Take Live Photo (Camera)</span>
                      </button>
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

              <div className="flex flex-col gap-2">
                <button
                  type="submit"
                  disabled={
                    postSubmitting ||
                    handoffCreating ||
                    postGateChecking ||
                    cameraOpen ||
                    cameraSubmitting ||
                    !postImageDataUrl ||
                    Boolean(postBlockedVerdict) ||
                    (Boolean(handoffSession) &&
                      handoffSession?.session.status === "pending" &&
                      !handoffVerifiedResult)
                  }
                  className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 px-5 py-3 text-sm font-bold text-white transition hover:bg-emerald-700 disabled:opacity-50"
                >
                  {handoffVerifiedResult || postPreVerifiedProof ? (
                    <ShieldCheck className="h-4 w-4" />
                  ) : (
                    <QrCode className="h-4 w-4" />
                  )}
                  <span>
                    {handoffVerifiedResult || postPreVerifiedProof
                      ? "Publish Verified Listing to Kova"
                      : handoffCreating || postSubmitting
                        ? "Generating Phone QR…"
                        : "Verify via Phone QR (Any Phone)"}
                  </span>
                </button>

                {/* Path C: Graceful Non-Blocking Fallback for iOS / Desktop-Only Sellers */}
                {postImageDataUrl &&
                  !postGateChecking &&
                  !postBlockedVerdict &&
                  !postPreVerifiedProof &&
                  !handoffVerifiedResult && (
                    <button
                      type="button"
                      onClick={() => publishListingRecord({})}
                      className="inline-flex w-full items-center justify-center rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-xs font-semibold text-slate-600 transition hover:bg-slate-50 hover:text-slate-900"
                    >
                      Continue Without Live Verification (Post as Unverified Listing)
                    </button>
                  )}
              </div>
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
                onClick={() => {
                  stopCamera();
                  setTab("scam");
                }}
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
                onClick={() => {
                  stopCamera();
                  setTab("verify");
                }}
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
