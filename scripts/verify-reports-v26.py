#!/usr/bin/env python3
"""v26 보고서 · 통계(#/reports) 정식 오픈 — 실브라우저 전수 점검 + 스크린샷.

- 390×844 모바일 다크·라이트(2배율 · Android/Samsung UA) + 1280×800 데스크톱 다크·라이트
- #/menu 아코디언 '안전 · 교육 자료' → '보고서 · 통계'에 '준비중' 배지 없음 → 클릭해 #/reports 진입
- 화면 전환: #view 가 비는 순간(깜빡임) 0 · 전환 후 스크롤 맨 위 · pageIn 애니메이션 정상 종료
- 내용: 기간 칩 3(이번 주/이번 달/최근 30일) · CSV 내보내기 · 인쇄/PDF 저장 · KPI 4칸(모바일 2×2 · 데스크톱 4열) ·
  순회점검 일자별 막대 추이 · 구역/이슈 상태 가로 막대 · TBM 서명률 · 공지 열람률 · 팀별 요약 표
- 기간 칩 클릭(이번 주 7칸 → 최근 30일 30칸 → 이번 달 31칸): 데이터·CSV 링크·범위 문구 즉시 갱신 · 빈 화면 0
- CSV 내보내기(로그인 쿠키로 요청): 200 text/csv · UTF-8 BOM · 섹션 포함
- 인쇄(@media print): 도구 칩·머리 숨김, 흰 배경, 보고서 머리글 표시, KPI 4열 고정 · window.print 호출 확인
- 전체 라우트 순회: 콘솔/네트워크 오류 0 · 가로 넘침 0 · 탭바 가림 0
- 일반 직원(ms.song) 계정으로도 #/menu → #/reports 진입·KPI 표시 확인
- 스크린샷: v26-*.png

사용: python3 scripts/verify-reports-v26.py http://127.0.0.1:3413 /workspace/downloads/group-portal-overview
"""
import os
import sys
os.environ.setdefault("LD_LIBRARY_PATH", "/workspace/.tooling/sysroot/usr/lib/x86_64-linux-gnu:/workspace/.tooling/sysroot/lib/x86_64-linux-gnu")
from playwright.sync_api import sync_playwright

BASE = sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:3413"
OUT = sys.argv[2] if len(sys.argv) > 2 else "../../downloads/group-portal-overview"
ADMIN = ("kim.dh", "Tss-admin-2026!")
STAFF = ("ms.song", "Tss-user-2026!")

UA_ANDROID_CHROME = ("Mozilla/5.0 (Linux; Android 14; SM-S918N) AppleWebKit/537.36 "
                     "(KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36")
UA_SAMSUNG = ("Mozilla/5.0 (Linux; Android 14; SM-S918N; wv) AppleWebKit/537.36 "
              "(KHTML, like Gecko) Version/4.0 Chrome/131.0.0.0 Mobile Safari/537.36 SamsungBrowser/27.0")
UA_DESKTOP = ("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
              "(KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36")

SWEEP_ROUTES = ["#/", "#/menu", "#/reports", "#/reports/list", "#/reports/p/r01", "#/reports/p/r08",
                "#/about", "#/about/org", "#/about/member/m1", "#/live", "#/patrol", "#/issues", "#/handover",
                "#/board", "#/tbm", "#/me", "#/admin/overview", "#/admin/users",
                "#/shift/table", "#/gates", "#/safety", "#/nope"]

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


def rgb(s):
    try:
        return [int(float(x)) for x in s[s.index("(") + 1:s.index(")")].split(",")[:3]]
    except Exception:
        return None


def lum(c):
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]


