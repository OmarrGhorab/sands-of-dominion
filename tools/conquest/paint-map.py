#!/usr/bin/env python3
"""Paints the map of conquest and draws the borders of its regions.

The coast is real (tools/conquest/coast.json). Mountains, dunes, lava fields and green valleys are put where they are in
Arabia, and everything finer is noise. Writes client/public/conquest/arabia.webp and client/src/conquest/borders.json.
Needs numpy, scipy, scikit-image and pillow. paint-map.py [--preview file.png]
"""
import json, sys
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage as nd
from skimage.measure import approximate_polygon, find_contours, label

ROOT = Path(__file__).resolve().parents[2]
WEST, EAST, SOUTH, NORTH = 28.0, 66.0, 11.0, 32.5
SHRINK = np.cos(np.radians(22))  # one degree of longitude, in degrees of latitude
SCALE = 64  # pixels for a degree of latitude
W, H = round((EAST - WEST) * SHRINK * SCALE), round((NORTH - SOUTH) * SCALE)
rng = np.random.default_rng(622)


def pixel(lon, lat):
    return (lon - WEST) * SHRINK * SCALE, (NORTH - lat) * SCALE


yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)
LON, LAT = xx / (SHRINK * SCALE) + WEST, NORTH - yy / SCALE


def noise(cell, octaves=5, fall=0.5, ridged=False):
    """Smooth noise around 0, or sharp ridges between 0 and 1."""
    total, weight, out = 0.0, 1.0, np.zeros((H, W), np.float32)
    for _ in range(octaves):
        h, w = int(H / cell) + 4, int(W / cell) + 4
        grid = rng.normal(size=(h, w)).astype(np.float32)
        layer = nd.map_coordinates(grid, [yy / cell + 1, xx / cell + 1], order=3, mode="nearest")
        layer = np.clip(layer / 2.2, -1, 1)
        out += weight * ((1 - np.abs(layer)) ** 2 if ridged else layer)
        total += weight
        weight *= fall
        cell = max(cell / 2, 1.5)
    return out / total


def smooth(x, a, b):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def chain(points, width):
    """How near a line of mountains is, 0 to 1. Width in degrees."""
    best = np.full((H, W), 1e9, np.float32)
    p = [pixel(*q) for q in points]
    for (ax, ay), (bx, by) in zip(p, p[1:]):
        dx, dy = bx - ax, by - ay
        t = np.clip(((xx - ax) * dx + (yy - ay) * dy) / (dx * dx + dy * dy), 0, 1)
        best = np.minimum(best, np.hypot(xx - ax - t * dx, yy - ay - t * dy))
    return np.exp(-((best / (width * SCALE)) ** 2))


def patch(lon, lat, rx, ry, turn=0.0):
    x, y = (LON - lon) * SHRINK, LAT - lat
    c, s = np.cos(turn), np.sin(turn)
    return np.exp(-(((x * c + y * s) / rx) ** 2 + ((-x * s + y * c) / ry) ** 2) * 1.2)


# ── Land and sea ───────────────────────────────────────────────────────────────────────────────
OVER = 3
canvas = Image.new("L", (W * OVER, H * OVER), 0)
draw = ImageDraw.Draw(canvas)
for ring in json.loads((ROOT / "tools/conquest/coast.json").read_text())["rings"]:
    draw.polygon([tuple(v * OVER for v in pixel(*p)) for p in ring["p"]], fill=0 if ring["hole"] else 255)
cover = np.asarray(canvas.resize((W, H), Image.LANCZOS), np.float32) / 255
land = cover > 0.5
inland, offshore = nd.distance_transform_edt(land), nd.distance_transform_edt(~land)

# ── Relief ─────────────────────────────────────────────────────────────────────────────────────
warp_x, warp_y = noise(150, 4) * 34, noise(150, 4) * 34


def warped(a):
    return nd.map_coordinates(a, [yy + warp_y, xx + warp_x], order=1, mode="nearest")


