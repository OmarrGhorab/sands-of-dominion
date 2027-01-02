"""The music of the three trailers, note by note, in the mode of D hijaz: d, e flat, f sharp, g, a, b flat, c.
Usage: python score.py <stone|thrones|night> <out.wav> --vsco <folder> --vcsl <folder>

Every change of picture falls on a beat of these scores. The times of the cuts stand in cut.py."""
import argparse
from pathlib import Path

import numpy as np
import soundfile

from band import RATE, Stage, Voice, master, midi

options = argparse.ArgumentParser()
options.add_argument("score", choices=("stone", "thrones", "night"))
options.add_argument("out", type=Path)
options.add_argument("--vsco", type=Path, required=True)
options.add_argument("--vcsl", type=Path, required=True)
args = options.parse_args()

NOTED = r"_(?P<note>[a-g]#?\d)_v(?P<layer>\d)"
DRUMS = args.vcsl / "Membranophones/Struck Membranophones"
METAL = args.vcsl / "Idiophones/Struck Idiophones"
strings = {name: Voice(args.vsco / folder, NOTED) for name, folder in {
    "bass": "ContrabassSusVB", "cello": "CelloEnsSusVib", "viola": "ViolaEnsSusVib", "violin": "ViolinEnsSusVib",
    "shiver": "ViolinEnsTrem", "low shiver": "CelloEnsTrem",
    "short bass": "ContrabassSpic", "short cello": "CelloEnsSpic", "short viola": "ViolaEnsSpic", "short violin": "ViolinEnsSpic"}.items()}
brass = {name: Voice(args.vsco / folder, NOTED) for name, folder in {
    "horn": "FHornSus", "trombone": "TromboneSus", "tuba": "TubaSus", "trumpet": "TrumpetSus", "short trombone": "TromboneStac", "short horn": "FHornStac"}.items()}
flute = Voice(args.vcsl / "Aerophones/Edge-blown Aerophones/Baroque Tenor Recorder/SusVib", r"_(?P<note>[a-g]#?\d)_rr")
lute = Voice(args.vcsl / "Chordophones/Composite Chordophones/Strumstick/Finger", r"Main_(?P<note>[a-g]#?\d)_vl(?P<layer>\d)")
low_hand, high_hand, soft_hand = (Voice(DRUMS / "Darbuka", rf"Darbuka_{i}_hit_vl(?P<layer>\d)") for i in (1, 3, 4))
frame = Voice(DRUMS / "Frame Drum", r"HDrumL_Hit_v(?P<layer>\d)")
great = Voice(DRUMS / "Bass Drum 1", r"hit_v(?P<layer>\d)")
deep = Voice(DRUMS / "Tom 2/Mallet", r"HitM_v(?P<layer>\d)")
rolling = Voice(DRUMS / "Bass Drum 2", r"bassdrum_cresc_med")
wash = Voice(METAL / "Suspended Cymbal 1", r"cresc_2s")
crash = Voice(METAL / "Clash Cymbals 1", r"crash1_ff")
gong = Voice(METAL / "Gong 1", r"gong_f\.")

# The theme of the game in two halves, pitch and beats. Peace has the first, war answers with the second.
PEACE = [("d4", 1), ("f#4", 0.5), ("g4", 0.5), ("a4", 2), ("bb4", 1.5), ("a4", 0.5), ("g4", 1.5), ("a4", 0.5), ("g4", 1.5), ("f#4", 0.5), ("eb4", 1), ("g4", 1), ("f#4", 0.5), ("eb4", 0.5), ("d4", 3)]
WAR = [("d5", 1.5), ("c5", 0.5), ("bb4", 1), ("d5", 1), ("eb5", 1.5), ("d5", 0.5), ("bb4", 2), ("c5", 1), ("d5", 0.5), ("eb5", 0.5), ("c5", 1), ("bb4", 0.5), ("a4", 0.5), ("a4", 1), ("f#4", 1), ("d5", 2)]
CHORDS = {"D": ("d3", "a3", "d4", "f#4"), "Gm": ("g2", "bb3", "d4", "g4"), "Cm": ("c3", "g3", "c4", "eb4"), "Eb": ("eb3", "bb3", "eb4", "g4")}