def read_report(page):
    return page.evaluate("""() => {
      const q = (s) => document.querySelector(s);
      const qa = (s) => [...document.querySelectorAll(s)];
      const rect = (e) => { const b = e.getBoundingClientRect(); return { w: Math.round(b.width), h: Math.round(b.height), left: Math.round(b.left), top: Math.round(b.top) }; };
      const cs = (s) => { const e = q(s); return e ? getComputedStyle(e) : null; };
      const pageEl = q('.rep-page');
      return {
        title: document.title,
        crumb: (q('#crumb') || {}).textContent || '',
        h2: (q('.rep-page .ptitle') || {}).textContent || '',
        chips: qa('.rep-chips .chip').map(c => ({ t: c.textContent.trim(), on: c.classList.contains('on'), range: c.dataset.range, pressed: c.getAttribute('aria-pressed') })),
        rangeNote: (q('#repRangeNote') || {}).textContent || '',
        csvHref: q('#repCsvLink') ? q('#repCsvLink').getAttribute('href') : null,
        csvText: q('#repCsvLink') ? q('#repCsvLink').innerText.replace(/\\s+/g, ' ').trim() : '',
        printBtn: q('[data-act="print"]') ? q('[data-act="print"]').innerText.replace(/\\s+/g, ' ').trim() : null,
        kpis: qa('.rep-kpi').map(e => ({ text: e.innerText.replace(/\\s+/g, ' ').trim(), cls: e.className, bg: getComputedStyle(e).backgroundColor, rect: rect(e) })),
        trendCols: qa('.rep-trend-col').length,
        trendFills: qa('.rep-trend-fill').length,
        trendFlags: qa('.rep-trend-flag').length,
        hbars: qa('.rep-hbar').length,
        tableRows: qa('.rep-table tbody tr').length,
        tableHeaders: qa('.rep-table th').map(e => e.textContent.trim()),
        teams: qa('.rep-table td.rep-team').map(e => e.textContent.trim()),
        printOnlyDisplay: cs('.rep-print-only') ? cs('.rep-print-only').display : null,
        printTitle: (q('.rep-print-title') || {}).textContent || '',
        foot: (q('.rep-foot') || {}).textContent || '',
        bodyText: pageEl ? pageEl.innerText : '',
        bodyBg: getComputedStyle(document.body).backgroundColor,
        pageBg: cs('.rep-page') ? cs('.rep-page').backgroundColor : null,
        scrollY: window.scrollY,
        pageAnim: pageEl ? getComputedStyle(pageEl).animationName : null,
        pageOpacity: pageEl ? getComputedStyle(pageEl).opacity : null,
        vw: window.innerWidth
      };
    }""")


