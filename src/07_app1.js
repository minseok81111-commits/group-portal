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
  // 저장·처리에 성공하면 할 일과 알림 숫자를 다시 센다(로그인·로그아웃·알림 읽음은 제외).
  if (init.method !== "GET" && !/^\/api\/(login|logout|notifications\/)/.test(path)) bumpInbox();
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
  draftFlush();   // 쓰던 내용은 지우지 않고 이 기기에 남겨 둔다 — 다시 로그인하면 이어서 쓸 수 있다.
  state.authed = false; AUTH.user = null; READS = {};
  resetInbox();
  resetLiveComments();
  ISSUES = []; INSPECTIONS = [];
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
  paintDate();
  const up = $("#userProfile"); if (up) up.setAttribute("data-to", "#/me");
}
/* 상단바의 날짜. 휴대폰 폭에서도 근무지 이름이 잘리지 않게 짧게 쓰고, 앱을 켜 둔 채 자정이 지나면 다시 그린다. */
function paintDate() {
  const el = $("#abDate"), n = nowParts();
  if (el) el.textContent = `${n.mo}/${n.d} (${n.w}) ${CFG.site}`;
}

/* 초기 비밀번호(사번)로 로그인한 계정에 상단 배너를 띄운다. 본인이 새 비밀번호로 바꾸면 사라진다. */
function updatePwBanner() {
  const el = $("#pwBanner");
  if (!el) return;
  const u = AUTH.user;
  const show = !!(u && u.mustChangePassword && state.authed);
  el.hidden = !show;
  if (!show) { el.innerHTML = ""; return; }
  const onMe = (parseHash().segs[0] || "") === "me";
  el.innerHTML = `<span class="pw-ic">${icon("lock", "sm")}</span>
    <span class="pw-txt">초기 비밀번호(사번)로 로그인하셨습니다. 보안을 위해 새 비밀번호로 변경해 주세요.</span>
    ${onMe ? "" : `<a class="btn solid sm" href="#/me">비밀번호 변경</a>`}`;
}

const KIND = {
  notice: { label: "공지사항", icon: "megaphone", sub: "운영·인사·시설 공지", route: "notice",
            desc: "현장 운영 변경, 인사·복무, 시설 점검 안내를 게시합니다." },
  shift:  { label: "근무·교대", icon: "clock", sub: "편성표·인수인계·휴무", route: "shift",
            desc: "조별 편성표와 교대 인수인계 기준, 휴무·대체근무 절차를 확인합니다." },
  access: { label: "출입·순찰", icon: "walk", sub: "순찰 기록·출입 조치", route: "access",
            desc: "출입 이상, 순찰 중 발견 사항, 시설 점검 결과를 기록합니다." },
  safety: { label: "안전자료실", icon: "book", sub: "보안장비·검색 · SOP·매뉴얼 · 비상·안전수칙 · 교육·체크리스트", route: "safety",
            desc: "현장에서 바로 쓰는 보안장비 점검, 출입 검색·CS 응대 표준, 비상 대응 수칙, TBM·위험성평가 체크리스트를 모았습니다." },
  report: { label: "보고서", icon: "chart", sub: "주간·월간·분기 보고", route: "reports",
            desc: "주간·월간·분기 실적 보고와 점검 결과를 열람합니다." }
};
const KIND_ORDER = ["notice", "shift", "access", "safety", "report"];

/* ---------- 화면 테마 (htss-theme: system | light | dark) ---------- */
const THEME_KEY = "htss-theme";
function themePrefInit() {
  const v = lsGet(THEME_KEY, "");
  if (v === "light" || v === "dark" || v === "system") return v;
  const old = lsGet("gs.theme", "");           // 이전 버전의 다크/라이트 토글 값을 이어받는다.
  return (old === "light" || old === "dark") ? old : "system";
}
function systemDark() {
  try { return !!(window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches); } catch (e) { return false; }
}
function resolveTheme(pref) { return pref === "system" ? (systemDark() ? "dark" : "light") : pref; }

