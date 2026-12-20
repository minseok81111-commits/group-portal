#!/usr/bin/env python3
"""v28 안전자료실(#/safety) — KOSHA 공식 자료 3건(f18~f20) 추가 · 본문 URL 클릭 링크 실브라우저 전수 점검 + 스크린샷.

- 390×844 모바일 다크·라이트(Android Chrome·삼성 인터넷 UA) + 1280×800 데스크톱 다크·라이트
- #/menu 아코디언 '안전 · 교육 자료' → '안전자료실'에 '준비중' 배지 없음 → 클릭해 #/safety 진입
- 화면 전환: #view 가 비는 순간(깜빡임) 0 · 전환 후 스크롤 맨 위 · pageIn 애니메이션 정상 종료
- 내용: 제목 '안전자료실' · 분류 칩 5(전체/보안장비·검색/SOP·매뉴얼/비상·안전수칙/교육·체크리스트) ·
  실시간 검색창 · 관리자 전용 '+ 새 자료 등록' · 자료 카드(분류 배지·필독·요약·작성자·작성일·첨부 개수·조회) ·
  기본 시드 자료 20건(4분류 · v27 5건 + KOSHA 3건) 확인
- 분류 칩 클릭 필터(비상·안전수칙 5건 → 전체 20건)
- 실시간 키워드 검색(한랭질환 2건=f15·f19 → 검색어 지우기 → 전체 복귀 → 없는 말 → 빈 상태 안내)
- 상세 #/safety/p/f13: 본문 · 필독 · 첨부(체크리스트 CSV 실제 다운로드 200·BOM) · 목록으로 돌아가기
- KOSHA 상세 #/safety/p/f18~f20: 공식 출처 URL이 클릭 가능한 새 탭 링크(target=_blank rel=noopener noreferrer) · 실제 클릭 시 새 탭 열림
- 하위 경로 #/safety/list 도 같은 안전자료실 화면
- 전체 라우트 순회: 콘솔/네트워크 오류 0 · 가로 넘침 0 · 탭바 가림 0
- 일반 직원(ms.song): 새 자료 등록 버튼 없음 · 열람·다운로드 가능
- 스크린샷: v28-*.png

사용: python3 scripts/verify-safety-v28.py http://127.0.0.1:3413 /workspace/downloads/group-portal-overview
"""
import os
import re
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

SWEEP_ROUTES = ["#/", "#/menu", "#/safety", "#/safety/list", "#/safety/p/f13", "#/safety/p/f18", "#/safety/p/f19", "#/safety/p/f20", "#/safety/p/f01",
                "#/reports", "#/about", "#/about/org", "#/live", "#/patrol", "#/issues", "#/handover",
                "#/board", "#/tbm", "#/me", "#/admin/overview", "#/admin/users",
                "#/shift/table", "#/gates", "#/access", "#/nope"]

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


def rgb(s):
    try:
        return [int(float(x)) for x in s[s.index("(") + 1:s.index(")")].split(",")[:3]]
    except Exception:
        return None


def lum(c):
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]


def read_safety(page):
    return page.evaluate("""() => {
      const q = (s) => document.querySelector(s);
      const qa = (s) => [...document.querySelectorAll(s)];
      const rect = (e) => { const b = e.getBoundingClientRect(); return { w: Math.round(b.width), h: Math.round(b.height), left: Math.round(b.left), top: Math.round(b.top) }; };
      const cs = (s) => { const e = q(s); return e ? getComputedStyle(e) : null; };
      const pageEl = q('.sf-page');
      return {
        title: document.title,
        crumb: (q('#crumb') || {}).textContent || '',
        h2: (q('.sf-page .ptitle') || {}).textContent || '',
        desc: (q('.sf-page .desc') || {}).textContent || '',
        chips: qa('.sf-chips .chip').map(c => ({ t: c.textContent.replace(/\\s+/g, ' ').trim(), cat: c.dataset.cat || '', on: c.classList.contains('on'), pressed: c.getAttribute('aria-pressed'), rect: rect(c) })),
        count: (q('#safetyCount') || {}).textContent || '',
        qval: q('#safetyQ') ? q('#safetyQ').value : null,
        qplaceholder: q('#safetyQ') ? q('#safetyQ').getAttribute('placeholder') : null,
        qclearHidden: q('.sf-qclear') ? q('.sf-qclear').hidden : null,
        newBtn: q('#safetyNewBtn') ? { text: q('#safetyNewBtn').innerText.replace(/\\s+/g, ' ').trim(), href: q('#safetyNewBtn').getAttribute('href'), rect: rect(q('#safetyNewBtn')) } : null,
        newBtnCount: qa('#safetyNewBtn').length,
        cards: qa('#safetyList .sf-card').map(e => ({
          href: e.getAttribute('href'), cat: e.dataset.cat || '', pin: !!e.querySelector('.sf-pin'),
          catText: (e.querySelector('.sf-cat') || {}).textContent || '',
          catClass: (e.querySelector('.sf-cat') || {}).className || '',
          title: (e.querySelector('.sf-title') || {}).textContent || '',
          sum: (e.querySelector('.sf-sum') || {}).textContent || '',
          foot: (e.querySelector('.sf-foot') || {}).innerText.replace(/\\s+/g, ' ').trim() || '',
          rect: rect(e), bg: getComputedStyle(e).backgroundColor, bgImg: getComputedStyle(e).backgroundImage
        })),
        empty: qa('#safetyList .sf-empty').length,
        emptyText: (q('#safetyList .sf-empty') || {}).innerText || '',
        noteText: (q('.sf-note') || {}).innerText || '',
        navDisp: cs('.tabbar') ? cs('.tabbar').display : null,
        scrollY: window.scrollY,
        pageAnim: pageEl ? getComputedStyle(pageEl).animationName : null,
        pageOpacity: pageEl ? getComputedStyle(pageEl).opacity : null,
        bodyBg: getComputedStyle(document.body).backgroundColor,
        vw: window.innerWidth
      };
    }""")


