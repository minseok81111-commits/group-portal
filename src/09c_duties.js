<script>
/* ============================================================
   v40 — 안전보건 일정(#/duties) · 상시평가 현황 · 위험성 지도 · 월간 보고서
   ------------------------------------------------------------
   · 일정과 상시평가 현황은 관리자 화면이다(서버도 관리자만 허용한다).
   · 상시평가 현황은 포털에 남은 기록을 세어 보여 줄 뿐, 법정 의무를 다했는지 판정하지 않는다.
   ============================================================ */
const DUTY = { data: null, err: "", detail: null, detailId: "", detailErr: "", tplOpen: false, saving: false, month: "", cont: null, contErr: "", contSeq: 0 };
const DUTY_GROUPS = [
  { k: "late", t: "예정일이 지난 일정" }, { k: "soon", t: "곧 할 일정" }, { k: "ok", t: "예정된 일정" },
  { k: "done", t: "끝난 일정" }, { k: "off", t: "쓰지 않는 일정" }
];
const DUTY_TONE = { late: "late", soon: "soon", ok: "off", done: "ok", off: "off" };
const monthText = m => /^\d{4}-\d{2}$/.test(String(m || "")) ? `${Number(m.slice(0, 4))}년 ${Number(m.slice(5, 7))}월` : "";
const monthShift = (m, n) => { const i = Number(m.slice(0, 4)) * 12 + Number(m.slice(5, 7)) - 1 + n; return `${Math.floor(i / 12)}-${String(i % 12 + 1).padStart(2, "0")}`; };
const extLink = (url, text) => url ? `<a class="ext" href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(text)}</a>` : "";
const dutyStateHtml = d => `<span class="ib-st is-${DUTY_TONE[d.state] || "off"}">${esc(d.state === "done" ? "완료" : d.state === "off" ? "쓰지 않음" : d.ddayLabel)}</span>`;

