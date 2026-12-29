<script>
/* ============================================================
   v40 — 할 일 · 알림 · 내 기록 · 빠른 검색 · 임시저장 · 글씨 크기 · 연결 끊김 안내
   ------------------------------------------------------------
   · 할 일 = 내가 처리해야 끝나는 것(서버가 실제 기록에서 그때그때 계산한다)
   · 알림  = 내가 올린 기록에 생긴 변화(서버에 저장하고 읽음 처리한다)
   · 화면 안 탭(.vtabs)은 화면을 다시 그리지 않고 보이는 칸만 바꾼다 — 쓰던 내용과 스크롤이 남는다.
   ============================================================ */

/* ---------- 화면 안 탭 ---------- */
function viewTabsHtml(id, label, tabs, cur) {
  return `<div class="vtabs" role="tablist" aria-label="${esc(label)}" id="${id}">${tabs.map(t => `<button type="button" role="tab" class="vtab${t.k === cur ? " on" : ""}" id="${id}-t-${t.k}" aria-selected="${t.k === cur ? "true" : "false"}" aria-controls="${id}-p-${t.k}" tabindex="${t.k === cur ? "0" : "-1"}" data-act="vtab" data-tabs="${id}" data-k="${t.k}"><span>${esc(t.t)}</span><span class="vtab-n" id="${id}-n-${t.k}"${t.n ? "" : " hidden"}>${t.pre || ""}${Number(t.n) || 0}</span></button>`).join("")}</div>`;
}
function viewPanelHtml(id, k, cur, html, cls) {
  return `<div class="vpanel${cls ? " " + cls : ""}" role="tabpanel" id="${id}-p-${k}" aria-labelledby="${id}-t-${k}"${k === cur ? "" : " hidden"}>${html}</div>`;
}
function setViewTabCount(id, k, n) {
  const el = $(`#${id}-n-${k}`);
  if (!el) return;
  const v = Number(n) || 0;
  if (el.textContent !== String(v)) el.textContent = String(v);
  el.hidden = !v;
}
/* 탭을 바꾼다. 주소의 ?tab= 만 바꿔 두면 새로 고치거나 링크를 보내도 같은 칸이 열린다. */
function selectViewTab(id, k, focus) {
  const box = document.getElementById ? document.getElementById(id) : $("#" + id);
  if (!box) return;
  $$(`#${id} .vtab`).forEach(b => {
    const on = b.dataset.k === k;
    b.classList.toggle("on", on);
    b.setAttribute("aria-selected", on ? "true" : "false");
    b.tabIndex = on ? 0 : -1;
    const p = $(`#${id}-p-${b.dataset.k}`);
    if (p) p.hidden = !on;
    if (on && focus) b.focus();
  });
  try {
    const { segs, q } = parseHash();
    q.set("tab", k);
    history.replaceState(history.state, "", "#/" + segs.join("/") + "?" + q.toString());
  } catch (e) {}
  onViewTab(id, k);
}
/* 숨겨져 있던 칸이 보일 때 필요한 마무리(서명 칸 크기 다시 재기 · 늦게 불러오기) */
function onViewTab(id, k) {
  if (id === "riskTabs" && k === "write") initRiskPad();
  if (id === "keepTabs" && k === "write") initKeepPad();
  if (id === "ibTabs") { INBOX.tab = k; if (k === "mine") loadMyRecords(); }
  if (id === "dutyTabs" && k === "month") loadContinuous();
}
/* 4대 실무 화면의 첫 칸: 관리자는 확인할 기록이 먼저, 현장 근무자는 작성 칸이 먼저다. */
function workTab(allowed) {
  const t = parseHash().q.get("tab") || "";
  if (allowed.includes(t)) return t;
  return isAdmin() && allowed.includes("list") ? "list" : allowed[0];
}

/* ---------- 할 일 · 알림 ---------- */
const INBOX = { brief: { todoCount: 0, unread: 0, first: null }, at: 0, busy: false, bump: null, tab: "todo", todos: null, alerts: null, err: "", records: null, waiting: 0, recErr: "", recFilter: "" };
const TODO_ICON = { tbm: "hardhat", handover: "swap", notice: "megaphone", duty: "cal", risk: "chat", keeper: "shieldc", proposal: "file", feedback: "mail", account: "lock" };
const TODO_GROUPS = [{ k: "late", t: "늦은 일" }, { k: "now", t: "지금 할 일" }, { k: "soon", t: "곧 할 일" }];

