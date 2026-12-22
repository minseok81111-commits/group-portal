#!/usr/bin/env python3
"""v38 — HS2사업팀 포털 홈: 실시간 톡 미리보기 제거 · 모든 휴대폰 기종 한 화면(100dvh) 자동 맞춤.

검증 항목
  A. /sw.js 캐시 이름 htss-portal-v38
  B. 8개 컨텍스트(7개 뷰포트 · 390×844 라이트/다크) 전수 실측
     · 360×640 (소형 안드로이드) · 360×780 (갤럭시 표준) · 390×844 (아이폰 14/15, 라이트·다크)
       · 393×852 (아이폰 15 Pro) · 412×915 (갤럭시 S24+/Ultra) · 430×932 (아이폰 프로맥스) · 1280×800 (데스크톱)
     · 홈(#/)에 실시간 톡 카드/미리보기 DOM 0개 · #view 텍스트 0건 · 탭바 밖 '실시간 톡' 텍스트 0건
       (하단 탭바 버튼 '실시간톡'만 존재 · 홈 자식은 히어로 + 4대 실무 카드 2개뿐)
     · document.documentElement.scrollHeight <= window.innerHeight + 1 (전 기종 스크롤 0)
       · window.scrollTo(0, 400) 시도 후에도 scrollY 0 (스크롤 잠김)
     · 가로 넘침 0px · 콘솔/페이지/네트워크 오류 0
     · .app.is-home-fit 100dvh 고정 · 히어로 flex 1 1 auto · min-height 180px (휴대폰 ≤699px)
     · 4대 실무 카드 4장 전부 bottom <= tabbar.top (가림·잘림 0 · 카드 이름 순서 유지)
     · 히어로 사진 7장 cover + 사진별 초점(--hpos-m) · 위쪽 천장만 크롭 · 머리/손/허리 안전(v37 기준)
     · 슬라이드 자동 순환 중 히어로 높이 흔들림 0px
     · 데스크톱 1280×800: 히어로 420px · 4대 카드 1×4 한 줄 · 실시간 톡 0 · 하단 공간 정돈
     · 하단 탭바 '실시간톡' 클릭 → #/live 실시간 톡 정상 열림(#liveList·#liveForm·#liveInput · is-home-fit 해제)
       → 메시지 전송·표시 → 홈으로 돌아오면 탭바 배지 갱신 + 다시 is-home-fit 100dvh
     · 다른 화면(#/menu)에서는 is-home-fit 없음 · 스크롤 여유(padding-bottom 96+px) 그대로
  C. 스크린샷: v38-360x640.png · v38-390x844-light.png · v38-390x844-dark.png · v38-393x852.png
       · v38-412x915.png · v38-430x932.png · v38-desktop.png (+ v38-360x780.png · v38-live-390x844.png
       · v38-hero-strip-360.png · v38-hero-strip-390.png)

사용: python3 scripts/verify-v38.py http://127.0.0.1:3472 /workspace/downloads/group-portal-v38
"""
import importlib.util
import json
import os
import sys
import urllib.request

os.environ.setdefault("LD_LIBRARY_PATH",
                      "/workspace/.tooling/sysroot/usr/lib/x86_64-linux-gnu:/workspace/.tooling/sysroot/lib/x86_64-linux-gnu")
from playwright.sync_api import sync_playwright

BASE = sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:3472"
OUT = sys.argv[2] if len(sys.argv) > 2 else "/workspace/downloads/group-portal-v38"
HERE = os.path.dirname(os.path.abspath(__file__))

spec = importlib.util.spec_from_file_location("verify_v34", os.path.join(HERE, "verify-v34.py"))
v34 = importlib.util.module_from_spec(spec)
spec.loader.exec_module(v34)
v34.BASE = BASE
v34.OUT = OUT

problems = v34.problems
fail = v34.fail
note = v34.note
okmsg = v34.okmsg
go = v34.go

SW = "htss-portal-v38"

# 사진별 안전 구간 — v37 에서 원본 세로(0~1)를 직접 확인해 잰 값 그대로.
SAFE_M = [
    {"head": 0.485, "keep": 0.860},  # 0 team-portrait
    {"head": 0.355, "keep": 0.760},  # 1 couple-portrait
    {"head": 0.415, "keep": 0.800},  # 2 scanner-portrait
    {"head": 0.415, "keep": 0.990},  # 3 lobby-portrait
    {"head": 0.215, "keep": 0.760},  # 4 lobby2-portrait
    {"head": 0.255, "keep": 0.660},  # 5 lobby3-portrait
    {"head": 0.315, "keep": 0.710},  # 6 lobby4-portrait
]
SAFE_D = [
    {"head": 0.180, "keep": 0.890},  # 0 team
    {"head": 0.110, "keep": 0.840},  # 1 couple
    {"head": 0.210, "keep": 0.820},  # 2 scanner
    {"head": 0.415, "keep": 0.580},  # 3 lobby-portrait
    {"head": 0.080, "keep": 0.600},  # 4 lobby2
    {"head": 0.120, "keep": 0.660},  # 5 lobby3
    {"head": 0.090, "keep": 0.660},  # 6 lobby4
]

