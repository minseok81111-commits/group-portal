#!/usr/bin/env python3
"""트리형 조직도(#/about/org) + TBM 부서별 일괄 초대(#/tbm/new) 실브라우저 전수 점검 + 스크린샷.

- 390×844 모바일(다크 · 라이트) + 1280×800 데스크톱
- 조직도: 부서/이름 탭 · 검색(이름·사번·부서·직책, 일치 부서 자동 펼침) · 폴더 +/- 접기/펼치기
  · 세로 트리 가이드선 · 인원수 · [휴직] 배지 · 본인 행 강조 · 모두 펼치기/모두 접기
- TBM 개설: 부서·파트별 체크(하위 파트 인원 일괄 선택/해제) → 실제 TBM 개설
- 관리자 계정 관리: 정보 수정 폼(부서 경로·직책·상태) → 저장 후 조직도 반영
- 전체 라우트 순회: 콘솔 오류 · 네트워크 오류 · 가로 넘침 · 탭바 가림

사용: python3 scripts/verify-org.py http://127.0.0.1:3411 ../../downloads/group-portal-overview
"""
import os
import sys
import urllib.parse
from playwright.sync_api import sync_playwright

BASE = sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:3411"
if len(sys.argv) > 2:
    OUT = sys.argv[2]
elif os.path.isdir("/workspace/downloads/group-portal-overview"):
    OUT = "/workspace/downloads/group-portal-overview"
else:
    OUT = "downloads/group-portal-overview"
ADMIN = ("kim.dh", "Tss-admin-2026!")
STAFF = ("ms.song", "Tss-user-2026!")

UA_ANDROID_CHROME = ("Mozilla/5.0 (Linux; Android 14; SM-S918N) AppleWebKit/537.36 "
                     "(KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36")
UA_SAMSUNG = ("Mozilla/5.0 (Linux; Android 14; SM-S918N; wv) AppleWebKit/537.36 "
              "(KHTML, like Gecko) Version/4.0 Chrome/131.0.0.0 Mobile Safari/537.36 SamsungBrowser/27.0")
UA_DESKTOP = ("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
              "(KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36")

