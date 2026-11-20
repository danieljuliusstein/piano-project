import type { ScoreInfo, ScoreNote } from '@/lib/score'

export const scoreStaves = ['treble', 'bass'] as const
export type ScoreStaff = typeof scoreStaves[number]

type NoteSpan = {
  startBeat: number
  endBeat: number
  notes: ScoreNote[]
}

export type ScoreSegment = NoteSpan & {
  duration: string
  dotted: boolean
  wholeMeasureRest: boolean
  tieFromPrevious: boolean
  tieToNext: boolean
}

export type ScoreMeasure = {
  number: number
  startBeat: number
  endBeat: number
  staves: Record<ScoreStaff, ScoreSegment[][]>
}

const durations = ([
  [4, 'w'], [2, 'h'], [1, 'q'], [0.5, '8'], [0.25, '16'],
  [0.125, '32'], [0.0625, '64'], [0.03125, '128'],
] as const).flatMap(([beats, duration]) => [
  { beats: beats * 1.5, duration, dotted: true },
  { beats, duration, dotted: false },
])

function groupVoices(notes: ScoreNote[]) {
  const chords = new Map<string, NoteSpan>()
  for (const note of notes) {
    const endBeat = note.startBeat + note.durationBeats
    const key = `${note.startBeat}:${endBeat}`
    const chord = chords.get(key)
    if (chord) chord.notes.push(note)
    else chords.set(key, { startBeat: note.startBeat, endBeat, notes: [note] })
  }

  const voices: NoteSpan[][] = [[]]
  const ordered = [...chords.values()].sort((a, b) => a.startBeat - b.startBeat || b.endBeat - a.endBeat)
  for (const chord of ordered) {
    chord.notes.sort((a, b) => a.midi - b.midi)
    const availableVoice = voices.find((voice) => !voice.length || voice[voice.length - 1].endBeat <= chord.startBeat)
    if (availableVoice) availableVoice.push(chord)
    else voices.push([chord])
  }
  return voices
}

function spellSpan(span: NoteSpan, startBeat: number, endBeat: number): ScoreSegment[] {
  const segments: ScoreSegment[] = []
  let beat = startBeat
  while (beat < endBeat) {
    const glyph = durations.find(({ beats }) => beats <= endBeat - beat)
    if (!glyph) throw new Error(`Unsupported written duration at beat ${beat}`)
    const end = beat + glyph.beats
    segments.push({
      startBeat: beat,
      endBeat: end,
      notes: span.notes,
      duration: glyph.duration,
      dotted: glyph.dotted,
      wholeMeasureRest: false,
      tieFromPrevious: span.notes.length > 0 && beat > span.startBeat,
      tieToNext: span.notes.length > 0 && end < span.endBeat,
    })
    beat = end
  }
  return segments
}

function fillVoice(spans: NoteSpan[], startBeat: number, endBeat: number, pickup: boolean): ScoreSegment[] {
  if (!spans.length && !pickup) {
    return [{ startBeat, endBeat, notes: [], duration: 'w', dotted: false, wholeMeasureRest: true,
      tieFromPrevious: false, tieToNext: false }]
  }

  const segments: ScoreSegment[] = []
  let beat = startBeat
  for (const span of spans) {
    const start = Math.max(span.startBeat, startBeat)
    const end = Math.min(span.endBeat, endBeat)
    segments.push(...spellSpan({ startBeat: beat, endBeat: start, notes: [] }, beat, start))
    segments.push(...spellSpan(span, start, end))
    beat = end
  }
  segments.push(...spellSpan({ startBeat: beat, endBeat, notes: [] }, beat, endBeat))
  return segments
}

export function buildScoreMeasures(score: ScoreInfo): ScoreMeasure[] {
  const voices = {
    treble: groupVoices(score.notes.filter((note) => note.staff === 'treble')),
    bass: groupVoices(score.notes.filter((note) => note.staff === 'bass')),
  }
  const { beatsPerBar, beatUnit, pickupBeats } = score.meter
  const beatsPerMeasure = beatsPerBar * 4 / beatUnit
  if (![beatsPerMeasure, pickupBeats, score.totalBeats].every(Number.isFinite) || beatsPerMeasure <= 0 || pickupBeats < 0) return []
  const measures: ScoreMeasure[] = []

  let startBeat = 0
  let number = pickupBeats > 0 ? 0 : 1
  while (startBeat < score.totalBeats) {
    const endBeat = startBeat + (number === 0 ? pickupBeats : beatsPerMeasure)
    const staffMeasure = (staff: ScoreStaff) => {
      const activeVoices = voices[staff]
        .map((voice) => voice.filter((span) => span.startBeat < endBeat && span.endBeat > startBeat))
        .filter((voice) => voice.length)
      return (activeVoices.length ? activeVoices : [[]]).map((voice) => fillVoice(voice, startBeat, endBeat, number === 0))
    }
    measures.push({ number, startBeat, endBeat, staves: { treble: staffMeasure('treble'), bass: staffMeasure('bass') } })
    startBeat = endBeat
    number += 1
  }
  return measures
}

export type ScoreMeasureWidth = { first: number; following: number }

export function pageScoreMeasures(
  measures: ScoreMeasure[], widths: ScoreMeasureWidth[], maximumWidth: number, barsPerPage: number,
): ScoreMeasure[][] {
  const pages: ScoreMeasure[][] = []
  let page: ScoreMeasure[] = []
  let usedWidth = 0
  let bars = 0
  measures.forEach((measure, index) => {
    const { first, following } = widths[index]
    if (page.length && (bars === barsPerPage || usedWidth + following > maximumWidth)) {
      pages.push(page)
      page = []
      usedWidth = 0
      bars = 0
    }
    usedWidth += page.length ? following : first
    page.push(measure)
    bars += Number(measure.number !== 0)
  })
  if (page.length) pages.push(page)
  return pages
}
