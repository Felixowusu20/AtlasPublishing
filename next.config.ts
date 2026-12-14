import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  async redirects() {
    return [
      {
        source: "/nid/nid/:path*",
        destination: "/nid/:path*",
        permanent: true,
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
