/**
 * Kova — High-Value P2P Tech & Gear Demo Marketplace Catalog
 *
 * Each listing maps to a real product JPEG in /public/items/ and supports live
 * Sahfee proof registration, offline Ed25519 inspection, pHash scammer interception,
 * single-use custody transfer, and reported-stolen alerts.
 */

import type { PublicProofRecord } from "./sahfee/types";

export type ListingCategory =
  | "All"
  | "Laptops"
  | "Cameras"
  | "Watches"
  | "Phones"
  | "Gaming";

export type ListingVerificationMode =
  | "sahfee_live"
  | "sahfee_stolen_demo"
  | "unverified";

export interface MarketplaceListing {
  id: string;
  title: string;
  subtitle: string;
  category: Exclude<ListingCategory, "All">;
  priceUsd: number;
  retailPriceUsd: number;
  condition: "Mint" | "Excellent" | "Like New" | "Good";
  location: string;
  shippingNote: string;
  sellerHandle: string;
  sellerName: string;
  sellerRating: number;
  sellerSales: number;
  listedAgo: string;
  serialMasked: string;
  description: string;
  specs: string[];
  imagePath: string;
  /** Whether this listing is seeded with a real Sahfee proof on startup */
  initialMode: ListingVerificationMode;
  /** Populated once synced with Sahfee API (live or fallback) */
  proof?: PublicProofRecord;
  proofUrl?: string;
  /** Clean self-verifying JPEG with invisible SAHFEE:v1 COM signature */
  selfVerifyingImageDataUrl?: string;
  /** Flagged locally when a user creates a custom listing or runs a scam test */
  isUserCreated?: boolean;
}

