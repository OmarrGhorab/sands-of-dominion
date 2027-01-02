# Trailers

Every picture comes from the game: the renderer, models and rules of a match, seen through a film camera or on the screen of a
player. Faces that fill the picture are the same people, drawn in Blender. Nothing here is part of what players download.

Three trailers tell the game in three ways: `stone` (75 s, a stone becomes a castle and is fought for), `thrones` (46 s, ten
rulers, one is left) and `night` (62 s, the last quiet hours before a siege).

| File | Does |
|---|---|
| `client/dev/film/one-stone.ts`, `ten-thrones.ts`, `night-before.ts` | The shots of each: scene, light, path of the camera, length |
| `client/dev/film/scenes.ts`, `thrones.ts`, `play.ts` | The worlds they are filmed in, on the real rules of the game |
| `client/dev/film/screen.ts`, `screens.ts` | Shots of the match screen, where a mouse of our own presses the real buttons |
| `client/dev/film/rig.ts`, `air.ts`, `glow.ts` | A lens in place of the game's flat view; sky, sun, lamps, and air that thickens with distance |
| `client/dev/film/ears.ts` | Notes every blow, shot and fall with its moment, distance and side |
| `shoot.mjs` | Draws a shot frame by frame on its own clock, or writes what can be heard in it |
| `closeup.py` | Faces that fill the screen, from the people in `studio/characters` |
| `cuts.py` | Which picture when, which words, who speaks: change a trailer here |
| `cut.py`, `cards.mjs` | Joins the pictures, with titles and subtitles in English or Arabic |
| `score.py`, `band.py` | The music note by note, and the orchestra that plays it |
| `sound.py` | Mixes voice, music and the noise of what is in the picture |

## Film a shot

```sh
(cd client && npm run dev) &
node studio/trailer/shoot.mjs stone-after /tmp/after --step 24                  # a quick look, one frame a second
node studio/trailer/shoot.mjs stone-after /tmp/after --size 1920x804            # all of it, 24 frames a second
node studio/trailer/shoot.mjs ten-town /tmp/town --page screen                  # with the interface of a match
node studio/trailer/shoot.mjs stone-melee /tmp/heard/stone-melee --plain --size 160x90 --listen
ffmpeg -framerate 24 -i /tmp/after/%05d.png -vf scale=out_color_matrix=bt709:out_range=tv,format=yuv420p \
  -colorspace bt709 -color_primaries bt709 -color_trc bt709 -crf 9 /tmp/film/stone-after.mp4
```

`stone` and `night` are filmed at 1920x804, `thrones` at 1920x1080. Without a graphics card a frame takes 2 to 6 seconds on one
core, so four shots can be drawn side by side. Leave `client` alone meanwhile: the development server reloads the page when a file
changes. Stay 6 metres away from people and use a longer lens instead. Nearer than that the simple shapes of the game show.

`closeup.py` runs where `studio/characters` runs and takes about 80 seconds of one core for a frame, so it draws 12 a second:

```sh
python studio/trailer/closeup.py guard /tmp/face/guard --size 1280x536 --samples 16
ffmpeg -framerate 12 -i /tmp/face/guard/%05d.png -vf "minterpolate=fps=24:mi_mode=mci,scale=1920:804:flags=lanczos" ... /tmp/film/face-guard.mp4
```

## Put a trailer together

```sh
python studio/trailer/score.py stone /tmp/stone.wav --vsco <folder> --vcsl <folder>
python studio/trailer/sound.py stone /tmp/stone-mix.wav --score /tmp/stone.wav --voice <folder> --effects <folder> --heard /tmp/heard
python studio/trailer/cut.py stone /tmp/stone.mp4 --shots /tmp/film --voice <folder> --language en
ffmpeg -i /tmp/stone.mp4 -i /tmp/stone-mix.wav -c:v copy -c:a aac -b:a 320k -movflags +faststart one-stone.mp4
```

The medals of `thrones` come from `studio/characters/medals.py --size 640`, saved as `medal-<name>.webp` beside the shots.

## Voice, noises and instruments

- The narrator is made by [VoxCPM2](https://huggingface.co/openbmb/VoxCPM2) (Apache-2.0) from a description in words. It is no
  real person's voice, and whoever publishes a trailer should say that it is made by a computer.
- The noises come from the recordings of `studio/sounds`.
- The instruments are CC0 and come from [Versilian Studios](https://versilian-studios.com). Unpack each `.xrni` of the first like a zip.
  - [VSCO 2 Community Edition](https://versilian-studios.com/vsco-community/): strings, brass, woodwinds. Names are an octave low, hence `octave=1`.
  - [Versilian Community Sample Library](https://versilian-studios.com/vcsl/): darbuka, frame drum, bass drum, gong, cymbals, strumstick, recorder.
