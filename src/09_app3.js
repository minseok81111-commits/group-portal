
/* ---------- 주간 근무표 ---------- */
let shiftWeek = 0;
const PAT = {
  m1: ["주", "주", "주", "주", "주", "휴", "휴"],
  m2: ["주", "주", "주", "주", "주", "휴", "휴"],
  m3: ["주", "주", "주", "주", "주", "휴", "휴"],
  m4: ["주", "주", "주", "주", "주", "휴", "휴"],
  m5: ["주", "주", "주", "휴", "주", "휴", "휴"],
  m6: ["주", "주", "주", "주", "주", "휴", "휴"],
  m7: ["주", "주", "주", "주", "주", "휴", "휴"],
  m8: ["야", "야", "야", "야", "야", "휴", "휴"],
  m9: ["야", "야", "휴", "야", "야", "휴", "휴"]
};
function codeStyle(c) {
  const map = {
    "주": "background:var(--amber-soft);color:var(--amber);border:1px solid var(--amber-line)",
    "야": "background:var(--cyan-soft);color:var(--cyan);border:1px solid color-mix(in srgb,var(--cyan) 34%,transparent)",
    "휴": "background:var(--surface-3);color:var(--ink-4);border:1px solid var(--line)",
    "교": "background:var(--violet-soft);color:var(--violet);border:1px solid color-mix(in srgb,var(--violet) 34%,transparent)"
  };
  return map[c] || map["휴"];
}
function shiftWeekNav() {
  return `<button class="btn ghost" data-act="week" data-d="-1">${icon("chev-l", "sm")}이전 주</button>
        <button class="btn ghost" data-act="week" data-d="0">이번 주</button>
        <button class="btn ghost" data-act="week" data-d="1">다음 주${icon("chev", "sm")}</button>`;
}
function shiftRerender() {
  // v35 — 같은 화면 안에서 주를 바꿀 때는 페이지 진입 페이드(pageIn)를 다시 재생하지 않는다.
  const v = $("#view"); if (!v) return;
  v.innerHTML = pageShiftTable();
  const pg = v.firstElementChild;
  if (pg && pg.classList) pg.classList.add("no-anim");
}
function pageShiftTable() {
  const sw = SHIFT_CACHE[shiftWeek];
  const n = nowParts();
  const todayStr = `${n.y}-${n.mo}-${n.d}`;
  const rangeLabel = sw ? `${sw.days[0].m}월 ${sw.days[0].d}일 – ${sw.days[6].m}월 ${sw.days[6].d}일` : "";
  if (!sw || !sw.hasData) {
    return `<div class="page">
      <button class="backbtn" data-act="back">${icon("chev-l", "sm")}근무·교대</button>
      <div class="pagehead">
        <div class="grow">
          <div class="eyebrow">${icon("cal", "sm")}근무·교대 · 주간 근무표</div>
          <h2 class="ptitle">${rangeLabel ? rangeLabel + " 근무표" : "주간 근무표"}</h2>
          <p class="desc">주 단위 편성표입니다. 데이터베이스(shift_assignments)에서 불러옵니다.</p>
        </div>
        <div class="tools">${shiftWeekNav()}</div>
      </div>
      <div class="card"><div class="empty">${icon("cal")}
        <b>${sw ? "이 주의 편성표는 아직 등록되지 않았습니다" : "편성표를 불러오는 중입니다"}</b>
        <span>${sw ? "다른 주를 선택하거나 관리자에게 문의하세요." : "잠시만 기다려 주세요."}</span></div></div>
    </div>`;
  }
  const days = sw.days;
  const rows = sw.members;
  return `<div class="page">
    <button class="backbtn" data-act="back">${icon("chev-l", "sm")}근무·교대</button>
    <div class="pagehead">
      <div class="grow">
        <div class="eyebrow">${icon("cal", "sm")}근무·교대 · 주간 근무표</div>
        <h2 class="ptitle">${rangeLabel} 근무표</h2>
        <p class="desc">주 단위 편성표입니다. 셀을 눌러 구성원 정보를 확인할 수 있습니다.</p>
      </div>
      <div class="tools">${shiftWeekNav()}</div>
    </div>

    <div class="card">
      <div class="filterbar">
        <div class="chips">
          ${["주", "야", "휴", "교"].map(c => `<span class="chip" style="pointer-events:none;${codeStyle(c)}">${c}</span>`).join("")}
        </div>
        <div style="margin-left:auto;display:flex;gap:8px;align-items:center">
          ${badge(`주간 ${sw.counts.day[0] || 0}명 · 야간 ${sw.counts.night[0] || 0}명`, "neutral")}
          ${badge("특별경계 12/22~", "warn")}
        </div>
      </div>
      <div class="tw">
        <table class="tb" style="min-width:760px">
          <thead><tr>
            <th style="min-width:132px">성명 / 담당</th>
            ${days.map(d => `<th class="nowrap" style="text-align:center;${d.iso === todayStr ? "color:var(--amber)" : ""}">
              <b style="font-size:12px">${d.m}/${d.d}</b><br><span style="font-size:10px;font-weight:500">${d.w}</span></th>`).join("")}
          </tr></thead>
          <tbody>
            ${rows.map(m => `<tr>
              <td><a href="#/about/member/${m.id}" style="display:block"><b>${esc(m.name)}</b><br><span style="font-size:10.5px;color:var(--ink-4)">${esc(m.role)}</span></a></td>
              ${days.map((d, i) => {
                const c = m.codes[i];
                return `<td style="text-align:center;${d.iso === todayStr ? "background:color-mix(in srgb,var(--amber) 5%,transparent)" : ""}">
                  ${c ? `<span style="display:inline-block;min-width:28px;padding:3px 0;border-radius:7px;font-size:11.5px;font-weight:700;${codeStyle(c)}">${c}</span>` : `<span style="color:var(--ink-4)">–</span>`}</td>`;
              }).join("")}
            </tr>`).join("")}
          </tbody>
          <tfoot>
            <tr>
              <td style="font-size:11px;color:var(--ink-3)">일별 인원</td>
              ${days.map((d, i) => `<td style="text-align:center;font-size:10px;color:var(--ink-4)" class="mono">주 ${sw.counts.day[i]}<br>야 ${sw.counts.night[i]}</td>`).join("")}
            </tr>
          </tfoot>
        </table>
      </div>
      <div class="card-f"><span>확정 편성표는 매주 금요일 게시됩니다.</span><span>대체근무는 3일 전 신청</span></div>
    </div>

    <div class="grid g-2" style="margin-top:14px">
      <div class="card"><div class="card-h">${icon("swap", "sm")}<h3>이번 주 특이사항</h3></div>
        <div class="card-b" style="font-size:12.5px;color:var(--ink-2);line-height:1.8">
          <p>· 12/19 순찰 단말기 교체 — 전 조 09:30 관제실 집합</p>
          <p>· 12/22 연말 특별경계 전환 — 야간 순찰 6회로 확대</p>
          <p>· 12/25 공휴일 최소 인원 8명 운영 (희망 신청 12/20 마감)</p>
          <p>· 12/26 1월 근무표 의견 마감</p>
        </div>
        <div class="card-f"><span>문의: 내선 7102</span><a href="#/shift/p/s01" style="color:var(--amber)">주간조 편성표 ${icon("chev", "sm")}</a></div>
      </div>
      <div class="card"><div class="card-h">${icon("info", "sm")}<h3>편성 원칙</h3></div>
        <div class="card-b" style="font-size:12.5px;color:var(--ink-2);line-height:1.8">
          <p>· 조별 최소 인원: 주간 6명, 야간 5명</p>
          <p>· 연속 근무 12시간 초과 금지</p>
          <p>· 야간조 2인 1조 순찰 필수</p>
          <p>· 같은 조 2인 동시 연차 제한</p>
        </div>
        <div class="card-f"><span>근무·교대 게시판</span><a href="#/shift/list" style="color:var(--amber)">편성표 전체 ${icon("chev", "sm")}</a></div>
      </div>
    </div>
  </div>`;
}