def read_detail(page):
    return page.evaluate("""() => {
      const q = (s) => document.querySelector(s);
      const qa = (s) => [...document.querySelectorAll(s)];
      return {
        title: document.title,
        crumb: (q('#crumb') || {}).textContent || '',
        hash: location.hash,
        h1: (q('.article h1') || {}).textContent || '',
        prose: (q('.article .prose') || {}).innerText || '',
        cat: (q('.article .sf-cat') || {}).textContent || '',
        catClass: (q('.article .sf-cat') || {}).className || '',
        pin: (q('.article .sf-pin') || {}).textContent || '',
        files: qa('.article .files .file').map(b => ({ n: b.dataset.n || '', id: b.dataset.id || '', real: b.dataset.real || '', text: b.innerText.replace(/\\s+/g, ' ').trim() })),
        back: qa('.article a.btn').map(a => ({ t: a.innerText.replace(/\\s+/g, ' ').trim(), href: a.getAttribute('href') })),
        views: (q('#dtViews') || {}).textContent || '',
        viewsKv: (q('#dtViewsKv') || {}).textContent || '',
        editHref: qa('.article a.btn').filter(a => (a.getAttribute('href') || '').includes('#/write?edit=')).map(a => a.getAttribute('href')),
        delBtn: qa('.article [data-act="del"]').length,
        related: qa('.card .rel').map(a => a.innerText.replace(/\\s+/g, ' ').trim()),
        bodyBg: getComputedStyle(document.body).backgroundColor,
        scrollY: window.scrollY,
        pageOpacity: q('.page') ? getComputedStyle(q('.page')).opacity : null,
        over: Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) - window.innerWidth,
        vw: window.innerWidth
      };
    }""")


