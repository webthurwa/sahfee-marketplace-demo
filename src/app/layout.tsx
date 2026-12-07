import type { Metadata } from "next";
import Script from "next/script";
import "./globals.css";

const DEMO_URL = (
  process.env.NEXT_PUBLIC_DEMO_URL || "https://demo.sahfee.tech"
).replace(/\/$/, "");

export const metadata: Metadata = {
  title: "Kova — Safe Tech Marketplace Demo (Powered by Sahfee)",
  description:
    "Try an interactive demo marketplace to see how Sahfee verifies real seller photos, blocks stolen screenshots, and transfers ownership with a simple QR code.",
  metadataBase: new URL(DEMO_URL),
  openGraph: {
    title: "Kova Marketplace — See How Sahfee Stops Photo Scams",
    description:
      "Browse verified tech listings, test a fake scammer repost, and pass item ownership with a QR code.",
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
        <Script src="/api/sahfee/embed.js" strategy="afterInteractive" />
        {children}
      </body>
    </html>
  );
}
