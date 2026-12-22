#!/usr/bin/env python3
"""v33 — 공식 회사 양식 2종(위험요인 조사 21문항 · 산안위 등급 심사표) 실브라우저 검수 + v32 회귀
Playwright 검수 + 스크린샷.

- 390×844 모바일 다크(관리자 kim.dh) · 390×844 모바일 라이트(일반 ms.song) + 1280×800 데스크톱(관리자)
- (a) #/risk-voice — 위험요인 조사(사업장 순회점검)
      · 상단 메타(점검일·요일 자동 · 소속 · 조사 업무/점검 장소 · 근로자 성명) + 기존 입력칸 유지
      · 21문항이 4개 카테고리 아코디언(①1–4 ②5–9 ③10–16 ④17–21)으로 묶임 · 문항별 양호/불량 44px+ 토글
      · '전체 양호' 원탭 · 카테고리별 양호/불량/미체크 배지 · 불량만 조건부 문제점·개선방향 + 상/중/하
      · 미체크/불량 입력 누락 시 제출 차단 + 안내 · 대표 위험수준 자동 반영
      · 저장 후 상세 21문항 카드 · 인쇄(인쇄 매체)가 공식 열 순서(구분·점검내용·양호/불량·문제점/개선방향·위험정도) 21행
      · 목록 카드 '21문항 · 불량 N' 칩 · 관리자 공식 양식 21문항 CSV 버튼
- (b) #/proposals — 산안위 안전보건 개선제안 등급 심사표(위원회 심사 · 최종 심사)
      · 6개 항목(타당성15·창의성20·효율성25·기여도25·지속성20·노력정도15 = 120점) 채점 카드
      · 5단계 버튼(최고/보통/최저 프리셋 + 중간 2칸 직접 입력 0.1 단위) · 실시간 총점 프로그레스·예상 등급
      · 심사위원 4명 유효 + 1명 제척 → 유효 3명 미만 전체 평균 → 3명 이상 절사평균(최고·최저 제외)
        (105, 89, 71, 49 → 최고 105·최저 49 제외 평균 80 = 다 등급)
      · 요약 카드(등급 배지·총점·유효/제척·항목별 바 차트·등급 밴드) · 위원회 심사표 목록(수정/삭제/제척)
      · 최종 심사표: 심사위원장·심사일·등급 조정·적용(확대) 범위 5칩(전 그룹→대표이사 시상 배지)·검토 의견·확정
      · 인쇄(인쇄 매체): 위원회 심사표(유효 위원별) + 최종 심사표 공식 표
- (c) v32 회귀: 홈/사이드 메뉴 없음/탭바 3개 유지 · 라우트 순회 콘솔·네트워크 오류 0 · 가로 넘침 0 · 44px 터치 · 대비 AA
- /sw.js 캐시 이름 htss-portal-v33 확인

사용: python3 scripts/verify-v33.py http://127.0.0.1:3413 /workspace/downloads/group-portal-overview
"""
import os
import sys
import urllib.request
from datetime import datetime, timedelta, timezone

os.environ.setdefault("LD_LIBRARY_PATH", "/workspace/.tooling/sysroot/usr/lib/x86_64-linux-gnu:/workspace/.tooling/sysroot/lib/x86_64-linux-gnu")
from playwright.sync_api import sync_playwright

BASE = sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:3413"
OUT = sys.argv[2] if len(sys.argv) > 2 else "/workspace/downloads/group-portal-overview"
ADMIN = ("kim.dh", "Tss-admin-2026!")
STAFF = ("ms.song", "Tss-user-2026!")
PHOTO = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "public", "favicon.png"))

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
    try:
        page.evaluate("() => { const t = document.querySelector('#toast'); if (t) t.classList.remove('on'); }")
    except Exception:
        pass
    page.wait_for_timeout(150)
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
    watch.drain("login " + who[0], skip=["/api/me"])


def go(page, h, wait=550):
    page.evaluate("(h) => { location.hash = h; }", h)
    page.wait_for_timeout(wait)


def measure(page, where, watch):
    page.wait_for_timeout(220)
    m = page.evaluate("""() => {
      const de = document.documentElement;
      const over = Math.max(de.scrollWidth, document.body.scrollWidth) - window.innerWidth;
      let wide = null;
      if (over > 1) {
        for (const el of document.querySelectorAll('body *')) {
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
      return { over, wide, cut };
    }""")
    if m["over"] > 1:
        fail(where, f"가로 넘침 +{m['over']}px ({m['wide']})")
    if m["cut"] > 2:
        fail(where, f"탭바 가림 {m['cut']}px")
    watch.drain(where)
    return m


def sign_pad(page, sel):
    box = page.locator(sel).bounding_box()
    if not box:
        fail("sign", f"{sel} 캔버스 없음")
        return
    cx, cy = box["x"] + box["width"] / 2, box["y"] + box["height"] / 2
    page.mouse.move(cx - 70, cy - 10)
    page.mouse.down()
    for dx, dy in [(-40, -26), (0, 16), (30, -18), (60, 12), (78, 0)]:
        page.mouse.move(cx + dx, cy + dy, steps=6)
    page.mouse.up()
    page.wait_for_timeout(120)


