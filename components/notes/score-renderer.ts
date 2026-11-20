import type { RenderContext, Stave, StaveNote } from 'vexflow/bravura'
import type { NoteResult, ScoreInfo } from '@/lib/score'
import type { PositionAnchor } from '@/lib/score-timing'
import { scoreStaves, type ScoreMeasure, type ScoreMeasureWidth, type ScoreSegment } from './score-layout'

export type VexFlowModule = typeof import('vexflow/bravura')

const leftMargin = 23
const rightMargin = 8
const engravingHeight = 161

function scoreScale(width: number) {
  return width < 400 ? 0.78 : 0.98
}

export function scoreContentsWidth(width: number) {
  return width / scoreScale(width) - leftMargin - rightMargin
}

type EngravedSegment = { glyph: StaveNote; segment: ScoreSegment }
type NoteHead = EngravedSegment & { index: number }

export type DrawnScoreNote = Pick<ScoreSegment, 'startBeat' | 'endBeat'> & {
  id: string
  x: number
  y: number
  radius: number
}

export type ScorePageGeometry = {
  width: number
  height: number
  top: number
  bottom: number
  measures: { startBeat: number; endBeat: number; positions: PositionAnchor[] }[]
  notes: DrawnScoreNote[]
}

function engraveMeasure(
  vf: VexFlowModule, context: RenderContext, score: ScoreInfo, measure: ScoreMeasure, first: boolean,
) {
  const { beatsPerBar, beatUnit } = score.meter
  const timeSignature = `${beatsPerBar}/${beatUnit}`
  const length = measure.endBeat - measure.startBeat
  const scaleMap = new vf.Music().createScaleMap(score.keySignature)
  const staves = scoreStaves.map((staff, staffIndex) => {
    const stave = new vf.Stave(0, staffIndex === 0 ? 25 : 84, 200, { clef: staff, spaceAboveStaffLn: 0 })
      .setContext(context)
    if (first) {
      stave.addClef(staff).addKeySignature(score.keySignature)
      if (measure.startBeat === 0) stave.addTimeSignature(timeSignature)
    }
    if (staffIndex === 0) stave.setMeasure(measure.number)
    if (measure.endBeat >= score.totalBeats) stave.setEndBarType(vf.Barline.type.END)

    const staffVoices = measure.staves[staff]
    const voices = staffVoices.map((segments, index) => {
      const stemDirection = index % 2 === 0 ? vf.Stem.UP : vf.Stem.DOWN
      const notation = segments.map((segment) => {
        const keys = segment.notes.map((note) => note.spelling.toLowerCase().replace(/(-?\d+)$/, '/$1'))
        const glyph = new vf.StaveNote({
          clef: staff,
          keys: keys.length ? keys : [staff === 'treble' ? 'b/4' : 'd/3'],
          duration: segment.duration,
          dots: Number(segment.dotted),
          type: keys.length ? 'n' : 'r',
          alignCenter: segment.wholeMeasureRest,
          durationOverride: segment.wholeMeasureRest ? new vf.Fraction(length * 64, 256) : undefined,
          autoStem: staffVoices.length === 1,
          stemDirection,
        }).setStave(stave)
        if (segment.dotted) vf.Dot.buildAndAttach([glyph], { all: true })
        return { glyph, segment }
      })
      const notes = notation.map(({ glyph }) => glyph)
      const voice = new vf.Voice({ numBeats: length * 64, beatValue: 256 }).setStave(stave).addTickables(notes)
      const beams = vf.Beam.generateBeams(notes, {
        groups: vf.Beam.getDefaultBeamGroups(timeSignature),
        maintainStemDirections: staffVoices.length > 1,
      })
      return { voice, notation, beams }
    })

    const measureAccidentals = new Map<string, string>()
    const attacks = voices.flatMap(({ notation }) => notation).sort((a, b) => a.segment.startBeat - b.segment.startBeat)
    for (const { glyph, segment } of attacks) {
      if (segment.tieFromPrevious || glyph.isRest()) continue
      glyph.keys.forEach((key, index) => {
        const [spelling, octave] = key.split('/')
        const root = spelling[0]
        const accidental = spelling.slice(1) || 'n'
        const position = `${root}/${octave}`
        if ((measureAccidentals.get(position) ?? scaleMap[root]) !== `${root}${accidental}`) {
          glyph.addModifier(new vf.Accidental(accidental), index)
          measureAccidentals.set(position, `${root}${accidental}`)
        }
      })
    }

    return { stave, voices }
  })

  const voices = staves.flatMap((staff) => staff.voices.map(({ voice }) => voice))
  const formatter = new vf.Formatter().joinVoices(voices)
  const firstNoteX = Math.max(...staves.map(({ stave }) => stave.getNoteStartX()))
  const minimumWidth = formatter.preCalculateMinTotalWidth(voices) + firstNoteX + vf.Stave.defaultPadding + 10
  return { staves, voices, firstNoteX, formatter, minimumWidth }
}