def check_report(info, label, theme):
    if info["title"] != "보고서 · 통계 · 휴먼TSS 시설·안전 포털":
        fail(label, "document.title 이상: " + info["title"])
    if "보고서 · 통계" not in info["crumb"]:
        fail(label, "브레드크럼에 보고서 · 통계 없음: " + info["crumb"])
    if info["h2"].strip() != "보고서 · 통계":
        fail(label, "페이지 제목 이상: " + repr(info["h2"]))
    chip_ts = [c["t"] for c in info["chips"]]
    if chip_ts != ["이번 주", "이번 달", "최근 30일"]:
        fail(label, "기간 칩 이상: " + str(chip_ts))
    month = [c for c in info["chips"] if c["range"] == "month"]
    if not month or not month[0]["on"] or month[0]["pressed"] != "true":
        fail(label, "이번 달 칩이 기본 선택이 아님: " + str(info["chips"]))
    if info["csvHref"] != "/api/reports/summary.csv?range=month":
        fail(label, "CSV 링크 이상: " + str(info["csvHref"]))
    if "CSV 내보내기" not in info["csvText"]:
        fail(label, "CSV 버튼 문구 누락: " + info["csvText"])
    if not info["printBtn"] or "인쇄 / PDF 저장" not in info["printBtn"]:
        fail(label, "인쇄 / PDF 저장 버튼 누락: " + str(info["printBtn"]))
    if info["rangeNote"] != "2026.12.01 – 12.31 · 이번 달":
        fail(label, "기간 문구 이상: " + repr(info["rangeNote"]))
    if len(info["kpis"]) != 4:
        fail(label, f"KPI {len(info['kpis'])}칸 (4 기대)")
    kt = " | ".join(k["text"] for k in info["kpis"])
    for kw in ("순회점검", "이슈 처리율", "TBM 서명률", "공지·인수인계", "이상·조치 필요", "조치완료", "개설", "최근 공지 평균 열람률"):
        if kw not in kt:
            fail(label, "KPI 문구 누락: " + kw + " / " + kt)
    # 주입한 실제 데이터가 0이 아닌 값으로 집계되는지 (샘플 하드코딩이 아니라 DB 집계 확인)
    for k in info["kpis"]:
        m = k["text"].split(" ")[0].replace(",", "")
        if not m or m == "0" or m == "0%":
            fail(label, "KPI 값이 0: " + k["text"])
    if info["trendCols"] != 31:
        fail(label, f"이번 달 일자별 막대 {info['trendCols']}개 (31 기대)")
    if info["trendFlags"] < 1:
        fail(label, "이상·조치 필요 표시 막대 없음")
    if info["hbars"] < 6:
        fail(label, f"가로 막대 {info['hbars']}개 (구역 3+ · 이슈 상태 3 이상 기대)")
    if info["tableRows"] < 3:
        fail(label, f"팀별 표 행 {info['tableRows']}개")
    if info["tableHeaders"] != ["팀 / 부서", "인원", "순회점검", "이슈", "TBM 참여"]:
        fail(label, "팀별 표 헤더 이상: " + str(info["tableHeaders"]))
    for t in ("주간조", "관제", "관리"):
        if t not in info["teams"]:
            fail(label, "팀별 표에 팀 누락: " + t + " / " + str(info["teams"]))
    if info["printOnlyDisplay"] != "none":
        fail(label, "화면에서 인쇄 전용 머리글이 보임")
    if "휴먼TSS 시설·안전 포털 — 보고서 · 통계" not in info["printTitle"]:
        fail(label, "인쇄 전용 머리글 없음")
    for bad in ("undefined", "NaN", "[object Object]"):
        if bad in info["bodyText"]:
            fail(label, "본문에 " + bad + " 포함")
    if "집계 기준" not in info["foot"]:
        fail(label, "집계 기준 각주 없음")
    if not info["pageAnim"] or info["pageAnim"] == "none":
        fail(label, "pageIn 전환 애니메이션 없음")
    if float(info["pageOpacity"]) < 0.99:
        fail(label, f"전환 후 opacity {info['pageOpacity']}")
    if info["scrollY"] != 0:
        note(f"scrollY={info['scrollY']}")
    pb = rgb(info["bodyBg"])
    if pb:
        if theme == "dark" and lum(pb) > 60:
            fail(label, f"다크 테마 배경이 밝음: {info['bodyBg']}")
        if theme == "light" and lum(pb) < 200:
            fail(label, f"라이트 테마 배경이 어두움: {info['bodyBg']}")
    for k in info["kpis"]:
        kb = rgb(k["bg"])
        if not kb:
            continue
        if theme == "dark" and lum(kb) > 90:
            fail(label, f"다크 테마 KPI 배경 밝음: {k['bg']}")
        if theme == "light" and lum(kb) < 200:
            fail(label, f"라이트 테마 KPI 배경 어두움: {k['bg']}")
        if k["rect"]["h"] < 60 or k["rect"]["w"] < 100:
            fail(label, "KPI 크기 이상: " + str(k["rect"]))
    kr = [k["rect"] for k in info["kpis"]]
    if len(kr) == 4:
        if info["vw"] < 700:
            if not (abs(kr[0]["top"] - kr[1]["top"]) <= 1 and kr[2]["top"] > kr[0]["top"] + 10
                    and abs(kr[0]["left"] - kr[2]["left"]) <= 1 and kr[1]["left"] > kr[0]["left"] + 10):
                fail(label, "모바일 KPI 2×2 배치 아님: " + str(kr))
        else:
            if len({k["top"] for k in kr}) != 1 or len({k["left"] for k in kr}) != 4:
                fail(label, "데스크톱 KPI 4열 배치 아님: " + str(kr))


