#!/usr/bin/env python3
"""v23 모바일 TBM 고도화 — 실브라우저 전수 점검 + 스크린샷.

- 390×844 모바일 다크·라이트 + 1280×800 데스크톱
- 관리자: TBM 현황 요약(4칸) → 프리셋 칩으로 개설(외부 서명 토글 기본 켜짐) → 상세 QR 공유 카드
  → QR 모달(실제 QR 디코드 검증) → 공유 링크 복사
- 비로그인 게스트: /tbm-sign/:code 직링크 → 로그인 화면 안 거치고 현장 서명 페이지
  → 소속·사번·성명 + CDP 터치 자필 서명 → 제출 완료 → 다음 사람 서명하기
- 관리자: 초대+현장 서명 합산 진행률 · 현장 서명 카드 · 인쇄 미리보기(@media print) · CSV(구분 열) 다운로드
  · 외부 서명 차단/허용 · 마감 후 게스트 페이지 마감 안내
- 전체 라우트 순회: 콘솔 오류 · 네트워크 오류 · 가로 넘침 · 탭바 가림 0
- 사이드 카테고리(아코디언)·탭바 디자인 반영 스크린샷: v23-mobile-menu-dark/light, v23-desktop-tbm 등

사용: python3 scripts/verify-tbm-v23.py http://127.0.0.1:3412 ../../downloads/group-portal-overview
"""
import os
import sys
import urllib.parse
from playwright.sync_api import sync_playwright

try:
    import cv2  # QR 디코드 검증용 (없으면 건너뜀)
    import numpy as np
except Exception:  # pragma: no cover
    cv2 = None
    np = None

BASE = sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:3412"
OUT = sys.argv[2] if len(sys.argv) > 2 else "downloads/group-portal-overview"
ADMIN = ("kim.dh", "Tss-admin-2026!")
STAFF = ("ms.song", "Tss-user-2026!")

UA_ANDROID_CHROME = ("Mozilla/5.0 (Linux; Android 14; SM-S918N) AppleWebKit/537.36 "
                     "(KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36")
UA_SAMSUNG = ("Mozilla/5.0 (Linux; Android 14; SM-S918N; wv) AppleWebKit/537.36 "
              "(KHTML, like Gecko) Version/4.0 Chrome/131.0.0.0 Mobile Safari/537.36 SamsungBrowser/27.0")
UA_DESKTOP = ("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
              "(KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36")

SOON_ROUTES = ["#/shift/table", "#/shift", "#/gates", "#/access", "#/safety", "#/reports", "#/about", "#/about/org"]
BASE_ROUTES = [
    "#/", "#/live", "#/patrol", "#/issues", "#/handover", "#/menu", "#/board", "#/me", "#/tbm", "#/tbm/new",
    "#/admin/users", "#/admin/overview",
    "#/notice", "#/notice/list", "#/notice/p/n01", "#/notice/p/n02", "#/shift/list", "#/shift/table",
    "#/shift", "#/shift/p/s01", "#/access", "#/access/list?cat=순찰", "#/access/p/a01",
    "#/safety", "#/safety/list", "#/safety/p/f01", "#/reports", "#/reports/list", "#/reports/p/r01",
    "#/about", "#/about/org", "#/about/member/m1", "#/gates",
    "#/write?kind=notice", "#/write?edit=n01",
    "#/search?q=" + urllib.parse.quote("검색대"), "#/search", "#/nope",
]

problems = []
notes = []


def note(msg):
    print("  ", msg)


def fail(where, msg):
    problems.append(f"{where}: {msg}")
    print("  FAIL", where, "-", msg)


def shot(page, name, full=False, element=None):
    path = f"{OUT}/{name}.png"
    if element:
        page.locator(element).screenshot(path=path)
    else:
        page.screenshot(path=path, full_page=full)
    print("   saved", path)
    return path


class Watch:
    """페이지 콘솔 오류 · JS 예외 · 4xx/5xx 응답 수집"""
    def __init__(self, page, ignore=()):
        self.errors = []
        self.console = []
        self.ignore = list(ignore)
        page.on("console", self._console)
        page.on("pageerror", lambda e: self.errors.append("pageerror: " + str(e)))
        page.on("response", self._response)

    def _console(self, m):
        if m.type == "error":
            t = m.text
            loc = m.location.get("url", "") if isinstance(m.location, dict) else ""
            if any(s in t for s in self.ignore) or any(s in loc for s in self.ignore):
                return
            self.console.append(t + (" @ " + loc if loc else ""))

    def _response(self, r):
        if r.status >= 400:
            u = r.url
            if any(s in u for s in self.ignore):
                return
            self.errors.append(f"HTTP {r.status} {u}")

    def drain(self, where):
        for t in self.console:
            fail(where, "console: " + t[:160])
        for t in self.errors:
            fail(where, "network/js: " + t[:160])
        self.console.clear()
        self.errors.clear()

    def clear(self):
        self.console.clear()
        self.errors.clear()


def login(page, who, watch):
    page.goto(f"{BASE}/#/login", wait_until="networkidle")
    page.wait_for_selector("#loginForm", state="visible")
    page.fill("#lgId", who[0])
    page.fill("#lgPw", who[1])
    page.click("#loginBtn")
    page.wait_for_timeout(900)
    if page.locator("#privGate").is_visible():
        page.click(".pg-check .pg-check-t")
        page.click("#pgGo")
        page.wait_for_selector("#app", state="visible", timeout=15000)
    else:
        page.wait_for_selector("#app", state="visible", timeout=15000)
    page.wait_for_timeout(800)
    watch.drain("login " + who[0])