HOME_FACTS = """() => {
  const q = s => document.querySelector(s);
  const R = e => { if (!e) return null; const b = e.getBoundingClientRect();
    return { l: +b.left.toFixed(2), t: +b.top.toFixed(2), r: +b.right.toFixed(2), b: +b.bottom.toFixed(2), w: +b.width.toFixed(2), h: +b.height.toFixed(2) }; };
  const app = q('#app'), view = q('#view'), page = q('.page.home'), hero = q('.home-hero.bleed'), sc = q('.home-shortcuts'), tb = q('.tabbar'), ab = q('#appbar');
  const de = document.documentElement, body = document.body;
  const abr = ab ? ab.getBoundingClientRect() : null, tbr = tb ? tb.getBoundingClientRect() : null;
  const cards = [...document.querySelectorAll('#homeShortcuts .hsc-card')].map(e => {
    const b = e.getBoundingClientRect();
    return { name: (e.querySelector('.hsc-t') || {}).textContent || '',
      top: +b.top.toFixed(2), bottom: +b.bottom.toFixed(2), left: +b.left.toFixed(2), right: +b.right.toFixed(2),
      w: +b.width.toFixed(2), h: +b.height.toFixed(2),
      full: !!abr && !!tbr && b.top >= abr.bottom - 0.5 && b.bottom <= tbr.top + 0.5 && b.height > 20,
      gapToTabbar: tbr ? +(tbr.top - b.bottom).toFixed(2) : null };
  });
  const liveDom = view ? view.querySelectorAll('#homeLive, .home-live, .livechat, #liveList, #liveForm, #liveInput, #liveCount, [aria-label="실시간 현장 톡"]').length : -1;
  // 탭바 밖에서 보이는 '실시간 톡' 텍스트를 전부 찾는다 (탭바 버튼 라벨 1개만 허용).
  const hits = []; const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); let n;
  while ((n = w.nextNode())) {
    const t = (n.nodeValue || '').replace(/\\s+/g, ' ').trim();
    if (!/실시간\\s*톡/.test(t)) continue;
    const el = n.parentElement; if (!el) continue;
    const cs = getComputedStyle(el); const r = el.getBoundingClientRect();
    const vis = cs.display !== 'none' && cs.visibility !== 'hidden' && parseFloat(cs.opacity) > 0 && r.width > 0 && r.height > 0;
    if (vis) hits.push({ t: t.slice(0, 40), inNav: !!el.closest('#nav, .tabbar'), cls: typeof el.className === 'string' ? el.className : '' });
  }
  const navTabs = [...document.querySelectorAll('#nav .tab-item')].map(e => ({ href: e.getAttribute('href'), lb: (e.querySelector('.tab-lb') || {}).textContent || '', active: e.classList.contains('active') }));
  const heroCS = hero ? getComputedStyle(hero) : null, viewCS = view ? getComputedStyle(view) : null, appCS = app ? getComputedStyle(app) : null;
  const act = hero ? hero.querySelector('.hero-slide.is-active') : null;
  return {
    vw: innerWidth, vh: innerHeight, dpr: devicePixelRatio,
    appClass: app ? app.className : '', appH: app ? +app.getBoundingClientRect().height.toFixed(2) : 0,
    appOverflow: appCS ? appCS.overflowY : '',
    viewOverflow: viewCS ? viewCS.overflowY : '', viewPadBottom: viewCS ? viewCS.paddingBottom : '', viewPadTop: viewCS ? viewCS.paddingTop : '',
    viewCls: view ? view.className : '',
    docSH: de.scrollHeight, docSW: de.scrollWidth, bodySH: body.scrollHeight, bodySW: body.scrollWidth,
    scrollY: window.scrollY,
    ab: R(ab), view: R(view), page: R(page), hero: R(hero), sc: R(sc), tb: R(tb),
    heroStyle: heroCS ? { flexGrow: heroCS.flexGrow, flexShrink: heroCS.flexShrink, flexBasis: heroCS.flexBasis, height: heroCS.height, minHeight: heroCS.minHeight } : null,
    pageStyle: page ? { flexGrow: getComputedStyle(page).flexGrow, minHeight: getComputedStyle(page).minHeight, display: getComputedStyle(page).display, overflowY: getComputedStyle(page).overflowY } : null,
    cards, liveDom, liveHits: hits, navTabs,
    heroImgs: hero ? hero.querySelectorAll('.hero-slide').length : 0,
    blurLayers: document.querySelectorAll('.home-hero-bg').length,
    activeImg: act ? { src: (act.currentSrc || act.src).split('/').pop(), pos: getComputedStyle(act).objectPosition, fit: getComputedStyle(act).objectFit, filter: getComputedStyle(act).filter, mask: getComputedStyle(act).webkitMaskImage || getComputedStyle(act).maskImage || 'none' } : null,
    viewTextLive: /실시간\\s*톡/.test(view ? view.textContent || '' : ''),
    pageChildren: page ? [...page.children].map(e => e.id || (typeof e.className === 'string' ? e.className : e.tagName)) : [],
    tabBadge: (() => { const b = q('#tabLiveBadge'); return b ? { text: b.textContent, hidden: b.hidden } : null; })(),
    liveText: (() => { const l = view ? view.querySelector('.ptitle') : null; return l ? l.textContent.trim() : ''; })(),
  };
}"""

