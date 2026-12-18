// Pure job state machine rules (no DB) — used by stateMachine.ts and unit checks.
import type { JobStatus, JobAction } from '@/types/crawl'

export const TRANSITIONS: Record<JobStatus, readonly JobStatus[]> = {
  discovered:     ['queued'],
  queued:         ['running', 'paused', 'stopped'],
  running:        ['pausing', 'paused', 'completed', 'failed', 'stopped', 'interrupted', 'needs_operator'],
  pausing:        ['paused', 'completed', 'failed', 'stopped', 'interrupted', 'needs_operator'],
  paused:         ['queued', 'stopped'],
  interrupted:    ['queued', 'stopped'],
  needs_operator: ['queued', 'stopped'],
  completed:      ['queued'], // incremental re-crawl = new run
  failed:         ['queued'], // retry = new attempt of the same run
  stopped:        [],
}

export function canTransition(from: JobStatus, to: JobStatus): boolean {
  return TRANSITIONS[from]?.includes(to) ?? false
}

export const TERMINAL: JobStatus[] = ['completed', 'failed', 'stopped']
export const ACTIVE: JobStatus[] = ['queued', 'running', 'pausing']

/** Which statuses each user action may be applied from. */
export const ACTION_FROM: Record<JobAction, JobStatus[]> = {
  pause:       ['queued', 'running'],
  resume:      ['paused', 'interrupted', 'failed'],
  stop:        ['queued', 'running', 'pausing', 'paused', 'interrupted', 'needs_operator'],
  acknowledge: ['needs_operator'],
  recrawl:     ['completed'],
}
