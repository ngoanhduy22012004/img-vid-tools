// ── VTT / SRT utilities ──────────────────────────────────────────────

export interface VttCue {
  startSec: number
  endSec: number
  text: string
}

export function srtToVtt(srt: string): string {
  return (
    'WEBVTT\n\n' +
    srt
      .trim()
      .replace(/\r\n/g, '\n')
      .replace(/(\d{2}:\d{2}:\d{2}),(\d{3})/g, '$1.$2')
      .replace(/^\d+\n/gm, '')
  )
}

function timeToSec(t: string): number {
  // Accepts HH:MM:SS.mmm or MM:SS.mmm
  const parts = t.split(':')
  if (parts.length === 3) {
    return parseInt(parts[0]) * 3600 + parseInt(parts[1]) * 60 + parseFloat(parts[2])
  }
  if (parts.length === 2) {
    return parseInt(parts[0]) * 60 + parseFloat(parts[1])
  }
  return 0
}

export function parseVttCues(vtt: string): VttCue[] {
  const cues: VttCue[] = []
  const blocks = vtt.replace(/\r\n/g, '\n').split(/\n\n+/)

  for (const block of blocks) {
    const lines = block.trim().split('\n')
    const tsIdx = lines.findIndex((l) => l.includes('-->'))
    if (tsIdx === -1) continue

    const tsParts = lines[tsIdx].split('-->')
    const startStr = tsParts[0].trim().split(' ')[0]
    const endStr = tsParts[1].trim().split(' ')[0]

    const text = lines
      .slice(tsIdx + 1)
      .join('\n')
      .replace(/<[^>]+>/g, '') // strip inline tags
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .trim()

    if (!text) continue
    cues.push({ startSec: timeToSec(startStr), endSec: timeToSec(endStr), text })
  }
  return cues
}

// ── Drawtext escaping for burned-in subtitles ────────────────────────

/**
 * Escapes a string for use inside an FFmpeg drawtext filter value.
 * Order matters: backslash must be escaped first.
 */
export function escapeDrawtext(s: string): string {
  return s
    .replace(/\\/g, '\\\\') // backslash
    .replace(/'/g, "\\'") // single quote
    .replace(/:/g, '\\:') // colon (filter separator)
    .replace(/%/g, '\\%') // percent (used in format strings)
    .replace(/,/g, '\\,') // comma (filter chain separator)
    .replace(/;/g, '\\;') // semicolon
    .replace(/\[/g, '\\[') // filter graph brackets
    .replace(/\]/g, '\\]')
    .replace(/\n/g, ' ') // newlines → space
    .replace(/"/g, '\\"') // double quote
}

/**
 * Builds one drawtext filter per VTT cue with enable/time expressions.
 * Produces burned-in subtitles without requiring libass.
 */
export function cuesToDrawtextFilters(cues: VttCue[]): string[] {
  return cues.map((c) => {
    const safe = escapeDrawtext(c.text)
    return (
      `drawtext=text='${safe}'` +
      `:enable='between(t,${c.startSec.toFixed(3)},${c.endSec.toFixed(3)})'` +
      `:x=(w-tw)/2:y=h-th-30` +
      `:fontcolor=white:fontsize=22` +
      `:box=1:boxcolor=black@0.6:boxborderw=6`
    )
  })
}
