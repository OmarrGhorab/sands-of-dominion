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

## Measured: simulation

`node tools/testing/benchmark.mjs` on 2027-01-01: shared cloud machine, 4 cores of an Intel Xeon at 2.10 GHz, Node 22.24, the
release WebAssembly module. Milliseconds per tick over at least 200 ticks; memory is the module's own.

| Scene | Mean | 95 % | Worst | Memory |
|---|---|---|---|---|
| Empty map, 512×512 | 0.14 | 0.76 | 2.18 | 11 MB |
| 100 villagers at work | 0.08 | 0.76 | 1.57 | 4 MB |
| 500 villagers at work | 0.70 | 2.32 | 2.90 | 13 MB |
| 1,000 soldiers marching | 0.79 | 1.42 | 2.60 | 5 MB |
| 2,000 soldiers marching | 1.53 | 2.24 | 3.63 | 5 MB |
| 500 in one formation | 0.42 | 1.04 | 5.52 | 5 MB |
| Battle, 1,000 against 1,000 | 2.80 | 4.03 | 4.79 | 13 MB |
| Demonstration settlement | 0.25 | 2.06 | 2.87 | 3 MB |
| Eight realms on 256×256, days 10 to 12 | 3.15 | 5.14 | 10.91 | 7 MB |
| Ten realms on 320×320 under the reckoning, days 10 to 12 | 3.49 | 6.04 | 14.53 | 10 MB |
| Four realms on 192×192, days 30 to 32 | 1.03 | 2.80 | 4.56 | 6 MB |

The worst tick of any scene is under two thirds of the 25 ms target, on a machine slower than the reference.

## Measured: network

See [NETWORK_PROTOCOL](NETWORK_PROTOCOL.md#measured): at most 8.1 KB/s for the busiest player after 20 days.

## Not measured yet

- **Frame rate on the reference machine.** The machines this was built on have no graphics processor; they draw in software,
  which says nothing about a graphics card. The performance overlay in the game shows frames per second, frame time, draw calls,
  triangles, tick time and memory, so that anybody can measure at home.
- **Load time over a real connection.** Needs the deployed game.
