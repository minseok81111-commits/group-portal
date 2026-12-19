#!/usr/bin/env python3
"""HS2 포털 화면 확인용 스크린샷 (390×844 모바일 · 1280×800 데스크톱).

- 첫 로그인 개인정보 동의 게이트 (다크/라이트)
- 관리자 순회점검·이슈 화면의 엑셀(CSV) 받기 버튼 / 일반 계정 미노출
- 홈 히어로 4종 슬라이드(위아래 여백 없이 채워지는지) · 로그인 히어로 새 사진
사용: python3 scripts/shots-privacy-csv-hero.py http://127.0.0.1:3210 ../../downloads/group-portal-overview
"""
import sys
import time
from playwright.sync_api import sync_playwright

BASE = sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:3210"
OUT = sys.argv[2] if len(sys.argv) > 2 else "downloads/group-portal-overview"
ADMIN = ("kim.dh", "Tss-admin-2026!")
STAFF = ("ms.song", "Tss-user-2026!")


def shot(page, name):
    path = f"{OUT}/{name}.png"
    page.screenshot(path=path)
    print("saved", path)


def login(page, who):
    page.goto(f"{BASE}/#/login", wait_until="networkidle")
    page.wait_for_selector("#loginForm", state="visible")
    page.fill("#lgId", who[0])
    page.fill("#lgPw", who[1])
    page.click("#loginBtn")


