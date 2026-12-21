#!/usr/bin/env python3
"""v32 — 홈 히어로 사진 그림자·비녜트 제거(밝고 깨끗한 사진 + 하단 문구 가독성) 검수 + v31 회귀
실브라우저(Playwright) 검수 + 스크린샷.

- 390×844 모바일 다크(관리자 kim.dh) · 390×844 모바일 라이트(일반 ms.song)
  + 1280×800 데스크톱(관리자)
- (v32) 사진 위 어두운 그림자/비녜트/어두운 막 제거:
      · 히어로·전면 사진·배경 레이어 box-shadow 없음 · 전면 사진 필터 없음
      · 배경 블러 레이어는 원래 밝기에 가까운 brightness(>=0.9) + blur(어둡게 누르지 않음)
      · 스크림은 하단 얇은 페이드 하나만(좌우 비녜트 90deg 없음 · 70% 미만 구간 완전 투명 · 최대 알파 <=0.75)
      · text-shadow 최소(blur <= 4px) · 7장 모두 문구(kicker·인사) 뒤 실제 배경 픽셀 밝기로 WCAG AA 대비 실측
- (v31 유지) 히어로 잘림 0(contain) · 표시 영역 = 원본 비율 · 높이 자동 계산 · 배경 같은 사진 cover+blur
      · 비율 자동 맞춤(9:16·3:4·1:1·4:3·16:9·21:9) · 7종 크로스페이드 높이/카드 튐 0 · 문구 왼쪽 여백/잘림 0
- (c) 첫 화면(390×844)에 4대 실무 카드 4장 모두 + 실시간 톡 헤더 보임 · 데스크톱 4열 유지
- (d) v30/v31 회귀: 사이드바 0 · 탭바 3개 · 전체메뉴 4그룹 14/12링크(준비중 0) · #/patrol·#/issues 직접 접근
      · 라우트 순회 콘솔/네트워크 오류 0 · 가로 넘침 0 · 탭바 가림 0 · WCAG AA 대비
- /sw.js 캐시 이름 htss-portal-v32 확인

사용: python3 scripts/verify-v32.py http://127.0.0.1:3413 /workspace/downloads/group-portal-overview
"""
import io
import os
import re
import sys
import urllib.request
os.environ.setdefault("LD_LIBRARY_PATH", "/workspace/.tooling/sysroot/usr/lib/x86_64-linux-gnu:/workspace/.tooling/sysroot/lib/x86_64-linux-gnu")
from PIL import Image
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


def shot(page, name):
    try:
        page.evaluate("() => { const t = document.querySelector('#toast'); if (t) t.classList.remove('on'); }")
    except Exception:
        pass
    page.wait_for_timeout(150)
    path = f"{OUT}/{name}.png"
    page.screenshot(path=path)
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


def layout_facts(page):
    return page.evaluate("""() => {
      const q = s => document.querySelector(s);
      const qa = s => [...document.querySelectorAll(s)];
      const appbar = q('#appbar');
      const left = q('.ab-left');
      const av = q('.ab-left .ab-av');
      const title = q('.ab-left .ab-title');
      const view = q('#view');
      const nav = q('#nav');
      const tabs = qa('#nav .tab-item');
      const app = q('#app');
      const cs = appbar ? getComputedStyle(appbar) : null;
      const acs = app ? getComputedStyle(app) : null;
      const ab = appbar ? appbar.getBoundingClientRect() : null;
      const avb = av ? av.getBoundingClientRect() : null;
      const tb = title ? title.getBoundingClientRect() : null;
      const vb = view ? view.getBoundingClientRect() : null;
      const nvb = nav ? nav.getBoundingClientRect() : null;
      const first = left ? left.firstElementChild : null;
      return {
        sidebar: !!(q('#sidebar') || q('.sidebar') || q('.drawer') || q('.side-drawer') || q('.side-scroll')),
        menuBtn: !!(q('#menuBtn') || q('.ab-menu')),
        navToggle: !!q('#navToggle'),
        scrim: !!q('.scrim'),
        hiddenSideAttrs: qa('[data-act="openNav"],[data-act="closeNav"],[data-act="menuToggle"]').length,
        abLeftChildren: left ? [...left.children].map(c => c.tagName + '.' + (c.className || '')) : [],
        firstChild: first ? first.tagName + '.' + (first.className || '') : null,
        abPadL: cs ? Math.round(parseFloat(cs.paddingLeft)) : null,
        avLeft: avb ? Math.round(avb.left) : null,
        avW: avb ? Math.round(avb.width) : null,
        gapAvTitle: (avb && tb) ? Math.round(tb.left - avb.right) : null,
        titleText: q('.ab-title b') ? q('.ab-title b').textContent.trim() : null,
        titleRight: tb ? Math.round(tb.right) : null,
        dateText: q('#abDate') ? q('#abDate').textContent.trim() : null,
        appDisplay: acs ? acs.display : null,
        appCols: acs ? acs.gridTemplateColumns : null,
        viewLeft: vb ? Math.round(vb.left) : null,
        viewRight: vb ? Math.round(vb.right) : null,
        viewW: vb ? Math.round(vb.width) : null,
        vw: window.innerWidth,
        vh: window.innerHeight,
        tabs: tabs.length,
        tabLabels: tabs.map(t => (t.querySelector('.tab-lb') || t).textContent.trim()),
        tabHrefs: tabs.map(t => t.getAttribute('href')),
        tabBarTop: nvb ? Math.round(nvb.top) : null,
        tabBarW: nvb ? Math.round(nvb.width) : null,
        tabBarLeft: nvb ? Math.round(nvb.left) : null,
        tabItemH: tabs.length ? Math.round(tabs[0].getBoundingClientRect().height) : 0,
        tabCols: getComputedStyle(nav).gridTemplateColumns,
        bodyScrollH: document.documentElement.scrollHeight,
        // 내비/홈에 숨긴 링크가 남아 있는지
        patrolLinks: qa('a[href="#/patrol"], a[href="#/issues"]').length,
        linkNavCount: qa('a[href="#/live"], a[href="#/menu"], a[href="#/"]').length,
      };
    }""")


