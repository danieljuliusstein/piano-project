import type { EvaluationResult } from '@/lib/evaluation-record'

export async function evaluateRecording(file: File, scoreId: string): Promise<EvaluationResult> {
  const body = new FormData()
  body.append('file', file)
  body.append('score_id', scoreId)

  const response = await fetch('/api/evaluate', { method: 'POST', body })
  const payload = await response.json() as EvaluationResult | { error?: string }
  if (!response.ok || !('pitch' in payload)) {
    throw new Error('error' in payload && payload.error ? payload.error : 'Evaluation failed.')
  }
  return payload
}