SLIDE_FACTS = """(i) => {
  const hero = document.querySelector('.home-hero.bleed');
  const hr = hero.getBoundingClientRect();
  const imgs = [...document.querySelectorAll('.home-hero .hero-slide')];
  imgs.forEach((x, k) => { x.classList.toggle('is-active', k === i); x.classList.remove('is-prev'); });
  const im = imgs[i];
  try { if (typeof heroFit === 'function') heroFit(im); } catch (e) {}
  const cs = getComputedStyle(im);
  const nw = im.naturalWidth, nh = im.naturalHeight;
  if (!nw || !nh) return { i, error: 'not loaded' };
  const scale = Math.max(hr.width / nw, hr.height / nh);
  const drawW = nw * scale, drawH = nh * scale;
  const parts = cs.objectPosition.split(' ').map(v => parseFloat(v) / 100);
  const px = isNaN(parts[0]) ? 0.5 : parts[0], py = isNaN(parts[1]) ? 0.5 : parts[1];
  const cropL = (drawW - hr.width) * px / scale, cropR = (drawW - hr.width) * (1 - px) / scale;
  const cropT = (drawH - hr.height) * py / scale, cropB = (drawH - hr.height) * (1 - py) / scale;
  return { i, src: (im.currentSrc || im.src).split('/').pop(), nat: [nw, nh], boxW: hr.width, boxH: hr.height,
    fit: cs.objectFit, pos: cs.objectPosition, hposM: im.style.getPropertyValue('--hpos-m'), hposD: im.style.getPropertyValue('--hpos-d'),
    autoPos: im.style.objectPosition || '', scale, drawW, drawH, cropL, cropR, cropT, cropB,
    visibleFrac: hr.height / drawH,
    cropTopFrac: cropT / nh, cropBottomFrac: cropB / nh, viewTopFrac: cropT / nh, viewBottomFrac: 1 - cropB / nh,
    mask: cs.webkitMaskImage || cs.maskImage || 'none', filter: cs.filter };
}"""

LIVE_FACTS = """() => {
  const q = s => document.querySelector(s);
  const view = q('#view'), app = q('#app');
  const list = q('#liveList'), form = q('#liveForm'), input = q('#liveInput'), send = q('#liveSend');
  const cs = app ? getComputedStyle(app) : null;
  return {
    hash: location.hash,
    isHomeView: !!(view && view.classList.contains('is-home')),
    appClass: app ? app.className : '', appOverflow: cs ? cs.overflowY : '',
    hasList: !!list, hasForm: !!form, hasInput: !!input, hasSend: !!send,
    inputVisible: !!(input && input.getBoundingClientRect().width > 40 && input.getBoundingClientRect().height > 10),
    title: (q('#view .ptitle') || {}).textContent ? q('#view .ptitle').textContent.trim() : '',
    docTitle: document.title,
    liveDom: document.querySelectorAll('#view #liveList, #view .livechat').length,
    viewPadBottom: view ? getComputedStyle(view).paddingBottom : '',
    docSH: document.documentElement.scrollHeight, vh: innerHeight,
    items: list ? [...list.querySelectorAll('.lc-item')].map(e => ({ id: e.getAttribute('data-id'), txt: (e.querySelector('.lc-txt') || {}).textContent || '' })) : [],
  };
}"""


def check_sw():
    try:
        sw = urllib.request.urlopen(BASE + "/sw.js", timeout=15).read().decode("utf-8", "replace")
        if SW not in sw:
            fail("sw.js", f"{SW} 캐시 이름이 아닙니다")
        elif "htss-portal-v37" in sw:
            fail("sw.js", "이전 캐시 이름 v37 이 남아 있습니다")
        else:
            okmsg(f"/sw.js 캐시 {SW}")
    except Exception as ex:
        fail("sw.js", "확인 실패: " + str(ex))