/* ---------- 목록 ---------- */
function dutyRowHtml(d) {
  const sub = [d.cycleLabel, d.nextDueLabel ? `예정일 ${d.nextDueLabel}` : "", d.ownerName ? `담당 ${d.ownerName}` : ""].filter(Boolean).join(", ");
  return `<a class="ib-row" href="#/duties/p/${d.id}">
      <span class="ib-b"><span class="ib-k">${esc(d.category)}</span><b>${esc(d.title)}</b><span>${esc(sub)}</span>${d.lastDoneLabel ? `<span class="ib-when">최근 완료 ${esc(d.lastDoneLabel)}</span>` : ""}</span>
      ${dutyStateHtml(d)}${icon("chev", "sm")}</a>`;
}
function dutyLeadText(s) {
  if (s.late && s.soon) return `예정일이 지난 일정이 ${s.late}건, 곧 할 일정이 ${s.soon}건 있습니다.`;
  if (s.late) return `예정일이 지난 일정이 ${s.late}건 있습니다.`;
  if (s.soon) return `곧 할 일정이 ${s.soon}건 있습니다.`;
  return "예정일이 지난 일정이 없습니다.";
}
function dutyListHtml() {
  if (DUTY.err) return loadErrHtml("일정을 불러오지 못했습니다", DUTY.err, "dutyRetry");
  const d = DUTY.data;
  if (!d) return skRowsHtml(5);
  if (!d.items.length) return `<div class="card empty">${icon("cal")}<b>아직 등록한 일정이 없습니다</b><span>법에서 정한 점검과 교육 ${d.templates.length}가지를 골라 한 번에 넣을 수 있습니다.</span>
      <div class="empty-acts"><button class="btn solid sm" type="button" data-act="dutyTpl">기본 일정 불러오기</button><a class="btn ghost sm" href="#/duties/new">직접 추가</a></div></div>`;
  return `<p class="lead-line${d.summary.late ? " is-late" : ""}">${icon(d.summary.late ? "alert" : "checkc")}<span>${esc(dutyLeadText(d.summary))}</span></p>` + DUTY_GROUPS.map(g => {
    const rows = d.items.filter(x => x.state === g.k);
    if (!rows.length) return "";
    const list = `<div class="card ib-list">${rows.map(dutyRowHtml).join("")}</div>`;
    return g.k === "done" || g.k === "off"
      ? `<details class="fold"><summary>${g.t} <span>${rows.length}</span>${icon("chev", "sm")}</summary>${list}</details>`
      : `<section class="ib-sec" aria-labelledby="dtg-${g.k}"><h3 class="sec-t" id="dtg-${g.k}">${g.t} <span>${rows.length}</span></h3>${list}</section>`;
  }).join("");
}
/* 기본 일정 불러오기 — 우리 회사에 해당하는지 확인이 필요한 항목은 미리 골라 두지 않는다. */
function dutyTplHtml() {
  const d = DUTY.data;
  if (!DUTY.tplOpen || !d) return "";
  const left = d.templates.filter(t => !t.imported);
  if (!left.length) return `<div class="card pad tpl"><b>기본 일정을 모두 넣었습니다.</b><button class="btn ghost sm" type="button" data-act="dutyTpl">닫기</button></div>`;
  const row = t => `<label class="tpl-i"><input type="checkbox" name="dutyTpl" value="${esc(t.key)}"${t.checkNeeded ? "" : " checked"}>
      <span class="tpl-b"><b>${esc(t.title)}</b><span>${esc(t.cycleLabel)}, 첫 예정일 ${esc(dateFull(t.firstDue))}</span>
        <span class="tpl-n">${esc(t.note)}</span><span class="tpl-l">${esc(t.basis)} ${extLink(t.basisUrl, "원문 보기")}</span></span></label>`;
  const sure = left.filter(t => !t.checkNeeded), ask = left.filter(t => t.checkNeeded);
  return `<form class="card form-card tpl" id="dutyTplForm">
      <div class="fc-title">기본 일정 불러오기</div>
      <p class="tpl-lead">넣을 일정을 골라 주세요. 넣은 뒤에도 예정일과 담당자를 바꿀 수 있습니다.</p>
      ${sure.length ? `<fieldset class="tpl-set"><legend>대부분의 사업장에 해당</legend>${sure.map(row).join("")}</fieldset>` : ""}
      ${ask.length ? `<fieldset class="tpl-set"><legend>업종과 계약 조건을 확인한 뒤 선택</legend>${ask.map(row).join("")}</fieldset>` : ""}
      <div class="form-msg" id="dutyTplMsg"></div>
      <div class="form-actions"><button class="btn ghost" type="button" data-act="dutyTpl">닫기</button><button class="btn solid" id="dutyTplBtn" type="submit">선택한 일정 넣기</button></div>
      <p class="src-note">근거 확인일 ${esc(dateFull(d.basisCheckedAt))}. 법령은 바뀔 수 있으니 원문을 함께 확인해 주세요.</p>
    </form>`;
}
function pageDuties() {
  const cur = parseHash().q.get("tab") === "month" ? "month" : "list";
  return `<div class="page">
    <div class="pagehead compact"><div class="grow"><h2 class="ptitle">안전보건 일정</h2><p class="desc">법에서 정한 점검과 교육을 언제까지 해야 하는지 알려 주고, 한 일을 기록으로 남깁니다.</p></div></div>
    ${viewTabsHtml("dutyTabs", "안전보건 일정", [{ k: "list", t: "일정" }, { k: "month", t: "상시평가 현황" }], cur)}
    ${viewPanelHtml("dutyTabs", "list", cur, `<div class="dt-tools"><a class="btn solid sm" href="#/duties/new">${icon("plus", "sm")}일정 추가</a><button class="btn ghost sm" type="button" data-act="dutyTpl">기본 일정 불러오기</button><a class="btn ghost sm" href="/api/duties/export.xlsx" download>${icon("download", "sm")}엑셀 받기</a></div>
      <div id="dutyTplBox">${dutyTplHtml()}</div><div id="dutyList">${dutyListHtml()}</div>`)}
    ${viewPanelHtml("dutyTabs", "month", cur, `<div id="contBox">${continuousHtml()}</div>`)}
  </div>`;
}
function paintDuties() {
  const a = $("#dutyList"); if (a) a.innerHTML = dutyListHtml();
  const b = $("#dutyTplBox"); if (b) b.innerHTML = dutyTplHtml();
}
async function loadDuties() {
  try { DUTY.data = await api("/api/duties"); DUTY.err = ""; }
  catch (e) { DUTY.err = e.message; }
  paintDuties();
}
function toggleDutyTpl() {
  DUTY.tplOpen = !DUTY.tplOpen;
  const b = $("#dutyTplBox"); if (b) b.innerHTML = dutyTplHtml();
  if (DUTY.tplOpen && b && b.scrollIntoView) b.scrollIntoView({ block: "start", behavior: "smooth" });
}
async function onDutyTplSubmit() {
  const keys = $$('#dutyTplForm input[name="dutyTpl"]').filter(x => x.checked).map(x => x.value);
  const msg = $("#dutyTplMsg"), btn = $("#dutyTplBtn");
  const fail = m => { if (msg) { msg.textContent = m; msg.classList.add("on"); } };
  if (!keys.length) return fail("넣을 일정을 하나 이상 골라 주세요.");
  if (btn) btn.disabled = true;
  try {
    const d = await api("/api/duties/import-template", { method: "POST", body: { keys } });
    DUTY.tplOpen = false;
    toast(`일정 ${d.added}건을 넣었습니다`, "check");
    await loadDuties();
  } catch (e) { fail(e.message); if (btn) btn.disabled = false; }
}

