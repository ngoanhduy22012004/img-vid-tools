import { useState, useRef, useCallback } from 'react'

// ── Module-level singleton ───────────────────────────────────────────
// Loaded once, reused across all exports in the same browser session.
// Terminates (and resets) on cancel so a fresh instance is created next run.

let _ffmpegInstance: import('@ffmpeg/ffmpeg').FFmpeg | null = null
let _isLoaded = false

const FFMPEG_LOCAL = '/ffmpeg'

async function acquireFFmpeg(
  onLog: (msg: string) => void,
  onProgress: (pct: number) => void,
): Promise<import('@ffmpeg/ffmpeg').FFmpeg> {
  const { FFmpeg } = await import('@ffmpeg/ffmpeg')

  if (_ffmpegInstance && _isLoaded) {
    // Re-attach fresh listeners for this run
    _ffmpegInstance.off('log', () => {})
    _ffmpegInstance.off('progress', () => {})
    _ffmpegInstance.on('log', ({ message }) => onLog(message))
    _ffmpegInstance.on('progress', ({ progress }) =>
      onProgress(Math.min(99, Math.round(progress * 100))),
    )
    return _ffmpegInstance
  }

  const ffmpeg = new FFmpeg()
  ffmpeg.on('log', ({ message }) => onLog(message))
  ffmpeg.on('progress', ({ progress }) =>
    onProgress(Math.min(99, Math.round(progress * 100))),
  )

  await ffmpeg.load({
    coreURL: `${FFMPEG_LOCAL}/ffmpeg-core.js`,
    wasmURL: `${FFMPEG_LOCAL}/ffmpeg-core.wasm`,
  })

  _ffmpegInstance = ffmpeg
  _isLoaded = true
  return ffmpeg
}

function terminateFFmpeg() {
  if (_ffmpegInstance) {
    try { _ffmpegInstance.terminate() } catch { /* ignore */ }
    _ffmpegInstance = null
    _isLoaded = false
  }
}

// ── Rotation detection ───────────────────────────────────────────────
// Run a no-output probe pass to read stream metadata from ffmpeg log output.

export async function detectVideoRotation(file: File): Promise<0 | 90 | 180 | 270> {
  const { FFmpeg } = await import('@ffmpeg/ffmpeg')
  const { fetchFile } = await import('@ffmpeg/util')

  const probe = new FFmpeg()
  let rotationFound: 0 | 90 | 180 | 270 = 0

  probe.on('log', ({ message }) => {
    const m = message.match(/rotate\s*:\s*(-?\d+)/i)
    if (m) {
      const deg = ((parseInt(m[1]) % 360) + 360) % 360
      if (deg === 90 || deg === 180 || deg === 270) rotationFound = deg as 90 | 180 | 270
    }
  })

  try {
    await probe.load({
      coreURL: `${FFMPEG_LOCAL}/ffmpeg-core.js`,
      wasmURL: `${FFMPEG_LOCAL}/ffmpeg-core.wasm`,
    })
    await probe.writeFile('probe.mp4', await fetchFile(file))
    // -i only: FFmpeg exits with error 1 but logs metadata — that's expected
    await probe.exec(['-i', 'probe.mp4']).catch(() => {})
  } finally {
    try { probe.terminate() } catch { /* ignore */ }
  }

  return rotationFound
}

// ── Hook ─────────────────────────────────────────────────────────────

export interface FFmpegRunOptions {
  /** Files to write before running: [fsName, File | Uint8Array] */
  inputFiles: [string, File | Uint8Array][]
  args: string[]
  /** Name of the output file inside the WASM FS */
  outputFile: string
}

export interface UseFFmpegReturn {
  processing: boolean
  progressPct: number
  stage: string
  error: string | null
  run: (opts: FFmpegRunOptions) => Promise<Uint8Array | null>
  cancel: () => void
}

export function useFFmpeg(): UseFFmpegReturn {
  const [processing, setProcessing] = useState(false)
  const [progressPct, setProgressPct] = useState(0)
  const [stage, setStage] = useState('')
  const [error, setError] = useState<string | null>(null)
  const cancelledRef = useRef(false)

  const run = useCallback(async (opts: FFmpegRunOptions): Promise<Uint8Array | null> => {
    setProcessing(true)
    setError(null)
    setProgressPct(0)
    cancelledRef.current = false

    const { fetchFile } = await import('@ffmpeg/util')

    try {
      setStage('Loading FFmpeg…')
      const ffmpeg = await acquireFFmpeg(
        (msg) => setStage(msg.slice(0, 120)), // truncate noisy log lines
        (pct) => setProgressPct(pct),
      )

      if (cancelledRef.current) return null

      setStage('Writing input files…')
      // Clean up stale files from previous run before writing new ones
      const filesToClean = [...opts.inputFiles.map(([n]) => n), opts.outputFile]
      for (const name of filesToClean) {
        try { await ffmpeg.deleteFile(name) } catch { /* file may not exist — that's fine */ }
      }
      for (const [name, data] of opts.inputFiles) {
        if (cancelledRef.current) return null
        const bytes = data instanceof File ? await fetchFile(data) : data
        await ffmpeg.writeFile(name, bytes)
      }

      if (cancelledRef.current) return null
      setStage('Encoding…')

      const exitCode = await ffmpeg.exec(opts.args)
      if (exitCode !== 0) throw new Error(`FFmpeg encoding failed (exit code ${exitCode})`)

      if (cancelledRef.current) return null
      setStage('Reading output…')

      const data = await ffmpeg.readFile(opts.outputFile)
      setProgressPct(100)
      setStage('Done')
      return data as Uint8Array
    } catch (err) {
      if (cancelledRef.current) {
        setStage('Cancelled')
        return null
      }
      const msg = err instanceof Error ? err.message : String(err)
      setError(msg)
      setStage('Error')
      return null
    } finally {
      setProcessing(false)
    }
  }, [])

  const cancel = useCallback(() => {
    cancelledRef.current = true
    terminateFFmpeg()
    setProcessing(false)
    setProgressPct(0)
    setStage('')
  }, [])

  return { processing, progressPct, stage, error, run, cancel }
}
