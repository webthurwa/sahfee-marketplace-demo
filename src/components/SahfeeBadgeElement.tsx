"use client";

import React, { useEffect, useRef } from "react";

interface SahfeeBadgeProps {
  proofId: string;
  apiBase?: string;
  linkBase?: string;
  theme?: "light" | "dark";
  /** Bump this counter whenever proof state changes (transfer / stolen) so the widget reloads live */
  refreshKey?: number;
  className?: string;
}

export function SahfeeBadgeElement({
  proofId,
  apiBase = "/api/sahfee",
  linkBase = "https://app.sahfee.tech",
  theme = "light",
  refreshKey = 0,
  className,
}: SahfeeBadgeProps) {
  const hostRef = useRef<HTMLSpanElement | null>(null);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    // Recreate <sahfee-badge> cleanly when proofId or refreshKey updates so the Shadow DOM fetches latest status
    host.innerHTML = "";
    const el = document.createElement("sahfee-badge");
    el.setAttribute("proof-id", proofId);
    el.setAttribute("api-base", apiBase);
    el.setAttribute("link-base", linkBase);
    el.setAttribute("theme", theme);
    host.appendChild(el);
  }, [proofId, apiBase, linkBase, theme, refreshKey]);

  return (
    <span
      ref={hostRef}
      className={className}
      aria-label={`Sahfee verification badge for proof ${proofId}`}
    />
  );
}
