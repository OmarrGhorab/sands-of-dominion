"""Packs Bloodshot's linear EXR stills into one sprite sheet per effect, plus plumes.json.

Smoke and dust keep only alpha (1 - transmitted wall light). Fire keeps its colour over its own brightness.
"""
import json, sys
from pathlib import Path
import numpy as np
import OpenEXR
from PIL import Image

COLS = 8
source, target = Path(sys.argv[1]), Path(sys.argv[2])
target.mkdir(parents=True, exist_ok=True)


def read(path):
    with OpenEXR.File(str(path)) as f:
        return f.channels()["RGBA"].pixels[..., :3].astype(np.float32)


def encode_srgb(x):
    return np.where(x <= 0.0031308, x * 12.92, 1.055 * np.power(np.maximum(x, 1e-8), 1 / 2.4) - 0.055)


manifest = {}
for name in ("smoke", "dust", "fire"):
    frames = []
    for path in sorted((source / name).glob("f*.exr"), key=lambda p: int(p.stem[1:])):
        rgb = read(path)
        if name == "fire":
            peak = np.clip(rgb.max(axis=2), 0, None)
            alpha = 1 - np.exp(-peak * 1.5)
            color = encode_srgb(np.clip(rgb / np.maximum(peak, 1e-4)[..., None], 0, 1))
        else:
            wall = np.median(rgb[:4], axis=(0, 1)).mean()
            alpha = 1 - rgb.mean(axis=2) / wall
            alpha = np.clip((alpha - 0.015) / 0.9, 0, 1)
            color = np.ones_like(rgb)
        # Fade the cell border so no sprite shows its square.
        h, w = alpha.shape
        edge = np.minimum.reduce(np.meshgrid(np.minimum(np.arange(w), w - 1 - np.arange(w)), np.minimum(np.arange(h), h - 1 - np.arange(h))))
        alpha = alpha * np.clip(edge / 6, 0, 1)
        frames.append((np.dstack([color, alpha]) * 255 + 0.5).astype(np.uint8))
    assert len(frames) == 32, f"{name}: expected 32 frames, found {len(frames)}"
    size = frames[0].shape[0]
    sheet = Image.new("RGBA", (COLS * size, len(frames) // COLS * size))
    for i, frame in enumerate(frames):
        sheet.paste(Image.fromarray(frame, "RGBA"), (i % COLS * size, i // COLS * size))
    sheet.save(target / f"{name}.webp", quality=88, method=6, exact=True)
    coverage = float(np.mean([f[..., 3].mean() for f in frames]) / 255)
    assert coverage > 0.005, f"{name}: sprite sheet is empty"
    manifest[name] = {"file": f"{name}.webp", "columns": COLS, "rows": len(frames) // COLS, "frames": len(frames), "fps": 16}
    print(f"{name}: {len(frames)} frames, mean alpha {coverage:.3f}")
(target / "plumes.json").write_text(json.dumps(manifest, indent=2) + "\n")
