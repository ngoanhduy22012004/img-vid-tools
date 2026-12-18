'use client'
import { Box, Typography, Alert, Link, Divider, Tooltip } from '@mui/material'
import React from 'react'
import type { DiscoveryReport } from '@/types/crawl'
import { Card, SectionTitle, VerdictChip, fmtDate, safeHref } from './ui'

const ROBOTS_LABEL: Record<DiscoveryReport['robots']['status'], string> = {
  ok: 'Found and enforced',
  not_found: 'Not published (404)',
  forbidden: 'Access-restricted — treated as disallow all',
  unavailable: 'Could not be verified — crawling blocked',
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <Box sx={{ display: 'flex', gap: 2, py: 0.75, fontSize: 14 }}>
      <Typography sx={{ width: 190, flexShrink: 0, color: 'text.disabled', fontSize: 14 }}>{label}</Typography>
      <Box sx={{ minWidth: 0, wordBreak: 'break-word' }}>{children}</Box>
    </Box>
  )
}

export default function DiscoveryReportCard({ report }: { report: DiscoveryReport }) {
  const r = report.robots
  return (
    <Card>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, mb: 1 }}>
        <SectionTitle hint={`Checked ${fmtDate(report.discoveredAt)} · policy v${report.policyVersion}`}>Discovery report</SectionTitle>
        <Box sx={{ ml: 'auto' }}><VerdictChip verdict={report.verdict} /></Box>
      </Box>

      {report.reasons.length > 0 && (
        <Alert severity="error" sx={{ mb: 2 }}>
          {report.reasons.map((x, i) => <div key={i}>{x}</div>)}
        </Alert>
      )}
      {report.warnings.length > 0 && (
        <Alert severity="warning" sx={{ mb: 2 }}>
          {report.warnings.map((x, i) => <div key={i}>{x}</div>)}
        </Alert>
      )}

      <Row label="Start URL">{report.finalUrl}</Row>
      <Row label="Site checked">{report.origin} <span style={{ color: '#888' }}>· in step 2, choose this site only or all sites on its domain</span></Row>
      <Row label="robots.txt">
        {ROBOTS_LABEL[r.status]}
        {r.httpStatus ? ` · HTTP ${r.httpStatus}` : ''}
        {r.status === 'ok' && (r.startUrlAllowed ? ' · start URL allowed' : ' · start URL disallowed')}
        {r.crawlDelaySec ? ` · crawl-delay ${r.crawlDelaySec}s` : ''}
        {r.ruleSummary && (
          <Tooltip title={<pre style={{ margin: 0, fontSize: 11, whiteSpace: 'pre-wrap' }}>{r.ruleSummary}</pre>}>
            <Typography component="span" sx={{ ml: 1, fontSize: 12, color: 'primary.main', cursor: 'help' }}>rules</Typography>
          </Tooltip>
        )}
      </Row>
      <Row label="Sitemap">
        {report.sitemap.found ? `${report.sitemap.urlCount}${report.sitemap.sampled ? '+' : ''} URLs in scope` : 'Not found — links are discovered from pages'}
      </Row>
      <Row label="Content">
        {report.responseKind.toUpperCase()} · {report.rendering === 'dynamic' ? 'JavaScript-rendered' : report.rendering === 'static' ? 'Static' : 'Unknown'}
        {report.httpStatus ? ` · HTTP ${report.httpStatus}` : ''}
      </Row>
      <Row label="Access restrictions">{report.restrictions.length ? report.restrictions.join('; ') : 'None detected'}</Row>
      <Row label="Resolved addresses">{report.resolvedIps.join(', ') || '—'}</Row>

      <Divider sx={{ my: 1.5 }} />
      <Row label="Terms of Service">
        {report.termsLinks.length ? (
          report.termsLinks.map((t, i) => {
            const href = safeHref(t.href)
            return (
              <div key={i}>
                {href ? <Link href={href} target="_blank" rel="noopener noreferrer nofollow">{t.text || href}</Link> : t.text}
              </div>
            )
          })
        ) : (
          <Typography sx={{ fontSize: 14 }}>No terms link found — check the site manually.</Typography>
        )}
      </Row>
    </Card>
  )
}
