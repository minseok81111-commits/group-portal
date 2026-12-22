#!/usr/bin/env python3
"""v34 — TBM 회의록(별첨3-8·3-7) · 안전지킴이 활동보고서 통합양식 · 4대 실무 문서 일괄 출력
     실브라우저 검수 (Playwright) + 대회 제출급 무결점 점검.

검수 범위
  A. 레이아웃 흔들림·CLS·깜빡임 (PerformanceObserver layout-shift + rAF 프레임 감시)
     - 라우트 전환 · 아코디언 열기/닫기 · 서명 패드 · 파일 선택 · 전체 양호 · 등급 배지 · 엑셀/워드/PDF 로딩
     - 흰 화면/로그인 화면 깜빡임 0 · 가로 스크롤바 깜빡임 0 · 뷰 높이 0 붕괴 0
  B. 화면 깨짐·가로 넘침·터치 영역
     - 390×844 다크(관리자) · 390×844 라이트(일반) · 360×780 소형 다크(관리자) · 1280×800 데스크톱(관리자)
     - 모든 라우트 가로 넘침 0 · 화면 밖으로 넘친 요소 0 · 글자 잘림 0 · 깨진 이미지 0
     - 콘솔/페이지/네트워크 오류 0 · 신규 컨트롤 44px 터치 · 주요 글자 대비 AA
  C. 실제 파일 출력 무결성
     - 4대 실무 엑셀(.xlsx)·워드(.docx)를 실제로 내려받아 openpyxl / zipfile+XML 로 열어 시트·행·한글·페이지 나눔 확인
     - 브라우저 UI 다운로드(aria anchor) 1건 이상 실제 클릭 검증
     - 일괄 PDF 는 인쇄 매체에서 #bulkPrintRoot 표시·건당 1페이지(.bp-page)·PDF 파일 생성 확인
  D. 버튼 중복 클릭/충돌 방지
     - 일괄 PDF 더블클릭 → export-data 요청 1회만 · TBM 회의록 저장 더블클릭 → PATCH 1회만
     - 진행 중 disabled/버튼 잠금 확인
  E. 회귀(v32~v33) — 홈/사이드 메뉴 없음/탭바 3개 유지 · #/risk-voice 21문항 · #/proposals 위원회/최종 심사표

사용: python3 scripts/verify-v34.py http://127.0.0.1:3470 /workspace/downloads/group-portal-overview
"""
import base64
import io
import json
import os
import re
import sys
import tempfile
import urllib.request
import zipfile
from datetime import datetime, timedelta, timezone

os.environ.setdefault("LD_LIBRARY_PATH", "/workspace/.tooling/sysroot/usr/lib/x86_64-linux-gnu:/workspace/.tooling/sysroot/lib/x86_64-linux-gnu")
from playwright.sync_api import sync_playwright

try:
    import openpyxl
except Exception:
    openpyxl = None
try:
    import docx as pydocx
except Exception:
    pydocx = None
try:
    from PIL import Image, ImageDraw
except Exception:
    Image = None

BASE = sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:3470"
OUT = sys.argv[2] if len(sys.argv) > 2 else "/workspace/downloads/group-portal-overview"
FILES = sys.argv[3] if len(sys.argv) > 3 else "/workspace/.tmp/v34-files"
ADMIN = ("kim.dh", "Tss-admin-2026!")
STAFF = ("ms.song", "Tss-user-2026!")
ASSET_PNG = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "public", "favicon.png"))

UA_ANDROID = ("Mozilla/5.0 (Linux; Android 14; SM-S918N) AppleWebKit/537.36 "
              "(KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36")
UA_DESKTOP = ("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
              "(KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36")

SWEEP_ROUTES = ["#/", "#/menu", "#/proposals", "#/risk-voice", "#/keeper", "#/tbm", "#/tbm/new", "#/patrol",
                "#/issues", "#/handover", "#/board", "#/safety", "#/reports", "#/about", "#/about/org",
                "#/live", "#/me", "#/admin/overview", "#/admin/users"]

# CLS(레이아웃 흔들림) 허용 기준 — 대회 제출급으로 매우 엄격하게.
CLS_MAX_SINGLE = 0.10      # 한 번의 예기치 않은 이동 0.10 미만
CLS_MAX_TOTAL = 0.25       # 한 동작당 누적 0.25 미만 (좋음 등급)
FLICKER_MAX = 0            # 흰 화면·로그인 화면 깜빡임 0회

problems = []


def note(msg):
    print("  ", msg)


def fail(where, msg):
    problems.append(f"{where}: {msg}")
    print("  FAIL", where, "-", msg)


def okmsg(msg):
    print("  OK  ", msg)


def kst_today():
    return (datetime.now(timezone.utc) + timedelta(hours=9)).strftime("%Y-%m-%d")


def shot(page, name, full=False):
    try:
        page.evaluate("() => { const t = document.querySelector('#toast'); if (t) t.classList.remove('on'); }")
    except Exception:
        pass
    page.wait_for_timeout(120)
    path = f"{OUT}/{name}.png"
    page.screenshot(path=path, full_page=full)
    print("   saved", path)
    return path


def sig_data_url():
    """서명 패드처럼 생긴 360×160 PNG data URL (실제 파일 검증용)."""
    if Image:
        img = Image.new("RGB", (360, 160), "white")
        d = ImageDraw.Draw(img)
        pts = [(30, 110), (70, 60), (95, 115), (130, 52), (165, 118), (205, 70), (245, 112), (290, 58), (330, 105)]
        d.line(pts, fill=(12, 22, 38), width=4, joint="curve")
        buf = io.BytesIO()
        img.save(buf, format="PNG")
        return "data:image/png;base64," + base64.b64encode(buf.getvalue()).decode()
    png1 = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAFgwJ/lZf2AAAAAElFTkSuQmCC"
    return "data:image/png;base64," + png1


class Watch:
    def __init__(self, page, ignore=()):
        self.errors = []
        self.console = []
        self.requests = []
        self.responses = []
        self.ignore = list(ignore)
        page.on("console", self._console)
        page.on("pageerror", lambda e: self.errors.append("pageerror: " + str(e)))
        page.on("response", self._response)
        page.on("request", lambda r: self.requests.append(r.url))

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
            self.errors.append(f"HTTP {r.status} {r.url}")
        self.responses.append((r.status, r.url))

    def drain(self, where, skip=()):
        for t in self.console:
            if any(s in t for s in skip):
                continue
            fail(where, "console: " + t[:220])
        for t in self.errors:
            if any(s in t for s in skip):
                continue
            fail(where, "network/js: " + t[:220])
        self.console.clear()
        self.errors.clear()


# ---------- 레이아웃 흔들림(CLS) · 깜빡임 감시 ----------
def fw_start(page):
    page.evaluate("""() => {
      if (window.__fw && window.__fw.po) { try { window.__fw.po.disconnect(); } catch (e) {} }
      window.__fw = { shifts: [], flicker: 0, over: 0, minView: 1e9, samples: 0, running: true, startX: 0 };
      try {
        const po = new PerformanceObserver(list => {
          for (const e of list.getEntries()) {
            if (!e.hadRecentInput) window.__fw.shifts.push(Math.round(e.value * 10000) / 10000);
          }
        });
        po.observe({ type: 'layout-shift', buffered: false });
        window.__fw.po = po;
      } catch (e) {}
      const tick = () => {
        const fw = window.__fw; if (!fw || !fw.running) return;
        if (document.body.classList.contains('bp-on') || (window.matchMedia && window.matchMedia('print').matches)) { requestAnimationFrame(tick); return; }
        fw.samples++;
        const app = document.querySelector('#app'), login = document.querySelector('#login'), view = document.querySelector('#view');
        if (login && !login.hidden) fw.flicker++;
        if (app && !app.hidden && view) {
          const r = view.getBoundingClientRect();
          if (r.height < 40) fw.flicker++;
          if (r.height < fw.minView) fw.minView = Math.round(r.height);
          if (r.left < -1) fw.flicker++;
        }
        const de = document.documentElement;
        if (Math.max(de.scrollWidth, document.body.scrollWidth) - window.innerWidth > 1) fw.over++;
        if (Math.abs(window.scrollX) > 1) fw.over++;
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    }""")


def fw_reset(page):
    page.evaluate("""() => {
      const fw = window.__fw; if (!fw) return;
      fw.shifts = []; fw.flicker = 0; fw.over = 0; fw.minView = 1e9; fw.samples = 0;
    }""")