function applyInboxBrief(b) {
  if (!b) return;
  INBOX.brief = { todoCount: Number(b.todoCount) || 0, unread: Number(b.unread) || 0, first: b.first || null };
  INBOX.at = Date.now();
  paintInboxBadge();
  paintHomeTodo();
}
function inboxTotal() { return INBOX.brief.todoCount + INBOX.brief.unread; }
function paintInboxBadge() {
  const n = inboxTotal();
  const el = $("#inboxCount");
  if (el) { el.textContent = n > 99 ? "99+" : String(n); el.hidden = !n; }
  const btn = $("#inboxBtn");
  if (btn && btn.setAttribute) btn.setAttribute("aria-label", n ? `할 일 ${INBOX.brief.todoCount}건, 새 알림 ${INBOX.brief.unread}건` : "할 일과 알림");
  setViewTabCount("ibTabs", "todo", INBOX.brief.todoCount);
  setViewTabCount("ibTabs", "alerts", INBOX.brief.unread);
  // 홈 화면에 설치한 앱 아이콘에도 같은 숫자를 띄운다(지원하는 기기만).
  try {
    if (n && navigator.setAppBadge) navigator.setAppBadge(n).catch(() => {});
    else if (!n && navigator.clearAppBadge) navigator.clearAppBadge().catch(() => {});
  } catch (e) {}
}
/* 홈 사진 아래쪽 할 일 띠 — 처리할 일이 있을 때만 보인다. */
function homeTodoHtml() {
  const b = INBOX.brief, f = b.first;
  if (!b.todoCount || !f) return "";
  const one = b.todoCount === 1;
  return `<a class="hh-todo${f.tone === "late" ? " is-late" : ""}" href="${esc(one ? f.link : "#/inbox")}">
        <span class="hh-todo-n"><span>할 일</span><b>${b.todoCount}</b></span>
        <span class="hh-todo-b"><b>${esc(f.title)}</b><span>${esc(f.status)}${one ? "" : `, 그 밖에 ${b.todoCount - 1}건`}</span></span>${icon("chev", "sm")}</a>`;
}
function paintHomeTodo() {
  const el = $("#homeTodo");
  if (!el) return;
  const html = homeTodoHtml();
  if (el.innerHTML !== html) el.innerHTML = html;
}
async function refreshInbox(force) {
  if (!state.authed || INBOX.busy) return;
  if (!force && Date.now() - INBOX.at < 30000) return;
  INBOX.busy = true;
  try {
    const first = parseHash().segs[0] || "";
    if (first === "inbox") await loadInbox();
    else applyInboxBrief((await api("/api/inbox/count")).inbox);
  } catch (e) { /* 숫자 표시는 실패해도 화면을 막지 않는다 */ }
  finally { INBOX.busy = false; }
}
/* 무언가 저장·처리한 직후에는 숫자가 바로 맞도록 잠시 뒤 한 번 더 센다. */
function resetInbox() {
  clearTimeout(INBOX.bump);
  Object.assign(INBOX, { todos: null, alerts: null, records: null, waiting: 0, err: "", recErr: "", recFilter: "", at: 0 });
  applyInboxBrief({});
  INBOX.at = 0;
}
function bumpInbox() {
  if (!state.authed) return;
  clearTimeout(INBOX.bump);
  INBOX.bump = setTimeout(() => refreshInbox(true), 500);
}

