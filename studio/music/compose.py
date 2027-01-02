"""The music of the game, made by ACE-Step 1.5 XL Turbo (MIT) from the descriptions in pieces.json.
Usage: python compose.py <model folder> <work folder> [name...] [--seed 1] [--finish]
Keeps what the model made as WAV in the work folder; `--finish` only levels and packs those again."""
import argparse
import json
import subprocess
import time
from pathlib import Path

import numpy as np
import soundfile as sf

HERE = Path(__file__).parent
OUT = HERE / "../../client/public/music"


def finish(raw, name, how):
    """Without silence in front, with a soft end, and as loud as its mood asks for."""
    x, rate = sf.read(raw)
    loud = np.flatnonzero(np.abs(x).max(1) > 0.01)
    x = x[max(0, loud[0] - rate // 50): loud[-1] + rate // 4]
    fall = min(len(x) // 4, rate * 4)
    x[-fall:] *= (np.linspace(1, 0, fall) ** 1.5)[:, None]
    sf.write("/tmp/piece.wav", x, rate, subtype="PCM_24")
    OUT.mkdir(parents=True, exist_ok=True)
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", "/tmp/piece.wav", "-af", f"loudnorm=I={how['level']}:TP=-1.5:LRA=14", "-ar", "48000", "-c:a", "libmp3lame", "-b:a", "112k", "-map_metadata", "-1", str(OUT / f"{name}.mp3")], check=True)


def main():
    args = argparse.ArgumentParser()
    args.add_argument("model")
    args.add_argument("work", type=Path)
    args.add_argument("only", nargs="*")
    args.add_argument("--seed", type=int, default=1)
    args.add_argument("--finish", action="store_true")
    args = args.parse_args()
    args.work.mkdir(parents=True, exist_ok=True)
    pieces = json.loads((HERE / "pieces.json").read_text())["pieces"]
    wanted = {name: how for name, how in pieces.items() if not args.only or name in args.only}
    if not args.finish:
        import torch
        from diffusers import AceStepPipeline
        torch.set_num_threads(4)
        pipe = AceStepPipeline.from_pretrained(args.model, torch_dtype=torch.bfloat16, local_files_only=True)
        # The decoder adds a hiss in half precision.
        pipe.vae.to(torch.float32)

        def decode(z, step=100, around=20):
            # Four seconds at a time, each with its surroundings, or it needs more memory than is left beside the model.
            hop, parts = pipe.vae.hop_length, []
            for at in range(0, z.shape[-1], step):
                start = max(0, at - around)
                part = pipe.vae.decode(z[..., start: at + step + around]).sample
                parts.append(part[..., (at - start) * hop: (at - start + step) * hop].clone())
            return torch.cat(parts, -1)
    for name, how in wanted.items():
        raw = args.work / f"{name}.wav"
        if not args.finish:
            start = time.time()
            made = pipe(prompt=how["prompt"], lyrics="[Instrumental]", audio_duration=float(how["seconds"]), bpm=how["bpm"], keyscale=how["key"], timesignature="4",
                        generator=torch.Generator("cpu").manual_seed(how.get("seed", args.seed)), output_type="latent").audios
            with torch.no_grad():
                x = decode(made.transpose(1, 2).float())[0].numpy().T
            sf.write(raw, x / max(1, np.abs(x).max()), pipe.sample_rate, subtype="PCM_24")
            print(name, f"made in {time.time() - start:.0f}s", flush=True)
        finish(raw, name, how)
        print(name, "finished", flush=True)


if __name__ == "__main__":
    main()