class Score(Stage):
    """A stage that counts in beats and knows its players."""

    def __init__(self, seconds, beat):
        super().__init__(seconds, 21)
        self.beat = beat

    def line(self, voice, start, notes, level, up=0, force=0.7, pan=0, hall=0.5, attack=0.06, release=0.3, tie=1.02):
        """A melody from the second `start` on; a pitch of None rests."""
        for pitch, beats in notes:
            long = beats * self.beat
            if pitch:
                self.play(voice, start, midi(pitch) + up, long * tie, force, level, pan, hall, attack, release)
            start += long

    def pad(self, start, seconds, name, level, swell=(1, 1), force=0.5, attack=0.5, release=0.8):
        """Strings that hold a chord."""
        notes = [midi(p) for p in CHORDS[name]]
        for voice, pitch, share, pan in (("bass", notes[0] - 12, 0.9, 0.3), ("cello", notes[0], 0.8, 0.25), ("cello", notes[1], 0.55, 0.2), ("viola", notes[2], 0.6, 0.0), ("violin", notes[3], 0.42, -0.3), ("violin", notes[2] + 12, 0.3, -0.4)):
            self.play(strings[voice], start, pitch, seconds, force, level * share, pan, 0.5, attack, release, swell)

    def choir(self, start, seconds, name, level, force=0.9, attack=0.03, release=0.3, swell=None):
        """Brass that holds a chord."""
        notes = [midi(p) for p in CHORDS[name]]
        for voice, pitch, share, pan in (("tuba", notes[0] - 12 if notes[0] > 45 else notes[0], 0.8, 0.2), ("trombone", notes[0], 0.7, 0.3), ("trombone", notes[1], 0.6, 0.25), ("horn", notes[2], 0.65, -0.3), ("horn", notes[3], 0.65, -0.35)):
            self.play(brass[voice], start, pitch, seconds, force, level * share, pan, 0.5, attack, release, swell)

    def sink(self, start, level, high=78, low=33, seconds=1.8):
        """The floor falls away: a low tone that slides down, felt more than heard."""
        t = np.arange(int(seconds * RATE)) / RATE
        pitch = low + (high - low) * np.exp(-t * 9)
        tone = np.sin(2 * np.pi * np.cumsum(pitch) / RATE) * np.exp(-t * 2.6) * np.minimum(1, t * 400)
        self.add(np.repeat(np.tanh(tone * 1.6)[:, None], 2, axis=1).astype("float32"), start, level * 0.5, 0, 0.05)

    def blow(self, start, level=1.0, metal=True):
        """Everybody hits at once."""
        self.play(great, start, 57, force=0.99, level=1.25 * level, hall=0.7, loose=0)
        self.play(deep, start, 52, force=0.95, level=0.8 * level, hall=0.5, loose=0.004)
        self.play(frame, start, 54, force=0.95, level=0.5 * level, hall=0.5, loose=0.004)
        self.sink(start, level)
        if metal:
            self.play(crash, start, 60, level=0.45 * level, hall=0.5)

    def roar(self, start, root, seconds, level=1.0):
        """Low brass at its loudest, on one note and its fifth."""
        for voice, up, share, pan in (("tuba", 0, 1, 0.1), ("trombone", 12, 0.9, 0.35), ("trombone", 7, 0.6, -0.1), ("horn", 12, 0.8, -0.35), ("horn", 24, 0.35, -0.3)):
            self.play(brass[voice], start, midi(root) + up, seconds, 0.99, level * share * 0.8, pan, 0.5, 0.01, 0.25, (1, 0.55))
        self.play(strings["bass"], start, midi(root), seconds, 0.95, level * 0.7, 0.3, 0.4, 0.01, 0.3)

    def rhythm(self, start, pattern, step, level=1.0, heavy=0.0):
        """`D` is the middle of the drum, `T` the rim, `k` a light finger, `B` the great drum."""
        for i, sign in enumerate(pattern):
            at = start + i * step
            if sign == "D":
                self.play(frame, at, 57, force=0.85, level=0.8 * level, hall=0.35)
                self.play(low_hand, at, 60, force=0.9, level=0.55 * level, pan=0.2)
                if heavy:
                    self.play(deep, at, 55, force=0.85, level=0.7 * heavy, pan=-0.15, hall=0.4)
            elif sign == "T":
                self.play(high_hand, at, 60, force=0.9, level=0.5 * level, pan=0.28)
                if heavy:
                    self.play(frame, at, 63, force=0.9, level=0.45 * heavy, pan=-0.2, hall=0.3)
            elif sign == "k":
                self.play(soft_hand, at, 60, force=0.4, level=0.3 * level, pan=0.36)
            elif sign == "B":
                self.play(great, at, 58, force=0.9, level=0.9 * max(level, heavy), hall=0.5)
                self.play(deep, at, 53, force=0.9, level=0.6 * max(level, heavy), hall=0.4)

    def run(self, start, pitches, step, level, force=0.8, players=("short cello", "short viola", "short violin")):
        """Short bows, one note after the other."""
        place = {"short bass": (-24, 0.35, 0.6), "short cello": (-12, 0.3, 0.75), "short viola": (0, 0.05, 0.5), "short violin": (12, -0.35, 0.42)}
        for i, pitch in enumerate(pitches):
            for player in players if pitch else ():
                up, pan, share = place[player]
                self.play(strings[player], start + i * step, midi(pitch) + up, force=min(0.99, force + (0.12 if i % 4 == 0 else 0)), level=level * share * (1.2 if i % 4 == 0 else 1), pan=pan, hall=0.3)


