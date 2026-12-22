#!/usr/bin/env python3
"""v37 — 상단 헤더 브랜드 통합(휴먼 H 로고 + 휴먼TSS HS2사업팀) · 홈 히어로 위쪽 천장 크롭 ·
     스플래시 중복 로고 제거(흰 배경 + 로딩 바만).

검증 항목
  A. /sw.js 캐시 이름 htss-portal-v37 · manifest background_color #FFFFFF
  B. #bootSplash — 중복 로고 완전 제거
     · 실제 부팅 경로(/api/bootstrap 잠시 붙잡기)로 표시 상태 측정
     · <img> 0개 · .boot-mark 0개 · HS2사업팀/휴먼TSS 문구 0개 · 텍스트는 ver.1 뿐
     · 배경: 라이트 rgb(255,255,255) · 다크 rgb(6,11,20) = var(--bg)
     · 로딩 바(.boot-bar) 1개가 뷰포트 정중앙(오차 ≤1px) · 96×3 · 하단 ver.1
     · 부팅 완료 시 .is-out 페이드아웃(transition opacity) → hidden
     · 스크린샷: v37-boot-splash.png (라이트) · v37-boot-splash-dark.png · v37-boot-splash-desktop.png
  C. 상단 헤더(appbar) + 브랜드 통합
     · .ab-brand 공식 H 로고(/images/brand-htss-mark.png) 흰 라운드 타일 · 로드 완료
     · 제목 '휴먼TSS HS2사업팀' 한 줄 · 보조줄 'YYYY.M.D (요일) · 기흥 A캠퍼스' 잘림 0
     · 오른쪽: 테마 전환 · 사용자명(김도현)+역할 배지(최고관리자) · 로그아웃 모두 보임
     · 390/360/데스크톱에서 겹침 0 · 뷰포트 밖 넘침 0 · 줄바꿈 깨짐 0
     · 스크롤(compact) 전후 헤더 높이 동일(튀지 않음)
     · 홈 히어로 안에 플로팅 브랜드 배지(.home-brand) 0개 · 사진 위 좌상단 깨끗
     · 하위 페이지(#/menu·#/changelog·#/safety·#/about)에서도 같은 헤더 유지
  D. 홈 히어로 — 위쪽 빈 천장 크롭(object-fit: cover + 사진별 초점)
     · 모바일 높이 300~450px(390×844→425px · 360×780→392px) · 좌우 꽉 참 · 여백/블러 0
     · 데스크톱 높이 420px
     · 사진 7장 각각: 좌우 잘림 0px · 위쪽 천장 잘림 > 0 · 머리·얼굴·손·허리 안전 구간 안
       (사진별로 직접 확인해 잰 headTop / keepBottom 기준 — 여유 ≥ 0.5% 원본 높이)
     · 4.5초 자동 순환 중 히어로 높이 흔들림 0px(프레임 최대 변화 ≤ 0.5px)
     · 스트립: v37-hero-strip.png
  E. 첫 화면 실측 — 4대 실무 카드 4장 전부 하단 탭바 위에 완전히 보임(390×844 · 360×780)
     · 카드 잘림/가림 0px · 가로 넘침 0 · 콘솔/네트워크 오류 0
  F. 스크린샷: v37-home-light.png · v37-home-dark.png · v37-home-360.png · v37-home-desktop.png

사용: python3 scripts/verify-v37.py http://127.0.0.1:3471 /workspace/downloads/group-portal-v37
"""
import importlib.util
import json
import os
import sys
import urllib.request

os.environ.setdefault("LD_LIBRARY_PATH",
                      "/workspace/.tooling/sysroot/usr/lib/x86_64-linux-gnu:/workspace/.tooling/sysroot/lib/x86_64-linux-gnu")
from playwright.sync_api import sync_playwright

BASE = sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:3471"
OUT = sys.argv[2] if len(sys.argv) > 2 else "/workspace/downloads/group-portal-v37"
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

SW = "htss-portal-v37"
LIGHT_BOOT_BG = "rgb(255, 255, 255)"   # #FFFFFF (= manifest background_color)
DARK_BOOT_BG = "rgb(6, 11, 20)"        # #060B14 (= var(--bg) 다크)