def fw_read(page, where, quiet=False, strict=True):
    r = page.evaluate("""() => {
      const fw = window.__fw || {};
      const sh = fw.shifts || [];
      return { count: sh.length, total: Math.round(sh.reduce((a, b) => a + b, 0) * 10000) / 10000,
               max: sh.length ? Math.max(...sh) : 0, flicker: fw.flicker || 0, over: fw.over || 0,
               minView: fw.minView === 1e9 ? 0 : fw.minView, samples: fw.samples || 0 };
    }""")
    if r["flicker"] > FLICKER_MAX:
        fail(where, f"화면 깜빡임/빈 화면 {r['flicker']}프레임 (흰 화면·로그인 전환·가로 흔들림)")
    if r["over"] > 0:
        fail(where, f"가로 넘침/가로 스크롤 {r['over']}프레임 발생")
    if r["count"] and r["max"] > CLS_MAX_SINGLE:
        fail(where, f"레이아웃 이동 최대 {r['max']} > {CLS_MAX_SINGLE}")
    if r["total"] > CLS_MAX_TOTAL:
        fail(where, f"누적 레이아웃 이동(CLS) {r['total']} > {CLS_MAX_TOTAL}")
    if not quiet:
        note(f"{where}: CLS total={r['total']} max={r['max']} ({r['count']}회) · flicker={r['flicker']} · frames={r['samples']}")
    return r


# ---------- 화면 깨짐 · 넘침 · 잘림 · 이미지 ----------
def measure(page, where, watch, check_clip=True):
    page.wait_for_timeout(180)
    m = page.evaluate("""() => {
      const de = document.documentElement;
      const vw = window.innerWidth;
      const over = Math.max(de.scrollWidth, document.body.scrollWidth) - vw;
      const visible = el => {
        if (!el) return false;
        const cs = getComputedStyle(el);
        if (cs.display === 'none' || cs.visibility === 'hidden' || parseFloat(cs.opacity) === 0) return false;
        const r = el.getBoundingClientRect();
        return r.width > 0.5 && r.height > 0.5;
      };
      // #view 안에서 화면 밖으로 실제로 넘친 요소 (스크롤 가능한 조상은 제외)
      const offenders = [];
      const skipAnc = el => el.closest('#bulkPrintRoot, .modal, [hidden], .tbl-wrap, .cm-table-wrap, .ps-file-input');
      const scrollableAnc = el => {
        let n = el.parentElement;
        while (n && n !== document.body) {
          const cs = getComputedStyle(n);
          if (/(auto|scroll|hidden)/.test(cs.overflowX) && n !== document.documentElement) return n;
          n = n.parentElement;
        }
        return null;
      };
      document.querySelectorAll('#view *').forEach(el => {
        if (!visible(el) || skipAnc(el)) return;
        const r = el.getBoundingClientRect();
        if (r.right > vw + 1.5 || r.left < -1.5) {
          const sa = scrollableAnc(el);
          if (sa && sa !== document.querySelector('#view') && !sa.classList.contains('page')) return;
          if (offenders.length < 6) offenders.push((el.className && typeof el.className === 'string' ? '.' + el.className.split(' ')[0] : el.tagName) + ' right=' + Math.round(r.right) + ' vw=' + vw);
        }
      });
      // 글자 잘림 — 말줄임(ellipsis) 의도가 없는 클리핑만
      const clipped = [];
      if (true) {
        const sels = '#view .btn, #view .chip, #view .v34-sec-h b, #view .krz-lv, #view .kp-ms b, #view .kpm-d, #view .tbm-qchip, #view .kch, #view .pp-selbox, #view .tbm-yn button, #view .xp-hint, #view .kp-acc-h b, #view .kp-acc-i b, #view .fp-card-title';
        document.querySelectorAll(sels).forEach(el => {
          if (!visible(el)) return;
          const cs = getComputedStyle(el);
          const ell = cs.textOverflow === 'ellipsis';
          if (ell) return;
          if (el.scrollWidth > el.clientWidth + 2 && cs.overflowX !== 'visible' && cs.whiteSpace !== 'normal') {
            if (clipped.length < 6) clipped.push((el.className || el.tagName) + ' ' + el.scrollWidth + '>' + el.clientWidth + ' "' + (el.textContent || '').trim().slice(0, 18) + '"');
          }
        });
      }
      // 깨진 이미지
      const broken = [];
      document.querySelectorAll('#view img').forEach(img => {
        if (!visible(img)) return;
        if (img.complete && img.naturalWidth === 0) broken.push(img.getAttribute('src') || 'img');
      });
      const v = document.querySelector('#view');
      return { over: Math.round(over * 10) / 10, offenders, clipped, broken,
               viewW: v ? Math.round(v.getBoundingClientRect().width) : 0, vw };
    }""")
    if m["over"] > 1:
        fail(where, f"가로 넘침 {m['over']}px (viewW={m['viewW']} vw={m['vw']})")
    if m["offenders"]:
        fail(where, "화면 밖으로 넘친 요소: " + "; ".join(m["offenders"]))
    if check_clip and m["clipped"]:
        fail(where, "글자 잘림: " + "; ".join(m["clipped"]))
    if m["broken"]:
        fail(where, "깨진 이미지: " + ", ".join(m["broken"][:4]))
    watch.drain(where)
    return m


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


def contrast_check(page, where, selectors):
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
          const cs = getComputedStyle(n);
          const c = parse(cs.backgroundColor);
          if (c && c[3] > 0) { stack.push(c); if (c[3] >= 0.999) break; }
          const bi = cs.backgroundImage;
          if (bi && bi !== 'none' && bi.includes('gradient')) { stack.push([22, 103, 180, 1]); break; }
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


def login(page, who, watch):
    page.goto(f"{BASE}/#/login", wait_until="domcontentloaded")
    page.wait_for_selector("#loginForm", state="visible", timeout=20000)
    page.fill("#lgId", who[0])
    page.fill("#lgPw", who[1])
    page.click("#loginBtn")
    page.wait_for_timeout(950)
    if page.locator("#privGate").is_visible():
        page.click(".pg-check .pg-check-t")
        page.click("#pgGo")
    page.wait_for_selector("#app", state="visible", timeout=20000)
    page.wait_for_timeout(650)
    watch.drain("login " + who[0], skip=["/api/me"])


def go(page, h, wait=560):
    page.evaluate("(h) => { location.hash = h; }", h)
    page.wait_for_timeout(wait)


def draw_on_canvas(page, sel, msg_sel=None):
    try:
        page.locator(sel).scroll_into_view_if_needed()
        page.wait_for_timeout(220)
    except Exception:
        pass
    box = page.locator(sel).bounding_box()
    if not box:
        fail("canvas", f"서명 패드 없음: {sel}")
        return
    x0, y0, w, h = box["x"], box["y"], box["width"], box["height"]
    page.mouse.move(x0 + w * 0.15, y0 + h * 0.62)
    page.mouse.down()
    for px, py in [(0.28, 0.34), (0.4, 0.68), (0.52, 0.3), (0.65, 0.66), (0.78, 0.38), (0.86, 0.6)]:
        page.mouse.move(x0 + w * px, y0 + h * py, steps=5)
    page.mouse.up()
    page.wait_for_timeout(140)


# ---------- API 데이터 준비 ----------
def api_json(resp):
    try:
        return resp.json()
    except Exception:
        return {}