def check_chrome(page, where, watch, kind, expect_tabs=3):
    f = layout_facts(page)
    if f["sidebar"]:
        fail(where, "사이드바/드로어 요소가 DOM에 남아 있음")
    if f["menuBtn"]:
        fail(where, "상단 ≡/✕ 버튼(#menuBtn/.ab-menu)이 남아 있음")
    if f["navToggle"]:
        fail(where, "#navToggle 이 남아 있음")
    if f["scrim"]:
        fail(where, "드로어 스크림(.scrim)이 남아 있음")
    if f["hiddenSideAttrs"]:
        fail(where, f"사이드 메뉴 동작 버튼 {f['hiddenSideAttrs']}개가 남아 있음")
    if f["abLeftChildren"] != ["SPAN.ab-av", "DIV.ab-title"]:
        fail(where, f"상단바 왼쪽 구성 이상: {f['abLeftChildren']}")
    if f["firstChild"] != "SPAN.ab-av":
        fail(where, f"상단바 왼쪽 첫 요소가 아바타가 아님: {f['firstChild']}")
    if f["avLeft"] is None or f["abPadL"] is None or abs(f["avLeft"] - f["abPadL"]) > 1:
        fail(where, f"아바타가 상단바 왼쪽 여백에 정렬되지 않음: avLeft={f['avLeft']} pad={f['abPadL']}")
    if f["gapAvTitle"] is None or not (6 <= f["gapAvTitle"] <= 14):
        fail(where, f"아바타·제목 간격 이상: {f['gapAvTitle']}px")
    if not f["titleText"] or "휴먼TSS" not in f["titleText"]:
        fail(where, f"포털 제목 이상: {f['titleText']}")
    if not f["dateText"] or f["dateText"] == "-":
        fail(where, f"날짜 줄 이상: {f['dateText']}")
    if f["appDisplay"] == "grid" or (f["appCols"] and f["appCols"] not in ("none", "")):
        fail(where, f"앱 껍데기가 아직 사이드바 그리드임: display={f['appDisplay']} cols={f['appCols']}")
    if f["tabs"] != expect_tabs:
        fail(where, f"하단 탭 개수 이상: {f['tabs']}")
    if f["tabLabels"] != ["홈", "실시간톡", "전체메뉴"]:
        fail(where, f"하단 탭 라벨 이상: {f['tabLabels']}")
    if f["tabHrefs"] != ["#/", "#/live", "#/menu"]:
        fail(where, f"하단 탭 경로 이상: {f['tabHrefs']}")
    if f["tabItemH"] < 44:
        fail(where, f"탭 터치 높이 44px 미만: {f['tabItemH']}")
    # 3개 항목 균등 배분 (서브픽셀 반올림 허용)
    cols = [float(c.replace("px", "")) for c in f["tabCols"].split(" ") if c]
    if len(cols) != expect_tabs or (max(cols) - min(cols)) > 1.0:
        fail(where, f"탭 열이 균등 배분이 아님: {f['tabCols']}")
    if f["patrolLinks"]:
        fail(where, f"숨긴 내비로 가는 링크(a[href=#/patrol|#/issues]) {f['patrolLinks']}개가 화면에 남음")
    if kind == "desktop":
        left_gap = f["viewLeft"]
        right_gap = f["vw"] - f["viewRight"]
        if abs(left_gap - right_gap) > 2:
            fail(where, f"데스크톱 본문이 가운데 정렬이 아님: left={left_gap} right={right_gap}")
        if f["viewW"] > 920:
            fail(where, f"데스크톱 본문 폭이 920px 초과: {f['viewW']}")
        if f["titleRight"] is None or f["titleRight"] > f["vw"] * 0.5:
            fail(where, f"데스크톱 상단바 제목 위치 이상: right={f['titleRight']}")
    if kind == "mobile" and f["avW"] < 30:
        fail(where, f"모바일 아바타 크기 이상: {f['avW']}")
    note(f"{where}: 아바타 x={f['avLeft']} (앱바 여백 {f['abPadL']}) · 간격 {f['gapAvTitle']}px · "
         f"본문 {f['viewW']}px · 탭 {f['tabs']}개 {f['tabLabels']} · 높이 {f['tabItemH']}px · 열 {f['tabCols']}")
    watch.drain(where)
    return f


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


def home_facts(page):
    return page.evaluate("""() => {
      const q = s => document.querySelector(s);
      const qa = s => [...document.querySelectorAll(s)];
      const hero = q('.home-hero.bleed');
      const hr = hero ? hero.getBoundingClientRect() : null;
      const cards = qa('#homeShortcuts .hsc-card').map(a => {
        const r = a.getBoundingClientRect();
        const t = a.querySelector('.hsc-t'), n = a.querySelector('.hsc-n b'), b = a.querySelector('.hsc-badge');
        return {
          href: a.getAttribute('href'), t: t ? t.textContent : '', n: n ? n.textContent : '',
          left: Math.round(r.left), top: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height), bottom: Math.round(r.bottom),
          tCut: t ? (t.scrollWidth > t.clientWidth + 1 || t.scrollHeight > t.clientHeight + 1) : false,
          badgeCut: b ? (b.scrollWidth > b.clientWidth + 1) : false,
          tFs: t ? parseFloat(getComputedStyle(t).fontSize) : 0,
          nFs: n ? parseFloat(getComputedStyle(n).fontSize) : 0,
          bFs: b ? parseFloat(getComputedStyle(b).fontSize) : 0,
        };
      });
      const live = q('#homeLive .livechat');
      const lr = live ? live.getBoundingClientRect() : null;
      const lh = q('#homeLive .card-h');
      const lhr = lh ? lh.getBoundingClientRect() : null;
      const nav = q('#nav');
      const nr = nav ? nav.getBoundingClientRect() : null;
      const order = [];
      for (const el of (q('.page.home') ? q('.page.home').children : [])) order.push(el.className);
      return {
        heroH: hr ? Math.round(hr.height) : 0, heroTop: hr ? Math.round(hr.top) : 0, heroBottom: hr ? Math.round(hr.bottom) : 0,
        heroW: hr ? Math.round(hr.width) : 0, heroW2: hr ? Math.round(hr.width) : 0,
        cards, liveTop: lr ? Math.round(lr.top) : 0, liveHeaderBottom: lhr ? Math.round(lhr.bottom) : 0,
        navTop: nr ? Math.round(nr.top) : 0, vh: window.innerHeight, vw: window.innerWidth,
        order, scrollY: window.scrollY,
        liveCard: !!live, liveList: !!q('#homeLive #liveList'), liveForm: !!q('#homeLive #liveForm'),
        liveCount: q('#homeLive #liveCount') ? q('#homeLive #liveCount').textContent : '',
        homeLiveHref: q('#homeLive') ? q('#homeLive').innerHTML.includes('href="#/live"') : false,
        strayBlocks: qa('.home-body, .home-menu, .wx-card, .install-cta, .home-sec').length,
        homePatrolLinks: qa('#view a[href="#/patrol"], #view a[href="#/issues"]').length,
      };
    }""")


def hero_fit_facts(page):
    return page.evaluate("""() => {
      const q = s => document.querySelector(s);
      const hero = q('.home-hero.bleed');
      if (!hero) return null;
      const hr = hero.getBoundingClientRect();
      const slides = [...hero.querySelectorAll('.hero-slide')];
      const active = hero.querySelector('.hero-slide.is-active');
      const prev = hero.querySelector('.hero-slide.is-prev');
      const bg = hero.querySelector('.home-hero-bg.is-active');
      const scrim = hero.querySelector('.home-hero-scrim');
      const txt = hero.querySelector('.home-hero-txt');
      const kicker = hero.querySelector('.hh-kicker');
      const h2 = hero.querySelector('.home-hero-txt h2');
      const cs = active ? getComputedStyle(active) : null;
      const bcs = bg ? getComputedStyle(bg) : null;
      const scs = scrim ? getComputedStyle(scrim) : null;
      const tcs = txt ? getComputedStyle(txt) : null;
      const ar = active && active.naturalHeight ? active.naturalWidth / active.naturalHeight : 0;
      const W = hr.width, H = hr.height;
      // object-fit: contain 으로 실제 그려지는 사진 영역(요소 박스 안 가운데 정렬)
      const cw = ar ? Math.min(W, H * ar) : 0;
      const ch = ar ? Math.min(H, W / ar) : 0;
      const cl = hr.left + (W - cw) / 2, ct = hr.top + (H - ch) / 2;
      const kr = kicker ? kicker.getBoundingClientRect() : null;
      const h2r = h2 ? h2.getBoundingClientRect() : null;
      const tr = txt ? txt.getBoundingClientRect() : null;
      const r = active ? active.getBoundingClientRect() : null;
      return {
        hero: { left: hr.left, top: hr.top, right: hr.right, bottom: hr.bottom, w: W, h: H },
        heroH: H, vw: window.innerWidth, vh: window.innerHeight,
        active: active ? { src: active.currentSrc || active.src, nw: active.naturalWidth, nh: active.naturalHeight, ar,
          objectFit: cs.objectFit, objectPosition: cs.objectPosition, opacity: cs.opacity, z: cs.zIndex,
          complete: active.complete, rect: { l: r.left, t: r.top, r: r.right, b: r.bottom, w: r.width, h: r.height },
          mask: cs.webkitMaskImage || cs.maskImage || '' } : null,
        contained: { l: cl, t: ct, r: cl + cw, b: ct + ch, w: cw, h: ch, aspect: ch ? cw / ch : 0 },
        slides: slides.length,
        activeIdx: slides.findIndex(s => s.classList.contains('is-active')),
        hasPrev: !!prev,
        bg: bg ? { src: bg.currentSrc || bg.src, fit: bcs.objectFit, filter: bcs.filter, opacity: bcs.opacity, z: bcs.zIndex } : null,
        bgCount: hero.querySelectorAll('.home-hero-bg.is-active').length,
        scrim: scrim ? { z: scs.zIndex, bg: scs.backgroundImage } : null,
        txt: txt ? { z: tcs.zIndex, padL: Math.round(parseFloat(tcs.paddingLeft)), left: tr.left, right: tr.right, bottom: tr.bottom, color: tcs.color } : null,
        kicker: kicker ? { text: kicker.textContent.trim(), l: kr.left, r: kr.right, t: kr.top, b: kr.bottom,
          fs: parseFloat(getComputedStyle(kicker).fontSize), scrollW: kicker.scrollWidth, clientW: kicker.clientWidth,
          vis: getComputedStyle(kicker).visibility, disp: getComputedStyle(kicker).display } : null,
        h2: h2 ? { text: h2.textContent.trim(), l: h2r.left, r: h2r.right, t: h2r.top, b: h2r.bottom,
          scrollW: h2.scrollWidth, clientW: h2.clientWidth, vis: getComputedStyle(h2).visibility } : null,
        fgL: hero.style.getPropertyValue('--fg-l'), fgR: hero.style.getPropertyValue('--fg-r'), fgF: hero.style.getPropertyValue('--fg-f'),
      };
    }""")