# 사진별 안전 구간 — 원본 세로(0~1)에서 직접 확인해 잰 값.
#   head : 머리카락 맨 윗부분 (이보다 위부터 보여야 머리가 안 잘림)
#   keep : 이 아래까지는 보여야 하는 부분(손·허리·무릎)
SAFE_M = [
    {"head": 0.485, "keep": 0.860},  # 0 team-portrait   (3명 — 손·클립보드 0.86)
    {"head": 0.355, "keep": 0.760},  # 1 couple-portrait (무릎 0.76)
    {"head": 0.415, "keep": 0.800},  # 2 scanner-portrait(여성 손·단말 0.80)
    {"head": 0.415, "keep": 0.990},  # 3 lobby-portrait  (깍지 낀 손 0.99)
    {"head": 0.215, "keep": 0.760},  # 4 lobby2-portrait (무릎 0.76)
    {"head": 0.255, "keep": 0.660},  # 5 lobby3-portrait (손·클립보드 0.66)
    {"head": 0.315, "keep": 0.710},  # 6 lobby4-portrait (손·리셉션 데스크 0.71)
]
SAFE_D = [
    {"head": 0.180, "keep": 0.890},  # 0 team
    {"head": 0.110, "keep": 0.840},  # 1 couple
    {"head": 0.210, "keep": 0.820},  # 2 scanner
    {"head": 0.415, "keep": 0.580},  # 3 lobby-portrait (데스크톱은 세로형을 cover)
    {"head": 0.080, "keep": 0.600},  # 4 lobby2
    {"head": 0.120, "keep": 0.660},  # 5 lobby3
    {"head": 0.090, "keep": 0.660},  # 6 lobby4
]

SPLASH_FACTS = """() => {
  const b = document.querySelector('#bootSplash');
  if (!b) return null;
  const r = b.getBoundingClientRect();
  const imgs = [...b.querySelectorAll('img')];
  const marks = [...b.querySelectorAll('.boot-mark')];
  const bar = b.querySelector('.boot-bar');
  const br = bar ? bar.getBoundingClientRect() : null;
  const ver = b.querySelector('.boot-ver');
  const vr = ver ? ver.getBoundingClientRect() : null;
  const cs = getComputedStyle(b);
  return {
    visible: !b.hidden && cs.display !== 'none' && parseFloat(cs.opacity) > 0.99 &&
             r.width >= innerWidth - 0.5 && r.height >= innerHeight - 0.5,
    bg: cs.backgroundColor, transition: cs.transitionProperty,
    text: (b.textContent || '').replace(/\\s+/g, ' ').trim(),
    hasHs2: /HS2사업팀/.test(b.textContent), hasHuman: /휴먼TSS/.test(b.textContent),
    imgs: imgs.length, marks: marks.length,
    docBootMarks: document.querySelectorAll('.boot-mark').length,
    docBootImgs: document.querySelectorAll('#bootSplash img').length,
    barCount: b.querySelectorAll('.boot-bar').length,
    bar: br ? { w: br.width, h: br.height, cx: (br.left + br.right) / 2, cy: (br.top + br.bottom) / 2,
                vis: getComputedStyle(bar).display !== 'none' } : null,
    verCount: b.querySelectorAll('.boot-ver').length,
    ver: ver ? { text: (ver.textContent || '').trim(), bottomGap: innerHeight - vr.bottom, w: vr.width, h: vr.height } : null,
    vw: innerWidth, vh: innerHeight,
  };
}"""

HEADER_FACTS = """() => {
  const q = s => document.querySelector(s);
  const R = e => { if (!e) return null; const b = e.getBoundingClientRect(); return { l: b.left, t: b.top, r: b.right, b: b.bottom, w: b.width, h: b.height }; };
  const ab = q('#appbar');
  const brand = q('.ab-brand'), brandImg = q('.ab-brand img');
  const name = q('.ab-brand-name'), date = q('#abDate');
  const right = q('.ab-right');
  const els = { brand, name, date, right, theme: q('#themeBtn'), user: q('.ab-user'), logout: q('#logoutBtn') };
  const rects = {}; for (const k in els) rects[k] = R(els[k]);
  const inter = (a, b) => { if (!a || !b) return 0; const w = Math.min(a.r, b.r) - Math.max(a.l, b.l); const h = Math.min(a.b, b.b) - Math.max(a.t, b.t); return w > 0 && h > 0 ? Math.round(w * h * 10) / 10 : 0; };
  const cs = brand ? getComputedStyle(brand) : null;
  const ncs = name ? getComputedStyle(name) : null;
  const lh = ncs ? parseFloat(ncs.lineHeight) : 0;
  const hero = q('.home-hero.bleed');
  const heroKids = hero ? [...hero.children].map(e => (e.tagName || '') + ':' + (typeof e.className === 'string' ? e.className : '')) : [];
  return {
    vw: innerWidth, vh: innerHeight,
    abH: ab ? ab.getBoundingClientRect().height : 0,
    compact: !!(ab && ab.classList.contains('is-compact')),
    rects,
    brandBg: cs ? cs.backgroundColor : '', brandRadius: cs ? parseFloat(cs.borderTopLeftRadius) : 0,
    brandImgSrc: brandImg ? (brandImg.getAttribute('src') || '') : '',
    brandImgOk: !!(brandImg && brandImg.complete && brandImg.naturalWidth > 0),
    brandImgBox: brandImg ? { w: brandImg.getBoundingClientRect().width, h: brandImg.getBoundingClientRect().height } : null,
    titleText: name ? name.textContent.replace(/\\s+/g, ' ').trim() : '',
    titleSW: name ? name.scrollWidth : 0, titleCW: name ? name.clientWidth : 0,
    titleH: name ? name.getBoundingClientRect().height : 0, titleLH: lh,
    titleLines: lh ? Math.round((name.getBoundingClientRect().height / lh) * 10) / 10 : 0,
    titleOverflow: ncs ? ncs.textOverflow : '', titleWS: ncs ? ncs.whiteSpace : '',
    dateText: date ? date.textContent.trim() : '',
    dateSW: date ? date.scrollWidth : 0, dateCW: date ? date.clientWidth : 0,
    userName: (q('#userName') || {}).textContent || '', role: (q('#userRole') || {}).textContent || '',
    hasAbAv: document.querySelectorAll('.ab-av, #userAv').length,
    homeBrand: document.querySelectorAll('.home-brand, .home-brand-tile').length,
    heroKids,
    overlaps: {
      brand_name: inter(rects.brand, rects.name), name_right: inter(rects.name, rects.right),
      brand_right: inter(rects.brand, rects.right),
      theme_user: inter(rects.theme, rects.user), user_logout: inter(rects.user, rects.logout), theme_logout: inter(rects.theme, rects.logout),
    },
    gaps: {
      brand_name: rects.name && rects.brand ? Math.round((rects.name.l - rects.brand.r) * 10) / 10 : null,
      name_right: rects.right && rects.name ? Math.round((rects.right.l - rects.name.r) * 10) / 10 : null,
      theme_user: rects.user && rects.theme ? Math.round((rects.user.l - rects.theme.r) * 10) / 10 : null,
      user_logout: rects.logout && rects.user ? Math.round((rects.logout.l - rects.user.r) * 10) / 10 : null,
    },
    heroBrandOverlap: (() => { const hb = q('.home-brand'); if (!hb || !hero) return null; const a = R(hb), b = R(hero); return { top: a.t - b.t, left: a.l - b.l }; })(),
  };
}"""