def logout(page, watch):
    page.evaluate("() => { const b = document.querySelector('#logoutBtn'); if (b) b.click(); }")
    page.wait_for_timeout(700)
    watch.drain("logout")


def measure(page, where, watch):
    """가로 넘침 · 탭바 가림 · 콘솔/네트워크 오류 검사"""
    page.wait_for_timeout(300)
    m = page.evaluate("""() => {
      const de = document.documentElement;
      const over = Math.max(de.scrollWidth, document.body.scrollWidth) - window.innerWidth;
      let wide = null;
      if (over > 1) {
        for (const el of document.querySelectorAll('#view *, #guestSign *, .modal *')) {
          const r = el.getBoundingClientRect();
          if (r.width > 0 && r.right > window.innerWidth + 1) { wide = (el.className || el.tagName) + ' right=' + Math.round(r.right); break; }
        }
      }
      const nav = document.querySelector('#nav');
      const navVisible = nav && !document.querySelector('#app').hidden;
      const navTop = navVisible ? nav.getBoundingClientRect().top : window.innerHeight;
      const view = document.querySelector('#view');
      let cut = 0;
      if (view && navVisible) {
        window.scrollTo(0, document.documentElement.scrollHeight);
        const kids = view.querySelector('.page') ? view.querySelector('.page').children : [];
        for (const k of kids) {
          const r = k.getBoundingClientRect();
          if (r.height > 0 && r.bottom > navTop + 2) cut = Math.max(cut, Math.round(r.bottom - navTop));
        }
        window.scrollTo(0, 0);
      }
      return { over, wide, cut, scrollH: de.scrollHeight };
    }""")
    if m["over"] > 1:
        fail(where, f"가로 넘침 +{m['over']}px ({m['wide']})")
    if m["cut"] > 2:
        fail(where, f"탭바 가림 {m['cut']}px")
    watch.drain(where)
    return m


def sweep(page, label, watch, routes=None):
    print(f"[sweep] {label}")
    for r in (routes or BASE_ROUTES):
        page.evaluate("(h) => { location.hash = h; }", r)
        page.wait_for_timeout(420)
        if r == "#/admin/overview":
            page.wait_for_timeout(500)
        if r.startswith("#/tbm/p/"):
            page.wait_for_timeout(500)
        measure(page, f"{label} {r}", watch)
    page.evaluate("() => { location.hash = '#/'; }")
    page.wait_for_timeout(350)


def draw_touch(cdp, page, box, pts):
    """CDP 터치 이벤트로 손가락 자필 서명 스크롤 (canvas 안)"""
    x0, y0, w, h = box["x"], box["y"], box["width"], box["height"]
    coords = [{"x": round(x0 + w * px, 1), "y": round(y0 + h * py, 1), "id": 1} for px, py in pts]
    cdp.send("Input.dispatchTouchEvent", {"type": "touchStart", "touchPoints": [coords[0]]})
    for c in coords[1:]:
        cdp.send("Input.dispatchTouchEvent", {"type": "touchMove", "touchPoints": [c]})
    cdp.send("Input.dispatchTouchEvent", {"type": "touchEnd", "touchPoints": []})
    page.wait_for_timeout(120)


SIGNATURE_PTS = [(0.16, 0.62), (0.22, 0.40), (0.28, 0.66), (0.34, 0.36), (0.40, 0.64), (0.46, 0.38),
                 (0.52, 0.62), (0.58, 0.42), (0.64, 0.60), (0.70, 0.40), (0.76, 0.56), (0.84, 0.50)]


def decode_qr(png_path):
    if cv2 is None or np is None:
        return None
    try:
        img = cv2.imread(png_path)
        if img is None:
            return ""
        det = cv2.QRCodeDetector()
        val, pts, _ = det.detectAndDecode(img)
        return val or ""
    except Exception as e:
        return "ERR:" + str(e)[:80]


