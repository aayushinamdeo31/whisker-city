#!/usr/bin/env python3
"""
Whisker City - asset preparation.

The delivered art is 1600x1600 JPEG data saved with a .png extension: it has a baked
black background (no alpha) and a sparkle watermark in the bottom-right corner.
This script produces real transparent, web-sized RGBA PNGs in public/game-assets/.
Originals in public/assets/ are never modified.

    python3 -m venv .venv && .venv/bin/pip install pillow numpy scipy
    .venv/bin/python scripts/prepare_assets.py
"""
from __future__ import annotations

import json
from pathlib import Path

import numpy as np
from PIL import Image, ImageFilter
from scipy import ndimage as ndi

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "public" / "assets"
OUT = ROOT / "public" / "game-assets"

BG_THRESH = 34          # max(R,G,B) below this counts as background
SPARKLE_BOX = (1440, 1440, 1600, 1600)  # x0,y0,x1,y1 of the watermark region (1600px images)


def load_rgb(path: Path) -> np.ndarray:
    return np.asarray(Image.open(path).convert("RGB")).astype(np.int16)


def sparkle_mask(a: np.ndarray) -> np.ndarray:
    """Grey, low-saturation pixels inside the watermark box."""
    h, w, _ = a.shape
    sx = w / 1600.0
    x0, y0, x1, y1 = [int(v * sx) for v in SPARKLE_BOX]
    box = np.zeros((h, w), bool)
    box[y0:y1, x0:x1] = True
    sat = a.max(axis=2) - a.min(axis=2)
    grey = (sat < 22) & (a.max(axis=2) > 60)
    return box & grey


