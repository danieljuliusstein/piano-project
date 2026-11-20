import { randomUUID } from 'node:crypto'
import { execFile } from 'node:child_process'
import { existsSync, promises as fs } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { promisify } from 'node:util'
import { analyzeTiming, type AlgorithmEvent } from '@/lib/timing'
import type { EvaluationRecord, EvaluationResult, PitchSummary } from '@/lib/evaluation-record'
import { saveEvaluation } from '@/lib/evaluation-store'
import type { ScoreFeedback } from '@/lib/score'
import { localScoreModels } from '@/lib/score-catalog'

const execFileAsync = promisify(execFile)
const MAX_FILE_SIZE = 25 * 1024 * 1024
const ALLOWED_EXTENSIONS = new Set(['.mp3', '.wav', '.m4a'])
const DEFAULT_BACKEND_URL = 'http://127.0.0.1:8000'

type BackendResult = Partial<ScoreFeedback> & {
  schema_version: string
  algorithm_version: string
  evaluation_id: string
  source: string
  score_id: string
  reference_bpm: number
  audio?: {
    duration_seconds?: number
  }
  pitch: PitchSummary
  events: Array<{
    event: number
    note_id?: string
    hand?: string
    bar?: number
    start_beat: number
    beats: number
    status: 'ok' | 'wrong' | 'missing'
    flags?: string[]
    expected: number[]
    observed: number[]
    start_seconds: number | null
    end_seconds: number | null
    confidence?: number
  }>
}

type BackendResponse = {
  status?: string
  result?: BackendResult
  error?: {
    message?: string
  }
}

function backendUrl() {
  return (process.env.PIANO_EVAL_API_URL ?? DEFAULT_BACKEND_URL).replace(/\/+$/, '')
}

function normalizeEvents(result: BackendResult): AlgorithmEvent[] {
  const secondsPerBeat = 60 / result.reference_bpm
  return result.events.map((event) => {
    const fallbackStart = event.start_beat * secondsPerBeat
    const fallbackEnd = fallbackStart + event.beats * secondsPerBeat
    return {
      event: event.event,
      start_beat: event.start_beat,
      beats: event.beats,
      status: event.status,
      expected: event.expected,
      observed: event.observed,
      start_seconds: event.start_seconds ?? fallbackStart,
      end_seconds: event.end_seconds ?? fallbackEnd,
      margin_db: event.confidence ?? null,
    }
  })
}

function resolveScoreId(form: FormData) {
  const scoreId = form.get('score_id')
  if (typeof scoreId === 'string' && scoreId.length > 0) return scoreId

  const model = form.get('model')
  if (typeof model !== 'string' || model.length === 0) return null
  const localEntry = Object.entries(localScoreModels).find(([, value]) => value === model)
  return localEntry?.[0] ?? model
}

async function evaluateLocally(file: File, model: string, extension: string): Promise<EvaluationResult> {
  const temporaryPath = path.join(os.tmpdir(), `piano-review-${randomUUID()}${extension}`)
  try {
    await fs.writeFile(temporaryPath, Buffer.from(await file.arrayBuffer()))
    const localEnvironment = [
      path.join(process.cwd(), '.venv', 'bin', 'python'),
      path.join(process.cwd(), '.venv', 'Scripts', 'python.exe'),
    ]
    const python = process.env.PYTHON_PATH ?? localEnvironment.find((candidate) => existsSync(candidate)) ?? 'python3'
    const cwd = path.join(process.cwd(), 'python')
    const { stdout } = await execFileAsync(
      python,
      [path.join(cwd, 'analyze_recording.py'), '--audio', temporaryPath, '--model', model],
      { cwd, maxBuffer: 4 * 1024 * 1024 },
    )
    return { ...JSON.parse(stdout.trim()) as EvaluationResult, source: file.name }
  } finally {
    await fs.unlink(temporaryPath).catch((error: NodeJS.ErrnoException) => {
      if (error.code !== 'ENOENT') console.error('Unable to remove temporary audio file:', error)
    })
  }
}

