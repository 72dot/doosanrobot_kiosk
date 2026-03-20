import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  async rewrites() {
    return [
      {
        source: '/viewer/:path*',
        destination: 'https://72dot.com/viewer/:path*',
      },
    ]
  },
  output: "standalone",
};

export default nextConfig;
