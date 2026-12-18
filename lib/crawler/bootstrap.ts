// Server only. Starts the crawl workers once per process.
// Called from instrumentation.ts today; a standalone worker process would call the same function.
import { randomUUID } from 'node:crypto'
import os from 'node:os'
import { connectDB } from '@/lib/mongo'
import { getQueue } from './queue/bullmqQueue'
import { runCrawl } from './runner/crawlRunner'
import { runExport } from './runner/exportRunner'
import { runMaintenance } from './runner/maintenance'

declare global {
  var _crawlWorkerStarted: boolean | undefined
}

export async function startCrawlWorkers(): Promise<void> {
  if (global._crawlWorkerStarted) return
  global._crawlWorkerStarted = true
  const workerId = `${os.hostname()}-${process.pid}-${randomUUID().slice(0, 8)}`
  try {
    await connectDB()
    await getQueue().startWorkers({
      crawl: task => runCrawl(task, workerId),
      export: task => runExport(task),
      maintenance: task => runMaintenance(task),
    })
    console.log(`[crawl] workers started (${workerId})`)
  } catch (err) {
    global._crawlWorkerStarted = false
    console.error('[crawl] failed to start workers:', (err as Error).message)
  }
}