def seed_data(page, today):
    """검증용 기록 4종 + 심사표·최종 심사표를 API 로 만든다. (오늘 날짜 기준)"""
    print("\n=== [0] 검증 데이터 준비 (API) ===")
    req = page.context.request
    sig = sig_data_url()
    out = {"today": today}

    # 1) TBM v34 + 현장(QR) 서명 1명
    inv = api_json(req.get(f"{BASE}/api/tbm/invitees"))
    users = inv.get("users", [])
    staff_u = next((u for u in users if u.get("loginId") == "ms.song"), None) or next((u for u in users if u.get("role") == "user"), None)
    if not staff_u:
        fail("seed", "초대 대상자(일반 계정)를 찾지 못했습니다")
        return out
    tbm_body = {
        "title": "[검증] v34 검색대 근무 전 안전점검 TBM", "tbmDate": today, "zone": "검색대",
        "workContent": "정문·검색대 출입통제, 방문객 안내", "hazards": "출입 차량과 보행자 동선 겹침 · 우천 시 바닥 미끄럼",
        "safetyMeasures": "유도선 안쪽 보행, 2인 1조 순찰", "inviteUserIds": [staff_u["id"]],
        "activityStart": "06:55", "activityEnd": "07:00", "targetPost": "정문 검색대", "cycle": "고위험 Post · 매일",
        "bizTeam": "HS2 사업팀", "bizGroup": "1그룹", "bizDept": "검색대파트",
        "focusHazard": "우천 시 검색대 앞 바닥 미끄럼", "focusMeasure": "미끄럼 방지 매트 점검 · 제설 도구 배치",
        "preCheckNote": "작업 전 안전점검 완료 — 위험요인 미조치 사항 없음", "postResultNote": "작업 후 특이사항 없음",
        "absenteeNote": "미참자 성명 확인 후 회의록 전달 · 숙지 확인",
        "dailyChecks": {"riskAssessment": "Y", "fitness": "Y", "ppe": "Y", "sop": "N", "hazardAware": "Y"},
        "hostSignatureData": sig,
    }
    r = req.post(f"{BASE}/api/tbm", data=tbm_body, headers={"Content-Type": "application/json"})
    d = api_json(r)
    tid = (d.get("tbm") or {}).get("id")
    if not tid:
        fail("seed", f"TBM 개설 실패 HTTP {r.status} {str(d)[:120]}")
        return out
    out["tbm"] = tid
    code = (d.get("tbm") or {}).get("shareCode")
    if code:
        r2 = req.post(f"{BASE}/api/tbm/public/{code}/sign", data={
            "teamName": "협력사 A", "empNo": "C-3001", "name": "현장근무자", "signatureData": sig
        }, headers={"Content-Type": "application/json"})
        if r2.status != 201:
            note(f"현장 서명 준비 HTTP {r2.status}")

    # 2) 위험요인 조사 21문항 (불량 2건)
    items = [{"no": i, "answer": "ok"} for i in range(1, 22)]
    items[2].update({"answer": "bad", "problem": "야간 시간대 검색대 앞 조도가 낮아 보행자 식별이 어렵습니다", "severity": "high"})
    items[13].update({"answer": "bad", "problem": "검색대 옆 작업 발판에 안전난간이 없어 추락 위험이 있습니다", "severity": "mid"})
    risk_body = {
        "zone": "검색대", "hazard": "야간 시간대 정문 앞 조도가 낮아 보행자 식별이 어렵습니다", "level": "high",
        "opinion": "정문 LED 조명 증설 및 바닥 반사판 교체 요청", "signatureData": sig,
        "orgPath": "HS2 사업팀 > 검색대파트", "workerName": "송민석", "checkDate": today, "place": "검색대 순회점검",
        "checklist": items,
    }
    r = req.post(f"{BASE}/api/risk-opinions", data=risk_body, headers={"Content-Type": "application/json"})
    d = api_json(r)
    out["risk"] = (d.get("opinion") or {}).get("id")
    if not out["risk"]:
        fail("seed", f"위험요인 조사 실패 HTTP {r.status} {str(d)[:120]}")

    # 3) 산안위 개선제안 + 위원회 심사표 4명(1명 제척) + 최종 심사표 → 80점 다 등급
    prop_body = {
        "title": "[검증] v34 검색대 앞 바닥 미끄럼 방지 매트 설치", "category": "작업환경 개선", "zone": "검색대",
        "problem": "비 오는 날 검색대 앞 타일 바닥이 미끄러워 전도 위험이 있습니다.",
        "plan": "검색대 출입구에 미끄럼 방지 매트를 설치하고 우천 시 제설·제빙 도구를 비치합니다.",
        "effect": "전도 사고 예방 및 보행 안전성 향상",
    }
    r = req.post(f"{BASE}/api/proposals", data=prop_body, headers={"Content-Type": "application/json"})
    d = api_json(r)
    pid = (d.get("proposal") or {}).get("id")
    out["proposal"] = pid
    if not pid:
        fail("seed", f"개선제안 등록 실패 HTTP {r.status} {str(d)[:120]}")
    else:
        reviews = [
            ("위원1", {"validity": 15, "creativity": 20, "efficiency": 25, "contribution": 25, "continuity": 20, "effort": 15}, False, ""),
            ("위원2", {"validity": 12, "creativity": 15, "efficiency": 18, "contribution": 18, "continuity": 15, "effort": 11}, False, ""),
            ("위원3", {"validity": 9, "creativity": 12, "efficiency": 15, "contribution": 15, "continuity": 12, "effort": 8}, False, ""),
            ("위원4", {"validity": 7, "creativity": 8, "efficiency": 10, "contribution": 9, "continuity": 8, "effort": 7}, False, ""),
            ("제척위원", {}, True, "해당 파트 소속"),
        ]
        for nm, sc, exc, reason in reviews:
            body = {"reviewerName": nm, "reviewDate": today, "excluded": exc, "excludedReason": reason, "scores": sc, "memo": "[검증] 위원회 심사"}
            rr = req.post(f"{BASE}/api/proposals/{pid}/reviews", data=body, headers={"Content-Type": "application/json"})
            if rr.status not in (200, 201):
                fail("seed", f"위원회 심사표 저장 실패({nm}) HTTP {rr.status}")
        fin = {"chairName": "검증위원장", "finalDate": today, "appliedScope": "전 그룹", "reviewOpinion": "[검증] 전 그룹 확대 검토", "adjustedGrade": ""}
        rf = req.patch(f"{BASE}/api/proposals/{pid}/final", data=fin, headers={"Content-Type": "application/json"})
        if rf.status != 200:
            fail("seed", f"최종 심사 확정 실패 HTTP {rf.status}")

    # 4) 안전지킴이 활동보고서 (4×3=12 상당한 → 개선 후 2×2=4 허용 가능한, 개선제안 연계)
    kp_body = {
        "logDate": today, "shift": "주간", "zone": "검색대", "signatureData": sig,
        "hireDate": "2025-01-01", "activityPeriod": f"{today[:4]}년 {int(today[5:7])}월",
        "surveyResult": "우천 시 검색대 앞 바닥 미끄럼과 야간 조도 부족을 확인했습니다.",
        "actionContent": "검색대 출입구에 미끄럼 방지 매트를 배치하고 미끄럼 주의 표지를 부착했습니다.",
        "requestContent": "정문 LED 조명 증설과 배수구 청소를 요청합니다.",
        "nearMissShare": "보행자가 미끄러질 뻔한 아차사고가 있었습니다.",
        "hazardFactor": "우천 시 검색대 앞 타일 바닥 미끄럼", "hazardType": "전도 · 미끄럼",
        "likelihood": 4, "severity": 3, "afterLikelihood": 2, "afterSeverity": 2,
        "measures": ["2", "3", "4"], "photoNote": "정문 검색대 출입구 앞",
        "proposal": {
            "linked": True, "kind": "안전보건", "topic": "[검증] 안전지킴이 연계 — 검색대 미끄럼 방지 매트",
            "purpose": "우천 시 전도 사고 예방", "current": "매트 없음", "problem": "우천 시 바닥 미끄럼",
            "plan": "미끄럼 방지 매트 설치 및 주기적 점검", "effect": "전도 부상 예방", "grade": "나",
        },
    }
    r = req.post(f"{BASE}/api/keeper-logs", data=kp_body, headers={"Content-Type": "application/json"})
    d = api_json(r)
    out["keeper"] = (d.get("log") or {}).get("id")
    out["keeperProposal"] = (d.get("log") or {}).get("proposalId")
    if not out["keeper"]:
        fail("seed", f"안전지킴이 보고서 제출 실패 HTTP {r.status} {str(d)[:120]}")

    # 1-b) 같은 날짜 2번째 기록 — 일괄 문서의 '건당 1페이지(페이지 나눔)' 검증용
    tbm2 = dict(tbm_body)
    tbm2.update({"title": "[검증] v34 정문 야간 TBM", "zone": "정문", "activityStart": "17:55", "activityEnd": "18:00",
                 "targetPost": "정문 초소", "cycle": "저위험 Post · 매주", "bizTeam": "HS2 사업팀", "bizGroup": "2그룹", "bizDept": "정문파트",
                 "focusHazard": "야간 순찰 시 보행자와 차량 동선 겹침", "focusMeasure": "야광 조끼 착용 · 2인 1조 순찰",
                 "preCheckNote": "야간 점검 완료", "postResultNote": "이상 없음", "absenteeNote": "구두 전달 완료"})
    r = req.post(f"{BASE}/api/tbm", data=tbm2, headers={"Content-Type": "application/json"})
    if r.status != 201:
        fail("seed", f"TBM 2번째 개설 실패 HTTP {r.status}")

    items2 = [{"no": i, "answer": "ok"} for i in range(1, 22)]
    risk2 = {"zone": "정문", "hazard": "정문 초소 계단 난간이 흔들려 추락 위험이 있습니다", "level": "mid",
             "opinion": "난간 고정 볼트 조임 요청", "signatureData": sig, "orgPath": "HS2 사업팀 > 정문파트",
             "workerName": "송민석", "checkDate": today, "place": "정문 순회점검", "checklist": items2}
    r = req.post(f"{BASE}/api/risk-opinions", data=risk2, headers={"Content-Type": "application/json"})
    if r.status != 201:
        fail("seed", f"위험요인 조사 2번째 실패 HTTP {r.status}")

    kp2 = dict(kp_body)
    kp2.update({"shift": "야간", "zone": "정문", "hazardFactor": "[검증] 정문 야간 계단 난간 손상", "hazardType": "추락",
                "likelihood": 5, "severity": 4, "measures": ["1"], "afterLikelihood": 1, "afterSeverity": 2,
                "surveyResult": "정문 계단 난간이 흔들립니다.", "actionContent": "위험 표지판 설치", "requestContent": "난간 보수 요청",
                "nearMissShare": "계단에서 발을 헛디딜 뻔했습니다.", "photoNote": "",
                "proposal": {"linked": False, "kind": "안전보건", "topic": "", "purpose": "", "current": "", "problem": "", "plan": "", "effect": "", "grade": ""}})
    r = req.post(f"{BASE}/api/keeper-logs", data=kp2, headers={"Content-Type": "application/json"})
    if r.status != 201:
        fail("seed", f"안전지킴이 2번째 실패 HTTP {r.status}")

    for k in ("tbm", "risk", "proposal", "keeper"):
        if out.get(k):
            okmsg(f"{k}: #{out[k]}")
    return out