function todoRowHtml(t) {
  return `<a class="ib-row" href="${esc(t.link)}">
      <span class="ib-ic is-${esc(t.tone)}" aria-hidden="true">${icon(TODO_ICON[t.type] || "check")}</span>
      <span class="ib-b"><b>${esc(t.title)}</b><span>${esc(t.body)}</span></span>
      <span class="ib-st is-${esc(t.tone)}">${esc(t.status)}</span>${icon("chev", "sm")}</a>`;
}
function skRowsHtml(n) {
  return `<div class="card ib-list" aria-hidden="true">${Array.from({ length: n }, () => `<div class="ib-row"><span class="ib-ic"></span><span class="ib-b"><span class="sk sk-line"></span><span class="sk sk-line sk-s"></span></span></div>`).join("")}</div>`;
}
function loadErrHtml(title, msg, act) {
  return `<div class="card empty">${icon("alert")}<b>${esc(title)}</b><span>${esc(msg)}</span><button class="btn ghost sm" type="button" data-act="${act}">${icon("refresh", "sm")}다시 불러오기</button></div>`;
}
function todoListHtml() {
  if (INBOX.err) return loadErrHtml("할 일을 불러오지 못했습니다", INBOX.err, "inboxRetry");
  if (!INBOX.todos) return skRowsHtml(3);
  if (!INBOX.todos.length) return `<div class="card empty">${icon("checkc")}<b>지금 처리할 일이 없습니다</b><span>현장에서 본 위험이나 개선할 점이 있으면 알려 주세요.</span>
      <div class="empty-acts"><a class="btn solid sm" href="#/risk-voice?tab=write">위험요인 의견 쓰기</a><a class="btn ghost sm" href="#/proposals?tab=write">개선제안 쓰기</a></div></div>`;
  return TODO_GROUPS.map(g => {
    const rows = INBOX.todos.filter(t => t.tone === g.k);
    return rows.length ? `<section class="ib-sec" aria-labelledby="ibg-${g.k}"><h3 class="sec-t" id="ibg-${g.k}">${g.t} <span>${rows.length}</span></h3><div class="card ib-list">${rows.map(todoRowHtml).join("")}</div></section>` : "";
  }).join("");
}
function alertListHtml() {
  if (INBOX.err) return loadErrHtml("알림을 불러오지 못했습니다", INBOX.err, "inboxRetry");
  if (!INBOX.alerts) return skRowsHtml(3);
  if (!INBOX.alerts.length) return `<div class="card empty">${icon("bell")}<b>아직 받은 알림이 없습니다</b><span>올린 제안과 의견이 처리되거나 새 공지가 올라오면 여기에 알려 드립니다.</span></div>`;
  const unread = INBOX.alerts.filter(n => !n.read).length;
  return `<div class="ib-tools"><span>최근 60건까지 보여 줍니다.</span><button class="btn ghost sm" type="button" data-act="alertAll"${unread ? "" : " disabled"}>${icon("check", "sm")}모두 읽음</button></div>
    <div class="card ib-list">${INBOX.alerts.map(n => `<a class="ib-row${n.read ? "" : " is-unread"}" href="${esc(n.link || "#/inbox?tab=alerts")}" data-act="alertGo" data-id="${Number(n.id)}">
      <span class="ib-ic" aria-hidden="true">${icon(TODO_ICON[n.kind] || "bell")}</span>
      <span class="ib-b"><b>${esc(n.title)}${n.read ? "" : `<span class="ib-new">새 알림</span>`}</b><span>${esc(n.body)}</span><span class="ib-when">${esc(n.timeLabel)}</span></span>${icon("chev", "sm")}</a>`).join("")}</div>`;
}
function myRecordsHtml() {
  if (INBOX.recErr) return loadErrHtml("내 기록을 불러오지 못했습니다", INBOX.recErr, "recRetry");
  if (!INBOX.records) return skRowsHtml(3);
  if (!INBOX.records.length) return `<div class="card empty">${icon("clip")}<b>아직 남긴 기록이 없습니다</b><span>제안이나 의견을 올리면 지금 어느 단계인지 여기에서 볼 수 있습니다.</span>
      <div class="empty-acts"><a class="btn solid sm" href="#/proposals?tab=write">개선제안 쓰기</a><a class="btn ghost sm" href="#/keeper?tab=write">활동보고서 쓰기</a></div></div>`;
  const doing = INBOX.records.filter(r => !r.done).length;
  const cur = INBOX.recFilter || (doing ? "doing" : "all");
  const rows = cur === "doing" ? INBOX.records.filter(r => !r.done) : INBOX.records;
  const chip = (k, t, n) => `<button type="button" class="chip${cur === k ? " on" : ""}" data-act="recFilter" data-f="${k}" aria-pressed="${cur === k ? "true" : "false"}">${t} <span class="n">${n}</span></button>`;
  return `<div class="chips ib-chips" role="group" aria-label="내 기록 골라 보기">${chip("doing", "진행 중", doing)}${chip("all", "전체", INBOX.records.length)}</div>
    ${rows.length ? `<div class="card ib-list">${rows.map(r => `<a class="ib-row is-rec" href="${esc(r.link)}">
      <span class="ib-b"><span class="ib-k">${esc(r.typeLabel)}</span><b>${esc(r.title)}</b><span>${esc([r.meta, r.timeLabel].filter(Boolean).join(", "))}</span>
        ${r.steps.length > 1 ? `<span class="ib-steps">${r.steps.map((s, i) => `<i class="${i < r.step ? "on" : ""}">${esc(s)}</i>`).join("")}</span>` : ""}</span>
      <span class="ib-st is-${esc(r.tone)}">${esc(r.statusLabel)}</span>${icon("chev", "sm")}</a>`).join("")}</div>`
    : `<div class="card empty">${icon("checkc")}<b>진행 중인 기록이 없습니다</b><span>올린 기록이 모두 처리되었습니다.</span></div>`}`;
}
function pageInbox() {
  const t = parseHash().q.get("tab") || "todo";
  INBOX.tab = ["todo", "alerts", "mine"].includes(t) ? t : "todo";
  const cur = INBOX.tab;
  return `<div class="page">
    <div class="pagehead compact"><div class="grow"><h2 class="ptitle">할 일과 알림</h2><p class="desc">처리할 일과 알림, 내가 올린 기록을 한곳에서 봅니다.</p></div></div>
    ${viewTabsHtml("ibTabs", "할 일과 알림", [{ k: "todo", t: "할 일", n: INBOX.brief.todoCount }, { k: "alerts", t: "알림", n: INBOX.brief.unread }, { k: "mine", t: "내 기록", n: 0 }], cur)}
    ${viewPanelHtml("ibTabs", "todo", cur, `<div id="ibWork">${workEnvHtml()}</div><div id="ibTodo">${todoListHtml()}</div>`)}
    ${viewPanelHtml("ibTabs", "alerts", cur, `<div id="ibAlerts">${alertListHtml()}</div>`)}
    ${viewPanelHtml("ibTabs", "mine", cur, `<div id="ibMine">${myRecordsHtml()}</div>`)}
  </div>`;
}
function paintInbox() {
  const set = (sel, html) => { const el = $(sel); if (el) el.innerHTML = html; };
  set("#ibTodo", todoListHtml()); set("#ibAlerts", alertListHtml());
}
async function loadInbox() {
  try {
    const d = await api("/api/inbox");
    INBOX.todos = d.todos || []; INBOX.alerts = d.notifications || []; INBOX.err = "";
    applyInboxBrief(d.inbox);
  } catch (e) { INBOX.err = e.message; }
  paintInbox();
}
async function loadMyRecords() {
  try {
    const d = await api("/api/my-records");
    INBOX.records = d.items || []; INBOX.waiting = d.waiting || 0; INBOX.recErr = "";
  } catch (e) { INBOX.recErr = e.message; }
  const el = $("#ibMine"); if (el) el.innerHTML = myRecordsHtml();
}
function hydrateInbox() {
  loadInbox();
  if (INBOX.tab === "mine") loadMyRecords();
  loadWorkEnv();
}
async function readAlerts(body) {
  try {
    const d = await api("/api/notifications/read", { method: "POST", body });
    const ids = body.ids || null;
    (INBOX.alerts || []).forEach(n => { if (!ids || ids.includes(n.id)) n.read = true; });
    INBOX.brief.unread = Number(d.unread) || 0;
    paintInboxBadge();
    const el = $("#ibAlerts"); if (el) el.innerHTML = alertListHtml();
  } catch (e) { toast(e.message, "alert"); }
}