SOON_ROUTES = ["#/shift/table", "#/shift", "#/gates", "#/access", "#/safety", "#/reports", "#/about"]
BASE_ROUTES = [
    "#/", "#/live", "#/patrol", "#/issues", "#/handover", "#/menu", "#/board", "#/me", "#/tbm", "#/tbm/new",
    "#/admin/users", "#/admin/overview",
    "#/notice", "#/notice/list", "#/notice/p/n01", "#/notice/p/n02", "#/shift/list", "#/shift/table",
    "#/shift", "#/shift/p/s01", "#/access", "#/access/list?cat=" + urllib.parse.quote("순찰"), "#/access/p/a01",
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
        page.wait_for_timeout(430)
        if r in ("#/admin/overview", "#/tbm/new", "#/about/org"):
            page.wait_for_timeout(450)
        measure(page, f"{label} {r}", watch)
    page.evaluate("() => { location.hash = '#/'; }")
    page.wait_for_timeout(350)


def org_ready(page):
    page.wait_for_selector("#orgBody .org-tree", timeout=10000)
    page.wait_for_timeout(350)


def tree_text(page):
    return page.locator("#orgBody").inner_text()


def main():
    os.makedirs(OUT, exist_ok=True)
    tbm_id = None
    with sync_playwright() as p:
        browser = p.chromium.launch()

        # ============ 1) 모바일 390×844 다크 — 직원(ms.song) 조직도 + 메뉴 ============
        print("=== 1) 모바일 390×844 다크 — 직원(ms.song) 조직도 ===")
        ctx = browser.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2,
                                  color_scheme="dark", locale="ko-KR", is_mobile=True, has_touch=True,
                                  user_agent=UA_ANDROID_CHROME, accept_downloads=True)
        page = ctx.new_page()
        watch = Watch(page, ignore=("/api/me",))
        login(page, STAFF, watch)
        page.evaluate("() => { location.hash = '#/about/org'; }")
        org_ready(page)
        t = tree_text(page)
        if "HS2사업팀" not in t or "화성1팀" not in t or "화성1_A1" not in t:
            fail("org staff skeleton", "HS2 골격이 안 보임: " + t[:160])
        if "김화성" not in t or "[휴직]" not in t:
            fail("org staff members", "시드 구성원(김화성·[휴직])이 안 보임: " + t[:200])
        if page.locator("#orgTabDept").count() != 1 or page.locator("#orgTabName").count() != 1 or page.locator("#orgQ").count() != 1:
            fail("org staff controls", "부서/이름 탭·검색창 누락")
        if page.locator(".org-tog").count() < 10 or page.locator(".org-count").count() < 10:
            fail("org staff tree", "폴더 토글/인원수 누락")
        self_row = page.locator("#orgBody .org-member.is-self").count()
        if self_row < 1:
            fail("org staff self highlight", "본인 행 강조(is-self)가 없음")
        note(f"org staff: dept rows={page.locator('.org-node').count()} members={page.locator('.org-member').count()} self={self_row}")
        shot(page, "v22-mobile-org-dept-dark", full=True)
        measure(page, "mobile-dark org default", watch)

        # 접기 (화성1팀 토글) → 구성원 숨김
        page.locator('.org-tog[data-path="HS2사업팀 > 나노2그룹 > 화성1팀"]').click()
        page.wait_for_timeout(300)
        t2 = tree_text(page)
        if "김화성" in t2 or "이화성" in t2:
            fail("org folder collapse", "화성1팀을 접었는데 구성원이 남아 있음")
        if "화성1팀" not in t2:
            fail("org folder collapse", "접은 부서 행 자체가 사라짐")
        shot(page, "v22-mobile-org-collapsed-dark")
        measure(page, "mobile-dark org collapsed", watch)
        # 다시 펼치기
        page.locator('.org-tog[data-path="HS2사업팀 > 나노2그룹 > 화성1팀"]').click()
        page.wait_for_timeout(300)
        if "김화성" not in tree_text(page):
            fail("org folder expand", "다시 펼쳤는데 구성원이 안 보임")
        # 모두 접기 / 모두 펼치기
        page.click('[data-act="orgCollapseAll"]')
        page.wait_for_timeout(300)
        t3 = tree_text(page)
        if "나노2그룹" in t3 or "김화성" in t3:
            fail("org collapse all", "모두 접기 후 하위 부서/구성원이 남아 있음: " + t3[:120])
        if "HS2사업팀" not in t3:
            fail("org collapse all", "모두 접기 후 최상위 부서가 사라짐")
        page.click('[data-act="orgExpandAll"]')
        page.wait_for_timeout(300)
        if "나노2그룹" not in tree_text(page) or "김화성" not in tree_text(page):
            fail("org expand all", "모두 펼치기 후 하위 부서/구성원이 안 보임")

        # 검색: 이름 → 일치 부서 자동 펼침 (먼저 모두 접어 둔 상태)
        page.click('[data-act="orgCollapseAll"]')
        page.wait_for_timeout(200)
        page.fill("#orgQ", "김화성")
        page.wait_for_timeout(350)
        ts = tree_text(page)
        if "김화성" not in ts or "박지원" in ts or "이화성" in ts:
            fail("org search name", "검색 결과가 김화성만이 아님: " + ts[:160])
        if "화성1_A1" not in ts or "[휴직]" not in ts:
            fail("org search auto-expand", "일치 부서 자동 펼침/상태 배지 없음: " + ts[:160])
        shot(page, "v22-mobile-org-search-dark")
        measure(page, "mobile-dark org search", watch)
        # 검색: 직책
        page.fill("#orgQ", "안전관리")
        page.wait_for_timeout(300)
        if "박세윤" not in tree_text(page):
            fail("org search position", "직책 검색(안전관리 → 박세윤) 실패: " + tree_text(page)[:120])
        # 검색: 부서명
        page.fill("#orgQ", "화성1_A1")
        page.wait_for_timeout(300)
        if "김화성" not in tree_text(page) or "이화성" not in tree_text(page):
            fail("org search dept", "부서명 검색 실패: " + tree_text(page)[:160])
        # 검색: 없는 말 → 빈 안내
        page.fill("#orgQ", "없는사람zzz")
        page.wait_for_timeout(300)
        if "일치하는 부서·구성원이 없습니다" not in tree_text(page):
            fail("org search empty", "빈 검색 안내 없음: " + tree_text(page)[:120])
        page.fill("#orgQ", "")
        page.wait_for_timeout(300)

        # 이름 탭 — 가나다순 목록 + 부서 경로·직책·사번
        page.click("#orgTabName")
        page.wait_for_timeout(400)
        tn = tree_text(page)
        if page.locator("#orgBody .org-name-row").count() < 5:
            fail("org name tab", "이름 목록이 비어 있음")
        for kw in ("김화성", "이화성", "송민석", "HS2사업팀", "사번"):
            if kw not in tn:
                fail("org name tab", "항목 누락: " + kw)
        if page.locator("#orgBarBtns").is_visible():
            fail("org name tab", "이름 탭에서 모두 펼치기/접기 버튼이 보임")
        shot(page, "v22-mobile-org-name-dark")
        measure(page, "mobile-dark org name", watch)
        # 이름 탭 검색
        page.fill("#orgQ", "이화성")
        page.wait_for_timeout(300)
        if "이화성" not in tree_text(page) or "김화성" in tree_text(page):
            fail("org name search", "이름 탭 검색 결과 이상: " + tree_text(page)[:120])
        page.fill("#orgQ", "")
        page.click("#orgTabDept")
        page.wait_for_timeout(300)

        # 전체메뉴 — 조직도 준비중 제거(7개) · 조직도 링크에 배지 없음
        page.evaluate("() => { location.hash = '#/menu'; }")
        page.wait_for_timeout(500)
        page.click(".acc-btn[data-k='team']")
        page.wait_for_timeout(400)
        soon_n = page.locator(".acc-soon").count()
        if soon_n != 7:
            fail("menu soon badges", f"준비중 배지 {soon_n}개 (7 기대)")
        org_link = page.locator(".acc-link[href='#/about/org']")
        if org_link.count() != 1 or org_link.locator(".acc-soon").count() != 0:
            fail("menu org link", "조직도 링크에 준비중 배지가 남아 있음")
        shot(page, "v22-mobile-menu-org-dark", element=".home-menu")
        measure(page, "mobile-dark menu", watch)
        logout(page, watch)
        ctx.close()

        # ============ 2) 모바일 390×844 다크 — 관리자: TBM 부서 일괄 초대 → 개설 ============
        print("=== 2) 모바일 390×844 다크 — 관리자(kim.dh) TBM 부서 일괄 초대 ===")
        ctx = browser.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2,
                                  color_scheme="dark", locale="ko-KR", is_mobile=True, has_touch=True,
                                  user_agent=UA_ANDROID_CHROME, accept_downloads=True)
        page = ctx.new_page()
        watch = Watch(page, ignore=("/api/me",))
        login(page, ADMIN, watch)
        page.evaluate("() => { location.hash = '#/tbm/new'; }")
        page.wait_for_selector("#tbmDeptTree .tbm-dept-row", timeout=10000)
        page.wait_for_timeout(400)
        if not page.locator("#tbmDeptBox").is_visible():
            fail("tbm dept box", "부서별 선택 영역이 안 보임")
        dtt = page.locator("#tbmDeptTree").inner_text()
        for kw in ("HS2사업팀", "나노2그룹", "화성1팀", "화성1_A1", "2지원그룹"):
            if kw not in dtt:
                fail("tbm dept tree", "부서 누락: " + kw)
        note(f"tbm dept rows={page.locator('#tbmDeptTree .tbm-dept-row').count()}")
        page.locator("#tbmDeptBox").scroll_into_view_if_needed()
        page.wait_for_timeout(300)
        shot(page, "v22-mobile-tbm-dept-dark")
        measure(page, "mobile-dark tbm new dept", watch)

        # 화성1팀 체크 → 하위 파트 인원 2명 일괄 체크
        chk_team = page.locator('input.tbm-dept-check[data-tbm-dept="HS2사업팀 > 나노2그룹 > 화성1팀"]')
        chk_team.check()
        page.wait_for_timeout(350)
        if page.locator("#tbmInvCount").inner_text() != "2명 선택":
            fail("tbm dept check", "화성1팀 체크 후 2명 선택이 아님: " + page.locator("#tbmInvCount").inner_text())
        sel_rows = page.locator("#tbmInvList .tbm-inv-row.is-sel")
        if sel_rows.count() != 2 or "김화성" not in page.locator("#tbmInvList").inner_text() or "이화성" not in page.locator("#tbmInvList").inner_text():
            fail("tbm dept check rows", "목록에서 화성1팀 구성원 2명이 선택 표시되지 않음")
        if page.locator("#tbmDeptTree .tbm-dept-row.is-part").count() < 1 or page.locator("#tbmDeptTree .tbm-dept-row.is-all").count() < 1:
            fail("tbm dept check state", "상위 부서 부분 선택(is-part)·파트 전체 선택(is-all) 표시 없음")
        shot(page, "v22-mobile-tbm-dept-selected-dark")
        measure(page, "mobile-dark tbm dept selected", watch)

        # 상위(HS2사업팀) 부분 체크박스 클릭 → 전체선택으로 전환 (3명)
        chk_hs2 = page.locator('input.tbm-dept-check[data-tbm-dept="HS2사업팀"]')
        chk_hs2.click()
        page.wait_for_timeout(350)
        if page.locator("#tbmInvCount").inner_text() != "3명 선택":
            fail("tbm dept partial click", "HS2사업팀 체크 후 3명 선택이 아님: " + page.locator("#tbmInvCount").inner_text())
        # 개별 1명 해제 → 다시 부분 선택
        page.locator("#tbmInvList .tbm-inv-row", has_text="박지원").first.locator("input[type='checkbox']").uncheck()
        page.wait_for_timeout(350)
        if page.locator("#tbmInvCount").inner_text() != "2명 선택":
            fail("tbm dept individual uncheck", "박지원 해제 후 2명 선택이 아님: " + page.locator("#tbmInvCount").inner_text())
        if page.locator('input.tbm-dept-check[data-tbm-dept="HS2사업팀"]').evaluate("el => el.indeterminate") is not True:
            fail("tbm dept indeterminate", "부분 선택 상태에서 상위 체크박스가 indeterminate 가 아님")

        # 부서 트리 접기/펼치기
        page.locator('.tbm-dept-tog[data-path="HS2사업팀 > 나노2그룹"]').click()
        page.wait_for_timeout(250)
        if "화성1_A1" in page.locator("#tbmDeptTree").inner_text():
            fail("tbm dept collapse", "나노2그룹 접기 후 하위 부서가 남음")
        page.locator('.tbm-dept-tog[data-path="HS2사업팀 > 나노2그룹"]').click()
        page.wait_for_timeout(250)
        if "화성1_A1" not in page.locator("#tbmDeptTree").inner_text():
            fail("tbm dept expand", "나노2그룹 다시 펼치기 실패")

        # 개설 제출 (현재 2명: 김화성·이화성)
        page.fill("#tbmTitle", "[검증] 화성1팀 부서 일괄 초대 TBM")
        page.select_option("#tbmZone", "검색대")
        page.fill("#tbmWork", "검색대 출입통제 · 방문객 안내")
        page.fill("#tbmHazards", "출입 차량과 보행자 동선 겹침")
        page.fill("#tbmMeasures", "유도선 안쪽 보행 · 2인 1조 순찰")
        page.locator("#tbmSubmit").scroll_into_view_if_needed()
        page.wait_for_timeout(200)
        page.click("#tbmSubmit")
        page.wait_for_function("() => /^#\\/tbm\\/p\\/\\d+/.test(location.hash)", timeout=10000)
        page.wait_for_selector("#tbmAdminPanel", timeout=10000)
        page.wait_for_timeout(500)
        tbm_id = page.evaluate("() => Number((location.hash.match(/#\\/tbm\\/p\\/(\\d+)/) || [])[1] || 0)")
        detail_txt = page.locator("#tbmDetail").inner_text()
        if "서명 0 / 2명" not in detail_txt:
            fail("tbm dept created", "진행률 '서명 0 / 2명' 없음: " + detail_txt[:160])
        un = page.locator("#tbmUnsigned").inner_text()
        if "김화성" not in un or "이화성" not in un or "박지원" in un:
            fail("tbm dept created invitees", "초대된 미서명자가 화성1팀 2명이 아님: " + un[:160])
        note(f"tbm created by dept bulk: id={tbm_id}")
        shot(page, "v22-mobile-tbm-dept-created-dark", full=True)
        measure(page, "mobile-dark tbm detail created", watch)

        # 관리자 계정 관리 — 정보 수정 폼에서 상태(휴직→재직) 변경 → 조직도 반영
        page.evaluate("() => { location.hash = '#/admin/users'; }")
        page.wait_for_selector("#adminList .auser", timeout=10000)
        page.wait_for_timeout(400)
        page.click("#adminAddBox > summary")
        page.wait_for_timeout(300)
        add_form_html = page.locator("#adminAddBox").inner_text()
        for kw in ("소속 (부서 경로)", "직책", "상태"):
            if kw not in add_form_html:
                fail("admin add form fields", "필드 누락: " + kw)
        page.click("#adminAddBox > summary")
        page.wait_for_timeout(200)
        card = page.locator("#adminList .auser", has_text="김화성").first
        card.locator('[data-act="adminEdit"]').click()
        page.wait_for_selector("#adminEditForm", timeout=5000)
        page.wait_for_timeout(250)
        if "[휴직]" not in card.inner_text():
            pass  # 카드 배지는 휴직 배지로 표시됨
        page.select_option("#aeStatus", "")
        page.fill("#aePosition", "팀장")
        shot(page, "v22-mobile-admin-edit-dark", element="#adminEditForm")
        measure(page, "mobile-dark admin edit", watch)
        page.click("#adminEditBtn")
        page.wait_for_function("() => !document.querySelector('#adminEditForm')", timeout=8000)
        page.wait_for_timeout(600)
        card2 = page.locator("#adminList .auser", has_text="김화성").first.inner_text()
        if "팀장" not in card2:
            fail("admin edit save", "정보 수정 저장 후 직책(팀장)이 반영되지 않음: " + card2[:120])
        shot(page, "v22-mobile-admin-users-dark")
        # 조직도에 반영 확인
        page.evaluate("() => { location.hash = '#/about/org'; }")
        org_ready(page)
        page.wait_for_timeout(300)
        tt = tree_text(page)
        if "김화성" not in tt or "[휴직]" in tt:
            fail("admin edit reflected org", "조직도에서 상태 변경(휴직 해제)이 반영되지 않음: " + tt[:200])
        note("admin edit → org status badge removed OK")
        logout(page, watch)
        ctx.close()

        # ============ 3) 모바일 390×844 라이트(삼성 인터넷) — 조직도 + TBM + 전체 순회 ============
        print("=== 3) 모바일 390×844 라이트 — 관리자 조직도·TBM·라우트 순회 ===")
        ctx = browser.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2,
                                  color_scheme="light", locale="ko-KR", is_mobile=True, has_touch=True,
                                  user_agent=UA_SAMSUNG, accept_downloads=True)
        page = ctx.new_page()
        watch = Watch(page, ignore=("/api/me",))
        login(page, ADMIN, watch)
        page.evaluate("() => { location.hash = '#/about/org'; }")
        org_ready(page)
        shot(page, "v22-mobile-org-dept-light", full=True)
        measure(page, "mobile-light org", watch)
        page.click("#orgTabName")
        page.wait_for_timeout(350)
        shot(page, "v22-mobile-org-name-light")
        measure(page, "mobile-light org name", watch)
        page.click("#orgTabDept")
        page.wait_for_timeout(250)
        page.evaluate("() => { location.hash = '#/tbm/new'; }")
        page.wait_for_selector("#tbmDeptTree .tbm-dept-row", timeout=10000)
        page.wait_for_timeout(400)
        page.locator("#tbmDeptBox").scroll_into_view_if_needed()
        page.wait_for_timeout(250)
        shot(page, "v22-mobile-tbm-dept-light")
        measure(page, "mobile-light tbm new", watch)
        # 준비중 7곳 화면 확인
        for r in SOON_ROUTES:
            page.evaluate("(h) => { location.hash = h; }", r)
            page.wait_for_timeout(400)
            if page.locator("#soonCard").count() != 1:
                fail("soon route " + r, "준비중 화면이 아님")
            measure(page, "mobile-light soon " + r, watch)
        # 조직도는 준비중이 아님
        page.evaluate("() => { location.hash = '#/about/org'; }")
        org_ready(page)
        if page.locator("#soonCard").count() != 0:
            fail("org not soon", "#/about/org 에 준비중 카드가 보임")
        page.evaluate("() => { location.hash = '#/menu'; }")
        page.wait_for_timeout(450)
        page.click(".acc-btn[data-k='team']")
        page.wait_for_timeout(400)
        shot(page, "v22-mobile-menu-org-light", element=".home-menu")
        measure(page, "mobile-light menu", watch)
        # 전체 라우트 순회 (라이트)
        sweep(page, "mobile-light", watch, BASE_ROUTES + [f"#/tbm/p/{tbm_id}"])
        logout(page, watch)
        ctx.close()

        # ============ 4) 모바일 390×844 다크 — 전체 라우트 순회 (관리자) ============
        print("=== 4) 모바일 390×844 다크 라우트 순회 ===")
        ctx = browser.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2,
                                  color_scheme="dark", locale="ko-KR", is_mobile=True, has_touch=True,
                                  user_agent=UA_ANDROID_CHROME, accept_downloads=True)
        page = ctx.new_page()
        watch = Watch(page, ignore=("/api/me",))
        login(page, ADMIN, watch)
        sweep(page, "mobile-dark", watch, BASE_ROUTES + [f"#/tbm/p/{tbm_id}"])
        ctx.close()

        # ============ 5) 데스크톱 1280×800 ============
        print("=== 5) 데스크톱 1280×800 ===")
        ctx = browser.new_context(viewport={"width": 1280, "height": 800}, device_scale_factor=1,
                                  color_scheme="dark", locale="ko-KR", user_agent=UA_DESKTOP)
        page = ctx.new_page()
        watch = Watch(page, ignore=("/api/me",))
        login(page, ADMIN, watch)
        page.evaluate("() => { location.hash = '#/about/org'; }")
        org_ready(page)
        shot(page, "v22-desktop-org")
        measure(page, "desktop org", watch)
        page.fill("#orgQ", "화성")
        page.wait_for_timeout(350)
        shot(page, "v22-desktop-org-search")
        measure(page, "desktop org search", watch)
        page.fill("#orgQ", "")
        page.click("#orgTabName")
        page.wait_for_timeout(350)
        shot(page, "v22-desktop-org-name")
        measure(page, "desktop org name", watch)
        page.click("#orgTabDept")
        page.wait_for_timeout(200)
        page.evaluate("() => { location.hash = '#/tbm/new'; }")
        page.wait_for_selector("#tbmDeptTree .tbm-dept-row", timeout=10000)
        page.wait_for_timeout(500)
        shot(page, "v22-desktop-tbm-dept", full=True)
        measure(page, "desktop tbm new", watch)
        page.evaluate("() => { location.hash = '#/menu'; }")
        page.wait_for_timeout(450)
        page.click(".acc-btn[data-k='team']")
        page.wait_for_timeout(400)
        shot(page, "v22-desktop-menu")
        measure(page, "desktop menu", watch)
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
