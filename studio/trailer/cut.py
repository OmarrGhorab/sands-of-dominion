"""Joins the shots of a trailer, with its words, into a film without sound.
Usage: python cut.py <stone|thrones|night> <out.mp4> --shots <folder> --voice <folder> [--language en] [--from 0] [--to seconds] [--draft]

Takes <folder>/<shot>.mp4, 24 frames a second, and medals as <folder>/medal-<name>.webp. What is missing stays grey and is
named, so that a trailer can be watched before all of it is filmed. Also writes the subtitles as .srt next to the film."""
import argparse
import json
import subprocess
import tempfile
from pathlib import Path

import numpy as np
import soundfile
from PIL import Image

from cuts import TRAILERS, Words

RATE, WIDTH, HEIGHT = 24, 1920, 1080
options = argparse.ArgumentParser()
options.add_argument("trailer", choices=TRAILERS)
options.add_argument("out", type=Path)
options.add_argument("--shots", type=Path, required=True)
options.add_argument("--voice", type=Path, required=True)
options.add_argument("--language", choices=("en", "ar"), default="en")
options.add_argument("--from", dest="first", type=float, default=0)
options.add_argument("--to", type=float)
options.add_argument("--draft", action="store_true", help="960x540 and a fast encoder")
args = options.parse_args()
trailer = TRAILERS[args.trailer]
rng = np.random.default_rng(3)


class Film:
    """The frames of one shot, one after the other."""

    def __init__(self, shot, length):
        self.still = None
        size = (WIDTH, trailer.height)
        self.near, self.count = shot.near, 0
        path = args.shots / f"{shot.name}.mp4"
        picture = args.shots / f"{shot.name}.webp"
        if shot.name == "black":
            self.still = np.zeros((trailer.height, WIDTH, 3), "uint8")
        elif picture.exists():
            self.still = medal(Image.open(picture).convert("RGBA"), size)
        elif not path.exists():
            print("missing:", shot.name)
            self.still = np.full((trailer.height, WIDTH, 3), 60, "uint8")
        else:
            # A shot that is shown enlarged was filmed twice as large.
            self.size = (size[0] * 2, size[1] * 2) if shot.near else size
            self.pipe = subprocess.Popen(["ffmpeg", "-v", "error", "-ss", str(shot.start), "-i", path, "-frames:v", str(length), "-vf", f"scale={self.size[0]}:{self.size[1]}:flags=lanczos:in_color_matrix=bt709:in_range=tv", "-pix_fmt", "rgb24", "-f", "rawvideo", "-"], stdout=subprocess.PIPE)
            self.last = None
        self.name = shot.name

    def close(self):
        if self.still is None:
            self.pipe.stdout.close()
            self.pipe.terminate()
            self.pipe.wait()

    def frame(self):
        if self.still is not None:
            return self.still
        wide, high = self.size
        raw = self.pipe.stdout.read(wide * high * 3)
        if len(raw) == wide * high * 3:
            self.last = np.frombuffer(raw, "uint8").reshape(high, wide, 3)
            if self.near:
                grow, more, x, y = self.near
                grow += more * self.count / RATE
                self.count += 1
                box = (x - 0.5 / grow) * wide, (y - 0.5 / grow) * high, (x + 0.5 / grow) * wide, (y + 0.5 / grow) * high
                self.last = np.asarray(Image.fromarray(self.last).resize((WIDTH, trailer.height), Image.LANCZOS, box))
        elif self.last is None:
            raise SystemExit(f"{self.name} has no frames there")
        else:
            print("too short:", self.name)
        return self.last


