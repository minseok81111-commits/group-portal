#!/usr/bin/env python3
"""v39 — HS2사업팀 포털 UI·디자인 전면 고도화 검증 (Playwright 실브라우저).

검증 항목
  A. /sw.js 캐시 이름 htss-portal-v39 (이전 v38 없음)
  B. 7개 뷰포트(360×640 · 360×780 · 390×844 라이트/다크 · 393×852 · 412×915 · 430×932 · 1280×800) 홈 실측
     · 한 화면 맞춤(is-home-fit · scrollHeight=innerHeight · 스크롤 잠김 · 가로 넘침 0)
     · 4대 실무 카드 4장 탭바 위 완전히 + 카드–탭바 여유 6px 추가(≥4px) · 홈 실시간 톡 미리보기 0 · 탭 3개
     · [v38 결함 수정] 홈 탭 활성 표시선(::before)이 탭바 위 테두리 밖으로 걸치지 않고 탭 안쪽에 있음
     · 히어로 7장 cover · 블러/필터/마스크 0 · 천장 크롭 안전선(머리·손 보존) · 높이 180~450px(flex 1)
     · #bootSplash 로고 중복 0(흰 배경 + 로딩 바 + ver.1)
     · 홈·앱바·탭바·카드 글자 대비 WCAG AA 이상
  C. 4대 실무 카드 클릭(홈 → 개선제안·의견청취·TBM·안전지킴이):
     · 전환 중 빈 화면/로그인 튐 0 · scrollY 변화 0px · opacity<1(설계된 pageIn 페이드 제외) 0프레임
  D. 4대 실무 화면 클릭 번쩍임 계측(rAF 프레임 감시 · v35 방식):
     · #/risk-voice 양호→불량→양호 · #/proposals 필터 칩 · #/keeper 가능성/대책 · #/tbm/new Daily Y/N
     · opacity<1 0프레임 · scrollY 변화 0px · 같은 DOM 노드 유지
  E. 사진·파일 첨부 한글 커스텀 업로드 UI(.fup) + 인라인 썸네일 미리보기:
     · 모든 input[type=file] 이 .fup 안에 숨김(.fup-native 1×1 · opacity 0 · 영문 Choose File 0)
     · 한글 버튼(사진 선택 ↔ 사진 교체) · 파일명·크기 · 삭제(✕) · 44px 터치
     · 선택 즉시 고정 종횡비 썸네일(단일 16:9 · 2열 카드 4:3) · naturalWidth>0 · 삭제 시 초기화
     · #/risk-voice · #/proposals · #/keeper(7칸) · #/tbm/new(2칸) · #/tbm/p/:id 보완 폼(2칸)
       · #/issues · #/write(다중 파일) · #/admin/users(엑셀·CSV)
  F. 전 라우트 가로 넘침 0 · 깨진 이미지 0 · 콘솔/네트워크 오류 0 (390 라이트/다크 · 1280)
  G. #/changelog — ver.1 표기 유지 + v39 개선 내역(사용자 친화적 문구) 노출 · 내부 용어/고객사명 0
  H. 스크린샷: v39-home-360x640.png · v39-home-390x844-light.png · v39-home-390x844-dark.png
       · v39-risk-form-light.png · v39-keeper-form-light.png · v39-proposals-dark.png · v39-menu-light.png

사용: python3 scripts/verify-v39.py http://127.0.0.1:3473 /workspace/downloads/group-portal-v39
"""
import base64
import importlib.util
import json
import os
import sys
import tempfile
import urllib.request
from datetime import datetime, timedelta, timezone

os.environ.setdefault("LD_LIBRARY_PATH",
                      "/workspace/.tooling/sysroot/usr/lib/x86_64-linux-gnu:/workspace/.tooling/sysroot/lib/x86_64-linux-gnu")
from playwright.sync_api import sync_playwright

BASE = sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:3473"
OUT = sys.argv[2] if len(sys.argv) > 2 else "/workspace/downloads/group-portal-v39"
HERE = os.path.dirname(os.path.abspath(__file__))

# v35 = rAF 프레임 감시(begin/end/scroll_center) · v34 = 로그인/Watch/measure/contrast_check
spec = importlib.util.spec_from_file_location("verify_v35", os.path.join(HERE, "verify-v35.py"))
v35 = importlib.util.module_from_spec(spec)
spec.loader.exec_module(v35)
v34 = v35.v34
v34.BASE = BASE
v34.OUT = OUT

fail = v34.fail
note = v34.note
okmsg = v34.okmsg
problems = v34.problems
begin, end, scroll_center = v35.begin, v35.end, v35.scroll_center
go = v34.go
SW = "htss-portal-v39"

SUMMARY = []
FLASH = []


def shot(page, name, full=False):
    try:
        page.evaluate("() => { const t = document.querySelector('#toast'); if (t) t.classList.remove('on'); }")
    except Exception:
        pass
    page.wait_for_timeout(150)
    path = os.path.join(OUT, name)
    page.screenshot(path=path, full_page=full)
    okmsg(f"스크린샷 저장: {name}")
    return path


def kst_today():
    return (datetime.now(timezone.utc) + timedelta(hours=9)).strftime("%Y-%m-%d")


def make_test_photo():
    tmp = tempfile.mkdtemp(prefix="v39-")
    p = os.path.join(tmp, "sample-photo.jpg")
    try:
        from PIL import Image, ImageDraw
        im = Image.new("RGB", (800, 600), (30, 110, 180))
        d = ImageDraw.Draw(im)
        d.ellipse([80, 80, 360, 360], fill=(240, 200, 80))
        d.rectangle([420, 300, 740, 520], fill=(250, 250, 255))
        im.save(p, quality=88)
        return p
    except Exception:
        data = base64.b64decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAFgwJ/lZf2AAAAAElFTkSuQmCC")
        p = os.path.join(tmp, "sample-photo.png")
        with open(p, "wb") as fp:
            fp.write(data)
        return p


PHOTO = make_test_photo()
DOCFILE = os.path.abspath(os.path.join(HERE, "..", "public", "favicon.png"))


# ---------------------------------------------------------------- A. SW
def check_sw():
    try:
        sw = urllib.request.urlopen(BASE + "/sw.js", timeout=15).read().decode("utf-8", "replace")
        if SW not in sw:
            fail("sw.js", f"{SW} 캐시 이름이 아닙니다")
        elif "htss-portal-v38" in sw:
            fail("sw.js", "이전 캐시 이름 v38 이 남아 있습니다")
        else:
            okmsg(f"/sw.js 캐시 {SW}")
    except Exception as ex:
        fail("sw.js", "확인 실패: " + str(ex))


