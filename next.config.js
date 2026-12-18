const { PHASE_PRODUCTION_BUILD } = require('next/constants')
const { runBeforeBuild } = require('./scripts/build-checks.cjs')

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

// `next build` (also `npm run build` / `yarn build`) first runs the code checks step by step:
// Prettier, ESLint, knip, TypeScript. See scripts/build-checks.cjs. `next dev` and `next start` skip them.
module.exports = phase => {
  if (phase === PHASE_PRODUCTION_BUILD) runBeforeBuild()
  return nextConfig
}