def check_shell(info, label, theme, is_admin=True):
    if info["title"] != "안전자료실 · 휴먼TSS 시설·안전 포털":
        fail(label, "document.title 이상: " + info["title"])
    if "안전자료실" not in info["crumb"]:
        fail(label, "브레드크럼에 안전자료실 없음: " + info["crumb"])
    if info["h2"].strip() != "안전자료실":
        fail(label, "페이지 제목 이상: " + repr(info["h2"]))
    if len(info["chips"]) != 5:
        fail(label, f"분류 칩 {len(info['chips'])}개 (5 기대)")
    chip_labels = [c["t"].split(" ")[0] for c in info["chips"]]
    if chip_labels != ["전체", "보안장비·검색", "SOP·매뉴얼", "비상·안전수칙", "교육·체크리스트"]:
        fail(label, "분류 칩 라벨 이상: " + str(chip_labels))
    all_chip = [c for c in info["chips"] if c["cat"] == ""]
    if not all_chip or not all_chip[0]["on"] or all_chip[0]["pressed"] != "true":
        fail(label, "전체 칩이 기본 선택이 아님: " + str(info["chips"]))
    for c in info["chips"]:
        if c["rect"]["h"] < 28 or c["rect"]["w"] < 40:
            fail(label, "칩 크기 이상: " + str(c))
    if not info["qplaceholder"] or "검색" not in info["qplaceholder"]:
        fail(label, "검색창 안내문 이상: " + str(info["qplaceholder"]))
    if is_admin:
        if not info["newBtn"]:
            fail(label, "관리자 '+ 새 자료 등록' 버튼 없음")
        elif "새 자료 등록" not in info["newBtn"]["text"] or info["newBtn"]["href"] != "#/write?kind=safety":
            fail(label, "새 자료 등록 버튼 속성 이상: " + str(info["newBtn"]))
    else:
        if info["newBtnCount"] != 0:
            fail(label, "일반 직원에게 새 자료 등록 버튼이 보임")
    if len(info["cards"]) != 20:
        fail(label, f"자료 카드 {len(info['cards'])}개 (기본 시드 20 기대)")
    cats = {}
    for c in info["cards"]:
        cats[c["cat"]] = cats.get(c["cat"], 0) + 1
        if not c["catText"] or not c["title"] or not c["sum"]:
            fail(label, "카드 필수 내용 누락: " + str(c))
        if "첨부" not in c["foot"] or "2026." not in c["foot"]:
            fail(label, "카드 메타(작성일·첨부 개수) 누락: " + c["foot"])
        if c["rect"]["w"] < 120 or c["rect"]["h"] < 70:
            fail(label, "카드 크기 이상: " + str(c["rect"]))
        cb = rgb(c["bg"])
        if cb and not (cb == [0, 0, 0] and "rgba(0, 0, 0, 0)" in c["bg"]):
            if theme == "dark" and lum(cb) > 90:
                fail(label, f"다크 테마 카드 배경 밝음: {c['bg']}")
            if theme == "light" and lum(cb) < 200:
                fail(label, f"라이트 테마 카드 배경 어두움: {c['bg']}")
        else:
            # 필독 카드는 brand-soft → surface 그라데이션(background-color 는 투명)
            cols = re.findall(r"rgba?\([^)]*\)", c.get("bgImg") or "")
            if not cols:
                fail(label, "카드 배경색·그라데이션 없음: " + str(c["bg"]))
            else:
                pick = cols[0] if theme == "light" else cols[-1]
                cc = rgb(pick)
                if theme == "dark" and cc and lum(cc) > 90:
                    fail(label, f"다크 테마 필독 카드 배경 밝음: {pick}")
                if theme == "light" and cc and lum(cc) < 200:
                    fail(label, f"라이트 테마 필독 카드 배경 어두움: {pick}")
    if sorted(cats.keys()) != sorted(["보안장비·검색", "SOP·매뉴얼", "비상·안전수칙", "교육·체크리스트"]):
        fail(label, "분류 4종이 카드에 모두 없음: " + str(cats))
    if not any(c["pin"] for c in info["cards"]):
        fail(label, "필독(핀) 카드 없음")
    if not info["cards"][0]["pin"] or "M/D · S/G · X-Ray 보안장비 기본 점검" not in info["cards"][0]["title"]:
        fail(label, "필독 카드가 맨 위가 아님: " + info["cards"][0]["title"])
    if "필독" not in " ".join(c["title"] for c in info["cards"]) and not info["cards"][0]["pin"]:
        fail(label, "필독 표시 없음")
    for bad in ("undefined", "NaN", "[object Object]"):
        if bad in info["desc"] + info["count"] + info["noteText"]:
            fail(label, "본문에 " + bad + " 포함")
    if "로그인한 전 직원" not in info["noteText"]:
        fail(label, "이용 안내 문구 누락: " + info["noteText"])
    if not info["pageAnim"] or info["pageAnim"] == "none":
        fail(label, "pageIn 전환 애니메이션 없음")
    if float(info["pageOpacity"]) < 0.99:
        fail(label, f"전환 후 opacity {info['pageOpacity']}")
    pb = rgb(info["bodyBg"])
    if pb:
        if theme == "dark" and lum(pb) > 60:
            fail(label, f"다크 테마 배경이 밝음: {info['bodyBg']}")
        if theme == "light" and lum(pb) < 200:
            fail(label, f"라이트 테마 배경이 어두움: {info['bodyBg']}")
    # 모바일 1열 · 데스크톱 2열 그리드
    if len(info["cards"]) >= 2:
        c0, c1 = info["cards"][0], info["cards"][1]
        if info["vw"] < 700:
            if abs(c0["rect"]["left"] - c1["rect"]["left"]) > 1 or c1["rect"]["top"] <= c0["rect"]["top"] + 10:
                fail(label, "모바일 카드 1열 배치 아님")
        else:
            if abs(c0["rect"]["top"] - c1["rect"]["top"]) > 1 or c1["rect"]["left"] <= c0["rect"]["left"] + 10:
                fail(label, "데스크톱 카드 2열 배치 아님")


def read_kosha_detail(page):
    return page.evaluate("""() => {
      const q = (s) => document.querySelector(s);
      const qa = (s) => [...document.querySelectorAll(s)];
      const links = qa('.article .prose a').map(a => {
        a.scrollIntoView({ block: 'center' });
        const r = a.getBoundingClientRect();
        const cs = getComputedStyle(a);
        const cx = r.left + Math.min(r.width / 2, 80);
        const cy = r.top + Math.min(r.height / 2, 16);
        const hit = document.elementFromPoint(cx, cy);
        return {
          text: (a.textContent || '').trim(), href: a.getAttribute('href') || '',
          target: a.getAttribute('target') || '', rel: a.getAttribute('rel') || '',
          rect: { w: Math.round(r.width), h: Math.round(r.height), left: Math.round(r.left), right: Math.round(r.right) },
          display: cs.display, pointerEvents: cs.pointerEvents, cursor: cs.cursor,
          color: cs.color, underline: cs.textDecorationLine,
          hit: hit === a || a.contains(hit)
        };
      });
      window.scrollTo(0, 0);
      return {
        hash: location.hash, title: document.title,
        h1: (q('.article h1') || {}).textContent || '',
        crumb: (q('#crumb') || {}).textContent || '',
        cat: (q('.article .sf-cat') || {}).textContent || '',
        author: (q('.article .a-meta .au') || {}).innerText || '',
        prose: (q('.article .prose') || {}).innerText || '',
        links,
        over: Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) - window.innerWidth,
        bodyBg: getComputedStyle(document.body).backgroundColor
      };
    }""")


