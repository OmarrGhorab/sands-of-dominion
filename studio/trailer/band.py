"""The orchestra of the trailers: plays recorded notes at any pitch and time into stereo, with a hall around them.

Samples: VSCO 2 Community Edition and Versilian Community Sample Library, both CC0, see README.md.
"""
import re
import zlib
from functools import lru_cache
from pathlib import Path

import numpy as np
import soundfile
from scipy.signal import butter, fftconvolve, resample_poly, sosfilt

RATE = 48000
STEPS = {"c": 0, "d": 2, "e": 4, "f": 5, "g": 7, "a": 9, "b": 11}


def midi(name: str) -> int:
    """`f#4` to 66, with middle C at c4."""
    found = re.fullmatch(r"([a-g])(#|b)?(-?\d)", name.lower())
    return STEPS[found[1]] + {"#": 1, "b": -1, None: 0}[found[2]] + 12 * (int(found[3]) + 1)


@lru_cache(maxsize=600)
def load(path: Path) -> np.ndarray:
    data, rate = soundfile.read(path, dtype="float32", always_2d=True)
    data = np.repeat(data, 2, axis=1) if data.shape[1] == 1 else data[:, :2]
    if rate != RATE:
        data = resample_poly(data, RATE, rate, axis=0).astype("float32")
    loud = np.abs(data).max(axis=1)
    start = int(np.argmax(loud > loud.max() * 0.02))
    return data[max(0, start - 96):]


class Voice:
    """One instrument: every recording whose name matches, by pitch and loudness."""

    def __init__(self, folder: Path, pattern: str, octave: int = 1):
        self.notes: dict[int, dict[int, list[Path]]] = {}
        for path in sorted(folder.rglob("*")):
            found = re.search(pattern, path.name, re.IGNORECASE)
            if found:
                pitch = midi(found["note"]) + 12 * octave if "note" in found.groupdict() else 60
                layer = int(found.groupdict().get("layer") or 1)
                self.notes.setdefault(pitch, {}).setdefault(layer, []).append(path)
        if not self.notes:
            raise FileNotFoundError(f"{pattern} in {folder}")
        self.turn = 0

    def note(self, pitch: float, force: float) -> np.ndarray:
        """`force` from 0 to 1 picks the recording, not the level."""
        near = min(self.notes, key=lambda have: abs(have - pitch))
        layers = sorted(self.notes[near])
        takes = self.notes[near][layers[min(len(layers) - 1, int(force * len(layers)))]]
        self.turn += 1
        sound = load(takes[self.turn % len(takes)])
        ratio = 2 ** ((pitch - near) / 12)
        if abs(ratio - 1) < 1e-4:
            return sound
        at = np.arange(0, len(sound) - 1, ratio)
        return np.stack([np.interp(at, np.arange(len(sound)), sound[:, side]) for side in (0, 1)], axis=1).astype("float32")


class Stage:
    """A stretch of time to play into. Everything goes to the dry sound and, by `hall`, to the room."""

    def __init__(self, seconds: float, seed: int = 1):
        self.dry = np.zeros((int(seconds * RATE), 2), "float32")
        self.wet = np.zeros_like(self.dry)
        self.chance = np.random.default_rng(seed)

    def add(self, sound: np.ndarray, at: float, level: float = 1, pan: float = 0, hall: float = 0.25) -> None:
        start = int(at * RATE)
        if start < 0:
            sound, start = sound[-start:], 0
        length = min(len(sound), len(self.dry) - start)
        if length <= 0:
            return
        sides = np.array([np.cos((pan + 1) * np.pi / 4), np.sin((pan + 1) * np.pi / 4)], "float32") * level * 1.4142
        part = sound[:length] * sides
        self.dry[start:start + length] += part * (1 - hall * 0.5)
        self.wet[start:start + length] += part * hall

    def play(self, voice: Voice, at: float, pitch: float, seconds: float | None = None, force: float = 0.7, level: float = 1, pan: float = 0, hall: float = 0.25, attack: float = 0.004, release: float = 0.25, swell: tuple[float, float] | None = None, loose: float = 0.006) -> None:
        """`swell` runs the level from one value to another over the note; `loose` is how human the timing is."""
        sound = voice.note(pitch, force)
        if seconds is not None:
            sound = sound[: int((seconds + release) * RATE)]
        shape = np.ones(len(sound), "float32")
        rise = min(len(shape), max(1, int(attack * RATE)))
        shape[:rise] *= np.linspace(0, 1, rise)
        if seconds is not None:
            fall = min(len(shape), int(release * RATE))
            shape[len(shape) - fall:] *= np.linspace(1, 0, fall) ** 1.6
        if swell:
            shape *= np.linspace(swell[0], swell[1], len(shape)) ** 1.5
        self.add(sound * shape[:, None], at + float(self.chance.normal(0, loose)) if loose else at, level, pan, hall)

    def mix(self, hall_seconds: float = 3.2) -> np.ndarray:
        length = int(hall_seconds * RATE)
        fade = np.exp(-6.9 * np.arange(length) / length)
        room = np.random.default_rng(zlib.crc32(b"hall")).normal(0, 1, (length, 2)) * fade[:, None]
        room = sosfilt(butter(2, [160, 5200], "band", fs=RATE, output="sos"), room, axis=0)
        room[: int(0.018 * RATE)] = 0
        room /= np.sqrt((room ** 2).sum(axis=0))
        wet = np.stack([fftconvolve(self.wet[:, side], room[:, side])[: len(self.dry)] for side in (0, 1)], axis=1)
        return self.dry + wet.astype("float32")


def master(sound: np.ndarray, loud: float = -14.0) -> np.ndarray:
    """Brings a mix to its loudness, and holds the peaks below full scale without crackling."""
    sound = sosfilt(butter(2, 28, "high", fs=RATE, output="sos"), sound, axis=0)
    block = int(0.4 * RATE)
    power = np.array([(sound[i:i + block] ** 2).mean() for i in range(0, len(sound) - block, block // 4)])
    power = power[power > power.max() * 1e-4]
    gain = 10 ** ((loud + 1.5 - 10 * np.log10(power.mean())) / 20)
    sound = sound * gain
    reach = int(0.004 * RATE)
    peak = np.abs(sound).max(axis=1)
    windows = np.lib.stride_tricks.sliding_window_view(np.pad(peak, (reach, reach)), 2 * reach + 1)[:, ::8].max(axis=1)
    need = np.minimum(1, 0.82 / np.maximum(windows, 1e-6))
    smooth = sosfilt(butter(1, 18, fs=RATE, output="sos"), need[::-1])[::-1]
    return (sound * np.minimum(smooth, need)[:, None]).astype("float32")
