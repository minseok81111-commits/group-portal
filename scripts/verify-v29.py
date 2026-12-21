#!/usr/bin/env python3
"""v29 현장 페이퍼리스 4대 실무 — 실브라우저(Playwright) 전수 점검 + 스크린샷.

- 390×844 모바일 다크(관리자 kim.dh) / 모바일 라이트(일반 ms.song) + 1280×800 데스크톱(관리자)
- 홈(#/): 히어로 아래 4대 실무 바로가기 카드(모바일 2×2 · 데스크톱 4열) · 실시간 건수 · 대기 배지
- #/proposals: 개선제안 작성(사진 첨부) → 상세 → 관리자 등급·점수·심사평 심사 → 인쇄(인쇄 매체) → 목록 필터·검색
- #/risk-voice: 의견 등록(위험수준·순회점검 연계·자필 서명 패드) → 상세 → 관리자 조치완료 → 인쇄
- #/keeper: 6대 항목 원탭(양호/주의/불량) + 자필 서명 → 상세 → 관리자 확인완료 → 인쇄
- #/patrol 연계 버튼 · #/tbm · #/reports 신규 3종 집계 · #/menu 4대 실무 아코디언
- 전체 라우트 순회: 콘솔/네트워크 오류 0 · 가로 넘침 0 · 탭바 가림 0

사용: python3 scripts/verify-v29.py http://127.0.0.1:3413 /workspace/downloads/group-portal-overview
"""
import os
import sys
os.environ.setdefault("LD_LIBRARY_PATH", "/workspace/.tooling/sysroot/usr/lib/x86_64-linux-gnu:/workspace/.tooling/sysroot/lib/x86_64-linux-gnu")
from playwright.sync_api import sync_playwright

BASE = sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:3413"
OUT = sys.argv[2] if len(sys.argv) > 2 else "/workspace/downloads/group-portal-overview"
ADMIN = ("kim.dh", "Tss-admin-2026!")
STAFF = ("ms.song", "Tss-user-2026!")
PHOTO = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "public", "favicon.png")
PHOTO = os.path.abspath(PHOTO)

UA_ANDROID = ("Mozilla/5.0 (Linux; Android 14; SM-S918N) AppleWebKit/537.36 "
              "(KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36")
UA_DESKTOP = ("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
              "(KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36")

SWEEP_ROUTES = ["#/", "#/menu", "#/proposals", "#/risk-voice", "#/keeper", "#/tbm", "#/patrol",
                "#/issues", "#/handover", "#/board", "#/safety", "#/reports", "#/about", "#/about/org",
                "#/live", "#/me", "#/admin/overview", "#/admin/users"]

problems = []


def note(msg):
    print("  ", msg)


def fail(where, msg):
    problems.append(f"{where}: {msg}")
    print("  FAIL", where, "-", msg)


def okmsg(msg):
    print("  OK  ", msg)


def shot(page, name, full=False):
    # 토스트(잠시 뜨는 알림)는 스크린샷을 가리므로 잠시 숨김다.
    try:
        page.evaluate("() => { const t = document.querySelector('#toast'); if (t) t.classList.remove('on'); }")
    except Exception:
        pass
    page.wait_for_timeout(120)
    path = f"{OUT}/{name}.png"
    page.screenshot(path=path, full_page=full)
    print("   saved", path)
    return path


class Watch:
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

    def clear(self):
        self.console.clear()
        self.errors.clear()

    def drain(self, where, skip=()):
        for t in self.console:
            if any(s in t for s in skip):
                continue
            fail(where, "console: " + t[:200])
        for t in self.errors:
            if any(s in t for s in skip):
                continue
            fail(where, "network/js: " + t[:200])
        self.console.clear()
        self.errors.clear()


def login(page, who, watch):
    page.goto(f"{BASE}/#/login", wait_until="domcontentloaded")
    page.wait_for_selector("#loginForm", state="visible", timeout=20000)
    page.fill("#lgId", who[0])
    page.fill("#lgPw", who[1])
    page.click("#loginBtn")
    page.wait_for_timeout(900)
    if page.locator("#privGate").is_visible():
        page.click(".pg-check .pg-check-t")
        page.click("#pgGo")
    page.wait_for_selector("#app", state="visible", timeout=20000)
    page.wait_for_timeout(700)
    # 로그인 전 세션 확인(/api/me)이 401 로 떨어지는 것은 정상이다.
    watch.drain("login " + who[0], skip=["/api/me"])