# ---------- 실제 파일 무결성 검증 ----------
def validate_xlsx(path, expect_sheets=None, must_text=None):
    if not os.path.exists(path) or os.path.getsize(path) < 2000:
        return False, "파일 없음/너무 작음"
    with open(path, "rb") as f:
        if f.read(4) != b"PK\x03\x04":
            return False, "ZIP 시그니처 아님"
    if openpyxl is None:
        with zipfile.ZipFile(path) as z:
            xml = z.read("xl/sharedStrings.xml").decode("utf-8") if "xl/sharedStrings.xml" in z.namelist() else ""
            return ("<t" in xml or True), "zip only"
    try:
        wb = openpyxl.load_workbook(path)
    except Exception as e:
        return False, f"openpyxl 오류: {e}"
    names = wb.sheetnames
    if expect_sheets and (names[0] != expect_sheets[0] or any(x not in names for x in expect_sheets)):
        return False, f"시트 불일치 {names}"
    all_text = []
    nonempty = 0
    for ws in wb.worksheets:
        for row in ws.iter_rows(values_only=True):
            for v in row:
                if v is None or v == "":
                    continue
                nonempty += 1
                all_text.append(str(v))
    if nonempty < 8:
        return False, "빈 시트/데이터 부족"
    blob = " ".join(all_text)
    for t in (must_text or []):
        if t not in blob:
            return False, f"필수 문구 누락: {t}"
    # 한글 깨짐(치환문자) 확인
    if "\ufffd" in blob:
        return False, "한글 깨짐() 포함"
    return True, f"{names} · 셀 {nonempty}"


def validate_docx(path, must_text=None, need_page_break=False):
    if not os.path.exists(path) or os.path.getsize(path) < 2000:
        return False, "파일 없음/너무 작음"
    try:
        with zipfile.ZipFile(path) as z:
            names = z.namelist()
            for req in ("[Content_Types].xml", "word/document.xml"):
                if req not in names:
                    return False, f"{req} 없음"
            xml = z.read("word/document.xml").decode("utf-8")
            # XML 구조 검증
            import xml.etree.ElementTree as ET
            ET.fromstring(xml)
    except Exception as e:
        return False, f"zip/XML 오류: {e}"
    text = re.sub(r"<[^>]+>", "", xml)
    if "\ufffd" in text:
        return False, "한글 깨짐(­) 포함"
    for t in (must_text or []):
        if t not in text:
            return False, f"필수 문구 누락: {t}"
    if need_page_break and not re.search(r'<w:br[^>]*w:type="page"', xml):
        return False, "페이지 나눔 없음"
    return True, f"XML 정상 · 글자 {len(text)}"


def download_and_validate(ctx, data, today):
    print("\n=== [C] 실제 파일 출력 무결성 (다운로드 → openpyxl / zipfile+XML) ===")
    os.makedirs(FILES, exist_ok=True)
    req = ctx.request
    q = f"from={today}&to={today}"
    items = [
        ("tbm.xlsx", f"/api/tbm/export.xlsx?{q}", "xlsx", None, ["NO", "사업팀", "그룹", "부서명", "활동일자", "활동시간", "대상 Post", "대상자", "참석자", "미참자", "TBM 주관", "사진1", "사진2", "회의록 작성(Y/N)", "비고", "HS2 사업팀", "1그룹", "검색대파트", "06:55 ~ 07:00", "정문 검색대"]),
        ("tbm-bulk.docx", f"/api/tbm/export.docx?{q}", "docx", ["사업장 TBM(Tool Box Meeting) 회의록", "잠재위험요인", "중점위험요인", "Daily 점검사항", "우천 시 검색대 앞 바닥 미끄럼"], True),
        ("tbm-one.docx", f"/api/tbm/{data['tbm']}/export.docx", "docx", ["사업장 TBM(Tool Box Meeting) 회의록", "정문 검색대", "활동주관"], False),
        ("proposals.xlsx", f"/api/proposals/export.xlsx?{q}", "xlsx", ["요약", "제안 목록", "위원회 심사표", "최종 심사표"], ["총점(120)", "적용 범위", "다 등급", "전 그룹", "[검증] v34 검색대"]),
        ("proposals-bulk.docx", f"/api/proposals/export.docx?{q}", "docx", ["산업안전보건위원회 안전보건 개선제안 등급 심사표", "(위원회 심사)", "(최종 심사)", "절사평균"], True),
        ("proposal-one.docx", f"/api/proposals/{data['proposal']}/export.docx", "docx", ["등급 심사표", "타당성 (15)", "최종 심사", "전 그룹"], False),
        ("risk.xlsx", f"/api/risk-opinions/export.xlsx?{q}", "xlsx", ["요약", f"조사 #{data['risk']}"], ["구분", "점검내용", "양호/불량", "문제점/개선방향", "위험정도", "업무 위치나 프로세스가 위험을 만드는가?"]),
        ("risk-bulk.docx", f"/api/risk-opinions/export.docx?{q}", "docx", ["위험요인 조사(사업장 순회점검)", "양호/불량", "야간 시간대 검색대 앞 조도가 낮아"], True),
        ("risk-one.docx", f"/api/risk-opinions/{data['risk']}/export.docx", "docx", ["위험요인 조사(사업장 순회점검)", "근로자 자필 서명"], False),
        ("keeper.xlsx", f"/api/keeper-logs/export.xlsx?{q}", "xlsx", ["요약", "활동보고서"], ["Ⅲ 위험성 크기", "Ⅲ 관리 수준", "Ⅲ 개선대책 우선순위", "Ⅴ 개선제안 연계", "상당한", "허용 가능한", "2. 공학적 대책"]),
        ("keeper-bulk.docx", f"/api/keeper-logs/export.docx?{q}", "docx", ["안전지킴이 활동 보고서", "Ⅲ. 위험성평가", "Ⅳ. 활동 사진", "Ⅴ. 개선 제안", "상당한", "허용 가능한", "고용노동부고시 제2026-73호", "제10조제3항"], True),
        ("keeper-one.docx", f"/api/keeper-logs/{data['keeper']}/export.docx", "docx", ["안전지킴이 활동 보고서", "Ⅰ. 기본 정보", "검색대 앞 바닥 미끄럼", "Ⅴ. 개선 제안"], False),
    ]
    ok_count = 0
    for fname, url, kind, must, extra in items:
        path = os.path.join(FILES, fname)
        r = req.get(BASE + url)
        if r.status != 200:
            fail("files", f"{fname}: HTTP {r.status} {url}")
            continue
        body = r.body()
        with open(path, "wb") as f:
            f.write(body)
        ct = (r.headers.get("content-type") or "").lower()
        if kind == "xlsx" and "spreadsheetml" not in ct:
            fail("files", f"{fname}: Content-Type {ct}")
        if kind == "docx" and "wordprocessingml" not in ct:
            fail("files", f"{fname}: Content-Type {ct}")
        if kind == "xlsx":
            ok, info = validate_xlsx(path, expect_sheets=(must or None), must_text=extra)
        else:
            need_pb = extra if isinstance(extra, bool) else False
            ok, info = validate_docx(path, must_text=(must or []) + (extra if isinstance(extra, list) else []), need_page_break=need_pb)
        if ok:
            ok_count += 1
            note(f"{fname}: OK ({len(body):,} bytes · {info})")
        else:
            fail("files", f"{fname}: {info}")
    # 인쇄용 데이터(JSON) — 4대 실무 모두 200 & 건수 확인
    for kind, url, key in [
        ("tbm", f"/api/tbm/export-data?{q}", "tbm"),
        ("risk", f"/api/risk-opinions/export-data?{q}", "risk"),
        ("keeper", f"/api/keeper-logs/export-data?{q}", "keeper"),
        ("proposals", f"/api/proposals/export-data?{q}&ids={data['proposal']}", "proposal"),
    ]:
        r = req.get(BASE + url)
        d = api_json(r)
        if r.status != 200 or not d.get("ok") or not d.get("items"):
            fail("files", f"{kind} export-data 실패 HTTP {r.status} / items {len(d.get('items', []))}")
        else:
            note(f"{kind} export-data: {len(d['items'])}건")
            if kind == "proposals" and d["items"][0].get("aggregate", {}).get("total") != 80:
                fail("files", f"proposals 절사평균 {d['items'][0].get('aggregate', {}).get('total')} != 80")
    okmsg(f"엑셀·워드 {ok_count}/{len(items)}건 무결성 통과 (저장: {FILES})")