def stone():
    """One Stone: 80 beats a minute, 25 bars. It is built like the castle, one instrument on the other."""
    s = Score(78, 0.75)
    bar = 3.0
    # A man, a stone, the land.
    for voice, pitch, level in (("bass", "d2", 0.4), ("cello", "d3", 0.28), ("cello", "a3", 0.18)):
        s.play(strings[voice], 0, midi(pitch), 9.2, 0.2, level, attack=2, release=1.2, hall=0.6)
    s.play(great, 0.0, 58, force=0.3, level=0.7, hall=0.9)
    s.line(flute, 4.0, [("a4", 1), ("bb4", 0.34), ("a4", 0.33), ("g4", 0.33), ("f#4", 1.5), ("eb4", 0.5), ("d4", 2.4)], 0.5, hall=0.7, attack=0.05, release=0.2, force=0.6)
    for at, pitch in ((0.1, "d3"), (2.25, "a3"), (3.0, "d4"), (5.25, "d3"), (6.0, "f#3"), (6.75, "a3"), (7.5, "d4"), (8.25, "eb4"), (8.625, "d4")):
        s.play(lute, at, midi(pitch), force=0.5, level=0.3, pan=-0.35, hall=0.45)
    for at in (5.25, 6.75, 8.25):
        s.play(frame, at, 55, force=0.6, level=0.5, hall=0.6)
    s.play(wash, 7.1, 60, level=0.25, hall=0.5)
    # Walls and houses grow: a pattern of the lute, then bows, then horns below.
    climb = {"D": ("d3", "a3", "d4", "a3", "f#4", "d4", "a3", "d4"), "Eb": ("eb3", "bb3", "eb4", "bb3", "g4", "eb4", "bb3", "eb4"), "Cm": ("c3", "g3", "c4", "g3", "eb4", "c4", "g3", "c4")}
    for i, name in enumerate(("D", "Eb", "D")):
        t = 9 + i * bar
        for k, pitch in enumerate(climb[name]):
            s.play(lute, t + k * 0.375, midi(pitch), force=0.6, level=0.34, pan=-0.35, hall=0.35)
            s.play(soft_hand, t + k * 0.375, 60, force=0.3, level=0.16 + 0.05 * i, pan=0.35)
        s.pad(t, bar, name, 0.36 + 0.14 * i, (0.7, 1), attack=0.7)
        if i:
            s.run(t, [CHORDS[name][2] if k % 4 else CHORDS[name][0] for k in range(8)], 0.375, 0.4 + 0.15 * i, 0.5, ("short cello", "short viola"))
            s.rhythm(t, "D.kTD.T.", 0.375, 0.35 + 0.2 * i)
    s.line(brass["horn"], 15, [("d3", 2), ("eb3", 1), ("f#3", 1)], 0.5, force=0.4, pan=-0.3, attack=0.2)
    s.play(wash, 16.0, 60, level=0.6, hall=0.5)
    s.play(rolling, 16.6, 60, level=0.4, hall=0.5)
    # The town lives: the first half of the theme.
    s.play(great, 18, 57, force=0.7, level=0.8, hall=0.6)
    s.play(crash, 18, 60, level=0.2, hall=0.6)
    for voice, up, level, pan in (("violin", 0, 0.62, -0.35), ("violin", 12, 0.34, -0.4), ("viola", 0, 0.42, 0.05)):
        s.line(strings[voice], 18, PEACE, level, up, 0.7, pan, attack=0.09)
    s.line(brass["horn"], 18, PEACE, 0.34, 0, 0.5, -0.25, attack=0.08)
    for i, name in enumerate(("D", "Gm", "Cm", "D")):
        t = 18 + i * bar
        s.pad(t, bar, name, 0.5 + 0.07 * i)
        s.rhythm(t, "Dk.TDkTk", 0.375, 0.6 + 0.08 * i, 0.12 * i)
        for k in range(8):
            s.play(lute, t + k * 0.375, midi(CHORDS[name][(0, 2, 1, 2, 3, 2, 1, 2)[k]]), force=0.6, level=0.3, pan=-0.4, hall=0.3)
        s.run(t, [CHORDS[name][0], CHORDS[name][2]] * 4, 0.375, 0.4 + 0.05 * i, 0.6, ("short bass", "short cello"))
    # The yard: feet, and brass that stands up with them.
    for k in range(6):
        s.play(great, 26.25 + k * 0.75, 60, force=0.6, level=0.5, hall=0.4)
        s.rhythm(26.25 + k * 0.75, "TkTT" if k % 2 else "T.Tk", 0.1875, 0.5)
    s.choir(27, 1.5, "D", 0.4, 0.6, 0.15)
    s.choir(28.5, 1.5, "Eb", 0.48, 0.7, 0.1)
    s.choir(30, 1.45, "D", 0.55, 0.8, 0.06, 0.2)
    s.play(wash, 29.5, 60, level=0.8, hall=0.4)
    # The desert remembers: nothing but a shiver and a heart.
    s.blow(31.5, 0.75, metal=False)
    s.play(gong, 31.5, 57, level=0.35, hall=0.9)
    for pitch, level, pan in (("d5", 0.13, -0.3), ("eb5", 0.08, 0.3), ("a5", 0.06, 0.0)):
        s.play(strings["shiver"], 32.2, midi(pitch), 3.9, 0.3, level, pan, 0.7, 1.4, 0.3, (0.5, 1))
    s.play(strings["bass"], 31.6, midi("d2"), 4.6, 0.3, 0.45, hall=0.5, attack=0.5)
    for at in (33.0, 33.28, 34.5, 34.78):
        s.play(great, at, 52, force=0.35, level=0.5, hall=0.5)
    # The host comes up out of the ground.
    for i in range(2):
        t = 36 + i * bar
        s.run(t, ["d3", "d3", "eb3", "d3", "d3", "f#3", "eb3", "d3"] * 2, 0.1875, 0.5 + 0.22 * i, 0.55 + 0.2 * i, ("short bass", "short cello") if not i else ("short bass", "short cello", "short viola"))
        s.rhythm(t, "B...D.k.B.k.D.kk", 0.1875, 0.55 + 0.15 * i, 0.5 + 0.3 * i)
    s.roar(36, "d2", 2.2, 0.75)
    s.play(strings["low shiver"], 36, midi("d3"), 6, 0.5, 0.35, 0.2, 0.5, 1, 0.1, (0.3, 1))
    s.roar(39.75, "eb2", 1.0, 0.85)
    s.blow(39.75, 0.6, metal=False)
    s.roar(40.875, "f#2", 1.0, 0.95)
    s.blow(40.875, 0.7, metal=False)
    s.play(wash, 40.0, 60, level=1.0, hall=0.4)
    s.rhythm(41.25, "TTTTTTTT", 0.09375, 0.7, 0.7)
    # Siege.
    s.blow(42, 1.05)
    for t, name, low in ((42, "D", "d2"), (43.5, "Eb", "eb2")):
        s.choir(t, 1.3, name, 0.85)
        s.roar(t, low, 1.2, 0.7)
        s.run(t, [CHORDS[name][k % 3 + 1] for k in (0, 1, 2, 1, 0, 1, 2, 1)], 0.1875, 0.75, 0.9)
    s.rhythm(42, "B.kTB.TkB.kTBTTT", 0.1875, 0.8, 0.9)
    # The arrows are in the air: the drums hold their breath, the strings climb.
    s.choir(45, 1.3, "Cm", 0.8)
    s.blow(45, 0.8, metal=False)
    for i, pitch in enumerate(("c5", "d5", "eb5", "f#5")):
        s.play(strings["shiver"], 45 + i * 0.75, midi(pitch), 0.78, 0.8, 0.22 + 0.06 * i, -0.3, 0.5, 0.05, 0.1)
        s.play(strings["violin"], 45 + i * 0.75, midi(pitch), 0.78, 0.8, 0.3 + 0.05 * i, -0.3, 0.5, 0.05, 0.1)
    s.run(45, ["c4", "eb4", "g4", "eb4"] * 2 + ["d4", "f#4", "a4", "f#4"] * 2, 0.1875, 0.7, 0.8)
    s.play(rolling, 46.2, 60, level=0.9, hall=0.4)
    s.play(wash, 46.0, 60, level=1.1, hall=0.4)
    # The second half of the theme, by everybody.
    for voice, up, level, pan in ((brass["horn"], 0, 0.8, -0.3), (brass["horn"], -12, 0.6, -0.25), (brass["trombone"], -12, 0.62, 0.3), (brass["trumpet"], 0, 0.36, 0.12), (strings["violin"], 12, 0.5, -0.4), (strings["violin"], 0, 0.55, -0.35), (strings["viola"], 0, 0.5, 0.05)):
        s.line(voice, 48, WAR[:-3], level, up, 0.92, pan, attack=0.03, release=0.2)
        s.line(voice, 57, [("a4", 1), ("f#4", 1), ("g4", 0.5), ("a4", 0.5), ("bb4", 0.5), ("c5", 0.5)], level, up, 0.95, pan, attack=0.03, release=0.15)
    for i, (name, low) in enumerate((("Gm", "g1"), ("Eb", "eb2"), ("Cm", "c2"), ("D", "d2"))):
        t = 48 + i * bar
        s.blow(t, 1.1)
        s.choir(t, 2.9, name, 0.62)
        s.roar(t, low, 1.6, 0.75)
        s.pad(t, bar, name, 0.55, force=0.9, attack=0.05, release=0.2)
        s.rhythm(t, "B.kTD.TkB.kTDTTk" if i < 3 else "BTkTBTkTBTBTTTTT", 0.1875, 0.85, 1.0)
        s.run(t, [CHORDS[name][k] for k in (1, 2, 3, 2, 1, 2, 3, 2, 1, 2, 3, 2, 1, 3, 2, 3)], 0.1875, 0.7, 0.95)
    s.play(wash, 58.0, 60, level=1.2, hall=0.4)
    s.play(rolling, 58.4, 60, level=1.0, hall=0.4)
    # After it, one breath of the theme.
    s.blow(60, 0.9, metal=False)
    for voice, pitch, level in (("bass", "d2", 0.35), ("cello", "d3", 0.28), ("viola", "a3", 0.2)):
        s.play(strings[voice], 60.3, midi(pitch), 5.5, 0.2, level, hall=0.7, attack=1.5, release=0.8)
    s.line(flute, 63.4, [("d4", 0.7), ("f#4", 0.5), ("g4", 0.4), ("a4", 1.6)], 0.5, hall=0.8, attack=0.05, release=0.3, force=0.6)
    # The name.
    s.blow(66, 1.15)
    s.play(gong, 66, 56, level=0.5, hall=0.9)
    s.choir(66, 3.6, "D", 0.7, 0.75, 0.03, 1.5, (1, 0.4))
    s.pad(66, 6.2, "D", 0.75, (1, 0.45), 0.6, 0.05, 2)
    s.line(flute, 70.2, [("a4", 0.8), ("g4", 0.35), ("f#4", 0.5), ("eb4", 0.5), ("d4", 2.6)], 0.45, hall=0.9, attack=0.05, release=0.9, force=0.6)
    for at, pitch in ((69.75, "d3"), (70.5, "a3"), (71.25, "d4"), (72.75, "d3")):
        s.play(lute, at, midi(pitch), force=0.5, level=0.28, pan=-0.35, hall=0.6)
    return s, 75.0


