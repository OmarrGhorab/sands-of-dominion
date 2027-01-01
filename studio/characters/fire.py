"""A burning wick: gas computed by a small solver of our own, seen as film would see it.

Fuel vapour leaves the wick, mixes with air and burns where the two meet in the right share. What we see is soot that
glows by its heat: yellow where it is hot and thick, orange and red where it thins out. Blender's own fluid solver does
not run in the Python package (it stops in its first step), so this is the part of it that a small flame needs.

Usage: python fire.py <gas.npz> [cells across]      computes the gas
       python fire.py <gas.npz> <sheet.webp>        draws the moving sheet for the game from it"""
import math
import sys
import time
from pathlib import Path

import numba
import numpy as np
from scipy import fft, ndimage

# Metres of air around the flame: across, and up from just below the wick.
WIDE, HIGH, BELOW = 0.34, 0.68, 0.09
RATE = 24
STEPS = 8
# It catches fire before this moment; from here on it is steady.
STEADY, LOOP, MELT = 22, 32, 8
# Share of fuel vapour at which everything burns and nothing is left over: the edge of the flame.
LEAN = 0.16
# Metres: thickness and height of what burns.
WICK = (0.031, 0.04)
# How fast hot gas is pulled up, how fast fuel is used up and its soot cools, each second.
LIFT, BURN, COOL = 26.0, 1.35, 2.6
# Gas made by the burning, the push of restless air, and how strongly small eddies are kept alive.
SWELL, GUST, CURL = 26.0, 5.5, 8.0
# Linear light of glowing soot around 1900 K.
GLOW = np.array([1.0, 0.335, 0.05])


# Where the computed gas is kept for pictures of characters.
GAS = Path(__file__).parent / "human/flame.npz"


@numba.njit(parallel=True, fastmath=True, cache=True)
def trace(u, step, out):
    """Where the gas of every cell came from, `step` cells per speed ago, by the speed halfway."""
    nx, ny, nz = u.shape[1:]
    for i in numba.prange(nx):
        for j in range(ny):
            for k in range(nz):
                a, b, c = i - 0.5 * step * u[0, i, j, k], j - 0.5 * step * u[1, i, j, k], k - 0.5 * step * u[2, i, j, k]
                out[0, i, j, k] = i - step * look(u[0], a, b, c)
                out[1, i, j, k] = j - step * look(u[1], a, b, c)
                out[2, i, j, k] = k - step * look(u[2], a, b, c)


@numba.njit(fastmath=True, inline="always")
def look(f, a, b, c):
    nx, ny, nz = f.shape
    i, j, k = math.floor(a), math.floor(b), math.floor(c)
    x, y, z = a - i, b - j, c - k
    i0, j0, k0 = i % nx, j % ny, k % nz
    i1, j1, k1 = (i0 + 1) % nx, (j0 + 1) % ny, (k0 + 1) % nz
    low = (f[i0, j0, k0] * (1 - x) + f[i1, j0, k0] * x) * (1 - y) + (f[i0, j1, k0] * (1 - x) + f[i1, j1, k0] * x) * y
    high = (f[i0, j0, k1] * (1 - x) + f[i1, j0, k1] * x) * (1 - y) + (f[i0, j1, k1] * (1 - x) + f[i1, j1, k1] * x) * y
    return low * (1 - z) + high * z


@numba.njit(parallel=True, fastmath=True, cache=True)
def moved(f, back, ahead):
    """The field carried along: there and back again, to undo most of the blur (MacCormack), never beyond its neighbours."""
    nx, ny, nz = f.shape
    once = np.empty_like(f)
    out = np.empty_like(f)
    for i in numba.prange(nx):
        for j in range(ny):
            for k in range(nz):
                once[i, j, k] = look(f, back[0, i, j, k], back[1, i, j, k], back[2, i, j, k])
    for i in numba.prange(nx):
        for j in range(ny):
            for k in range(nz):
                a, b, c = back[0, i, j, k], back[1, i, j, k], back[2, i, j, k]
                sharp = once[i, j, k] + 0.5 * (f[i, j, k] - look(once, ahead[0, i, j, k], ahead[1, i, j, k], ahead[2, i, j, k]))
                i0, j0, k0 = math.floor(a) % nx, math.floor(b) % ny, math.floor(c) % nz
                i1, j1, k1 = (i0 + 1) % nx, (j0 + 1) % ny, (k0 + 1) % nz
                corners = (f[i0, j0, k0], f[i1, j0, k0], f[i0, j1, k0], f[i1, j1, k0], f[i0, j0, k1], f[i1, j0, k1], f[i0, j1, k1], f[i1, j1, k1])
                out[i, j, k] = min(max(sharp, min(corners)), max(corners))
    return out


