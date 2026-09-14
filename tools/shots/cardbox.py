#!/usr/bin/env python3
"""Locate the dark studio card in a recorded frame, in pixel coordinates.

The page reports its own geometry through getBoundingClientRect, but the recorded
screencast frames come out offset from that (110px for the demo scenes, which is
exactly the window.scrollBy nudge the setup applies). Measuring the card in the
pixels sidesteps the discrepancy: the crop then matches what was captured.

The keyboard card and .split share the same top edge and height, so the card box
gives the vertical crop; the width comes from the split's own width.
"""
import sys
import numpy as np
from PIL import Image

path, split_w = sys.argv[1], int(sys.argv[2])

img = np.asarray(Image.open(path).convert("RGB")).astype(np.int16)
h, w, _ = img.shape

# Studio card fill is #0b1220 with a darker radial vignette at the edges.
dark = (img[:, :, 0] < 45) & (img[:, :, 1] < 55) & (img[:, :, 2] < 80)

# Only the left column: the right pane is light, and the eco card is further down.
col = dark[:, 80:min(760, w)]
rows = np.where(col.sum(axis=1) > 200)[0]
if not len(rows):
    sys.exit("no dark card rows found")
y0, y1 = int(rows[0]), int(rows[-1])

band = dark[y0 + 40:y1 - 40, :]
cols = np.where(band.sum(axis=0) > (y1 - y0 - 80) * 0.4)[0]
if not len(cols):
    sys.exit("no dark card columns found")
x0 = int(cols[0])

print(f"CARD {x0} {y0} {split_w} {y1 - y0 + 1}")