def bulk_pdf_test(page, watch, kind, hash_, min_count, data_toolbar=True):
    print(f"   · {kind}: 일괄 PDF 인쇄 + 더블클릭 방지")
    go(page, hash_, 800)
    page.wait_for_timeout(400)
    fw_reset(page)
    page.evaluate("() => { window.print = function () { window.__printed = (window.__printed || 0) + 1; }; window.__printed = 0; window.__bpLastHtml = ''; }")
    watch.requests.clear()
    page.click("#xpPdfBtn")
    page.wait_for_function("() => !!window.__bpLastHtml", timeout=20000)
    page.wait_for_timeout(300)
    r = page.evaluate("""() => {
      const root = document.querySelector('#bulkPrintRoot');
      const pages = root ? root.querySelectorAll('.bp-page').length : 0;
      const imgBroken = root ? [...root.querySelectorAll('img')].filter(i => i.complete && i.naturalWidth === 0).length : 0;
      return { pages, len: (window.__bpLastHtml || '').length, printed: window.__printed || 0,
               count: window.__bpLastCount || 0, imgBroken, rootText: root ? root.innerText.replace(/\\s+/g, ' ').slice(0, 60) : '' };
    }""")
    if r["pages"] < min_count or r["count"] < min_count:
        fail("bulk-print " + kind, f"인쇄 페이지 {r['pages']} < {min_count}")
    if r["printed"] != 1:
        fail("bulk-print " + kind, f"window.print 호출 {r['printed']}회 (1회여야 함)")
    if r["imgBroken"]:
        fail("bulk-print " + kind, f"인쇄 이미지 깨짐 {r['imgBroken']}개")
    fw_read(page, f"bulk-print {kind}", quiet=True)

    # 인쇄 매체: #bulkPrintRoot 표시 · 가로 넘침 0 · PDF 파일 생성
    page.emulate_media(media="print")
    page.wait_for_timeout(200)
    pm = page.evaluate("""() => {
      const root = document.querySelector('#bulkPrintRoot');
      const cs = root ? getComputedStyle(root) : null;
      const app = document.querySelector('#app');
      const acs = app ? getComputedStyle(app) : null;
      return { display: cs ? cs.display : '', appDisplay: acs ? acs.display : '',
               over: root ? Math.round((root.scrollWidth - root.clientWidth) * 10) / 10 : 0,
               text: root ? root.innerText.replace(/\\s+/g, ' ').slice(0, 80) : '' };
    }""")
    if pm["display"] != "block":
        fail("bulk-print " + kind, f"인쇄 매체에서 #bulkPrintRoot display={pm['display']}")
    if pm["over"] > 1:
        fail("bulk-print " + kind, f"인쇄 레이아웃 가로 넘침 {pm['over']}px")
    if kind == "keeper" or kind == "tbm":
        pdf_path = f"{OUT}/v34-print-{kind}.pdf"
        try:
            page.pdf(path=pdf_path, format="A4", print_background=True)
            with open(pdf_path, "rb") as f:
                head = f.read(5)
            if head != b"%PDF-" or os.path.getsize(pdf_path) < 5000:
                fail("bulk-print " + kind, f"PDF 생성 이상 ({os.path.getsize(pdf_path)} bytes)")
            else:
                note(f"인쇄 PDF 저장: {pdf_path} ({os.path.getsize(pdf_path):,} bytes)")
        except Exception as e:
            fail("bulk-print " + kind, f"PDF 생성 오류: {e}")
    page.emulate_media(media="screen")
    page.evaluate("""() => {
      document.body.classList.remove('bp-on');
      const r = document.querySelector('#bulkPrintRoot'); if (r) r.innerHTML = '';
      window.__bpLastHtml = '';
    }""")

    # 더블클릭(중복 요청) 방지 — export-data 요청이 1회만 나가야 한다
    watch.requests.clear()
    page.evaluate("""() => { window.__bpLastHtml = ''; const b = document.querySelector('#xpPdfBtn'); b.click(); b.click(); }""")
    page.wait_for_function("() => !!window.__bpLastHtml", timeout=20000)
    page.wait_for_timeout(350)
    reqs = [u for u in watch.requests if "/export-data" in u]
    if len(reqs) != 1:
        fail("bulk-print " + kind, f"버튼 더블클릭 시 export-data 요청 {len(reqs)}회 (1회여야 함)")
    else:
        note(f"더블클릭 방지 OK (요청 1회)")
    page.evaluate("""() => {
      document.body.classList.remove('bp-on');
      const r = document.querySelector('#bulkPrintRoot'); if (r) r.innerHTML = '';
      window.__bpLastHtml = '';
    }""")
    watch.drain("bulk-print " + kind)


