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
# The model has learned stretches of this length. Asked for shorter ones it makes noise.
SECONDS = 30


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
    loud = np.flatnonzero(level > level.max() * 0.02)
    takes = []
    # A new sound begins after an eighth of a second of silence.
    for run in np.split(loud, np.flatnonzero(np.diff(loud) > 12) + 1):
        start, end = run[0], min(run[-1] + 3, run[0] + int(longest * 100))
        if end - start >= 10:
            takes.append((level[start:end].max() * min(1, (end - start) / (longest * 40)), x[max(0, start * STEP - 240): end * STEP]))
    return takes


def steady(x):
    """The longest stretch without a hole in it, for a bed."""
    level = loudness(x)
    smooth = np.convolve(level, np.ones(100) / 100, "same")
    full = np.flatnonzero(smooth > np.median(smooth) * 0.2)
    run = max(np.split(full, np.flatnonzero(np.diff(full) > 1) + 1), key=len)
    return x[run[0] * STEP: run[-1] * STEP]


def soft(x, rise, fall):
    x = x.copy()
    x[:rise] *= np.linspace(0, 1, rise)
    x[-fall:] *= np.linspace(1, 0, fall) ** 1.5
    return x


def leveled(x, level):
    """As loud as wanted where it is loudest, as an ear would average it. Peaks that would not fit are rounded off."""
    long = int(0.4 * RATE)
    power = np.convolve(np.pad(x, (0, max(0, long - len(x)))) ** 2, np.ones(long) / long, "valid").max()
    return 0.9 * np.tanh(x * 10 ** (level / 20) / np.sqrt(power) / 0.9)


def save(name, x, bitrate):
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "f32le", "-ar", str(RATE), "-ac", "1", "-i", "-", "-ac", "1", "-c:a", "libmp3lame", "-b:a", bitrate, "-map_metadata", "-1", str(OUT / f"{name}.mp3")], input=x.astype(np.float32).tobytes(), check=True)


def model(args, wanted):
    """The model, ready to hear the prompts in `wanted` and nothing else, so that it fits into 16 GB."""
    os.environ["TORCHDYNAMO_DISABLE"] = "1"
    sys.path.insert(0, args.package)
    import torch
    from moss_soundeffect_v2 import MossSoundEffectPipeline
    torch.set_num_threads(4)
    pipe = MossSoundEffectPipeline.from_pretrained(args.model, torch_dtype=torch.bfloat16, device="cpu")
    engine, read = pipe.engine, {}
    with torch.no_grad(), torch.autocast("cpu", dtype=torch.bfloat16):
        for text, positive in [("", False), *((f"{how['prompt']} duration: {SECONDS:.1f}s", True) for how in wanted)]:
            read[text] = engine.prompter.encode_prompt(text, positive=positive, device="cpu")
    engine.prompter.encode_prompt = lambda text, **_: read[text]
    engine.text_encoder = engine.prompter.text_encoder = None
    for part in engine.dit.modules():
        if isinstance(part, torch.nn.Linear):
            part.to(torch.bfloat16)
    decoder = engine.vae.float().decode

    def decode(z, step=96, around=24):
        # In half precision, which the package uses off a graphics card, every sound comes with a rumble and a hiss.
        # A few seconds at a time, each with its surroundings, give the same as all at once in a tenth of the memory.
        hop, parts = engine.vae.hop_length, []
        with torch.autocast("cpu", enabled=False):
            for at in range(0, z.shape[-1], step):
                start = max(0, at - around)
                part = decoder(z[..., start: at + step + around].float())
                parts.append(part[..., (at - start) * hop: (at - start + step) * hop].clone())
        return torch.cat(parts, -1)
    engine.vae.decode = decode
    return pipe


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
    wanted = {name: how for name, how in {**book["hits"], **book["beds"]}.items() if not args.only or name in args.only}
    pipe = None
    for name, how in wanted.items():
        raws = []
        for seed in how.get("seeds", [1]):
            raw = args.work / f"{name}.{seed}.wav"
            if not raw.exists():
                pipe = pipe or model(args, wanted.values())
                start = time.time()
                x = pipe(prompt=how["prompt"], seconds=SECONDS, num_inference_steps=args.steps, cfg_scale=4.0, seed=seed, progress_bar_cmd=lambda steps: steps)
                sf.write(raw, x[0].float().cpu().numpy().T, RATE, subtype="PCM_24")
                print(name, seed, f"made in {time.time() - start:.0f}s", flush=True)
            # The model likes to lay a rumble under everything. `floor` is the lowest pitch that belongs to the sound.
            x = sosfiltfilt(butter(4, how.get("floor", 30), "highpass", fs=RATE, output="sos"), sf.read(raw)[0].astype(np.float64))
            raws.append(x / abs(x).max())
        for old in OUT.glob(f"{name}-*.mp3"):
            old.unlink()
        if name in book["beds"]:
            x = steady(raws[0][RATE // 4: -RATE // 4])
            x *= 10 ** (how["level"] / 20) / np.sqrt(np.mean(x ** 2))
            x = np.tanh(x * 1.2) / 1.2
            save(f"{name}-1", x, "64k")
            print(f"{name}: bed {len(x) / RATE:.1f}s peak {abs(x).max():.2f}", flush=True)
            continue
        even = how.get("even", False)
        if "from" in how:
            takes = [raws[0][int(how["from"] * RATE): int((how["from"] + how["longest"]) * RATE)]]
        else:
            found = sorted((hit for x in raws for hit in hits(x, how["longest"], even)), key=lambda hit: -hit[0])
            takes = [take for _, take in found[:how["takes"]]]
        for i, take in enumerate(takes):
            # One that had to be cut short fades out, the others have died away by themselves.
            whole = not even and len(take) < (how["longest"] - 0.05) * RATE
            take = soft(take, 2400 if even else 48, min(len(take) // 2, 2400 if whole else 14400))
            save(f"{name}-{i + 1}", leveled(take, how["level"]), "96k")
        flag = "" if len(takes) == how["takes"] else f"  <-- wanted {how['takes']}"
        print(f"{name}: {', '.join(f'{len(take) / RATE:.2f}' for take in takes)}{flag}", flush=True)


if __name__ == "__main__":
    main()