HERO_STATE = """() => {
  const hero = document.querySelector('.home-hero.bleed');
  if (!hero) return null;
  const hr = hero.getBoundingClientRect();
  const imgs = [...document.querySelectorAll('.home-hero .hero-slide')];
  const act = imgs.findIndex(s => s.classList.contains('is-active'));
  const im = imgs[act];
  const cs = im ? getComputedStyle(im) : null;
  return { w: hr.width, h: hr.height, top: hr.top, bottom: hr.bottom,
           count: imgs.length, active: act, src: im ? (im.currentSrc || im.src).split('/').pop() : '',
           pos: cs ? cs.objectPosition : '', fit: cs ? cs.objectFit : '',
           mask: cs ? (cs.webkitMaskImage || cs.maskImage || 'none') : '', filter: cs ? cs.filter : '',
           blurLayers: document.querySelectorAll('.home-hero-bg').length,
           heroBg: getComputedStyle(hero).backgroundColor,
           transition: getComputedStyle(im).transitionProperty };
}"""

SLIDE_FACTS = """(i) => {
  const hero = document.querySelector('.home-hero.bleed');
  const heroCS = getComputedStyle(hero);
  const hr = hero.getBoundingClientRect();
  const imgs = [...document.querySelectorAll('.home-hero .hero-slide')];
  imgs.forEach((x, k) => { x.classList.toggle('is-active', k === i); x.classList.remove('is-prev'); });
  const im = imgs[i];
  const cs = getComputedStyle(im);
  const nw = im.naturalWidth, nh = im.naturalHeight;
  if (!nw || !nh) return { i, error: 'not loaded' };
  const scale = Math.max(hr.width / nw, hr.height / nh);
  const drawW = nw * scale, drawH = nh * scale;
  const parts = cs.objectPosition.split(' ').map(v => parseFloat(v) / 100);
  const px = isNaN(parts[0]) ? 0.5 : parts[0], py = isNaN(parts[1]) ? 0.5 : parts[1];
  const cropL = (drawW - hr.width) * px / scale, cropR = (drawW - hr.width) * (1 - px) / scale;
  const cropT = (drawH - hr.height) * py / scale, cropB = (drawH - hr.height) * (1 - py) / scale;
  return {
    i, src: (im.currentSrc || im.src).split('/').pop(), nat: [nw, nh], boxW: hr.width, boxH: hr.height,
    fit: cs.objectFit, pos: cs.objectPosition, heroPosVarM: im.style.getPropertyValue('--hpos-m'), heroPosVarD: im.style.getPropertyValue('--hpos-d'),
    scale, drawW, drawH,
    cropL, cropR, cropT, cropB,
    cropTopFrac: cropT / nh, cropBottomFrac: cropB / nh, cropLeftFrac: cropL / nw, cropRightFrac: cropR / nw,
    viewTopFrac: cropT / nh, viewBottomFrac: 1 - cropB / nh,
    mask: cs.webkitMaskImage || cs.maskImage || 'none', filter: cs.filter,
    bg: heroCS.backgroundColor, opacity: cs.opacity,
  };
}"""

