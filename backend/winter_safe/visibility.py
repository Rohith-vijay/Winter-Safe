"""Measure visibility from one phone photo of marker boards at known distances.

Physics (Koschmieder's law): fog scatters light, so a dark board's apparent
contrast against the sky/fog behind it falls exponentially with distance:

    C(d) = C0 * exp(-3.912 * d / V)

where V is the meteorological visibility (distance at which contrast drops to
2%). With boards at several distances we measure C(d) at each, compare to the
same board's contrast on a clear day (C0, taken once at setup), and fit V.

Why boards and not "AI looks at the picture": a model that guesses visibility
from a scene can be confidently wrong in new places. Boards give a physical
measurement whose error we can state. AI is used elsewhere (explaining the
decision), not to invent the number.

Board boxes are pixel rectangles [x0, y0, x1, y1] for the board and for a patch
of background right beside it. The phone sits on a fixed mark, so boxes are set
once during setup.
"""
from __future__ import annotations

import io
import math
from dataclasses import dataclass

import numpy as np

K = 3.912                  # -ln(0.02)
NOISE_FLOOR = 0.03         # contrast below this is treated as "board not visible"
MAX_REPORT_M = 2000        # beyond the farthest boards the photo cannot tell
C0_REL_ERR = 0.15          # day-to-day change in a board's clear-day contrast (light, dew, dirt)


@dataclass
class Board:
    distance_m: float
    box: tuple[int, int, int, int]
    background: tuple[int, int, int, int]
    clear_contrast: float  # C0 measured on a clear day


def luminance(img: np.ndarray) -> np.ndarray:
    img = img.astype(float)
    if img.ndim == 3:
        img = 0.2126 * img[..., 0] + 0.7152 * img[..., 1] + 0.0722 * img[..., 2]
    return img


def load_image(data: bytes) -> np.ndarray:
    from PIL import Image, ImageOps
    im = ImageOps.exif_transpose(Image.open(io.BytesIO(data))).convert("RGB")
    return np.asarray(im)


def contrast(lum: np.ndarray, box, background) -> float:
    x0, y0, x1, y1 = box
    bx0, by0, bx1, by1 = background
    b = float(np.median(lum[y0:y1, x0:x1]))
    s = float(np.median(lum[by0:by1, bx0:bx1]))
    return abs(s - b) / max(s, 1.0)


def estimate(lum: np.ndarray, boards: list[Board], n_boot: int = 300, seed: int = 0) -> dict:
    """Fit visibility from board contrasts. Returns estimate and an 80% range."""
    d = np.array([b.distance_m for b in boards])
    c = np.array([contrast(lum, b.box, b.background) for b in boards])
    c0 = np.array([b.clear_contrast for b in boards])
    ratio = np.clip(c / c0, 1e-6, 1.5)
    seen = c > NOISE_FLOOR
    per_board = [{"distance_m": float(x), "contrast": round(float(y), 3), "visible": bool(s)}
                 for x, y, s in zip(d, c, seen)]
    if seen.sum() == 0:
        # Even the nearest board is gone: visibility is below the distance where it would fade out.
        upper = float(d.min() * K / -math.log(NOISE_FLOOR / max(c0[d.argmin()], NOISE_FLOOR * 1.01)))
        return {"visibility_m": None, "range_m": [0.0, round(upper)], "below_m": round(upper),
                "method": "no board visible", "boards": per_board}
    # Fit -ln(ratio) = (K/V) * d through the origin, weighting near boards (higher signal) more.
    x, yv = d[seen], -np.log(ratio[seen])
    w = c[seen]

    def fit(xx, yy, ww):
        slope = float(np.sum(ww * xx * yy) / max(np.sum(ww * xx * xx), 1e-9))
        return K / slope if slope > 1e-6 else float("inf")

    v = fit(x, yv, w)
    rng = np.random.default_rng(seed)
    boots = []
    resid = yv - (K / v if math.isfinite(v) else 0) * x
    for _ in range(n_boot):  # residual bootstrap for an honest range
        # resample fit residuals AND the uncertainty in each board's clear-day contrast
        yy = (K / v if math.isfinite(v) else 0) * x + rng.choice(resid, len(resid)) + rng.normal(0, C0_REL_ERR, len(resid))
        boots.append(fit(x, yy, w))
    lo, hi = np.percentile(np.clip(boots, 0, MAX_REPORT_M), [10, 90])
    # A board that should be visible at V but is not caps the estimate.
    # A board that is NOT visible means C0*exp(-K*d/V) < floor, i.e. V < K*d / ln(C0/floor).
    hidden = np.where(~seen)[0]
    cap = None
    if hidden.size:
        j = hidden[np.argmin(d[hidden])]
        cap = float(d[j]) * K / math.log(max(c0[j] * (1 + C0_REL_ERR), NOISE_FLOOR * 1.5) / NOISE_FLOOR)
    vis = min(v, MAX_REPORT_M) if math.isfinite(v) else MAX_REPORT_M
    if cap is not None:
        vis, hi = min(vis, cap), min(hi, cap)
    lo, hi = min(lo, vis), max(hi, vis)
    return {"visibility_m": round(vis), "range_m": [round(float(lo)), round(float(hi))],
            "below_m": None, "method": f"fit over {int(seen.sum())} visible boards", "boards": per_board}


def calibrate(lum: np.ndarray, boards: list[dict]) -> list[Board]:
    """Clear-day photo -> boards with their reference contrast C0."""
    out = []
    for b in boards:
        c0 = contrast(lum, b["box"], b["background"])
        out.append(Board(float(b["distance_m"]), tuple(b["box"]), tuple(b["background"]), max(c0, 0.05)))
    return out
