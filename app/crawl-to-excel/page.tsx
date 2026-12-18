'use client'
import ArrowBackIcon from '@mui/icons-material/ArrowBack'
import { Box, Typography, Alert, Button, Link } from '@mui/material'
import NextLink from 'next/link'
import React, { useCallback, useEffect, useRef, useState } from 'react'
import { crawlApi, CrawlApiError } from '@/app/components/crawl/api'
import ConfigureForm from '@/app/components/crawl/ConfigureForm'
import DiscoverForm from '@/app/components/crawl/DiscoverForm'
import DiscoveryReportCard from '@/app/components/crawl/DiscoveryReportCard'
import ExportPanel from '@/app/components/crawl/ExportPanel'
import JobHistory from '@/app/components/crawl/JobHistory'
import ResultPreview from '@/app/components/crawl/ResultPreview'
import RunPanel from '@/app/components/crawl/RunPanel'
import { ACTIVE_STATUSES } from '@/app/components/crawl/ui'
import Navbar from '@/app/components/Navbar'
import type { JobDetailDto, JobSummaryDto, SheetInfo, SheetKey } from '@/types/crawl'

function readJobParam(): string | null {
  if (typeof window === 'undefined') return null
  return new URLSearchParams(window.location.search).get('job')
}

export default function CrawlToExcelPage() {
  // Set only when the server asks for a token (401); in single-user mode it never does.
  const [signInNeeded, setSignInNeeded] = useState(false)
  const [ready, setReady] = useState(false)
  const [jobId, setJobId] = useState<string | null>(null)
  const [job, setJob] = useState<JobDetailDto | null>(null)
  const [jobs, setJobs] = useState<JobSummaryDto[]>([])
  const [isAdmin, setIsAdmin] = useState(false)
  const [showAll, setShowAll] = useState(false)
  const [sheets, setSheets] = useState<SheetInfo[]>([])
  const [selected, setSelected] = useState<Set<SheetKey>>(new Set())
  const touched = useRef(false)
  const [refreshKey, setRefreshKey] = useState(0)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    setJobId(readJobParam())
    setReady(true)
    const onPop = () => setJobId(readJobParam())
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [])

  const open = (id: string | null) => {
    const url = id ? `/crawl-to-excel?job=${id}` : '/crawl-to-excel'
    window.history.pushState(null, '', url)
    touched.current = false
    setSheets([])
    setSelected(new Set())
    setJob(null)
    setJobId(id)
  }

  const handleError = (err: unknown) => {
    if (err instanceof CrawlApiError && err.status === 401) setSignInNeeded(true)
    setError(err instanceof CrawlApiError ? err.message : 'Request failed')
  }

  const loadJobs = useCallback(async () => {
    try {
      const res = await crawlApi<{ jobs: JobSummaryDto[]; isAdmin: boolean }>(`/api/crawl/jobs${showAll ? '?all=1' : ''}`)
      setJobs(res.jobs)
      setIsAdmin(res.isAdmin)
      setError(null)
    } catch (err) {
      handleError(err)
    }
  }, [showAll])

  const loadJob = useCallback(async () => {
    if (!jobId) return
    try {
      const res = await crawlApi<{ job: JobDetailDto; isAdmin: boolean }>(`/api/crawl/jobs/${jobId}`)
      setJob(res.job)
      setIsAdmin(res.isAdmin)
      setError(null)
      if (res.job.status !== 'discovered') {
        const s = await crawlApi<{ sheets: SheetInfo[] }>(`/api/crawl/jobs/${jobId}/sheets`)
        setSheets(s.sheets)
        if (!touched.current) setSelected(new Set(s.sheets.map(x => x.key)))
      }
    } catch (err) {
      handleError(err)
    }
  }, [jobId])

  useEffect(() => {
    if (!ready || signInNeeded) return
    if (jobId) loadJob()
    else loadJobs()
  }, [ready, signInNeeded, jobId, loadJob, loadJobs])

  // Live updates while a run is active.
  const active = !!job && ACTIVE_STATUSES.includes(job.status)
  useEffect(() => {
    if (!active) return
    const t = setInterval(() => {
      loadJob()
      setRefreshKey(k => k + 1)
    }, 2500)
    return () => clearInterval(t)
  }, [active, loadJob])

  const toggleSheet = (key: SheetKey) => {
    touched.current = true
    setSelected(prev => {
      const next = new Set(prev)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }

  const hasResults = !!job && job.status !== 'discovered' && sheets.length > 0 && (job.counters.fetched > 0 || job.counters.succeeded > 0)

  return (
    <Box sx={{ minHeight: '100vh', bgcolor: 'background.default' }}>
      <Navbar />
      <Box sx={{ maxWidth: 1280, mx: 'auto', p: '32px 24px 60px', display: 'flex', flexDirection: 'column', gap: 3 }}>
        <Box>
          <Typography variant="h1" sx={{ fontSize: 30, mb: 0.5 }}>Crawl to Excel</Typography>
          <Typography sx={{ color: 'text.disabled', fontSize: 15 }}>
            Collect tables, text, links, images and JSON from a website into an Excel file — politely, within robots.txt and the site&apos;s rules.
          </Typography>
        </Box>

        {signInNeeded && (
          <Alert severity="warning" action={<Button component={NextLink} href="/data-import/settings" size="small">Open Settings</Button>}>
            Sign-in required: add your backend bearer token in Data Import → Settings. Crawl jobs are tied to your account.
          </Alert>
        )}
        {error && !signInNeeded && <Alert severity="error" onClose={() => setError(null)}>{error}</Alert>}

        {ready && !signInNeeded && !jobId && (
          <>
            <DiscoverForm onCreated={j => open(j.id)} />
            <JobHistory jobs={jobs} isAdmin={isAdmin} showAll={showAll} onShowAll={setShowAll} onOpen={id => open(id)} onDeleted={loadJobs} />
          </>
        )}

        {ready && !signInNeeded && jobId && (
          <>
            <Link component="button" onClick={() => open(null)} underline="hover" sx={{ alignSelf: 'flex-start', display: 'flex', alignItems: 'center', gap: 0.5, fontSize: 14 }}>
              <ArrowBackIcon fontSize="small" /> All crawls
            </Link>
            {job && <DiscoveryReportCardToggle job={job} />}
            {job?.status === 'discovered' && <ConfigureForm job={job} isAdmin={isAdmin} onStarted={loadJob} />}
            {job && job.status !== 'discovered' && <RunPanel job={job} onChanged={loadJob} />}
            {job && hasResults && (
              <>
                <ResultPreview jobId={job.id} sheets={sheets} selected={selected} onToggle={toggleSheet} refreshKey={refreshKey} />
                <ExportPanel jobId={job.id} sheets={sheets} selected={selected} isAdmin={isAdmin} />
              </>
            )}
          </>
        )}
      </Box>
    </Box>
  )
}

/** Full report before the crawl starts; collapsed to a link afterwards. */
function DiscoveryReportCardToggle({ job }: { job: JobDetailDto }) {
  const [show, setShow] = useState(false)
  if (job.status === 'discovered' || show) return <DiscoveryReportCard report={job.discovery} />
  return (
    <Typography sx={{ fontSize: 13, color: 'text.disabled' }}>
      {job.startUrl} ·{' '}
      <Link component="button" onClick={() => setShow(true)} sx={{ fontSize: 13 }}>show discovery report</Link>
    </Typography>
  )
}