FIRSTSCREEN_FACTS = """() => {
  const tb = document.querySelector('.tabbar');
  const tbr = tb.getBoundingClientRect();
  const ab = document.querySelector('#appbar').getBoundingClientRect();
  const hero = document.querySelector('.home-hero.bleed').getBoundingClientRect();
  const cards = [...document.querySelectorAll('#homeShortcuts .hsc-card')].map(e => {
    const b = e.getBoundingClientRect();
    const top = Math.max(b.top, ab.bottom);
    const bottom = Math.min(b.bottom, tbr.top);
    return { t: (e.querySelector('.hsc-t') || {}).textContent || '', top: b.top, bottom: b.bottom, h: b.height,
             visible: Math.max(0, bottom - top), full: b.top >= ab.bottom - 0.5 && b.bottom <= tbr.top + 0.5 && b.height > 20 };
  });
  const live = document.querySelector('#homeLive');
  const lr = live ? live.getBoundingClientRect() : null;
  return {
    vw: innerWidth, vh: innerHeight, tabbarTop: tbr.top, appbarBottom: ab.bottom, heroBottom: hero.bottom,
    cards, liveTop: lr ? lr.top : null, liveVisibleToTabbar: lr ? Math.max(0, Math.min(lr.bottom, tbr.top) - lr.top) : 0,
    over: Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) - innerWidth,
  };
}"""


def check_manifest():
    try:
        m = json.loads(urllib.request.urlopen(BASE + "/manifest.webmanifest", timeout=15).read().decode("utf-8"))
        if m.get("background_color", "").upper() != "#FFFFFF":
            fail("manifest", f"background_color {m.get('background_color')} != #FFFFFF")
        else:
            okmsg("manifest background_color #FFFFFF (OS 스플래시 = HTML 스플래시 같은 흰 배경)")
        note(f"manifest: name={m.get('name')} · background={m.get('background_color')} · theme={m.get('theme_color')}")
    except Exception as ex:
        fail("manifest", "확인 실패: " + str(ex))


def check_splash(page, where, theme, shot_name=None):
    want_bg = DARK_BOOT_BG if theme == "dark" else LIGHT_BOOT_BG
    page.wait_for_selector("#bootSplash:not([hidden])", timeout=15000)
    page.wait_for_timeout(250)
    f = page.evaluate(SPLASH_FACTS)
    if not f:
        fail(where, "스플래시(#bootSplash)가 없습니다")
        return
    if not f["visible"]:
        fail(where, f"스플래시가 화면 전체를 덮지 않았거나 숨겨져 있습니다: {f}")
    if f["bg"] != want_bg:
        fail(where, f"스플래시 배경색 {f['bg']} != 기대 {want_bg}")
    if f["imgs"] != 0 or f["marks"] != 0 or f["docBootMarks"] != 0 or f["docBootImgs"] != 0:
        fail(where, f"#bootSplash 에 로고가 남아 있습니다: img {f['imgs']} · .boot-mark {f['marks']} (문서 전체 .boot-mark {f['docBootMarks']})")
    if f["hasHs2"] or f["hasHuman"] or f["text"] != "ver.1":
        fail(where, f"#bootSplash 텍스트가 ver.1 뿐이어야 합니다: '{f['text']}' (HS2사업팀={f['hasHs2']} · 휴먼TSS={f['hasHuman']})")
    if f["barCount"] != 1 or not f["bar"] or not f["bar"]["vis"]:
        fail(where, f"로딩 바(.boot-bar)가 1개가 아닙니다: {f['barCount']}")
    else:
        b = f["bar"]
        if abs(b["w"] - 96) > 1 or abs(b["h"] - 3) > 0.6:
            fail(where, f"로딩 바 크기 {b['w']:.1f}×{b['h']:.1f} != 96×3")
        if abs(b["cx"] - f["vw"] / 2) > 1 or abs(b["cy"] - f["vh"] / 2) > 1:
            fail(where, f"로딩 바 중심이 정중앙에서 ({b['cx'] - f['vw'] / 2:.2f}, {b['cy'] - f['vh'] / 2:.2f})px 벗어났습니다")
    if f["verCount"] != 1 or not f["ver"] or f["ver"]["text"] != "ver.1" or f["ver"]["w"] <= 0 or not (0 <= f["ver"]["bottomGap"] <= 60):
        fail(where, f"하단 ver.1 표기 이상: {f['ver']}")
    if "opacity" not in (f["transition"] or ""):
        fail(where, f".boot 에 opacity 페이드 전환이 없습니다: {f['transition']}")
    if shot_name:
        try:
            path = os.path.join(OUT, shot_name)
            page.screenshot(path=path)
            okmsg(f"스플래시 스크린샷 저장: {shot_name}")
        except Exception as ex:
            note("스플래시 스크린샷 실패: " + str(ex))
    note(f"{where}: 배경 {f['bg']} · img {f['imgs']}개 · .boot-mark {f['marks']}개 · 텍스트 '{f['text']}' · "
         f"바 중심오차 ({f['bar']['cx'] - f['vw'] / 2:.2f}, {f['bar']['cy'] - f['vh'] / 2:.2f})px · ver.1 하단 {f['ver']['bottomGap']:.0f}px")
    okmsg(f"{where}: 중복 로고 0개 · 텍스트 ver.1 뿐 · 정중앙 로딩 바 · 배경 {f['bg']}")
    return f


