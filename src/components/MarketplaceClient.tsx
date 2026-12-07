"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  ArrowRight,
  ArrowUpRight,
  Check,
  Code2,
  Plus,
  RefreshCw,
  Search,
  X,
} from "lucide-react";
import {
  CATEGORIES,
  INITIAL_CATALOG,
  type ListingCategory,
  type MarketplaceListing,
} from "@/lib/catalog";
import type {
  PublicProofRecord,
  SahfeeApiTrace,
  SahfeeHealthStatus,
  SahfeeKeySet,
} from "@/lib/sahfee/types";
import { processImageInBrowser } from "@/lib/sahfee/cryptoClient";
import { ListingCard } from "./ListingCard";
import { ListingDetailModal } from "./ListingDetailModal";
import { SellVerifyModal, type SellModalTab } from "./SellVerifyModal";
import { IntegrationInspectorDrawer } from "./IntegrationInspectorDrawer";

type TourStep = 1 | 2 | 3 | "done";

export function MarketplaceClient() {
  const [health, setHealth] = useState<SahfeeHealthStatus | null>(null);
  const [keySet, setKeySet] = useState<SahfeeKeySet | null>(null);
  const [listings, setListings] = useState<MarketplaceListing[]>(INITIAL_CATALOG);
  const [syncing, setSyncing] = useState(true);

  // Filters
  const [category, setCategory] = useState<ListingCategory>("All");
  const [searchQuery, setSearchQuery] = useState("");

  // Sequential guided tour state (never blocks free browsing!)
  const [tourDismissed, setTourDismissed] = useState(false);
  const [verifiedListingId, setVerifiedListingId] = useState<string | null>(null);
  const [scamTested, setScamTested] = useState(false);
  const [handoverDone, setHandoverDone] = useState(false);
  const [manualTourStep, setManualTourStep] = useState<TourStep | null>(null);

  // Modals & Inspector
  const [selectedListingId, setSelectedListingId] = useState<string | null>(null);
  const [modalInitialFocus, setModalInitialFocus] = useState<"verify" | "handover">(
    "verify"
  );
  const [sellModalOpen, setSellModalOpen] = useState(false);
  const [sellModalTab, setSellModalTab] = useState<SellModalTab>("post");
  const [scamTargetId, setScamTargetId] = useState<string | undefined>(undefined);
  const [inspectorOpen, setInspectorOpen] = useState(false);
  const [traces, setTraces] = useState<SahfeeApiTrace[]>([]);

  const pushTrace = useCallback((trace: SahfeeApiTrace) => {
    setTraces((prev) => [trace, ...prev].slice(0, 40));
  }, []);

  const runCatalogSync = useCallback(async () => {
    try {
      const [healthRes, keysRes] = await Promise.all([
        fetch("/api/sahfee/health", { cache: "no-store" }),
        fetch("/api/sahfee/keys", { cache: "no-store" }),
      ]);
      const healthData = (await healthRes.json()) as SahfeeHealthStatus;
      const keysData = await keysRes.json();
      setHealth(healthData);
      setKeySet(keysData.keySet as SahfeeKeySet);
      if (keysData.trace) pushTrace(keysData.trace);

      const synced = await Promise.all(
        INITIAL_CATALOG.map(async (item): Promise<MarketplaceListing> => {
          if (item.initialMode === "unverified") {
            return item;
          }

          try {
            const { pHash, jpegDataUrl } = await processImageInBrowser(
              item.imagePath,
              { maxWidth: 960, quality: 0.88 }
            );

            const createRes = await fetch("/api/sahfee/proofs", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                itemTitle: item.title,
                imageDataUrl: jpegDataUrl,
                pHashHex: pHash.hex,
                ownerLabel: item.sellerHandle,
                liveness: {
                  score: 98.7,
                  method: "Live Seller Photo",
                  screenCheckPassed: true,
                },
              }),
            });

            if (!createRes.ok) return item;
            const createData = await createRes.json();
            if (createData.trace) pushTrace(createData.trace);

            let proof = createData.proof as PublicProofRecord;

            if (
              item.initialMode === "sahfee_stolen_demo" &&
              proof.status !== "reported_stolen"
            ) {
              const patchRes = await fetch(
                `/api/sahfee/proofs/${encodeURIComponent(proof.proofId)}`,
                {
                  method: "PATCH",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({ action: "report_stolen" }),
                }
              );
              if (patchRes.ok) {
                const patchData = await patchRes.json();
                if (patchData.trace) pushTrace(patchData.trace);
                proof = patchData.proof as PublicProofRecord;
              }
            }

            return {
              ...item,
              proof,
              proofUrl: createData.proofUrl,
              selfVerifyingImageDataUrl:
                createData.selfVerifyingImageDataUrl || jpegDataUrl,
            };
          } catch {
            return item;
          }
        })
      );

      setListings(synced);
    } finally {
      setSyncing(false);
    }
  }, [pushTrace]);

  const handleManualResync = useCallback(() => {
    setSyncing(true);
    setVerifiedListingId(null);
    setScamTested(false);
    setHandoverDone(false);
    setManualTourStep(null);
    setTourDismissed(false);
    void runCatalogSync();
  }, [runCatalogSync]);

  useEffect(() => {
    void runCatalogSync();
  }, [runCatalogSync]);

  const filteredListings = useMemo(() => {
    return listings.filter((item) => {
      if (category !== "All" && item.category !== category) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const hay = `${item.title} ${item.subtitle} ${item.sellerHandle} ${item.location}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [listings, category, searchQuery]);

  const selectedListing = useMemo(
    () => listings.find((l) => l.id === selectedListingId) || null,
    [listings, selectedListingId]
  );

  const firstVerifiedListing = useMemo(
    () =>
      listings.find((l) => l.proof && l.proof.status !== "reported_stolen") ||
      listings[0],
    [listings]
  );

  const activeTargetId = verifiedListingId || firstVerifiedListing?.id;

  const computedTourStep: TourStep = handoverDone
    ? "done"
    : scamTested
      ? 3
      : verifiedListingId
        ? 2
        : 1;
  const activeStep: TourStep = manualTourStep ?? computedTourStep;

  const handleProofUpdated = (listingId: string, updatedProof: PublicProofRecord) => {
    setListings((prev) =>
      prev.map((item) =>
        item.id === listingId ? { ...item, proof: updatedProof } : item
      )
    );
  };

  const handleListingPublished = (newListing: MarketplaceListing) => {
    setListings((prev) => [newListing, ...prev]);
    setCategory("All");
  };

  const openListing = (id: string, focus: "verify" | "handover" = "verify") => {
    setModalInitialFocus(focus);
    setSelectedListingId(id);
  };

  const openSellModal = (tab: SellModalTab, targetId?: string) => {
    setSellModalTab(tab);
    setScamTargetId(targetId || activeTargetId);
    setSellModalOpen(true);
  };

  const firstVerifiedProofId =
    firstVerifiedListing?.proof?.proofId || "shf_8f2a9c41";
  const webUrl = health?.webUrl || "https://sahfee.tech";

  return (
    <div className="flex min-h-screen flex-col bg-[#fafaf9] text-slate-900">
      {/* Single calm marketplace header */}
      <header className="sticky top-0 z-30 border-b border-slate-200/80 bg-white/95 backdrop-blur-md">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-3.5 sm:px-6">
          {/* Clean Brand */}
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-slate-950 text-sm font-black text-white">
              K
            </div>
            <span className="text-lg font-bold tracking-tight text-slate-950">
              Kova
            </span>
            <a
              href={webUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="hidden rounded-full border border-slate-200 bg-slate-50 px-2.5 py-0.5 text-[11px] font-medium text-slate-600 transition hover:border-slate-300 hover:text-slate-950 sm:inline-flex"
            >
              Sahfee Demo
            </a>
          </div>

          {/* Minimal search */}
          <div className="hidden max-w-sm flex-1 md:block">
            <div className="relative">
              <Search
                className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
                aria-hidden="true"
              />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search laptops, cameras, watches…"
                className="w-full rounded-full border border-slate-200 bg-slate-50/80 py-1.5 pl-10 pr-4 text-xs text-slate-900 placeholder:text-slate-400 focus:border-slate-400 focus:bg-white focus:outline-none"
              />
            </div>
          </div>

          {/* Quiet right controls: Developers + single primary CTA */}
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setInspectorOpen(true)}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 transition hover:text-slate-950"
            >
              <Code2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">Developers</span>
              {traces.length > 0 && (
                <span className="rounded-full bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] text-slate-600">
                  {traces.length}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => openSellModal("post")}
              className="inline-flex items-center gap-1.5 rounded-full bg-slate-950 px-4 py-2 text-xs font-semibold text-white transition hover:bg-slate-800"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Sell Item</span>
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 sm:px-6">
        {/* Sequential Reveal: One calm, focused prompt at a time */}
        {!tourDismissed && (
          <section
            aria-label="Interactive Sahfee walkthrough"
            className="mb-8 rounded-2xl border border-slate-200/90 bg-white px-5 py-4 shadow-xs sm:px-6"
          >
            <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0 flex-1">
                {/* Step progress dots */}
                <div className="flex items-center gap-2 text-[11px] font-semibold">
                  {([1, 2, 3] as const).map((n) => {
                    const completed =
                      (n === 1 && Boolean(verifiedListingId)) ||
                      (n === 2 && scamTested) ||
                      (n === 3 && handoverDone);
                    const isCurrent = activeStep === n;
                    return (
                      <button
                        key={n}
                        type="button"
                        onClick={() => setManualTourStep(n)}
                        className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 transition ${
                          isCurrent
                            ? "bg-slate-950 text-white"
                            : completed
                              ? "bg-emerald-50 text-emerald-700"
                              : "bg-slate-100 text-slate-500 hover:bg-slate-200"
                        }`}
                      >
                        {completed ? (
                          <Check className="h-3 w-3" aria-hidden="true" />
                        ) : (
                          <span>{n}</span>
                        )}
                        <span className="hidden sm:inline">
                          {n === 1 ? "Verify" : n === 2 ? "Catch Scam" : "Handover"}
                        </span>
                      </button>
                    );
                  })}
                  <span className="text-slate-400">·</span>
                  <span className="font-normal text-slate-500">
                    {activeStep === "done"
                      ? "All 3 steps complete"
                      : `Step ${activeStep} of 3`}
                  </span>
                </div>

                {/* Single crisp prompt for the current step */}
                <p className="mt-2 text-sm text-slate-700">
                  {activeStep === 1 && (
                    <>
                      <strong className="text-slate-950">
                        Never trust a badge on a photo.
                      </strong>{" "}
                      Tap any item below to verify the invisible live proof tucked
                      inside its clean photo.
                    </>
                  )}
                  {activeStep === 2 && (
                    <>
                      <strong className="text-slate-950">
                        Photo verified!
                      </strong>{" "}
                      Now watch what happens if a scammer screenshots and crops
                      that photo to post a fake listing.
                    </>
                  )}
                  {activeStep === 3 && (
                    <>
                      <strong className="text-slate-950">
                        Scam blocked automatically.
                      </strong>{" "}
                      Finally, see how ownership transfers safely when an item
                      ships via a third-party courier.
                    </>
                  )}
                  {activeStep === "done" && (
                    <>
                      <strong className="text-slate-950">
                        That&apos;s Sahfee end-to-end:
                      </strong>{" "}
                      clean photos, automatic scam blocking, and safe courier
                      handover. Feel free to keep exploring.
                    </>
                  )}
                </p>
              </div>

              {/* Single clear step CTA */}
              <div className="flex shrink-0 items-center gap-2">
                {activeStep === 1 && firstVerifiedListing && (
                  <button
                    type="button"
                    onClick={() => openListing(firstVerifiedListing.id, "verify")}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-emerald-700"
                  >
                    <span>Inspect MacBook</span>
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                )}

                {activeStep === 2 && (
                  <button
                    type="button"
                    onClick={() => openSellModal("scam", activeTargetId)}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-red-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-red-700"
                  >
                    <span>Try Stolen Repost</span>
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                )}

                {activeStep === 3 && activeTargetId && (
                  <button
                    type="button"
                    onClick={() => openListing(activeTargetId, "handover")}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-slate-950 px-4 py-2 text-xs font-semibold text-white transition hover:bg-slate-800"
                  >
                    <span>Try Courier Handover</span>
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                )}

                {activeStep === "done" && (
                  <a
                    href={`${webUrl}/enterprise#pilot-form`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-emerald-700"
                  >
                    <span>Add Sahfee to Your Site</span>
                    <ArrowUpRight className="h-3.5 w-3.5" />
                  </a>
                )}

                <button
                  type="button"
                  onClick={() => setTourDismissed(true)}
                  className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
                  aria-label="Hide walkthrough bar"
                  title="Hide walkthrough"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>
          </section>
        )}

        {/* Quiet category bar */}
        <section className="flex items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5">
            {CATEGORIES.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setCategory(cat)}
                className={`rounded-full px-3.5 py-1.5 text-xs font-medium transition ${
                  category === cat
                    ? "bg-slate-950 text-white"
                    : "text-slate-600 hover:bg-slate-200/70 hover:text-slate-950"
                }`}
              >
                {cat}
              </button>
            ))}
          </div>

          {tourDismissed && (
            <button
              type="button"
              onClick={() => setTourDismissed(false)}
              className="text-xs font-medium text-emerald-700 hover:underline"
            >
              Show walkthrough
            </button>
          )}
        </section>

        {/* Clean, spacious product grid */}
        <section className="mt-6">
          {syncing && listings.every((l) => !l.proof) ? (
            <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
              {INITIAL_CATALOG.map((item) => (
                <div
                  key={item.id}
                  className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white p-4"
                >
                  <div className="aspect-[4/3] w-full animate-pulse rounded-xl bg-slate-100" />
                  <div className="mt-4 h-4 w-3/4 animate-pulse rounded bg-slate-100" />
                  <div className="mt-2 h-3 w-1/2 animate-pulse rounded bg-slate-100" />
                </div>
              ))}
            </div>
          ) : filteredListings.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-12 text-center">
              <p className="text-sm font-semibold text-slate-800">
                No items match your search
              </p>
              <button
                type="button"
                onClick={() => {
                  setCategory("All");
                  setSearchQuery("");
                }}
                className="mt-3 rounded-full bg-slate-950 px-4 py-2 text-xs font-semibold text-white"
              >
                Show all items
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
              {filteredListings.map((listing) => (
                <ListingCard
                  key={listing.id}
                  listing={listing}
                  onInspect={(l) => openListing(l.id, "verify")}
                />
              ))}
            </div>
          )}
        </section>
      </main>

      {/* Quiet, understated utility footer */}
      <footer className="mt-14 border-t border-slate-200/80 bg-white">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-4 py-5 text-xs text-slate-500 sm:px-6">
          <div className="flex items-center gap-2">
            <span
              className={`h-2 w-2 rounded-full ${
                health?.mode === "live" ? "bg-emerald-500" : "bg-amber-400"
              }`}
              aria-hidden="true"
            />
            <span>
              Kova sample storefront powered by{" "}
              <a
                href={webUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="font-semibold text-slate-800 hover:underline"
              >
                Sahfee
              </a>
              {health?.mode === "live" ? " (Live API)" : " (Demo Mode)"}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-4">
            <button
              type="button"
              onClick={() => openSellModal("verify")}
              className="font-medium text-slate-600 hover:text-slate-950"
            >
              Check Any Photo
            </button>
            <button
              type="button"
              onClick={handleManualResync}
              disabled={syncing}
              className="inline-flex items-center gap-1 font-medium text-slate-600 hover:text-slate-950 disabled:opacity-50"
            >
              <RefreshCw
                className={`h-3 w-3 ${syncing ? "animate-spin" : ""}`}
                aria-hidden="true"
              />
              <span>Reset Demo</span>
            </button>
            <button
              type="button"
              onClick={() => setInspectorOpen(true)}
              className="font-medium text-slate-600 hover:text-slate-950"
            >
              For Developers ({traces.length})
            </button>
            <a
              href={`${webUrl}/enterprise#pilot-form`}
              target="_blank"
              rel="noopener noreferrer"
              className="font-semibold text-emerald-700 hover:text-emerald-800"
            >
              Add Sahfee to Your Site ↗
            </a>
          </div>
        </div>
      </footer>

      {/* Focused Modals & Optional Developer Drawer */}
      {selectedListing && (
        <ListingDetailModal
          key={`${selectedListing.id}-${modalInitialFocus}`}
          listing={selectedListing}
          initialFocus={modalInitialFocus}
          onClose={() => setSelectedListingId(null)}
          keySet={keySet}
          onProofUpdated={handleProofUpdated}
          onTrace={pushTrace}
          onVerifiedStepComplete={(id) => {
            setVerifiedListingId(id);
            setManualTourStep(null);
          }}
          onHandoverStepComplete={() => {
            setHandoverDone(true);
            setManualTourStep(null);
          }}
          onTestScam={(l) => openSellModal("scam", l.id)}
        />
      )}

      {sellModalOpen && (
        <SellVerifyModal
          key={`${sellModalTab}-${scamTargetId ?? "default"}`}
          open={sellModalOpen}
          initialTab={sellModalTab}
          initialScamTargetId={scamTargetId}
          listings={listings}
          onClose={() => setSellModalOpen(false)}
          onListingPublished={handleListingPublished}
          onScamCaughtStepComplete={() => {
            setScamTested(true);
            setManualTourStep(null);
          }}
          onProceedToHandover={(id) => openListing(id, "handover")}
          onTrace={pushTrace}
        />
      )}

      <IntegrationInspectorDrawer
        open={inspectorOpen}
        onClose={() => setInspectorOpen(false)}
        traces={traces}
        onClearTraces={() => setTraces([])}
        health={health}
        sampleProofId={firstVerifiedProofId}
      />
    </div>
  );
}
