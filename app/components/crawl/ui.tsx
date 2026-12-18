'use client'
import { styled, Box, Chip, Typography, type ChipProps } from '@mui/material'
import React from 'react'
import type { DiscoveryVerdict, JobStatus, QualityVerdict } from '@/types/crawl'

export const Card = styled(Box)(({ theme }) => ({
  background: theme.palette.background.paper,
  border: `1px solid ${theme.palette.divider}`,
  borderRadius: theme.shape.borderRadius,
  padding: 24,
}))

export function SectionTitle({ children, hint }: { children: React.ReactNode; hint?: React.ReactNode }) {
  return (
    <Box sx={{ mb: 2 }}>
      <Typography sx={{ fontWeight: 700, fontSize: 16 }}>{children}</Typography>
      {hint && <Typography sx={{ fontSize: 13, color: 'text.disabled', mt: 0.25 }}>{hint}</Typography>}
    </Box>
  )
}

const STATUS: Record<JobStatus, { label: string; color: ChipProps['color'] }> = {
  discovered: { label: 'Discovered', color: 'default' },
  queued: { label: 'Queued', color: 'info' },
  running: { label: 'Running', color: 'primary' },
  pausing: { label: 'Pausing…', color: 'warning' },
  paused: { label: 'Paused', color: 'warning' },
  completed: { label: 'Completed', color: 'success' },
  failed: { label: 'Failed', color: 'error' },
  stopped: { label: 'Stopped', color: 'default' },
  interrupted: { label: 'Interrupted', color: 'warning' },
  needs_operator: { label: 'Needs review', color: 'error' },
}

export function StatusChip({ status, size = 'small' }: { status: JobStatus; size?: ChipProps['size'] }) {
  const s = STATUS[status]
  return <Chip size={size} label={s.label} color={s.color} variant={status === 'running' ? 'filled' : 'outlined'} sx={{ fontWeight: 600 }} />
}

export function VerdictChip({ verdict }: { verdict: DiscoveryVerdict }) {
  const map: Record<DiscoveryVerdict, { label: string; color: ChipProps['color'] }> = {
    ok: { label: 'OK to crawl', color: 'success' },
    warning: { label: 'OK, with warnings', color: 'warning' },
    blocked: { label: 'Blocked', color: 'error' },
    unverified: { label: 'Could not verify', color: 'error' },
  }
  return <Chip size="small" label={map[verdict].label} color={map[verdict].color} sx={{ fontWeight: 600 }} />
}

export function QualityChip({ verdict }: { verdict?: QualityVerdict }) {
  if (!verdict) return null
  const color: ChipProps['color'] = verdict === 'pass' ? 'success' : verdict === 'warn' ? 'warning' : 'error'
  return <Chip size="small" label={`Quality: ${verdict}`} color={color} variant="outlined" sx={{ fontWeight: 600 }} />
}

export function Stat({ label, value, tone }: { label: string; value: React.ReactNode; tone?: 'error' | 'warning' | 'success' }) {
  return (
    <Box sx={{ minWidth: 96 }}>
      <Typography sx={{ fontSize: 22, fontWeight: 700, color: tone ? `${tone}.main` : 'text.primary', lineHeight: 1.2 }}>{value}</Typography>
      <Typography sx={{ fontSize: 12, color: 'text.disabled' }}>{label}</Typography>
    </Box>
  )
}

export function fmtDate(iso?: string) {
  if (!iso) return '—'
  return new Date(iso).toLocaleString()
}

/** Crawled URLs are untrusted: only http(s) links are ever rendered as clickable. */
export function safeHref(v: unknown): string | null {
  if (typeof v !== 'string') return null
  try {
    const u = new URL(v)
    return u.protocol === 'http:' || u.protocol === 'https:' ? u.href : null
  } catch {
    return null
  }
}

export const ACTIVE_STATUSES: JobStatus[] = ['queued', 'running', 'pausing']