/* ---------- 오늘 작업 환경 — 기상 정보로 더위·추위·미끄럼 주의를 알린다 ---------- */
const WORK_ENV_SRC = {
  heat: { label: "고용노동부 폭염 기준 안내", url: "https://www.korea.kr/news/policyNewsView.do?newsId=148946031" },
  cold: { label: "고용노동부 한파 대비 대책", url: "https://www.moel.go.kr/news/enews/report/enewsView.do?news_seq=20249" }
};
function workEnvGuide(d) {
  if (!d) return null;
  const feels = Math.round(Number(d.feels)), code = Number(d.code);
  if (!Number.isFinite(feels)) return null;
  const wet = (code >= 51 && code <= 67) || (code >= 80 && code <= 82), snow = (code >= 71 && code <= 77) || code === 85 || code === 86;
  const icy = feels <= 0 && (wet || snow);
  if (feels >= 38) return { tone: "late", title: "폭염: 옥외작업을 멈춰 주세요", text: "체감온도 38도 이상입니다. 급한 조치 외의 옥외작업은 멈추고 시원한 곳에서 쉬게 해 주세요.", hz: "폭염(체감온도 38도 이상)에 따른 온열질환", ms: "급한 조치 외 옥외작업 중지, 시원한 곳에서 휴식, 동료 상태 확인", src: WORK_ENV_SRC.heat };
  if (feels >= 33) return { tone: "late", title: "폭염: 2시간마다 20분 이상 쉬기", text: "체감온도 33도 이상입니다. 물·그늘·휴식을 챙기고 어지러운 동료가 없는지 서로 확인해 주세요.", hz: "폭염(체감온도 33도 이상)에 따른 온열질환", ms: "2시간마다 20분 이상 휴식, 물과 그늘 제공, 동료 상태 확인", src: WORK_ENV_SRC.heat };
  if (feels >= 31) return { tone: "now", title: "더위: 물과 그늘, 휴식 챙기기", text: "체감온도 31도 이상입니다. 2시간 넘게 일하면 냉방, 작업시간 조정, 휴식 가운데 필요한 조치를 해 주세요.", hz: "더위(체감온도 31도 이상)에 따른 온열질환", ms: "물과 그늘 제공, 냉방 또는 작업시간 조정, 휴식", src: WORK_ENV_SRC.heat };
  if (feels <= 0) return { tone: icy ? "late" : "now", title: icy ? "한파: 결빙 구간 미끄럼 주의" : "추위: 따뜻한 옷과 물, 쉼터 챙기기", text: icy ? "눈이나 비가 얼 수 있습니다. 출입구와 계단, 경사로를 먼저 살피고 제설과 미끄럼 방지를 해 주세요." : "체감온도가 영하입니다. 옥외 순찰은 짧게 나누고, 몸이 이상하면 바로 알리고 119에 신고해 주세요.", hz: icy ? "눈·비 결빙 구간 미끄러짐" : "추위에 따른 한랭질환", ms: icy ? "출입구·계단·경사로 제설과 미끄럼 방지, 결빙 구간 우회 안내" : "방한복 착용, 따뜻한 물과 쉼터 제공, 옥외 순찰 시간 나누기", src: WORK_ENV_SRC.cold };
  if (snow) return { tone: "now", title: "눈: 출입구와 계단 미끄럼 주의", text: "출입구 매트와 제설 상태를 먼저 확인해 주세요.", hz: "눈에 젖은 바닥과 계단 미끄러짐", ms: "출입구 매트와 제설 상태 확인, 바닥 물기 제거, 안내 표지 설치" };
  if (wet) return { tone: "now", title: "비: 젖은 바닥 미끄럼 주의", text: "검색대와 출입구 바닥 물기를 자주 닦고, 안내 표지를 세워 주세요.", hz: "빗물에 젖은 바닥 미끄러짐", ms: "바닥 물기 제거, 미끄럼 방지 매트 확인, 안내 표지 설치" };
  return null;
}
function workEnvHtml(withInsert) {
  const d = WEATHER.data, g = workEnvGuide(d);
  if (!d || !g) return "";
  const city = weatherCityInfo(WEATHER.city);
  return `<div class="card we is-${g.tone}">
      <span class="we-ic" aria-hidden="true">${icon(weatherInfo(d.code).ic)}</span>
      <div class="we-b"><b>${esc(g.title)}</b><p>${esc(g.text)}</p>
        <p class="we-src">${esc(city.name)} ${esc(d.fetchedLabel || "")} 기온 ${Math.round(Number(d.temp) || 0)}도, 체감 ${Math.round(Number(d.feels) || 0)}도${g.src ? ` <a href="${g.src.url}" target="_blank" rel="noopener noreferrer">${esc(g.src.label)}</a>` : ""}</p>
        ${withInsert ? `<button class="btn ghost sm" type="button" data-act="weInsert">${icon("plus", "sm")}TBM 내용에 넣기</button>` : ""}</div></div>`;
}
/* TBM 개설 화면: 오늘 작업 환경을 위험요인과 대책 칸에 한 줄씩 보탠다(이미 있으면 다시 넣지 않는다). */
function appendLine(sel, text) {
  const el = $(sel);
  if (!el || !text || el.value.includes(text)) return false;
  el.value = (el.value.trim() ? el.value.trimEnd() + "\n" : "") + text;
  return true;
}
function insertWorkEnv() {
  const g = workEnvGuide(WEATHER.data);
  if (!g) return;
  const a = appendLine("#tbmHazards", g.hz), b = appendLine("#tbmMeasures", g.ms);
  draftTouch("tbm");
  toast(a || b ? "위험요인과 대책에 넣었습니다" : "이미 들어 있는 내용입니다", "check");
}
/* 화면이 이미 그려진 뒤 날씨가 도착하면 그 칸만 채운다. */
function loadWorkEnv() {
  if (typeof loadWeather !== "function") return;
  loadWeather(false).then(() => {
    const a = $("#ibWork"); if (a) a.innerHTML = workEnvHtml();
    const b = $("#tbmEnv"); if (b) b.innerHTML = workEnvHtml(true);
  }).catch(() => {});
}

