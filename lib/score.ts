export type ScoreMeter = {
  beatsPerBar: number
  beatUnit: number
  pickupBeats: number // Quarter-note units, like the score positions and durations below.
}

export type ScoreNote = {
  id: string
  midi: number
  spelling: string
  voice: 'melody' | 'harmony'
  staff: 'treble' | 'bass'
  startBeat: number
  durationBeats: number
  measure: number // 0 is the pickup, if present.
  beatInMeasure: number
}

export type ScoreInfo = {
  id: string
  title: string
  composer: string
  referenceBpm: number
  keySignature: string
  totalBeats: number
  meter: ScoreMeter
  notes: ScoreNote[]
}

export type NoteResult = {
  scoreNoteId: string | null
  status: 'matched' | 'wrong' | 'missing' | 'extra'
  expectedMidi?: number
  heardMidi?: number
  onsetSeconds: number
  releaseSeconds?: number
}

export type TimingAnchor = {
  beat: number
  seconds: number
  trusted: boolean
}

export type ScoreFeedback = {
  score: ScoreInfo
  noteResults: NoteResult[]
  timingAnchors: TimingAnchor[]
  timingMisaligned: boolean
}
