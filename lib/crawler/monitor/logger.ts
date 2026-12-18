// Server only. Structured per-job logging (Principle 2.8). Never log tokens or page bodies.
import { CrawlLog, type LogLevel } from '@/models/CrawlLog'

export interface JobLogger {
  info(event: string, message: string, url?: string, data?: Record<string, unknown>): void
  warn(event: string, message: string, url?: string, data?: Record<string, unknown>): void
  error(event: string, message: string, url?: string, data?: Record<string, unknown>): void
}

export function jobLogger(jobId: string, runNo: number): JobLogger {
  const write = (level: LogLevel, event: string, message: string, url?: string, data?: Record<string, unknown>) => {
    const line = `[crawl:${jobId}:r${runNo}] ${level.toUpperCase()} ${event} ${message}${url ? ` ${url}` : ''}`
    if (level === 'error') console.error(line)
    else if (level === 'warn') console.warn(line)
    else console.log(line)
    CrawlLog.create({ jobId, runNo, at: new Date(), level, event, url, message: message.slice(0, 2000), data }).catch(err =>
      console.error('[crawl:log] write failed', (err as Error).message)
    )
  }
  return {
    info: (e, m, u, d) => write('info', e, m, u, d),
    warn: (e, m, u, d) => write('warn', e, m, u, d),
    error: (e, m, u, d) => write('error', e, m, u, d),
  }
}
