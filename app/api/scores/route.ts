import type { BackendScore } from '@/lib/score-catalog'

type BackendScoresResponse = {
  scores?: BackendScore[]
  error?: {
    message?: string
  }
}

const DEFAULT_BACKEND_URL = 'http://127.0.0.1:8000'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

function unavailableCatalog() {
  return Response.json({ scores: [], unavailable: true })
}

export async function GET() {
  try {
    const backendUrl = (process.env.PIANO_EVAL_API_URL ?? DEFAULT_BACKEND_URL).replace(/\/+$/, '')
    const headers: HeadersInit = {}
    if (process.env.PIANO_EVAL_API_TOKEN) {
      headers.Authorization = `Bearer ${process.env.PIANO_EVAL_API_TOKEN}`
    }

    const response = await fetch(`${backendUrl}/v1/scores`, {
      headers,
      cache: 'no-store',
      signal: AbortSignal.timeout(5000),
    })
    const payload = await response.json() as BackendScoresResponse
    if (!response.ok || !Array.isArray(payload.scores)) {
      const details = payload.error?.message ?? `Unexpected score catalog response (HTTP ${response.status}).`
      console.warn('Unable to load score catalog:', details)
      return unavailableCatalog()
    }
    return Response.json({ scores: payload.scores })
  } catch (error) {
    if (process.env.PIANO_EVAL_API_URL) {
      const details = error instanceof Error ? error.message : 'Unknown score service error'
      console.warn('Unable to load score catalog:', details)
    }
    return unavailableCatalog()
  }
}
