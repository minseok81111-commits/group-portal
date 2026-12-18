#!/usr/bin/env python3
"""휴먼TSS 시설·안전 포털 — 홈 화면 아이콘 생성기.

public/icons/icon-192.png / icon-512.png / apple-touch-icon.png 와
public/favicon.png 를 만든다.
(다크 네이비 바탕 + 앰버 방패 + 시안 포인트, 마스커블 안전영역 안에 그림)

사용법: python3 scripts/make-icons.py
"""
import math
import os
from PIL import Image, ImageDraw, ImageFont

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(HERE, "public", "icons")
S = 1024  # 원본 크기 (줄여서 512/192 생성)


def lerp(a, b, t):
    return tuple(round(a[i] + (b[i] - a[i]) * t) for i in range(3))


def font(size):
    for path in (
        "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
        "/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf",
        "/usr/share/fonts/TTF/DejaVuSans-Bold.ttf",
    ):
        if os.path.exists(path):
            return ImageFont.truetype(path, size)
    return ImageFont.load_default()


def shield_poly(cx, w, top_y, shoulder_y, bot_y):
    """방패(위는 평평한 어깨, 아래는 뾰족한) 다각형."""
    return [
        (cx, top_y),
        (cx + w / 2, shoulder_y),
        (cx + w / 2, shoulder_y + (bot_y - shoulder_y) * 0.42),
        (cx + w * 0.30, bot_y - (bot_y - shoulder_y) * 0.16),
        (cx, bot_y),
        (cx - w * 0.30, bot_y - (bot_y - shoulder_y) * 0.16),
        (cx - w / 2, shoulder_y + (bot_y - shoulder_y) * 0.42),
        (cx - w / 2, shoulder_y),
    ]


def inset_poly(poly, cx, cy, factor):
    return [(cx + (x - cx) * factor, cy + (y - cy) * factor) for x, y in poly]


def build():
    img = Image.new("RGB", (S, S), (5, 8, 15))
    d = ImageDraw.Draw(img)

    # 배경: 위는 살짝 밝은 남색, 아래는 니어블랙
    top, bottom = (19, 29, 49), (5, 8, 15)
    for y in range(S):
        d.line([(0, y), (S, y)], fill=lerp(top, bottom, (y / S) ** 0.9))

    # 은은한 앰버 빛 (오른쪽 위)
    glow = Image.new("RGB", (S, S), (0, 0, 0))
    gd = ImageDraw.Draw(glow)
    for r in range(560, 0, -8):
        a = (1 - r / 560) ** 2
        gd.ellipse([S * 0.70 - r, S * 0.12 - r, S * 0.70 + r, S * 0.12 + r],
                   fill=(int(46 * a), int(30 * a), int(10 * a)))
    img = Image.fromarray(
        __import__("numpy").clip(
            __import__("numpy").asarray(img, dtype="int16") + __import__("numpy").asarray(glow, dtype="int16"),
            0, 255).astype("uint8")
    ) if _has_numpy() else img

    d = ImageDraw.Draw(img)
    # 격자 (관제실 상황판 느낌) — 아주 옅게
    for i in range(0, S, 96):
        d.line([(i, 0), (i, S)], fill=(255, 255, 255, 6))
        d.line([(0, i), (S, i)], fill=(255, 255, 255, 6))

    # 방패: 마스커블 안전영역(중앙 80%) 안에 들어가게 그린다.
    cx, cy = S / 2, S / 2
    outer = shield_poly(cx, 470, 236, 306, 792)
    d.polygon(outer, fill=(255, 176, 46))
    inner = inset_poly(outer, cx, cy, 0.925)
    d.polygon(inner, fill=(12, 19, 33))

    # 방패 안쪽 위쪽 하이라이트 (아주 옅은 남색)
    d.polygon(inset_poly(outer, cx, cy, 0.90), fill=(15, 24, 41))

    # HS2 — 방패 안쪽 폭에 꽉 차게, 굵고 선명하게
    mark = "HS2"
    target_w = 470 * 0.925 * 0.84
    size = 240
    while size > 40:
        f = font(size)
        sw_ = max(3, round(size * 0.045))
        bb = d.textbbox((0, 0), mark, font=f, stroke_width=sw_)
        if bb[2] - bb[0] <= target_w:
            break
        size -= 2
    f_big = font(size)
    stroke = max(3, round(size * 0.045))
    bb = d.textbbox((0, 0), mark, font=f_big, stroke_width=stroke)
    tw, th = bb[2] - bb[0], bb[3] - bb[1]
    ty = 448
    tx, tyy = cx - tw / 2 - bb[0], ty - th / 2 - bb[1]
    # 살짝 아래로 그림자 → 어두운 방패 위에서도 또렷하게
    d.text((tx, tyy + max(4, round(size * 0.05))), mark, font=f_big,
           fill=(0, 0, 0), stroke_width=stroke, stroke_fill=(0, 0, 0))
    d.text((tx, tyy), mark, font=f_big, fill=(255, 176, 46),
           stroke_width=stroke, stroke_fill=(255, 176, 46))

    # HUMAN TSS — 작게, 회색
    f_small = font(46)
    sb = d.textbbox((0, 0), "HUMAN TSS", font=f_small)
    sw_, sh_ = sb[2] - sb[0], sb[3] - sb[1]
    d.text((cx - sw_ / 2 - sb[0], 566 - sh_ / 2 - sb[1]), "HUMAN TSS", font=f_small, fill=(150, 165, 190))

    # 시안 포인트 3개 (상태 신호)
    for i, x in enumerate((cx - 44, cx, cx + 44)):
        color = (74, 212, 230) if i != 1 else (61, 220, 151)
        d.ellipse([x - 8, 640 - 8, x + 8, 640 + 8], fill=color)

    os.makedirs(OUT, exist_ok=True)
    for sz in (512, 192):
        out = img.resize((sz, sz), Image.LANCZOS)
        path = os.path.join(OUT, f"icon-{sz}.png")
        out.save(path, "PNG", optimize=True)
        print(f"wrote {path} ({os.path.getsize(path):,} bytes)")

    apple = img.resize((180, 180), Image.LANCZOS)
    ap = os.path.join(OUT, "apple-touch-icon.png")
    apple.save(ap, "PNG", optimize=True)
    print(f"wrote {ap} ({os.path.getsize(ap):,} bytes)")

    fav = img.resize((32, 32), Image.LANCZOS)
    fp = os.path.join(HERE, "public", "favicon.png")
    fav.save(fp, "PNG", optimize=True)
    print(f"wrote {fp} ({os.path.getsize(fp):,} bytes)")


def _has_numpy():
    try:
        import numpy  # noqa: F401
        return True
    except Exception:
        return False


if __name__ == "__main__":
    build()