def check_home(page, where, vw, vh, is_mobile, theme):
    f = page.evaluate(HOME_FACTS)
    if not f or f["hero"] is None:
        fail(where, "홈 화면 측정 실패 (히어로 없음)")
        return None
    over = max(f["docSW"], f["bodySW"]) - f["vw"]
    sh_gap = f["docSH"] - f["vh"]

    # 1) 한 화면 맞춤
    if "is-home-fit" not in f["appClass"]:
        fail(where, f"#app 에 is-home-fit 클래스가 없습니다: '{f['appClass']}'")
    if "is-home" not in f["viewCls"]:
        fail(where, f"#view 에 is-home 클래스가 없습니다: '{f['viewCls']}'")
    if is_mobile:
        if abs(f["appH"] - f["vh"]) > 1:
            fail(where, f"#app 높이 {f['appH']}px != 뷰포트 {f['vh']}px (100dvh 고정 아님)")
        if f["appOverflow"] != "hidden":
            fail(where, f"모바일 홈 #app overflow-y '{f['appOverflow']}' != hidden")
    if sh_gap > 1:
        fail(where, f"문서 세로 스크롤 발생: scrollHeight {f['docSH']} > innerHeight {f['vh']} (+{sh_gap}px)")
    if over > 0.5:
        fail(where, f"가로 넘침 {over:.1f}px (scrollWidth {max(f['docSW'], f['bodySW'])} > vw {f['vw']})")
    # 실제로 스크롤을 시도해도 움직이지 않아야 한다 (모바일 홈).
    if is_mobile:
        page.evaluate("() => window.scrollTo(0, 400)")
        page.wait_for_timeout(120)
        sy = page.evaluate("() => window.scrollY")
        page.evaluate("() => window.scrollTo(0, 0)")
        if sy > 1:
            fail(where, f"홈에서 스크롤이 움직였습니다: scrollY {sy}px")
        f["scrollTry"] = sy

    # 2) 실시간 톡 미리보기 완전 제거 — 탭바 버튼만
    if f["liveDom"] != 0:
        fail(where, f"홈 #view 안에 실시간 톡 카드/미리보기 DOM 이 {f['liveDom']}개 남아 있습니다")
    if f["viewTextLive"]:
        fail(where, "홈 #view 텍스트에 '실시간 톡' 문구가 남아 있습니다")
    out_hits = [h for h in f["liveHits"] if not h["inNav"]]
    nav_hits = [h for h in f["liveHits"] if h["inNav"]]
    if out_hits:
        fail(where, f"탭바 밖 화면에 '실시간 톡' 텍스트가 보입니다: {out_hits[:3]}")
    if len(f["liveHits"]) != 1 or len(nav_hits) != 1:
        fail(where, f"'실시간 톡' 텍스트는 하단 탭바 버튼 1개뿐이어야 합니다: 전체 {f['liveHits']}")
    want_tabs = [("#/", "홈"), ("#/live", "실시간톡"), ("#/menu", "전체메뉴")]
    got_tabs = [(t["href"], t["lb"]) for t in f["navTabs"]]
    if got_tabs != want_tabs:
        fail(where, f"하단 탭바가 홈·실시간톡·전체메뉴 3개가 아닙니다: {got_tabs}")
    if f["pageChildren"] != ["home-hero bleed", "homeShortcuts"]:
        fail(where, f"홈 구성이 히어로 + 4대 실무 카드 2개가 아닙니다: {f['pageChildren']}")

    # 3) 4대 실무 카드 4장 — 탭바 위에 완전히
    names = [c["name"] for c in f["cards"]]
    want = ["산안위 개선제안", "위험성평가 의견청취", "모바일 TBM", "안전지킴이"]
    if names != want:
        fail(where, f"4대 실무 카드가 다릅니다: {names}")
    for c in f["cards"]:
        if not c["full"]:
            fail(where, f"'{c['name']}' 카드가 탭바 위에 완전히 보이지 않습니다: top {c['top']:.1f} bottom {c['bottom']:.1f} (탭바 top {f['tb']['t']:.1f})")
    lowest = max(c["bottom"] for c in f["cards"]) if f["cards"] else 0
    if lowest > f["tb"]["t"] + 0.5:
        fail(where, f"4대 카드 최하단 {lowest:.1f}px > 탭바 top {f['tb']['t']:.1f}px")

    # 4) 히어로 자동 높이
    h = f["hero"]
    if f["heroImgs"] != 7:
        fail(where, f"홈 히어로 사진이 7장이 아닙니다: {f['heroImgs']}")
    if f["blurLayers"] != 0:
        fail(where, f"블러 배경 레이어 .home-hero-bg 가 {f['blurLayers']}개 있습니다")
    if is_mobile:
        if abs(h["w"] - vw) > 1:
            fail(where, f"히어로 폭 {h['w']:.1f}px != 뷰포트 {vw}px (좌우 꽉 참 아님)")
    else:
        if abs(h["w"] - f["view"]["w"]) > 1 or abs(h["l"] - f["view"]["l"]) > 1:
            fail(where, f"데스크톱 히어로 {h['w']:.1f}px@{h['l']:.1f} 가 본문 폭 {f['view']['w']:.1f}px@{f['view']['l']:.1f} 와 어긋납니다")
    if is_mobile:
        if f["heroStyle"]["flexGrow"] != "1":
            fail(where, f"모바일 히어로 flex-grow '{f['heroStyle']['flexGrow']}' != 1 (남는 높이 자동 채움 아님)")
        if f["heroStyle"]["minHeight"] != "180px":
            fail(where, f"모바일 히어로 min-height '{f['heroStyle']['minHeight']}' != 180px")
        if h["h"] < 180 - 0.5:
            fail(where, f"히어로 높이 {h['h']:.1f}px < 최소 180px")
        if h["h"] >= 999:
            fail(where, f"히어로 높이 {h['h']:.1f}px — 고정 높이가 해제되지 않았습니다")
        # 히어로는 헤더 바로 아래에서 4대 카드 위까지 빈틈없이 이어져야 한다.
        if abs(h["t"] - f["ab"]["b"]) > 1.5 and abs(h["t"] - f["view"]["t"]) > 1.5:
            fail(where, f"히어로 top {h['t']:.1f}px 이 헤더 아래({f['ab']['b']:.1f})/본문 top({f['view']['t']:.1f})과 어긋납니다")
        if abs(h["b"] - f["sc"]["t"]) > 1.5:
            fail(where, f"히어로 bottom {h['b']:.1f}px 과 4대 카드 영역 top {f['sc']['t']:.1f}px 사이에 틈이 있습니다")
        # 화면이 클수록 히어로가 커진다(기종별 자동 높이).
    else:
        if abs(h["h"] - 420) > 0.5:
            fail(where, f"데스크톱 히어로 높이 {h['h']:.1f}px != 420px")
        # 데스크톱 4대 카드 1×4 한 줄
        ys = sorted({round(c["top"]) for c in f["cards"]})
        if len(ys) != 1:
            fail(where, f"데스크톱 4대 카드가 한 줄이 아닙니다: tops {ys}")
        if f["page"]["b"] > f["tb"]["t"] + 0.5:
            fail(where, f"데스크톱 홈 콘텐츠({f['page']['b']:.1f})가 하단 탭바({f['tb']['t']:.1f})에 겹칩니다")
    ai = f["activeImg"]
    if not ai or ai["fit"] != "cover":
        fail(where, f"히어로 object-fit '{ai and ai['fit']}' != cover")
    elif ai["filter"] not in ("none", "") or ai["mask"] not in ("none", ""):
        fail(where, f"히어로 사진에 필터/마스크가 남아 있습니다: filter={ai['filter']} mask={ai['mask']}")

    note(f"{where}: app {f['appH']:.0f}px(is-home-fit) · docSH {f['docSH']} / vh {f['vh']} (Δ{sh_gap:+d}) · 가로넘침 {over:.1f}px · "
         f"히어로 {h['w']:.0f}×{h['h']:.1f}px(flex {f['heroStyle']['flexGrow']} · min {f['heroStyle']['minHeight']}) · "
         f"카드 최하단 {lowest:.1f} ≤ 탭바 top {f['tb']['t']:.1f} (여유 {f['tb']['t'] - lowest:.1f}px) · "
         f"실시간톡 DOM {f['liveDom']} · 텍스트 {len(f['liveHits'])}개(탭바 {len(nav_hits)}) · 탭바 {got_tabs} · 홈자식 {f['pageChildren']}")
    okmsg(f"{where}: 한 화면 맞춤 — scrollHeight {f['docSH']} <= innerHeight {f['vh']}+1 · 스크롤 0 · 가로 넘침 {over:.1f}px · "
          f"4대 카드 4장 탭바 위 완전히(여유 {f['tb']['t'] - lowest:.1f}px) · 실시간 톡 미리보기 0")
    return {"where": where, "vw": vw, "vh": vh, "theme": theme, "mobile": is_mobile,
            "appH": f["appH"], "docSH": f["docSH"], "vh_px": f["vh"], "over": round(over, 2),
            "heroH": round(h["h"], 1), "heroTop": round(h["t"], 1), "heroBottom": round(h["b"], 1),
            "cardLowest": round(lowest, 1), "tabbarTop": round(f["tb"]["t"], 1),
            "cardGap": round(f["tb"]["t"] - lowest, 1), "liveDom": f["liveDom"], "liveHits": len(f["liveHits"]),
            "liveTabHits": len(nav_hits), "scrollTry": f.get("scrollTry"), "pageChildren": f["pageChildren"],
            "cards": [{"name": c["name"], "top": round(c["top"], 1), "bottom": round(c["bottom"], 1), "h": round(c["h"], 1)} for c in f["cards"]]}


