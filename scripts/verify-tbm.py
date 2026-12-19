#!/usr/bin/env python3
"""모바일 TBM(#/tbm) + 시안 메뉴 준비중 전환 실브라우저 전수 점검 + 스크린샷.

- 390×844 모바일(다크 · 라이트) + 1280×800 데스크톱
- 관리자 TBM 개설(초대 대상자 필터·검색·선택) → 직원 폰에서 손가락(터치) 자필 서명
  → 관리자 화면에서 자필 사인 취합·미서명자 확인·인쇄(@media print)·CSV 다운로드·마감/재개
- 준비중 메뉴 8종 화면·전체메뉴 '준비중' 배지·'모바일 TBM' 이름·'서명 대기 N건' 배지
- 전체 라우트 순회: 콘솔 오류 · 네트워크 오류 · 가로 넘침 · 탭바 가림

사용: python3 scripts/verify-tbm.py http://127.0.0.1:3410 ../../downloads/group-portal-overview
"""
import json
import os
import sys
import urllib.parse
from playwright.sync_api import sync_playwright

BASE = sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:3410"
OUT = sys.argv[2] if len(sys.argv) > 2 else "downloads/group-portal-overview"
ADMIN = ("kim.dh", "Tss-admin-2026!")
STAFF = ("ms.song", "Tss-user-2026!")
PHONE = ("test.phone", "Tss-phone-2026!")
PC = ("test.pc", "Tss-pc-2026!")

UA_ANDROID_CHROME = ("Mozilla/5.0 (Linux; Android 14; SM-S918N) AppleWebKit/537.36 "
                     "(KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36")
UA_SAMSUNG = ("Mozilla/5.0 (Linux; Android 14; SM-S918N; wv) AppleWebKit/537.36 "
              "(KHTML, like Gecko) Version/4.0 Chrome/131.0.0.0 Mobile Safari/537.36 SamsungBrowser/27.0")
UA_DESKTOP = ("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
              "(KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36")

