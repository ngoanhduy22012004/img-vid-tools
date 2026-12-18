'use client'
import ExpandMoreIcon from '@mui/icons-material/ExpandMore'
import PlayArrowIcon from '@mui/icons-material/PlayArrow'
import {
  Box, Button, TextField, Checkbox, FormControlLabel, FormGroup, Alert, CircularProgress, Typography, Accordion,
  AccordionSummary, AccordionDetails, Switch, MenuItem, ToggleButton, ToggleButtonGroup,
} from '@mui/material'
import React, { useEffect, useMemo, useRef, useState } from 'react'
import { CAPS, DOMAIN } from '@/lib/crawler/config'
import type { CrawlOptions, IncludeType, JobSummaryDto, ScopeMode, UrlScheme } from '@/types/crawl'
import { crawlApi, CrawlApiError, newIdempotencyKey } from './api'
import { Card, SectionTitle } from './ui'

const INCLUDE_LABELS: Record<IncludeType, string> = { tables: 'HTML tables', text: 'Page text', links: 'Links', images: 'Images' }

const scopeButtonSx = {
  flexDirection: 'column', alignItems: 'flex-start', textAlign: 'left', textTransform: 'none', gap: 0.25, py: 1.5, px: 2,
  '&.Mui-selected': { bgcolor: 'rgba(99, 102, 241, 0.08)', borderColor: 'primary.main !important', boxShadow: 'inset 0 0 0 1px', color: 'primary.main' },
  '&.Mui-selected:hover': { bgcolor: 'rgba(99, 102, 241, 0.12)' },
} as const

type ProtocolChoice = 'https' | 'http' | 'both'
const PROTOCOLS: { value: ProtocolChoice; label: string; schemes: UrlScheme[] }[] = [
  { value: 'https', label: 'HTTPS only', schemes: ['https'] },
  { value: 'http', label: 'HTTP only', schemes: ['http'] },
  { value: 'both', label: 'HTTP + HTTPS', schemes: ['https', 'http'] },
]
const protocolOf = (schemes: UrlScheme[]): ProtocolChoice => (schemes.length > 1 ? 'both' : schemes[0] === 'http' ? 'http' : 'https')

function formatDuration(min: number): string {
  if (min < 120) return `${min} min`
  const h = min / 60
  return `${h < 10 ? h.toFixed(1) : Math.round(h)} h`
}

