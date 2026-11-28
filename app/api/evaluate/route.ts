import { randomUUID } from 'node:crypto'
import { execFile } from 'node:child_process'
import { existsSync, promises as fs } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { promisify } from 'node:util'
import { analyzeTiming, type AlgorithmEvent } from '@/lib/timing'
import type { EvaluationRecord, PitchSummary } from '@/lib/evaluation-record'
import { saveEvaluation } from '@/lib/evaluation-store'

const execFileAsync = promisify(execFile)
const MAX_FILE_SIZE = 25 * 1024 * 1024
const ALLOWED_EXTENSIONS = new Set(['.mp3', '.wav', '.m4a'])
const DEFAULT_BACKEND_URL = 'http://127.0.0.1:8000'
const LOCAL_MODEL_BY_SCORE_ID: Record<string, string> = {
  ode_melody: 'ode_to_joy_without_harmony',
  ode_harmony: 'ode_to_joy_full_with_harmony', // the full 8-bar theme, which is what players record
  ode_full_melody: 'ode_to_joy_full_without_harmony',
  ode_full_harmony: 'ode_to_joy_full_with_harmony',
  fur_elise_melody: 'fur_elise_without_harmony',
  fur_elise_harmony: 'fur_elise_with_harmony',
}
const LEGACY_SCORE_ID_BY_MODEL: Record<string, string> = Object.fromEntries(
  Object.entries(LOCAL_MODEL_BY_SCORE_ID).map(([scoreId, model]) => [model, scoreId]),
)

type AnalyzerEvent = Pick<AlgorithmEvent, 'event' | 'start_beat' | 'beats' | 'status' | 'expected' | 'observed'> & {
  start_seconds: number | null
  end_seconds: number | null
  margin_db?: number | null
  confidence?: number
}

type AnalyzerResult = {
  schema_version?: string
  algorithm_version?: string
  evaluation_id?: string
  source?: string
  model?: string
  score_id?: string
  reference_bpm: number
  audio?: {
    duration_seconds?: number
  }
  pitch: PitchSummary
  events: AnalyzerEvent[]
}

type BackendResponse = {
  status?: string
  result?: AnalyzerResult
  error?: {
    message?: string
  }
}

function resolvePython() {
  if (process.env.PYTHON_PATH) return process.env.PYTHON_PATH
  const localEnvironment = [
    path.join(process.cwd(), '.venv', 'Scripts', 'python.exe'),
    path.join(process.cwd(), '.venv', 'bin', 'python'),
  ]
  return localEnvironment.find((candidate) => existsSync(candidate))
    ?? (process.platform === 'win32' ? 'python' : 'python3')
}

function backendUrl() {
  return (process.env.PIANO_EVAL_API_URL ?? DEFAULT_BACKEND_URL).replace(/\/+$/, '')
}

function normalizeEvents(events: AnalyzerEvent[], referenceBpm: number): AlgorithmEvent[] {
  const secondsPerBeat = 60 / referenceBpm
  return events.map((event) => {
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
      margin_db: event.margin_db ?? event.confidence ?? null,
    }
  })
}

function resolveScoreId(form: FormData) {
  const scoreId = form.get('score_id')
  if (typeof scoreId === 'string' && scoreId.length > 0) return scoreId

  const model = form.get('model')
  if (typeof model !== 'string' || model.length === 0) return null
  return LEGACY_SCORE_ID_BY_MODEL[model] ?? model
}

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function POST(request: Request) {
  let temporaryPath: string | undefined
  let activeAnalyzer: 'local Python analyzer' | 'FastAPI service' = 'FastAPI service'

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

    let result: AnalyzerResult
    const localModel = LOCAL_MODEL_BY_SCORE_ID[scoreId]
    if (localModel) {
      activeAnalyzer = 'local Python analyzer'
      temporaryPath = path.join(os.tmpdir(), `piano-review-${randomUUID()}${extension}`)
      await fs.writeFile(temporaryPath, Buffer.from(await file.arrayBuffer()))

      const script = path.join(process.cwd(), 'python', 'analyze_recording.py')
      const { stdout } = await execFileAsync(
        resolvePython(),
        [script, '--audio', temporaryPath, '--model', localModel],
        {
          cwd: path.join(process.cwd(), 'python'),
          maxBuffer: 8 * 1024 * 1024,
          timeout: 120_000,
        },
      )
      result = JSON.parse(stdout.trim()) as AnalyzerResult
    } else {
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
      result = payload.result
    }

    const events = normalizeEvents(result.events, result.reference_bpm)
    const timing = analyzeTiming(events)
    const referenceBpm = Math.round(result.reference_bpm)
    const modelName = result.model ?? result.score_id ?? scoreId
    const record: EvaluationRecord = {
      id: result.evaluation_id || randomUUID(),
      createdAt: new Date().toISOString(),
      song: scoreId,
      fileName: file.name,
      model: modelName,
      referenceBpm,
      durationSeconds: result.audio?.duration_seconds
        ?? events.at(-1)?.end_seconds
        ?? null,
      noteAccuracy: result.pitch.score,
      rhythmAccuracy: timing.rhythmScore === null ? null : Math.round(timing.rhythmScore * 100),
      averageBpm: timing.averageBpm === null ? null : Math.round(timing.averageBpm),
      overallAccuracy: timing.rhythmScore === null
        ? result.pitch.score
        : Math.round((result.pitch.score + timing.rhythmScore * 100) / 2),
      pitch: result.pitch,
      events,
    }

    try {
      await saveEvaluation(record)
    } catch (saveError) {
      console.error('Unable to save evaluation:', saveError)
    }

    return Response.json({
      source: file.name,
      model: modelName,
      score_id: scoreId,
      reference_bpm: result.reference_bpm,
      pitch: result.pitch,
      events,
      savedAt: record.createdAt,
      evaluation_id: result.evaluation_id,
      algorithm_version: result.algorithm_version,
    })
  } catch (error) {
    const details = error instanceof Error ? error.message : 'Unknown evaluation service error'
    console.error(`Audio evaluation failed with ${activeAnalyzer}:`, details)
    return Response.json(
      {
        error: activeAnalyzer === 'local Python analyzer'
          ? 'Local evaluation failed. Install the Python requirements and make sure the local analyzer can run.'
          : 'Unable to reach the piano evaluation service.',
      },
      { status: activeAnalyzer === 'local Python analyzer' ? 500 : 502 },
    )
  } finally {
    if (temporaryPath) {
      await fs.unlink(temporaryPath).catch((error) => {
        console.error('Unable to remove temporary audio file:', error)
      })
    }
  }
}
