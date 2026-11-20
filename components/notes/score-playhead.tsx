'use client'

import { useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { interpolatePosition, mediaTimePrecision, type PositionAnchor } from '@/lib/score-timing'
import type { ScoreMeasure } from './score-layout'
import type { DrawnScoreNote, ScorePageGeometry } from './score-renderer'

type ScorePlayheadProps = {
  audioRef: RefObject<HTMLAudioElement | null>
  timeMap: PositionAnchor[]
  measures: ScoreMeasure[]
  geometry: ScorePageGeometry
  onFollowMeasure: (measure: number) => void
  onActiveNotesChange: (ids: string[]) => void
}

export function ScorePlayhead({ audioRef, timeMap, measures, geometry, onFollowMeasure, onActiveNotesChange }: ScorePlayheadProps) {
  const line = useRef<SVGLineElement>(null)
  const hasFollowed = useRef(false)
  const highlighted = useRef<DrawnScoreNote[]>([])
  const [activeNotes, setActiveNotes] = useState<DrawnScoreNote[]>([])

  useLayoutEffect(() => {
    const audio = audioRef.current
    const cursor = line.current
    if (!audio || !cursor) return

    let frame: number | null = null
    let followedMeasure: number | undefined

    function paint(follow: boolean) {
      if (!audio || !cursor) return
      const seconds = audio.currentTime
      const beat = audio.readyState > 0 ? interpolatePosition(timeMap, seconds, mediaTimePrecision) : null
      const containsBeat = (measure: { startBeat: number; endBeat: number }) =>
        beat !== null && measure.startBeat <= beat && beat < measure.endBeat

      if (follow && beat !== null) {
        const measure = measures.find(containsBeat)
        if (measure && measure.number !== followedMeasure) {
          followedMeasure = measure.number
          onFollowMeasure(measure.number)
        }
      }

      const visibleMeasure = geometry.measures.find(containsBeat)
      const x = visibleMeasure && beat !== null ? interpolatePosition(visibleMeasure.positions, beat) : null
      if (x !== null && beat !== null) {
        cursor.setAttribute('x1', String(x))
        cursor.setAttribute('x2', String(x))
        cursor.dataset.scoreBeat = String(beat)
        cursor.setAttribute('visibility', 'visible')
      } else {
        cursor.setAttribute('visibility', 'hidden')
        delete cursor.dataset.scoreBeat
      }

      const next = x !== null && beat !== null && seconds >= timeMap[0].at - mediaTimePrecision && !audio.ended
        ? geometry.notes.filter((note) => note.startBeat <= beat && beat < note.endBeat)
        : []
      if (next.length !== highlighted.current.length || next.some((note, index) => note !== highlighted.current[index])) {
        const notesChanged = next.length !== highlighted.current.length || next.some((note, index) => note.id !== highlighted.current[index]?.id)
        highlighted.current = next
        setActiveNotes(next)
        if (notesChanged) onActiveNotesChange(next.map((note) => note.id))
      }
    }

    function cancelFrame() {
      if (frame !== null) cancelAnimationFrame(frame)
      frame = null
    }

    function tick() {
      frame = null
      paint(true)
      if (audio && !audio.paused && !audio.ended) frame = requestAnimationFrame(tick)
    }

    function start() {
      cancelFrame()
      tick()
    }

    function stop() {
      cancelFrame()
      paint(true)
    }

    function seek() {
      followedMeasure = undefined
      paint(true)
    }

    function updatePausedPosition() {
      if (audio?.paused) paint(false)
    }

    const events = {
      play: start, pause: stop, ended: stop, seeking: seek, seeked: seek,
      loadedmetadata: seek, timeupdate: updatePausedPosition,
    }
    for (const [event, listener] of Object.entries(events)) audio.addEventListener(event, listener)

    if (audio.paused) paint(!hasFollowed.current)
    else start()
    hasFollowed.current = true

    return () => {
      cancelFrame()
      for (const [event, listener] of Object.entries(events)) audio.removeEventListener(event, listener)
    }
  }, [audioRef, timeMap, measures, geometry, onFollowMeasure, onActiveNotesChange])

  return <svg className="notes-score-playhead" viewBox={`0 0 ${geometry.width} ${geometry.height}`} aria-hidden="true">
    <line ref={line} className="notes-score-cursor" y1={geometry.top} y2={geometry.bottom}
      visibility="hidden" vectorEffect="non-scaling-stroke" />
    {activeNotes.map((note) => <ellipse key={`${note.id}:${note.startBeat}`} className="notes-score-active"
      data-active-score-note-id={note.id} cx={note.x} cy={note.y} rx={note.radius} ry={6.5} vectorEffect="non-scaling-stroke" />)}
  </svg>
}