function markMeasure(stave: Stave, measureNumber: number) {
  const group = stave.getSVGElement()
  if (group) group.dataset.measureNumber = String(measureNumber)
}

export function measureScoreWidths(vf: VexFlowModule, score: ScoreInfo, measures: ScoreMeasure[]): ScoreMeasureWidth[] {
  const measuringSurface = document.createElement('div')
  const context = new vf.Renderer(measuringSurface, vf.Renderer.Backends.SVG).resize(1, 1).getContext()
  return measures.map((measure) => ({
    first: engraveMeasure(vf, context, score, measure, true).minimumWidth,
    following: engraveMeasure(vf, context, score, measure, false).minimumWidth,
  }))
}

export function renderScorePage(
  vf: VexFlowModule, target: HTMLDivElement, score: ScoreInfo, page: ScoreMeasure[], width: number,
  resultsByNote: ReadonlyMap<string, NoteResult>,
): ScorePageGeometry {
  const scale = scoreScale(width)
  const height = Math.ceil(engravingHeight * scale)
  // VexFlow sizes its own container inline. Keep that separate from the
  // responsive element that the ResizeObserver measures.
  const surface = target.ownerDocument.createElement('div')
  surface.className = 'notes-score-surface'
  target.append(surface)
  const context = new vf.Renderer(surface, vf.Renderer.Backends.SVG).resize(width, height).getContext()
  const ink = window.getComputedStyle(target).color
  context.setDefaultStyle({ fillStyle: ink, strokeStyle: ink }).scale(scale, scale)

  const bars = page.map((measure, index) => engraveMeasure(vf, context, score, measure, index === 0))
  const innerWidth = scoreContentsWidth(width)
  const required = bars.reduce((sum, bar) => sum + bar.minimumWidth, 0)
  if (required > innerWidth) throw new Error('The measures do not fit in the available score width.')

  const duration = page[page.length - 1].endBeat - page[0].startBeat
  const headsById = new Map<string, NoteHead[]>()
  const geometry: ScorePageGeometry = {
    width: width / scale,
    height: height / scale,
    top: bars[0].staves[0].stave.getYForLine(0),
    bottom: bars[0].staves[1].stave.getYForLine(4),
    measures: [],
    notes: [],
  }
  let x = leftMargin
  bars.forEach(({ staves, formatter, voices, minimumWidth, firstNoteX }, barIndex) => {
    const measure = page[barIndex]
    const share = (measure.endBeat - measure.startBeat) / duration
    const barWidth = minimumWidth + (innerWidth - required) * share
    const [treble, bass] = staves.map(({ stave }) => {
      stave.setX(x).setWidth(barWidth).setNoteStartX(x + firstNoteX).draw()
      markMeasure(stave, measure.number)
      return stave
    })
    const connector = new vf.StaveConnector(treble, bass).setContext(context)
    if (barIndex === 0) {
      connector.setType('brace').draw()
      new vf.StaveConnector(treble, bass).setType('singleLeft').setContext(context).draw()
    }
    connector.setType(measure.endBeat >= score.totalBeats ? 'boldDoubleRight' : 'singleRight').draw()

    // A shared tick formatter gives both staves the same x coordinate at an onset.
    formatter.formatToStave(voices, treble)
    const positions = new Map<number, PositionAnchor & { sounding: boolean }>()
    for (const staff of staves) {
      for (const { voice, notation, beams } of staff.voices) {
        for (const { glyph, segment } of notation) {
          segment.notes.forEach((note, index) => {
            const status = resultsByNote.get(note.id)?.status
            if (status === 'wrong') glyph.setKeyStyle(index, { fillStyle: 'var(--notes-wrong)' })
            if (status === 'missing') glyph.setKeyStyle(index, { fillStyle: 'transparent' })
          })
        }
        voice.draw(context, staff.stave)
        beams.forEach((beam) => beam.setContext(context).draw())
        for (const engraved of notation) {
          const { glyph, segment } = engraved
          const previous = positions.get(segment.startBeat)
          const sounding = segment.notes.length > 0
          // A centered whole-measure rest does not indicate the start of its bar.
          if (!segment.wholeMeasureRest && (!previous || (sounding && !previous.sounding))) {
            positions.set(segment.startBeat, {
              at: segment.startBeat,
              value: glyph.getNoteHeadBeginX() + glyph.getGlyphWidth() / 2,
              sounding,
            })
          }
          engraved.segment.notes.forEach((note, index) => {
            const noteHead = glyph.noteHeads[index]
            const head = noteHead.getSVGElement()
            const status = resultsByNote.get(note.id)?.status
            if (head) {
              head.dataset.scoreNoteId = note.id
              head.dataset.scoreBeat = String(segment.startBeat)
              if (status) head.dataset.noteStatus = status
            }
            const headWidth = noteHead.getWidth()
            const displacement = noteHead.isDisplaced() ? (headWidth - vf.Stem.WIDTH / 2) * glyph.getStemDirection() : 0
            const drawnNote = {
              id: note.id,
              startBeat: segment.startBeat,
              endBeat: segment.endBeat,
              x: glyph.getNoteHeadBeginX() + displacement + noteHead.getXShift() + headWidth / 2,
              y: noteHead.getY() + noteHead.getYShift(),
              radius: headWidth / 2 + 3,
            }
            geometry.notes.push(drawnNote)
            if (head && status === 'wrong') {
              const mark = head.ownerDocument.createElementNS('http://www.w3.org/2000/svg', 'path')
              const markX = drawnNote.x + headWidth / 2 + 4.5
              const markY = drawnNote.y + 3
              mark.setAttribute('d', `M${markX - 2.3} ${markY - 2.3} l4.6 4.6 m0 -4.6 l-4.6 4.6`)
              mark.setAttribute('class', 'notes-score-wrong-mark')
              head.append(mark)
            }
            const heads = headsById.get(note.id) ?? []
            heads.push({ ...engraved, index })
            headsById.set(note.id, heads)
          })
        }
      }
    }
    const beatPositions = [...positions.values()].sort((a, b) => a.at - b.at)
    if (!positions.has(measure.startBeat)) {
      beatPositions.unshift({ at: measure.startBeat, value: treble.getNoteStartX() + 6, sounding: false })
    }
    geometry.measures.push({
      startBeat: measure.startBeat,
      endBeat: measure.endBeat,
      positions: [...beatPositions, { at: measure.endBeat, value: x + barWidth }],
    })
    x += barWidth
  })

  const drawTie = (first: NoteHead | null, last: NoteHead | null) => new vf.StaveTie({
    firstNote: first?.glyph,
    lastNote: last?.glyph,
    firstIndexes: first ? [first.index] : undefined,
    lastIndexes: last ? [last.index] : undefined,
  }).setContext(context).draw()

  for (const heads of headsById.values()) {
    const first = heads[0]
    const last = heads[heads.length - 1]
    if (first.segment.tieFromPrevious) drawTie(null, first)
    for (let index = 1; index < heads.length; index += 1) drawTie(heads[index - 1], heads[index])
    if (last.segment.tieToNext) drawTie(last, null)
  }
  return geometry
}
