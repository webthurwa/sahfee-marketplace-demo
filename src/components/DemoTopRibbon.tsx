"use client";

import React from "react";
import {
  ArrowUpRight,
  Code2,
  RefreshCw,
  ShieldCheck,
} from "lucide-react";
import type { SahfeeHealthStatus } from "@/lib/sahfee/types";

interface DemoTopRibbonProps {
  health: SahfeeHealthStatus | null;
  traceCount: number;
  inspectorOpen: boolean;
  onToggleInspector: () => void;
  onResync: () => void;
  syncing: boolean;
}

export function DemoTopRibbon({
  health,
  traceCount,
  inspectorOpen,
  onToggleInspector,
  onResync,
  syncing,
}: DemoTopRibbonProps) {
  const isLive = health?.mode === "live";
  const webUrl = health?.webUrl || "https://webthurwa.github.io/sahfee-web";

  return (
    <div className="border-b border-zinc-800 bg-zinc-950 text-zinc-200">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-2 px-4 py-2 text-xs sm:px-6">
        <div className="flex flex-wrap items-center gap-2.5">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-0.5 font-semibold text-emerald-300">
            <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Interactive Sahfee Demo</span>
          </span>

          <span className="hidden text-zinc-300 md:inline">
            A sample shopping site showing how Sahfee stops photo scams—without storing your photos
          </span>

          <span
            className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${
              health === null
                ? "border-zinc-700 bg-zinc-900 text-zinc-400"
                : isLive
                  ? "border-emerald-500/35 bg-emerald-950/60 text-emerald-300"
                  : "border-amber-500/35 bg-amber-950/60 text-amber-200"
            }`}
            title={
              isLive
                ? `Connected live to ${health?.apiBaseUrl}`
                : "Running built-in demo protection while live server is offline"
            }
          >
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                health === null
                  ? "bg-zinc-500 animate-pulse-soft"
                  : isLive
                    ? "bg-emerald-400"
                    : "bg-amber-400"
              }`}
              aria-hidden="true"
            />
            {health === null ? (
              <span>Starting demo…</span>
            ) : isLive ? (
              <span>Connected to Sahfee</span>
            ) : (
              <span>Demo Mode Ready</span>
            )}
          </span>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onResync}
            disabled={syncing}
            className="inline-flex items-center gap-1 rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 py-1 font-medium text-zinc-300 transition hover:border-zinc-700 hover:text-white disabled:opacity-50"
            title="Reset all demo listings back to their starting state"
          >
            <RefreshCw
              className={`h-3 w-3 ${syncing ? "animate-spin" : ""}`}
              aria-hidden="true"
            />
            <span className="hidden sm:inline">{syncing ? "Resetting…" : "Reset Demo"}</span>
          </button>

          <button
            type="button"
            onClick={onToggleInspector}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 font-semibold transition ${
              inspectorOpen
                ? "border-emerald-500/50 bg-emerald-500 text-zinc-950"
                : "border-zinc-700 bg-zinc-900 text-zinc-200 hover:border-emerald-500/40 hover:text-emerald-300"
            }`}
            title="Optional view for engineers: see live API requests and code snippets"
          >
            <Code2 className="h-3.5 w-3.5" aria-hidden="true" />
            <span>For Developers</span>
            {traceCount > 0 && (
              <span
                className={`rounded-full px-1.5 py-0.2 font-mono text-[10px] ${
                  inspectorOpen
                    ? "bg-zinc-950/20 text-zinc-950"
                    : "bg-zinc-800 text-emerald-300"
                }`}
              >
                {traceCount}
              </span>
            )}
          </button>

          <a
            href={webUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 rounded-lg bg-white px-2.5 py-1 font-semibold text-zinc-950 transition hover:bg-zinc-200"
          >
            <span>Learn About Sahfee</span>
            <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
          </a>
        </div>
      </div>
    </div>
  );
}
