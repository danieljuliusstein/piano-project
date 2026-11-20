'use client'

import { useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import type { NoteResult, ScoreInfo, TimingAnchor } from '@/lib/score'
import { buildScoreTimeMap, interpolatePosition, mediaTimePrecision } from '@/lib/score-timing'
import { describePerformancePage, displayPitch, ScoreFeedbackLegend, ScoreFindings } from './score-feedback'
import { buildScoreMeasures, pageScoreMeasures, type ScoreMeasure, type ScoreMeasureWidth } from './score-layout'
import { ScorePlayhead } from './score-playhead'
import { ScoreSeekTargets } from './score-seek-targets'
import { measureScoreWidths, renderScorePage, scoreContentsWidth, type ScorePageGeometry, type VexFlowModule } from './score-renderer'

function pageLabel(page: ScoreMeasure[]) {
  const hasPickup = page[0].number === 0
  const first = page[hasPickup ? 1 : 0]?.number
  const last = page[page.length - 1].number
  if (first === undefined) return 'Pickup'
  const bars = first === last ? `Measure ${first}` : `Measures ${first}–${last}`
  return hasPickup ? `Pickup · ${bars}` : bars
}

type NotesPlayback = {
  audioRef: RefObject<HTMLAudioElement | null>
  hasRecording: boolean
  playing: boolean
  timingAnchors?: TimingAnchor[]
  timingMisaligned: boolean
  noteResults?: NoteResult[]
  onSeek?: (seconds: number) => void
}

function ScoreView({ score, audioRef, hasRecording, playing, timingAnchors, timingMisaligned, noteResults, onSeek }: NotesPlayback & { score: ScoreInfo }) {
  const drawing = useRef<HTMLDivElement>(null)
  const [engraving, setEngraving] = useState<{ module: VexFlowModule; measures: ScoreMeasure[]; widths: ScoreMeasureWidth[] } | null>(null)
  const [width, setWidth] = useState(0)
  const [selectedMeasure, setSelectedMeasure] = useState(0)
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading')
  const [geometry, setGeometry] = useState<ScorePageGeometry | null>(null)
  const [activeNoteIds, setActiveNoteIds] = useState<string[]>([])

  const measures = useMemo(() => {
    try {
      return buildScoreMeasures(score)
    } catch {
      return []
    }
  }, [score])
  const timeMap = useMemo(() => buildScoreTimeMap(timingAnchors ?? []), [timingAnchors])
  const { resultsByNote, extras } = useMemo(() => {
    const resultsByNote = new Map<string, NoteResult>()
    const extras: NoteResult[] = []
    for (const result of noteResults ?? []) {
      if (result.status === 'extra') extras.push(result)
      else if (result.scoreNoteId !== null) resultsByNote.set(result.scoreNoteId, result)
    }
    return { resultsByNote, extras }
  }, [noteResults])
  const followsRecording = hasRecording && !timingMisaligned && timeMap.length >= 2
  const barsPerPage = width >= 540 ? 4 : 2
  const pages = useMemo(() => engraving?.measures === measures
    ? pageScoreMeasures(measures, engraving.widths, scoreContentsWidth(width), barsPerPage)
    : [], [engraving, measures, width, barsPerPage])
  const pageIndex = Math.max(0, pages.findIndex((page) => page.some(({ number }) => number === selectedMeasure)))
  const page = pages[pageIndex]
  const pageFeedback = useMemo(() => page
    ? describePerformancePage(page, score.title, pageLabel(page), resultsByNote, extras, followsRecording ? timeMap : [])
    : null, [page, score.title, resultsByNote, extras, followsRecording, timeMap])
  const activePitches = useMemo(() => score.notes.filter((note) => activeNoteIds.includes(note.id))
    .sort((a, b) => a.midi - b.midi).map((note) => displayPitch(note.spelling)), [score, activeNoteIds])
  const seekTargets = useMemo(() => {
    if (!onSeek || !geometry || !followsRecording) return []

    const beatToSeconds = timeMap.map(({ at, value }) => ({ at: value, value: at }))
    const firstBeat = beatToSeconds[0].at
    const lastBeat = beatToSeconds[beatToSeconds.length - 1].at
    const notesById = new Map(score.notes.map((note) => [note.id, note]))
    return geometry.notes.flatMap((segment) => {
      const note = notesById.get(segment.id)
      // A tied segment seeks to the written note's attack. Outside the
      // trusted range we have no reliable time to offer for that attack.
      if (!note || note.startBeat < firstBeat || note.startBeat > lastBeat) return []
      const seconds = interpolatePosition(beatToSeconds, note.startBeat)
      if (seconds === null) return []
      const location = note.measure === 0 ? 'in the pickup' : `in measure ${note.measure}`
      const beat = note.beatInMeasure * score.meter.beatUnit / 4 + 1
      return [{ ...segment, seconds: seconds + mediaTimePrecision, key: `${segment.id}:${segment.startBeat}`,
        label: `Seek to ${displayPitch(note.spelling)} ${location}, beat ${beat}` }]
    }).sort((a, b) => a.startBeat - b.startBeat || a.y - b.y)
  }, [followsRecording, geometry, onSeek, score, timeMap])
  const timingNotice = status === 'ready' && hasRecording && !followsRecording &&
    <span className="notes-score-sync-message" role="status">Score timing unavailable</span>
  const nowPlaying = status === 'ready' && followsRecording &&
    <p className="notes-score-now" aria-live={playing ? 'off' : 'polite'}>
      {activePitches.length ? <>
        <span className="notes-score-now-symbol" aria-hidden="true" />
        <span>Now<span className="sr-only"> in the score</span></span>
        <b>{activePitches.join(' + ')}</b>
      </> : seekTargets.length ? 'Tap a note to seek' : 'No active notes'}
    </p>

  useEffect(() => {
    if (!measures.length) return
    let current = true
    async function loadEngraving() {
      // This entry point bundles the fonts. Wait for the face data before
      // VexFlow measures text, noteheads, and accidentals.
      const module = await import('vexflow/bravura')
      const faces = await Promise.all([document.fonts.load('16px Bravura', '\uE050'), document.fonts.load('16px Academico', '1')])
      if (faces.some((font) => font.length === 0)) throw new Error('Score fonts are unavailable.')
      if (current) setEngraving({ module, measures, widths: measureScoreWidths(module, score, measures) })
    }
    loadEngraving().catch((error: unknown) => {
      if (!current) return
      console.error('Unable to prepare the reference score', error)
      setStatus('error')
    })
    return () => { current = false }
  }, [measures, score])

  useEffect(() => {
    const target = drawing.current
    if (!target) return
    const resize = () => setWidth(Math.floor(target.getBoundingClientRect().width))
    resize()
    const observer = new ResizeObserver(resize)
    observer.observe(target)
    return () => observer.disconnect()
  }, [measures.length])

  useLayoutEffect(() => {
    const target = drawing.current
    if (!target || !engraving || !page || width <= 0) return
    target.replaceChildren()
    try {
      setGeometry(renderScorePage(engraving.module, target, score, page, width, resultsByNote))
      setStatus('ready')
    } catch (error) {
      target.replaceChildren()
      setGeometry(null)
      console.error('Unable to render the reference score', error)
      setStatus('error')
    }
  }, [engraving, score, page, width, resultsByNote])

  if (!measures.length) return <p className="notes-score-message">Score unavailable for this evaluation.</p>

  return <section className="notes-score" aria-label="Reference score">
    <div className="notes-score-display">
      <div role={status === 'ready' ? 'img' : undefined} aria-label={status === 'ready' ? pageFeedback?.summary : undefined}>
        <div className="notes-score-drawing" ref={drawing} aria-hidden="true" />
        {geometry && followsRecording && <ScorePlayhead audioRef={audioRef} timeMap={timeMap}
          measures={measures} geometry={geometry} onFollowMeasure={setSelectedMeasure} onActiveNotesChange={setActiveNoteIds} />}
      </div>
      {geometry && onSeek && seekTargets.length > 0 && <ScoreSeekTargets geometry={geometry} targets={seekTargets} onSeek={onSeek} />}
    </div>
    {status !== 'ready' && <p className="notes-score-message" role="status">
      {status === 'loading' ? 'Loading score…' : 'The reference score could not be displayed.'}
    </p>}
    {page && pages.length > 1 && <nav className="notes-score-pages" aria-label="Score pages">
      <button type="button" aria-label="Previous score page" disabled={pageIndex === 0 || (playing && followsRecording)}
        onClick={() => setSelectedMeasure(pages[pageIndex - 1][0].number)}><ChevronLeft aria-hidden="true" /></button>
      <div><span aria-live="polite">{pageLabel(page)}</span>{timingNotice || nowPlaying}</div>
      <button type="button" aria-label="Next score page" disabled={pageIndex === pages.length - 1 || (playing && followsRecording)}
        onClick={() => setSelectedMeasure(pages[pageIndex + 1][0].number)}><ChevronRight aria-hidden="true" /></button>
    </nav>}
    {pages.length <= 1 && (timingNotice || nowPlaying)}
    {status === 'ready' && page && pageFeedback && <>
      <ScoreFeedbackLegend />
      <ScoreFindings key={page[0].number} findings={pageFeedback.findings} />
    </>}
  </section>
}

export function NotesView({ score, ...playback }: NotesPlayback & { score?: ScoreInfo }) {
  if (!score?.notes?.length) return <p className="notes-score-message">Score unavailable for this evaluation.</p>
  return <ScoreView key={score.id} score={score} {...playback} />
}