def go(page, h, wait=450):
    page.evaluate("(h) => { location.hash = h; }", h)
    page.wait_for_timeout(wait)


def measure(page, where, watch):
    page.wait_for_timeout(260)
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


def sign_pad(page, canvas_sel):
    box = page.locator(canvas_sel).bounding_box()
    if not box:
        fail("sign", f"{canvas_sel} 캔버스 없음")
        return
    cx, cy = box["x"] + box["width"] / 2, box["y"] + box["height"] / 2
    page.mouse.move(cx - 70, cy - 10)
    page.mouse.down()
    for dx, dy in [(-40, -26), (0, 16), (30, -18), (60, 12), (78, 0)]:
        page.mouse.move(cx + dx, cy + dy, steps=6)
    page.mouse.up()
    page.wait_for_timeout(120)


def new_ctx(browser, w, h, dark, ua, mobile=False):
    return browser.new_context(
        viewport={"width": w, "height": h}, device_scale_factor=2 if mobile else 1,
        color_scheme="dark" if dark else "light", user_agent=ua,
        is_mobile=mobile, has_touch=mobile, locale="ko-KR"
    )


def home_cards(page):
    return page.evaluate("""() => [...document.querySelectorAll('#homeShortcuts .hsc-card')].map(a => {
      const r = a.getBoundingClientRect();
      return { href: a.getAttribute('href'), t: (a.querySelector('.hsc-t') || {}).textContent || '',
        n: (a.querySelector('.hsc-n') || {}).innerText.replace(/\\s+/g, ' ').trim(),
        badge: (a.querySelector('.hsc-badge') || {}).textContent || '',
        left: Math.round(r.left), top: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) };
    })""")


def cols_of(cards):
    return len({c["left"] for c in cards})


