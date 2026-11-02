import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          {
            key: 'Cache-Control',
            value: 'no-store, no-cache, must-revalidate, proxy-revalidate, max-age=0',
          },
          {
            key: 'Content-Security-Policy',
            value: "default-src 'self' https: data: 'unsafe-inline' 'unsafe-eval'; connect-src 'self' https: blob: data:; worker-src 'self' blob:; img-src 'self' https: data: blob:;",
          },
        ],
      },
    ];
  },
  async rewrites() {
    return [
      {
        source: '/viewer/:path*',
        destination: 'https://72dot.com/viewer/:path*',
      },
    ];
  },
  output: "standalone",
};

export default nextConfig;
