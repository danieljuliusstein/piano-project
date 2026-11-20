from __future__ import annotations

import argparse
import json
from math import isfinite
from pathlib import Path

from harmonic_stft_hmm import Event, Verdict, analyse, build_events
from score_models import ScoreModel, get_score_model


def score_feedback(model: ScoreModel, events: list[Event], verdicts: list[Verdict]) -> dict:
    notes = []
    results = []
    anchors = []
    last_trusted_seconds = float("-inf")
    trusted_count = 0
    for event, verdict in zip(events, verdicts, strict=True):
        for note in event.notes:
            notes.append({
                "id": note.id,
                "midi": note.midi,
                "spelling": note.spelling,
                "voice": note.voice,
                "staff": note.staff,
                "startBeat": note.start_beat,
                "durationBeats": note.duration_beats,
                "measure": note.measure,
                "beatInMeasure": note.beat_in_measure,
            })
        for match in verdict.note_matches:
            result = {
                "scoreNoteId": match.score_note_id,
                "status": match.status,
                "onsetSeconds": verdict.start_seconds,
            }
            if match.expected_midi is not None:
                result["expectedMidi"] = match.expected_midi
            if match.heard_midi is not None:
                result["heardMidi"] = match.heard_midi
            results.append(result)

        # An HMM boundary on its own is only an estimate. A trusted boundary
        # needs a detected attack and must advance on the recording's clock.
        seconds = verdict.start_seconds
        trusted = (
            isfinite(seconds) and isfinite(verdict.end_seconds)
            and 0 <= seconds < verdict.end_seconds and seconds > last_trusted_seconds
            and any(match.status in ("matched", "wrong") for match in verdict.note_matches)
        )
        anchors.append({"beat": event.start_beat, "seconds": seconds, "trusted": trusted})
        if trusted:
            last_trusted_seconds = seconds
            trusted_count += 1

    meter = model.info.meter
    return {
        "score": {
            "id": model.name,
            "title": model.info.title,
            "composer": model.info.composer,
            "keySignature": model.info.key_signature,
            "referenceBpm": model.reference_bpm,
            "totalBeats": model.total_beats,
            "meter": {
                "beatsPerBar": meter.beats_per_bar,
                "beatUnit": meter.beat_unit,
                "pickupBeats": meter.pickup_beats,
            },
            "notes": notes,
        },
        "noteResults": results,
        "timingAnchors": anchors,
        "timingMisaligned": trusted_count < 2 or any(verdict.status == "unscored" for verdict in verdicts),
    }


def build_result(audio_path: str, model_name: str) -> dict:
    model = get_score_model(model_name)
    verdicts, _evidence = analyse(audio_path, model_name)
    score_events = build_events(model)
    events = []

    for event, verdict in zip(score_events, verdicts):
        events.append(
            {
                "event": event.index,
                "start_beat": event.start_beat,
                "beats": event.beats,
                "status": verdict.status,
                "expected": list(verdict.expected),
                "observed": list(verdict.observed),
                "start_seconds": verdict.start_seconds,
                "end_seconds": verdict.end_seconds,
                "margin_db": (
                    verdict.margin_db
                    if verdict.margin_db != float("-inf")
                    else None
                ),
            }
        )

    expected = sum(len(event["expected"]) for event in events)
    correct = sum(
        len(set(event["expected"]) & set(event["observed"]))
        for event in events
    )
    missing = sum(
        len(set(event["expected"]) - set(event["observed"]))
        for event in events
    )
    wrong = sum(
        1
        for event in events
        if event["status"] == "wrong"
    )
    insertions = sum(
        len(set(event["observed"]) - set(event["expected"]))
        for event in events
    )
    precision_denominator = correct + insertions
    recall_denominator = correct + missing
    precision = correct / precision_denominator if precision_denominator else 0.0
    recall = correct / recall_denominator if recall_denominator else 0.0
    f1 = (
        2 * precision * recall / (precision + recall)
        if precision + recall
        else 0.0
    )

    return {
        "source": Path(audio_path).name,
        "model": model.name,
        "reference_bpm": model.reference_bpm,
        "events": events,
        **score_feedback(model, score_events, verdicts),
        "pitch": {
            "score": round(f1 * 100),
            "precision": precision,
            "recall": recall,
            "f1": f1,
            "correct": correct,
            "expected": expected,
            "missing": missing,
            "wrong": wrong,
            "insertions": insertions,
        },
    }


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--audio", required=True)
    parser.add_argument("--model", required=True)
    arguments = parser.parse_args()
    print(json.dumps(build_result(arguments.audio, arguments.model)))


if __name__ == "__main__":
    main()
