#!/usr/bin/env python3
"""휴먼TSS 시설·안전 포털 — 홈 화면 아이콘 생성기 (공식 HS2사업팀 로고).

scripts/source-logo.jpg (휴먼TSS 공식 로고 원본: 왼쪽 파란 그라데이션 H 마크 + 오른쪽 'HS2 사업팀')
에서 H 마크만 잘라 흰 바탕 정사각형 앱 아이콘으로 만든다.
  - H 마크 아래에 'HS2사업팀' 문구 (원본 로고 문구 색 계열 · Pretendard Bold)
  - 문구는 마스커블 안전영역(가운데 80% 원)과 원형 런처 마스크 안에 모두 들어오도록 자동 맞춤
  - 폰트: scripts/fonts/Pretendard-Bold.ttf (없으면 시스템 한글 폰트로 폴백)

public/icons/icon-192.png / icon-512.png / apple-touch-icon.png 와
public/favicon.png 를 만든다.

사용법: python3 scripts/make-icons.py
"""
import math
import os
from PIL import Image, ImageDraw, ImageFont
import numpy as np

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(HERE, "public", "icons")
SOURCE = os.path.join(HERE, "scripts", "source-logo.jpg")
FONT_LOCAL = os.path.join(HERE, "scripts", "fonts", "Pretendard-Bold.ttf")
S = 1024  # 원본 크기 (줄여서 512/192/180/32 생성)

# 원본 로고(2000x2000)에서 H 마크 영역 (파란 픽셀 경계: x 259~690, y 768~1227)
MARK_BOX = (259, 768, 691, 1228)
MARK_HEIGHT = 430      # 1024 캔버스에서의 마크 높이
MARK_TOP = 170         # 마크 위쪽 여백
TEXT = "HS2사업팀"     # v35: 로고 아래 문구 'HS2' → 'HS2사업팀'
TEXT_SIZE_MAX = 96
TEXT_SIZE_MIN = 68
TEXT_MAX_WIDTH = 540   # 원형 마스커블 안전영역(지름 820) 안쪽으로 넉넉히 들어오는 폭
TEXT_TOP_GAP = 44      # 마크 아래 ~ 문구 위 여백
TEXT_COLOR = (84, 88, 96)


def font(size):
    for path in (
        FONT_LOCAL,
        "/workspace/tmp/banner/fonts/Pretendard-Bold.ttf",
        "/usr/share/fonts/pickle-hwp/NotoSansCJKkr-Regular.ttf",
        "/usr/share/fonts/truetype/nanum/NanumGothicBold.ttf",
        "/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf",
        "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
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


def text_metrics(d, f, text, tracking):
    """글자별로 자간(tracking)을 넣은 문구의 전체 폭과 상·하 경계."""
    widths = [d.textlength(c, font=f) for c in text]
    total = sum(widths) + tracking * (len(text) - 1)
    top, bottom = None, None
    x = 0.0
    for c, w in zip(text, widths):
        bb = d.textbbox((x, 0), c, font=f)
        top = bb[1] if top is None else min(top, bb[1])
        bottom = bb[3] if bottom is None else max(bottom, bb[3])
        x += w + tracking
    return total, top, bottom, widths


def fit_text(d):
    """안전영역 안에 들어오는 최대 글자 크기와 자간을 찾는다."""
    size = TEXT_SIZE_MAX
    while size >= TEXT_SIZE_MIN:
        f = font(size)
        tracking = round(size * 0.015)
        total, top, bottom, widths = text_metrics(d, f, TEXT, tracking)
        if total <= TEXT_MAX_WIDTH:
            return size, f, tracking, total, top, bottom, widths
        size -= 2
    f = font(TEXT_SIZE_MIN)
    tracking = 0
    total, top, bottom, widths = text_metrics(d, f, TEXT, tracking)
    return TEXT_SIZE_MIN, f, tracking, total, top, bottom, widths


def safe_circle_ok(top_y, bottom_y, width):
    """가운데 80% 마스커블 안전영역(반지름 410) 안에 문구가 모두 들어오는지."""
    cx, cy, r = S / 2, S / 2, S * 0.40
    half = width / 2
    for y in (top_y, bottom_y):
        dy = abs(y - cy)
        if dy >= r:
            return False
        chord_half = math.sqrt(r * r - dy * dy)
        if half > chord_half - 10:
            return False
    return True


def build():
    mark = load_mark()
    img = Image.new("RGB", (S, S), (255, 255, 255))
    d = ImageDraw.Draw(img)

    # H 마크: 비율 유지, 가로 가운데
    mh = MARK_HEIGHT
    mw = round(mark.width * mh / mark.height)
    m = mark.resize((mw, mh), Image.LANCZOS)
    img.paste(m, ((S - mw) // 2, MARK_TOP))

    # 'HS2사업팀' 문구: 자동 맞춤 크기·자간, 안전영역 안에 세로 배치
    size, f, tracking, total, top, bottom, widths = fit_text(d)
    text_top = MARK_TOP + mh + TEXT_TOP_GAP
    ty = text_top - top
    tx = (S - total) / 2
    for c, w in zip(TEXT, widths):
        d.text((tx, ty), c, font=f, fill=TEXT_COLOR)
        tx += w + tracking
    text_bottom = ty + bottom
    if not safe_circle_ok(text_top, text_bottom, total):
        raise SystemExit(f"문구가 마스커블 안전영역을 벗어납니다: width={total:.0f} top={text_top} bottom={text_bottom}")
    print(f"text '{TEXT}' size={size}px tracking={tracking}px width={total:.0f}px "
          f"y={text_top:.0f}~{text_bottom:.0f} (safe circle OK)")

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
