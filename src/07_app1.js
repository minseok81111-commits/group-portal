<script>
"use strict";
/* ==========================================================
   시설보안 그룹 포털 — 해시 라우터 + 화면 렌더
   ========================================================== */
const $  = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const byId = id => POSTS.find(p => p.id === id);
const mem  = id => MEMBERS.find(m => m.id === id);

/* localStorage 는 이 기기에만 남는 화면 설정(테마·알림 읽음·안내 닫기)에만 사용합니다. */
function lsGet(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : v; } catch (e) { return d; } }
function lsSet(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }
function lsDel(k) { try { localStorage.removeItem(k); } catch (e) {} }

/* ---------- 서버 API 공통 처리 ---------- */
function koError(status) {
  if (status === 0) return "서버에 연결할 수 없습니다. 네트워크와 서버 상태를 확인한 뒤 다시 시도해 주세요.";
  if (status === 400) return "입력한 내용이 올바르지 않습니다.";
  if (status === 401) return "로그인이 필요합니다. 다시 로그인해 주세요.";
  if (status === 403) return "권한이 없습니다.";
  if (status === 404) return "요청한 내용을 찾을 수 없습니다.";
  if (status === 413) return "파일 용량이 너무 큽니다.";
  if (status === 423) return "계정이 잠겼습니다. 잠시 후 다시 시도해 주세요.";
  if (status >= 500) return "서버 오류가 발생했습니다. 잠시 후 다시 시도해 주세요.";
  return "요청을 처리하지 못했습니다. 다시 시도해 주세요.";
}
async function api(path, opts = {}) {
  const init = { method: opts.method || "GET", credentials: "same-origin", headers: {} };
  if (opts.body instanceof FormData) init.body = opts.body;
  else if (opts.body !== undefined) { init.headers["Content-Type"] = "application/json"; init.body = JSON.stringify(opts.body); }
  let res;
  try { res = await fetch(path, init); }
  catch (e) { const er = new Error("서버에 연결할 수 없습니다. 네트워크와 서버 상태를 확인한 뒤 다시 시도해 주세요."); er.status = 0; throw er; }
  let data = null;
  try { data = await res.json(); } catch (e) {}
  if (!res.ok) {
    const er = new Error((data && data.error) || koError(res.status));
    er.status = res.status; er.code = data && data.code; er.data = data;
    if (res.status === 401 && path !== "/api/login") onSessionExpired();
    throw er;
  }
  return data || {};
}
async function refreshBootstrap() {
  const d = await api("/api/bootstrap");
  applyBootstrap(d);
  try {
    const nd = $("#notifDrop"); if (nd) nd.innerHTML = notifHtml();
    updateNotifDot();
  } catch (e) {}
  return d;
}
function onSessionExpired() {
  if (!state.authed && !AUTH.user) return;
  state.authed = false; AUTH.user = null; READS = {};
  resetLiveComments();
  const err = $("#lgErr");
  if (err) { err.textContent = "세션이 만료되었습니다. 다시 로그인해 주세요."; err.classList.add("on"); }
  if (location.hash !== "#/login") location.hash = "#/login"; else render();
}
function isAdmin() { return !!(AUTH.user && (AUTH.user.role === "admin" || AUTH.user.role === "superadmin")); }
function roleLabel() { return AUTH.user ? (ROLE_LABEL[AUTH.user.role] || AUTH.user.role) : ""; }
function ensureShift(week) {
  if (SHIFT_CACHE[week]) return Promise.resolve(SHIFT_CACHE[week]);
  return api(`/api/shifts?week=${week}`).then(d => { SHIFT_CACHE[week] = d; return d; });
}
function paintUser() {
  const u = AUTH.user; if (!u) return;
  const ch = (u.name || "?").slice(0, 1);
  const tone = ROLE_TONE[u.role] || "neutral";
  const txt = (sel, v) => { const el = $(sel); if (el) el.textContent = v; };
  txt("#userAv", ch); txt("#userName", u.name);
  const rb = $("#userRole"); if (rb) { rb.textContent = roleLabel(); rb.className = "badge " + tone; }
  txt("#sideAv", ch); txt("#sideName", u.name);
  txt("#sideSub", [u.position, u.team].filter(Boolean).join(" · "));
  const to = u.memberId ? "#/about/member/" + u.memberId : "#/";
  const up = $("#userProfile"); if (up) up.setAttribute("data-to", to);
  const sw = $("#sideWho"); if (sw) sw.setAttribute("data-to", to);
}

