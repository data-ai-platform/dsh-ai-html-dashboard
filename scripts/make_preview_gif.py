#!/usr/bin/env python3
"""Generate docs/preview.gif, the Domery plugin's animated detail illustration.

The artwork is text-free on purpose: the English and Chinese detail documents both
point at the same GIF, and the localized alt text carries the explanation. Run with
the bundled Python runtime (Pillow + numpy):

    python3 scripts/make_preview_gif.py
"""
from __future__ import annotations

import math
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw

W, H = 640, 300
SS = 3  # supersampling factor, downsampled to 640x300 at the end
TOTAL_MS = 3440
FRAME_MS = 80
OUT = Path(__file__).resolve().parent.parent / "docs" / "preview.gif"

WHITE = (255, 255, 255)
INK = (59, 130, 246)
INK_LIGHT = (147, 197, 253)
INK_PALE = (191, 219, 254)
TEAL = (15, 118, 110)
MINT = (34, 196, 184)
LINE = (219, 228, 240)
GRID = (240, 244, 249)
AXIS = (227, 235, 245)


def S(value: float) -> int:
    return int(round(value * SS))


def clamp(value: float) -> float:
    return 0.0 if value < 0.0 else 1.0 if value > 1.0 else value


def mix(a: tuple[int, int, int], b: tuple[int, int, int], t: float) -> tuple[int, int, int]:
    t = clamp(t)
    return tuple(int(round(a[i] + (b[i] - a[i]) * t)) for i in range(3))


def c(c_: tuple[int, ...] | None) -> tuple[int, ...] | None:
    if c_ is None:
        return None
    return c_ if len(c_) == 4 else (c_[0], c_[1], c_[2], 255)


def ease_out(t: float) -> float:
    t = clamp(t)
    return 1.0 - (1.0 - t) ** 3


def ease_out_back(t: float, overshoot: float = 1.70158) -> float:
    t = clamp(t) - 1.0
    return 1.0 + t * t * ((overshoot + 1.0) * t + overshoot)


def stage(t: float, start: float, duration: float) -> float:
    return clamp((t - start) / duration)


def rr(draw: ImageDraw.ImageDraw, x: float, y: float, w: float, h: float, r: float,
       fill: tuple[int, ...] | None = None, outline: tuple[int, ...] | None = None,
       width: float = 0) -> None:
    if w <= 0 or h <= 0:
        return
    radius = max(0.0, min(r, w / 2, h / 2))
    draw.rounded_rectangle(
        [S(x), S(y), S(x + w), S(y + h)],
        radius=S(radius), fill=c(fill), outline=c(outline),
        width=max(1, S(width)) if outline is not None else 0,
    )


def ellipse(draw: ImageDraw.ImageDraw, cx: float, cy: float, rx: float, ry: float | None = None,
            fill: tuple[int, ...] | None = None, outline: tuple[int, ...] | None = None,
            width: float = 0) -> None:
    if rx <= 0 or (ry is not None and ry <= 0):
        return
    ry = rx if ry is None else ry
    draw.ellipse(
        [S(cx - rx), S(cy - ry), S(cx + rx), S(cy + ry)],
        fill=c(fill), outline=c(outline),
        width=max(1, S(width)) if outline is not None else 0,
    )


def circle(draw: ImageDraw.ImageDraw, cx: float, cy: float, r: float,
           fill: tuple[int, ...] | None = None, outline: tuple[int, ...] | None = None,
           width: float = 0) -> None:
    ellipse(draw, cx, cy, r, r, fill=fill, outline=outline, width=width)


def stroke(draw: ImageDraw.ImageDraw, points: list[tuple[float, float]], fill: tuple[int, ...],
           width: float, round_caps: bool = False) -> None:
    if len(points) < 2:
        return
    scaled = [(S(x), S(y)) for x, y in points]
    px = max(1, S(width))
    draw.line(scaled, fill=c(fill), width=px, joint="curve")
    if round_caps:
        for x, y in (scaled[0], scaled[-1]):
            draw.ellipse([x - px / 2, y - px / 2, x + px / 2, y + px / 2], fill=c(fill))