def thrones():
    """Ten Thrones: 120 beats a minute, drums first."""
    s = Score(50, 0.5)
    # Ten fires are lit, each on its own note.
    s.play(strings["bass"], 0, midi("d2"), 4.0, 0.4, 0.5, attack=0.8, release=0.1, hall=0.4, swell=(0.5, 1))
    s.play(great, 0, 56, force=0.6, level=0.9, hall=0.8)
    for at, pitch, pan in zip((0.5, 1, 1.5, 1.75, 2, 2.25, 2.375, 2.5, 2.625, 2.75), ("d3", "a3", "d4", "eb4", "f#4", "g4", "a4", "bb4", "c5", "d5"), (-0.6, 0.5, -0.2, 0.7, 0.1, -0.7, 0.4, -0.4, 0.6, 0)):
        s.play(lute, at, midi(pitch), force=0.9, level=0.5, pan=pan, hall=0.6, loose=0)
        s.play(frame, at, 62, force=0.7, level=0.4, pan=pan, hall=0.5, loose=0)
    s.play(wash, 2.0, 60, level=0.9, hall=0.3)
    s.rhythm(3.5, "TTTT", 0.125, 0.8, 0.5)
    riff = ["d3", None, "d3", "eb3", None, "d3", "f#3", "eb3", "d3", None, "d3", "c3", None, "d3", "eb3", "f#3"]
    high = ["d4", "d4", "eb4", "d4", "f#4", "d4", "g4", "f#4", "d4", "d4", "eb4", "d4", "a4", "g4", "f#4", "eb4"]
    beat, thick = "Dk.TkkDkD.kTkTkk", "B.kTk.DkB.DTkTTk"
    # Build. Command. Take.
    for i, t in enumerate(np.arange(4, 17, 2.0)):
        if t >= 17:
            break
        half = 8 if t == 16 else 16
        s.rhythm(t, (beat if t < 9 else thick)[:half], 0.125, 0.85, 0 if t < 8 else 0.55 if t < 12 else 0.8)
        s.run(t, riff[:half], 0.125, 0.75 + 0.03 * i, 0.8, ("short bass", "short cello"))
        if t >= 8:
            s.run(t, high[:half], 0.125, 0.5, 0.75, ("short viola",) if t < 12 else ("short viola", "short violin"))
        for k in (0, 6, 12) if half == 16 else (0, 6):
            s.play(lute, t + k * 0.125, midi(riff[k] or "d3"), force=0.9, level=0.45, pan=-0.4, hall=0.25)
    s.blow(4, 0.9)
    s.blow(9, 0.9)
    s.blow(13, 1.0)
    for t, name in ((9, "D"), (10.5, "Eb"), (12, "D"), (13, "Gm"), (14, "Eb"), (15, "Cm"), (16, "D")):
        s.choir(t, 0.35, name, 0.8, release=0.15)
        s.choir(t + 0.375, 0.2, name, 0.55, release=0.12)
    s.play(wash, 15.0, 60, level=1.0, hall=0.3)
    # The reckoning: the drums stop, something large turns over.
    s.blow(17, 1.1)
    s.roar(17, "d2", 2.8, 1.0)
    s.play(gong, 17, 54, level=0.5, hall=0.8)
    for pitch, level in (("d5", 0.2), ("eb5", 0.16)):
        s.play(strings["shiver"], 17.2, midi(pitch), 3.3, 0.7, level, -0.2, 0.5, 0.8, 0.05, (0.3, 1))
    for k in range(7):
        s.play(high_hand, 17 + k * 0.5, 66, force=0.5, level=0.35, pan=0.3, hall=0.6, loose=0)
    s.play(rolling, 18.9, 60, level=0.9, hall=0.3)
    s.play(wash, 18.5, 60, level=1.1, hall=0.3)
    # Nine fall, a step higher each time, faster each time.
    falls = (20.5, 22, 23.5, 24.5, 25.5, 26.5, 27.5, 28.5)
    for i, (t, root) in enumerate(zip(falls, ("d2", "eb2", "f#2", "g2", "a2", "bb2", "c3", "d3"))):
        until = falls[i + 1] if i < 7 else 30
        s.blow(t, 1.0 + 0.03 * i, metal=i % 2 == 0)
        s.roar(t, root if i < 4 else root[:-1] + str(int(root[-1]) - 1), min(1.2, until - t), 0.95)
        note = root[:-1] + "4"
        steps = round((until - t) / 0.125)
        s.run(t, [note if k % 3 == 0 else "d4" for k in range(steps)], 0.125, 0.45 + 0.05 * i, 0.85)
        s.rhythm(t + 0.25, "TkDkTkTkTkDk"[: steps - 2], 0.125, 0.75, 0.5 + 0.07 * i)
        s.play(strings["violin"], t, midi(note) + 12, until - t, 0.9, 0.3 + 0.04 * i, -0.35, 0.4, 0.02, 0.05)
    s.rhythm(29.5, "TTTTTTTT", 0.0625, 0.9, 0.9)
    s.play(wash, 28.0, 60, level=1.2, hall=0.3)
    # Two are left.
    for voice, up, level, pan in ((brass["horn"], 0, 0.85, -0.3), (brass["trombone"], -12, 0.7, 0.3), (brass["trumpet"], 0, 0.4, 0.1), (strings["violin"], 12, 0.5, -0.4)):
        s.line(voice, 30, [("d4", 1), ("f#4", 0.5), ("g4", 0.5), ("a4", 2), ("bb4", 1.5), ("a4", 0.5), ("g4", 1), ("bb4", 1), ("d5", 1.5), ("c5", 0.5), ("eb5", 2)], level, up, 0.95, pan, attack=0.02, release=0.12)
    for t, name, low in ((30, "D", "d2"), (32, "Gm", "g1"), (33, "Eb", "eb2"), (34, "D", "d2"), (35, "Eb", "eb2")):
        s.blow(t, 1.05)
        s.roar(t, low, 0.9, 0.8)
        s.choir(t, 0.9, name, 0.6)
    for t in (30, 32, 34):
        s.rhythm(t, "BTkTBkTTBTkTBTTT", 0.125, 0.9, 1.05)
        s.run(t, high, 0.125, 0.75, 0.95)
        s.run(t, riff, 0.125, 0.85, 0.95, ("short bass",))
    s.rhythm(35.5, "TTTTTTTT", 0.0625, 0.9, 1.0)
    # One blow, and nothing.
    s.blow(36, 1.3)
    s.play(gong, 36, 52, level=0.5, hall=0.9)
    # The ranks go by, a note for each.
    s.play(strings["bass"], 38, midi("d2"), 4, 0.5, 0.55, attack=0.4, release=0.1, hall=0.4, swell=(0.6, 1))
    s.play(strings["low shiver"], 38, midi("a3"), 4, 0.6, 0.3, 0.2, 0.5, 0.6, 0.1, (0.3, 1))
    for i, pitch in enumerate(("d4", "eb4", "f#4", "g4", "a4", "bb4", "c5", "d5")):
        t = 39.5 + i * 0.25
        s.play(lute, t, midi(pitch), force=0.95, level=0.5, pan=-0.3, hall=0.5, loose=0)
        s.play(brass["short horn"], t, midi(pitch), force=0.8, level=0.4 + 0.05 * i, pan=-0.2, hall=0.4, loose=0)
        s.play(frame, t, 60 + i, force=0.8, level=0.5, hall=0.3, loose=0)
    s.play(wash, 40.0, 60, level=1.1, hall=0.3)
    s.rhythm(41.5, "TTTTTTTT", 0.0625, 0.8, 0.9)
    # The name.
    s.blow(42, 1.3)
    s.roar(42, "d2", 2.2, 1.0)
    s.choir(42, 1.8, "D", 0.8, release=0.8)
    s.pad(42, 2.6, "D", 0.7, (1, 0.5), 0.8, 0.02, 1)
    s.run(42.5, riff[4:], 0.125, 0.55, 0.8, ("short bass", "short cello"))
    s.rhythm(42.5, "kkDkD.kTkTkk", 0.125, 0.6, 0.3)
    s.blow(44, 1.1)
    s.roar(44, "d2", 1.6, 0.8)
    return s, 46.5


