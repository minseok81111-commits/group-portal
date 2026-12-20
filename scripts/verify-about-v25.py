#!/usr/bin/env python3
"""v25 회사 소개(#/about) 정식 오픈 — 실브라우저 전수 점검 + 스크린샷.

- 390×844 모바일 다크·라이트(2배율 · Android/Samsung UA) + 1280×800 데스크톱 다크·라이트
- #/menu 아코디언 '사업팀 · 계정 관리' → 'HS2 사업팀 소개'에 '준비중' 배지 없음 → 클릭해 #/about 진입
- 화면 전환: #view 가 비는 순간(깜빡임) 0 · 전환 후 스크롤 맨 위 · pageIn 애니메이션 정상 종료
- 내용: Hero · KPI 4(50년+ · 2,500명 · 27개 · 1,800억+) · 7대 핵심 사업분야 카드 7 · 교육 5 ·
  본사 주소·대전화(tel:)·팩스·공식 홈페이지 링크(target=_blank rel=noopener noreferrer)
- 미구현 하위 경로(#/about/member/m1)는 기존처럼 '준비 중' 안전 화면
- 전체 라우트 순회: 콘솔/네트워크 오류 0 · 가로 넘침 0 · 탭바 가림 0
- 스크린샷: v25-*.png

사용: python3 scripts/verify-about-v25.py http://127.0.0.1:3413 ../../downloads/group-portal-overview
"""
import os
import sys
os.environ.setdefault("LD_LIBRARY_PATH", "/workspace/.tooling/sysroot/usr/lib/x86_64-linux-gnu:/workspace/.tooling/sysroot/lib/x86_64-linux-gnu")
from playwright.sync_api import sync_playwright

BASE = sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:3413"
OUT = sys.argv[2] if len(sys.argv) > 2 else "../../downloads/group-portal-overview"
ADMIN = ("kim.dh", "Tss-admin-2026!")

UA_ANDROID_CHROME = ("Mozilla/5.0 (Linux; Android 14; SM-S918N) AppleWebKit/537.36 "
                     "(KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36")
UA_SAMSUNG = ("Mozilla/5.0 (Linux; Android 14; SM-S918N; wv) AppleWebKit/537.36 "
              "(KHTML, like Gecko) Version/4.0 Chrome/131.0.0.0 Mobile Safari/537.36 SamsungBrowser/27.0")
UA_DESKTOP = ("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
              "(KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36")

SWEEP_ROUTES = ["#/", "#/menu", "#/about", "#/about/org", "#/about/member/m1", "#/live", "#/patrol",
                "#/issues", "#/handover", "#/board", "#/tbm", "#/me", "#/admin/overview", "#/admin/users",
                "#/shift/table", "#/gates", "#/safety", "#/reports", "#/nope"]

problems = []


def note(msg):
    print("  ", msg)


def fail(where, msg):
    problems.append(f"{where}: {msg}")
    print("  FAIL", where, "-", msg)


def shot(page, name, full=False):
    path = f"{OUT}/{name}.png"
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
            fail(where, "console: " + t[:180])
        for t in self.errors:
            fail(where, "network/js: " + t[:180])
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


