import type { NextConfig } from "next";

// Cache Components is left off: every admin page reads the signed-in user's
// session and tenant-scoped data, so pages render per request.
const nextConfig: NextConfig = {
  poweredByHeader: false,
  experimental: {
    // Uploads are read in the browser and the rows are sent to a Server Action:
    // up to 500 SKU rows with every column of an Amazon flat file, or 10,000
    // listing, ad or search-term lines with titles. 4 MB was too small for
    // those, and the upload failed with no message, so allow 25 MB.
    serverActions: { bodySizeLimit: "25mb" },
    // src/proxy.ts runs on every page, and it cuts request bodies at 10 MB by
    // default, which would cut the same uploads short. Keep it in step.
    proxyClientMaxBodySize: "25mb",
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