def curl(u):
    d = lambda f, axis: (np.roll(f, -1, axis) - np.roll(f, 1, axis)) * 0.5
    return np.stack([d(u[2], 1) - d(u[1], 2), d(u[0], 2) - d(u[2], 0), d(u[1], 0) - d(u[0], 1)])


def smooth(low, high, x):
    t = np.clip((x - low) / (high - low), 0, 1)
    return t * t * (3 - 2 * t)


def heat(share):
    """0 to 1, hottest where fuel and air meet in the right share."""
    return np.minimum(share / LEAN, (1 - share) / (1 - LEAN)).clip(0, 1)


def soot(share):
    """Glowing soot is on the rich side of the edge. Cold vapour by the wick has none yet."""
    return smooth(LEAN * 0.8, LEAN * 1.9, share) * smooth(0.98, 0.55, share)


def simulate(across=76, moments=STEADY + LOOP + MELT, seed=4):
    h = WIDE / across
    shape = (across, across, round(HIGH / h))
    rng = np.random.default_rng(seed)
    at = [(np.arange(n) + 0.5) * h - off for n, off in zip(shape, (WIDE / 2, WIDE / 2, BELOW))]
    x, y, z = np.meshgrid(*at, indexing="ij", sparse=True)
    # A wrapped head of tow, a little longer than thick.
    inside = smooth(1.25, 0.85, np.sqrt((x / WICK[0]) ** 2 + (y / WICK[0]) ** 2 + (z / WICK[1]) ** 2)).astype(np.float32)
    edge = lambda t, n: np.minimum(t, n - 1 - t)
    i, j, k = np.ogrid[:shape[0], :shape[1], :shape[2]]
    near = np.minimum(edge(i, shape[0]), edge(j, shape[1]))
    calm = (smooth(0, 0.06 / h, near) * smooth(0, 0.03 / h, k) * smooth(0, 0.07 / h, shape[2] - 1 - k)).astype(np.float32)
    waves = np.stack(np.meshgrid(*[2 * np.pi * fft.fftfreq(n) for n in shape[:2]], 2 * np.pi * fft.rfftfreq(shape[2]), indexing="ij")).astype(np.float32)
    square = (waves ** 2).sum(0); square[0, 0, 0] = 1
    def noise(size):
        made = ndimage.gaussian_filter(rng.standard_normal(shape).astype(np.float32), size / h, mode="wrap")
        return made / made.std()
    gusts, pushes = noise(0.010), np.stack([noise(0.022) for _ in range(3)])
    u = np.zeros((3, *shape), np.float32)
    share, age = np.zeros(shape, np.float32), np.zeros(shape, np.float32)
    dt = 1 / RATE / STEPS
    back, ahead = np.empty_like(u), np.empty_like(u)
    kept = []
    for step in range(moments * STEPS):
        t = step * dt
        scroll = lambda f, speed: np.roll(f, round(t * speed / h), -1)
        trace(u, np.float32(dt / h), back); trace(u, np.float32(-dt / h), ahead)
        share, age = moved(share, back, ahead), moved(age, back, ahead)
        u = np.stack([moved(f, back, ahead) for f in u])
        fed = np.clip(0.32 + 0.68 * scroll(gusts, 0.25), 0.05, 1)
        share += inside * (fed - share) * min(1, dt * 60)
        share = np.clip(ndimage.gaussian_filter(share - (1 - inside) * dt * BURN, 0.45, mode="wrap"), 0, 1) * calm
        age = (age + dt * COOL) * (1 - inside) * calm
        hot = heat(share) * np.exp(-0.5 * age)
        u[2] += dt * LIFT * hot
        # Air is never still: it pushes the flame about, more where it burns.
        u += dt * scroll(pushes, 0.9) * (0.3 + GUST * hot)
        u[0] += dt * 0.35 * math.sin(t * 7.1) + dt * 0.25 * math.sin(t * 3.3 + 1)
        # Small eddies die in a coarse grid. This winds them up again.
        w = curl(u)
        size = np.sqrt((w ** 2).sum(0))
        to = np.stack(np.gradient(size)); to /= np.sqrt((to ** 2).sum(0)) + 1e-4
        u += dt * CURL * np.cross(to, w, axis=0)
        u *= calm ** (dt * 30)
        # Gas that burns takes more room; otherwise as much flows in as out.
        grow = (inside * SWELL + SWELL * 0.5 * hot * smooth(0, 1, share / LEAN)) * h
        spread = fft.rfftn(u, axes=(1, 2, 3), workers=2)
        excess = (1j * waves * spread).sum(0) - fft.rfftn(grow - grow.mean(), workers=2)
        u = fft.irfftn((spread + 1j * waves * excess / square) * np.exp(-0.05 * square - 0.02 * square ** 2), s=shape, axes=(1, 2, 3), workers=2).astype(np.float32)
        if (step + 1) % STEPS == 0 and step // STEPS >= STEADY:
            kept.append(np.stack([share, age]).astype(np.float16))
    return np.array(kept)


