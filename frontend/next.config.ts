import path from "node:path";
import type { NextConfig } from "next";

// The monorepo root: Turbopack resolves the shared workspace package and hoisted node_modules from here.
const monorepoRoot = path.join(__dirname, "..");

const nextConfig: NextConfig = {
  // Pages depend on live data from the API, so they render per request (with loading skeletons).
  cacheComponents: false,
  poweredByHeader: false,
  devIndicators: false,
  transpilePackages: ["@bizfinder/shared"],
  env: {
    // Live updates: one long server-sent events stream, or short polls on serverless hosts (Vercel
    // sets VERCEL=1 during its builds), where a stream held open all day would use up function time.
    NEXT_PUBLIC_LIVE_MODE: process.env.NEXT_PUBLIC_LIVE_MODE || (process.env.VERCEL ? "poll" : "sse"),
  },
  // Docker builds set NEXT_OUTPUT=standalone for a self-contained server.
  output: process.env.NEXT_OUTPUT === "standalone" ? "standalone" : undefined,
  outputFileTracingRoot: monorepoRoot,
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "X-Frame-Options", value: "SAMEORIGIN" },
          { key: "Permissions-Policy", value: "geolocation=(self), camera=(), microphone=()" },
        ],
      },
    ];
  },
  turbopack: {
    root: monorepoRoot,
    rules: {
      "*.css": { loaders: ["@tailwindcss/turbopack"], as: "*.css" },
    },
  },
};

export default nextConfig;
