import type { Metadata } from "next";
import Script from "next/script";
import "./globals.css";

const DEMO_URL = (
  process.env.NEXT_PUBLIC_DEMO_URL || "https://demo.sahfee.tech"
).replace(/\/$/, "");

export const metadata: Metadata = {
  title: "Kova — Peer-to-Peer Tech & Gear Marketplace (Powered by Sahfee)",
  description:
    "Interactive reference marketplace demonstrating live Sahfee Ed25519 photo proofs, 64-bit pHash stolen-photo interception, <sahfee-badge>, and single-use ownership transfer.",
  metadataBase: new URL(DEMO_URL),
  openGraph: {
    title: "Kova Marketplace — Live Sahfee Integration Demo",
    description:
      "See how a high-value P2P electronics & gear marketplace stops stolen-photo scams in milliseconds with Sahfee.",
    type: "website",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="min-h-screen antialiased">
        {/* Real MIT-licensed <sahfee-badge> Web Component loaded from app.sahfee.tech (with automatic proxy fallback) */}
        <Script src="/api/sahfee/embed.js" strategy="afterInteractive" />
        {children}
      </body>
    </html>
  );
}
