#!/usr/bin/env python3
"""v36 — 스플래시 로고 정중앙 고정(점프 0px) · 홈 히어로 사진 전체 자동 맞춤(잘림 0% · 블러 0%).

검증 항목
  A. /sw.js 캐시 이름 htss-portal-v36
  B. #bootSplash — OS 스플래시와 하나로 이어지는 1개의 정중앙 로고
     · 실제 부팅 경로(/api/bootstrap 을 잠시 붙잡아 스플래시가 뜬 상태)로 표시 상태 측정
     · 배경색: 라이트 rgb(243,248,254)=#F3F8FE (manifest background_color) · 다크 rgb(6,11,20)=var(--bg)
     · 로고 요소 정확히 1개(.boot-mark 1 · img 1 = /icons/icon-512.png 512×512) · 192×192 표시
     · 로고 중심 좌표 = 뷰포트 (50%, 50%) 오차 ≤ 1px (라이트·다크·데스크톱 모두)
     · 중복 'HS2사업팀' / '휴먼TSS' 문구 0개 (.boot-name/.boot-sub/.boot-in 없음 · #bootSplash 텍스트는 ver.1 뿐)
     · 로딩 바(.boot-bar)는 로고 아래 고정 · 하단 ver.1 · 둥근 모서리/그림자 없음(radius 0 · shadow none)
     · 스크린샷: v36-boot-splash.png (390×844 라이트) · v36-boot-splash-dark.png · v36-boot-splash-desktop.png
  C. 홈 히어로 — 어떤 비율의 사진이든 원본 전체(잘림 0% · 블러 0%) 자동 맞춤
     · 7장 각각: 요소 상자·표시 영역(draw) 비율 == naturalWidth/naturalHeight 오차 ≤ 0.5%
       (fill 이면 박스 비율 == 원본 비율, contain 이면 그려진 영역 비율 == 원본 비율, 잘림 0)
     · 블러 배경 레이어(.home-hero-bg) 0개 · mask 없음 · img filter 없음 · 히어로 배경 var(--surface)
     · 높이 상한: 모바일 72vh · 데스크톱 560px. 상한 전에는 fill, 상한에 걸릴 때만 contain
     · 실제 4.5초 자동 순환 1바퀴(모바일 라이트): 7장 모두 같은 높이(흔들림 0) · 매 프레임 비율 0% 잘림
     · 데스크톱: 16:9 ↔ 9:16 전환 시 높이가 프레임당 30px 이하로 부드럽게 따라감(점프 0)
     · 새 사진 대비 자동 계산(heroFit 합성 비율 4:3 · 1:1 · 3:4 · 21:9 · 9:16) — 상한일 때만 contain
     · 스크린샷: v36-home-light.png (390×844 라이트) · v36-home-dark.png · v36-home-desktop.png
  D. 회귀: 홈 가로 넘침 0 · 콘솔/네트워크 오류 0 · 주요 라우트 정상 렌더

사용: python3 scripts/verify-v36.py http://127.0.0.1:3471 /workspace/downloads/group-portal-v36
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
OUT = sys.argv[2] if len(sys.argv) > 2 else "/workspace/downloads/group-portal-v36"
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

SW = "htss-portal-v36"
LIGHT_BG = "rgb(243, 248, 254)"     # #F3F8FE  (manifest background_color)
DARK_BG = "rgb(6, 11, 20)"          # #060B14  (var(--bg))
LIGHT_SURFACE = "rgb(255, 255, 255)"
DARK_SURFACE = "rgb(11, 19, 32)"

SPLASH_FACTS = """() => {
  const b = document.querySelector('#bootSplash');
  if (!b) return null;
  const r = b.getBoundingClientRect();
  const marks = [...document.querySelectorAll('#bootSplash .boot-mark')];
  const imgs = [...document.querySelectorAll('#bootSplash img')];
  const mark = marks[0], img = imgs[0];
  const mr = mark ? mark.getBoundingClientRect() : null;
  const ir = img ? img.getBoundingClientRect() : null;
  const mcs = mark ? getComputedStyle(mark) : null;
  const bar = document.querySelector('#bootSplash .boot-bar');
  const br = bar ? bar.getBoundingClientRect() : null;
  const ver = document.querySelector('#bootSplash .boot-ver');
  const vr = ver ? ver.getBoundingClientRect() : null;
  const cx = (el) => { const q = el.getBoundingClientRect(); return (q.left + q.right) / 2; };
  const cy = (el) => { const q = el.getBoundingClientRect(); return (q.top + q.bottom) / 2; };
  return {
    visible: !b.hidden && getComputedStyle(b).display !== 'none' && r.width >= innerWidth - 0.5 && r.height >= innerHeight - 0.5,
    bg: getComputedStyle(b).backgroundColor,
    text: b.textContent.replace(/\\s+/g, ' ').trim(),
    hasHs2: /HS2사업팀/.test(b.textContent), hasHuman: /휴먼TSS/.test(b.textContent),
    marks: marks.length, imgs: imgs.length,
    imgSrc: img ? img.getAttribute('src') : '', imgNat: img ? img.naturalWidth + 'x' + img.naturalHeight : '',
    imgComplete: !!(img && img.complete && img.naturalWidth > 0),
    imgW: ir ? ir.width : 0, imgH: ir ? ir.height : 0,
    markW: mr ? mr.width : 0, markH: mr ? mr.height : 0,
    imgDx: ir ? Math.abs(cx(img) - innerWidth / 2) : 999, imgDy: ir ? Math.abs(cy(img) - innerHeight / 2) : 999,
    markDx: mr ? Math.abs(cx(mark) - innerWidth / 2) : 999, markDy: mr ? Math.abs(cy(mark) - innerHeight / 2) : 999,
    radius: mcs ? mcs.borderRadius : '', shadow: mcs ? mcs.boxShadow : '', mcsBg: mcs ? mcs.backgroundColor : '',
    vw: innerWidth, vh: innerHeight,
    bar: br ? { w: br.width, h: br.height, top: br.top, left: br.left, right: br.right, below: !!(ir && br.top >= ir.bottom) } : null,
    ver: ver ? { text: ver.textContent.trim(), w: vr.width, h: vr.height, bottomGap: innerHeight - vr.bottom, visible: vr.width > 0 } : null,
    dupEls: document.querySelectorAll('.boot-name, .boot-sub, .boot-in').length,
    barCount: document.querySelectorAll('#bootSplash .boot-bar').length,
    verCount: document.querySelectorAll('#bootSplash .boot-ver').length,
    maxZ: getComputedStyle(b).zIndex,
  };
}"""

HERO_ALL_FACTS = """() => {
  const hero = document.querySelector('.home-hero.bleed');
  if (!hero) return null;
  const slides = [...document.querySelectorAll('.home-hero .hero-slide')];
  const out = [];
  for (let i = 0; i < slides.length; i++) {
    const s = slides[i];
    slides.forEach((x, k) => { x.classList.toggle('is-active', k === i); x.classList.remove('is-prev'); });
    hero._heroH = null; hero._heroMode = null;
    hero.style.removeProperty('--hero-h'); hero.style.removeProperty('--hero-fit'); hero.style.removeProperty('--hero-pos'); hero.style.removeProperty('--hero-ar');
    hero.style.transition = 'none';
    if (s.complete && s.naturalWidth > 0) heroFit(s, false);
    const hr = hero.getBoundingClientRect();
    const cs = getComputedStyle(s);
    const nw = s.naturalWidth, nh = s.naturalHeight, ar = nw / nh;
    const boxW = hr.width, boxH = hr.height;
    let drawW, drawH;
    if (cs.objectFit === 'contain') { const sc = Math.min(boxW / nw, boxH / nh); drawW = nw * sc; drawH = nh * sc; }
    else if (cs.objectFit === 'cover') { const sc = Math.max(boxW / nw, boxH / nh); drawW = nw * sc; drawH = nh * sc; }
    else { drawW = boxW; drawH = boxH; }
    out.push({
      i, src: (s.currentSrc || s.getAttribute('src') || '').split('/').pop(), nat: nw + 'x' + nh, natRatio: ar,
      boxW, boxH, boxRatio: boxW / boxH, fit: cs.objectFit, pos: cs.objectPosition,
      drawW, drawH, drawRatio: drawW / drawH,
      cropW: Math.max(0, drawW - boxW), cropH: Math.max(0, drawH - boxH),
      mask: cs.webkitMaskImage || cs.maskImage || 'none', filter: cs.filter,
      heroH: boxH, heroVar: hero.style.getPropertyValue('--hero-h'), heroAr: hero.style.getPropertyValue('--hero-ar'),
      bg: getComputedStyle(hero).backgroundColor,
    });
  }
  return out;
}"""


def check_splash(page, where, theme, shot_name=None):
    """붙잡아 둔 /api/bootstrap 로 실제 부팅 스플래시 상태를 측정한다."""
    want_bg = DARK_BG if theme == "dark" else LIGHT_BG
    page.wait_for_selector("#bootSplash:not([hidden])", timeout=15000)
    page.wait_for_function("() => { const i = document.querySelector('#bootSplash .boot-mark img'); return !!(i && i.complete && i.naturalWidth > 0); }", timeout=15000)
    page.wait_for_timeout(180)
    f = page.evaluate(SPLASH_FACTS)
    if not f:
        fail(where, "스플래시(#bootSplash)가 없습니다")
        return
    if not f["visible"]:
        fail(where, f"스플래시가 화면 전체를 덮지 않았거나 숨겨져 있습니다: {f}")
    if f["bg"] != want_bg:
        fail(where, f"스플래시 배경색 {f['bg']} != 기대 {want_bg}")
    if f["marks"] != 1 or f["imgs"] != 1:
        fail(where, f"스플래시 로고 요소가 1개가 아닙니다: .boot-mark {f['marks']}개 · img {f['imgs']}개")
    if f["imgSrc"] != "/icons/icon-512.png" or f["imgNat"] != "512x512" or not f["imgComplete"]:
        fail(where, f"스플래시 로고 이미지가 /icons/icon-512.png(512×512)가 아닙니다: {f['imgSrc']} {f['imgNat']} complete={f['imgComplete']}")
    if abs(f["imgW"] - 192) > 0.6 or abs(f["imgH"] - 192) > 0.6:
        fail(where, f"스플래시 로고 크기가 192×192가 아닙니다: {f['imgW']:.1f}×{f['imgH']:.1f}")
    if f["imgDx"] > 1.0 or f["imgDy"] > 1.0:
        fail(where, f"스플래시 로고 중심이 뷰포트 정중앙에서 {f['imgDx']:.2f}px, {f['imgDy']:.2f}px 벗어났습니다 (뷰포트 {f['vw']}×{f['vh']})")
    if f["markDx"] > 1.0 or f["markDy"] > 1.0:
        fail(where, f"스플래시 로고 타일 중심이 정중앙에서 {f['markDx']:.2f}px, {f['markDy']:.2f}px 벗어났습니다")
    if abs(f["markW"] - 192) > 0.6 or abs(f["markH"] - 192) > 0.6:
        fail(where, f"스플래시 로고 타일 크기 {f['markW']:.1f}×{f['markH']:.1f} != 192×192")
    if f["hasHs2"] or f["hasHuman"] or f["text"] != "ver.1":
        fail(where, f"스플래시에 중복 문구/다른 텍스트가 있습니다: '{f['text']}' (HS2사업팀={f['hasHs2']} · 휴먼TSS={f['hasHuman']})")
    if f["dupEls"] != 0:
        fail(where, f"중복 문구 요소(.boot-name/.boot-sub/.boot-in)가 {f['dupEls']}개 남아 있습니다")
    if f["barCount"] != 1 or not f["bar"]:
        fail(where, f"로딩 바(.boot-bar)가 1개가 아닙니다: {f['barCount']}")
    elif not f["bar"]["below"] or abs(f["bar"]["h"] - 3) > 0.6 or abs(f["bar"]["w"] - 96) > 1:
        fail(where, f"로딩 바 위치/크기 이상(로고 아래 96×3이어야): {f['bar']}")
    if f["verCount"] != 1 or not f["ver"] or f["ver"]["text"] != "ver.1" or not f["ver"]["visible"] or f["ver"]["bottomGap"] < 0:
        fail(where, f"하단 ver.1 표기 이상: {f['ver']} count={f['verCount']}")
    if f["radius"] not in ("0px",) or f["shadow"] not in ("none", ""):
        fail(where, f"스플래시 로고 타일에 둥근 모서리/그림자가 남아 있습니다: radius={f['radius']} shadow={f['shadow'][:60]}")
    if shot_name:
        try:
            page.evaluate("() => { const t = document.querySelector('#toast'); if (t) t.classList.remove('on'); }")
            path = os.path.join(OUT, shot_name)
            page.screenshot(path=path)
            okmsg(f"스플래시 스크린샷 저장: {shot_name}")
        except Exception as ex:
            note("스플래시 스크린샷 실패: " + str(ex))
    note(f"{where}: 배경 {f['bg']} · 로고 1개 {f['imgW']:.0f}×{f['imgH']:.0f} · 중심오차 ({f['imgDx']:.2f}, {f['imgDy']:.2f})px / 뷰포트 {f['vw']}×{f['vh']} · "
         f"텍스트 '{f['text']}' · 바 아래간격 {f['bar']['top'] - (f['vh'] / 2 + 96):.1f}px · ver.1 하단 {f['ver']['bottomGap']:.0f}px")
    okmsg(f"{where}: 스플래시 로고 1개·중복 문구 0개·정중앙 오차 ({f['imgDx']:.2f}, {f['imgDy']:.2f})px · 배경 {f['bg']}")


def check_hero(page, where, theme, shot_name=None, full_cycle=False):
    go(page, "#/", 700)
    page.wait_for_selector(".home-hero.bleed .hero-slide.is-active", state="visible", timeout=8000)
    page.wait_for_function("() => [...document.querySelectorAll('.home-hero .hero-slide')].every(s => s.complete && s.naturalWidth > 0)", timeout=20000)
    page.wait_for_timeout(700)
    want_surface = DARK_SURFACE if theme == "dark" else LIGHT_SURFACE
    vh = page.evaluate("() => innerHeight")
    vw = page.evaluate("() => innerWidth")
    mobile = vw < 700
    cap = vh * 0.72 if mobile else 560
    facts = page.evaluate(HERO_ALL_FACTS)
    if not facts or len(facts) != 7:
        fail(where, f"홈 히어로 사진이 7장이 아닙니다: {len(facts or [])}")
        return
    blur_layers = page.evaluate("() => document.querySelectorAll('.home-hero-bg').length")
    if blur_layers != 0:
        fail(where, f"히어로 블러 배경 레이어가 {blur_layers}개 있습니다")
    rows = []
    for c in facts:
        if c["nat"] == "0x0":
            fail(where, f"히어로 {c['i'] + 1}번째 사진 로드 실패")
            continue
        rel = abs(c["drawRatio"] / c["natRatio"] - 1)
        if rel > 0.005:
            fail(where, f"히어로 {c['i'] + 1}번째({c['src']}) 표시 비율 {c['drawRatio']:.4f} != 원본 {c['natRatio']:.4f} ({rel * 100:.2f}% 왜곡) fit={c['fit']}")
        if c["cropW"] > 0.75 or c["cropH"] > 0.75:
            fail(where, f"히어로 {c['i'] + 1}번째({c['src']})가 잘렸습니다: crop {c['cropW']:.1f}×{c['cropH']:.1f}px fit={c['fit']}")
        if c["mask"] not in ("none", "") or c["filter"] not in ("none", ""):
            fail(where, f"히어로 {c['i'] + 1}번째({c['src']})에 마스크/필터가 남아 있습니다: mask={c['mask'][:50]} filter={c['filter']}")
        if c["boxH"] > cap + 0.6:
            fail(where, f"히어로 {c['i'] + 1}번째 높이 {c['boxH']:.1f}px > 상한 {cap:.1f}px")
        capped = c["boxH"] >= cap - 0.6
        if capped:
            if c["fit"] != "contain":
                fail(where, f"히어로 {c['i'] + 1}번째는 상한({cap:.0f}px)에 걸렸는데 contain 이 아닙니다: {c['fit']}")
            if c["drawW"] > c["boxW"] + 0.6 or c["drawH"] > c["boxH"] + 0.6:
                fail(where, f"히어로 {c['i'] + 1}번째 contain 영역이 박스 밖으로 나갔습니다")
        else:
            if c["fit"] != "fill":
                fail(where, f"히어로 {c['i'] + 1}번째는 상한 전인데 fill 이 아닙니다: {c['fit']}")
            if abs(c["boxH"] - c["boxW"] / c["natRatio"]) > 0.6:
                fail(where, f"히어로 {c['i'] + 1}번째 높이 {c['boxH']:.1f}px != width 100% 원본 비율 {c['boxW'] / c['natRatio']:.1f}px")
            if abs(c["boxW"] - vw) > 1.5 and abs(c["boxW"] - (vw - 28)) > 1.5:
                note(f"{where}: 히어로 폭 {c['boxW']:.1f}px (뷰포트 {vw})")
        if c["bg"] != want_surface:
            fail(where, f"히어로 배경 {c['bg']} != var(--surface) {want_surface}")
        rows.append(f"{c['src']} {c['nat']} {c['fit']} h={c['boxH']:.0f} 비율오차 {rel * 100:.2f}%")
    note(f"{where}: 7장 — " + " · ".join(rows))
    okmsg(f"{where}: 7장 모두 표시비율 == 원본비율(잘림 0% · 블러 레이어 0개 · 마스크 0) · 상한 {cap:.0f}px")

    # 실제 4.5초 자동 순환 관찰 — 높이 흔들림/점프·매 프레임 비율
    page.evaluate("() => { stopHeroSlides(); startHeroSlides(); }")
    page.wait_for_timeout(400)
    duration = 34500 if full_cycle else 10500
    page.evaluate("""(ms) => {
      const hero = document.querySelector('.home-hero.bleed');
      const slides = [...document.querySelectorAll('.home-hero .hero-slide')];
      const rec = window.__hv = { frames: [], errors: [], started: performance.now(), seen: new Set() };
      const tick = () => {
        const t = performance.now() - rec.started;
        const ai = slides.findIndex(s => s.classList.contains('is-active'));
        const hr = hero.getBoundingClientRect();
        const s = slides[ai]; if (!s) return;
        const cs = getComputedStyle(s);
        const nw = s.naturalWidth, nh = s.naturalHeight, ar = nw / nh;
        let drawW, drawH;
        if (cs.objectFit === 'contain') { const sc = Math.min(hr.width / nw, hr.height / nh); drawW = nw * sc; drawH = nh * sc; }
        else { drawW = hr.width; drawH = hr.height; }
        const ratioErr = Math.abs((drawW / drawH) / ar - 1);
        if (rec.seen.size === 0 || rec.seen.values().next().value !== ai) { /* noop */ }
        rec.frames.push({ t: Math.round(t), ai, h: Math.round(hr.height * 10) / 10, ratioErr: Math.round(ratioErr * 1e5) / 1e5,
                          fit: cs.objectFit, capped: hr.height >= (innerWidth < 700 ? innerHeight * 0.72 : 560) - 0.6 });
        rec.seen.add(ai);
        if (t < ms) requestAnimationFrame(tick); else rec.done = true;
      };
      requestAnimationFrame(tick);
    }""", duration)
    page.wait_for_function("() => window.__hv && window.__hv.done", timeout=duration + 15000)
    rec = page.evaluate("""() => { const r = window.__hv; const seenOrder = []; let prev = -1;
      for (const f of r.frames) { if (f.ai !== prev) { seenOrder.push(f.ai); prev = f.ai; } }
      return { n: r.frames.length, seen: [...r.seen], seenOrder, frames: r.frames,
               maxRatioErr: Math.max(...r.frames.map(f => f.ratioErr)),
               minH: Math.min(...r.frames.map(f => f.h)), maxH: Math.max(...r.frames.map(f => f.h)) }; }""")
    # 높이 점프: 프레임 사이 변화량
    max_step = 0.0
    step_at = None
    fr = rec["frames"]
    for a, b in zip(fr, fr[1:]):
        dt = max(1, b["t"] - a["t"])
        step = abs(b["h"] - a["h"])
        if step > max_step:
            max_step, step_at = step, (a["t"], b["t"], a["h"], b["h"])
    if rec["maxRatioErr"] > 0.005:
        fail(where, f"자동 순환 중 표시 비율 오차 최대 {rec['maxRatioErr'] * 100:.2f}% (잘림 발생)")
    if max_step > 30:
        fail(where, f"자동 순환 중 히어로 높이가 한 프레임에 {max_step:.1f}px 튀었습니다: {step_at}")
    if mobile and (rec["maxH"] - rec["minH"]) > 1.0:
        fail(where, f"모바일 자동 순환 중 히어로 높이가 흔들립니다: {rec['minH']}~{rec['maxH']}px")
    want_changes = 7 if full_cycle else 2
    if len(rec["seen"]) < min(want_changes, 7) and full_cycle:
        fail(where, f"자동 순환이 한 바퀴 돌지 않았습니다: 본 사진 {sorted(rec['seen'])}")
    elif len(rec["seen"]) < 2:
        fail(where, f"자동 순환이 일어나지 않았습니다: 본 사진 {sorted(rec['seen'])}")
    note(f"{where}: 자동 순환 {duration / 1000:.1f}초 · 프레임 {rec['n']} · 사진 순서 {rec['seenOrder']} · 높이 {rec['minH']}~{rec['maxH']}px · "
         f"프레임 최대 높이 변화 {max_step:.1f}px @ {step_at} · 비율오차 최대 {rec['maxRatioErr'] * 100:.2f}%")
    okmsg(f"{where}: 자동 순환 — 높이 흔들림/점프 0(프레임 최대 {max_step:.1f}px) · 순환 중 비율 오차 최대 {rec['maxRatioErr'] * 100:.2f}%")

    # 새 사진(임의 비율) 자동 계산 — heroFit 합성 비율
    cases = [(1600, 1200), (1000, 1000), (1200, 1600), (2100, 900), (756, 1344), (3000, 600)]
    syn = page.evaluate("""(cases) => {
      const hero = document.querySelector('.home-hero.bleed');
      const w = hero.clientWidth;
      const vh = innerHeight, mobile = innerWidth < 700;
      const cap = mobile ? vh * 0.72 : 560;
      const out = [];
      for (const [nw, nh] of cases) {
        hero._heroH = null; hero._heroMode = null; hero.style.transition = 'none';
        hero.style.removeProperty('--hero-h'); hero.style.removeProperty('--hero-fit'); hero.style.removeProperty('--hero-pos');
        heroFit({ naturalWidth: nw, naturalHeight: nh }, false);
        const hr = hero.getBoundingClientRect();
        const ar = nw / nh, natural = w / ar, capped = natural > cap + 0.5;
        out.push({ nw, nh, boxW: hr.width, boxH: hr.height, expH: Math.round(Math.min(cap, natural) * 10) / 10,
                   fit: hero.style.getPropertyValue('--hero-fit'), capped, cap, expFit: capped ? 'contain' : 'fill',
                   ratioErr: Math.abs((hr.width / hr.height) / ar - 1) });
      }
      return out;
    }""", cases)
    for c in syn:
        if abs(c["boxH"] - c["expH"]) > 0.6:
            fail(where, f"heroFit 합성 {c['nw']}×{c['nh']}: 높이 {c['boxH']:.1f} != 기대 {c['expH']:.1f}")
        if c["fit"] != c["expFit"]:
            fail(where, f"heroFit 합성 {c['nw']}×{c['nh']}: fit {c['fit']} != 기대 {c['expFit']}")
        if not c["capped"] and c["ratioErr"] > 0.005:
            fail(where, f"heroFit 합성 {c['nw']}×{c['nh']}: fill 비율 오차 {c['ratioErr'] * 100:.2f}%")
    okmsg(f"{where}: 새 사진 임의 비율 6종 자동 계산 OK — " + " · ".join(f"{c['nw']}×{c['nh']}→{c['fit']} {c['boxH']:.0f}px" for c in syn))
    # 원래 상태 복원
    page.evaluate("() => { const hero = document.querySelector('.home-hero.bleed'); hero._heroH = null; hero._heroMode = null; hero.style.transition = ''; hero.style.removeProperty('--hero-h'); hero.style.removeProperty('--hero-fit'); hero.style.removeProperty('--hero-pos'); startHeroSlides(); }")
    page.wait_for_timeout(700)

    if shot_name:
        try:
            page.evaluate("() => { const t = document.querySelector('#toast'); if (t) t.classList.remove('on'); }")
            page.wait_for_timeout(120)
            page.screenshot(path=os.path.join(OUT, shot_name))
            okmsg(f"홈 스크린샷 저장: {shot_name}")
        except Exception as ex:
            note("홈 스크린샷 실패: " + str(ex))


def run_context(browser, label, viewport, theme, ua, is_mobile, shot_splash=None, shot_home=None, full_cycle=False):
    print(f"\n=== [{label}] {viewport['width']}×{viewport['height']} {theme} ===")
    ctx = browser.new_context(viewport=viewport, device_scale_factor=2, color_scheme=theme,
                              user_agent=ua, is_mobile=is_mobile, has_touch=is_mobile, locale="ko-KR")
    page = ctx.new_page()
    watch = v34.Watch(page)
    v34.login(page, v34.ADMIN, watch)

    # 실제 부팅 경로 — /api/bootstrap 을 붙잡아 스플래시가 표시된 순간을 측정
    held = []
    def hold(route):
        held.append(route)
    page.route("**/api/bootstrap", hold)
    page.reload(wait_until="load")
    try:
        check_splash(page, f"splash-{label}", theme, shot_splash)
    finally:
        page.unroute("**/api/bootstrap")
        for rt in held:
            try:
                rt.continue_()
            except Exception as ex:
                note(f"{label}: held route continue 실패(무시): {str(ex)[:80]}")
        page.wait_for_selector("#app", state="visible", timeout=25000)
        page.wait_for_timeout(900)

    check_hero(page, f"hero-{label}", theme, shot_home, full_cycle=full_cycle)
    m = v34.measure(page, f"home-{label}", watch, check_clip=False)
    if m["over"] > 1:
        fail(f"home-{label}", f"홈 가로 넘침 {m['over']}px")
    # 주요 라우트 회귀(간단)
    for h in ["#/menu", "#/changelog", "#/safety", "#/reports", "#/about"]:
        go(page, h, 520)
        v34.measure(page, f"{label} {h}", watch, check_clip=False)
    watch.drain(f"{label}")
    ctx.close()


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

    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True, args=["--no-sandbox"])
        try:
            run_context(browser, "mobile-light", {"width": 390, "height": 844}, "light", v34.UA_ANDROID, True,
                        shot_splash="v36-boot-splash.png", shot_home="v36-home-light.png", full_cycle=True)
            run_context(browser, "mobile-dark", {"width": 390, "height": 844}, "dark", v34.UA_ANDROID, True,
                        shot_splash="v36-boot-splash-dark.png", shot_home="v36-home-dark.png", full_cycle=False)
            run_context(browser, "desktop", {"width": 1280, "height": 800}, "light", v34.UA_DESKTOP, False,
                        shot_splash="v36-boot-splash-desktop.png", shot_home="v36-home-desktop.png", full_cycle=False)
        finally:
            browser.close()

    print("\n=== 요약 ===")
    if problems:
        print(f"문 제 {len(problems)}건:")
        for x in problems:
            print("  -", x)
        sys.exit(1)
    print("전체 통과 — v36 스플래시 로고 1개 정중앙 고정(오차 ≤1px) · 홈 히어로 7장 원본 비율 100%(잘림 0%·블러 0%) ·", SW)


if __name__ == "__main__":
    main()