def check_hero_slides(page, where, is_mobile, strip=None):
    rows = []
    safe = SAFE_M if is_mobile else SAFE_D
    for i in range(7):
        c = page.evaluate(SLIDE_FACTS, i)
        if c.get("error"):
            fail(where, f"히어로 {i + 1}번째 사진 로드 실패")
            continue
        if c["fit"] != "cover":
            fail(where, f"히어로 {i + 1}번째({c['src']}) object-fit {c['fit']} != cover")
        if c["mask"] not in ("none", "") or c["filter"] not in ("none", ""):
            fail(where, f"히어로 {i + 1}번째({c['src']}) 마스크/필터가 남아 있습니다")
        if abs(c["cropL"]) > 0.75 or abs(c["cropR"]) > 0.75:
            fail(where, f"히어로 {i + 1}번째({c['src']}) 좌우가 잘렸습니다: L {c['cropL']:.1f} R {c['cropR']:.1f}px")
        if c["cropTopFrac"] < 0.05:
            fail(where, f"히어로 {i + 1}번째({c['src']}) 위쪽 천장이 잘리지 않았습니다: top crop {c['cropTopFrac'] * 100:.1f}%")
        s = safe[i]
        margin = s["head"] - c["viewTopFrac"]
        if margin < 0.005:
            fail(where, f"히어로 {i + 1}번째({c['src']}) 머리 위 여유 부족: 보이는 시작 {c['viewTopFrac'] * 100:.1f}% vs 머리 {s['head'] * 100:.1f}% (여유 {margin * 100:.2f}%p)")
        # v38: 히어로가 낮은 소형 화면에서는 머리 보호를 위해 세로 초점을 자동으로 위로 당긴다(heroFit).
        #      머리(head)와 아래(keep)를 동시에 담을 수 있는 높이면 둘 다 지켜야 하고,
        #      물리적으로 둘 다 담을 수 없을 때는 머리 안전을 우선하고 아래(손·무릎) 일부 잘림을 허용한다.
        f = c["visibleFrac"]
        feasible_both = f >= (s["keep"] - s["head"] + 0.01)
        keep_ok = c["viewBottomFrac"] >= s["keep"] - 0.001
        shifted = bool(c["autoPos"])
        short_note = ""
        if not keep_ok:
            if feasible_both:
                fail(where, f"히어로 {i + 1}번째({c['src']}) 아래가 잘렸습니다: 보이는 끝 {c['viewBottomFrac'] * 100:.1f}% < 필요한 {s['keep'] * 100:.1f}% (보이는 세로 {f * 100:.1f}% ≥ 필요 {(s['keep'] - s['head'] + 0.01) * 100:.1f}% — 둘 다 담을 수 있는데 잘렸습니다)")
            elif not shifted:
                fail(where, f"히어로 {i + 1}번째({c['src']}) 낮은 히어로({c['boxH']:.0f}px · 보이는 세로 {f * 100:.1f}%)인데 자동 초점 보정이 없습니다")
            elif c["viewBottomFrac"] < s["head"] + 0.25:
                fail(where, f"히어로 {i + 1}번째({c['src']}) 아래가 너무 많이 잘렸습니다: 보이는 끝 {c['viewBottomFrac'] * 100:.1f}% < 머리+25%p")
            else:
                short_note = f" · 짧은 화면 자동 초점(아래 {(1 - c['viewBottomFrac']) * 100:.1f}% 크롭)"
        rows.append(f"{c['src']} {c['nat'][0]}×{c['nat'][1]} pos {c['pos']}{'[자동보정]' if shifted else ''} box {c['boxW']:.0f}×{c['boxH']:.0f} view {c['viewTopFrac'] * 100:.1f}~{c['viewBottomFrac'] * 100:.1f}% (머리여유 {margin * 100:.1f}%p · 보임 {f * 100:.1f}%){short_note}")
        if strip:
            page.wait_for_timeout(90)
            page.locator(".home-hero.bleed").screenshot(path=os.path.join(OUT, f"{strip}-slide{i}.png"))
    note(f"{where}: 히어로 7장 안전 — " + " / ".join(rows))
    okmsg(f"{where}: 히어로 7장 모두 cover·천장만 크롭·머리/손/허리 안전 (좌우 잘림 0) · 블러 0")