def partial_line(points: list[tuple[float, float]], progress: float) -> tuple[list[tuple[float, float]], float]:
    """The front of a polyline at `progress`, plus the progress measured by length."""
    lengths = [math.dist(a, b) for a, b in zip(points, points[1:])]
    total = sum(lengths)
    if total <= 0:
        return [points[0]], 0.0
    target = clamp(progress) * total
    out = [points[0]]
    walked = 0.0
    for (a, b), length in zip(zip(points, points[1:]), lengths):
        if walked + length >= target:
            u = clamp((target - walked) / length) if length > 0 else 0.0
            out.append((a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u))
            return out, target
        out.append(b)
        walked += length
    return out, target


def bezier(p0: tuple[float, float], p1: tuple[float, float], p2: tuple[float, float], steps: int = 28) -> list[tuple[float, float]]:
    out = []
    for i in range(steps + 1):
        u = i / steps
        x = (1 - u) ** 2 * p0[0] + 2 * (1 - u) * u * p1[0] + u * u * p2[0]
        y = (1 - u) ** 2 * p0[1] + 2 * (1 - u) * u * p1[1] + u * u * p2[1]
        out.append((x, y))
    return out


def gradient_background() -> Image.Image:
    width, height = W * SS, H * SS
    xx = np.linspace(0.0, 1.0, width, dtype=np.float32)[None, :]
    yy = np.linspace(0.0, 1.0, height, dtype=np.float32)[:, None]
    t = (xx + yy) / 2.0
    start = np.array([237, 244, 255], dtype=np.float32)
    end = np.array([231, 248, 244], dtype=np.float32)
    rgb = start[None, None, :] * (1.0 - t[..., None]) + end[None, None, :] * t[..., None]
    return Image.fromarray(rgb.astype(np.uint8), "RGB").convert("RGBA")


def make_base() -> Image.Image:
    base = gradient_background()
    decoration = Image.new("RGBA", base.size, (0, 0, 0, 0))
    dd = ImageDraw.Draw(decoration)
    dd.ellipse([S(566 - 64), S(44 - 64), S(566 + 64), S(44 + 64)], fill=(219, 233, 255, 191))
    dd.ellipse([S(58 - 72), S(268 - 72), S(58 + 72), S(268 + 72)], fill=(216, 243, 236, 191))
    dd.ellipse([S(606 - 6), S(246 - 6), S(606 + 6), S(246 + 6)], fill=(34, 196, 184, 153))
    dd.ellipse([S(26 - 5), S(66 - 5), S(26 + 5), S(66 + 5)], fill=(96, 165, 250, 153))
    base = Image.alpha_composite(base, decoration)

    d = ImageDraw.Draw(base)

    # Chat card skeleton: header and the composer stay visible throughout the loop.
    rr(d, 36, 40, 336, 220, 18, fill=WHITE, outline=LINE, width=1.5)
    circle(d, 58, 60, 5, fill=INK)
    rr(d, 70, 56, 88, 6, 3, fill=(201, 214, 232))
    rr(d, 70, 68, 52, 5, 2.5, fill=(227, 235, 245))
    stroke(d, [(52, 82), (356, 82)], (238, 243, 250), 1)

    rr(d, 56, 234, 296, 20, 10, fill=(241, 245, 251))
    circle(d, 69, 244, 4.5, fill=(203, 216, 234))
    rr(d, 80, 241, 120, 6, 3, fill=(223, 232, 243))
    circle(d, 337, 244, 8, fill=INK)
    stroke(d, [(334.5, 240.5), (338, 244), (334.5, 247.5)], WHITE, 2, round_caps=True)
    return base


RESULT_BARS = [
    # (left x, center x, height, fill)
    (107, 120, 22, INK_PALE),
    (149, 162, 32, INK_LIGHT),
    (191, 204, 44, (96, 165, 250)),
    (233, 246, 36, INK),
    (275, 288, 48, INK),
]
FRONT_BARS = [
    # (left x, height, fill)
    (441, 20, INK_PALE),
    (469, 30, INK_LIGHT),
    (497, 24, (96, 165, 250)),
    (525, 38, INK),
]