/* ---------- 통합 검색 ---------- */
function searchAll(q) {
  const ql = q.trim().toLowerCase();
  if (!ql) return { posts: [], people: [] };
  return {
    posts: POSTS.filter(p => (p.title + " " + p.summary + " " + p.body + " " + (p.tags || []).join(" ")).toLowerCase().includes(ql)),
    people: MEMBERS.filter(m => (m.name + " " + m.role + " " + m.team + " " + m.tags.join(" ") + " " + m.bio).toLowerCase().includes(ql))
  };
}
function hl(text, q) {
  const safe = esc(text);
  if (!q) return safe;
  const re = new RegExp("(" + esc(q).replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + ")", "gi");
  return safe.replace(re, "<em>$1</em>");
}
function pageSearch() {
  const { q } = parseHash();
  const term = (q.get("q") || "").trim();
  const { posts, people } = searchAll(term);
  return `<div class="page">
    <div class="pagehead">
      <div class="grow">
        <div class="eyebrow">${icon("search", "sm")}통합 검색</div>
        <h2 class="ptitle">${term ? `'${esc(term)}' 검색 결과` : "무엇을 찾으시나요?"}</h2>
        <p class="desc">공지·근무·출입·안전자료·보고서와 구성원을 한 번에 검색합니다.</p>
      </div>
    </div>
    <div class="card" style="padding:14px 16px;margin-bottom:14px">
      <form class="row" id="searchPageForm" style="gap:8px">
        <div class="finput" style="flex:1">${icon("search", "sm")}<input id="searchPageInput" type="search" value="${esc(term)}" placeholder="예: 검색대, 결빙, 인수인계, 김도현" aria-label="통합 검색어" style="width:100%"></div>
        <button class="btn solid" type="submit">검색</button>
      </form>
      <div class="chips" style="margin-top:10px">
        ${["검색대", "결빙", "인수인계", "위험성평가", "연말", "근무표"].map(k => `<a class="chip" href="#/search?q=${encodeURIComponent(k)}">${k}</a>`).join("")}
      </div>
    </div>

    ${!term ? `<div class="empty">${icon("search")}<b>검색어를 입력해 주세요</b><span>문서 제목·본문·태그와 구성원 이름을 함께 찾습니다.</span></div>` :
      (!posts.length && !people.length) ? `<div class="empty">${icon("x")}<b>'${esc(term)}'에 대한 결과가 없습니다</b><span>다른 검색어를 시도해 보세요.</span></div>` :
      `<div class="grid g-3" style="margin-bottom:14px">
        <div class="card kpi"><div class="lab">${icon("file", "sm")}문서</div><div class="val">${posts.length}</div><div class="sub">5개 카테고리 통합</div></div>
        <div class="card kpi"><div class="lab">${icon("users", "sm")}구성원</div><div class="val">${people.length}</div><div class="sub">이름·직무·태그</div></div>
        <div class="card kpi"><div class="lab">${icon("folder", "sm")}카테고리</div><div class="val">${new Set(posts.map(p => p.kind)).size}</div><div class="sub">결과가 있는 분류</div></div>
      </div>
      <div class="card sres">
        <div class="card-h">${icon("list", "sm")}<h3>문서 결과</h3><span style="margin-left:auto;font-size:11px;color:var(--ink-4)">최신순</span></div>
        ${posts.length ? `<div class="list">${posts.slice().sort((a, b) => b.date.localeCompare(a.date)).map(p => `
          <a class="li" href="#/${p.kind === "report" ? "reports" : p.kind}/p/${p.id}">
            <span class="body"><span class="ttl">${hl(p.title, term)}</span>
              <span class="sum">${hl(p.summary, term)}</span>
              <span class="meta"><span>${esc(KIND[p.kind].label)}</span><span class="sep">·</span><span>${esc(p.cat)}</span><span class="sep">·</span><span>${dateFull(p.date)}</span></span></span>
            <span class="right">${dateShort(p.date)}</span></a>`).join("")}</div>`
          : `<div class="empty" style="padding:28px">${icon("file")}<b>문서 결과가 없습니다</b></div>`}
      </div>
      ${people.length ? `<div class="card" style="margin-top:14px">
        <div class="card-h">${icon("users", "sm")}<h3>구성원 결과</h3></div>
        <div class="card-b" style="display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:10px">
          ${people.map(m => `<a class="card hoverable mem" href="#/about/member/${m.id}">
            <span class="av">${esc(m.name.slice(0, 1))}</span><b>${esc(m.name)}</b>
            <span class="role">${esc(m.role)}</span><span class="meta">${esc(m.team)} · ${esc(m.tel)}</span></a>`).join("")}
        </div></div>` : ""}`}
  </div>`;
}

