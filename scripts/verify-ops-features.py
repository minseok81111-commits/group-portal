#!/usr/bin/env python3
"""운영·현장 기능 4종 실브라우저 전수 점검 + 스크린샷.

- 390×844 모바일(다크 · 라이트) + 1280×800 데스크톱
- 신규 화면: #/handover · 공지 읽음 현황(목록/상세/시트/CSV) · 전체 데이터 백업 버튼
             · #/me·#/menu 앱 추가 10초 안내 · 포털 오류·건의(직원 제출 → 관리자 처리완료)
- 신규 + 기존 전체 라우트 순회: 콘솔 오류 · 네트워크 오류 · 가로 넘침 · 탭바 가림
사용: python3 scripts/verify-ops-features.py http://127.0.0.1:3210 ../../downloads/group-portal-overview
"""
import json
import sys
import time
import urllib.parse
from playwright.sync_api import sync_playwright

BASE = sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:3210"
OUT = sys.argv[2] if len(sys.argv) > 2 else "downloads/group-portal-overview"
ADMIN = ("kim.dh", "Tss-admin-2026!")
STAFF = ("ms.song", "Tss-user-2026!")

UA_ANDROID_CHROME = ("Mozilla/5.0 (Linux; Android 14; SM-S918N) AppleWebKit/537.36 "
                     "(KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36")
UA_SAMSUNG = ("Mozilla/5.0 (Linux; Android 14; SM-S918N; wv) AppleWebKit/537.36 "
              "(KHTML, like Gecko) Version/4.0 Chrome/131.0.0.0 Mobile Safari/537.36 SamsungBrowser/27.0")
UA_DESKTOP = ("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
              "(KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36")