def run_mobile_dark(browser):
    print("\n=== [1] 모바일 다크 390×844 (관리자 kim.dh) — 등록·서명·심사·인쇄 전 과정 ===")
    ctx = new_ctx(browser, 390, 844, True, UA_ANDROID, mobile=True)
    page = ctx.new_page()
    watch = Watch(page)
    login(page, ADMIN, watch)

    # 홈 — 히어로 아래 4대 실무 카드 2×2
    page.wait_for_selector("#homeShortcuts .hsc-card")
    page.wait_for_timeout(500)
    cards = home_cards(page)
    if len(cards) != 4:
        fail("home", f"바로가기 카드 4개가 아님: {len(cards)}")
    if cols_of(cards) != 2:
        fail("home", f"모바일 카드 열 수가 2가 아님: {cols_of(cards)} ({cards})")
    if [c["href"] for c in cards] != ["#/proposals", "#/risk-voice", "#/tbm", "#/keeper"]:
        fail("home", "카드 순서/경로 이상: " + str([c["href"] for c in cards]))
    if not all(c["w"] > 140 and c["h"] > 80 for c in cards):
        fail("home", f"카드 크기 이상: {[(c['w'], c['h']) for c in cards]}")
    hero = page.locator(".home-hero").bounding_box()
    first_top = min(c["top"] for c in cards)
    if not hero or first_top < hero["y"] + hero["height"] - 2:
        fail("home", f"카드가 히어로 아래가 아님: heroBottom={hero and hero['y']+hero['height']} cardTop={first_top}")
    if page.evaluate("() => !!document.querySelector('.home-shortcuts .hsc-badge')"):
        fail("home", "초기 상태에서 대기 배지가 보임(데이터 없음)")
    note("홈 카드: " + " | ".join(f"{c['t']} {c['n']}" for c in cards))
    measure(page, "home-mobile-dark", watch)
    shot(page, "v29-mobile-dark-home")

    # 전체메뉴 — 4대 실무 아코디언 첫 번째
    go(page, "#/menu", 700)
    acc = page.locator(".acc-item").count()
    if acc != 5:
        fail("menu", f"아코디언 5개가 아님: {acc}")
    page.click('[data-act="acc"][data-k="paperless"]')
    page.wait_for_timeout(400)
    links = page.evaluate("() => [...document.querySelectorAll('#acc-paperless .acc-link')].map(a => a.getAttribute('href'))")
    if links != ["#/proposals", "#/risk-voice", "#/tbm", "#/keeper"]:
        fail("menu", "4대 실무 링크 이상: " + str(links))
    if not page.locator('[data-acc="paperless"] .acc-title').inner_text().strip() == "현장 페이퍼리스 4대 실무":
        fail("menu", "첫 아코디언 제목이 현장 페이퍼리스 4대 실무가 아님")
    measure(page, "menu-mobile-dark", watch)
    shot(page, "v29-mobile-dark-menu")

    # 1) 산안위 개선제안
    go(page, "#/proposals", 300)
    page.wait_for_selector("#propForm")
    measure(page, "proposals-mobile-dark", watch)
    shot(page, "v29-mobile-dark-proposals")
    page.fill("#propTitle", "[검증] 검색대 앞 바닥 미끄럼 방지 매트 설치")
    page.select_option("#propCategory", "시설·설비")
    page.select_option("#propZone", "로비·검색대")
    page.fill("#propProblem", "비 오는 날 검색대 앞 바닥이 미끄러워 전도 위험이 있습니다.")
    page.fill("#propPlan", "검색대 앞 3m 구간에 미끄럼 방지 매트를 설치합니다.")
    page.fill("#propEffect", "전도 사고 예방 및 통행 안전 확보")
    page.set_input_files("#propPhoto", PHOTO)
    page.click("#propSubmit")
    page.wait_for_function("() => location.hash.startsWith('#/proposals/p/')", timeout=10000)
    page.wait_for_selector("#propReviewForm", timeout=10000)
    page.wait_for_timeout(400)
    dtitle = page.locator(".fp-dtitle").inner_text()
    if "미끄럼 방지 매트" not in dtitle:
        fail("proposals", "제안 상세 제목 없음: " + dtitle)
    if page.locator(".fp-photo img").count() != 1:
        fail("proposals", "첨부 사진이 상세에 표시되지 않음")
    shot(page, "v29-mobile-dark-proposal-detail")
    measure(page, "proposal-detail-dark", watch)
    # 관리자 심사
    page.select_option("#propRevStatus", "adopted")
    page.fill("#propRevScore", "92")
    page.click('[data-act="propGrade"][data-g="A"]')
    page.fill("#propRevReview", "현장 적용 효과가 커 A등급으로 채택합니다.")
    page.fill("#propRevReward", "포상 5만원 및 전 구역 확대 적용")
    page.click("#propRevBtn")
    page.wait_for_function("() => { const g = document.querySelector('.fp-grade-big'); return g && g.textContent.trim() === 'A' && document.querySelector('.fp-dmeta') && document.body.innerText.includes('채택·시행'); }", timeout=10000)
    page.wait_for_timeout(300)
    if "92점" not in page.locator("#propDetailBody").inner_text():
        fail("proposals", "심사 점수 92점이 상세에 표시되지 않음")
    if "현장 적용 효과가 커" not in page.locator("#propDetailBody").inner_text():
        fail("proposals", "심사평이 상세에 표시되지 않음")
    # 인쇄(인쇄 매체) — 결과서
    page.emulate_media(media="print")
    page.wait_for_timeout(300)
    pw = page.locator("#propPrintWrap")
    if not pw.is_visible() or "산업안전보건위원회 개선제안 심사 결과서" not in pw.inner_text():
        fail("proposals", "인쇄 결과서가 인쇄 매체에서 보이지 않음")
    if page.locator("#propDetailBody").is_visible():
        fail("proposals", "인쇄 매체에서 화면 본문이 숨겨지지 않음")
    shot(page, "v29-print-proposal", full=True)
    page.emulate_media(media="screen")
    page.wait_for_timeout(200)
    # 목록 — 카드·필터·검색
    go(page, "#/proposals", 700)
    page.wait_for_selector(".pp-card")
    body = page.locator("#propList").inner_text()
    if "채택·시행" not in body or "92점" not in body or "A" not in body:
        fail("proposals", "목록 카드에 심사 결과가 반영되지 않음")
    page.fill("#propQ", "매트")
    page.wait_for_timeout(700)
    if page.locator(".pp-card").count() < 1:
        fail("proposals", "검색(매트) 결과 카드 없음")
    page.fill("#propQ", "")
    page.wait_for_timeout(600)
    page.click('[data-act="propFilter"][data-f="reviewing"]')
    page.wait_for_timeout(600)
    if page.locator(".pp-card").count() != 0 or "조건에 맞는 개선제안이 없습니다" not in page.locator("#propList").inner_text():
        fail("proposals", "심사중 필터 빈 상태 안내 없음")
    page.click('[data-act="propFilter"][data-f="all"]')
    page.wait_for_timeout(600)
    measure(page, "proposals-list-dark", watch)
    shot(page, "v29-mobile-dark-proposals-list", full=True)

    # 2) 위험성평가 의견청취 — 먼저 순회점검 1건을 남겨 연계 대상으로 쓴다
    page.evaluate("""async () => {
      await fetch('/api/patrol-inspections', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ zone: '검색대', content: '[검증] 순회점검 의견청취 연계 확인', sendMail: false }) });
    }""")
    page.reload(wait_until="domcontentloaded")
    page.wait_for_selector("#app", state="visible", timeout=20000)
    page.wait_for_timeout(800)
    go(page, "#/risk-voice", 500)
    page.wait_for_selector("#riskForm")
    measure(page, "risk-mobile-dark", watch)
    shot(page, "v29-mobile-dark-risk-voice")
    page.select_option("#riskZone", "정문")
    note_sel = page.locator("#riskPatrol option")
    if note_sel.count() > 1:
        val = note_sel.nth(1).get_attribute("value")
        page.select_option("#riskPatrol", val)
    page.click('[data-act="riskLevel"][data-l="high"]')
    page.fill("#riskHazard", "[검증] 야간 시간대 정문 앞 조도가 낮아 보행자 식별이 어렵습니다")
    page.fill("#riskOpinion", "정문 LED 조명 증설과 바닥 반사판 교체를 요청합니다")
    page.set_input_files("#riskPhoto", PHOTO)
    page.wait_for_timeout(200)
    # 서명 없이 제출 → 오류 안내
    page.click("#riskSubmit")
    page.wait_for_timeout(350)
    if "서명" not in (page.locator("#riskPadMsg").inner_text() or ""):
        fail("risk", "서명 없이 제출 시 안내가 없음")
    if not page.evaluate("() => location.hash === '#/risk-voice'"):
        fail("risk", "서명 없이 등록됨")
    sign_pad(page, "#riskPad")
    page.click("#riskSubmit")
    page.wait_for_function("() => location.hash.startsWith('#/risk-voice/p/')", timeout=10000)
    page.wait_for_selector(".rv-lv", timeout=10000)
    page.wait_for_timeout(400)
    det = page.locator("#riskDetailBody").inner_text()
    if "야간 시간대 정문 앞 조도" not in det or "위험 상" not in det:
        fail("risk", "의견 상세 내용/위험수준 표시 이상")
    if page.locator(".fp-sign-box img").count() != 1:
        fail("risk", "자필 서명 이미지가 상세에 없음")
    if page.locator(".rv-patrol-link").count() != 1:
        fail("risk", "연계 순회점검 링크가 상세에 없음")
    shot(page, "v29-mobile-dark-risk-detail")
    # 관리자 조치완료
    page.select_option("#riskAdminStatus", "resolved")
    page.fill("#riskAdminAction", "[검증] 정문 LED 조명 2개 교체 및 반사판 보강 완료")
    page.click("#riskAdminBtn")
    page.wait_for_function("() => { const t = document.querySelector('#riskDetailBody').innerText; return t.includes('조치완료') && t.includes('LED 조명 2개 교체'); }", timeout=10000)
    page.wait_for_timeout(300)
    if "LED 조명 2개 교체" not in page.locator("#riskDetailBody").inner_text():
        fail("risk", "조치 결과가 상세에 표시되지 않음")
    shot(page, "v29-mobile-dark-risk-detail-resolved")
    page.emulate_media(media="print")
    page.wait_for_timeout(300)
    rpw = page.locator("#riskPrintWrap")
    if not rpw.is_visible() or "위험성평가 근로자 의견청취 결과서" not in rpw.inner_text():
        fail("risk", "인쇄 결과서(의견청취)가 보이지 않음")
    shot(page, "v29-print-risk", full=True)
    page.emulate_media(media="screen")
    measure(page, "risk-detail-dark", watch)

    # 3) 안전지킴이
    go(page, "#/keeper", 600)
    page.wait_for_selector("#keeperForm")
    measure(page, "keeper-mobile-dark", watch)
    shot(page, "v29-mobile-dark-keeper")
    page.click('[data-act="keepItem"][data-k="equip"][data-v="warn"]')
    page.click('[data-act="keepItem"][data-k="exit"][data-v="bad"]')
    page.wait_for_timeout(200)
    if not page.evaluate("() => document.querySelector('[data-act=\"keepItem\"][data-k=\"equip\"][data-v=\"warn\"]').classList.contains('on')"):
        fail("keeper", "항목 원탭(주의) 선택 표시가 안 됨")
    page.fill("#keepGuidance", "[검증] 검색대 벨트 커버 이완 안내 및 정비 요청")
    page.fill("#keepNotes", "[검증] 특이사항 없음")
    page.set_input_files("#keepPhoto", PHOTO)
    page.click("#keepSubmit")
    page.wait_for_timeout(350)
    if not page.evaluate("() => location.hash === '#/keeper'"):
        fail("keeper", "서명 없이 일지가 제출됨")
    sign_pad(page, "#keepPad")
    page.click("#keepSubmit")
    page.wait_for_function("() => location.hash.startsWith('#/keeper/p/')", timeout=10000)
    page.wait_for_selector(".kp-grid", timeout=10000)
    page.wait_for_timeout(400)
    kdet = page.locator("#keepDetailBody").inner_text()
    if "검색대·장비 안전" not in kdet or "주의" not in kdet or "불량" not in kdet or "비상구·소화기" not in kdet:
        fail("keeper", "일지 상세 6대 항목 표시 이상")
    if page.locator(".kp-tile.s-warn").count() != 1 or page.locator(".kp-tile.s-bad").count() != 1:
        fail("keeper", "주의/불량 타일 개수 이상")
    if page.locator(".fp-sign-box img").count() != 1:
        fail("keeper", "지킴이 서명 이미지가 상세에 없음")
    shot(page, "v29-mobile-dark-keeper-detail")
    # 관리자 확인완료
    page.fill("#keepConfirmComment", "현장 확인 완료 — 벨트 커버 정비 요청 접수")
    page.click("#keepConfirmBtn")
    page.wait_for_function("() => !document.querySelector('#keepConfirmForm') && document.querySelector('#keepDetailBody').innerText.includes('확인완료')", timeout=10000)
    page.wait_for_timeout(300)
    if "현장 확인 완료" not in page.locator("#keepDetailBody").inner_text():
        fail("keeper", "확인 코멘트가 상세에 표시되지 않음")
    page.emulate_media(media="print")
    page.wait_for_timeout(300)
    kpw = page.locator("#keepPrintWrap")
    if not kpw.is_visible() or "안전지킴이 활동일지" not in kpw.inner_text():
        fail("keeper", "인쇄 일지가 보이지 않음")
    shot(page, "v29-print-keeper", full=True)
    page.emulate_media(media="screen")
    go(page, "#/keeper", 700)
    page.wait_for_selector(".kp-card")
    if "확인완료" not in page.locator("#keepList").inner_text() or "주의·불량 2건" not in page.locator("#keepList").inner_text():
        fail("keeper", "목록 카드에 상태/항목 요약이 반영되지 않음")
    measure(page, "keeper-list-dark", watch)
    shot(page, "v29-mobile-dark-keeper-list", full=True)

    # 4) 순회점검 연계 — 점검 카드의 의견청취 연계 버튼
    go(page, "#/patrol", 600)
    watch.drain("patrol")
    if page.locator('a[href="#/risk-voice"]').count() < 1:
        fail("patrol", "의견청취 바로가기 버튼 없음")
    if page.locator('a[href^="#/risk-voice?patrol="]').count() < 1:
        fail("patrol", "순회점검별 의견청취 연계 버튼 없음")
    shot(page, "v29-mobile-dark-patrol")
    link = page.locator('a[href^="#/risk-voice?patrol="]').first
    link.click()
    page.wait_for_timeout(600)
    if not page.evaluate("() => location.hash.startsWith('#/risk-voice?patrol=') && document.querySelector('#riskPatrol').value !== ''"):
        fail("patrol", "연계 버튼 → 의견청취 화면에서 순회점검이 선택되지 않음")
    measure(page, "patrol-linked-risk", watch)

    # 5) 모바일 TBM · 6) 보고서 · 통계
    go(page, "#/tbm", 800)
    watch.drain("tbm")
    if "모바일 TBM" not in page.locator("#view").inner_text():
        fail("tbm", "TBM 화면 아님")
    shot(page, "v29-mobile-dark-tbm")
    go(page, "#/reports", 400)
    page.wait_for_function("() => !document.querySelector('#repBody').innerText.includes('보고서를 집계하는 중입니다')", timeout=10000)
    page.wait_for_timeout(500)
    rep = page.locator("#repBody").inner_text()
    for need in ["개선제안 등급 심사", "위험성평가 의견청취", "안전지킴이 활동일지"]:
        if need not in rep:
            fail("reports", f"보고서에 '{need}' 섹션 없음")
    if "채택률" not in rep or "조치율" not in rep or "확인율" not in rep:
        fail("reports", "보고서 신규 3종 핵심 지표 없음")
    shot(page, "v29-mobile-dark-reports", full=True)
    measure(page, "reports-dark", watch)

    # 7) 전체 라우트 순회 — 콘솔/네트워크 오류 0 · 가로 넘침 0
    for h in SWEEP_ROUTES:
        go(page, h, 650)
        measure(page, f"sweep {h}", watch)
    okmsg("모바일 다크 전 과정 완료")

    # 홈 대기 배지(데이터가 쌓인 뒤) — 대기 상태 1건씩 남기고 재방문 시 실시간 건수·배지
    page.evaluate("""async () => {
      await fetch('/api/proposals', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: '[검증] 대기 배지 확인용 제안', category: '절차·교육', zone: '정문', problem: '접수대기 배지 확인', plan: '절차 개선', effect: '안전 확보' }) });
      await fetch('/api/keeper-logs', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ logDate: new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 10), shift: '야간', zone: '정문',
          items: { ppe: 'ok', equip: 'ok', floor: 'ok', fire: 'ok', exit: 'ok', thermal: 'ok' }, guidance: '확인대기 배지 확인',
          signatureData: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==' }) });
    }""")
    go(page, "#/", 1000)
    page.wait_for_timeout(700)
    cards2 = home_cards(page)
    note("홈 카드(데이터 후): " + " | ".join(f"{c['t']} {c['n']} [{c['badge']}]" for c in cards2))
    if not any(c["badge"] for c in cards2):
        fail("home", "데이터가 있는데도 대기 배지가 하나도 없음")
    shot(page, "v29-mobile-dark-home-data")
    ctx.close()