/* ---------- 빠른 검색 (상단 돋보기 · Ctrl+K · / 키) ---------- */
const PAL = { items: [], idx: 0, back: null };
const CHO = "ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ";
const choOf = s => Array.from(String(s || "")).map(c => { const n = c.charCodeAt(0) - 0xAC00; return n >= 0 && n < 11172 ? CHO[Math.floor(n / 588)] : c; }).join("");
/* 띄어쓰기를 무시하고 찾는다. 자음만 넣으면 초성으로 찾는다(ㅇㅎㅅ → 위험성). */
function textMatch(text, term) {
  const a = String(text || "").replace(/\s+/g, "").toLowerCase(), b = String(term || "").replace(/\s+/g, "").toLowerCase();
  if (!b) return true;
  return a.includes(b) || (/^[ㄱ-ㅎ]+$/.test(b) && choOf(a).includes(b));
}
function menuEntries() { return menuGroups().flatMap(g => g.items.map(it => ({ ...it, g: g.title }))); }
function recentKey() { return "recent:" + ((AUTH.user && AUTH.user.id) || 0); }
function recentList() {
  let a = []; try { a = JSON.parse(lsGet(recentKey(), "[]")); } catch (e) {}
  const all = menuEntries();
  return (Array.isArray(a) ? a : []).map(to => all.find(m => m.to === to)).filter(Boolean).slice(0, 4);
}
function recentPush(segs) {
  if (!state.authed || !segs.length) return;
  const path = "#/" + segs.join("/");
  const hit = menuEntries().filter(m => path === m.to || path.startsWith(m.to + "/")).sort((a, b) => b.to.length - a.to.length)[0];
  if (!hit || hit.to === "#/live") return;
  let a = []; try { a = JSON.parse(lsGet(recentKey(), "[]")); } catch (e) {}
  const next = [hit.to, ...(Array.isArray(a) ? a : []).filter(x => x !== hit.to)].slice(0, 6);
  lsSet(recentKey(), JSON.stringify(next));
}
function paletteGroups(term) {
  const out = [];
  if (!term) {
    const recent = recentList();
    if (recent.length) out.push({ t: "최근 본 화면", items: recent.map(m => ({ to: m.to, ic: m.ic || "list", t: m.t, s: m.g })) });
    const acts = [
      { to: "#/risk-voice?tab=write", ic: "chat", t: "위험요인 의견 쓰기", s: "위험성평가 의견청취" },
      { to: "#/proposals?tab=write", ic: "file", t: "개선제안 쓰기", s: "산안위 개선제안" },
      { to: "#/keeper?tab=write", ic: "shieldc", t: "활동보고서 쓰기", s: "안전지킴이" }
    ];
    if (isAdmin()) acts.unshift({ to: "#/tbm/new", ic: "hardhat", t: "TBM 개설하기", s: "모바일 TBM" });
    out.push({ t: "바로 하기", items: acts });
    return out;
  }
  const menus = menuEntries().filter(m => textMatch(m.t + " " + (m.kw || ""), term)).slice(0, 6);
  if (menus.length) out.push({ t: "메뉴", items: menus.map(m => ({ to: m.to, ic: m.ic || "list", t: m.t, s: m.g })) });
  const posts = searchAll(term).posts.sort((a, b) => b.date.localeCompare(a.date));
  if (posts.length) out.push({ t: `공지와 자료 ${posts.length}건`, items: posts.slice(0, 5).map(p => ({ to: postLink(p.id), ic: KIND[p.kind].icon, t: p.title, s: `${KIND[p.kind].label}, ${dateFull(p.date)}` })) });
  const mine = (INBOX.records || []).filter(r => textMatch(r.title + " " + r.typeLabel + " " + (r.meta || ""), term)).slice(0, 4);
  if (mine.length) out.push({ t: "내 기록", items: mine.map(r => ({ to: r.link, ic: TODO_ICON[r.type] || "clip", t: r.title, s: `${r.typeLabel}, ${r.statusLabel}` })) });
  return out;
}
function paletteListHtml(term) {
  const groups = paletteGroups(term);
  PAL.items = groups.flatMap(g => g.items);
  PAL.idx = 0;
  if (!PAL.items.length) return `<div class="pal-empty"><b>‘${esc(term)}’ 결과가 없습니다</b><span>다른 낱말로 찾거나 전체메뉴에서 골라 주세요.</span><a class="btn ghost sm" href="#/menu">전체메뉴 열기</a></div>`;
  let i = -1;
  return groups.map(g => `<div class="pal-g" role="group" aria-label="${esc(g.t)}"><div class="pal-gt" aria-hidden="true">${esc(g.t)}</div>${g.items.map(x => { i++; return `<a class="pal-i${i === 0 ? " on" : ""}" id="pal-${i}" role="option" aria-selected="${i === 0 ? "true" : "false"}" href="${esc(x.to)}" tabindex="-1">${icon(x.ic)}<span><b>${term ? hl(x.t, term) : esc(x.t)}</b><span>${esc(x.s || "")}</span></span></a>`; }).join("")}</div>`).join("");
}
function paintPalette() {
  const inp = $("#palInput"), box = $("#palList");
  if (box) box.innerHTML = paletteListHtml(((inp && inp.value) || "").trim());
  if (inp && inp.setAttribute) inp.setAttribute("aria-activedescendant", PAL.items.length ? "pal-0" : "");
}
function openPalette() {
  const p = $("#palette");
  if (!p || !state.authed || needsPrivacyGate()) return;
  PAL.back = document.activeElement;
  const inp = $("#palInput");
  if (inp) inp.value = "";
  paintPalette();
  p.hidden = false;
  if (inp) inp.focus();
  if (!INBOX.records) api("/api/my-records").then(d => { INBOX.records = d.items || []; INBOX.waiting = d.waiting || 0; }).catch(() => {});
}
function closePalette(refocus) {
  const p = $("#palette");
  if (!p || p.hidden) return false;
  p.hidden = true;
  if (refocus && PAL.back && PAL.back.focus) { try { PAL.back.focus({ preventScroll: true }); } catch (e) {} }
  return true;
}
function movePalette(step) {
  if (!PAL.items.length) return;
  PAL.idx = (PAL.idx + step + PAL.items.length) % PAL.items.length;
  $$("#palList .pal-i").forEach((el, i) => {
    const on = i === PAL.idx;
    el.classList.toggle("on", on); el.setAttribute("aria-selected", on ? "true" : "false");
    if (on && el.scrollIntoView) el.scrollIntoView({ block: "nearest" });
  });
  const inp = $("#palInput"); if (inp) inp.setAttribute("aria-activedescendant", "pal-" + PAL.idx);
}
function submitPalette() {
  const term = (($("#palInput") && $("#palInput").value) || "").trim();
  const it = PAL.items[PAL.idx];
  closePalette();
  if (it) go(it.to); else if (term) go("#/search?q=" + encodeURIComponent(term));
}