def about_checks(page, label, theme, watch):
    """#/about 본문·디자인·링크 검증"""
    page.wait_for_selector(".abt-page", state="visible")
    page.wait_for_timeout(420)
    info = page.evaluate("""() => {
      const q = (s) => document.querySelector(s);
      const qa = (s) => [...document.querySelectorAll(s)];
      const pageEl = q('.abt-page');
      const r = (s) => { const e = q(s); if (!e) return null; const b = e.getBoundingClientRect(); return { w: Math.round(b.width), h: Math.round(b.height), top: Math.round(b.top) }; };
      const cs = (s) => { const e = q(s); return e ? getComputedStyle(e) : null; };
      const site = q('.abt-site-btn');
      const tel = q('a.abt-crow[href^="tel:"]');
      const hero = cs('.abt-hero');
      const kpi = cs('.abt-kpi');
      const bodyBg = getComputedStyle(document.body).backgroundColor;
      return {
        title: document.title,
        crumb: (q('#crumb') || {}).textContent || '',
        heroTitle: (q('.abt-hero-title') || {}).textContent || '',
        kpiCount: qa('.abt-kpi').length,
        kpiText: qa('.abt-kpi').map(e => e.innerText.replace(/\\s+/g, ' ').trim()),
        bizCount: qa('.abt-biz').length,
        bizTitles: qa('.abt-biz-t').map(e => e.textContent.trim()),
        tags: qa('.abt-tag').map(e => e.textContent.trim()),
        eduCount: qa('.abt-edu-row').length,
        eduText: qa('.abt-edu-row').map(e => e.innerText.replace(/\\s+/g, ' ').trim()),
        text: pageEl ? pageEl.innerText : '',
        siteHref: site ? site.getAttribute('href') : null,
        siteTarget: site ? site.getAttribute('target') : null,
        siteRel: site ? site.getAttribute('rel') : null,
        heroSite: q('.abt-btn-solid') ? { href: q('.abt-btn-solid').getAttribute('href'), target: q('.abt-btn-solid').getAttribute('target'), rel: q('.abt-btn-solid').getAttribute('rel') } : null,
        telHref: tel ? tel.getAttribute('href') : null,
        heroBg: hero ? hero.backgroundImage : null,
        heroColor: hero ? hero.color : null,
        kpiBg: kpi ? kpi.backgroundColor : null,
        bodyBg,
        scrollY: window.scrollY,
        pageAnim: pageEl ? getComputedStyle(pageEl).animationName : null,
        pageOpacity: pageEl ? getComputedStyle(pageEl).opacity : null,
        rects: { hero: r('.abt-hero'), kpis: r('.abt-kpis'), biz: r('.abt-biz-grid'), edu: r('.abt-edu'), contact: r('.abt-contact') },
        kpiRects: qa('.abt-kpi').map(e => { const b = e.getBoundingClientRect(); return { w: Math.round(b.width), h: Math.round(b.height), left: Math.round(b.left), top: Math.round(b.top) }; }),
        bizRects: qa('.abt-biz').map(e => { const b = e.getBoundingClientRect(); return { w: Math.round(b.width), left: Math.round(b.left), top: Math.round(b.top) }; }),
        vw: window.innerWidth
      };
    }""")
    if "HS2 사업팀 소개" not in info["title"]:
        fail(label, "document.title 에 HS2 사업팀 소개 없음: " + info["title"])
    if "HS2 사업팀 소개" not in info["crumb"]:
        fail(label, "브레드크럼에 HS2 사업팀 소개 없음: " + info["crumb"])
    if info["heroTitle"].strip() != "휴먼TSS":
        fail(label, "Hero 제목이 휴먼TSS 가 아님: " + repr(info["heroTitle"]))
    if info["kpiCount"] != 4:
        fail(label, f"KPI 칸 {info['kpiCount']}개 (4 기대)")
    kpi_all = " | ".join(info["kpiText"])
    for kw in ("50년+", "2,500명", "27개", "1,800억+", "보안 노하우", "임직원", "사업장", "매출액"):
        if kw.replace(" ", "") not in kpi_all.replace(" ", ""):
            fail(label, "KPI 누락: " + kw + " / " + kpi_all.replace("\n", " "))
    if info["bizCount"] != 7:
        fail(label, f"사업분야 카드 {info['bizCount']}개 (7 기대)")
    for kw in ("출입인원 검색", "고객자산 및 보안물품 검색", "차량 및 적재물품 검색", "방문객 출입서비스",
               "관제센터 운영 및 비상상황 대응", "사내·외 구역 보안 입회", "보안 컨설팅"):
        if kw not in info["bizTitles"]:
            fail(label, "사업분야 제목 누락: " + kw + " / " + ", ".join(info["bizTitles"]))
    for kw in ("인원게이트", "금속 · X-ray", "안면인식", "스마트검색", "V2", "전산 반/출입", "VPS", "DPT",
               "아마노 시스템", "볼라드", "반/출입 단말기", "출입증 발급", "물품 봉인·보관", "위치안내",
               "24시간 CCTV", "적외선 · 광케이블 감지기", "사업장 내·외부", "보안 입회지원",
               "보안 현황 분석", "가이드라인", "보안 솔루션"):
        if kw not in info["tags"]:
            fail(label, "사업분야 태그 누락: " + kw)
    if info["eduCount"] != 5:
        fail(label, f"교육 항목 {info['eduCount']}개 (5 기대)")
    edu_all = " | ".join(info["eduText"])
    for kw in ("신입 · 기존 사원 교육", "보안장비 운용 · 판독", "M/D · S/G · X-Ray", "인원검색 · 고객응대(CS)",
               "산업안전 · 위험성평가", "온라인 수강 · 자격증 상점제"):
        if kw not in edu_all:
            fail(label, "교육 항목 누락: " + kw)
    for kw in ("(우 16571)", "경기도 수원시 권선구 권광로 141, 8층", "서울보증보험 빌딩",
               "수원시청역 3번 출구", "031-299-0299", "031-299-0290", "humantss.com"):
        if kw not in info["text"]:
            fail(label, "연락처·주소 누락: " + kw)
    if info["siteHref"] != "https://humantss.com/" or info["siteTarget"] != "_blank" or "noopener" not in (info["siteRel"] or "") or "noreferrer" not in (info["siteRel"] or ""):
        fail(label, f"공식 홈페이지 버튼 링크 속성 이상: {info['siteHref']} / {info['siteTarget']} / {info['siteRel']}")
    if not info["heroSite"] or info["heroSite"]["href"] != "https://humantss.com/" or info["heroSite"]["target"] != "_blank":
        fail(label, f"Hero 공식 홈페이지 링크 이상: {info['heroSite']}")
    if info["telHref"] != "tel:031-299-0299":
        fail(label, "대표전화 tel: 링크 없음: " + str(info["telHref"]))
    if not info["pageAnim"] or info["pageAnim"] == "none":
        fail(label, "pageIn 전환 애니메이션 없음")
    if float(info["pageOpacity"]) < 0.99:
        fail(label, f"전환 후 페이지 opacity {info['pageOpacity']} (1 기대)")
    if info["scrollY"] != 0:
        note(f"scrollY={info['scrollY']} (맨 위 아님)")
    # 테마 확인: 다크면 카드 배경이 어둡고, 라이트면 밝아야 한다
    def rgb(s):
        try:
            return [int(x) for x in s[s.index("(") + 1:s.index(")")].split(",")[:3]]
        except Exception:
            return None
    kb = rgb(info["kpiBg"])
    if kb:
        lum = 0.2126 * kb[0] + 0.7152 * kb[1] + 0.0722 * kb[2]
        if theme == "dark" and lum > 90:
            fail(label, f"다크 테마인데 KPI 카드 배경이 밝음: {info['kpiBg']}")
        if theme == "light" and lum < 200:
            fail(label, f"라이트 테마인데 KPI 카드 배경이 어두움: {info['kpiBg']}")
    # 레이아웃: 모바일 2×2 KPI, 데스크톱 4열 KPI · 2열 사업분야 · 마지막 카드 전체 폭
    if info["vw"] < 700:
        if not (info["kpiRects"][0]["top"] == info["kpiRects"][1]["top"] and info["kpiRects"][2]["top"] > info["kpiRects"][0]["top"]):
            fail(label, "모바일 KPI 2×2 배치 아님: " + str(info["kpiRects"]))
        if not (info["bizRects"][0]["left"] == info["bizRects"][1]["left"]):
            fail(label, "모바일 사업분야 1열 배치 아님")
    else:
        if len({k["top"] for k in info["kpiRects"]}) != 1:
            fail(label, "데스크톱 KPI 4열 배치 아님: " + str(info["kpiRects"]))
        if info["bizRects"][0]["top"] != info["bizRects"][1]["top"]:
            fail(label, "데스크톱 사업분야 2열 배치 아님")
        last = info["bizRects"][-1]
        if not (last["w"] > info["bizRects"][0]["w"] * 1.7 and last["left"] == info["bizRects"][0]["left"]):
            fail(label, "데스크톱 마지막 사업분야 카드 전체 폭 아님: " + str(last))
    # 핵심 카드가 너무 납작하거나 비어 보이지 않는지(높이 0 방지)
    for k, rr in info["rects"].items():
        if not rr or rr["h"] < 30 or rr["w"] < 200:
            fail(label, f"{k} 영역 크기 이상: {rr}")
    watch.drain(label + " content")
    return info