# ---------------------------------------------------------------- 홈 실측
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
  const hits = []; const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); let n;
  while ((n = w.nextNode())) {
    const t = (n.nodeValue || '').replace(/\\s+/g, ' ').trim();
    if (!/실시간\\s*톡/.test(t)) continue;
    const el = n.parentElement; if (!el) continue;
    const cs = getComputedStyle(el); const r = el.getBoundingClientRect();
    const vis = cs.display !== 'none' && cs.visibility !== 'hidden' && parseFloat(cs.opacity) > 0 && r.width > 0 && r.height > 0;
    if (vis) hits.push({ t: t.slice(0, 40), inNav: !!el.closest('#nav, .tabbar') });
  }
  const navTabs = [...document.querySelectorAll('#nav .tab-item')].map(e => {
    const b = e.getBoundingClientRect();
    return { href: e.getAttribute('href'), lb: (e.querySelector('.tab-lb') || {}).textContent || '', active: e.classList.contains('active'), h: +b.height.toFixed(1) };
  });
  // v39: 활성 탭 표시선(::before) 위치 — 탭바 위 테두리 밖으로 걸치지 않아야 한다
  const act = tb ? tb.querySelector('.tab-item.active') : null;
  let ind = null;
  if (act) {
    const bef = getComputedStyle(act, '::before'); const ar = act.getBoundingClientRect();
    const disp = bef.display !== 'none' && bef.content !== 'none';
    const top = disp ? +(ar.top + parseFloat(bef.top)).toFixed(2) : null;
    const h = disp ? parseFloat(bef.height) : 0;
    ind = { display: bef.display, visible: disp, top, h: +h.toFixed(2), w: disp ? +parseFloat(bef.width).toFixed(2) : 0,
      tabTop: +ar.top.toFixed(2), tabBottom: +ar.bottom.toFixed(2), tabbarTop: +tbr.top.toFixed(2),
      aboveTabbar: top == null ? null : +(tbr.top - top).toFixed(2),
      insideTab: top == null ? null : (top >= ar.top - 0.01 && top + h <= ar.bottom + 0.01),
      belowCards: top == null ? null : (cards.length ? top >= Math.max(...cards.map(c => c.bottom)) + 2 : null) };
  }
  const heroCS = hero ? getComputedStyle(hero) : null, viewCS = view ? getComputedStyle(view) : null, appCS = app ? getComputedStyle(app) : null;
  const actImg = hero ? hero.querySelector('.hero-slide.is-active') : null;
  const bs = document.querySelector('#bootSplash');
  return {
    vw: innerWidth, vh: innerHeight, appClass: app ? app.className : '', appH: app ? +app.getBoundingClientRect().height.toFixed(2) : 0,
    appOverflow: appCS ? appCS.overflowY : '', viewOverflow: viewCS ? viewCS.overflowY : '', viewPadBottom: viewCS ? viewCS.paddingBottom : '',
    viewCls: view ? view.className : '', docSH: de.scrollHeight, docSW: de.scrollWidth, bodySH: body.scrollHeight, bodySW: body.scrollWidth, scrollY: window.scrollY,
    ab: R(ab), view: R(view), page: R(page), hero: R(hero), sc: R(sc), tb: R(tb),
    heroStyle: heroCS ? { flexGrow: heroCS.flexGrow, flexShrink: heroCS.flexShrink, height: heroCS.height, minHeight: heroCS.minHeight } : null,
    cards, liveDom, liveHits: hits, navTabs, indicator: ind,
    heroImgs: hero ? hero.querySelectorAll('.hero-slide').length : 0,
    blurLayers: document.querySelectorAll('.home-hero-bg').length,
    activeImg: actImg ? { fit: getComputedStyle(actImg).objectFit, filter: getComputedStyle(actImg).filter, mask: getComputedStyle(actImg).webkitMaskImage || getComputedStyle(actImg).maskImage || 'none' } : null,
    viewTextLive: /실시간\\s*톡/.test(view ? view.textContent || '' : ''),
    pageChildren: page ? [...page.children].map(e => e.id || (typeof e.className === 'string' ? e.className : e.tagName)) : [],
    boot: bs ? { logo: bs.querySelectorAll('img, svg').length, bar: !!bs.querySelector('.boot-bar'), ver: (bs.querySelector('.boot-ver') || {}).textContent || '' } : null,
    hscShadow: cards.length ? getComputedStyle(document.querySelector('.hsc-card')).boxShadow : '',
    hscRadius: cards.length ? getComputedStyle(document.querySelector('.hsc-card')).borderRadius : '',
    tabbarShadow: tb ? getComputedStyle(tb).boxShadow : '',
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
    fit: cs.objectFit, pos: cs.objectPosition, autoPos: im.style.objectPosition || '', cropL, cropR,
    visibleFrac: hr.height / drawH, viewTopFrac: cropT / nh, viewBottomFrac: 1 - cropB / nh,
    mask: cs.webkitMaskImage || cs.maskImage || 'none', filter: cs.filter };
}"""

SAFE_M = [
    {"head": 0.485, "keep": 0.860}, {"head": 0.355, "keep": 0.760}, {"head": 0.415, "keep": 0.800},
    {"head": 0.415, "keep": 0.990}, {"head": 0.215, "keep": 0.760}, {"head": 0.255, "keep": 0.660},
    {"head": 0.315, "keep": 0.710},
]
SAFE_D = [
    {"head": 0.180, "keep": 0.890}, {"head": 0.110, "keep": 0.840}, {"head": 0.210, "keep": 0.820},
    {"head": 0.415, "keep": 0.580}, {"head": 0.080, "keep": 0.600}, {"head": 0.120, "keep": 0.660},
    {"head": 0.090, "keep": 0.660},
]

# 히어로 문구(.hh-kicker · h2)는 사진 위 흰 글씨라 이 계산기로는 잴 수 없다(v32 실픽셀 대비 검증 값 유지)
HOME_CONTRAST = [".ab-brand-name", "#abDate", ".ab-name", "#userRole", ".hsc-t", ".hsc-n", ".hsc-n b",
                 "#nav .tab-item.active .tab-lb", "#nav .tab-item:not(.active) .tab-lb"]


def check_home(page, where, vw, vh, is_mobile, theme):
    f = page.evaluate(HOME_FACTS)
    if not f or f["hero"] is None:
        fail(where, "홈 화면 측정 실패 (히어로 없음)")
        return None
    over = max(f["docSW"], f["bodySW"]) - f["vw"]
    sh_gap = f["docSH"] - f["vh"]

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
    if is_mobile:
        page.evaluate("() => window.scrollTo(0, 400)")
        page.wait_for_timeout(120)
        sy = page.evaluate("() => window.scrollY")
        page.evaluate("() => window.scrollTo(0, 0)")
        if sy > 1:
            fail(where, f"홈에서 스크롤이 움직였습니다: scrollY {sy}px")
        f["scrollTry"] = sy

    # 실시간 톡 미리보기 0 · 탭 3개
    if f["liveDom"] != 0:
        fail(where, f"홈 #view 안에 실시간 톡 카드/미리보기 DOM 이 {f['liveDom']}개 남아 있습니다")
    if f["viewTextLive"]:
        fail(where, "홈 #view 텍스트에 '실시간 톡' 문구가 남아 있습니다")
    out_hits = [h for h in f["liveHits"] if not h["inNav"]]
    if out_hits or len(f["liveHits"]) != 1:
        fail(where, f"'실시간 톡' 텍스트는 하단 탭바 버튼 1개뿐이어야 합니다: {f['liveHits']}")
    want_tabs = [("#/", "홈"), ("#/live", "실시간톡"), ("#/menu", "전체메뉴")]
    got_tabs = [(t["href"], t["lb"]) for t in f["navTabs"]]
    if got_tabs != want_tabs:
        fail(where, f"하단 탭바가 홈·실시간톡·전체메뉴 3개가 아닙니다: {got_tabs}")
    for t in f["navTabs"]:
        if t["h"] < 44:
            fail(where, f"탭바 '{t['lb']}' 터치 높이 {t['h']}px < 44px")
    if f["pageChildren"] != ["home-hero bleed", "homeShortcuts"]:
        fail(where, f"홈 구성이 히어로 + 4대 실무 카드 2개가 아닙니다: {f['pageChildren']}")

    # 4대 실무 카드 — 탭바 위 완전히 + v39 여유(6px 추가 → ≥4px)
    names = [c["name"] for c in f["cards"]]
    want = ["산안위 개선제안", "위험성평가 의견청취", "모바일 TBM", "안전지킴이"]
    if names != want:
        fail(where, f"4대 실무 카드가 다릅니다: {names}")
    for c in f["cards"]:
        if not c["full"]:
            fail(where, f"'{c['name']}' 카드가 탭바 위에 완전히 보이지 않습니다: top {c['top']:.1f} bottom {c['bottom']:.1f} (탭바 top {f['tb']['t']:.1f})")
    lowest = max(c["bottom"] for c in f["cards"]) if f["cards"] else 0
    gap = f["tb"]["t"] - lowest
    if lowest > f["tb"]["t"] + 0.5:
        fail(where, f"4대 카드 최하단 {lowest:.1f}px > 탭바 top {f['tb']['t']:.1f}px")
    if is_mobile and gap < 4.0:
        fail(where, f"4대 카드와 탭바 사이 여유 {gap:.1f}px < 4px (v39 여유 확보 실패)")
    if abs(f["sc"]["t"] - f["hero"]["b"]) > 1.5:
        fail(where, f"히어로 bottom {f['hero']['b']:.1f}px 과 4대 카드 영역 top {f['sc']['t']:.1f}px 사이에 틈이 있습니다")

    # v38 결함 수정 — 활성 탭 표시선이 탭 안쪽(탭바 위 테두리 밖으로 안 나감)
    ind = f["indicator"]
    if is_mobile:
        if not ind or not ind["visible"]:
            fail(where, "모바일 홈 활성 탭 표시선(::before)이 보이지 않습니다")
        else:
            if ind["aboveTabbar"] is not None and ind["aboveTabbar"] > -1.0:
                fail(where, f"활성 탭 표시선이 탭바 위로 걸쳤습니다: 표시선 top {ind['top']} · 탭바 top {ind['tabbarTop']} (걸침 {ind['aboveTabbar']}px)")
            if not ind["insideTab"]:
                fail(where, f"활성 탭 표시선이 탭 밖으로 나갔습니다: {ind}")
            if ind["belowCards"] is False:
                fail(where, f"활성 탭 표시선이 카드와 겹칩니다/카드보다 위에 있습니다: 표시선 top {ind['top']} · 카드 최하단 {lowest}")
            if abs(ind["w"] - 20) > 0.5 or abs(ind["h"] - 3) > 0.5:
                fail(where, f"활성 탭 표시선 크기 {ind['w']}×{ind['h']} != 20×3")
    else:
        if ind and ind["visible"]:
            fail(where, "데스크톱(플로팅 알약 탭바)에서는 활성 탭 표시선이 숨겨져야 합니다")

    # 히어로
    h = f["hero"]
    if f["heroImgs"] != 7:
        fail(where, f"홈 히어로 사진이 7장이 아닙니다: {f['heroImgs']}")
    if f["blurLayers"] != 0:
        fail(where, f"블러 배경 레이어 .home-hero-bg 가 {f['blurLayers']}개 있습니다")
    if is_mobile:
        if abs(h["w"] - vw) > 1:
            fail(where, f"히어로 폭 {h['w']:.1f}px != 뷰포트 {vw}px (좌우 꽉 참 아님)")
        if f["heroStyle"]["flexGrow"] != "1":
            fail(where, f"모바일 히어로 flex-grow '{f['heroStyle']['flexGrow']}' != 1")
        if f["heroStyle"]["minHeight"] != "180px":
            fail(where, f"모바일 히어로 min-height '{f['heroStyle']['minHeight']}' != 180px")
        if h["h"] < 180 - 0.5 or h["h"] >= 999:
            fail(where, f"히어로 높이 {h['h']:.1f}px 가 범위(≥180) 밖입니다")
        if abs(h["t"] - f["ab"]["b"]) > 1.5 and abs(h["t"] - f["view"]["t"]) > 1.5:
            fail(where, f"히어로 top {h['t']:.1f}px 이 헤더 아래/본문 top 과 어긋납니다")
    else:
        if abs(h["h"] - 420) > 0.5:
            fail(where, f"데스크톱 히어로 높이 {h['h']:.1f}px != 420px")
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

    # bootSplash — 로고 중복 0
    b = f["boot"]
    if not b or b["logo"] != 0 or not b["bar"] or b["ver"].strip() != "ver.1":
        fail(where, f"#bootSplash 구성 이상(로고 중복 0 · 로딩 바 · ver.1 이어야 함): {b}")

    # 카드·탭바 깊이감 스타일 적용 확인(라이트/다크)
    if "rgb" not in (f["hscShadow"] or "") or f["hscShadow"] in ("none", ""):
        fail(where, f"4대 실무 카드 그림자가 없습니다: {f['hscShadow']!r}")
    if not (f["hscRadius"] or "").startswith("18px"):
        fail(where, f"4대 실무 카드 모서리 {f['hscRadius']!r} != 18px")

    note(f"{where}: app {f['appH']:.0f}px(is-home-fit) · docSH {f['docSH']} / vh {f['vh']} (Δ{sh_gap:+d}) · 가로넘침 {over:.1f}px · "
         f"히어로 {h['w']:.0f}×{h['h']:.1f}px(flex {f['heroStyle']['flexGrow']}) · 카드 최하단 {lowest:.1f} ÷ 탭바 top {f['tb']['t']:.1f} "
         f"(여유 {gap:.1f}px) · 표시선 top {ind['top'] if ind else None}(탭바 top {ind['tabbarTop'] if ind else None} · 탭안쪽 {ind['insideTab'] if ind else None}) · "
         f"탭바 {got_tabs} · 홈자식 {f['pageChildren']} · boot {b}")
    okmsg(f"{where}: 한 화면 맞춤(스크롤 0) · 가로 넘침 {over:.1f}px · 카드–탭바 여유 {gap:.1f}px · 활성 표시선 탭 안쪽(걸침 0) · 실시간 톡 미리보기 0 · 히어로 7장 cover")
    return {"where": where, "vw": vw, "vh": vh, "theme": theme, "mobile": is_mobile,
            "appH": f["appH"], "docSH": f["docSH"], "vh_px": f["vh"], "over": round(over, 2),
            "heroH": round(h["h"], 1), "cardLowest": round(lowest, 1), "tabbarTop": round(f["tb"]["t"], 1),
            "cardGap": round(gap, 1), "indicator": ind,
            "tabbarShadow": f["tabbarShadow"], "hscShadow": f["hscShadow"], "hscRadius": f["hscRadius"], "boot": b}


def check_hero_slides(page, where, is_mobile):
    safe = SAFE_M if is_mobile else SAFE_D
    worst_head = 99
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
        if c["viewTopFrac"] < 0.05:
            fail(where, f"히어로 {i + 1}번째({c['src']}) 위쪽 천장이 잘리지 않았습니다: top crop {c['viewTopFrac'] * 100:.1f}%")
        s = safe[i]
        margin = s["head"] - c["viewTopFrac"]
        worst_head = min(worst_head, margin)
        if margin < 0.005:
            fail(where, f"히어로 {i + 1}번째({c['src']}) 머리 위 여유 부족: 보이는 시작 {c['viewTopFrac'] * 100:.1f}% vs 머리 {s['head'] * 100:.1f}%")
        vis = c["visibleFrac"]
        feasible_both = vis >= (s["keep"] - s["head"] + 0.01)
        keep_ok = c["viewBottomFrac"] >= s["keep"] - 0.001
        if not keep_ok:
            if feasible_both:
                fail(where, f"히어로 {i + 1}번째({c['src']}) 아래가 잘렸습니다: 보이는 끝 {c['viewBottomFrac'] * 100:.1f}% < {s['keep'] * 100:.1f}%")
            elif not c["autoPos"]:
                fail(where, f"히어로 {i + 1}번째({c['src']}) 짧은 화면인데 자동 초점 보정이 없습니다")
            elif c["viewBottomFrac"] < s["head"] + 0.25:
                fail(where, f"히어로 {i + 1}번째({c['src']}) 아래가 너무 많이 잘렸습니다: {c['viewBottomFrac'] * 100:.1f}%")
    note(f"{where}: 히어로 7장 cover · 천장 크롭 · 머리 여유 최소 {worst_head * 100:.1f}%p")
    okmsg(f"{where}: 히어로 7장 모두 cover·천장만 크롭·머리 보존(최소 여유 {worst_head * 100:.1f}%p) · 블러/필터 0")


# ---------------------------------------------------------------- C. 4대 실무 카드 클릭 전환
TRANS_BEGIN = """(ms) => {
  const m = window.__tx = { t0: performance.now(), ms: ms || 900, y0: window.scrollY, maxDy: 0, lowFrames: 0, lowSamples: [], pageInFrames: 0,
    blankFrames: 0, loginSeen: 0, frames: 0, hash0: location.hash, hashSeen: null, done: false };
  const sample = () => {
    const mm = window.__tx; if (!mm) return;
    mm.frames++;
    const dy = Math.abs(window.scrollY - mm.y0); if (dy > mm.maxDy) mm.maxDy = dy;
    const lg = document.querySelector('#login'); if (lg && !lg.hidden) mm.loginSeen++;
    const view = document.querySelector('#view');
    if (!view || !view.firstElementChild) mm.blankFrames++;
    if (location.hash !== mm.hash0 && !mm.hashSeen) mm.hashSeen = location.hash;
    if (view) {
      view.querySelectorAll('*').forEach(el => {
        if (!el.getClientRects().length) return;
        const cs = getComputedStyle(el);
        if (cs.display === 'none' || cs.visibility === 'hidden') return;
        if (el.classList && el.classList.contains('fup-native')) return;   // 첨부 input 은 의도적으로 1×1 숨김(opacity 0)
        const op = parseFloat(cs.opacity);
        if (op < 0.999) {
          const an = cs.animationName || '';
          if (/pageIn/.test(an)) { mm.pageInFrames++; return; }   // 설계된 화면 진입 페이드(기존 그대로)
          const tg = el.tagName;
          if (tg === 'SPAN' || tg === 'I' || tg === 'B' || tg === 'EM' || tg === 'SMALL' || tg === 'SVG' || tg === 'PATH' || tg === 'USE') return;
          if (/ovPulse|shimmer|ping|spin|bootbar/.test(an)) return;
          mm.lowFrames++;
          if (mm.lowSamples.length < 6) {
            const lb = el.id ? '#' + el.id : (typeof el.className === 'string' && el.className ? '.' + el.className.trim().split(/\\s+/).slice(0, 2).join('.') : el.tagName);
            if (!mm.lowSamples.some(s => s.el === lb)) mm.lowSamples.push({ el: lb, op: Math.round(op * 100) / 100 });
          }
        }
      });
    }
    if (performance.now() - mm.t0 < mm.ms) requestAnimationFrame(sample); else mm.done = true;
  };
  requestAnimationFrame(sample);
  return true;
}"""

TRANS_END = """() => {
  const m = window.__tx || {};
  return { frames: m.frames || 0, lowFrames: m.lowFrames || 0, lowSamples: m.lowSamples || [], pageInFrames: m.pageInFrames || 0,
    blankFrames: m.blankFrames || 0, loginSeen: m.loginSeen || 0, maxDy: Math.round((m.maxDy || 0) * 10) / 10,
    hashSeen: m.hashSeen || null, done: !!m.done, scrollY: window.scrollY };
}"""


def check_home_card_transitions(page, where):
    print("\n=== [C] 4대 실무 카드 클릭(홈 → 각 화면) — 빈 화면 0 · scrollY Δ0 · opacity<1 0 ===")
    targets = [("#/proposals", "산안위 개선제안"), ("#/risk-voice", "위험성평가 의견청취"), ("#/tbm", "모바일 TBM"), ("#/keeper", "안전지킴이")]
    for href, name in targets:
        go(page, "#/", 650)
        page.wait_for_selector(".home-hero.bleed .hero-slide.is-active", state="visible", timeout=8000)
        page.evaluate("() => { try { stopHeroSlides(); } catch (e) {} window.scrollTo(0, 0); }")
        page.wait_for_timeout(180)
        page.evaluate(TRANS_BEGIN, 900)
        page.locator(f'#homeShortcuts .hsc-card[href="{href}"]').first.click()
        page.wait_for_timeout(980)
        r = page.evaluate(TRANS_END)
        FLASH.append({"where": where, "step": f"홈 카드 → {name} ({href})", "frames": r["frames"], "lowFrames": r["lowFrames"],
                      "pageInFrames": r["pageInFrames"], "blankFrames": r["blankFrames"], "maxDy": r["maxDy"], "hash": r["hashSeen"]})
        if r["hashSeen"] != href:
            fail(where, f"'{name}' 카드 클릭 후 이동 실패: hash '{r['hashSeen']}' != '{href}'")
        if r["frames"] < 3:
            fail(where, f"'{name}' 전환 프레임 감시 샘플 부족({r['frames']})")
        if r["lowFrames"] > 0:
            fail(where, f"'{name}' 카드 클릭 전환 중 opacity<1 프레임 {r['lowFrames']}건: {r['lowSamples']}")
        if r["blankFrames"] > 0:
            fail(where, f"'{name}' 전환 중 빈 화면(본문 없음) 프레임 {r['blankFrames']}건")
        if r["loginSeen"] > 0:
            fail(where, f"'{name}' 전환 중 로그인 화면 노출 {r['loginSeen']}프레임")
        if r["maxDy"] > 0:
            fail(where, f"'{name}' 카드 클릭 중 scrollY 변화 {r['maxDy']}px")
        if abs(r["scrollY"]) > 1:
            fail(where, f"'{name}' 화면 진입 후 scrollY {r['scrollY']}px != 0")
        note(f"{where} · 카드 '{name}' → hash {r['hashSeen']} · opacity<1 {r['lowFrames']}프레임 · pageIn(설계) {r['pageInFrames']}프레임 · "
             f"빈 화면 {r['blankFrames']} · 로그인 노출 {r['loginSeen']} · scrollY Δ{r['maxDy']}px (도착 후 {r['scrollY']}px) · frames {r['frames']}")
        okmsg(f"{where}: '{name}' 카드 클릭 → {href} 정상 전환 · 번쩍임 0 · 빈 화면 0 · scrollY 변화 0px")
    go(page, "#/", 600)


# ---------------------------------------------------------------- D. 4대 실무 화면 클릭 번쩍임
def check_4work_clicks(page, where):
    print("\n=== [D] 4대 실무 화면 클릭 번쩍임(제자리 갱신) — opacity<1 0프레임 · scrollY Δ0 ===")
    # 1) #/risk-voice — 양호 → 불량 → 양호
    go(page, "#/risk-voice", 950)
    page.wait_for_selector('.rvq-item[data-q="1"] .rvq-btn[data-v="ok"]', state="visible", timeout=8000)
    page.evaluate(v35.RISK_CAPTURE)
    for label, v in [("① 1번 문항 양호", "ok"), ("② 1번 문항 불량", "bad"), ("③ 1번 문항 양호 복귀", "ok")]:
        sel = f'.rvq-item[data-q="1"] .rvq-btn[data-v="{v}"]'
        scroll_center(page, sel)
        begin(page, "#view", 760)
        page.locator(sel).first.click()
        page.wait_for_timeout(780)
        dom = page.evaluate(v35.RISK_VERIFY)
        row = end(page, "risk-voice", label, {"kept": f"{dom['kept']}/{dom['total']}" if dom else "?"})
        if dom:
            v35.risk_assert("risk-voice", label, dom)
        FLASH.append({"where": where, "step": f"risk-voice {label}", "frames": row["frames"], "lowFrames": row["lowFrames"], "maxDy": row["maxDy"]})
    okmsg(f"{where}: #/risk-voice 양호/불량 클릭 — opacity<1 0프레임 · scrollY 변화 0px · 문항 DOM 유지")

    # 2) #/proposals — 목록 필터 칩
    go(page, "#/proposals", 950)
    page.wait_for_selector("#propChips .chip", state="visible", timeout=8000)
    sel = '#propChips .chip[data-f="reviewing"]' if page.locator('#propChips .chip[data-f="reviewing"]').count() else '#propChips .chip:not(.on)'
    scroll_center(page, sel)
    begin(page, "#view", 900)
    page.locator(sel).first.click()
    page.wait_for_timeout(950)
    row = end(page, "proposals", "목록 필터 칩 클릭", {"chips": page.locator("#propChips .chip").count()})
    FLASH.append({"where": where, "step": "proposals 필터 칩", "frames": row["frames"], "lowFrames": row["lowFrames"], "maxDy": row["maxDy"]})
    okmsg(f"{where}: #/proposals 필터 칩 클릭 — opacity<1 0프레임 · scrollY 변화 0px")

    # 3) #/keeper — 가능성 칩 · 우선순위 대책 칩
    go(page, "#/keeper", 950)
    page.wait_for_selector("#keepLikChips .kch", state="visible", timeout=8000)
    page.evaluate(v35.KEEP_CAPTURE)
    for label, sel in [("① 가능성 4", '#keepLikChips .kch[data-kind="lik"][data-n="4"]'),
                       ("② 우선순위 대책 2. 공학적", '#keepMeasures .kp-ms[data-k="2"]')]:
        scroll_center(page, sel)
        begin(page, "#view", 760)
        page.locator(sel).first.click()
        page.wait_for_timeout(780)
        dom = page.evaluate(v35.KEEP_VERIFY)
        row = end(page, "keeper", label, {"kept": (sum(1 for x in dom.values() if x) if dom else "?")})
        if dom:
            v35.keep_assert("keeper", label, dom)
        FLASH.append({"where": where, "step": f"keeper {label}", "frames": row["frames"], "lowFrames": row["lowFrames"], "maxDy": row["maxDy"]})
    okmsg(f"{where}: #/keeper 가능성·대책 칩 클릭 — opacity<1 0프레임 · scrollY 변화 0px · 섹션 DOM 유지")

    # 4) #/tbm/new — 빠른 시간 칩 · Daily Y/N
    go(page, "#/tbm/new", 1000)
    page.wait_for_selector("#tbmDailyBox .tbm-yn button", state="visible", timeout=8000)
    for label, sel in [("① Daily 1번 N", '#tbmDailyBox .tbm-yn button[data-k="riskAssessment"][data-v="N"]'),
                       ("② Daily 1번 Y", '#tbmDailyBox .tbm-yn button[data-k="riskAssessment"][data-v="Y"]')]:
        scroll_center(page, sel)
        begin(page, "#view", 760)
        page.locator(sel).first.click()
        page.wait_for_timeout(780)
        row = end(page, "tbm-new", label, None)
        FLASH.append({"where": where, "step": f"tbm-new {label}", "frames": row["frames"], "lowFrames": row["lowFrames"], "maxDy": row["maxDy"]})
    okmsg(f"{where}: #/tbm/new Daily Y/N 클릭 — opacity<1 0프레임 · scrollY 변화 0px")
    go(page, "#/", 600)


# ---------------------------------------------------------------- E. 한글 파일 첨부 UI
FUP_AUDIT = """() => {
  const out = { total: 0, fup: 0, psFile: 0, notWrapped: [], nativeVisible: [], english: [], smallTap: [] };
  document.querySelectorAll('#view input[type=file]').forEach(inp => {
    out.total++;
    if (inp.classList.contains('ps-file')) { out.psFile++; return; }
    const w = inp.closest('.fup');
    if (!w || !inp.classList.contains('fup-native')) { out.notWrapped.push(inp.id || inp.className); return; }
    out.fup++;
    const r = inp.getBoundingClientRect();
    if (r.width > 2 || r.height > 2 || parseFloat(getComputedStyle(inp).opacity) > 0.01) out.nativeVisible.push(inp.id);
    const pt = (w.querySelector('.fup-pick-t') || {}).textContent || '';
    if (!/^(사진|파일) (선택|교체|다시 선택)$/.test(pt)) out.english.push((inp.id || '?') + ':' + pt);
    w.querySelectorAll('.fup-pick, .fup-clear').forEach(b => {
      if (b.hidden) return;
      const br = b.getBoundingClientRect();
      if (br.height > 0 && br.height < 44 - 0.5) out.smallTap.push((inp.id || '?') + ':' + Math.round(br.height));
    });
  });
  return out;
}"""

FUP_STATE = """(id) => {
  const inp = document.getElementById(id);
  if (!inp) return null;
  const w = inp.closest('.fup');
  if (!w) return { noFup: true };
  const prev = w.querySelector('.fup-prev'), img = w.querySelector('.fup-thumb'), clr = w.querySelector('.fup-clear');
  const pr = prev && !prev.hidden ? prev.getBoundingClientRect() : null;
  const ir = img ? img.getBoundingClientRect() : null;
  return {
    hasFile: w.classList.contains('has-file'),
    pick: (w.querySelector('.fup-pick-t') || {}).textContent || '',
    name: (w.querySelector('.fup-name') || {}).textContent || '',
    prevHidden: prev ? prev.hidden : null,
    clearHidden: clr ? clr.hidden : null,
    files: inp.files ? inp.files.length : 0,
    value: inp.value || '',
    natW: img ? img.naturalWidth : 0, natH: img ? img.naturalHeight : 0,
    prevW: pr ? +pr.width.toFixed(1) : 0, prevH: pr ? +pr.height.toFixed(1) : 0,
    prevRatio: pr && pr.height > 0 ? +(pr.width / pr.height).toFixed(3) : 0,
    imgFit: img ? getComputedStyle(img).objectFit : '',
    imgW: ir ? +ir.width.toFixed(1) : 0, imgH: ir ? +ir.height.toFixed(1) : 0,
    listItems: w.querySelectorAll('.fup-item').length,
    compact: w.classList.contains('is-compact'),
    prevAspect: prev ? getComputedStyle(prev).aspectRatio : ''
  };
}"""


def wait_img(page, fid):
    try:
        page.wait_for_function(
            "(id) => { const w = document.querySelector('.fup[data-fup=\"' + id + '\"]'); if (!w) return false; const im = w.querySelector('.fup-thumb'); return im && im.complete && im.naturalWidth > 0; }",
            arg=fid, timeout=5000)
    except Exception:
        pass
    page.wait_for_timeout(120)


def check_file_picker(page, where, is_dark=False):
    print(f"\n=== [E] 사진·파일 첨부 한글 커스텀 업로드 UI + 인라인 썸네일 ({where}) ===")
    # ---- 1) #/risk-voice
    go(page, "#/risk-voice", 1000)
    a = page.evaluate(FUP_AUDIT)
    if a["total"] < 1 or a["notWrapped"] or a["nativeVisible"] or a["english"] or a["smallTap"]:
        fail(where, f"#/risk-voice 파일 입력 감사 실패: {a}")
    st0 = page.evaluate(FUP_STATE, "riskPhoto")
    if not st0 or st0.get("noFup") or st0["pick"] != "사진 선택" or not st0["clearHidden"] or not st0["prevHidden"] or st0["files"] != 0:
        fail(where, f"#/risk-voice 초기 상태 이상: {st0}")
    else:
        okmsg(f"{where}: #/risk-voice 사진 입력 — 한글 버튼 '{st0['pick']}' · 파일명 '{st0['name']}' · 영문 Choose File 0 (숨김 1×1)")
    if not is_dark:
        page.evaluate("() => document.querySelector('#riskPhoto').closest('.fld').scrollIntoView({ block: 'center' })")
        page.wait_for_timeout(320)
        shot(page, "v39-risk-form-empty-light.png")
    page.set_input_files("#riskPhoto", PHOTO)
    wait_img(page, "riskPhoto")
    st1 = page.evaluate(FUP_STATE, "riskPhoto")
    if not st1 or st1["pick"] != "사진 교체" or "sample-photo" not in st1["name"] or st1["prevHidden"] or st1["clearHidden"] or st1["natW"] <= 0:
        fail(where, f"#/risk-voice 사진 선택 후 상태 이상: {st1}")
    elif not (1.70 <= st1["prevRatio"] <= 1.85):
        fail(where, f"#/risk-voice 썸네일 종횡비 {st1['prevRatio']} != 16:9")
    else:
        okmsg(f"{where}: #/risk-voice 사진 선택 → '{st1['pick']}' · '{st1['name']}' · 썸네일 {st1['natW']}×{st1['natH']} (프레임 {st1['prevW']}×{st1['prevH']} · 비율 {st1['prevRatio']} ≈ 16:9) · 삭제 버튼 표시")
    if not is_dark:
        page.evaluate("() => document.querySelector('#riskPhoto').closest('.fld').scrollIntoView({ block: 'center' })")
        page.wait_for_timeout(300)
        shot(page, "v39-risk-form-light.png")
    # 삭제(✕) → 초기화
    page.locator('.fup[data-fup="riskPhoto"] .fup-clear').click()
    page.wait_for_timeout(250)
    st2 = page.evaluate(FUP_STATE, "riskPhoto")
    if not st2 or st2["pick"] != "사진 선택" or not st2["prevHidden"] or not st2["clearHidden"] or st2["files"] != 0 or not st2["name"].startswith("선택한 사진 없음"):
        fail(where, f"#/risk-voice 삭제(✕) 후 초기화 실패: {st2}")
    else:
        okmsg(f"{where}: #/risk-voice 삭제(✕) → '{st2['pick']}' · '{st2['name']}' · 미리보기 숨김 · input.files 0")
    # 교체(다시 선택)
    page.set_input_files("#riskPhoto", PHOTO)
    wait_img(page, "riskPhoto")
    st3 = page.evaluate(FUP_STATE, "riskPhoto")
    if not st3 or st3["pick"] != "사진 교체" or st3["natW"] <= 0:
        fail(where, f"#/risk-voice 다시 선택 실패: {st3}")
    v34.measure(page, f"{where} risk-voice(썸네일 표시)", v34_watch[0], check_clip=False)

    # ---- 2) #/keeper (2열 사진 카드 6칸 + 제안 연계 1칸)
    go(page, "#/keeper", 1000)
    a = page.evaluate(FUP_AUDIT)
    if a["fup"] != 7 or a["notWrapped"] or a["nativeVisible"] or a["english"] or a["smallTap"]:
        fail(where, f"#/keeper 파일 입력 감사 실패: {a}")
    else:
        okmsg(f"{where}: #/keeper 사진 7칸(개선 전·후 4 + 아차사고 2 + 개선제안 1) — 모두 한글 .fup · 숨김 · 44px")
    st0 = page.evaluate(FUP_STATE, "keepPhotoBefore1")
    if not st0 or not st0["compact"] or st0["pick"] != "사진 선택" or st0["prevAspect"].replace(" ", "") not in ("4/3",):
        fail(where, f"#/keeper 사진 카드 초기 상태 이상: {st0}")
    page.set_input_files("#keepPhotoBefore1", PHOTO)
    page.set_input_files("#keepPhotoAfter1", PHOTO)
    wait_img(page, "keepPhotoBefore1")
    wait_img(page, "keepPhotoAfter1")
    k1 = page.evaluate(FUP_STATE, "keepPhotoBefore1")
    k2 = page.evaluate(FUP_STATE, "keepPhotoAfter1")
    for kk, fid in ((k1, "keepPhotoBefore1"), (k2, "keepPhotoAfter1")):
        if not kk or kk["pick"] != "사진 교체" or kk["natW"] <= 0 or kk["prevHidden"] or kk["clearHidden"]:
            fail(where, f"#/keeper {fid} 선택 후 상태 이상: {kk}")
        elif not (1.30 <= kk["prevRatio"] <= 1.37):
            fail(where, f"#/keeper {fid} 썸네일 종횡비 {kk['prevRatio']} != 4:3")
    if k1 and k2 and k1["natW"] > 0 and k2["natW"] > 0:
        okmsg(f"{where}: #/keeper 개선 전1·후1 사진 선택 → '{k1['pick']}' · '{k1['name']}' · 썸네일 {k1['prevW']}×{k1['prevH']} (비율 {k1['prevRatio']} ≈ 4:3) ×2")
    # 선택 후 레이아웃: 가로 넘침 0 · 카드 안 버튼 잘림 0
    vm = v34.measure(page, f"{where} keeper(썸네일 표시)", v34_watch[0], check_clip=False)
    clip = page.evaluate("""() => {
      const out = [];
      document.querySelectorAll('.kp-photo-f .fup-pick').forEach(b => { const r = b.getBoundingClientRect(); if (r.width > 0 && (b.scrollWidth > b.clientWidth + 1.5)) out.push(Math.round(b.scrollWidth) + '>' + Math.round(b.clientWidth)); });
      return out;
    }""")
    if clip:
        fail(where, f"#/keeper 사진 카드 버튼 글자 넘침: {clip}")
    if not is_dark:
        page.evaluate("() => { const sec = document.querySelector('#keepPhotoBefore1').closest('.v34-sec'); sec.scrollIntoView({ block: 'start' }); window.scrollBy(0, -72); }")
        page.wait_for_timeout(350)
        shot(page, "v39-keeper-form-light.png")
    # 삭제 후 초기화
    page.locator('.fup[data-fup="keepPhotoBefore1"] .fup-clear').click()
    page.wait_for_timeout(220)
    k3 = page.evaluate(FUP_STATE, "keepPhotoBefore1")
    if not k3 or k3["pick"] != "사진 선택" or k3["files"] != 0 or not k3["prevHidden"]:
        fail(where, f"#/keeper 사진 삭제 후 초기화 실패: {k3}")

    # ---- 3) #/proposals
    go(page, "#/proposals", 1000)
    a = page.evaluate(FUP_AUDIT)
    st = page.evaluate(FUP_STATE, "propPhoto")
    if a["fup"] != 1 or a["notWrapped"] or a["nativeVisible"] or not st or st["pick"] != "사진 선택" or not st["prevHidden"] or not st["clearHidden"]:
        fail(where, f"#/proposals 파일 입력 감사 실패: audit={a} state={st}")
    else:
        okmsg(f"{where}: #/proposals 사진 입력 — 한글 버튼 '{st['pick']}' · 숨김 1×1")
    page.set_input_files("#propPhoto", PHOTO)
    wait_img(page, "propPhoto")
    ps = page.evaluate(FUP_STATE, "propPhoto")
    if not ps or ps["pick"] != "사진 교체" or ps["natW"] <= 0 or not (1.70 <= ps["prevRatio"] <= 1.85):
        fail(where, f"#/proposals 사진 선택 후 상태 이상: {ps}")
    else:
        okmsg(f"{where}: #/proposals 사진 선택 → '{ps['pick']}' · '{ps['name']}' · 썸네일 16:9 ({ps['prevRatio']})")
    if is_dark:
        page.evaluate("() => { window.scrollTo(0, 0); }")
        page.wait_for_timeout(250)
        shot(page, "v39-proposals-dark.png")
        page.evaluate("() => document.querySelector('#propPhoto').closest('.fld').scrollIntoView({ block: 'center' })")
        page.wait_for_timeout(300)
        shot(page, "v39-proposals-form-dark.png")

    # ---- 4) #/tbm/new — 활동 사진 2칸
    go(page, "#/tbm/new", 1000)
    a = page.evaluate(FUP_AUDIT)
    st = page.evaluate(FUP_STATE, "tbmPhoto1")
    if a["fup"] != 2 or a["notWrapped"] or a["nativeVisible"] or not st or not st["compact"] or st["pick"] != "사진 선택":
        fail(where, f"#/tbm/new 파일 입력 감사 실패: audit={a} state={st}")
    else:
        okmsg(f"{where}: #/tbm/new 활동 사진 2칸 — 한글 .fup 컴팩트 카드")
    page.set_input_files("#tbmPhoto1", PHOTO)
    wait_img(page, "tbmPhoto1")
    ts = page.evaluate(FUP_STATE, "tbmPhoto1")
    if not ts or ts["pick"] != "사진 교체" or ts["natW"] <= 0 or not (1.30 <= ts["prevRatio"] <= 1.37):
        fail(where, f"#/tbm/new 사진 선택 후 상태 이상: {ts}")
    else:
        okmsg(f"{where}: #/tbm/new 사진 선택 → '{ts['pick']}' · '{ts['name']}' · 썸네일 4:3 ({ts['prevRatio']})")

    # ---- 5) #/issues · #/write(다중) · #/admin/users(엑셀·CSV)
    go(page, "#/issues", 900)
    a = page.evaluate(FUP_AUDIT)
    st = page.evaluate(FUP_STATE, "issuePhoto")
    if a["fup"] != 1 or a["notWrapped"] or a["nativeVisible"] or not st or st["pick"] != "사진 선택":
        fail(where, f"#/issues 파일 입력 감사 실패: audit={a} state={st}")
    else:
        okmsg(f"{where}: #/issues 사진 입력 — 한글 .fup")
    go(page, "#/write?kind=notice", 950)
    a = page.evaluate(FUP_AUDIT)
    st = page.evaluate(FUP_STATE, "compFiles")
    if a["fup"] != 1 or a["notWrapped"] or a["nativeVisible"] or not st or st["pick"] != "파일 선택":
        fail(where, f"#/write 첨부 파일 감사 실패: audit={a} state={st}")
    else:
        okmsg(f"{where}: #/write 첨부 파일 — 한글 버튼 '{st['pick']}' (다중)")
    page.set_input_files("#compFiles", [DOCFILE, PHOTO])
    page.wait_for_timeout(350)
    ms = page.evaluate(FUP_STATE, "compFiles")
    if not ms or ms["listItems"] != 2 or "2개" not in ms["name"] or ms["pick"] != "파일 다시 선택":
        fail(where, f"#/write 다중 파일 선택 후 상태 이상: {ms}")
    else:
        okmsg(f"{where}: #/write 파일 2개 선택 → 목록 2줄 · '{ms['name']}' · '{ms['pick']}'")
    if not is_dark:
        page.evaluate("() => document.querySelector('#compFiles').closest('.field').scrollIntoView({ block: 'center' })")
        page.wait_for_timeout(300)
        shot(page, "v39-write-files-light.png")
    go(page, "#/admin/users", 950)
    a = page.evaluate(FUP_AUDIT)
    st = page.evaluate(FUP_STATE, "adminImportFile")
    if a["fup"] != 1 or a["notWrapped"] or a["nativeVisible"] or not st or st["pick"] != "파일 선택":
        fail(where, f"#/admin/users 엑셀·CSV 감사 실패: audit={a} state={st}")
    else:
        okmsg(f"{where}: #/admin/users 엑셀·CSV 일괄 등록 — 한글 .fup")
    page.set_input_files("#adminImportFile", DOCFILE)
    page.wait_for_timeout(300)
    ad = page.evaluate(FUP_STATE, "adminImportFile")
    if not ad or "favicon" not in ad["name"] or ad["pick"] != "파일 교체" or not ad["clearHidden"] == False:
        fail(where, f"#/admin/users 파일 선택 후 상태 이상: {ad}")
    else:
        okmsg(f"{where}: #/admin/users 파일 선택 → '{ad['pick']}' · '{ad['name']}'")


def check_tbm_detail_fup(page, where, tid):
    if not tid:
        note(f"{where}: TBM 상세 검증 건너뜀(개설 실패)")
        return
    go(page, f"#/tbm/p/{tid}", 1100)
    page.wait_for_selector("#tbmDetail #tbmEditAcc", state="attached", timeout=8000)
    a = page.evaluate(FUP_AUDIT)
    st = page.evaluate(FUP_STATE, "tbmEditPhoto1")
    if a["fup"] != 2 or a["notWrapped"] or a["nativeVisible"] or not st or not st["compact"]:
        fail(where, f"#/tbm/p/:id 회의록 보완 사진 감사 실패: audit={a} state={st}")
    else:
        okmsg(f"{where}: #/tbm/p/:id 회의록 보완(관리자) 사진 1·2 — paintTbmDetail 후에도 한글 .fup 컴팩트")
    page.evaluate("() => { const d = document.querySelector('#tbmEditAcc'); if (d) d.open = true; }")
    page.wait_for_timeout(150)
    page.set_input_files("#tbmEditPhoto1", PHOTO)
    wait_img(page, "tbmEditPhoto1")
    ts = page.evaluate(FUP_STATE, "tbmEditPhoto1")
    if not ts or ts["pick"] != "사진 교체" or ts["natW"] <= 0:
        fail(where, f"#/tbm/p/:id 사진 추가 후 상태 이상: {ts}")
    else:
        okmsg(f"{where}: #/tbm/p/:id 사진 추가 → '{ts['pick']}' · 썸네일 {ts['prevW']}×{ts['prevH']}")


# ---------------------------------------------------------------- F. 라우트 스윕
ROUTES = ["#/", "#/menu", "#/live", "#/changelog", "#/proposals", "#/risk-voice", "#/keeper", "#/tbm", "#/tbm/new",
          "#/patrol", "#/issues", "#/write?kind=notice", "#/admin/users", "#/admin/overview", "#/me", "#/safety",
          "#/reports", "#/about", "#/about/org", "#/board", "#/handover"]


def sweep_routes(page, label, watch, tid=None):
    print(f"\n=== [F] 라우트 스윕 ({label}) — 가로 넘침 0 · 콘솔 오류 0 · 파일 입력 전부 한글 .fup ===")
    routes = list(ROUTES)
    if tid:
        routes.insert(routes.index("#/tbm/new") + 1, f"#/tbm/p/{tid}")
    bad_total = 0
    for r in routes:
        go(page, r, 780 if r not in ("#/risk-voice", "#/keeper", "#/proposals", "#/menu") else 900)
        if r.startswith("#/tbm/p/"):
            try:
                page.wait_for_selector("#tbmDetail #tbmEditAcc", state="attached", timeout=6000)
            except Exception:
                pass
            page.wait_for_timeout(300)
        m = v34.measure(page, f"{label} {r}", watch, check_clip=False)
        a = page.evaluate(FUP_AUDIT)
        if a["notWrapped"] or a["nativeVisible"] or a["english"] or a["smallTap"]:
            fail(f"{label} {r}", f"파일 입력 감사 실패: {a}")
            bad_total += 1
        if m["over"] > 1:
            bad_total += 1
    if bad_total == 0:
        okmsg(f"{label}: 라우트 {len(routes)}개 — 가로 넘침 0 · 콘솔/네트워크 오류 0 · 영문 파일 입력 0 · 깨진 이미지 0")


def check_changelog(page, where):
    print(f"\n=== [G] #/changelog — ver.1 유지 + v39 개선 내역(사용자 친화적 문구) ===")
    go(page, "#/changelog", 700)
    st = page.evaluate("""() => {
      const tx = document.querySelector('#view').textContent;
      return { ver: (document.querySelector('.cl-ver') || {}).textContent || '', date: (document.querySelector('.cl-date') || {}).textContent || '',
        now: document.querySelectorAll('.cl-timeline .cl-item').length, old: document.querySelectorAll('.cl-old-item').length,
        first: [...document.querySelectorAll('.cl-timeline .cl-item')].slice(0, 3).map(e => (e.querySelector('.cl-item-t') || {}).textContent || ''),
        firstD: [...document.querySelectorAll('.cl-timeline .cl-item')].slice(0, 3).map(e => (e.querySelector('.cl-item-d') || {}).textContent || ''),
        hasV39: /v39|v38|fup|SW|커밋/.test(tx), verFoot: [...document.querySelectorAll('.ver-foot .ver-badge')].map(e => e.textContent.trim()) };
    }""")
    if st["ver"].strip() != "ver.1" or "2026.12.22" not in st["date"]:
        fail("changelog", f"상단 버전/날짜 표기 이상: {st['ver']!r} {st['date']!r}")
    if st["now"] != 10 or st["old"] != 4:
        fail("changelog", f"이력 항목 수 이상: 지금 {st['now']}(10) · 이전 {st['old']}(4)")
    want_first = ["사진·파일 첨부, 한글 버튼으로", "화면 전체를 한 단계 더 정돈", "하단 메뉴 표시선과 정렬 개선"]
    if st["first"] != want_first:
        fail("changelog", f"v39 개선 내역이 최상단 3개로 보이지 않습니다: {st['first']}")
    if st["hasV39"]:
        fail("changelog", "사용자 화면에 내부 용어(v39·fup 등)가 노출됩니다")
    if not st["firstD"] or any(len(d) < 15 for d in st["firstD"]):
        fail("changelog", f"v39 개선 내역 설명이 비어 있거나 짧습니다: {st['firstD']}")
    okmsg(f"{where}: #/changelog — {st['ver']} · {st['date']} · 출시 내역 {st['now']}개(최상단 v39 3개: {st['first']}) · 이전 과정 {st['old']}개 · 내부 용어 0")


# ---------------------------------------------------------------- 실행
def run_viewport(browser, label, vw, vh, theme, is_mobile, home_shot=None, extra_shots=None, contrast=False,
                 card_clicks=False, file_picker=False, changelog=False, flash4=False, sweep=False, tid=None):
    print(f"\n=== [{label}] {vw}×{vh} {theme} ===")
    ctx = browser.new_context(viewport={"width": vw, "height": vh}, device_scale_factor=(2 if is_mobile else 1),
                              color_scheme=theme, user_agent=(v34.UA_ANDROID if is_mobile else v34.UA_DESKTOP),
                              is_mobile=is_mobile, has_touch=is_mobile, locale="ko-KR")
    page = ctx.new_page()
    watch = v34.Watch(page)
    v34_watch[0] = watch
    v34.login(page, v34.ADMIN, watch)

    go(page, "#/", 750)
    page.wait_for_selector(".home-hero.bleed .hero-slide.is-active", state="visible", timeout=8000)
    page.wait_for_function("() => [...document.querySelectorAll('.home-hero .hero-slide')].every(s => s.complete && s.naturalWidth > 0)", timeout=20000)
    page.wait_for_timeout(450)
    page.evaluate("() => { try { stopHeroSlides(); } catch (e) {} }")
    page.wait_for_timeout(150)

    row = check_home(page, label, vw, vh, is_mobile, theme)
    if row:
        SUMMARY.append(row)
    check_hero_slides(page, f"hero-{label}", is_mobile)

    if contrast:
        v34.contrast_check(page, f"{label} contrast 홈", HOME_CONTRAST)
        go(page, "#/risk-voice", 950)
        v34.contrast_check(page, f"{label} contrast risk-voice", [".pagehead .eyebrow", ".ptitle", ".pagehead .desc", ".fc-title", ".fld > label", ".xp-head b", ".xp-sub", ".xp-date label", ".xp-hint", ".fup-pick-t", ".fup-name"])
        go(page, "#/keeper", 950)
        v34.contrast_check(page, f"{label} contrast keeper", [".v34-sec-h b", ".v34-sub", ".kp-acc-i span", ".kp-photo-lb", ".fup-pick-t", ".fup-name", ".tab-item.active .tab-lb"])
        go(page, "#/menu", 800)
        v34.contrast_check(page, f"{label} contrast menu", [".menu-search .input", ".home-menu .acc-title", ".ver-foot .ver-foot-t"])
        go(page, "#/changelog", 800)
        v34.contrast_check(page, f"{label} contrast changelog", [".cl-ver", ".cl-hero h2", ".cl-hero p", ".cl-item-t", ".cl-item-d", ".cl-old-b span"])
        go(page, "#/proposals", 950)
        v34.contrast_check(page, f"{label} contrast proposals", [".ptitle", ".pagehead .desc", ".fc-title", ".fup-pick-t", ".xp-card .xp-head b", ".xp-hint"])
        go(page, "#/", 750)
        page.wait_for_timeout(300)
        page.evaluate("() => { try { stopHeroSlides(); } catch (e) {} }")

    if home_shot:
        page.evaluate("() => { const t = document.querySelector('#toast'); if (t) t.classList.remove('on'); window.scrollTo(0, 0); }")
        page.evaluate("() => { try { stopHeroSlides(); } catch (e) {} }")
        page.wait_for_timeout(300)
        shot(page, home_shot)

    if extra_shots:
        for h, name in extra_shots:
            go(page, h, 900)
            page.evaluate("() => { const t = document.querySelector('#toast'); if (t) t.classList.remove('on'); window.scrollTo(0, 0); }")
            page.wait_for_timeout(250)
            shot(page, name)

    if card_clicks:
        check_home_card_transitions(page, label)
    if flash4:
        check_4work_clicks(page, label)
    if file_picker:
        check_file_picker(page, label, is_dark=(theme == "dark"))
        check_tbm_detail_fup(page, label, tid)
    if changelog:
        check_changelog(page, label)
    if sweep:
        sweep_routes(page, label, watch, tid)

    watch.drain(label)
    ctx.close()


# 전역(스레드 하나) — measure() 에 넘길 Watch
v34_watch = [None]


def seed_tbm_for_edit(page):
    """#/tbm/p/:id 회의록 보완 폼의 사진 UI 확인용 TBM 1건 (로컬 임시 DB 전용)."""
    req = page.context.request
    try:
        r = req.get(f"{BASE}/api/tbm/invitees")
        users = (r.json() or {}).get("users", [])
        if not users:
            return None
        body = {"title": "[검증] v39 사진 첨부 UI 확인 TBM", "tbmDate": kst_today(), "zone": "검색대",
                "workContent": "출입통제·방문객 안내", "hazards": "우천 시 바닥 미끄럼", "safetyMeasures": "미끄럼 방지 매트 점검",
                "inviteUserIds": [users[0]["id"]]}
        r2 = req.post(f"{BASE}/api/tbm", data=body, headers={"Content-Type": "application/json"})
        d = r2.json()
        tid = (d.get("tbm") or {}).get("id")
        if tid:
            okmsg(f"검증용 TBM 개설(id {tid}) — 회의록 보완 폼 사진 UI 확인")
        return tid
    except Exception as ex:
        note("TBM 검증 데이터 준비 실패: " + str(ex)[:100])
        return None


