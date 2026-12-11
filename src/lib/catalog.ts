/**
 * Kova — High-Value P2P Tech & Gear Demo Marketplace Catalog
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
  initialMode: ListingVerificationMode;
  proof?: PublicProofRecord;
  proofUrl?: string;
  selfVerifyingImageDataUrl?: string;
  isUserCreated?: boolean;
}

const BASE_PATH = (process.env.NEXT_PUBLIC_BASE_PATH || "").replace(/\/$/, "");

export const INITIAL_CATALOG: MarketplaceListing[] = [
  {
    id: "kova-mbp-m4",
    title: 'MacBook Pro 16" M4 Max — 48GB / 1TB',
    subtitle: "Space Black · Barely used · AppleCare+ through 2028",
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
      "Upgrading to a desktop Mac. Zero scratches on the screen or body, comes with the original box and MagSafe charger. Photo was captured live with the Sahfee app right before posting.",
    specs: [
      "Apple M4 Max Chip",
      "48GB Memory",
      "1TB Storage",
      "100% Battery Health",
    ],
    imagePath: `${BASE_PATH}/items/macbook-pro-m4.jpg`,
    initialMode: "sahfee_live",
  },
  {
    id: "kova-sony-a7iv",
    title: "Sony Alpha A7 IV Camera + 24–70mm Lens",
    subtitle: "Lightly used · Original charger & strap included",
    category: "Cameras",
    priceUsd: 2350,
    retailPriceUsd: 3598,
    condition: "Like New",
    location: "Seattle, WA",
    shippingNote: "Buyer Protection · Insured",
    sellerHandle: "@devon_frames",
    sellerName: "Devon Brooks",
    sellerRating: 5.0,
    sellerSales: 19,
    listedAgo: "42m ago",
    serialMasked: "SN-448•••712",
    description:
      "Backup wedding camera that barely left my bag. Clean lens with a protective filter since day one. Happy to hand over the verified photo proof by QR code when you pick it up.",
    specs: [
      "33MP Full-Frame Camera",
      "Only 3,420 Photos Taken",
      "4K Video Ready",
      "Includes Charger & Strap",
    ],
    imagePath: `${BASE_PATH}/items/sony-a7iv.jpg`,
    initialMode: "sahfee_live",
  },
  {
    id: "kova-omega-speedy",
    title: "Omega Speedmaster Moonwatch Professional",
    subtitle: "Full Box & 2025 Warranty Cards · Clean Close-Up Photo",
    category: "Watches",
    priceUsd: 5450,
    retailPriceUsd: 8000,
    condition: "Excellent",
    location: "Chicago, IL",
    shippingNote: "Overnight Insured Delivery",
    sellerHandle: "@chronohaus",
    sellerName: "Marcus Vance",
    sellerRating: 4.96,
    sellerSales: 87,
    listedAgo: "2h ago",
    serialMasked: "842•••910",
    description:
      "Classic Moonwatch in great shape with box, papers, and extra links. Because Sahfee hides its proof invisibly inside the photo, you can zoom in on every detail with no ugly watermarks.",
    specs: [
      "Manual-Wind Mechanical",
      "42mm Stainless Steel",
      "Sapphire Crystal Back",
      "Original Box & Papers",
    ],
    imagePath: `${BASE_PATH}/items/omega-speedmaster.jpg`,
    initialMode: "sahfee_live",
  },
  {
    id: "kova-iphone-16pm",
    title: "iPhone 16 Pro Max 512GB — Desert Titanium",
    subtitle: "Unlocked for Any Carrier · 99% Battery · Original Box",
    category: "Phones",
    priceUsd: 1040,
    retailPriceUsd: 1399,
    condition: "Like New",
    location: "San Diego, CA",
    shippingNote: "2-Day Express Shipping",
    sellerHandle: "@talia_tech",
    sellerName: "Talia Ortiz",
    sellerRating: 4.94,
    sellerSales: 28,
    listedAgo: "3h ago",
    serialMasked: "IMEI •••8841",
    description:
      "Always kept in a case with a screen protector. Ready to activate on any carrier, factory reset, and backed by a live Sahfee photo showing I actually have the phone in hand.",
    specs: [
      "512GB Storage",
      "Factory Unlocked",
      "99% Battery Health",
      "Box & USB-C Cable",
    ],
    imagePath: `${BASE_PATH}/items/iphone-16-pro.jpg`,
    initialMode: "sahfee_live",
  },
  {
    id: "kova-leica-q3",
    title: "Leica Q3 Compact Camera — Mint w/ Pouch",
    subtitle: "Example: Owner reported this item stolen",
    category: "Cameras",
    priceUsd: 5180,
    retailPriceUsd: 6295,
    condition: "Mint",
    location: "New York, NY",
    shippingNote: "Blocked for Buyer Safety",
    sellerHandle: "@elena_optics",
    sellerName: "Elena Park",
    sellerRating: 4.99,
    sellerSales: 31,
    listedAgo: "5h ago",
    serialMasked: "LQ3-58•••204",
    description:
      "This example shows what happens when an owner marks an item as stolen in Sahfee: checkout locks right away, every live photo check turns red, and anyone trying to repost this photo gets blocked automatically.",
    specs: [
      "60MP Full-Frame Sensor",
      "Built-In 28mm f/1.7 Lens",
      "Includes Leather Pouch",
      "Blocked Across Sahfee",
    ],
    imagePath: `${BASE_PATH}/items/leica-q3.jpg`,
    initialMode: "sahfee_stolen_demo",
  },
  {
    id: "kova-ps5-pro",
    title: "PlayStation 5 Pro 2TB + Extra Controller",
    subtitle: "Example: Regular photo upload (not verified yet)",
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
      "This example shows a normal photo uploaded from a phone gallery without Sahfee. Buyers immediately see it isn't verified yet and know to ask for a Sahfee verification link before paying.",
    specs: [
      "2TB Storage",
      "Pro Controller Included",
      "HDMI Cable Included",
      "Not Verified Yet",
    ],
    imagePath: `${BASE_PATH}/items/ps5-pro.jpg`,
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
