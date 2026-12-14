import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  async redirects() {
    return [
      {
        source: "/nid/nid/:path*",
        destination: "/nid/:path*",
        permanent: true,
      },
      {
        source: "/nid/10.58000/:path*",
        destination: "/nid/:path*",
        permanent: true,
      },
      {
        source:
          "/:code((?!admin|api|articles|journals|nid|news|login|register|dashboard|search|help|privacy|terms|pay|submissions|doi|robots\\.txt|sitemap\\.xml|icon)[a-z][a-z0-9_-]{0,20}\\.\\d{4}\\.\\d{4})",
        destination: "/nid/:code",
        permanent: true,
      },
    ];
  },
  async rewrites() {
    return [
      {
        source: "/:segment/nid/:code*",
        destination: "/nid/:code*",
      },
    ];
  },
  // Avoid streaming-metadata hydration mismatches in browsers
  // (MetadataWrapper <div hidden> vs whitespace).
  htmlLimitedBots: /.*/,
  transpilePackages: ["pagedjs"],
  experimental: {
    proxyClientMaxBodySize: "50mb",
    serverActions: {
      bodySizeLimit: "50mb",
    },
  },
  images: {
    remotePatterns: [
      {
        protocol: "https",
        hostname: "res.cloudinary.com",
      },
      {
        protocol: "https",
        hostname: "images.unsplash.com",
      },
    ],
  },
};

export default nextConfig;