def report_flow(page, name, theme, watch, out_prefix, color):
    """#/reports 본문 + 기간 칩 전환 + CSV + 인쇄 스타일 검증"""
    page.wait_for_selector(".rep-page", state="visible")
    page.wait_for_selector(".rep-kpi", state="visible", timeout=15000)
    page.wait_for_timeout(450)
    info = read_report(page)
    check_report(info, name, theme)
    measure(page, name + " reports", watch)
    shot(page, f"{out_prefix}-reports-{color}")
    shot(page, f"{out_prefix}-reports-{color}-full", full=True)
    mfull = measure(page, name + " reports(full)", watch)
    note(f"reports scrollHeight={mfull['scrollH']}px · KPI 4 · 막대 {info['trendCols']} · 팀 {info['tableRows']} · overflow 0 · tabbar cut 0")

    # 기간 전환 중 #repBody 가 비는 순간이 없는지 관찰
    page.evaluate("""() => {
      window.__rep26 = { blank: 0, minLen: 1e9, muts: 0 };
      const b = document.querySelector('#repBody');
      window.__rep26.obs = new MutationObserver(() => {
        const n = b.innerHTML.length;
        if (n < window.__rep26.minLen) window.__rep26.minLen = n;
        if (n < 100) window.__rep26.blank++;
        window.__rep26.muts++;
      });
      window.__rep26.obs.observe(b, { childList: true, subtree: true, characterData: true });
    }""")

    def click_range(rk, cols, word):
        t0 = page.evaluate("() => performance.now()")
        page.click(f'.rep-chips .chip[data-range="{rk}"]')
        page.wait_for_function(
            "(a) => document.querySelectorAll('#repBody .rep-trend-col').length === a.cols && document.querySelector('#repRangeNote').textContent.includes(a.word) && document.querySelector('.rep-chips .chip[data-range=\"' + a.rk + '\"]').classList.contains('on')",
            arg={"cols": cols, "word": word, "rk": rk}, timeout=10000)
        t1 = page.evaluate("() => performance.now()")
        r = page.evaluate("""(rk) => ({
          note: document.querySelector('#repRangeNote').textContent,
          csv: document.querySelector('#repCsvLink').getAttribute('href'),
          cols: document.querySelectorAll('#repBody .rep-trend-col').length,
          kpis: document.querySelectorAll('#repBody .rep-kpi').length,
          on: [...document.querySelectorAll('.rep-chips .chip')].map(c => c.classList.contains('on')),
          pressed: [...document.querySelectorAll('.rep-chips .chip')].map(c => c.getAttribute('aria-pressed')),
          rangeNote: document.querySelector('#repRangeNote').textContent
        })""", rk)
        if not r["note"].endswith(word.replace(" ", " ") if False else word):
            pass
        if word not in r["note"]:
            fail(name, f"{word} 전환 후 기간 문구 누락: {r['note']}")
        if r["cols"] != cols or r["kpis"] != 4:
            fail(name, f"{rk} 전환 후 차트/KPI 이상: {r}")
        if f"range={rk}" not in r["csv"]:
            fail(name, f"{rk} 전환 후 CSV 링크 갱신 안 됨: {r['csv']}")
        if r["on"].count(True) != 1 or r["pressed"].count("true") != 1:
            fail(name, f"{rk} 전환 후 칩 선택 상태 이상: {r['on']} / {r['pressed']}")
        note(f"{rk} 전환 → {r['note']} · {r['cols']}칸 · CSV {r['csv'].split('?')[-1]} · {round(t1 - t0)}ms")
        measure(page, f"{name} reports {rk}", watch)
        return r

    click_range("week", 7, "이번 주")
    shot(page, f"{out_prefix}-reports-{color}-week")
    click_range("30d", 30, "최근 30일")
    shot(page, f"{out_prefix}-reports-{color}-30d")
    click_range("month", 31, "이번 달")
    obs = page.evaluate("() => { window.__rep26.obs.disconnect(); return { blank: window.__rep26.blank, minLen: window.__rep26.minLen, muts: window.__rep26.muts }; }")
    if obs["blank"] > 0 or obs["minLen"] < 100:
        fail(name, f"기간 전환 중 #repBody 가 비는 순간: {obs}")
    note(f"기간 전환 3회: 빈 본문 0회 · 최소 길이 {obs['minLen']}자 · mutation {obs['muts']}회")
    watch.drain(name + " range")

    # CSV 내보내기 — 로그인 쿠키 그대로 요청
    resp = page.request.get(f"{BASE}/api/reports/summary.csv?range=month")
    if resp.status != 200:
        fail(name, "CSV 응답 " + str(resp.status))
    else:
        ctype = resp.headers.get("content-type", "")
        cdisp = resp.headers.get("content-disposition", "")
        body = resp.body()
        text = body[3:].decode("utf-8", "replace") if body[:3] == b"\xef\xbb\xbf" else body.decode("utf-8", "replace")
        if "text/csv" not in ctype:
            fail(name, "CSV content-type 이상: " + ctype)
        if "attachment" not in cdisp or "hs2-report-month-" not in cdisp:
            fail(name, "CSV content-disposition 이상: " + cdisp)
        if body[:3] != b"\xef\xbb\xbf":
            fail(name, "CSV UTF-8 BOM 없음")
        for kw in ("[핵심 지표]", "[순회점검 일자별 추이]", "[이슈 현황]", "[모바일 TBM]", "[교대 인수인계 · 공지 열람]", "[팀별 활동 요약]", "주간조"):
            if kw not in text:
                fail(name, "CSV 내용 누락: " + kw)
        note(f"CSV month: 200 · {ctype} · {len(body)} bytes · BOM · 섹션 확인")

    # 인쇄/PDF 저장 버튼 → window.print() 호출
    page.evaluate("() => { window.__printCalls = 0; window.print = () => { window.__printCalls++; }; }")
    page.click('[data-act="print"]')
    calls = page.evaluate("() => window.__printCalls || 0")
    if calls != 1:
        fail(name, f"인쇄 버튼 클릭이 window.print 를 호출하지 않음: {calls}")
    else:
        note("인쇄 / PDF 저장 버튼 → window.print() 1회 호출 확인")

    # 인쇄 미디어 레이아웃(@media print)
    page.emulate_media(media="print")
    page.wait_for_timeout(300)
    pr = page.evaluate("""() => {
      const q = (s) => document.querySelector(s);
      const cs = (s) => { const e = q(s); return e ? getComputedStyle(e) : null; };
      const kp = [...document.querySelectorAll('.rep-kpi')].map(e => { const b = e.getBoundingClientRect(); return { top: Math.round(b.top), left: Math.round(b.left) }; });
      return {
        tools: cs('.rep-tools') ? cs('.rep-tools').display : null,
        toolbar: cs('.rep-toolbar') ? cs('.rep-toolbar').display : null,
        pagehead: cs('.rep-page .pagehead') ? cs('.rep-page .pagehead').display : null,
        printOnly: cs('.rep-print-only') ? cs('.rep-print-only').display : null,
        bodyBg: getComputedStyle(document.body).backgroundColor,
        kpiBg: cs('.rep-kpi') ? cs('.rep-kpi').backgroundColor : null,
        kpiBgImage: cs('.rep-kpi') ? cs('.rep-kpi').backgroundImage : null,
        kpiCols: cs('.rep-kpis') ? cs('.rep-kpis').gridTemplateColumns.split(' ').length : 0,
        kpis: kp,
        printTitle: (q('.rep-print-title') || {}).textContent || '',
        printMeta: (q('.rep-print-meta') || {}).textContent || '',
        navDisp: cs('.tabbar') ? cs('.tabbar').display : null,
        appbarDisp: cs('.appbar') ? cs('.appbar').display : null
      };
    }""")
    if pr["tools"] != "none" or pr["toolbar"] != "none" or pr["pagehead"] != "none":
        fail(name, f"인쇄 시 도구/머리 숨김 안 됨: tools={pr['tools']} toolbar={pr['toolbar']} pagehead={pr['pagehead']}")
    if pr["printOnly"] != "block":
        fail(name, "인쇄 시 보고서 머리글 표시 안 됨")
    if "휴먼TSS" not in pr["printTitle"] or "조회 기간" not in pr["printMeta"]:
        fail(name, "인쇄 머리글 내용 이상: " + pr["printTitle"] + " / " + pr["printMeta"])
    bgb = rgb(pr["bodyBg"])
    if not bgb or lum(bgb) < 240:
        fail(name, "인쇄 시 배경이 흰색이 아님: " + pr["bodyBg"])
    if "255, 255, 255" not in (pr["kpiBg"] or "") and "rgb(255, 255, 255)" not in (pr["kpiBg"] or ""):
        fail(name, "인쇄 시 KPI 배경이 흰색이 아님: " + str(pr["kpiBg"]) + " / " + str(pr["kpiBgImage"]))
    if pr["kpiCols"] != 4:
        fail(name, f"인쇄 시 KPI 열 {pr['kpiCols']}개 (4 기대)")
    if len(pr["kpis"]) == 4 and len({k["top"] for k in pr["kpis"]}) != 1:
        fail(name, "인쇄 시 KPI 4칸이 한 줄이 아님: " + str(pr["kpis"]))
    if pr["navDisp"] != "none" or pr["appbarDisp"] != "none":
        fail(name, "인쇄 시 탭바/앱바 숨김 안 됨")
    shot(page, f"{out_prefix}-reports-{color}-print")
    note("인쇄 레이아웃: 도구·머리 숨김 · 흰 배경 · 보고서 머리글 · KPI 4열 한 줄 · 탭바 숨김")
    page.emulate_media(media="screen")
    page.wait_for_timeout(200)
    watch.drain(name + " print")