export const INITIAL_CATALOG: MarketplaceListing[] = [
  {
    id: "kova-mbp-m4",
    title: 'MacBook Pro 16" M4 Max — 48GB / 1TB',
    subtitle: "Space Black · 14 battery cycles · AppleCare+ through 2028",
    category: "Laptops",
    priceUsd: 2690,
    retailPriceUsd: 3999,
    condition: "Mint",
    location: "Austin, TX",
    shippingNote: "Insured 2-Day or Local Pickup",
    sellerHandle: "@maya_studio",
    sellerName: "Maya Lin",
    sellerRating: 4.98,
    sellerSales: 42,
    listedAgo: "18m ago",
    serialMasked: "C02X•••9K4M",
    description:
      "Upgrading to a Mac Studio desktop. Zero scratches on display or chassis, includes original box and braided MagSafe 3 cable. Live-captured on Sahfee right before listing.",
    specs: ["Apple M4 Max (16-core)", "48GB Unified Memory", "1TB NVMe SSD", "100% Battery Health"],
    imagePath: "/items/macbook-pro-m4.jpg",
    initialMode: "sahfee_live",
  },
  {
    id: "kova-sony-a7iv",
    title: "Sony Alpha A7 IV + FE 24–70mm f/2.8 GM II",
    subtitle: "3,420 shutter count · Original charger & strap included",
    category: "Cameras",
    priceUsd: 2350,
    retailPriceUsd: 3598,
    condition: "Like New",
    location: "Seattle, WA",
    shippingNote: "Escrow Protected · Insured",
    sellerHandle: "@devon_frames",
    sellerName: "Devon Brooks",
    sellerRating: 5.0,
    sellerSales: 19,
    listedAgo: "42m ago",
    serialMasked: "SN-448•••712",
    description:
      "Backup wedding body, barely used indoors. Sensor is spotless and glass has had a B+W UV filter since day one. Ready for in-person QR custody handoff on pickup.",
    specs: ["33MP Full-Frame Exmor R", "3,420 Shutter Actuations", "4K 60p 10-bit 4:2:2", "Dual CFexpress/SD"],
    imagePath: "/items/sony-a7iv.jpg",
    initialMode: "sahfee_live",
  },
  {
    id: "kova-omega-speedy",
    title: "Omega Speedmaster Moonwatch Professional 3861",
    subtitle: "Sapphire Sandwich · Full Box & 2025 Warranty Cards",
    category: "Watches",
    priceUsd: 5450,
    retailPriceUsd: 8000,
    condition: "Excellent",
    location: "Chicago, IL",
    shippingNote: "Overnight Insured Courier",
    sellerHandle: "@chronohaus",
    sellerName: "Marcus Vance",
    sellerRating: 4.96,
    sellerSales: 87,
    listedAgo: "2h ago",
    serialMasked: "842•••910",
    description:
      "Ref. 310.30.42.50.01.002 Co-Axial Master Chronometer. Clean unwatermarked macro photo carries an invisible Sahfee Ed25519 proof so buyers inspect dial detail without clutter.",
    specs: ["Calibre 3861 Manual Wind", "42mm Steel · Sapphire Caseback", "METAS Master Chronometer", "Full Links + Box"],
    imagePath: "/items/omega-speedmaster.jpg",
    initialMode: "sahfee_live",
  },
  {
    id: "kova-iphone-16pm",
    title: "iPhone 16 Pro Max 512GB — Desert Titanium",
    subtitle: "Factory Unlocked · 99% Battery · Original Box",
    category: "Phones",
    priceUsd: 1040,
    retailPriceUsd: 1399,
    condition: "Like New",
    location: "San Diego, CA",
    shippingNote: "2-Day Express · IMEI Clean",
    sellerHandle: "@talia_tech",
    sellerName: "Talia Ortiz",
    sellerRating: 4.94,
    sellerSales: 28,
    listedAgo: "3h ago",
    serialMasked: "IMEI •••8841",
    description:
      "Always kept in an Apple silicone case with tempered glass. Clean IMEI, iCloud signed out, live photo cryptographically signed with Sahfee.",
    specs: ["512GB Storage", "Factory Unlocked (eSIM)", "99% Battery Capacity", "Apple Box & USB-C Cable"],
    imagePath: "/items/iphone-16-pro.jpg",
    initialMode: "sahfee_live",
  },
  {
    id: "kova-leica-q3",
    title: "Leica Q3 Full-Frame Compact — Summilux 28mm f/1.7",
    subtitle: "Mint w/ Leather Pouch & Hood · Reported Stolen Alert Demo",
    category: "Cameras",
    priceUsd: 5180,
    retailPriceUsd: 6295,
    condition: "Mint",
    location: "New York, NY",
    shippingNote: "Blocked by Trust & Safety",
    sellerHandle: "@elena_optics",
    sellerName: "Elena Park",
    sellerRating: 4.99,
    sellerSales: 31,
    listedAgo: "5h ago",
    serialMasked: "LQ3-58•••204",
    description:
      "This listing demonstrates Sahfee's stolen-item kill switch: once the verified owner flags a proof stolen via PATCH /api/v1/proofs/:id, every embedded <sahfee-badge> and pHash lookup turns red instantly.",
    specs: ["60MP Full-Frame BSI CMOS", "Summilux 28mm f/1.7 ASPH", "8K Video + Tilting Screen", "Original Leica Pouch"],
    imagePath: "/items/leica-q3.jpg",
    initialMode: "sahfee_stolen_demo",
  },
  {
    id: "kova-ps5-pro",
    title: "PlayStation 5 Pro 2TB + DualSense Edge Controller",
    subtitle: "Unverified Seller Upload · Request 5s Sahfee Proof",
    category: "Gaming",
    priceUsd: 590,
    retailPriceUsd: 899,
    condition: "Good",
    location: "Denver, CO",
    shippingNote: "Standard Shipping",
    sellerHandle: "@denver_gamer88",
    sellerName: "Chris Alvarez",
    sellerRating: 4.65,
    sellerSales: 3,
    listedAgo: "6h ago",
    serialMasked: "Not Provided",
    description:
      "Standard gallery upload without a Sahfee live proof yet. Demonstrates how marketplaces visibly distinguish unverified listings and prompt buyers to request a 5-second live verification before paying.",
    specs: ["2TB Internal SSD", "DualSense Edge Included", "HDMI 2.1 Cable", "Standard Gallery Upload"],
    imagePath: "/items/ps5-pro.jpg",
    initialMode: "unverified",
  },
];

export const CATEGORIES: ListingCategory[] = [
  "All",
  "Laptops",
  "Cameras",
  "Watches",
  "Phones",
  "Gaming",
];