ranges = [
    (0.62, 0.85, [(34.9, 30.6), (35.4, 29.3), (36.6, 27.6), (37.9, 25.6), (39.0, 23.9), (39.9, 22.2), (40.6, 20.9)]),
    (1.00, 0.72, [(40.6, 20.9), (41.5, 19.9), (42.4, 18.7), (43.2, 17.3)]),
    (1.10, 0.85, [(43.2, 17.3), (43.8, 15.8), (44.2, 14.3), (45.4, 14.0)]),
    (0.50, 0.90, [(45.4, 14.0), (47.5, 14.8), (49.3, 15.5), (51.3, 16.3)]),
    (0.45, 0.42, [(52.3, 17.0), (54.0, 17.4), (55.3, 17.7)]),
    (0.95, 0.42, [(56.25, 25.9), (56.35, 24.7), (56.9, 23.7), (57.8, 23.1), (59.3, 22.6)]),
    (0.34, 0.50, [(40.8, 27.7), (42.0, 27.3)]),
    (0.17, 0.26, [(44.8, 27.0), (46.0, 25.6), (46.5, 24.2), (46.3, 22.8), (45.6, 21.2), (45.2, 19.8)]),
    (1.05, 1.60, [(44.0, 34.5), (48.5, 32.6), (51.5, 30.5), (54.0, 28.9), (57.5, 27.8), (61.0, 27.0), (66.0, 26.6)]),
    (1.20, 2.20, [(39.0, 15.4), (38.6, 12.0), (39.4, 9.0)]),
    (0.60, 0.80, [(33.0, 28.3), (34.2, 25.5), (35.4, 23.0), (36.6, 20.5), (37.6, 18.0)]),
    (0.70, 0.55, [(33.6, 28.9), (34.2, 28.3)]),
]
mountain = np.zeros((H, W), np.float32)
for height, width, line in ranges:
    mountain = np.maximum(mountain, height * warped(chain(line, width)))
plateau = 0.24 * patch(43.0, 23.0, 5.2, 5.2) + 0.16 * patch(36.0, 31.5, 4, 3)
ridges, rough = noise(58, 6, 0.62, True), noise(20, 5, 0.65, True)
height = plateau + mountain * (0.22 + 0.9 * ridges + 0.25 * rough) + 0.045 * rough * (0.35 + plateau) + 0.02 * noise(90, 5)

sand = np.clip(
    1.25 * warped(patch(50.3, 20.0, 5.0, 2.55, 0.28)) + 1.15 * warped(patch(41.0, 28.55, 2.1, 0.75, 0.1))
    + 0.95 * warped(chain([(43.3, 28.5), (45.6, 27.5), (47.3, 25.6), (48.2, 23.6), (48.4, 21.6)], 0.34))
    + 0.8 * warped(patch(58.4, 21.3, 0.7, 1.3, 0)) + 0.5 * warped(patch(45.4, 17.2, 1.4, 0.8)), 0, 1)
sand *= 1 - smooth(mountain, 0.18, 0.45)
# Dunes stand across the wind, in long chains.
phase = (xx * 0.42 + yy * 0.9 + 30 * noise(70, 5)) / 6.5
dunes = (0.5 + 0.5 * np.sin(phase * 2)) ** 1.6 * (0.55 + 0.45 * noise(36, 3))
wide = (0.5 + 0.5 * np.sin((xx * 0.55 + yy * 0.84 + 60 * noise(140, 3)) / 15)) ** 2
height += sand * (0.034 * dunes + 0.030 * wide)
height *= smooth(inland, 0, 16) * 0.9 + 0.1


def shade(z, strength, azimuth=315, altitude=42):
    gy, gx = np.gradient(z * strength)
    slope = np.arctan(np.hypot(gx, gy))
    aspect = np.arctan2(-gx, gy)
    az, al = np.radians(360 - azimuth + 90), np.radians(altitude)
    return np.clip(np.sin(al) * np.cos(slope) + np.cos(al) * np.sin(slope) * np.cos(az - np.pi / 2 - aspect), 0, 1)


light = 0.66 * shade(nd.gaussian_filter(height, 0.55), 36) + 0.34 * shade(nd.gaussian_filter(height, 4), 70)
light /= np.median(light[land])

# ── Color ──────────────────────────────────────────────────────────────────────────────────────
rgb = lambda s: np.array([int(s[i:i + 2], 16) for i in (0, 2, 4)], np.float32) / 255


def mix(base, color, amount):
    return base + (color - base) * np.clip(amount, 0, 1)[..., None]


