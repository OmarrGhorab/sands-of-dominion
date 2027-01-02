"""Everything that is heard in a trailer: the voice, the score, and the noise of what is in the picture.
Usage: python sound.py <stone|thrones|night> <out.wav> --score <file> --voice <folder> --effects <folder> --heard <folder>

`--effects` holds the recordings of studio/sounds as <name>.wav, 30 seconds each; what is missing stays silent. `--heard` holds <shot>/sounds.json for every
shot, written by `shoot.mjs --listen`: each blow, shot and fall with its moment, its distance and its side."""
import argparse
import json
from pathlib import Path

import numpy as np
import soundfile
from scipy.ndimage import maximum_filter1d, uniform_filter1d
from scipy.signal import butter, resample_poly, sosfilt

from band import RATE, Stage, master
from cuts import FALLS, TRAILERS

options = argparse.ArgumentParser()
options.add_argument("trailer", choices=TRAILERS)
options.add_argument("out", type=Path)
for name in ("score", "voice", "effects", "heard"):
    options.add_argument(f"--{name}", type=Path, required=True)
args = options.parse_args()
trailer = TRAILERS[args.trailer]
rng = np.random.default_rng(9)
# The model leaves a rumble below these, in hertz.
FLOOR = {"swordClash": 220, "shieldHit": 90, "arrow": 250, "arrowHit": 120, "cry": 120, "hammer": 150, "ignite": 90, "march": 60, "hooves": 60, "horn": 80, "neigh": 150, "cheer": 100, "wind": 60, "birds": 900, "market": 150, "fire": 120, "battle": 90}
# What happened in the world, which recordings tell it, and how loud.
TELLS = {"blow": (("swordClash", "swordClash", "shieldHit"), 0.5), "bow": (("arrow",), 0.35), "engine": (("catapult",), 0.9), "fall": (("cry",), 0.4), "impact": (("arrowHit",), 0.35), "boulder": (("boulder",), 1.0), "collapse": (("collapse",), 1.2), "ignite": (("ignite",), 0.4)}


def mono(path):
    data, rate = soundfile.read(path, dtype="float32", always_2d=True)
    data = data.mean(axis=1)
    return data if rate == RATE else resample_poly(data, RATE, rate).astype("float32")


