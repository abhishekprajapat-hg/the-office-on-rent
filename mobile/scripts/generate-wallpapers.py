"""Render native wallpaper bitmaps from the mobile theme's CSS radial stops.

Run from the repository root: python mobile/scripts/generate-wallpapers.py
Requires Pillow and NumPy. The app uses the generated PNGs at runtime.
"""

import json
import math
import subprocess
from pathlib import Path

import numpy as np
from PIL import Image


ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "assets" / "wallpapers"
WIDTH, HEIGHT = 512, 1024
ACCENTS = ("classic", "emerald", "violet", "ocean", "sunset", "berry", "graphite")


def palette(scheme, accent):
    script = (
        'import { wallFor } from "./src/theme/accents.ts"; '
        f'console.log(JSON.stringify(wallFor("{scheme}", "{accent}")))'
    )
    result = subprocess.check_output(
        ["node", "--experimental-strip-types", "--no-warnings", "--input-type=module", "-e", script],
        cwd=ROOT,
        text=True,
    )
    return json.loads(result)


def render(scheme, accent):
    theme = palette(scheme, accent)
    base = theme["wallBase"]
    image = np.empty((HEIGHT, WIDTH, 3), dtype=np.float32)
    image[:] = [int(base[i : i + 2], 16) for i in (1, 3, 5)]
    x = np.arange(WIDTH, dtype=np.float32)[None, :] / WIDTH
    y = np.arange(HEIGHT, dtype=np.float32)[:, None] / HEIGHT

    # CSS paints the first radial gradient on top.
    for blob in reversed(theme["wallBlobs"]):
        rx = blob["r"] * math.sqrt(2) * max(blob["x"], 1 - blob["x"])
        ry = blob["r"] * math.sqrt(2) * max(blob["y"], 1 - blob["y"])
        distance = np.sqrt(((x - blob["x"]) / rx) ** 2 + ((y - blob["y"]) / ry) ** 2)
        parts = blob["color"].removeprefix("rgba(").removesuffix(")").split(",")
        color = np.array([float(v) for v in parts[:3]], dtype=np.float32)
        alpha = np.clip(1 - distance, 0, 1) * float(parts[3])
        image = color * alpha[..., None] + image * (1 - alpha[..., None])

    OUT.mkdir(parents=True, exist_ok=True)
    Image.fromarray(np.uint8(np.clip(np.rint(image), 0, 255)), "RGB").save(
        OUT / f"{scheme}-{accent}.png", optimize=True
    )


if __name__ == "__main__":
    for scheme_name in ("light", "dark"):
        for accent_name in ACCENTS:
            render(scheme_name, accent_name)