def check_header(page, where, vw, theme):
    f = page.evaluate(HEADER_FACTS)
    if not f:
        fail(where, "헤더 측정 실패")
        return None
    if f["brandImgSrc"] != "/images/brand-htss-mark.png" or not f["brandImgOk"]:
        fail(where, f"헤더 공식 H 로고 이미지가 로드되지 않았습니다: {f['brandImgSrc']} ok={f['brandImgOk']}")
    if f["titleText"] != "휴먼TSS HS2사업팀":
        fail(where, f"헤더 제목 '{f['titleText']}' != '휴먼TSS HS2사업팀'")
    if f["titleLines"] > 1.05:
        fail(where, f"헤더 제목이 한 줄이 아닙니다: 줄 수 {f['titleLines']} (높이 {f['titleH']:.1f}px / 줄높이 {f['titleLH']:.1f}px)")
    if f["titleSW"] > f["titleCW"] + 1:
        fail(where, f"헤더 제목이 잘렸습니다: scrollWidth {f['titleSW']} > clientWidth {f['titleCW']}")
    if f["dateSW"] > f["dateCW"] + 1:
        fail(where, f"헤더 날짜/근무지 줄이 잘렸습니다: scrollWidth {f['dateSW']} > clientWidth {f['dateCW']} ('{f['dateText']}')")
    import re
    if not re.match(r"^\d{4}\.\d{1,2}\.\d{1,2} \([월화수목금토일]\) · 기흥 A캠퍼스$", f["dateText"]):
        fail(where, f"헤더 보조줄 형식이 다릅니다: '{f['dateText']}'")
    if f["userName"].strip() != "김도현" or f["role"].strip() != "최고관리자":
        fail(where, f"사용자명/역할 배지가 다릅니다: '{f['userName']}' / '{f['role']}'")
    for k in ("theme", "user", "logout"):
        r = f["rects"][k]
        if not r or r["w"] <= 0 or r["h"] <= 0:
            fail(where, f"헤더 오른쪽 요소가 보이지 않습니다: {k} {r}")
        elif r["l"] < -0.5 or r["r"] > f["vw"] + 0.5:
            fail(where, f"헤더 오른쪽 요소가 화면 밖으로 나갔습니다: {k} {r}")
    for k in ("brand", "name"):
        r = f["rects"][k]
        if not r or r["w"] <= 0:
            fail(where, f"헤더 왼쪽 요소가 없습니다: {k}")
        elif r["l"] < -0.5 or r["r"] > f["vw"] + 0.5:
            fail(where, f"헤더 왼쪽 요소가 화면 밖으로 나갔습니다: {k} {r}")
    for k, v in f["overlaps"].items():
        if v > 0.5:
            fail(where, f"헤더 요소 겹침 {k}: {v}px²")
    if f["hasAbAv"] != 0:
        fail(where, f"기존 파란 '김' 아바타(.ab-av/#userAv)가 남아 있습니다: {f['hasAbAv']}개")
    if f["homeBrand"] != 0:
        fail(where, f"히어로 위 플로팅 브랜드 배지(.home-brand)가 남아 있습니다: {f['homeBrand']}개")
    if f["brandBg"] != "rgb(255, 255, 255)" or f["brandRadius"] < 6:
        fail(where, f"브랜드 로고 타일이 흰 라운드 타일이 아닙니다: bg={f['brandBg']} radius={f['brandRadius']}")
    bad_kids = [k for k in f["heroKids"] if not (k.startswith("PICTURE:") or "home-hero-scrim" in k or "home-hero-txt" in k)]
    if bad_kids:
        fail(where, f"히어로 안에 사진 위를 덮는 다른 요소가 있습니다: {bad_kids}")
    note(f"{where}: 헤더 높이 {f['abH']:.0f}px · 로고타일 {f['rects']['brand']['w']:.0f}px · 제목 '{f['titleText']}' "
         f"{f['titleSW']:.0f}/{f['titleCW']:.0f}px 한줄({f['titleLines']}) · 보조줄 {f['dateSW']:.0f}/{f['dateCW']:.0f}px '{f['dateText']}' · "
         f"우측 여백 {f['gaps']['name_right']}px · 사용자 '{f['userName']}'/{f['role']} · 겹침 0")
    okmsg(f"{where}: 헤더 통합 — H 로고 · '휴먼TSS HS2사업팀' 한 줄 · 날짜/근무지 잘림 0 · 사용자명/역할/로그아웃 그대로 · 겹침 0 · 플로팅 배지 0")
    return f


