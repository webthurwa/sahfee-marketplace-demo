"use client";

import React from "react";
import {
  AlertTriangle,
  ArrowRightLeft,
  MapPin,
  ShieldAlert,
  ShieldOff,
  Star,
} from "lucide-react";
import type { MarketplaceListing } from "@/lib/catalog";
import { SahfeeBadgeElement } from "./SahfeeBadgeElement";

interface ListingCardProps {
  listing: MarketplaceListing;
  badgeApiBase: string;
  badgeLinkBase: string;
  badgeRefreshKey: number;
  onInspect: (listing: MarketplaceListing) => void;
  onTestScam: (listing: MarketplaceListing) => void;
}

export function ListingCard({
  listing,
  badgeApiBase,
  badgeLinkBase,
  badgeRefreshKey,
  onInspect,
  onTestScam,
}: ListingCardProps) {
  const status = listing.proof?.status;
  const isStolen = status === "reported_stolen";
  const isTransferred = status === "transferred";
  const hasProof = Boolean(listing.proof?.proofId);
  const savings = Math.max(0, listing.retailPriceUsd - listing.priceUsd);
  const displaySeller = listing.proof?.ownerLabel || listing.sellerHandle;

  return (
    <article
      className={`group flex flex-col overflow-hidden rounded-2xl border bg-white transition duration-200 hover:-translate-y-0.5 hover:shadow-lg ${
        isStolen
          ? "border-red-300 ring-1 ring-red-200"
          : "border-slate-200/90 hover:border-slate-300"
      }`}
    >
      {/* Clean unwatermarked listing photo */}
      <div
        role="button"
        tabIndex={0}
        onClick={() => onInspect(listing)}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            onInspect(listing);
          }
        }}
        className="relative aspect-[4/3] w-full cursor-pointer overflow-hidden bg-slate-100 focus-visible:outline-2 focus-visible:outline-emerald-600"
      >
        <img
          src={listing.selfVerifyingImageDataUrl || listing.imagePath}
          alt={listing.title}
          className={`h-full w-full object-cover transition duration-300 group-hover:scale-[1.02] ${
            isStolen ? "grayscale-[35%] opacity-85" : ""
          }`}
        />

        {/* Condition pill */}
        <div className="absolute left-3 top-3 flex items-center gap-1.5">
          <span className="rounded-full bg-white/95 px-2.5 py-1 text-[11px] font-semibold text-slate-800 shadow-xs backdrop-blur-xs">
            {listing.condition}
          </span>
          {listing.isUserCreated && (
            <span className="rounded-full bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white shadow-xs">
              Live Upload
            </span>
          )}
        </div>

        {/* Status ribbon for stolen or transferred items */}
        {isStolen ? (
          <div className="absolute inset-x-0 bottom-0 flex items-center justify-center gap-1.5 bg-red-600/95 px-3 py-1.5 text-xs font-bold tracking-wide text-white">
            <ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" />
            <span>REPORTED STOLEN — LISTING FROZEN</span>
          </div>
        ) : isTransferred ? (
          <div className="absolute inset-x-0 bottom-0 flex items-center justify-center gap-1.5 bg-amber-500/95 px-3 py-1.5 text-xs font-bold text-slate-950">
            <ArrowRightLeft className="h-3.5 w-3.5" aria-hidden="true" />
            <span>CUSTODY TRANSFERRED TO {displaySeller}</span>
          </div>
        ) : savings > 100 ? (
          <div className="absolute right-3 top-3 rounded-full bg-slate-900/85 px-2.5 py-1 text-[11px] font-semibold text-white backdrop-blur-xs">
            Save ${savings.toLocaleString()}
          </div>
        ) : null}
      </div>

      {/* Card body */}
      <div className="flex flex-1 flex-col p-4">
        {/* Drop-in Sahfee badge row */}
        <div className="mb-3 flex min-h-[34px] flex-wrap items-center justify-between gap-2">
          {hasProof && listing.proof ? (
            <SahfeeBadgeElement
              proofId={listing.proof.proofId}
              apiBase={badgeApiBase}
              linkBase={badgeLinkBase}
              theme="light"
              refreshKey={badgeRefreshKey}
            />
          ) : (
            <span className="inline-flex min-h-[32px] items-center gap-1.5 rounded-full border border-amber-300 bg-amber-50 px-3 py-1 text-xs font-semibold text-amber-800">
              <ShieldOff className="h-3.5 w-3.5 text-amber-600" aria-hidden="true" />
              <span>Unverified Photo</span>
            </span>
          )}

          {hasProof && listing.proof && (
            <span className="font-mono text-[10px] text-slate-400">
              {listing.proof.proofId}
            </span>
          )}
        </div>

        {/* Title & subtitle */}
        <button
          type="button"
          onClick={() => onInspect(listing)}
          className="text-left focus-visible:outline-2 focus-visible:outline-emerald-600"
        >
          <h3 className="line-clamp-1 text-[15px] font-bold tracking-tight text-slate-900 group-hover:text-emerald-700">
            {listing.title}
          </h3>
          <p className="mt-0.5 line-clamp-1 text-xs text-slate-500">
            {listing.subtitle}
          </p>
        </button>

        {/* Price */}
        <div className="mt-3 flex items-baseline gap-2">
          <span
            className={`text-xl font-extrabold tracking-tight ${
              isStolen ? "text-slate-400 line-through" : "text-slate-950"
            }`}
          >
            ${listing.priceUsd.toLocaleString()}
          </span>
          <span className="text-xs text-slate-400 line-through">
            ${listing.retailPriceUsd.toLocaleString()} MSRP
          </span>
        </div>

        {/* Seller & Location */}
        <div className="mt-3 flex items-center justify-between border-t border-slate-100 pt-3 text-xs text-slate-600">
          <div className="flex items-center gap-1.5 truncate">
            <span className="font-semibold text-slate-800">{displaySeller}</span>
            <span className="inline-flex items-center gap-0.5 text-amber-600">
              <Star className="h-3 w-3 fill-amber-400 text-amber-400" aria-hidden="true" />
              {listing.sellerRating.toFixed(2)}
            </span>
          </div>
          <span className="inline-flex shrink-0 items-center gap-1 text-slate-500">
            <MapPin className="h-3 w-3" aria-hidden="true" />
            {listing.location}
          </span>
        </div>

        {/* Action row */}
        <div className="mt-4 flex gap-2 pt-1">
          <button
            type="button"
            onClick={() => onInspect(listing)}
            className={`flex-1 rounded-xl px-3 py-2 text-xs font-semibold transition ${
              isStolen
                ? "border border-red-200 bg-red-50 text-red-700 hover:bg-red-100"
                : "bg-slate-900 text-white hover:bg-slate-800"
            }`}
          >
            {isStolen ? "Inspect Stolen Alert" : "Inspect & Verify"}
          </button>

          {hasProof && !isStolen && (
            <button
              type="button"
              onClick={() => onTestScam(listing)}
              className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700 transition hover:border-red-300 hover:bg-red-50 hover:text-red-700"
              title="Simulate a scammer cropping & reposting this photo without EXIF metadata"
            >
              <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Test Scam</span>
            </button>
          )}
        </div>
      </div>
    </article>
  );
}
