"""The voices of the game, spoken by VoxCPM2 (Apache-2.0) from descriptions in cast.json.
Usage: python record.py <VoxCPM2 folder> cast [who...] | say [id prefix...]
`cast` invents a voice and keeps the best of a few takes in cast/. `say` records the lines that are new or whose text has
changed. A speech recognizer listens to every take, and a take that says something else is thrown away."""
import argparse
import difflib
import json
import re
import subprocess
import sys
import time
from pathlib import Path

import librosa
import numpy as np
import soundfile as sf
import torch
from faster_whisper import WhisperModel
from resemblyzer import VoiceEncoder
from speechmos import dnsmos
from voxcpm import VoxCPM

HERE = Path(__file__).parent
OUT = HERE / "../../client/public/voices"
RECORDED = HERE / "recorded.json"
RATE = 48000
# How much louder than the rest of the game's sound speech is made, as the level of its voiced parts.
LEVEL = -19


def words(text):
    return re.sub(r"[^a-z0-9 ]", "", text.lower().replace("-", " ")).split()


def trimmed(x):
    """Without the silence around the speech, and with soft ends."""
    frame = 480
    level = np.sqrt(np.convolve(x ** 2, np.ones(frame) / frame, "same"))
    loud = np.flatnonzero(level > level.max() * 0.02)
    x = x[max(0, loud[0] - 1200): loud[-1] + 4800].copy()
    fade = min(960, len(x) // 4)
    x[:240] *= np.linspace(0, 1, 240)
    x[-fade:] *= np.linspace(1, 0, fade)
    return x


def leveled(x):
    """All lines equally loud. Peaks are bent, not cut."""
    frames = librosa.feature.rms(y=x, frame_length=2400, hop_length=1200)[0]
    voiced = frames[frames > frames.max() * 0.15]
    x = x * 10 ** (LEVEL / 20) / np.sqrt(np.mean(voiced ** 2))
    over = np.abs(x) > 0.6
    x[over] = np.sign(x[over]) * (0.6 + 0.35 * np.tanh((np.abs(x[over]) - 0.6) / 0.35))
    return x


class Judge:
    def __init__(self):
        self.ear = WhisperModel("small.en", device="cpu", compute_type="int8", cpu_threads=4)
        self.who = VoiceEncoder("cpu", verbose=False)

    def voice(self, x):
        return self.who.embed_utterance(librosa.resample(x, orig_sr=RATE, target_sr=16000))

    def __call__(self, x, text, voice=None):
        y = librosa.resample(x, orig_sr=RATE, target_sr=16000).astype(np.float32)
        # A second of silence on both sides helps the recognizer with very short lines.
        heard = " ".join(s.text.strip() for s in self.ear.transcribe(np.pad(y, 16000), language="en", beam_size=5)[0])
        match = difflib.SequenceMatcher(None, "".join(words(heard)), "".join(words(text))).ratio()
        like = float(self.who.embed_utterance(y) @ voice) if voice is not None else 1.0
        mos = dnsmos.run(np.clip(y, -1, 1), 16000)["ovrl_mos"]
        pace = len(y) / 16000 / max(1, len(words(text)))
        return {"match": match, "like": like, "mos": float(mos), "pace": pace, "heard": heard}


def worth(mark):
    return mark["match"] * 3 + mark["like"] + mark["mos"] / 3 - max(0, mark["pace"] - 1.1)


def main():
    args = argparse.ArgumentParser()
    args.add_argument("model")
    args.add_argument("what", choices=["cast", "say"])
    args.add_argument("only", nargs="*")
    args.add_argument("--takes", type=int, default=3)
    args = args.parse_args()
    book = json.loads((HERE / "cast.json").read_text())
    torch.set_num_threads(4)
    actor = VoxCPM.from_pretrained(args.model, load_denoiser=False, optimize=False, device="cpu", local_files_only=True)
    judge = Judge()

    def speak(seed, text, **how):
        torch.manual_seed(seed)
        # A take that never ends is a failed one. Cut it off where nobody would still be speaking.
        longest = 30 + 8 * len(words(text))
        return trimmed(np.asarray(actor.generate(text=text, cfg_value=2.0, inference_timesteps=10, max_len=longest, **how), dtype=np.float32))

    if args.what == "cast":
        (HERE / "cast").mkdir(exist_ok=True)
        for who, part in book["voices"].items():
            if args.only and who not in args.only:
                continue
            takes = []
            for seed in range(1, args.takes + 1):
                x = speak(seed, f"({part['voice']}){part['sample']}")
                mark = judge(x, part["sample"])
                takes.append((worth(mark), seed, x))
                print(who, seed, {k: round(v, 2) if isinstance(v, float) else v for k, v in mark.items()}, flush=True)
            _, seed, x = max(takes, key=lambda take: take[0])
            sf.write(HERE / "cast" / f"{who}.flac", librosa.resample(leveled(x), orig_sr=RATE, target_sr=16000), 16000)
            print(who, "keeps", seed, flush=True)
        return

    lines = json.loads(subprocess.run(["node", "--no-warnings", str(HERE / "lines.mjs")], check=True, capture_output=True, text=True).stdout)
    recorded = json.loads(RECORDED.read_text()) if RECORDED.exists() else {}
    OUT.mkdir(parents=True, exist_ok=True)
    voices = {}
    for line in lines:
        name, who, text = line["id"], line["who"], line["text"]
        if args.only and not any(name.startswith(prefix) for prefix in args.only):
            continue
        if not args.only and recorded.get(name) == text:
            continue
        sample = HERE / "cast" / f"{who}.flac"
        if who not in voices:
            voices[who] = judge.voice(librosa.load(sample, sr=RATE)[0])
        manner = book["quiet"].get(f"{who}.{line['manner']}") or book["manner"].get(line["manner"])
        if name in book["alarms"]:
            manner = "urgent, raising the alarm"
        elif who == "narrator":
            manner = None
        best, start = None, time.time()
        for seed in range(1, args.takes + 1):
            if who == "narrator" and manner is None or line["manner"] == "tell":
                # Going on from the sample keeps the calm of the storyteller over long texts.
                x = speak(seed, text, prompt_wav_path=str(sample), prompt_text=book["voices"][who]["sample"], reference_wav_path=str(sample))
            else:
                x = speak(seed, f"({manner}){text}", reference_wav_path=str(sample))
            mark = judge(x, text, voices[who])
            if best is None or worth(mark) > worth(best[0]):
                best = mark, x, seed
            if mark["match"] > 0.95 and mark["like"] > 0.72 and mark["mos"] > 2.6 and mark["pace"] < 1.1:
                break
        mark, x, seed = best
        sf.write("/tmp/take.wav", leveled(x), RATE, subtype="PCM_24")
        subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", "/tmp/take.wav", "-ac", "1", "-c:a", "libmp3lame", "-b:a", "64k", "-map_metadata", "-1", str(OUT / f"{name}.mp3")], check=True)
        recorded[name] = text
        RECORDED.write_text(json.dumps(dict(sorted(recorded.items())), indent=1, ensure_ascii=False) + "\n")
        flag = "" if mark["match"] > 0.9 and mark["like"] > 0.65 else "  <-- LISTEN"
        print(f"{name:28s} take {seed} {len(x) / RATE:4.1f}s match {mark['match']:.2f} like {mark['like']:.2f} mos {mark['mos']:.2f} {time.time() - start:3.0f}s | {mark['heard']}{flag}", flush=True)


if __name__ == "__main__":
    sys.exit(main())
