#!/usr/bin/env python3
"""로그인/홈 히어로 사진 위치만 빠르게 확인하는 스크립트 (반복 확인용)."""
import sys
from playwright.sync_api import sync_playwright

BASE = sys.argv[1]
OUT = sys.argv[2]
PICS = ["hero-3d-team-portrait", "hero-3d-couple-portrait", "hero-3d-scanner-portrait", "hero-3d-lobby-portrait"]

with sync_playwright() as p:
    b = p.chromium.launch()
    for name, vp in (("mobile", {"width": 390, "height": 844}), ("desktop", {"width": 1280, "height": 800})):
        ctx = b.new_context(viewport=vp, device_scale_factor=2 if name == "mobile" else 1, color_scheme="dark")
        pg = ctx.new_page()
        pg.goto(f"{BASE}/#/login", wait_until="networkidle")
        for pic in PICS:
            pg.evaluate("(s) => { loginBgShown = s; applyLoginBg(); }", f"images/{pic}.webp")
            pg.wait_for_timeout(900)
            # 로그인 화면 위쪽 히어로만 잘라 저장
            el = pg.query_selector(".login-hero")
            el.screenshot(path=f"{OUT}/check-login-{name}-{pic}.png")
            print("saved", f"check-login-{name}-{pic}.png")
        ctx.close()
    b.close()