def draw_result_card(d: ImageDraw.ImageDraw, t: float) -> None:
    cp = ease_out(stage(t, 320, 280))
    if cp <= 0:
        return
    offset = -6.0 * (1.0 - cp)
    y = 134 + offset

    rr(d, 56, y, 296, 92, 12,
       fill=mix(WHITE, (251, 253, 255), cp),
       outline=mix(WHITE, LINE, cp), width=1.5)
    rr(d, 70, y + 8, 64, 6, 3, fill=mix(WHITE, (201, 214, 232), cp))
    rr(d, 70, y + 19, 40, 5, 2.5, fill=mix(WHITE, (227, 235, 245), cp))

    # Chart scaffolding fades in with the card.
    for grid_y in (178, 192, 206):
        stroke(d, [(76, grid_y + offset), (332, grid_y + offset)], mix(WHITE, GRID, cp), 1)
    stroke(d, [(76, 216 + offset), (332, 216 + offset)], mix(WHITE, AXIS, cp), 1.5)

    # Bars grow one after another from the baseline.
    for i, (left, _center, height, fill) in enumerate(RESULT_BARS):
        p = ease_out(stage(t, 600 + i * 60, 450))
        if p <= 0:
            continue
        bar_h = height * p
        rr(d, left, 216 - bar_h, 26, bar_h, min(5, bar_h / 2), fill=fill)

    # The trend line draws over the bars, with its markers appearing as it passes.
    tp = ease_out(stage(t, 880, 480))
    if tp > 0:
        points = [(120, 194), (162, 184), (204, 172), (246, 180), (288, 168)]
        partial, target = partial_line(points, tp)
        stroke(d, partial, TEAL, 2.5, round_caps=True)
        walked = 0.0
        for i, (a, b) in enumerate(zip(points, points[1:])):
            if i == 0 and target >= 0:
                circle(d, points[0][0], points[0][1], 3.5, fill=WHITE, outline=TEAL, width=2)
            walked += math.dist(a, b)
            if target + 0.01 >= walked:
                circle(d, b[0], b[1], 3.5, fill=WHITE, outline=TEAL, width=2)

    # Completion badge.
    check_scale = max(0.0, min(1.12, ease_out_back(stage(t, 1300, 220))))
    if check_scale > 0.02:
        r = 9.0 * check_scale
        circle(d, 332, 148 + offset, r, fill=MINT)
        pts = [(332 - 0.42 * r, 148 + offset + 0.02 * r),
               (332 - 0.10 * r, 148 + offset + 0.34 * r),
               (332 + 0.46 * r, 148 + offset - 0.32 * r)]
        stroke(d, pts, WHITE, max(1.4, 2.4 * check_scale), round_caps=True)


def draw_arrow(d: ImageDraw.ImageDraw, t: float) -> None:
    p = ease_out(stage(t, 1100, 280))
    if p <= 0:
        return
    points = bezier((374, 178), (392, 176), (402, 136))
    partial, _ = partial_line(points, p)
    color = (122, 167, 230)
    stroke(d, partial, color, 2.2, round_caps=True)
    if len(partial) >= 2:
        a, b = partial[-2], partial[-1]
        angle = math.atan2(b[1] - a[1], b[0] - a[0])
        for delta in (0.55, -0.55):
            tip = (b[0] - 6.5 * math.cos(angle + delta), b[1] - 6.5 * math.sin(angle + delta))
            stroke(d, [b, tip], color, 2.2, round_caps=True)


def draw_slide_card(d: ImageDraw.ImageDraw, x: float, y: float) -> None:
    w, h = 176, 140
    rr(d, x, y, w, h, 10, fill=WHITE, outline=LINE, width=1.5)


def draw_star(d: ImageDraw.ImageDraw, cx: float, cy: float, radius: float, fill: tuple[int, int, int], p: float) -> None:
    if p <= 0:
        return
    scale = max(0.0, ease_out_back(p))
    if scale <= 0.04:
        return
    r = radius * scale
    points = []
    for i in range(8):
        angle = i * math.pi / 4 - math.pi / 2
        distance = r if i % 2 == 0 else r * 0.32
        points.append((S(cx + distance * math.cos(angle)), S(cy + distance * math.sin(angle))))
    d.polygon(points, fill=c(fill))


