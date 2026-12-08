'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Check,
  Info,
  Music2,
  Upload,
} from 'lucide-react'
import { analyzeTiming } from '@/lib/timing'
import { evaluateRecording } from '@/lib/evaluation-client'
import type { EvaluationResult, SongId } from '@/lib/evaluation-record'
import { defaultScoreCatalog, legacyProgressScores, localScoreCatalog, scoreCatalogFromBackend, type BackendScore, type Score } from '@/lib/score-catalog'
import type { Playback } from '@/lib/playback'
import { TempoChart } from '@/components/tempo-chart'
import { RhythmChart } from '@/components/rhythm-chart'
import { UploadScreen } from '@/components/cadence/upload-screen'
import { ProgressScreen } from '@/components/progress-screen'
import { NotesView } from '@/components/notes/notes-view'

type Screen = 'new' | 'upload' | 'feedback' | 'progress' | 'how'
type EvaluatedTake = { result: EvaluationResult; file: File; score: Score }

export default function Page() {
  const [screen, setScreen] = useState<Screen>('new')
  const [song, setSong] = useState<SongId>('ode_harmony')
  const [backendScores, setBackendScores] = useState<Record<SongId, Score> | null>(null)
  const [catalogUnavailable, setCatalogUnavailable] = useState(false)
  const [audioFile, setAudioFile] = useState<File | null>(null)
  const [take, setTake] = useState<EvaluatedTake | null>(null)
  const [evaluationError, setEvaluationError] = useState<string | null>(null)
  const [evaluating, setEvaluating] = useState(false)

  const songs: Record<SongId, Score> = { ...localScoreCatalog, ...backendScores }
  const selectedSong = Object.hasOwn(songs, song) ? song : 'ode_harmony'
  const progressSongs = { ...(backendScores === null ? defaultScoreCatalog : songs), ...legacyProgressScores }
  const progressSong = Object.hasOwn(progressSongs, song) ? song : selectedSong

  useEffect(() => {
    window.scrollTo(0, 0)
  }, [screen])

  useEffect(() => {
    const controller = new AbortController()
    fetch('/api/scores', { cache: 'no-store', signal: controller.signal })
      .then(async (response) => {
        const payload = await response.json() as { scores?: BackendScore[]; unavailable?: boolean }
        if (controller.signal.aborted) return
        if (response.ok && !payload.unavailable && Array.isArray(payload.scores)) {
          setBackendScores(scoreCatalogFromBackend(payload.scores))
        } else {
          setCatalogUnavailable(true)
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) setCatalogUnavailable(true)
      })
    return () => controller.abort()
  }, [])

  const evaluate = async () => {
    if (!audioFile) {
      setEvaluationError('Choose an audio file before evaluating.')
      return
    }
    setEvaluating(true)
    setEvaluationError(null)
    try {
      const result = await evaluateRecording(audioFile, selectedSong)
      setTake({ result, file: audioFile, score: songs[selectedSong] })
      setScreen('feedback')
    } catch (error) {
      setEvaluationError(error instanceof Error ? error.message : 'Evaluation failed.')
    } finally {
      setEvaluating(false)
    }
  }

  return (
    <div className="app-shell">
      <header className="site-header">
        <button className="brand" onClick={() => setScreen('new')} aria-label="Piano Review home">
          <span className="brand-mark"><span /><span /><span /></span>
          <span>Piano Review</span>
        </button>
        <nav className="top-nav">
          <button className={screen === 'new' || screen === 'upload' || screen === 'feedback' ? 'active' : ''} onClick={() => setScreen('new')}>New evaluation</button>
          <button className={screen === 'progress' ? 'active' : ''} onClick={() => setScreen('progress')}>My progress</button>
          <button className={screen === 'how' ? 'active' : ''} onClick={() => setScreen('how')}>How it works</button>
        </nav>
      </header>

      {(screen === 'new' || screen === 'upload' || screen === 'feedback') && <StepBar screen={screen} />}

      {screen === 'new' && (
        <main className="page-content new-page">
          <Eyebrow>NEW EVALUATION</Eyebrow>
          <h1>What would you like to play?</h1>
          <p className="lede">Choose a song, then add a recording. We’ll compare your performance with the reference score.</p>
          {catalogUnavailable && <div className="info-note" role="status"><Info size={19} />Additional scores are unavailable. You can still evaluate the built-in pieces.</div>}

          <section className="form-section">
            <h2>1. Choose your song</h2>
            <div className="song-grid">
              {Object.entries(songs).map(([id, score]) => (
                <button key={id} className={`song-card ${selectedSong === id ? 'selected' : ''}`} onClick={() => setSong(id)}>
                  <span className="song-icon"><Music2 size={22} /></span>
                  <span className="song-info"><strong>{score.title}</strong><small>{score.artist}</small></span>
                  <span className="radio">{selectedSong === id && <span />}</span>
                  <span className={`tag ${score.level.toLowerCase() === 'intermediate' ? 'orange' : ''}`}>{score.level}</span>
                  <small className="song-detail">{score.detail} · {score.evaluator}</small>
                </button>
              ))}
            </div>
          </section>

          <section className="form-section">
            <h2>2. Upload your performance</h2>
            <div className="upload-prompt">
              <div className="prompt-heading"><Upload size={21} /><strong>Upload a recording</strong></div>
              <p>Already recorded your practice? Add an audio file from your device to get feedback.</p>
              <button className="primary" onClick={() => setScreen('upload')}>Choose file</button>
              <span className="format-note">MP3, WAV or M4A</span>
            </div>
          </section>

          <div className="info-note"><Info size={19} /> Feedback covers note accuracy, tempo, and rhythm.</div>
        </main>
      )}

      {screen === 'upload' && (
        <UploadScreen
          song={songs[selectedSong]}
          file={audioFile}
          onFileChange={setAudioFile}
          onBack={() => setScreen('new')}
          onEvaluate={evaluate}
          evaluating={evaluating}
          error={evaluationError}
        />
      )}
      {screen === 'feedback' && take && <FeedbackScreen evaluation={take.result} file={take.file}
        song={take.score} onNew={() => setScreen('new')} />}
      {screen === 'progress' && <ProgressScreen song={progressSong} songs={progressSongs} onSongChange={setSong} onBack={() => setScreen('new')} />}
      {screen === 'how' && <HowItWorksScreen onStart={() => setScreen('new')} />}

      <footer><span>Saved on this device.</span><span>Your practice, at your pace.</span></footer>
    </div>
  )
}

