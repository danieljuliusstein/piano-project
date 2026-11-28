import type { AlgorithmEvent } from '@/lib/timing'

// What the charts need to follow the audio player on the results screen.
export type Playback = {
  seconds: number // current position in the recording
  playing: boolean
  onSeek: (seconds: number) => void
}

export type TimeRange = { start: number; end: number }

// Every view that follows playback spans the same stretch of the recording,
// from the first note's start to the last note's end, so the playhead marks
// the same moment whichever tab is open.
export function eventRange(events: AlgorithmEvent[]): TimeRange {
  return { start: events[0].start_seconds, end: events[events.length - 1].end_seconds }
}

// Where `seconds` falls in the range: 0 at the start, 1 at the end, null when outside it.
export function rangeFraction({ start, end }: TimeRange, seconds: number): number | null {
  if (end <= start || seconds < start || seconds > end) return null
  return (seconds - start) / (end - start)
}

// The recording time at a fraction of the range, clamped to the range.
export function rangeSeconds({ start, end }: TimeRange, fraction: number): number {
  return start + Math.min(1, Math.max(0, fraction)) * (end - start)
}

// The event being heard at `seconds`: the last one that has started, until the last note ends.
export function currentEventIndex(events: AlgorithmEvent[], seconds: number): number | null {
  const { start, end } = eventRange(events)
  if (seconds < start || seconds > end) return null
  let current = 0
  events.forEach((event, i) => { if (event.start_seconds <= seconds) current = i })
  return current
}