/* ---------- 임시저장 — 쓰다가 나가도 이 기기에 남는다 (사진·서명은 제외) ----------
   · 로그아웃을 누르면 지운다(함께 쓰는 PC). 세션이 끊긴 경우에는 남겨 둔다. */
const DRAFT = { timers: {}, restored: {} };
const DRAFT_MAX_AGE = 14 * 86400000;
function draftKey(kind) { return `draft:${(AUTH.user && AUTH.user.id) || 0}:${kind}`; }
function draftRead(kind) {
  try {
    const d = JSON.parse(lsGet(draftKey(kind), "null"));
    if (!d || !d.v || Date.now() - Number(d.at || 0) > DRAFT_MAX_AGE) return null;
    return d;
  } catch (e) { return null; }
}
function draftClear(kind) {
  clearTimeout(DRAFT.timers[kind]); delete DRAFT.timers[kind]; delete DRAFT.restored[kind];
  lsDel(draftKey(kind));
  const bar = $("#df-" + kind); if (bar) { bar.hidden = true; bar.innerHTML = ""; }
}
function draftClearAll() {
  const mine = `draft:${(AUTH.user && AUTH.user.id) || 0}:`;
  try { Object.keys(localStorage).filter(k => k.startsWith(mine)).forEach(k => localStorage.removeItem(k)); } catch (e) {}
  DRAFT.restored = {};
}
const fieldVals = ids => { const o = {}; ids.forEach(id => { const el = $("#" + id); if (el) o[id] = el.type === "checkbox" ? !!el.checked : String(el.value || ""); }); return o; };
const fillVals = v => Object.keys(v || {}).forEach(id => {
  const el = $("#" + id); if (!el) return;
  if (el.type === "checkbox") el.checked = !!v[id];
  else if (el.tagName !== "SELECT" || Array.from(el.options || []).some(o => o.value === v[id])) el.value = v[id];
});
/* 양식마다 무엇을 모으고(collect) 언제 저장할 만한지(has) 어떻게 되돌리는지(apply) 정한다. */
const DRAFT_FORMS = {
  proposal: {
    form: "propForm", ids: ["propTitle", "propCategory", "propZone", "propProblem", "propPlan", "propEffect"],
    has: v => !!(v.f.propTitle || v.f.propProblem || v.f.propPlan || v.f.propEffect)
  },
  risk: {
    form: "riskForm", ids: ["riskCheckDate", "riskWorker", "riskOrg", "riskPlace", "riskZone", "riskHazard", "riskOpinion"],
    extra: () => ({ checklist: RISK.checklist, level: RISK.form.level, levelAuto: RISK.form.levelAuto }),
    has: v => !!(v.f.riskHazard || v.f.riskOpinion || Object.keys(v.x.checklist || {}).length),
    apply: v => {
      RISK.checklist = v.x.checklist || {}; RISK.form.level = v.x.level || "mid"; RISK.form.levelAuto = v.x.levelAuto !== false;
      RISK.form.date = v.f.riskCheckDate || RISK.form.date; RISK.form.org = v.f.riskOrg || ""; RISK.form.worker = v.f.riskWorker || ""; RISK.form.place = v.f.riskPlace || "";
      paintRiskChecklist(); paintRiskLevelButtons();
    }
  },
  keeper: {
    form: "keeperForm", ids: ["keepHireDate", "keepActivityPeriod", "keepDate", "keepShift", "keepZone"],
    extra: () => ({ v34: keeperV34Ensure() }),
    has: v => { const k = v.x.v34 || {}; return !!(k.surveyResult || k.actionContent || k.requestContent || k.nearMissShare || k.hazardFactor || k.hazardType || k.likelihood || k.severity || (k.proposal && k.proposal.topic)); },
    apply: v => { KEEPER.form.v34 = v.x.v34; keeperRepaintForm(); }
  },
  tbm: {
    form: "tbmForm", ids: ["tbmTitle", "tbmDate", "tbmZone", "tbmPost", "tbmActivityStart", "tbmActivityEnd", "tbmCycle", "tbmWork", "tbmHazards", "tbmMeasures", "tbmFocusHazard", "tbmFocusMeasure", "tbmPreCheck", "tbmPostResult", "tbmAbsentee"],
    has: v => !!(v.f.tbmTitle || v.f.tbmWork || v.f.tbmHazards || v.f.tbmMeasures || v.f.tbmFocusHazard)
  },
  handover: {
    form: "handoverForm", ids: ["hoZone", "hoShift", "hoContent"],
    has: v => !!v.f.hoContent
  },
  /* 새 글만 남긴다. 이미 올린 글을 고치는 화면은 저장된 글이 기준이다. */
  post: {
    form: "composeForm", ids: ["compKind", "compCat", "compState", "compTitle", "compSummary", "compBody", "compTags", "compPinned"],
    skip: () => { const f = $("#composeForm"); return !!(f && f.dataset.edit); }, note: "첨부 파일은 다시 골라 주세요.",
    has: v => !!(v.f.compTitle || v.f.compBody),
    apply: () => { const k = parseHash().q.get("kind"), el = $("#compKind"); if (k && KIND[k] && el) el.value = k; }
  }
};
function draftCollect(kind) {
  const d = DRAFT_FORMS[kind];
  return { f: fieldVals(d.ids), x: d.extra ? d.extra() : {} };
}
function draftSave(kind) {
  const d = DRAFT_FORMS[kind];
  if (!d || !$("#" + d.form) || !AUTH.user || (d.skip && d.skip())) return;
  const v = draftCollect(kind);
  if (d.has(v)) lsSet(draftKey(kind), JSON.stringify({ at: Date.now(), v }));
  else lsDel(draftKey(kind));
}
function draftTouch(kind) {
  if (!DRAFT_FORMS[kind]) return;
  clearTimeout(DRAFT.timers[kind]);
  DRAFT.timers[kind] = setTimeout(() => { delete DRAFT.timers[kind]; draftSave(kind); }, 600);
}
/* 화면을 옮기거나 창을 내릴 때 — 아직 저장하지 않은 입력을 바로 저장한다. */
function draftFlush() {
  Object.keys(DRAFT.timers).forEach(k => { clearTimeout(DRAFT.timers[k]); delete DRAFT.timers[k]; draftSave(k); });
}
/* 입력하던 양식이 어느 것인지 찾는다 — 입력·선택·원탭 버튼이 모두 여기로 모인다. */
function draftTouchFrom(el) {
  const f = el && el.closest ? el.closest("form") : null;
  if (!f) return;
  const kind = Object.keys(DRAFT_FORMS).find(k => DRAFT_FORMS[k].form === f.id);
  if (kind) draftTouch(kind);
}
function draftBarHtml(kind) { return `<div class="df-bar" id="df-${kind}" role="status" hidden></div>`; }
function draftRestore(kind) {
  const d = DRAFT_FORMS[kind], saved = draftRead(kind);
  if (!d || !saved || !$("#" + d.form)) return;
  try {
    fillVals(saved.v.f);
    if (d.apply) d.apply(saved.v);
  } catch (e) { return; }
  DRAFT.restored[kind] = true;
  const bar = $("#df-" + kind);
  if (!bar) return;
  const t = new Date(saved.at), p = n => String(n).padStart(2, "0");
  bar.innerHTML = `${icon("clip", "sm")}<span>${t.getMonth() + 1}월 ${t.getDate()}일 ${p(t.getHours())}:${p(t.getMinutes())}에 쓰던 내용입니다. ${d.note || "사진과 서명은 다시 넣어 주세요."}</span><button type="button" class="btn ghost sm" data-act="draftReset" data-k="${kind}">새로 쓰기</button>`;
  bar.hidden = false;
}
function draftReset(kind) {
  draftClear(kind);
  if (kind === "risk") { RISK.checklist = {}; RISK.showErrors = false; RISK.form = { level: "mid" }; }
  if (kind === "keeper") KEEPER.form.v34 = null;
  render();
  toast("새 양식을 열었습니다", "check");
}