/* ---------- 추가·고치기 양식 ---------- */
function dutyFieldsHtml(d, meta) {
  const v = d || {}, opt = (list, cur, val, lab) => list.map(x => `<option value="${esc(val(x))}"${val(x) === cur ? " selected" : ""}>${esc(lab(x))}</option>`).join("");
  return `<div class="fld"><label for="dtTitle">일정 이름</label><input class="input" id="dtTitle" type="text" maxlength="120" value="${esc(v.title || "")}" placeholder="예: 소화기 월간 점검"></div>
      <div class="fld-row">
        <div class="fld"><label for="dtCycle">주기</label><select class="select" id="dtCycle">${opt(meta.cycles, v.cycle || "monthly", x => x.key, x => x.label)}</select></div>
        <div class="fld"><label for="dtDue">다음 예정일</label><input class="input" id="dtDue" type="date" value="${esc(v.nextDue || "")}"></div>
      </div>
      <div class="fld-row">
        <div class="fld"><label for="dtCat">분류</label><select class="select" id="dtCat">${opt(meta.categories, v.category || "기타", x => x, x => x)}</select></div>
        <div class="fld"><label for="dtOwner">담당자 <em>선택</em></label><input class="input" id="dtOwner" type="text" maxlength="40" value="${esc(v.ownerName || "")}" placeholder="이름"></div>
      </div>
      <div class="fld"><label for="dtNote">할 일 안내 <em>선택</em></label><textarea class="input" id="dtNote" rows="2" maxlength="500" placeholder="무엇을 확인하고 어떤 서류를 남기는지 적어 주세요">${esc(v.note || "")}</textarea></div>
      <div class="fld"><label for="dtBasis">근거 <em>선택</em></label><input class="input" id="dtBasis" type="text" maxlength="300" value="${esc(v.basis || "")}" placeholder="법령 이름과 조항 또는 사내 기준"></div>
      <div class="fld"><label for="dtUrl">근거 주소 <em>선택</em></label><input class="input" id="dtUrl" type="url" maxlength="500" value="${esc(v.basisUrl || "")}" placeholder="https://"></div>`;
}
function dutyFormBody() {
  const val = id => (($("#" + id) && $("#" + id).value) || "").trim();
  return { title: val("dtTitle"), cycle: val("dtCycle"), nextDue: val("dtDue"), category: val("dtCat"), ownerName: val("dtOwner"), note: val("dtNote"), basis: val("dtBasis"), basisUrl: val("dtUrl") };
}
const DUTY_META = {
  cycles: [{ key: "weekly", label: "매주" }, { key: "monthly", label: "매월" }, { key: "quarterly", label: "분기마다" }, { key: "half", label: "반기마다" }, { key: "yearly", label: "매년" }, { key: "biennial", label: "2년마다" }, { key: "once", label: "한 번만" }],
  categories: ["위험성평가", "산업안전보건위원회", "안전보건교육", "건강진단", "중대재해 예방", "도급 안전", "계절 대비", "기타"]
};
function pageDutyNew() {
  return `<div class="page">
    <a class="backbtn" href="#/duties">${icon("chev-l", "sm")}안전보건 일정</a>
    <div class="pagehead compact"><div class="grow"><h2 class="ptitle">일정 추가</h2><p class="desc">예정일이 가까워지면 관리자의 할 일에 자동으로 올라옵니다.</p></div></div>
    <form class="card form-card" id="dutyForm" autocomplete="off" novalidate>${dutyFieldsHtml(null, DUTY_META)}
      <div class="form-msg" id="dutyMsg"></div>
      <div class="form-actions"><a class="btn ghost" href="#/duties">취소</a><button class="btn solid" id="dutySave" type="submit">일정 추가</button></div>
    </form>
  </div>`;
}
async function onDutySave() {
  const id = DUTY.detail && parseHash().segs[1] === "p" ? DUTY.detail.duty.id : 0;
  const msg = $("#dutyMsg"), btn = $("#dutySave");
  if (msg) msg.classList.remove("on");
  if (btn) btn.disabled = true;
  try {
    const d = await api(id ? "/api/duties/" + id : "/api/duties", { method: id ? "PATCH" : "POST", body: dutyFormBody() });
    toast(id ? "일정을 저장했습니다" : "일정을 추가했습니다", "check");
    if (id) await loadDutyDetail(id); else go("#/duties/p/" + d.duty.id);
  } catch (e) {
    if (msg) { msg.textContent = e.message; msg.classList.add("on"); }
    if (btn) btn.disabled = false;
  }
}