function StepBar({ screen }: { screen: Screen }) {
  const active = screen === 'new' ? 1 : screen === 'upload' ? 2 : 3
  return <div className="step-bar">{['Choose a song', 'Add a recording', 'View feedback'].map((label, index) => {
    const number = index + 1
    return <span className="step-wrap" key={label}><span className={`step ${number <= active ? 'current' : ''}`}>{number < active ? <Check size={14} /> : number}</span><span className={number === active ? 'step-label current-label' : 'step-label'}>{label}</span>{number < 3 && <i />}</span>
  })}</div>
}

function Eyebrow({ children }: { children: React.ReactNode }) { return <div className="eyebrow">{children}</div> }

const howItWorks = [
  {
    number: '01',
    title: 'Choose a piece',
    body: 'Pick a piece or scale and load its reference score.',
  },
  {
    number: '02',
    title: 'Add your take',
    body: 'Upload an MP3, WAV, or M4A or record in the app. Cadence aligns your take to the score.',
  },
  {
    number: '03',
    title: 'Review and practise',
    body: 'See note, tempo, and rhythm detail, then loop the weak spot.',
  },
]

function HowItWorksScreen({ onStart }: { onStart: () => void }) {
  return <main className="page-content how-page">
    <Eyebrow>HOW IT WORKS</Eyebrow>
    <h1>From recording to next step.</h1>
    <p className="lede">One take becomes a precise picture of what to keep and what to practise next.</p>
    <div className="how-grid">
      {howItWorks.map((step) => <section className="how-card" key={step.number}>
        <span className="how-number">{step.number}</span>
        <div><h2>{step.title}</h2><p>{step.body}</p></div>
      </section>)}
    </div>
    <div className="how-actions">
      <p>Start with a recording you already have or make a new one.</p>
      <button className="primary" onClick={onStart}>Start a new evaluation</button>
    </div>
  </main>
}

