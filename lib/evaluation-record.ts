import type { ScoreFeedback } from '@/lib/score'
import type { AlgorithmEvent, AnalysisResult } from '@/lib/timing'

export type SongId = 'elise' | 'joy'

export type PitchSummary = {
  score: number
  precision: number
  recall: number
  f1: number
  correct: number
  expected: number
  missing: number
  wrong: number
  insertions: number
}

export type EvaluationResult = AnalysisResult & ScoreFeedback & {
  reference_bpm: number
  pitch: PitchSummary
  savedAt?: string
}

export type EvaluationRecord = Partial<ScoreFeedback> & {
  id: string
  createdAt: string
  song: SongId
  fileName: string
  model: string
  referenceBpm: number
  durationSeconds: number | null
  noteAccuracy: number
  rhythmAccuracy: number | null
  averageBpm: number | null
  overallAccuracy: number
  pitch: PitchSummary
  events: AlgorithmEvent[]
}
