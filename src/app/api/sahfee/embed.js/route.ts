import { NextResponse } from "next/server";
import { SAHFEE_API_URL } from "@/lib/sahfee/serverBridge";

/**
 * Proxies live /embed.js from app.sahfee.tech with an identical MIT @sahfee/widget
 * fallback so <sahfee-badge> always renders as a real Shadow DOM Web Component.
 */
const BUNDLED_WIDGET_JS = `/* @sahfee/widget (MIT License) */
(function () {
  if (typeof window === "undefined" || !("customElements" in window)) return;
  if (customElements.get("sahfee-badge")) return;

  function formatAge(iso) {
    const mins = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 60000));
    if (mins < 1) return "just now";
    if (mins < 60) return mins + "m ago";
    const hrs = Math.floor(mins / 60);
    if (hrs < 24) return hrs + "h ago";
    return Math.floor(hrs / 24) + "d ago";
  }

  class SahfeeBadge extends HTMLElement {
    static get observedAttributes() {
      return ["proof-id", "api-base", "theme", "link-base"];
    }
    constructor() {
      super();
      this.attachShadow({ mode: "open" });
    }
    connectedCallback() { this.load(); }
    attributeChangedCallback() { if (this.isConnected) this.load(); }
    get apiBase() { return (this.getAttribute("api-base") || "${SAHFEE_API_URL}").replace(/\\/$/, ""); }
    get linkBase() { return (this.getAttribute("link-base") || "${SAHFEE_API_URL}").replace(/\\/$/, ""); }
    get theme() { return this.getAttribute("theme") === "light" ? "light" : "dark"; }

    render(state) {
      const isLight = this.theme === "light";
      const bg = state.tone === "danger"
        ? (isLight ? "#fef2f2" : "rgba(239, 68, 68, 0.16)")
        : state.tone === "warning"
        ? (isLight ? "#fffbeb" : "rgba(245, 158, 11, 0.16)")
        : state.tone === "success"
        ? (isLight ? "#ecfdf5" : "rgba(16, 185, 129, 0.14)")
        : (isLight ? "#f4f4f5" : "rgba(255, 255, 255, 0.08)");
      const border = state.tone === "danger"
        ? "rgba(239, 68, 68, 0.45)"
        : state.tone === "warning"
        ? "rgba(245, 158, 11, 0.45)"
        : state.tone === "success"
        ? "rgba(16, 185, 129, 0.4)"
        : (isLight ? "#d4d4d8" : "rgba(255, 255, 255, 0.15)");
      const text = state.tone === "danger"
        ? (isLight ? "#991b1b" : "#fecaca")
        : state.tone === "warning"
        ? (isLight ? "#92400e" : "#fde68a")
        : state.tone === "success"
        ? (isLight ? "#065f46" : "#a7f3d0")
        : (isLight ? "#3f3f46" : "#d4d4d8");
      const dot = state.tone === "danger"
        ? "#ef4444"
        : state.tone === "warning"
        ? "#f59e0b"
        : state.tone === "success"
        ? "#10b981"
        : "#a1a1aa";
      const href = state.href || (this.linkBase + "/verify");

      this.shadowRoot.innerHTML =
        '<style>' +
        ':host { display: inline-block; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; }' +
        'a { display: inline-flex; align-items: center; gap: 7px; min-height: 32px; padding: 5px 11px; border-radius: 9999px; border: 1px solid ' + border + '; background: ' + bg + '; color: ' + text + '; font-size: 12px; font-weight: 700; text-decoration: none; line-height: 1.2; transition: opacity 150ms ease; }' +
        'a:hover { opacity: 0.9; }' +
        'a:focus-visible { outline: 2px solid #10b981; outline-offset: 2px; }' +
        '.dot { width: 7px; height: 7px; border-radius: 9999px; background: ' + dot + '; flex-shrink: 0; }' +
        '.meta { font-weight: 500; opacity: 0.85; }' +
        '</style>' +
        '<a href="' + href + '" target="_blank" rel="noopener noreferrer">' +
        '<span class="dot" aria-hidden="true"></span>' +
        '<span>' + state.label + '</span>' +
        (state.meta ? '<span class="meta">&bull; ' + state.meta + '</span>' : '') +
        '</a>';
    }

    async load() {
      const proofId = this.getAttribute("proof-id");
      if (!proofId) {
        this.render({ tone: "neutral", label: "Unverified Photo" });
        return;
      }
      this.render({ tone: "neutral", label: "Checking Sahfee..." });
      try {
        const res = await fetch(this.apiBase + "/api/v1/proofs/" + encodeURIComponent(proofId));
        if (!res.ok) {
          this.render({ tone: "neutral", label: "Unverified Photo", href: this.linkBase + "/verify" });
          return;
        }
        const { proof } = await res.json();
        const proofUrl = this.linkBase + "/p/" + encodeURIComponent(proof.proofId);
        if (proof.status === "reported_stolen") {
          this.render({ tone: "danger", label: "Reported Stolen", meta: "Do not buy", href: proofUrl });
          return;
        }
        if (proof.status === "transferred") {
          this.render({ tone: "warning", label: "Custody Transferred", meta: proof.ownerLabel, href: proofUrl });
          return;
        }
        this.render({ tone: "success", label: "Verified Live Photo", meta: formatAge(proof.capturedAt), href: proofUrl });
      } catch {
        this.render({ tone: "neutral", label: "Verify on Sahfee", href: this.linkBase + "/p/" + encodeURIComponent(proofId) });
      }
    }
  }
  customElements.define("sahfee-badge", SahfeeBadge);
})();
`;

export async function GET() {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3000);
    const res = await fetch(`${SAHFEE_API_URL}/embed.js`, {
      signal: controller.signal,
      next: { revalidate: 300 },
    });
    clearTimeout(timer);
    if (res.ok) {
      const script = await res.text();
      return new NextResponse(script, {
        status: 200,
        headers: {
          "Content-Type": "application/javascript; charset=utf-8",
          "Cache-Control": "public, max-age=300, stale-while-revalidate=600",
          "X-Sahfee-Widget-Source": "live",
        },
      });
    }
  } catch {
    // serve bundled MIT widget
  }

  return new NextResponse(BUNDLED_WIDGET_JS, {
    status: 200,
    headers: {
      "Content-Type": "application/javascript; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Sahfee-Widget-Source": "bundled-mit",
    },
  });
}