def night():
    """The Night Before: 50 beats a minute, and most of them silent."""
    s = Score(66, 1.2)
    b = 1.2
    for start, seconds, level in ((0, 17.5, 0.34), (17.2, 15, 0.28), (32, 7.4, 0.4)):
        s.play(strings["bass"], start, midi("d2"), seconds, 0.2, level, 0.2, 0.6, 2.5, 1.5)
        for again in np.arange(start, start + seconds - 3, 3.6):
            s.play(strings["cello"], again, midi("d3"), 4.2, 0.2, level * 0.5, 0.25, 0.6, 1.4, 1.4)
            s.play(strings["bass"], again, midi("d2"), 4.4, 0.2, level * 0.8, 0.3, 0.6, 1.4, 1.4)
    # A flute by the fire, and somebody who answers on a lute.
    s.line(flute, 3.9, [("d4", 0.7), ("f#4", 0.5), ("g4", 0.5), ("a4", 1.6), ("bb4", 0.25), ("a4", 0.25), ("g4", 0.5), ("f#4", 1.6)], 0.5, hall=0.8, attack=0.06, release=0.3, force=0.55)
    for at, pitch in ((0.2, "d3"), (1.2, "a3"), (8.6, "d4"), (9.0, "eb4"), (9.4, "f#4"), (9.8, "eb4"), (10.2, "d4"), (13.3, "g3"), (13.7, "a3"), (14.2, "bb3"), (14.8, "a3"), (15.4, "g3"), (16.0, "f#3"), (16.6, "d3")):
        s.play(lute, at, midi(pitch), force=0.4, level=0.34, pan=-0.35, hall=0.55)
    s.line(strings["viola"], 10.4, [("d4", 1.5), ("c4", 0.5), ("bb3", 1.5), ("a3", 2)], 0.3, force=0.3, attack=0.5, release=0.6, hall=0.6)
    # The heart of the man who waits.
    for k in range(13):
        at = 17.4 + k * b
        level = 0.34 + 0.025 * k
        s.play(great, at, 50, force=0.3, level=level, hall=0.4)
        s.play(great, at + 0.3, 48, force=0.2, level=level * 0.6, hall=0.4)
    s.line(strings["violin"], 20.8, [("a4", 2), ("bb4", 1), ("a4", 1), ("g4", 1.5), ("f#4", 1.5)], 0.24, force=0.25, attack=0.6, release=0.7, hall=0.7, pan=-0.3)
    s.play(strings["shiver"], 27.8, midi("d5"), 11, 0.3, 0.1, -0.3, 0.7, 2.5, 0.2, (0.3, 1))
    s.play(strings["shiver"], 30, midi("eb5"), 9, 0.3, 0.08, 0.3, 0.7, 2.5, 0.2, (0.2, 1))
    # They come. Far away their drum has another beat than the heart.
    for k in range(9):
        at = 32.4 + k * 0.8
        s.play(deep, at, 46, force=0.5, level=0.25 + 0.05 * k, pan=0.3, hall=0.9)
        if k % 2:
            s.play(deep, at + 0.4, 48, force=0.4, level=0.15 + 0.03 * k, pan=0.3, hall=0.9)
    s.play(strings["low shiver"], 33, midi("d3"), 6.2, 0.5, 0.3, 0.2, 0.5, 2, 0.1, (0.2, 1))
    s.play(strings["low shiver"], 34.5, midi("eb3"), 4.7, 0.5, 0.2, 0.3, 0.5, 1.5, 0.1, (0.2, 1))
    # Now.
    s.blow(39.6, 1.1, metal=False)
    s.roar(39.6, "d2", 2.0, 0.8)
    s.play(strings["shiver"], 39.7, midi("a5"), 2.5, 0.8, 0.22, -0.3, 0.5, 0.2, 0.05, (0.5, 1))
    for i, (t, root) in enumerate(((42.2, "eb2"), (44.9, "d2"), (46.6, "c2"), (48.6, "eb2"), (50.0, "d2"))):
        s.blow(t, 0.95 + 0.06 * i)
        s.roar(t, root, 1.6, 0.8 + 0.05 * i)
    for i, t in enumerate(np.arange(42.2, 51.2, 0.3)):
        s.rhythm(t, ("B.", "Tk", "DT", "TT")[i % 4] if i < 20 else ("BT", "TT", "DT", "TT")[i % 4], 0.15, 0.7 + 0.01 * i, 0.7 + 0.012 * i)
        s.run(t, ("d4", "eb4") if i % 4 < 2 else ("f#4", "eb4"), 0.15, 0.45 + 0.012 * i, 0.9, ("short bass", "short cello", "short viola"))
    for i, pitch in enumerate(("d4", "eb4", "f#4", "g4", "a4", "bb4")):
        s.play(strings["violin"], 44.0 + i * 1.2, midi(pitch) + 12, 1.25, 0.8, 0.24 + 0.05 * i, -0.3, 0.5, 0.1, 0.1)
        s.play(brass["horn"], 44.0 + i * 1.2, midi(pitch), 1.25, 0.9, 0.4 + 0.07 * i, -0.3, 0.5, 0.05, 0.1)
    s.play(wash, 49.4, 60, level=1.1, hall=0.3)
    s.blow(51.4, 1.1, metal=False)
    # Morning.
    s.line(flute, 53.0, [("a4", 1.2), ("g4", 0.3)], 0.42, hall=0.9, attack=0.08, release=0.5, force=0.5)
    s.line(flute, 55.9, [("f#4", 0.4), ("eb4", 0.35), ("d4", 1.6)], 0.42, hall=0.9, attack=0.06, release=0.6, force=0.5)
    s.play(strings["cello"], 53.4, midi("d3"), 4.4, 0.2, 0.25, 0.2, 0.7, 1.5, 1)
    s.play(strings["violin"], 54.5, midi("a4"), 3.4, 0.2, 0.14, -0.3, 0.7, 1.5, 1)
    s.play(great, 57.4, 52, force=0.99, level=1.9, hall=1.0, loose=0)
    s.sink(57.4, 1.1, seconds=2.6)
    s.play(gong, 57.4, 54, level=0.22, hall=0.9)
    s.play(strings["bass"], 57.5, midi("d2"), 3.2, 0.2, 0.3, 0.2, 0.7, 0.3, 1.6)
    return s, 62.0


stage, seconds = {"stone": stone, "thrones": thrones, "night": night}[args.score]()
sound = stage.mix()[: int((seconds + 0.5) * RATE)]
args.out.parent.mkdir(parents=True, exist_ok=True)
soundfile.write(args.out, sound, RATE, subtype="FLOAT")
loud = lambda a, b: 20 * np.log10(np.sqrt((sound[int(a * RATE):int(b * RATE)] ** 2).mean()) + 1e-9)
print(args.score, "peak", round(float(np.abs(sound).max()), 2), "level of every 3 seconds:", *(round(loud(t, t + 3)) for t in range(0, int(seconds) - 2, 3)))