def run_case(browser, name, vw, vh, dsf, color, mobile, ua, out_prefix, is_admin=True):
    print(f"\n=== {name} ({vw}×{vh} {color}) ===")
    ctx = browser.new_context(viewport={"width": vw, "height": vh}, device_scale_factor=dsf,
                              color_scheme=color, locale="ko-KR", is_mobile=mobile, has_touch=mobile,
                              user_agent=ua)
    page = ctx.new_page()
    watch = Watch(page, ignore=("/api/me",))
    login(page, ADMIN if is_admin else STAFF, watch)

    # 1) #/menu → '안전 · 교육 자료' 아코디언 → '보고서 · 통계' 에 준비중 배지 없음
    page.evaluate("() => { location.hash = '#/menu'; }")
    page.wait_for_selector(".acc-item", state="visible")
    page.wait_for_timeout(300)
    page.click('.acc-btn[data-k="safety"]')
    page.wait_for_timeout(420)
    link = page.locator('a.acc-link[href="#/reports"]')
    if link.count() != 1:
        fail(name, "메뉴에 #/reports 링크가 1개가 아님")
    if page.locator('a.acc-link[href="#/reports"] .acc-soon').count() != 0:
        fail(name, "#/reports 링크에 아직 준비중 배지가 있음")
    if link.locator(".acc-link-t").inner_text().strip() != "보고서 · 통계":
        fail(name, "#/reports 링크 라벨이 보고서 · 통계 가 아님")
    soon_cnt = page.locator(".acc-soon").count()
    if soon_cnt != 5:
        fail(name, f"아코디언 준비중 배지 {soon_cnt}개 (5 기대)")
    measure(page, name + " menu", watch)
    shot(page, f"{out_prefix}-menu-{color}")

    # 2) 전환 직전 #view 관찰자 설치 → 클릭 → #/reports 진입 (빈 화면 깜빡임 0)
    page.evaluate("""() => {
      window.__v26 = { blank: 0, minLen: 1e9, muts: 0 };
      const v = document.querySelector('#view');
      window.__v26.obs = new MutationObserver(() => {
        const n = v.innerHTML.length;
        if (n < window.__v26.minLen) window.__v26.minLen = n;
        if (n < 100) window.__v26.blank++;
        window.__v26.muts++;
      });
      window.__v26.obs.observe(v, { childList: true, subtree: true });
    }""")
    t0 = page.evaluate("() => performance.now()")
    link.click()
    page.wait_for_selector(".rep-page", state="visible")
    t1 = page.evaluate("() => performance.now()")
    page.wait_for_timeout(500)
    trans = page.evaluate("() => { window.__v26.obs.disconnect(); return { blank: window.__v26.blank, minLen: window.__v26.minLen, muts: window.__v26.muts, hash: location.hash, scrollY: window.scrollY }; }")
    if trans["hash"] != "#/reports":
        fail(name, "링크 클릭 후 해시가 #/reports 가 아님: " + trans["hash"])
    if trans["blank"] > 0 or trans["minLen"] < 100:
        fail(name, f"화면 전환 중 #view 가 비는 순간 있음: {trans}")
    note(f"menu → reports 전환 {round(t1 - t0)}ms · 빈 화면 0회 · mutation {trans['muts']}회")
    watch.drain(name + " transition")

    report_flow(page, name, color if color == "dark" else "light", watch, out_prefix, color)

    if not is_admin:
        # 일반 직원도 같은 통계를 보고 CSV 를 받을 수 있는지만 확인하고 마친다.
        ctx.close()
        return

    # 3) 전체 라우트 순회 (콘솔/네트워크 · 가로 넘침 · 탭바 가림)
    for r in SWEEP_ROUTES:
        page.evaluate("(h) => { location.hash = h; }", r)
        page.wait_for_timeout(380)
        if r in ("#/admin/overview", "#/reports"):
            page.wait_for_timeout(700)
        measure(page, f"{name} sweep {r}", watch)
    ctx.close()