def contrast_check(page, where, selectors):
    """요소의 실제 배경(조상 배경을 겹쳐 계산) 대비 글자색 대비를 WCAG AA 로 확인한다."""
    res = page.evaluate("""(sels) => {
      function parse(c) {
        let m = /rgba?\\(([^)]+)\\)/.exec(c || '');
        if (m) { const p = m[1].split(',').map(x => parseFloat(x)); return [p[0], p[1], p[2], p.length > 3 ? p[3] : 1]; }
        m = /^#([0-9a-f]{6})$/i.exec((c || '').trim()); if (m) { const n = parseInt(m[1], 16); return [(n>>16)&255, (n>>8)&255, n&255, 1]; }
        m = /^#([0-9a-f]{3})$/i.exec((c || '').trim()); if (m) { const h = m[1]; return [parseInt(h[0]+h[0],16), parseInt(h[1]+h[1],16), parseInt(h[2]+h[2],16), 1]; }
        return null;
      }
      function lum(rgb) {
        const a = rgb.slice(0, 3).map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); });
        return 0.2126 * a[0] + 0.7152 * a[1] + 0.0722 * a[2];
      }
      function ratio(a, b) { const l1 = lum(a), l2 = lum(b); const hi = Math.max(l1, l2), lo = Math.min(l1, l2); return (hi + 0.05) / (lo + 0.05); }
      function blend(fg, bg) { const a = fg[3]; return [fg[0]*a + bg[0]*(1-a), fg[1]*a + bg[1]*(1-a), fg[2]*a + bg[2]*(1-a)]; }
      function effBg(el) {
        const stack = []; let n = el;
        while (n) {
          const c = parse(getComputedStyle(n).backgroundColor);
          if (c && c[3] > 0) { stack.push(c); if (c[3] >= 0.999) break; }
          n = n.parentElement;
        }
        const rootBg = parse(getComputedStyle(document.documentElement).getPropertyValue('--bg').trim()) || [255,255,255,1];
        let bg = stack.length && stack[stack.length-1][3] >= 0.999 ? stack.pop().slice(0,3) : rootBg.slice(0,3);
        while (stack.length) { const c = stack.pop(); bg = blend(c, bg); }
        return bg;
      }
      const out = [];
      for (const sel of sels) {
        const el = document.querySelector(sel);
        if (!el) { out.push({ sel, missing: true }); continue; }
        const cs = getComputedStyle(el);
        const fgRaw = parse(cs.color);
        const bg = effBg(el);
        const fg = fgRaw[3] < 0.999 ? blend(fgRaw, bg) : fgRaw;
        const fs = parseFloat(cs.fontSize);
        const fw = parseInt(cs.fontWeight, 10) || 400;
        const large = fs >= 24 || (fs >= 18.66 && fw >= 700);
        const r = ratio(fg, bg);
        out.push({ sel, ratio: Math.round(r * 100) / 100, fs, fw, large, need: large ? 3 : 4.5 });
      }
      return out;
    }""", selectors)
    for it in res:
        if it.get("missing"):
            fail(where, f"대비 검사 요소 없음: {it['sel']}")
            continue
        if it["ratio"] < it["need"]:
            fail(where, f"대비 AA 미달: {it['sel']} {it['ratio']}:1 (글자 {it['fs']}px/{it['fw']}, 기준 {it['need']})")
    if res and not any(it.get("missing") for it in res):
        note(f"{where}: 대비 최소 {min(it['ratio'] for it in res)}:1 ({len(res)}개 요소)")
    return res


def min_tap_sizes(page, where, selectors, minimum=44):
    res = page.evaluate("""(sels) => {
      const out = {};
      for (const s of sels) {
        const els = [...document.querySelectorAll(s)].filter(e => e.offsetParent !== null || e.getClientRects().length);
        out[s] = els.length ? Math.min(...els.map(e => Math.round(e.getBoundingClientRect().height))) : null;
      }
      return out;
    }""", selectors)
    for s, h in res.items():
        if h is None:
            fail(where, f"터치 크기 검사 요소 없음: {s}")
        elif h < minimum:
            fail(where, f"터치 높이 {h}px < {minimum}px: {s}")
    note(f"{where}: 터치 높이 " + ", ".join(f"{k.split(',')[0]}={v}px" for k, v in res.items()))
    return res


def kst_today():
    return (datetime.now(timezone.utc) + timedelta(hours=9)).strftime("%Y-%m-%d")


def weekday_kr(d):
    names = ["월요일", "화요일", "수요일", "목요일", "금요일", "토요일", "일요일"]
    y, m, dd = [int(x) for x in d.split("-")]
    return names[datetime(y, m, dd).weekday()]


CM_KEYS = ["validity", "creativity", "efficiency", "contribution", "continuity", "effort"]


def cm_fill_scores(page, scores):
    for k in CM_KEYS:
        page.fill(f"#cmScore-{k}", str(scores.get(k, "")))
        page.wait_for_timeout(35)


def add_review(page, name, scores, excluded=False, reason=""):
    if excluded:
        if not page.locator("#cmExcluded").is_checked():
            page.check("#cmExcluded")
            page.wait_for_timeout(250)
        page.fill("#cmName", name)
        if reason:
            page.fill("#cmReason", reason)
    else:
        if page.locator("#cmExcluded").is_checked():
            page.uncheck("#cmExcluded")
            page.wait_for_timeout(250)
        page.fill("#cmName", name)
        cm_fill_scores(page, scores)
    page.click("#cmSave")
    page.wait_for_timeout(750)


def summary_facts(page):
    return page.evaluate("""() => {
      const q = s => document.querySelector(s);
      const sum = q('#committeeSummary');
      return {
        hasSummary: !!sum,
        total: sum && sum.querySelector('.cm-sum-total b') ? sum.querySelector('.cm-sum-total b').innerText.replace(/\\s+/g, ' ').trim() : '',
        grade: sum && sum.querySelector('.cm-sum-gtxt b') ? sum.querySelector('.cm-sum-gtxt b').textContent.trim() : '',
        method: sum && sum.querySelector('.cm-sum-method') ? sum.querySelector('.cm-sum-method').textContent.trim() : '',
        chips: sum ? [...sum.querySelectorAll('.cm-chip')].map(c => c.textContent.replace(/\\s+/g, ' ').trim()) : [],
        bandsOn: sum ? [...sum.querySelectorAll('.cm-band.on b')].map(b => b.textContent.trim()) : [],
        bars: sum ? sum.querySelectorAll('.cm-bar').length : 0,
        reviews: document.querySelectorAll('.cm-rv').length,
        exclReviews: document.querySelectorAll('.cm-rv.is-excl').length,
        summaryText: sum ? sum.innerText.replace(/\\s+/g, ' ') : '',
        statusChips: q('#propDetailBody .chips') ? q('#propDetailBody .chips').innerText.replace(/\\s+/g, ' ').trim() : ''
      };
    }""")


