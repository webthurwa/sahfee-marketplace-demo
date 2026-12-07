"use client";

import React from "react";
import { ArrowRightLeft, ShieldAlert, Truck } from "lucide-react";
import type { MarketplaceListing } from "@/lib/catalog";

interface ListingCardProps {
  listing: MarketplaceListing;
  onInspect: (listing: MarketplaceListing) => void;
}

export function ListingCard({ listing, onInspect }: ListingCardProps) {
  const status = listing.proof?.status;
  const isStolen = status === "reported_stolen";
  const isInTransit = status === "in_transit";
  const isTransferred = status === "transferred";
  const isUnchecked = !listing.proof?.proofId;
  const displaySeller = listing.proof?.ownerLabel || listing.sellerHandle;

  return (
    <button
      type="button"
      onClick={() => onInspect(listing)}
      className={`group flex w-full flex-col overflow-hidden rounded-2xl border bg-white text-left transition duration-200 hover:-translate-y-0.5 hover:shadow-md focus-visible:outline-2 focus-visible:outline-emerald-600 ${
        isStolen
          ? "border-red-200 bg-red-50/20"
          : "border-slate-200/80 hover:border-slate-300"
      }`}
    >
      {/* Clean unwatermarked listing photo — zero decorative pills or badges */}
      <div className="relative aspect-[4/3] w-full overflow-hidden bg-slate-100">
        <img
          src={listing.selfVerifyingImageDataUrl || listing.imagePath}
          alt={listing.title}
          className={`h-full w-full object-cover transition duration-300 group-hover:scale-[1.02] ${
            isStolen ? "grayscale-[40%] opacity-80" : ""
          }`}
        />

        {/* Only show status ribbons for exceptional states */}
        {isStolen ? (
          <div className="absolute inset-x-0 bottom-0 flex items-center justify-center gap-1.5 bg-red-600/95 px-3 py-1.5 text-[11px] font-bold tracking-wide text-white">
            <ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" />
            <span>BLOCKED · REPORTED STOLEN</span>
          </div>
        ) : isInTransit ? (
          <div className="absolute inset-x-0 bottom-0 flex items-center justify-center gap-1.5 bg-sky-600/95 px-3 py-1.5 text-[11px] font-bold tracking-wide text-white">
            <Truck className="h-3.5 w-3.5" aria-hidden="true" />
            <span>IN TRANSIT · LOCKED</span>
          </div>
        ) : isTransferred ? (
          <div className="absolute inset-x-0 bottom-0 flex items-center justify-center gap-1.5 bg-amber-500/95 px-3 py-1.5 text-[11px] font-bold text-slate-950">
            <ArrowRightLeft className="h-3.5 w-3.5" aria-hidden="true" />
            <span>SOLD · OWNED BY {displaySeller}</span>
          </div>
        ) : null}
      </div>

      {/* Minimal, calm product card metadata */}
      <div className="flex flex-1 flex-col p-4">
        <div className="flex items-start justify-between gap-3">
          <h3 className="line-clamp-1 text-[15px] font-semibold tracking-tight text-slate-900 group-hover:text-emerald-700">
            {listing.title}
          </h3>
          <span
            className={`shrink-0 text-[15px] font-bold tracking-tight ${
              isStolen ? "text-slate-400 line-through" : "text-slate-950"
            }`}
          >
            ${listing.priceUsd.toLocaleString()}
          </span>
        </div>

        <p className="mt-1 line-clamp-1 text-xs text-slate-500">
          {listing.condition} · {displaySeller} · {listing.location}
        </p>

        {isUnchecked && (
          <p className="mt-2 text-[11px] font-medium text-amber-700">
            Unchecked gallery photo
          </p>
        )}
      </div>
    </button>
  );
}