/* ---------- 상세 · 완료 기록 ---------- */
function dutyDetailHtml() {
  if (DUTY.detailErr) return `<div class="card empty">${icon("alert")}<b>일정을 불러오지 못했습니다</b><span>${esc(DUTY.detailErr)}</span><a class="btn ghost sm" href="#/duties">목록으로</a></div>`;
  if (!DUTY.detail) return skRowsHtml(2);
  const { duty: d, logs, today } = DUTY.detail;
  const kv = [["예정일", d.nextDue ? `${dateFull(d.nextDue)} (${weekday(d.nextDue)})` : "없음"], ["주기", d.cycleLabel], ["담당자", d.ownerName || "정하지 않음"], ["최근 완료", d.lastDone ? dateFull(d.lastDone) : "기록 없음"]];
  const open = d.active && d.nextDue;
  return `<div class="fp-detail-head"><div class="chips">${dutyStateHtml(d)}<span class="pp-cat">${esc(d.category)}</span></div><h2 class="fp-dtitle">${esc(d.title)}</h2></div>
    <div class="card pad">
      <dl class="kv">${kv.map(([k, v]) => `<div><dt>${k}</dt><dd>${esc(v)}</dd></div>`).join("")}</dl>
      ${d.note ? `<p class="dt-note">${esc(d.note)}</p>` : ""}
      ${d.checkNeeded ? `<p class="notice-line is-soon">${icon("alert", "sm")}<span>업종과 계약 조건에 따라 해당하지 않을 수 있습니다. 근거를 확인한 뒤 맞지 않으면 ‘쓰지 않기’로 바꿔 주세요.</span></p>` : ""}
      ${d.basis ? `<p class="src-note">근거: ${esc(d.basis)} ${extLink(d.basisUrl, "원문 보기")}${d.tplKey ? ` (확인일 ${esc(dateFull(DUTY.detail.basisCheckedAt))})` : ""}</p>` : ""}
    </div>
    ${open ? `<form class="card form-card" id="dutyDoneForm" autocomplete="off" novalidate>
      <div class="fc-title">완료 기록 남기기</div>
      <div class="fld"><label for="dtDone">실시한 날</label><input class="input" id="dtDone" type="date" max="${esc(today)}" value="${esc(today)}"></div>
      <div class="fld"><label for="dtMemo">한 내용 <em>선택</em></label><textarea class="input" id="dtMemo" rows="2" maxlength="1000" placeholder="참석 인원, 확인한 내용, 다음에 챙길 점"></textarea></div>
      <div class="fld"><label for="dtPhoto">사진 <em>선택</em></label><input class="ps-file-input" id="dtPhoto" type="file" accept="image/*,.heic,.heif"></div>
      <div class="form-msg" id="dutyDoneMsg"></div>
      <div class="form-actions"><button class="btn solid" id="dutyDoneBtn" type="submit">${icon("check", "sm")}완료로 기록</button></div>
    </form>` : ""}
    <section class="ib-sec" aria-labelledby="dtLogs"><h3 class="sec-t" id="dtLogs">완료 기록 <span>${logs.length}</span></h3>
      ${logs.length ? `<div class="card ib-list">${logs.map(l => `<div class="ib-row is-static"><span class="ib-ic is-ok" aria-hidden="true">${icon("check")}</span>
        <span class="ib-b"><b>${esc(l.doneLabel)}에 완료</b>${l.memo ? `<span class="is-wrap">${esc(l.memo)}</span>` : ""}<span class="ib-when">${esc([`기록 ${l.byName}`, l.dueLabel ? `예정일 ${l.dueLabel}분` : "예정일은 그대로 둠"].join(", "))}</span>${l.photoUrl ? `<a class="ext" href="${esc(l.photoUrl)}" target="_blank" rel="noopener">사진 보기</a>` : ""}</span>
        <button class="btn ghost sm" type="button" data-act="dutyUndo" data-id="${l.id}" data-d="${esc(l.doneLabel)}">지우기</button></div>`).join("")}</div>`
      : `<div class="card empty is-s"><b>아직 완료 기록이 없습니다</b><span>한 일을 기록하면 다음 예정일이 자동으로 정해집니다.</span></div>`}
    </section>
    <details class="fold is-card" id="dutyEdit"><summary>일정 고치기${icon("chev", "sm")}</summary>
      <form class="form-card" id="dutyForm" autocomplete="off" novalidate>${dutyFieldsHtml(d, DUTY.detail)}
        <div class="form-msg" id="dutyMsg"></div>
        <div class="form-actions">${logs.length ? "" : `<button class="btn ghost is-bad" type="button" data-act="dutyDel">삭제</button>`}<button class="btn ghost" type="button" data-act="dutyActive" data-v="${d.active ? "0" : "1"}">${d.active ? "쓰지 않기" : "다시 쓰기"}</button><button class="btn solid" id="dutySave" type="submit">저장</button></div>
      </form></details>`;
}
function pageDutyDetail(id) {
  if (DUTY.detailId !== String(id)) { DUTY.detailId = String(id); DUTY.detail = null; DUTY.detailErr = ""; }
  return `<div class="page"><a class="backbtn" href="#/duties">${icon("chev-l", "sm")}안전보건 일정</a><div class="dt-detail" id="dutyDetail">${dutyDetailHtml()}</div></div>`;
}
async function loadDutyDetail(id) {
  try { const d = await api("/api/duties/" + encodeURIComponent(id)); if (DUTY.detailId !== String(id)) return; DUTY.detail = d; DUTY.detailErr = ""; }
  catch (e) { if (DUTY.detailId !== String(id)) return; DUTY.detail = null; DUTY.detailErr = e.message; }
  const el = $("#dutyDetail");
  if (el) { el.innerHTML = dutyDetailHtml(); try { enhanceFileInputs(el); } catch (e) {} }
}
async function onDutyDone() {
  const cur = DUTY.detail && DUTY.detail.duty;
  if (!cur || DUTY.saving) return;
  const msg = $("#dutyDoneMsg"), btn = $("#dutyDoneBtn");
  if (msg) msg.classList.remove("on");
  DUTY.saving = true; if (btn) btn.disabled = true;
  try {
    const f = (($("#dtPhoto") && $("#dtPhoto").files) || [])[0];
    const attachmentId = f ? await uploadPhotoFile(f) : null;
    const d = await api(`/api/duties/${cur.id}/logs`, { method: "POST", body: { doneDate: ($("#dtDone") && $("#dtDone").value) || "", memo: (($("#dtMemo") && $("#dtMemo").value) || "").trim(), attachmentId, due: cur.nextDue } });
    toast(!d.covers ? "지난 기간의 기록으로 남겼습니다. 예정일은 그대로입니다" : d.duty.nextDueLabel ? `완료로 기록했습니다. 다음 예정일은 ${d.duty.nextDueLabel}입니다` : "완료로 기록했습니다", "check");
    await loadDutyDetail(cur.id);
  } catch (e) {
    if (msg) { msg.textContent = e.message; msg.classList.add("on"); }
    if (btn) btn.disabled = false;
  } finally { DUTY.saving = false; }
}
async function dutyAction(act, el) {
  const d = DUTY.detail && DUTY.detail.duty;
  if (!d) return;
  try {
    if (act === "dutyUndo") {
      if (!confirm(`${el.dataset.d} 완료 기록을 지울까요?\n이 기록으로 넘어간 예정일은 되돌아갑니다.`)) return;
      await api(`/api/duties/${d.id}/logs/${el.dataset.id}`, { method: "DELETE" });
      toast("완료 기록을 지웠습니다", "check");
    } else if (act === "dutyActive") {
      await api("/api/duties/" + d.id, { method: "PATCH", body: { active: el.dataset.v === "1" } });
      toast(el.dataset.v === "1" ? "일정을 다시 씁니다" : "할 일에서 뺐습니다. 기록은 그대로 남습니다", "check");
    } else if (act === "dutyDel") {
      if (!confirm(`‘${d.title}’ 일정을 삭제할까요?\n삭제한 일정은 되돌릴 수 없습니다.`)) return;
      await api("/api/duties/" + d.id, { method: "DELETE" });
      toast("일정을 삭제했습니다", "check");
      return go("#/duties");
    }
    await loadDutyDetail(d.id);
  } catch (e) { toast(e.message, "alert"); }
}