def run_mobile_dark(browser):
    print("\n=== [1] 모바일 다크 390×844 (관리자 kim.dh) ===")
    ctx = browser.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2,
                              color_scheme="dark", user_agent=UA_ANDROID, is_mobile=True, has_touch=True, locale="ko-KR")
    page = ctx.new_page()
    watch = Watch(page)
    page.on("dialog", lambda d: d.accept())
    login(page, ADMIN, watch)

    # v32 회귀 — 홈 셸(사이드 메뉴 0 · 탭 3개)
    shell = page.evaluate("""() => ({
      sidebar: !!(document.querySelector('#sidebar') || document.querySelector('.sidebar') || document.querySelector('.drawer')),
      tabs: [...document.querySelectorAll('#nav .tab-item')].map(t => (t.querySelector('.tab-lb') || t).textContent.trim()),
      menuBtn: !!document.querySelector('#menuBtn, .ab-menu')
    })""")
    if shell["sidebar"] or shell["menuBtn"] or shell["tabs"] != ["홈", "실시간톡", "전체메뉴"]:
        fail("v32 회귀", f"홈 셸 이상: {shell}")
    else:
        okmsg("v32 회귀: 사이드 메뉴 0 · 상단 ≡ 0 · 탭바 3개(홈·실시간톡·전체메뉴)")

    # ===============================================================
    # (a) #/risk-voice — 위험요인 조사 21문항
    # ===============================================================
    go(page, "#/risk-voice", 700)
    page.wait_for_selector("#riskForm")
    facts = page.evaluate("""() => {
      const q = s => document.querySelector(s);
      return {
        groups: document.querySelectorAll('.rvq-group').length,
        items: document.querySelectorAll('.rvq-item').length,
        openGroups: document.querySelectorAll('.rvq-group.is-open').length,
        allOk: !!q('#riskAllOk'),
        date: q('#riskCheckDate') ? q('#riskCheckDate').value : '',
        weekday: q('#riskWeekday') ? q('#riskWeekday').textContent.trim() : '',
        org: q('#riskOrg') ? q('#riskOrg').value : '',
        worker: q('#riskWorker') ? q('#riskWorker').value : '',
        place: q('#riskPlace') ? q('#riskPlace').value : '',
        oldFields: ['riskZone', 'riskPatrol', 'riskLevelSeg', 'riskHazard', 'riskOpinion', 'riskPhoto', 'riskPad', 'riskSubmit'].every(id => !!document.getElementById(id)),
        cats: [...document.querySelectorAll('.rvq-gttl b')].map(b => b.textContent.trim()),
        btnMin: Math.min(...[...document.querySelectorAll('.rvq-btn')].map(b => Math.round(b.getBoundingClientRect().height))),
        csvAdmin: !!q('#riskChecklistCsvLink') && !!q('#riskCsvLink')
      };
    }""")
    today = kst_today()
    if facts["groups"] != 4 or facts["items"] != 4 or facts["openGroups"] != 1:
        fail("risk", f"21문항 카테고리 아코디언 이상: groups={facts['groups']} items={facts['items']} open={facts['openGroups']}")
    if facts["cats"] != ["작업환경·위치", "고소·장비·끼임", "화학·전기·낙하", "인적·보호구·비상대응"]:
        fail("risk", f"카테고리 제목 이상: {facts['cats']}")
    if not facts["allOk"] or not facts["oldFields"] or not facts["csvAdmin"]:
        fail("risk", f"폼 구성 이상: allOk={facts['allOk']} oldFields={facts['oldFields']} csv={facts['csvAdmin']}")
    if facts["date"] != today or facts["weekday"] != weekday_kr(today):
        fail("risk", f"점검일/요일 자동값 이상: date={facts['date']} (today={today}) weekday={facts['weekday']}")
    if not facts["org"] or not facts["worker"] or not facts["place"]:
        fail("risk", f"메타 기본값 이상: org={facts['org']!r} worker={facts['worker']!r} place={facts['place']!r}")
    if facts["btnMin"] < 44:
        fail("risk", f"양호/불량 버튼 높이 {facts['btnMin']}px < 44px")
    note(f"위험요인 조사 폼: 카테고리 4개 · 점검일 {facts['date']} ({facts['weekday']}) · 소속 '{facts['org']}' · 근로자 '{facts['worker']}' · 장소 '{facts['place']}' · 버튼 {facts['btnMin']}px")
    shot(page, "v33-mobile-dark-risk-form", full=True)
    measure(page, "risk-form-dark", watch)
    contrast_check(page, "risk form dark", [".ptitle", ".rvq-txt b", ".rvq-txt span", ".rvq-gttl b", ".rvq-cnt.is-wait", ".rvq-gchip.is-wait", ".rvq-flag.is-wait", ".rvq-btn", ".rvq-top-sub", ".rvq-allbtn"])

    # 미체크 상태 제출 차단
    page.fill("#riskHazard", "[v33 검증] 테스트 위험요인")
    page.click("#riskSubmit")
    page.wait_for_timeout(350)
    msg = page.locator("#riskMsg").inner_text() if page.locator("#riskMsg").count() else ""
    if "체크하지 않은 문항" not in msg or not page.evaluate("() => location.hash === '#/risk-voice'"):
        fail("risk", f"미체크 제출 차단 안내 이상: '{msg[:80]}'")
    else:
        note("미체크 제출 차단: " + msg[:50])

    # 전체 양호 원탭
    page.click("#riskAllOk")
    page.wait_for_timeout(300)
    top = page.locator(".rvq-prog-top").inner_text().replace("\n", " ")
    if "21/" not in top.replace(" ", "") or "양호 21" not in top:
        fail("risk", f"전체 양호 후 요약 이상: {top!r}")
    # 카테고리 열기 → 불량 2건 조건부 입력
    page.click('[data-act="riskGroup"][data-g="equip"]')
    page.wait_for_timeout(250)
    if page.locator('.rvq-item[data-q="5"]').count() != 1:
        fail("risk", "고소·장비·끼임 아코디언을 열어도 5번 문항이 없음")
    page.click('.rvq-item[data-q="5"] [data-act="riskAns"][data-v="bad"]')
    page.wait_for_timeout(300)
    if page.locator('.rvq-item[data-q="5"] .rvq-bad').count() != 1:
        fail("risk", "불량 선택 시 조건부 입력칸이 펼쳐지지 않음")
    sev_h = page.evaluate("() => Math.min(...[...document.querySelectorAll('.rvq-item[data-q=\"5\"] .rvq-sevbtn')].map(b => Math.round(b.getBoundingClientRect().height)))")
    if sev_h < 44:
        fail("risk", f"상/중/하 버튼 높이 {sev_h}px < 44px")
    # 문제점만 입력하고 정도 미선택 → 제출 차단 안내
    page.fill("#rvqP5", "안전난간 미설치 구간 있음")
    page.click("#riskSubmit")
    page.wait_for_timeout(350)
    msg = page.locator("#riskMsg").inner_text() if page.locator("#riskMsg").count() else ""
    if "5번" not in msg or not page.evaluate("() => location.hash === '#/risk-voice'"):
        fail("risk", f"불량 정도 누락 차단 안내 이상: '{msg[:80]}'")
    page.click('.rvq-item[data-q="5"] [data-act="riskSev"][data-v="mid"]')
    page.wait_for_timeout(250)
    # 4번째 카테고리(인적·보호구·비상대응) 열고 20번 불량(상)
    page.click('[data-act="riskGroup"][data-g="people"]')
    page.wait_for_timeout(250)
    page.click('.rvq-item[data-q="20"] [data-act="riskAns"][data-v="bad"]')
    page.wait_for_timeout(250)
    page.fill("#rvqP20", "비상정지 스위치 표지 없음")
    page.click('.rvq-item[data-q="20"] [data-act="riskSev"][data-v="high"]')
    page.wait_for_timeout(300)
    lvl = page.locator("#riskLevel").input_value()
    top = page.locator(".rvq-prog-top").inner_text().replace("\n", " ")
    if lvl != "high":
        fail("risk", f"불량 최고 위험정도가 대표 위험수준에 자동 반영되지 않음: level={lvl}")
    if "양호 19" not in top or "불량 2" not in top:
        fail("risk", f"양호/불량 집계 이상: {top!r}")
    gsum = page.locator('.rvq-group[data-group="equip"] .rvq-gsum').inner_text().replace("\n", " ")
    if "양호 4" not in gsum or "불량 1" not in gsum:
        fail("risk", f"카테고리 배지 이상: {gsum!r}")
    note(f"전체 양호 → 불량 2건 조건부 입력 OK · 대표 위험수준 자동 '{lvl}' · 카테고리 배지 '{gsum}'")
    contrast_check(page, "risk states dark", [".rvq-cnt.is-ok", ".rvq-gchip.is-ok", ".rvq-flag.is-ok", ".rvq-btn.is-ok.on", ".rvq-flag.is-bad", ".rvq-btn.is-bad.on", ".rvq-item.is-bad .rvq-no", ".rvq-sevbtn.is-high.on", ".rvq-sevbtn.is-mid.on", ".rvq-bad-lb"])
    shot(page, "v33-mobile-dark-risk-form-filled", full=True)

    # 기존 입력칸과 연결: zone 변경 → 장소 자동 동기화 · 사진 · 서명
    zones = page.evaluate("() => [...document.querySelectorAll('#riskZone option')].map(o => o.value)")
    zsel = next((z for z in zones if "정문" in z), zones[1] if len(zones) > 1 else zones[0])
    page.select_option("#riskZone", zsel)
    page.wait_for_timeout(200)
    place_now = page.locator("#riskPlace").input_value()
    if place_now != zsel:
        fail("risk", f"구역 변경 시 조사 장소 자동 동기화 안 됨: '{place_now}' != '{zsel}'")
    page.fill("#riskPlace", "정문 순회점검")
    page.fill("#riskOpinion", "환기·난간·비상정지 표지 조치 요청")
    page.set_input_files("#riskPhoto", PHOTO)
    sign_pad(page, "#riskPad")
    page.click("#riskSubmit")
    try:
        page.wait_for_function("() => location.hash.startsWith('#/risk-voice/p/')", timeout=10000)
    except Exception:
        fail("risk", "21문항 조사표 저장 후 상세로 이동하지 않음")
    page.wait_for_timeout(700)
    det = page.evaluate("""() => ({
      txt: (document.querySelector('#riskDetailBody') || {}).innerText || '',
      items: document.querySelectorAll('#riskChecklistDetail .rvq-ditem').length,
      bad: document.querySelectorAll('#riskChecklistDetail .rvq-ditem.is-bad').length,
      sig: document.querySelectorAll('.fp-sign-box img').length,
      hash: location.hash
    })""")
    if det["items"] != 21 or det["bad"] != 2 or "양호 19" not in det["txt"] or "불량 2" not in det["txt"]:
        fail("risk", f"상세 21문항 카드 이상: items={det['items']} bad={det['bad']}")
    if "프로세스 동선" in det["txt"] or "안전난간 미설치 구간" not in det["txt"] or "비상정지 스위치 표지 없음" not in det["txt"] or "정문 순회점검" not in det["txt"]:
        fail("risk", "상세에 불량 문제점·장소가 표시되지 않음")
    if det["sig"] < 1 or "시설보안팀" not in det["txt"] and "관리" not in det["txt"]:
        fail("risk", "상세 서명/소속 표시 이상")
    note("상세: 21문항 카드 · 불량 2건 강조 · 장소 '정문 순회점검' · 자필 서명 OK")
    contrast_check(page, "risk detail dark", [".rvq-dmeta span", ".rvq-ditem.is-bad .rvq-dtxt b", ".rvq-ditem.is-ok .rvq-dres", ".rvq-ditem.is-bad .rvq-dres", ".rvq-sevtag.is-high", ".rvq-sevtag.is-mid"])
    shot(page, "v33-mobile-dark-risk-detail", full=True)
    measure(page, "risk-detail-dark", watch)

    # 인쇄(인쇄 매체) — 공식 열 순서 21행
    page.emulate_media(media="print")
    page.wait_for_timeout(350)
    pr = page.evaluate("""() => {
      const w = document.querySelector('#riskPrintWrap');
      const vis = w && getComputedStyle(w).display !== 'none' && w.getBoundingClientRect().height > 0;
      const rows = w ? [...w.querySelectorAll('.pd-rv-table tbody tr')] : [];
      const ths = w ? [...w.querySelectorAll('.pd-rv-table thead th')].map(t => t.textContent.trim()) : [];
      const bad = w ? [...w.querySelectorAll('.pd-rv-table tbody tr.is-bad')] : [];
      return { vis, rows: rows.length, ths, bad: bad.length, txt: w ? w.innerText : '',
               bodyHidden: !!document.querySelector('.fp-detail-page > :not(.pd-print-wrap)') };
    }""")
    if not pr["vis"] or pr["rows"] != 21 or pr["bad"] != 2:
        fail("risk-print", f"인쇄 21문항 표 이상: vis={pr['vis']} rows={pr['rows']} bad={pr['bad']}")
    if pr["ths"] != ["구분", "점검내용", "양호/불량", "문제점/개선방향", "위험정도"]:
        fail("risk-print", f"인쇄 공식 열 순서 이상: {pr['ths']}")
    for needle in ["위험요인 조사(사업장 순회점검)", "근무자가 고온에 노출되는가? (기후, 장비 열기 등)", "안전난간 미설치 구간 있음", "정문 순회점검", "(화요일)" if weekday_kr(today) == "화요일" else weekday_kr(today)]:
        if needle not in pr["txt"]:
            fail("risk-print", f"인쇄 내용 누락: {needle}")
    if "프로세스 동선" in pr["txt"]:
        fail("risk-print", "인쇄에 남아 있으면 안 되는 예시 문구")
    note(f"인쇄: 공식 열 {pr['ths']} · 21행 · 불량 2행 강조 · 공식 원문 포함")
    shot(page, "v33-mobile-dark-risk-print", full=True)
    page.emulate_media(media="screen")
    page.wait_for_timeout(250)

    # 목록 카드 21문항 칩
    go(page, "#/risk-voice", 700)
    page.wait_for_timeout(500)
    card = page.evaluate("() => { const c = document.querySelector('.rv-card'); return c ? c.innerText.replace(/\\s+/g, ' ') : ''; }")
    if "21문항" not in card or "불량 2" not in card:
        fail("risk-list", f"목록 카드 21문항 칩 누락: {card[:120]}")

    # ===============================================================
    # (b) #/proposals — 산안위 등급 심사표
    # ===============================================================
    go(page, "#/proposals", 700)
    page.wait_for_selector("#propForm")
    plist = page.evaluate("""() => ({
      csvs: ['#propCsvLink', '#propCommitteeCsvLink', '#propFinalCsvLink'].map(s => document.querySelector(s) ? document.querySelector(s).getAttribute('href') : null),
      touch: (() => { const b = document.querySelector('#propSubmit'); const r = b ? b.getBoundingClientRect() : null; return r ? Math.round(r.height) : 0; })()
    })""")
    if plist["csvs"] != ["/api/proposals/export.csv", "/api/proposals/export-reviews.csv", "/api/proposals/export-final.csv"]:
        fail("proposals", f"관리자 CSV 버튼 3종 이상: {plist['csvs']}")
    measure(page, "proposals-list-dark", watch)
    shot(page, "v33-mobile-dark-proposals")

    title = "[v33 검증] 검색대 바닥 미끄럼 방지 매트"
    page.fill("#propTitle", title)
    page.fill("#propProblem", "[v33 검증] 비 오는 날 검색대 앞 바닥이 미끄럽습니다")
    page.fill("#propPlan", "미끄럼 방지 매트를 설치합니다")
    page.fill("#propEffect", "전도 사고 예방")
    page.click("#propSubmit")
    try:
        page.wait_for_function("() => location.hash.startsWith('#/proposals/p/')", timeout=10000)
    except Exception:
        fail("proposals", "개선제안 제출 후 상세로 이동하지 않음")
    page.wait_for_selector("#propCommitteeForm", timeout=10000)
    page.wait_for_timeout(500)
    pid = page.evaluate("() => location.hash.split('/').pop()")
    note(f"새 개선제안 상세 id={pid}")

    cform = page.evaluate("""() => ({
      crits: document.querySelectorAll('.cm-crit').length,
      segs: document.querySelectorAll('.cm-seg').length,
      segMin: Math.min(...[...document.querySelectorAll('.cm-seg')].map(b => Math.round(b.getBoundingClientRect().height))),
      scoreInputs: document.querySelectorAll('.cm-score-in').length,
      rule: document.body.innerText.includes('심사위원이 해당 파트, 팀 소속 부서장/동료인 경우는 심사 제외'),
      finalForm: !!document.querySelector('#propFinalForm'),
      scopes: document.querySelectorAll('[data-act="finScope"]').length,
      adj: document.querySelectorAll('[data-act="finGrade"]').length,
      notes: document.body.innerText.includes("'전 그룹, 일부 그룹' 확대 적용 시 '대표이사 시상' 대상 반영(연말 시상)")
    })""")
    if cform["crits"] != 6 or cform["segs"] != 30 or cform["scoreInputs"] != 6 or not cform["rule"]:
        fail("committee", f"위원회 심사표 구성 이상: {cform}")
    if cform["segMin"] < 44:
        fail("committee", f"5단계 버튼 높이 {cform['segMin']}px < 44px")
    if not cform["finalForm"] or cform["scopes"] != 5 or cform["adj"] != 5 or not cform["notes"]:
        fail("final", f"최종 심사표 폼 구성 이상: {cform}")
    min_tap_sizes(page, "proposal detail", [".cm-seg", ".cm-scope", ".cm-adjbtn", ".cm-score-in"], 44)
    shot(page, "v33-mobile-dark-proposal-form", full=True)
    measure(page, "proposal-detail-dark", watch)

    # --- 심사위원 1: 버튼(프리셋) + 직접 입력 혼합 → 실시간 총점 105 / 가 등급
    page.fill("#cmName", "검증위원1")
    page.click('[data-act="cmLevel"][data-k="validity"][data-i="0"]')
    page.wait_for_timeout(200)
    if page.locator("#cmScore-validity").input_value() != "15":
        fail("committee", "타당성 '매우 높음' 프리셋 버튼이 15점을 넣지 않음")
    contrast_check(page, "committee form dark", [".cm-seg.on b", ".cm-seg.on i", ".cm-seg i", ".cm-q", ".cm-live-top b", ".cm-crit-ttl b", ".cm-max", ".cm-score-in"])
    page.click('[data-act="cmLevel"][data-k="creativity"][data-i="1"]')
    page.wait_for_timeout(200)
    if page.locator("#cmScore-creativity").input_value() != "":
        fail("committee", "중간 등급(우수) 버튼은 직접 입력 칸을 비워 두어야 함")
    page.fill("#cmScore-creativity", "18")
    page.wait_for_timeout(60)
    page.click('[data-act="cmLevel"][data-k="efficiency"][data-i="2"]')  # 보통 13
    page.wait_for_timeout(120)
    page.fill("#cmScore-efficiency", "22")
    page.wait_for_timeout(60)
    for k, v in [("contribution", 20), ("continuity", 17), ("effort", 13)]:
        page.fill(f"#cmScore-{k}", str(v))
        page.wait_for_timeout(40)
    live = page.evaluate("() => ({ t: (document.querySelector('#cmTotalV')||{}).innerText || '', g: (document.querySelector('#cmGradeB')||{}).textContent.trim(), bar: (document.querySelector('#cmTotalBar')||{}).style ? document.querySelector('#cmTotalBar').style.width : '' })")
    if "105.0" not in live["t"] or live["g"] != "가 등급" or not live["bar"]:
        fail("committee", f"실시간 총점/예상 등급 이상: {live}")
    else:
        note(f"실시간 채점: 총점 {live['t'].replace(chr(10),' ')} · 예상 {live['g']} · 프로그레스 {live['bar']}")
    page.click("#cmSave")
    page.wait_for_timeout(750)
    s = summary_facts(page)
    if s["total"] != "105 / 120" or s["grade"] != "가 등급" or "전체 평균" not in s["method"] or s["reviews"] != 1:
        fail("committee", f"1명 심사 집계 이상: {s}")

    add_review(page, "검증위원2", {"validity": 12, "creativity": 14, "efficiency": 18, "contribution": 19, "continuity": 15, "effort": 11})
    s = summary_facts(page)
    if s["total"] != "97 / 120" or s["grade"] != "나 등급" or s["reviews"] != 2:
        fail("committee", f"2명 전체 평균 이상: {s}")

    add_review(page, "검증위원3", {"validity": 9, "creativity": 12, "efficiency": 15, "contribution": 14, "continuity": 12, "effort": 9})
    s = summary_facts(page)
    if s["total"] != "89 / 120" or s["grade"] != "나 등급" or "절사평균" not in s["method"] or s["reviews"] != 3:
        fail("committee", f"3명 절사평균(105·71 제외 → 89) 이상: {s}")

    add_review(page, "검증위원4", {"validity": 6, "creativity": 8, "efficiency": 10, "contribution": 11, "continuity": 8, "effort": 6})
    s = summary_facts(page)
    if s["total"] != "80 / 120" or s["grade"] != "다 등급" or s["bandsOn"] != ["다"]:
        fail("committee", f"4명 절사평균(최고 105·최저 49 제외 → 80 = 다 등급) 이상: {s}")
    if "유효 위원 4명" not in s["chips"] or "제척 0명" not in s["chips"] or s["bars"] != 6:
        fail("committee", f"요약 카드 칩/차트 이상: chips={s['chips']} bars={s['bars']}")
    else:
        note("집계: 1명 105(가) → 2명 97(나·전체평균) → 3명 89(나·절사) → 4명 80(다·절사, 최고 105·최저 49 제외)")

    # 제척 위원 추가
    add_review(page, "검증위원5", {}, excluded=True, reason="해당 파트 소속")
    s = summary_facts(page)
    if s["reviews"] != 5 or s["exclReviews"] != 1 or s["total"] != "80 / 120" or "제척 1명" not in s["chips"]:
        fail("committee", f"제척 위원 추가 후 집계 이상: reviews={s['reviews']} excl={s['exclReviews']} total={s['total']} chips={s['chips']}")
    if "심사 제외" not in s["summaryText"] and "심사 제외" not in page.locator("#propDetailBody").inner_text():
        fail("committee", "제척 위원 심사 제외 표시 없음")
    note("제척 위원 1명 추가: 유효 4명 · 제척 1명 · 절사평균 80 유지")

    # 수정(편집) 취소 흐름
    page.click('.cm-rv [data-act="cmEdit"]')
    page.wait_for_timeout(350)
    ed = page.evaluate("() => ({ name: (document.querySelector('#cmName')||{}).value || '', ro: !!(document.querySelector('#cmName')||{}).readOnly, btn: (document.querySelector('#cmSave')||{}).textContent || '', cancel: !!document.querySelector('[data-act=\"cmCancel\"]') })")
    if not ed["name"] or not ed["ro"] or "수정" not in ed["btn"] or not ed["cancel"]:
        fail("committee", f"심사표 수정 모드 이상: {ed}")
    page.click('[data-act="cmCancel"]')
    page.wait_for_timeout(300)

    # --- 최종 심사표: 적용 범위 '전 그룹' → 대표이사 시상 배지
    page.fill("#finChair", "위원장 홍길동")
    page.click('[data-act="finScope"][data-v="전 그룹"]')
    page.wait_for_timeout(300)
    award = page.evaluate("() => { const a = document.querySelector('#finAward'); return { vis: !!a && !a.hidden && a.getBoundingClientRect().height > 0, txt: a ? a.innerText.replace(/\\s+/g, ' ') : '' }; }")
    if not award["vis"] or "대표이사 시상 대상" not in award["txt"]:
        fail("final", f"'전 그룹' 선택 시 대표이사 시상 배지가 보이지 않음: {award}")
    else:
        note("적용 범위 '전 그룹' → '대표이사 시상 대상' 배지 점등")
    page.fill("#finOpinion", "전 그룹 확대 적용이 타당하여 시상 대상으로 올립니다.")
    page.click("#finSave")
    page.wait_for_timeout(900)
    page.wait_for_function("() => document.querySelector('#committeeSummary') && document.querySelector('#committeeSummary').innerText.includes('최종 확정')", timeout=10000)
    s = summary_facts(page)
    if "전 그룹" not in s["summaryText"] or "대표이사 시상 대상" not in s["summaryText"] or "위원장 홍길동" not in s["summaryText"]:
        fail("final", f"최종 심사표 확정 반영 이상: {s['summaryText'][:200]}")
    if "채택·시행" not in s["statusChips"]:
        fail("final", f"최종 확정 후 상태가 채택·시행이 아님: {s['statusChips']}")
    else:
        note("최종 심사표 확정: 상태 채택·시행 · 등급 다 · 전 그룹 · 대표이사 시상 대상 · 심사위원장 홍길동")
    contrast_check(page, "proposal detail dark", [".cm-sum-gtxt b", ".cm-sum-gtxt span", ".cm-sum-total > b", ".cm-sum-method", ".cm-chip", ".cm-bar-l", ".cm-band.on b", ".cm-bar-v", ".cm-award.is-on", ".cm-final-info b", ".cm-final-op", ".cm-rv-name", ".cm-rv-sc i", ".cm-rv-sc b"])
    shot(page, "v33-mobile-dark-proposal-detail", full=True)
    measure(page, "proposal-detail-final-dark", watch)

    # 인쇄(인쇄 매체): 위원회 심사표 4장 + 최종 심사표 1장
    page.emulate_media(media="print")
    page.wait_for_timeout(450)
    pp = page.evaluate("""() => {
      const w = document.querySelector('#propPrintWrap');
      const vis = w && getComputedStyle(w).display !== 'none' && w.getBoundingClientRect().height > 0;
      const sheets = w ? [...w.querySelectorAll('.pd-sheet')] : [];
      return { vis, sheets: sheets.length, comm: w ? w.querySelectorAll('.pd-sheet-committee').length : 0, fin: w ? w.querySelectorAll('.pd-sheet-final').length : 0,
        txt: w ? w.innerText : '', marked: w ? w.querySelectorAll('.pd-scope-table td.lv.is-mark').length : 0,
        finHeaders: w ? [...w.querySelectorAll('.pd-sheet-final thead th')].map(t => t.textContent.trim()) : [] };
    }""")
    if not pp["vis"] or pp["comm"] != 4 or pp["fin"] != 1 or pp["sheets"] != 5:
        fail("proposal-print", f"인쇄 심사표 장수 이상: vis={pp['vis']} sheets={pp['sheets']} comm={pp['comm']} fin={pp['fin']}")
    for needle in ["안전보건 개선제안 심사표(위원회 심사)", "안전보건 개선제안 심사표(최종 심사)", "항목(배점)", "착안사항", "평가점수", "합 계(총 120점)", "득점에 따른 등급 적용 기준", "101점 이상", "86~100점", "71~85점", "70점 이하", "적용 등급", "검토 의견", "10.5", "80 / 120", "대상 반영(연말 시상)"]:
        if needle not in pp["txt"]:
            fail("proposal-print", f"인쇄 내용 누락: {needle}")
    if pp["marked"] != 1:
        fail("proposal-print", f"적용 범위 ○ 표시 이상: {pp['marked']}")
    if pp["finHeaders"][:4] != ["구분", "항목(배점)", "착안사항", "평가점수"]:
        fail("proposal-print", f"최종 심사표 헤더 이상: {pp['finHeaders'][:5]}")
    note(f"인쇄: 위원회 심사표 {pp['comm']}장 + 최종 심사표 {pp['fin']}장 · 공식 항목/배점/등급 기준/적용 범위 ○")
    shot(page, "v33-mobile-dark-proposal-print", full=True)
    page.emulate_media(media="screen")
    page.wait_for_timeout(250)
    shot(page, "v33-mobile-dark-proposal-detail-screen", full=True)

    # 목록 카드: 위원회 점수·시상 배지
    go(page, "#/proposals", 700)
    page.wait_for_timeout(600)
    lst = page.evaluate("() => [...document.querySelectorAll('.pp-card')].map(c => c.innerText.replace(/\\s+/g, ' '))")
    hit = next((t for t in lst if "v33 검증" in t), "")
    if "80/120" not in hit or "시상" not in hit:
        fail("proposals-list", f"목록 카드 위원회 점수/시상 배지 누락: {hit[:140]}")
    shot(page, "v33-mobile-dark-proposals-after", )

    for h in SWEEP_ROUTES:
        go(page, h, 520)
        measure(page, f"mobile-dark sweep {h}", watch)
    okmsg("모바일 다크 완료")
    ctx.close()
    return pid