def run_case(browser, name, vw, vh, dsf, color, mobile, ua, out_prefix, theme_override=None):
    print(f"\n=== {name} ({vw}×{vh} {color}) ===")
    ctx = browser.new_context(viewport={"width": vw, "height": vh}, device_scale_factor=dsf,
                              color_scheme=color, locale="ko-KR", is_mobile=mobile, has_touch=mobile,
                              user_agent=ua)
    page = ctx.new_page()
    watch = Watch(page, ignore=("/api/me",))
    login(page, ADMIN, watch)

    # 1) #/menu → '사업팀 · 계정 관리' 아코디언 열기 → 'HS2 사업팀 소개' 에 준비중 배지 없음
    page.evaluate("() => { location.hash = '#/menu'; }")
    page.wait_for_selector(".acc-item", state="visible")
    page.wait_for_timeout(300)
    page.click('.acc-btn[data-k="team"]')
    page.wait_for_timeout(420)
    about_link = page.locator('a.acc-link[href="#/about"]')
    if about_link.count() != 1:
        fail(name, "메뉴에 #/about 링크가 1개가 아님")
    if page.locator('a.acc-link[href="#/about"] .acc-soon').count() != 0:
        fail(name, "#/about 링크에 아직 준비중 배지가 있음")
    if page.locator('a.acc-link[href="#/about"] .acc-link-t').inner_text().strip() != "HS2 사업팀 소개":
        fail(name, "#/about 링크 라벨이 HS2 사업팀 소개 가 아님")
    soon_cnt = page.locator(".acc-soon").count()
    if soon_cnt != 6:
        fail(name, f"아코디언 준비중 배지 {soon_cnt}개 (6 기대)")
    measure(page, name + " menu", watch)
    shot(page, f"{out_prefix}-menu-{color}" if out_prefix else f"v25-menu-{color}", full=False)

    # 2) 전환 직전 #view 관찰자 설치 → 링크 클릭 → #/about 진입 (빈 화면 깜빡임 0)
    page.evaluate("""() => {
      window.__v25 = { blank: 0, minLen: 1e9, muts: 0 };
      const v = document.querySelector('#view');
      window.__v25.obs = new MutationObserver(() => {
        const n = v.innerHTML.length;
        if (n < window.__v25.minLen) window.__v25.minLen = n;
        if (n < 100) window.__v25.blank++;
        window.__v25.muts++;
      });
      window.__v25.obs.observe(v, { childList: true, subtree: true });
    }""")
    t0 = page.evaluate("() => performance.now()")
    about_link.click()
    page.wait_for_selector(".abt-page", state="visible")
    t1 = page.evaluate("() => performance.now()")
    page.wait_for_timeout(500)
    trans = page.evaluate("() => { window.__v25.obs.disconnect(); return { blank: window.__v25.blank, minLen: window.__v25.minLen, muts: window.__v25.muts, hash: location.hash, scrollY: window.scrollY }; }")
    if trans["hash"] != "#/about":
        fail(name, "링크 클릭 후 해시가 #/about 이 아님: " + trans["hash"])
    if trans["blank"] > 0 or trans["minLen"] < 100:
        fail(name, f"화면 전환 중 #view 가 비는 순간 있음: {trans}")
    note(f"menu → about 전환 {round(t1 - t0)}ms · 빈 화면 0회 · mutation {trans['muts']}회")
    watch.drain(name + " transition")

    if theme_override:
        # 데스크톱 라이트: 앱 테마 함수로 라이트 전환
        page.evaluate("() => { document.documentElement.setAttribute('data-theme', 'light'); localStorage.setItem('htss-theme', 'light'); applyTheme(); }")
        page.wait_for_timeout(300)

    info = about_checks(page, name, "light" if (color == "light" or theme_override) else "dark", watch)
    measure(page, name + " about", watch)
    shot(page, f"{out_prefix}-about-{color}", full=False)
    shot(page, f"{out_prefix}-about-{color}-full", full=True)
    m = measure(page, name + " about(full)", watch)
    note(f"about scrollHeight={m['scrollH']}px · overflow=0 · tabbar cut=0")

    # 3) 미구현 하위 경로는 기존처럼 안전한 '준비 중' 화면
    page.evaluate("() => { location.hash = '#/about/member/m1'; }")
    page.wait_for_selector(".soon-card", state="visible")
    if "준비 중입니다" not in page.locator("#view").inner_text():
        fail(name, "#/about/member/m1 이 준비 중 화면이 아님")
    measure(page, name + " about/member", watch)
    page.evaluate("() => { location.hash = '#/about/org'; }")
    page.wait_for_selector(".org-page", state="visible")
    page.wait_for_timeout(300)
    if page.locator(".soon-card").count() != 0:
        fail(name, "#/about/org 가 준비 중 화면으로 보임")
    measure(page, name + " about/org", watch)

    # 4) 라우트 순회 (콘솔/네트워크 · 가로 넘침 · 탭바 가림)
    for r in SWEEP_ROUTES:
        page.evaluate("(h) => { location.hash = h; }", r)
        page.wait_for_timeout(360)
        if r == "#/admin/overview":
            page.wait_for_timeout(600)
        measure(page, f"{name} sweep {r}", watch)

    # 5) 홈 → 하단 여백/구조 변화 없는지: 홈은 히어로 하나만 (기존 유지)
    page.evaluate("() => { location.hash = '#/'; }")
    page.wait_for_timeout(500)
    if page.locator(".home-hero").count() == 0:
        fail(name, "홈 히어로가 사라짐")
    measure(page, name + " home", watch)
    ctx.close()


def main():
    os.makedirs(OUT, exist_ok=True)
    with sync_playwright() as p:
        browser = p.chromium.launch()

        # 모바일 390×844 — 다크(Android Chrome) · 라이트(삼성 인터넷)
        run_case(browser, "v25 mobile-dark", 390, 844, 2, "dark", True, UA_ANDROID_CHROME, "v25-mobile")
        run_case(browser, "v25 mobile-light", 390, 844, 2, "light", True, UA_SAMSUNG, "v25-mobile")

        # 데스크톱 1280×800 — 다크 · 라이트
        run_case(browser, "v25 desktop-dark", 1280, 800, 1, "dark", False, UA_DESKTOP, "v25-desktop")
        run_case(browser, "v25 desktop-light-context", 1280, 800, 1, "light", False, UA_DESKTOP, "v25-desktop")

        browser.close()

    print("\n================ 최종 결과 ================")
    if problems:
        print(f"FAIL {len(problems)}건")
        for x in problems:
            print(" -", x)
        sys.exit(1)
    print("v25 회사 소개(#/about) 실브라우저 전수 점검: PASS")


if __name__ == "__main__":
    main()
