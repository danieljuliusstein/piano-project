"""Standalone score data for the iterative harmonic HMM."""

from __future__ import annotations

from dataclasses import dataclass, field
from math import floor
import re


def midi_from_spelling(spelling: str | None) -> int:
    if spelling is None:
        return 0
    match = re.fullmatch(r"([A-G])(bb|##|b|#)?(-?\d+)", spelling)
    if match is None:
        raise ValueError(f"Invalid note spelling: {spelling!r}")
    letter, accidental, octave = match.groups()
    natural = {"C": 0, "D": 2, "E": 4, "F": 5, "G": 7, "A": 9, "B": 11}
    alteration = {None: 0, "b": -1, "bb": -2, "#": 1, "##": 2}
    midi = 12 * (int(octave) + 1) + natural[letter] + alteration[accidental]
    if not 1 <= midi <= 127:
        raise ValueError(f"Note {spelling!r} is outside the supported MIDI range.")
    return midi


@dataclass(frozen=True)
class ScoreTrack:
    """One ordered musical line; None represents a written rest."""

    spellings: tuple[str | None, ...]
    durations_beats: tuple[float, ...]
    pitches: tuple[int, ...] = field(init=False)

    def __post_init__(self) -> None:
        if len(self.spellings) != len(self.durations_beats):
            raise ValueError("A track needs one duration for every pitch.")
        if any(duration <= 0 for duration in self.durations_beats):
            raise ValueError("Every duration must be positive.")
        object.__setattr__(self, "pitches", tuple(map(midi_from_spelling, self.spellings)))

    @property
    def total_beats(self) -> float:
        return float(sum(self.durations_beats))

    @property
    def is_empty(self) -> bool:
        return not self.pitches


@dataclass(frozen=True)
class ScoreMeter:
    beats_per_bar: int
    beat_unit: int
    pickup_beats: float = 0.0  # Quarter-note units, like all score positions.

    def position(self, beat: float) -> tuple[int, float]:
        if beat < self.pickup_beats:
            return 0, beat
        bar_length = self.beats_per_bar * 4 / self.beat_unit
        from_first_bar = beat - self.pickup_beats
        bar = floor(from_first_bar / bar_length)
        return bar + 1, round(from_first_bar - bar * bar_length, 6)


@dataclass(frozen=True)
class ScoreInfo:
    title: str
    composer: str
    key_signature: str
    meter: ScoreMeter


@dataclass(frozen=True)
class ScoreNote:
    id: str
    midi: int
    spelling: str
    voice: str
    staff: str
    start_beat: float
    duration_beats: float
    measure: int
    beat_in_measure: float


@dataclass(frozen=True)
class ScoreModel:
    """The score information needed to initialize an HMM."""

    name: str
    reference_bpm: float
    melody: ScoreTrack
    harmony: ScoreTrack
    info: ScoreInfo

    def __post_init__(self) -> None:
        if self.reference_bpm <= 0:
            raise ValueError("Reference BPM must be positive.")
        if self.melody.is_empty:
            raise ValueError("A score must contain a melody.")
        if not self.harmony.is_empty and self.harmony.total_beats > self.melody.total_beats + 1e-9:
            raise ValueError("Harmony cannot extend beyond the melody.")

    @property
    def has_harmony(self) -> bool:
        return not self.harmony.is_empty

    @property
    def total_beats(self) -> float:
        return self.melody.total_beats

    def notes(self) -> list[ScoreNote]:
        notes = []
        for voice, staff, track in (("melody", "treble", self.melody),
                                    ("harmony", "bass", self.harmony)):
            beat = 0.0
            for index, (midi, spelling, duration) in enumerate(
                zip(track.pitches, track.spellings, track.durations_beats)
            ):
                if spelling is not None:
                    start = round(beat, 6)
                    measure, beat_in_measure = self.info.meter.position(start)
                    notes.append(ScoreNote(
                        f"{self.name}:{voice}:{index}", midi, spelling, voice, staff,
                        start, duration, measure, beat_in_measure,
                    ))
                beat += duration
        return sorted(notes, key=lambda note: note.start_beat)


EMPTY_TRACK = ScoreTrack((), ())
REFERENCE_BPM = 60.0 / 0.44  # Approximately 136.36 BPM.
ODE_TO_JOY_INFO = ScoreInfo("Ode to Joy", "Ludwig van Beethoven", "C", ScoreMeter(4, 4))
FUR_ELISE_INFO = ScoreInfo("Für Elise", "Ludwig van Beethoven", "Am", ScoreMeter(3, 8, 1.0))


def ode_to_joy_melody() -> ScoreTrack:
    """Bars 1-4. The phrase ends on a quarter note plus a quarter rest.

    Previously encoded as a half note. The attack points are identical either
    way, so this does not move a boundary -- an event runs to the next attack,
    not to the end of its notated value -- but the written score has the note
    released halfway through the bar and the model should say so.
    """
    pitches = ("E4", "E4", "F4", "G4", "G4", "F4", "E4", "D4",
               "C4", "C4", "D4", "E4", "E4", "D4", "D4", None)
    durations = (1.0,) * 12 + (1.5, 0.5, 1.0, 1.0)
    return ScoreTrack(pitches, durations)