def check_hero_stability(page, where, dur=10200):
    page.evaluate("() => { stopHeroSlides(); startHeroSlides(); }")
    page.wait_for_timeout(250)
    base_h = page.evaluate("() => document.querySelector('.home-hero.bleed').getBoundingClientRect().height")
    page.evaluate("""(ms) => {
      const hero = document.querySelector('.home-hero.bleed');
      const rec = window.__hv38 = { hs: [], seen: [], started: performance.now(), done: false };
      const imgs = [...document.querySelectorAll('.home-hero .hero-slide')];
      const tick = () => {
        const t = performance.now() - rec.started;
        rec.hs.push(Math.round(hero.getBoundingClientRect().height * 10) / 10);
        const ai = imgs.findIndex(s => s.classList.contains('is-active'));
        if (rec.seen[rec.seen.length - 1] !== ai) rec.seen.push(ai);
        if (t < ms) requestAnimationFrame(tick); else rec.done = true;
      };
      requestAnimationFrame(tick);
    }""", dur)
    page.wait_for_function("() => window.__hv38 && window.__hv38.done", timeout=dur + 15000)
    r = page.evaluate("() => { const x = window.__hv38; return { n: x.hs.length, min: Math.min(...x.hs), max: Math.max(...x.hs), seen: x.seen }; }")
    if abs(r["min"] - base_h) > 0.5 or abs(r["max"] - base_h) > 0.5 or r["max"] - r["min"] > 0.5:
        fail(where, f"자동 순환 중/후 히어로 높이가 흔들립니다: 시작 {base_h:.1f} · {r['min']}~{r['max']}px")
    if len(set(r["seen"])) < 2:
        fail(where, f"자동 순환이 일어나지 않았습니다: {r['seen']}")
    note(f"{where}: 자동 순환 {dur / 1000:.1f}초 · 프레임 {r['n']} · 본 사진 순서 {r['seen']} · 높이 {r['min']}~{r['max']}px (시작 {base_h:.1f})")
    okmsg(f"{where}: 자동 순환 중 히어로 높이 흔들림 0 ({r['min']}~{r['max']}px · 시작 {base_h:.1f}px)")
    # 감시 종료 후 홈 상태 복원
    page.evaluate("() => { try { stopHeroSlides(); } catch (e) {} }")
    page.wait_for_timeout(120)


def check_live_tab(page, where, is_mobile, do_send=False, shot=None):
    tab = page.locator('#nav .tab-item[href="#/live"]')
    if tab.count() != 1:
        fail(where, "하단 탭바에 실시간톡 버튼(#/live)이 없습니다")
        return
    tab.click()
    page.wait_for_timeout(850)
    f = page.evaluate(LIVE_FACTS)
    if f["hash"] != "#/live":
        fail(where, f"실시간톡 탭 클릭 후 해시 '{f['hash']}' != '#/live'")
    if f["isHomeView"]:
        fail(where, "실시간톡 화면인데 #view 에 is-home 이 남아 있습니다")
    if "is-home-fit" in f["appClass"]:
        fail(where, f"실시간톡 화면에서 한 화면 고정(is-home-fit)이 해제되지 않았습니다: '{f['appClass']}'")
    if f["appOverflow"] == "hidden":
        fail(where, "실시간톡 화면 #app overflow 가 hidden — 스크롤 불가")
    if not (f["hasList"] and f["hasForm"] and f["hasInput"] and f["hasSend"] and f["inputVisible"]):
        fail(where, f"실시간 톡 화면 요소 누락: list={f['hasList']} form={f['hasForm']} input={f['hasInput']} send={f['hasSend']} inputVisible={f['inputVisible']}")
    if f["title"] != "실시간 톡":
        fail(where, f"실시간 톡 화면 제목 '{f['title']}' != '실시간 톡'")
    if "실시간 톡" not in f["docTitle"]:
        fail(where, f"문서 제목 '{f['docTitle']}' 에 실시간 톡 없음")
    note(f"{where}: 실시간톡 탭 클릭 → hash {f['hash']} · 제목 '{f['title']}' · list/form/input 표시 · "
         f"#app '{f['appClass']}' overflow {f['appOverflow']} · 메시지 {len(f['items'])}개 · 본문 패딩 {f['viewPadBottom']}")
    okmsg(f"{where}: 하단 탭바 '실시간톡' 클릭 → #/live 실시간 톡 정상 열림 (한 화면 고정 해제 · 입력/목록 그대로)")

    if shot:
        page.evaluate("() => { const t = document.querySelector('#toast'); if (t) t.classList.remove('on'); }")
        page.wait_for_timeout(200)
        page.screenshot(path=os.path.join(OUT, shot))
        okmsg(f"실시간톡 화면 스크린샷 저장: {shot}")

    if do_send:
        msg = "v38 한 화면 맞춤 검증 메시지"
        page.fill("#liveInput", msg)
        page.click("#liveSend")
        page.wait_for_timeout(900)
        f2 = page.evaluate(LIVE_FACTS)
        hit = [it for it in f2["items"] if msg in it["txt"]]
        if not hit:
            fail(where, f"실시간 톡 메시지 전송 후 목록에 보이지 않습니다: {f2['items'][-2:]}")
        else:
            okmsg(f"{where}: 실시간 톡 메시지 전송·표시 OK (id {hit[-1]['id']})")
            # 홈으로 돌아와 하단 탭바 배지가 갱신되는지 (홈에는 #liveList 가 없어도 배지는 유지)
            go(page, "#/", 800)
            page.wait_for_timeout(900)
            badge = page.evaluate("() => { const b = document.querySelector('#tabLiveBadge'); return b ? { t: (b.textContent || '').trim(), hidden: b.hidden } : null; }")
            if not badge or badge["hidden"] or badge["t"] in ("", "0"):
                fail(where, f"홈에서 실시간톡 탭 배지가 갱신되지 않았습니다: {badge}")
            else:
                okmsg(f"{where}: 홈에서 실시간톡 탭 배지 '{badge['t']}' 표시 (홈에 미리보기 카드 없이도 배지 유지)")
            # 검증 메시지 정리
            try:
                mid = hit[-1]["id"]
                page.evaluate("(id) => fetch('/api/live-comments/' + id, { method: 'DELETE' })", mid)
                page.wait_for_timeout(400)
                go(page, "#/live", 600)
                page.wait_for_timeout(300)
                f3 = page.evaluate(LIVE_FACTS)
                if any(it["id"] == mid for it in f3["items"]):
                    note(f"{where}: 검증 메시지 삭제가 아직 반영되지 않았습니다(무시)")
            except Exception as ex:
                note(f"{where}: 검증 메시지 정리 실패(무시): {str(ex)[:80]}")

    # 홈 복귀 → 한 화면 맞춤 복원
    go(page, "#/", 800)
    page.wait_for_timeout(350)
    back = page.evaluate("""() => {
      const app = document.querySelector('#app'), view = document.querySelector('#view');
      return { cls: app.className, viewCls: view.className, hash: location.hash,
               h: app.getBoundingClientRect().height, vh: innerHeight,
               docSH: document.documentElement.scrollHeight,
               heroH: (document.querySelector('.home-hero.bleed') || { getBoundingClientRect: () => ({ height: 0 }) }).getBoundingClientRect().height };
    }""")
    if "is-home-fit" not in back["cls"] or "is-home" not in back["viewCls"]:
        fail(where, f"홈 복귀 후 is-home-fit 이 복원되지 않았습니다: {back}")
    if is_mobile and (abs(back["h"] - back["vh"]) > 1 or back["docSH"] > back["vh"] + 1):
        fail(where, f"홈 복귀 후 한 화면 맞춤 이상: appH {back['h']} vh {back['vh']} docSH {back['docSH']}")
    okmsg(f"{where}: 홈 복귀 → is-home-fit 복원 · app {back['h']:.0f}px / vh {back['vh']} · docSH {back['docSH']} · 히어로 {back['heroH']:.1f}px")