def check_hero_fit(page, where, watch, kind):
    """(a) 히어로 사진 잘림 0 · 두 겹(배경 blur + 전면 contain) · 문구 가독성/여백."""
    page.wait_for_function("() => { const a = document.querySelector('.home-hero .hero-slide.is-active'); return !!(a && a.complete && a.naturalWidth > 0); }", timeout=15000)
    page.wait_for_timeout(300)
    f = hero_fit_facts(page)
    if not f:
        fail(where, "홈 히어로(.home-hero.bleed) 없음")
        return None
    a, c, h = f["active"], f["contained"], f["hero"]
    if not a or not a["nw"]:
        fail(where, "히어로 활성 사진이 로드되지 않음")
        return f
    note(f"{where}: {a['src'].split('/')[-1]} {a['nw']}×{a['nh']} (비율 {a['ar']:.3f}) · 히어로 {h['w']:.0f}×{h['h']:.0f}"
         f" · contain {c['w']:.1f}×{c['h']:.1f} · object-fit {a['objectFit']} · 잘림 0%")
    # (a) 잘림 0 — contain + 실제 그려지는 영역이 히어로 박스 안에 온전히 들어옴
    if a["objectFit"] != "contain":
        fail(where, f"히어로 사진 object-fit 이 contain 이 아님: {a['objectFit']}")
    if abs(c["aspect"] - a["ar"]) > 0.01:
        fail(where, f"표시 영역 비율이 원본과 다름: {c['aspect']:.3f} vs {a['ar']:.3f}")
    eps = 1.0
    if c["l"] < h["left"] - eps or c["r"] > h["right"] + eps or c["t"] < h["top"] - eps or c["b"] > h["bottom"] + eps:
        fail(where, f"사진 표시 영역이 히어로 밖으로 잘림: contain=({c['l']:.1f},{c['t']:.1f})-({c['r']:.1f},{c['b']:.1f}) hero=({h['left']:.1f},{h['top']:.1f})-({h['right']:.1f},{h['bottom']:.1f})")
    # 박스를 최소 한 축은 끝까지 채워 여백이 과하지 않게
    if abs(c["w"] - h["w"]) > 1.0 and abs(c["h"] - h["h"]) > 1.0:
        fail(where, f"사진이 박스를 한 축도 채우지 않음: contain {c['w']:.1f}×{c['h']:.1f} / hero {h['w']:.0f}×{h['h']:.0f}")
    # 높이 자동 계산: min(cap, w/ar) (하한 floor) 과 일치 · 상한 이하
    cap = f["vh"] * 0.44 if kind == "mobile" else 400
    floor = 220 if kind == "mobile" else 260
    exp = round(max(floor, min(cap, h["w"] / a["ar"])), 1)
    if abs(h["h"] - exp) > 1.5:
        fail(where, f"히어로 높이가 사진 비율 자동 계산값과 다름: 실제 {h['h']:.1f} vs 기대 {exp}")
    if h["h"] > cap + 1.5:
        fail(where, f"히어로 높이가 상한 초과: {h['h']:.1f} > {cap:.1f}")
    # (2) 두 겹 — 배경은 같은 사진 cover+blur, 전면은 contain, 그라데이션은 사진 위 · 문구는 그라데이션 위
    bg = f["bg"]
    if not bg:
        fail(where, "활성 블러 배경 레이어(.home-hero-bg.is-active)가 없음")
    else:
        if bg["fit"] != "cover" or "blur" not in bg["filter"]:
            fail(where, f"배경 레이어가 cover+blur 가 아님: fit={bg['fit']} filter={bg['filter']}")
        if bg["src"].split("/")[-1] != a["src"].split("/")[-1]:
            fail(where, f"배경 레이어 사진이 전면과 다름: {bg['src']} vs {a['src']}")
        if bg["opacity"] != "1":
            fail(where, f"배경 레이어 비활성: opacity={bg['opacity']}")
    if f["bgCount"] != 1:
        fail(where, f"활성 블러 배경이 1장이 아님: {f['bgCount']}")
    if not f["scrim"] or int(f["scrim"]["z"] or 0) <= int(a["z"] or 0):
        fail(where, f"그라데이션(z={f['scrim'] and f['scrim']['z']})이 사진(z={a['z']}) 위에 있지 않음")
    if not f["txt"] or int(f["txt"]["z"] or 0) <= int((f["scrim"] or {}).get("z") or 0):
        fail(where, "문구(z)가 그라데이션 위에 있지 않음")
    if f["txt"]["padL"] < 16:
        fail(where, f"히어로 문구 왼쪽 여백 부족: {f['txt']['padL']}px")
    k = f["kicker"]
    if not k or "HUMAN TSS" not in k["text"] or k["disp"] == "none" or k["vis"] == "hidden":
        fail(where, f"히어로 kicker 문구 이상: {k}")
    else:
        if k["l"] < h["left"] + 8 or k["r"] > h["right"] - 8:
            fail(where, f"kicker 문구가 히어로 가장자리에 걸림: {k['l']:.1f}..{k['r']:.1f} / hero {h['left']:.1f}..{h['right']:.1f}")
        if k["scrollW"] > k["clientW"] + 1:
            fail(where, f"kicker 문구가 잘림: scroll {k['scrollW']} > client {k['clientW']}")
        if k["l"] < f["txt"]["left"] + 4:
            fail(where, f"kicker 가 문구 여백 안쪽에서 시작하지 않음: {k['l']:.1f} vs txt {f['txt']['left']:.1f}")
    h2 = f["h2"]
    if not h2 or not h2["text"].endswith("님") or h2["vis"] == "hidden":
        fail(where, f"인사 문구 이상: {h2}")
    elif h2["scrollW"] > h2["clientW"] + 1 or h2["r"] > h["right"] - 8 or h2["l"] < h["left"] + 8:
        fail(where, f"인사 문구가 잘림/가장자리 걸림: l={h2['l']:.1f} r={h2['r']:.1f} scroll={h2['scrollW']} client={h2['clientW']}")
    # 전면 사진 좌우 가장자리 페이드 마스크 값이 계산돼 있는지
    if not f["fgL"] or not f["fgR"] or not f["fgF"]:
        fail(where, f"전면 사진 페이드 마스크 값 미설정: {f['fgL']} {f['fgR']} {f['fgF']}")
    watch.drain(where)
    return f


