// ── SEO metadata builder ─────────────────────────────────────────────

export function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

export function isoDuration(totalSec: number): string {
  const h = Math.floor(totalSec / 3600)
  const m = Math.floor((totalSec % 3600) / 60)
  const s = Math.floor(totalSec % 60)
  return `PT${h > 0 ? h + 'H' : ''}${m > 0 ? m + 'M' : ''}${s}S`
}

export interface SeoParams {
  title: string
  description: string
  durationSec: number
  outputName: string
  today: string
}

export function buildSeoTxt({ title, description, durationSec, outputName, today }: SeoParams): string {
  const safeTitle = title.trim() || '(add title)'
  const safeDesc = description.trim() || '(add description)'

  const jsonLd = JSON.stringify(
    {
      '@context': 'https://schema.org',
      '@type': 'VideoObject',
      name: safeTitle,
      description: safeDesc,
      thumbnailUrl: `https://yoursite.com/${outputName}_poster.jpg`,
      uploadDate: today,
      duration: isoDuration(durationSec),
      contentUrl: `https://yoursite.com/${outputName}.mp4`,
    },
    null,
    2,
  )

  const og = [
    `<meta property="og:type" content="video.other" />`,
    `<meta property="og:title" content="${escapeHtml(safeTitle)}" />`,
    `<meta property="og:description" content="${escapeHtml(safeDesc)}" />`,
    `<meta property="og:video" content="https://yoursite.com/${outputName}.mp4" />`,
    `<meta property="og:image" content="https://yoursite.com/${outputName}_poster.jpg" />`,
  ].join('\n')

  return [
    '=== JSON-LD VideoObject Schema ===',
    '',
    '<script type="application/ld+json">',
    jsonLd,
    '</script>',
    '',
    '',
    '=== Open Graph Meta Tags ===',
    '',
    og,
    '',
  ].join('\n')
}
