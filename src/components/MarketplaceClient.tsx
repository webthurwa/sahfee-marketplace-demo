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
import { resetBrowserSahfeeState, sahfeeFetch } from "@/lib/sahfee/browserClient";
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
        sahfeeFetch("/api/sahfee/health", { cache: "no-store" }),
        sahfeeFetch("/api/sahfee/keys", { cache: "no-store" }),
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

            const createRes = await sahfeeFetch("/api/sahfee/proofs", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                itemTitle: item.title,
                imageDataUrl: jpegDataUrl,
                pHashHex: pHash.hex,
                ownerLabel: item.sellerHandle,
                privacyMode: "hash_only",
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
              const patchRes = await sahfeeFetch(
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
    resetBrowserSahfeeState();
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
  const webUrl = health?.webUrl || "https://webthurwa.github.io/sahfee-web";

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
        {/* Sequential Reveal: High-contrast dark guide strip above the light store */}
        {!tourDismissed && (
          <section
            aria-label="Interactive 3-step Sahfee demo guide"
            className="mb-8 overflow-hidden rounded-2xl bg-slate-950 p-5 text-white shadow-md sm:p-6"
          >
            {/* Top label + progress + dismiss */}
            <div className="flex items-center justify-between gap-3">
              <div className="inline-flex items-center gap-2 text-[11px] font-bold uppercase tracking-wider text-emerald-400">
                <span
                  className="h-2 w-2 rounded-full bg-emerald-400 animate-pulse-soft"
                  aria-hidden="true"
                />
                <span>Start Here · Try Sahfee in 3 Quick Steps</span>
              </div>

              <div className="flex items-center gap-3">
                <span className="text-[11px] font-medium text-zinc-400">
                  {[Boolean(verifiedListingId), scamTested, handoverDone].filter(
                    Boolean
                  ).length}
                  /3 completed
                </span>
                <button
                  type="button"
                  onClick={() => setTourDismissed(true)}
                  className="rounded-lg p-1 text-zinc-400 transition hover:bg-white/10 hover:text-white"
                  aria-label="Hide walkthrough bar"
                  title="Hide guide"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            {/* Clearly clickable 3-step selector */}
            <div className="mt-3.5 flex flex-wrap items-center gap-2">
              {(
                [
                  { n: 1 as const, label: "1. Verify a Photo", done: Boolean(verifiedListingId) },
                  { n: 2 as const, label: "2. Catch a Scammer", done: scamTested },
                  { n: 3 as const, label: "3. Courier Handover", done: handoverDone },
                ] as const
              ).map((step, idx) => {
                const isCurrent = activeStep === step.n;
                return (
                  <React.Fragment key={step.n}>
                    <button
                      type="button"
                      onClick={() => setManualTourStep(step.n)}
                      className={`inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-semibold transition ${
                        isCurrent
                          ? "border-white bg-white text-slate-950 shadow-xs"
                          : step.done
                            ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25"
                            : "border-white/15 bg-white/5 text-zinc-200 hover:border-white/30 hover:bg-white/10 hover:text-white"
                      }`}
                    >
                      {step.done && (
                        <Check
                          className={`h-3.5 w-3.5 ${
                            isCurrent ? "text-emerald-600" : "text-emerald-400"
                          }`}
                          aria-hidden="true"
                        />
                      )}
                      <span>{step.label}</span>
                    </button>
                    {idx < 2 && (
                      <ArrowRight
                        className="hidden h-3.5 w-3.5 text-zinc-600 sm:block"
                        aria-hidden="true"
                      />
                    )}
                  </React.Fragment>
                );
              })}
            </div>

            {/* Current step explanation + unmistakable emerald CTA */}
            <div className="mt-4 flex flex-col gap-3 border-t border-white/10 pt-4 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-sm leading-relaxed text-zinc-300">
                {activeStep === 1 && (
                  <>
                    <strong className="text-white">
                      Sahfee never puts badges on photos.
                    </strong>{" "}
                    Click the button on the right (or tap any item below) to
                    verify the hidden live proof inside a clean listing photo.
                  </>
                )}
                {activeStep === 2 && (
                  <>
                    <strong className="text-white">
                      {verifiedListingId
                        ? "Photo verified! Next:"
                        : "Test scammer protection:"}
                    </strong>{" "}
                    Watch what happens when a scammer screenshots and crops a
                    real listing photo to post a fake deal.
                  </>
                )}
                {activeStep === 3 && (
                  <>
                    <strong className="text-white">
                      {scamTested
                        ? "Scam blocked! Final step:"
                        : "Test safe delivery handover:"}
                    </strong>{" "}
                    See how ownership locks In Transit and transfers safely when
                    an item is delivered by a third-party courier.
                  </>
                )}
                {activeStep === "done" && (
                  <>
                    <strong className="text-white">
                      All 3 steps complete!
                    </strong>{" "}
                    You&apos;ve seen live photo verification, automatic scam
                    blocking, and courier handover. Feel free to keep exploring.
                  </>
                )}
              </p>

              <div className="shrink-0">
                {activeStep === 1 && firstVerifiedListing && (
                  <button
                    type="button"
                    onClick={() => openListing(firstVerifiedListing.id, "verify")}
                    className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-500 px-5 py-2.5 text-xs font-bold text-slate-950 transition hover:bg-emerald-400 sm:w-auto"
                  >
                    <span>Start Step 1: Verify a Photo</span>
                    <ArrowRight className="h-4 w-4" />
                  </button>
                )}

                {activeStep === 2 && (
                  <button
                    type="button"
                    onClick={() => openSellModal("scam", activeTargetId)}
                    className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-500 px-5 py-2.5 text-xs font-bold text-slate-950 transition hover:bg-emerald-400 sm:w-auto"
                  >
                    <span>Run Step 2: Catch a Scammer</span>
                    <ArrowRight className="h-4 w-4" />
                  </button>
                )}

                {activeStep === 3 && activeTargetId && (
                  <button
                    type="button"
                    onClick={() => openListing(activeTargetId, "handover")}
                    className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-500 px-5 py-2.5 text-xs font-bold text-slate-950 transition hover:bg-emerald-400 sm:w-auto"
                  >
                    <span>Run Step 3: Courier Handover</span>
                    <ArrowRight className="h-4 w-4" />
                  </button>
                )}

                {activeStep === "done" && (
                  <a
                    href={`${webUrl}/enterprise#pilot-form`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-500 px-5 py-2.5 text-xs font-bold text-slate-950 transition hover:bg-emerald-400 sm:w-auto"
                  >
                    <span>Add Sahfee to Your Site</span>
                    <ArrowUpRight className="h-4 w-4" />
                  </a>
                )}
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