def test_hero_fit_ratios(page, where, watch, kind):
    """(b) 어떤 비율이 와도 잘림 0 · 높이가 상한 안에서 자동 조정 — heroFit 에 합성 비율을 넣어 실측."""
    res = page.evaluate("""(kind) => {
      const hero = document.querySelector('.home-hero.bleed');
      if (!hero) return null;
      const vh = window.innerHeight;
      const cap = kind === 'mobile' ? vh * 0.44 : 400;
      const floor = kind === 'mobile' ? 220 : 260;
      const tests = [[9, 16], [3, 4], [1, 1], [4, 3], [16, 9], [21, 9]];
      const out = [];
      for (const [nw, nh] of tests) {
        hero.style.transition = 'none';
        hero._heroH = null;
        window.heroFit({ naturalWidth: nw, naturalHeight: nh }, false);
        const hr = hero.getBoundingClientRect();
        const H = hr.height, ar = nw / nh;
        const cw = Math.min(hr.width, H * ar), ch = Math.min(H, hr.width / ar);
        const exp = Math.max(floor, Math.min(cap, hr.width / ar));
        out.push({ nw, nh, ar, H, exp, cw, ch, aspect: cw / ch,
          fits: cw <= hr.width + 0.6 && ch <= H + 0.6 });
      }
      // 실제 사진으로 복원
      hero._heroH = null;
      hero.style.removeProperty('--hero-h'); hero.style.removeProperty('--fg-l');
      hero.style.removeProperty('--fg-r'); hero.style.removeProperty('--fg-f');
      window.heroFitActive(false);
      return out;
    }""", kind)
    if not res:
        fail(where, "heroFit 비율 테스트 불가")
        return
    labels = []
    for t in res:
        labels.append(f"{t['nw']}:{t['nh']}→{t['H']:.0f}px")
        if abs(t["H"] - t["exp"]) > 1.2:
            fail(where, f"heroFit 높이 계산 이상 {t['nw']}:{t['nh']}: {t['H']:.1f} vs 기대 {t['exp']:.1f}")
        if not t["fits"] or abs(t["aspect"] - t["ar"]) > 0.01:
            fail(where, f"heroFit contain 영역이 박스 밖/비율 불일치 {t['nw']}:{t['nh']}")
    note(f"{where}: 비율 자동 맞춤 " + " · ".join(labels))
    watch.drain(where)


def hero_crossfade_check(page, where, watch):
    """(b) 7종 크로스페이드 동작 — 4.5초마다 다음 사진, 전환 중 .is-prev 공존, 높이·카드 위치 튐 없음."""
    page.evaluate("""() => {
      const hero = document.querySelector('.home-hero.bleed');
      const act = document.querySelector('.home-hero .hero-slide.is-active');
      const card = document.querySelector('#homeShortcuts .hsc-card');
      window.__hf = { t: [], timer: null };
      window.__hf0 = { h: hero.getBoundingClientRect().height, cardTop: card.getBoundingClientRect().top,
        src: act ? (act.currentSrc || act.src) : '' };
      window.__hf.timer = setInterval(() => {
        const h = document.querySelector('.home-hero.bleed');
        const a = document.querySelector('.home-hero .hero-slide.is-active');
        const c = document.querySelector('#homeShortcuts .hsc-card');
        const bg = document.querySelector('.home-hero-bg.is-active');
        window.__hf.t.push({ h: h ? +h.getBoundingClientRect().height.toFixed(2) : 0,
          cardTop: c ? +c.getBoundingClientRect().top.toFixed(2) : 0,
          activeSrc: a ? (a.currentSrc || a.src) : '',
          activeCount: document.querySelectorAll('.home-hero .hero-slide.is-active').length,
          prevCount: document.querySelectorAll('.home-hero .hero-slide.is-prev').length,
          bgSrc: bg ? (bg.currentSrc || bg.src) : '' });
      }, 80);
    }""")
    try:
        page.wait_for_function("() => window.__hf.t.some(x => x.activeSrc && x.activeSrc !== window.__hf0.src)", timeout=8000)
    except Exception:
        fail(where, "4.5초 안에 히어로 슬라이드가 다음 사진으로 넘어가지 않음")
    page.wait_for_timeout(1300)
    st = page.evaluate("""() => { clearInterval(window.__hf.timer); return { t: window.__hf.t, h0: window.__hf0.h, cardTop0: window.__hf0.cardTop, src0: window.__hf0.src }; }""")
    t = st["t"]
    if not t:
        fail(where, "크로스페이드 표본 없음")
        return
    hs = [x["h"] for x in t]
    ct = [x["cardTop"] for x in t]
    max_jump = max(abs(x["h"] - st["h0"]) for x in t)
    max_card = max(abs(x["cardTop"] - st["cardTop0"]) for x in t)
    prev_seen = max(x["prevCount"] for x in t)
    bad_active = [x for x in t if x["activeCount"] != 1]
    last = t[-1]
    if last["activeSrc"] == st["src0"]:
        fail(where, "크로스페이드로 사진이 바뀌지 않음")
    if prev_seen < 1:
        fail(where, "전환 중 이전 사진(.is-prev) 레이어가 함께 페이드되지 않음")
    if bad_active:
        fail(where, f"활성 슬라이드가 1장이 아닌 순간 있음: {len(bad_active)}표본")
    if max_jump > 1.0:
        fail(where, f"사진 전환 중 히어로 높이 튐: 최대 {max_jump:.2f}px (표본 {min(hs)}..{max(hs)})")
    if max_card > 1.0:
        fail(where, f"사진 전환 중 4대 실무 카드 위치 튐: 최대 {max_card:.2f}px")
    if not last["bgSrc"] or last["bgSrc"].split("/")[-1] != last["activeSrc"].split("/")[-1]:
        fail(where, f"전환 후 배경 레이어 사진 불일치: bg={last['bgSrc']} active={last['activeSrc']}")
    note(f"{where}: 크로스페이드 OK — {st['src0'].split('/')[-1]} → {last['activeSrc'].split('/')[-1]} · "
         f"높이 튐 {max_jump:.2f}px · 카드 튐 {max_card:.2f}px · prev 공존 {prev_seen}표본")
    watch.drain(where)