def run_mobile_light(browser, pid):
    print("\n=== [2] 모바일 라이트 390×844 (일반 ms.song) ===")
    ctx = browser.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2,
                              color_scheme="light", user_agent=UA_ANDROID, is_mobile=True, has_touch=True, locale="ko-KR")
    page = ctx.new_page()
    watch = Watch(page)
    login(page, STAFF, watch)

    go(page, "#/risk-voice", 700)
    page.wait_for_selector("#riskForm")
    if page.evaluate("() => !!document.querySelector('#riskCsvLink, #riskChecklistCsvLink')"):
        fail("risk-light", "일반 계정에게 관리자 CSV 버튼이 보임")
    measure(page, "risk-form-light", watch)
    shot(page, "v33-mobile-light-risk", full=True)
    contrast_check(page, "risk form light", [".ptitle", ".rvq-txt b", ".rvq-txt span", ".rvq-gttl b", ".rvq-cnt.is-wait", ".rvq-gchip.is-wait", ".rvq-flag.is-wait", ".rvq-btn", ".rvq-top-sub"])
    page.click("#riskAllOk")
    page.wait_for_timeout(300)
    contrast_check(page, "risk all-ok light", [".rvq-cnt.is-ok", ".rvq-gchip.is-ok", ".rvq-flag.is-ok", ".rvq-btn.is-ok.on", ".rvq-cnt.is-done"])
    shot(page, "v33-mobile-light-risk-allok", full=True)
    # 불량 펼침 상태 라이트 대비
    page.click('.rvq-item[data-q="1"] [data-act="riskAns"][data-v="bad"]')
    page.wait_for_timeout(300)
    page.fill("#rvqP1", "라이트 모드 대비 확인용 입력")
    page.click('.rvq-item[data-q="1"] [data-act="riskSev"][data-v="high"]')
    page.wait_for_timeout(250)
    contrast_check(page, "risk bad light", [".rvq-item.is-bad .rvq-txt b", ".rvq-flag.is-bad", ".rvq-bad-lb", ".rvq-sevbtn.is-high.on", ".rvq-sevbtn.is-mid"])
    measure(page, "risk-form-light-bad", watch)

    # 일반 계정: 위원회 요약은 보이지만 관리자 작성/최종 폼은 숨김
    go(page, f"#/proposals/p/{pid}", 900)
    page.wait_for_selector("#committeeSummary", timeout=10000)
    page.wait_for_timeout(400)
    staff = page.evaluate("""() => ({
      summary: !!document.querySelector('#committeeSummary'),
      txt: document.querySelector('#committeeSummary') ? document.querySelector('#committeeSummary').innerText.replace(/\\s+/g, ' ') : '',
      cform: !!document.querySelector('#propCommitteeForm'),
      fform: !!document.querySelector('#propFinalForm'),
      edit: document.querySelectorAll('[data-act="cmEdit"], [data-act="cmDelete"]').length,
      print: !!document.querySelector('#propPrintBtn'),
      csv: !!document.querySelector('#propFinalCsvLink')
    })""")
    if not staff["summary"] or "80 / 120" not in staff["txt"] or "다 등급" not in staff["txt"]:
        fail("proposal-light", f"일반 계정 요약 카드 이상: {staff['txt'][:120]}")
    if staff["cform"] or staff["fform"] or staff["edit"] or staff["csv"]:
        fail("proposal-light", f"일반 계정에게 관리자 심사 UI가 보임: {staff}")
    if not staff["print"]:
        fail("proposal-light", "일반 계정에게 인쇄 버튼이 없음")
    contrast_check(page, "proposal detail light", [".cm-sum-gtxt b", ".cm-sum-gtxt span", ".cm-sum-total > b", ".cm-sum-method", ".cm-chip", ".cm-bar-l", ".cm-band.on b", ".cm-bar-v"])
    shot(page, "v33-mobile-light-proposal-detail", full=True)
    measure(page, "proposal-detail-light", watch)
    go(page, "#/proposals", 700)
    page.wait_for_timeout(500)
    shot(page, "v33-mobile-light-proposals")
    measure(page, "proposals-list-light", watch)
    okmsg("모바일 라이트 완료")
    ctx.close()


