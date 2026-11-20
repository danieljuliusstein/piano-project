import type { TimingAnchor } from './score'

export type PositionAnchor = { at: number; value: number }

// The media clock can round a seek to the microsecond before an attack.
export const mediaTimePrecision = 0.000001

export function buildScoreTimeMap(anchors: readonly TimingAnchor[]): PositionAnchor[] {
  const trusted = anchors.filter(({ trusted, seconds, beat }) =>
    trusted && Number.isFinite(seconds) && seconds >= 0 && Number.isFinite(beat) && beat >= 0,
  ).sort((a, b) => a.seconds - b.seconds)

  const map: PositionAnchor[] = []
  for (const { seconds, beat } of trusted) {
    const previous = map[map.length - 1]
    if (!previous || (seconds > previous.at && beat > previous.value)) map.push({ at: seconds, value: beat })
  }
  return map
}

export function interpolatePosition(anchors: readonly PositionAnchor[], at: number, snapBeforeAnchor = 0): number | null {
  if (!anchors.length || !Number.isFinite(at)) return null
  const index = anchors.findIndex((anchor) => anchor.at > at)
  if (index < 0) return anchors[anchors.length - 1].value
  if (index === 0) return anchors[0].value

  const before = anchors[index - 1]
  const after = anchors[index]
  if (after.at - at <= snapBeforeAnchor) return after.value
  const fraction = (at - before.at) / (after.at - before.at)
  return before.value + (after.value - before.value) * fraction
}