def check_home(page, where, watch, kind):
    page.wait_for_selector("#homeShortcuts .hsc-card")
    page.wait_for_timeout(450)
    h = home_facts(page)
    note(f"{where}: 히어로 {h['heroH']}px ({h['heroH']/h['vh']*100:.0f}% of {h['vh']}) · 카드 "
         + " / ".join(f"{c['t']} {c['w']}×{c['h']}" for c in h["cards"])
         + f" · live top {h['liveTop']} · 탭바 top {h['navTop']}")
    # 구성 순서: hero → home-shortcuts → home-live
    if len(h["order"]) != 3 or "home-hero" not in h["order"][0] or "home-shortcuts" not in h["order"][1] or "home-live" not in h["order"][2]:
        fail(where, f"홈 구성 순서 이상: {h['order']}")
    if h["strayBlocks"]:
        fail(where, f"홈에 남아 있으면 안 되는 블록 {h['strayBlocks']}개")
    if h["homePatrolLinks"]:
        fail(where, "홈에 순회사진/이슈 링크가 남아 있음")
    if len(h["cards"]) != 4:
        fail(where, f"4대 실무 카드 수 이상: {len(h['cards'])}")
    if [c["href"] for c in h["cards"]] != ["#/proposals", "#/risk-voice", "#/tbm", "#/keeper"]:
        fail(where, "카드 순서/경로 이상: " + str([c["href"] for c in h["cards"]]))
    # v31 히어로 높이: 사진 비율 자동 맞춤 — 상한 모바일 약 44vh · 데스크톱 400px (안에서 자동 조정)
    ratio = h["heroH"] / h["vh"]
    if kind == "mobile":
        if not (0.28 <= ratio <= 0.465):
            fail(where, f"모바일 히어로 높이 비율 이상: {ratio*100:.0f}% ({h['heroH']}px / {h['vh']})")
        if len({c["left"] for c in h["cards"]}) != 2:
            fail(where, "모바일 4대 실무 카드가 2열이 아님")
    else:
        if h["heroH"] > 400 + 1.5:
            fail(where, f"데스크톱 히어로 높이 400px 초과: {h['heroH']}")
        if len({c["left"] for c in h["cards"]}) != 4:
            fail(where, "데스크톱 4대 실무 카드가 4열이 아님")
    # 첫 화면(스크롤 0)에서 카드 4장 온전히 + 실시간톡 진입(헤더) 보임
    if h["scrollY"] != 0:
        fail(where, f"홈 첫 진입 스크롤 이상: {h['scrollY']}")
    for c in h["cards"]:
        if c["bottom"] > h["navTop"] - 2:
            fail(where, f"카드가 첫 화면에서 탭바에 가림: {c['t']} bottom={c['bottom']} navTop={h['navTop']}")
        if c["h"] < 44:
            fail(where, f"카드 터치 높이 44px 미만: {c['t']} {c['h']}")
        if c["tCut"]:
            fail(where, f"카드 제목이 잘림: {c['t']}")
        if c["badgeCut"]:
            fail(where, f"카드 배지가 잘림: {c['t']}")
        if c["tFs"] < 13:
            fail(where, f"카드 제목 글자 13px 미만: {c['t']} {c['tFs']}px")
    if not h["liveCard"] or not h["liveList"] or not h["liveForm"]:
        fail(where, "홈에 실시간 톡 카드(목록·입력)가 없음")
    if h["liveHeaderBottom"] > h["navTop"] - 2:
        fail(where, f"실시간 톡 카드 헤더가 첫 화면에서 안 보임: headerBottom={h['liveHeaderBottom']} navTop={h['navTop']}")
    if h["liveTop"] < max(c["bottom"] for c in h["cards"]) - 1:
        fail(where, "실시간 톡 카드가 4대 실무 카드 아래가 아님")
    # 카드 간격 (여러 열/행이 있는 경우만 — 서브픽셀 오차 허용)
    if len(h["cards"]) == 4:
        xs = sorted({c["left"] for c in h["cards"]})
        ys = sorted(c["top"] for c in h["cards"])
        row2 = [y for y in ys if y - ys[0] > 4]
        if len(xs) > 1:
            gapx = xs[1] - (xs[0] + h["cards"][0]["w"])
            if gapx < 8:
                fail(where, f"카드 가로 간격 너무 좁음: {gapx}px")
        if row2:
            gapy = row2[0] - (ys[0] + h["cards"][0]["h"])
            if gapy < 8:
                fail(where, f"카드 세로 간격 너무 좁음: {gapy}px")
    watch.drain(where)
    return h


