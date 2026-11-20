'use client'

import { useState, type KeyboardEvent, type MouseEvent } from 'react'
import type { DrawnScoreNote, ScorePageGeometry } from './score-renderer'

export type ScoreSeekTarget = DrawnScoreNote & { key: string; label: string; seconds: number }

type ScoreSeekTargetsProps = {
  geometry: ScorePageGeometry
  targets: ScoreSeekTarget[]
  onSeek: (seconds: number) => void
}

export function ScoreSeekTargets({ geometry, targets, onSeek }: ScoreSeekTargetsProps) {
  const [focusedKey, setFocusedKey] = useState<string>()
  const tabStop = targets.some(({ key }) => key === focusedKey) ? focusedKey : targets[0].key

  function moveFocus(event: KeyboardEvent<HTMLDivElement>) {
    const buttons = [...event.currentTarget.querySelectorAll('button')]
    const index = buttons.findIndex((button) => button === event.target)
    if (index < 0) return

    let next: number
    switch (event.key) {
      case 'ArrowLeft':
        next = Math.max(0, index - 1)
        break
      case 'ArrowRight':
        next = Math.min(buttons.length - 1, index + 1)
        break
      case 'Home':
        next = 0
        break
      case 'End':
        next = buttons.length - 1
        break
      default:
        return
    }
    event.preventDefault()
    buttons[next].focus({ preventScroll: true })
  }

  function seek(event: MouseEvent<HTMLButtonElement>, target: ScoreSeekTarget) {
    const layer = event.currentTarget.parentElement
    if (!event.detail || !layer) {
      onSeek(target.seconds)
      return
    }

    // Adjacent noteheads can share part of a touch target. Choose the head
    // nearest to the pointer, independent of the buttons' stacking order.
    const bounds = layer.getBoundingClientRect()
    const x = (event.clientX - bounds.left) * geometry.width / bounds.width
    const y = (event.clientY - bounds.top) * geometry.height / bounds.height
    const distance = (note: ScoreSeekTarget) => (note.x - x) ** 2 + (note.y - y) ** 2
    const nearest = targets.reduce((closest, note) => distance(note) < distance(closest) ? note : closest, target)
    onSeek(nearest.seconds)
  }

  return <div className="notes-score-targets" role="group" aria-label="Seek by score note"
    aria-description="Use the left and right arrow keys to select a note, then press Enter to seek." onKeyDown={moveFocus}>
    {targets.map((target) => <button key={target.key} type="button" className="notes-score-target"
      aria-label={target.label} title={target.label} tabIndex={target.key === tabStop ? 0 : -1}
      style={{ left: `${100 * target.x / geometry.width}%`, top: `${100 * target.y / geometry.height}%` }}
      onFocus={() => setFocusedKey(target.key)} onClick={(event) => seek(event, target)} />)}
  </div>
}