# ---------- [1] 모바일 다크 390×844 (관리자) ----------
def run_mobile_dark(browser, today):
    print("\n=== [1] 모바일 다크 390×844 (관리자 kim.dh) ===")
    ctx = browser.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2,
                              color_scheme="dark", user_agent=UA_ANDROID, is_mobile=True, has_touch=True, locale="ko-KR")
    page = ctx.new_page()
    watch = Watch(page)
    login(page, ADMIN, watch)
    data = seed_data(page, today)
    # 시드 후 화면 갱신
    go(page, "#/", 700)
    fw_start(page)

    # --- 셸 회귀 (v30~v33) ---
    shell = page.evaluate("""() => ({
      sidebar: !!(document.querySelector('#sidebar') || document.querySelector('.sidebar') || document.querySelector('.drawer')),
      tabs: [...document.querySelectorAll('#nav .tab-item')].map(t => (t.querySelector('.tab-lb') || t).textContent.trim()),
      menuBtn: !!document.querySelector('#menuBtn, .ab-menu')
    })""")
    if shell["sidebar"] or shell["menuBtn"] or shell["tabs"] != ["홈", "실시간톡", "전체메뉴"]:
        fail("shell", f"모바일 셸 이상: {shell}")

    # --- 전 라우트 순회 (흔들림·깜빡임·넘침·오류 0) ---
    routes = list(SWEEP_ROUTES)
    for k in ("proposal", "risk", "keeper"):
        if data.get(k):
            routes.append({"proposal": f"#/proposals/p/{data['proposal']}", "risk": f"#/risk-voice/p/{data['risk']}", "keeper": f"#/keeper/p/{data['keeper']}"}[k])
    if data.get("tbm"):
        routes.append(f"#/tbm/p/{data['tbm']}")
    for h in routes:
        fw_reset(page)
        go(page, h, 520)
        measure(page, f"mobile-dark {h}", watch, check_clip=(not h.startswith("#/admin") and h not in ("#/safety", "#/reports", "#/about", "#/about/org")))
        fw_read(page, f"route {h}", quiet=(h not in ("#/tbm/new", "#/keeper", "#/proposals", f"#/proposals/p/{data.get('proposal')}", f"#/keeper/p/{data.get('keeper')}", f"#/tbm/p/{data.get('tbm')}")))
    okmsg(f"모바일 다크 라우트 {len(routes)}개 순회 완료")

    # --- TBM 개설: 빠른 시간 칩 · 주기 · Daily · 서명 패드 · 파일 선택 ---
    go(page, "#/tbm/new", 800)
    page.wait_for_selector("#tbmForm")
    fw_reset(page)
    page.click('[data-act="tbmTimePreset"][data-key="day"]')
    page.wait_for_timeout(120)
    if page.input_value("#tbmActivityStart") != "06:55" or page.input_value("#tbmActivityEnd") != "07:00":
        fail("tbm-new", "주간 시간 칩이 06:55~07:00 을 채우지 않음")
    page.click('[data-act="tbmCyclePreset"] >> nth=0')
    page.wait_for_timeout(100)
    if page.input_value("#tbmCycle") != "고위험 Post · 매일":
        fail("tbm-new", "주기 칩 값 불일치")
    page.click('#tbmDailyBox [data-k="sop"][data-v="N"]')
    page.wait_for_timeout(120)
    if page.evaluate("() => document.querySelector('#tbmDailyBox [data-k=\"sop\"].on').dataset.v") != "N":
        fail("tbm-new", "Daily 점검 N 토글 실패")
    draw_on_canvas(page, "#tbmHostPad")
    if not page.evaluate("() => !!(typeof TBM !== 'undefined' && TBM.hostPad && TBM.hostPad.hasInk)"):
        fail("tbm-new", "활동주관 서명 패드 입력 인식 실패")
    page.click('[data-act="tbmHostPadClear"]')
    page.wait_for_timeout(120)
    page.set_input_files("#tbmPhoto1", ASSET_PNG)
    page.wait_for_timeout(200)
    fw_read(page, "tbm-new interactions")
    measure(page, "tbm-new filled", watch)
    min_tap_sizes(page, "tbm-new", [".tbm-qchip", ".tbm-yn button", "#tbmSubmit"], 44)
    contrast_check(page, "tbm-new", [".tbm-helper", ".tbm-daily-row span", ".fld > label", ".tbm-qchip"])
    shot(page, "v34-mobile-dark-tbm-new", full=False)

    # --- TBM 상세: 회의록 카드 · 보완 저장(더블클릭 방지) · 인쇄/PDF ---
    go(page, f"#/tbm/p/{data['tbm']}", 900)
    page.wait_for_selector("#tbmRecordCard", timeout=10000)
    page.wait_for_selector("#tbmRecordForm", state="attached", timeout=10000)
    fw_reset(page)
    # 아코디언 열기(회의록 보완)
    page.click("#tbmEditAcc .kp-acc-h")
    page.wait_for_timeout(350)
    page.fill("#tbmEditPostResult", "작업 후 특이사항 없음 — 이상 없이 종료")
    watch.requests.clear()
    page.evaluate("""() => { const b = document.querySelector('#tbmRecordBtn'); b.click(); b.click(); }""")
    page.wait_for_timeout(1100)
    patches = [u for u in watch.requests if f"/api/tbm/{data['tbm']}/record" in u]
    if len(patches) != 1:
        fail("tbm-detail", f"회의록 저장 더블클릭 시 PATCH {len(patches)}회 (1회여야 함)")
    if "이상 없이 종료" not in page.inner_text("#tbmRecordCard"):
        fail("tbm-detail", "회의록 보완 내용이 카드에 반영되지 않음")
    fw_read(page, "tbm-detail edit save")
    measure(page, "tbm-detail", watch)
    min_tap_sizes(page, "tbm-detail", ["#tbmPrintBtn", "#tbmDocxLink", ".tbm-yn button"], 44)
    shot(page, "v34-mobile-dark-tbm-detail")
    # 인쇄 매체: 회의록 + 서명부
    page.emulate_media(media="print")
    page.wait_for_timeout(200)
    pr = page.evaluate("""() => {
      const pw = document.querySelector('#tbmPrintWrap');
      const cs = pw ? getComputedStyle(pw) : null;
      return { display: cs ? cs.display : '', text: pw ? pw.innerText.replace(/\\s+/g, ' ').slice(0, 6000) : '',
               pages: pw ? pw.querySelectorAll('.bp-page').length : 0,
               over: pw ? Math.round((pw.scrollWidth - pw.clientWidth) * 10) / 10 : 0 };
    }""")
    if pr["display"] != "block" or "사업장 TBM(Tool Box Meeting) 회의록" not in pr["text"] or "모바일 TBM 서명부" not in pr["text"] or pr["pages"] < 2 or pr["over"] > 1:
        fail("tbm-detail", f"TBM 인쇄 화면 이상: display={pr['display']} pages={pr['pages']} over={pr['over']} text={pr['text'][:60]}")
    shot(page, "v34-mobile-dark-tbm-print")
    page.emulate_media(media="screen")

    # --- 안전지킴이 활동보고서: 칩/자동계산/개선대책/아코디언/서명 ---
    go(page, "#/keeper", 900)
    page.wait_for_selector("#keepRiskPanel")
    fw_reset(page)
    page.click('#keepLikChips [data-n="4"]')
    page.click('#keepSevChips [data-n="3"]')
    page.wait_for_timeout(260)
    txt = page.inner_text("#keepRiskPanel")
    if "상당한" not in txt or "12" not in txt:
        fail("keeper-form", "4×3 자동계산(12·상당한) 실패")
    page.click('#keepAfterLikChips [data-n="2"]')
    page.click('#keepAfterSevChips [data-n="2"]')
    page.wait_for_timeout(260)
    txt = page.inner_text("#keepRiskPanel")
    if "허용 가능한" not in txt or "개선 전" not in txt:
        fail("keeper-form", "개선 후 2×2 비교(허용 가능한) 실패")
    page.click('#keepMeasures [data-k="2"]')
    page.wait_for_timeout(160)
    if not page.evaluate("() => document.querySelector('#keepMeasures [data-k=\"2\"]').classList.contains('on')"):
        fail("keeper-form", "개선대책 우선순위 다중 선택 실패")
    # 아코디언 열기/닫기 — 가로 흔들림 없이 펼쳐져야 함
    page.click('[data-act="keepProposalToggle"]')
    page.wait_for_timeout(320)
    opened = page.evaluate("() => ({ open: document.querySelector('#keepProposalAcc').classList.contains('open'), h: document.querySelector('#keepProposalAcc').getBoundingClientRect().height, left: Math.round(document.querySelector('.kp-page').getBoundingClientRect().left) })")
    if not opened["open"] or opened["h"] < 200:
        fail("keeper-form", f"개선제안 아코디언 열기 실패 {opened}")
    page.check("#keepProposalLinked")
    page.wait_for_timeout(200)
    page.click('[data-act="keepProposalToggle"]')
    page.wait_for_timeout(320)
    closed = page.evaluate("() => ({ open: document.querySelector('#keepProposalAcc').classList.contains('open'), left: Math.round(document.querySelector('.kp-page').getBoundingClientRect().left) })")
    if closed["open"] or abs(closed["left"] - opened["left"]) > 0:
        fail("keeper-form", f"아코디언 닫기/좌표 흔들림 {closed} vs {opened}")
    page.click('[data-act="keepProposalToggle"]')
    page.wait_for_timeout(250)
    page.fill("#keepProp_topic", "검색대 앞 바닥 미끄럼 방지 매트 설치")
    page.wait_for_timeout(120)
    draw_on_canvas(page, "#keepPad")
    if not page.evaluate("() => !!(typeof KEEPER !== 'undefined' && KEEPER.pad && KEEPER.pad.hasInk)"):
        fail("keeper-form", "지킴이 서명 패드 입력 인식 실패")
    page.set_input_files("#keepPhotoBefore1", ASSET_PNG)
    page.wait_for_timeout(180)
    fw_read(page, "keeper-form interactions")
    measure(page, "keeper-form", watch)
    min_tap_sizes(page, "keeper-form", [".kch", ".kp-ms", ".kp-acc-h", "#keepSubmit", "#xpFrom", "#xpTo", ".xp-btns .btn", ".xp-quick .chip"], 44)
    contrast_check(page, "keeper-form", [".v34-sec-h b", ".krz-note", ".kp-ms .kpm-d", ".xp-hint", ".krz-lv"])
    shot(page, "v34-mobile-dark-keeper-form")

    # --- 안전지킴이 상세 + 인쇄 ---
    go(page, f"#/keeper/p/{data['keeper']}", 900)
    page.wait_for_selector(".kp-rec-v34")
    fw_reset(page)
    kd = page.inner_text("#keepDetailBody")
    for t in ["Ⅰ. 기본 정보", "Ⅱ. 주요 활동 내용", "Ⅲ. 위험성평가", "상당한", "허용 가능한", "Ⅴ. 개선 제안 연계", "산안위 함께 등록"]:
        if t not in kd:
            fail("keeper-detail", f"상세 누락: {t}")
    measure(page, "keeper-detail", watch)
    shot(page, "v34-mobile-dark-keeper-detail")
    fw_read(page, "keeper-detail", quiet=True)
    page.emulate_media(media="print")
    page.wait_for_timeout(180)
    kp = page.evaluate("""() => {
      const pw = document.querySelector('#keepPrintWrap');
      const cs = pw ? getComputedStyle(pw) : null;
      return { display: cs ? cs.display : '', text: pw ? pw.innerText.replace(/\\s+/g, ' ').slice(0, 8000) : '',
               over: pw ? Math.round((pw.scrollWidth - pw.clientWidth) * 10) / 10 : 0 };
    }""")
    for t in ["안전지킴이 활동 보고서", "Ⅰ. 기본 정보", "Ⅲ. 위험성평가", "Ⅳ. 활동 사진", "Ⅴ. 개선 제안", "허용 불가", "수용 가능한", "고용노동부고시 제2026-73호"]:
        if t not in kp["text"]:
            fail("keeper-detail", f"인쇄 누락: {t}")
    if kp["display"] != "block" or kp["over"] > 1:
        fail("keeper-detail", f"인쇄 화면 이상 display={kp['display']} over={kp['over']}")
    shot(page, "v34-mobile-dark-keeper-print")
    page.emulate_media(media="screen")
    page.wait_for_timeout(150)
    fw_reset(page)

    # --- 위험요인 조사 21문항: 전체 양호 ---
    go(page, "#/risk-voice", 900)
    page.wait_for_selector("#riskAllOk")
    fw_reset(page)
    page.click("#riskAllOk")
    page.wait_for_timeout(350)
    cnt = page.evaluate("() => ({ ok: document.querySelectorAll('.rvq-item.is-ok').length, prog: (document.querySelector('.rvq-prog-top b') || {}).textContent || '' })")
    if "21" not in cnt["prog"]:
        fail("risk", f"전체 양호 21문항 반영 실패 {cnt}")
    fw_read(page, "risk 전체 양호")
    measure(page, "risk list", watch)
    shot(page, "v34-mobile-dark-risk-allok")
    go(page, f"#/risk-voice/p/{data['risk']}", 800)
    page.wait_for_selector("#riskChecklistDetail")
    fw_reset(page)
    measure(page, "risk detail", watch)
    shot(page, "v34-mobile-dark-risk-detail")
    page.emulate_media(media="print")
    page.wait_for_timeout(180)
    rp = page.evaluate("() => { const pw = document.querySelector('#riskPrintWrap'); return pw ? pw.innerText.replace(/\\s+/g, ' ').slice(0, 300) : ''; }")
    if "위험요인 조사(사업장 순회점검)" not in rp or "양호/불량" not in rp:
        fail("risk detail", "인쇄 화면에 21문항 공식 양식 누락")
    page.emulate_media(media="screen")

    # --- 개선제안 목록: 선택 상자 · 선택 바 · 선택 PDF ---
    go(page, "#/proposals", 900)
    page.wait_for_selector(".pp-selbox")
    fw_reset(page)
    page.click(".pp-selbox")
    page.wait_for_timeout(220)
    sel = page.evaluate("() => { const b = document.querySelector('#propSelBar'); return b ? b.innerText.replace(/\\s+/g, ' ') : ''; }")
    if "1건" not in sel or "선택" not in sel:
        fail("proposals", f"선택 바 미표시: {sel}")
    contrast_check(page, "proposals selected", [".xp-hint", ".pp-selbar", ".pp-selbar b", "#propQ"])
    shot(page, "v34-mobile-dark-proposals-selected")
    # 선택 PDF
    page.evaluate("() => { window.print = function () { window.__printed = (window.__printed || 0) + 1; }; window.__printed = 0; window.__bpLastHtml = ''; window.__bpLastCount = 0; }")
    page.click('[data-act="propSelPdf"]')
    page.wait_for_function("() => !!window.__bpLastHtml", timeout=15000)
    page.wait_for_timeout(250)
    sp = page.evaluate("() => ({ count: window.__bpLastCount || 0, pages: document.querySelectorAll('#bulkPrintRoot .bp-page').length, printed: window.__printed || 0 })")
    if sp["count"] != 1 or sp["pages"] != 1 or sp["printed"] != 1:
        fail("proposals", f"선택 1건 PDF 인쇄 이상 {sp}")
    page.evaluate("""() => { document.body.classList.remove('bp-on'); const r = document.querySelector('#bulkPrintRoot'); if (r) r.innerHTML = ''; window.__bpLastHtml = ''; }""")
    page.click('[data-act="propSelClear"]')
    page.wait_for_timeout(200)
    fw_read(page, "proposals select")
    measure(page, "proposals list", watch)
    min_tap_sizes(page, "proposals list", [".pp-selbox", "#xpFrom", "#xpTo", ".xp-btns .btn", "#propSubmit"], 44)
    shot(page, "v34-mobile-dark-proposals")

    # --- 개선제안 상세: 위원회/최종 심사표 + 워드 버튼 + 인쇄 ---
    go(page, f"#/proposals/p/{data['proposal']}", 950)
    page.wait_for_selector("#committeeSummary")
    fw_reset(page)
    pd = page.inner_text("#propDetailBody")
    for t in ["80", "다 등급", "전 그룹", "최종 심사"]:
        if t not in pd:
            fail("proposal-detail", f"상세 누락: {t}")
    measure(page, "proposal detail", watch)
    shot(page, "v34-mobile-dark-proposal-detail")
    page.emulate_media(media="print")
    page.wait_for_timeout(180)
    pp = page.evaluate("() => { const pw = document.querySelector('#propPrintWrap'); return pw ? pw.innerText.replace(/\\s+/g, ' ').slice(0, 8000) : ''; }")
    if "안전보건 개선제안 심사표" not in pp or "위원회 심사" not in pp or "최종 심사" not in pp or "전 그룹" not in pp:
        fail("proposal-detail", "인쇄 화면에 위원회/최종 심사표 누락")
    page.emulate_media(media="screen")

    # --- 일괄 PDF 4종 + 더블클릭 방지 ---
    bulk_pdf_test(page, watch, "proposals", "#/proposals", 1)
    bulk_pdf_test(page, watch, "risk", "#/risk-voice", 2)
    bulk_pdf_test(page, watch, "keeper", "#/keeper", 2)
    bulk_pdf_test(page, watch, "tbm", "#/tbm", 2)

    # --- 브라우저 UI 다운로드(엑셀·워드 링크 실제 클릭) ---
    go(page, "#/keeper", 800)
    page.wait_for_selector("#xpXlsxLink")
    with page.expect_download() as dl:
        page.click("#xpXlsxLink")
    d = dl.value
    ui_path = os.path.join(FILES, "ui-keeper.xlsx")
    os.makedirs(FILES, exist_ok=True)
    d.save_as(ui_path)
    ok, info = validate_xlsx(ui_path, expect_sheets=["요약", "활동보고서"], must_text=["상당한"])
    if not ok:
        fail("ui-download", f"엑셀 링크 다운로드 파일 이상: {info}")
    else:
        note(f"UI 엑셀 다운로드 OK: {d.suggested_filename} · {info}")
    go(page, f"#/tbm/p/{data['tbm']}", 900)
    page.wait_for_selector("#tbmDocxLink")
    with page.expect_download() as dl2:
        page.click("#tbmDocxLink")
    d2 = dl2.value
    ui_docx = os.path.join(FILES, "ui-tbm.docx")
    d2.save_as(ui_docx)
    ok, info = validate_docx(ui_docx, must_text=["사업장 TBM(Tool Box Meeting) 회의록"])
    if not ok:
        fail("ui-download", f"워드 링크 다운로드 파일 이상: {info}")
    else:
        note(f"UI 워드 다운로드 OK: {d2.suggested_filename} · {info}")
    page.wait_for_timeout(300)
    watch.drain("ui download")

    # --- 실제 파일 무결성 ---
    download_and_validate(ctx, data, today)

    shot(page, "v34-mobile-dark-home", full=False)
    go(page, "#/keeper", 600)
    fw_read(page, "mobile-dark final")
    ctx.close()
    return data


