# Performance budget

Targets come from the project brief unless marked as ours. Everything under "Measured" says where and when it was measured; nothing else is a claim.

## Targets

Reference machine: Intel Core i5-12400F, Radeon RX 6600 XT, 16 GB, Chromium, 1920×1080, medium quality.

| What | Target |
|---|---|
| Scene | 2,000 soldiers, 1,000 villagers, 500 buildings |
| Frame rate | 60 a second |
| One simulation tick, at 20 a second | 25 ms at most |
| Map | up to 512×512 tiles |
| Online, one player (ours) | under 50 KB/s |

## How a frame is spent

16.7 ms at 60 frames a second, divided by us:

| Step | Budget on the reference machine |
|---|---|
| Interface and view decoding | 2 ms |
| Filling instance buffers for everything on screen | 3 ms |
| Recording draw calls, fewer than 400 | 2 ms |
| Graphics processor, shadows included | 9 ms |

The simulation runs in a worker and never holds up a frame.

## Measured: triangles

The demonstration settlement in a window of 1280×900 at zoom 0.45, with shadows, counted by the renderer on 2027-01-01: 2,339,000
triangles with full models, 1,588,000 with the coarse ones.

## Measured: townspeople and animals

Time per frame in JavaScript to live and place everybody who is not in the rules, on 2027-01-02: shared cloud machine, 4 cores of an
Intel Xeon at 2.10 GHz, Chromium, window of 1920×1080, medium quality, mean of 400 frames. No graphics card, so nothing is said about
drawing them.

| Scene | Zoom | Townspeople and animals | Time |
|---|---|---|---|
| Demonstration settlement | 1.1 | 105 | 0.26 ms |
| Demonstration settlement | 0.5 | 134 | 0.75 ms |
| 2,745 soldiers on screen | 0.6 | 82 | 0.23 ms |

At most 90 people are drawn on medium settings, and a quarter of that when 500 soldiers and more are on screen. All of them cost one
draw call per kind and level of detail: the settlement takes 200 draw calls with them.

## Measured: simulation

`node tools/testing/benchmark.mjs` on 2027-01-02: shared cloud machine, 4 cores of an Intel Xeon at 2.10 GHz, Node 22.24, the
release WebAssembly module. Milliseconds per tick over at least 200 ticks; memory is the module's own.

| Scene | Mean | 95 % | Worst | Memory |
|---|---|---|---|---|
| Empty map, 512×512 | 0.14 | 0.65 | 2.82 | 12 MB |
| 100 villagers at work | 0.06 | 0.54 | 1.11 | 4 MB |
| 500 villagers at work | 0.49 | 1.69 | 2.03 | 14 MB |
| 1,000 soldiers marching | 0.56 | 1.23 | 2.60 | 6 MB |
| 2,000 soldiers marching | 0.96 | 2.17 | 3.62 | 6 MB |
| 500 in one formation | 0.36 | 0.90 | 2.37 | 5 MB |
| Battle, 1,000 against 1,000 | 1.30 | 2.33 | 5.29 | 8 MB |
| Demonstration settlement | 0.11 | 0.49 | 0.97 | 3 MB |
| Eight realms on 256×256, days 10 to 12 | 2.11 | 4.20 | 10.32 | 8 MB |
| Ten realms on 320×320 under the reckoning, days 10 to 12 | 2.58 | 5.03 | 10.74 | 11 MB |
| Four realms on 192×192, days 30 to 32 | 0.59 | 1.82 | 3.87 | 6 MB |

A night of ten realms with their torches takes 11 percent more than the same days in the light: 4.37 ms against 3.92 ms a tick for days
10 and 11, both measured side by side on 2027-01-02 on a slower machine, 4 cores at 2.30 GHz.

The worst tick of any scene is under half of the 25 ms target, on a machine slower than the reference.

## Measured: download

A browser with empty storage on 2027-01-02, medium quality, files as they lie on the disk: 2.0 MB for the main menu and 13 MB once a
skirmish has begun, of which code, engine and styles are 1.5 MB and 2.2 MB. Sound loads after the first click, without holding anything
up: the music of the moment and the sounds near the camera add 1.5 MB in the menu and about 2.5 MB in the first seconds of a skirmish.
The whole game, which is fetched in the background to play without a network, is 59 MB in 745 files, 21 MB of it music, voices and
sounds. Soldiers a match does not show are loaded when they first appear.

## Measured: network

See [NETWORK_PROTOCOL](NETWORK_PROTOCOL.md#measured): at most 8.1 KB/s for the busiest player after 20 days.

## Not measured yet

- **Frame rate on the reference machine.** The machines this was built on have no graphics processor; they draw in software,
  which says nothing about a graphics card. The performance overlay in the game shows frames per second, frame time, draw calls,
  triangles, tick time and memory, so that anybody can measure at home.
- **Load time over a real connection.** Needs the deployed game.