def kosha_links_flow(page, name, theme, watch, out_prefix, color):
    """v28 — KOSHA 공식 자료 f18~f20 상세: 공식 출처 URL 클릭 가능 · 새 탭(target=_blank rel=noopener noreferrer) · 가로 넘침 0"""
    cases = [
        ("f18", 2, ["office_detail.jsp", "download.jsp"], "[KOSHA] 업무직 직종별 안전작업 절차", "https://www.kosha.or.kr/"),
        ("f19", 2, ["oshri.kosha.or.kr/kosha/intro/gwangjuHeadquarters_A.do", "oshri.kosha.or.kr/kosha/data/musculoskeletalPreventionData_A.do"], "[KOSHA] 겨울철 한파·한랭질환 예방 가이드", "https://oshri.kosha.or.kr/"),
        ("f20", 1, ["practice_detail.jsp"], "[KOSHA] 안전보건 실무길잡이", "https://www.kosha.or.kr/"),
    ]
    for pid, nlinks, needles, title_needle, host in cases:
        page.evaluate("(id) => { location.hash = '#/safety/p/' + id; }", pid)
        page.wait_for_selector(".article .prose a.prose-link", state="visible", timeout=8000)
        page.wait_for_timeout(420)
        d = read_kosha_detail(page)
        if d["hash"] != f"#/safety/p/{pid}":
            fail(name, f"{pid} 상세 해시 이상: {d['hash']}")
        if title_needle not in d["h1"] or title_needle not in d["title"] or "안전자료실" not in d["title"]:
            fail(name, f"{pid} 상세 제목 이상: {d['title']} / {d['h1']}")
        if "안전자료실" not in d["crumb"] or title_needle not in d["crumb"]:
            fail(name, f"{pid} 상세 브레드크럼 이상: {d['crumb']}")
        if "공식 출처" not in d["prose"]:
            fail(name, f"{pid} 본문에 공식 출처 항목 없음")
        if len(d["links"]) != nlinks:
            fail(name, f"{pid} 본문 링크 {len(d['links'])}개 ({nlinks} 기대): {[l['href'] for l in d['links']]}")
        for i, l in enumerate(d["links"]):
            if l["target"] != "_blank" or "noopener" not in l["rel"].split() or "noreferrer" not in l["rel"].split():
                fail(name, f"{pid} 링크[{i}] target/rel 이상: {l['target']} / {l['rel']}")
            if l["href"] != l["text"] or not l["href"].startswith("https://"):
                fail(name, f"{pid} 링크[{i}] href/텍스트 이상: {l['href']} / {l['text']}")
            if needles[i] not in l["href"]:
                fail(name, f"{pid} 링크[{i}] 주소 이상: {l['href']}")
            if l["pointerEvents"] != "auto" or not l["hit"] or l["rect"]["w"] < 30 or l["rect"]["h"] < 16:
                fail(name, f"{pid} 링크[{i}] 클릭 불가 상태: {l}")
            if l["rect"]["right"] > page.viewport_size["width"] + 1:
                fail(name, f"{pid} 링크[{i}] 가로 넘침: right={l['rect']['right']} vw={page.viewport_size['width']}")
            if "underline" not in l["underline"]:
                fail(name, f"{pid} 링크[{i}] 밑줄 표시 없음: {l['underline']}")
        if d["over"] > 1:
            fail(name, f"{pid} 상세 가로 넘침 +{d['over']}px")
        db = rgb(d["bodyBg"])
        if db and theme == "dark" and lum(db) > 60:
            fail(name, f"{pid} 다크 상세 배경 밝음: {d['bodyBg']}")
        if db and theme == "light" and lum(db) < 200:
            fail(name, f"{pid} 라이트 상세 배경 어두움: {d['bodyBg']}")
        watch.drain(f"{name} {pid}")
        shot(page, f"{out_prefix}-kosha-{pid}-{color}")
        if pid == "f18":
            shot(page, f"{out_prefix}-kosha-{pid}-{color}-full", full=True)
            measure(page, f"{name} {pid} full", watch)
            # 실제 클릭 → 새 탭(팝업)으로 열림 (외부 요청은 컨텍스트 라우트가 가로채 응답)
            page.locator(".article .prose a.prose-link").first.scroll_into_view_if_needed()
            with page.expect_popup(timeout=8000) as pop:
                page.locator(".article .prose a.prose-link").first.click()
            popup = pop.value
            popup.wait_for_load_state("domcontentloaded")
            url = popup.url
            if not url.startswith(host):
                fail(name, f"{pid} 새 탭 URL 이상: {url}")
            note(f"{pid} 공식 출처 링크 클릭 → 새 탭 열림: {url[:90]}…")
            popup.close()
            if page.evaluate("() => location.hash") != "#/safety/p/f18":
                fail(name, f"{pid} 링크 클릭 후 원래 탭 해시 변경됨")
        else:
            measure(page, f"{name} {pid}", watch)
    page.evaluate("() => { location.hash = '#/safety'; }")
    page.wait_for_selector("#safetyList .sf-card", state="visible", timeout=8000)
    page.wait_for_timeout(300)