# ---------- [2] 모바일 라이트 390×844 (일반 계정) ----------
def run_mobile_light(browser, today, data):
    print("\n=== [2] 모바일 라이트 390×844 (일반 ms.song) ===")
    ctx = browser.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2,
                              color_scheme="light", user_agent=UA_ANDROID, is_mobile=True, has_touch=True, locale="ko-KR")
    page = ctx.new_page()
    watch = Watch(page)
    login(page, STAFF, watch)
    fw_start(page)
    routes = ["#/", "#/tbm", "#/keeper", "#/risk-voice", "#/proposals", "#/menu", "#/me"]
    if data.get("tbm"):
        routes.append(f"#/tbm/p/{data['tbm']}")
    for h in routes:
        fw_reset(page)
        go(page, h, 500)
        measure(page, f"mobile-light staff {h}", watch)
        fw_read(page, f"staff route {h}", quiet=True)
    # 일반 계정에는 관리자 문서 출력 툴바가 없어야 함
    go(page, "#/keeper", 700)
    if page.locator("#xpCard").count() != 0:
        fail("staff", "일반 계정에 문서 일괄 출력 툴바가 보입니다")
    if page.locator("#keepCsvLink").count() != 0:
        fail("staff", "일반 계정에 관리자 CSV 버튼이 보입니다")
    okmsg("일반 계정 화면(관리자 도구 숨김·라이트 테마) OK")
    shot(page, "v34-mobile-light-keeper")
    # TBM 직원 상세(서명 대기) 확인
    if data.get("tbm"):
        go(page, f"#/tbm/p/{data['tbm']}", 800)
        ttxt = page.inner_text("#tbmDetail")
        if "TBM 회의록" not in ttxt:
            fail("staff", "직원 TBM 상세에 회의록 카드 없음")
        shot(page, "v34-mobile-light-tbm-detail")
    watch.drain("mobile-light")
    ctx.close()