const state = {
  authed: false,
  booting: true,       // 앱 첫 진입: /api/me(세션 확인)가 끝날 때까지 스플래시만 보여 준다
  themePref: themePrefInit(),
  theme: resolveTheme(themePrefInit()),
  openGroup: null,
  openAcc: null,
  accRoute: null,
  heroTimer: null,
  heroFadeTimer: null,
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
// 올해 날짜는 12/29, 다른 해 날짜는 헷갈리지 않게 2025.12.29 로 쓴다.
function dateShort(d) { const [y, m, dd] = d.split("-"); return y === kstTodayStr().slice(0, 4) ? `${m}/${dd}` : `${y}.${m}.${dd}`; }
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

/* ==========================================================
   홈 화면(바탕화면) 앱 설치 — 정식 PWA
   · beforeinstallprompt 가 오면 그 프롬프트를 그대로 띄운다.
   · iOS(사파리)·삼성인터넷·이미 설치된 경우는 "메뉴 → 홈 화면에 추가" 안내 시트.
   ========================================================== */
const PWA = { deferred: null, installed: false, prompting: false };

function isStandalone() {
  try {
    if (window.matchMedia && window.matchMedia("(display-mode: standalone)").matches) return true;
    if (window.navigator && window.navigator.standalone === true) return true;
  } catch (e) {}
  return false;
}
function isInAppBrowser(ua) {
  // 카카오톡·네이버·인스타그램·페이스북·라인·다음앱 등 인앱 웹뷰는 UA 에 Chrome/ 을 포함하므로 먼저 걸러낸다.
  return /KAKAOTALK|NAVER\(in-app\)|Instagram|FB_IAB|FBAN|FBAV|Line\/|DaumApps|EverytimeApp|Snapchat|TikTok/i.test(ua);
}
function pwaPlatform() {
  const ua = String((window.navigator && window.navigator.userAgent) || "");
  if (isInAppBrowser(ua)) return "inapp";
  if (/iPhone|iPad|iPod/i.test(ua)) {
    return /CriOS|FxiOS|EdgiOS|Whale/i.test(ua) ? "ios-other" : "ios-safari";
  }
  if (/SamsungBrowser/i.test(ua)) return "samsung";
  if (/Android/i.test(ua)) return /Chrome/i.test(ua) ? "android-chrome" : "android-other";
  if (/Edg\//i.test(ua)) return "edge";
  if (/Chrome\//i.test(ua)) return "desktop-chrome";
  return "other";
}
function installCtaHtml() {
  if (isStandalone()) {
    return `<div class="install-cta installed">
      <span class="icta-ic" aria-hidden="true">${icon("checkc")}</span>
      <div class="icta-b"><span class="icta-t">앱으로 실행 중입니다</span><span class="icta-s">홈 화면 아이콘으로 열린 상태입니다. 주소창 없이 전체 화면으로 동작합니다.</span></div>
    </div>`;
  }
  return `<div class="install-cta">
    <span class="icta-ic" aria-hidden="true">${icon("download")}</span>
    <div class="icta-b"><span class="icta-t">홈 화면에 앱 추가</span><span class="icta-s">${PWA.deferred ? "버튼 한 번이면 설치됩니다." : "브라우저 메뉴에서 10초면 끝납니다."}</span></div>
    <button class="btn solid sm" type="button" data-act="install">${icon("plus", "sm")}추가</button>
  </div>`;
}
function installGuideBodyHtml() {
  const p = pwaPlatform();
  const step = (no, html) => `<div class="guide-step"><span class="gs-no">${no}</span><span>${html}</span></div>`;
  let title = "브라우저 메뉴에서 홈 화면에 추가";
  let steps = "";
  let tip = "";
  if (p === "inapp") {
    title = "인앱 브라우저에서는 바로 설치할 수 없습니다";
    steps = step(1, "오른쪽 위 <b>메뉴(⋮ 또는 ⋯)</b>를 누릅니다.")
      + step(2, "<b>다른 브라우저로 열기</b> 또는 <b>브라우저에서 열기</b>를 누릅니다.")
      + step(3, "크롬(갤럭시) 또는 사파리(아이폰)에서 열린 화면에서 다시 <b>앱 추가</b>를 누릅니다.");
    tip = "카카오톡·네이버·인스타그램 같은 앱 안에서는 홈 화면 추가가 제한됩니다. 크롬·삼성 인터넷·사파리로 열어 설치해 주세요.";
  } else if (p === "ios-safari") {
    title = "아이폰 · 사파리";
    steps = step(1, `화면 아래(또는 위)의 ${icon("share", "sm")} <b>공유 버튼</b>을 누릅니다.`)
      + step(2, "목록을 내려 <b>홈 화면에 추가</b>를 누릅니다.")
      + step(3, "오른쪽 위 <b>추가</b>를 누르면 끝. 홈 화면에 <b>HS2사업팀</b> 아이콘이 생깁니다.");
    tip = "아이폰은 사파리에서만 홈 화면 추가가 됩니다. 다른 앱(카카오톡 등)에서 열었다면 사파리로 열어 주세요.";
  } else if (p === "ios-other") {
    title = "아이폰 · 사파리로 열어 주세요";
    steps = step(1, "주소를 복사합니다. (아래 주소)")
      + step(2, "<b>사파리</b>를 열고 주소를 붙여 넣습니다.")
      + step(3, "사파리 아래 <b>공유 → 홈 화면에 추가</b>를 누릅니다.");
    tip = "아이폰의 크롬·네이버앱에서는 홈 화면 추가가 제한됩니다.";
  } else if (p === "samsung") {
    title = "삼성 인터넷";
    steps = step(1, "오른쪽 아래 <b>메뉴(≡)</b>를 누릅니다.")
      + step(2, "<b>홈 화면에 추가</b>를 누릅니다.")
      + step(3, "이름을 <b>HS2사업팀</b>로 두고 <b>추가</b>를 누릅니다.");
    tip = "삼성 인터넷은 자동 설치 대신 이 메뉴로 추가합니다.";
  } else if (p === "android-chrome") {
    title = "갤럭시 · 크롬";
    steps = step(1, "오른쪽 위 <b>⋮</b> 메뉴를 누릅니다.")
      + step(2, "<b>앱 설치</b> 또는 <b>홈 화면에 추가</b>를 누릅니다.")
      + step(3, "<b>설치</b>를 누르면 홈 화면·앱 서랍에 아이콘이 생깁니다.");
    tip = "‘앱 설치’가 안 보이면 ‘홈 화면에 추가’를 누르세요. 둘 다 같은 앱입니다.";
  } else if (p === "desktop-chrome" || p === "edge") {
    title = "PC 브라우저";
    steps = step(1, "주소창 오른쪽의 <b>설치 아이콘</b>(⊕ 또는 모니터 모양)을 누릅니다.")
      + step(2, "<b>설치</b>를 누르면 바탕화면과 시작메뉴에 아이콘이 생깁니다.")
      + step(3, "아이콘이 없으면 <b>⋮ 메뉴 → 설치</b>에서 찾을 수 있습니다.");
    tip = "PC에서는 크롬·엣지 모두 설치 프로그램 없이 바로 앱처럼 쓸 수 있습니다.";
  } else {
    steps = step(1, "브라우저 메뉴를 엽니다.")
      + step(2, "<b>홈 화면에 추가</b> 또는 <b>앱 설치</b>를 찾아 누릅니다.")
      + step(3, "홈 화면에 생긴 <b>HS2사업팀</b> 아이콘으로 실행합니다.");
    tip = "메뉴에 항목이 없다면 크롬·사파리·삼성 인터넷으로 열어 주세요.";
  }
  return `<p class="sheet-p"><b>${esc(title)}</b><br>설치하면 주소창 없이 아이콘으로 바로 열립니다.</p>
    <div class="guide-steps">${steps}</div>
    <p class="guide-tip">${esc(tip)}</p>
    ${PWA.deferred ? `<p class="guide-tip">지금 쓰는 브라우저는 자동 설치를 지원합니다. 이 창을 닫고 <b>앱 추가</b> 버튼을 다시 누르면 설치 창이 뜹니다.</p>` : ""}`;
}
function openInstallGuide() {
  const body = $("#installBody");
  if (body) body.innerHTML = installGuideBodyHtml();
  const sheet = $("#installSheet");
  if (sheet) sheet.hidden = false;
}
function closeInstallGuide() { const s = $("#installSheet"); if (s) s.hidden = true; }
async function doInstall() {
  if (isStandalone()) { toast("이미 홈 화면 앱으로 실행 중입니다", "check"); return; }
  const ev = PWA.deferred;
  if (ev && typeof ev.prompt === "function") {
    if (PWA.prompting) return;
    PWA.prompting = true;
    try {
      ev.prompt();
      const choice = await ev.userChoice;
      PWA.deferred = null;
      if (choice && choice.outcome === "accepted") toast("홈 화면에 앱을 추가하고 있습니다…", "check");
      else toast("설치를 취소했습니다. 언제든 다시 누를 수 있습니다", "info");
    } catch (e) {
      PWA.deferred = null;
      openInstallGuide();
    } finally {
      PWA.prompting = false;
      refreshInstallUi();
    }
    return;
  }
  openInstallGuide();
}
/* 바탕화면(홈 화면) 아이콘 추가 10초 안내 — #/me · #/menu
   지금 기기의 브라우저에 맞는 순서를 펼쳐 보여 주고, 다른 기기 안내도 접어서 함께 둔다. */
const INSTALL_GUIDES = [
  { key: "android-chrome", title: "안드로이드 · 크롬", steps: [
    "화면 <b>오른쪽 위</b> 주소창 옆 <b>⋮(점 세 개)</b>를 누릅니다.",
    "목록에서 <b>앱 설치</b>(또는 <b>홈 화면에 추가</b>)를 누릅니다. 보통 위에서 4~5번째에 있습니다.",
    "‘<b>설치</b>’를 누르고 1~2초 기다리면 홈 화면과 앱 서랍에 <b>HS2사업팀</b> 아이콘이 생깁니다."
  ], tip: "‘앱 설치’가 안 보이면 ‘홈 화면에 추가’를 누르세요. 둘 다 같은 앱입니다." },
  { key: "samsung", title: "삼성 인터넷", steps: [
    "화면 <b>오른쪽 아래</b> <b>≡(메뉴)</b> 버튼을 누릅니다.",
    "메뉴를 <b>위로 조금 올려</b> <b>홈 화면에 추가</b>를 누릅니다.",
    "이름이 <b>HS2사업팀</b>인지 확인하고 <b>추가</b>를 누릅니다. 1초 뒤 홈 화면에 아이콘이 생깁니다."
  ], tip: "삼성 인터넷은 자동 설치 창 대신 이 메뉴로 추가합니다." },
  { key: "ios-safari", title: "아이폰 · 사파리", steps: [
    `사파리에서 포털을 연 상태에서 화면 <b>아래 가운데</b>의 ${icon("share", "sm")} <b>공유 버튼</b>을 누릅니다. 홈 버튼이 있는 아이폰은 <b>오른쪽 위</b>에 있습니다.`,
    "공유 목록을 <b>위로 올려 내린 뒤</b> <b>홈 화면에 추가</b>를 누릅니다. 목록 아래쪽에 있습니다.",
    "오른쪽 위 <b>추가</b>를 누르면 홈 화면에 <b>HS2사업팀</b> 아이콘이 생깁니다."
  ], tip: "아이폰은 사파리에서만 됩니다. 카카오톡·네이버 앱에서 열었다면 먼저 사파리로 열어 주세요." }
];
function installGuideCardHtml() {
  const p = pwaPlatform();
  const currentKey = p === "android-chrome" ? "android-chrome" : p === "samsung" ? "samsung" : p === "ios-safari" ? "ios-safari" : "";
  if (isStandalone()) {
    return `<div class="card me-card ig-card" id="installGuideCard">
      <div class="card-h"><h3>바탕화면에 앱으로 추가하기</h3><span class="more">${badge("설치됨", "ok", true)}</span></div>
      <div class="card-b"><p class="ig-lead">지금 홈 화면 아이콘(앱)으로 쓰고 있습니다.</p></div>
    </div>`;
  }
  let notice = "";
  if (p === "inapp") notice = `<p class="ig-extra">${icon("alert", "sm")}<span>지금은 앱(카카오톡·네이버 등) 안에서 열려 있습니다. 오른쪽 위 <b>메뉴(⋮ 또는 ⋯) → 브라우저에서 열기</b>로 크롬·사파리에서 다시 열어 주세요.</span></p>`;
  else if (p === "ios-other") notice = `<p class="ig-extra">${icon("alert", "sm")}<span>아이폰 크롬·네이버 앱에서는 홈 화면 추가가 제한됩니다. <b>사파리</b>로 열어 주세요.</span></p>`;
  else if (p === "desktop-chrome" || p === "edge") notice = `<p class="ig-extra is-info">${icon("info", "sm")}<span>PC에서는 주소창 오른쪽 <b>설치 아이콘</b>을 누른 뒤 <b>설치</b>를 누르면 바탕화면에 아이콘이 생깁니다.</span></p>`;
  const block = g => {
    const isCur = currentKey === g.key;
    return `<details class="ig-plat${isCur ? " on" : ""}"${isCur ? " open" : ""}>
      <summary class="ig-plat-h"><span class="ig-plat-t">${esc(g.title)}</span>${isCur ? `<span class="badge info plain ig-now">이 기기</span>` : ""}<span class="ig-chev" aria-hidden="true">${icon("chev", "sm")}</span></summary>
      <div class="ig-plat-b">
        <div class="ig-steps">${g.steps.map((s, i) => `<div class="ig-step"><span class="ig-no">${i + 1}</span><span>${s}</span></div>`).join("")}</div>
        <p class="ig-tip">${esc(g.tip)}</p>
      </div>
    </details>`;
  };
  return `<details class="fold is-card ig-card" id="installGuideCard">
    <summary><span class="mrep-t"><b>바탕화면에 앱으로 추가하기</b><span>아이콘으로 바로 엽니다. 10초면 끝납니다</span></span>${icon("chev", "sm")}</summary>
    <div class="fold-b">
      ${notice}
      <div class="ig-list">${INSTALL_GUIDES.map(block).join("")}</div>
      <button class="btn solid ig-go" type="button" data-act="install">${icon("plus", "sm")}앱으로 추가하기</button>
    </div>
  </details>`;
}
function refreshInstallUi() {
  // 설치 버튼이 있는 화면(홈·내 계정·전체메뉴)만 다시 그린다. 입력 중인 폼(순회점검·이슈)은 건드리지 않는다.
  try {
    const { segs } = parseHash();
    const first = segs[0] || "";
    if (!state.authed) return;
    if (!first || first === "me" || first === "menu") render();
  } catch (e) {}
}
if (typeof window !== "undefined" && window.addEventListener) {
  window.addEventListener("beforeinstallprompt", e => {
    try { e.preventDefault(); } catch (err) {}
    PWA.deferred = e;
    PWA.installed = false;
    refreshInstallUi();
  });
  window.addEventListener("appinstalled", () => {
    PWA.deferred = null; PWA.installed = true;
    toast("홈 화면에 앱을 추가했습니다", "check");
    refreshInstallUi();
  });
  if ("serviceWorker" in window.navigator) {
    window.addEventListener("load", () => {
      window.navigator.serviceWorker.register("/sw.js").catch(() => {});
    });
  }
}

/* ==========================================================
   메일 자동 발송 설정 상태 (GET /api/mail/status)
   ========================================================== */
const MAIL = { loaded: false, configured: false, provider: null, providerLabel: "", from: "", to: "", toSource: "", fallbackTo: "", defaultReportEmail: "minseok1004.song@humantss.com", loading: false, pending: null };
function loadMailStatus(force) {
  if (MAIL.loaded && !force) return Promise.resolve(MAIL);
  // 이미 요청이 진행 중이면 새 요청을 만들지 않고 "그 요청"을 돌려준다.
  // (예전에는 진행 중일 때 MAIL 을 즉시 반환해서, #/me 를 바로 열면 데이터가 오기 전에 다시 그려지고
  //  영원히 "확인 중…" 으로 남았다.)
  if (MAIL.loading && MAIL.pending) return MAIL.pending;
  MAIL.loading = true;
  MAIL.pending = (async () => {
    try {
      const d = await api("/api/mail/status");
      MAIL.loaded = true;
      MAIL.configured = !!d.configured;
      MAIL.provider = d.provider || null;
      MAIL.providerLabel = d.providerLabel || "";
      MAIL.from = d.from || "";
      MAIL.to = d.to || "";
      MAIL.toSource = d.toSource || "";
      MAIL.defaultReportEmail = d.defaultReportEmail || "minseok1004.song@humantss.com";
      MAIL.fallbackTo = d.fallbackTo || d.defaultReportEmail || "minseok1004.song@humantss.com";
      MAIL.envKeys = d.envKeys || {};
    } catch (e) {
      MAIL.loaded = false;
    } finally {
      MAIL.loading = false;
      MAIL.pending = null;
    }
    return MAIL;
  })();
  return MAIL.pending;
}
function mailCurrentTo() {
  return MAIL.to || MAIL.fallbackTo || MAIL.defaultReportEmail || "minseok1004.song@humantss.com";
}
function maskEmail(addr) {
  const s = String(addr || "");
  const at = s.indexOf("@");
  if (at < 1) return s;
  const local = s.slice(0, at), dom = s.slice(at + 1);
  return (local.length <= 3 ? local.slice(0, 1) + "**" : local.slice(0, 3) + "***") + "@" + dom;
}
/* 받는 주소는 관리자에게만 전체를 보여 주고, 일반 직원에게는 가려서 보여 준다. */
function mailRecipientDisplay() { return isAdmin() ? mailCurrentTo() : maskEmail(mailCurrentTo()); }
function mailToggleHtml(inputId = "inspMail") {
  return `<label class="mail-toggle">
      <span class="check"><input type="checkbox" id="${esc(inputId)}" checked><span class="box"><svg viewBox="0 0 12 12" aria-hidden="true"><path d="M2 6.5l2.5 2.5L10 3" fill="none"/></svg></span><span class="mt-ic">${icon("mail", "sm")}</span> 메일로도 전송</span>
      <span class="mt-to" title="현재 받는 이메일 주소">받는 곳: ${esc(mailRecipientDisplay())}</span>
    </label>`;
}

/* ---------- 업로드 사진 자동 축소 (긴 변 최대 1440px · JPEG quality 0.82) ----------
   현장 스마트폰 사진(4~5MB)을 올리기 직전에 브라우저에서 약 250~500KB 로 줄여
   모바일 데이터·로딩 시간·저장소 용량을 아낀다.
   · 이미지(image/*, .heic/.heif)만 대상 — PDF·문서·엑셀 등은 그대로 통과
   · GIF(움짤)와 이미 작은 사진(긴 변 maxSide 이하이고 450KB 이하)은 원본 유지
   · 변환 결과가 원본보다 커지면 원본 유지
   · Canvas 변환 실패(오래된 인앱 브라우저 등) 시 원본 그대로 폴백 업로드
   · EXIF 회전은 createImageBitmap({ imageOrientation: 'from-image' }) 또는
     <img> 디코딩(최신 브라우저 자동 회전)으로 반영한다. */
const IMG_COMPRESS_MAX_SIDE = 1440;
const IMG_COMPRESS_QUALITY = 0.82;
const IMG_COMPRESS_KEEP_BYTES = 450 * 1024;
const HEIC_RE = /\.(heic|heif)$/i;
const IMAGE_EXT_RE = /\.(jpe?g|png|gif|webp|bmp|heic|heif|avif)$/i;
function isHeicFile(f) {
  try { return !!f && (HEIC_RE.test(f.name || "") || /^image\/hei[cf]/i.test(f.type || "")); } catch (e) { return false; }
}
function isImageFile(f) {
  try {
    if (!f) return false;
    return /^image\//i.test(f.type || "") || IMAGE_EXT_RE.test(f.name || "");
  } catch (e) { return false; }
}
function isGifFile(f) {
  try { return !!f && (/^image\/gif$/i.test(f.type || "") || /\.gif$/i.test(f.name || "")); } catch (e) { return false; }
}
function loadImageElement(file) {
  return new Promise((resolve, reject) => {
    try {
      if (typeof Image === "undefined" || typeof URL === "undefined" || !URL.createObjectURL) return reject(new Error("no Image"));
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => resolve({ img, url });
      img.onerror = () => { try { URL.revokeObjectURL(url); } catch (e) {} reject(new Error("decode failed")); };
      img.src = url;
    } catch (e) { reject(e); }
  });
}
async function decodeImageForCompress(file) {
  if (typeof createImageBitmap === "function") {
    // 최신 모바일 브라우저: EXIF 회전을 반영해 디코딩한다.
    try {
      const bmp = await createImageBitmap(file, { imageOrientation: "from-image" });
      if (bmp) return { source: bmp, width: bmp.width || 0, height: bmp.height || 0, release: () => { try { if (typeof bmp.close === "function") bmp.close(); } catch (e) {} } };
    } catch (e) { /* 옵션·형식 미지원 → 아래에서 재시도 */ }
    try {
      const bmp = await createImageBitmap(file);
      if (bmp) return { source: bmp, width: bmp.width || 0, height: bmp.height || 0, release: () => { try { if (typeof bmp.close === "function") bmp.close(); } catch (e) {} } };
    } catch (e) { /* <img> 디코딩 폴백 */ }
  }
  const { img, url } = await loadImageElement(file);
  try { if (typeof img.decode === "function") await img.decode(); } catch (e) {}
  return {
    source: img,
    width: img.naturalWidth || img.width || 0,
    height: img.naturalHeight || img.height || 0,
    release: () => { try { URL.revokeObjectURL(url); } catch (e) {} }
  };
}
async function compressImageFile(file, opts = {}) {
  try {
    if (!file || !isImageFile(file)) return file;           // 비이미지(문서·PDF·엑셀 등)는 그대로 통과
    if (isGifFile(file)) return file;                        // 움짤(GIF)은 재인코딩하지 않고 원본 유지
    const maxSide = Number(opts.maxSide) > 0 ? Number(opts.maxSide) : IMG_COMPRESS_MAX_SIDE;
    const quality = (Number(opts.quality) > 0 && Number(opts.quality) <= 1) ? Number(opts.quality) : IMG_COMPRESS_QUALITY;
    const keepBytes = Number(opts.keepBytes) > 0 ? Number(opts.keepBytes) : IMG_COMPRESS_KEEP_BYTES;
    const heic = isHeicFile(file);
    const decoded = await decodeImageForCompress(file);
    try {
      const sw = decoded.width, sh = decoded.height;
      if (!sw || !sh) return file;
      const longest = Math.max(sw, sh);
      // 이미 작은 일반 사진은 다시 인코딩하지 않는다. HEIC 는 JPEG 변환만은 해 둔다.
      if (!heic && longest <= maxSide && (file.size || 0) <= keepBytes) return file;
      const scale = Math.min(1, maxSide / longest);
      const tw = Math.max(1, Math.round(sw * scale)), th = Math.max(1, Math.round(sh * scale));
      if (typeof document === "undefined") return file;
      const cv = document.createElement("canvas"); cv.width = tw; cv.height = th;
      const ctx = cv.getContext && cv.getContext("2d");
      if (!ctx) return file;
      try { ctx.fillStyle = "#ffffff"; ctx.fillRect(0, 0, tw, th); } catch (e) {} // 투명 PNG → JPEG 검은 배경 방지
      ctx.drawImage(decoded.source, 0, 0, tw, th);
      if (typeof cv.toBlob !== "function") return file;
      const blob = await new Promise(res => { try { cv.toBlob(res, "image/jpeg", quality); } catch (e) { res(null); } });
      if (!blob || !blob.size) return file;
      if ((file.size || 0) > 0 && blob.size >= file.size) return file; // 결과가 원본보다 크면 원본 유지
      const base = String(file.name || "photo").replace(/\.[^./\\]+$/, "");
      const name = (base || "photo") + ".jpg";
      try { return new File([blob], name, { type: "image/jpeg", lastModified: Date.now() }); }
      catch (e) { try { blob.name = name; } catch (e2) {} return blob; }
    } finally {
      decoded.release();
    }
  } catch (e) {
    return file; // Canvas 변환 실패 → 원본 그대로 폴백 업로드
  }
}
/* 아이폰 HEIC/HEIF 사진 → JPEG 변환(디코딩 가능한 기기에서만 · 긴 변 1440px 이하로 함께 축소) */
async function heicToJpeg(file, opts = {}) {
  if (!isHeicFile(file)) return file;
  return compressImageFile(file, { maxSide: opts.maxSide || IMG_COMPRESS_MAX_SIDE, quality: opts.quality || IMG_COMPRESS_QUALITY, keepBytes: opts.keepBytes });
}
function mailResultToast(res, savedMsg) {
  const st = res && res.mailStatus;
  if (st === "sent") return toast(`${savedMsg} · 메일 발송 완료`, "check");
  if (st === "skipped_not_configured") return toast(`${savedMsg} · 메일 미설정, 기록만 저장됨`, "info");
  if (st === "failed") return toast(`${savedMsg} · 메일 발송 실패, 기록은 저장됨`, "alert");
  return toast(savedMsg, "check");
}

/* ---------- 테마 ---------- */
function applyTheme() {
  const eff = state.theme;
  document.documentElement.setAttribute("data-theme", eff);
  const other = eff === "dark" ? "라이트" : "다크";
  const ic = eff === "dark" ? "sun" : "moon";
  ["#themeIcon", "#themeIcon2"].forEach(sel => { const el = $(sel); if (el) el.innerHTML = `<use href="#i-${ic}"/>`; });
  const t2 = $("#themeTxt2"); if (t2) t2.textContent = other;
  const b = $("#themeBtn"); if (b) b.setAttribute("aria-label", `${other} 모드로 전환`);
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute("content", eff === "dark" ? "#121C2A" : "#FFFFFF");
  const sb = document.querySelector('meta[name="apple-mobile-web-app-status-bar-style"]');
  if (sb) sb.setAttribute("content", eff === "dark" ? "black-translucent" : "default");
}
function setThemePref(pref) {
  state.themePref = (pref === "light" || pref === "dark") ? pref : "system";
  lsSet(THEME_KEY, state.themePref);
  state.theme = resolveTheme(state.themePref);
  applyTheme();
  paintThemeCard();
  toast(state.themePref === "system" ? "기기 설정에 맞춰 자동으로 전환합니다" : state.theme === "dark" ? "다크 모드로 전환했습니다" : "라이트 모드로 전환했습니다", state.theme === "dark" ? "moon" : "sun");
}
function toggleTheme() {
  setThemePref(state.theme === "dark" ? "light" : "dark");
}
function paintThemeCard() {
  const card = $("#themeCard"); if (!card) return;
  const { segs } = parseHash();
  if (segs[0] !== "me") return;
  // 테마 카드만 제자리에서 바꾼다 — #/me 전체를 다시 그리면 pageIn 애니메이션이 다시 재생되고
  // 비밀번호 변경 입력칸에 쓰던 값이 지워진다.
  const hadFocus = typeof card.contains === "function" && card.contains(document.activeElement);
  card.outerHTML = themeCardHtml();
  if (hadFocus) { const el = $("#themeCard input:checked"); if (el && el.focus) { try { el.focus({ preventScroll: true }); } catch (e) {} } }
}
try {
  const mq = window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)");
  if (mq && mq.addEventListener) mq.addEventListener("change", () => {
    if (state.themePref !== "system") return;
    state.theme = resolveTheme("system");
    applyTheme();
    paintThemeCard();
  });
} catch (e) {}

/* ---------- 라우팅 ---------- */
function parseHash() {
  const raw = (location.hash || "#/").replace(/^#/, "");
  const [path, qs] = raw.split("?");
  const segs = path.split("/").filter(Boolean);
  if (segs.length === 1 && segs[0] === "notice") segs.push("list");   // 공지사항은 목록이 첫 화면이다
  return { segs, q: new URLSearchParams(qs || "") };
}
function go(to) {
  if (location.hash === to) { render(); return; }
  location.hash = to;
}
function back() {
  if (history.length > 1) history.back(); else go("#/");
}

function showBootSplash() {
  const b = $("#bootSplash"); if (!b) return;
  if (b._hideTimer) { clearTimeout(b._hideTimer); b._hideTimer = null; }
  b.classList.remove("is-out");
  b.hidden = false;
}
/* v37: 로고 없는 스플래시(흰 배경 + 로딩 바)를 220ms 부드럽게 페이드아웃한 뒤 숨긴다. */
function hideBootSplash() {
  const off = $("#bootOff"); if (off && !off.hidden) { off.hidden = true; off.innerHTML = ""; }
  const b = $("#bootSplash"); if (!b || b.hidden) return;
  if (b._hideTimer) clearTimeout(b._hideTimer);
  const reduce = !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  b.classList.add("is-out");
  b._hideTimer = setTimeout(() => { b.hidden = true; b.classList.remove("is-out"); b._hideTimer = null; }, reduce ? 0 : 220);
}
/* 로그인 화면 전용 동작(액체 배경 rAF · 로그인 시계 interval)을 앱·동의 화면으로 넘어갈 때 멈춘다.
   세션 복원으로 앱에 바로 들어가면 showLogin()을 거치므로, 여기서 멈추지 않으면
   보이지 않는 캔버스가 계속 그려지고 시계 타이머가 남는다. */
function stopLoginChrome() {
  if (state.loginTimer != null) { clearInterval(state.loginTimer); state.loginTimer = null; }
}

function render() {
  draftFlush();
  stopHeroSlides();
  stopLiveComments();
  state.timers.forEach(t => clearInterval(t)); state.timers = [];
  const { segs, q } = parseHash();
  const first = segs[0] || "";
  // 비로그인 현장 서명(#/tbm/sign/:code · /tbm-sign/:code) — 포털 로그인으로 튕기지 않고 바로 서명 화면을 보여 준다.
  const gcode = guestSignCode(segs);
  if (gcode) { hideBootSplash(); try { document.title = "모바일 TBM 현장 서명 · 휴먼TSS 시설·안전 포털"; } catch (e) {} showGuestSign(gcode); return; }
  hideGuestSign();
  // 앱을 새로 열어 세션(/api/me)을 확인하는 동안에는 로그인 화면을 먼저 보여 주지 않는다(스플래시만).
  if (state.booting) { showBootSplash(); return; }
  hideBootSplash();
  try { document.title = titleFor(segs); } catch (e) {}
  // 홈·전체메뉴 아코디언은 화면을 옮기면 기본(모두 닫힘)으로 돌아간다.
  if (state.accRoute !== first) { state.openAcc = null; state.accRoute = first; }
  // 업데이트 이력(#/changelog)은 로그인 화면의 ver.1 배지에서도 열 수 있다(공개 안내 화면).
  if ((first === "login" || !state.authed) && first !== "changelog") { updatePwBanner(); showLogin(); return; }
  stopLoginChrome();
  // 첫 로그인(개인정보 미동의) 계정은 다른 화면으로 가기 전에 동의 카드만 보여 준다.
  if (needsPrivacyGate()) { showPrivacyGate(); return; }
  hidePrivacyGate();
  $("#login").hidden = true; $("#app").hidden = false;

  paintUser();
  updatePwBanner();
  renderNav();
  const view = $("#view");
  view.classList.toggle("is-home", !first);
  view.classList.remove("is-picking");
  // v38: 홈(#/)일 때만 .app 에 is-home-fit 을 붙여 100dvh 한 화면 자동 맞춤(다른 화면 스크롤에는 영향 0).
  const appEl = $("#app");
  if (appEl) appEl.classList.toggle("is-home-fit", !first);

  if (!first) view.innerHTML = pageHome();
  else if (first === "live") view.innerHTML = pageLive();
  else if (first === "patrol") view.innerHTML = pagePatrol();
  else if (first === "issues") view.innerHTML = pageIssues();
  else if (first === "handover") view.innerHTML = pageHandover();
  else if (first === "menu") view.innerHTML = pageMenu();
  else if (first === "changelog") view.innerHTML = pageChangelog();
  else if (first === "board") view.innerHTML = pageBoard();
  else if (first === "me") view.innerHTML = pageMe();
  else if (first === "inbox") view.innerHTML = pageInbox();
  else if (first === "duties") {
    if (!isAdmin()) view.innerHTML = page404("관리자만 볼 수 있는 화면입니다", "필요한 내용은 그룹장이나 관리자에게 문의해 주세요.");
    else if (segs[1] === "p" && segs[2]) view.innerHTML = pageDutyDetail(segs[2]);
    else if (segs[1] === "new") view.innerHTML = pageDutyNew();
    else view.innerHTML = pageDuties();
  }
  else if (first === "tbm") {
    if (segs[1] === "new") view.innerHTML = isAdmin() ? pageTbmNew() : page404("관리자만 TBM을 개설할 수 있습니다", "개설이 필요하면 그룹장이나 관리자에게 요청해 주세요.");
    else if (segs[1] === "p" && segs[2]) view.innerHTML = pageTbmDetail(segs[2]);
    else view.innerHTML = pageTbm();
  }
  else if (first === "admin") {
    if (isAdmin() && segs[1] === "overview") view.innerHTML = pageAdminOverview();
    else if (isAdmin() && segs[1] === "users") view.innerHTML = pageAdminUsers();
    else if (segs[1] === "overview") view.innerHTML = pageAdminDenied();
    else if (isAdmin()) view.innerHTML = page404();
    else view.innerHTML = page404("관리자만 볼 수 있는 화면입니다", "필요한 내용은 그룹장이나 관리자에게 문의해 주세요.");
  }
  else if (first === "search") view.innerHTML = pageSearch();
  else if (first === "write") view.innerHTML = pageCompose(segs, q);
  // 회사 소개(#/about) · 조직도(#/about/org) · 보고서·통계(#/reports)는 실제 동작 화면 — 나머지 시안 메뉴는 '준비 중' 화면.
  else if (first === "about" && segs[1] === "org") view.innerHTML = pageOrg();
  else if (first === "about" && !segs[1]) view.innerHTML = pageCompanyAbout();
  // 보고서·통계(#/reports) — 기간별 현장 통계 대시보드. 하위 경로(#/reports/list · /p/:id)는 기존 보고서 문서 화면.
  else if (first === "reports" && !segs[1]) view.innerHTML = pageReports();
  else if (first === "reports") {
    if (segs[1] === "list") view.innerHTML = pageList("report");
    else if (segs[1] === "p" && segs[2]) view.innerHTML = pageDetail("report", segs[2]);
    else view.innerHTML = page404();
  }
  // 안전자료실(#/safety) — 실제 DB(posts kind=safety) 기반 자료실. 하위 목록(#/safety/list)도 같은 화면, 상세는 #/safety/p/:id.
  else if (first === "safety" && segs[1] === "p" && segs[2]) view.innerHTML = pageDetail("safety", segs[2]);
  else if (first === "safety" && (!segs[1] || segs[1] === "list")) view.innerHTML = pageSafety();
  else if (first === "safety") view.innerHTML = page404();
  // 현장 페이퍼리스 3종 (v29) — 개선제안 · 의견청취 · 안전지킴이
  else if (first === "proposals") {
    if (segs[1] === "p" && segs[2]) view.innerHTML = pageProposalDetail(segs[2]);
    else if (!segs[1]) view.innerHTML = pageProposals();
    else view.innerHTML = page404();
  }
  else if (first === "risk-voice") {
    if (segs[1] === "p" && segs[2]) view.innerHTML = pageRiskDetail(segs[2]);
    else if (!segs[1]) view.innerHTML = pageRiskVoice();
    else view.innerHTML = page404();
  }
  else if (first === "keeper") {
    if (segs[1] === "p" && segs[2]) view.innerHTML = pageKeeperDetail(segs[2]);
    else if (!segs[1]) view.innerHTML = pageKeeper();
    else view.innerHTML = page404();
  }
  // 시안·데모 성격 메뉴(근무/출입/소개)는 가짜 샘플 데이터 대신 '준비 중' 화면을 보여 준다.
  else if (soonInfo(segs)) view.innerHTML = pageSoon(segs);
  else if (KIND[first]) {
    const kind = first;
    if (segs[1] === "list") view.innerHTML = pageList(kind);
    else if (segs[1] === "p" && segs[2]) view.innerHTML = pageDetail(kind, segs[2]);
    else view.innerHTML = page404();
  } else view.innerHTML = page404();

  renderCrumb(segs);
  hydrate(segs);
  recentPush(segs);
  refreshInbox(false);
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

/* 하단 탭바 구성 — 이 배열 한 곳에서 관리한다.
   v30: 순회사진 · 이슈 내비 제거 → 홈 · 실시간톡 · 전체메뉴 3개.
   (2개로 줄일 때는 이 배열에서 항목 한 줄만 빼면 CSS 열 수·탭바 폭도 --tab-n 으로 자동으로 따라간다.) */
const NAV_TABS = [
  { key: "home", to: "#/", icon: "home", label: "홈" },
  { key: "live", to: "#/live", icon: "chat", label: "실시간톡", badge: "live", tone: "ok" },
  { key: "menu", to: "#/menu", icon: "list", label: "전체메뉴" }
];

function renderNav() {
  const { segs } = parseHash();
  const cur = segs[0] || "";
  const menuActive = ["menu", "board", "notice", "shift", "access", "safety", "reports", "about", "gates", "me", "tbm", "write", "search", "admin", "handover", "proposals", "risk-voice", "keeper", "changelog", "inbox", "duties", "patrol", "issues"].includes(cur);
  const items = NAV_TABS.map(t => {
    const active = t.key === "home" ? !cur : t.key === "live" ? cur === "live" : menuActive;
    if (t.badge === "live") return { ...t, active, badge: LIVE.items.length, badgeId: "tabLiveBadge" };
    return { ...t, active };
  });
  const html = items.map(it => `<a class="tab-item ${it.active ? "active" : ""}" href="${it.to}" data-act="go" data-to="${it.to}">
      <span class="tab-ic">${icon(it.icon, "sm")}${it.badgeId ? `<span class="tab-badge ${it.tone || ""}" id="${it.badgeId}" ${it.badge ? "" : "hidden"}>${Number(it.badge) || 0}</span>` : ""}</span>
      <span class="tab-lb">${esc(it.label)}</span></a>`).join("");
  const nav = $("#nav");
  if (nav) {
    nav.innerHTML = html;
    if (nav.style && typeof nav.style.setProperty === "function") nav.style.setProperty("--tab-n", String(items.length));
  }
  measureNav();
}

/* 하단 탭바가 화면 아래에서 차지하는 높이를 CSS 변수(--nav-h)로 알려준다.
   홈 히어로가 상단바와 탭바 사이를 딱 맞게 채우는 데 쓴다. */
function measureNav() {
  const nav = $("#nav");
  const de = document.documentElement;
  if (!nav || !nav.getBoundingClientRect || !de || !de.style || typeof de.style.setProperty !== "function") return;
  const r = nav.getBoundingClientRect();
  const h = Math.round((window.innerHeight || 0) - r.top);
  // 넓은 화면에서는 탭이 상단바 안에 있으므로 아래쪽 여백이 필요 없다.
  if (r.bottom > 0 && r.bottom < (window.innerHeight || 0) / 2) de.style.setProperty("--nav-h", "0px");
  else if (h > 0 && h < 400) de.style.setProperty("--nav-h", h + "px");
}

/* ---------- 브레드크럼 ---------- */
function renderCrumb(segs) {
  const el = $("#crumb"); if (!el) return;
  const parts = [{ t: "홈", to: "#/" }];
  const first = segs[0] || "";
  if (!first) { el.innerHTML = ""; return; }   // 홈에서는 '홈 > 홈'이 되므로 표시하지 않는다.
  if (first === "live") parts.push({ t: "실시간 톡" });
  else if (first === "inbox") parts.push({ t: "할 일과 알림" });
  else if (first === "duties") {
    parts.push({ t: "안전보건 일정", to: "#/duties" });
    if (segs[1] === "new") parts.push({ t: "일정 추가" });
    else if (segs[1] === "p") parts.push({ t: "일정 상세" });
  }
  else if (first === "patrol") parts.push({ t: "순회점검·사진" });
  else if (first === "issues") parts.push({ t: "이슈·조치" });
  else if (first === "handover") parts.push({ t: "교대 인수인계" });
  else if (first === "menu") parts.push({ t: "전체메뉴" });
  else if (first === "changelog") parts.push({ t: "업데이트 이력" });
  else if (first === "board") parts.push({ t: "공지·인수인계" });
  else if (first === "me") parts.push({ t: "내 계정·설정" });
  else if (first === "tbm") {
    parts.push({ t: "모바일 TBM", to: "#/tbm" });
    if (segs[1] === "new") parts.push({ t: "새 TBM 개설" });
    else if (segs[1] === "p") parts.push({ t: "TBM 상세" });
  }
  else if (first === "admin") parts.push({ t: segs[1] === "overview" ? "운영 현황·활동 이력" : "계정·직원 관리" });
  else if (first === "search") parts.push({ t: "통합 검색" });
  else if (first === "write") parts.push({ t: "글쓰기" });
  else if (first === "about" && segs[1] === "org") parts.push({ t: "조직도" });
  else if (first === "about" && !segs[1]) parts.push({ t: "HS2사업팀 소개" });
  else if (first === "reports") {
    if (!segs[1]) parts.push({ t: "보고서·통계" });
    else {
      const rkd = KIND.report;
      parts.push({ t: rkd.label, to: "#/" + rkd.route });
      if (segs[1] === "list") parts.push({ t: "목록" });
      else if (segs[1] === "p") { const rp = byId(segs[2]); parts.push({ t: rp ? rp.title : "문서" }); }
    }
  }
  else if (first === "safety") {
    if (segs[1] === "p" && segs[2]) {
      parts.push({ t: "안전자료실", to: "#/safety" });
      const sp = byId(segs[2]); parts.push({ t: sp ? sp.title : "자료" });
    } else if (segs[1] === "list") {
      parts.push({ t: "안전자료실", to: "#/safety" }); parts.push({ t: "목록" });
    } else parts.push({ t: "안전자료실" });
  }
  else if (soonInfo(segs)) parts.push({ t: soonInfo(segs).label + " · 준비 중" });
  else if (first === "proposals") {
    parts.push({ t: "산안위 개선제안", to: "#/proposals" });
    if (segs[1] === "p") parts.push({ t: "개선제안 상세" });
  }
  else if (first === "risk-voice") {
    parts.push({ t: "위험성평가 의견청취", to: "#/risk-voice" });
    if (segs[1] === "p") parts.push({ t: "의견청취 상세" });
  }
  else if (first === "keeper") {
    parts.push({ t: "안전지킴이 활동보고서", to: "#/keeper" });
    if (segs[1] === "p") parts.push({ t: "활동보고서 상세" });
  }
  else {
    const kd = KIND[first];
    if (!kd) { parts.push({ t: "페이지 없음" }); }
    else {
      parts.push({ t: kd.label, to: "#/" + kd.route });
      if (segs[1] === "p") { const p = byId(segs[2]); parts.push({ t: p ? p.title : "문서" }); }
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
             예: public/images/hero-3d-team.jpg (또는 png) 를 넣고 src="/images/hero-3d-team.jpg" -->
        <img class="hero-img" id="heroPhoto" src="/images/hero-3d-team.webp" onerror="this.onerror=null;this.src='/assets/hero-team.svg'"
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
      <div><h3>실시간 톡</h3><p>어느 기기에서 입력해도 2.5초 안에 다른 기기에 나타납니다.</p></div>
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
            <div class="n mono">${g.pass ? g.pass.toLocaleString() : "-"}<small>${g.pass ? "명" : ""}</small></div>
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
