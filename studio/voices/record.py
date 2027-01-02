"""The voices of the game, spoken by VoxCPM2 (Apache-2.0) from descriptions in cast.json.
Usage: python record.py <VoxCPM2 folder> <en|ar> cast [who...] | say [id prefix...]
`cast` invents a voice and keeps the best of a few takes in cast/. `say` records the lines that are new or whose text has
changed. A speech recognizer listens to every take, and a take that says something else is thrown away. In Arabic two
classifiers also tell whether it sounds Egyptian: the recognizer is content with any accent, and the model drifts into formal
Arabic when a voice is described as noble or a text sounds like a book."""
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
from transformers import AutoFeatureExtractor, AutoModelForAudioClassification
from voxcpm import VoxCPM

HERE = Path(__file__).parent
OUT = HERE / "../../client/public/voices"
RECORDED = HERE / "recorded.json"
RATE = 48000
# How much louder than the rest of the game's sound speech is made, as the level of its voiced parts.
LEVEL = -19


def words(text):
    # The recognizer writes the same Arabic letter in several ways, and no vowel signs.
    text = re.sub("[أإآ]", "ا", text).replace("ى", "ي").replace("ة", "ه")
    return re.sub(r"[^a-z0-9\u0621-\u064a ]", "", text.lower().replace("-", " ")).split()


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