async function saveResult(result: EvaluationResult, song: string, duration?: number) {
  const { pitch, events, score, noteResults, timingAnchors, timingMisaligned } = result
  const timing = analyzeTiming(events)
  const rhythmAccuracy = timing.rhythmScore === null ? null : Math.round(timing.rhythmScore * 100)
  const record: EvaluationRecord = {
    id: result.evaluation_id || randomUUID(),
    createdAt: new Date().toISOString(),
    song,
    fileName: result.source,
    model: result.model,
    referenceBpm: Math.round(result.reference_bpm),
    durationSeconds: duration ?? events.at(-1)?.end_seconds ?? null,
    noteAccuracy: pitch.score,
    rhythmAccuracy,
    averageBpm: timing.averageBpm === null ? null : Math.round(timing.averageBpm),
    overallAccuracy: timing.rhythmScore === null
      ? pitch.score
      : Math.round((pitch.score + timing.rhythmScore * 100) / 2),
    pitch,
    events,
    score,
    noteResults,
    timingAnchors,
    timingMisaligned,
  }

  try {
    await saveEvaluation(record)
  } catch (error) {
    console.error('Unable to save evaluation:', error)
  }

  return Response.json({ ...result, savedAt: record.createdAt })
}

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function POST(request: Request) {
  try {
    const form = await request.formData()
    const file = form.get('file')
    const scoreId = resolveScoreId(form)

    if (!(file instanceof File) || !scoreId) {
      return Response.json({ error: 'An audio file and score ID are required.' }, { status: 400 })
    }

    const extension = path.extname(file.name).toLowerCase()
    if (!ALLOWED_EXTENSIONS.has(extension)) {
      return Response.json({ error: 'Only MP3, WAV, and M4A files are supported.' }, { status: 415 })
    }
    if (file.size === 0 || file.size > MAX_FILE_SIZE) {
      return Response.json({ error: 'Audio files must be between 1 byte and 25 MB.' }, { status: 413 })
    }

    if (Object.hasOwn(localScoreModels, scoreId)) {
      try {
        const result = await evaluateLocally(file, localScoreModels[scoreId as keyof typeof localScoreModels], extension)
        return await saveResult(result, scoreId)
      } catch (error) {
        console.error('Local audio evaluation failed:', error)
        return Response.json({ error: 'Evaluation failed. Make sure the Python analyzer is installed and the audio is a supported file.' }, { status: 500 })
      }
    }

    const upload = new FormData()
    upload.append('file', file, file.name)
    upload.append('score_id', scoreId)

    const headers: HeadersInit = {}
    if (process.env.PIANO_EVAL_API_TOKEN) {
      headers.Authorization = `Bearer ${process.env.PIANO_EVAL_API_TOKEN}`
    }

    const response = await fetch(`${backendUrl()}/v1/evaluations`, {
      method: 'POST',
      headers,
      body: upload,
      cache: 'no-store',
    })
    const payload = await response.json() as BackendResponse

    if (!response.ok || !payload.result) {
      const message = payload.error?.message ?? `Evaluation service returned HTTP ${response.status}.`
      return Response.json({ error: message }, { status: response.status >= 400 ? response.status : 502 })
    }

    const result = payload.result
    return await saveResult({
      source: file.name,
      model: result.score_id,
      reference_bpm: result.reference_bpm,
      pitch: result.pitch,
      events: normalizeEvents(result),
      evaluation_id: result.evaluation_id,
      algorithm_version: result.algorithm_version,
      score: result.score,
      noteResults: result.noteResults,
      timingAnchors: result.timingAnchors,
      timingMisaligned: result.timingMisaligned,
    }, result.score_id, result.audio?.duration_seconds)
  } catch (error) {
    const details = error instanceof Error ? error.message : 'Unknown evaluation service error'
    console.error('Audio evaluation request failed:', details)
    return Response.json(
      { error: 'Unable to reach the piano evaluation service.' },
      { status: 502 },
    )
  }
}