def safety_flow(page, name, theme, watch, out_prefix, color, is_admin=True):
    """#/safety 본문 + 분류 필터 + 실시간 검색 + 상세 + 목록 복귀 검증"""
    page.wait_for_selector(".sf-page", state="visible")
    page.wait_for_timeout(480)
    info = read_safety(page)
    check_shell(info, name, theme, is_admin)
    measure(page, name + " safety", watch)
    shot(page, f"{out_prefix}-safety-{color}")
    shot(page, f"{out_prefix}-safety-{color}-full", full=True)
    mfull = measure(page, name + " safety(full)", watch)
    note(f"safety scrollHeight={mfull['scrollH']}px · 카드 {len(info['cards'])} · 칩 {len(info['chips'])} · '{info['count']}' · overflow 0 · tabbar cut 0")

    # 1) 분류 칩 필터: 비상·안전수칙 → 5건
    page.click('.sf-chips .chip[data-cat="비상·안전수칙"]')
    page.wait_for_function("() => document.querySelectorAll('#safetyList .sf-card').length === 5 && [...document.querySelectorAll('#safetyList .sf-card')].every(e => e.dataset.cat === '비상·안전수칙')", timeout=8000)
    page.wait_for_timeout(280)
    f1 = page.evaluate("""() => ({
      n: document.querySelectorAll('#safetyList .sf-card').length,
      cats: [...new Set([...document.querySelectorAll('#safetyList .sf-card')].map(e => e.dataset.cat))],
      count: document.querySelector('#safetyCount').textContent,
      on: [...document.querySelectorAll('.sf-chips .chip')].map(c => c.classList.contains('on')),
      pressed: [...document.querySelectorAll('.sf-chips .chip')].map(c => c.getAttribute('aria-pressed')),
      titles: [...document.querySelectorAll('#safetyList .sf-title')].map(e => e.textContent)
    })""")
    if f1["n"] != 5 or f1["cats"] != ["비상·안전수칙"]:
        fail(name, "분류 필터 결과 이상: " + str(f1))
    if "비상·안전수칙" not in f1["count"] or "총 5건" not in f1["count"]:
        fail(name, "분류 필터 건수 문구 이상: " + f1["count"])
    if f1["on"].count(True) != 1 or f1["pressed"].count("true") != 1:
        fail(name, "분류 칩 선택 상태 이상: " + str(f1["on"]))
    if not any("한랭질환" in t for t in f1["titles"]) or any("X-Ray 화상 판독" in t for t in f1["titles"]):
        fail(name, "분류 필터 목록 내용 이상: " + str(f1["titles"]))
    measure(page, name + " filter", watch)
    shot(page, f"{out_prefix}-safety-{color}-filter")

    # 2) 전체로 복귀 → 20건
    page.click('.sf-chips .chip[data-cat=""]')
    page.wait_for_function("() => document.querySelectorAll('#safetyList .sf-card').length === 20", timeout=8000)
    page.wait_for_timeout(220)

    # 3) 실시간 키워드 검색: 한랭질환 → 2건 (f15·f19)
    page.fill("#safetyQ", "한랭질환")
    page.wait_for_function("() => document.querySelectorAll('#safetyList .sf-card').length === 2 && [...document.querySelectorAll('#safetyList .sf-card .sf-title')].every(e => e.textContent.includes('한랭질환'))", timeout=8000)
    page.wait_for_timeout(260)
    s1 = page.evaluate("""() => ({
      n: document.querySelectorAll('#safetyList .sf-card').length,
      title: (document.querySelector('#safetyList .sf-title') || {}).textContent,
      titles: [...document.querySelectorAll('#safetyList .sf-title')].map(e => e.textContent),
      count: document.querySelector('#safetyCount').textContent,
      qval: document.querySelector('#safetyQ').value,
      clearHidden: document.querySelector('.sf-qclear') ? document.querySelector('.sf-qclear').hidden : null
    })""")
    if s1["n"] != 2 or not any("한랭질환" in t for t in s1["titles"]) or not any("[KOSHA]" in t for t in s1["titles"]):
        fail(name, "키워드 검색 결과 이상: " + str(s1))
    if "한랭질환" not in s1["count"] or "총 2건" not in s1["count"]:
        fail(name, "검색 건수 문구 이상: " + s1["count"])
    if s1["clearHidden"] is not False:
        fail(name, "검색어 지우기 버튼이 보이지 않음")
    measure(page, name + " search", watch)
    shot(page, f"{out_prefix}-safety-{color}-search")

    # 4) 검색어 지우기 → 전체 20건 복귀
    page.click(".sf-qclear")
    page.wait_for_function("() => document.querySelectorAll('#safetyList .sf-card').length === 20 && document.querySelector('#safetyQ').value === ''", timeout=8000)
    page.wait_for_timeout(220)
    if page.evaluate("() => document.querySelector('.sf-qclear').hidden") is not True:
        fail(name, "검색어 지운 뒤 지우기 버튼이 숨겨지지 않음")

    # 5) 없는 검색어 → 빈 상태 안내
    page.fill("#safetyQ", "없는검색어zzz")
    page.wait_for_function("() => document.querySelectorAll('#safetyList .sf-empty').length === 1", timeout=8000)
    page.wait_for_timeout(240)
    emp = page.evaluate("() => ({ n: document.querySelectorAll('#safetyList .sf-card').length, text: document.querySelector('#safetyList .sf-empty').innerText, count: document.querySelector('#safetyCount').textContent })")
    if emp["n"] != 0 or "조건에 맞는 안전자료가 없습니다" not in emp["text"] or "총 0건" not in emp["count"]:
        fail(name, "빈 검색 상태 이상: " + str(emp))
    measure(page, name + " empty", watch)
    page.click(".sf-qclear")
    page.wait_for_function("() => document.querySelectorAll('#safetyList .sf-card').length === 20", timeout=8000)
    page.wait_for_timeout(220)

    if not is_admin:
        # 일반 직원: 첫 카드 상세 열람 + 첨부 다운로드 가능 확인
        page.click('#safetyList .sf-card[href="#/safety/p/f13"]')
        page.wait_for_selector(".article .prose", state="visible", timeout=8000)
        page.wait_for_timeout(500)
        d = read_detail(page)
        if d["hash"] != "#/safety/p/f13" or "금속탐지기" not in d["prose"] or len(d["files"]) < 1:
            fail(name, "직원 상세 열람 이상: " + str(d))
        measure(page, name + " detail", watch)
        shot(page, f"{out_prefix}-safety-{color}-detail")
        page.evaluate("() => { location.hash = '#/safety/p/f18'; }")
        page.wait_for_selector(".article .prose a.prose-link", state="visible", timeout=8000)
        page.wait_for_timeout(420)
        sd = read_kosha_detail(page)
        if sd["hash"] != "#/safety/p/f18" or len(sd["links"]) != 2 or any(l["target"] != "_blank" or l["pointerEvents"] != "auto" or not l["hit"] for l in sd["links"]):
            fail(name, "직원 KOSHA 상세 링크 이상: " + str(sd["links"]))
        if sd["over"] > 1:
            fail(name, f"직원 KOSHA 상세 가로 넘침 +{sd['over']}px")
        measure(page, name + " kosha f18", watch)
        shot(page, f"{out_prefix}-kosha-f18-{color}")
        page.evaluate("() => { location.hash = '#/safety'; }")
        page.wait_for_selector("#safetyList .sf-card", state="visible", timeout=8000)
        return

    # 6) 카드 클릭 → 상세 #/safety/p/f13 (본문 · 필독 · 첨부 · 목록으로 돌아가기)
    page.evaluate("""() => {
      window.__v28 = { blank: 0, minLen: 1e9, muts: 0 };
      const v = document.querySelector('#view');
      window.__v28.obs = new MutationObserver(() => {
        const n = v.innerHTML.length;
        if (n < window.__v28.minLen) window.__v28.minLen = n;
        if (n < 100) window.__v28.blank++;
        window.__v28.muts++;
      });
      window.__v28.obs.observe(v, { childList: true, subtree: true });
    }""")
    t0 = page.evaluate("() => performance.now()")
    page.click('#safetyList .sf-card[href="#/safety/p/f13"]')
    page.wait_for_selector(".article .prose", state="visible", timeout=8000)
    page.wait_for_timeout(600)
    t1 = page.evaluate("() => performance.now()")
    tr = page.evaluate("() => { window.__v28.obs.disconnect(); return { blank: window.__v28.blank, minLen: window.__v28.minLen, muts: window.__v28.muts, scrollY: window.scrollY }; }")
    if tr["blank"] > 0 or tr["minLen"] < 100:
        fail(name, f"상세 전환 중 #view 가 비는 순간 있음: {tr}")
    note(f"카드 → 상세 전환 {round(t1 - t0)}ms · 빈 화면 0회 · mutation {tr['muts']}회 · scrollY {tr['scrollY']}")
    d = read_detail(page)
    if d["hash"] != "#/safety/p/f13":
        fail(name, "상세 해시 이상: " + d["hash"])
    if "M/D · S/G · X-Ray 보안장비 기본 점검" not in d["title"] or "안전자료실" not in d["title"]:
        fail(name, "상세 document.title 이상: " + d["title"])
    if "안전자료실" not in d["crumb"] or "M/D · S/G · X-Ray 보안장비 기본 점검" not in d["crumb"]:
        fail(name, "상세 브레드크럼 이상: " + d["crumb"])
    if d["h1"].strip() != "M/D · S/G · X-Ray 보안장비 기본 점검":
        fail(name, "상세 제목 이상: " + repr(d["h1"]))
    if "M/D (금속탐지기 · 핸드헬드)" not in d["prose"] or "X-Ray" not in d["prose"] or "관제실(내선 7110)" not in d["prose"]:
        fail(name, "상세 본문 누락")
    if d["pin"].strip() != "필독" or "t-brand" not in d["catClass"] or "보안장비·검색" not in d["cat"]:
        fail(name, "상세 필독/분류 배지 이상: " + str((d["pin"], d["cat"], d["catClass"])))
    if len(d["files"]) != 1 or "MDSG_XRay_일일점검표.csv" not in d["files"][0]["n"] or d["files"][0]["real"] != "1":
        fail(name, "상세 첨부 파일 정보 이상: " + str(d["files"]))
    if not any(b["t"] == "목록으로 돌아가기" and b["href"] == "#/safety" for b in d["back"]):
        fail(name, "목록으로 돌아가기 버튼 없음: " + str(d["back"]))
    if not any(h == "#/write?edit=f13" for h in d["editHref"]) or d["delBtn"] < 1:
        fail(name, "관리자 수정·삭제 버튼 없음")
    if not d["views"].startswith("조회 ") or not d["viewsKv"].isdigit():
        fail(name, "조회수 표시 이상: " + str((d["views"], d["viewsKv"])))
    if d["scrollY"] != 0:
        fail(name, f"상세 전환 후 scrollY={d['scrollY']}")
    if d["over"] > 1:
        fail(name, f"상세 가로 넘침 +{d['over']}px")
    db = rgb(d["bodyBg"])
    if db and theme == "dark" and lum(db) > 60:
        fail(name, "다크 상세 배경이 밝음: " + d["bodyBg"])
    if db and theme == "light" and lum(db) < 200:
        fail(name, "라이트 상세 배경이 어두움: " + d["bodyBg"])
    watch.drain(name + " detail")
    shot(page, f"{out_prefix}-safety-{color}-detail")
    shot(page, f"{out_prefix}-safety-{color}-detail-full", full=True)
    measure(page, name + " detail(full)", watch)

    # 7) 첨부 체크리스트 실제 다운로드 (로그인 쿠키 그대로) — 200 · UTF-8 BOM · 내용
    aid = d["files"][0]["id"]
    resp = page.request.get(f"{BASE}/api/attachments/{aid}/download")
    if resp.status != 200:
        fail(name, f"첨부 다운로드 응답 {resp.status}")
    else:
        body = resp.body()
        cdisp = resp.headers.get("content-disposition", "")
        text = body[3:].decode("utf-8", "replace") if body[:3] == b"\xef\xbb\xbf" else body.decode("utf-8", "replace")
        if body[:3] != b"\xef\xbb\xbf":
            fail(name, "첨부 CSV UTF-8 BOM 없음")
        if "attachment" not in cdisp:
            fail(name, "첨부 Content-Disposition 이상: " + cdisp)
        if "M/D,전원·배터리 잔량 확인" not in text or "X-Ray,검사대·차폐 커튼 파손 여부" not in text:
            fail(name, "첨부 CSV 내용 이상")
        note(f"첨부 다운로드: 200 · {len(body)} bytes · BOM · MDSG_XRay_일일점검표.csv")

    # 8) 목록으로 돌아가기 → #/safety · 20건 · 스크롤 맨 위
    page.click('.article a.btn[href="#/safety"]')
    page.wait_for_selector("#safetyList .sf-card", state="visible", timeout=8000)
    page.wait_for_timeout(480)
    back = page.evaluate("() => ({ hash: location.hash, n: document.querySelectorAll('#safetyList .sf-card').length, scrollY: window.scrollY, anim: getComputedStyle(document.querySelector('.sf-page')).animationName })")
    if back["hash"] != "#/safety" or back["n"] != 20:
        fail(name, "목록 복귀 결과 이상: " + str(back))
    if back["scrollY"] != 0:
        fail(name, f"목록 복귀 후 scrollY={back['scrollY']}")
    if not back["anim"] or back["anim"] == "none":
        fail(name, "목록 복귀 시 pageIn 애니메이션 없음")
    note(f"목록으로 돌아가기 → {back['hash']} · 카드 {back['n']} · scrollY {back['scrollY']} · anim {back['anim']}")
    watch.drain(name + " back")

    # 8b) v28 KOSHA 공식 자료 3건 상세 — 공식 출처 링크 클릭 가능 · 새 탭 · 가로 넘침 0
    kosha_links_flow(page, name, theme, watch, out_prefix, color)

    # 9) 하위 경로 #/safety/list 도 같은 안전자료실 화면
    page.evaluate("() => { location.hash = '#/safety/list'; }")
    page.wait_for_selector("#safetyList .sf-card", state="visible", timeout=8000)
    page.wait_for_timeout(360)
    lst = page.evaluate("() => ({ hash: location.hash, page: document.querySelectorAll('.sf-page').length, n: document.querySelectorAll('#safetyList .sf-card').length, crumb: document.querySelector('#crumb').textContent })")
    if lst["hash"] != "#/safety/list" or lst["page"] != 1 or lst["n"] != 20:
        fail(name, "#/safety/list 화면 이상: " + str(lst))
    if "안전자료실" not in lst["crumb"]:
        fail(name, "#/safety/list 브레드크럼 이상: " + lst["crumb"])
    measure(page, name + " list subroute", watch)
    page.evaluate("() => { location.hash = '#/safety'; }")
    page.wait_for_selector("#safetyList .sf-card", state="visible", timeout=8000)
    page.wait_for_timeout(300)

    # 10) 전체 라우트 순회 (콘솔/네트워크 · 가로 넘침 · 탭바 가림)
    for r in SWEEP_ROUTES:
        page.evaluate("(h) => { location.hash = h; }", r)
        page.wait_for_timeout(360)
        if r in ("#/admin/overview", "#/reports"):
            page.wait_for_timeout(700)
        measure(page, f"{name} sweep {r}", watch)