/* ---------- 404 ---------- */
function page404(msg) {
  return `<div class="page"><div class="card empty" style="padding:70px 20px">
    ${icon("alert")}<b>${esc(msg || "페이지를 찾을 수 없습니다")}</b>
    <span>주소가 바뀌었거나 삭제된 문서입니다.</span>
    <div style="margin-top:16px"><a class="btn solid" href="#/">대시보드로</a></div>
  </div></div>`;
}

/* ---------- 실시간 시계 ---------- */
function startLive() {
  tick();
  state.timers.push(setInterval(tick, 1000));
}
function tick() {
  const n = nowParts();
  const clock = $("#dashClock");
  if (clock) clock.innerHTML = `${n.hh}:${n.mm}<small>:${n.ss}</small>`;
  const h = n.h, m = n.m, s = n.s;
  const isDay = h >= 7 && h < 19;
  const elapsed = isDay ? (h - 7) * 3600 + m * 60 + s : ((h >= 19 ? h - 19 : h + 5) * 3600 + m * 60 + s);
  const pct = Math.min(100, Math.round(elapsed / 43200 * 100));
  const rem = 43200 - elapsed;
  const rh = Math.floor(rem / 3600), rm = Math.floor((rem % 3600) / 60), rs = rem % 60;
  const p2 = v => String(v).padStart(2, "0");
  const remTxt = `${p2(rh)}:${p2(rm)}:${p2(rs)}`;
  const dr = $("#dashRemain"); if (dr) dr.textContent = remTxt;
  const sr = $("#shiftRemain"); if (sr) sr.textContent = `${p2(rh)}:${p2(rm)}`;
  const db = $("#dayBar"), dp = $("#dayPct"), nb = $("#nightBar"), np = $("#nightPct");
  if (db) db.style.width = (isDay ? pct : 100) + "%";
  if (dp) dp.textContent = isDay ? `진행 ${pct}%` : "종료";
  if (nb) nb.style.width = (isDay ? 0 : pct) + "%";
  if (np) np.textContent = isDay ? "대기" : `진행 ${pct}%`;
}