def ode_to_joy_harmony() -> ScoreTrack:
    """One whole note per bar, as written on the performers' sheet.

    Earlier this was encoded as a two-beat note followed by a two-beat rest.
    The attack points were right, but the bass was marked silent for the back
    half of every bar -- so a note the performer was still holding counted as
    absent, and the partials it was still contributing were treated as
    belonging to nothing.
    """
    return ScoreTrack(("C3", "G3", "C3", "G3"), (4.0,) * 4)


def ode_to_joy_full_melody() -> ScoreTrack:
    """Both four-bar phrases (32 beats).

    The second phrase is identical to the first until its final cadence, which
    settles on C4 instead of hanging on D4.
    """
    phrase_one = ode_to_joy_melody()
    phrase_two = phrase_one.spellings[:12] + ("D4", "C4", "C4", None)
    return ScoreTrack(phrase_one.spellings + phrase_two, phrase_one.durations_beats * 2)


def ode_to_joy_full_harmony() -> ScoreTrack:
    """Whole notes per bar, except the final bar, which is G then C.

    The sheet ends bar 8 with two half notes -- G resolving to C. The previous
    encoding stopped at G and left the last two beats as a rest, so the closing
    C3 was missing from the score entirely and could never be graded.
    """
    pitches = ("C3", "G3", "C3", "G3", "C3", "G3", "C3", "G3", "C3")
    durations = (4.0,) * 7 + (2.0, 2.0)
    return ScoreTrack(pitches, durations)


def fur_elise_melody() -> ScoreTrack:
    pitches = (
        "E5", "D#5", "E5", "D#5", "E5", "B4", "D5", "C5", "A4",
        "C4", "E4", "A4", "B4", "E4", "G#4", "B4", "C5", "E4",
        "E5", "D#5", "E5", "D#5", "E5", "B4", "D5", "C5", "A4",
        "C4", "E4", "A4", "B4", "E4", "C5", "B4", "A4",
    )
    durations = (
        0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 1.0,
        0.5, 0.5, 0.5, 1.0, 0.5, 0.5, 0.5, 1.0, 0.5,
        0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 1.0,
        0.5, 0.5, 0.5, 1.0, 0.5, 0.5, 0.5, 1.0,
    )
    return ScoreTrack(pitches, durations)


def fur_elise_harmony() -> ScoreTrack:
    pitches = (None, "A2", "E3", "A3", "E2", "E3", "G#3", "A2", "E3", "A3",
               None, "A2", "E3", "A3", "E2", "E3", "G#3", "A2")
    durations = (4.0, 0.5, 0.5, 1.5, 0.5, 0.5, 1.5, 0.5, 0.5, 1.5,
                 2.5, 0.5, 0.5, 1.5, 0.5, 0.5, 1.5, 1.0)
    return ScoreTrack(pitches, durations)


ODE_TO_JOY_WITH_HARMONY = ScoreModel(
    "ode_to_joy_with_harmony", REFERENCE_BPM, ode_to_joy_melody(), ode_to_joy_harmony(), ODE_TO_JOY_INFO
)
ODE_TO_JOY_WITHOUT_HARMONY = ScoreModel(
    "ode_to_joy_without_harmony", REFERENCE_BPM, ode_to_joy_melody(), EMPTY_TRACK, ODE_TO_JOY_INFO
)
ODE_TO_JOY_FULL_WITH_HARMONY = ScoreModel(
    "ode_to_joy_full_with_harmony", REFERENCE_BPM,
    ode_to_joy_full_melody(), ode_to_joy_full_harmony(), ODE_TO_JOY_INFO
)
ODE_TO_JOY_FULL_WITHOUT_HARMONY = ScoreModel(
    "ode_to_joy_full_without_harmony", REFERENCE_BPM,
    ode_to_joy_full_melody(), EMPTY_TRACK, ODE_TO_JOY_INFO
)
FUR_ELISE_WITH_HARMONY = ScoreModel(
    "fur_elise_with_harmony", REFERENCE_BPM, fur_elise_melody(), fur_elise_harmony(), FUR_ELISE_INFO
)
FUR_ELISE_WITHOUT_HARMONY = ScoreModel(
    "fur_elise_without_harmony", REFERENCE_BPM, fur_elise_melody(), EMPTY_TRACK, FUR_ELISE_INFO
)

SCORE_MODELS = {
    model.name: model
    for model in (
        ODE_TO_JOY_WITH_HARMONY,
        ODE_TO_JOY_WITHOUT_HARMONY,
        ODE_TO_JOY_FULL_WITH_HARMONY,
        ODE_TO_JOY_FULL_WITHOUT_HARMONY,
        FUR_ELISE_WITH_HARMONY,
        FUR_ELISE_WITHOUT_HARMONY,
    )
}


def get_score_model(name: str) -> ScoreModel:
    try:
        return SCORE_MODELS[name]
    except KeyError as error:
        choices = ", ".join(sorted(SCORE_MODELS))
        raise ValueError(f"Unknown score {name!r}. Available: {choices}") from error


def midi_note_name(midi_note: int) -> str:
    if midi_note == 0:
        return "Rest"
    names = ("C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B")
    return f"{names[midi_note % 12]}{midi_note // 12 - 1}"


def describe_score(model: ScoreModel) -> str:
    harmony_events = len(model.harmony.pitches) if model.has_harmony else 0
    return (
        f"{model.name}: {model.total_beats:g} beats, "
        f"{len(model.melody.pitches)} melody events, "
        f"{harmony_events} harmony events, {model.reference_bpm:.2f} BPM"
    )


if __name__ == "__main__":
    for model in SCORE_MODELS.values():
        print(describe_score(model))
