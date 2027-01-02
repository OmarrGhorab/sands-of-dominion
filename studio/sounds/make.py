"""The sounds of the world, made by MOSS-SoundEffect v2.0 (Apache-2.0) from the descriptions in sounds.json.
Usage: python make.py <model folder> <folder with the package moss_soundeffect_v2> <work folder> [name...] [--steps 30]
Keeps what the model made as WAV in the work folder, one file for each seed, and makes only what is missing there. Then cuts,
filters and levels all of them anew."""
import argparse
import json
import os
import subprocess
import sys
import time
from pathlib import Path

import numpy as np
import soundfile as sf
from scipy.signal import butter, sosfiltfilt

HERE = Path(__file__).parent
OUT = HERE / "../../client/public/sounds"
RATE = 48000
STEP = 480


def loudness(x):
    """Level of every hundredth of a second."""
    frames = x[: len(x) // STEP * STEP].reshape(-1, STEP)
    return np.sqrt(np.mean(frames ** 2, 1) + 1e-12)


def hits(x, longest, evenly):
    """The separate sounds of a recording with how good they are: each from just before it starts until it has died away."""
    level = loudness(x)
    if evenly:
        # Steps and hooves have no single start. Take stretches from the loudest part on.
        long = int(longest * 100)
        starts = sorted(range(0, len(level) - long, 10), key=lambda at: -level[at: at + long].mean())
        found = []
        for at in starts:
            if all(abs(at - other) > long * 0.6 for other in found):
                found.append(at)
        return [(level[at: at + long].mean(), x[at * STEP: (at + long) * STEP]) for at in found]
    before = np.array([level[max(0, i - 6): i].min() if i else level[0] for i in range(len(level))])
    rise = level / (before + level.max() * 0.03)
    found = []
    for at in np.argsort(-rise * np.sqrt(level)):
        if level[at: at + 8].max() < level.max() * 0.25:
            continue
        if all(abs(at - other) > 22 for other in found):
            found.append(at)
    takes = []
    for at in found:
        later = [other for other in found if other > at]
        end = min(at + int(longest * 100), min(later) - 2 if later else len(level))
        top = level[at:end].max() if end > at else 0
        quiet = np.flatnonzero(level[at:end] < top * 0.02)
        after = quiet[quiet > np.argmax(level[at:end])] if len(quiet) else quiet
        if len(after):
            end = at + after[0] + 3
        if end - at >= 10:
            takes.append((top * min(1, (end - at) / (longest * 40)), x[max(0, at * STEP - 240): end * STEP]))
    return takes


def soft(x, rise, fall):
    x = x.copy()
    x[:rise] *= np.linspace(0, 1, rise)
    x[-fall:] *= np.linspace(1, 0, fall) ** 1.5
    return x


def save(name, x, bitrate):
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "f32le", "-ar", str(RATE), "-ac", "1", "-i", "-", "-ac", "1", "-c:a", "libmp3lame", "-b:a", bitrate, "-map_metadata", "-1", str(OUT / f"{name}.mp3")], input=x.astype(np.float32).tobytes(), check=True)


def model(args):
    os.environ["TORCHDYNAMO_DISABLE"] = "1"
    sys.path.insert(0, args.package)
    import torch
    from moss_soundeffect_v2 import MossSoundEffectPipeline
    torch.set_num_threads(4)
    return MossSoundEffectPipeline.from_pretrained(args.model, torch_dtype=torch.bfloat16, device="cpu")


def main():
    args = argparse.ArgumentParser()
    args.add_argument("model")
    args.add_argument("package")
    args.add_argument("work", type=Path)
    args.add_argument("only", nargs="*")
    args.add_argument("--steps", type=int, default=30)
    args = args.parse_args()
    book = json.loads((HERE / "sounds.json").read_text())
    OUT.mkdir(parents=True, exist_ok=True)
    args.work.mkdir(parents=True, exist_ok=True)
    pipe = None
    for name, how in {**book["hits"], **book["beds"]}.items():
        if args.only and name not in args.only:
            continue
        raws = []
        for seed in how.get("seeds", [1]):
            raw = args.work / f"{name}.{seed}.wav"
            if not raw.exists():
                pipe = pipe or model(args)
                start = time.time()
                # Only as long a stretch is computed as is wanted, which takes a third of the time of the usual 30 seconds.
                x = pipe(prompt=how["prompt"], seconds=how["seconds"], num_inference_steps=args.steps, cfg_scale=4.0, seed=seed, max_inference_seconds=how["seconds"], progress_bar_cmd=lambda steps: steps)
                sf.write(raw, x[0].float().cpu().numpy().T, RATE, subtype="PCM_24")
                print(name, seed, f"made in {time.time() - start:.0f}s", flush=True)
            # The model likes to lay a rumble under everything. `floor` is the lowest pitch that belongs to the sound.
            x = sosfiltfilt(butter(4, how.get("floor", 30), "highpass", fs=RATE, output="sos"), sf.read(raw)[0].astype(np.float64))
            raws.append(x / abs(x).max())
        for old in OUT.glob(f"{name}-*.mp3"):
            old.unlink()
        if name in book["beds"]:
            x = raws[0][RATE // 4: -RATE // 4]
            x *= 10 ** (how["level"] / 20) / np.sqrt(np.mean(x ** 2))
            x = np.tanh(x * 1.2) / 1.2
            save(f"{name}-1", x, "64k")
            print(f"{name}: bed {len(x) / RATE:.1f}s peak {abs(x).max():.2f}", flush=True)
            continue
        even = how.get("even", False)
        found = sorted((hit for x in raws for hit in hits(x, how["longest"], even)), key=lambda hit: -hit[0])
        takes = [take for _, take in found[:how["takes"]]]
        for i, take in enumerate(takes):
            take = soft(take, 2400 if even else 48, min(len(take) // 2, 9600 if even else 2400))
            save(f"{name}-{i + 1}", take * 0.85 / abs(take).max(), "96k")
        flag = "" if len(takes) == how["takes"] else f"  <-- wanted {how['takes']}"
        print(f"{name}: {', '.join(f'{len(take) / RATE:.2f}' for take in takes)}{flag}", flush=True)


if __name__ == "__main__":
    main()