def check_menu_route(page, where, is_mobile):
    go(page, "#/menu", 650)
    f = page.evaluate("""() => {
      const app = document.querySelector('#app'), view = document.querySelector('#view');
      return { appCls: app.className, viewCls: view.className, appOverflow: getComputedStyle(app).overflowY,
               appH: app.getBoundingClientRect().height, vh: innerHeight,
               padBottom: getComputedStyle(view).paddingBottom, docSH: document.documentElement.scrollHeight,
               title: (document.querySelector('#view .ptitle') || {}).textContent || document.title };
    }""")
    if "is-home-fit" in f["appCls"]:
        fail(where, f"#/menu 에서 is-home-fit 이 해제되지 않았습니다: '{f['appCls']}'")
    if "is-home" in f["viewCls"]:
        fail(where, f"#/menu 에서 #view is-home 이 남아 있습니다")
    if f["appOverflow"] == "hidden":
        fail(where, "#/menu 에서 #app overflow hidden — 스크롤 불가")
    pad = float(str(f["padBottom"]).replace("px", "") or 0)
    if pad < 90:
        fail(where, f"#/menu #view padding-bottom {f['padBottom']} < 90px (탭바에 가림)")
    note(f"{where}: #/menu — app '{f['appCls']}' overflow {f['appOverflow']} · view padding-bottom {f['padBottom']} · docSH {f['docSH']} / vh {f['vh']}")
    okmsg(f"{where}: 다른 화면(#/menu) 영향 0 — 한 화면 고정 없음 · 스크롤 여유 {f['padBottom']} 그대로")
    go(page, "#/", 750)


