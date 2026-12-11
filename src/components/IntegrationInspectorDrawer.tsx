"use client";

import React, { useState } from "react";
import {
  Check,
  ChevronDown,
  ChevronRight,
  Code2,
  Copy,
  Radio,
  Terminal,
  Trash2,
  X,
} from "lucide-react";
import type { SahfeeApiTrace, SahfeeHealthStatus } from "@/lib/sahfee/types";

interface IntegrationInspectorDrawerProps {
  open: boolean;
  onClose: () => void;
  traces: SahfeeApiTrace[];
  onClearTraces: () => void;
  health: SahfeeHealthStatus | null;
  sampleProofId: string;
}

export function IntegrationInspectorDrawer({
  open,
  onClose,
  traces,
  onClearTraces,
  health,
  sampleProofId,
}: IntegrationInspectorDrawerProps) {
  const [tab, setTab] = useState<"wire" | "snippets">("wire");
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  if (!open) return null;

  const apiBase = health?.apiBaseUrl || "https://your-sahfee-server.example.com";

  const copySnippet = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      // ignore clipboard error
    }
  };

  const widgetSnippet = `<script src="${apiBase}/embed.js" defer></script>
<sahfee-badge
  proof-id="${sampleProofId}"
  api-base="${apiBase}"
  theme="light"
></sahfee-badge>`;

  const uploadGateSnippet = `// Server-side listing upload gate (Next.js / Node / Edge)
const res = await fetch("${apiBase}/api/v1/verify", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({
    imageDataUrl,
    pHash: clientComputedPHashHex,
    claimedSeller: currentUser.handle,
  }),
});
const { verdict, match } = await res.json();

if (verdict === "stolen_or_reused" || verdict === "reported_stolen") {
  return Response.json({ blocked: true, match }, { status: 403 });
}`;

  const qrHandoffSnippet = `// Cross-device QR handoff (works in any phone browser via handoffUrl + native Android deepLinkUrl)
const res = await fetch("${apiBase}/api/v1/sessions", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({
    itemTitle: listing.title,
    ownerLabel: currentUser.handle,
    marketplaceName: "Kova",
    pendingPhotos: [{ pHashHex: clientComputedPHashHex }],
  }),
});
const { session, handoffUrl, deepLinkUrl } = await res.json();
// Render handoffUrl as a QR code (opens web Live Anchor on iOS/Android); poll GET /api/v1/sessions/\${session.sessionId}`;

  const offlineVerifySnippet = `import { extractProofFromJpeg, verifyProofOffline } from "@sahfee/sdk";

const { keys } = await fetch("${apiBase}/.well-known/sahfee-keys.json").then(r => r.json());
const embedded = extractProofFromJpeg(jpegBytes);
const isValid = embedded ? await verifyProofOffline(embedded, keys[0]) : false;`;

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-zinc-950/60 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label="Sahfee Integration Inspector"
    >
      <div className="flex h-full w-full max-w-xl flex-col border-l border-zinc-800 bg-zinc-950 text-zinc-100 shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-zinc-800 px-5 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-500/15 text-emerald-400">
              <Terminal className="h-4 w-4" aria-hidden="true" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-white">
                Sahfee Integration Inspector
              </h2>
              <p className="font-mono text-[11px] text-zinc-400">
                Upstream: {apiBase} ({health?.mode || "checking"})
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-800 hover:text-white"
            aria-label="Close Inspector"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Tabs */}
        <div className="flex items-center justify-between border-b border-zinc-800 px-5 py-2.5">
          <div className="flex gap-1.5">
            <button
              type="button"
              onClick={() => setTab("wire")}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                tab === "wire"
                  ? "bg-emerald-500 text-zinc-950"
                  : "bg-zinc-900 text-zinc-300 hover:bg-zinc-800"
              }`}
            >
              <Radio className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Live API Wire Log ({traces.length})</span>
            </button>
            <button
              type="button"
              onClick={() => setTab("snippets")}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                tab === "snippets"
                  ? "bg-emerald-500 text-zinc-950"
                  : "bg-zinc-900 text-zinc-300 hover:bg-zinc-800"
              }`}
            >
              <Code2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Integration Code</span>
            </button>
          </div>

          {tab === "wire" && traces.length > 0 && (
            <button
              type="button"
              onClick={onClearTraces}
              className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] text-zinc-400 hover:bg-zinc-900 hover:text-zinc-200"
            >
              <Trash2 className="h-3 w-3" aria-hidden="true" />
              Clear
            </button>
          )}
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5">
          {tab === "wire" ? (
            traces.length === 0 ? (
              <div className="rounded-xl border border-dashed border-zinc-800 p-8 text-center">
                <p className="text-sm font-medium text-zinc-300">
                  No API calls recorded yet
                </p>
                <p className="mt-1 text-xs text-zinc-500">
                  Interact with any listing, test a scammer repost, or transfer custody
                  to inspect live Sahfee REST API v1 traffic here.
                </p>
              </div>
            ) : (
              <div className="space-y-2.5">
                {traces.map((trace) => {
                  const isOpen = expandedId === trace.id;
                  const statusColor =
                    trace.status >= 400
                      ? "text-amber-300 bg-amber-500/15 border-amber-500/30"
                      : "text-emerald-300 bg-emerald-500/15 border-emerald-500/30";
                  return (
                    <div
                      key={trace.id}
                      className="overflow-hidden rounded-xl border border-zinc-800 bg-zinc-900/70"
                    >
                      <button
                        type="button"
                        onClick={() => setExpandedId(isOpen ? null : trace.id)}
                        className="flex w-full items-start justify-between gap-3 px-3.5 py-3 text-left hover:bg-zinc-900"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2 font-mono text-[11px]">
                            <span className="font-bold text-sky-400">
                              {trace.method}
                            </span>
                            <span className="truncate text-zinc-100">
                              {trace.endpoint}
                            </span>
                            <span
                              className={`rounded border px-1.5 py-0.5 text-[10px] font-bold ${statusColor}`}
                            >
                              {trace.status}
                            </span>
                            <span className="text-zinc-500">
                              {trace.latencyMs}ms
                            </span>
                            <span
                              className={`rounded px-1.5 py-0.5 text-[10px] ${
                                trace.mode === "live"
                                  ? "bg-emerald-500/10 text-emerald-300"
                                  : "bg-amber-500/10 text-amber-300"
                              }`}
                            >
                              {trace.mode}
                            </span>
                          </div>
                          <p className="mt-1.5 text-xs text-zinc-300">
                            {trace.summary}
                          </p>
                        </div>
                        {isOpen ? (
                          <ChevronDown className="mt-0.5 h-4 w-4 shrink-0 text-zinc-500" />
                        ) : (
                          <ChevronRight className="mt-0.5 h-4 w-4 shrink-0 text-zinc-500" />
                        )}
                      </button>

                      {isOpen && (
                        <div className="space-y-3 border-t border-zinc-800 bg-zinc-950/90 p-3.5 font-mono text-[11px]">
                          <div>
                            <div className="text-[10px] uppercase tracking-wider text-zinc-500">
                              Upstream URL
                            </div>
                            <div className="mt-0.5 break-all text-zinc-300">
                              {trace.upstreamUrl}
                            </div>
                          </div>
                          {trace.requestBody && (
                            <div>
                              <div className="text-[10px] uppercase tracking-wider text-zinc-500">
                                Request Payload
                              </div>
                              <pre className="mt-1 overflow-x-auto rounded-lg bg-zinc-900 p-2.5 text-zinc-200">
                                {JSON.stringify(trace.requestBody, null, 2)}
                              </pre>
                            </div>
                          )}
                          {trace.responseBody && (
                            <div>
                              <div className="text-[10px] uppercase tracking-wider text-zinc-500">
                                Response Payload
                              </div>
                              <pre className="mt-1 overflow-x-auto rounded-lg bg-zinc-900 p-2.5 text-emerald-200">
                                {JSON.stringify(trace.responseBody, null, 2)}
                              </pre>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )
          ) : (
            <div className="space-y-5">
              {[
                {
                  key: "gate",
                  title: "1. Automatic Upload-Time Scam Gate (REST API v1)",
                  desc: "Called by Kova's backend before publishing a listing to block stolen or cropped screenshots automatically.",
                  code: uploadGateSnippet,
                },
                {
                  key: "handoff",
                  title: "2. Cross-Device Phone QR Handoff & Browser Live Anchor (REST API v1)",
                  desc: "Verify desktop gallery photos with 1 live anchor shot via browser camera or by scanning the QR code on any iPhone/Android (native mobile apps add hardware pipeline isolation).",
                  code: qrHandoffSnippet,
                },
                {
                  key: "offline",
                  title: "3. One-Tap Offline Ed25519 Verification (@sahfee/sdk)",
                  desc: "Extracts the invisible SAHFEE:v1: receipt from clean photos (zero badges stamped on images) and verifies via WebCrypto.",
                  code: offlineVerifySnippet,
                },
                {
                  key: "widget",
                  title: "4. Optional Tap-to-Verify Control (@sahfee/widget)",
                  desc: "Always render outside the photo frame so sellers cannot Photoshop a fake badge onto an image.",
                  code: widgetSnippet,
                },
              ].map((block) => (
                <div
                  key={block.key}
                  className="overflow-hidden rounded-xl border border-zinc-800 bg-zinc-900/70"
                >
                  <div className="flex items-start justify-between gap-3 border-b border-zinc-800 px-4 py-3">
                    <div>
                      <h3 className="text-xs font-bold text-white">
                        {block.title}
                      </h3>
                      <p className="mt-0.5 text-[11px] text-zinc-400">
                        {block.desc}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => copySnippet(block.key, block.code)}
                      className="inline-flex shrink-0 items-center gap-1 rounded-md border border-zinc-700 bg-zinc-950 px-2 py-1 text-[11px] text-zinc-300 hover:text-white"
                    >
                      {copiedKey === block.key ? (
                        <>
                          <Check className="h-3 w-3 text-emerald-400" />
                          Copied
                        </>
                      ) : (
                        <>
                          <Copy className="h-3 w-3" />
                          Copy
                        </>
                      )}
                    </button>
                  </div>
                  <pre className="overflow-x-auto p-4 font-mono text-[11px] leading-relaxed text-emerald-200">
                    {block.code}
                  </pre>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