class Kit:
    """The recordings, whole or cut into their single blows."""

    def __init__(self, folder):
        self.folder, self.whole, self.parts = folder, {}, {}

    def has(self, name):
        return (self.folder / f"{name}.wav").exists()

    def long(self, name):
        if name not in self.whole:
            sound = mono(self.folder / f"{name}.wav")
            sound = sosfilt(butter(3, FLOOR.get(name, 30), "high", fs=RATE, output="sos"), sound).astype("float32")
            self.whole[name] = sound / np.sqrt((sound[np.abs(sound) > np.abs(sound).max() * 0.05] ** 2).mean()) * 0.12
        return self.whole[name]

    def single(self, name):
        if name not in self.parts:
            sound = self.long(name)
            step = RATE // 100
            level = np.sqrt((sound[: len(sound) // step * step].reshape(-1, step) ** 2).mean(axis=1))
            loud = level > level.max() * 0.12
            starts = [i for i in range(len(loud)) if loud[i] and not loud[max(0, i - 8):i].any()]
            parts = []
            for i, begin in enumerate(starts):
                end = min(starts[i + 1] if i + 1 < len(starts) else len(level), begin + (600 if name in ("collapse", "horn") else 220))
                quiet = np.nonzero(level[begin:end] < level.max() * 0.012)[0]
                end = begin + int(quiet[0]) if len(quiet) and quiet[0] > 8 else end
                part = sound[max(0, begin * step - 400):end * step].copy()
                fall = min(len(part), RATE // 12)
                part[-fall:] *= np.linspace(1, 0, fall)
                if level[begin:end].max() > level.max() * 0.4:
                    parts.append(part)
            self.parts[name] = parts
        return self.parts[name]


kit = Kit(args.effects)
stage = Stage(trailer.length + 1, 4)
pair = lambda sound: np.repeat(sound[:, None], 2, axis=1).astype("float32")


def put(name, at, level, pan=0.0, hall=0.25, pitch=1.0, spread=0.07):
    """One blow, a little higher or lower each time."""
    if not kit.has(name):
        return
    parts = kit.single(name)
    sound = parts[rng.integers(len(parts))]
    ratio = pitch * rng.uniform(1 - spread, 1 + spread)
    sound = np.interp(np.arange(0, len(sound) - 1, ratio), np.arange(len(sound)), sound)
    stage.add(pair(sound), at, level, pan, hall)


def bed(name, start, end, level, fade=0.5, begin=0.0, width=True):
    """A long noise that lies under the picture; another stretch of it on the other side makes it wide."""
    if not kit.has(name):
        return
    lie(kit.long(name), start, end, level, fade, begin, width)


def lie(sound, start, end, level, fade=0.5, begin=0.0, width=True):
    length = int((end - start) * RATE)
    sides = [np.take(sound, np.arange(length) + int((begin + k * 7.3) * RATE), mode="wrap") for k in ((0, 1) if width else (0, 0))]
    shape = np.minimum(1, np.minimum(np.arange(length), length - np.arange(length)) / max(1, fade * RATE))
    stage.add((np.stack(sides, axis=1) * shape[:, None]).astype("float32"), start, level, 0, 0.1)


def noise(seconds, low, high, seed=1):
    made = np.random.default_rng(seed).normal(0, 1, int(seconds * RATE))
    made = sosfilt(butter(2, [low, high], "band", fs=RATE, output="sos"), made)
    return (made / made.std() * 0.12).astype("float32")


def fire(start, end, level, fade=0.5, begin=0.0):
    """The recording is the roar of a large fire. Beside a small one it is the wood that is heard, and how it snaps."""
    bed("fire", start, end, level * 0.55, fade, begin)
    own = np.random.default_rng(int(start * 10) + 3)
    wood = np.zeros(int((end - start) * RATE))
    for at in own.uniform(0, max(0.1, end - start - 0.1), int(18 * (end - start))):
        # Mostly ticks, now and then a knot that bursts.
        loud = min(0.9, own.lognormal(-2.3, 0.85))
        length = int((0.006 + 0.05 * loud) * RATE)
        wood[int(at * RATE):][:length] += loud * own.normal(0, 1, length) * np.exp(-np.linspace(0, 6, length))
    wood = sosfilt(butter(2, [700, 9000], "band", fs=RATE, output="sos"), wood)
    lie(wood.astype("float32"), start, end, level, fade, 0, False)


def sweep(at, seconds=0.7, level=0.5, pan=(-0.6, 0.6), low=300, high=2600):
    """Air that rushes past and is gone when the picture changes at `at`."""
    length = int(seconds * RATE)
    t = np.linspace(0, 1, length)
    steps = [noise(seconds, low * 2 ** (k * 0.8), low * 2 ** (k * 0.8 + 1.4), 20 + k) for k in range(4)]
    rise = np.clip(t * 4 - np.arange(4)[:, None] * 0.7, 0, 1)
    sound = sum(step[:length] * r for step, r in zip(steps, rise)) * t ** 3 * np.minimum(1, (1 - t) * 18)
    side = np.linspace(*pan, length)
    stage.add(np.stack([sound * np.sqrt((1 - side) / 2), sound * np.sqrt((1 + side) / 2)], axis=1).astype("float32") * 1.6, at - seconds * 0.97, level, 0, 0.3)


def crickets(start, end, level):
    """A night in summer: three insects, each with its own beat."""
    length = int((end - start) * RATE)
    t = np.arange(length) / RATE
    both = np.zeros((length, 2))
    for pitch, beat, pan, share in ((4150, 2.3, 0.2, 1), (4620, 1.7, 0.8, 0.7), (3880, 2.9, 0.5, 0.5)):
        chirp = np.maximum(0, np.sin(2 * np.pi * beat * t + pitch)) ** 3 * (0.5 + 0.5 * np.sin(2 * np.pi * 31 * t)) * np.sin(2 * np.pi * pitch * t)
        both += chirp[:, None] * np.array([1 - pan, pan]) * share
    shape = np.minimum(1, np.minimum(np.arange(length), length - np.arange(length)) / RATE)
    stage.add((both * shape[:, None] * 0.02).astype("float32"), start, level, 0, 0.5)


def feet(start, end, step, level, heavy=True):
    """A block of soldiers that walks in step, everybody a little early or late."""
    for i, at in enumerate(np.arange(start, end, step)):
        for _ in range(7):
            put("shieldHit", at + rng.normal(0, 0.02), 0.10 * level, rng.uniform(-0.7, 0.7), 0.3, 0.5)
        for _ in range(3):
            put("swordClash", at + 0.05 + rng.normal(0, 0.03), 0.015 * level, rng.uniform(-0.7, 0.7), 0.3, 1.5)
        if heavy:
            stage.add(pair(noise(0.25, 50, 180, i) * np.exp(-np.arange(int(0.25 * RATE)) / RATE * 18)), at, 1.6 * level, 0, 0.3)


def world():
    """What the picture itself does, as loud as it is near."""
    ends = [shot.at for shot in trailer.shots[1:]] + [trailer.length]
    for shot, end in zip(trailer.shots, ends):
        path = args.heard / shot.name / "sounds.json"
        if not path.exists():
            continue
        near = 30 if "fall" in shot.name or "volley" in shot.name or "rain" in shot.name else 16
        last = {}
        for at, what, far, pan in json.loads(path.read_text()):
            at += shot.at - shot.start
            if what not in TELLS or not shot.at - 0.05 <= at < end - 0.05:
                continue
            # A crowd is a few blows that stand out, not all of them.
            if at - last.get(what, -1) < {"collapse": 0.35, "fall": 0.45, "blow": 0.055, "impact": 0.05}.get(what, 0.035):
                continue
            last[what] = at
            names, level = TELLS[what]
            put(names[rng.integers(len(names))], at + rng.uniform(0, 0.03), level * 1.5 / (1 + (far / near) ** 2), pan * 0.9, 0.3)


def stone():
    wind = "wind"
    bed(wind, 0, 9.5, 0.5, 1.2)
    for i in range(10):
        # Steps in the sand.
        stage.add(pair(noise(0.16, 500, 2600, 40 + i) * np.hanning(int(0.16 * RATE))), 0.45 + i * 0.52, 0.28, -0.35 + 0.07 * i, 0.15)
    for at, pan in ((5.35, 0.1), (5.9, -0.3), (6.5, 0.35), (7.0, 0.0), (7.6, -0.2), (8.1, 0.3), (8.6, 0.1)):
        put("hammer", at, 0.3, pan, 0.35)
    for at in np.arange(9.2, 17.6, 0.47):
        put("hammer", at + rng.normal(0, 0.05), 0.12, rng.uniform(-0.8, 0.8), 0.5, 0.9)
    bed(wind, 9, 18, 0.22, 1)
    sweep(18, 1.0, 0.5)
    bed("birds", 9, 31.5, 0.4, 1.5)
    bed("market", 19.5, 26.6, 0.5, 0.8)
    for at in np.arange(23.3, 26.2, 0.58):
        put("shieldHit", at, 0.05, -0.2, 0.3, 0.6)
    feet(26.25, 29.2, 0.75 / 2, 0.8)
    for at in (29.9, 30.0, 30.06, 30.12):
        put("arrow", at, 0.3, rng.uniform(-0.5, 0.5), 0.3)
    bed(wind, 31.5, 36.2, 0.75, 0.6, 9)
    feet(36, 42, 0.75, 1.5)
    bed("march", 36, 42, 0.5, 0.5)
    put("horn", 36.3, 0.5, 0.3, 0.8, 0.8, 0)
    bed("battle", 42, 60, 0.5, 0.25)
    put("boulder", 45.2, 0.7, -0.2, 0.5)
    put("boulder", 42.15, 0.9, 0.2, 0.5)
    bed("hooves", 53.4, 58.2, 1.3, 0.4)
    put("neigh", 54.5, 0.6, -0.3, 0.4)
    put("neigh", 56.5, 0.7, 0.3, 0.4)
    for at in (48, 51, 54):
        sweep(at, 0.45, 0.5)
    bed(wind, 60, 75, 0.55, 1.5, 4)
    bed("birds", 65.5, 75, 0.3, 2)
    fire(60, 66.3, 0.3, 1.2)
    bed("cheer", 66.1, 71.5, 0.16, 2)


def thrones():
    bed("wind", 0, 4.1, 0.5, 0.4)
    for at in (0.5, 1, 1.5, 1.75, 2, 2.25, 2.375, 2.5, 2.625, 2.75):
        put("ignite", at, 0.35, rng.uniform(-0.7, 0.7), 0.4)
    sweep(4, 0.9, 0.7)
    for at in (4.3, 4.6, 4.9, 5.2, 5.5, 5.8):
        put("hammer", at, 0.3, rng.uniform(-0.5, 0.5), 0.2)
    for at in (6, 7.5, 15):
        sweep(at, 0.35, 0.4)
    feet(9.5, 13, 0.5, 0.8)
    for at in (10.5, 12):
        sweep(at, 0.3, 0.4)
    bed("battle", 13, 15, 0.35, 0.1)
    bed("hooves", 13, 15, 0.8, 0.1)
    sweep(17, 0.8, 0.7)
    bed("wind", 17, 20.5, 0.7, 0.1, 5)
    put("horn", 17.3, 0.6, 0.2, 0.9, 0.75, 0)
    sweep(20.5, 1.2, 0.8)
    for i, at in enumerate(FALLS):
        put("collapse", at + 0.2, 1.1, 0.25 * (-1) ** i, 0.35, 0.9)
        put("boulder", at + 0.05, 0.6, -0.2, 0.4)
        if i:
            sweep(at, 0.3, 0.45)
    sweep(30, 0.6, 0.7)
    bed("march", 30, 32, 0.9, 0.1)
    bed("battle", 30, 36.1, 0.6, 0.15)
    bed("hooves", 32, 34.2, 0.9, 0.1)
    put("cry", 32.1, 0.5, -0.3)
    put("cry", 33.1, 0.5, 0.3)
    sweep(42, 1.4, 0.9)
    bed("wind", 42, 46.5, 0.5, 0.8, 12)
    fire(42, 46.5, 0.35, 0.8)


def night():
    crickets(0, 36.6, 1.0)
    crickets(53.6, 57.3, 0.5)
    bed("wind", 0, 39.6, 0.22, 2)
    fire(0, 10.1, 0.5, 1)
    fire(10, 17.2, 0.25, 0.4, 11)
    fire(17.2, 22, 0.3, 0.3, 4)
    fire(29.1, 32.1, 0.9, 0.1, 15)
    put("ignite", 29.05, 0.9, -0.2, 0.3)
    bed("march", 32, 39.3, 0.28, 2)
    for at in np.arange(32.4, 39.4, 0.8):
        put("shieldHit", at, 0.12 + 0.02 * (at - 32), 0.3, 0.8, 0.5)
    put("horn", 34.6, 0.28, 0.5, 1.0, 0.8, 0)
    for _ in range(46):
        # Every bow of the line at the word.
        put("arrow", 39.6 + abs(rng.normal(0, 0.09)), 0.28, rng.uniform(-0.9, 0.9), 0.3)
    lie(noise(6, 700, 4200, 3), 39.7, 42.4, 0.35, 0.8)
    for _ in range(60):
        put("arrowHit", rng.uniform(42.5, 44.9), 0.25, rng.uniform(-0.9, 0.9), 0.3)
    bed("battle", 42.2, 51.4, 0.55, 0.15)
    fire(42.2, 51.4, 0.5, 0.15)
    bed("wind", 53, 62, 0.4, 1.2, 8)
    fire(53.4, 57.4, 0.22, 0.6)


{"stone": stone, "thrones": thrones, "night": night}[args.trailer]()
world()
noises = stage.mix(1.8)
count = len(noises)

speech = Stage(trailer.length + 1, 6)
for line in trailer.lines:
    voice = mono(args.voice / f"{line.name}.wav")
    loud = uniform_filter1d(np.abs(voice), RATE // 50)
    spoken = np.nonzero(loud > loud.max() * 0.06)[0]
    voice = voice[max(0, spoken[0] - RATE // 25):spoken[-1] + RATE // 6]
    voice = sosfilt(butter(2, 70, "high", fs=RATE, output="sos"), voice)
    # A little more of what makes words clear beside an orchestra.
    voice = voice + 0.5 * sosfilt(butter(2, [2200, 6500], "band", fs=RATE, output="sos"), voice)
    voice = voice / np.sqrt((voice[np.abs(voice) > np.abs(voice).max() * 0.07] ** 2).mean()) * 0.2
    voice = np.tanh(voice * 1.25) / 1.25
    speech.add(pair(voice), line.at, 1, 0, 0.12 if args.trailer == "night" else 0.18)
voice = speech.mix(1.6)[:count]

music = soundfile.read(args.score, dtype="float32")[0]
music = np.pad(music, ((0, max(0, count - len(music))), (0, 0)))[:count]
talking = np.clip(uniform_filter1d(maximum_filter1d(np.abs(speech.dry[:count]).max(axis=1), RATE // 6), RATE // 5) / 0.05, 0, 1)
level = lambda sound: uniform_filter1d((sound ** 2).mean(axis=1), 3 * RATE) ** 0.5
# The score may be far softer in one part than in another, but not so soft that a phone loses it.
body = level(music)
lift = np.minimum(5.0, (np.maximum(body, 1e-4) / 0.16) ** -0.45)
music = music * lift[:, None] * (1 - 0.42 * talking)[:, None]
noises = noises * (1 - 0.45 * talking)[:, None]
voice_level = np.clip((level(music + noises) / 0.16) ** 0.35, 0.55, 1.25)
# Air above the strings, which the recordings of the instruments are short of.
music = music + 0.45 * sosfilt(butter(2, 5500, "high", fs=RATE, output="sos"), music, axis=0).astype("float32")
mix = music * 0.9 + noises + voice * voice_level[:, None] * 1.15
t = np.arange(count) / RATE
mix = mix * np.clip((trailer.length - t) / (1.0 if args.trailer != "thrones" else 0.6), 0, 1)[:, None]
# Measured as loudness this comes out at -14 LUFS, what the large video sites play.
out = master(mix, {"stone": -17.0, "thrones": -16.5, "night": -16.0}[args.trailer])[: int(trailer.length * RATE)]
# Between two samples a wave can rise higher than both; a compressed file would crackle there.
out *= min(1.0, 0.88 / max(np.abs(resample_poly(out[start:start + 10 * RATE], 4, 1)).max() for start in range(0, len(out), 10 * RATE)))
args.out.parent.mkdir(parents=True, exist_ok=True)
soundfile.write(args.out, out, RATE, subtype="PCM_24")
db = lambda sound, a, b: round(20 * np.log10(np.sqrt((sound[int(a * RATE):int(b * RATE)] ** 2).mean()) + 1e-9))
print("seconds   out music noise voice")
for a in range(0, int(trailer.length) - 2, 3):
    print(f"{a:3}-{a + 3:3}", *(f"{db(sound, a, a + 3):5}" for sound in (out, music * 0.9, noises, voice)))