def contrast_report(page, where, selectors):
    """요소별 글자색 vs 배경 토큰(--bg) 대비를 계산해 WCAG AA(4.5 일반 / 3.0 큰글) 확인."""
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
      const rootCs = getComputedStyle(document.documentElement);
      const bg = parse(rootCs.getPropertyValue('--bg').trim()) || [255,255,255,1];
      const surface = parse(rootCs.getPropertyValue('--surface').trim()) || [255,255,255,1];
      const out = [];
      for (const sel of sels) {
        const el = document.querySelector(sel);
        if (!el) { out.push({ sel, missing: true }); continue; }
        const cs = getComputedStyle(el);
        const fg = parse(cs.color);
        const fs = parseFloat(cs.fontSize);
        const fw = parseInt(cs.fontWeight, 10) || 400;
        const large = fs >= 24 || (fs >= 18.66 && fw >= 700);
        // 카드/톡 위 글자는 surface, 나머지는 bg 기준으로 더 보수적인(낮은) 쪽
        const rBg = ratio(fg, bg), rSf = ratio(fg, surface);
        const r = Math.min(rBg, rSf);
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
    return res


def check_menu_via_tab(page, where, watch, expect_links):
    """하단 탭바 전체메뉴 탭 클릭 → #/menu 아코디언 4분류 · 순회/이슈·준비중 그룹 없음 · 링크 터치 44px+."""
    page.click('#nav a[href="#/menu"]')
    page.wait_for_timeout(650)
    h = page.evaluate("() => location.hash")
    if h != "#/menu":
        fail(where, f"전체메뉴 탭 클릭 후 해시가 #/menu 가 아님: {h}")
    acc = page.locator("#view .acc-item").count()
    links = page.locator("#view .acc-link").count()
    if acc != 4:
        fail(where, f"전체메뉴 아코디언 분류 수 이상: {acc} (기대 4)")
    if links != expect_links:
        fail(where, f"전체메뉴 링크 수 이상: {links} (기대 {expect_links})")
    titles = page.evaluate("""() => [...document.querySelectorAll('#view .acc-title')].map(e => e.textContent.trim())""")
    exp_titles = ["현장 페이퍼리스 4대 실무", "현장 소통 · 점검", "안전 · 교육 자료", "사업팀 · 계정 관리"]
    if titles != exp_titles:
        fail(where, f"전체메뉴 그룹 제목 이상: {titles}")
    sel = page.evaluate("""() => [...document.querySelectorAll('#view .acc-link')].map(a => ({ href: a.getAttribute('href'), h: Math.round(a.getBoundingClientRect().height), fs: parseFloat(getComputedStyle(a).fontSize), t: a.textContent.trim() }))""")
    for a in sel:
        if a["href"] in ("#/patrol", "#/issues", "#/shift/table", "#/shift", "#/gates", "#/access"):
            fail(where, f"전체메뉴에 숨긴 링크 남음: {a['href']}")
        if a["h"] < 44:
            fail(where, f"전체메뉴 링크 터치 높이 44px 미만: {a['t']} {a['h']}px")
        if a["fs"] < 13:
            fail(where, f"전체메뉴 링크 글자 13px 미만: {a['t']} {a['fs']}px")
    labels = [a["t"] for a in sel]
    if any("순회" in t or "이슈" in t for t in labels):
        fail(where, "전체메뉴 라벨에 순회/이슈가 남음: " + ", ".join(t for t in labels if "순회" in t or "이슈" in t))
    soon = page.locator("#view .acc-soon").count()
    if soon != 0:
        fail(where, f"전체메뉴에 준비중 배지가 남아 있음: {soon}개")
    if page.evaluate("() => document.querySelector('#view').innerText.includes('근무 · 출입 관리')"):
        fail(where, "전체메뉴에 '근무 · 출입 관리' 그룹이 남아 있음")
    # 첫 분류(현장 페이퍼리스 4대 실무) 펼쳐 링크 동작 확인
    page.click('#view [data-act="acc"][data-k="paperless"]')
    page.wait_for_timeout(350)
    opened = page.locator("#view .acc-item.open").count()
    if opened != 1:
        fail(where, f"아코디언 펼침 이상: open={opened}")
    page.click('#view a.acc-link[href="#/tbm"]')
    page.wait_for_timeout(550)
    if page.evaluate("() => location.hash") != "#/tbm":
        fail(where, "전체메뉴 링크 이동 실패")
    note(f"{where}: 전체메뉴 탭 → #/menu (분류 {acc} · 링크 {links} · 준비중 0 · 그룹 {titles}) → 아코디언 열기 → 모바일 TBM 이동 OK")
    # 스크린샷·대비 검사가 전체메뉴 화면 기준이 되도록 다시 #/menu 로 돌아온다
    go(page, "#/menu", 550)
    watch.drain(where)


def sign_pad(page, canvas_sel):
    box = page.locator(canvas_sel).bounding_box()
    if not box:
        fail("risk", f"{canvas_sel} 캔버스 없음")
        return
    cx, cy = box["x"] + box["width"] / 2, box["y"] + box["height"] / 2
    page.mouse.move(cx - 70, cy - 10)
    page.mouse.down()
    for dx, dy in [(-40, -26), (0, 16), (30, -18), (60, 12), (78, 0)]:
        page.mouse.move(cx + dx, cy + dy, steps=6)
    page.mouse.up()
    page.wait_for_timeout(150)


def srgb_lin(c):
    c = c / 255.0
    return c / 12.92 if c <= 0.03928 else ((c + 0.055) / 1.055) ** 2.4


def rel_lum(rgb):
    return 0.2126 * srgb_lin(rgb[0]) + 0.7152 * srgb_lin(rgb[1]) + 0.0722 * srgb_lin(rgb[2])


def contrast_ratio(l1, l2):
    hi, lo = max(l1, l2), min(l1, l2)
    return (hi + 0.05) / (lo + 0.05)


def check_hero_no_shadow(page, where, watch, kind):
    """v32 — 사진 위 어두운 그림자·비녜트·어두운 막 제거 + 7장 문구 가독성(WCAG AA) 실측."""
    page.wait_for_function("() => { const a = document.querySelector('.home-hero .hero-slide.is-active'); return !!(a && a.complete && a.naturalWidth > 0); }", timeout=15000)
    page.wait_for_timeout(250)
    style = page.evaluate("""() => {
      const hero = document.querySelector('.home-hero.bleed');
      const scrim = hero.querySelector('.home-hero-scrim');
      const act = hero.querySelector('.hero-slide.is-active');
      const bg = hero.querySelector('.home-hero-bg.is-active');
      const k = hero.querySelector('.hh-kicker');
      const h2 = hero.querySelector('.home-hero-txt h2');
      const g = s => getComputedStyle(s);
      return {
        heroShadow: g(hero).boxShadow, imgShadow: act ? g(act).boxShadow : null, bgShadow: bg ? g(bg).boxShadow : null,
        imgFilter: act ? (g(act).filter || 'none') : null,
        bgFilter: bg ? g(bg).filter : '',
        scrimBg: scrim ? g(scrim).backgroundImage : '',
        kShadow: g(k).textShadow, h2Shadow: g(h2).textShadow,
        kColor: g(k).color, h2Color: g(h2).color, kFs: parseFloat(g(k).fontSize), h2Fs: parseFloat(g(h2).fontSize),
        kFw: parseInt(g(k).fontWeight, 10) || 400, h2Fw: parseInt(g(h2).fontWeight, 10) || 400,
      };
    }""")
    # 1) 그림자 없음 — 히어로·전면 사진·배경 레이어에 box-shadow 없음 · 전면 사진 필터 없음
    for key in ("heroShadow", "imgShadow", "bgShadow"):
        if style[key] and style[key] != "none":
            fail(where, f"히어로 {key} 가 none 이 아님: {style[key]}")
    if style["imgFilter"] not in (None, "none"):
        fail(where, f"전면 사진에 필터(어둡게 처리)가 걸림: {style['imgFilter']}")
    # 2) 블러 배경은 원래 밝기에 가까이 — blur + brightness(>=0.9), 어둡게 누르지 않음
    m = re.search(r"brightness\(([0-9.]+)\)", style["bgFilter"])
    if "blur(" not in style["bgFilter"]:
        fail(where, f"배경 레이어에 blur 가 없음: {style['bgFilter']}")
    if not m or float(m.group(1)) < 0.9:
        fail(where, f"배경 레이어가 어둡게 눌림(brightness < 0.9): {style['bgFilter']}")
    # 3) 스크림은 하단 얇은 페이드 하나만 — 좌우 비녜트(90deg) 없음 · 위쪽(70% 미만) 완전 투명 · 최대 알파 <=0.75
    bg = style["scrimBg"]
    if not bg or "linear-gradient" not in bg:
        fail(where, f"하단 페이드(.home-hero-scrim) 없음: {bg}")
    else:
        if "90deg" in bg or bg.count("linear-gradient") != 1:
            fail(where, f"스크림에 좌우 비녜트/다중 그라데이션 남음: {bg}")
        stops = re.findall(r"rgba\(\s*\d+\s*,\s*\d+\s*,\s*\d+\s*,\s*([0-9.]+)\s*\)\s*([0-9.]+)%", bg)
        if len(stops) < 3:
            fail(where, f"스크림 그라데이션 스톱 파싱 실패: {bg}")
        else:
            alphas = [float(a) for a, _ in stops]
            pos = [float(p) for _, p in stops]
            if max(alphas) > 0.75:
                fail(where, f"하단 페이드가 너무 짙음(최대 알파 {max(alphas)}): {bg}")
            bad = [(a, p) for a, p in zip(alphas, pos) if a > 0.02 and p < 70]
            if bad:
                fail(where, f"사진 위쪽/중앙(70% 미만)까지 어둡게 덮음: {bad}")
            if alphas[0] > 0.005:
                fail(where, f"그라데이션 위쪽 시작이 투명이 아님: {bg}")
    # 4) text-shadow 최소(blur <= 4px)
    for nm, sh in (("kicker", style["kShadow"]), ("h2", style["h2Shadow"])):
        if sh and sh != "none":
            mm = re.search(r"([0-9.]+)px\s*$", sh)
            if mm and float(mm.group(1)) > 4.0:
                fail(where, f"{nm} text-shadow 가 과함(blur {mm.group(1)}px): {sh}")
        else:
            fail(where, f"{nm} text-shadow 가 없음")
    # 5) 7장 모두 — 문구 뒤 실제 배경 픽셀의 중앙값 밝기로 대비 실측(글자색은 계산 스타일)
    orig = page.evaluate("() => Math.max(0, [...document.querySelectorAll('.home-hero .hero-slide')].findIndex(s => s.classList.contains('is-active')))")
    n = page.evaluate("() => document.querySelectorAll('.home-hero .hero-slide').length")
    page.evaluate("() => { if (window.stopHeroSlides) window.stopHeroSlides(); }")
    results = []
    kcol = [int(v) for v in re.findall(r"\d+", style["kColor"])][:3]
    h2col = [int(v) for v in re.findall(r"\d+", style["h2Color"])][:3]
    k_large = style["kFs"] >= 24 or (style["kFs"] >= 18.66 and style["kFw"] >= 700)
    h2_large = style["h2Fs"] >= 24 or (style["h2Fs"] >= 18.66 and style["h2Fw"] >= 700)
    k_need = 3.0 if k_large else 4.5
    h2_need = 3.0 if h2_large else 4.5
    for i in range(n):
        page.evaluate("""(i) => {
          const slides = [...document.querySelectorAll('.home-hero .hero-slide')];
          const bgs = [...document.querySelectorAll('.home-hero .home-hero-bg')];
          slides.forEach((s, k) => { s.classList.toggle('is-active', k === i); s.classList.remove('is-prev'); });
          bgs.forEach((b, k) => { b.classList.toggle('is-active', k === i); b.classList.remove('is-prev'); });
          if (window.heroFitActive) window.heroFitActive(false);
        }""", i)
        try:
            page.wait_for_function("""(i) => { const s=[...document.querySelectorAll('.home-hero .hero-slide')][i]; const b=[...document.querySelectorAll('.home-hero .home-hero-bg')][i]; return !!s && s.complete && s.naturalWidth>0 && !!b && b.complete && b.naturalWidth>0; }""", arg=i, timeout=15000)
        except Exception:
            fail(where, f"{i+1}번째 슬라이드 사진 로드 실패")
            continue
        page.wait_for_timeout(160)
        f = page.evaluate("""(i) => {
          const hero = document.querySelector('.home-hero.bleed');
          const hr = hero.getBoundingClientRect();
          const s = [...document.querySelectorAll('.home-hero .hero-slide')][i];
          const k = document.querySelector('.home-hero .hh-kicker').getBoundingClientRect();
          const h2 = document.querySelector('.home-hero .home-hero-txt h2').getBoundingClientRect();
          return { hero: {x: hr.x, y: hr.y, w: hr.width, h: hr.height}, src: (s.currentSrc || s.src).split('/').pop(),
            k: {x: k.x, y: k.y, w: k.width, h: k.height}, h2: {x: h2.x, y: h2.y, w: h2.width, h: h2.height} };
        }""", i)
        page.evaluate("() => { document.querySelector('.home-hero-txt').style.visibility = 'hidden'; }")
        page.wait_for_timeout(80)
        hr = f["hero"]
        buf = page.screenshot(clip={"x": hr["x"], "y": hr["y"], "width": hr["w"], "height": hr["h"]})
        page.evaluate("() => { document.querySelector('.home-hero-txt').style.visibility = ''; }")
        im = Image.open(io.BytesIO(buf)).convert("RGB")
        W, H = im.size
        def region_lum(el):
            x0 = max(0, int((el["x"] - hr["x"]) * W / hr["w"])); y0 = max(0, int((el["y"] - hr["y"]) * H / hr["h"]))
            x1 = min(W, int((el["x"] + el["w"] - hr["x"]) * W / hr["w"])); y1 = min(H, int((el["y"] + el["h"] - hr["y"]) * H / hr["h"]))
            cropped = im.crop((x0, y0, x1, y1))
            px = list(cropped.get_flattened_data()) if hasattr(cropped, "get_flattened_data") else list(cropped.getdata())
            Ls = sorted(rel_lum(p) for p in px)
            return Ls[len(Ls) // 2]
        k_ratio = contrast_ratio(rel_lum(kcol), region_lum(f["k"]))
        h2_ratio = contrast_ratio(rel_lum(h2col), region_lum(f["h2"]))
        results.append((i, f["src"], k_ratio, h2_ratio))
        if k_ratio < k_need:
            fail(where, f"{f['src']} kicker 대비 AA 미달: {k_ratio:.2f}:1 (기준 {k_need})")
        if h2_ratio < h2_need:
            fail(where, f"{f['src']} 인사 문구 대비 AA 미달: {h2_ratio:.2f}:1 (기준 {h2_need})")
    page.evaluate("""(i) => {
      const slides = [...document.querySelectorAll('.home-hero .hero-slide')];
      const bgs = [...document.querySelectorAll('.home-hero .home-hero-bg')];
      slides.forEach((s, k) => { s.classList.toggle('is-active', k === i); s.classList.remove('is-prev'); });
      bgs.forEach((b, k) => { b.classList.toggle('is-active', k === i); b.classList.remove('is-prev'); });
      if (window.heroFitActive) window.heroFitActive(false);
      if (window.startHeroSlides) window.startHeroSlides();
    }""", orig)
    page.wait_for_timeout(200)
    if results:
        am = re.search(r"rgba\([^)]*,\s*([0-9.]+)\)\s*100%", bg)
        note(f"{where}: box-shadow 0 · 배경 blur+원래 밝기({style['bgFilter']}) · 하단 페이드만(최대 알파 {am.group(1) if am else '?'}) · "
             f"7장 문구 대비 최소 kicker {min(r[2] for r in results):.2f}:1 · 인사 {min(r[3] for r in results):.2f}:1")
    watch.drain(where)


def run_mobile_dark(browser):
    print("\n=== [1] 모바일 다크 390×844 (관리자 kim.dh) ===")
    ctx = browser.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2,
                              color_scheme="dark", user_agent=UA_ANDROID, is_mobile=True, has_touch=True, locale="ko-KR")
    page = ctx.new_page()
    watch = Watch(page)
    login(page, ADMIN, watch)
    f = check_home(page, "mobile-dark home", watch, "mobile")
    check_chrome(page, "mobile-dark home", watch, "mobile")
    measure(page, "mobile-dark home", watch)
    check_hero_fit(page, "mobile-dark hero-fit", watch, "mobile")
    test_hero_fit_ratios(page, "mobile-dark hero-ratio", watch, "mobile")
    hero_crossfade_check(page, "mobile-dark crossfade", watch)
    page.wait_for_function("() => { const a = document.querySelector('.home-hero .hero-slide.is-active'); return !!(a && a.complete && a.naturalWidth > 0); }", timeout=15000)
    check_hero_no_shadow(page, "mobile-dark hero-clean", watch, "mobile")
    page.wait_for_timeout(300)
    shot(page, "v32-mobile-dark-home")
    cr = contrast_report(page, "mobile-dark home", [".hsc-t", ".hsc-n b", ".hsc-n", ".tab-item:not(.active) .tab-lb", ".tab-item.active .tab-lb", "#homeLive .card-h h3", "#homeLive .lc-empty b", "#homeLive .lc-empty span", ".ab-title b", ".ab-title span"])
    note("다크 대비 최소: " + f"{min(x['ratio'] for x in cr if 'ratio' in x)}:1")

    check_menu_via_tab(page, "mobile-dark menu", watch, 14)
    measure(page, "mobile-dark menu", watch)
    shot(page, "v32-mobile-dark-menu")
    check_chrome(page, "mobile-dark menu", watch, "mobile")
    cr = contrast_report(page, "mobile-dark menu", [".acc-title", ".acc-link"])

    # 실시간 톡 화면 + 스크린샷
    go(page, "#/live", 650)
    page.wait_for_selector("#liveList")
    if page.evaluate("() => location.hash") != "#/live":
        fail("live", "실시간톡 이동 실패")
    active_tab = page.evaluate("() => (document.querySelector('#nav .tab-item.active .tab-lb') || {}).textContent || ''")
    if active_tab.strip() != "실시간톡":
        fail("live", f"실시간톡 탭 활성 표시 이상: '{active_tab}'")
    measure(page, "mobile-dark live", watch)
    shot(page, "v32-mobile-dark-live")

    # 전체메뉴 탭 활성 표시
    go(page, "#/menu", 550)
    active_tab = page.evaluate("() => (document.querySelector('#nav .tab-item.active .tab-lb') || {}).textContent || ''")
    if active_tab.strip() != "전체메뉴":
        fail("menu", f"전체메뉴 탭 활성 표시 이상: '{active_tab}'")
    # 홈 탭 활성 표시
    go(page, "#/", 550)
    active_tab = page.evaluate("() => (document.querySelector('#nav .tab-item.active .tab-lb') || {}).textContent || ''")
    if active_tab.strip() != "홈":
        fail("home", f"홈 탭 활성 표시 이상: '{active_tab}'")
    # 홈 탭 클릭으로 홈 이동
    go(page, "#/live", 450)
    page.click('#nav a[href="#/"]')
    page.wait_for_timeout(500)
    if page.evaluate("() => location.hash") not in ("#/", ""):
        fail("nav", "하단 홈 탭 클릭으로 홈 이동 실패")

    # 2) 위험성평가 의견청취 — 순회점검 1건을 남겨 연계 대상으로 확인 + 등록·서명 정상
    page.evaluate("""async () => {
      await fetch('/api/patrol-inspections', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ zone: '검색대', content: '[v30 검증] 순회점검 의견청취 연계 확인', sendMail: false }) });
    }""")
    page.reload(wait_until="domcontentloaded")
    page.wait_for_selector("#app", state="visible", timeout=20000)
    page.wait_for_timeout(800)
    go(page, "#/risk-voice", 600)
    page.wait_for_selector("#riskForm")
    opts = page.evaluate("""() => [...document.querySelectorAll('#riskPatrol option')].map(o => ({ v: o.value, t: o.textContent }))""")
    if not opts or opts[0]["v"] != "" or "연계 안 함" not in opts[0]["t"]:
        fail("risk", f"연계 순회점검 드롭다운 첫 항목이 '연계 안 함'이 아님: {opts[:2]}")
    if len(opts) < 2:
        fail("risk", "연계 순회점검 드롭다운에 순회점검 선택지가 없음")
    note("연계 순회점검 옵션: " + " | ".join(o["t"][:28] for o in opts[:3]))
    page.select_option("#riskZone", "정문")
    page.select_option("#riskPatrol", opts[1]["v"] if len(opts) > 1 else "")
    page.click('[data-act="riskLevel"][data-l="high"]')
    page.fill("#riskHazard", "[v30 검증] 야간 시간대 정문 앞 조도가 낮아 보행자 식별이 어렵습니다")
    page.fill("#riskOpinion", "정문 LED 조명 증설을 요청합니다")
    page.click("#riskSubmit")
    page.wait_for_timeout(350)
    if "서명" not in (page.locator("#riskPadMsg").inner_text() or ""):
        fail("risk", "서명 없이 제출 시 안내가 없음")
    sign_pad(page, "#riskPad")
    page.click("#riskSubmit")
    try:
        page.wait_for_function("() => location.hash.startsWith('#/risk-voice/p/')", timeout=10000)
    except Exception:
        fail("risk", "의견 등록 후 상세로 이동하지 않음")
    page.wait_for_timeout(500)
    if page.evaluate("() => location.hash").startswith("#/risk-voice/p/"):
        det = page.evaluate("() => ({ txt: (document.querySelector('#riskDetailBody')||{}).innerText || '', sig: document.querySelectorAll('.fp-sign-box img').length, linkSpan: document.querySelectorAll('.rv-patrol-link').length, linkA: document.querySelectorAll('a[href=\"#/patrol\"]').length })")
        if "야간 시간대 정문 앞 조도" not in det["txt"]:
            fail("risk", "의견 상세 내용 표시 이상")
        if det["sig"] < 1:
            fail("risk", "자필 서명 이미지가 상세에 없음")
        if det["linkSpan"] < 1:
            fail("risk", "연계 순회점검 정보가 상세에 없음")
        if det["linkA"] != 0:
            fail("risk", "의견 상세에 #/patrol 링크가 남아 있음")
        note("위험성평가 의견 등록·자필 서명·상세 표시 OK (순회점검 정보는 링크 없이 표시)")
    measure(page, "risk-detail", watch)

    # 3) #/patrol · #/issues 직접 URL 접근 정상
    go(page, "#/patrol", 700)
    pv = page.evaluate("() => ({ h: location.hash, txt: (document.querySelector('#view')||{}).innerText || '', soon: !!document.querySelector('.soon-card') })")
    if pv["h"] != "#/patrol" or "순회점검" not in pv["txt"] or pv["soon"]:
        fail("patrol direct", "직접 URL(#/patrol) 화면이 정상 렌더되지 않음")
    measure(page, "patrol direct", watch)
    shot(page, "v32-mobile-dark-patrol-direct")
    go(page, "#/issues", 700)
    iv = page.evaluate("() => ({ h: location.hash, txt: (document.querySelector('#view')||{}).innerText || '', soon: !!document.querySelector('.soon-card'), form: !!document.querySelector('#issueForm') })")
    if iv["h"] != "#/issues" or "이슈" not in iv["txt"] or iv["soon"] or not iv["form"]:
        fail("issues direct", "직접 URL(#/issues) 화면이 정상 렌더되지 않음")
    measure(page, "issues direct", watch)

    for h in SWEEP_ROUTES:
        go(page, h, 600)
        if h in ("#/", "#/menu"):
            check_chrome(page, f"mobile-dark sweep {h}", watch, "mobile")
        measure(page, f"mobile-dark sweep {h}", watch)
    okmsg("모바일 다크 완료")
    ctx.close()


def run_mobile_light(browser):
    print("\n=== [2] 모바일 라이트 390×844 (일반 ms.song) ===")
    ctx = browser.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2,
                              color_scheme="light", user_agent=UA_ANDROID, is_mobile=True, has_touch=True, locale="ko-KR")
    page = ctx.new_page()
    watch = Watch(page)
    login(page, STAFF, watch)
    check_home(page, "mobile-light home", watch, "mobile")
    check_chrome(page, "mobile-light home", watch, "mobile")
    measure(page, "mobile-light home", watch)
    check_hero_fit(page, "mobile-light hero-fit", watch, "mobile")
    test_hero_fit_ratios(page, "mobile-light hero-ratio", watch, "mobile")
    check_hero_no_shadow(page, "mobile-light hero-clean", watch, "mobile")
    page.wait_for_timeout(250)
    shot(page, "v32-mobile-light-home")
    cr = contrast_report(page, "mobile-light home", [".hsc-t", ".hsc-n b", ".hsc-n", ".tab-item:not(.active) .tab-lb", ".tab-item.active .tab-lb", "#homeLive .card-h h3", "#homeLive .lc-empty b", "#homeLive .lc-empty span", ".ab-title b", ".ab-title span"])
    note("라이트 대비 최소: " + f"{min(x['ratio'] for x in cr if 'ratio' in x)}:1")
    check_menu_via_tab(page, "mobile-light menu", watch, 12)
    measure(page, "mobile-light menu", watch)
    check_chrome(page, "mobile-light menu", watch, "mobile")
    cr = contrast_report(page, "mobile-light menu", [".acc-title", ".acc-link"])
    okmsg("모바일 라이트 완료")
    ctx.close()