/* ---------- 알림 ---------- */
function notifHtml() {
  const unread = NOTIFS.filter(n => !lsGet("gs.read." + n.id, "")).length;
  return `<div class="drop-h"><b>알림 ${unread ? `<span style="color:var(--amber)">${unread}</span>` : ""}</b>
      <button data-act="notifAll">모두 읽음</button></div>
    <div class="drop-b">
      ${NOTIFS.map(n => `<a class="nt ${lsGet("gs.read." + n.id, "") ? "" : "unread"}" href="${n.to}" data-act="notifGo" data-id="${n.id}">
        <span class="d ${n.k}">${icon(n.k === "bad" ? "alert" : n.k === "warn" ? "clock" : n.k === "ok" ? "checkc" : "megaphone", "sm")}</span>
        <span style="min-width:0"><b>${esc(n.t)}</b><span>${esc(n.s)}</span><span class="mono" style="font-size:10px;color:var(--ink-4)">${esc(n.when)}</span></span>
      </a>`).join("")}
    </div>
    <div class="drop-f"><a href="#/notice/list">공지 전체 보기</a></div>`;
}
function updateNotifDot() {
  const unread = NOTIFS.filter(n => !lsGet("gs.read." + n.id, "")).length;
  const dot = $("#notifDot"); if (dot) dot.style.display = unread ? "block" : "none";
}

