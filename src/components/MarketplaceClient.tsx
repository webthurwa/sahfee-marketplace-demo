"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowRightLeft,
  CheckCircle2,
  Code2,
  Plus,
  Search,
  ShieldCheck,
  Sparkles,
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
import { DemoTopRibbon } from "./DemoTopRibbon";
import { ListingCard } from "./ListingCard";
import { ListingDetailModal } from "./ListingDetailModal";
import { SellVerifyModal, type SellModalTab } from "./SellVerifyModal";
import { IntegrationInspectorDrawer } from "./IntegrationInspectorDrawer";

export function MarketplaceClient() {
  const [health, setHealth] = useState<SahfeeHealthStatus | null>(null);
  const [keySet, setKeySet] = useState<SahfeeKeySet | null>(null);
  const [listings, setListings] = useState<MarketplaceListing[]>(INITIAL_CATALOG);
  const [syncing, setSyncing] = useState(true);
  const [badgeRefreshKey, setBadgeRefreshKey] = useState(0);

  // Filters
  const [category, setCategory] = useState<ListingCategory>("All");
  const [searchQuery, setSearchQuery] = useState("");
  const [verifiedOnly, setVerifiedOnly] = useState(false);

  // Modals & Inspector
  const [selectedListingId, setSelectedListingId] = useState<string | null>(null);
  const [sellModalOpen, setSellModalOpen] = useState(false);
  const [sellModalTab, setSellModalTab] = useState<SellModalTab>("scam");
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
      setBadgeRefreshKey((k) => k + 1);
    } finally {
      setSyncing(false);
    }
  }, [pushTrace]);

  const handleManualResync = useCallback(() => {
    setSyncing(true);
    void runCatalogSync();
  }, [runCatalogSync]);

  useEffect(() => {
    void runCatalogSync();
  }, [runCatalogSync]);

  const filteredListings = useMemo(() => {
    return listings.filter((item) => {
      if (category !== "All" && item.category !== category) return false;
      if (verifiedOnly && (!item.proof || item.proof.status === "reported_stolen")) {
        return false;
      }
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const hay = `${item.title} ${item.subtitle} ${item.sellerHandle} ${item.location} ${item.proof?.proofId || ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [listings, category, verifiedOnly, searchQuery]);

  const selectedListing = useMemo(
    () => listings.find((l) => l.id === selectedListingId) || null,
    [listings, selectedListingId]
  );

  const handleProofUpdated = (listingId: string, updatedProof: PublicProofRecord) => {
    setListings((prev) =>
      prev.map((item) =>
        item.id === listingId ? { ...item, proof: updatedProof } : item
      )
    );
    setBadgeRefreshKey((k) => k + 1);
  };

  const handleListingPublished = (newListing: MarketplaceListing) => {
    setListings((prev) => [newListing, ...prev]);
    setBadgeRefreshKey((k) => k + 1);
    setCategory("All");
  };

  const openSellLab = (tab: SellModalTab, targetId?: string) => {
    setSellModalTab(tab);
    setScamTargetId(targetId);
    setSellModalOpen(true);
  };

  const badgeApiBase =
    health?.mode === "live" ? health.apiBaseUrl : "/api/sahfee";
  const badgeLinkBase = health?.apiBaseUrl || "https://app.sahfee.tech";

  const verifiedCount = listings.filter(
    (l) => l.proof && l.proof.status !== "reported_stolen"
  ).length;
  const firstVerifiedListing = listings.find(
    (l) => l.proof && l.proof.status !== "reported_stolen"
  );
  const firstVerifiedProofId = firstVerifiedListing?.proof?.proofId || "shf_8f2a9c41";

  return (
    <div className="min-h-screen bg-[#fafaf9] text-slate-900">
      {/* Slim demo ribbon */}
      <DemoTopRibbon
        health={health}
        traceCount={traces.length}
        inspectorOpen={inspectorOpen}
        onToggleInspector={() => setInspectorOpen((v) => !v)}
        onResync={handleManualResync}
        syncing={syncing}
      />

      {/* Marketplace Header */}
      <header className="sticky top-0 z-30 border-b border-slate-200/80 bg-white/95 backdrop-blur-md">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3.5 sm:px-6">
          {/* Fictional Marketplace Brand */}
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-slate-950 font-black text-white shadow-xs">
              K
              <span className="ml-0.5 h-1.5 w-1.5 rounded-full bg-emerald-400" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-lg font-extrabold tracking-tight text-slate-950">
                  Kova
                </span>
                <span className="rounded-md bg-emerald-50 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-emerald-700 ring-1 ring-emerald-200">
                  Protected by Sahfee
                </span>
              </div>
              <p className="hidden text-[11px] text-slate-500 sm:block">
                Buy &amp; sell phones, laptops, cameras &amp; watches safely
              </p>
            </div>
          </div>

          {/* Search bar */}
          <div className="order-3 w-full md:order-2 md:max-w-md md:flex-1">
            <div className="relative">
              <Search
                className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
                aria-hidden="true"
              />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search laptops, cameras, watches, phones…"
                className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2 pl-10 pr-4 text-xs font-medium text-slate-900 placeholder:text-slate-400 focus:border-emerald-500 focus:bg-white focus:outline-none"
              />
            </div>
          </div>

          {/* Primary actions */}
          <div className="order-2 flex items-center gap-2 md:order-3">
            <button
              type="button"
              onClick={() => openSellLab("scam")}
              className="inline-flex items-center gap-1.5 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-bold text-red-700 transition hover:bg-red-100"
            >
              <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Test a Fake Post</span>
            </button>

            <button
              type="button"
              onClick={() => openSellLab("post")}
              className="inline-flex items-center gap-1.5 rounded-xl bg-slate-950 px-3.5 py-2 text-xs font-bold text-white shadow-xs transition hover:bg-slate-800"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Sell an Item</span>
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-4 py-7 sm:px-6 sm:py-9">
        {/* Friendly Plain-English Hero */}
        <section className="overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-xs">
          <div className="grid grid-cols-1 gap-6 p-6 lg:grid-cols-12 lg:items-center sm:p-8">
            <div className="lg:col-span-7">
              <div className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-xs font-bold text-emerald-800">
                <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" />
                <span>How Sahfee Protects Online Marketplaces</span>
              </div>
              <h1 className="mt-3 text-2xl font-extrabold tracking-tight text-slate-950 sm:text-4xl">
                Know the seller really has the item — before you send money.
              </h1>
              <p className="mt-2.5 max-w-2xl text-sm leading-relaxed text-slate-600">
                Online scammers steal real photos from other people&apos;s listings to
                trick buyers into sending deposits. This sample store shows how{" "}
                <strong>Sahfee</strong> fixes that: real seller photos get a green
                badge, stolen screenshots get blocked automatically, and ownership
                passes to the buyer with a simple QR code.
              </p>

              <div className="mt-5 flex flex-wrap gap-2.5">
                <button
                  type="button"
                  onClick={() => openSellLab("scam", firstVerifiedListing?.id)}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-red-600 px-4 py-2.5 text-xs font-bold text-white shadow-xs transition hover:bg-red-700"
                >
                  <AlertTriangle className="h-4 w-4" />
                  <span>Watch a Scammer Get Blocked</span>
                </button>
                <button
                  type="button"
                  onClick={() => openSellLab("post")}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2.5 text-xs font-bold text-white shadow-xs transition hover:bg-emerald-700"
                >
                  <Plus className="h-4 w-4" />
                  <span>Try Posting Your Own Photo</span>
                </button>
                <button
                  type="button"
                  onClick={() => openSellLab("verify")}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-xs font-bold text-slate-800 transition hover:bg-slate-50"
                >
                  <Search className="h-4 w-4" />
                  <span>Check a Photo</span>
                </button>
              </div>
            </div>

            {/* 3 Clickable Everyday Try-It Cards */}
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3 lg:col-span-5 lg:grid-cols-1">
              <button
                type="button"
                onClick={() => {
                  if (firstVerifiedListing) {
                    setSelectedListingId(firstVerifiedListing.id);
                  }
                }}
                className="flex items-start gap-3 rounded-2xl border border-slate-200/90 bg-slate-50/70 p-3.5 text-left transition hover:border-emerald-300 hover:bg-emerald-50/40"
              >
                <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-emerald-200 bg-emerald-50 text-emerald-600">
                  <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                </div>
                <div>
                  <div className="text-xs font-bold text-slate-900">
                    1. Spot Real Photos
                  </div>
                  <p className="mt-0.5 text-[11px] leading-snug text-slate-600">
                    Green badge = seller snapped a live photo of the real item. Click
                    here to inspect one.
                  </p>
                </div>
              </button>

              <button
                type="button"
                onClick={() => openSellLab("scam", firstVerifiedListing?.id)}
                className="flex items-start gap-3 rounded-2xl border border-slate-200/90 bg-slate-50/70 p-3.5 text-left transition hover:border-red-300 hover:bg-red-50/40"
              >
                <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-red-200 bg-red-50 text-red-600">
                  <AlertTriangle className="h-4 w-4" aria-hidden="true" />
                </div>
                <div>
                  <div className="text-xs font-bold text-slate-900">
                    2. Catch Stolen Screenshots
                  </div>
                  <p className="mt-0.5 text-[11px] leading-snug text-slate-600">
                    Even if a scammer crops a photo, Sahfee recognizes it and stops
                    the fake post. Try it now.
                  </p>
                </div>
              </button>

              <button
                type="button"
                onClick={() => {
                  if (firstVerifiedListing) {
                    setSelectedListingId(firstVerifiedListing.id);
                  }
                }}
                className="flex items-start gap-3 rounded-2xl border border-slate-200/90 bg-slate-50/70 p-3.5 text-left transition hover:border-amber-300 hover:bg-amber-50/40"
              >
                <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-amber-200 bg-amber-50 text-amber-600">
                  <ArrowRightLeft className="h-4 w-4" aria-hidden="true" />
                </div>
                <div>
                  <div className="text-xs font-bold text-slate-900">
                    3. Hand Over with a QR Code
                  </div>
                  <p className="mt-0.5 text-[11px] leading-snug text-slate-600">
                    When an item sells, scan a one-time QR code to pass ownership to
                    the new buyer.
                  </p>
                </div>
              </button>
            </div>
          </div>
        </section>

        {/* Category Filter & Verified Toggle Bar */}
        <section className="mt-7 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5">
            {CATEGORIES.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setCategory(cat)}
                className={`rounded-full px-3.5 py-1.5 text-xs font-semibold transition ${
                  category === cat
                    ? "bg-slate-950 text-white"
                    : "border border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:text-slate-950"
                }`}
              >
                {cat}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-3">
            <label className="inline-flex cursor-pointer items-center gap-2 rounded-full border border-slate-200 bg-white px-3.5 py-1.5 text-xs font-semibold text-slate-700 select-none">
              <input
                type="checkbox"
                checked={verifiedOnly}
                onChange={(e) => setVerifiedOnly(e.target.checked)}
                className="h-3.5 w-3.5 accent-emerald-600"
              />
              <span>Show Verified Only ({verifiedCount})</span>
            </label>
          </div>
        </section>

        {/* Listing Grid */}
        <section className="mt-5">
          {syncing && listings.every((l) => !l.proof) ? (
            <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
              {INITIAL_CATALOG.map((item) => (
                <div
                  key={item.id}
                  className="overflow-hidden rounded-2xl border border-slate-200 bg-white p-4"
                >
                  <div className="aspect-[4/3] w-full animate-pulse rounded-xl bg-slate-100" />
                  <div className="mt-4 h-6 w-40 animate-pulse rounded-full bg-slate-100" />
                  <div className="mt-3 h-4 w-3/4 animate-pulse rounded bg-slate-100" />
                  <div className="mt-2 h-6 w-24 animate-pulse rounded bg-slate-100" />
                </div>
              ))}
            </div>
          ) : filteredListings.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-12 text-center">
              <p className="text-sm font-bold text-slate-800">
                No items match your search
              </p>
              <button
                type="button"
                onClick={() => {
                  setCategory("All");
                  setSearchQuery("");
                  setVerifiedOnly(false);
                }}
                className="mt-3 rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white"
              >
                Show all items
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
              {filteredListings.map((listing) => (
                <ListingCard
                  key={listing.id}
                  listing={listing}
                  badgeApiBase={badgeApiBase}
                  badgeLinkBase={badgeLinkBase}
                  badgeRefreshKey={badgeRefreshKey}
                  onInspect={(l) => setSelectedListingId(l.id)}
                  onTestScam={(l) => openSellLab("scam", l.id)}
                />
              ))}
            </div>
          )}
        </section>

        {/* Friendly Footer Callout */}
        <section className="mt-12 rounded-3xl border border-slate-200 bg-slate-950 p-6 text-white sm:p-8">
          <div className="flex flex-col justify-between gap-6 lg:flex-row lg:items-center">
            <div className="max-w-2xl">
              <div className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-emerald-400">
                <Sparkles className="h-3.5 w-3.5" />
                <span>Run a Marketplace or Classifieds Site?</span>
              </div>
              <h2 className="mt-2 text-xl font-extrabold sm:text-2xl">
                Add Sahfee to your site in minutes and stop fake photo scams.
              </h2>
              <p className="mt-2 text-xs leading-relaxed text-zinc-400 sm:text-sm">
                Keep your sellers&apos; photos completely clean with zero ugly
                watermarks, no crypto wallets, and no app downloads required for
                buyers.
              </p>
            </div>
            <div className="flex flex-wrap gap-2.5">
              <button
                type="button"
                onClick={() => setInspectorOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-700 bg-zinc-900 px-4 py-2.5 text-xs font-bold text-white transition hover:border-emerald-500/50"
              >
                <Code2 className="h-4 w-4 text-emerald-400" />
                <span>For Developers</span>
              </button>
              <a
                href={`${health?.webUrl || "https://sahfee.tech"}/enterprise#pilot-form`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-4 py-2.5 text-xs font-bold text-zinc-950 transition hover:bg-emerald-400"
              >
                <span>Bring Sahfee to Your Site</span>
              </a>
            </div>
          </div>
        </section>
      </main>

      {/* Modals & Drawers */}
      {selectedListing && (
        <ListingDetailModal
          key={selectedListing.id}
          listing={selectedListing}
          onClose={() => setSelectedListingId(null)}
          badgeApiBase={badgeApiBase}
          badgeLinkBase={badgeLinkBase}
          badgeRefreshKey={badgeRefreshKey}
          keySet={keySet}
          onProofUpdated={handleProofUpdated}
          onTrace={pushTrace}
          onTestScam={(l) => openSellLab("scam", l.id)}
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