def run_desktop(browser):
    print("\n=== [3] 데스크톱 1280×800 (관리자 kim.dh) ===")
    ctx = browser.new_context(viewport={"width": 1280, "height": 800}, device_scale_factor=1,
                              color_scheme="light", user_agent=UA_DESKTOP, locale="ko-KR")
    page = ctx.new_page()
    watch = Watch(page)
    login(page, ADMIN, watch)
    check_home(page, "desktop home", watch, "desktop")
    check_chrome(page, "desktop home", watch, "desktop")
    measure(page, "desktop home", watch)
    check_hero_fit(page, "desktop hero-fit", watch, "desktop")
    test_hero_fit_ratios(page, "desktop hero-ratio", watch, "desktop")
    hero_crossfade_check(page, "desktop crossfade", watch)
    page.wait_for_function("() => { const a = document.querySelector('.home-hero .hero-slide.is-active'); return !!(a && a.complete && a.naturalWidth > 0); }", timeout=15000)
    check_hero_no_shadow(page, "desktop hero-clean", watch, "desktop")
    page.wait_for_timeout(300)
    shot(page, "v32-desktop-home")
    check_menu_via_tab(page, "desktop menu", watch, 14)
    measure(page, "desktop menu", watch)
    check_chrome(page, "desktop menu", watch, "desktop")
    shot(page, "v32-desktop-menu")
    for h in SWEEP_ROUTES:
        go(page, h, 600)
        measure(page, f"desktop sweep {h}", watch)
    okmsg("데스크톱 완료")
    ctx.close()