function NumField({ label, value, min, max, onChange, helper, step = 1 }: {
  label: string; value: number; min: number; max: number; onChange: (n: number) => void; helper?: string; step?: number
}) {
  // Free typing; the value is clamped to [min, max] when the field loses focus.
  const [draft, setDraft] = useState(String(value))
  useEffect(() => setDraft(String(value)), [value])
  const commit = () => {
    const n = Number(draft)
    const clamped = Number.isFinite(n) && draft.trim() !== '' ? Math.min(max, Math.max(min, n)) : value
    setDraft(String(clamped))
    if (clamped !== value) onChange(clamped)
  }
  return (
    <TextField
      label={label}
      type="number"
      size="small"
      value={draft}
      onChange={e => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={e => { if (e.key === 'Enter') commit() }}
      slotProps={{ htmlInput: { min, max, step } }}
      helperText={helper ?? `${min}–${max}`}
      sx={{ width: 180 }}
    />
  )
}

export default function ConfigureForm({ job, isAdmin, onStarted }: { job: JobSummaryDto; isAdmin: boolean; onStarted: () => void }) {
  const [opts, setOpts] = useState<CrawlOptions>(job.options)
  const [ack, setAck] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const key = useRef(newIdempotencyKey()) // one key per form → double clicks start one run
  const allowed = job.discovery.verdict === 'ok' || job.discovery.verdict === 'warning'
  const set = <K extends keyof CrawlOptions>(k: K, v: CrawlOptions[K]) => setOpts(o => ({ ...o, [k]: v }))
  const robotsDelay = (job.discovery.robots.crawlDelaySec ?? 0) * 1000
  const effectiveDelay = Math.max(opts.minDelayMs, robotsDelay)

  const startUrl = new URL(job.origin)
  const startScheme = startUrl.protocol.slice(0, -1) as UrlScheme
  const domainMode = opts.scopeMode === 'domain'
  const domain = opts.domain ?? job.suggestedDomain
  // Limits the user had in "This site only", restored when switching back from the whole-domain presets.
  const siteLimits = useRef({ maxPages: opts.maxPages, maxDepth: opts.maxDepth, maxDurationMin: opts.maxDurationMin })

  const setScopeMode = (mode: ScopeMode) => {
    if (mode === opts.scopeMode) return
    if (mode === 'domain') {
      siteLimits.current = { maxPages: opts.maxPages, maxDepth: opts.maxDepth, maxDurationMin: opts.maxDurationMin }
      setOpts(o => ({ ...o, scopeMode: 'domain', domain: o.domain ?? job.suggestedDomain, ...DOMAIN.preset }))
    } else {
      setOpts(o => ({ ...o, scopeMode: 'site', domain: undefined, ...siteLimits.current }))
    }
  }

  const toggleInclude = (t: IncludeType) =>
    set('include', opts.include.includes(t) ? opts.include.filter(x => x !== t) : [...opts.include, t])

  const estimate = useMemo(() => Math.ceil((opts.maxPages * (effectiveDelay + 3000)) / 60_000), [opts.maxPages, effectiveDelay])

  const start = async () => {
    setBusy(true)
    setError(null)
    try {
      await crawlApi(`/api/crawl/jobs/${job.id}/start`, {
        method: 'POST',
        idempotencyKey: key.current,
        body: JSON.stringify({ options: opts, acknowledgeTerms: true }),
      })
      onStarted()
    } catch (err) {
      setError(err instanceof CrawlApiError ? [err.message, ...(err.details ?? [])].join(' — ') : 'Could not start the crawl')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card>
      <SectionTitle hint="Step 2 — define the crawl scope and limits. Requests to the site are spaced out and never exceed these limits.">
        Configure crawl
      </SectionTitle>

      {!allowed && (
        <Alert severity="error" sx={{ mb: 2 }}>
          Crawling is not allowed for this site based on the discovery report. Fix the issue (or choose another URL) and run discovery again.
        </Alert>
      )}

      <Typography sx={{ fontSize: 13, fontWeight: 600, mb: 1 }}>What to crawl</Typography>
      <ToggleButtonGroup
        exclusive
        fullWidth
        value={opts.scopeMode}
        onChange={(_, v: ScopeMode | null) => v && setScopeMode(v)}
        sx={{ mb: 2, gap: 1.5, '& .MuiToggleButtonGroup-grouped': { border: '1px solid', borderColor: 'divider', borderRadius: '8px !important', m: 0 } }}
      >
        <ToggleButton value="site" sx={scopeButtonSx}>
          <Typography sx={{ fontSize: 15, fontWeight: 600 }}>Crawl this site only</Typography>
          <Typography sx={{ fontSize: 12.5, color: 'text.secondary' }}>Pages on {startUrl.host}</Typography>
        </ToggleButton>
        <ToggleButton value="domain" sx={scopeButtonSx}>
          <Typography sx={{ fontSize: 15, fontWeight: 600 }}>Crawl all sites on {domain || job.suggestedDomain}</Typography>
          <Typography sx={{ fontSize: 12.5, color: 'text.secondary' }}>{domain || job.suggestedDomain} and every subdomain (www., blog., shop. …)</Typography>
        </ToggleButton>
      </ToggleButtonGroup>
      <Box sx={{ display: 'flex', gap: 2, flexWrap: 'wrap', mb: 2 }}>
        {domainMode && (
          <TextField
            label="Domain"
            size="small"
            value={domain}
            onChange={e => set('domain', e.target.value.trim().toLowerCase())}
            helperText={`Crawls ${domain || '…'} and *.${domain || '…'}; each host's robots.txt is checked separately`}
            sx={{ width: 380 }}
          />
        )}
        <TextField
          select
          label="Protocols"
          size="small"
          value={protocolOf(opts.schemes)}
          onChange={e => set('schemes', PROTOCOLS.find(p => p.value === e.target.value)!.schemes)}
          helperText={`The start URL uses ${startScheme}`}
          sx={{ width: 180 }}
        >
          {PROTOCOLS.map(p => (
            <MenuItem key={p.value} value={p.value} disabled={!p.schemes.includes(startScheme)}>{p.label}</MenuItem>
          ))}
        </TextField>
      </Box>

      <Box sx={{ display: 'flex', gap: 2, flexWrap: 'wrap', mb: 2 }}>
        <NumField label="Max pages" value={opts.maxPages} min={1} max={CAPS.maxPages} onChange={n => set('maxPages', n)} />
        <NumField label="Max link depth" value={opts.maxDepth} min={0} max={CAPS.maxDepth} onChange={n => set('maxDepth', n)} helper={opts.maxDepth >= CAPS.maxDepth ? 'No limit' : `0 = start page only · ${CAPS.maxDepth} = no limit`} />
        <NumField
          label="Delay between requests (s)"
          value={opts.minDelayMs / 1000}
          min={CAPS.minDelayMsFloor / 1000}
          max={CAPS.minDelayMsCeil / 1000}
          step={0.5}
          onChange={n => set('minDelayMs', Math.round(n * 1000))}
          helper={robotsDelay > opts.minDelayMs ? `robots.txt requires ${robotsDelay / 1000}s — that wins` : 'per site, shared by all jobs'}
        />
        <NumField label="Max duration (min)" value={opts.maxDurationMin} min={1} max={CAPS.maxDurationMin} onChange={n => set('maxDurationMin', n)} />
      </Box>

      <Typography sx={{ fontSize: 13, fontWeight: 600, mb: 0.5 }}>Data to collect</Typography>
      <FormGroup row sx={{ mb: 1 }}>
        {(Object.keys(INCLUDE_LABELS) as IncludeType[]).map(t => (
          <FormControlLabel
            key={t}
            control={<Checkbox size="small" checked={opts.include.includes(t)} onChange={() => toggleInclude(t)} disabled={opts.include.length === 1 && opts.include.includes(t)} />}
            label={INCLUDE_LABELS[t]}
          />
        ))}
      </FormGroup>
      <Typography sx={{ fontSize: 12, color: 'text.disabled', mb: 2 }}>JSON API responses are detected automatically and flattened into rows.</Typography>

      <Accordion disableGutters elevation={0} sx={{ border: '1px solid', borderColor: 'divider', borderRadius: 1, mb: 2, '&:before': { display: 'none' } }}>
        <AccordionSummary expandIcon={<ExpandMoreIcon />}><Typography sx={{ fontSize: 14 }}>Advanced</Typography></AccordionSummary>
        <AccordionDetails sx={{ display: 'flex', gap: 2, flexWrap: 'wrap' }}>
          <NumField label="Parallel requests per site" value={opts.concurrency} min={1} max={CAPS.concurrency} onChange={n => set('concurrency', n)} helper="global, across all jobs" />
          <NumField label="Page timeout (s)" value={opts.pageTimeoutMs / 1000} min={CAPS.pageTimeoutMsFloor / 1000} max={CAPS.pageTimeoutMs / 1000} onChange={n => set('pageTimeoutMs', n * 1000)} />
          <NumField label="Retries per URL" value={opts.maxRetriesPerUrl} min={0} max={CAPS.maxRetriesPerUrl} onChange={n => set('maxRetriesPerUrl', n)} />
          <NumField label="Extra render wait (ms)" value={opts.extraWaitMs} min={0} max={CAPS.extraWaitMs} step={250} onChange={n => set('extraWaitMs', n)} />
          <Box sx={{ width: '100%' }}>
            <FormControlLabel
              control={<Switch checked={opts.maskPersonalData} onChange={e => set('maskPersonalData', e.target.checked)} disabled={!isAdmin} />}
              label="Mask personal data (emails, phone numbers, card numbers, IBANs)"
            />
            {!isAdmin && <Typography sx={{ fontSize: 12, color: 'text.disabled' }}>Only administrators can turn masking off.</Typography>}
          </Box>
        </AccordionDetails>
      </Accordion>

      <Alert severity="info" sx={{ mb: 2 }}>
        Up to {opts.maxPages.toLocaleString()} pages within {domainMode ? `${domain} and its subdomains` : startUrl.host} ({PROTOCOLS.find(p => p.value === protocolOf(opts.schemes))!.label}),
        at most one request every {(effectiveDelay / 1000).toFixed(1)}s per host (≈ {formatDuration(estimate)}
        {estimate > opts.maxDurationMin ? `, but the crawl stops after ${formatDuration(opts.maxDurationMin)}` : ''}).
        robots.txt is checked for every host and re-checked during the crawl; CAPTCHAs, logins and paywalls are never bypassed.
      </Alert>

      <FormControlLabel
        control={<Checkbox checked={ack} onChange={e => setAck(e.target.checked)} />}
        label={
          <Typography sx={{ fontSize: 14 }}>
            I have reviewed this site&apos;s Terms of Service and I am authorized to collect this data. I will only use it for its permitted purpose.
          </Typography>
        }
        sx={{ alignItems: 'flex-start', mb: 2, '& .MuiCheckbox-root': { pt: 0.25 } }}
      />

      <Box sx={{ display: 'flex', gap: 2, alignItems: 'center' }}>
        <Button
          variant="contained"
          disabled={!allowed || !ack || busy}
          onClick={start}
          startIcon={busy ? <CircularProgress size={14} color="inherit" /> : <PlayArrowIcon />}
        >
          Start crawl
        </Button>
      </Box>
      {error && <Alert severity="error" sx={{ mt: 2 }}>{error}</Alert>}
    </Card>
  )
}