def main():
    os.makedirs(OUT, exist_ok=True)
    tbm_id = None
    share_url = ""
    with sync_playwright() as p:
        browser = p.chromium.launch()

        # ================= 1) 모바일 다크 — 관리자: 요약·프리셋 개설 =================
        print("=== 1) 모바일 390×844 다크 — 관리자 TBM 현황 요약 · 프리셋 개설 ===")
        ctx = browser.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2,
                                  color_scheme="dark", locale="ko-KR", is_mobile=True, has_touch=True,
                                  user_agent=UA_ANDROID_CHROME, accept_downloads=True)
        try:
            ctx.grant_permissions(["clipboard-read", "clipboard-write"])
        except Exception:
            pass
        page = ctx.new_page()
        watch = Watch(page, ignore=("/api/me",))
        login(page, ADMIN, watch)

        page.evaluate("() => { location.hash = '#/tbm'; }")
        page.wait_for_timeout(900)
        if page.locator("#tbmSummary .tbm-sum").count() != 4:
            fail("tbm summary", f"현황 요약 타일 4칸이 아님: {page.locator('#tbmSummary .tbm-sum').count()}")
        sum_txt = page.locator("#tbmSummary").inner_text()
        for kw in ("오늘 개설", "진행 중", "내 서명 대기", "총 서명 완료"):
            if kw not in sum_txt:
                fail("tbm summary", "요약 라벨 누락: " + kw + " / " + sum_txt.replace("\n", " "))
        shot(page, "v23-mobile-tbm-summary-dark")
        measure(page, "mobile-dark tbm summary", watch)

        page.click("#tbmNewLink")
        page.wait_for_selector("#tbmForm", state="visible")
        page.wait_for_selector("#tbmInvList .tbm-inv-row", timeout=8000)
        page.wait_for_timeout(300)
        # 프리셋 칩
        chip_n = page.locator(".tbm-chip").count()
        if chip_n < 15:
            fail("tbm presets", f"프리셋 칩 {chip_n}개 (15개 이상 기대)")
        if not page.is_checked("#tbmAllowGuest"):
            fail("tbm new toggle", "QR·링크 비로그인 서명 허용 토글이 기본 켜짐이 아님")
        shot(page, "v23-mobile-tbm-new-presets-dark", full=True)
        measure(page, "mobile-dark tbm new presets", watch)

        # 프리셋 칩 탭 → 입력칸 채워짐
        page.locator(".tbm-chip[data-target='tbmWork'][data-text='검색대 입출입 통제']").click()
        page.locator(".tbm-chip[data-target='tbmHazards'][data-text='방문자 차량·보행자 동선 겹침']").click()
        page.locator(".tbm-chip[data-target='tbmMeasures'][data-text='유도선 안쪽 보행 · 안전거리 유지']").click()
        page.locator(".tbm-chip[data-target='tbmMeasures'][data-text='2인 1조 순찰']").click()
        page.wait_for_timeout(250)
        w_val = page.input_value("#tbmWork")
        h_val = page.input_value("#tbmHazards")
        m_val = page.input_value("#tbmMeasures")
        if "검색대 입출입 통제" not in w_val or "방문자 차량·보행자 동선 겹침" not in h_val or "유도선 안쪽 보행 · 안전거리 유지" not in m_val or "2인 1조 순찰" not in m_val:
            fail("tbm preset fill", f"프리셋 입력값 이상: work={w_val!r} haz={h_val!r} meas={m_val!r}")
        if page.locator(".tbm-chip.on").count() < 4:
            fail("tbm preset active", f"선택된 프리셋 칩 {page.locator('.tbm-chip.on').count()}개")
        # 다시 탭하면 제거
        page.locator(".tbm-chip[data-target='tbmMeasures'][data-text='2인 1조 순찰']").click()
        page.wait_for_timeout(150)
        if "2인 1조 순찰" in page.input_value("#tbmMeasures"):
            fail("tbm preset toggle off", "칩 재탭 시 문구가 제거되지 않음")
        page.locator(".tbm-chip[data-target='tbmMeasures'][data-text='2인 1조 순찰']").click()
        page.wait_for_timeout(150)

        # 초대 대상: 송민석 · 테스트-휴대폰
        def check_row(name):
            row = page.locator("#tbmInvList .tbm-inv-row", has_text=name).first
            row.locator("input[type='checkbox']").check()

        page.fill("#tbmTitle", "[v23검증] 검색대 근무 전 모바일 TBM")
        page.select_option("#tbmZone", "검색대")
        check_row("송민석")
        check_row("테스트-휴대폰")
        page.wait_for_timeout(250)
        if page.locator("#tbmInvCount").inner_text() != "2명 선택":
            fail("tbm new select 2", "2명 선택 표시 아님: " + page.locator("#tbmInvCount").inner_text())
        shot(page, "v23-mobile-tbm-new-filled-dark", full=True)
        measure(page, "mobile-dark tbm new filled", watch)

        page.click("#tbmSubmit")
        page.wait_for_function("() => /^#\\/tbm\\/p\\/\\d+/.test(location.hash)", timeout=10000)
        page.wait_for_selector("#tbmAdminPanel", timeout=10000)
        page.wait_for_timeout(600)
        tbm_id = page.evaluate("() => Number((location.hash.match(/#\\/tbm\\/p\\/(\\d+)/) || [])[1] || 0)")
        note(f"created TBM id={tbm_id}")
        detail_txt = page.locator("#tbmDetail").inner_text()
        if "서명 0 / 2명" not in detail_txt:
            fail("tbm detail created", "진행률 '서명 0 / 2명' 없음: " + detail_txt[:140])
        if "검색대 입출입 통제" not in detail_txt or "유도선 안쪽 보행 · 안전거리 유지" not in detail_txt:
            fail("tbm detail created", "프리셋으로 넣은 내용이 상세에 없음")

        # ================= 2) QR 공유 카드 · 모달 · 링크 복사 =================
        print("=== 2) 관리자 상세 — QR 공유 카드 · 큰 QR 모달 · 링크 복사 ===")
        if page.locator("#tbmShareCard").count() != 1:
            fail("tbm share card", "QR 공유 카드 없음")
        qr_ok = page.evaluate("""() => {
          const img = document.querySelector('#tbmShareCard .tbm-share-qr img');
          return !!img && img.complete && img.naturalWidth > 0 && (img.getAttribute('src') || '').includes('/qr.svg');
        }""")
        if not qr_ok:
            fail("tbm share card", "공유 카드 QR 이미지가 로드되지 않음")
        share_url = page.locator("#tbmShareUrl").inner_text().strip()
        if not share_url.startswith("http") or "/tbm-sign/" not in share_url:
            fail("tbm share card", "공유 링크 형식 이상: " + share_url)
        note(f"share link = {share_url}")
        shot(page, "v23-mobile-tbm-detail-qr-dark", full=True)
        measure(page, "mobile-dark tbm detail qr", watch)

        # 공유 링크 복사 (카드 버튼)
        page.click("#tbmCopyBtn")
        page.wait_for_timeout(350)
        toast_txt = page.locator("#toast").inner_text()
        if "공유 링크를 복사했습니다" not in toast_txt:
            fail("tbm copy link", "복사 토스트 없음: " + toast_txt)
        try:
            clip = page.evaluate("() => navigator.clipboard.readText()")
            if clip.strip() != share_url:
                fail("tbm copy link", f"클립보드 값 다름: {clip!r} vs {share_url!r}")
            else:
                note("clipboard link OK")
        except Exception as e:
            note("clipboard read skipped: " + str(e)[:80])

        # QR 모달
        page.click("#tbmShareCard .tbm-share-qr")
        page.wait_for_selector("#tbmQrModal .qr-modal-card", state="visible", timeout=5000)
        page.wait_for_timeout(900)
        if not page.locator("#tbmQrModal").is_visible():
            fail("tbm qr modal", "QR 모달이 열리지 않음")
        modal_txt = page.locator("#tbmQrModal").inner_text()
        for kw in ("TBM 공유 QR코드", "공유 링크 복사", "서명 페이지 열기"):
            if kw not in modal_txt:
                fail("tbm qr modal", "모달 문구 누락: " + kw + " / " + modal_txt.replace("\n", " ")[:120])
        if page.input_value("#tbmQrUrl").strip() != share_url:
            fail("tbm qr modal", "모달 링크 값이 공유 링크와 다름")
        modal_qr_ok = page.evaluate("""() => {
          const img = document.querySelector('#tbmQrModal img.tbm-qr-big');
          return !!img && img.complete && img.naturalWidth > 0;
        }""")
        if not modal_qr_ok:
            fail("tbm qr modal", "큰 QR 이미지 로드 실패")
        shot(page, "v23-mobile-tbm-qr-modal-dark")
        measure(page, "mobile-dark tbm qr modal", watch)
        # QR 실제 디코드 검증 (스크린샷 → cv2)
        qr_png = shot(page, "v23-mobile-tbm-qr-modal-image", element="#tbmQrModal .tbm-qr-big")
        decoded = decode_qr(qr_png)
        if decoded is None:
            note("QR decode skipped (cv2 없음)")
        elif decoded != share_url:
            fail("tbm qr decode", f"QR 디코드 값 불일치: {decoded!r} vs {share_url!r}")
        else:
            notes.append(f"QR 디코드 일치: {decoded}")
        # 모달 닫기 (Escape · 배경 클릭)
        page.keyboard.press("Escape")
        page.wait_for_timeout(300)
        if page.locator("#tbmQrModal").is_visible():
            fail("tbm qr modal close", "Escape 로 모달이 닫히지 않음")

        # ================= 3) 비로그인 게스트 — /tbm-sign/:code 직링크 → 터치 자필 서명 =================
        print("=== 3) 비로그인(로그인 화면 없이) /tbm-sign/:code → 현장 자필 서명 ===")
        gctx = browser.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2,
                                   color_scheme="dark", locale="ko-KR", is_mobile=True, has_touch=True,
                                   user_agent=UA_ANDROID_CHROME, accept_downloads=True)
        gpage = gctx.new_page()
        gwatch = Watch(gpage, ignore=())
        path = urllib.parse.urlparse(share_url).path
        gpage.goto(BASE + path, wait_until="networkidle")
        gpage.wait_for_selector("#guestSign:not([hidden])", timeout=8000)
        gpage.wait_for_timeout(700)
        if gpage.evaluate("() => location.hash") != "#/tbm/sign/" + path.rsplit("/", 1)[-1]:
            fail("guest route", "해시 라우트로 전환되지 않음: " + gpage.evaluate("() => location.hash"))
        if gpage.locator("#login").is_visible() or gpage.locator("#app").is_visible():
            fail("guest route", "게스트 경로인데 로그인/앱 화면이 보임")
        if gpage.locator("#tbmGuestForm").count() != 1:
            fail("guest page", "현장 서명 폼이 없음")
        g_txt = gpage.locator("#guestSign").inner_text()
        for kw in ("휴먼TSS 시설·안전 포털", "로그인 없이 서명", "[v23검증] 검색대 근무 전 모바일 TBM", "검색대",
                   "작업·근무 내용", "검색대 입출입 통제", "위험요인", "방문자 차량·보행자 동선 겹침",
                   "안전대책", "유도선 안쪽 보행 · 안전거리 유지", "현장 자필 서명", "소속", "사번", "성명"):
            if kw not in g_txt:
                fail("guest page", "내용 누락: " + kw)
        shot(gpage, "v23-guest-sign-form-dark", full=True)
        measure(gpage, "guest-dark form", gwatch)

        # 빈 제출 방지
        gpage.click("#tbmGuestSubmit")
        gpage.wait_for_timeout(350)
        if "소속" not in gpage.locator("#tbmGuestMsg").inner_text():
            fail("guest empty guard", "빈 입력 안내 없음: " + gpage.locator("#tbmGuestMsg").inner_text())
        gpage.fill("#tbmGTeam", "협력사 A")
        gpage.fill("#tbmGEmp", "C-2001")
        gpage.fill("#tbmGName", "현장원")
        gpage.click("#tbmGuestSubmit")
        gpage.wait_for_timeout(350)
        if "서명" not in gpage.locator("#tbmGuestMsg").inner_text():
            fail("guest empty pad guard", "빈 서명 안내 없음: " + gpage.locator("#tbmGuestMsg").inner_text())
        gpage.locator("#tbmGuestPad").scroll_into_view_if_needed()
        gpage.wait_for_timeout(250)
        gbox = gpage.locator("#tbmGuestPad").bounding_box()
        gcdp = gctx.new_cdp_session(gpage)
        draw_touch(gcdp, gpage, gbox, SIGNATURE_PTS)
        if not gpage.evaluate("() => typeof TBM !== 'undefined' && TBM.guest && TBM.guest.pad && TBM.guest.pad.hasInk"):
            fail("guest pad", "터치 드로잉 후 hasInk=false")
        gpage.wait_for_timeout(200)
        shot(gpage, "v23-guest-sign-drawn-dark", element="#tbmGuestForm")
        # 지우기 → 다시 그리기
        gpage.click("#tbmGuestPadClear")
        gpage.wait_for_timeout(200)
        if gpage.evaluate("() => !!TBM.guest.pad.hasInk"):
            fail("guest pad clear", "지우기 후 hasInk 초기화 안 됨")
        gbox = gpage.locator("#tbmGuestPad").bounding_box()
        draw_touch(gcdp, gpage, gbox, SIGNATURE_PTS)
        gpage.click("#tbmGuestSubmit")
        gpage.wait_for_selector("#tbmGuestDone", timeout=10000)
        gpage.wait_for_timeout(500)
        done_txt = gpage.locator("#tbmGuestDone").inner_text()
        if "자필 서명을 제출했습니다" not in done_txt or "현장원" not in done_txt or "협력사 A" not in done_txt or "1명" not in done_txt:
            fail("guest done", "완료 화면 문구 이상: " + done_txt.replace("\n", " ")[:160])
        if "다음 사람 서명하기" not in done_txt:
            fail("guest done", "다음 사람 서명하기 버튼 없음")
        gimg = gpage.evaluate("""() => {
          const img = document.querySelector('#tbmGuestDone img.tbm-done-img');
          return !!img && (img.getAttribute('src') || '').startsWith('data:image/png;base64,') && img.complete && img.naturalWidth > 0;
        }""")
        if not gimg:
            fail("guest done", "제출된 자필 서명 이미지가 표시되지 않음")
        shot(gpage, "v23-guest-sign-done-dark", full=True)
        measure(gpage, "guest-dark done", gwatch)

        # 다음 사람 서명하기 → 빈 폼으로 복귀
        gpage.click("#tbmGuestNext")
        gpage.wait_for_selector("#tbmGuestForm", timeout=8000)
        gpage.wait_for_timeout(500)
        if gpage.input_value("#tbmGName") != "" or gpage.input_value("#tbmGEmp") != "":
            fail("guest next", "다음 사람 서명하기 후 입력칸이 비워지지 않음")
        if "현장 서명" not in gpage.locator("#guestSign .gsign-count").inner_text():
            fail("guest next", "서명 인원 표시 없음")
        gwatch.drain("guest-dark after next")

        # ================= 4) 관리자 — 게스트 서명 취합 · 인쇄 · CSV · 차단/허용 · 마감 =================
        print("=== 4) 관리자 — 현장 서명 취합 · 인쇄 미리보기 · CSV · 차단/허용 · 마감 ===")
        page.evaluate("(id) => { location.hash = '#/tbm'; }", tbm_id)
        page.wait_for_timeout(900)
        sum_txt2 = page.locator("#tbmSummary").inner_text()
        note("summary after guest: " + sum_txt2.replace("\n", " / "))
        list_txt = page.locator("#tbmList").inner_text()
        if "현장 서명 1명" not in list_txt:
            fail("admin list after guest", "카드에 '현장 서명 1명' 표시 없음: " + list_txt.replace("\n", " ")[:120])
        shot(page, "v23-mobile-tbm-list-guest-dark")
        measure(page, "mobile-dark tbm list guest", watch)
        # 카드 QR 버튼 → 모달
        page.click("#tbmList .tbm-qr-btn")
        page.wait_for_selector("#tbmQrModal .qr-modal-card", state="visible", timeout=5000)
        if not page.locator("#tbmQrModal").is_visible():
            fail("card qr button", "카드 QR 버튼으로 모달이 열리지 않음")
        if not page.evaluate("() => location.hash === '#/tbm'"):
            fail("card qr button", "카드 QR 버튼 클릭이 카드 이동(#/tbm/p)으로 새버림")
        page.click("#tbmQrModal .modal-h .iconbtn")
        page.wait_for_timeout(300)

        page.evaluate("(id) => { location.hash = '#/tbm/p/' + id; }", tbm_id)
        page.wait_for_selector("#tbmSignGrid", timeout=8000)
        page.wait_for_timeout(600)
        panel_txt = page.locator("#tbmAdminPanel").inner_text()
        if "서명 1 / 3명" not in panel_txt:
            fail("admin detail guest", "합산 진행률 '서명 1 / 3명' 없음: " + panel_txt[:140])
        if "초대 0 · 현장 1" not in panel_txt:
            fail("admin detail guest", "서명부 카운트 표시 없음: " + panel_txt[:160])
        if page.locator("#tbmSignGrid .tbm-sign-card.is-guest").count() != 1:
            fail("admin detail guest", "현장 서명 카드 1장이 아님: " + str(page.locator('#tbmSignGrid .tbm-sign-card.is-guest').count()))
        card_txt = page.locator("#tbmSignGrid .tbm-sign-card.is-guest").inner_text()
        if "현장원" not in card_txt or "C-2001" not in card_txt or "협력사 A" not in card_txt or "현장" not in card_txt:
            fail("admin detail guest", "현장 서명 카드 내용 이상: " + card_txt.replace("\n", " ")[:100])
        sig_ok = page.evaluate("""() => {
          const img = document.querySelector('#tbmSignGrid .tbm-sign-card.is-guest img.tbm-sign-img');
          return !!img && (img.getAttribute('src') || '').startsWith('data:image/png;base64,') && img.complete && img.naturalWidth > 0;
        }""")
        if not sig_ok:
            fail("admin detail guest", "현장 자필 서명 이미지가 렌더되지 않음")
        if "테스트-휴대폰" not in page.locator("#tbmUnsigned").inner_text() or "송민석" not in page.locator("#tbmUnsigned").inner_text():
            fail("admin detail guest", "미서명자 명단 이상: " + page.locator("#tbmUnsigned").inner_text()[:80])
        shot(page, "v23-mobile-tbm-detail-guest-admin-dark", full=True)
        measure(page, "mobile-dark admin detail guest", watch)

        # 인쇄 미리보기 — 구분 열 + 현장(QR) 행 포함
        page.emulate_media(media="print")
        page.wait_for_timeout(350)
        pr = page.evaluate("""() => {
          const vis = el => el ? getComputedStyle(el).display !== 'none' : false;
          const wrap = document.querySelector('#tbmPrintWrap');
          const rows = document.querySelectorAll('#tbmPrintWrap .tbm-print-table tbody tr');
          const heads = Array.from(document.querySelectorAll('#tbmPrintWrap .tbm-print-table thead th')).map(x => x.innerText.trim());
          return {
            wrap: vis(wrap), appbar: vis(document.querySelector('.appbar')), tabbar: vis(document.querySelector('#nav')),
            detail: vis(document.querySelector('#tbmDetail')), rows: rows.length, heads,
            guest: !!document.querySelector('#tbmPrintWrap tr.tbm-print-guest'),
            img: document.querySelectorAll('#tbmPrintWrap img.tbm-print-sign').length,
            nosign: !!document.querySelector('#tbmPrintWrap .tbm-print-nosign'),
            text: wrap ? wrap.innerText.replace(/\\n/g, ' ').slice(0, 500) : ''
          };
        }""")
        if not (pr["wrap"] and not pr["appbar"] and not pr["tabbar"] and not pr["detail"] and pr["rows"] == 3 and pr["guest"] and pr["img"] == 1 and pr["nosign"] and "구분" in pr["heads"] and "현장(QR)" in pr["text"] and "현장원" in pr["text"]):
            fail("tbm print preview", f"인쇄 레이아웃 이상: {pr}")
        shot(page, "v23-mobile-tbm-print-guest")
        pdf_path = f"{OUT}/v23-tbm-signsheet.pdf"
        try:
            page.pdf(path=pdf_path, format="A4", print_background=True)
            notes.append(f"pdf={pdf_path} ({os.path.getsize(pdf_path)}b)")
        except Exception as e:
            fail("tbm print pdf", "PDF 저장 실패: " + str(e)[:120])
        page.emulate_media(media="screen")
        page.wait_for_timeout(300)

        # CSV 다운로드 — 초대 2 + 현장 1, 구분 열
        with page.expect_download(timeout=8000) as dl:
            page.locator("#tbmCsvLink").scroll_into_view_if_needed()
            page.click("#tbmCsvLink")
        csv_fn = dl.value.suggested_filename
        csv_raw = open(dl.value.path(), "rb").read()
        csv_txt = csv_raw.decode("utf-8")
        if csv_fn != f"hs2-tbm-{tbm_id}-signatures.csv":
            fail("tbm csv", "파일명 이상: " + csv_fn)
        if not csv_raw.startswith(b"\xef\xbb\xbf") or "구분" not in csv_txt.split("\r\n")[0]:
            fail("tbm csv", "BOM 또는 구분 헤더 없음")
        if ",초대 직원," not in csv_txt or ",현장 서명(QR)," not in csv_txt or "C-2001" not in csv_txt or "현장원" not in csv_txt:
            fail("tbm csv", "초대/현장 구분 행 누락: " + csv_txt[:240])
        if csv_txt.count("\r\n") - 1 != 3:
            fail("tbm csv", f"행 수 이상: {csv_txt.count(chr(13)+chr(10)) - 1}")
        notes.append(f"csv: {csv_fn} {len(csv_raw)}b (초대 2 + 현장 1)")
        watch.drain("tbm csv")

        # 외부 서명 차단 → 게스트 페이지 차단 안내 → 다시 허용
        page.click("#tbmGuestToggleBtn")
        page.wait_for_timeout(900)
        if "차단됨" not in page.locator("#tbmShareCard").inner_text():
            fail("guest toggle off", "차단 후 카드에 '차단됨' 없음: " + page.locator("#tbmShareCard").inner_text().replace("\n", " ")[:100])
        shot(page, "v23-mobile-tbm-share-off-dark")
        gwatch.clear()
        gpage.reload(wait_until="networkidle")
        gpage.wait_for_selector("#guestSign:not([hidden])", timeout=8000)
        gpage.wait_for_timeout(600)
        if "외부 서명이 허용되지 않은 TBM입니다" not in gpage.locator("#guestSign").inner_text():
            fail("guest disabled page", "차단 안내 문구 없음: " + gpage.locator("#guestSign").inner_text().replace("\n", " ")[:120])
        shot(gpage, "v23-guest-sign-disabled-dark")
        gwatch.clear()  # 기대한 403(GUEST_SIGN_DISABLED)
        page.click("#tbmGuestToggleBtn")
        page.wait_for_timeout(900)
        if "허용 중" not in page.locator("#tbmShareCard").inner_text():
            fail("guest toggle on", "다시 허용 후 '허용 중' 없음")
        watch.drain("guest toggle")

        # 마감 → 게스트 페이지 마감 안내 → 다시 열기
        page.click("#tbmStatusBtn")
        page.wait_for_timeout(1100)
        if "다시 열기" not in page.locator("#tbmStatusBtn").inner_text():
            fail("tbm close", "마감 후 '다시 열기' 버튼이 아님")
        gpage.reload(wait_until="networkidle")
        gpage.wait_for_selector("#guestSign:not([hidden])", timeout=8000)
        gpage.wait_for_timeout(600)
        if "마감된 TBM입니다" not in gpage.locator("#guestSign").inner_text() or gpage.locator("#tbmGuestPad").count() != 0:
            fail("guest closed page", "마감 안내/패드 상태 이상: " + gpage.locator("#guestSign").inner_text().replace("\n", " ")[:120])
        shot(gpage, "v23-guest-sign-closed-dark", full=True)
        gwatch.drain("guest-dark closed")
        page.click("#tbmStatusBtn")
        page.wait_for_timeout(1000)
        if "마감하기" not in page.locator("#tbmStatusBtn").inner_text():
            fail("tbm reopen", "다시 열기 후 '마감하기'로 돌아오지 않음")
        page.wait_for_timeout(2300)
        watch.drain("admin after reopen")
        logout(page, watch)
        ctx.close()

        # ================= 5) 모바일 라이트(삼성 인터넷) — 게스트 라이트 · 메뉴 라이트 =================
        print("=== 5) 모바일 390×844 라이트 — 게스트 서명 페이지 · 전체메뉴 ===")
        ctx = browser.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2,
                                  color_scheme="light", locale="ko-KR", is_mobile=True, has_touch=True,
                                  user_agent=UA_SAMSUNG, accept_downloads=True)
        page = ctx.new_page()
        watch = Watch(page, ignore=())
        page.goto(BASE + path, wait_until="networkidle")
        page.wait_for_selector("#guestSign:not([hidden])", timeout=8000)
        page.wait_for_selector("#tbmGuestForm", timeout=8000)
        page.wait_for_timeout(600)
        shot(page, "v23-guest-sign-form-light", full=True)
        measure(page, "guest-light form", watch)

        # 해시 라우트 직접 진입(#/tbm/sign/:code)도 동일하게 동작
        code = path.rsplit("/", 1)[-1]
        page.goto(BASE + "/#/tbm/sign/" + code, wait_until="networkidle")
        page.wait_for_selector("#tbmGuestForm", timeout=8000)
        page.wait_for_timeout(400)
        if page.locator("#login").is_visible():
            fail("guest hash route", "해시 라우트 직접 진입 시 로그인 화면이 보임")
        watch.drain("guest-light hash route")

        # 관리자 라이트 — 요약·상세·메뉴(아코디언) 스크린샷
        login(page, ADMIN, watch)
        page.evaluate("() => { location.hash = '#/menu'; }")
        page.wait_for_timeout(600)
        page.click(".acc-btn[data-k='safety']")
        page.wait_for_timeout(500)
        shot(page, "v23-mobile-menu-light", full=True)
        measure(page, "mobile-light menu", watch)
        page.evaluate("() => { location.hash = '#/tbm'; }")
        page.wait_for_timeout(900)
        shot(page, "v23-mobile-tbm-list-light")
        measure(page, "mobile-light tbm list", watch)
        page.evaluate("(id) => { location.hash = '#/tbm/p/' + id; }", tbm_id)
        page.wait_for_selector("#tbmAdminPanel", timeout=8000)
        page.wait_for_timeout(600)
        shot(page, "v23-mobile-tbm-detail-admin-light", full=True)
        measure(page, "mobile-light tbm detail", watch)
        logout(page, watch)

        # 직원(ms.song) — 목록 요약 · 서명 대기
        login(page, STAFF, watch)
        page.evaluate("() => { location.hash = '#/tbm'; }")
        page.wait_for_timeout(900)
        if page.locator("#tbmSummary .tbm-sum").count() != 4:
            fail("staff tbm summary", "직원 화면 현황 요약 4칸이 아님")
        shot(page, "v23-mobile-tbm-staff-list-light")
        measure(page, "mobile-light staff tbm list", watch)
        logout(page, watch)

        # 라이트 전체 라우트 순회
        login(page, ADMIN, watch)
        sweep(page, "mobile-light", watch, BASE_ROUTES + [f"#/tbm/p/{tbm_id}"])
        ctx.close()

        # ================= 6) 모바일 다크 — 전체메뉴 아코디언 · 전체 라우트 순회 =================
        print("=== 6) 모바일 390×844 다크 — 전체메뉴 아코디언 · 전체 라우트 순회 ===")
        ctx = browser.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2,
                                  color_scheme="dark", locale="ko-KR", is_mobile=True, has_touch=True,
                                  user_agent=UA_ANDROID_CHROME, accept_downloads=True)
        page = ctx.new_page()
        watch = Watch(page, ignore=("/api/me",))
        login(page, ADMIN, watch)
        page.evaluate("() => { location.hash = '#/menu'; }")
        page.wait_for_timeout(600)
        page.click(".acc-btn[data-k='team']")
        page.wait_for_timeout(500)
        shot(page, "v23-mobile-menu-dark", full=True)
        measure(page, "mobile-dark menu", watch)
        # 탭바 라벨 스타일 확인 (작고 균형 잡힌 폰트)
        tab_style = page.evaluate("""() => {
          const el = document.querySelector('.tab-item .tab-lb');
          const tb = document.querySelector('#nav');
          const cs = el ? getComputedStyle(el) : null;
          return { font: cs ? parseFloat(cs.fontSize) : 0, h: tb ? Math.round(tb.getBoundingClientRect().height) : 0 };
        }""")
        note(f"tabbar label font={tab_style['font']}px · bar height={tab_style['h']}px")
        if tab_style["font"] > 10.5:
            fail("tabbar font", f"탭바 라벨 글자가 큼: {tab_style['font']}px")
        acc_style = page.evaluate("""() => {
          const t = document.querySelector('.acc-title');
          const l = document.querySelector('.acc-item.open .acc-link');
          const cs1 = t ? getComputedStyle(t) : null;
          const cs2 = l ? getComputedStyle(l) : null;
          return { title: cs1 ? parseFloat(cs1.fontSize) : 0, link: cs2 ? parseFloat(cs2.fontSize) : 0 };
        }""")
        note(f"accordion title={acc_style['title']}px · link={acc_style['link']}px")
        if acc_style["title"] > 15.5 or acc_style["link"] > 13.5:
            fail("menu accordion font", f"아코디언 글자가 큼: title={acc_style['title']} link={acc_style['link']}")
        sweep(page, "mobile-dark", watch, BASE_ROUTES + [f"#/tbm/p/{tbm_id}"])
        ctx.close()

        # ================= 7) 데스크톱 1280×800 =================
        print("=== 7) 데스크톱 1280×800 ===")
        ctx = browser.new_context(viewport={"width": 1280, "height": 800}, device_scale_factor=1,
                                  color_scheme="dark", locale="ko-KR", user_agent=UA_DESKTOP)
        page = ctx.new_page()
        watch = Watch(page, ignore=("/api/me",))
        login(page, ADMIN, watch)
        shots = [("v23-desktop-tbm", "#/tbm"), ("v23-desktop-tbm-detail", f"#/tbm/p/{tbm_id}"),
                 ("v23-desktop-tbm-new", "#/tbm/new"), ("v23-desktop-menu", "#/menu")]
        for name, route in shots:
            page.evaluate("(h) => { location.hash = h; }", route)
            page.wait_for_timeout(1100 if route.startswith("#/tbm/p/") else 700)
            if route == "#/tbm/new":
                page.wait_for_timeout(600)
            shot(page, name)
            measure(page, "desktop " + route, watch)
        # 데스크톱 다크 전체메뉴 아코디언(열림)
        page.evaluate("() => { location.hash = '#/menu'; }")
        page.wait_for_timeout(500)
        page.click(".acc-btn[data-k='safety']")
        page.wait_for_timeout(450)
        shot(page, "v23-desktop-menu-open")
        measure(page, "desktop menu open", watch)
        # 데스크톱 라이트 TBM 상세
        page.evaluate("() => { document.documentElement.setAttribute('data-theme', 'light'); localStorage.setItem('htss-theme', 'light'); applyTheme(); }")
        page.wait_for_timeout(500)
        page.evaluate("(id) => { location.hash = '#/tbm/p/' + id; }", tbm_id)
        page.wait_for_timeout(1100)
        shot(page, "v23-desktop-tbm-detail-light")
        measure(page, "desktop light tbm detail", watch)
        sweep(page, "desktop", watch, BASE_ROUTES + [f"#/tbm/p/{tbm_id}"])
        ctx.close()
        browser.close()

    print("\n================ 실브라우저 점검 요약 ================")
    for n in notes:
        print(" ·", n)
    if problems:
        print(f"FAIL {len(problems)}건")
        for p_ in problems:
            print("  -", p_)
        sys.exit(1)
    print("PASS — 콘솔/네트워크 오류 0 · 가로 넘침 0 · 탭바 가림 0")


if __name__ == "__main__":
    main()