def run_case(browser, name, vw, vh, dsf, color, mobile, ua, out_prefix, is_admin=True):
    print(f"\n=== {name} ({vw}×{vh} {color}) ===")
    ctx = browser.new_context(viewport={"width": vw, "height": vh}, device_scale_factor=dsf,
                              color_scheme=color, locale="ko-KR", is_mobile=mobile, has_touch=mobile,
                              user_agent=ua)
    for host in ("https://www.kosha.or.kr/**", "https://oshri.kosha.or.kr/**"):
        ctx.route(host, lambda route: route.fulfill(status=200, content_type="text/html; charset=utf-8",
                                                     body="<!doctype html><html><body>KOSHA stub</body></html>"))
    page = ctx.new_page()
    watch = Watch(page, ignore=("/api/me",))
    login(page, ADMIN if is_admin else STAFF, watch)

    # 1) #/menu → '안전 · 교육 자료' 아코디언 → '안전자료실' 에 준비중 배지 없음
    page.evaluate("() => { location.hash = '#/menu'; }")
    page.wait_for_selector(".acc-item", state="visible")
    page.wait_for_timeout(300)
    page.click('.acc-btn[data-k="safety"]')
    page.wait_for_timeout(420)
    link = page.locator('a.acc-link[href="#/safety"]')
    if link.count() != 1:
        fail(name, "메뉴에 #/safety 링크가 1개가 아님")
    if page.locator('a.acc-link[href="#/safety"] .acc-soon').count() != 0:
        fail(name, "#/safety 링크에 아직 준비중 배지가 있음")
    if link.locator(".acc-link-t").inner_text().strip() != "안전자료실":
        fail(name, "#/safety 링크 라벨이 안전자료실이 아님")
    soon_cnt = page.locator(".acc-soon").count()
    if soon_cnt != 4:
        fail(name, f"아코디언 준비중 배지 {soon_cnt}개 (4 기대)")
    measure(page, name + " menu", watch)
    shot(page, f"{out_prefix}-menu-{color}")

    # 2) 전환 직전 #view 관찰자 설치 → 클릭 → #/safety 진입 (빈 화면 깜빡임 0)
    page.evaluate("""() => {
      window.__v28t = { blank: 0, minLen: 1e9, muts: 0 };
      const v = document.querySelector('#view');
      window.__v28t.obs = new MutationObserver(() => {
        const n = v.innerHTML.length;
        if (n < window.__v28t.minLen) window.__v28t.minLen = n;
        if (n < 100) window.__v28t.blank++;
        window.__v28t.muts++;
      });
      window.__v28t.obs.observe(v, { childList: true, subtree: true });
    }""")
    t0 = page.evaluate("() => performance.now()")
    link.click()
    page.wait_for_selector(".sf-page", state="visible")
    t1 = page.evaluate("() => performance.now()")
    page.wait_for_timeout(480)
    trans = page.evaluate("() => { window.__v28t.obs.disconnect(); return { blank: window.__v28t.blank, minLen: window.__v28t.minLen, muts: window.__v28t.muts, hash: location.hash, scrollY: window.scrollY }; }")
    if trans["hash"] != "#/safety":
        fail(name, "링크 클릭 후 해시가 #/safety 가 아님: " + trans["hash"])
    if trans["blank"] > 0 or trans["minLen"] < 100:
        fail(name, f"화면 전환 중 #view 가 비는 순간 있음: {trans}")
    if trans["scrollY"] != 0:
        fail(name, f"전환 후 scrollY={trans['scrollY']}")
    note(f"menu → safety 전환 {round(t1 - t0)}ms · 빈 화면 0회 · mutation {trans['muts']}회")
    watch.drain(name + " transition")

    safety_flow(page, name, color, watch, out_prefix, color, is_admin)
    ctx.close()


