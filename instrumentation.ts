// Next.js server start hook (experimental.instrumentationHook in next.config.js).
// The import must sit inside a positive NEXT_RUNTIME === 'nodejs' check so webpack drops it
// from the edge bundle.
export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    if (process.env.CRAWLER_WORKER_ENABLED === 'true') {
      const { startCrawlWorkers } = await import('./lib/crawler/bootstrap')
      await startCrawlWorkers()
    }
  }
}