def run_desktop(browser, pid):
    print("\n=== [3] 데스크톱 1280×800 (관리자 kim.dh) ===")
    ctx = browser.new_context(viewport={"width": 1280, "height": 800}, device_scale_factor=1,
                              color_scheme="light", user_agent=UA_DESKTOP, locale="ko-KR")
    page = ctx.new_page()
    watch = Watch(page)
    login(page, ADMIN, watch)
    shell = page.evaluate("""() => ({
      sidebar: !!(document.querySelector('#sidebar') || document.querySelector('.sidebar') || document.querySelector('.drawer')),
      tabs: [...document.querySelectorAll('#nav .tab-item')].map(t => (t.querySelector('.tab-lb') || t).textContent.trim()),
      menuBtn: !!document.querySelector('#menuBtn, .ab-menu')
    })""")
    if shell["sidebar"] or shell["menuBtn"] or shell["tabs"] != ["홈", "실시간톡", "전체메뉴"]:
        fail("desktop", f"데스크톱 셸 이상: {shell}")
    measure(page, "desktop home", watch)

    go(page, "#/risk-voice", 800)
    page.wait_for_selector("#riskForm")
    page.click("#riskAllOk")
    page.wait_for_timeout(300)
    page.click('[data-act="riskGroup"][data-g="equip"]')
    page.wait_for_timeout(250)
    shot(page, "v33-desktop-risk")
    measure(page, "desktop risk", watch)
    contrast_check(page, "risk form light-dekstop", [".rvq-txt b", ".rvq-btn.is-ok.on", ".rvq-flag.is-ok"])

    go(page, "#/proposals", 800)
    page.wait_for_timeout(500)
    shot(page, "v33-desktop-proposals")
    measure(page, "desktop proposals", watch)
    go(page, f"#/proposals/p/{pid}", 900)
    page.wait_for_selector("#committeeSummary", timeout=10000)
    page.wait_for_timeout(400)
    shot(page, "v33-desktop-proposal-detail")
    measure(page, "desktop proposal detail", watch)

    for h in SWEEP_ROUTES:
        go(page, h, 520)
        measure(page, f"desktop sweep {h}", watch)
    okmsg("데스크톱 완료")
    ctx.close()