SOON_ROUTES = ["#/shift/table", "#/shift", "#/gates", "#/access", "#/safety", "#/reports", "#/about", "#/about/org"]
REAL_ROUTES = ["#/", "#/live", "#/patrol", "#/issues", "#/handover", "#/board", "#/tbm", "#/me", "#/admin/overview", "#/admin/users"]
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
        for (const el of document.querySelectorAll('#view *')) {
          const r = el.getBoundingClientRect();
          if (r.width > 0 && r.right > window.innerWidth + 1) { wide = (el.className || el.tagName) + ' right=' + Math.round(r.right); break; }
        }
      }
      const nav = document.querySelector('#nav');
      const navTop = nav && !nav.hidden ? nav.getBoundingClientRect().top : window.innerHeight;
      const view = document.querySelector('#view');
      let cut = 0;
      if (view) {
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


def main():
    os.makedirs(OUT, exist_ok=True)
    tbm_id = None
    with sync_playwright() as p:
        browser = p.chromium.launch()

        # ================= 1) 모바일 다크(Android Chrome) · 직원 — TBM 첫 화면 + 메뉴 =================
        print("=== 1) 모바일 390×844 다크 — 직원(ms.song) ===")
        ctx = browser.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2,
                                  color_scheme="dark", locale="ko-KR", is_mobile=True, has_touch=True,
                                  user_agent=UA_ANDROID_CHROME, accept_downloads=True)
        page = ctx.new_page()
        watch = Watch(page, ignore=("/api/me",))
        login(page, STAFF, watch)

        page.evaluate("() => { location.hash = '#/tbm'; }")
        page.wait_for_timeout(900)
        t = page.locator("#view").inner_text()
        if "초대된 TBM이 없습니다" not in t:
            fail("staff tbm empty", "초대된 TBM 없음 안내가 없음: " + t[:120])
        if page.locator("#tbmNewLink").count() != 0:
            fail("staff tbm empty", "직원에게 새 TBM 개설 버튼이 보임")
        shot(page, "v21-mobile-tbm-staff-empty-dark")
        measure(page, "mobile-dark staff tbm empty", watch)

        # 전체메뉴 — 준비중 배지 8개 · '모바일 TBM' 이름
        page.evaluate("() => { location.hash = '#/menu'; }")
        page.wait_for_timeout(600)
        page.click(".acc-btn[data-k='duty']")
        page.wait_for_timeout(450)
        menu_txt = " ".join(page.locator(".acc-link").all_text_contents())
        soon_n = page.locator(".acc-soon").count()
        if soon_n != 8:
            fail("menu soon badges", f"준비중 배지 {soon_n}개 (8 기대)")
        if "모바일 TBM" not in menu_txt or "TBM 일지" in menu_txt:
            fail("menu tbm name", "모바일 TBM 이름 아님: " + menu_txt[:160])
        if "주간 근무표" not in menu_txt or "준비중" not in menu_txt:
            fail("menu soon text", "준비중 배지/메뉴 누락")
        if page.locator(".acc-badge").count() != 0:
            fail("menu pending badge", "서명 대기 없는데 배지가 보임")
        shot(page, "v21-mobile-menu-soon-badges-dark", element=".home-menu")
        measure(page, "mobile-dark menu soon", watch)
        logout(page, watch)

        # ================= 2) 관리자 — 개설 → 초대 대상자 선택 =================
        print("=== 2) 모바일 390×844 다크 — 관리자(kim.dh) TBM 개설 ===")
        login(page, ADMIN, watch)
        page.evaluate("() => { location.hash = '#/tbm'; }")
        page.wait_for_timeout(800)
        if page.locator("#tbmNewLink").count() != 1:
            fail("admin tbm empty", "새 TBM 개설 버튼 없음")
        shot(page, "v21-mobile-tbm-admin-empty-dark")
        measure(page, "mobile-dark admin tbm empty", watch)

        page.click("#tbmNewLink")
        page.wait_for_selector("#tbmForm", state="visible")
        page.wait_for_timeout(300)
        page.wait_for_selector("#tbmInvList .tbm-inv-row", timeout=8000)
        date_val = page.input_value("#tbmDate")
        if not (len(date_val) == 10 and date_val[4] == "-" and date_val[7] == "-"):
            fail("tbm new date", "날짜 기본값이 오늘 날짜 형식이 아님: " + date_val)
        row_count = page.locator("#tbmInvList .tbm-inv-row").count()
        if row_count < 7:
            fail("tbm new candidates", f"활성 계정 후보 {row_count}명 (7명 이상 기대)")
        note(f"tbm new: default date={date_val} · candidates={row_count}")
        shot(page, "v21-mobile-tbm-new-form-dark", full=True)
        measure(page, "mobile-dark tbm new", watch)

        # 소속 필터 (주간조 → 송민석 1명)
        teams = page.locator("#tbmFTeam option").all_inner_texts()
        if not any("주간조" in x for x in teams):
            fail("tbm new team options", "소속 필터에 주간조 없음: " + ",".join(teams))
        page.select_option("#tbmFTeam", "주간조")
        page.wait_for_timeout(250)
        if page.locator("#tbmInvList .tbm-inv-row").count() != 1 or "송민석" not in page.locator("#tbmInvList").inner_text():
            fail("tbm new team filter", "주간조 필터 결과가 송민석 1명이 아님: " + page.locator("#tbmInvList").inner_text()[:80])
        page.select_option("#tbmFTeam", "all")
        page.wait_for_timeout(200)

        # 이름·사번 검색
        page.fill("#tbmFQ", "0417")
        page.wait_for_timeout(250)
        if page.locator("#tbmInvList .tbm-inv-row").count() != 1 or "송민석" not in page.locator("#tbmInvList").inner_text():
            fail("tbm new search", "사번 검색 결과 이상: " + page.locator("#tbmInvList").inner_text()[:80])
        page.fill("#tbmFQ", "")
        page.wait_for_timeout(250)

        # 전체 선택 / 해제
        page.click("#tbmPickAllBtn")
        page.wait_for_timeout(200)
        picked = page.locator("#tbmInvCount").inner_text()
        if picked != f"{row_count}명 선택":
            fail("tbm new pick all", f"전체 선택 후 '{picked}' (기대 {row_count}명 선택)")
        page.click("#tbmPickClearBtn")
        page.wait_for_timeout(200)
        if page.locator("#tbmInvCount").inner_text() != "0명 선택":
            fail("tbm new pick clear", "전체 해제 후 0명 선택이 아님: " + page.locator("#tbmInvCount").inner_text())

        # 초대 대상: 송민석(ms.song) · 테스트-휴대폰(test.phone) 체크
        def check_row(name):
            row = page.locator("#tbmInvList .tbm-inv-row", has_text=name).first
            row.locator("input[type='checkbox']").check()
        check_row("송민석")
        check_row("테스트-휴대폰")
        page.wait_for_timeout(250)
        if page.locator("#tbmInvCount").inner_text() != "2명 선택":
            fail("tbm new select 2", "2명 선택 표시 아님: " + page.locator("#tbmInvCount").inner_text())

        # 내용 입력
        page.fill("#tbmTitle", "[검증] 검색대 근무 전 모바일 TBM")
        page.select_option("#tbmZone", "검색대")
        page.fill("#tbmWork", "정문·검색대 출입통제와 방문객 안내, 정기 순찰")
        page.fill("#tbmHazards", "출입 차량과 보행자 동선 겹침 · 계단 결빙")
        page.fill("#tbmMeasures", "유도선 안쪽 보행 · 2인 1조 순찰 · 미끄럼 방지 매트 확인")
        page.locator("#tbmInvList").scroll_into_view_if_needed()
        page.wait_for_timeout(250)
        shot(page, "v21-mobile-tbm-new-filled-dark", full=True)

        # 빈 초대 검증: 전체 해제 후 제출 → 오류 메시지(폼 검증)
        page.click("#tbmPickClearBtn")
        page.click("#tbmSubmit")
        page.wait_for_timeout(350)
        if not page.locator("#tbmMsg.on").is_visible() or "초대 대상자" not in page.locator("#tbmMsg").inner_text():
            fail("tbm new empty invite guard", "초대 대상자 미선택 오류가 표시되지 않음")
        page.locator("#tbmSubmit").scroll_into_view_if_needed()
        shot(page, "v21-mobile-tbm-new-error-dark", element="#tbmForm")
        check_row("송민석")
        check_row("테스트-휴대폰")
        page.wait_for_timeout(200)

        # 개설 제출 → 상세로 이동
        page.click("#tbmSubmit")
        page.wait_for_function("() => /^#\\/tbm\\/p\\/\\d+/.test(location.hash)", timeout=10000)
        page.wait_for_selector("#tbmAdminPanel", timeout=10000)
        page.wait_for_timeout(500)
        tbm_id = page.evaluate("() => Number((location.hash.match(/#\\/tbm\\/p\\/(\\d+)/) || [])[1] || 0)")
        note(f"created TBM id={tbm_id}")
        detail_txt = page.locator("#tbmDetail").inner_text()
        if "서명 0 / 2명" not in detail_txt:
            fail("tbm detail admin empty", "진행률 '서명 0 / 2명' 없음: " + detail_txt[:160])
        if "미서명자" not in detail_txt or "송민석" not in page.locator("#tbmUnsigned").inner_text() or "테스트-휴대폰" not in page.locator("#tbmUnsigned").inner_text():
            fail("tbm detail admin empty", "미서명자 명단에 초대자 2명이 안 보임")
        if page.locator("#tbmSignGrid").count() != 0:
            fail("tbm detail admin empty", "서명 전인데 서명 카드 그리드가 있음")
        if page.locator("#tbmPrintBtn").count() != 1 or page.locator("#tbmCsvLink").count() != 1 or page.locator("#tbmStatusBtn").count() != 1:
            fail("tbm detail admin empty", "인쇄/CSV/마감 버튼 누락")
        if page.locator("#tbmPrintWrap").inner_text().find("모바일 TBM 서명부") < 0:
            fail("tbm print wrap", "인쇄 전용 서명부 내용이 없음")
        shot(page, "v21-mobile-tbm-detail-admin-empty-dark", full=True)
        measure(page, "mobile-dark tbm detail admin empty", watch)

        # CSV 다운로드(개설 직후 — 미서명 2명)
        with page.expect_download(timeout=8000) as dl:
            page.click("#tbmCsvLink")
        csv_fn = dl.value.suggested_filename
        csv_raw = open(dl.value.path(), "rb").read()
        if csv_fn != f"hs2-tbm-{tbm_id}-signatures.csv":
            fail("tbm csv download", "파일명 이상: " + csv_fn)
        if not csv_raw.startswith(b"\xef\xbb\xbf") or "미서명" not in csv_raw.decode("utf-8"):
            fail("tbm csv download", "BOM 또는 미서명 행 없음")
        notes.append(f"csv(개설 직후): {csv_fn} {len(csv_raw)}b")
        watch.drain("tbm csv download")
        logout(page, watch)

        # ================= 3) 직원(ms.song) — 서명 대기 → 터치 자필 서명 =================
        print("=== 3) 모바일 390×844 다크 — 직원(ms.song) 터치 자필 서명 ===")
        login(page, STAFF, watch)
        page.evaluate("() => { location.hash = '#/tbm'; }")
        page.wait_for_selector("#tbmList .tbm-item", timeout=8000)
        page.wait_for_timeout(400)
        banner_txt = page.locator("#tbmPendingBanner").inner_text()
        if "서명 대기 1건" not in banner_txt:
            fail("staff tbm pending banner", "상단 서명 대기 배너 없음: " + banner_txt[:80])
        item_txt = page.locator("#tbmList").inner_text()
        if "[검증] 검색대 근무 전 모바일 TBM" not in item_txt or "서명 대기" not in item_txt:
            fail("staff tbm list pending", "초대 TBM 카드/서명 대기 표시 없음: " + item_txt[:120])
        shot(page, "v21-mobile-tbm-staff-pending-dark")
        measure(page, "mobile-dark staff tbm pending", watch)

        # 전체메뉴 — '서명 대기 1건' 배지
        page.evaluate("() => { location.hash = '#/menu'; }")
        page.wait_for_timeout(500)
        page.click(".acc-btn[data-k='safety']")
        page.wait_for_timeout(450)
        badge_txt = page.locator(".acc-badge").inner_text() if page.locator(".acc-badge").count() else ""
        if badge_txt != "서명 대기 1건":
            fail("menu pending badge", "모바일 TBM 옆 '서명 대기 1건' 배지 아님: '" + badge_txt + "'")
        shot(page, "v21-mobile-menu-pending-badge-dark", element=".home-menu")
        measure(page, "mobile-dark menu pending", watch)

        # 상세 → 서명 패드
        page.evaluate("(id) => { location.hash = '#/tbm/p/' + id; }", tbm_id)
        page.wait_for_selector("#tbmPad", timeout=8000)
        page.wait_for_timeout(500)
        detail_txt = page.locator("#tbmDetail").inner_text()
        for kw in ("작업·근무 내용", "위험요인", "안전대책", "내 자필 서명", "✍️ 자필 서명 완료", "지우기"):
            if kw not in detail_txt:
                fail("staff tbm detail", "항목 누락: " + kw)
        if page.locator("#tbmAdminPanel").count() != 0:
            fail("staff tbm detail", "직원에게 관리자 서명 현황 패널이 보임")
        shot(page, "v21-mobile-tbm-sign-pad-dark")
        measure(page, "mobile-dark staff tbm detail", watch)

        # 빈 캔버스 제출 방지
        page.click("#tbmSignBtn")
        page.wait_for_timeout(350)
        msg_txt = page.locator("#tbmSignMsg").inner_text()
        if "서명" not in msg_txt or not page.locator("#tbmSignMsg.on").is_visible():
            fail("tbm sign empty guard", "빈 캔버스 제출 오류 안내 없음: '" + msg_txt + "'")
        shot(page, "v21-mobile-tbm-sign-empty-dark", element="#tbmSignCard")

        # 터치로 자필 서명 (CDP touch events)
        page.locator("#tbmPad").scroll_into_view_if_needed()
        page.wait_for_timeout(250)
        box = page.locator("#tbmPad").bounding_box()
        cdp = ctx.new_cdp_session(page)
        draw_touch(cdp, page, box, SIGNATURE_PTS)
        has_ink = page.evaluate("() => typeof TBM !== 'undefined' && !!TBM.pad && !!TBM.pad.hasInk")
        if not has_ink:
            fail("tbm sign pad touch", "터치 드로잉 후 hasInk=false")
        page.wait_for_timeout(200)
        shot(page, "v21-mobile-tbm-sign-pad-drawn-dark", element="#tbmSignCard")

        # 지우기 → 잉크 초기화 확인 후 다시 서명
        page.click("#tbmPadClear")
        page.wait_for_timeout(200)
        if page.evaluate("() => typeof TBM !== 'undefined' && !!TBM.pad && !!TBM.pad.hasInk"):
            fail("tbm sign pad clear", "지우기 후 hasInk 가 초기화되지 않음")
        box = page.locator("#tbmPad").bounding_box()
        draw_touch(cdp, page, box, SIGNATURE_PTS)
        if not page.evaluate("() => typeof TBM !== 'undefined' && !!TBM.pad && !!TBM.pad.hasInk"):
            fail("tbm sign pad touch 2", "다시 그린 뒤 hasInk=false")

        # 자필 서명 완료 제출
        page.click("#tbmSignBtn")
        page.wait_for_selector("#tbmSignedCard", timeout=10000)
        page.wait_for_timeout(400)
        done_txt = page.locator("#tbmSignedCard").inner_text()
        if "자필 서명 완료" not in done_txt or "제출" not in done_txt:
            fail("tbm sign submit", "서명 완료 카드 문구 없음: " + done_txt[:100])
        img_ok = page.evaluate("""() => {
          const img = document.querySelector('#tbmSignedCard img.tbm-done-img');
          if (!img) return { ok: false, why: 'img 없음' };
          const src = img.getAttribute('src') || '';
          const d = (typeof TBM !== 'undefined' && TBM.detail && TBM.detail.invite) || {};
          return { ok: src.startsWith('data:image/png;base64,') && img.complete && img.naturalWidth > 0, len: (d.signatureData || '').length, w: img.naturalWidth, h: img.naturalHeight };
        }""")
        if not img_ok.get("ok"):
            fail("tbm sign submit", f"서명 이미지 렌더 이상: {img_ok}")
        if img_ok.get("len", 0) > 200 * 1024 * 1.37:
            fail("tbm sign submit", f"서명 DataURL 너무 큼: {img_ok.get('len')}자")
        notes.append(f"signature dataURL length={img_ok.get('len')} chars · img {img_ok.get('w')}x{img_ok.get('h')}")
        if page.locator("#tbmPad").count() != 0:
            fail("tbm sign submit", "서명 후에도 서명 패드가 남음")
        shot(page, "v21-mobile-tbm-signed-staff-dark", full=True)
        measure(page, "mobile-dark staff signed", watch)

        # 목록으로 돌아가면 서명 대기 배너 사라지고 '서명 완료'
        page.evaluate("() => { location.hash = '#/tbm'; }")
        page.wait_for_timeout(800)
        if page.locator(".tbm-pending").count() != 0:
            fail("staff tbm list after sign", "서명 후에도 서명 대기 배너가 남음")
        if "내 자필 서명 완료" not in page.locator("#tbmList").inner_text():
            fail("staff tbm list after sign", "서명 완료 표시 없음: " + page.locator("#tbmList").inner_text()[:100])
        shot(page, "v21-mobile-tbm-staff-done-list-dark")
        measure(page, "mobile-dark staff tbm list done", watch)
        logout(page, watch)

        # ================= 4) 관리자 — 자필 사인 취합 · 인쇄 · CSV · 마감 =================
        print("=== 4) 모바일 390×844 다크 — 관리자 서명 취합/인쇄/CSV/마감 ===")
        login(page, ADMIN, watch)
        page.evaluate("(id) => { location.hash = '#/tbm/p/' + id; }", tbm_id)
        page.wait_for_selector("#tbmSignGrid", timeout=8000)
        page.wait_for_timeout(500)
        panel_txt = page.locator("#tbmAdminPanel").inner_text()
        if "서명 1 / 2명" not in panel_txt:
            fail("admin detail after sign", "진행률 '서명 1 / 2명' 아님: " + panel_txt[:120])
        if page.locator("#tbmSignGrid .tbm-sign-card").count() != 1:
            fail("admin detail after sign", "서명 카드 1장이 아님")
        card_txt = page.locator("#tbmSignGrid").inner_text()
        if "송민석" not in card_txt or "TSS-2019-0417" not in card_txt or "서명" not in card_txt:
            fail("admin detail after sign", "서명 카드에 이름/사번/시각 누락: " + card_txt[:80])
        sig_ok = page.evaluate("""() => {
          const img = document.querySelector('#tbmSignGrid img.tbm-sign-img');
          return !!img && (img.getAttribute('src') || '').startsWith('data:image/png;base64,') && img.complete && img.naturalWidth > 0;
        }""")
        if not sig_ok:
            fail("admin detail after sign", "자필 서명 이미지가 렌더되지 않음")
        if "테스트-휴대폰" not in page.locator("#tbmUnsigned").inner_text() or "송민석" in page.locator("#tbmUnsigned").inner_text():
            fail("admin detail after sign", "미서명자 명단 이상: " + page.locator("#tbmUnsigned").inner_text()[:80])
        shot(page, "v21-mobile-tbm-detail-admin-signed-dark", full=True)
        measure(page, "mobile-dark admin detail signed", watch)

        # @media print 미리보기 — 인쇄 전용 표 레이아웃만 보이는지
        page.emulate_media(media="print")
        page.wait_for_timeout(350)
        pr = page.evaluate("""() => {
          const vis = el => el ? getComputedStyle(el).display !== 'none' : false;
          const wrap = document.querySelector('#tbmPrintWrap');
          const rows = document.querySelectorAll('#tbmPrintWrap .tbm-print-table tbody tr');
          return {
            wrap: vis(wrap), appbar: vis(document.querySelector('.appbar')), tabbar: vis(document.querySelector('#nav')),
            detail: vis(document.querySelector('#tbmDetail')), rows: rows.length,
            img: !!document.querySelector('#tbmPrintWrap img.tbm-print-sign'),
            nosign: !!document.querySelector('#tbmPrintWrap .tbm-print-nosign'),
            text: wrap ? wrap.innerText.slice(0, 200) : ''
          };
        }""")
        if not (pr["wrap"] and not pr["appbar"] and not pr["tabbar"] and not pr["detail"] and pr["rows"] == 2 and pr["img"] and pr["nosign"]):
            fail("tbm print preview", f"인쇄 레이아웃 이상: {pr}")
        shot(page, "v21-mobile-tbm-print-preview")
        pdf_path = f"{OUT}/v21-tbm-signsheet.pdf"
        try:
            page.pdf(path=pdf_path, format="A4", print_background=True)
            notes.append(f"pdf={pdf_path} ({os.path.getsize(pdf_path)}b)")
        except Exception as e:
            fail("tbm print pdf", "PDF 저장 실패: " + str(e)[:120])
        page.emulate_media(media="screen")
        page.wait_for_timeout(300)

        # CSV 다운로드(서명 후) — 서명 완료 1 · 미서명 1
        with page.expect_download(timeout=8000) as dl:
            page.locator("#tbmCsvLink").scroll_into_view_if_needed()
            page.click("#tbmCsvLink")
        csv2_raw = open(dl.value.path(), "rb").read()
        csv2_txt = csv2_raw.decode("utf-8")
        if not csv2_raw.startswith(b"\xef\xbb\xbf") or "ms.song" not in csv2_txt or ",서명 완료," not in csv2_txt or "test.phone" not in csv2_txt or ",미서명," not in csv2_txt:
            fail("tbm csv after sign", "CSV 서명 결과 이상: " + csv2_txt[:200])
        notes.append(f"csv(서명 후): rows 서명 완료/미서명 포함 {len(csv2_raw)}b")
        watch.drain("tbm csv after sign")

        # 마감하기
        page.click("#tbmStatusBtn")
        page.wait_for_timeout(1100)
        panel_txt2 = page.locator("#tbmAdminPanel").inner_text()
        if "다시 열기" not in page.locator("#tbmStatusBtn").inner_text() or "마감" not in panel_txt2:
            fail("tbm status close", "마감 전환 후 표시 이상: " + page.locator("#tbmStatusBtn").inner_text())
        shot(page, "v21-mobile-tbm-closed-admin-dark")
        measure(page, "mobile-dark admin closed", watch)
        page.wait_for_timeout(2300)
        logout(page, watch)

        # ================= 5) 모바일 라이트(삼성 인터넷) — 마감 상태 직원 + 비초대/비관리 + 준비중 =================
        print("=== 5) 모바일 390×844 라이트(삼성 인터넷 UA) ===")
        ctx.close()
        ctx = browser.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2,
                                  color_scheme="light", locale="ko-KR", is_mobile=True, has_touch=True,
                                  user_agent=UA_SAMSUNG, accept_downloads=True)
        page = ctx.new_page()
        watch = Watch(page, ignore=("/api/me",))
        login(page, PHONE, watch)
        page.evaluate("() => { location.hash = '#/tbm'; }")
        page.wait_for_selector("#tbmList .tbm-item", timeout=8000)
        page.wait_for_timeout(400)
        if page.locator(".tbm-pending").count() != 0:
            fail("closed phone list", "마감된 TBM 인데 서명 대기 배너가 보임")
        list_txt = page.locator("#tbmList").inner_text()
        if "마감됨" not in list_txt:
            fail("closed phone list", "마감 표시 없음: " + list_txt[:100])
        shot(page, "v21-mobile-tbm-closed-staff-list-light")
        measure(page, "mobile-light closed staff list", watch)
        page.evaluate("(id) => { location.hash = '#/tbm/p/' + id; }", tbm_id)
        page.wait_for_timeout(900)
        d_txt = page.locator("#tbmDetail").inner_text()
        if "마감된 TBM입니다" not in d_txt or page.locator("#tbmPad").count() != 0:
            fail("closed phone detail", "마감 안내/패드 없음: " + d_txt[:120])
        shot(page, "v21-mobile-tbm-closed-staff-light", full=True)
        measure(page, "mobile-light closed staff detail", watch)
        logout(page, watch)

        # 비초대 직원 — 상세 403 · 개설 화면 차단
        login(page, PC, watch)
        page.evaluate("(id) => { location.hash = '#/tbm/p/' + id; }", tbm_id)
        page.wait_for_timeout(800)
        d_txt = page.locator("#tbmDetail").inner_text()
        if "초대된 근무자만" not in d_txt or "자필 서명" not in d_txt:
            fail("non-invited detail", "비초대 403 안내 없음: " + d_txt[:120])
        if page.locator("#tbmPad").count() != 0:
            fail("non-invited detail", "비초대 직원에게 서명 패드가 보임")
        shot(page, "v21-mobile-tbm-denied-light")
        watch.clear()  # 기대한 403(초대되지 않은 TBM 상세)은 오류로 집계하지 않음
        page.evaluate("() => { location.hash = '#/tbm/new'; }")
        page.wait_for_timeout(500)
        if "관리자만 TBM을 개설할 수 있습니다" not in page.locator("#view").inner_text():
            fail("staff tbm new", "직원 개설 화면 차단 안내 없음")
        measure(page, "mobile-light staff tbm new blocked", watch)

        # 준비중 메뉴 8종 — 🚧 준비 중입니다 + 홈으로/전체메뉴 버튼
        for r in SOON_ROUTES:
            page.evaluate("(h) => { location.hash = h; }", r)
            page.wait_for_timeout(450)
            if page.locator("#soonCard").count() != 1:
                fail("soon screen " + r, "soon-card 없음")
                continue
            st = page.locator("#soonCard").inner_text()
            if "🚧" not in st or "준비 중입니다" not in st or "홈으로" not in st or "전체메뉴" not in st:
                fail("soon screen " + r, "안내 문구/버튼 누락: " + st[:120])
            if page.locator("#view table.tb, #view .gate-list, #view #listBody").count() != 0:
                fail("soon screen " + r, "가짜 샘플 데이터가 남아 있음")
            measure(page, "mobile-light soon " + r, watch)
        page.evaluate("() => { location.hash = '#/shift/table'; }")
        page.wait_for_timeout(500)
        shot(page, "v21-mobile-soon-shift-light")
        # 버튼 동작: 홈으로 · 전체메뉴
        page.click("#soonCard a[data-to='#/']")
        page.wait_for_timeout(500)
        if not page.evaluate("() => location.hash === '#/'"):
            fail("soon home button", "홈으로 버튼이 #/ 로 이동하지 않음")
        page.evaluate("() => { location.hash = '#/about/org'; }")
        page.wait_for_timeout(500)
        page.click("#soonCard a[data-to='#/menu']")
        page.wait_for_timeout(500)
        if not page.evaluate("() => location.hash === '#/menu'"):
            fail("soon menu button", "전체메뉴 버튼이 #/menu 로 이동하지 않음")
        page.click(".acc-btn[data-k='team']")
        page.wait_for_timeout(400)
        shot(page, "v21-mobile-menu-soon-light", element=".home-menu")
        measure(page, "mobile-light menu after soon", watch)
        logout(page, watch)

        # 라이트 · 관리자 — 다시 열기 + 서명부 라이트 확인
        login(page, ADMIN, watch)
        page.evaluate("(id) => { location.hash = '#/tbm/p/' + id; }", tbm_id)
        page.wait_for_selector("#tbmAdminPanel", timeout=8000)
        page.wait_for_timeout(500)
        page.click("#tbmStatusBtn")
        page.wait_for_timeout(1000)
        if "마감하기" not in page.locator("#tbmStatusBtn").inner_text():
            fail("tbm status reopen light", "다시 열기 후 마감하기 버튼으로 돌아오지 않음")
        page.wait_for_timeout(200)
        shot(page, "v21-mobile-tbm-detail-admin-signed-light", full=True)
        measure(page, "mobile-light admin detail reopened", watch)
        sweep(page, "mobile-light", watch, [r for r in BASE_ROUTES if r not in ("#/tbm/new",)] + [f"#/tbm/p/{tbm_id}"])
        ctx.close()

        # ================= 6) 모바일 다크 스윕 (관리자) =================
        print("=== 6) 모바일 390×844 다크 스윕 ===")
        ctx = browser.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2,
                                  color_scheme="dark", locale="ko-KR", is_mobile=True, has_touch=True,
                                  user_agent=UA_ANDROID_CHROME, accept_downloads=True)
        page = ctx.new_page()
        watch = Watch(page, ignore=("/api/me",))
        login(page, ADMIN, watch)
        sweep(page, "mobile-dark", watch, BASE_ROUTES + [f"#/tbm/p/{tbm_id}"])
        # 전체메뉴 아코디언 열림 상태 스크린샷(다크)
        page.evaluate("() => { location.hash = '#/menu'; }")
        page.wait_for_timeout(500)
        page.click(".acc-btn[data-k='team']")
        page.wait_for_timeout(450)
        shot(page, "v21-mobile-menu-soon-dark", element=".home-menu")
        measure(page, "mobile-dark menu final", watch)
        ctx.close()

        # ================= 7) 데스크톱 1280×800 =================
        print("=== 7) 데스크톱 1280×800 ===")
        ctx = browser.new_context(viewport={"width": 1280, "height": 800}, device_scale_factor=1,
                                  color_scheme="dark", locale="ko-KR", user_agent=UA_DESKTOP)
        page = ctx.new_page()
        watch = Watch(page, ignore=("/api/me",))
        login(page, ADMIN, watch)
        shots = [("desktop-tbm-detail", f"#/tbm/p/{tbm_id}"), ("desktop-tbm-new", "#/tbm/new"),
                 ("desktop-tbm-list", "#/tbm"), ("desktop-menu", "#/menu"), ("desktop-soon-shift", "#/shift/table")]
        for name, route in shots:
            page.evaluate("(h) => { location.hash = h; }", route)
            page.wait_for_timeout(1100 if route.startswith("#/tbm/p/") else 700)
            shot(page, "v21-" + name)
            measure(page, "desktop " + route, watch)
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
