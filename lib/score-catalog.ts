export type BackendScore = {
  score_id: string
  version: string
  title: string
  composer: string
  section: string
  reference_bpm: number
  time_signature: string
  difficulty: string
  supported_hands: string[]
  active: boolean
}

export type Score = {
  title: string
  artist: string
  level: string
  detail: string
  meter: string
  beatSymbol: string
  beatsPerBar: number
  pickupBeats: number
  referenceBpm: number
  evaluator: 'Local Python' | 'FastAPI'
}

export const localScoreModels: Record<string, string> = {
  elise: 'fur_elise_with_harmony',
  joy: 'ode_to_joy_with_harmony',
  ode_melody: 'ode_to_joy_without_harmony',
  ode_harmony: 'ode_to_joy_full_with_harmony',
  ode_full_melody: 'ode_to_joy_full_without_harmony',
  ode_full_harmony: 'ode_to_joy_full_with_harmony',
  fur_elise_melody: 'fur_elise_without_harmony',
  fur_elise_harmony: 'fur_elise_with_harmony',
}

function beatsPerBar(timeSignature: string) {
  const numerator = Number.parseInt(timeSignature.split('/')[0] ?? '', 10)
  return Number.isFinite(numerator) && numerator > 0 ? numerator : 4
}

function beatSymbol(timeSignature: string) {
  return timeSignature.split('/')[1] === '8' ? '♪' : '♩'
}

export function scoreFromBackend(score: BackendScore): Score {
  const beat = beatSymbol(score.time_signature)
  return {
    title: score.title,
    artist: score.composer,
    level: score.difficulty,
    detail: `${score.section} · ${beat} = ${Math.round(score.reference_bpm)}`,
    meter: score.time_signature,
    beatSymbol: beat,
    beatsPerBar: beatsPerBar(score.time_signature),
    pickupBeats: 0,
    referenceBpm: score.reference_bpm,
    evaluator: 'FastAPI',
  }
}

export function scoreCatalogFromBackend(scores: BackendScore[]) {
  return Object.fromEntries(
    scores
      .filter((score) => score.active && !Object.hasOwn(localScoreModels, score.score_id))
      .map((score) => [score.score_id, scoreFromBackend(score)]),
  ) as Record<string, Score>
}

export const localScoreCatalog: Record<string, Score> = {
  ode_harmony: {
    title: 'Ode to Joy',
    artist: 'Ludwig van Beethoven',
    level: 'Beginner',
    detail: 'Full theme · Both hands',
    meter: '4/4',
    beatSymbol: '♩',
    beatsPerBar: 4,
    pickupBeats: 0,
    referenceBpm: 60 / 0.44,
    evaluator: 'Local Python',
  },
  fur_elise_harmony: {
    title: 'Für Elise',
    artist: 'Ludwig van Beethoven',
    level: 'Intermediate',
    detail: 'Opening section · Both hands',
    meter: '3/8',
    beatSymbol: '♩',
    beatsPerBar: 1.5,
    pickupBeats: 1,
    referenceBpm: 60 / 0.44,
    evaluator: 'Local Python',
  },
}

export const legacyProgressScores: Record<string, Score> = {
  joy: { ...localScoreCatalog.ode_harmony, title: 'Ode to Joy (Opening)', detail: 'Opening four bars · Both hands' },
  ode_melody: { ...localScoreCatalog.ode_harmony, title: 'Ode to Joy (Melody)', detail: 'Opening four bars · Right hand' },
}

const defaultFastApiScoreCatalog: Record<string, Score> = {
  c_major_rh: scoreFromBackend({
    score_id: 'c_major_rh',
    version: '1.0',
    title: 'C Major Scale (Right Hand)',
    composer: 'Traditional',
    section: '1 Octave Ascending',
    reference_bpm: 120,
    time_signature: '4/4',
    difficulty: 'beginner',
    supported_hands: ['rh'],
    active: true,
  }),
  c_major_both: scoreFromBackend({
    score_id: 'c_major_both',
    version: '1.0',
    title: 'C Major Scale (Both Hands)',
    composer: 'Traditional',
    section: '1 Octave Ascending',
    reference_bpm: 120,
    time_signature: '4/4',
    difficulty: 'beginner',
    supported_hands: ['both'],
    active: true,
  }),
  e_major_rh: scoreFromBackend({
    score_id: 'e_major_rh',
    version: '1.0',
    title: 'E Major Scale (Right Hand)',
    composer: 'Traditional',
    section: '1 Octave Ascending',
    reference_bpm: 120,
    time_signature: '4/4',
    difficulty: 'beginner',
    supported_hands: ['rh'],
    active: true,
  }),
  e_major_rh_down: scoreFromBackend({
    score_id: 'e_major_rh_down',
    version: '1.0',
    title: 'E Major Scale (Descending)',
    composer: 'Traditional',
    section: '1 Octave Descending',
    reference_bpm: 120,
    time_signature: '4/4',
    difficulty: 'beginner',
    supported_hands: ['rh'],
    active: true,
  }),
  canon_lh: scoreFromBackend({
    score_id: 'canon_lh',
    version: '1.0',
    title: 'Canon in D (Left Hand)',
    composer: 'Johann Pachelbel',
    section: 'Ground Bass — bars 1–8',
    reference_bpm: 100,
    time_signature: '4/4',
    difficulty: 'intermediate',
    supported_hands: ['lh'],
    active: true,
  }),
  canon_both: scoreFromBackend({
    score_id: 'canon_both',
    version: '1.0',
    title: 'Canon in D (Both Hands)',
    composer: 'Johann Pachelbel',
    section: 'Bars 1–8',
    reference_bpm: 100,
    time_signature: '4/4',
    difficulty: 'intermediate',
    supported_hands: ['both'],
    active: true,
  }),
}

export const defaultScoreCatalog: Record<string, Score> = {
  ...localScoreCatalog,
  ...defaultFastApiScoreCatalog,
}