def main():
    os.makedirs(OUT, exist_ok=True)
    try:
        sw = urllib.request.urlopen(BASE + "/sw.js", timeout=15).read().decode("utf-8", "replace")
        if "htss-portal-v33" not in sw:
            problems.append("sw.js: htss-portal-v33 캐시 이름이 아님")
        else:
            print("  OK   /sw.js 캐시 htss-portal-v33")
    except Exception as ex:
        problems.append("sw.js 확인 실패: " + str(ex))
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True, args=["--no-sandbox"])
        try:
            pid = run_mobile_dark(browser)
            run_mobile_light(browser, pid)
            run_desktop(browser, pid)
        finally:
            browser.close()
    print("\n=== 결과 ===")
    if problems:
        print(f"문 제 {len(problems)}건:")
        for x in problems:
            print("  -", x)
        sys.exit(1)
    print("전체 통과 — 위험요인 조사 21문항(4카테고리·양호/불량 44px+·조건부 입력·공식 인쇄/CSV) · 산안위 등급 심사표(6항목 120점·"
          "5단계+직접입력·실시간 총점·제척·3명 이상 절사평균·가/나/다/라 등급·최종 심사표·적용 범위 5지선다·공식 인쇄) · "
          "v32 회귀(사이드 메뉴 0·탭 3개) · 콘솔/네트워크 오류 0 · 가로 넘침 0 · 대비 AA")


if __name__ == "__main__":
    main()