def parted(x, count):
    """Cuts a take into its lines, at the middle of the longest pauses."""
    frame = 480
    level = np.sqrt(np.mean(x[: len(x) // frame * frame].reshape(-1, frame) ** 2, 1))
    quiet = np.concatenate([[0], level < level.max() * 0.06, [0]])
    begins, ends = np.flatnonzero(np.diff(quiet) == 1), np.flatnonzero(np.diff(quiet) == -1)
    pauses = sorted(((end - begin, (begin + end) // 2) for begin, end in zip(begins, ends) if begin > 10 and end < len(level) - 10), reverse=True)[: count - 1]
    cuts = [0, *sorted(middle * frame for _, middle in pauses), len(x)]
    return [trimmed(x[a:b]) for a, b in zip(cuts, cuts[1:])]


def leveled(x):
    """All lines equally loud. Peaks are bent, not cut."""
    frames = librosa.feature.rms(y=x, frame_length=2400, hop_length=1200)[0]
    voiced = frames[frames > frames.max() * 0.15]
    x = x * 10 ** (LEVEL / 20) / np.sqrt(np.mean(voiced ** 2))
    over = np.abs(x) > 0.6
    x[over] = np.sign(x[over]) * (0.6 + 0.35 * np.tanh((np.abs(x[over]) - 0.6) / 0.35))
    return x


class Dialect:
    """How sure a classifier is that speech is Egyptian, from 0 to 1."""
    def __init__(self, model, label):
        self.hear = AutoFeatureExtractor.from_pretrained(model)
        self.model = AutoModelForAudioClassification.from_pretrained(model).eval()
        self.label = next(i for i, name in self.model.config.id2label.items() if name == label)

    def __call__(self, y):
        with torch.inference_mode():
            return float(self.model(**self.hear(y, sampling_rate=16000, return_tensors="pt")).logits.softmax(-1)[0, self.label])


class Judge:
    def __init__(self, language):
        self.language = language
        self.ear = WhisperModel({"en": "small.en", "ar": "deepdml/faster-whisper-large-v3-turbo-ct2"}[language], device="cpu", compute_type="int8", cpu_threads=4)
        self.who = VoiceEncoder("cpu", verbose=False)
        # They were trained on different speech, so that one can catch the other's mistake.
        self.dialects = [Dialect("badrex/mms-300m-arabic-dialect-identifier", "Egyptian"), Dialect("IbrahimAmin/hubert-arabic-spoken-dialect-classifier", "EGY")] if language == "ar" else []

    def voice(self, x):
        return self.who.embed_utterance(librosa.resample(x, orig_sr=RATE, target_sr=16000))

    def __call__(self, takes, texts, voice=None):
        """One mark for each line. They are heard together, because the recognizer needs as long for a word as for half a minute."""
        takes = [librosa.resample(x, orig_sr=RATE, target_sr=16000).astype(np.float32) for x in takes]
        # A second of silence around them helps the recognizer with very short lines.
        pause = np.zeros(16000, np.float32)
        ends = np.cumsum([len(y) + len(pause) for y in takes]) / 16000 + 0.5
        heard = [[] for _ in takes]
        for part in self.ear.transcribe(np.concatenate([pause, *(z for y in takes for z in (y, pause))]), language=self.language, beam_size=5, word_timestamps=True)[0]:
            for word in part.words:
                heard[min(len(takes) - 1, int(np.searchsorted(ends, (word.start + word.end) / 2)))].append(word.word)
        home = float(np.mean([dialect(np.concatenate(takes)) for dialect in self.dialects])) if self.dialects else 1.0
        marks = []
        for y, text, said in zip(takes, texts, heard):
            said = "".join(said).strip()
            match = difflib.SequenceMatcher(None, "".join(words(said)), "".join(words(text)), autojunk=False).ratio()
            like = float(self.who.embed_utterance(y) @ voice) if voice is not None else 1.0
            mos = float(dnsmos.run(np.clip(y, -1, 1), 16000)["ovrl_mos"])
            if len(y) < 16000:
                # A voice can't be told for certain from less than a second.
                like = min(1.0, like + 0.1)
            marks.append({"match": match, "like": like, "mos": mos, "pace": len(y) / 16000 / max(1, len(words(text))), "home": home, "heard": said})
        return marks


def worth(mark):
    return mark["match"] * 3 + mark["like"] + mark["home"] + mark["mos"] / 3 - max(0, mark["pace"] - 1.1)


def main():
    args = argparse.ArgumentParser()
    args.add_argument("model")
    args.add_argument("language", choices=["en", "ar"])
    args.add_argument("what", choices=["cast", "say"])
    args.add_argument("only", nargs="*")
    args.add_argument("--takes", type=int, default=3)
    args = args.parse_args()
    book = json.loads((HERE / "cast.json").read_text())
    torch.set_num_threads(4)
    actor = VoxCPM.from_pretrained(args.model, load_denoiser=False, optimize=False, device="cpu", local_files_only=True)
    judge = Judge(args.language)
    cast, out = HERE / "cast" / args.language, OUT / args.language

    def speak(seed, text, **how):
        torch.manual_seed(seed)
        # A take that never ends is a failed one. Cut it off where nobody would still be speaking.
        longest = 20 + 6 * len(words(text))
        return trimmed(np.asarray(actor.generate(text=text, cfg_value=2.0, inference_timesteps=10, max_len=longest, **how), dtype=np.float32))

    if args.what == "cast":
        cast.mkdir(parents=True, exist_ok=True)
        for who, part in book["voices"][args.language].items():
            if args.only and who not in args.only:
                continue
            takes = []
            for seed in range(1, args.takes + 1):
                x = speak(seed, f"({part['voice']}){part['sample']}")
                mark = judge([x], [part["sample"]])[0]
                takes.append((worth(mark), seed, x))
                print(who, seed, {k: round(v, 2) if isinstance(v, float) else v for k, v in mark.items()}, flush=True)
            _, seed, x = max(takes, key=lambda take: take[0])
            sf.write(cast / f"{who}.flac", librosa.resample(leveled(x), orig_sr=RATE, target_sr=16000), 16000)
            print(who, "keeps", seed, flush=True)
        return

    lines = json.loads(subprocess.run(["node", "--no-warnings", str(HERE / "lines.mjs"), args.language], check=True, capture_output=True, text=True).stdout)
    log = json.loads(RECORDED.read_text())
    recorded = log[args.language]
    out.mkdir(parents=True, exist_ok=True)
    pending = [line for line in lines if any(line["id"].startswith(prefix) for prefix in args.only) or not args.only and recorded.get(line["id"]) != line["text"]]
    # A word or two are over before the model has found the accent of Cairo, so somebody says several of them in one breath.
    batches = {}
    for line in pending:
        short = args.language == "ar" and len(words(line["text"])) < 6 and not re.search("[.،!؟] ", line["text"])
        batches.setdefault((line["who"], line["manner"] if line["who"] != "narrator" else "news") if short else line["id"], []).append(line)
    batches = [some[i:i + 5] for some in batches.values() for i in range(0, len(some), 5)]
    voices = {}
    for batch in batches:
        who, manner = batch[0]["who"], batch[0]["manner"]
        sample = cast / f"{who}.flac"
        if who not in voices:
            voices[who] = judge.voice(librosa.load(sample, sr=RATE)[0])
        style = book["quiet"].get(f"{who}.{manner}") or book["manner"].get(manner)
        if batch[0]["id"] in book["alarms"]:
            style = "urgent, raising the alarm"
        elif who == "narrator":
            style = None
        text = " ".join(line["text"] for line in batch)
        best, start = None, time.time()
        for seed in range(1, args.takes + 1):
            if style is None or manner == "tell" or args.language == "ar" and (manner != "attack" or len(batch) == 1):
                # Going on from the sample keeps the calm of the storyteller over long texts, and the accent of Cairo.
                x = speak(seed, text, prompt_wav_path=str(sample), prompt_text=book["voices"][args.language][who]["sample"], reference_wav_path=str(sample))
            else:
                x = speak(seed, f"({style}){text}", reference_wav_path=str(sample))
            takes = parted(x, len(batch))
            marks = judge(takes, [line["text"] for line in batch], voices[who])
            score = sum(map(worth, marks)) / len(marks)
            if best is None or score > best[0]:
                best = score, marks, takes, seed
            if all(mark["match"] > 0.95 and mark["like"] > 0.72 and mark["pace"] < 1.1 and mark["home"] > 0.5 for mark in marks) and np.mean([mark["mos"] for mark in marks]) > 2.6:
                break
        _, marks, takes, seed = best
        for line, mark, x in zip(batch, marks, takes):
            name = line["id"]
            sf.write("/tmp/take.wav", leveled(x), RATE, subtype="PCM_24")
            subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", "/tmp/take.wav", "-ac", "1", "-c:a", "libmp3lame", "-b:a", "64k", "-map_metadata", "-1", str(out / f"{name}.mp3")], check=True)
            recorded[name] = line["text"]
            flag = "" if mark["match"] > 0.9 and mark["like"] > 0.65 and mark["home"] > 0.3 else "  <-- LISTEN"
            print(f"{name:28s} take {seed} {len(x) / RATE:4.1f}s match {mark['match']:.2f} like {mark['like']:.2f} mos {mark['mos']:.2f} home {mark['home']:.2f} {time.time() - start:3.0f}s | {mark['heard']}{flag}", flush=True)
        log[args.language] = dict(sorted(recorded.items()))
        RECORDED.write_text(json.dumps(log, indent=1, ensure_ascii=False) + "\n")


if __name__ == "__main__":
    sys.exit(main())