/* ---------- 상시평가 현황 (월 1회 평가 · 주간 회의 · 매 작업일 TBM) ---------- */
const CONT_CHIP = { done: ["ok", "기록 있음"], partial: ["soon", "평가 기록 필요"], none: ["late", "기록 없음"], now: ["now", "이번 주"], future: ["off", "예정"] };
const contChip = (s, t) => { const c = CONT_CHIP[s] || CONT_CHIP.none; return `<span class="ib-st is-${c[0]}">${t || c[1]}</span>`; };
function continuousLead(d) {
  if (d.isFuture) return "아직 시작하지 않은 달입니다.";
  const miss = [];
  if (d.monthly.state !== "done") miss.push("월 1회 근로자 참여 평가");
  const w = d.weekly.weeks.filter(x => x.state === "none").length; if (w) miss.push(`주간 회의 ${w}주`);
  const t = d.daily.days.filter(x => x.state === "none").length; if (t) miss.push(`TBM ${t}일`);
  return miss.length ? `기록이 비어 있는 것은 ${miss.join(", ")}입니다.` : "지금까지의 기록이 모두 있습니다.";
}
function continuousHtml() {
  if (DUTY.contErr) return loadErrHtml("상시평가 현황을 불러오지 못했습니다", DUTY.contErr, "contRetry");
  const d = DUTY.cont;
  if (!d) return skRowsHtml(4);
  const m = d.monthly, dutyLink = (ref, key) => ref ? `<a class="btn ghost sm" href="#/duties/p/${ref.id}">완료 기록 남기기</a>` : `<button class="btn ghost sm" type="button" data-act="contAdd" data-k="${key}">일정에 추가</button>`;
  const lead = (d.daily.days[0].dow + 6) % 7;
  const cell = x => {
    const n = Number(x.date.slice(8)), t = x.state === "done" ? `${x.sessions}회` : x.state === "future" ? "" : x.state === "now" ? "오늘" : "없음";
    const say = `${n}일 ${x.state === "done" ? `TBM ${x.sessions}회, 서명 ${x.signed}/${x.invited}명` : x.state === "future" ? "예정" : "TBM 기록 없음"}`;
    return `<li class="cal-d is-${x.state}" title="${esc(say)}" aria-label="${esc(say)}"><b>${n}</b><span>${t}</span></li>`;
  };
  return `<div class="mon-nav"><button class="iconbtn" type="button" data-act="contMonth" data-v="-1" aria-label="이전 달">${icon("chev-l", "sm")}</button><b>${esc(d.label)}</b><button class="iconbtn" type="button" data-act="contMonth" data-v="1" aria-label="다음 달"${d.isCurrent || d.isFuture ? " disabled" : ""}>${icon("chev", "sm")}</button></div>
    <p class="lead-line${/비어/.test(continuousLead(d)) ? " is-late" : ""}">${icon(/비어/.test(continuousLead(d)) ? "alert" : "checkc")}<span>${esc(continuousLead(d))}</span></p>
    <section class="card pad ct-sec" aria-labelledby="ct1"><div class="ct-h"><h3 id="ct1">월 1회 근로자 참여 평가</h3>${m.state === "none" && d.isCurrent ? contChip("future", "아직 없음") : contChip(m.state)}</div>
      ${m.logs.length ? `<p>${m.logs.map(l => `${esc(l.doneLabel)}에 평가했습니다.${l.memo ? ` ${esc(l.memo)}` : ""}`).join("<br>")}</p>` : ""}
      <p>${m.count ? `위험요인 의견 ${m.count}건이 들어왔고, 근로자 ${m.participants}명이 참여했습니다. 그 가운데 ${m.resolved}건을 조치했습니다.` : "이 달에 들어온 위험요인 의견이 없습니다."}</p>
      ${m.state === "partial" ? `<p>의견을 모아 위험성을 결정하고 알린 날을 완료 기록으로 남겨 주세요.</p>` : ""}
      <div class="ct-a">${m.state === "done" ? "" : dutyLink(m.duty, "risk_monthly")}<a class="btn ghost sm" href="#/risk-voice?tab=list">의견 보기</a></div></section>
    <section class="card pad ct-sec" aria-labelledby="ct2"><div class="ct-h"><h3 id="ct2">주간 안전점검회의</h3><span class="ct-n">${d.weekly.done}주 / ${d.weekly.past}주</span></div>
      <ul class="wk">${d.weekly.weeks.map(w => `<li><span class="wk-l"><b>${w.no}주</b><span>${esc(w.label)}</span></span><span class="wk-m">${esc(w.logs.map(l => l.memo).filter(Boolean).join(", "))}</span>${contChip(w.state)}</li>`).join("")}</ul>
      <div class="ct-a">${dutyLink(d.weekly.duty, "risk_weekly")}</div></section>
    <section class="card pad ct-sec" aria-labelledby="ct3"><div class="ct-h"><h3 id="ct3">매 작업일 TBM</h3><span class="ct-n">${d.daily.done}일 / ${d.daily.past}일</span></div>
      <div class="cal-w" aria-hidden="true">${["월", "화", "수", "목", "금", "토", "일"].map(x => `<span>${x}</span>`).join("")}</div>
      <ul class="cal">${lead ? `<li class="cal-x" style="grid-column:span ${lead}" aria-hidden="true"></li>` : ""}${d.daily.days.map(cell).join("")}</ul>
      <p class="src-note">근무가 없는 날도 ‘없음’으로 보입니다.</p>
      <div class="ct-a"><a class="btn ghost sm" href="#/tbm/new">TBM 개설하기</a><a class="btn ghost sm" href="#/tbm">TBM 목록</a></div></section>
    <details class="fold is-card"><summary>왜 이 세 가지를 보나요?${icon("chev", "sm")}</summary><div class="fold-b">
      <p>${esc(d.basis.rule)} 제16조는 최초평가 뒤 매월 1회 이상 근로자가 참여하는 평가를 하면 정기평가를 한 것으로 봅니다. 주간 회의와 매 작업일 TBM은 평가 결과를 공유하고 확인하는 방법으로 함께 정하고 있습니다.</p>
      <p>상시 근로자 50명 이상 사업장은 ${esc(dateFull(d.basis.penaltyFrom))}부터 위험성평가를 하지 않거나 근로자를 참여시키지 않으면 과태료가 부과됩니다.</p>
      <p>이 화면은 포털에 남은 기록만 셉니다. 법정 의무를 다했는지는 실제로 한 내용과 서류로 확인해 주세요.</p>
      <ul class="src-list">${d.basis.sources.map(s => `<li>${extLink(s.url, s.label)}</li>`).join("")}</ul><p class="src-note">확인일 ${esc(dateFull(d.basis.checkedAt))}</p></div></details>`;
}
async function loadContinuous(month) {
  if (month) DUTY.month = month;
  const seq = ++DUTY.contSeq;
  try { const d = await api("/api/continuous-assessment" + (DUTY.month ? "?month=" + DUTY.month : "")); if (seq !== DUTY.contSeq) return; DUTY.cont = d; DUTY.month = d.month; DUTY.contErr = ""; }
  catch (e) { if (seq !== DUTY.contSeq) return; DUTY.contErr = e.message; }
  const el = $("#contBox"); if (el) el.innerHTML = continuousHtml();
}
async function addContinuousDuty(key) {
  try { await api("/api/duties/import-template", { method: "POST", body: { keys: [key] } }); toast("안전보건 일정에 넣었습니다", "check"); loadDuties(); loadContinuous(); }
  catch (e) { toast(e.message, "alert"); }
}
function hydrateDuties(segs) {
  if (segs[1] === "p") return loadDutyDetail(segs[2]);
  if (segs[1] === "new") return;
  loadDuties();
  if (parseHash().q.get("tab") === "month") loadContinuous();
}