const KIND = {
  notice: { label: "공지사항", icon: "megaphone", sub: "운영·인사·시설 공지", route: "notice",
            desc: "현장 운영 변경, 인사·복무, 시설 점검 안내를 게시합니다." },
  shift:  { label: "근무·교대", icon: "clock", sub: "편성표·인수인계·휴무", route: "shift",
            desc: "조별 편성표와 교대 인수인계 기준, 휴무·대체근무 절차를 확인합니다." },
  access: { label: "출입·순찰", icon: "walk", sub: "순찰 기록·출입 조치", route: "access",
            desc: "출입 이상, 순찰 중 발견 사항, 시설 점검 결과를 기록합니다." },
  safety: { label: "안전자료실", icon: "book", sub: "매뉴얼·서식·법령", route: "safety",
            desc: "현장 매뉴얼, 표준 서식, 안전보건 교육자료와 법령 요약을 모았습니다." },
  report: { label: "보고서", icon: "chart", sub: "주간·월간·분기 보고", route: "reports",
            desc: "주간·월간·분기 실적 보고와 점검 결과를 열람합니다." }
};
const KIND_ORDER = ["notice", "shift", "access", "safety", "report"];

const state = {
  authed: false,
  theme: lsGet("gs.theme", "dark"),
  openGroup: null,
  timers: []
};

/* ---------- 공통 조각 ---------- */
function icon(name, cls = "") { return `<svg class="ic ${cls}" aria-hidden="true"><use href="#i-${name}"/></svg>`; }
function badge(text, tone = "neutral", plain = false) { return `<span class="badge ${tone}${plain ? " plain" : ""}">${esc(text)}</span>`; }

const isOpen = p => !!p.status && !/완료/.test(p.status);

function statusTone(p) {
  if (p.state === "bad") return "bad";
  if (p.state === "warn") return "warn";
  if (p.state === "ok") return "ok";
  return "neutral";
}

function postLink(id) {
  const p = byId(id);
  if (!p) return "#/";
  return "#/" + (p.kind === "report" ? "reports" : p.kind) + "/p/" + p.id;
}
function dateShort(d) { const [y, m, dd] = d.split("-"); return `${Number(m)}/${Number(dd)}`; }
function dateFull(d) { const [y, m, dd] = d.split("-"); return `${y}.${m}.${dd}`; }
function weekday(d) { const w = ["일", "월", "화", "수", "목", "금", "토"]; return w[new Date(d + "T00:00:00").getDay()]; }
function nowParts() {
  const n = new Date();
  const p = v => String(v).padStart(2, "0");
  return { h: n.getHours(), m: n.getMinutes(), s: n.getSeconds(), hh: p(n.getHours()), mm: p(n.getMinutes()), ss: p(n.getSeconds()),
           y: n.getFullYear(), mo: p(n.getMonth() + 1), d: p(n.getDate()), w: "일월화수목금토"[n.getDay()] };
}
function toast(msg, ic = "checkc") {
  const t = $("#toast");
  t.innerHTML = `${icon(ic, "sm")}<span>${esc(msg)}</span>`;
  t.classList.add("on");
  clearTimeout(toast._t);
  toast._t = setTimeout(() => t.classList.remove("on"), 2400);
}

/* ---------- 테마 ---------- */
function applyTheme() {
  document.documentElement.setAttribute("data-theme", state.theme);
  const other = state.theme === "dark" ? "라이트" : "다크";
  const ic = state.theme === "dark" ? "sun" : "moon";
  ["#themeIcon", "#themeIcon2"].forEach(sel => { const el = $(sel); if (el) el.innerHTML = `<use href="#i-${ic}"/>`; });
  const t2 = $("#themeTxt2"); if (t2) t2.textContent = other;
  const b = $("#themeBtn"); if (b) b.setAttribute("aria-label", `${other} 모드로 전환`);
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute("content", state.theme === "dark" ? "#05080f" : "#eef1f7");
  const liq = window.__liquid; if (liq) liq.recolor();
}
function toggleTheme() {
  state.theme = state.theme === "dark" ? "light" : "dark";
  lsSet("gs.theme", state.theme);
  applyTheme();
  toast(state.theme === "dark" ? "다크 모드로 전환했습니다" : "라이트 모드로 전환했습니다", state.theme === "dark" ? "moon" : "sun");
}

