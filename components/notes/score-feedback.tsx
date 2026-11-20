import { midiNoteName } from '@/lib/performance'
import type { NoteResult } from '@/lib/score'
import { interpolatePosition, type PositionAnchor } from '@/lib/score-timing'
import { scoreStaves, type ScoreMeasure } from './score-layout'

type Finding = {
  id: string
  status: 'wrong' | 'missing' | 'extra'
  expected?: string
  heard?: string
  beat: number | null
}

export function displayPitch(spelling: string) {
  return spelling.replaceAll('#', '♯').replaceAll('b', '♭')
}

function spokenPitch(pitch: string) {
  return pitch.replaceAll('♯', ' sharp ').replaceAll('♭', ' flat ')
}

export function describePerformancePage(
  page: ScoreMeasure[], title: string, label: string, resultsByNote: ReadonlyMap<string, NoteResult>,
  extras: NoteResult[], timeMap: PositionAnchor[],
) {
  const findings: Finding[] = []
  const parts = scoreStaves.map((staff) => {
    const seen = new Set<string>()
    const measures = page.flatMap((measure) => {
      const descriptions = []
      for (const segment of measure.staves[staff].flat()) {
        for (const note of segment.notes) {
          if (seen.has(note.id)) continue
          seen.add(note.id)
          const result = resultsByNote.get(note.id)
          const pitch = displayPitch(note.spelling)
          const expected = `${segment.tieFromPrevious ? 'held ' : ''}${spokenPitch(pitch)}`
          if (result?.status === 'wrong') {
            const heard = result.heardMidi === undefined ? undefined : midiNoteName(result.heardMidi)
            descriptions.push(heard ? `${expected}, wrong, heard ${spokenPitch(heard)}` : `${expected}, wrong`)
            findings.push({ id: note.id, status: 'wrong', expected: pitch, heard, beat: segment.startBeat })
          } else if (result?.status === 'missing') {
            descriptions.push(`${expected}, missing`)
            findings.push({ id: note.id, status: 'missing', expected: pitch, beat: segment.startBeat })
          } else {
            descriptions.push(`${expected}, ${result?.status === 'matched' ? 'matched' : 'ungraded'}`)
          }
        }
      }
      return descriptions.length ? [`${measure.number === 0 ? 'Pickup' : `Measure ${measure.number}`}, ${descriptions.join('. ')}`] : []
    })
    return `${staff === 'treble' ? 'Treble' : 'Bass'} staff. ${measures.join('. ') || 'Rests'}.`
  })

  const start = page[0].startBeat
  const end = page[page.length - 1].endBeat
  const extraPitches = []
  for (const [index, result] of extras.entries()) {
    if (result.heardMidi === undefined) continue
    const beat = interpolatePosition(timeMap, result.onsetSeconds)
    if (beat !== null && (beat < start || beat >= end)) continue
    const heard = midiNoteName(result.heardMidi)
    findings.push({ id: `extra-${index}`, status: 'extra', heard, beat })
    extraPitches.push(spokenPitch(heard))
  }
  if (extraPitches.length) parts.push(`Extra pitches heard: ${extraPitches.join(', ')}.`)
  findings.sort((a, b) => (a.beat ?? Infinity) - (b.beat ?? Infinity))

  return { summary: `${title}, ${label}. ${parts.join(' ')}`, findings }
}

const labels = ['Matched', 'Wrong', 'Missing', 'Extra'] as const

export function ScoreFeedbackLegend() {
  return <ul className="notes-score-legend" aria-label="Score feedback legend">
    {labels.map((label) => <li key={label}>
      <span className="notes-score-legend-symbol" data-result={label.toLowerCase()} aria-hidden="true">
        {label === 'Wrong' ? '×' : label === 'Extra' ? '+' : ''}
      </span>{label}
    </li>)}
  </ul>
}

function FindingLabel({ finding }: { finding: Finding }) {
  const { status, expected, heard } = finding
  return <span className="notes-score-finding" data-finding={status}>
    {status === 'wrong' && <>Wrong <b>{expected}</b>{heard && <>
      {' '}<span aria-hidden="true">→</span><span className="sr-only">heard</span>{' '}<b>{heard}</b>
    </>}</>}
    {status === 'missing' && <>Missing <b>{expected}</b></>}
    {status === 'extra' && <>Extra <b>{heard}</b></>}
  </span>
}

export function ScoreFindings({ findings }: { findings: Finding[] }) {
  if (!findings.length) return null
  const wrong = findings.find(({ status }) => status === 'wrong')
  const extra = findings.find(({ status }) => status === 'extra')
  const preview = [...new Set([wrong, extra, ...findings].filter((finding) => finding !== undefined))].slice(0, 2)
  const rest = findings.filter((finding) => !preview.includes(finding))

  return <div className="notes-score-findings" aria-label="Performance feedback">
    {preview.map((finding) => <FindingLabel key={finding.id} finding={finding} />)}
    {!!rest.length && <details className="notes-score-more">
      <summary aria-label={`Show ${rest.length} more note results`}>+{rest.length}</summary>
      <ul>{rest.map((finding) => <li key={finding.id}><FindingLabel finding={finding} /></li>)}</ul>
    </details>}
  </div>
}