/* ---------- 위험성 지도 — 가능성 × 중대성, 개선 전과 개선 후를 나란히 ---------- */
const RISK_ZONES = [
  { k: "hi", t: "바로 개선", r: "15~20점", d: "허용 불가, 중대한", min: 15 },
  { k: "mid", t: "계획해서 개선", r: "6~12점", d: "상당한, 경미한", min: 6 },
  { k: "lo", t: "현재 대책 유지", r: "1~5점", d: "허용 가능한, 수용 가능한", min: 1 }
];
const riskZoneOf = s => RISK_ZONES.find(z => s >= z.min) || RISK_ZONES[2];
function riskMapHtml(rm) {
  if (!rm || !rm.rated) return repEmptyHtml("이 기간에 위험성 점수를 매긴 활동보고서가 없습니다.");
  const grid = (cells, title, id) => `<figure class="rm" aria-labelledby="${id}"><figcaption id="${id}">${title}</figcaption>
      <div class="rm-g"><span class="rm-y">가능성</span>${cells.map(row => `<span class="rm-yl">${row[0].likelihood}</span>${row.map(c => {
        const say = `${title}: 가능성 ${c.likelihood}, 중대성 ${c.severity}, ${c.score}점, ${c.count}건`;
        return `<span class="rm-c is-${riskZoneOf(c.score).k}${c.count ? " has" : ""}" title="${esc(say)}"${c.count ? ` role="img" aria-label="${esc(say)}"` : ' aria-hidden="true"'}>${c.count ? `<b>${c.count}</b>` : ""}</span>`;
      }).join("")}`).join("")}<span class="rm-o"></span>${[1, 2, 3, 4].map(n => `<span class="rm-xl">${n}</span>`).join("")}<span class="rm-x">중대성</span></div></figure>`;
  const inZone = (cells, z) => cells.flat().filter(c => riskZoneOf(c.score).k === z.k).reduce((a, c) => a + c.count, 0);
  const lead = rm.compared ? `개선 전후를 비교한 ${rm.compared}건 가운데 ${rm.lowered}건의 위험성이 낮아졌습니다. 평균 점수는 ${rm.avgBefore}점에서 ${rm.avgAfter}점이 되었습니다.` : `위험성을 매긴 ${rm.rated}건이 있습니다. 개선 후 점수를 적으면 전후를 비교해 보여 줍니다.`;
  return `<p class="rm-lead">${lead}</p>
    <div class="rm-two">${grid(rm.before, "개선 전", "rmA")}${rm.compared ? grid(rm.after, "개선 후", "rmB") : ""}</div>
    <table class="rm-t"><caption>위험성 크기별 건수</caption><thead><tr><th scope="col">구분</th><th scope="col">점수</th><th scope="col">개선 전</th><th scope="col">개선 후</th></tr></thead>
      <tbody>${RISK_ZONES.map(z => `<tr><th scope="row"><i class="rm-k is-${z.k}" aria-hidden="true"></i>${z.t}<span>${z.d}</span></th><td>${z.r}</td><td>${inZone(rm.before, z)}건</td><td>${rm.compared ? inZone(rm.after, z) + "건" : "없음"}</td></tr>`).join("")}</tbody></table>
    <p class="src-note">안전지킴이 활동보고서 ${rm.rated}건 기준이며, 개선 후 점수는 적은 보고서만 셉니다.</p>`;
}

