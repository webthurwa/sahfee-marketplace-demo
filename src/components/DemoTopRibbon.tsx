"use client";

import React from "react";
import {
  Activity,
  ArrowUpRight,
  Code2,
  RefreshCw,
  ShieldCheck,
  Terminal,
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
  const webUrl = health?.webUrl || "https://sahfee.tech";

  return (
    <div className="border-b border-zinc-800 bg-zinc-950 text-zinc-200">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-2 px-4 py-2 text-xs sm:px-6">
        <div className="flex flex-wrap items-center gap-2.5">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-0.5 font-semibold text-emerald-300">
            <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Sahfee Reference Marketplace</span>
          </span>

          <span className="hidden text-zinc-400 md:inline">
            Fictional P2P electronics storefront demonstrating live Sahfee API integration
          </span>

          <span
            className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 font-mono text-[11px] ${
              health === null
                ? "border-zinc-700 bg-zinc-900 text-zinc-400"
                : isLive
                  ? "border-emerald-500/35 bg-emerald-950/60 text-emerald-300"
                  : "border-amber-500/35 bg-amber-950/60 text-amber-200"
            }`}
            title={
              health?.reason ||
              `Connected to ${health?.apiBaseUrl || "https://app.sahfee.tech"}`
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
              <span>Checking app.sahfee.tech…</span>
            ) : isLive ? (
              <span>
                Live API: {health.apiBaseUrl.replace(/^https?:\/\//, "")} ·{" "}
                {health.latencyMs}ms
              </span>
            ) : (
              <span>
                Local Protocol Fallback ({health.apiBaseUrl.replace(/^https?:\/\//, "")} offline)
              </span>
            )}
          </span>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onResync}
            disabled={syncing}
            className="inline-flex items-center gap-1 rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 py-1 font-medium text-zinc-300 transition hover:border-zinc-700 hover:text-white disabled:opacity-50"
            title="Re-register demo catalog photos against the configured Sahfee API"
          >
            <RefreshCw
              className={`h-3 w-3 ${syncing ? "animate-spin" : ""}`}
              aria-hidden="true"
            />
            <span className="hidden sm:inline">{syncing ? "Syncing…" : "Re-sync"}</span>
          </button>

          <button
            type="button"
            onClick={onToggleInspector}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 font-semibold transition ${
              inspectorOpen
                ? "border-emerald-500/50 bg-emerald-500 text-zinc-950"
                : "border-zinc-700 bg-zinc-900 text-zinc-100 hover:border-emerald-500/40 hover:text-emerald-300"
            }`}
          >
            <Terminal className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Dev Inspector</span>
            <span
              className={`rounded-full px-1.5 py-0.2 font-mono text-[10px] ${
                inspectorOpen
                  ? "bg-zinc-950/20 text-zinc-950"
                  : "bg-zinc-800 text-emerald-300"
              }`}
            >
              {traceCount}
            </span>
          </button>

          <a
            href={`${webUrl}/developers`}
            target="_blank"
            rel="noopener noreferrer"
            className="hidden items-center gap-1 rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 py-1 font-medium text-zinc-300 transition hover:border-zinc-700 hover:text-white sm:inline-flex"
          >
            <Code2 className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Docs</span>
          </a>

          <a
            href={`${webUrl}/enterprise`}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 rounded-lg bg-white px-2.5 py-1 font-semibold text-zinc-950 transition hover:bg-zinc-200"
          >
            <Activity className="h-3 w-3 text-emerald-600" aria-hidden="true" />
            <span>sahfee.tech</span>
            <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
          </a>
        </div>
      </div>
    </div>
  );
}
