// Queue-agnostic interface. Runners depend on this, never on BullMQ directly,
// so the queue implementation (or running workers in a separate process) can change.

export interface CrawlTask {
  jobId: string
  runNo: number
}

export interface ExportTask {
  exportId: string
}

export type MaintenanceTask = { kind: 'sweep' } | { kind: 'retention' }

export interface WorkerHandlers {
  crawl(task: CrawlTask): Promise<void>
  export(task: ExportTask): Promise<void>
  maintenance(task: MaintenanceTask): Promise<void>
}

export interface JobQueue {
  /** Enqueue a crawl run. `dedupeKey` makes repeated calls for the same queue transition a no-op. */
  enqueueCrawl(task: CrawlTask, dedupeKey: string): Promise<string>
  enqueueExport(task: ExportTask): Promise<string>
  /** True if the queue still holds a waiting/active entry with this id. */
  isQueued(queueJobId: string): Promise<boolean>
  removeCrawlEntries(jobId: string): Promise<void>
  startWorkers(handlers: WorkerHandlers): Promise<void>
  close(): Promise<void>
}
