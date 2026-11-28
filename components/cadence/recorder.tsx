'use client'

import { useEffect, useRef, useState } from 'react'
import { Mic, Square } from 'lucide-react'
import { encodeWav } from '@/lib/wav'

// Long enough for any piece in the app, and well under the 25 MB upload limit as WAV.
const MAX_SECONDS = 120

// Browsers tune microphones for voice calls by default. Those filters cut off
// sustained piano notes and even out loudness, which would distort what the
// analyzer hears, so they are turned off.
const PIANO_AUDIO: MediaTrackConstraints = {
  echoCancellation: false,
  noiseSuppression: false,
  autoGainControl: false,
}

type Status = 'idle' | 'starting' | 'recording' | 'saving'

// Everything one recording holds on to, so it can all be released together.
type Session = {
  stream: MediaStream
  recorder: MediaRecorder
  context: AudioContext
  frame: number
  timer: number
}

function formatTime(seconds: number) {
  const whole = Math.floor(seconds)
  return `${String(Math.floor(whole / 60)).padStart(2, '0')}:${String(whole % 60).padStart(2, '0')}`
}

function recordingName() {
  const now = new Date()
  const pad = (value: number) => String(value).padStart(2, '0')
  return `recording-${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}.wav`
}

export function Recorder({ hasRecording, onRecorded, onRecordingChange }: {
  hasRecording: boolean
  onRecorded: (file: File) => void
  onRecordingChange: (busy: boolean) => void
}) {
  const [status, setStatus] = useState<Status>('idle')
  const [seconds, setSeconds] = useState(0)
  const [level, setLevel] = useState(0)
  const [error, setError] = useState<string | null>(null)
  const session = useRef<Session | null>(null)

  useEffect(() => {
    onRecordingChange(status !== 'idle')
    // Only the status matters here; the callback is recreated on every parent render.
  }, [status])

  // Stop listening: end the level meter and timer and turn the microphone off.
  const stopListening = (current: Session) => {
    cancelAnimationFrame(current.frame)
    clearInterval(current.timer)
    current.stream.getTracks().forEach((track) => track.stop())
    setLevel(0)
  }

  const release = (current: Session) => {
    stopListening(current)
    if (current.context.state !== 'closed') void current.context.close()
    if (session.current === current) session.current = null
  }

  // Leaving the page mid-recording discards it and turns the microphone off.
  useEffect(() => () => {
    const current = session.current
    if (!current) return
    current.recorder.onstop = null
    if (current.recorder.state !== 'inactive') current.recorder.stop()
    release(current)
  }, [])

  const stop = () => {
    const current = session.current
    if (!current || current.recorder.state === 'inactive') return
    current.recorder.stop()
    stopListening(current)
  }

  const start = async () => {
    setError(null)
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setError('This browser can’t record audio here. Try Chrome, Edge, Firefox or Safari, or upload a file instead.')
      return
    }

    setStatus('starting')
    let stream: MediaStream
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: PIANO_AUDIO })
    } catch (startError) {
      setStatus('idle')
      const name = startError instanceof DOMException ? startError.name : ''
      setError(name === 'NotAllowedError'
        ? 'Microphone access was blocked. Allow it from the icon in your browser’s address bar, then try again.'
        : name === 'NotFoundError'
          ? 'No microphone was found. Connect one, or upload a recording instead.'
          : 'The microphone couldn’t be started. Check that no other app is using it.')
      return
    }

    const recorder = new MediaRecorder(stream)
    const context = new AudioContext()
    const current: Session = { stream, recorder, context, frame: 0, timer: 0 }
    session.current = current

    // The level meter: the loudest sample in each screen frame.
    const analyser = context.createAnalyser()
    analyser.fftSize = 2048
    context.createMediaStreamSource(stream).connect(analyser)
    const samples = new Float32Array(analyser.fftSize)
    const meter = () => {
      analyser.getFloatTimeDomainData(samples)
      let peak = 0
      for (const sample of samples) peak = Math.max(peak, Math.abs(sample))
      setLevel(peak)
      current.frame = requestAnimationFrame(meter)
    }
    current.frame = requestAnimationFrame(meter)

    const startedAt = performance.now()
    current.timer = window.setInterval(() => {
      const elapsed = (performance.now() - startedAt) / 1000
      setSeconds(elapsed)
      if (elapsed >= MAX_SECONDS) stop()
    }, 200)

    const chunks: Blob[] = []
    recorder.ondataavailable = (event) => { if (event.data.size > 0) chunks.push(event.data) }
    recorder.onstop = async () => {
      setStatus('saving')
      try {
        const recorded = new Blob(chunks, { type: recorder.mimeType })
        const decoded = await context.decodeAudioData(await recorded.arrayBuffer())
        onRecorded(new File([encodeWav(decoded)], recordingName(), { type: 'audio/wav' }))
      } catch {
        setError('That recording couldn’t be saved. It may have been too short. Please try again.')
      } finally {
        release(current)
        setStatus('idle')
      }
    }

    setSeconds(0)
    recorder.start(1000)
    setStatus('recording')
  }

  const recording = status === 'recording'
  const clipping = recording && level >= 0.98
  const hint = !recording
    ? 'Put your device near the piano, press Start, then play from the beginning.'
    : clipping
      ? 'Too loud: move your device a little further from the piano.'
      : 'Recording. Play the piece, then press Stop.'

  return <div className="recorder">
    <div className="recorder-controls">
      <button
        type="button"
        className={`record-button${recording ? ' recording' : ''}`}
        onClick={recording ? stop : start}
        disabled={status === 'starting' || status === 'saving'}
      >
        {recording
          ? <><Square size={15} /> Stop</>
          : <><Mic size={17} /> {status === 'starting' ? 'Starting microphone…' : status === 'saving' ? 'Saving…' : hasRecording ? 'Record again' : 'Start recording'}</>}
      </button>
      <span className="time">{formatTime(seconds)} / {formatTime(MAX_SECONDS)}</span>
    </div>
    {/* Square root makes quiet playing visible on the meter; raw levels for piano are small. */}
    <div
      className={`level-meter${clipping ? ' clipping' : ''}`}
      role="meter"
      aria-label="Microphone level"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(level * 100)}
    >
      <i style={{ width: `${Math.min(1, Math.sqrt(level)) * 100}%` }} />
    </div>
    <small className="recorder-hint">{hint}</small>
    {error && <p className="audio-error">{error}</p>}
  </div>
}