def main():
    os.makedirs(OUT, exist_ok=True)
    try:
        sw = urllib.request.urlopen(BASE + "/sw.js", timeout=15).read().decode("utf-8", "replace")
        if "htss-portal-v32" not in sw:
            problems.append("sw.js: htss-portal-v32 캐시 이름이 아님")
        else:
            print("  OK   /sw.js 캐시 htss-portal-v32")
    except Exception as ex:
        problems.append("sw.js 확인 실패: " + str(ex))
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True, args=["--no-sandbox"])
        try:
            run_mobile_dark(browser)
            run_mobile_light(browser)
            run_desktop(browser)
        finally:
            browser.close()
    print("\n=== 결과 ===")
    if problems:
        print(f"문 제 {len(problems)}건:")
        for x in problems:
            print("  -", x)
        sys.exit(1)
    print("전체 통과 — 히어로 사진 그림자·비녜트 0(원래 밝기·색감) · 하단 문구 대비 AA · 사진 잘림 0·비율 자동 맞춤·크로스페이드 높이 튐 0 · 전체메뉴 4그룹(준비중 0) · 사이드 메뉴 0 · 탭바 3개 · 홈 첫 화면 카드 4장+실시간톡 · 콘솔/네트워크 오류 0 · 가로 넘침 0 · 탭바 가림 0")


if __name__ == "__main__":
    main()
