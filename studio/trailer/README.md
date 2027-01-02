# Trailers

Every picture comes from the game: the renderer, models and rules of a match, seen through a film camera. Nothing here is part
of what players download.

| File | Does |
|---|---|
| `client/dev/film/shots.ts` | The shots: scene, light, path of the camera, length |
| `client/dev/film/rig.ts`, `air.ts` | A lens in place of the game's flat view; sky, sun and air that thickens with distance |
| `client/dev/film/ears.ts` | Notes every blow, shot and fall with its moment, distance and side |
| `shoot.mjs` | Draws a shot frame by frame on its own clock, or writes what can be heard in it |
| `closeup.py` | Faces that fill the screen, by torchlight, from the sources in `studio/characters` |
| `band.py` | Plays recorded instruments, adds a hall, and brings the mix to its loudness |

## Film a shot

```sh
(cd client && npm run dev) &
node studio/trailer/shoot.mjs castle /tmp/castle --step 24          # a quick look, one frame a second
node studio/trailer/shoot.mjs castle /tmp/castle                    # all of it, 1920x1080, 24 frames a second
node studio/trailer/shoot.mjs clash /tmp/clash --plain --size 160x90 --listen
ffmpeg -framerate 24 -i /tmp/castle/%05d.png -vf scale=out_color_matrix=bt709:out_range=tv,format=yuv420p \
  -colorspace bt709 -color_primaries bt709 -color_trc bt709 castle.mp4
```

Without a graphics card a frame of 1280x720 takes 3 to 4 seconds on one core, so films of four shots can be drawn side by side.
Leave `client/dev/film` alone meanwhile: the development server reloads the page when a file changes.
Stay 6 metres away from people and use a longer lens instead. Nearer than that the simple shapes of the game show.

## Instruments

Both libraries are CC0 and come from [Versilian Studios](https://versilian-studios.com). Unpack each `.xrni` of the first like a zip.

- [VSCO 2 Community Edition](https://versilian-studios.com/vsco-community/): strings, brass, woodwinds. Names are an octave low, hence `octave=1`.
- [Versilian Community Sample Library](https://versilian-studios.com/vcsl/): darbuka, frame drum, bass drum, gong, cymbals, strumstick, recorder.