def draw_dynamic(t: float) -> Image.Image:
    layer = Image.new("RGBA", (W * SS, H * SS), (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)

    # User bubble slides in from the right; its colors fade from the card white.
    bp = ease_out(stage(t, 80, 240))
    if bp > 0:
        offset = 6.0 * (1.0 - bp)
        x = 198 + offset
        rr(d, x, 92, 152, 34, 14, fill=mix(WHITE, (234, 242, 255), bp))
        rr(d, x + 16, 103, 114, 6, 3, fill=mix(WHITE, (188, 211, 245), bp))
        rr(d, x + 16, 115, 76, 5, 2.5, fill=mix(WHITE, (215, 228, 247), bp))

    draw_result_card(d, t)
    draw_arrow(d, t)

    back2 = ease_out(stage(t, 1180, 300))
    back1 = ease_out(stage(t, 1300, 300))
    front = ease_out(stage(t, 1420, 340))
    if back2 > 0:
        draw_slide_card(d, 428 + 24 * (1 - back2), 88 + 6 * (1 - back2))
    if back1 > 0:
        draw_slide_card(d, 416 + 24 * (1 - back1), 76 + 6 * (1 - back1))
    if front > 0:
        # Slide contents are keyed to actual time once the front slide has settled.
        x = 404 + 24 * (1 - front)
        y = 64 + 6 * (1 - front)
        rr(d, x, y, 176, 140, 10, fill=WHITE, outline=LINE, width=1.5)
        if t > 1760:
            # The title, panel and text lines fade in first; bars grow afterwards.
            title = ease_out(stage(t, 1760, 280))
            if title > 0:
                rr(d, x + 16, y + 14, 82, 7, 3.5, fill=mix(WHITE, (201, 214, 232), title))
                rr(d, x + 16, y + 26, 52, 5, 2.5, fill=mix(WHITE, (227, 235, 245), title))
                rr(d, x + 16, y + 40, 144, 56, 8,
                   fill=mix(WHITE, (242, 247, 255), title), outline=mix(WHITE, LINE, title), width=1)
            for i, (left, height, fill) in enumerate(FRONT_BARS):
                bar_p = ease_out(stage(t, 1800 + i * 60, 400))
                if bar_p <= 0:
                    continue
                bar_h = height * bar_p
                rr(d, x + left - 404, y + 96 - bar_h, 18, bar_h, min(4, bar_h / 2), fill=fill)
            body = ease_out(stage(t, 1900, 280))
            if body > 0:
                rr(d, x + 16, y + 108, 112, 6, 3, fill=mix(WHITE, (213, 225, 240), body))
                rr(d, x + 16, y + 120, 84, 5, 2.5, fill=mix(WHITE, (231, 238, 247), body))
                rr(d, x + 16, y + 130, 96, 5, 2.5, fill=mix(WHITE, (231, 238, 247), body))

    for start, cx, cy, radius, color in (
        (2240, 590, 54, 9, INK),
        (2300, 388, 50, 7, (96, 165, 250)),
        (2360, 606, 174, 6, MINT),
        (2420, 392, 236, 5, INK_LIGHT),
    ):
        draw_star(d, cx, cy, radius, color, stage(t, start, 220))

    return layer


def fade_alpha(t: float) -> float:
    if t <= 2900:
        return 1.0
    return 1.0 - clamp((t - 2900) / 540)


def render_frame(base: Image.Image, t: float) -> Image.Image:
    layer = draw_dynamic(t)
    alpha = fade_alpha(t)
    if alpha <= 0:
        return base.convert("RGB").resize((W, H), Image.Resampling.LANCZOS)
    if alpha < 1:
        r, g, b, a = layer.split()
        a = a.point(lambda v: int(v * alpha))
        layer = Image.merge("RGBA", (r, g, b, a))
    frame = Image.alpha_composite(base, layer)
    return frame.convert("RGB").resize((W, H), Image.Resampling.LANCZOS)


def build() -> list[Image.Image]:
    base = make_base()
    frames = []
    for t in range(0, TOTAL_MS + 1, FRAME_MS):
        frames.append(render_frame(base, t))
    return frames


def main() -> None:
    frames = build()

    # One shared palette for every frame keeps flat areas steady and avoids shimmer.
    sample = Image.new("RGB", (W * 3, H), WHITE)
    for i, frame in enumerate((frames[0], frames[len(frames) * 3 // 5], frames[len(frames) * 4 // 5])):
        sample.paste(frame, (W * i, 0))
    palette = sample.quantize(colors=256, method=Image.Quantize.MEDIANCUT, dither=Image.Dither.NONE)
    indexed = [frame.quantize(palette=palette, dither=Image.Dither.NONE) for frame in frames]

    OUT.parent.mkdir(parents=True, exist_ok=True)
    indexed[0].save(
        OUT, save_all=True, append_images=indexed[1:],
        duration=FRAME_MS, loop=0, optimize=True, disposal=2,
    )
    print(f"wrote {OUT} ({OUT.stat().st_size} bytes, {len(indexed)} frames)")


if __name__ == "__main__":
    main()