def main():
    with sync_playwright() as p:
        browser = p.chromium.launch()
        # ---------------- 모바일 390×844 · 다크 ----------------
        ctx = browser.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2,
                                  color_scheme="dark", locale="ko-KR", is_mobile=True, has_touch=True)
        page = ctx.new_page()

        # 로그인 히어로 — 새로 보내 준 세로형 사진으로 고정해 확인
        page.goto(f"{BASE}/#/login", wait_until="networkidle")
        page.evaluate("loginBgShown = 'images/hero-3d-lobby-portrait.webp'; applyLoginBg();")
        page.wait_for_timeout(1200)
        shot(page, "mobile-login-dark-new-photo")

        # 첫 로그인 개인정보 동의 게이트 (관리자 계정은 아직 미동의 상태)
        login(page, ADMIN)
        page.wait_for_selector("#privGate", state="visible", timeout=15000)
        page.wait_for_timeout(3600)  # 환영 토스트가 사라진 뒤
        shot(page, "mobile-privacy-gate-dark")
        gate_metrics = page.evaluate("""() => {
          const c = document.querySelector('.pg-card').getBoundingClientRect();
          const b = document.querySelector('#pgGo');
          return {cardW: Math.round(c.width), cardH: Math.round(c.height),
                  btnDisabled: b.disabled, title: document.querySelector('.pg-title').textContent.trim()};
        }""")
        print("gate:", gate_metrics)

        # 동의 → 홈 (비밀번호 변경 필요 없음 → #/)
        page.click(".pg-check .pg-check-t")
        page.click("#pgGo")
        page.wait_for_selector("#app", state="visible", timeout=15000)
        page.wait_for_timeout(4200)  # 동의 토스트가 사라질 때까지 기다린 뒤 찍는다

        # 홈 히어로 4종 — 자동 순환을 잠시 멈추고 한 장씩 고정해 찍는다(크로스페이드 중간 방지)
        page.evaluate("stopHeroSlides()")
        for i in range(4):
            page.evaluate("""(idx) => {
              const slides = [...document.querySelectorAll('.home-hero .hero-slide')];
              const bgs = [...document.querySelectorAll('.home-hero .home-hero-bg')];
              slides.forEach((s, j) => { s.classList.toggle('is-active', j === idx); s.classList.remove('is-prev'); });
              bgs.forEach((b, j) => { b.classList.toggle('is-active', j === idx); b.classList.remove('is-prev'); });
            }""", i)
            page.wait_for_function("""(idx) => {
              const s = document.querySelectorAll('.home-hero .hero-slide')[idx];
              return s && s.complete && s.naturalWidth > 0;
            }""", arg=i, timeout=15000)
            page.wait_for_timeout(1100)
            info = page.evaluate("""() => {
              const hero = document.querySelector('.home-hero');
              const act = document.querySelector('.home-hero .hero-slide.is-active');
              const hr = hero.getBoundingClientRect();
              const ar = act.getBoundingClientRect();
              return {slide: act.getAttribute('src'), currentSrc: act.currentSrc.split('/').pop(),
                      heroW: Math.round(hr.width), heroH: Math.round(hr.height),
                      imgW: Math.round(ar.width), imgH: Math.round(ar.height),
                      fit: getComputedStyle(act).objectFit, pos: getComputedStyle(act).objectPosition};
            }""")
            print("hero", i + 1, info)
            shot(page, f"mobile-home-dark-{i + 1}")
        page.evaluate("startHeroSlides()")

        # 관리자 — 순회점검·이슈 엑셀(CSV) 버튼
        page.goto(f"{BASE}/#/patrol", wait_until="networkidle")
        page.wait_for_timeout(1200)
        shot(page, "mobile-patrol-admin-csv-dark")
        page.goto(f"{BASE}/#/issues", wait_until="networkidle")
        page.wait_for_timeout(1200)
        shot(page, "mobile-issues-admin-csv-dark")

        # 라이트 모드
        page.evaluate("setThemePref('light')")
        page.goto(f"{BASE}/#/", wait_until="networkidle")
        page.wait_for_timeout(1600)
        page.evaluate("setThemePref('light')")
        page.wait_for_timeout(600)
        shot(page, "mobile-home-light")
        page.wait_for_timeout(3400)  # 테마 전환 토스트가 사라진 뒤
        page.goto(f"{BASE}/#/patrol", wait_until="networkidle")
        page.wait_for_timeout(900)
        print("light theme:", page.evaluate("()=>document.documentElement.getAttribute('data-theme')"))
        shot(page, "mobile-patrol-admin-csv-light")
        page.goto(f"{BASE}/#/issues", wait_until="networkidle")
        page.wait_for_timeout(1000)
        shot(page, "mobile-issues-admin-csv-light")

        # 로그아웃 → 일반 계정: CSV 버튼 미노출 + 동의 게이트(라이트)
        page.evaluate("setThemePref('light')")
        page.click("#logoutBtn")
        page.wait_for_selector("#loginForm", state="visible", timeout=15000)
        login(page, STAFF)
        page.wait_for_selector("#privGate", state="visible", timeout=15000)
        page.wait_for_timeout(3600)  # 환영 토스트가 사라진 뒤
        shot(page, "mobile-privacy-gate-light")
        page.click(".pg-check .pg-check-t")
        page.click("#pgGo")
        page.wait_for_selector("#app", state="visible", timeout=15000)
        page.wait_for_timeout(5200)
        page.evaluate("setThemePref('light')")
        page.goto(f"{BASE}/#/patrol", wait_until="networkidle")
        page.wait_for_timeout(900)
        staff_patrol = page.evaluate("() => ({csv: !!document.querySelector('#patrolCsvLink'), hero: !!document.querySelector('.home-hero')})")
        print("staff patrol:", staff_patrol)
        shot(page, "mobile-patrol-staff-no-csv-light")
        page.goto(f"{BASE}/#/issues", wait_until="networkidle")
        page.wait_for_timeout(900)
        shot(page, "mobile-issues-staff-no-csv-light")
        ctx.close()

        # ---------------- 데스크톱 1280×800 · 라이트 ----------------
        dctx = browser.new_context(viewport={"width": 1280, "height": 800}, device_scale_factor=1,
                                   color_scheme="light", locale="ko-KR")
        dpage = dctx.new_page()
        dpage.goto(f"{BASE}/#/login", wait_until="networkidle")
        dpage.evaluate("loginBgShown = 'images/hero-3d-lobby-portrait.webp'; applyLoginBg();")
        dpage.wait_for_timeout(1200)
        shot(dpage, "desktop-login-light-new-photo")
        dpage.fill("#lgId", ADMIN[0])
        dpage.fill("#lgPw", ADMIN[1])
        dpage.click("#loginBtn")
        try:
            dpage.wait_for_selector("#app", state="visible", timeout=15000)
        except Exception:
            pass
        dpage.wait_for_timeout(4200)
        dpage.evaluate("stopHeroSlides()")
        for i in range(4):
            dpage.evaluate("""(idx) => {
              const slides = [...document.querySelectorAll('.home-hero .hero-slide')];
              const bgs = [...document.querySelectorAll('.home-hero .home-hero-bg')];
              slides.forEach((s, j) => { s.classList.toggle('is-active', j === idx); s.classList.remove('is-prev'); });
              bgs.forEach((b, j) => { b.classList.toggle('is-active', j === idx); b.classList.remove('is-prev'); });
            }""", i)
            dpage.wait_for_timeout(1100)
            info = dpage.evaluate("""() => {
              const act = document.querySelector('.home-hero .hero-slide.is-active');
              if (!act) return null;
              return {src: act.currentSrc.split('/').pop(), fit: getComputedStyle(act).objectFit,
                      pos: getComputedStyle(act).objectPosition};
            }""")
            print("desktop hero", i + 1, info)
            shot(dpage, f"desktop-home-light-{i + 1}")
        dctx.close()
        browser.close()


if __name__ == "__main__":
    main()
