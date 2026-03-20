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
};

export default nextConfig;