def light(gas, h, axis=1, thick=16.0):
    """How the gas looks from the side: linear light per color, and how much it hides. Rows from top to bottom."""
    share, age = gas
    # Soot burns up and cools on its way, so the tips are thin and red.
    warm = (0.35 + 0.65 * heat(share)) * np.exp(-0.28 * age)
    depth = soot(share) * np.exp(-0.5 * age) * thick * h
    # Heat to the fourth power and more: a little cooler is a lot darker.
    emitted = depth[..., None] * warm[..., None] ** np.array([4.0, 6.5, 10.0])
    passed = np.exp(-(np.cumsum(depth, axis) - depth * 0.5))
    seen = (emitted * passed[..., None]).sum(axis)
    cover = 1 - np.exp(-depth.sum(axis))
    return seen.transpose(1, 0, 2)[::-1], cover.T[::-1]


def film(seen, gain=34.0):
    """What a camera makes of it. Each color fills up by itself: red first, then green, which is why flames look yellow."""
    return 1 - np.exp(-seen * GLOW * gain)


def encode(linear):
    return np.where(linear <= 0.0031308, linear * 12.92, 1.055 * np.clip(linear, 1e-9, None) ** (1 / 2.4) - 0.055)


def looped(frames):
    """The last moments melt into the first, so that the film has no beginning."""
    out = frames[:LOOP].copy()
    for n in range(MELT):
        s = (n + 1) / (MELT + 1)
        out[n] = frames[n] * s + frames[LOOP + n] * (1 - s)
    return out


def enlarged(f, high, wide):
    """The same picture with more pixels, without the ringing that sharp edges get."""
    zoom = (high / f.shape[0], wide / f.shape[1], 1)[:f.ndim]
    return np.clip(ndimage.zoom(ndimage.gaussian_filter(f, (0.5, 0.5, 0)[:f.ndim]), zoom, order=2), 0, None)


def over(picture, place, metre, moment):
    """Draws the flame into a finished picture. `place` is the wick in pixels from the top left, `metre` its size there."""
    from PIL import Image
    gas = np.load(GAS)["gas"][moment % LOOP].astype(np.float32)
    h = WIDE / gas.shape[1]
    shown = np.asarray(Image.open(picture).convert("RGB"), np.float32) / 255
    seen, cover = light(gas, h)
    seen, cover = (enlarged(f, round(HIGH * metre), round(WIDE * metre)) for f in (seen, cover))
    fire, hidden = np.zeros_like(shown), np.zeros(shown.shape[:2], np.float32)
    top, left = round(place[1] - (HIGH - BELOW) * metre), round(place[0] - WIDE / 2 * metre)
    rows, columns = slice(max(0, top), top + seen.shape[0]), slice(max(0, left), left + seen.shape[1])
    part = fire[rows, columns]
    cut = (slice(max(0, -top), max(0, -top) + part.shape[0]), slice(max(0, -left), max(0, -left) + part.shape[1]))
    part[:], hidden[rows, columns] = film(seen[cut]), cover[cut]
    # The lens spreads a little of so bright a light around it.
    halo = sum(ndimage.gaussian_filter(fire, (r * metre, r * metre, 0)) * s for r, s in ((0.015, 0.2), (0.06, 0.24), (0.18, 0.24))) * [1, 0.5, 0.16]
    out = shown ** 2.2 * (1 - 0.55 * hidden[..., None]) + fire + halo
    Image.fromarray((np.clip(out, 0, 1) ** (1 / 2.2) * 255 + 0.5).astype(np.uint8)).save(picture)


def sheet(shares, path, size=(128, 256), columns=8):
    from PIL import Image
    h = WIDE / shares.shape[2]
    drawn = []
    for share in looped(shares.astype(np.float32)):
        seen, _ = light(share, h)
        drawn.append(film(enlarged(seen, size[1], size[0])))
    rows = [np.hstack(drawn[i:i + columns]) for i in range(0, len(drawn), columns)]
    data = np.vstack(rows)
    # Color and strength apart: the color keeps going where there is hardly any flame.
    alpha = data.max(-1)
    rgb = encode(data / np.maximum(alpha[..., None], 1e-4))
    Image.fromarray((np.dstack([rgb, alpha]) * 255 + 0.5).astype(np.uint8)).save(path, quality=88, method=6, exact=True)


if __name__ == "__main__":
    start = time.time()
    gas = Path(sys.argv[1])
    if sys.argv[2].isdigit():
        np.savez_compressed(gas, gas=simulate(int(sys.argv[2])))
    else:
        sheet(np.load(gas)["gas"], sys.argv[2])
    print("##", round(time.time() - start, 1), "seconds")