def run_mobile_light_staff(browser):
    print("\n=== [2] 모바일 라이트 390×844 (일반 ms.song) — 권한·레이아웃 ===")
    ctx = new_ctx(browser, 390, 844, False, UA_ANDROID, mobile=True)
    page = ctx.new_page()
    watch = Watch(page)
    login(page, STAFF, watch)
    page.wait_for_selector("#homeShortcuts .hsc-card")
    page.wait_for_timeout(400)
    cards = home_cards(page)
    if len(cards) != 4 or cols_of(cards) != 2:
        fail("home-light", f"카드 레이아웃 이상: n={len(cards)} cols={cols_of(cards)}")
    measure(page, "home-light", watch)
    shot(page, "v29-mobile-light-home")

    go(page, "#/proposals", 500)
    page.wait_for_selector("#propForm")
    if page.locator("#propCsvLink").count() != 0:
        fail("proposals-light", "일반 계정에게 CSV 버튼이 보임")
    measure(page, "proposals-light", watch)
    shot(page, "v29-mobile-light-proposals")
    page.fill("#propTitle", "[검증-직원] 휴게실 조명 교체 요청")
    page.select_option("#propCategory", "작업환경 개선")
    page.select_option("#propZone", "정문")
    page.fill("#propProblem", "휴게실 형광등 한쪽이 깜빡입니다.")
    page.fill("#propPlan", "LED 등으로 교체해 주세요.")
    page.click("#propSubmit")
    page.wait_for_function("() => location.hash.startsWith('#/proposals/p/')", timeout=10000)
    page.wait_for_selector(".fp-dtitle", timeout=10000)
    page.wait_for_timeout(300)
    if page.locator("#propReviewForm").count() != 0:
        fail("proposals-light", "일반 계정에게 심사 입력 폼이 보임")
    measure(page, "proposal-detail-light", watch)

    go(page, "#/risk-voice", 500)
    page.wait_for_selector("#riskForm")
    if page.locator("#riskCsvLink").count() != 0:
        fail("risk-light", "일반 계정에게 CSV 버튼이 보임")
    measure(page, "risk-light", watch)
    shot(page, "v29-mobile-light-risk-voice")

    go(page, "#/keeper", 600)
    page.wait_for_selector("#keeperForm")
    if page.locator("#keepCsvLink").count() != 0:
        fail("keeper-light", "일반 계정에게 CSV 버튼이 보임")
    measure(page, "keeper-light", watch)
    shot(page, "v29-mobile-light-keeper")

    go(page, "#/reports", 400)
    page.wait_for_function("() => !document.querySelector('#repBody').innerText.includes('보고서를 집계하는 중입니다')", timeout=10000)
    page.wait_for_timeout(400)
    shot(page, "v29-mobile-light-reports", full=True)
    for h in SWEEP_ROUTES:
        go(page, h, 600)
        measure(page, f"sweep-light {h}", watch)
    okmsg("모바일 라이트(일반) 완료")
    ctx.close()