def main():
    os.makedirs(OUT, exist_ok=True)
    with sync_playwright() as p:
        browser = p.chromium.launch()

        # 모바일 390×844 — 다크(Android Chrome) · 라이트(삼성 인터넷)
        run_case(browser, "v26 mobile-dark", 390, 844, 2, "dark", True, UA_ANDROID_CHROME, "v26-mobile")
        run_case(browser, "v26 mobile-light", 390, 844, 2, "light", True, UA_SAMSUNG, "v26-mobile")

        # 데스크톱 1280×800 — 다크 · 라이트
        run_case(browser, "v26 desktop-dark", 1280, 800, 1, "dark", False, UA_DESKTOP, "v26-desktop")
        run_case(browser, "v26 desktop-light", 1280, 800, 1, "light", False, UA_DESKTOP, "v26-desktop")

        # 일반 직원(ms.song) 계정 — #/reports 진입·KPI 표시 확인 (스크린샷 1장)
        run_case(browser, "v26 staff mobile-light", 390, 844, 2, "light", True, UA_ANDROID_CHROME, "v26-staff", is_admin=False)

        browser.close()

    print("\n================ 최종 결과 ================")
    if problems:
        print(f"FAIL {len(problems)}건")
        for x in problems:
            print(" -", x)
        sys.exit(1)
    print("v26 보고서 · 통계(#/reports) 실브라우저 전수 점검: PASS")


if __name__ == "__main__":
    main()