ROUTES = [
    "#/", "#/live", "#/patrol", "#/issues", "#/handover", "#/menu", "#/board", "#/gates", "#/me", "#/tbm",
    "#/admin/users", "#/admin/overview",
    "#/notice", "#/notice/list", "#/notice/p/n01", "#/notice/p/n02", "#/notice/p/n14",
    "#/shift", "#/shift/list", "#/shift/p/s01", "#/shift/table",
    "#/access", "#/access/list?cat=순찰", "#/access/p/a01",
    "#/safety", "#/safety/list", "#/safety/p/f01",
    "#/reports", "#/reports/list", "#/reports/p/r01",
    "#/about", "#/about/org", "#/about/member/m1",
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


def login(page, who, watch):
    page.goto(f"{BASE}/#/login", wait_until="networkidle")
    page.wait_for_selector("#loginForm", state="visible")
    page.fill("#lgId", who[0])
    page.fill("#lgPw", who[1])
    page.click("#loginBtn")
    # 첫 로그인이면 개인정보 동의 게이트
    page.wait_for_timeout(900)
    if page.locator("#privGate").is_visible():
        page.click(".pg-check .pg-check-t")
        page.click("#pgGo")
        page.wait_for_selector("#app", state="visible", timeout=15000)
    else:
        page.wait_for_selector("#app", state="visible", timeout=15000)
    page.wait_for_timeout(900)
    watch.drain("login " + who[0])


def logout(page, watch):
    page.evaluate("() => { const b = document.querySelector('#logoutBtn'); if (b) b.click(); }")
    page.wait_for_timeout(700)
    if page.locator("#privGate").is_visible():
        pass
    watch.drain("logout")


def measure(page, where, watch, mobile=True):
    """가로 넘침 · 탭바 가림 · 콘솔/네트워크 오류 검사"""
    page.wait_for_timeout(350)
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


def sweep(page, label, watch, is_admin=True):
    print(f"[sweep] {label}")
    for r in ROUTES:
        page.evaluate("(h) => { location.hash = h; }", r)
        page.wait_for_timeout(420)
        if r == "#/admin/overview":
            page.wait_for_timeout(500)
        measure(page, f"{label} {r}", watch)
    page.evaluate("() => { location.hash = '#/'; }")
    page.wait_for_timeout(350)


def main():
    with sync_playwright() as p:
        browser = p.chromium.launch()

        # ================= 1) 모바일 다크 · Android Chrome — 기능 동작 + 신규 화면 =================
        print("=== 모바일 390×844 다크 (Android Chrome) ===")
        ctx = browser.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2,
                                  color_scheme="dark", locale="ko-KR", is_mobile=True, has_touch=True,
                                  user_agent=UA_ANDROID_CHROME, accept_downloads=True)
        page = ctx.new_page()
        watch = Watch(page, ignore=("/api/me",))
        login(page, STAFF, watch)

        # --- 교대 인수인계: 직원이 UI 로 작성 ---
        page.evaluate("() => { location.hash = '#/handover'; }")
        page.wait_for_timeout(600)
        page.select_option("#hoZone", "정문")
        page.select_option("#hoShift", "주간")
        page.fill("#hoContent", "정문 방문객 차량 2대 사전 등록됨 · 후문 자동문 센서 점검 필요")
        page.click("#hoSubmit")
        page.wait_for_timeout(800)
        created = page.locator("#handoverList .ho-card").count()
        if created < 1:
            fail("handover create", "새 인수인계 카드가 목록에 없음")
        txt = page.locator("#handoverList").inner_text()
        if "다음 조 근무자 확인 대기" not in txt or "내가 작성" not in txt:
            fail("handover create", "본인 글 대기 표시 없음: " + txt[:120])
        if page.locator("#handoverList [data-act='handoverAck']").count() != 0:
            fail("handover create", "본인 글에 인계 확인 버튼이 보임")
        page.wait_for_timeout(200)
        shot(page, "v20-mobile-handover-staff-dark")
        measure(page, "mobile handover staff", watch)
        # 구역 필터
        page.click("#hoChips [data-zone='서문']")
        page.wait_for_timeout(300)
        if "서문 구역 인수인계가 없습니다" not in page.locator("#handoverList").inner_text():
            fail("handover filter", "서문 필터 결과 문구 없음")
        page.click("#hoChips [data-zone='all']")

        # --- #/menu : 앱 추가 10초 안내 + 오류·건의 제출 ---
        page.evaluate("() => { location.hash = '#/menu'; }")
        page.wait_for_timeout(600)
        if page.locator("#installGuideCard").count() != 1 or page.locator("#feedbackCard").count() != 1:
            fail("menu", "설치 안내/건의 카드 없음")
        and_plat = page.locator(".ig-plat.on .ig-plat-t").inner_text()
        if "안드로이드" not in and_plat:
            fail("menu install", "Android Chrome 기기 강조 이상: " + and_plat)
        if not page.locator(".ig-plat.on").get_attribute("open") is not None:
            fail("menu install", "현재 기기 안내가 펼쳐지지 않음")
        page.locator("#installGuideCard").scroll_into_view_if_needed()
        page.wait_for_timeout(400)
        shot(page, "v20-mobile-menu-install-dark", element="#installGuideCard")
        measure(page, "mobile menu bottom", watch)
        page.locator("#feedbackCard").scroll_into_view_if_needed()
        page.wait_for_timeout(300)
        page.select_option("#fbCategory", "건의")
        page.fill("#fbContent", "근무표에 이번 주 표시가 있으면 좋겠어요")
        page.click("#fbSubmit")
        page.wait_for_timeout(700)
        if page.locator("#fbDone").is_hidden():
            fail("feedback submit", "접수 완료 문구가 보이지 않음")
        if page.locator("#fbContent").input_value() != "":
            fail("feedback submit", "제출 후 내용이 비워지지 않음")
        shot(page, "v20-mobile-menu-feedback-dark", element="#feedbackCard")
        page.wait_for_timeout(2600)  # 토스트 사라진 뒤
        # 다른 기기 안내 펼침 확인(삼성 인터넷 · 아이폰 사파리)
        page.locator(".ig-plat").nth(1).locator("summary").click()
        page.locator(".ig-plat").nth(2).locator("summary").click()
        page.wait_for_timeout(300)
        guide_txt = page.locator("#installGuideCard").inner_text()
        for kw in ("오른쪽 아래", "아래 가운데", "공유 버튼", "홈 화면에 추가", "위로 올려"):
            if kw not in guide_txt:
                fail("menu install", "안내 문구 누락: " + kw)
        shot(page, "v20-mobile-menu-install-all-dark", full=True)
        measure(page, "mobile menu install all", watch)

        # --- #/me : 설치 안내 · 건의 · 테마 카드 자리 유지 ---
        page.evaluate("() => { location.hash = '#/me'; }")
        page.wait_for_timeout(700)
        if page.locator("#installGuideCard").count() != 1 or page.locator("#feedbackCard").count() != 1:
            fail("me", "#/me 설치 안내/건의 카드 없음")
        shot(page, "v20-mobile-me-dark", full=True)
        measure(page, "mobile me", watch)

        # --- 공지 읽음: 상세 진입 자동 기록 ---
        page.evaluate("() => { location.hash = '#/notice/p/n01'; }")
        page.wait_for_timeout(900)
        stat = page.locator("#noticeReadStat").inner_text()
        if "읽음" not in stat or "전체" not in stat:
            fail("notice detail", "읽음 표시 없음: " + stat)
        if "읽음 0 /" in stat:
            fail("notice auto read", "상세 진입 후 읽음 수가 0: " + stat)
        notes.append("staff notice detail stat: " + stat)
        shot(page, "v20-mobile-notice-detail-staff-dark")
        measure(page, "mobile notice detail staff", watch)

        page.evaluate("() => { location.hash = '#/notice/list'; }")
        page.wait_for_timeout(700)
        list_txt = page.locator("#listBody").inner_text()
        if "읽음" not in list_txt or "전체" not in list_txt:
            fail("notice list", "읽음 N / 전체 M명 표시 없음")
        if page.locator("#listBody [data-act='noticeReads']").count() != 0:
            fail("notice list staff", "직원에게 읽음 현황 버튼이 보임")
        shot(page, "v20-mobile-notice-list-staff-dark")
        measure(page, "mobile notice list staff", watch)
        watch.drain("staff flow")
        logout(page, watch)

        # ================= 2) 관리자 — 읽음 현황 · 백업 · 건의 처리 · 인계 확인 =================
        login(page, ADMIN, watch)
        page.evaluate("() => { location.hash = '#/notice/list'; }")
        page.wait_for_timeout(800)
        btn_count = page.locator("#listBody [data-act='noticeReads']").count()
        if btn_count < 1:
            fail("notice list admin", "읽음 현황 버튼이 없음")
        shot(page, "v20-mobile-notice-list-admin-dark")
        measure(page, "mobile notice list admin", watch)

        page.locator("#listBody [data-act='noticeReads']").first.click()
        page.wait_for_timeout(800)
        if not page.locator("#noticeReadsSheet").is_visible():
            fail("notice reads sheet", "시트가 열리지 않음")
        sheet_txt = page.locator("#noticeReadsBody").inner_text()
        for kw in ("읽음", "전체", "미열람자", "읽은 인원", "엑셀(CSV) 다운로드"):
            if kw not in sheet_txt:
                fail("notice reads sheet", "항목 누락: " + kw)
        if "ms.song" in sheet_txt or "송민석" not in sheet_txt:
            pass
        csv_href = page.locator("#noticeReadsBody a[download]").get_attribute("href")
        if not csv_href or not csv_href.startswith("/api/notices/") or not csv_href.endswith("/reads.csv"):
            fail("notice reads sheet", "CSV 링크 이상: " + str(csv_href))
        notes.append("notice reads sheet: " + sheet_txt.replace("\n", " / ")[:120])
        shot(page, "v20-mobile-notice-reads-sheet-dark")
        # 시트 내부 가로 넘침 없음
        ov = page.evaluate("() => { const c = document.querySelector('#noticeReadsSheet .sheet-card'); return c ? Math.round(c.getBoundingClientRect().width) : 0; }")
        if ov <= 0 or ov > 390:
            fail("notice reads sheet", f"시트 폭 이상 {ov}")
        page.click("#noticeReadsSheet [data-act='closeReads']")
        page.wait_for_timeout(300)

        # 읽음 현황 CSV 실제 다운로드
        with page.expect_download(timeout=8000) as dl:
            page.evaluate("""(href) => { const a = document.createElement('a'); a.href = href; a.download = ''; document.body.appendChild(a); a.click(); a.remove(); }""", csv_href)
        csv_path = dl.value.path()
        head = open(csv_path, "rb").read(200)
        if not head.startswith(b"\xef\xbb\xbf"):
            fail("notice reads csv", "UTF-8 BOM 없음")
        notes.append("reads.csv bytes=" + str(len(open(csv_path, 'rb').read())))
        watch.drain("admin reads csv")

        # 공지 상세(관리자) — 읽음 현황 버튼 + 표시
        page.evaluate("() => { location.hash = '#/notice/p/n01'; }")
        page.wait_for_timeout(800)
        if page.locator(".a-actions [data-act='noticeReads']").count() != 1:
            fail("notice detail admin", "상세 읽음 현황 버튼 없음")
        shot(page, "v20-mobile-notice-detail-admin-dark")
        measure(page, "mobile notice detail admin", watch)

        # 운영 현황 — 백업 버튼 · 건의 접수 처리완료
        page.evaluate("() => { location.hash = '#/admin/overview'; }")
        page.wait_for_timeout(1200)
        if page.locator("#ovBackupLink").count() != 1:
            fail("admin overview", "백업 버튼 없음")
        shot(page, "v20-mobile-admin-overview-top-dark")
        measure(page, "mobile admin overview top", watch)
        page.locator("#ovFeedbacks").scroll_into_view_if_needed()
        page.wait_for_timeout(500)
        fb_txt = page.locator("#ovFeedbacks").inner_text()
        if "포털 오류·건의 접수" not in fb_txt or "근무표에 이번 주 표시" not in fb_txt:
            fail("admin feedbacks", "직원이 보낸 건의가 목록에 없음: " + fb_txt[:120])
        shot(page, "v20-mobile-admin-feedbacks-dark")
        done_btn = page.locator("#ovFeedbacks [data-act='fbDone']").first
        done_btn.click()
        page.wait_for_timeout(700)
        fb_txt2 = page.locator("#ovFeedbacks").inner_text()
        if "처리완료" not in fb_txt2:
            fail("admin feedbacks", "처리완료 전환 후 표시 없음")
        shot(page, "v20-mobile-admin-feedbacks-done-dark")
        measure(page, "mobile admin feedbacks", watch)
        page.wait_for_timeout(2500)

        # 백업 다운로드(실제 클릭)
        with page.expect_download(timeout=10000) as dl2:
            page.locator("#ovBackupLink").scroll_into_view_if_needed()
            page.click("#ovBackupLink")
        bk_filename = dl2.value.suggested_filename
        bk_path = dl2.value.path()
        bk = json.load(open(bk_path, encoding="utf-8"))
        if not bk_filename.startswith("hs2-portal-backup-") or not bk_filename.endswith(".json"):
            fail("backup download", "파일명 형식 이상: " + bk_filename)
        raw = open(bk_path, encoding="utf-8").read()
        if "password_hash" in raw or "$2b$" in raw or "gp_sid" in raw:
            fail("backup download", "민감 정보가 백업에 포함됨")
        if not bk.get("notices") or not bk.get("handovers") or not bk.get("feedbacks") or not bk.get("accounts"):
            fail("backup download", "백업 섹션 비어 있음")
        notes.append(f"backup: {bk_filename} counts={bk['meta']['counts']}")
        watch.drain("backup download")

        # 인수인계: 다음 조(관리자)가 ✅ 인계 확인
        page.evaluate("() => { location.hash = '#/handover'; }")
        page.wait_for_timeout(800)
        ack_btn = page.locator("#handoverList [data-act='handoverAck']").first
        if ack_btn.count() == 0:
            fail("handover admin", "인계 확인 버튼이 없음")
        else:
            ack_btn.click()
            page.wait_for_timeout(800)
            t = page.locator("#handoverList").inner_text()
            if "확인" not in t or "김도현" not in t:
                fail("handover admin ack", "확인자 표시 없음: " + t[:120])
            if page.locator("#handoverList [data-act='handoverAck']").count() != 0:
                fail("handover admin ack", "확인 후에도 버튼이 남음")
        page.wait_for_timeout(200)
        shot(page, "v20-mobile-handover-admin-acked-dark")
        measure(page, "mobile handover admin", watch)
        page.wait_for_timeout(2200)

        # 전체 라우트 순회 (모바일 다크 · 관리자)
        sweep(page, "mobile-dark", watch)
        ctx.close()

        # ================= 3) 모바일 라이트 · 삼성 인터넷 =================
        print("=== 모바일 390×844 라이트 (삼성 인터넷 UA) ===")
        ctx = browser.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2,
                                  color_scheme="light", locale="ko-KR", is_mobile=True, has_touch=True,
                                  user_agent=UA_SAMSUNG)
        page = ctx.new_page()
        watch = Watch(page, ignore=("/api/me",))
        login(page, ADMIN, watch)
        page.evaluate("() => { location.hash = '#/handover'; }")
        page.wait_for_timeout(800)
        shot(page, "v20-mobile-handover-light")
        measure(page, "mobile light handover", watch)
        page.evaluate("() => { location.hash = '#/menu'; }")
        page.wait_for_timeout(700)
        sam = page.locator(".ig-plat.on .ig-plat-t").inner_text()
        if "삼성" not in sam:
            fail("samsung ua", "삼성 인터넷 기기 강조 이상: " + sam)
        page.locator("#installGuideCard").scroll_into_view_if_needed()
        page.wait_for_timeout(400)
        shot(page, "v20-mobile-menu-install-light", element="#installGuideCard")
        page.locator("#feedbackCard").scroll_into_view_if_needed()
        page.wait_for_timeout(300)
        shot(page, "v20-mobile-menu-feedback-light", element="#feedbackCard")
        measure(page, "mobile light menu", watch)
        page.evaluate("() => { location.hash = '#/notice/list'; }")
        page.wait_for_timeout(800)
        shot(page, "v20-mobile-notice-list-admin-light")
        measure(page, "mobile light notice list", watch)
        page.locator("#listBody [data-act='noticeReads']").first.click()
        page.wait_for_timeout(800)
        shot(page, "v20-mobile-notice-reads-sheet-light")
        page.click("#noticeReadsSheet [data-act='closeReads']")
        page.evaluate("() => { location.hash = '#/admin/overview'; }")
        page.wait_for_timeout(1200)
        page.locator("#ovFeedbacks").scroll_into_view_if_needed()
        page.wait_for_timeout(500)
        shot(page, "v20-mobile-admin-feedbacks-light")
        measure(page, "mobile light admin feedbacks", watch)
        page.evaluate("() => { location.hash = '#/me'; }")
        page.wait_for_timeout(800)
        shot(page, "v20-mobile-me-light", full=True)
        measure(page, "mobile light me", watch)
        sweep(page, "mobile-light", watch)
        ctx.close()

        # ================= 4) 데스크톱 1280×800 =================
        print("=== 데스크톱 1280×800 ===")
        ctx = browser.new_context(viewport={"width": 1280, "height": 800}, device_scale_factor=1,
                                  color_scheme="dark", locale="ko-KR", user_agent=UA_DESKTOP)
        page = ctx.new_page()
        watch = Watch(page, ignore=("/api/me",))
        login(page, ADMIN, watch)
        for name, route in [("desktop-handover", "#/handover"), ("desktop-menu", "#/menu"),
                            ("desktop-me", "#/me"), ("desktop-notice-list", "#/notice/list"),
                            ("desktop-notice-detail", "#/notice/p/n01"), ("desktop-admin-overview", "#/admin/overview")]:
            page.evaluate("(h) => { location.hash = h; }", route)
            page.wait_for_timeout(900 if route != "#/admin/overview" else 1300)
            shot(page, "v20-" + name)
            measure(page, "desktop " + route, watch)
        sweep(page, "desktop", watch)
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
