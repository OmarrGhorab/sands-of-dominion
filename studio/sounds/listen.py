"""Lets a model that links sounds with words (CLAP) listen to what make.py has made, before it is cut: single blows are too
short for it. Usage: python listen.py <folder of laion/larger_clap_general> <file...>
For every file it prints the three descriptions that fit best. The right one should be among them."""
import sys
from pathlib import Path

import librosa
import numpy as np
import torch
from transformers import AutoTokenizer, ClapFeatureExtractor, ClapModel

WORDS = {
    "swordClash": "swords clashing, metal clang", "shieldHit": "a dull blow on a wooden shield", "arrow": "a bow shooting an arrow, whoosh", "arrowHit": "an arrow hitting wood, thunk",
    "cry": "a man crying out in pain", "hammer": "a hammer on an anvil", "chop": "chopping wood with an axe", "pick": "a pickaxe hitting stone", "catapult": "a wooden catapult firing, creaking and thump",
    "boulder": "a boulder crashing into a wall", "collapse": "a building collapsing, rumble", "ignite": "fire igniting with a whoosh", "hooves": "a horse galloping", "march": "soldiers marching, footsteps",
    "neigh": "a horse neighing", "camel": "a camel groaning", "gate": "chains rattling and a heavy wooden gate", "bell": "a large bell ringing", "horn": "a war horn blowing", "cheer": "a crowd cheering",
    "battle": "a battle with shouting and swords", "wind": "wind blowing", "sandstorm": "a strong storm wind howling", "rain": "rain falling", "water": "a river flowing", "market": "a crowd talking at a market",
    "birds": "birds singing", "fire": "fire crackling",
    "lion": "a lion roaring", "dog": "a dog barking", "sheep": "sheep and goats bleating", "hen": "hens clucking", "rooster": "a rooster crowing", "cow": "a cow mooing", "donkey": "a donkey braying",
    "crow": "crows cawing", "wings": "birds flapping their wings", "children": "children laughing and playing", "drum": "a hand drum beating a rhythm",
    "music": "music playing", "speech": "a person speaking", "silence": "silence", "static": "electronic noise and static",
}


def main():
    model = ClapModel.from_pretrained(sys.argv[1]).eval()
    hear, read = ClapFeatureExtractor.from_pretrained(sys.argv[1]), AutoTokenizer.from_pretrained(sys.argv[1])
    names = list(WORDS)
    with torch.no_grad():
        words = model.get_text_features(**read([f"This is a sound of {text}" for text in WORDS.values()], padding=True, return_tensors="pt"))
        words = getattr(words, "pooler_output", words)
        words = words / words.norm(dim=-1, keepdim=True)
        for file in map(Path, sys.argv[2:]):
            x = librosa.load(file, sr=48000)[0]
            heard = model.get_audio_features(**hear(x, sampling_rate=48000, return_tensors="pt"))
            heard = getattr(heard, "pooler_output", heard)[0]
            fit = (words @ (heard / heard.norm())).numpy()
            order = np.argsort(-fit)
            place = list(order).index(names.index(file.name.split(".")[0])) + 1
            print(f"{file.stem:14s} place {place:2d}  {', '.join(f'{names[i]} {fit[i]:.2f}' for i in order[:3])}{'' if place <= 3 else '  <-- LISTEN'}", flush=True)


if __name__ == "__main__":
    main()