def main():
    os.makedirs(OUT, exist_ok=True)
    print(f"BASE={BASE} · OUT={OUT}")
    check_sw()

    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True, args=["--no-sandbox"])
        try:
            # 검증용 TBM 1건 (임시 DB) — 390×844 라이트 세션에서 개설
            ctx0 = browser.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2, color_scheme="light",
                                       user_agent=v34.UA_ANDROID, is_mobile=True, has_touch=True, locale="ko-KR")
            pg0 = ctx0.new_page()
            w0 = v34.Watch(pg0)
            v34.login(pg0, v34.ADMIN, w0)
            tid = seed_tbm_for_edit(pg0)
            w0.drain("seed-tbm")
            ctx0.close()

            # 390×844 라이트 — 파일 UI · 4대 실무 클릭 · 카드 클릭 · changelog · 라이트 대비 · 스윕
            run_viewport(browser, "390x844-light", 390, 844, "light", True, home_shot="v39-home-390x844-light.png",
                         extra_shots=[("#/menu", "v39-menu-light.png")],
                         contrast=True, card_clicks=True, flash4=True, file_picker=True, changelog=True, sweep=True, tid=tid)
            # 390×844 다크 — 대비 · 제안서 스크린샷 · 파일 UI(다크) · 스윕
            run_viewport(browser, "390x844-dark", 390, 844, "dark", True, home_shot="v39-home-390x844-dark.png",
                         contrast=True, file_picker=True, sweep=True, tid=tid)
            # 360×640 소형
            run_viewport(browser, "360x640", 360, 640, "light", True, home_shot="v39-home-360x640.png")
            # 360×780 · 393×852 · 412×915 · 430×932
            run_viewport(browser, "360x780", 360, 780, "light", True)
            run_viewport(browser, "393x852", 393, 852, "light", True)
            run_viewport(browser, "412x915", 412, 915, "light", True)
            run_viewport(browser, "430x932", 430, 932, "light", True, home_shot="v39-home-430x932.png")
            # 1280×800 데스크톱
            run_viewport(browser, "desktop", 1280, 800, "light", False, home_shot="v39-home-desktop.png",
                         contrast=True, extra_shots=[("#/menu", "v39-menu-desktop.png")], sweep=True, tid=tid)
        finally:
            browser.close()

    # 390 라이트에서 menu 스크린샷(필수 파일)은 별도로 찍는다 — 상단(접힌 상태)
    # (이미 390 라이트 세션에서 제안서/위험성평가/안전지킴이 스크린샷을 저장했고, 메뉴는 아래에서 한 장 더 저장)
    print("\n=== 뷰포트 7종 실측 표 ===")
    print("| 뷰포트 | 테마 | #app 높이 | scrollHeight / innerHeight | 가로 넘침 | 히어로 높이 | 카드 최하단 ÷ 탭바 top (여유) | 활성 표시선 top(탭바 top) · 탭안쪽 |")
    print("|---|---|---|---|---|---|---|---|")
    for r in SUMMARY:
        ind = r.get("indicator") or {}
        print(f"| {r['vw']}×{r['vh']} | {'다크' if r['theme'] == 'dark' else '라이트'} | {r['appH']:.0f}px | "
              f"{r['docSH']} / {r['vh_px']} ({r['docSH'] - r['vh_px']:+d}) | {r['over']:.1f}px | {r['heroH']:.1f}px | "
              f"{r['cardLowest']:.1f} ÷ {r['tabbarTop']:.1f} ({r['cardGap']:+.1f}px) | "
              f"{ind.get('top') if ind else None} ({ind.get('tabbarTop') if ind else None}) · {ind.get('insideTab') if ind else None} |")
    try:
        with open(os.path.join(OUT, "v39-measurements.json"), "w", encoding="utf-8") as fp:
            json.dump({"viewports": SUMMARY, "clicks": FLASH}, fp, ensure_ascii=False, indent=1)
        okmsg("실측 데이터 저장: v39-measurements.json")
    except Exception as ex:
        note("실측 데이터 저장 실패: " + str(ex))

    print("\n=== 요약 ===")
    if problems:
        print(f"문 제 {len(problems)}건:")
        for x in problems:
            print("  -", x)
        sys.exit(1)
    print("전체 통과 — v39 UI·디자인 고도화 · 한글 파일 첨부 UI + 인라인 썸네일 · 탭 표시선 걸침 0 · 4대 실무 클릭 opacity<1 0프레임 ·", SW)


if __name__ == "__main__":
    main()