patches, grain = noise(110, 5), noise(9, 3)
ground = np.broadcast_to(rgb("b08a5c"), (H, W, 3)).copy()
ground = mix(ground, rgb("9a7248"), smooth(patches, -0.1, 0.5) * 0.8)
ground = mix(ground, rgb("c7a574"), smooth(-patches, 0.0, 0.5) * 0.7)
ground = mix(ground, rgb("c98f4e"), sand * 0.95)
ground = mix(ground, rgb("dba866"), sand * dunes * 0.55)
ground = mix(ground, rgb("7d5a3d"), smooth(mountain * (0.5 + ridges), 0.18, 0.62) * 0.85)
ground = mix(ground, rgb("5f4634"), smooth(mountain * ridges, 0.42, 0.85) * 0.6)
# Old lava along the western mountains.
lava = sum(warped(patch(*p)) for p in [(39.9, 25.2, 0.55, 0.8), (40.9, 23.1, 0.5, 0.8), (37.5, 27.6, 0.4, 0.5), (38.9, 31.6, 1.0, 0.7), (41.6, 21.9, 0.4, 0.3), (44.6, 16.6, 0.25, 0.25)])
ground = mix(ground, rgb("41342c"), smooth(lava * (0.55 + 0.9 * rough) + 0.5 * noise(34, 5), 0.42, 0.85) * 0.72)
# Green: the rainy south-west, the monsoon coast, rivers, oases.
green = (
    0.75 * warped(chain([(42.0, 19.2), (43.0, 17.4), (43.7, 15.6), (44.0, 13.9)], 0.42)) + 0.6 * warped(chain([(53.6, 17.05), (54.7, 17.1)], 0.16))
    + 0.95 * warped(chain([(42.0, 34.0), (44.3, 32.3), (46.2, 31.2), (47.9, 30.4)], 0.33)) + 0.8 * warped(chain([(45.0, 34.0), (46.4, 32.4), (47.5, 31.0)], 0.28))
    + 0.8 * warped(chain([(31.2, 31.0), (31.2, 29.0), (30.9, 27.6), (32.2, 26.2), (32.9, 24.6), (32.4, 22.8), (30.9, 21.0), (30.9, 19.2), (32.9, 18.3), (33.4, 16.8), (32.7, 15.2), (33.4, 13.2), (34.4, 11.0)], 0.07))
    + 0.5 * warped(patch(37.0, 12.0, 3.2, 2.2)) + 0.4 * warped(chain([(35.5, 32.5), (35.6, 31.0)], 0.3)) + 0.45 * warped(chain([(56.7, 24.2), (57.6, 23.7)], 0.12))
    + 0.7 * patch(49.6, 25.35, 0.22, 0.28) + 0.35 * warped(patch(44.1, 26.3, 0.6, 0.3)) + 0.3 * warped(chain([(47.6, 15.9), (49.0, 16.0), (50.3, 15.9)], 0.09)))
ground = mix(ground, rgb("5d6233"), smooth(green + 0.35 * noise(18, 4), 0.25, 0.95) * 0.85)
# Dry valleys run down from the heights.
wadis = smooth(noise(70, 6, 0.5, True), 0.74, 0.88) * smooth(mountain + plateau, 0.06, 0.3) * (1 - sand)
ground = mix(ground, rgb("d6b98a"), wadis * 0.42)
ground *= (0.97 + 0.07 * grain + 0.05 * (rough - 0.5))[..., None]
ground *= np.clip(0.36 + 0.66 * light, 0.25, 1.5)[..., None]
ground = mix(ground, rgb("e0c796"), (1 - smooth(inland, 0, 5)) * 0.35)

depth = smooth(offshore + 10 * noise(60, 4), 2, 190)
shelf = np.exp(-offshore / 9)
sea = mix(np.broadcast_to(rgb("2b6a70"), (H, W, 3)).copy(), rgb("123a4c"), smooth(depth, 0.0, 0.45))
sea = mix(sea, rgb("0a2435"), smooth(depth, 0.35, 1.0))
sea = mix(sea, rgb("5d9f93"), shelf * (0.55 + 0.35 * noise(20, 4)))
waves = noise(13, 4)
sea *= (1 + 0.035 * waves + 0.05 * noise(200, 3))[..., None]

picture = sea + (ground - sea) * cover[..., None]
# Beyond Arabia the land lies in the shade, so that the eye stays on the board.
bounds = [(34.9, 29.35), (34.85, 30.6), (35.45, 31.6), (37.2, 31.75), (39.3, 31.9), (42.2, 31.25), (44.6, 30.75), (46.6, 30.2), (48.2, 29.95), (49.3, 29.2), (50.4, 27.6), (52.0, 26.0), (54.2, 25.9), (56.05, 26.5),
          (56.75, 26.35), (57.1, 25.2), (59.0, 24.0), (61.0, 22.4), (59.5, 19.6), (57.0, 16.8), (53.0, 15.2), (48.0, 13.2), (45.0, 12.2), (43.45, 12.45), (43.2, 12.9), (42.2, 15.4), (40.8, 17.6), (38.6, 20.6), (36.5, 24.4), (34.6, 27.75)]
