import type { NextConfig } from "next";

// Cache Components is left off: every admin page reads the signed-in user's
// session and tenant-scoped data, so pages render per request.
const nextConfig: NextConfig = {
  poweredByHeader: false,
  experimental: {
    // CSV imports send up to 2,000 product rows, and Product Intelligence up to
    // 500 SKU rows with descriptions and image links, to a Server Action.
    serverActions: { bodySizeLimit: "4mb" },
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Frame-Options", value: "DENY" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
        ],
      },
    ];
  },
};

export default nextConfig;