def main():
    os.makedirs(OUT, exist_ok=True)
    with sync_playwright() as p:
        browser = p.chromium.launch()

        # 모바일 390×844 — 다크(Android Chrome) · 라이트(삼성 인터넷)
        run_case(browser, "v28 mobile-dark", 390, 844, 2, "dark", True, UA_ANDROID_CHROME, "v28-mobile")
        run_case(browser, "v28 mobile-light", 390, 844, 2, "light", True, UA_SAMSUNG, "v28-mobile")

        # 데스크톱 1280×800 — 다크 · 라이트
        run_case(browser, "v28 desktop-dark", 1280, 800, 1, "dark", False, UA_DESKTOP, "v28-desktop")
        run_case(browser, "v28 desktop-light", 1280, 800, 1, "light", False, UA_DESKTOP, "v28-desktop")

        # 일반 직원(ms.song) 계정 — 등록 버튼 없음 · 열람·첨부 다운로드 가능
        run_case(browser, "v28 staff mobile-light", 390, 844, 2, "light", True, UA_ANDROID_CHROME, "v28-staff", is_admin=False)

        browser.close()

    print("\n================ 최종 결과 ================")
    if problems:
        print(f"FAIL {len(problems)}건")
        for x in problems:
            print(" -", x)
        sys.exit(1)
    print("v28 안전자료실(#/safety) 실브라우저 전수 점검: PASS")


if __name__ == "__main__":
    main()