def check_compact(page, where):
    before = page.evaluate("() => document.querySelector('#appbar').getBoundingClientRect().height")
    page.evaluate("() => window.scrollTo(0, 420)")
    page.wait_for_timeout(320)
    c = page.evaluate("""() => { const ab = document.querySelector('#appbar'); const d = document.querySelector('#abDate');
      return { h: ab.getBoundingClientRect().height, compact: ab.classList.contains('is-compact'), dateShown: d ? getComputedStyle(d).display !== 'none' : null }; }""")
    page.evaluate("() => window.scrollTo(0, 0)")
    page.wait_for_timeout(320)
    if not c["compact"]:
        fail(where, "스크롤 시 상단바 compact 전환이 되지 않았습니다")
    if abs(c["h"] - before) > 0.5:
        fail(where, f"스크롤(compact) 때 상단바 높이가 {before:.1f} → {c['h']:.1f}px 로 튀었습니다")
    note(f"{where}: 스크롤 compact — 헤더 높이 {before:.1f} → {c['h']:.1f}px (변화 {c['h'] - before:+.1f}px) · 날짜줄 숨김 {not c['dateShown']}")
    okmsg(f"{where}: 스크롤 compact 전후 헤더 높이 동일({c['h']:.0f}px) — 튐 0")


def check_hero_all(page, where, theme, vw, shot_prefix=None):
    go(page, "#/", 700)
    page.wait_for_selector(".home-hero.bleed .hero-slide.is-active", state="visible", timeout=8000)
    page.wait_for_function("() => [...document.querySelectorAll('.home-hero .hero-slide')].every(s => s.complete && s.naturalWidth > 0)", timeout=20000)
    page.wait_for_timeout(350)
    page.evaluate("() => { try { stopHeroSlides(); } catch (e) {} }")
    st = page.evaluate(HERO_STATE)
    mobile = vw < 700
    if not st or st["count"] != 7:
        fail(where, f"홈 히어로 사진이 7장이 아닙니다: {st and st['count']}")
        return
    if st["blurLayers"] != 0:
        fail(where, f"블러 배경 레이어 .home-hero-bg 가 {st['blurLayers']}개 있습니다")
    # 히어로 박스 높이
    if mobile:
        if not (300 - 0.5 <= st["h"] <= 450 + 0.5):
            fail(where, f"모바일 히어로 높이 {st['h']:.1f}px 이 300~450 범위 밖입니다")
        if abs(st["w"] - vw) > 1:
            fail(where, f"모바일 히어로 폭 {st['w']:.1f}px != 뷰포트 {vw}px (좌우 꽉 참이 아님)")
    else:
        if abs(st["h"] - 420) > 0.5:
            fail(where, f"데스크톱 히어로 높이 {st['h']:.1f}px != 420px")
    if st["heroBg"] not in ("rgb(255, 255, 255)", "rgb(11, 19, 32)"):
        note(f"{where}: 히어로 배경 {st['heroBg']}")

    safe = SAFE_M if mobile else SAFE_D
    rows = []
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
        if c["cropTopFrac"] < (0.15 if mobile else 0.05):
            fail(where, f"히어로 {i + 1}번째({c['src']}) 위쪽 천장이 잘리지 않았습니다: top crop {c['cropTopFrac'] * 100:.1f}%")
        s = safe[i]
        margin = s["head"] - c["viewTopFrac"]
        if margin < 0.005:
            fail(where, f"히어로 {i + 1}번째({c['src']}) 머리 위 여유 부족: 보이는 시작 {c['viewTopFrac'] * 100:.1f}% vs 머리 {s['head'] * 100:.1f}% (여유 {margin * 100:.2f}%p)")
        if c["viewBottomFrac"] < s["keep"] - 0.001:
            fail(where, f"히어로 {i + 1}번째({c['src']}) 아래가 잘렸습니다: 보이는 끝 {c['viewBottomFrac'] * 100:.1f}% < 필요한 {s['keep'] * 100:.1f}%")
        rows.append(f"{c['src']} {c['nat'][0]}×{c['nat'][1]} pos {c['pos']} view {c['viewTopFrac'] * 100:.1f}~{c['viewBottomFrac'] * 100:.1f}% (머리여유 {margin * 100:.1f}%p)")
        if shot_prefix:
            page.wait_for_timeout(980)   # 크로스페이드(0.9s) 끝난 뒤 촬영
            page.locator(".home-hero.bleed").screenshot(path=os.path.join(OUT, f"{shot_prefix}-slide{i}.png"))
    note(f"{where}: 히어로 {st['w']:.0f}×{st['h']:.0f}px · cover(좌우 잘림 0) — " + " / ".join(rows))
    okmsg(f"{where}: 히어로 7장 모두 위쪽 천장만 크롭(좌우 잘림 0 · 머리·손·허리 안전) · 높이 {st['h']:.0f}px")

    # 4.5초 자동 순환 중 높이 흔들림 0
    page.evaluate("() => { stopHeroSlides(); startHeroSlides(); }")
    page.wait_for_timeout(300)
    st_h = page.evaluate("() => document.querySelector('.home-hero.bleed').getBoundingClientRect().height")
    if abs(st_h - st["h"]) > 0.5:
        fail(where, f"자동 순환 재시작 후 히어로 높이가 {st['h']:.1f} → {st_h:.1f}px 로 바뀌었습니다")
    dur = 10200
    page.evaluate("""(ms) => {
      const hero = document.querySelector('.home-hero.bleed');
      const rec = window.__hv37 = { hs: [], seen: [], started: performance.now(), done: false };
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
    page.wait_for_function("() => window.__hv37 && window.__hv37.done", timeout=dur + 15000)
    r = page.evaluate("() => { const x = window.__hv37; return { n: x.hs.length, min: Math.min(...x.hs), max: Math.max(...x.hs), seen: x.seen }; }")
    if r["max"] - r["min"] > 0.5:
        fail(where, f"자동 순환 중 히어로 높이가 흔들립니다: {r['min']}~{r['max']}px")
    if len(set(r["seen"])) < 2:
        fail(where, f"자동 순환이 일어나지 않았습니다: {r['seen']}")
    note(f"{where}: 자동 순환 {dur / 1000:.1f}초 · 프레임 {r['n']} · 본 사진 순서 {r['seen']} · 높이 {r['min']}~{r['max']}px")
    okmsg(f"{where}: 자동 순환 중 히어로 높이 흔들림 0 (프레임 최대 변화 {r['max'] - r['min']:.1f}px)")


def check_first_screen(page, where):
    f = page.evaluate(FIRSTSCREEN_FACTS)
    if f["over"] > 1:
        fail(where, f"홈 가로 넘침 {f['over']}px")
    names = [c["t"] for c in f["cards"]]
    want = ["산안위 개선제안", "위험성평가 의견청취", "모바일 TBM", "안전지킴이"]
    if names != want:
        fail(where, f"4대 실무 카드가 다릅니다: {names}")
    for c in f["cards"]:
        if not c["full"]:
            fail(where, f"'{c['t']}' 카드가 첫 화면에 완전히 보이지 않습니다: top {c['top']:.0f} bottom {c['bottom']:.0f} (탭바 top {f['tabbarTop']:.0f})")
    lowest = max(c["bottom"] for c in f["cards"])
    note(f"{where}: 탭바 top {f['tabbarTop']:.0f}px · 카드 bottom {[round(c['bottom']) for c in f['cards']]} · 최하단 카드 여유 {f['tabbarTop'] - lowest:.1f}px · 실시간톡 노출 {f['liveVisibleToTabbar']:.0f}px")
    okmsg(f"{where}: 4대 실무 카드 4장 전부 탭바 위에 완전히 보임 (탭바까지 여유 {f['tabbarTop'] - lowest:.1f}px)")


def run_context(browser, label, viewport, theme, ua, is_mobile, shot_prefix=None, shot_home=None, shot_splash=None,
                check_first=True, check_hero=True):
    print(f"\n=== [{label}] {viewport['width']}×{viewport['height']} {theme} ===")
    ctx = browser.new_context(viewport=viewport, device_scale_factor=2, color_scheme=theme,
                              user_agent=ua, is_mobile=is_mobile, has_touch=is_mobile, locale="ko-KR")
    page = ctx.new_page()
    watch = v34.Watch(page)
    v34.login(page, v34.ADMIN, watch)

    # 실제 부팅 경로 — /api/bootstrap 을 붙잡아 스플래시가 표시된 순간을 측정
    held = []
    page.route("**/api/bootstrap", lambda route: held.append(route))
    page.reload(wait_until="load")
    try:
        check_splash(page, f"splash-{label}", theme, shot_splash)
        # 페이드아웃 관찰 준비
        page.evaluate("""() => { const b = document.querySelector('#bootSplash'); window.__bootLog = [];
          new MutationObserver(() => window.__bootLog.push({ cls: b.className, hidden: b.hidden, op: getComputedStyle(b).opacity }))
            .observe(b, { attributes: true, attributeFilter: ['class', 'hidden'] }); }""")
    finally:
        page.unroute("**/api/bootstrap")
        for rt in held:
            try:
                rt.continue_()
            except Exception as ex:
                note(f"{label}: held route continue 실패(무시): {str(ex)[:80]}")
        page.wait_for_selector("#app", state="visible", timeout=25000)
    page.wait_for_function("() => { const b = document.querySelector('#bootSplash'); return !!b && b.hidden; }", timeout=6000)
    blog = page.evaluate("() => window.__bootLog || []")
    if not any("is-out" in (e["cls"] or "") for e in blog):
        fail(f"splash-{label}", f"스플래시 페이드아웃(.is-out) 없이 바로 사라졌습니다: {blog}")
    else:
        note(f"splash-{label}: 페이드아웃 기록 {blog[:3]} → hidden")
        okmsg(f"splash-{label}: 부팅 완료 시 opacity 페이드아웃 후 hidden")
    page.wait_for_timeout(600)

    check_header(page, f"header-{label}", viewport["width"], theme)
    check_compact(page, f"header-{label}")

    if check_hero:
        check_hero_all(page, f"hero-{label}", theme, viewport["width"], shot_prefix=shot_prefix)
    if check_first:
        check_first_screen(page, f"first-{label}")

    if shot_home:
        page.evaluate("() => { const t = document.querySelector('#toast'); if (t) t.classList.remove('on'); }")
        go(page, "#/", 700)
        page.wait_for_timeout(450)
        page.screenshot(path=os.path.join(OUT, shot_home))
        okmsg(f"홈 스크린샷 저장: {shot_home}")

    # 하위 페이지에서도 같은 헤더 유지
    for h in ["#/menu", "#/changelog", "#/safety", "#/about"]:
        go(page, h, 620)
        hf = check_header(page, f"{label} {h}", viewport["width"], theme) if h == "#/menu" else page.evaluate(HEADER_FACTS)
        if h != "#/menu" and hf:
            if hf["titleText"] != "휴먼TSS HS2사업팀" or not hf["brandImgOk"] or any(v > 0.5 for v in hf["overlaps"].values()):
                fail(f"{label} {h}", f"하위 페이지 헤더 불일치: title={hf['titleText']} logo={hf['brandImgOk']} overlaps={hf['overlaps']}")
        v34.measure(page, f"{label} {h}", watch, check_clip=False)
    watch.drain(label)
    ctx.close()


def make_strip(prefix):
    try:
        from PIL import Image
        ims = [Image.open(os.path.join(OUT, f"{prefix}-slide{i}.png")).convert("RGB") for i in range(7)]
        w = 300
        h = int(ims[0].height * w / ims[0].width)
        cols, rows = 4, 2
        sheet = Image.new("RGB", (w * cols + 10 * (cols + 1), h * rows + 10 * (rows + 1)), (243, 248, 254))
        for i, im in enumerate(ims):
            sheet.paste(im.resize((w, h)), (10 + (i % cols) * (w + 10), 10 + (i // cols) * (h + 10)))
        path = os.path.join(OUT, "v37-hero-strip.png")
        sheet.save(path)
        okmsg(f"히어로 7장 스트립 저장: v37-hero-strip.png ({sheet.width}×{sheet.height})")
    except Exception as ex:
        note("스트립 생성 실패: " + str(ex))


def main():
    os.makedirs(OUT, exist_ok=True)
    print(f"BASE={BASE} · OUT={OUT}")
    try:
        sw = urllib.request.urlopen(BASE + "/sw.js", timeout=15).read().decode("utf-8", "replace")
        if SW not in sw:
            fail("sw.js", f"{SW} 캐시 이름이 아닙니다")
        else:
            okmsg(f"/sw.js 캐시 {SW}")
    except Exception as ex:
        fail("sw.js", "확인 실패: " + str(ex))
    check_manifest()

    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True, args=["--no-sandbox"])
        try:
            run_context(browser, "mobile-light", {"width": 390, "height": 844}, "light", v34.UA_ANDROID, True,
                        shot_prefix="v37-m", shot_home="v37-home-light.png", shot_splash="v37-boot-splash.png")
            make_strip("v37-m")
            run_context(browser, "mobile-dark", {"width": 390, "height": 844}, "dark", v34.UA_ANDROID, True,
                        shot_prefix=None, shot_home="v37-home-dark.png", shot_splash="v37-boot-splash-dark.png")
            run_context(browser, "small-360", {"width": 360, "height": 780}, "light", v34.UA_ANDROID, True,
                        shot_prefix=None, shot_home="v37-home-360.png", shot_splash=None)
            run_context(browser, "desktop", {"width": 1280, "height": 800}, "light", v34.UA_DESKTOP, False,
                        shot_prefix="v37-d", shot_home="v37-home-desktop.png", shot_splash="v37-boot-splash-desktop.png")
        finally:
            browser.close()

    print("\n=== 요약 ===")
    if problems:
        print(f"문 제 {len(problems)}건:")
        for x in problems:
            print("  -", x)
        sys.exit(1)
    print("전체 통과 — v37 헤더 브랜드 통합 · 히어로 천장 크롭(7장 안전) · 스플래시 중복 로고 0 ·", SW)


if __name__ == "__main__":
    main()