def cutout(a: np.ndarray, remove_sparkle: bool = True) -> np.ndarray:
    """Return RGBA uint8 with the border-connected black background removed."""
    h, w, _ = a.shape
    a = a.copy()
    if remove_sparkle:
        sp = ndi.binary_dilation(sparkle_mask(a), iterations=3)
        a[sp] = 0
    dark = a.max(axis=2) < BG_THRESH
    lab, _ = ndi.label(dark)
    border = np.unique(np.concatenate([lab[0], lab[-1], lab[:, 0], lab[:, -1]]))
    border = border[border != 0]
    bg = np.isin(lab, border)
    fg = ~bg
    # drop tiny stray specks (JPEG noise) but keep thin whiskers attached to the body
    flab, fn = ndi.label(fg, structure=np.ones((3, 3)))
    if fn > 1:
        sizes = ndi.sum(fg, flab, index=np.arange(1, fn + 1))
        keep = np.where(sizes >= max(60, sizes.max() * 0.002))[0] + 1
        fg = np.isin(flab, keep)
    fg = ndi.binary_opening(fg, iterations=1) | ndi.binary_erosion(fg, iterations=1)
    fg = ndi.binary_fill_holes(fg) | fg
    alpha = Image.fromarray((fg * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(0.9))
    alpha = np.asarray(alpha).astype(np.float32)
    alpha = np.clip((alpha - 60) * (255.0 / 150.0), 0, 255)
    out = np.dstack([a.clip(0, 255).astype(np.uint8), alpha.astype(np.uint8)])
    return out


def crop_to_content(rgba: np.ndarray, pad: int = 6) -> np.ndarray:
    ys, xs = np.where(rgba[..., 3] > 8)
    y0, y1 = max(ys.min() - pad, 0), min(ys.max() + pad + 1, rgba.shape[0])
    x0, x1 = max(xs.min() - pad, 0), min(xs.max() + pad + 1, rgba.shape[1])
    return rgba[y0:y1, x0:x1]


def save_resized(rgba: np.ndarray, dest: Path, max_side: int) -> tuple[int, int]:
    im = Image.fromarray(rgba, "RGBA")
    scale = max_side / max(im.size)
    if scale < 1:
        im = im.resize((round(im.width * scale), round(im.height * scale)), Image.LANCZOS)
    dest.parent.mkdir(parents=True, exist_ok=True)
    im.save(dest, optimize=True)
    return im.size


# ----------------------------------------------------------------------------
# sprites
# ----------------------------------------------------------------------------
SPRITE_SETS = {
    # source dir (as shipped, typos included)  ->  clean output dir
    "sprites/cat": "sprites/cat",
    "sprites/npcs_veicles": "sprites/npcs_vehicles",
    "sprites/world_colectibles": "sprites/world_collectibles",
}
MAX_SIDE = {"building_fish_diner": 768, "building_paw_store": 768}


def process_sprites(report: dict) -> None:
    for src_dir, out_dir in SPRITE_SETS.items():
        for f in sorted((SRC / src_dir).glob("*.png")):
            rgba = crop_to_content(cutout(load_rgb(f)))
            size = save_resized(rgba, OUT / out_dir / f.name, MAX_SIDE.get(f.stem, 512))
            report[f"{out_dir}/{f.name}"] = {"w": size[0], "h": size[1]}
            print("sprite", out_dir, f.name, size)


# ----------------------------------------------------------------------------
# road tiles: keep opaque, patch the watermark with nearest clean colour
# ----------------------------------------------------------------------------
def process_roads(report: dict) -> None:
    for f in sorted((SRC / "texture" / "roads").glob("*.png")):
        a = load_rgb(f)
        sp = ndi.binary_dilation(sparkle_mask(a), iterations=6)
        idx = ndi.distance_transform_edt(sp, return_distances=False, return_indices=True)
        fixed = a[tuple(idx)]
        a = np.where(sp[..., None], fixed, a).astype(np.uint8)
        im = Image.fromarray(a, "RGB")
        # soften the patch a little
        blur = im.filter(ImageFilter.GaussianBlur(5))
        m = Image.fromarray((ndi.binary_dilation(sp, iterations=4) * 255).astype(np.uint8)).filter(
            ImageFilter.GaussianBlur(3)
        )
        im = Image.composite(blur, im, m)
        im = im.resize((512, 512), Image.LANCZOS)
        dest = OUT / "textures" / "roads" / f.name
        dest.parent.mkdir(parents=True, exist_ok=True)
        im.save(dest, optimize=True)
        report[f"textures/roads/{f.name}"] = {"w": 512, "h": 512}
        print("road", f.name)


# ----------------------------------------------------------------------------
# HUD atlas: locate regions programmatically, write each as its own PNG
# ----------------------------------------------------------------------------
def process_hud(report: dict) -> None:
    a = load_rgb(SRC / "ui" / "hud_atlas.png")
    # wipe the watermark (colour rule keeps the blue-tinted fish counter intact)
    rgba = cutout(a, remove_sparkle=True)
    mask = rgba[..., 3] > 20

    def components(dilate: int, y_range=None):
        m = ndi.binary_dilation(mask, iterations=dilate)
        if y_range:
            clip = np.zeros_like(m)
            clip[y_range[0] : y_range[1]] = True
            m &= clip
        lab, n = ndi.label(m)
        out = []
        for sl in ndi.find_objects(lab):
            h = sl[0].stop - sl[0].start
            w = sl[1].stop - sl[1].start
            if h * w > 4000:
                out.append((sl[1].start, sl[0].start, sl[1].stop, sl[0].stop))
        return sorted(out)

    def save(name: str, box, max_side: int, hole=None, tight=True):
        x0, y0, x1, y1 = box
        piece = rgba[y0:y1, x0:x1].copy()
        if hole is not None:  # (cx, cy, r) in atlas coords: punch a transparent window
            cx, cy, r = hole
            yy, xx = np.mgrid[y0:y1, x0:x1]
            piece[((xx - cx) ** 2 + (yy - cy) ** 2) < r * r, 3] = 0
        if tight:
            piece = crop_to_content(piece, pad=2)
        size = save_resized(piece, OUT / "ui" / name, max_side)
        report[f"ui/{name}"] = {"w": size[0], "h": size[1], "atlas": [x0, y0, x1, y1]}
        print("hud", name, size, box)

    # stars: split the top strip into columns wherever bright pixels have a gap
    bright = (a[:360].max(axis=2) > 150)
    cols = bright.any(axis=0)
    stars, start = [], None
    for x, on in enumerate(list(cols) + [False]):
        if on and start is None:
            start = x
        elif not on and start is not None:
            if x - start > 120:
                ys = np.where(bright[:, start:x].any(axis=1))[0]
                stars.append((start, int(ys.min()), x, int(ys.max()) + 1))
            start = None
    assert len(stars) == 5, f"expected 5 stars, found {stars}"
    save("hud_star.png", stars[2], 128)

    # minimap bezel: biggest component in the middle band
    bezel = max(components(6, (380, 1200)), key=lambda b: (b[2] - b[0]) * (b[3] - b[1]))
    cx = (bezel[0] + bezel[2]) // 2
    ring_cy = (bezel[1] + bezel[3]) // 2 + 36
    save("hud_minimap_bezel.png", bezel, 512, hole=(cx, ring_cy, MINIMAP_HOLE_R), tight=False)
    bw, bh = bezel[2] - bezel[0], bezel[3] - bezel[1]
    # hole centre / radius as fractions of the output image (survives resizing)
    report["ui/minimap_geometry"] = {
        "cx": (cx - bezel[0]) / bw,
        "cy": (ring_cy - bezel[1]) / bh,
        "r": MINIMAP_HOLE_R / bw,
    }

    # heart / lightning icons are the left ends of the two bars
    low = components(3, (1230, 1560))
    heart = next(b for b in low if b[1] < 1300 and b[0] > 380 and b[0] < 450)
    bolt = next(b for b in low if b[1] > 1380 and b[0] > 400 and b[0] < 460)
    save("hud_heart.png", (heart[0], heart[1], 548, heart[3]), 128)
    save("hud_bolt.png", (bolt[0], bolt[1], 535, bolt[3]), 128)
    bone = next(b for b in low if b[0] < 200)
    fishc = next(b for b in low if b[0] > 1200)
    save("hud_bone_counter.png", bone, 256)
    save("hud_fish_counter.png", fishc, 256)


MINIMAP_HOLE_R = 294


def main() -> None:
    report: dict = {}
    process_sprites(report)
    process_roads(report)
    process_hud(report)
    OUT.mkdir(parents=True, exist_ok=True)
    (OUT / "asset_report.json").write_text(json.dumps(report, indent=2))
    print("done ->", OUT)


if __name__ == "__main__":
    main()