def run_desktop(browser):
    print("\n=== [3] 데스크톱 1280×800 (관리자 kim.dh) — 4열 카드·레이아웃 ===")
    ctx = new_ctx(browser, 1280, 800, False, UA_DESKTOP, mobile=False)
    page = ctx.new_page()
    watch = Watch(page)
    login(page, ADMIN, watch)
    page.wait_for_selector("#homeShortcuts .hsc-card")
    page.wait_for_timeout(500)
    cards = home_cards(page)
    if len(cards) != 4 or cols_of(cards) != 4:
        fail("home-desktop", f"데스크톱 카드 4열 아님: n={len(cards)} cols={cols_of(cards)}")
    hero = page.locator(".home-hero").bounding_box()
    first_top = min(c["top"] for c in cards)
    if not hero or first_top < hero["y"] + hero["height"] - 2:
        fail("home-desktop", "카드가 히어로 아래가 아님")
    measure(page, "home-desktop", watch)
    shot(page, "v29-desktop-home")

    go(page, "#/proposals", 600)
    page.wait_for_selector("#propForm")
    measure(page, "proposals-desktop", watch)
    shot(page, "v29-desktop-proposals", full=True)
    go(page, "#/risk-voice", 600)
    page.wait_for_selector("#riskForm")
    measure(page, "risk-desktop", watch)
    shot(page, "v29-desktop-risk-voice", full=True)
    go(page, "#/keeper", 700)
    page.wait_for_selector("#keeperForm")
    measure(page, "keeper-desktop", watch)
    shot(page, "v29-desktop-keeper", full=True)
    go(page, "#/menu", 500)
    page.click('[data-act="acc"][data-k="paperless"]')
    page.wait_for_timeout(300)
    measure(page, "menu-desktop", watch)
    shot(page, "v29-desktop-menu")
    go(page, "#/reports", 400)
    page.wait_for_function("() => !document.querySelector('#repBody').innerText.includes('보고서를 집계하는 중입니다')", timeout=10000)
    page.wait_for_timeout(400)
    measure(page, "reports-desktop", watch)
    shot(page, "v29-desktop-reports", full=True)
    for h in SWEEP_ROUTES:
        go(page, h, 650)
        measure(page, f"sweep-desktop {h}", watch)
    okmsg("데스크톱 완료")
    ctx.close()


def main():
    os.makedirs(OUT, exist_ok=True)
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True, args=["--no-sandbox"])
        try:
            run_mobile_dark(browser)
            run_mobile_light_staff(browser)
            run_desktop(browser)
        finally:
            browser.close()
    print("\n=== 결과 ===")
    if problems:
        print(f"문 제 {len(problems)}건:")
        for x in problems:
            print("  -", x)
        sys.exit(1)
    print("전체 통과 — 콘솔/네트워크 오류 0 · 가로 넘침 0")


if __name__ == "__main__":
    main()