function FeedbackScreen({ evaluation: result, file, song, onNew }: { evaluation: EvaluationResult; file: File; song: Score; onNew: () => void }) {
  const [tab, setTab] = useState<'accuracy' | 'tempo' | 'rhythm' | 'notes'>('accuracy')
  const [playing, setPlaying] = useState(false)
  const [currentTime, setCurrentTime] = useState(0)
  const [duration, setDuration] = useState(0)
  const audioRef = useRef<HTMLAudioElement>(null)
  const fileName = file.name
  const canSeekRecording = duration > 0 && Number.isFinite(duration)
  const timing = useMemo(() => analyzeTiming(result.events), [result.events])
  useEffect(() => {
    if (!audioRef.current) return
    const audio = audioRef.current
    const url = URL.createObjectURL(file)
    audio.src = url
    audio.load()
    return () => {
      audio.pause()
      audio.removeAttribute('src')
      audio.load()
      URL.revokeObjectURL(url)
    }
  }, [file])

  const seekRecording = useCallback((seconds: number) => {
    const audio = audioRef.current
    if (!audio || !Number.isFinite(audio.duration) || !Number.isFinite(seconds)) return
    audio.currentTime = Math.max(0, Math.min(seconds, audio.duration))
    setCurrentTime(audio.currentTime)
  }, [])

  // Notes already reads the media clock on animation frames for its score cursor.
  useEffect(() => {
    if (!playing || tab === 'notes') return
    let frame = 0
    const tick = () => {
      if (audioRef.current) setCurrentTime(audioRef.current.currentTime)
      frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [playing, tab])

  const toggleRecording = async () => {
    const audio = audioRef.current
    if (!audio) return
    if (audio.paused) {
      try {
        await audio.play()
      } catch {
        setPlaying(false)
      }
    } else {
      audio.pause()
    }
  }
  const playback: Playback | null = canSeekRecording ? { seconds: currentTime, playing, onSeek: seekRecording } : null
  const tabs = [['accuracy', 'Accuracy'], ['tempo', 'Tempo'], ['rhythm', 'Rhythm'], ['notes', 'Notes']] as const
  return <main className={tab === 'notes' ? 'page-content feedback-page feedback-page--notes' : 'page-content feedback-page'}>
    <div className="feedback-heading">
      <div>
        <Eyebrow>EVALUATION COMPLETE</Eyebrow>
        <h1>Here&apos;s how you played.</h1>
        <p className="lede">{song.title} · {song.detail.split(' · ')[0]} · {fileName}</p>
      </div>
    </div>

    <div className="metric-grid">
      {[
        [`${result.pitch.score}%`, 'Note accuracy', `${result.pitch.correct} of ${result.pitch.expected} reference notes matched`],
        [`${result.pitch.missing + result.pitch.wrong + result.pitch.insertions}`, 'Note errors', `${result.pitch.wrong} wrong · ${result.pitch.missing} missing · ${result.pitch.insertions} extra`],
        [timing.averageBpm === null ? '–' : String(Math.round(timing.averageBpm)), 'Average tempo', `${song.beatSymbol} per minute · target ${Math.round(result.reference_bpm)}`],
        [timing.rhythmScore === null ? '–' : `${Math.round(timing.rhythmScore * 100)}%`, 'Rhythm accuracy', 'Notes on time'],
      ].map(([value, title, detail]) => <div className="metric" key={title}><strong>{value}</strong><span><b>{title}</b><small>{detail}</small></span></div>)}
    </div>

    <section className={tab === 'notes' ? 'feedback-card feedback-card--notes' : 'feedback-card'}>
      <div className="card-title">
        <div><h2>Review your performance</h2><p>{tab === 'rhythm' ? 'Expected timing versus what you played.' : tab === 'tempo' ? 'Your tempo across the whole take.' : tab === 'notes' ? 'Reference score' : 'Where the notes matched the score.'}</p></div>
        <div className="segmented">{tabs.map(([id, label]) => <button key={id} className={tab === id ? 'selected' : ''} onClick={() => setTab(id)}>{label}</button>)}</div>
      </div>
      <div className="feedback-view">
        {tab === 'tempo' && <TempoChart timing={timing} events={result.events} targetBpm={result.reference_bpm} song={song} playback={playback} />}
        {tab === 'rhythm' && <RhythmChart events={result.events} timing={timing} playback={playback} />}
        {tab === 'accuracy' && <AccuracySummary pitch={result.pitch} />}
        {tab === 'notes' && <NotesView score={result.score} audioRef={audioRef} hasRecording
          playing={playing} timingAnchors={result.timingAnchors} noteResults={result.noteResults}
          timingMisaligned={result.timingMisaligned === true || timing.misaligned}
          onSeek={canSeekRecording ? seekRecording : undefined} />}
      </div>
      <div className="feedback-player">
        <small>{fileName} · Playback position is shared across all views</small>
        <span>Switching tabs keeps your position</span>
        <div>
          <button className="play-button" onClick={toggleRecording}>{playing ? 'Ⅱ  Pause recording' : '▷  Play recording'}</button>
          <span className="time">{formatAudioTime(currentTime)}</span>
          <input type="range" className="audio-seek feedback-seek" min={0}
            max={Number.isFinite(duration) ? duration : 0} step="any" disabled={!canSeekRecording}
            value={Number.isFinite(duration) ? Math.min(currentTime, duration) : 0}
            aria-label="Seek through recording" aria-valuetext={formatAudioTime(currentTime)}
            onChange={(event) => seekRecording(Number(event.currentTarget.value))} />
          <span className="time">{formatAudioTime(duration)}</span>
        </div>
        <audio ref={audioRef} onLoadedMetadata={(event) => setDuration(event.currentTarget.duration)} onTimeUpdate={(event) => setCurrentTime(event.currentTarget.currentTime)} onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} onEnded={(event) => {
          setPlaying(false)
          setCurrentTime(event.currentTarget.currentTime)
        }} />
      </div>
    </section>

    <div className="feedback-actions">
      <button className="secondary" onClick={onNew}>New evaluation</button>
    </div>
  </main>
}

function formatAudioTime(seconds: number) {
  if (!Number.isFinite(seconds)) return '00:00'
  const wholeSeconds = Math.floor(seconds)
  return `${String(Math.floor(wholeSeconds / 60)).padStart(2, '0')}:${String(wholeSeconds % 60).padStart(2, '0')}`
}

function AccuracySummary({ pitch }: { pitch: EvaluationResult['pitch'] }) {
  const score = Math.max(0, Math.min(100, pitch.score))
  return <div className="accuracy-summary">
    <div className="accuracy-meter"><i style={{ width: `${score}%` }} /></div>
    <div className="accuracy-counts">
      <span><b>{pitch.correct}</b>matched</span>
      <span><b>{pitch.wrong}</b>wrong</span>
      <span><b>{pitch.missing}</b>missing</span>
      <span><b>{pitch.insertions}</b>extra</span>
    </div>
    <p className="accuracy-note">{pitch.correct} of {pitch.expected} reference notes matched.</p>
  </div>
}
