import type { NextConfig } from "next";

const BASE_PATH = (process.env.NEXT_PUBLIC_BASE_PATH || "").replace(/\/$/, "");

const nextConfig: NextConfig = {
  output: "export",
  trailingSlash: true,
  poweredByHeader: false,
  basePath: BASE_PATH || undefined,
  assetPrefix: BASE_PATH || undefined,
  images: {
    unoptimized: true,
  },
};

export default nextConfig;
