/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  allowedDevOrigins: ['192.168.1.*'],
  experimental: {
    // Runs instrumentation.ts on server start: boots the crawl worker (see lib/crawler/bootstrap.ts).
    instrumentationHook: true,
    // Server-only packages that must not be bundled by webpack.
    serverComponentsExternalPackages: ['bullmq', 'ioredis', 'exceljs', 'undici', 'playwright', 'playwright-core', 'robots-parser'],
  },
  async headers() {
    return [
      {
        source: '/(.*)',
        headers: [
          { key: 'Cross-Origin-Opener-Policy', value: 'same-origin' },
          { key: 'Cross-Origin-Embedder-Policy', value: 'require-corp' },
        ],
      },
    ]
  },
}

module.exports = nextConfig