/* ---------- 검색 패널 ---------- */
function buildSearchPanel(q) {
  const panel = $("#searchPanel");
  const term = q.trim();
  if (!term) { panel.hidden = true; return; }
  const { posts, people } = searchAll(term);
  const top = posts.slice().sort((a, b) => b.date.localeCompare(a.date)).slice(0, 4);
  const ppl = people.slice(0, 2);
  panel.innerHTML = `
    ${top.length ? `<div class="sp-group">문서 ${posts.length}건</div>` + top.map(p => `
      <a class="sp-item" href="#/${p.kind === "report" ? "reports" : p.kind}/p/${p.id}">
        ${icon(KIND[p.kind].icon, "sm")}
        <span style="min-width:0"><span class="t">${hl(p.title, term)}</span><span class="m">${esc(KIND[p.kind].label)} · ${dateShort(p.date)}</span></span>
      </a>`).join("") : ""}
    ${ppl.length ? `<div class="sp-group">구성원</div>` + ppl.map(m => `
      <a class="sp-item" href="#/about/member/${m.id}">
        ${icon("user", "sm")}
        <span style="min-width:0"><span class="t">${hl(m.name, term)}</span><span class="m">${esc(m.role)} · ${esc(m.tel)}</span></span>
      </a>`).join("") : ""}
    ${!top.length && !ppl.length ? `<div class="sp-empty">'${esc(term)}' 결과가 없습니다</div>` : ""}
    <a class="sp-all" href="#/search?q=${encodeURIComponent(term)}">'${esc(term)}' 전체 검색 결과 ${posts.length + people.length}건 →</a>`;
  panel.hidden = false;
}

/* ---------- 로그인 ---------- */
function showLogin() {
  hideBootSplash();
  const g = $("#privGate"); if (g) g.hidden = true;
  $("#login").hidden = false;
  $("#app").hidden = true;
  applyLoginBg();
  const liq = window.__liquid; if (liq) { liq.resize(); liq.start(); }
  updateLoginClock();
  if (!state.loginTimer) state.loginTimer = setInterval(updateLoginClock, 1000);
}
function updateLoginClock() {
  const n = nowParts();
  const c = $("#lgClock"), d = $("#lgDate");
  if (c) c.textContent = `${n.hh}:${n.mm}`;
  if (d) d.textContent = `${n.mo}월 ${n.d}일 ${n.w}요일 · ${CFG.site}`;
}

/* ---------- 첫 로그인 · 개인정보 수집·이용 동의 게이트 ----------
   서버의 user.privacyAgreed 가 false(아직 동의 안 함)인 계정은 다른 화면으로 가기 전에
   이 카드만 보여 준다. 동의하면 POST /api/me/privacy-agree 로 시각을 저장하고,
   비밀번호 변경이 필요하면 #/me, 아니면 홈(#/)으로 이어진다. */
function needsPrivacyGate() {
  return !!(state.authed && AUTH.user && AUTH.user.privacyAgreed === false);
}
function showPrivacyGate() {
  const g = $("#privGate"); if (!g) return;
  $("#login").hidden = true;
  $("#app").hidden = true;
  g.hidden = false;
  const u = AUTH.user || {};
  const who = $("#pgWho");
  if (who) who.textContent = [u.name, u.loginId ? `(${u.loginId})` : "", "· 개인정보 동의 대기"].filter(Boolean).join(" ");
  const cb = $("#pgAgree"), btn = $("#pgGo"), msg = $("#pgMsg");
  if (cb) cb.checked = false;
  if (btn) { btn.disabled = true; btn.classList.remove("loading"); btn.textContent = "동의하고 계속하기"; }
  if (msg) { msg.textContent = ""; msg.classList.remove("on"); }
}
function hidePrivacyGate() { const g = $("#privGate"); if (g) g.hidden = true; }
async function onPrivacyAgree() {
  const cb = $("#pgAgree"), btn = $("#pgGo"), msg = $("#pgMsg");
  if (!cb || !cb.checked) return;
  if (msg) { msg.textContent = ""; msg.classList.remove("on"); }
  if (btn) { btn.disabled = true; btn.classList.add("loading"); }
  try {
    const res = await api("/api/me/privacy-agree", { method: "POST", body: { agreed: true } });
    if (res.user) AUTH.user = Object.assign({}, AUTH.user, res.user);
    hidePrivacyGate();
    const next = AUTH.user && AUTH.user.mustChangePassword ? "#/me" : "#/";
    if (location.hash === next) render(); else location.hash = next;
    toast("개인정보 수집·이용에 동의했습니다", "shieldc");
  } catch (e) {
    if (msg) { msg.textContent = e.message || "동의를 저장하지 못했습니다. 다시 시도해 주세요."; msg.classList.add("on"); }
    if (btn) { btn.disabled = false; btn.classList.remove("loading"); }
  }
}