/* ---------- 월간 보고서 (관리자) — 결론을 확인하고 워드로 받는다 ---------- */
const MREP = { month: "", conclusion: "", request: "", auto: "", loading: false, err: "" };
function mrepMonths() { const t = kstTodayStr().slice(0, 7); return Array.from({ length: 12 }, (_, i) => monthShift(t, -i)); }
function monthlyReportCardHtml() {
  if (!isAdmin()) return "";
  if (!MREP.month) MREP.month = mrepMonths()[0];
  return `<details class="fold is-card mrep" id="mrep"><summary><span class="mrep-t"><b>안전보건 월간 보고서</b><span>결론을 확인하고 워드 파일로 받습니다</span></span>${icon("chev", "sm")}</summary>
      <form class="form-card" id="mrepForm" novalidate>
        <div class="fld"><label for="mrepMonth">보고할 달</label><select class="select" id="mrepMonth">${mrepMonths().map(m => `<option value="${m}"${m === MREP.month ? " selected" : ""}>${monthText(m)}</option>`).join("")}</select></div>
        <div class="fld"><label for="mrepText">결론 <em>기록에서 자동으로 쓴 문장입니다. 고쳐 쓸 수 있습니다</em></label><textarea class="input" id="mrepText" rows="4" maxlength="1000">${esc(MREP.conclusion)}</textarea></div>
        <div class="fld"><label for="mrepReq">요청드릴 사항 <em>선택</em></label><textarea class="input" id="mrepReq" rows="2" maxlength="1000" placeholder="보고받는 분이 결정하거나 도와줄 일을 적어 주세요">${esc(MREP.request)}</textarea></div>
        <div class="form-msg" id="mrepMsg"></div>
        <div class="form-actions"><button class="btn ghost" type="button" data-act="mrepAuto">자동 문장으로 되돌리기</button><button class="btn solid" id="mrepBtn" type="submit">${icon("download", "sm")}워드 파일 받기</button></div>
      </form></details>`;
}
async function loadMonthlyConclusion() {
  if (!isAdmin() || MREP.loading) return;
  const m = MREP.month; MREP.loading = true;
  try { const d = await api("/api/reports/monthly?month=" + m); if (m === MREP.month) { MREP.auto = d.conclusion || ""; MREP.conclusion = MREP.auto; const el = $("#mrepText"); if (el) el.value = MREP.conclusion; } }
  catch (e) { const el = $("#mrepMsg"); if (el) { el.textContent = e.message; el.classList.add("on"); } }
  finally { MREP.loading = false; if (m !== MREP.month) loadMonthlyConclusion(); }
}
/* 서버가 만든 문서를 파일로 받는다(내용을 함께 보내야 해서 주소 링크 대신 요청으로 받는다). */
async function downloadPost(path, body, fallbackName) {
  let res;
  try { res = await fetch(path, { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }); }
  catch (e) { throw new Error(koError(0)); }
  if (!res.ok) { let d = null; try { d = await res.json(); } catch (e) {} if (res.status === 401) onSessionExpired(); throw new Error((d && d.error) || koError(res.status)); }
  const cd = res.headers.get("Content-Disposition") || "", m = cd.match(/filename\*=UTF-8''([^;]+)/i);
  let name = fallbackName; try { if (m) name = decodeURIComponent(m[1]); } catch (e) {}
  const url = URL.createObjectURL(await res.blob());
  const a = document.createElement("a"); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}
async function onMonthlyReport() {
  const btn = $("#mrepBtn"), msg = $("#mrepMsg");
  if (msg) msg.classList.remove("on");
  if (btn) btn.disabled = true;
  try {
    await downloadPost("/api/reports/monthly.docx", { month: MREP.month, conclusion: (($("#mrepText") && $("#mrepText").value) || "").trim(), request: (($("#mrepReq") && $("#mrepReq").value) || "").trim() }, `안전보건 월간 보고서 ${monthText(MREP.month)}.docx`);
    toast("워드 파일을 받았습니다", "check");
  } catch (e) { if (msg) { msg.textContent = e.message; msg.classList.add("on"); } toast(e.message, "alert"); }
  finally { if (btn) btn.disabled = false; }
}
