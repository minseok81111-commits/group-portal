#!/usr/bin/env python3
"""v35 — 번쩍임(양호 버튼 등) 전면 제거 · 제자리(in-place) 갱신 검증 (Playwright 실브라우저).

검증 항목
  A. #/risk-voice — 1번 양호 → 2번 불량 → 상(위험정도) → 2번 양호 → 전체 양호 → 그룹 접기/펼치기
     · 클릭 전후 다른 문항·카드·진행영역이 "같은 DOM 노드"로 유지(===) 되는지 정량 확인
     · textarea 포커스·입력값·노드 보존 확인
     · rAF 프레임 감시: opacity < 1 로 떨어지는 프레임 0건
     · scrollY 변화 0
  B. #/proposals/p/:id — 위원회 심사표 5단계 점수 버튼(cmLevel) · 최종 심사표 적용 범위(finScope) · 등급 조정(finGrade)
     · 상세 화면(#propDetailBody) 통째 교체 0 · 같은 노드 유지 · opacity<1 0 · scrollY 변화 0
  C. #/keeper — 가능성×중대성 칩(keepNum) · 개선대책 우선순위(keepMeasure) · 개선 전후 칩 · 입력값 보존
  D. #/tbm/new — 빠른 시간 칩 · 주기 가이드 칩 · Daily Y/N · 프리셋 칩
  E. 포털 전수 스캔(홈·게시판·검수 필터·안전자료실·보고서·조직도·관리자 현황 등) — 클릭 시 opacity<1 0 · scrollY 변화 0 · DOM 유지 여부 기록
  F. 390×844 다크/라이트 — 주요 라우트 가로 넘침 0 · 콘솔/네트워크 오류 0 · 화면 깜빡임 0

사용: python3 scripts/verify-v35.py http://127.0.0.1:3471 /workspace/downloads/group-portal-v35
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
OUT = sys.argv[2] if len(sys.argv) > 2 else "/workspace/downloads/group-portal-v35"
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

ROWS = []
SW = "htss-portal-v35"

# ---------- rAF 프레임 감시 (opacity < 1 · scrollY 변화) ----------
MEASURE_BEGIN = """(opts) => {
  const rootSel = (opts && opts.rootSel) || '#view';
  const root = document.querySelector(rootSel) || document.body;
  const ms = (opts && opts.ms) || 700;
  const m = { t0: performance.now(), y0: window.scrollY, maxDy: 0, lowFrames: 0, lowSamples: [], frames: 0, anims: [], done: false };
  const animSeen = new Set();
  m.ignore = new WeakSet();
  root.querySelectorAll('*').forEach(el => {
    if (!el.getClientRects().length) return;
    const cs = getComputedStyle(el);
    if (parseFloat(cs.opacity) < 0.999 || cs.visibility === 'hidden') { m.ignore.add(el); return; }
    if (cs.animationName && cs.animationName !== 'none') m.ignore.add(el);
  });
  m.root = root;
  window.__mx = m;
  const labelOf = el => (el.id ? '#' + el.id : (typeof el.className === 'string' && el.className ? '.' + el.className.trim().split(/\\s+/).slice(0, 2).join('.') : el.tagName));
  const sample = () => {
    const mm = window.__mx; if (!mm) return;
    mm.frames++;
    const dy = Math.abs(window.scrollY - mm.y0); if (dy > mm.maxDy) mm.maxDy = dy;
    const all = mm.root.querySelectorAll('*');
    for (const el of all) {
      if (mm.ignore.has(el)) continue;
      if (!el.getClientRects().length) continue;
      const cs = getComputedStyle(el);
      if (cs.display === 'none' || cs.visibility === 'hidden') continue;
      const op = parseFloat(cs.opacity);
      if (op < 0.999) {
        // 장식용 인라인 요소(.n 카운트 배지, .sep 구분점 등)와 상시 인디케이터 애니메이션(점멸 점·스켈레톤·스피너)은 설계상 반투명 → 제외
        const tg = el.tagName;
        if (tg === 'SPAN' || tg === 'I' || tg === 'B' || tg === 'EM' || tg === 'SMALL' || tg === 'SVG' || tg === 'PATH' || tg === 'USE') continue;
        if (/ovPulse|shimmer|ping|spin|bootbar/.test(cs.animationName || '')) continue;
        mm.lowFrames++;
        if (mm.lowSamples.length < 8) {
          const lb = labelOf(el);
          if (!mm.lowSamples.some(s => s.el === lb)) mm.lowSamples.push({ el: lb, op: Math.round(op * 100) / 100, at: Math.round(performance.now() - mm.t0) });
        }
      }
      if (cs.animationName && cs.animationName !== 'none') {
        const l = labelOf(el) + ' · ' + cs.animationName;
        if (!animSeen.has(l)) { animSeen.add(l); mm.anims.push(l); }
      }
    }
    if (performance.now() - mm.t0 < ms) requestAnimationFrame(sample);
    else mm.done = true;
  };
  requestAnimationFrame(sample);
  return true;
}"""

MEASURE_END = """() => {
  const m = window.__mx || {};
  return { frames: m.frames || 0, lowFrames: m.lowFrames || 0, lowSamples: m.lowSamples || [],
           maxDy: Math.round((m.maxDy || 0) * 10) / 10, y0: m.y0 || 0, y1: window.scrollY,
           anims: m.anims || [], done: !!m.done };
}"""


def begin(page, root_sel="#view", ms=700):
    page.evaluate(MEASURE_BEGIN, {"rootSel": root_sel, "ms": ms})


def end(page, where, label, dom=None, check_dy=True, root_sel="#view"):
    r = page.evaluate(MEASURE_END)
    row = {
        "where": where, "step": label, "frames": r["frames"], "lowFrames": r["lowFrames"],
        "lowSamples": r["lowSamples"], "maxDy": r["maxDy"], "anims": r["anims"],
    }
    if dom is not None:
        row["dom"] = dom
    ROWS.append(row)
    if r["frames"] < 3:
        fail(where, f"[{label}] 프레임 감시 샘플 부족({r['frames']})")
    if r["lowFrames"] > 0:
        fail(where, f"[{label}] opacity<1 프레임 {r['lowFrames']}건: {r['lowSamples']}")
    if check_dy and r["maxDy"] > 0:
        fail(where, f"[{label}] 클릭 중 스크롤 위치 튐 {r['maxDy']}px")
    note(f"{where} · {label}: opacity<1 {r['lowFrames']}프레임 · scrollY Δ{r['maxDy']}px · frames {r['frames']}"
         + (f" · anim {r['anims'][:3]}" if r["anims"] else "")
         + (f" · DOM {dom}" if dom is not None else ""))
    return row


def scroll_center(page, sel):
    """대상 요소를 뷰포트 정중앙으로 스크롤(Playwright 클릭 자동 스크롤이 측정값을 오염시키지 않도록)."""
    page.evaluate("""(sel) => { const el = document.querySelector(sel); if (!el) return;
      const r = el.getBoundingClientRect();
      const top = Math.max(0, window.scrollY + r.top + r.height / 2 - window.innerHeight / 2);
      window.scrollTo({ top, left: 0, behavior: 'instant' });
    }""", sel)
    page.wait_for_timeout(220)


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


def go(page, h, wait=560):
    page.evaluate("(h) => { location.hash = h; }", h)
    page.wait_for_timeout(wait)


# ---------- [1] #/risk-voice — 핵심 수정 화면 ----------
RISK_CAPTURE = """() => {
  const cap = window.__cap = {
    items: {}, wrap: document.querySelector('#riskChecklistWrap'), card: document.querySelector('#riskChecklistCard'),
    progTop: document.querySelector('.rvq-prog-top'), bar: document.querySelector('.rvq-prog-bar > span'),
    group: document.querySelector('.rvq-group[data-group="env"]'),
    levelBtns: [...document.querySelectorAll('#riskLevelSeg .seg-btn')],
    gsum: [...document.querySelectorAll('.rvq-gsum')]
  };
  document.querySelectorAll('.rvq-item').forEach(el => { cap.items[el.dataset.q] = el; });
  return Object.keys(cap.items).length;
}"""

RISK_VERIFY = """() => {
  const cap = window.__cap; if (!cap) return null;
  const res = {
    total: Object.keys(cap.items).length, kept: 0, lost: [],
    wrap: cap.wrap === document.querySelector('#riskChecklistWrap') && cap.wrap.isConnected,
    card: cap.card === document.querySelector('#riskChecklistCard') && cap.card.isConnected,
    progTop: cap.progTop === document.querySelector('.rvq-prog-top') && cap.progTop.isConnected,
    bar: cap.bar === document.querySelector('.rvq-prog-bar > span') && cap.bar.isConnected,
    group: cap.group === document.querySelector('.rvq-group[data-group="env"]') && cap.group.isConnected,
    levelKept: cap.levelBtns.every((b, i) => document.querySelectorAll('#riskLevelSeg .seg-btn')[i] === b && b.isConnected),
    gsum: cap.gsum.every((g, i) => document.querySelectorAll('.rvq-gsum')[i] === g && g.isConnected)
  };
  for (const q in cap.items) {
    const el = cap.items[q];
    if (el.isConnected && document.querySelector(`.rvq-item[data-q="${q}"]`) === el) res.kept++;
    else res.lost.push(q);
  }
  return res;
}"""


def risk_assert(where, label, dom):
    if not dom:
        fail(where, f"[{label}] 캡처 없음"); return
    if dom["kept"] != dom["total"] or dom["lost"]:
        fail(where, f"[{label}] 문항 DOM 노드 교체됨: 유지 {dom['kept']}/{dom['total']} · 교체 {dom['lost']}")
    for k in ("wrap", "card", "progTop", "bar", "group", "levelKept", "gsum"):
        if not dom[k]:
            fail(where, f"[{label}] {k} 노드가 교체되었습니다 (innerHTML 재렌더)")


def run_risk(page, watch):
    print("\n=== [A] #/risk-voice — 번쩍임 제거 제자리 갱신 ===")
    go(page, "#/risk-voice", 700)
    page.wait_for_selector('.rvq-item[data-q="1"]', state="visible", timeout=8000)
    cnt = page.evaluate(RISK_CAPTURE)
    if cnt < 4:
        fail("risk-voice", f"열린 문항이 {cnt}개뿐입니다")
    note(f"문항 캡처 {cnt}개 (첫 그룹 열림)")

    # 1) 1번 문항 양호
    sel = '.rvq-item[data-q="1"] .rvq-btn[data-v="ok"]'
    scroll_center(page, sel)
    begin(page); page.locator(sel).first.click(); page.wait_for_timeout(760)
    dom = page.evaluate(RISK_VERIFY); risk_assert("risk-voice", "① 1번 양호", dom)
    end(page, "risk-voice", "① 1번 양호", {"kept": f"{dom['kept']}/{dom['total']}"})

    # 2) 2번 문항 불량 → textarea 포커스
    sel = '.rvq-item[data-q="2"] .rvq-btn[data-v="bad"]'
    scroll_center(page, sel)
    begin(page); page.locator(sel).first.click(); page.wait_for_timeout(760)
    dom = page.evaluate(RISK_VERIFY); risk_assert("risk-voice", "② 2번 불량", dom)
    end(page, "risk-voice", "② 2번 불량", {"kept": f"{dom['kept']}/{dom['total']}"})
    active = page.evaluate("() => document.activeElement && document.activeElement.id")
    if active != "rvqP2":
        fail("risk-voice", f"[② 2번 불량] textarea 포커스가 가지 않았습니다 (active={active})")
    page.fill("#rvqP2", "야간 시간대 검색대 앞 조도가 낮습니다")
    page.evaluate("""() => { window.__ta = document.querySelector('#rvqP2'); window.__panel = document.querySelector('.rvq-item[data-q="2"] .rvq-bad'); }""")

    # 3) 위험정도 '상'
    sel = '.rvq-item[data-q="2"] .rvq-sevbtn[data-v="high"]'
    begin(page); page.locator(sel).first.click(); page.wait_for_timeout(760)
    dom = page.evaluate(RISK_VERIFY); risk_assert("risk-voice", "③ 2번 위험정도 상", dom)
    end(page, "risk-voice", "③ 2번 위험정도 상", {"kept": f"{dom['kept']}/{dom['total']}"})
    ta = page.evaluate("""() => ({ same: document.querySelector('#rvqP2') === window.__ta, val: (document.querySelector('#rvqP2')||{}).value || '',
      panelSame: document.querySelector('.rvq-item[data-q="2"] .rvq-bad') === window.__panel,
      active: document.activeElement && document.activeElement.id,
      onHigh: !!document.querySelector('.rvq-item[data-q="2"] .rvq-sevbtn[data-v="high"].on'),
      lvl: (document.querySelector('#riskLevelSeg .seg-btn.on')||{}).dataset ? document.querySelector('#riskLevelSeg .seg-btn.on').dataset.l : '' })""")
    if not ta["same"] or ta["val"] != "야간 시간대 검색대 앞 조도가 낮습니다":
        fail("risk-voice", f"[③] textarea 노드/입력값이 날아갔습니다 {ta}")
    if not ta["panelSame"]:
        fail("risk-voice", "[③] 불량 패널이 새로 만들어졌습니다 (이미 열린 패널은 유지해야 함)")
    if not ta["onHigh"] or ta["lvl"] != "high":
        fail("risk-voice", f"[③] 위험정도 '상' 선택/대표 위험수준 자동반영 실패: {ta}")
    act2 = page.evaluate("() => ({ id: document.activeElement && document.activeElement.id, cls: document.activeElement && document.activeElement.className, tag: document.activeElement && document.activeElement.tagName })")
    if not (act2["cls"] and "rvq-sevbtn" in act2["cls"]):
        fail("risk-voice", f"[③] 위험정도 클릭 후 포커스가 body로 풀렸습니다 (노드 파괴 신호): {act2}")

    # 4) 2번 문항 '양호'로 전환 → 불량 패널 제거 + 대표 위험수준 되돌림
    sel = '.rvq-item[data-q="2"] .rvq-btn[data-v="ok"]'
    begin(page); page.locator(sel).first.click(); page.wait_for_timeout(760)
    dom = page.evaluate(RISK_VERIFY); risk_assert("risk-voice", "④ 2번 양호 전환", dom)
    end(page, "risk-voice", "④ 2번 양호 전환", {"kept": f"{dom['kept']}/{dom['total']}"})
    st = page.evaluate("""() => ({ panel: !!document.querySelector('.rvq-item[data-q="2"] .rvq-bad'),
      ok: !!document.querySelector('.rvq-item[data-q="2"] .rvq-btn[data-v="ok"].on'),
      level: (document.querySelector('#riskLevelSeg .seg-btn.on')||{dataset:{}}).dataset.l || '',
      cnt: document.querySelector('.rvq-prog-top').textContent.replace(/\\s+/g, ' ').trim() })""")
    if st["panel"] or not st["ok"]:
        fail("risk-voice", f"[④] 양호 전환 시 불량 패널 제거/양호 표시 실패: {st}")
    if st["level"] != "mid":
        fail("risk-voice", f"[④] 불량 해제 후 대표 위험수준이 기본(중)으로 돌아오지 않음: {st['level']}")
    note("진행 카운트: " + st["cnt"])

    # 5) 그룹 접기/펼치기 (제자리 토글 · 펼칠 때만 렌더 · 접었다 펴도 노드 보존)
    sel = '.rvq-ghead[data-g="equip"]'
    scroll_center(page, sel)
    begin(page); page.locator(sel).first.click(); page.wait_for_timeout(760)
    dom = page.evaluate(RISK_VERIFY); risk_assert("risk-voice", "⑤ 장비 그룹 펼침", dom)
    end(page, "risk-voice", "⑤ 장비 그룹 펼침", {"kept": f"{dom['kept']}/{dom['total']}"})
    eq = page.evaluate("""() => { window.__eq = [...document.querySelectorAll('.rvq-group[data-group="equip"] .rvq-item')];
      return { n: window.__eq.length, open: document.querySelector('.rvq-group[data-group="equip"]').classList.contains('is-open') }; }""")
    if not eq["open"] or eq["n"] == 0:
        fail("risk-voice", f"[⑤] 장비 그룹이 펼쳐지지 않았습니다: {eq}")

    sel = '.rvq-ghead[data-g="equip"]'
    begin(page); page.locator(sel).first.click(); page.wait_for_timeout(760)
    dom = page.evaluate(RISK_VERIFY); risk_assert("risk-voice", "⑥ 장비 그룹 접기", dom)
    end(page, "risk-voice", "⑥ 장비 그룹 접기", {"kept": f"{dom['kept']}/{dom['total']}"})

    sel = '.rvq-ghead[data-g="equip"]'
    begin(page); page.locator(sel).first.click(); page.wait_for_timeout(760)
    dom = page.evaluate(RISK_VERIFY); risk_assert("risk-voice", "⑦ 장비 그룹 다시 펼침", dom)
    end(page, "risk-voice", "⑦ 장비 그룹 다시 펼침", {"kept": f"{dom['kept']}/{dom['total']}"})
    eq2 = page.evaluate("""() => ({ same: window.__eq.length > 0 && window.__eq.every((el, i) => document.querySelectorAll('.rvq-group[data-group="equip"] .rvq-item')[i] === el),
      extra: document.querySelectorAll('.rvq-group[data-group="equip"] .rvq-item').length })""")
    if not eq2["same"]:
        fail("risk-voice", f"[⑦] 접었다 펼칠 때 문항 노드가 새로 만들어졌습니다 {eq2}")

    # 8) 전체 양호
    sel = '#riskAllOk'
    scroll_center(page, sel)
    begin(page); page.locator(sel).first.click(); page.wait_for_timeout(760)
    dom = page.evaluate(RISK_VERIFY); risk_assert("risk-voice", "⑧ 전체 양호", dom)
    end(page, "risk-voice", "⑧ 전체 양호", {"kept": f"{dom['kept']}/{dom['total']}"})
    allok = page.evaluate("""() => ({ okBtns: document.querySelectorAll('.rvq-item .rvq-btn.is-ok.on').length,
      badPanels: document.querySelectorAll('.rvq-bad').length,
      prog: document.querySelector('.rvq-prog-top').textContent.replace(/\\s+/g, ' ').trim(),
      barW: document.querySelector('.rvq-prog-bar > span').style.width,
      barBad: document.querySelector('.rvq-prog-bar > span').classList.contains('has-bad'),
      levelBtns: document.querySelectorAll('#riskLevelSeg .seg-btn').length })""")
    if allok["badPanels"] != 0 or allok["barW"] != "100%" or allok["barBad"]:
        fail("risk-voice", f"[⑧] 전체 양호 결과 이상: {allok}")
    note("전체 양호 후: " + str(allok))


# ---------- [B] #/proposals 상세 ----------
PROP_CAPTURE = """() => {
  const body = document.querySelector('#propDetailBody');
  const cap = window.__cap = {
    body, detailPage: document.querySelector('#propDetailPage'),
    cards: [...body.children], live: document.querySelector('#cmLive'),
    crits: [...document.querySelectorAll('.cm-crit')],
    segs: [...document.querySelectorAll('.cm-seg')],
    scopes: [...document.querySelectorAll('.cm-scope')],
    adjs: [...document.querySelectorAll('.cm-adjbtn')],
    award: document.querySelector('#finAward'),
    inputs: [...document.querySelectorAll('#propCommitteeForm input, #propFinalForm input, #propFinalForm textarea')]
  };
  return { cards: cap.cards.length, crits: cap.crits.length, segs: cap.segs.length, scopes: cap.scopes.length, adjs: cap.adjs.length };
}"""

PROP_VERIFY = """() => {
  const cap = window.__cap; if (!cap) return null;
  const body = document.querySelector('#propDetailBody');
  return {
    bodySame: body === cap.body && cap.body.isConnected,
    detailSame: document.querySelector('#propDetailPage') === cap.detailPage,
    cards: cap.cards.length ? cap.cards.every(c => c.isConnected && body.contains(c)) : true,
    crits: cap.crits.length ? cap.crits.every(c => document.querySelector(`.cm-crit[data-crit="${c.dataset.crit}"]`) === c) : true,
    segs: cap.segs.every(s => s.isConnected && document.querySelector(`.cm-seg[data-k="${s.dataset.k}"][data-i="${s.dataset.i}"]`) === s),
    scopes: cap.scopes.every(s => s.isConnected && document.querySelector(`.cm-scope[data-v="${s.dataset.v}"]`) === s),
    adjs: cap.adjs.every(s => s.isConnected && [...document.querySelectorAll('.cm-adjbtn')].includes(s)),
    awardSame: document.querySelector('#finAward') === cap.award,
    inputs: cap.inputs.every(i => i.isConnected && (i.id ? document.querySelector('#' + i.id) === i : true)),
    live: document.querySelector('#cmLive') === cap.live
  };
}"""


def prop_assert(where, label, d):
    if not d:
        fail(where, f"[{label}] 캡처 없음"); return
    names = {"bodySame": "상세 본문(#propDetailBody)", "detailSame": "상세 페이지", "cards": "카드(DOM)", "crits": "심사 항목 카드",
             "segs": "5단계 점수 버튼", "scopes": "적용 범위 버튼", "adjs": "등급 조정 버튼", "awardSame": "시상 안내", "inputs": "입력칸", "live": "실시간 총점 박스"}
    for k, nm in names.items():
        if not d.get(k):
            fail(where, f"[{label}] {nm} 노드가 교체되었습니다 (전체 innerHTML 재렌더)")


def run_proposals(page, pid):
    print("\n=== [B] #/proposals 상세 — 위원회/최종 심사표 제자리 갱신 ===")
    if not pid:
        fail("proposals", "개선제안 ID 없음 — 시드 실패"); return
    go(page, f"#/proposals/p/{pid}", 900)
    page.wait_for_selector(".cm-crit .cm-seg", state="visible", timeout=8000)
    info = page.evaluate(PROP_CAPTURE)
    note(f"캡처: 카드 {info['cards']} · 심사항목 {info['crits']} · 점수버튼 {info['segs']} · 범위 {info['scopes']} · 등급 {info['adjs']}")

    # 5단계 점수 버튼 클릭 (첫 항목)
    first_key = page.evaluate("() => document.querySelector('.cm-crit').dataset.crit")
    sel = f'.cm-crit[data-crit="{first_key}"] .cm-seg[data-i="2"]'
    scroll_center(page, sel)
    begin(page); page.locator(sel).first.click(); page.wait_for_timeout(760)
    d = page.evaluate(PROP_VERIFY); prop_assert("proposals", "① 5단계 점수 버튼", d)
    end(page, "proposals", "① 5단계 점수 버튼(cmLevel)", {"bodySame": d["bodySame"] if d else None, "segsSame": d["segs"] if d else None})
    st = page.evaluate("""() => ({ on: document.querySelector('.cm-crit[data-crit="%s"] .cm-seg.on') ? document.querySelector('.cm-crit[data-crit="%s"] .cm-seg.on').dataset.i : null,
      score: document.querySelector('#cmScore-%s').value, total: (document.querySelector('#cmTotalV')||{}).textContent || '' })""" % (first_key, first_key, first_key))
    if st["on"] != "2" or not st["score"]:
        fail("proposals", f"[①] 점수 버튼 선택/점수 자동 입력 실패: {st}")
    note(f"선택 i={st['on']} · 점수 {st['score']} · 실시간 총점 {st['total'].strip()}")

    # 다른 항목 클릭
    keys = page.evaluate("() => [...document.querySelectorAll('.cm-crit')].map(c => c.dataset.crit)")
    if len(keys) > 1:
        sel = f'.cm-crit[data-crit="{keys[1]}"] .cm-seg[data-i="1"]'
        begin(page); page.locator(sel).first.click(); page.wait_for_timeout(760)
        d = page.evaluate(PROP_VERIFY); prop_assert("proposals", "② 다른 항목 점수 버튼", d)
        end(page, "proposals", "② 다른 항목 점수 버튼", {"bodySame": d["bodySame"]})

    # 최종 심사표 — 적용 범위
    sel = '.cm-scope[data-v="일부 그룹"]'
    scroll_center(page, sel)
    begin(page); page.locator(sel).first.click(); page.wait_for_timeout(760)
    d = page.evaluate(PROP_VERIFY); prop_assert("proposals", "③ 적용 범위(일부 그룹)", d)
    end(page, "proposals", "③ 적용 범위(finScope)", {"bodySame": d["bodySame"]})
    sc = page.evaluate("""() => ({ on: [...document.querySelectorAll('.cm-scope.on')].map(b => b.dataset.v), awardHidden: document.querySelector('#finAward').hidden })""")
    if sc["on"] != ["일부 그룹"] or sc["awardHidden"]:
        fail("proposals", f"[③] 적용 범위 선택/시상 안내 표시 실패: {sc}")

    sel = '.cm-scope[data-v="해당 없음"]'
    begin(page); page.locator(sel).first.click(); page.wait_for_timeout(760)
    d = page.evaluate(PROP_VERIFY); prop_assert("proposals", "④ 적용 범위(해당 없음)", d)
    end(page, "proposals", "④ 적용 범위(해당 없음)", {"bodySame": d["bodySame"]})
    sc = page.evaluate("""() => ({ on: [...document.querySelectorAll('.cm-scope.on')].map(b => b.dataset.v), awardHidden: document.querySelector('#finAward').hidden })""")
    if sc["on"] != ["해당 없음"] or not sc["awardHidden"]:
        fail("proposals", f"[④] 적용 범위 해제/시상 안내 숨김 실패: {sc}")

    # 등급 조정
    sel = '.cm-adjbtn[data-v="나"]'
    scroll_center(page, sel)
    begin(page); page.locator(sel).first.click(); page.wait_for_timeout(760)
    d = page.evaluate(PROP_VERIFY); prop_assert("proposals", "⑤ 등급 조정(나)", d)
    end(page, "proposals", "⑤ 등급 조정(finGrade)", {"bodySame": d["bodySame"]})
    gr = page.evaluate("""() => ({ on: [...document.querySelectorAll('.cm-adjbtn.on')].map(b => b.dataset.v) })""")
    if gr["on"] != ["나"]:
        fail("proposals", f"[⑤] 등급 조정 선택 실패: {gr}")

    # 선택한 값이 유지되는지 (제자리 갱신이므로 상태가 유지된다)
    keep = page.evaluate("""() => ({ scope: [...document.querySelectorAll('.cm-scope.on')].map(b => b.dataset.v),
      grade: [...document.querySelectorAll('.cm-adjbtn.on')].map(b => b.dataset.v),
      segOn: [...document.querySelectorAll('.cm-seg.on')].map(b => b.dataset.k + ':' + b.dataset.i) })""")
    note("최종 상태: " + str(keep))


# ---------- [C] #/keeper ----------
KEEP_CAPTURE = """() => {
  const cap = window.__cap = {
    lik: [...document.querySelectorAll('#keepLikChips .kch')],
    sev: [...document.querySelectorAll('#keepSevChips .kch')],
    alik: [...document.querySelectorAll('#keepAfterLikChips .kch')],
    asev: [...document.querySelectorAll('#keepAfterSevChips .kch')],
    measures: [...document.querySelectorAll('#keepMeasures .kp-ms')],
    panel: document.querySelector('#keepRiskPanel .krz'),
    rows: [...document.querySelectorAll('#keepRiskPanel .krz-scale .krz-row')],
    hazard: document.querySelector('#keepHazardFactor'),
    sec3: document.querySelectorAll('.kp-v34-form .v34-sec')[2]
  };
  return { lik: cap.lik.length, sev: cap.sev.length, alik: cap.alik.length, asev: cap.asev.length, measures: cap.measures.length, rows: cap.rows.length };
}"""

KEEP_VERIFY = """() => {
  const cap = window.__cap; if (!cap) return null;
  const kept = (sel, arr) => arr.every((el, i) => el.isConnected && document.querySelectorAll(sel)[i] === el);
  return {
    lik: kept('#keepLikChips .kch', cap.lik), sev: kept('#keepSevChips .kch', cap.sev),
    alik: kept('#keepAfterLikChips .kch', cap.alik), asev: kept('#keepAfterSevChips .kch', cap.asev),
    measures: kept('#keepMeasures .kp-ms', cap.measures),
    panel: cap.panel === document.querySelector('#keepRiskPanel .krz') && cap.panel.isConnected,
    rows: kept('#keepRiskPanel .krz-scale .krz-row', cap.rows),
    hazard: cap.hazard === document.querySelector('#keepHazardFactor') && cap.hazard.isConnected,
    sec3: cap.sec3 === document.querySelectorAll('.kp-v34-form .v34-sec')[2] && cap.sec3.isConnected
  };
}"""


def keep_assert(where, label, d):
    if not d:
        fail(where, f"[{label}] 캡처 없음"); return
    names = {"lik": "가능성 칩", "sev": "중대성 칩", "alik": "개선 후 가능성 칩", "asev": "개선 후 중대성 칩",
             "measures": "우선순위 대책 칩", "panel": "위험성 크기 패널", "rows": "6단계 기준 행", "hazard": "위험요인 입력칸", "sec3": "Ⅲ 위험성평가 섹션"}
    for k, nm in names.items():
        if not d.get(k):
            fail(where, f"[{label}] {nm} 노드가 교체되었습니다 (innerHTML 재렌더)")


def run_keeper(page):
    print("\n=== [C] #/keeper — 가능성×중대성 · 우선순위 칩 제자리 갱신 ===")
    go(page, "#/keeper", 800)
    page.wait_for_selector("#keepLikChips .kch", state="visible", timeout=8000)
    info = page.evaluate(KEEP_CAPTURE)
    note("캡처: " + str(info))
    if info["lik"] != 5 or info["sev"] != 4 or info["measures"] != 4 or info["rows"] != 6:
        fail("keeper", f"칩 구성이 예상과 다릅니다: {info}")
    page.fill("#keepHazardFactor", "우천 시 검색대 앞 타일 미끄럼")

    def step(where_label, sel, dom_label):
        scroll_center(page, sel)
        begin(page); page.locator(sel).first.click(); page.wait_for_timeout(760)
        d = page.evaluate(KEEP_VERIFY); keep_assert("keeper", where_label, d)
        kept_n = sum(1 for v in d.values() if v) if d else 0
        end(page, "keeper", where_label, {"kept": f"{kept_n}/{len(d) if d else 0}"})
        return d

    step("① 가능성 4", '#keepLikChips .kch[data-kind="lik"][data-n="4"]', "lik")
    st = page.evaluate("""() => ({ on: [...document.querySelectorAll('#keepLikChips .kch.on')].map(b => b.dataset.n),
      score: document.querySelector('.krz-score b').textContent })""")
    if st["on"] != ["4"]:
        fail("keeper", f"[①] 가능성 칩 선택 실패: {st}")

    step("② 중대성 3", '#keepSevChips .kch[data-kind="sev"][data-n="3"]', "sev")
    st = page.evaluate("""() => ({ on: [...document.querySelectorAll('#keepSevChips .kch.on')].map(b => b.dataset.n),
      score: document.querySelector('.krz-score b').textContent, lv: (document.querySelector('.krz-info .krz-lv')||{}).textContent || '',
      rowOn: [...document.querySelectorAll('#keepRiskPanel .krz-row.on')].map(r => r.querySelector('b').textContent) })""")
    if st["on"] != ["3"] or st["score"].strip() != "12":
        fail("keeper", f"[②] 중대성 선택/위험성 크기(4×3=12) 계산 실패: {st}")
    note(f"위험성 크기 {st['score'].strip()} · {st['lv']} · 점등 {st['rowOn']}")

    step("③ 개선 후 가능성 2", '#keepAfterLikChips .kch[data-kind="afterLik"][data-n="2"]', "alik")
    step("④ 개선 후 중대성 2", '#keepAfterSevChips .kch[data-kind="afterSev"][data-n="2"]', "asev")
    cmp = page.evaluate("""() => (document.querySelector('#keepRiskPanel .krz-cmp')||{}).textContent || ''""")
    if "12" not in cmp or "4" not in cmp:
        fail("keeper", f"[④] 개선 전후 비교 문구가 없습니다: {cmp!r}")
    note("개선 전후: " + " ".join(cmp.split()))

    step("⑤ 우선순위 대책 2. 공학적", '#keepMeasures .kp-ms[data-k="2"]', "measures")
    step("⑥ 우선순위 대책 3. 관리적", '#keepMeasures .kp-ms[data-k="3"]', "measures")
    st = page.evaluate("""() => ({ on: [...document.querySelectorAll('#keepMeasures .kp-ms.on')].map(b => b.dataset.k),
      hazard: document.querySelector('#keepHazardFactor').value,
      secH: document.querySelectorAll('.kp-v34-form .v34-sec')[2].getBoundingClientRect().height })""")
    if st["on"] != ["2", "3"]:
        fail("keeper", f"[⑥] 우선순위 다중 선택 실패: {st}")
    if st["hazard"] != "우천 시 검색대 앞 타일 미끄럼":
        fail("keeper", f"[⑥] 입력 중이던 위험요인 글자가 날아갔습니다: {st['hazard']}")
    note("대책 선택: " + str(st["on"]) + " · 입력값 보존 OK")


# ---------- [D] #/tbm/new ----------
TBM_CAPTURE = """() => {
  const cap = window.__cap = {
    time: [...document.querySelectorAll('#tbmTimeChips .tbm-qchip')],
    cycle: [...document.querySelectorAll('#tbmCycleChips .tbm-qchip')],
    daily: [...document.querySelectorAll('#tbmDailyBox .tbm-yn button')],
    dailyRows: [...document.querySelectorAll('#tbmDailyBox .tbm-daily-row')],
    presets: [...document.querySelectorAll('.tbm-chip[data-target="tbmWork"]')],
    title: document.querySelector('#tbmTitle'),
    form: document.querySelector('#tbmForm')
  };
  return { time: cap.time.length, cycle: cap.cycle.length, daily: cap.daily.length, presets: cap.presets.length };
}"""

TBM_VERIFY = """() => {
  const cap = window.__cap; if (!cap) return null;
  const kept = (sel, arr) => arr.length > 0 && arr.every((el, i) => el.isConnected && document.querySelectorAll(sel)[i] === el);
  return {
    time: kept('#tbmTimeChips .tbm-qchip', cap.time), cycle: kept('#tbmCycleChips .tbm-qchip', cap.cycle),
    daily: kept('#tbmDailyBox .tbm-yn button', cap.daily), dailyRows: kept('#tbmDailyBox .tbm-daily-row', cap.dailyRows),
    presets: kept('.tbm-chip[data-target="tbmWork"]', cap.presets),
    title: cap.title === document.querySelector('#tbmTitle') && cap.title.isConnected,
    form: cap.form === document.querySelector('#tbmForm') && cap.form.isConnected
  };
}"""


def tbm_assert(where, label, d):
    if not d:
        fail(where, f"[{label}] 캡처 없음"); return
    names = {"time": "빠른 시간 칩", "cycle": "주기 가이드 칩", "daily": "Daily Y/N 버튼", "dailyRows": "Daily 행",
             "presets": "프리셋 칩", "title": "제목 입력칸", "form": "TBM 개설 폼"}
    for k, nm in names.items():
        if not d.get(k):
            fail(where, f"[{label}] {nm} 노드가 교체되었습니다")


def run_tbm(page):
    print("\n=== [D] #/tbm/new — 빠른 시간·주기 칩 · Daily Y/N · 프리셋 ===")
    go(page, "#/tbm/new", 900)
    page.wait_for_selector("#tbmTimeChips .tbm-qchip", state="visible", timeout=8000)
    info = page.evaluate(TBM_CAPTURE)
    note("캡처: " + str(info))
    page.fill("#tbmTitle", "12/22 검색대 근무 전 안전점검 TBM")

    def step(label, sel):
        scroll_center(page, sel)
        begin(page); page.locator(sel).first.click(); page.wait_for_timeout(760)
        d = page.evaluate(TBM_VERIFY); tbm_assert("tbm", label, d)
        kept_n = sum(1 for v in d.values() if v) if d else 0
        end(page, "tbm", label, {"kept": f"{kept_n}/{len(d) if d else 0}"})
        return d

    step("① 빠른 시간 칩(주간 06:55~07:00)", '#tbmTimeChips .tbm-qchip[data-key="day"]')
    st = page.evaluate("""() => ({ s: document.querySelector('#tbmActivityStart').value, e: document.querySelector('#tbmActivityEnd').value,
      on: [...document.querySelectorAll('#tbmTimeChips .tbm-qchip.on')].map(b => b.dataset.key) })""")
    if st["s"] != "06:55" or st["e"] != "07:00" or st["on"] != ["day"]:
        fail("tbm", f"[①] 시간 칩 적용 실패: {st}")

    step("② 주기 가이드 칩", '#tbmCycleChips .tbm-qchip[data-v="고위험 Post · 매일"]')
    st = page.evaluate("""() => ({ v: document.querySelector('#tbmCycle').value,
      on: [...document.querySelectorAll('#tbmCycleChips .tbm-qchip.on')].map(b => b.dataset.v) })""")
    if st["v"] != "고위험 Post · 매일" or st["on"] != ["고위험 Post · 매일"]:
        fail("tbm", f"[②] 주기 칩 적용 실패: {st}")

    step("③ Daily 1번 N", '#tbmDailyBox .tbm-yn button[data-k="riskAssessment"][data-v="N"]')
    step("④ Daily 1번 Y", '#tbmDailyBox .tbm-yn button[data-k="riskAssessment"][data-v="Y"]')
    st = page.evaluate("""() => ({ on: [...document.querySelectorAll('#tbmDailyBox .tbm-yn button.on')].map(b => b.dataset.k + ':' + b.dataset.v),
      title: document.querySelector('#tbmTitle').value })""")
    if len(st["on"]) != 5 or "riskAssessment:Y" not in st["on"]:
        fail("tbm", f"[④] Daily Y/N 토글 이상: {st}")
    if st["title"] != "12/22 검색대 근무 전 안전점검 TBM":
        fail("tbm", f"[④] 입력 중이던 제목이 날아갔습니다: {st['title']}")

    step("⑤ 프리셋 칩", '.tbm-chip[data-target="tbmWork"]')
    st = page.evaluate("""() => ({ work: document.querySelector('#tbmWork').value,
      on: document.querySelectorAll('.tbm-chip[data-target="tbmWork"].on').length,
      title: document.querySelector('#tbmTitle').value })""")
    if not st["work"] or st["on"] < 1 or st["title"] != "12/22 검색대 근무 전 안전점검 TBM":
        fail("tbm", f"[⑤] 프리셋 칩 적용/입력값 보존 실패: {st}")
    note("프리셋 적용: " + st["work"][:50])


# ---------- [E] 포털 전수 스캔 ----------
SCAN_CAPTURE = """() => {
  const root = document.querySelector('#view');
  window.__scan = { root, kids: [...root.querySelectorAll('.card, .chip, .btn, input, textarea, select')].slice(0, 120) };
  return { n: window.__scan.kids.length, hash: location.hash };
}"""

SCAN_VERIFY = """() => {
  const s = window.__scan; if (!s) return null;
  const kept = s.kids.filter(el => el.isConnected).length;
  return { kept, total: s.kids.length, rootSame: s.root === document.querySelector('#view') };
}"""


def scan_step(page, where, label, sel=None, wait=650):
    ok = page.evaluate("(sel) => { const e = sel ? document.querySelector(sel) : null; return !!e; }", sel)
    if not ok:
        note(f"{where} · {label}: 대상 없음({sel}) — 건너뜀")
        return
    scroll_center(page, sel)
    page.evaluate(SCAN_CAPTURE)
    begin(page)
    page.click(sel)
    page.wait_for_timeout(wait)
    sc = page.evaluate(SCAN_VERIFY)
    d = sc and {"kept": f"{sc['kept']}/{sc['total']}"}
    end(page, where, label, d, check_dy=False, root_sel="#view")


def run_portal_scan(page):
    print("\n=== [E] 포털 전수 스캔 — 클릭 한 번에 화면이 다시 만들어지는 곳 ===")
    # 안전자료실 — 분류 칩
    go(page, "#/safety", 700)
    scan_step(page, "safety", "분류 칩", ".sf-chips .chip[data-act='safetyCat']:not(.on)")
    # 보고서·통계 — 기간 칩
    go(page, "#/reports", 800)
    scan_step(page, "reports", "기간 칩", ".rep-page .chip[data-act='repRange']:not(.on)", wait=900)
    # 게시판 — 분류 칩
    go(page, "#/notice/list", 800)
    scan_step(page, "notice-list", "분류 칩", "#catChips .chip:not(.on)")
    # 개선제안 목록 — 상태 필터 칩
    go(page, "#/proposals", 800)
    scan_step(page, "proposals-list", "상태 필터 칩", "#propChips .chip[data-act='propFilter']:not(.on)", wait=900)
    # 이슈 — 필터 칩
    go(page, "#/issues", 900)
    scan_step(page, "issues", "필터 칩", "[data-act='issueFilter']:not(.on)")
    # 인수인계 — 필터 칩
    go(page, "#/handover", 900)
    scan_step(page, "handover", "필터 칩", "[data-act='hoFilter']:not(.on)", wait=900)
    # 관리자 운영 현황 — 활동 유형 칩
    go(page, "#/admin/overview", 1000)
    scan_step(page, "admin-overview", "활동 유형 칩", "#ovActChips .chip[data-act='ovCat']:not(.on)", wait=900)
    # 조직도 — 부서 접기/펼치기
    go(page, "#/about/org", 1100)
    scan_step(page, "about-org", "부서 접기/펼치기", "[data-act='orgToggle']", wait=700)
    scan_step(page, "about-org", "부서 탭 전환", "[data-act='orgTab']:not(.on)", wait=700)
    # 홈 — 메뉴/알림 등
    go(page, "#/menu", 800)
    scan_step(page, "menu", "메뉴 아코디언", ".acc-head, [data-act='menuAcc']", wait=700)


# ---------- [G] PWA 아이콘 · 매니페스트 · 스플래시 문구 ----------
def run_pwa(page, watch):
    print("\n=== [G] PWA 아이콘 · 매니페스트 · 스플래시 문구 (HS2사업팀) ===")
    import io
    from PIL import Image
    man = json.loads(urllib.request.urlopen(BASE + "/manifest.webmanifest").read().decode("utf-8"))
    if man.get("name") != "HS2사업팀" or man.get("short_name") != "HS2사업팀":
        fail("pwa", f"manifest name/short_name 이 'HS2사업팀' 이 아닙니다: {man.get('name')} / {man.get('short_name')}")
    okmsg(f"manifest name={man.get('name')} · short_name={man.get('short_name')}")
    for ic in man.get("icons", []):
        if ic.get("sizes") == "512x512":
            raw = urllib.request.urlopen(BASE + "/" + ic["src"]).read()
            im = Image.open(io.BytesIO(raw))
            if im.size != (512, 512):
                fail("pwa", f"아이콘 크기 불일치 {ic['src']} {im.size}")
            else:
                okmsg(f"{ic['src']} {im.size[0]}x{im.size[1]} ({len(raw):,} bytes)")
    for path, want in (("/icons/icon-192.png", (192, 192)), ("/icons/apple-touch-icon.png", (180, 180)), ("/favicon.png", (32, 32))):
        raw = urllib.request.urlopen(BASE + path).read()
        im = Image.open(io.BytesIO(raw))
        if im.size != want:
            fail("pwa", f"{path} 크기 {im.size} != {want}")
        else:
            okmsg(f"{path} {im.size[0]}x{im.size[1]} ({len(raw):,} bytes)")
    head = page.evaluate("""() => ({
      app: (document.querySelector('meta[name="application-name"]') || {}).content || '',
      apple: (document.querySelector('meta[name="apple-mobile-web-app-title"]') || {}).content || '',
      bootName: (document.querySelector('.boot-name') || {}).textContent || '',
      bootSub: (document.querySelector('.boot-sub') || {}).textContent || '',
      bootImg: !!document.querySelector('.boot-mark img') })""")
    if head["app"] != "HS2사업팀" or head["apple"] != "HS2사업팀" or head["bootName"] != "HS2사업팀" or not head["bootImg"]:
        fail("pwa", f"head/boot 스플래시 문구가 'HS2사업팀' 이 아닙니다: {head}")
    # 스플래시 화면 실제 표시·아이콘 로드 확인 + 캡처
    page.evaluate("() => { if (typeof showBootSplash === 'function') showBootSplash(); }")
    page.wait_for_timeout(300)
    boot = page.evaluate("""() => { const b = document.querySelector('#bootSplash'); const r = b.getBoundingClientRect();
      const img = document.querySelector('.boot-mark img'); const ir = img.getBoundingClientRect();
      const nm = document.querySelector('.boot-name').getBoundingClientRect();
      return { visible: !b.hidden && r.width > 0, imgW: img.naturalWidth, imgShown: Math.round(ir.width), name: document.querySelector('.boot-name').textContent,
        nameFits: nm.width > 0 && nm.left >= 0 && nm.right <= window.innerWidth }; }""")
    if not boot["visible"] or boot["imgW"] <= 0 or boot["imgShown"] < 40 or not boot["nameFits"]:
        fail("pwa", f"스플래시 화면 표시 이상: {boot}")
    try:
        page.evaluate("() => { const t = document.querySelector('#toast'); if (t) t.classList.remove('on'); }")
        page.screenshot(path=os.path.join(OUT, "v35-boot-splash.png"))
        okmsg("스플래시 스크린샷 저장: v35-boot-splash.png")
    finally:
        page.evaluate("() => { if (typeof hideBootSplash === 'function') hideBootSplash(); }")
        page.wait_for_timeout(150)
    okmsg(f"헤드·스플래시 문구: application-name={head['app']} · apple-title={head['apple']} · boot-name={head['bootName']} · 아이콘 로드 OK")


# ---------- [H] ver.1 표기 · 업데이트 이력(#/changelog) ----------
def run_version(page, watch):
    print("\n=== [H] ver.1 공식 버전 표기 · 업데이트 이력(#/changelog) ===")
    go(page, "#/changelog", 600)
    st = page.evaluate("""() => ({ ver: (document.querySelector('.cl-ver') || {}).textContent || '', date: (document.querySelector('.cl-date') || {}).textContent || '',
      now: document.querySelectorAll('.cl-timeline .cl-item').length, old: document.querySelectorAll('.cl-old-item').length,
      title: (document.querySelector('#clHeroTitle') || {}).textContent || '', footBadge: !!document.querySelector('.cl-page .ver-badge'),
      text: document.body.innerText })""")
    if st["ver"].strip() != "ver.1" or st["date"].strip() != "2026.12.22":
        fail("changelog", f"최상단 버전/날짜 표기 이상: {st['ver']!r} {st['date']!r}")
    if st["now"] != 7 or st["old"] != 4:
        fail("changelog", f"이력 항목 수가 예상과 다릅니다: ver.1={st['now']}(7) · 이전={st['old']}(4)")
    # 공개 저장소 고객사명·실제 인명·내부 기술명 노출 금지
    for bad in ("삼성전자", "삼성", "Render", "GitHub", "Neon", "Cloudflare", "커밋", "v34", "v33", "v35", "노드", "innerHTML", "Playwright"):
        if bad in st["text"]:
            fail("changelog", f"공개 화면에 내부 용어/고객사명 노출: {bad}")
    v34.measure(page, "changelog", watch, check_clip=False)
    shot(page, "v35-changelog")
    okmsg(f"#/changelog: ver.1 · 2026.12.22 · 출시 요약 {st['now']}개 · 이전 과정 {st['old']}개")
    # 메뉴·마이탭·회사소개 하단 ver.1 배지 + 메뉴에서 업데이트 이력 링크
    for h, sel in (("#/menu", ".ver-foot .ver-badge"), ("#/me", ".ver-foot .ver-badge"), ("#/about", ".ver-foot .ver-badge")):
        go(page, h, 550)
        info = page.evaluate("""(sel) => ({ badge: (document.querySelector(sel) || {}).textContent || '', href: (document.querySelector(sel) || {}).getAttribute ? document.querySelector(sel).getAttribute('href') : '',
          link: !!document.querySelector('a[href="#/changelog"]') })""", sel)
        if info["badge"].strip() != "ver.1" or info["href"] != "#/changelog" or not info["link"]:
            fail("ver.1", f"{h} 하단 ver.1 배지/링크 이상: {info}")
    go(page, "#/menu", 500)
    page.locator(".ver-foot .ver-badge").first.click()
    page.wait_for_timeout(500)
    if page.evaluate("() => location.hash") != "#/changelog":
        fail("ver.1", "메뉴 하단 ver.1 배지를 눌러도 #/changelog 로 이동하지 않았습니다")
    okmsg("메뉴·마이탭·회사소개 하단 ver.1 배지 + 메뉴 '업데이트 이력 (ver.1)' 링크 OK")
    # 스플래시 하단 ver.1
    page.evaluate("() => { if (typeof showBootSplash === 'function') showBootSplash(); }")
    page.wait_for_timeout(200)
    bv = page.evaluate("""() => { const b = document.querySelector('.boot-ver'); if (!b) return null; const r = b.getBoundingClientRect();
      return { t: b.textContent.trim(), vis: !document.querySelector('#bootSplash').hidden && r.width > 0, bottomGap: Math.round(window.innerHeight - r.bottom) }; }""")
    if not bv or bv["t"] != "ver.1" or not bv["vis"] or bv["bottomGap"] < 0:
        fail("ver.1", f"스플래시 하단 ver.1 표기 이상: {bv}")
    try:
        page.evaluate("() => { const t = document.querySelector('#toast'); if (t) t.classList.remove('on'); }")
        page.screenshot(path=os.path.join(OUT, "v35-boot-splash.png"))
    finally:
        page.evaluate("() => { if (typeof hideBootSplash === 'function') hideBootSplash(); }")
        page.wait_for_timeout(150)
    okmsg(f"스플래시 하단 ver.1 OK (하단 간격 {bv['bottomGap']}px)")


def run_guest_changelog(browser):
    print("\n=== [H2] 로그인 화면 ver.1 배지 → #/changelog (비로그인) ===")
    ctx = browser.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2,
                              color_scheme="light", user_agent=v34.UA_ANDROID, is_mobile=True, has_touch=True, locale="ko-KR")
    page = ctx.new_page()
    watch = v34.Watch(page, ignore=("/api/me",))
    page.goto(f"{BASE}/#/login", wait_until="domcontentloaded")
    page.wait_for_selector("#loginForm", state="visible", timeout=20000)
    page.wait_for_timeout(500)
    lg = page.evaluate("""() => { const b = document.querySelector('.login-foot .ver-badge'); if (!b) return null; const r = b.getBoundingClientRect(); const cs = getComputedStyle(b);
      return { t: b.textContent.trim(), href: b.getAttribute('href'), vis: r.width > 0 && r.height > 0, color: cs.color, bg: cs.backgroundColor }; }""")
    if not lg or lg["t"] != "ver.1" or lg["href"] != "#/changelog" or not lg["vis"]:
        fail("login-ver", f"로그인 화면 하단 ver.1 배지 이상: {lg}")
        ctx.close(); return
    try:
        page.evaluate("() => { const t = document.querySelector('#toast'); if (t) t.classList.remove('on'); }")
        page.screenshot(path=os.path.join(OUT, "v35-login-ver.png"))
    except Exception:
        pass
    page.locator(".login-foot .ver-badge").click()
    page.wait_for_timeout(700)
    st = page.evaluate("""() => ({ hash: location.hash, loginHidden: document.querySelector('#login').hidden, appShown: !document.querySelector('#app').hidden,
      page: !!document.querySelector('.cl-page'), ver: (document.querySelector('.cl-ver') || {}).textContent || '' })""")
    if st["hash"] != "#/changelog" or not st["loginHidden"] or not st["appShown"] or not st["page"] or st["ver"].strip() != "ver.1":
        fail("login-ver", f"로그인 화면 ver.1 배지 → 업데이트 이력 이동 실패: {st}")
    else:
        v34.measure(page, "guest changelog", watch, check_clip=False)
        okmsg("비로그인 상태에서도 업데이트 이력 열림 · 가로 넘침 0")
    watch.drain("guest-changelog", skip=["/api/me"])
    ctx.close()


# ---------- [I] 홈: 브랜드 로고 · 히어로 블러 0 · 전체 cover ----------
def run_home(page, watch, theme):
    print(f"\n=== [I] 홈 히어로 ({theme}) — 블러 배경 0 · cover 확대 · 브랜드 로고 ----------")
    go(page, "#/", 900)
    page.wait_for_selector(".home-hero.bleed .hero-slide.is-active", state="visible", timeout=8000)
    page.wait_for_timeout(1200)
    info = page.evaluate("""() => {
      const hero = document.querySelector('.home-hero.bleed');
      const hr = hero.getBoundingClientRect();
      const imgs = [...document.querySelectorAll('.home-hero .hero-slide')];
      const active = document.querySelector('.home-hero .hero-slide.is-active');
      const cs = getComputedStyle(active);
      const ir = active.getBoundingClientRect();
      const brand = document.querySelector('.home-brand'); const br = brand.getBoundingClientRect();
      const logo = brand.querySelector('.home-brand-tile img');
      const lr = logo.getBoundingClientRect();
      return { blurLayers: document.querySelectorAll('.home-hero-bg').length, slides: imgs.length, active: imgs.indexOf(active),
        fit: cs.objectFit, pos: cs.objectPosition, mask: cs.webkitMaskImage || cs.maskImage || 'none',
        imgW: Math.round(ir.width), imgH: Math.round(ir.height), heroW: Math.round(hr.width), heroH: Math.round(hr.height),
        imgLeft: Math.round(ir.left), heroLeft: Math.round(hr.left),
        natural: active.naturalWidth + 'x' + active.naturalHeight,
        brand: { x: Math.round(br.x), y: Math.round(br.y), w: Math.round(br.width), h: Math.round(br.height),
                 top: Math.round(br.top - hr.top), left: Math.round(br.left - hr.left), inHero: br.top >= hr.top - 0.5 && br.left >= hr.left - 0.5 && br.right <= hr.right + 0.5 && br.bottom <= hr.bottom + 0.5,
                 text: brand.textContent.replace(/\\s+/g, ' ').trim(), op: parseFloat(getComputedStyle(brand).opacity) },
        logo: { loaded: logo.complete && logo.naturalWidth > 0, nat: logo.naturalWidth + 'x' + logo.naturalHeight, w: Math.round(lr.width), h: Math.round(lr.height), overflow: logo.scrollWidth > logo.clientWidth + 1 } };
    }""")
    if info["blurLayers"] != 0:
        fail(f"home-{theme}", f"히어로 블러 배경 레이어가 {info['blurLayers']}개 남아 있습니다")
    if info["slides"] != 7:
        fail(f"home-{theme}", f"히어로 사진이 7장이 아닙니다: {info['slides']}")
    if info["fit"] != "cover" or info["pos"] not in ("50% 20%", "50% 20%"):
        fail(f"home-{theme}", f"히어로 사진 object-fit/position 이 cover / 50% 20% 가 아닙니다: {info['fit']} / {info['pos']}")
    if abs(info["imgW"] - info["heroW"]) > 1 or abs(info["imgH"] - info["heroH"]) > 1 or info["imgLeft"] != info["heroLeft"]:
        fail(f"home-{theme}", f"히어로 사진이 박스를 꽉 채우지 못합니다(빈틈): img {info['imgW']}x{info['imgH']} @ {info['imgLeft']} · hero {info['heroW']}x{info['heroH']} @ {info['heroLeft']}")
    if info["mask"] not in ("none", ""):
        fail(f"home-{theme}", f"히어로 사진에 좌우 페이드 마스크가 남아 있습니다: {info['mask'][:80]}")
    b = info["brand"]
    if not (b["inHero"] and b["w"] > 40 and b["h"] >= 36 and b["top"] >= 6 and b["left"] >= 0 and "휴먼TSS" in b["text"] and abs(b["op"] - 1) < 0.01):
        fail(f"home-{theme}", f"홈 상단 브랜드 로고 배치 이상: {b}")
    lg = info["logo"]
    nw, nh = [int(v) for v in lg["nat"].split("x")]
    want_ratio = nw / nh
    got_ratio = lg["w"] / lg["h"] if lg["h"] else 0
    if not lg["loaded"] or lg["w"] < 24 or abs(got_ratio - want_ratio) > 0.05 or lg["overflow"]:
        fail(f"home-{theme}", f"브랜드 로고 이미지 로드/비율 이상(찌그러짐): {lg} ratio {got_ratio:.3f} vs {want_ratio:.3f}")

    # 7장 전체 순환 점검 — 각 사진에서 cover 꽉 참·블러 0, 브랜드 로고 위치 고정(흔들림 0)
    rects = []
    cyc = page.evaluate("""() => new Promise(res => {
      const slides = [...document.querySelectorAll('.home-hero .hero-slide')];
      const hero = document.querySelector('.home-hero.bleed');
      const brand = document.querySelector('.home-brand');
      const out = []; let i = 0;
      const next = () => {
        slides.forEach((s, k) => s.classList.toggle('is-active', k === i));
        const s = slides[i];
        const finish = () => {
          const hr = hero.getBoundingClientRect(); const r = s.getBoundingClientRect(); const cs = getComputedStyle(s); const br = brand.getBoundingClientRect();
          out.push({ i, nat: s.naturalWidth + 'x' + s.naturalHeight, fit: cs.objectFit, pos: cs.objectPosition,
            fill: Math.abs(r.width - hr.width) < 1.5 && Math.abs(r.height - hr.height) < 1.5 && Math.abs(r.left - hr.left) < 1.5,
            mask: cs.webkitMaskImage && cs.webkitMaskImage !== 'none', brand: [Math.round(br.x), Math.round(br.y), Math.round(br.width), Math.round(br.height)],
            bg: document.querySelectorAll('.home-hero-bg').length,
            scrim: getComputedStyle(document.querySelector('.home-hero-scrim')).backgroundImage });
          i++;
          if (i < slides.length) setTimeout(next, 120); else res(out);
        };
        if (s.complete && s.naturalWidth > 0) setTimeout(finish, 1000); else { s.addEventListener('load', () => setTimeout(finish, 1000), { once: true }); s.addEventListener('error', finish, { once: true }); }
      };
      next();
    })""")
    for c in cyc:
        if c["nat"] == "0x0":
            fail(f"home-{theme}", f"히어로 {c['i']+1}번째 사진 로드 실패")
        if c["fit"] != "cover" or c["pos"] != "50% 20%":
            fail(f"home-{theme}", f"히어로 {c['i']+1}번째 사진 fit/pos 이상: {c['fit']} {c['pos']}")
        if not c["fill"]:
            fail(f"home-{theme}", f"히어로 {c['i']+1}번째 사진이 좌우/상하 빈틈: {c}")
        if c["mask"] or c["bg"]:
            fail(f"home-{theme}", f"히어로 {c['i']+1}번째 사진에 블러/마스크 잔존: mask={c['mask']} bg={c['bg']}")
        rects.append(tuple(c["brand"]))
    if len(set(rects)) != 1:
        fail(f"home-{theme}", f"사진이 바뀔 때 브랜드 로고 위치가 흔들립니다: {sorted(set(rects))}")
    # 사진 전환 중에도 브랜드 로고 불투명도 1 유지(깜빡임 0)
    page.evaluate("() => new Promise(res => {}") if False else None
    begin(page, "#view", 1400)
    page.wait_for_timeout(1500)
    r = page.evaluate(MEASURE_END)
    brand_low = [x for x in r.get("lowSamples", []) if "home-brand" in x.get("el", "")]
    ROWS.append({"where": f"home-{theme}", "step": "브랜드 로고 1.5초 프레임", "frames": r["frames"], "lowFrames": r["lowFrames"],
                 "lowSamples": r["lowSamples"], "maxDy": r["maxDy"], "anims": r["anims"]})
    if brand_low:
        fail(f"home-{theme}", f"브랜드 로고 opacity<1 프레임: {brand_low}")
    okmsg(f"블러 0 · 7장 모두 cover(50% 20%) 꽉 참 · 로고 위치 고정 {rects[0]} · 로고 이미지 {lg['nat']} · 텍스트 '{b['text']}'")
    try:
        page.evaluate("() => { const t = document.querySelector('#toast'); if (t) t.classList.remove('on'); }")
        page.wait_for_timeout(100)
        page.screenshot(path=os.path.join(OUT, f"v35-home-{theme}.png"))
        okmsg(f"홈 스크린샷 저장: v35-home-{theme}.png")
    except Exception as ex:
        note("스크린샷 실패: " + str(ex))
    v34.measure(page, f"home-{theme}", watch, check_clip=False)


def contrast_pass(page, where, theme):
    print(f"\n=== [J] 브랜드 컬러 대비 AA ({theme}) ===")
    go(page, "#/risk-voice", 600)
    v34.contrast_check(page, f"contrast-{theme} risk", [".chip.on", ".rvq-btn.is-ok.on", ".btn.solid", ".eyebrow", ".rvq-prog-top .rvq-cnt.is-ok"])
    go(page, "#/menu", 500)
    v34.contrast_check(page, f"contrast-{theme} menu", [".ver-badge", ".tab-item.active", ".acc-title", ".acc-link-t"])
    go(page, "#/changelog", 500)
    v34.contrast_check(page, f"contrast-{theme} changelog", [".cl-ver", ".cl-hero h2", ".cl-hero p", ".cl-item-t", ".cl-old-b span"])


# ---------- [F] 390×844 다크/라이트 라우트 점검 ----------
ROUTES = ["#/", "#/menu", "#/changelog", "#/proposals", "#/proposals/p/{pid}", "#/risk-voice", "#/keeper", "#/tbm", "#/tbm/new",
          "#/tbm/p/{tbm}", "#/patrol", "#/issues", "#/handover", "#/board", "#/safety", "#/reports",
          "#/about", "#/about/org", "#/live", "#/me", "#/admin/overview", "#/admin/users"]


def sweep(page, where, watch, data):
    routes = [r.format(pid=data.get("proposal", 0), tbm=data.get("tbm", 0)) for r in ROUTES]
    routes = [r for r in routes if "/0" not in r]
    for h in routes:
        go(page, h, 520)
        v34.measure(page, f"{where} {h}", watch, check_clip=False)
    okmsg(f"{where}: 라우트 {len(routes)}개 가로 넘침 0 · 콘솔/네트워크 오류 0")


def main():
    os.makedirs(OUT, exist_ok=True)
    today = v34.kst_today()
    print(f"BASE={BASE} · OUT={OUT} · 오늘(KST)={today}")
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
            print("\n=== [0] 시드 데이터(API) ===")
            ctx_dark = browser.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2,
                                           color_scheme="dark", user_agent=v34.UA_ANDROID, is_mobile=True, has_touch=True, locale="ko-KR")
            page = ctx_dark.new_page()
            watch = v34.Watch(page)
            v34.login(page, v34.ADMIN, watch)
            data = v34.seed_data(page, today)
            run_risk(page, watch)
            run_proposals(page, data.get("proposal"))
            run_keeper(page)
            run_tbm(page)
            run_portal_scan(page)
            run_pwa(page, watch)
            run_version(page, watch)
            run_home(page, watch, "dark")
            contrast_pass(page, "다크", "dark")
            sweep(page, "390×844 다크", watch, data)
            page.screenshot(path=os.path.join(OUT, "v35-mobile-dark.png"))
            watch.drain("mobile-dark")
            ctx_dark.close()

            print("\n=== [F2] 390×844 라이트 ===")
            ctx_light = browser.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2,
                                            color_scheme="light", user_agent=v34.UA_ANDROID, is_mobile=True, has_touch=True, locale="ko-KR")
            page2 = ctx_light.new_page()
            watch2 = v34.Watch(page2)
            v34.login(page2, v34.ADMIN, watch2)
            run_risk(page2, watch2)
            run_proposals(page2, data.get("proposal"))
            run_version(page2, watch2)
            run_home(page2, watch2, "light")
            contrast_pass(page2, "라이트", "light")
            sweep(page2, "390×844 라이트", watch2, data)
            page2.screenshot(path=os.path.join(OUT, "v35-mobile-light.png"))
            watch2.drain("mobile-light")
            ctx_light.close()
            run_guest_changelog(browser)
        finally:
            browser.close()

    report = {"sw": SW, "rows": ROWS, "problems": problems}
    with open(os.path.join(OUT, "flicker-report.json"), "w", encoding="utf-8") as f:
        json.dump(report, f, ensure_ascii=False, indent=1)

    print("\n=== 요약 ===")
    tot = len(ROWS)
    bad_op = [r for r in ROWS if r["lowFrames"] > 0]
    bad_dy = [r for r in ROWS if r["maxDy"] > 0]
    print(f"  계측 스텝 {tot}개 · opacity<1 발생 {len(bad_op)}개 · scrollY 변화 {len(bad_dy)}개")
    if problems:
        print(f"문 제 {len(problems)}건:")
        for x in problems:
            print("  -", x)
        sys.exit(1)
    print("전체 통과 — v35 risk-voice·proposals·keeper·tbm 제자리 갱신 · opacity<1 0 · scrollY 튐 0 · ")
    print(f"  포털 전수 스캔 {tot}스텝 · 390×844 다크/라이트 가로 넘침 0 · 콘솔/네트워크 오류 0 · {SW}")


if __name__ == "__main__":
    main()