frame = Image.new("L", (W, H), 0)
ImageDraw.Draw(frame).polygon([pixel(*p) for p in bounds], fill=255)
# The line through the northern desert was drawn with a ruler. Nobody in this story owned one.
free = smooth(LON, 36.0, 38.0) * smooth(LAT, 29.0, 30.5) * smooth(48.4 - LON, 0, 1.5)
board = (nd.map_coordinates(np.asarray(frame, np.float32), [yy + warp_y * free, xx + warp_x * free], order=1) > 127) & land
pieces = label(board)
board = pieces == np.bincount(pieces[pieces > 0]).argmax()
far = nd.distance_transform_edt(~board)
outside = land & ~board
picture = mix(picture, picture.mean(axis=2, keepdims=True) * rgb("8f9aa0") * 0.95, np.where(outside, 0.62 * smooth(far, 0, 26), 0))
vignette = np.clip(1.06 - 0.5 * (((xx / W - 0.5) * 1.55) ** 2 + ((yy / H - 0.5) * 1.5) ** 2), 0.3, 1)
picture = np.clip(picture * vignette[..., None], 0, 1)
picture = np.clip(picture + (picture - nd.gaussian_filter(picture, (1.1, 1.1, 0))) * 0.8, 0, 1)
image = Image.fromarray((picture * 255).astype(np.uint8))

# ── Borders ────────────────────────────────────────────────────────────────────────────────────
regions = json.loads((ROOT / "data/conquest.json").read_text())["regions"]
# The same bend for every region, or borders would not meet. Mountains and deserts keep neighbours further apart.
bend_x, bend_y = noise(120, 5) * 46, noise(120, 5) * 46
owner = np.stack([np.hypot(xx + bend_x - pixel(*r["at"])[0], yy + bend_y - pixel(*r["at"])[1]) for r in regions]).argmin(axis=0)
shapes = {}
for i, region in enumerate(regions):
    mine = label((owner == i) & board)
    x, y = (round(v) for v in pixel(*region["at"]))
    at = mine[y, x]
    if at == 0:
        sys.exit(f"{region['key']} lies in the sea at {x} {y}")
    shapes[region["key"]] = mine == at
# Scraps that the bend has cut off go to whoever surrounds them.
loose = board & ~np.any(list(shapes.values()), axis=0)
_, (ny, nx) = nd.distance_transform_edt(~np.any(list(shapes.values()), axis=0), return_indices=True)
ids = np.full((H, W), -1)
for i, shape in enumerate(shapes.values()):
    ids[shape] = i
ids[loose] = ids[ny[loose], nx[loose]]
paths = {}
for i, region in enumerate(regions):
    outline = []
    for ring in find_contours(np.pad(nd.gaussian_filter((ids == i).astype(np.float32), 1.2), 1), 0.5):
        ring = approximate_polygon(ring, 0.7)
        if len(ring) < 8 or np.ptp(ring[:, 0]) * np.ptp(ring[:, 1]) < 250:
            continue
        outline.append("M" + "L".join(f"{x - 1:.0f} {y - 1:.0f}" for y, x in ring[:-1]) + "Z")
    x, y = pixel(*region["at"])
    paths[region["key"]] = {"at": [round(x), round(y)], "path": "".join(outline)}

(ROOT / "client/public/conquest").mkdir(exist_ok=True)
image.save(ROOT / "client/public/conquest/arabia.webp", quality=84, method=6)
(ROOT / "client/src/conquest/borders.json").write_text(json.dumps({"size": [W, H], "regions": paths}, separators=(",", ":")) + "\n")
if "--preview" in sys.argv:
    preview = image.convert("RGBA")
    pen = ImageDraw.Draw(preview)
    for one in paths.values():
        for ring in one["path"].split("M")[1:]:
            points = [tuple(float(v) for v in p.split()) for p in ring[:-1].split("L")]
            pen.line(points + points[:1], fill=(255, 220, 120, 255), width=2)
        x, y = one["at"]
        pen.ellipse([x - 7, y - 7, x + 7, y + 7], fill=(200, 40, 30, 255))
    preview.convert("RGB").save(sys.argv[sys.argv.index("--preview") + 1])