/* ---------- 라우팅 ---------- */
function parseHash() {
  const raw = (location.hash || "#/").replace(/^#/, "");
  const [path, qs] = raw.split("?");
  const segs = path.split("/").filter(Boolean);
  return { segs, q: new URLSearchParams(qs || "") };
}
function go(to) {
  if (location.hash === to) { render(); return; }
  location.hash = to;
}
function back() {
  if (history.length > 1) history.back(); else go("#/");
}

function render() {
  state.timers.forEach(t => clearInterval(t)); state.timers = [];
  const { segs, q } = parseHash();
  const first = segs[0] || "";

  if (first === "login" || !state.authed) { showLogin(); return; }
  $("#login").hidden = true; $("#app").hidden = false;

  paintUser();
  renderNav();
  const view = $("#view");

  if (!first) view.innerHTML = pageDashboard();
  else if (first === "live") view.innerHTML = pageLive();
  else if (first === "search") view.innerHTML = pageSearch();
  else if (first === "write") view.innerHTML = pageCompose(segs, q);
  else if (first === "about") {
    if (segs[1] === "member" && segs[2]) view.innerHTML = pageMember(segs[2]);
    else if (segs[1] === "org") view.innerHTML = pageOrg();
    else view.innerHTML = pageCategory("about");
  } else if (KIND[first] || first === "reports") {
    const kind = first === "reports" ? "report" : first;
    if (segs[1] === "list") view.innerHTML = pageList(kind);
    else if (segs[1] === "p" && segs[2]) view.innerHTML = pageDetail(kind, segs[2]);
    else if (first === "shift" && segs[1] === "table") view.innerHTML = pageShiftTable();
    else view.innerHTML = pageCategory(kind);
  } else view.innerHTML = page404();

  renderCrumb(segs);
  hydrate(segs);
  window.scrollTo(0, 0);
  view.focus({ preventScroll: true });
}

/* ---------- 사이드 내비 ---------- */
function counts(kind) { return POSTS.filter(p => p.kind === kind).length; }
function subCats(kind) {
  const map = {};
  POSTS.filter(p => p.kind === kind).forEach(p => { map[p.cat] = (map[p.cat] || 0) + 1; });
  return Object.keys(map).map(k => ({ cat: k, n: map[k] }));
}

function renderNav() {
  const { segs } = parseHash();
  const cur = segs[0] || "";
  const curKind = cur === "reports" ? "report" : cur;
  const inAbout = cur === "about";
  let html = `<div class="side-label">개요</div>
    <a class="nav-item ${!cur ? "active" : ""}" href="#/" data-act="go" data-to="#/">
      ${icon("grid")}<span>대시보드</span><span class="cnt">D-4</span></a>
    <a class="nav-item ${cur === "live" ? "active" : ""}" href="#/live" data-act="go" data-to="#/live">
      ${icon("chat")}<span>실시간 현장 톡</span><span class="cnt" id="navLiveCnt">LIVE</span></a>`;
  html += `<div class="side-label">업무</div>`;
  KIND_ORDER.forEach(k => {
    const kd = KIND[k];
    const active = curKind === k;
    const open = active || state.openGroup === k;
    const subs = subCats(k);
    html += `<a class="nav-item ${active ? "active" : ""}" href="#/${kd.route}" data-act="go" data-to="#/${kd.route}" aria-expanded="${open}">
        ${icon(kd.icon)}<span>${kd.label}</span><span class="cnt">${counts(k)}</span>
        <button class="chev" data-act="group" data-k="${k}" aria-label="${kd.label} 하위 메뉴">${icon("chev", "sm")}</button>
      </a>
      <div class="subwrap ${open ? "open" : ""}">
        <a class="sub ${curKind === k && segs[1] === "list" && !segs[2] ? "active" : ""}" href="#/${kd.route}/list">전체 목록 <span class="k">${counts(k)}</span></a>
        ${subs.slice(0, 4).map(s => `<a class="sub ${state.subcat === k + ":" + s.cat ? "active" : ""}" href="#/${kd.route}/list?cat=${encodeURIComponent(s.cat)}">${esc(s.cat)} <span class="k">${s.n}</span></a>`).join("")}
        ${k === "shift" ? `<a class="sub ${segs[1] === "table" ? "active" : ""}" href="#/shift/table">주간 근무표 <span class="k">표</span></a>` : ""}
        ${k === "notice" ? `<a class="sub" href="#/notice/list?pin=1">중요 공지 <span class="k">${POSTS.filter(p => p.kind === "notice" && p.pinned).length}</span></a>` : ""}
      </div>`;
  });
  html += `<div class="side-label">조직</div>
    <a class="nav-item ${inAbout && !segs[1] ? "active" : ""}" href="#/about" data-act="go" data-to="#/about">
      ${icon("users")}<span>그룹소개</span><span class="cnt">${MEMBERS.length}</span></a>
    <div class="subwrap ${inAbout ? "open" : ""}">
      <a class="sub ${segs[1] === "member" ? "active" : ""}" href="#/about">구성원 <span class="k">${MEMBERS.length}</span></a>
      <a class="sub ${segs[1] === "org" ? "active" : ""}" href="#/about/org">조직·교대 체계</a>
    </div>`;
  const nav = $("#nav"); if (nav) nav.innerHTML = html;
}

/* ---------- 브레드크럼 ---------- */
function renderCrumb(segs) {
  const el = $("#crumb"); if (!el) return;
  const parts = [{ t: "홈", to: "#/" }];
  const first = segs[0] || "";
  if (!first) parts.push({ t: "대시보드" });
  else if (first === "live") parts.push({ t: "실시간 현장 톡" });
  else if (first === "search") parts.push({ t: "통합 검색" });
  else if (first === "write") parts.push({ t: "글쓰기" });
  else if (first === "about") {
    parts.push({ t: "그룹소개", to: "#/about" });
    if (segs[1] === "member") parts.push({ t: mem(segs[2]) ? mem(segs[2]).name : "구성원" });
    else if (segs[1] === "org") parts.push({ t: "조직·교대 체계" });
  } else {
    const kind = first === "reports" ? "report" : first;
    const kd = KIND[kind];
    if (!kd) { parts.push({ t: "페이지 없음" }); }
    else {
      parts.push({ t: kd.label, to: "#/" + kd.route });
      if (segs[1] === "list") parts.push({ t: "목록" });
      else if (segs[1] === "table") parts.push({ t: "주간 근무표" });
      else if (segs[1] === "p") { const p = byId(segs[2]); parts.push({ t: p ? p.title : "문서" }); }
    }
  }
  el.innerHTML = parts.map((p, i) => {
    const last = i === parts.length - 1;
    const inner = last ? `<span class="now">${esc(p.t)}</span>` : `<a href="${p.to}">${esc(p.t)}</a>`;
    return (i ? `<span class="sep">${icon("chev", "sm")}</span>` : "") + inner;
  }).join("");
}

/* ---------- 대시보드 ---------- */
function pageDashboard() {
  const n = nowParts();
  const hour = n.h;
  const greet = hour < 5 ? "야간 근무 수고 많습니다" : hour < 11 ? "좋은 아침입니다" : hour < 18 ? "좋은 오후입니다" : "좋은 저녁입니다";
  const shift = (hour >= 7 && hour < 19) ? "day" : "night";
  const patrolDone = PATROL_ZONES.reduce((a, z) => a + z.done, 0);
  const patrolTotal = PATROL_ZONES.reduce((a, z) => a + z.total, 0);
  const patrolPct = patrolTotal ? Math.round(patrolDone / patrolTotal * 100) : 0;
  const risk = POSTS.filter(p => p.kind === "access" && isOpen(p));
  const notices = POSTS.filter(p => p.kind === "notice").slice(0, 4);
  const gateOk = GATES.filter(g => g.state === "ok").length;
  const gateWarn = GATES.filter(g => g.state === "warn").length;
  const gateBad = GATES.filter(g => g.state === "bad").length;
  const dayCrew = MEMBERS.filter(m => m.team === "주간조").length;
  const nightCrew = MEMBERS.filter(m => m.team === "야간조").length;
  const todayStr = `${n.y}-${n.mo}-${n.d}`;
  const todayDocs = POSTS.filter(p => p.date === todayStr).length;

  const vitals = [
    { href: "#/access/list?cat=순찰", tone: "cyan", icon: "walk", lab: "오늘 순찰 완료율",
      val: patrolPct, unit: "%", sub: `${patrolDone}/${patrolTotal} 지점 완료 · ${Math.max(0, patrolTotal - patrolDone)}지점 남음`,
      bar: patrolPct },
    { href: "#/access/list?cat=순찰", tone: "rose", icon: "alert", lab: "미종결 위험요인",
      val: risk.length, unit: "건", sub: `오늘 등록 문서 ${todayDocs}건 · 4분기 조치율 74%` },
    { href: "#/access/list?cat=점검", tone: "mint", icon: "door", lab: "운영 게이트",
      val: GATES.length, unit: "곳", sub: `정상 ${gateOk} · 주의 ${gateWarn} · 점검 ${gateBad}` },
    { href: "#/about", tone: "amber", icon: "users", lab: "그룹 구성원",
      val: MEMBERS.length, unit: "명", sub: `주간조 ${dayCrew} · 야간조 ${nightCrew}` }
  ];

  const kpis = [
    { lab: "금주 출입 인원", icon: "users", v: "12,480", u: "명", d: "+3.2%", tone: "up", arrow: "up", sub: "전주 12,092명", spark: [8, 9, 8.6, 9.4, 9.1, 10.2, 10.8, 12.5] },
    { lab: "순찰 준수율", icon: "walk", v: "96.4", u: "%", d: "+1.1%p", tone: "up", arrow: "up", sub: "목표 95% · 66/68 지점", spark: [93, 94, 92, 95, 94, 96, 95, 96.4] },
    { lab: "위험요인 보고", icon: "alert", v: "4", u: "건", d: "-2", tone: "flat", arrow: "down", sub: "미종결 2건 · 조치 3건", spark: [7, 6, 8, 5, 6, 4, 5, 4] },
    { lab: "평균 초동 대응", icon: "clock", v: "4:12", u: "", d: "-0:38", tone: "up", arrow: "down", sub: "목표 5분 이내", spark: [5.6, 5.2, 5.4, 4.9, 5.0, 4.6, 4.4, 4.2] }
  ];

  const catCards = [
    { k: "notice", tone: "amber", icon: "megaphone" },
    { k: "shift", tone: "cyan", icon: "clock" },
    { k: "access", tone: "violet", icon: "walk" },
    { k: "safety", tone: "mint", icon: "book" }
  ];

  const showHint = lsGet("gs.hint.dash", "") !== "1";
  const meName = AUTH.user ? AUTH.user.name : "사용자";

  return `<div class="page">
    <section class="brand-hero" aria-label="휴먼TSS 시설보안그룹 배너">
      <div class="hero-media">
        <!-- [사진 교체 슬롯] 실제 팀·현장 사진으로 바꾸려면 이 img 의 src 만 바꾸면 됩니다.
             예: public/images/hero-3d-team.jpg (또는 png) 를 넣고 src="images/hero-3d-team.jpg" -->
        <img class="hero-img" id="heroPhoto" src="images/hero-3d-team.png" onerror="this.onerror=null;this.src='assets/hero-team.svg'"
          alt="다크 네이비 정장과 흰 셔츠, 명찰을 착용한 시설보안 근무자 3명이 스피드게이트와 검색대가 있는 로비에 서 있는 모습"
          loading="eager" decoding="async">
        <div class="hero-scrim"></div>
      </div>
      <div class="hero-inner">
        <div class="hero-kicker">${icon("shieldc", "sm")}HUMAN TSS · 시설보안그룹</div>
        <h2>${esc(CFG.group)}<br><span class="hero-subline">${esc(greet)}, ${esc(meName)} 님.</span></h2>
        <p class="hero-lead">${esc(CFG.site)}의 게이트와 순찰 현황을 한눈에 확인하고, 오늘의 공지와 근무 정보를 이어서 보세요.</p>
        <div class="hero-actions">
          <a class="btn solid" href="#/notice">${icon("megaphone", "sm")}오늘 근무·공지 보기</a>
          <a class="btn ghost" href="#/access/list?cat=순찰">${icon("walk", "sm")}순찰·출입 기록</a>
        </div>
        <div class="hero-meta">
          <span>${n.mo}월 ${n.d}일 (${n.w})</span>
          <span class="hm-sep"></span>
          <span class="mono" id="dashClock">${n.hh}:${n.mm}<small>:${n.ss}</small></span>
          <span class="hm-sep"></span>
          ${badge(shift === "day" ? "주간조 근무 중" : "야간조 근무 중", "ok")}
          <span class="live"><i></i>실시간</span>
        </div>
      </div>
    </section>

    <section class="stat-band" aria-label="오늘 핵심 현황">
      ${vitals.map(v => `<a class="card vital" href="${v.href}">
        <span class="v-top"><span class="v-ic ${v.tone}">${icon(v.icon)}</span><span class="v-lab">${esc(v.lab)}</span><span class="v-go">${icon("chev", "sm")}</span></span>
        <b class="v-val">${v.val}<small>${esc(v.unit)}</small></b>
        ${v.bar != null ? `<span class="v-bar"><i style="width:${v.bar}%"></i></span>` : ""}
        <span class="v-sub">${esc(v.sub)}</span>
      </a>`).join("")}
    </section>

    <div class="sec-head">
      <div><h3>실시간 현장 톡</h3><p>휴대폰·PC 어디서 입력해도 다른 기기에 2.5초 안에 나타납니다.</p></div>
      <a class="sec-more" href="#/live">크게 보기 ${icon("chev", "sm")}</a>
    </div>
    ${liveCardHtml({ compact: true })}

    <div class="sec-head">
      <div><h3>오늘 근무와 순찰</h3><p>${esc(CFG.site)} · ${n.mo}월 ${n.d}일 (${n.w}) 기준</p></div>
      <span class="live"><i></i>실시간</span>
    </div>
    <div class="dash-row two">
      <div class="card">
        <div class="card-h">${icon("clock", "sm")}<h3>오늘 근무 현황</h3>
          <a class="more" href="#/shift/table">근무표 ${icon("chev", "sm")}</a></div>
        <div class="card-b">
          <div class="shiftbox">
            <div class="sb${shift === "day" ? " now" : ""}">
              <div class="k">${icon("sun", "sm")}주간조 ${shift === "day" ? "· 현재" : ""}</div>
              <div class="tt">07:00 – 19:00</div>
              <div class="pp">6명 · 조장 최민아</div>
              <div class="bar"><i id="dayBar" style="width:${shift === "day" ? Math.round(((hour - 7) * 60 + n.m) / 720 * 100) : 100}%"></i></div>
              <span class="pct" id="dayPct">${shift === "day" ? "진행 중" : "종료"}</span>
            </div>
            <div class="shift-mid">
              <div class="cd" id="shiftRemain">--:--</div>
              <div class="lb">다음 교대</div>
            </div>
            <div class="sb${shift === "night" ? " now" : ""}">
              <div class="k">${icon("moon", "sm")}야간조 ${shift === "night" ? "· 현재" : ""}</div>
              <div class="tt">19:00 – 07:00</div>
              <div class="pp">5명 · 조장 오세라</div>
              <div class="bar cyan"><i id="nightBar" style="width:${shift === "night" ? Math.round((((hour >= 19 ? hour - 19 : hour + 5) * 60) + n.m) / 720 * 100) : 0}%"></i></div>
              <span class="pct" id="nightPct">${shift === "night" ? "진행 중" : "대기"}</span>
            </div>
          </div>
          <div class="row" style="margin-top:13px;gap:8px">
            ${badge("G1 검색대 3인 배치", "info")}${badge("연말 특별경계 D-4", "warn")}${badge("단말기 교체 12/19", "neutral")}
          </div>
        </div>
      </div>

      <div class="card">
        <div class="card-h">${icon("walk", "sm")}<h3>오늘 순찰 완료율</h3>
          <a class="more" href="#/access/list?cat=순찰">기록 ${icon("chev", "sm")}</a></div>
        <div class="card-b">
          <div class="ringwrap">
            ${ring(patrolPct, "완료", "지점")}
            <div style="flex:1;min-width:0">
              ${PATROL_ZONES.map(z => `<div class="bar-row"><span class="nm">${esc(z.name.split(" · ")[0] + " " + (z.name.split(" · ")[1] || ""))}</span>
                 <span class="bar ${z.done === z.total ? "ok" : ""}"><i style="width:${z.done / z.total * 100}%"></i></span>
                 <span class="pc">${z.done}/${z.total}</span></div>`).join("")}
            </div>
          </div>
        </div>
        <div class="card-f"><span>4구역 단말기 교체로 일부 지점 미완료</span><span class="mono">${patrolDone}/${patrolTotal}</span></div>
      </div>
    </div>

    <div class="card" style="margin-top:16px">
      <div class="card-h">${icon("door", "sm")}<h3>게이트별 운영 상태</h3>
        <span class="hd-badges">${badge(`정상 ${gateOk}`, "ok")}${badge(`주의 ${gateWarn}`, "warn")}${badge(`점검 ${gateBad}`, "bad")}</span>
        <a class="more" href="#/access/list?cat=점검">출입 기록 ${icon("chev", "sm")}</a></div>
      <div class="card-b">
        <div class="gate-grid">
          ${GATES.map(g => `<a class="tile" href="#/access/p/${g.id === "G6" ? "a10" : g.id === "G2" ? "a03" : g.id === "G4" ? "a05" : "a02"}">
            <span class="strip" style="background:${g.state === "ok" ? "var(--ok)" : g.state === "warn" ? "var(--warn)" : "var(--bad)"}"></span>
            <div class="t-h"><span class="g">${esc(g.name)}<small>${g.id}</small></span>${badge(g.state === "ok" ? "정상" : g.state === "warn" ? "주의" : "점검", g.state)}</div>
            <div class="n mono">${g.pass ? g.pass.toLocaleString() : "—"}<small>${g.pass ? "명" : ""}</small></div>
            <div class="t-f"><span>${esc(g.note)}</span><span>${esc(g.crew)}</span></div>
          </a>`).join("")}
        </div>
      </div>
    </div>

    <div class="sec-head">
      <div><h3>업무 카테고리</h3><p>현장에서 자주 찾는 메뉴를 바로 열어 보세요.</p></div>
      <a class="sec-more" href="#/notice/list">전체 문서 ${icon("chev", "sm")}</a>
    </div>
    <div class="cat-grid">
      ${catCards.map(c => {
        const kd = KIND[c.k];
        const latest = POSTS.find(p => p.kind === c.k);
        return `<a class="cat-card t-${c.tone}" href="#/${kd.route}">
          <div class="cc-visual" aria-hidden="true">
            <span class="cc-orb"></span>
            <svg class="cc-rings" viewBox="0 0 240 120" fill="none" preserveAspectRatio="none">
              <circle cx="206" cy="14" r="58"/><circle cx="206" cy="14" r="92"/>
              <path d="M-10 104 C56 74 128 118 250 76"/>
            </svg>
            <span class="cc-icon">${icon(c.icon, "lg")}</span>
            <span class="cc-count"><b>${counts(c.k)}</b>건</span>
          </div>
          <div class="cc-body">
            <h3>${esc(kd.label)}</h3>
            <p>${esc(kd.sub)}</p>
            <span class="cc-latest">${latest ? "최근 · " + esc(latest.title) : "등록된 문서가 없습니다"}</span>
            <span class="cc-link">바로가기 ${icon("chev", "sm")}</span>
          </div>
        </a>`;
      }).join("")}
    </div>

    <div class="sec-head">
      <div><h3>공지와 일정</h3><p>새로 올라온 공지와 이어지는 근무 일정을 확인하세요.</p></div>
      <a class="sec-more" href="#/notice/list">공지 전체 ${counts("notice")}건 ${icon("chev", "sm")}</a>
    </div>
    <div class="dash-row wide">
      <div class="card home-card">
        <div class="card-h">${icon("megaphone", "sm")}<h3>최근 공지</h3><a class="more" href="#/notice/list">전체 ${counts("notice")}건 ${icon("chev", "sm")}</a></div>
        <div class="card-b" style="padding:6px 0 8px">
          <div class="list">
            ${notices.map(p => `<a class="li" href="#/notice/p/${p.id}">
              <span class="body"><span class="ttl">${p.pinned ? badge("중요", "pin") : ""}${esc(p.title)}</span>
                <span class="meta"><span>${esc(mem(p.author) ? mem(p.author).name : "운영")}</span><span class="sep">·</span><span>${dateShort(p.date)}</span><span class="sep">·</span><span>조회 ${p.views}</span></span></span>
              ${icon("chev", "sm")}</a>`).join("")}
          </div>
        </div>
      </div>
      <div class="card home-card">
        <div class="card-h">${icon("cal", "sm")}<h3>다가오는 일정</h3><a class="more" href="#/shift/list">근무·교대 ${icon("chev", "sm")}</a></div>
        <div class="card-b" style="padding:6px 0 8px">
          ${SCHEDULE.slice(0, 5).map(s => `<a class="sch" href="${postLink(s.rel)}">
            <span class="dt ${s.hot ? "hot" : ""}"><b>${s.d}</b><span>${s.m}월</span></span>
            <span class="b"><span class="t">${esc(s.t)}</span><span class="m">${esc(s.time)} · ${esc(s.who)}</span></span>
            ${icon("chev", "sm")}</a>`).join("")}
        </div>
      </div>
    </div>

    <div class="sec-head">
      <div><h3>이번 주 운영 지표</h3><p>출입·순찰·위험요인·초동 대응을 한 주 흐름으로 봅니다.</p></div>
    </div>
    <div class="dash-row four keep2">
      ${kpis.map(k => `<div class="card kpi">
        <div class="lab">${icon(k.icon, "sm")}${esc(k.lab)}</div>
        <div class="val">${k.v}${k.u ? `<span class="u">${k.u}</span>` : ""}</div>
        <div class="sub"><span class="delta ${k.tone}">${icon(k.arrow, "sm")}${esc(k.d)}</span>${esc(k.sub)}</div>
        ${sparkline(k.spark)}
      </div>`).join("")}
    </div>

    <div class="sec-head">
      <div><h3>현황 분석</h3><p>출입 유형과 요일별 순찰, 미종결 위험요인을 함께 봅니다.</p></div>
    </div>
    <div class="dash-row three">
      <div class="card">
        <div class="card-h">${icon("users", "sm")}<h3>출입 유형 비중</h3></div>
        <div class="card-b" style="display:flex;gap:16px;align-items:center;flex-wrap:wrap">
          ${donut(ACCESS_MIX, "12,480", "금주 총 출입")}
        </div>
        <div class="card-f"><span>임직원 비중 전주 대비 +1.4%p</span><span class="mono">7일</span></div>
      </div>
      <div class="card">
        <div class="card-h">${icon("chart", "sm")}<h3>요일별 순찰 완료</h3>
          <a class="more" href="#/reports/p/r03">품질 점검 ${icon("chev", "sm")}</a></div>
        <div class="card-b">
          <div class="bars">
            ${WEEK_PATROL.map(w => `<div class="col ${w.today ? "today" : ""}">
              <div class="track" style="--h:${Math.round(w.v / 44 * 100)}%"><div class="fill"></div></div>
              <div class="x">${w.d}</div></div>`).join("")}
          </div>
        </div>
        <div class="card-f"><span>금주 누적 257건 · 일평균 36.7건</span><span class="mono">${badge("오늘 42", "info")}</span></div>
      </div>
      <div class="card">
        <div class="card-h">${icon("alert", "sm")}<h3>미종결 위험요인</h3>
          <a class="more" href="#/access/list?cat=순찰">전체 ${icon("chev", "sm")}</a></div>
        <div class="card-b" style="padding-top:12px">
          ${risk.map(p => `<a class="rel" href="#/access/p/${p.id}">
            <div class="rt">${esc(p.title)}</div>
            <div class="rm">${esc(p.status)} · ${esc(p.place)} · ${dateShort(p.date)}</div></a>`).join("")}
        </div>
        <div class="card-f"><span>4분기 조치율 74%</span><span class="mono">목표 100%</span></div>
      </div>
    </div>

    ${showHint ? `<div class="hintbar" id="hintBar">
      ${icon("info", "sm")}
      <span><b>둘러보기</b> 업무 카테고리 카드를 누르거나 왼쪽 메뉴에서 목록 → 상세로 들어가 보세요. 뒤로가기, 통합 검색(<span class="mono">/</span>), 다크·라이트 전환이 모두 동작합니다.</span>
      <button data-act="hideHint" aria-label="안내 닫기">${icon("x", "sm")}</button>
    </div>` : ""}
  </div>`;
}

function sparkline(vals) {
  const w = 66, h = 26, max = Math.max(...vals), min = Math.min(...vals);
  const pts = vals.map((v, i) => [i / (vals.length - 1) * w, h - ((v - min) / (max - min || 1)) * (h - 4) - 2]);
  const d = pts.map((p, i) => (i ? "L" : "M") + p[0].toFixed(1) + " " + p[1].toFixed(1)).join(" ");
  return `<svg class="spark" viewBox="0 0 ${w} ${h}" fill="none" aria-hidden="true">
    <path d="${d}" stroke="var(--amber)" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" opacity=".85"/>
    <circle cx="${pts[pts.length - 1][0]}" cy="${pts[pts.length - 1][1]}" r="2" fill="var(--amber)"/></svg>`;
}
function ring(pct, label, unit) {
  const r = 56, C = 2 * Math.PI * r;
  const off = C * (1 - pct / 100);
  return `<div class="ring">
    <svg viewBox="0 0 132 132" width="132" height="132">
      <circle class="trk" cx="66" cy="66" r="${r}" fill="none" stroke-width="9"/>
      <circle class="val-arc" cx="66" cy="66" r="${r}" fill="none" stroke-width="9"
        stroke-dasharray="${C.toFixed(1)}" stroke-dashoffset="${off.toFixed(1)}"/>
    </svg>
    <div class="ctr"><b>${pct}%</b><span>${esc(label)} ${esc(unit || "")}</span></div>
  </div>`;
}
function donut(data, center, label) {
  const r = 54, C = 2 * Math.PI * r;
  let acc = 0;
  const segs = data.map(d => {
    const len = C * d.v / 100;
    const s = `<circle cx="75" cy="75" r="${r}" fill="none" stroke="${d.c}" stroke-width="15"
      stroke-dasharray="${len.toFixed(1)} ${(C - len).toFixed(1)}" stroke-dashoffset="${(-acc).toFixed(1)}" stroke-linecap="butt"/>`;
    acc += len; return s;
  }).join("");
  return `<div class="donutwrap" style="display:flex;gap:16px;align-items:center;flex-wrap:wrap;width:100%">
    <div class="donut">
      <svg viewBox="0 0 150 150" width="150" height="150">${segs}</svg>
      <div class="ctr"><b>${esc(center)}</b><span>${esc(label)}</span></div>
    </div>
    <div class="legend">
      ${data.map(d => `<div><i style="background:${d.c}"></i><span>${esc(d.name)}</span><b>${d.v}%</b></div>`).join("")}
    </div>
  </div>`;
}