def make_strip(prefix, out_name):
    try:
        from PIL import Image
        ims = [Image.open(os.path.join(OUT, f"{prefix}-slide{i}.png")).convert("RGB") for i in range(7)]
        w = 300
        h = int(ims[0].height * w / ims[0].width)
        cols, rows = 4, 2
        sheet = Image.new("RGB", (w * cols + 10 * (cols + 1), h * rows + 10 * (rows + 1)), (243, 248, 254))
        for i, im in enumerate(ims):
            sheet.paste(im.resize((w, h)), (10 + (i % cols) * (w + 10), 10 + (i // cols) * (h + 10)))
        path = os.path.join(OUT, out_name)
        sheet.save(path)
        okmsg(f"히어로 7장 스트립 저장: {out_name} ({sheet.width}×{sheet.height})")
    except Exception as ex:
        note("스트립 생성 실패: " + str(ex))


SUMMARY = []


def run_viewport(browser, label, vw, vh, theme, is_mobile, shot=None, strip=None, strip_out=None,
                 stability=False, live_send=False, live_shot=None):
    print(f"\n=== [{label}] {vw}×{vh} {theme} ===")
    ctx = browser.new_context(viewport={"width": vw, "height": vh}, device_scale_factor=(2 if is_mobile else 1),
                              color_scheme=theme, user_agent=(v34.UA_ANDROID if is_mobile else v34.UA_DESKTOP),
                              is_mobile=is_mobile, has_touch=is_mobile, locale="ko-KR")
    page = ctx.new_page()
    watch = v34.Watch(page)
    v34.login(page, v34.ADMIN, watch)

    go(page, "#/", 750)
    page.wait_for_selector(".home-hero.bleed .hero-slide.is-active", state="visible", timeout=8000)
    page.wait_for_function("() => [...document.querySelectorAll('.home-hero .hero-slide')].every(s => s.complete && s.naturalWidth > 0)", timeout=20000)
    page.wait_for_timeout(450)
    page.evaluate("() => { try { stopHeroSlides(); } catch (e) {} }")
    page.wait_for_timeout(150)

    row = check_home(page, f"{label}", vw, vh, is_mobile, theme)
    if row:
        SUMMARY.append(row)

    if strip:
        # 슬라이드 전환 애니메이션을 끈 뒤 7장을 한 장씩 촬영해 스트립으로 만든다.
        page.evaluate("""() => { const st = document.createElement('style'); st.id = 'v38-noanim';
          st.textContent = '.home-hero .hero-slide, .home-hero .home-hero-bg { transition: none !important; }';
          document.head.appendChild(st); }""")
    check_hero_slides(page, f"hero-{label}", is_mobile, strip=strip)
    if strip:
        make_strip(strip, strip_out)

    if stability:
        check_hero_stability(page, f"stability-{label}")
        # 자동 순환 후에도 레이아웃이 그대로인지 다시 확인
        page.evaluate("() => { try { stopHeroSlides(); } catch (e) {} }")
        page.wait_for_timeout(200)
        check_home(page, f"{label}-after-autoplay", vw, vh, is_mobile, theme)

    if shot:
        page.evaluate("() => { const t = document.querySelector('#toast'); if (t) t.classList.remove('on'); }")
        go(page, "#/", 700)
        page.evaluate("() => { try { stopHeroSlides(); } catch (e) {} }")
        page.wait_for_timeout(350)
        page.screenshot(path=os.path.join(OUT, shot))
        okmsg(f"홈 스크린샷 저장: {shot}")

    check_live_tab(page, f"live-{label}", is_mobile, do_send=live_send, shot=live_shot)
    check_menu_route(page, f"menu-{label}", is_mobile)

    watch.drain(label)
    ctx.close()


def main():
    os.makedirs(OUT, exist_ok=True)
    print(f"BASE={BASE} · OUT={OUT}")
    check_sw()

    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True, args=["--no-sandbox"])
        try:
            run_viewport(browser, "360x640", 360, 640, "light", True, shot="v38-360x640.png",
                         strip="v38-m360", strip_out="v38-hero-strip-360.png", stability=True)
            run_viewport(browser, "360x780", 360, 780, "light", True, shot="v38-360x780.png")
            run_viewport(browser, "390x844-light", 390, 844, "light", True, shot="v38-390x844-light.png",
                         strip="v38-m390", strip_out="v38-hero-strip-390.png", stability=True, live_send=True,
                         live_shot="v38-live-390x844.png")
            run_viewport(browser, "390x844-dark", 390, 844, "dark", True, shot="v38-390x844-dark.png")
            run_viewport(browser, "393x852", 393, 852, "light", True, shot="v38-393x852.png")
            run_viewport(browser, "412x915", 412, 915, "light", True, shot="v38-412x915.png")
            run_viewport(browser, "430x932", 430, 932, "light", True, shot="v38-430x932.png")
            run_viewport(browser, "desktop", 1280, 800, "light", False, shot="v38-desktop.png", stability=True)
        finally:
            browser.close()

    # 실측 표
    print("\n=== 뷰포트 7종 실측 표 ===")
    print("| 뷰포트 | 테마 | #app 높이 | scrollHeight / innerHeight | 가로 넘침 | 히어로 높이 | 4대 카드 최하단 → 탭바 top (여유) | 실시간 톡 DOM/텍스트(탭바 밖) |")
    print("|---|---|---|---|---|---|---|---|")
    for r in SUMMARY:
        if r["where"].endswith("-after-autoplay"):
            continue
        print(f"| {r['vw']}×{r['vh']} | {'다크' if r['theme'] == 'dark' else '라이트'} | {r['appH']:.0f}px | "
              f"{r['docSH']} / {r['vh_px']} ({r['docSH'] - r['vh_px']:+d}) | {r['over']:.1f}px | {r['heroH']:.1f}px | "
              f"{r['cardLowest']:.1f} → {r['tabbarTop']:.1f} ({r['cardGap']:+.1f}px) | {r['liveDom']} / {r['liveHits'] - r['liveTabHits']} (탭바 {r['liveTabHits']}) |")
    try:
        with open(os.path.join(OUT, "v38-measurements.json"), "w", encoding="utf-8") as fp:
            json.dump(SUMMARY, fp, ensure_ascii=False, indent=1)
        okmsg("실측 데이터 저장: v38-measurements.json")
    except Exception as ex:
        note("실측 데이터 저장 실패: " + str(ex))

    print("\n=== 요약 ===")
    if problems:
        print(f"문 제 {len(problems)}건:")
        for x in problems:
            print("  -", x)
        sys.exit(1)
    print("전체 통과 — v38 홈 실시간 톡 미리보기 0 · 전 기종 한 화면(100dvh) 자동 맞춤 ·", SW)


if __name__ == "__main__":
    main()