/* ---------- 글씨 크기 (이 기기에만 저장) ---------- */
const FONT_SIZES = [{ k: "1", t: "보통" }, { k: "1.12", t: "크게" }, { k: "1.25", t: "더 크게" }];
function fontScale() { const v = lsGet("gs.fs", "1"); return FONT_SIZES.some(f => f.k === v) ? v : "1"; }
function applyFontScale() {
  const de = document.documentElement;
  if (!de || !de.style || typeof de.style.setProperty !== "function") return;
  de.style.setProperty("--fs-scale", fontScale());
  if (de.setAttribute) de.setAttribute("data-fs", fontScale());
}
function fontCardHtml() {
  const cur = fontScale();
  return `<div class="card me-card" id="fontCard">
    <div class="card-h"><h3>글씨 크기</h3></div>
    <div class="card-b"><div class="theme-seg" role="radiogroup" aria-label="글씨 크기">${FONT_SIZES.map(f => `<label class="theme-opt font-opt${f.k === cur ? " on" : ""}"><input type="radio" name="fontSize" value="${f.k}" data-act="fontSet"${f.k === cur ? " checked" : ""}><span class="font-ga" style="font-size:${Math.round(17 * Number(f.k) * Number(f.k))}px" aria-hidden="true">가</span><span class="theme-opt-lb">${f.t}</span></label>`).join("")}</div>
      <p class="theme-note">고르면 바로 바뀌고, 이 기기에만 적용됩니다.</p></div>
  </div>`;
}
function setFontScale(v) {
  lsSet("gs.fs", v);
  applyFontScale();
  const card = $("#fontCard");
  if (card) { card.outerHTML = fontCardHtml(); const el = $("#fontCard input:checked"); if (el && el.focus) { try { el.focus({ preventScroll: true }); } catch (e) {} } }
  measureNav();
}
applyFontScale();

/* ---------- 연결 끊김 안내 ---------- */
function paintNetBanner() {
  const el = $("#netBanner");
  if (!el) return;
  const off = typeof navigator !== "undefined" && navigator.onLine === false;
  el.hidden = !off;
  el.innerHTML = off ? `${icon("alert", "sm")}<span>인터넷 연결이 끊겼습니다. 쓰던 글은 이 기기에 보관하니, 연결된 뒤 제출해 주세요.</span>` : "";
}
if (typeof window !== "undefined" && window.addEventListener) {
  window.addEventListener("offline", paintNetBanner);
  window.addEventListener("online", () => { paintNetBanner(); if (state.booting) { boot(true); return; } toast("다시 연결되었습니다", "check"); refreshInbox(true); });
}
if (document.addEventListener) document.addEventListener("visibilitychange", () => { if (document.hidden) draftFlush(); else { paintDate(); refreshInbox(false); } });