def medal(picture, size):
    """A rank in front of a faint glow."""
    y, x = np.mgrid[0:size[1], 0:size[0]]
    far = np.hypot(x - size[0] / 2, y - size[1] * 0.44) / size[1]
    glow = np.exp(-(far / 0.36) ** 2)[..., None] * np.array([92, 58, 16]) + 5
    ground = Image.fromarray(glow.clip(0, 255).astype("uint8"))
    side = round(size[1] * 0.56)
    picture = picture.resize((side, side), Image.LANCZOS)
    ground.paste(picture, ((size[0] - side) // 2, round(size[1] * 0.44) - side // 2), picture)
    return np.asarray(ground)


def spoken():
    """The subtitles: every line with text, as long as its recording."""
    for line in trailer.lines:
        if line.english:
            sound = soundfile.info(args.voice / f"{line.name}.wav")
            yield Words(line.at - 0.1, line.at + sound.duration + 0.35, "subtitle", line.english, line.arabic, 0.18)


def cards(words, folder):
    """Every text as a picture, cut to what is not empty: premultiplied color, share that stays of the film, and where."""
    place = {"stone": "wide sky", "thrones": "high", "night": "wide"}[args.trailer]
    asked = [dict(name=f"card{i}", style=w.style, text=w.english if args.language == "en" else w.arabic, language=args.language, place=place) for i, w in enumerate(words)]
    (folder / "list.json").write_text(json.dumps(asked))
    subprocess.run(["node", Path(__file__).with_name("cards.mjs"), folder / "list.json", folder], check=True)
    for card in asked:
        picture = Image.open(folder / f"{card['name']}.png")
        box = picture.getbbox()
        rgba = np.asarray(picture.crop(box), "float32") / 255
        yield rgba[..., :3] * rgba[..., 3:] * 255, rgba[..., 3:], box


def light(t):
    """How bright the picture is: each fade runs from where the one before it ended."""
    share = 0.0 if trailer.fades and trailer.fades[0][0] == 0 else 1.0
    for start, end, to in trailer.fades:
        if t >= end:
            share = to
        elif t >= start:
            s = (t - start) / (end - start)
            share += (to - share) * s * s * (3 - 2 * s)
            break
    return share


def grade():
    """A curve for each channel: deeper blacks, warm lights and cool shadows, a little less so at night."""
    x = np.linspace(0, 1, 256)
    bend = x + (0.10 if trailer.look == "day" else 0.05) * np.sin(2 * np.pi * (x - 0.5)) / np.pi
    warm = 0.022 if trailer.look == "day" else 0.012
    return np.stack([bend + warm * np.sin(np.pi * x) * (2 * x - 0.7), bend, bend - warm * np.sin(np.pi * x) * (2 * x - 0.8)], axis=1).clip(0, 1) * 255


first, last = round(args.first * RATE), round((args.to or trailer.length) * RATE)
words = trailer.words + list(spoken())
stamp = lambda t: f"{int(t // 3600):02}:{int(t // 60) % 60:02}:{int(t) % 60:02},{int(t % 1 * 1000):03}"
texts = sorted((w for w in words if w.style == "subtitle"), key=lambda w: w.at)
args.out.with_suffix(f".{args.language}.srt").write_text("\n".join(f"{i}\n{stamp(w.at)} --> {stamp(w.until)}\n{w.english if args.language == 'en' else w.arabic}\n" for i, w in enumerate(texts, 1)))
curve = grade()
y, x = np.mgrid[-1:1:trailer.height * 1j, -1:1:WIDTH * 1j]
vignette = (1 - 0.20 * np.clip((x * x * 0.8 + y * y * 0.7), 0, 2) ** 1.5)[..., None].astype("float32")
grain = [rng.normal(0, 1.7, (trailer.height, WIDTH, 1)).astype("float32") for _ in range(7)]
size = "960x540" if args.draft else "1920x1080"
encoder = subprocess.Popen(["ffmpeg", "-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{WIDTH}x{HEIGHT}", "-r", str(RATE), "-i", "-", "-vf", f"scale={size.replace('x', ':')}:out_color_matrix=bt709:out_range=tv,format=yuv420p", "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709", "-c:v", "libx264", "-preset", "veryfast" if args.draft else "slow", "-crf", "24" if args.draft else "16", args.out], stdin=subprocess.PIPE)
top = (HEIGHT - trailer.height) // 2
with tempfile.TemporaryDirectory() as folder:
    drawn = list(zip(words, cards(words, Path(folder))))
ends = [shot.at for shot in trailer.shots[1:]] + [trailer.length]
film = None
for index in range(first, last):
    t = index / RATE
    number = max(i for i, shot in enumerate(trailer.shots) if round(shot.at * RATE) <= index)
    if film is None or film[0] != number:
        if film:
            film[1].close()
        shot = trailer.shots[number]
        skip = index - round(shot.at * RATE)
        shot.start += skip / RATE
        film = number, Film(shot, round(ends[number] * RATE) - index)
    picture = film[1].frame()
    since = [(t - at, much) for at, much in trailer.hits if 0 <= t - at < 0.5]
    if since:
        # A blow throws the picture forward and lets it settle.
        age, much = since[-1]
        kick = much * np.exp(-age / 0.09)
        grow = 1 + 0.035 * kick
        wide, high = WIDTH / grow, trailer.height / grow
        left = (WIDTH - wide) / 2 + 9 * kick * np.sin(age * 90)
        up = (trailer.height - high) / 2 + 7 * kick * np.cos(age * 70)
        left, up = min(max(0, left), WIDTH - wide), min(max(0, up), trailer.height - high)
        picture = np.asarray(Image.fromarray(picture).resize((WIDTH, trailer.height), Image.BILINEAR, (left, up, left + wide, up + high)))
    strength = light(t) * (1 + sum(0.45 * much * np.exp(-age / 0.05) for age, much in since))
    graded = np.stack([curve[picture[..., c], c] for c in range(3)], axis=2).astype("float32") * vignette * strength
    if film[1].name in ("ten-land", "ten-last"):
        # The sea of the game keeps its color at night and would outshine the fires.
        red, green, blue = (graded[..., c] for c in range(3))
        water = np.clip((np.minimum(green, blue) - 1.25 * red - 12) / 50, 0, 1) * np.clip(1.6 - 1.2 * np.abs(blue - green) / np.maximum(blue, 1), 0, 1)
        graded *= 1 - 0.72 * water[..., None]
    graded += grain[index % 7]
    canvas = np.zeros((HEIGHT, WIDTH, 3), "float32")
    canvas[top:top + trailer.height] = graded
    for word, (color, cover, box) in drawn:
        if not word.at <= t < word.until:
            continue
        share = min(1, (t - word.at + 1 / RATE) / word.fade, (word.until - t) / word.fade) if word.fade else 1
        if word.style in ("count", "shout") and t - word.at < 0.25:
            # Numbers land like a stamp.
            grow = 1 + 0.5 * np.exp(-(t - word.at) / 0.04)
            wide, high = round(color.shape[1] * grow), round(color.shape[0] * grow)
            big = lambda a: np.stack([np.asarray(Image.fromarray(a[..., c]).resize((wide, high), Image.BILINEAR)) for c in range(a.shape[2])], axis=2)
            color, cover = big(color), big(cover)
            middle = (box[0] + box[2]) // 2, (box[1] + box[3]) // 2
            box = (middle[0] - wide // 2, middle[1] - high // 2)
        x0, y0 = box[0], box[1]
        cut_x, cut_y = max(0, -x0), max(0, -y0)
        color, cover = color[cut_y:, cut_x:], cover[cut_y:, cut_x:]
        area = canvas[max(0, y0):max(0, y0) + color.shape[0], max(0, x0):max(0, x0) + color.shape[1]]
        color, cover = color[:area.shape[0], :area.shape[1]], cover[:area.shape[0], :area.shape[1]]
        # Words go out with the picture at the very end.
        share *= light(t) if t > trailer.length - 1.5 else 1
        area *= 1 - cover * share
        area += color * share
    encoder.stdin.write(canvas.clip(0, 255).astype("uint8").tobytes())
film[1].close()
encoder.stdin.close()
if encoder.wait():
    raise SystemExit("the encoder failed")
print(args.out, f"{(last - first) / RATE:.1f} s")
