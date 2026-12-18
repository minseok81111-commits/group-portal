#!/usr/bin/env python3
"""휴먼TSS 시설·안전 포털 — 홈 화면 아이콘 생성기 (공식 HS2 로고).

scripts/source-logo.jpg (휴먼TSS 공식 로고 원본: 왼쪽 파란 그라데이션 H 마크 + 오른쪽 'HS2 사업팀')
에서 H 마크만 잘라 흰 바탕 정사각형 앱 아이콘으로 만든다.
  - H 마크 아래에 작고 깔끔하게 HS2 문구 (원본 로고 문구 색 계열)
  - 마스커블 안전영역(가운데 80% 원) 안에 마크·문구가 모두 들어가게 배치

public/icons/icon-192.png / icon-512.png / apple-touch-icon.png 와
public/favicon.png 를 만든다.

사용법: python3 scripts/make-icons.py
"""
import os
from PIL import Image, ImageDraw, ImageFont
import numpy as np

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(HERE, "public", "icons")
SOURCE = os.path.join(HERE, "scripts", "source-logo.jpg")
S = 1024  # 원본 크기 (줄여서 512/192/180/32 생성)

# 원본 로고(2000x2000)에서 H 마크 영역 (파란 픽셀 경계: x 259~690, y 768~1227)
MARK_BOX = (259, 768, 691, 1228)
MARK_HEIGHT = 520      # 1024 캔버스에서의 마크 높이
MARK_TOP = 178         # 마크 위쪽 여백
TEXT = "HS2"
TEXT_SIZE = 110
TEXT_GAP = 18          # 글자 사이 자간
TEXT_COLOR = (90, 94, 102)


def font(size):
    for path in (
        "/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf",
        "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
        "/usr/share/fonts/TTF/DejaVuSans-Bold.ttf",
    ):
        if os.path.exists(path):
            return ImageFont.truetype(path, size)
    return ImageFont.load_default()


def load_mark():
    """원본 로고에서 H 마크를 잘라 JPEG 잔얼룩을 정리한다."""
    src = Image.open(SOURCE).convert("RGB")
    a = np.asarray(src).astype(np.int16)
    mx = a.max(axis=2)
    mn = a.min(axis=2)
    # 흰 배경에 가까운 픽셀(JPEG 노이즈)은 순백으로
    near_white = (mn > 242) & ((mx - mn) < 16)
    a[near_white] = 255
    clean = Image.fromarray(a.astype(np.uint8))
    return clean.crop(MARK_BOX)


def build():
    mark = load_mark()
    img = Image.new("RGB", (S, S), (255, 255, 255))

    # H 마크: 비율 유지, 가로 가운데
    mh = MARK_HEIGHT
    mw = round(mark.width * mh / mark.height)
    m = mark.resize((mw, mh), Image.LANCZOS)
    img.paste(m, ((S - mw) // 2, MARK_TOP))

    # HS2 문구: 자간을 살짝 넣어 가로 가운데
    d = ImageDraw.Draw(img)
    f = font(TEXT_SIZE)
    widths = [d.textlength(c, font=f) for c in TEXT]
    total = sum(widths) + TEXT_GAP * (len(TEXT) - 1)
    bb = d.textbbox((0, 0), TEXT, font=f)
    ty = MARK_TOP + mh + 60 - bb[1]
    tx = (S - total) / 2
    for c, w in zip(TEXT, widths):
        d.text((tx, ty), c, font=f, fill=TEXT_COLOR)
        tx += w + TEXT_GAP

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


if __name__ == "__main__":
    build()