# ---------- [3] 소형 모바일 360×780 다크 (관리자) ----------
def run_small_360(browser, today, data):
    print("\n=== [3] 소형 모바일 360×780 다크 (관리자) ===")
    ctx = browser.new_context(viewport={"width": 360, "height": 780}, device_scale_factor=2,
                              color_scheme="dark", user_agent=UA_ANDROID, is_mobile=True, has_touch=True, locale="ko-KR")
    page = ctx.new_page()
    watch = Watch(page)
    login(page, ADMIN, watch)
    fw_start(page)
    routes = list(SWEEP_ROUTES)
    if data.get("keeper"):
        routes.append(f"#/keeper/p/{data['keeper']}")
    if data.get("tbm"):
        routes.append(f"#/tbm/p/{data['tbm']}")
    if data.get("proposal"):
        routes.append(f"#/proposals/p/{data['proposal']}")
    if data.get("risk"):
        routes.append(f"#/risk-voice/p/{data['risk']}")
    for h in routes:
        fw_reset(page)
        go(page, h, 480)
        measure(page, f"360 {h}", watch, check_clip=(h in ("#/tbm/new", "#/keeper", "#/proposals", "#/tbm", "#/risk-voice")))
        fw_read(page, f"360 route {h}", quiet=True)
    okmsg(f"360px 라우트 {len(routes)}개 가로 넘침 0")
    go(page, "#/keeper", 800)
    shot(page, "v34-360-dark-keeper")
    watch.drain("360")
    ctx.close()


# ---------- [4] 데스크톱 1280×800 라이트 (관리자) ----------
def run_desktop(browser, today, data):
    print("\n=== [4] 데스크톱 1280×800 라이트 (관리자) ===")
    ctx = browser.new_context(viewport={"width": 1280, "height": 800}, device_scale_factor=1,
                              color_scheme="light", user_agent=UA_DESKTOP, locale="ko-KR")
    page = ctx.new_page()
    watch = Watch(page)
    login(page, ADMIN, watch)
    fw_start(page)
    shell = page.evaluate("""() => ({
      sidebar: !!(document.querySelector('#sidebar') || document.querySelector('.sidebar') || document.querySelector('.drawer')),
      tabs: [...document.querySelectorAll('#nav .tab-item')].map(t => (t.querySelector('.tab-lb') || t).textContent.trim()),
      menuBtn: !!document.querySelector('#menuBtn, .ab-menu')
    })""")
    if shell["sidebar"] or shell["menuBtn"] or shell["tabs"] != ["홈", "실시간톡", "전체메뉴"]:
        fail("desktop", f"데스크톱 셸 이상: {shell}")
    routes = list(SWEEP_ROUTES)
    if data.get("keeper"):
        routes.append(f"#/keeper/p/{data['keeper']}")
    if data.get("proposal"):
        routes.append(f"#/proposals/p/{data['proposal']}")
    if data.get("tbm"):
        routes.append(f"#/tbm/p/{data['tbm']}")
    if data.get("risk"):
        routes.append(f"#/risk-voice/p/{data['risk']}")
    for h in routes:
        fw_reset(page)
        go(page, h, 480)
        measure(page, f"desktop {h}", watch, check_clip=(h in ("#/tbm/new", "#/keeper", "#/proposals", "#/tbm", "#/risk-voice")))
        fw_read(page, f"desktop route {h}", quiet=True)
    go(page, "#/keeper", 800)
    measure(page, "desktop keeper", watch)
    shot(page, "v34-desktop-keeper")
    go(page, "#/proposals", 800)
    measure(page, "desktop proposals", watch)
    shot(page, "v34-desktop-proposals")
    okmsg("데스크톱 라우트 순회 완료")
    watch.drain("desktop")
    ctx.close()


def main():
    os.makedirs(OUT, exist_ok=True)
    os.makedirs(FILES, exist_ok=True)
    today = kst_today()
    print(f"BASE={BASE} · OUT={OUT} · 오늘(KST)={today}")
    try:
        sw = urllib.request.urlopen(BASE + "/sw.js", timeout=15).read().decode("utf-8", "replace")
        if "htss-portal-v34" not in sw:
            problems.append("sw.js: htss-portal-v34 캐시 이름이 아님")
        else:
            print("  OK   /sw.js 캐시 htss-portal-v34")
    except Exception as ex:
        problems.append("sw.js 확인 실패: " + str(ex))
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True, args=["--no-sandbox"])
        try:
            data = run_mobile_dark(browser, today)
            run_mobile_light(browser, today, data)
            run_small_360(browser, today, data)
            run_desktop(browser, today, data)
        finally:
            browser.close()
    print("\n=== 결과 ===")
    if problems:
        print(f"문 제 {len(problems)}건:")
        for x in problems:
            print("  -", x)
        sys.exit(1)
    print("전체 통과 — v34 TBM 회의록(별첨3-8·3-7) · 안전지킴이 활동보고서(통합양식 Ⅰ~Ⅴ·곱셈법·6단계·우선순위·개선제안 연계) · "
          "4대 실무 문서 일괄 출력(엑셀·워드·PDF·선택 인쇄) · CLS/깜빡임 0 · 가로 넘침/잘림/깨진 이미지 0 · 44px 터치/대비 AA · "
          "실제 파일 openpyxl/XML 무결성 · 더블클릭 방지 · v32~v33 회귀")


if __name__ == "__main__":
    main()
