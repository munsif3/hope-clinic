"""Offline narration for the Hope Clinic films (Piper neural TTS).

Reads a JSON job list from argv[1]: [{"id", "text", "speed"?}] and writes one
mono WAV per id into argv[2], plus timing.json with per-sentence durations so
captions can follow the voice exactly. Nothing leaves this machine.
"""
import json
import sys
import wave
from pathlib import Path

from piper import PiperVoice, SynthesisConfig

jobs = json.loads(Path(sys.argv[1]).read_text(encoding="utf-8"))
out_dir = Path(sys.argv[2])
model = sys.argv[3]
out_dir.mkdir(parents=True, exist_ok=True)
voice = PiperVoice.load(model)
rate = voice.config.sample_rate
# A short breath between sentences reads as calm, deliberate speech.
gap = b"\x00\x00" * int(rate * 0.22)
timing = {}

for job in jobs:
    config = SynthesisConfig(length_scale=job.get("speed", 1.0), noise_scale=0.6, noise_w_scale=0.75)
    sentences, pcm = [], bytearray()
    for chunk in voice.synthesize(job["text"], syn_config=config):
        start = len(pcm) / 2 / rate
        pcm += chunk.audio_int16_bytes
        sentences.append({"start": start, "end": len(pcm) / 2 / rate})
        pcm += gap
    del pcm[len(pcm) - len(gap):]
    with wave.open(str(out_dir / f"{job['id']}.wav"), "wb") as handle:
        handle.setnchannels(1)
        handle.setsampwidth(2)
        handle.setframerate(rate)
        handle.writeframes(bytes(pcm))
    timing[job["id"]] = {"duration": len(pcm) / 2 / rate, "sentences": sentences}

(out_dir / "timing.json").write_text(json.dumps(timing, indent=1), encoding="utf-8")
print(f"[tts] {len(jobs)} narration clips ready")
