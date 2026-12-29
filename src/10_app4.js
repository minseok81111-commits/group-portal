
"use strict";

/* ---------- 확인 버튼 ---------- */
function ackHtml(p) {
  const acked = READS[p.id] || "";
  return acked
    ? `<button class="btn done" data-act="ack" data-id="${p.id}">${icon("checkc", "sm")}확인 완료</button>
       <span class="ackstate">${icon("checkc", "sm")}${esc(acked)} 기록됨</span>`
    : `<button class="btn solid" data-act="ack" data-id="${p.id}">${icon("check", "sm")}확인했습니다</button>
       <span style="font-size:var(--fs-2xs);color:var(--ink-4);align-self:center">확인 기록이 남습니다</span>`;
}
function stamp() { const n = nowParts(); return `${n.mo}/${n.d} ${n.hh}:${n.mm}`; }

/* ---------- 주소 표시 시트 ---------- */
function showSheet(to) {
  const sheet = $("#sheet");
  const input = $("#sheetUrl");
  const url = to || location.hash || "#/";
  if (input) input.value = url;
  sheet.hidden = false;
  if (input) { input.focus(); input.select(); }
}

/* ---------- 드롭다운 ---------- */
function closeNotif() { const d = $("#notifDrop"); if (d) d.hidden = true; }
function closePanel() { const p = $("#searchPanel"); if (p) p.hidden = true; }

/* ---------- 클릭 위임 ---------- */
document.addEventListener("click", function (e) {
  if (e.target.id === "palette") { closePalette(true); return; }
  if (e.target.closest("#palList a")) closePalette();
  if (!e.target.closest("#searchBox")) closePanel();
  if (!e.target.closest("#notifDrop") && !e.target.closest("#notifBtn")) closeNotif();
  // QR 모달 바깥(배경)을 누르면 닫기
  if (TBM.qrModal && e.target && e.target.id === "tbmQrModal") { closeTbmQrModal(); return; }

  const el = e.target.closest("[data-act]");
  if (!el) return;
  const act = el.dataset.act;

  switch (act) {
    case "go":
      e.preventDefault(); go(el.dataset.to); break;

    case "group": {
      e.preventDefault(); e.stopPropagation();
      const k = el.dataset.k;
      state.openGroup = state.openGroup === k ? null : k;
      renderNav();
      break;
    }

    case "acc": {
      e.preventDefault();
      accToggleKey(el.dataset.k);
      const root = el.closest ? el.closest(".acc") : null;
      if (root) {
        root.querySelectorAll(".acc-item").forEach(item => {
          const on = item.dataset.acc === state.openAcc;
          item.classList.toggle("open", on);
          const btn = item.querySelector(".acc-btn");
          if (btn) btn.setAttribute("aria-expanded", on ? "true" : "false");
          const panel = item.querySelector(".acc-panel");
          if (panel) panel.setAttribute("aria-hidden", on ? "false" : "true");
        });
      }
      break;
    }

    case "back": e.preventDefault(); back(); break;

    /* v40 — 화면 안 탭 · 할 일과 알림 · 빠른 검색 · 임시저장 · 글씨 크기 */
    case "vtab": selectViewTab(el.dataset.tabs, el.dataset.k); break;
    case "palette": openPalette(); break;
    case "bootRetry": el.disabled = true; el.textContent = "연결 확인 중…"; boot(true); break;
    case "palClose": closePalette(true); break;
    case "inboxRetry": INBOX.err = ""; loadInbox(); break;
    case "recRetry": INBOX.recErr = ""; loadMyRecords(); break;
    case "recFilter": { INBOX.recFilter = el.dataset.f; const box = $("#ibMine"); if (box) box.innerHTML = myRecordsHtml(); break; }
    case "alertGo": readAlerts({ ids: [Number(el.dataset.id)] }); break;   // 링크 이동은 그대로 이어진다
    case "alertAll": readAlerts({ all: true }); break;
    case "draftReset": draftReset(el.dataset.k); break;
    case "fontSet": setFontScale(el.value); break;
    case "weInsert": insertWorkEnv(); break;
    case "tbmFromRisk": tbmFillFromRisk(el.dataset.id); break;
    /* v40 — 안전보건 일정 · 상시평가 현황 · 월간 보고서 */
    case "kpStep": if (el.dataset.s === "5" && !keeperV34Ensure().proposalOpen) { keeperV34Ensure().proposalOpen = true; paintKeeperProposal(); } scrollToEl("#kpS" + el.dataset.s); break;
    case "dutyRetry": DUTY.err = ""; loadDuties(); break;
    case "dutyTpl": toggleDutyTpl(); break;
    case "dutyUndo": case "dutyActive": case "dutyDel": dutyAction(act, el); break;
    case "contRetry": DUTY.contErr = ""; loadContinuous(); break;
    case "contMonth": loadContinuous(monthShift(DUTY.month, Number(el.dataset.v))); break;
    case "contAdd": addContinuousDuty(el.dataset.k); break;
    case "mrepAuto": MREP.conclusion = MREP.auto; if ($("#mrepText")) $("#mrepText").value = MREP.auto; break;

    case "theme": toggleTheme(); break;

    case "themeSet": setThemePref(el.value); break;

    case "notif": {
      const d = $("#notifDrop");
      d.innerHTML = notifHtml();
      d.hidden = !d.hidden;
      break;
    }

    case "notifAll": {
      NOTIFS.forEach(n => lsSet("gs.read." + n.id, "1"));
      updateNotifDot();
      $("#notifDrop").innerHTML = notifHtml();
      toast("모든 알림을 읽음으로 표시했습니다");
      break;
    }

    case "notifGo":
      lsSet("gs.read." + el.dataset.id, "1");
      updateNotifDot();
      closeNotif();
      break;

    case "ack": {
      const id = el.dataset.id;
      const p = byId(id);
      if (!p) break;
      const checked = !READS[id];
      el.disabled = true;
      api(`/api/posts/${encodeURIComponent(id)}/read`, { method: "POST", body: { checked } })
        .then(res => {
          if (res.checked) { READS[id] = res.readLabel; toast(p.pinned ? "중요 공지를 확인 처리했습니다" : "확인 처리되었습니다"); }
          else { delete READS[id]; toast("확인 기록을 취소했습니다", "refresh"); }
          const area = $("#ackArea");
          if (area) area.innerHTML = ackHtml(p);
        })
        .catch(err => { toast(err.message || "확인 기록을 저장하지 못했습니다.", "alert"); el.disabled = false; });
      break;
    }

    case "file": {
      e.preventDefault();
      if (el.dataset.real === "1" && el.dataset.id) {
        window.location.href = `/api/attachments/${el.dataset.id}/download`;
      } else {
        toast(`샘플 자료라 저장된 파일이 없습니다: ${el.dataset.n}`, "file");
      }
      break;
    }

    case "del": {
      const id = el.dataset.id, title = el.dataset.title || id, route = el.dataset.route || "notice";
      if (typeof confirm === "function" && !confirm(`'${title}' 문서를 삭제할까요?\n삭제한 문서는 되돌릴 수 없습니다.`)) break;
      el.disabled = true;
      api(`/api/posts/${encodeURIComponent(id)}`, { method: "DELETE" })
        .then(() => refreshBootstrap())
        .then(() => { toast("문서를 삭제했습니다", "check"); go(`#/${route}/list`); })
        .catch(err => { toast(err.message || "삭제하지 못했습니다.", "alert"); el.disabled = false; });
      break;
    }

    case "copy": {
      const to = el.dataset.to || location.hash;
      showSheet(to);
      break;
    }

    case "closeSheet": $("#sheet").hidden = true; break;

    case "hideHint": {
      lsSet("gs.hint.dash", "1");
      const b = $("#hintBar"); if (b) b.remove();
      toast("안내를 닫았습니다", "check");
      break;
    }

    case "demo": toast(el.dataset.msg || "데모 화면입니다", "info"); break;

    case "print": printPage(); break;

    /* ---------- v34 문서 일괄 출력 · TBM 회의록 · 안전지킴이 활동보고서 ---------- */
    case "xpQuick": xpSetQuick(el.dataset.kind, el.dataset.q); break;
    case "xpPdf": runXpPdf(el.dataset.kind); break;
    case "xpDownload": {
      if (el.dataset.busy === "1") { e.preventDefault(); break; }
      el.dataset.busy = "1"; el.classList.add("is-busy");
      const lbl = el.querySelector(".xp-dl") || el;
      const old = lbl.textContent; lbl.textContent = "내려받는 중…";
      setTimeout(() => { el.dataset.busy = ""; el.classList.remove("is-busy"); lbl.textContent = old; }, 1400);
      break;
    }
    case "propSel": {
      e.preventDefault(); e.stopPropagation();
      const id = String(el.dataset.id);
      if (!PROPOSALS.sel) PROPOSALS.sel = {};
      if (PROPOSALS.sel[id]) delete PROPOSALS.sel[id]; else PROPOSALS.sel[id] = true;
      const list = $("#propList"); if (list) list.innerHTML = proposalListHtml();
      const bar = $("#propSelBar"); if (bar) bar.innerHTML = propSelBarHtml();
      break;
    }
    case "propSelClear": {
      e.preventDefault();
      PROPOSALS.sel = {};
      const list = $("#propList"); if (list) list.innerHTML = proposalListHtml();
      const bar = $("#propSelBar"); if (bar) bar.innerHTML = propSelBarHtml();
      break;
    }
    case "propSelPdf": e.preventDefault(); runXpPdf("proposals"); break;
    case "tbmTimePreset": {
      const st = el.dataset.start, en = el.dataset.end;
      const si = $("#tbmActivityStart"), ei = $("#tbmActivityEnd");
      if (st && si) si.value = st;
      if (en && ei) ei.value = en;
      const root = el.closest ? el.closest(".tbm-quickrow") : null;
      if (root) root.querySelectorAll(".tbm-qchip").forEach(b => b.classList.toggle("on", b === el));
      if (el.dataset.key === "custom") { if (si) si.focus(); }
      break;
    }
    case "tbmCyclePreset": {
      const v = el.dataset.v || "";
      const hid = $("#tbmCycle");
      const on = !(hid && hid.value === v);
      if (hid) hid.value = on ? v : "";
      const root = el.closest ? el.closest(".tbm-quickrow") : null;
      if (root) root.querySelectorAll(".tbm-qchip").forEach(b => b.classList.toggle("on", on && b === el));
      break;
    }
    case "tbmDaily": {
      const box = el.closest ? el.closest(".tbm-yn") : null;
      if (box) box.querySelectorAll("button").forEach(b => { const on = b === el; b.classList.toggle("on", on); b.setAttribute("aria-pressed", on ? "true" : "false"); });
      break;
    }
    case "tbmHostPadClear":
      if (TBM.hostPad) tbmPadClearGeneric(TBM.hostPad, "#tbmHostPadCard .tbm-pad-ph", "#tbmHostPadMsg");
      break;
    case "tbmEditDaily": {
      const box = el.closest ? el.closest(".tbm-yn") : null;
      if (box) box.querySelectorAll("button").forEach(b => { const on = b === el; b.classList.toggle("on", on); b.setAttribute("aria-pressed", on ? "true" : "false"); });
      break;
    }
    case "tbmEditHostPadClear":
      if (TBM.editHostPad) tbmPadClearGeneric(TBM.editHostPad, "#tbmEditHostPadCard .tbm-pad-ph", "#tbmEditHostPadMsg");
      break;
    case "keepNum": {
      const v = keeperV34Ensure();
      const kind = el.dataset.kind, n = Number(el.dataset.n) || 0;
      const key = kind === "lik" ? "likelihood" : kind === "sev" ? "severity" : kind === "afterLik" ? "afterLikelihood" : "afterSeverity";
      v[key] = Number(v[key]) === n ? 0 : n;
      keeperSyncNumChips(kind);
      keeperPaintRiskPanel();
      break;
    }
    case "keepMeasure": {
      const v = keeperV34Ensure(); const k = String(el.dataset.k || "");
      if (!k) break;
      if (v.measures[k]) delete v.measures[k]; else v.measures[k] = true;
      const on = !!v.measures[k];
      if (el.classList.contains("on") !== on) el.classList.toggle("on", on);
      el.setAttribute("aria-pressed", on ? "true" : "false");
      break;
    }
    case "keepProposalToggle": {
      const v = keeperV34Ensure();
      v.proposalOpen = !v.proposalOpen;
      paintKeeperProposal();
      break;
    }
    case "keepPropKind": {
      const v = keeperV34Ensure();
      v.proposal.kind = el.dataset.v || "안전보건";
      paintKeeperProposal();
      break;
    }
    case "keepPropGrade": {
      const v = keeperV34Ensure();
      const g = el.dataset.v || "";
      v.proposal.grade = v.proposal.grade === g ? "" : g;
      paintKeeperProposal();
      break;
    }

    case "repRange": {
      const rk = el.dataset.range || "";
      if (!REP_RANGES.some(x => x.key === rk) || REPORT.range === rk) break;
      REPORT.range = rk; REPORT.loaded = false; REPORT.data = null; REPORT.err = ""; REPORT.loadedAt = 0;
      $$(".rep-page .chip[data-act='repRange']").forEach(c => {
        const on = c.dataset.range === rk;
        c.classList.toggle("on", on);
        c.setAttribute("aria-pressed", on ? "true" : "false");
      });
      const body = $("#repBody"); if (body) body.innerHTML = reportBodyHtml();
      const note = $("#repRangeNote"); if (note) note.textContent = repRangeNote();
      const link = $("#repCsvLink"); if (link) link.setAttribute("href", repCsvUrl());
      loadReport();
      break;
    }
    case "repRetry": {
      REPORT.loaded = false; REPORT.err = ""; REPORT.data = null; REPORT.loadedAt = 0;
      const body = $("#repBody"); if (body) body.innerHTML = reportBodyHtml();
      loadReport();
      break;
    }

    case "safetyCat": {
      const v = el.dataset.cat || "";
      if (SAFETY.cat === v) break;
      SAFETY.cat = v;
      $$(".sf-chips .chip[data-act='safetyCat']").forEach(c => {
        const on = (c.dataset.cat || "") === v;
        c.classList.toggle("on", on);
        c.setAttribute("aria-pressed", on ? "true" : "false");
      });
      paintSafetyList();
      break;
    }
    case "safetyQClear": {
      SAFETY.q = "";
      const qi = $("#safetyQ"); if (qi) { qi.value = ""; qi.focus(); }
      paintSafetyList();
      break;
    }

    case "cat": {
      const v = el.dataset.cat;
      LIST.pin = v === "__pin";
      LIST.cat = LIST.pin ? "" : v;
      LIST.page = 1;
      $$("#catChips .chip").forEach(c => {
        const on = c === el;
        if (c.classList.contains("on") !== on) c.classList.toggle("on", on);
        c.setAttribute("aria-pressed", on ? "true" : "false");
      });
      paintList();
      const kd = KIND[LIST.kind], ps = new URLSearchParams();
      if (LIST.cat) ps.set("cat", LIST.cat);
      if (LIST.pin) ps.set("pin", "1");
      try { history.replaceState(null, "", `#/${kd.route}/list${ps.toString() ? "?" + ps : ""}`); } catch (err) {}
      break;
    }

    case "page": {
      const n = Number(el.dataset.p);
      if (!n || el.disabled) return;
      LIST.page = n; paintList();
      const lb = $("#listCount");
      if (lb) lb.scrollIntoView({ block: "start", behavior: "smooth" });
      break;
    }

    case "week": {
      const d = Number(el.dataset.d);
      shiftWeek = d === 0 ? 0 : shiftWeek + d;
      shiftRerender();
      if (!SHIFT_CACHE[shiftWeek]) {
        ensureShift(shiftWeek).then(() => {
          const { segs } = parseHash();
          if (segs[0] === "shift" && segs[1] === "table") shiftRerender();
        }).catch(err => toast(err.message || "근무표를 불러오지 못했습니다.", "alert"));
      }
      break;
    }

    case "liveDel": {
      const id = Number(el.dataset.id);
      if (!id) break;
      if (typeof confirm === "function" && !confirm("이 메시지를 삭제할까요?\n삭제한 메시지는 되돌릴 수 없습니다.")) break;
      el.disabled = true;
      api(`/api/live-comments/${id}`, { method: "DELETE" })
        .then(() => {
          LIVE.items = LIVE.items.filter(c => c.id !== id);
          paintLiveComments();
          toast("메시지를 삭제했습니다", "check");
        })
        .catch(err => { toast(err.message || "메시지를 삭제하지 못했습니다.", "alert"); el.disabled = false; });
      break;
    }

    case "weatherCity": {
      const city = el.dataset.city || "hwaseong";
      WEATHER.city = city; lsSet("gs.weather.city", city);
      WEATHER.data = wxCacheGet(city); WEATHER.err = "";
      paintWeather();
      loadWeather(true).catch(() => {});
      break;
    }

    case "weatherRetry": {
      loadWeather(true).catch(() => {});
      break;
    }

    case "issueFilter": {
      ISSUE_FILTER = el.dataset.f || "all";
      paintIssues();
      break;
    }

    case "issueNext": {
      const id = Number(el.dataset.id), next = el.dataset.next;
      if (!id || !next || el.disabled) break;
      el.disabled = true;
      api(`/api/issues/${id}/status`, { method: "PATCH", body: { status: next } })
        .then(res => {
          if (res.issue) {
            const i = ISSUES.findIndex(x => x.id === id);
            if (i >= 0) ISSUES[i] = res.issue; else ISSUES.unshift(res.issue);
          }
          paintIssues(); renderNav();
          const lbl = (res.issue && res.issue.statusLabel) || ISSUE_LABEL[next] || next;
          toast(`이슈 상태를 '${lbl}'(으)로 바꿨습니다`, "check");
        })
        .catch(err => { toast(err.message || "상태를 바꿀 수 없습니다.", "alert"); el.disabled = false; });
      break;
    }

    case "install": { e.preventDefault(); doInstall(); break; }

    case "closeInstall": { e.preventDefault(); closeInstallGuide(); break; }

    case "orgTab": orgSetTab(el.dataset.tab); break;
    case "orgToggle": orgTogglePath(el.dataset.path); break;
    case "orgExpandAll": orgExpandAll(); break;
    case "orgCollapseAll": orgCollapseAll(); break;
    case "orgRetry": ORG.loaded = false; ORG.data = null; ORG.init = false; loadOrg(true); break;
    case "propFilter": {
      PROPOSALS.statusFilter = el.dataset.f || "all";
      syncChipsInPlace("#propChips", c => (c.dataset.f || "all") === PROPOSALS.statusFilter);
      loadProposals();
      break;
    }
    case "propRetry": loadProposals(); break;
    case "propGrade": {
      const g = el.dataset.g || "";
      const hid = $("#propRevGrade"); if (hid) hid.value = g;
      const box = el.closest ? el.closest(".pp-grades") : null;
      if (box && box.querySelectorAll) box.querySelectorAll(".pp-gbtn").forEach(b => {
        const on = b.dataset.g === g;
        b.classList.toggle("on", on); b.setAttribute("aria-pressed", on ? "true" : "false");
      });
      break;
    }
    case "riskFilter": {
      RISK.statusFilter = el.dataset.f || "all";
      syncChipsInPlace("#riskChips", c => (c.dataset.f || "all") === RISK.statusFilter);
      loadRiskVoice();
      break;
    }
    case "riskRetry": loadRiskVoice(); break;
    case "riskLevel": {
      const lv = el.dataset.l || "mid";
      RISK.form.level = lv; RISK.form.levelAuto = false;
      paintRiskLevelButtons();
      break;
    }
    case "riskPadClear": e.preventDefault(); clearRiskPad(); break;
    case "riskAns": {
      const no = Number(el.dataset.no), v = el.dataset.v;
      if (!no || (v !== "ok" && v !== "bad")) break;
      const cur = RISK.checklist[no] || { answer: "", problem: "", severity: "" };
      cur.answer = v;
      if (cur.problem == null) cur.problem = "";
      if (cur.severity == null) cur.severity = "";
      RISK.checklist[no] = cur;
      riskSyncLevelFromChecklist();
      refreshRiskItem(no);
      refreshRiskChecklistMeta();
      if (v === "bad") { const ta = $("#rvqP" + no); if (ta && ta.focus) ta.focus({ preventScroll: true }); }
      break;
    }
    case "riskSev": {
      const no = Number(el.dataset.no), v = el.dataset.v;
      if (!no || !RISK_SEVERITY_LABEL[v]) break;
      const cur = RISK.checklist[no] || { answer: "bad", problem: "", severity: "" };
      cur.answer = "bad"; cur.severity = v;
      RISK.checklist[no] = cur;
      riskSyncLevelFromChecklist();
      refreshRiskItem(no);
      refreshRiskChecklistMeta();
      break;
    }
    case "riskGroup": {
      const g = el.dataset.g; if (!g) break;
      setRiskGroupOpen(g, !RISK.openGroups[g]);
      break;
    }
    case "riskAllOk": {
      const next = {};
      for (const q of RISK_CHECKLIST) next[q.no] = { answer: "ok", problem: (RISK.checklist[q.no] && RISK.checklist[q.no].problem) || "", severity: "" };
      RISK.checklist = next; RISK.showErrors = false;
      riskSyncLevelFromChecklist();
      refreshRiskVisibleItems();
      refreshRiskChecklistMeta();
      toast("21문항을 모두 '양호'로 표시했습니다", "check");
      break;
    }
    case "riskClear": {
      RISK.checklist = {}; RISK.showErrors = false;
      refreshRiskVisibleItems();
      refreshRiskChecklistMeta();
      break;
    }
    case "cmLevel": {
      const k = el.dataset.k, i = Number(el.dataset.i);
      const cr = proposalCriteriaList().find(x => x.key === k); if (!cr) break;
      PROPOSALS.committee.levels[k] = i;
      const preset = cr.presets[i];
      PROPOSALS.committee.scores[k] = preset == null ? "" : String(preset);
      cmPaintCritButtons(k);
      const inp = $("#cmScore-" + k);
      if (inp && inp.value !== String(PROPOSALS.committee.scores[k] ?? "")) inp.value = PROPOSALS.committee.scores[k] ?? "";
      cmPaintLive();
      if (preset == null) { if (inp && inp.focus) inp.focus({ preventScroll: true }); }
      break;
    }
    case "cmCancel": cmResetForm(); paintProposalDetail(); break;
    case "cmEdit": onCommitteeEdit(el.dataset.id); break;
    case "cmDelete": onCommitteeDelete(el.dataset.id); break;
    case "finScope": {
      const v = el.dataset.v || "";
      PROPOSALS.finalForm.appliedScope = PROPOSALS.finalForm.appliedScope === v ? "" : v;
      finPaintScopeButtons();
      break;
    }
    case "finGrade": PROPOSALS.finalForm.adjustedGrade = el.dataset.v || ""; finPaintGradeButtons(); break;
    case "keepItem": {
      const k = el.dataset.k, v = el.dataset.v;
      if (k && v && KEEPER.form.items[k] !== undefined) {
        KEEPER.form.items[k] = v;
        const row = el.closest ? el.closest(".kp-irow") : null;
        if (row) row.querySelectorAll(".seg-btn").forEach(b => {
          const on = b.dataset.v === v;
          if (b.classList.contains("on") !== on) b.classList.toggle("on", on);
          b.setAttribute("aria-pressed", on ? "true" : "false");
        });
        else { const box = $("#keepItems"); if (box) box.innerHTML = keeperFormItemsHtml(); }
      }
      break;
    }
    case "keepPadClear": e.preventDefault(); clearKeepPad(); break;
    case "keepFilter": {
      KEEPER.statusFilter = el.dataset.f || "all";
      syncChipsInPlace("#keepChips", c => (c.dataset.f || "all") === KEEPER.statusFilter);
      loadKeeper();
      break;
    }
    case "keepDateClear": {
      KEEPER.dateFilter = "";
      const di = $("#keepDateFilter"); if (di) di.value = "";
      syncChipsInPlace("#keepChips", c => (c.dataset.f || "all") === KEEPER.statusFilter);
      loadKeeper(); break;
    }
    case "keepRetry": loadKeeper(); break;
    case "adminEdit": ADMIN_USERS.editId = Number(el.dataset.id) || null; paintAdminUsers(); break;
    case "adminEditCancel": ADMIN_USERS.editId = null; paintAdminUsers(); break;
    case "tbmDeptToggle": {
      const path = el.dataset.path; if (!path) break;
      tbmDeptToggleInPlace(path);
      break;
    }
    case "adminMore": ADMIN_USERS.limit += 80; paintAdminUsers(); break;
    case "adminRetry": loadAdminUsers(); break;
    case "ovCat": OV_ACT.cat = el.dataset.cat || "all"; loadActivity(true); break;
    case "ovMore": loadActivity(false); break;
    case "ovActRetry": loadActivity(true); break;
    case "ovRefresh": OV.loaded = false; loadOverview(true); loadActivity(true); loadFeedbacks(); toast("운영 현황을 새로 불러옵니다", "refresh"); break;
    case "fbRetry": loadFeedbacks(); break;
    case "fbDone": {
      const id = Number(el.dataset.id); if (!id || el.disabled) break;
      el.disabled = true;
      api(`/api/admin/feedbacks/${id}`, { method: "PATCH", body: { status: "done" } })
        .then(res => {
          if (res.feedback) {
            const i = ADMIN_FEEDBACKS.items.findIndex(x => x.id === id);
            if (i >= 0) ADMIN_FEEDBACKS.items[i] = res.feedback;
            ADMIN_FEEDBACKS.summary = recalcFeedbackSummary();
          }
          const box = $("#ovFeedbacks"); if (box) box.innerHTML = ovFeedbacksHtml();
          toast("처리완료로 바꿨습니다", "check");
        })
        .catch(err => { el.disabled = false; toast(err.message || "상태를 바꾸지 못했습니다", "alert"); });
      break;
    }
    case "fbReopen": {
      const id = Number(el.dataset.id); if (!id || el.disabled) break;
      el.disabled = true;
      api(`/api/admin/feedbacks/${id}`, { method: "PATCH", body: { status: "open" } })
        .then(res => {
          if (res.feedback) {
            const i = ADMIN_FEEDBACKS.items.findIndex(x => x.id === id);
            if (i >= 0) ADMIN_FEEDBACKS.items[i] = res.feedback;
            ADMIN_FEEDBACKS.summary = recalcFeedbackSummary();
          }
          const box = $("#ovFeedbacks"); if (box) box.innerHTML = ovFeedbacksHtml();
          toast("다시 접수 상태로 열었습니다", "refresh");
        })
        .catch(err => { el.disabled = false; toast(err.message || "상태를 바꾸지 못했습니다", "alert"); });
      break;
    }
    case "handoverAck": {
      const id = Number(el.dataset.id); if (!id || el.disabled) break;
      el.disabled = true;
      api(`/api/handovers/${id}/ack`, { method: "POST" })
        .then(res => {
          if (res.handover) {
            const i = HANDOVERS.items.findIndex(h => h.id === id);
            if (i >= 0) HANDOVERS.items[i] = res.handover;
            paintHandovers();
          }
          toast(res.unchanged ? "이미 확인된 인수인계입니다" : "인계 확인을 기록했습니다", res.unchanged ? "info" : "check");
        })
        .catch(err => { el.disabled = false; toast(err.message || "인계 확인을 기록하지 못했습니다.", "alert"); });
      break;
    }
    case "hoFilter": {
      HANDOVERS.zone = el.dataset.zone || "all";
      syncChipsInPlace("#hoChips", c => (c.dataset.zone || "all") === HANDOVERS.zone);
      const hl = $("#handoverList"); if (hl) hl.innerHTML = handoverListHtml();
      break;
    }
    case "hoRetry": loadHandovers(true); break;
    case "tbmRetry": loadTbmList(); break;
    case "tbmMore": TBM.pastN = Math.max(TBM_PAST_STEP, Number(TBM.pastN) || 0) + TBM_PAST_STEP; paintTbmList(); break;
    case "tbmDetailRetry": {
      const h = parseHash().segs;
      if (h[0] === "tbm" && h[1] === "p" && h[2]) loadTbmDetail(h[2]);
      break;
    }
    case "tbmCandRetry": TBM.candidates = null; loadTbmCandidates(); break;
    case "tbmPadClear": e.preventDefault(); clearTbmPad(); break;
    case "tbmStatus": onTbmStatus(el.dataset.id, el.dataset.status); break;
    case "tbmQrOpen": {
      e.preventDefault(); e.stopPropagation();
      openTbmQrModal(el.dataset.id, el.dataset.code, el.dataset.title);
      break;
    }
    case "tbmQrClose": e.preventDefault(); closeTbmQrModal(); break;
    case "tbmCopyLink": e.preventDefault(); onTbmCopyLink(el.dataset.url); break;
    case "tbmGuestToggle": e.preventDefault(); onTbmGuestToggle(el.dataset.id, el.dataset.allow === "1"); break;
    case "tbmPreset": e.preventDefault(); onTbmPreset(el); break;
    case "tbmGuestRetry": e.preventDefault(); reloadGuestSign(); break;
    case "tbmGuestPadClear": {
      e.preventDefault();
      tbmPadClearGeneric(TBM.guest.pad, "#tbmGuestForm .tbm-pad-ph", "#tbmGuestMsg");
      break;
    }
    case "tbmGuestNext": e.preventDefault(); onGuestNext(); break;
    case "tbmPickAll": {
      tbmInvFiltered().forEach(u => { TBM.inviteSel[String(u.id)] = true; });
      paintTbmInvList();
      break;
    }
    case "tbmPickClear": TBM.inviteSel = {}; paintTbmInvList(); break;
    case "noticeReads": openNoticeReads(el.dataset.id); break;
    case "compFmt": compFormat(el.dataset.k); break;
    case "compPreview": compPreview(); break;
    case "closeReads": closeNoticeReads(); break;
    case "ovActReset": {
      OV_ACT.q = ""; OV_ACT.cat = "all"; OV_ACT.from = ""; OV_ACT.to = "";
      ["ovActQ", "ovActFrom", "ovActTo"].forEach(id => { const f = $("#" + id); if (f) f.value = ""; });
      loadActivity(true);
      break;
    }
    case "adminResetPw": {
      const id = Number(el.dataset.id), nm = el.dataset.name || "이 계정";
      if (!confirm(`${nm} 님의 비밀번호를 사번으로 초기화할까요? 기존 로그인 세션도 모두 끊깁니다.`)) break;
      el.disabled = true;
      api(`/api/admin/users/${id}/reset-password`, { method: "POST" })
        .then(res => { toast(res.message || "비밀번호를 초기화했습니다", "check"); return loadAdminUsers(); })
        .catch(err => { el.disabled = false; toast(err.message || "비밀번호를 초기화하지 못했습니다", "alert"); });
      break;
    }
    case "adminRole": {
      const id = Number(el.dataset.id), role = el.dataset.role, nm = el.dataset.name || "이 계정";
      const ask = role === "admin" ? `${nm} 님에게 관리자 권한을 줄까요?` : `${nm} 님의 관리자 권한을 일반으로 바꿀까요?`;
      if (!confirm(ask)) break;
      el.disabled = true;
      api(`/api/admin/users/${id}`, { method: "PATCH", body: { role } })
        .then(() => { toast(role === "admin" ? "관리자 권한을 부여했습니다" : "일반 권한으로 바꿨습니다", "check"); return loadAdminUsers(); })
        .catch(err => { el.disabled = false; toast(err.message || "권한을 바꾸지 못했습니다", "alert"); });
      break;
    }
    case "adminActive": {
      const id = Number(el.dataset.id), on = el.dataset.active === "1", nm = el.dataset.name || "이 계정";
      const ask = on ? `${nm} 님 계정을 다시 활성화할까요?` : `${nm} 님 계정을 비활성화할까요? 로그인할 수 없고 기존 세션도 끊깁니다.`;
      if (!confirm(ask)) break;
      el.disabled = true;
      api(`/api/admin/users/${id}`, { method: "PATCH", body: { active: on } })
        .then(() => { toast(on ? "계정을 다시 활성화했습니다" : "계정을 비활성화했습니다", "check"); return loadAdminUsers(); })
        .catch(err => { el.disabled = false; toast(err.message || "계정 상태를 바꾸지 못했습니다", "alert"); });
      break;
    }
    case "adminUnlock": {
      const id = Number(el.dataset.id);
      el.disabled = true;
      api(`/api/admin/users/${id}`, { method: "PATCH", body: { unlock: true } })
        .then(() => { toast("잠금을 해제했습니다", "check"); return loadAdminUsers(); })
        .catch(err => { el.disabled = false; toast(err.message || "잠금을 해제하지 못했습니다", "alert"); });
      break;
    }

    case "mailTest": {
      e.preventDefault();
      if (el.disabled) break;
      const old = el.innerHTML;
      el.disabled = true; el.textContent = "보내는 중…";
      api("/api/mail/test", { method: "POST" })
        .then(res => {
          const st = res && res.mailStatus;
          if (st === "sent") toast(res.mailMessage || "테스트 메일을 보냈습니다", "check");
          else if (st === "skipped_not_configured") toast("메일이 아직 설정되지 않았습니다 (기록은 저장됩니다)", "info");
          else toast((res && res.mailMessage) || "테스트 메일을 보내지 못했습니다", "alert");
          loadMailStatus(true).then(() => {
            const { segs } = parseHash();
            if (segs[0] === "me") { const v = $("#view"); if (v) v.innerHTML = pageMe(); }
          }).catch(() => {});
        })
        .catch(err => toast(err.message || "테스트 메일을 보내지 못했습니다", "alert"))
        .finally(() => { el.disabled = false; el.innerHTML = old; });
      break;
    }

    case "logout": {
      draftClearAll();   // 함께 쓰는 PC를 생각해 직접 로그아웃하면 쓰던 내용도 지운다.
      state.authed = false; AUTH.user = null; READS = {};
      resetInbox();
      resetLiveComments();
      ISSUES = []; INSPECTIONS = [];
      api("/api/logout", { method: "POST" }).catch(() => {}).finally(() => {
        closeNotif();
        if (location.hash === "#/login") render(); else location.hash = "#/login";
        toast("로그아웃했습니다", "out");
      });
      break;
    }
  }
  draftTouchFrom(el);
});

/* ---------- 실시간 톡 전송 (Enter / 버튼) ---------- */
document.addEventListener("submit", function (e) {
  const t = e.target;
  if (!t) return;
  if (t.id === "liveForm") { e.preventDefault(); sendLiveComment(); return; }
  if (t.id === "inspForm") { e.preventDefault(); onInspectionSubmit(); return; }
  if (t.id === "issueForm") { e.preventDefault(); onIssueSubmit(); return; }
  if (t.id === "mailToForm") { e.preventDefault(); onMailRecipientSave(); return; }
  if (t.id === "pwChangeForm") { e.preventDefault(); onPasswordChange(); return; }
  if (t.id === "adminSearchForm") { e.preventDefault(); onAdminSearch(); return; }
  if (t.id === "adminImportForm") { e.preventDefault(); onAdminImport(); return; }
  if (t.id === "adminAddForm") { e.preventDefault(); onAdminAdd(); return; }
  if (t.id === "adminEditForm") { e.preventDefault(); onAdminEditSave(t); return; }
  if (t.id === "ovActForm") { e.preventDefault(); onActivitySearch(); return; }
  if (t.id === "handoverForm") { e.preventDefault(); onHandoverSubmit(); return; }
  if (t.id === "feedbackForm") { e.preventDefault(); onFeedbackSubmit(); return; }
  if (t.id === "tbmForm") { e.preventDefault(); onTbmCreate(); return; }
  if (t.id === "tbmSignForm") { e.preventDefault(); onTbmSign(); return; }
  if (t.id === "tbmRecordForm") { e.preventDefault(); onTbmRecordSave(); return; }
  if (t.id === "tbmGuestForm") { e.preventDefault(); onGuestSign(); return; }
  if (t.id === "propForm") { e.preventDefault(); onProposalSubmit(); return; }
  if (t.id === "propReviewForm") { e.preventDefault(); onProposalReview(); return; }
  if (t.id === "propCommitteeForm") { e.preventDefault(); onCommitteeSubmit(); return; }
  if (t.id === "propFinalForm") { e.preventDefault(); onFinalSubmit(); return; }
  if (t.id === "riskForm") { e.preventDefault(); onRiskSubmit(); return; }
  if (t.id === "riskAdminForm") { e.preventDefault(); onRiskAdminSave(); return; }
  if (t.id === "keeperForm") { e.preventDefault(); onKeeperSubmit(); return; }
  if (t.id === "keepConfirmForm") { e.preventDefault(); onKeeperConfirm(); return; }
  if (t.id === "palForm") { e.preventDefault(); submitPalette(); return; }
  if (t.id === "dutyForm") { e.preventDefault(); onDutySave(); return; }
  if (t.id === "dutyDoneForm") { e.preventDefault(); onDutyDone(); return; }
  if (t.id === "dutyTplForm") { e.preventDefault(); onDutyTplSubmit(); return; }
  if (t.id === "mrepForm") { e.preventDefault(); onMonthlyReport(); return; }
});

/* ---------- 모바일 TBM 개설 화면: 부서 일괄 선택 · 초대 대상자 체크 · 소속/근무조 필터 · 이름/사번 검색 ---------- */
document.addEventListener("change", function (e) {
  const t = e.target; if (!t) return;
  draftTouchFrom(t);
  if (t.id === "mrepMonth") { MREP.month = t.value; loadMonthlyConclusion(); return; }
  if (t.matches && t.matches("[data-tbm-dept]")) {
    tbmDeptSetChecked(t.dataset.tbmDept, !!t.checked);
    return;
  }
  if (t.matches && t.matches("[data-tbm-uid]")) {
    const id = String(t.dataset.tbmUid);
    if (t.checked) TBM.inviteSel[id] = true; else delete TBM.inviteSel[id];
    const cnt = $("#tbmInvCount"); if (cnt) cnt.textContent = tbmInvCountText();
    const row = t.closest ? t.closest(".tbm-inv-row") : null; if (row) row.classList.toggle("is-sel", !!t.checked);
    paintTbmDeptTree();
    return;
  }
  if (t.id === "tbmFTeam") { TBM.inviteFilter.team = t.value || "all"; paintTbmInvList(); return; }
  if (t.id === "tbmFShift") { TBM.inviteFilter.shift = t.value || "all"; paintTbmInvList(); return; }
  if (t.id === "keepProposalLinked") {
    const v = keeperV34Ensure();
    v.proposal.linked = !!t.checked;
    if (t.checked) { v.proposalOpen = true; paintKeeperProposal(); }
    return;
  }
  if (t.id === "keepDateFilter") { KEEPER.dateFilter = t.value || ""; loadKeeper(); return; }
  if (t.id === "riskZone") {
    const place = $("#riskPlace");
    if (place && (!place.value.trim() || place.value.trim() === RISK.form.placeAuto)) { place.value = t.value; RISK.form.place = t.value; RISK.form.placeAuto = t.value; }
    return;
  }
  if (t.id === "riskCheckDate") {
    RISK.form.date = t.value || "";
    const wd = $("#riskWeekday"); if (wd) wd.textContent = riskWeekdayOf(t.value);
    return;
  }
  if (t.id === "cmDate") { PROPOSALS.committee.reviewDate = t.value || ""; return; }
  if (t.id === "cmExcluded") { PROPOSALS.committee.excluded = !!t.checked; paintProposalDetail(); return; }
  if (t.id === "finDate") { PROPOSALS.finalForm.finalDate = t.value || ""; return; }
});
document.addEventListener("input", function (e) {
  const t = e.target; if (!t) return;
  draftTouchFrom(t);
  if (t.id === "palInput") { paintPalette(); return; }
  if (t.id === "menuSearchInput") { filterMenu(t.value); return; }
  if (t.id === "mrepText") { MREP.conclusion = t.value; return; }
  if (t.id === "mrepReq") { MREP.request = t.value; return; }
  if (t.id === "tbmFQ") { TBM.inviteFilter.q = t.value || ""; paintTbmInvList(); return; }
  if (t.id === "orgQ") { ORG.q = t.value || ""; paintOrg(); return; }
  if (t.id === "propQ") { clearTimeout(t._pt); t._pt = setTimeout(() => { PROPOSALS.q = (t.value || "").trim(); loadProposals(); }, 260); return; }
  if (t.id === "riskQ") { clearTimeout(t._rt); t._rt = setTimeout(() => { RISK.q = (t.value || "").trim(); loadRiskVoice(); }, 260); return; }
  if (t.id === "riskCheckDate") { RISK.form.date = t.value || ""; const wd = $("#riskWeekday"); if (wd) wd.textContent = riskWeekdayOf(t.value); return; }
  if (t.id === "riskOrg") { RISK.form.org = t.value; return; }
  if (t.id === "riskWorker") { RISK.form.worker = t.value; return; }
  if (t.id === "riskPlace") { RISK.form.place = t.value; return; }
  if (t.dataset && t.dataset.riskProblem) { const no = Number(t.dataset.riskProblem); if (RISK.checklist[no]) RISK.checklist[no].problem = t.value; return; }
  if (t.id === "cmName") { PROPOSALS.committee.reviewerName = t.value; return; }
  if (t.id === "cmDate") { PROPOSALS.committee.reviewDate = t.value || ""; return; }
  if (t.id === "cmReason") { PROPOSALS.committee.excludedReason = t.value; return; }
  if (t.id === "cmMemo") { PROPOSALS.committee.memo = t.value; return; }
  if (t.dataset && t.dataset.cmScore) {
    const k = t.dataset.cmScore;
    PROPOSALS.committee.scores[k] = t.value;
    cmSyncLevelFromScore(k, t.value);
    cmPaintLive(); cmPaintCritButtons(k);
    return;
  }
  if (t.id === "finChair") { PROPOSALS.finalForm.chairName = t.value; return; }
  if (t.id === "finOpinion") { PROPOSALS.finalForm.reviewOpinion = t.value; return; }
  if (t.dataset && t.dataset.keep) {
    const v = keeperV34Ensure(); v[t.dataset.keep] = t.value; return;
  }
  if (t.dataset && t.dataset.keepProp) {
    const v = keeperV34Ensure(); v.proposal[t.dataset.keepProp] = t.value; return;
  }
});

/* ---------- 키보드 ---------- */
document.addEventListener("keydown", function (e) {
  if (e.target && e.target.id === "liveInput" && e.key === "Enter" && !e.isComposing) {
    e.preventDefault(); sendLiveComment(); return;
  }
  const tag = (document.activeElement || {}).tagName;
  if (e.key === "/" && !e.ctrlKey && !e.metaKey && !e.altKey && tag !== "INPUT" && tag !== "TEXTAREA" && tag !== "SELECT" && !$("#app").hidden) { e.preventDefault(); openPalette(); return; }
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k" && state.authed) { e.preventDefault(); openPalette(); return; }
  if (!$("#palette").hidden) {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); movePalette(e.key === "ArrowDown" ? 1 : -1); return; }
    if (e.key === "Escape") { e.preventDefault(); closePalette(true); return; }
    if (e.key === "Tab") { e.preventDefault(); const inp = $("#palInput"), x = $("#palette [data-act=palClose]"); (document.activeElement === inp ? x : inp).focus(); return; }
  }
  // 화면 안 탭: 좌우 화살표로 옮긴다.
  if ((e.key === "ArrowLeft" || e.key === "ArrowRight") && e.target && e.target.getAttribute && e.target.getAttribute("role") === "tab" && e.target.dataset.tabs) {
    const all = $$(`#${e.target.dataset.tabs} .vtab`), i = all.indexOf(e.target), n = all[(i + (e.key === "ArrowRight" ? 1 : -1) + all.length) % all.length];
    if (n) { e.preventDefault(); selectViewTab(n.dataset.tabs, n.dataset.k, true); }
    return;
  }
  if (e.key === "Escape") { closePanel(); closeNotif(); closeInstallGuide(); closeNoticeReads(); closeTbmQrModal(); }
});

/* ---------- 검색 입력 ---------- */
(function bindSearch() {
  const qi = $("#qInput");
  if (!qi) return;
  let t = null;
  qi.addEventListener("input", () => { clearTimeout(t); t = setTimeout(() => buildSearchPanel(qi.value), 120); });
  qi.addEventListener("focus", () => { if (qi.value.trim()) buildSearchPanel(qi.value); });
  qi.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      const v = qi.value.trim(); if (!v) return;
      closePanel(); qi.blur(); go("#/search?q=" + encodeURIComponent(v));
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      const first = $("#searchPanel .sp-item"); if (first) first.focus();
    } else if (e.key === "Escape") closePanel();
  });
})();

/* ---------- 로그인 폼 (실제 서버 인증) ---------- */
(function bindLogin() {
  const form = $("#loginForm");
  if (!form) return;
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const id = ($("#lgId").value || "").trim();
    const pw = ($("#lgPw").value || "");
    const err = $("#lgErr"), btn = $("#loginBtn");
    if (!id || !pw) { err.classList.add("on"); err.textContent = "아이디와 비밀번호를 모두 입력해 주세요."; return; }
    err.classList.remove("on");
    btn.classList.add("loading"); btn.disabled = true;
    try {
      const keep = !!($("#lgKeep") && $("#lgKeep").checked);
      await api("/api/login", { method: "POST", body: { id, pw: pw.trim(), keep } });
      await refreshBootstrap();
      state.authed = true;
      loginBgShown = null;   // 다음에 로그인 화면을 다시 열 때는 새 사진으로
      if (location.hash && location.hash !== "#/login" && location.hash !== "#/") render();
      else { location.hash = "#/"; render(); }
      toast(`환영합니다, ${AUTH.user.name} 님`, "shieldc");
    } catch (ex) {
      err.textContent = ex.message || "로그인하지 못했습니다. 다시 시도해 주세요.";
      err.classList.add("on");
    } finally {
      btn.classList.remove("loading"); btn.disabled = false;
    }
  });
  const peek = $("#peekBtn");
  if (peek) peek.addEventListener("click", () => {
    const p = $("#lgPw");
    const show = p.type === "password";
    p.type = show ? "text" : "password";
    peek.textContent = show ? "숨기기" : "보기";
  });
  // 화면 폭이 모바일/데스크톱 경계(699px)를 넘나들면(회전·창 조절) 로그인 배경도 세로형↔가로형으로 바꾼다.
  try {
    const mq = window.matchMedia && window.matchMedia("(max-width: 699px)");
    const onMq = () => { const l = $("#login"); if (l && !l.hidden) applyLoginBg(); };
    if (mq && mq.addEventListener) mq.addEventListener("change", onMq);
    else if (mq && mq.addListener) mq.addListener(onMq);
  } catch (e) {}
})();

/* ---------- 개인정보 동의 게이트 (체크 → 버튼 활성화 → 동의 저장) ---------- */
(function bindPrivacyGate() {
  const cb = $("#pgAgree"), btn = $("#pgGo");
  if (cb && btn) cb.addEventListener("change", () => { btn.disabled = !cb.checked; });
  if (btn) btn.addEventListener("click", () => { onPrivacyAgree(); });
})();

/* ---------- 글쓰기 / 수정 저장 ---------- */
const composeSubmitLabel = () => $("#compState") && $("#compState").value === "draft" ? "비공개로 저장" : "게시하기";
async function onComposeSubmit(e) {
  if (e && e.preventDefault) e.preventDefault();
  const form = $("#composeForm"); if (!form) return;
  const editId = form.dataset.edit || "";
  const errEl = $("#compErr"), btn = $("#compSubmit");
  const showErr = m => { if (errEl) { errEl.textContent = m; errEl.classList.add("on"); } toast(m, "alert"); };
  if (errEl) errEl.classList.remove("on");
  const kind = ($("#compKind") && $("#compKind").value) || "notice";
  const title = (($("#compTitle") && $("#compTitle").value) || "").trim();
  const body = (($("#compBody") && $("#compBody").value) || "").trim();
  if (!title) return showErr("제목을 입력해 주세요.");
  if (!body) return showErr("본문을 입력해 주세요.");
  const payload = {
    kind, cat: (($("#compCat") && $("#compCat").value) || "").trim(),
    title, summary: (($("#compSummary") && $("#compSummary").value) || "").trim(),
    body, tags: (($("#compTags") && $("#compTags").value) || "").trim(),
    pinned: !!($("#compPinned") && $("#compPinned").checked),
    publishState: ($("#compState") && $("#compState").value) || "published"
  };
  if (btn) { btn.disabled = true; btn.textContent = "저장 중…"; }
  try {
    const fileInput = $("#compFiles");
    const files = fileInput && fileInput.files ? Array.from(fileInput.files) : [];
    const attachmentIds = [];
    for (const raw of files) {
      // 이미지(HEIC 포함)는 올리기 직전에 긴 변 1440px·JPEG 0.82로 축소하고, 문서·PDF 등은 그대로 올린다.
      const file = await compressImageFile(raw);
      const fd = new FormData(); fd.append("file", file, file.name || raw.name);
      const up = await api("/api/uploads", { method: "POST", body: fd });
      attachmentIds.push(up.attachment.id);
    }
    if (attachmentIds.length) payload.attachments = attachmentIds;
    const saved = editId
      ? await api(`/api/posts/${encodeURIComponent(editId)}`, { method: "PUT", body: payload })
      : await api("/api/posts", { method: "POST", body: payload });
    await refreshBootstrap();
    const p = saved.post;
    if (!editId) draftClear("post");
    toast(payload.publishState === "draft" ? "비공개로 저장했습니다. 관리자에게만 보입니다" : editId ? "문서를 수정했습니다" : "문서를 게시했습니다");
    const route = p.kind === "report" ? "reports" : p.kind;
    go(`#/${route}/p/${p.id}`);
  } catch (err) {
    showErr(err.message || "저장하지 못했습니다. 다시 시도해 주세요.");
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = editId ? "수정 저장" : composeSubmitLabel(); }
  }
}

/* ---------- 실시간 현장 톡 (실시간 댓글창) ---------- */
function resetLiveComments() {
  LIVE.items = []; LIVE.lastId = 0; LIVE.fullAt = 0; LIVE.loaded = false;
}
function myDeviceLabel() {
  const ua = (typeof navigator !== "undefined" && navigator.userAgent) || "";
  let type = "PC", os = "";
  if (/iPad|Tablet|PlayBook|Silk/i.test(ua) || (/Android/i.test(ua) && !/Mobile/i.test(ua))) type = "태블릿";
  else if (/iPhone|iPod|Android.*Mobile|Windows Phone|Mobi/i.test(ua)) type = "모바일";
  if (/Android/i.test(ua)) os = "Android";
  else if (/iPhone|iPad|iPod/i.test(ua)) os = "iOS";
  else if (/Windows/i.test(ua)) os = "Windows";
  else if (/Mac OS X|Macintosh/i.test(ua)) os = "Mac";
  else if (/CrOS/i.test(ua)) os = "ChromeOS";
  else if (/Linux/i.test(ua)) os = "Linux";
  return os ? `${type} · ${os}` : type;
}
function liveTimeLabel(iso) {
  const t = new Date(new Date(iso).getTime() + 9 * 3600 * 1000);
  if (isNaN(t.getTime())) return "";
  const p = v => String(v).padStart(2, "0");
  return `${p(t.getUTCMonth() + 1)}/${p(t.getUTCDate())} ${p(t.getUTCHours())}:${p(t.getUTCMinutes())}`;
}
function liveCardHtml(opts) {
  const compact = !!(opts && opts.compact);
  const me = AUTH.user ? AUTH.user.name : "";
  return `<section class="card livechat ${compact ? "compact" : "full"}${opts && opts.home ? " mini" : ""}" aria-label="실시간 톡">
    <div class="card-h">
      ${compact ? `${icon("chat", "sm")}<h3>실시간 톡</h3>` : ""}
      <span class="live"><i></i>실시간</span>
      <span class="lc-count" id="liveCount">불러오는 중…</span>
      ${compact ? `<a class="more" href="#/live">크게 보기 ${icon("chev", "sm")}</a>` : ""}
    </div>
    <div class="lc-list" id="liveList" aria-live="polite">
      <div class="lc-empty">${icon("chat")}<b>메시지를 불러오는 중입니다</b><span>잠시만 기다려 주세요.</span></div>
    </div>
    <form class="lc-form" id="liveForm" autocomplete="off">
      <span class="lc-me">${badge(myDeviceLabel(), "info", true)}</span>
      <input class="lc-input" id="liveInput" type="text" maxlength="500" placeholder="메시지를 입력하세요" aria-label="메시지 입력">
      <button class="btn solid lc-send" id="liveSend" type="submit">${icon("arrow-r", "sm")}전송</button>
    </form>
  </section>`;
}
function pageLive() {
  return `<div class="page">
    <div class="pagehead">
      <div class="grow">
        <h2 class="ptitle">실시간 톡</h2>
        <p class="desc">2.5초마다 새 메시지를 자동으로 불러옵니다.</p>
      </div>
    </div>
    ${liveCardHtml({ compact: false })}
  </div>`;
}
function liveItemHtml(c) {
  const mine = !!(AUTH.user && Number(AUTH.user.id) === Number(c.authorId));
  const role = c.authorRole && c.authorRole !== "user"
    ? badge(c.authorRoleLabel || c.authorRole, ROLE_TONE[c.authorRole] || "neutral")
    : "";
  const dev = c.deviceLabel || "기기";
  const devIcon = /모바일|휴대폰|태블릿|iOS|Android/.test(dev) ? "phone" : "grid";
  const canDel = c.canDelete != null ? !!c.canDelete : (mine || isAdmin());
  return `<div class="lc-item${mine ? " mine" : ""}" data-id="${c.id}">
    <span class="lc-av">${esc((c.authorName || "?").slice(0, 1))}</span>
    <div class="lc-body">
      <div class="lc-head">
        <span class="lc-name">${esc(c.authorName || "운영")}</span>
        ${role}
        <span class="badge info plain lc-dev">${icon(devIcon, "sm")}${esc(dev)}</span>
        <span class="lc-time mono">${esc(c.timeLabel || liveTimeLabel(c.createdAt))}</span>
      </div>
      <div class="lc-txt">${esc(c.content)}</div>
    </div>
    ${canDel ? `<button class="lc-del" type="button" data-act="liveDel" data-id="${c.id}" aria-label="메시지 삭제" title="삭제">${icon("x", "sm")}</button>` : ""}
  </div>`;
}
function paintLiveComments(opts) {
  const list = $("#liveList");
  const items = LIVE.items;
  // v38: 홈에는 실시간 톡 미리보기 카드가 없어 #liveList 가 없다 — 그래도 하단 탭바 '실시간톡' 배지는 홈에서도 계속 갱신한다.
  const tabBadge = $("#tabLiveBadge");
  if (tabBadge) { tabBadge.textContent = String(items.length); tabBadge.hidden = !items.length; }
  if (!list) return;
  const cnt = $("#liveCount");
  if (cnt) cnt.textContent = items.length ? `메시지 ${items.length}개` : "메시지 없음";
  if (!items.length) {
    list.innerHTML = `<div class="lc-empty">${icon("chat")}<b>아직 메시지가 없습니다</b><span>첫 메시지를 남겨 다른 기기에서 바로 보이는지 확인해 보세요.</span></div>`;
    return;
  }
  const nearBottom = !(list.scrollHeight - list.scrollTop - list.clientHeight > 48);
  const keep = list.scrollTop;
  list.innerHTML = items.map(liveItemHtml).join("");
  if (opts && opts.scroll && nearBottom) list.scrollTop = list.scrollHeight;
  else list.scrollTop = keep;
}
async function loadLiveComments(forceFull) {
  if (LIVE.loading || !state.authed) return;
  LIVE.loading = true;
  try {
    const wantFull = !!forceFull || !LIVE.lastId || (Date.now() - LIVE.fullAt > 30000);
    const path = wantFull ? "/api/live-comments?limit=100" : `/api/live-comments?after_id=${LIVE.lastId}`;
    const res = await api(path);
    if (!state.authed) return;
    const list = Array.isArray(res.comments) ? res.comments : [];
    if (!res.incremental) {
      LIVE.items = list;
      LIVE.fullAt = Date.now();
      LIVE.lastId = Number(res.latestId) || (list.length ? list[list.length - 1].id : 0);
      LIVE.loaded = true;
      paintLiveComments({ scroll: true });
    } else if (list.length) {
      const seen = new Set(LIVE.items.map(c => c.id));
      const fresh = list.filter(c => !seen.has(c.id));
      if (fresh.length) {
        LIVE.items = LIVE.items.concat(fresh).sort((a, b) => a.id - b.id).slice(-100);
        LIVE.lastId = Math.max(LIVE.lastId, ...fresh.map(c => c.id));
        paintLiveComments({ scroll: true });
      }
    }
  } catch (err) {
    const cnt = $("#liveCount");
    if (cnt) cnt.textContent = "연결 대기 중…";
  } finally {
    LIVE.loading = false;
  }
}
function stopLiveComments() {
  if (LIVE.timer) { clearInterval(LIVE.timer); LIVE.timer = null; }
}
function startLiveComments() {
  stopLiveComments();
  if (LIVE.loaded) paintLiveComments({ scroll: true });
  loadLiveComments(true).catch(() => {});
  LIVE.timer = setInterval(() => {
    if (document.hidden || !state.authed) return;
    loadLiveComments(false).catch(() => {});
  }, 2500);
  state.timers.push(LIVE.timer);
}
async function sendLiveComment() {
  const input = $("#liveInput");
  if (!input || LIVE.sending) return;
  const text = String(input.value || "").trim();
  if (!text) { input.focus(); return; }
  if (text.length > 500) { toast("메시지는 500자 이하로 입력해 주세요.", "alert"); return; }
  LIVE.sending = true;
  const btn = $("#liveSend");
  if (btn) btn.disabled = true;
  try {
    const res = await api("/api/live-comments", { method: "POST", body: { content: text, deviceLabel: myDeviceLabel() } });
    input.value = "";
    const c = res.comment;
    if (c && !LIVE.items.some(x => x.id === c.id)) {
      LIVE.items = LIVE.items.concat([c]).sort((a, b) => a.id - b.id).slice(-100);
      LIVE.lastId = Math.max(LIVE.lastId, c.id);
      paintLiveComments({ scroll: true });
    }
  } catch (err) {
    toast(err.message || "메시지를 보내지 못했습니다.", "alert");
  } finally {
    LIVE.sending = false;
    if (btn) btn.disabled = false;
    input.focus();
  }
}

/* ---------- 모바일 홈: 3×3 타일 · 날씨 · 미니 톡 ---------- */
const WEATHER_CITIES = [
  { key: "hwaseong", name: "화성 반월동", lat: 37.2250, lon: 127.0704 },
  { key: "suwon", name: "수원", lat: 37.2636, lon: 127.0286 },
  { key: "osan", name: "오산", lat: 37.1499, lon: 127.0698 },
  { key: "pyeongtaek", name: "평택", lat: 36.9921, lon: 127.1129 }
];
let WEATHER = { city: lsGet("gs.weather.city", "hwaseong"), data: null, loading: false, err: "", timer: null };
const ISSUE_LABEL = { open: "미조치", doing: "조치 중", done: "조치 완료" };
const ISSUE_NEXT = { open: "doing", doing: "done", done: "open" };
const ISSUE_NEXT_LABEL = { open: "조치 중으로", doing: "조치 완료", done: "다시 열기" };

function weatherCityInfo(key) { return WEATHER_CITIES.find(c => c.key === key) || WEATHER_CITIES[0]; }
function weatherInfo(code) {
  const c = Number(code);
  if (c === 0) return { t: "맑음", ic: "wx-sun" };
  if (c === 1) return { t: "구름 조금", ic: "wx-partly" };
  if (c === 2) return { t: "구름 많음", ic: "wx-partly" };
  if (c === 3) return { t: "흐림", ic: "wx-cloud" };
  if (c === 45 || c === 48) return { t: "안개", ic: "wx-fog" };
  if (c >= 51 && c <= 57) return { t: "이슬비", ic: "wx-drizzle" };
  if (c >= 61 && c <= 67) return { t: "비", ic: "wx-rain" };
  if (c >= 71 && c <= 77) return { t: "눈", ic: "wx-snow" };
  if (c >= 80 && c <= 82) return { t: "소나기", ic: "wx-rain" };
  if (c === 85 || c === 86) return { t: "소낙눈", ic: "wx-snow" };
  if (c >= 95) return { t: "뇌우", ic: "wx-storm" };
  return { t: "날씨", ic: "wx-cloud" };
}
function wxCacheGet(key) { try { const raw = localStorage.getItem("gs.weather.cache." + key); return raw ? JSON.parse(raw) : null; } catch (e) { return null; } }
function wxCacheSet(key, data) { try { localStorage.setItem("gs.weather.cache." + key, JSON.stringify(data)); } catch (e) {} }
function weatherBodyHtml() {
  const city = weatherCityInfo(WEATHER.city);
  const d = WEATHER.data;
  const chips = WEATHER_CITIES.map(c => `<button type="button" class="wx-city ${c.key === WEATHER.city ? "on" : ""}" data-act="weatherCity" data-city="${c.key}">${esc(c.name)}</button>`).join("");
  let body = "";
  if (d) {
    const wi = weatherInfo(d.code);
    body = `<div class="wx-main">
        <div class="wx-now"><span class="wx-emoji" aria-hidden="true">${icon(wi.ic, "lg")}</span><div class="wx-temp">${Math.round(Number(d.temp) || 0)}<small>°C</small></div></div>
        <div class="wx-cond"><b>${esc(wi.t)}</b><span>체감 ${Math.round(Number(d.feels) || 0)}° · 습도 ${Math.round(Number(d.hum) || 0)}% · 바람 ${Math.round(Number(d.wind) || 0)}km/h</span></div>
      </div>
      <div class="wx-hours">
        ${(d.hourly || []).slice(0, 8).map(h => `<div class="wx-hour"><span class="wx-h-time">${esc(String(h.time || "").slice(11, 16))}</span><span class="wx-h-ic" aria-hidden="true">${icon(weatherInfo(h.code).ic, "sm")}</span><span class="wx-h-temp">${Math.round(Number(h.temp) || 0)}°</span>${Number(h.pop) > 0 ? `<span class="wx-h-pop">${Math.round(Number(h.pop))}%</span>` : `<span class="wx-h-pop wx-dim">–</span>`}</div>`).join("")}
      </div>
      <div class="wx-note">${esc(city.name)} · Open-Meteo${d.fetchedLabel ? " · " + esc(d.fetchedLabel) : ""}${WEATHER.err ? " · " + esc(WEATHER.err) : ""}</div>`;
  } else if (WEATHER.err) {
    body = `<div class="wx-err">${icon("alert", "sm")}<span>${esc(WEATHER.err)}</span><button type="button" class="btn sm ghost" data-act="weatherRetry">다시 시도</button></div>`;
  } else {
    body = `<div class="wx-loading"><span class="wx-spin"></span><b class="wx-ld-text">${esc(city.name)} 날씨를 불러오는 중…</b></div>`;
  }
  return `<div class="wx-head">${icon("sun", "sm")}<h3>실시간 현장 날씨</h3><button class="wx-refresh" type="button" data-act="weatherRetry" aria-label="날씨 새로고침">${icon("refresh", "sm")}</button></div>
    <div class="wx-cities">${chips}</div>${body}`;
}
function weatherCardHtml() {
  return `<section class="card wx-card" id="wxCard" aria-label="실시간 현장 날씨">${weatherBodyHtml()}</section>`;
}
function paintWeather() { const el = $("#wxCard"); if (el) el.innerHTML = weatherBodyHtml(); }
async function loadWeather(force) {
  const city = weatherCityInfo(WEATHER.city);
  if (!force) {
    const cached = wxCacheGet(city.key);
    if (cached) { WEATHER.data = cached; WEATHER.err = ""; paintWeather(); if (Date.now() - (cached.ts || 0) < 10 * 60 * 1000) return; }
  }
  WEATHER.loading = true; WEATHER.err = "";
  paintWeather();
  try {
    if (typeof navigator !== "undefined" && navigator.onLine === false) throw new Error("offline");
    const url = `https://api.open-meteo.com/v1/forecast?latitude=${city.lat}&longitude=${city.lon}&current=temperature_2m,apparent_temperature,relative_humidity_2m,weather_code,wind_speed_10m&hourly=temperature_2m,weather_code,precipitation_probability&timezone=Asia%2FSeoul&forecast_days=2`;
    const res = await fetch(url, { cache: "no-store" });
    if (!res.ok) throw new Error("weather " + res.status);
    const j = await res.json();
    const cur = j.current || {};
    const h = j.hourly || {};
    const curTime = String(cur.time || "").slice(0, 13);
    let idx = (h.time || []).findIndex(t => String(t).slice(0, 13) >= curTime);
    if (idx < 0) idx = 0;
    const hourly = [];
    for (let i = idx; i < Math.min((h.time || []).length, idx + 8); i++) {
      hourly.push({ time: h.time[i], temp: h.temperature_2m ? h.temperature_2m[i] : 0, code: h.weather_code ? h.weather_code[i] : 0, pop: h.precipitation_probability ? (h.precipitation_probability[i] || 0) : 0 });
    }
    const now = new Date();
    const p = v => String(v).padStart(2, "0");
    const data = { ts: Date.now(), temp: Number(cur.temperature_2m), feels: Number(cur.apparent_temperature), hum: Number(cur.relative_humidity_2m), wind: Number(cur.wind_speed_10m), code: Number(cur.weather_code), hourly, fetchedLabel: `${p(now.getHours())}:${p(now.getMinutes())} 기준` };
    WEATHER.data = data; WEATHER.err = "";
    wxCacheSet(city.key, data);
  } catch (e) {
    const cached = wxCacheGet(city.key);
    if (cached) { WEATHER.data = cached; WEATHER.err = "최근 저장값 표시 중"; }
    else { WEATHER.data = null; WEATHER.err = "날씨를 불러올 수 없습니다. 네트워크를 확인해 주세요."; }
  } finally {
    WEATHER.loading = false;
    paintWeather();
  }
}
function stopWeather() { if (WEATHER.timer) { clearInterval(WEATHER.timer); WEATHER.timer = null; } }
function startWeather() {
  stopWeather();
  WEATHER.city = lsGet("gs.weather.city", WEATHER.city || "hwaseong");
  loadWeather(false).catch(() => {});
  WEATHER.timer = setInterval(() => { if (!document.hidden && state.authed) loadWeather(true).catch(() => {}); }, 10 * 60 * 1000);
  state.timers.push(WEATHER.timer);
}

// 안전자료실의 교육·체크리스트 분류 자료(필요 시 TBM 화면에서 참고 목록으로 쓰기 위한 도우미).
function safetyTbmDocs() { return POSTS.filter(p => p.kind === "safety" && p.cat === "교육·체크리스트"); }

/* 홈 · 전체메뉴 공용 미니멀 아코디언 — 대분류 4개, 한 번에 하나만 열린다.
   시안·데모 성격 메뉴는 soon:true → '준비 중' 배지, 모바일 TBM 은 미서명 있을 때 '서명 대기 N건' 배지. */
function menuGroups() {
  const tbmBadge = TBM.pendingCount > 0 ? `서명 대기 ${TBM.pendingCount}건` : "";
  const w = WORK || {};
  const pPending = Number(w.proposals && w.proposals.pending) || 0;
  const rPending = Number(w.risk && w.risk.pending) || 0;
  const kPending = Number(w.keeper && w.keeper.pending) || 0;
  return [
    { k: "paperless", title: "현장 페이퍼리스 4대 실무", sub: "개선제안, 의견청취, TBM, 안전지킴이", items: [
      { to: "#/proposals", ic: "file", kw: "산업안전보건위원회 아이디어 등급 심사표 제안", t: "산안위 개선제안", badge: pPending > 0 ? `심사 대기 ${pPending}건` : "" },
      { to: "#/risk-voice", ic: "chat", kw: "위험요인 조사 21문항 순회점검 위평", t: "위험성평가 의견청취", badge: rPending > 0 ? `검토 중 ${rPending}건` : "" },
      { to: "#/tbm", ic: "hardhat", kw: "티비엠 작업 전 안전점검회의 회의록 서명", t: "모바일 TBM", badge: tbmBadge },
      { to: "#/keeper", ic: "shieldc", kw: "활동일지 아차사고", t: "안전지킴이 활동보고서", badge: kPending > 0 ? `확인 대기 ${kPending}건` : "" }
    ] },
    { k: "field", title: "현장 소통·점검", sub: "할 일, 실시간 톡, 인수인계, 공지", items: [
      { to: "#/inbox", ic: "bell", kw: "알림 내 기록 해야 할 일 진행 상황", t: "할 일과 알림" },
      { to: "#/live", ic: "chat", kw: "채팅 대화 메시지", t: "실시간 톡" },
      // v30: 순회점검(#/patrol) · 이슈(#/issues)는 내비게이션에서 숨김 — 화면·API·데이터는 그대로 두고 URL 직접 접근만 가능하다.
      { to: "#/handover", ic: "swap", kw: "전달사항 다음 조", t: "교대 인수인계" },
      { to: "#/board", ic: "megaphone", kw: "공지사항 필독", t: "공지·인수인계" }
    ] },
    // v31: 사용하지 않는 준비 중 메뉴 그룹 `근무 · 출입 관리`(주간 근무표 #/shift/table · 근무 현황 #/shift · 게이트 상태 #/gates · 출입 · 보안 #/access)는
    // 전체메뉴에서 제거(숨김) — v30 순회/이슈와 같이 화면·라우트·코드는 그대로 두고 URL 직접 접근만 가능하다.
    { k: "safety", title: "안전·교육 자료", sub: isAdmin() ? "안전보건 일정, 자료실, 보고서" : "자료실, 보고서", items: [
      ...(isAdmin() ? [{ to: "#/duties", ic: "cal", kw: "법정 의무 교육 건강진단 상시평가 정기평가 도급 점검 예정일", t: "안전보건 일정" }] : []),
      { to: "#/safety", ic: "book", kw: "매뉴얼 SOP 안전수칙 체크리스트 양식", t: "안전자료실" },
      { to: "#/reports", ic: "chart", kw: "월간 보고 실적 위험성 지도 CSV", t: "보고서·통계" }
    ] },
    { k: "team", title: "사업팀·계정 관리", sub: isAdmin() ? "사업팀 소개, 조직도, 계정, 운영 현황" : "사업팀 소개, 조직도, 내 계정", items: [
      { to: "#/about", ic: "building", kw: "회사 휴먼TSS", t: "HS2사업팀 소개" },
      { to: "#/about/org", ic: "users", kw: "연락처 직원 부서", t: "조직도" },
      { to: "#/changelog", ic: "refresh", kw: "새 기능 버전", t: "업데이트 이력 (ver.1)" },
      { to: "#/me", ic: "user", kw: "비밀번호 글씨 크기 테마 다크 로그아웃 메일 앱 설치", t: "내 계정·설정" },
      ...(isAdmin() ? [{ to: "#/admin/overview", ic: "sliders", kw: "건의함 저장소 백업 로그", t: "운영 현황·활동 이력" }, { to: "#/admin/users", ic: "lock", kw: "직원 등록 비밀번호 초기화 권한", t: "계정·직원 관리" }] : [])
    ] }
  ];
}
function accToggleKey(k) {
  state.openAcc = state.openAcc === k ? null : k;
  return state.openAcc;
}
/* 넓은 화면(PC)에서는 네 묶음을 모두 펼쳐 한눈에 보여 준다. 폰에서는 한 번에 하나만 연다. */
function isWideMenu() { try { return window.matchMedia("(min-width: 960px)").matches === true; } catch (e) { return false; } }
function menuAccordionHtml() {
  const openK = state.openAcc, wide = isWideMenu();
  return `<div class="acc${wide ? " is-wide" : ""}">
    ${menuGroups().map(g => {
      const open = wide || openK === g.k;
      const names = `<span class="acc-tt"><span class="acc-title" id="acc-${g.k}-t">${esc(g.title)}</span>${wide ? "" : `<span class="acc-sub">${esc(g.sub || "")}</span>`}</span>`;
      return `<section class="acc-item${open ? " open" : ""}" data-acc="${g.k}">
        <h3 class="acc-h">
          ${wide ? `<span class="acc-btn is-static">${names}</span>` : `<button type="button" class="acc-btn" data-act="acc" data-k="${g.k}" aria-expanded="${open ? "true" : "false"}" aria-controls="acc-${g.k}">
            ${names}
            <span class="acc-chev" aria-hidden="true">${icon("chev", "sm")}</span>
          </button>`}
        </h3>
        <div class="acc-panel" id="acc-${g.k}" role="region" aria-labelledby="acc-${g.k}-t" aria-hidden="${open ? "false" : "true"}">
          <div class="acc-panel-in">
            <div class="acc-body">
              <ul class="acc-list">
                ${g.items.map(it => `<li><a class="acc-link" href="${it.to}"><span class="acc-link-t">${esc(it.t)}</span>${it.badge ? `<span class="acc-badge">${esc(it.badge)}</span>` : ""}${it.soon ? `<span class="acc-soon">준비 중</span>` : ""}</a></li>`).join("")}
              </ul>
            </div>
          </div>
        </div>
      </section>`;
    }).join("")}
  </div>`;
}
/* v37 — 사진 7장을 직접 확인해 정한 세로 초점(object-position Y%).
   m = 모바일 세로형(9:16) · d = 데스크톱. cover 로 좌우 꽉 채우고 위쪽 빈 천장만 잘라 내며
   머리·얼굴·어깨·손·허리까지는 잘리지 않는 값이다. */
const HOME_HERO_SLIDES = [
  { src: "/images/hero-3d-team.webp", mobile: "/images/hero-3d-team-portrait.webp", focus: "50% 22%", m: "50% 100%", d: "50% 84%",
    alt: "휴먼TSS 정장 근무자 3명이 스피드게이트와 검색대 로비에 서 있는 모습" },
  { src: "/images/hero-3d-couple.webp", mobile: "/images/hero-3d-couple-portrait.webp", focus: "53% 22%", m: "50% 82%", d: "50% 48%",
    alt: "휴먼TSS 정장 근무자 남녀가 검색대 로비에 나란히 서 있는 모습" },
  { src: "/images/hero-3d-scanner.webp", mobile: "/images/hero-3d-scanner-portrait.webp", focus: "52% 22%", m: "50% 97%", d: "50% 100%",
    alt: "휴먼TSS 보안요원이 금속탐지기 게이트 앞에서 안내 손짓을 하며 웃는 모습" },
  // 세로형(9:16) 실사 — 데스크톱에서도 이 한 장을 cover 로 쓴다(양쪽 초점은 CSS).
  { src: "/images/hero-3d-lobby-portrait.webp", mobile: null, focus: "50% 30%", m: "50% 100%", d: "50% 52%",
    alt: "휴먼TSS 정장 근무자 남녀가 밝은 로비에서 나란히 서 있는 모습" },
  // 새 로비 실사(세로형 9:16) — 모바일은 위아래 여백 없이 꽉 차는 세로형,
  // 데스크톱은 같은 사진에서 인물 얼굴·정장이 자연스럽게 남는 16:9 가로 대응본을 <picture> 로 내려 준다.
  { src: "/images/hero-3d-lobby2.webp", mobile: "/images/hero-3d-lobby2-portrait.webp", focus: "50% 22%", m: "50% 49%", d: "50% 34%",
    alt: "휴먼TSS 정장 근무자 남녀가 리스가 걸린 유리창 로비에서 나란히 서 있는 모습" },
  // 로비 벽면 안내 스크린(월패드·키오스크) 점검 실사 — 모바일 세로형 / 데스크톱 16:9 가로 대응본
  { src: "/images/hero-3d-lobby3.webp", mobile: "/images/hero-3d-lobby3-portrait.webp", focus: "50% 22%", m: "50% 58%", d: "50% 54%",
    alt: "휴먼TSS 정장 근무자 남녀가 로비 벽면 안내 스크린을 함께 확인하는 모습" },
  // 리셉션 데스크 방문 안내 실사 — 모바일 세로형 / 데스크톱 16:9 가로 대응본
  { src: "/images/hero-3d-lobby4.webp", mobile: "/images/hero-3d-lobby4-portrait.webp", focus: "50% 22%", m: "50% 72%", d: "50% 38%",
    alt: "휴먼TSS 정장 근무자 남녀가 리셉션 데스크에서 방문객을 안내하는 모습" }
];
/* 작은 화면(모바일 세로)에서는 세로형 사진을 써서 히어로 영역을 위아래 빈 공간 없이 채운다.
   (가로형 16:9 사진을 세로 화면에 cover 로 채우면 양옆 인물이 잘리기 때문) */
/* v38 — 사진별 머리카락 맨 윗선(원본 세로 0~1) · v37 검증 때 사진을 직접 확인해 잰 값.
   히어로가 낮아지는 소형 화면(예: 360×640 → 히어로 약 303px)에서도 머리·얼굴이 절대 잘리지 않도록
   heroFit() 이 세로 초점을 자동으로 위로 보정한다. (충분히 큰 화면에서는 v37 초점을 그대로 쓴다) */
const HERO_HEAD_M = [0.485, 0.355, 0.415, 0.415, 0.215, 0.255, 0.315];
const HERO_HEAD_D = [0.180, 0.110, 0.210, 0.415, 0.080, 0.120, 0.090];
const HERO_MOBILE_MQ = "(max-width: 699px)";
/* 세로로 든 태블릿도 히어로가 정사각형에 가까워, 가로 사진을 쓰면 양옆 인물이 잘린다. 세로형 사진을 함께 쓴다. */
const HERO_TABLET_MQ = "(max-width: 959px) and (orientation: portrait)";
function isMobileHero() {
  try { return !!(window.matchMedia && (window.matchMedia(HERO_MOBILE_MQ).matches || window.matchMedia(HERO_TABLET_MQ).matches)); } catch (e) { return false; }
}
function heroSrcFor(s, mobile) {
  if (!s) return "";
  return mobile ? (s.mobile || s.src) : s.src;
}
/* 로그인 히어로 배경: 홈 히어로 실사 7종 중 화면에 들어올 때마다 무작위 1장.
   직전에 보여 준 사진은 피해서 새로고침할 때마다 배경이 바뀌도록 한다(풀이 1장이면 그대로).
   세로형 사진을 쓰고, 글자는 사진 아래 남색 띠에 둔다. */
const LOGIN_BG_POOL = HOME_HERO_SLIDES.map(s => s.src);
let loginBgLast = null;
let loginBgShown = null;   // 이번 페이지 진입에서 이미 고른 사진(로고인 화면이 여러 번 그려져도 같은 사진 유지)
function pickLoginBg() {
  let prev = loginBgLast;
  try { const v = sessionStorage.getItem("gp.loginBg"); if (v) prev = v; } catch (e) {}
  const others = LOGIN_BG_POOL.filter(s => s !== prev);
  const list = others.length ? others : LOGIN_BG_POOL;
  const src = list[Math.floor(Math.random() * list.length)];
  loginBgLast = src;
  try { sessionStorage.setItem("gp.loginBg", src); } catch (e) {}
  return src;
}
function applyLoginBg() {
  const box = $("#loginBg");
  const img = $("#loginPhoto");
  if (!box || !img) return;
  // 로그인 화면을 열 때(진입·새로고침·로그아웃 후 재진입) 한 번만 무작위로 고른다.
  if (!loginBgShown) loginBgShown = pickLoginBg();
  const chosen = loginBgShown;
  const item = HOME_HERO_SLIDES.find(s => s.src === chosen);
  const src = item ? heroSrcFor(item, true) : chosen;
  if (img.getAttribute("src") === src && box.classList.contains("is-ready")) return;
  box.classList.remove("is-ready");
  img.onload = function () { fitLoginPhoto(); box.classList.add("is-ready"); };
  img.onerror = function () { img.onerror = null; img.src = "/assets/hero-team.svg"; box.classList.add("is-ready"); };
  if (img.getAttribute("src") !== src) {
    img.src = src;
    img.setAttribute("data-src", src);
  }
  if (img.complete && img.naturalWidth > 0) { fitLoginPhoto(); box.classList.add("is-ready"); }
}
/* 로그인 사진의 세로 초점: 상자 크기가 어떻든 머리 위에 여백을 조금 두고 얼굴이 잘리지 않게 맞춘다. */
function fitLoginPhoto() {
  const box = $("#loginBg"), img = $("#loginPhoto");
  const w = box && box.clientWidth, h = box && box.clientHeight;
  if (!w || !h || !img || !img.naturalWidth) return;
  const head = HERO_HEAD_M[HOME_HERO_SLIDES.findIndex(s => s.src === loginBgShown)];
  const drawH = img.naturalHeight * Math.max(w / img.naturalWidth, h / img.naturalHeight), rest = drawH - h;
  if (head == null || rest < 1) { img.style.removeProperty("object-position"); return; }
  const top = Math.min(rest, Math.max(0, head * drawH - h * .16));
  img.style.objectPosition = `50% ${(top / rest * 100).toFixed(2)}%`;
}
/* 홈 히어로 시작 슬라이드도 매번 무작위로 고른다 — 로그인 직후 메인 사진이 늘 3명 사진으로 시작하지 않게. */
function pickRandomStart(count, prev) {
  if (count < 2) return 0;
  const pool = [];
  for (let i = 0; i < count; i++) if (i !== prev) pool.push(i);
  return pool[Math.floor(Math.random() * pool.length)];
}
/* 홈 4대 실무 바로가기 카드 — 아이콘 · 실시간 건수 · 대기 배지 (과한 글자 없이) */
function homeShortcutCardsHtml() {
  const w = WORK || {};
  const p = w.proposals || {}, r = w.risk || {}, k = w.keeper || {}, t = w.tbm || {};
  const num = v => (v == null ? "–" : String(Number(v) || 0));
  const items = [
    { to: "#/proposals", ic: "file", tone: "brand", t: "산안위 개선제안", n: p.total, unit: "건",
      badge: Number(p.pending) > 0 ? `심사 대기 ${num(p.pending)}` : "" },
    { to: "#/risk-voice", ic: "chat", tone: "cyan", t: "위험성평가 의견청취", n: r.total, unit: "건",
      badge: Number(r.pending) > 0 ? `검토 중 ${num(r.pending)}` : "" },
    { to: "#/tbm", ic: "hardhat", tone: "violet", t: "모바일 TBM", n: t.open, unit: "회 진행",
      badge: Number(t.pending) > 0 ? `미서명 ${num(t.pending)}` : "" },
    { to: "#/keeper", ic: "shieldc", tone: "ok", t: "안전지킴이", n: k.today, unit: "건 · 오늘",
      badge: Number(k.pending) > 0 ? `확인 대기 ${num(k.pending)}` : "" }
  ];
  return items.map(it => `<a class="hsc-card t-${it.tone}" href="${it.to}" aria-label="${esc(it.t)}">
      <span class="hsc-top"><span class="hsc-ic" aria-hidden="true">${icon(it.ic, "sm")}</span>${it.badge ? `<span class="hsc-badge">${esc(it.badge)}</span>` : ""}</span>
      <span class="hsc-t">${esc(it.t)}</span>
      <span class="hsc-n"><b>${esc(num(it.n))}</b>${esc(it.unit)}</span>
    </a>`).join("");
}
function paintHomeShortcuts() {
  const el = $("#homeShortcuts");
  if (!el) return;
  const grid = el.querySelector(".hsc-grid") || el;
  grid.innerHTML = homeShortcutCardsHtml();
  // v38: 실시간 건수·배지가 도착해 카드 높이가 바뀌면 히어로 높이도 함께 바뀌므로 초점을 다시 보정한다.
  if (typeof heroFitActive === "function" && $(".home-hero.bleed")) heroFitActive(false);
}
async function loadWorkSummary() {
  try {
    const res = await api("/api/work-summary");
    if (res && res.ok) {
      WORK = {
        proposals: res.proposals, risk: res.risk, keeper: res.keeper, tbm: res.tbm
      };
      if (res.tbm && res.tbm.pending != null) TBM.pendingCount = Number(res.tbm.pending) || 0;
    }
  } catch (e) { /* 건수 표시는 실패해도 화면을 막지 않는다 */ }
  const { segs } = parseHash();
  const first = segs[0] || "";
  if (!first) paintHomeShortcuts();
  if (first === "menu") { const box = $("#menuAcc"); if (box) box.innerHTML = menuAccordionHtml(); }
}
function pageHome() {
  const n = nowParts();
  const u = AUTH.user || {};
  const hour = n.h;
  const greet = hour < 5 ? "야간 근무 수고 많습니다" : hour < 11 ? "좋은 아침입니다" : hour < 18 ? "좋은 오후입니다" : "좋은 저녁입니다";
  // 홈: 메인 사진(4.5초마다 자동 순환) + 회사·사업팀 인사 → 바로 아래 4대 실무 바로가기 카드. 그 밖의 홈 블록은 두지 않는다.
  // v38: 실시간 톡 미리보기 카드는 홈에서 완전히 뺐다 — 하단 탭바 '실시간톡'(#/live)으로 들어가야만 보인다.
  return `<div class="page home">
    <section class="home-hero bleed" aria-label="휴먼TSS HS2사업팀">
      ${HOME_HERO_SLIDES.map((s, i) => `<picture><source media="${HERO_MOBILE_MQ}" srcset="${s.mobile || s.src}"><source media="${HERO_TABLET_MQ}" srcset="${s.mobile || s.src}"><img class="home-hero-img hero-slide${i === 0 ? " is-active" : ""}" src="${s.src}" style="--hpos-m:${s.m || "50% 100%"};--hpos-d:${s.d || "50% 100%"}" onerror="this.onerror=null;this.src='/assets/hero-team.svg'"
        alt="${s.alt}" decoding="async" loading="lazy"></picture>`).join("\n      ")}
      <div class="home-hero-scrim" aria-hidden="true"></div>
      <div class="hh-foot">
        <div class="home-hero-txt"><h2>${esc(greet)}, ${esc(u.name || "근무자")} 님</h2></div>
        <div id="homeTodo">${homeTodoHtml()}</div>
      </div>
    </section>
    <div class="home-shortcuts" id="homeShortcuts" aria-label="현장 페이퍼리스 4대 실무">
      <div class="hsc-grid">${homeShortcutCardsHtml()}</div>
    </div>
  </div>`;
}
/* 홈 메인 사진 자동 슬라이드: 4.5초마다 다음 사진으로 0.9초 크로스페이드.
   화면을 옮기면 render()가 stopHeroSlides()로 타이머를 반드시 정리한다. */
function stopHeroSlides() {
  if (state.heroTimer != null) { clearInterval(state.heroTimer); state.heroTimer = null; }
  if (state.heroFadeTimer != null) { clearTimeout(state.heroFadeTimer); state.heroFadeTimer = null; }
  const hero = $(".home-hero.bleed");
  if (hero && hero._heroFitTimer != null) { clearTimeout(hero._heroFitTimer); hero._heroFitTimer = null; hero.style.transition = ""; }
  if (hero && hero._heroRO) { try { hero._heroRO.disconnect(); } catch (e) {} hero._heroRO = null; }
}
/* v37 홈 히어로 — 위쪽 빈 천장 크롭.
   높이(모바일 clamp · 데스크톱 420px)와 object-fit: cover, 사진별 초점(--hpos-m · --hpos-d)은
   모두 CSS 가 담당한다(사진 7장을 직접 확인해 정한 값). JS 는 높이를 계산하거나 바꾸지 않으므로
   슬라이드가 넘어가도 히어로 높이가 흔들리지 않는다(흔들림 0 · CLS 0). */
function syncHeroBgSrc() {
  if (!$(".home-hero.bleed")) return;
  $$(".home-hero .home-hero-bg").forEach((bg, i) => {
    const s = HOME_HERO_SLIDES[i];
    if (!s) return;
    const want = heroSrcFor(s, isMobileHero());
    if (want && bg.getAttribute("data-fit-src") !== want) {
      bg.setAttribute("data-fit-src", want);
      bg.src = want;
    }
  });
}
function heroFit(slide) {
  /* v38 — 히어로 높이는 CSS flex(남는 공간 자동 채움)가 정하고, 여기서는 세로 초점만 보정한다.
     · 충분히 큰 화면(390×844 이상)에서는 v37 에서 정한 사진별 초점(--hpos-m · --hpos-d) 그대로.
     · 히어로가 낮아진 소형 화면에서는 머리 위 안전선(HERO_HEAD_M)을 지키도록 초점을 위로 당긴다.
       (cover 배율로 보이는 세로 비율 f 일 때, 보이는 맨 위 = (1-f)·py ≤ head-1%p 가 되게 py 를 제한) */
  const hero = slide && slide.closest ? slide.closest(".home-hero.bleed") : null;
  if (!hero) return;
  const imgs = [...hero.querySelectorAll(".hero-slide")];
  const i = imgs.indexOf(slide);
  const r = hero.getBoundingClientRect();
  const nw = slide.naturalWidth || 0, nh = slide.naturalHeight || 0;
  if (i < 0 || !r.width || !r.height || !nw || !nh) return;
  const mobile = isMobileHero();
  const def = (mobile ? slide.style.getPropertyValue("--hpos-m") : slide.style.getPropertyValue("--hpos-d")) || "50% 100%";
  const parts = def.trim().split(/\s+/);
  const px = parts[0] || "50%";
  const pyDef = Math.min(1, Math.max(0, (parseFloat(parts[1]) || 100) / 100));
  const scale = Math.max(r.width / nw, r.height / nh);
  const drawH = nh * scale;
  const f = Math.min(1, r.height / drawH);
  const head = (mobile ? HERO_HEAD_M : HERO_HEAD_D)[i];
  if (head == null || f <= 0.001 || f >= 0.999) { slide.style.removeProperty("object-position"); return; }
  const pyMax = Math.max(0, (head - 0.01) / (1 - f));
  const py = Math.min(pyDef, pyMax);
  if (Math.abs(py - pyDef) < 0.0005) slide.style.removeProperty("object-position");
  else slide.style.objectPosition = `${px} ${(py * 100).toFixed(2)}%`;
}
function heroFitActive(animate) {
  const hero = $(".home-hero.bleed");
  if (!hero) return;
  const a = hero.querySelector(".hero-slide.is-active");
  if (a) heroFit(a, animate);
}
function bindHeroFit(slides) {
  slides.forEach(s => {
    if (s._fitBound) return;
    s._fitBound = true;
    s.addEventListener("load", () => { heroFit(s, true); });
  });
}
function heroOnResize() {
  if (!$(".home-hero.bleed")) return;
  clearTimeout(heroOnResize._t);
  heroOnResize._t = setTimeout(() => {
    if (!$(".home-hero.bleed")) return;
    syncHeroBgSrc();
    heroFitActive(false);
  }, 120);
}
function startHeroSlides() {
  stopHeroSlides();
  const slides = $$(".home-hero .hero-slide");
  // 같은 사진의 블러 배경 레이어(박스 전체를 채우는 배경)도 함께 전환한다.
  const bgs = $$(".home-hero .home-hero-bg");
  const hasBgs = bgs.length === slides.length;
  if (slides.length < 2) return;
  syncHeroBgSrc();
  bindHeroFit(slides);
  // v38: 기종 높이에 따라 히어로 높이가 바뀌면(주소창·화면 회전·카드 높이 변동) 초점을 다시 보정한다.
  const heroEl = $(".home-hero.bleed");
  if (heroEl && typeof ResizeObserver !== "undefined" && !heroEl._heroRO) {
    heroEl._heroRO = new ResizeObserver(() => { heroFitActive(false); });
    heroEl._heroRO.observe(heroEl);
  }
  let idx = slides.findIndex(s => s.classList.contains("is-active"));
  if (idx < 0) { idx = 0; slides[0].classList.add("is-active"); }
  let prevStart = -1;
  try { const v = sessionStorage.getItem("gp.heroStart"); if (v !== null && v !== "") prevStart = parseInt(v, 10); } catch (e) {}
  const startIdx = pickRandomStart(slides.length, Number.isInteger(prevStart) ? prevStart : -1);
  if (startIdx !== idx) {
    slides[idx].classList.remove("is-active");
    slides[startIdx].classList.add("is-active");
    idx = startIdx;
  }
  try { sessionStorage.setItem("gp.heroStart", String(idx)); } catch (e) {}
  // 지금 보일 사진을 먼저 받고, 다 받은 뒤에 다음 한 장만 미리 받는다. 나머지는 차례가 올 때까지 받지 않는다(CSS .is-next).
  const readyNext = i => slides.forEach((s, k) => s.classList.toggle("is-next", k === (i + 1) % slides.length));
  slides[idx].setAttribute("fetchpriority", "high");
  slides[idx].loading = "eager";
  if (slides[idx].complete && slides[idx].naturalWidth) readyNext(idx);
  else slides[idx].addEventListener("load", () => readyNext(idx), { once: true });
  if (hasBgs) bgs.forEach((b, i) => b.classList.toggle("is-active", i === idx));
  heroFitActive(false);
  const fadeMs = (window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches) ? 0 : 900;
  state.heroTimer = setInterval(() => {
    const prevIdx = idx;
    const prev = slides[prevIdx];
    const next = slides[(idx + 1) % slides.length];
    // 다음 사진을 아직 다 받지 못했으면(느린 데이터) 빈 화면을 보이지 않고 지금 사진을 그대로 둔다.
    if (!next.classList.contains("is-next") || next.complete === false) { readyNext(idx); return; }
    idx = (idx + 1) % slides.length;
    prev.classList.remove("is-active");
    prev.classList.add("is-prev");
    next.classList.add("is-active");
    if (hasBgs) {
      bgs[prevIdx].classList.remove("is-active");
      bgs[prevIdx].classList.add("is-prev");
      bgs[idx].classList.add("is-active");
    }
    heroFit(next, true);
    if (state.heroFadeTimer != null) clearTimeout(state.heroFadeTimer);
    state.heroFadeTimer = setTimeout(() => {
      slides.forEach((s, i) => { if (i !== idx) s.classList.remove("is-prev"); });
      readyNext(idx);
      if (hasBgs) bgs.forEach((b, i) => { if (i !== idx) b.classList.remove("is-prev"); });
      state.heroFadeTimer = null;
    }, fadeMs);
  }, 4500);
}

/* ---------- 순회점검·조치사진 (#/patrol) ---------- */
function patrolZones() {
  const list = GATES.map(g => g.name).filter(Boolean);
  ["로비·검색대", "주차장", "계단실·옥상", "기타"].forEach(z => { if (!list.includes(z)) list.push(z); });
  return list;
}
function bindPhotoPreview(inputId, prevId) {
  const inp = $("#" + inputId), prev = $("#" + prevId);
  if (!inp || !prev || inp._previewBound) return;
  inp._previewBound = true;
  inp.addEventListener("change", async () => {
    const f = inp.files && inp.files[0];
    if (!f) { prev.innerHTML = `${icon("plus", "sm")}사진 촬영/선택`; return; }
    let url = "";
    if (isHeicFile(f)) {
      prev.innerHTML = `<span class="ps-msg">${icon("refresh", "sm")}사진 변환 중…</span>`;
      const conv = await heicToJpeg(f);
      try { url = (conv !== f && typeof URL !== "undefined" && URL.createObjectURL) ? URL.createObjectURL(conv) : ""; } catch (e) {}
      if (!url) { prev.innerHTML = `<span class="ps-msg ps-heic">${icon("camera", "sm")}HEIC 사진 · 미리보기는 지원되지 않지만 그대로 저장됩니다</span>`; return; }
    } else {
      try { url = (typeof URL !== "undefined" && URL.createObjectURL) ? URL.createObjectURL(f) : ""; } catch (e) {}
    }
    prev.innerHTML = url ? `<img src="${url}" alt="선택한 사진 미리보기" decoding="async">` : `${icon("check", "sm")}${esc(f.name)}`;
  });
}
function hydratePatrol() {
  bindPhotoPreview("inspBefore", "inspBeforePrev");
  bindPhotoPreview("inspAfter", "inspAfterPrev");
}
function inspectionCardHtml(ins) {
  const photos = [];
  const photoFig = (url, cap) => `<figure class="fi-photo"><img src="${url}" alt="${cap} 사진" loading="lazy" decoding="async" onerror="this.closest('figure').classList.add('ph-fail');this.remove()"><figcaption>${cap}</figcaption><a class="ph-dl" href="${String(url).replace(/\/view$/, "/download")}" target="_blank" rel="noopener">${icon("download", "sm")}사진 내려받기</a></figure>`;
  if (ins.beforeUrl) photos.push(photoFig(ins.beforeUrl, "점검 전"));
  if (ins.afterUrl) photos.push(photoFig(ins.afterUrl, "조치 후"));
  const dev = ins.deviceLabel || "기기";
  return `<article class="card feed-item">
    <div class="fi-head">
      <span class="fi-zone">${icon("pin", "sm")}${esc(ins.zone || "구역 미지정")}</span>
      <span class="badge info plain lc-dev">${icon(/모바일|휴대폰|태블릿|iOS|Android/.test(dev) ? "phone" : "grid", "sm")}${esc(dev)}</span>
      <span class="fi-time mono">${esc(ins.timeLabel || liveTimeLabel(ins.createdAt))}</span>
    </div>
    <p class="fi-txt">${esc(ins.content)}</p>
    ${photos.length ? `<div class="fi-photos ${photos.length === 1 ? "one" : ""}">${photos.join("")}</div>` : ""}
    <div class="fi-meta"><span>${esc(ins.authorName || "운영")}</span>${ins.authorRole && ins.authorRole !== "user" ? badge(ins.authorRoleLabel || ins.authorRole, ROLE_TONE[ins.authorRole] || "neutral") : ""}<a class="fi-link" href="#/risk-voice?patrol=${ins.id}">${icon("chat", "sm")}의견청취 연계</a></div>
  </article>`;
}
function pagePatrol() {
  const zones = patrolZones();
  return `<div class="page">
    <div class="pagehead compact">
      <div class="grow">
        <h2 class="ptitle">순회점검·사진</h2>
        <p class="desc">구역을 고르고 점검 내용과 점검 전·후 사진을 남겨 주세요.</p>
      </div>
      <div class="tools"><a class="btn ghost sm" href="#/risk-voice">${icon("chat", "sm")}의견청취${isAdmin() ? "" : ""}</a>${isAdmin() ? `<a class="btn ghost sm" id="patrolCsvLink" href="/api/patrol-inspections.csv" download>${icon("download", "sm")}엑셀(CSV) 받기</a>` : ""}</div>
    </div>
    <form class="card form-card" id="inspForm" autocomplete="off" novalidate>
      <div class="fld">
        <label for="inspZone">구역 / 게이트</label>
        <select class="select" id="inspZone">${zones.map(z => `<option value="${esc(z)}">${esc(z)}</option>`).join("")}</select>
      </div>
      <div class="fld">
        <label for="inspContent">점검 내용</label>
        <textarea class="input" id="inspContent" rows="3" maxlength="1000" placeholder="예: G1 검색대 소화기 압력 정상"></textarea>
      </div>
      <div class="photo-slots">
        <label class="photo-slot" for="inspBefore">
          <span class="ps-label">점검 전 사진</span>
          <span class="ps-drop" id="inspBeforePrev">${icon("plus", "sm")}사진 촬영/선택</span>
          <input class="ps-file" id="inspBefore" type="file" accept="image/*,.heic,.heif">
        </label>
        <label class="photo-slot" for="inspAfter">
          <span class="ps-label">조치 후 사진</span>
          <span class="ps-drop" id="inspAfterPrev">${icon("plus", "sm")}사진 촬영/선택</span>
          <input class="ps-file" id="inspAfter" type="file" accept="image/*,.heic,.heif">
        </label>
      </div>
      ${mailToggleHtml("inspMail")}
      <div class="form-msg" id="inspMsg"></div>
      <div class="form-actions">
        <span class="f-hint">${badge(myDeviceLabel(), "info", true)} 사진은 jpg·png·gif·webp · 최대 10MB</span>
        <button class="btn solid" id="inspSubmit" type="submit">${icon("check", "sm")}점검 기록 남기기</button>
      </div>
    </form>
    <div class="home-sec"><h3>점검·조치 피드</h3><span>최근 ${INSPECTIONS.length}건</span></div>
    <div class="feed" id="inspFeed">
      ${INSPECTIONS.length ? INSPECTIONS.map(inspectionCardHtml).join("") : `<div class="empty">${icon("scan")}<b>아직 순회점검 기록이 없습니다</b><span>첫 점검 사진을 남겨 보세요.</span></div>`}
    </div>
  </div>`;
}
async function uploadPhotoFile(rawFile) {
  // 스마트폰 사진은 업로드 직전에 긴 변 1440px·JPEG 0.82로 축소한다.
  // 아이폰 HEIC/HEIF 는 디코딩 가능한 기기(iOS Safari 등)에서 JPEG 로 바꾸면서 함께 축소하고,
  // 변환이 불가능한 기기에서는 원본 그대로 올린다.
  const file = await compressImageFile(rawFile);
  const fd = new FormData();
  fd.append("file", file, file.name || "photo.jpg");
  const res = await api("/api/photos", { method: "POST", body: fd });
  return res.attachment && res.attachment.id;
}
async function onInspectionSubmit(e) {
  if (e && e.preventDefault) e.preventDefault();
  const zoneEl = $("#inspZone"), contentEl = $("#inspContent"), msg = $("#inspMsg"), btn = $("#inspSubmit");
  const zone = (zoneEl && zoneEl.value) || "";
  const content = ((contentEl && contentEl.value) || "").trim();
  const showErr = m => { if (msg) { msg.textContent = m; msg.classList.add("on"); } toast(m, "alert"); };
  if (msg) msg.classList.remove("on");
  if (!zone) return showErr("구역 또는 게이트를 선택해 주세요.");
  if (!content) return showErr("점검 내용을 입력해 주세요.");
  const beforeF = ($("#inspBefore") && $("#inspBefore").files || [])[0];
  const afterF = ($("#inspAfter") && $("#inspAfter").files || [])[0];
  if (btn) { btn.disabled = true; btn.textContent = "등록 중…"; }
  try {
    const beforeAttachmentId = beforeF ? await uploadPhotoFile(beforeF) : null;
    const afterAttachmentId = afterF ? await uploadPhotoFile(afterF) : null;
    const sendMail = !!($("#inspMail") && $("#inspMail").checked);
    if (btn) btn.textContent = sendMail ? "저장 · 메일 발송 중…" : "등록 중…";
    const res = await api("/api/patrol-inspections", { method: "POST", body: { zone, content, beforeAttachmentId, afterAttachmentId, deviceLabel: myDeviceLabel(), sendMail } });
    await refreshBootstrap();
    mailResultToast(res, "순회점검 기록을 저장했습니다");
    render();
  } catch (err) {
    showErr(err.message || "점검 기록을 저장하지 못했습니다.");
  } finally {
    if (btn) { btn.disabled = false; btn.innerHTML = `${icon("check", "sm")}점검 기록 남기기`; }
  }
}

/* ---------- 이슈·조치 (#/issues) ---------- */
function issueCounts() {
  return {
    all: ISSUES.length,
    open: ISSUES.filter(i => i.status === "open").length,
    doing: ISSUES.filter(i => i.status === "doing").length,
    done: ISSUES.filter(i => i.status === "done").length
  };
}
function issueCardHtml(it) {
  const tone = it.status === "done" ? "ok" : it.status === "doing" ? "warn" : "bad";
  const next = ISSUE_NEXT[it.status] || "doing";
  const nextLabel = ISSUE_NEXT_LABEL[it.status] || "상태 변경";
  const nextIcon = next === "done" ? "check" : next === "doing" ? "arrow-r" : "refresh";
  return `<article class="card iss-card st-${it.status}">
    <div class="ic-head">
      ${badge(it.statusLabel || ISSUE_LABEL[it.status] || it.status, tone)}
      <span class="ic-loc">${icon("pin", "sm")}${esc(it.location || "위치 미지정")}</span>
      <span class="ic-time mono">${esc(it.timeLabel || liveTimeLabel(it.createdAt))}</span>
    </div>
    <h3 class="iss-title">${esc(it.title)}</h3>
    ${it.description ? `<p class="iss-desc">${esc(it.description)}</p>` : ""}
    ${it.photoUrl ? `<a class="iss-photo" href="${it.photoUrl}" target="_blank" rel="noopener"><img src="${it.photoUrl}" alt="${esc(it.title)} 사진" loading="lazy" decoding="async" onerror="this.closest('.iss-photo').classList.add('ph-fail');this.remove()"><span class="ph-fail-t">${icon("camera", "sm")}HEIC 사진 · 이 브라우저에서는 미리보기를 지원하지 않습니다</span></a>` : ""}
    <div class="iss-foot">
      <span class="iss-meta">${esc(it.authorName || "운영")} · ${esc(it.updatedLabel || it.timeLabel || "")}${it.status === "done" && it.resolvedByName ? ` · ${esc(it.resolvedByName)} 조치 완료` : ""}</span>
      <button type="button" class="btn sm ${next === "done" ? "solid" : "ghost"} iss-next" data-act="issueNext" data-id="${it.id}" data-next="${next}">${icon(nextIcon, "sm")}${esc(nextLabel)}</button>
    </div>
  </article>`;
}
function issuesBodyHtml() {
  const c = issueCounts();
  const filtered = ISSUE_FILTER === "all" ? ISSUES : ISSUES.filter(i => i.status === ISSUE_FILTER);
  const filters = [
    { k: "all", l: "전체", n: c.all }, { k: "open", l: "미조치", n: c.open },
    { k: "doing", l: "조치 중", n: c.doing }, { k: "done", l: "조치 완료", n: c.done }
  ];
  return `<div class="iss-filter chips">
      ${filters.map(f => `<button type="button" class="chip ${ISSUE_FILTER === f.k ? "on" : ""}" data-act="issueFilter" data-f="${f.k}">${f.l} <span class="n">${f.n}</span></button>`).join("")}
    </div>
    <div class="iss-list" id="issList">
      ${filtered.length ? filtered.map(issueCardHtml).join("") : `<div class="empty">${icon("checkc")}<b>${ISSUE_FILTER === "all" ? "등록된 이슈가 없습니다" : "이 상태의 이슈가 없습니다"}</b><span>현장에서 발견한 이슈를 위에서 등록해 보세요.</span></div>`}
    </div>`;
}
function paintIssues() {
  const el = $("#issBody"); if (el) el.innerHTML = issuesBodyHtml();
  const csv = $("#issCsvLink"); if (csv) csv.setAttribute("href", issuesCsvUrl());
  renderNav();
}
// 현재 화면의 상태 필터를 그대로 반영한 엑셀(CSV) 주소 — 관리자만 받는다.
function issuesCsvUrl() {
  return ISSUE_FILTER && ISSUE_FILTER !== "all" ? "/api/issues.csv?status=" + encodeURIComponent(ISSUE_FILTER) : "/api/issues.csv";
}
function pageIssues() {
  const zones = patrolZones();
  return `<div class="page">
    <div class="pagehead compact">
      <div class="grow">
        <h2 class="ptitle">이슈·조치</h2>
        <p class="desc">카드 버튼 한 번으로 미조치 → 조치 중 → 조치 완료 상태를 바꿉니다.</p>
      </div>
      ${isAdmin() ? `<div class="tools"><a class="btn ghost sm" id="issCsvLink" href="${esc(issuesCsvUrl())}" download>${icon("download", "sm")}엑셀(CSV) 받기</a></div>` : ""}
    </div>
    <form class="card form-card" id="issueForm" autocomplete="off" novalidate>
      <div class="fc-title">${icon("plus", "sm")}새 이슈 등록</div>
      <div class="fld"><label for="issueTitle">제목</label><input class="input" id="issueTitle" type="text" maxlength="160" placeholder="예: 4구역 순찰 단말기 충전 불량"></div>
      <div class="fld-row">
        <div class="fld"><label for="issueLocation">위치 / 구역</label><select class="select" id="issueLocation">${zones.map(z => `<option value="${esc(z)}">${esc(z)}</option>`).join("")}</select></div>
        <div class="fld fld-photo"><label for="issuePhoto">사진 (선택)</label><input class="ps-file-input" id="issuePhoto" type="file" accept="image/*,.heic,.heif"></div>
      </div>
      <div class="fld"><label for="issueDesc">설명 (선택)</label><textarea class="input" id="issueDesc" rows="2" maxlength="1000" placeholder="상황과 필요한 조치를 적어 주세요"></textarea></div>
      ${mailToggleHtml("issueMail")}
      <div class="form-msg" id="issueMsg"></div>
      <div class="form-actions">
        <span class="f-hint">${badge(myDeviceLabel(), "info", true)} 등록 시 상태는 '미조치'로 시작합니다</span>
        <button class="btn solid" id="issueSubmit" type="submit">${icon("plus", "sm")}이슈 등록</button>
      </div>
    </form>
    <div id="issBody">${issuesBodyHtml()}</div>
  </div>`;
}
async function onIssueSubmit(e) {
  if (e && e.preventDefault) e.preventDefault();
  const titleEl = $("#issueTitle"), locEl = $("#issueLocation"), descEl = $("#issueDesc"), photoEl = $("#issuePhoto"), msg = $("#issueMsg"), btn = $("#issueSubmit");
  const title = ((titleEl && titleEl.value) || "").trim();
  const showErr = m => { if (msg) { msg.textContent = m; msg.classList.add("on"); } toast(m, "alert"); };
  if (msg) msg.classList.remove("on");
  if (!title) return showErr("이슈 제목을 입력해 주세요.");
  const f = (photoEl && photoEl.files || [])[0];
  if (btn) { btn.disabled = true; btn.textContent = "등록 중…"; }
  try {
    const photoAttachmentId = f ? await uploadPhotoFile(f) : null;
    const sendMail = !!($("#issueMail") && $("#issueMail").checked);
    if (btn) btn.textContent = sendMail ? "저장 · 메일 발송 중…" : "등록 중…";
    const res = await api("/api/issues", { method: "POST", body: { title, location: (locEl && locEl.value) || "", description: ((descEl && descEl.value) || "").trim(), photoAttachmentId, sendMail } });
    await refreshBootstrap();
    ISSUE_FILTER = "all";
    mailResultToast(res, "새 이슈를 등록했습니다");
    render();
  } catch (err) {
    showErr(err.message || "이슈를 등록하지 못했습니다.");
  } finally {
    if (btn) { btn.disabled = false; btn.innerHTML = `${icon("plus", "sm")}이슈 등록`; }
  }
}

/* ---------- 구역별 교대 인수인계 (#/handover) ---------- */
function handoverCardHtml(h) {
  const ackLine = h.acked
    ? `<span class="ho-ack">${icon("checkc", "sm")}<b>${esc(h.ackByName || "근무자")}</b> 님이 ${esc(h.ackLabel || "")} 확인</span>`
    : h.canAck
      ? `<button class="btn solid sm ho-ackbtn" type="button" data-act="handoverAck" data-id="${h.id}">${icon("check", "sm")}인계 확인</button><span class="ho-wait">${icon("clock", "sm")}확인 대기</span>`
      : `<span class="ho-wait">${icon("clock", "sm")}다음 조 근무자 확인 대기</span>`;
  return `<article class="card feed-item ho-card${h.acked ? " is-acked" : ""}" data-id="${h.id}">
    <div class="fi-head">
      <span class="fi-zone">${icon("pin", "sm")}${esc(h.zone)}</span>
      <span class="badge info plain">${esc(h.shift)}조</span>
      <span class="fi-time mono">${esc(h.timeLabel || liveTimeLabel(h.createdAt))}</span>
    </div>
    <p class="fi-txt">${esc(h.content)}</p>
    <div class="fi-meta"><span>${esc(h.authorName || "운영")}</span>${h.mine ? badge("내가 작성", "neutral", true) : ""}</div>
    <div class="ho-foot">${ackLine}</div>
  </article>`;
}
function handoverListHtml() {
  const s = HANDOVERS;
  if (s.err) return `<div class="card empty">${icon("alert")}<b>${esc(s.err)}</b><span>잠시 후 다시 시도해 주세요.</span><div style="margin-top:12px"><button type="button" class="btn ghost sm" data-act="hoRetry">${icon("refresh", "sm")}다시 불러오기</button></div></div>`;
  if (!s.loaded) return `<div class="card empty">${icon("clock")}<b>인수인계를 불러오는 중입니다</b><span>잠시만 기다려 주세요.</span></div>`;
  const items = s.zone === "all" ? s.items : s.items.filter(h => h.zone === s.zone);
  if (!items.length) return `<div class="card empty">${icon("swap")}<b>${s.zone === "all" ? "아직 인수인계 기록이 없습니다" : esc(s.zone) + " 구역 인수인계가 없습니다"}</b><span>위에서 구역과 근무조를 고르고 전달사항을 남겨 보세요.</span></div>`;
  return items.map(handoverCardHtml).join("");
}
function handoverChipsHtml() {
  const s = HANDOVERS;
  const counts = {};
  for (const h of s.items) counts[h.zone] = (counts[h.zone] || 0) + 1;
  const chip = (v, label) => `<button type="button" class="chip${s.zone === v ? " on" : ""}" data-act="hoFilter" data-zone="${esc(v)}" aria-pressed="${s.zone === v ? "true" : "false"}">${esc(label)} <span class="n">${v === "all" ? s.items.length : (counts[v] || 0)}</span></button>`;
  return chip("all", "전체") + s.zones.map(z => chip(z, z)).join("");
}
function pageHandover() {
  const s = HANDOVERS;
  return `<div class="page">
    <div class="pagehead compact">
      <div class="grow">
        <h2 class="ptitle">교대 인수인계</h2>
        <p class="desc">구역과 근무조를 고르고 전달사항을 남기면, 다음 조 근무자가 <b>인계 확인</b>으로 확인자와 시각을 기록합니다.</p>
      </div>
    </div>
    ${draftBarHtml("handover")}
    <form class="card form-card" id="handoverForm" autocomplete="off" novalidate>
      <div class="fld-row">
        <div class="fld"><label for="hoZone">구역</label><select class="select" id="hoZone">${s.zones.map(z => `<option value="${esc(z)}">${esc(z)}</option>`).join("")}</select></div>
        <div class="fld"><label for="hoShift">근무조</label><select class="select" id="hoShift">${s.shifts.map(v => `<option value="${esc(v)}">${esc(v)}</option>`).join("")}</select></div>
      </div>
      <div class="fld"><label for="hoContent">전달사항</label>
        <textarea class="input" id="hoContent" rows="3" maxlength="1000" placeholder="예: 정문 방문객 차량 2대 사전 등록됨 · 후문 자동문 센서 점검 필요"></textarea></div>
      <div class="form-msg" id="hoMsg"></div>
      <div class="form-actions">
        <span class="f-hint">${badge(myDeviceLabel(), "info", true)} 다음 조 근무자가 확인하면 기록됩니다</span>
        <button class="btn solid" id="hoSubmit" type="submit">${icon("plus", "sm")}인수인계 남기기</button>
      </div>
    </form>
    <div class="chips ho-chips" id="hoChips" role="group" aria-label="구역 필터">${handoverChipsHtml()}</div>
    <div class="feed" id="handoverList">${handoverListHtml()}</div>
  </div>`;
}
async function loadHandovers(reset) {
  const s = HANDOVERS;
  if (s.loading) return;
  if (reset) { s.loaded = false; s.err = ""; s.items = []; }
  s.loading = true;
  try {
    const res = await api("/api/handovers?limit=100");
    s.items = res.handovers || [];
    if (Array.isArray(res.zones) && res.zones.length) s.zones = res.zones;
    if (Array.isArray(res.shifts) && res.shifts.length) s.shifts = res.shifts;
    s.loaded = true; s.err = "";
  } catch (err) {
    s.err = err.message || "인수인계를 불러오지 못했습니다.";
    s.loaded = true;
  } finally {
    s.loading = false;
    paintHandovers();
  }
}
function paintHandovers() {
  const list = $("#handoverList"), chips = $("#hoChips");
  if (list) list.innerHTML = handoverListHtml();
  if (chips) chips.innerHTML = handoverChipsHtml();
  const bh = $("#boardHo"); if (bh) bh.innerHTML = boardHandoverHtml();
}
function handoverErr(msg) {
  const el = $("#hoMsg"); if (el) { el.textContent = msg; el.classList.add("on"); }
  toast(msg, "alert");
}
async function onHandoverSubmit() {
  const s = HANDOVERS;
  if (s.sending) return;
  const zone = ($("#hoZone") && $("#hoZone").value) || "";
  const shift = ($("#hoShift") && $("#hoShift").value) || "";
  const content = (($("#hoContent") && $("#hoContent").value) || "").trim();
  const msg = $("#hoMsg"); if (msg) msg.classList.remove("on");
  if (!zone) return handoverErr("구역을 선택해 주세요.");
  if (!shift) return handoverErr("근무조를 선택해 주세요.");
  if (!content) return handoverErr("전달사항을 입력해 주세요.");
  const btn = $("#hoSubmit");
  s.sending = true;
  if (btn) { btn.disabled = true; btn.textContent = "남기는 중…"; }
  try {
    const res = await api("/api/handovers", { method: "POST", body: { zone, shift, content } });
    if (res.handover) s.items = [res.handover].concat(s.items.filter(h => h.id !== res.handover.id));
    s.loaded = true; s.err = "";
    const ta = $("#hoContent"); if (ta) ta.value = "";
    draftClear("handover");
    paintHandovers();
    toast("인수인계를 남겼습니다. 다음 조 근무자가 확인합니다", "check");
  } catch (err) {
    handoverErr(err.message || "인수인계를 남기지 못했습니다.");
  } finally {
    s.sending = false;
    if (btn) { btn.disabled = false; btn.innerHTML = `${icon("plus", "sm")}인수인계 남기기`; }
  }
}

/* ---------- 포털 오류·건의 보내기 (#/me · #/menu) ---------- */
function feedbackCardHtml() {
  return `<details class="fold is-card fb-card" id="feedbackCard">
    <summary><span class="mrep-t"><b>포털 오류·건의 보내기</b><span>관리자에게 전달되고, 처리되면 알림이 옵니다</span></span>${icon("chev", "sm")}</summary>
    <div class="fold-b">
      <form id="feedbackForm" class="fb-form" autocomplete="off" novalidate>
        <div class="fld"><label for="fbCategory">분류</label>
          <select class="select" id="fbCategory">
            <option value="오류">오류: 화면이 안 되거나 잘못 보입니다</option>
            <option value="건의">건의: 이런 기능이 있으면 좋겠습니다</option>
          </select></div>
        <div class="fld"><label for="fbContent">내용</label>
          <textarea class="input" id="fbContent" rows="3" maxlength="1000" placeholder="예: 순회점검 사진이 가끔 두 번 올라가요 · 근무표에 이번 주 표시가 있으면 좋겠어요"></textarea></div>
        <div class="form-msg" id="fbMsg"></div>
        <p class="fb-done" id="fbDone" hidden></p>
        <div class="form-actions">
          <span class="f-hint">보낸 이름과 내용이 관리자에게만 보입니다</span>
          <button class="btn solid" id="fbSubmit" type="submit">${icon("arrow-r", "sm")}보내기</button>
        </div>
      </form>
    </div>
  </details>`;
}
async function onFeedbackSubmit() {
  const msg = $("#fbMsg"), done = $("#fbDone"), btn = $("#fbSubmit"), ta = $("#fbContent"), sel = $("#fbCategory");
  const showErr = m => { if (msg) { msg.textContent = m; msg.classList.add("on"); } toast(m, "alert"); };
  if (msg) msg.classList.remove("on");
  const category = (sel && sel.value) || "오류";
  const content = ((ta && ta.value) || "").trim();
  if (!content) return showErr("내용을 입력해 주세요.");
  if (btn && btn.disabled) return;
  if (btn) { btn.disabled = true; btn.textContent = "보내는 중…"; }
  try {
    await api("/api/feedback", { method: "POST", body: { category, content } });
    if (ta) ta.value = "";
    if (done) { done.hidden = false; done.textContent = `${category}를 접수했습니다. 처리되면 알림으로 알려 드립니다.`; }
    toast("오류·건의를 보냈습니다. 관리자가 확인합니다", "check");
  } catch (err) {
    showErr(err.message || "보내지 못했습니다. 다시 시도해 주세요.");
  } finally {
    if (btn) { btn.disabled = false; btn.innerHTML = `${icon("arrow-r", "sm")}보내기`; }
  }
}

/* ---------- 관리자: 공지 읽음 현황 패널 ---------- */
function noticeReadsBodyHtml(d) {
  const readers = d.readers || [], unread = d.unread || [];
  const pct = d.total ? Math.round(readers.length / d.total * 100) : 0;
  const who = u => {
    const meta = [u.team, u.shift || u.part].filter(Boolean).join(" · ");
    return `<div class="nr-person">
      <span class="nr-av" aria-hidden="true">${esc((u.name || "?").slice(0, 1))}</span>
      <span class="nr-who"><b>${esc(u.name)}</b><span>${esc([u.sabun, meta].filter(Boolean).join(" · "))}</span></span>
      ${u.readLabel ? `<span class="nr-time mono">${esc(u.readLabel)}</span>` : `<span class="badge warn plain">미열람</span>`}
    </div>`;
  };
  return `<div class="nr-summary">
      <div class="nr-nums"><b>읽음 ${readers.length}</b> / 전체 ${d.total}명 <span class="nr-unread">${unread.length ? `미열람 ${unread.length}명` : "모두 읽음"}</span></div>
      <div class="bar ok" role="progressbar" aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100"><i style="width:${pct}%"></i></div>
    </div>
    <div class="nr-csv"><a class="btn ghost sm" href="/api/notices/${encodeURIComponent(d.notice.id)}/reads.csv" download>${icon("download", "sm")}엑셀(CSV) 다운로드</a><span class="nr-csv-h">미열람자 명단 포함</span></div>
    ${unread.length ? `<h4 class="nr-h">${icon("alert", "sm")}미열람자 ${unread.length}명</h4><div class="nr-list">${unread.map(who).join("")}</div>` : ""}
    <h4 class="nr-h">${icon("checkc", "sm")}읽은 인원 ${readers.length}명</h4>
    <div class="nr-list">${readers.length ? readers.map(who).join("") : `<div class="nr-none">아직 읽은 사람이 없습니다.</div>`}</div>`;
}
async function openNoticeReads(id) {
  const sheet = $("#noticeReadsSheet"), body = $("#noticeReadsBody"), title = $("#noticeReadsTitle");
  if (!sheet || !body) return;
  const p = byId(id);
  if (title) title.textContent = p ? `읽음 현황 · ${p.title}` : "공지 읽음 현황";
  body.innerHTML = `<div class="empty" style="padding:24px">${icon("clock")}<b>읽음 현황을 불러오는 중입니다</b></div>`;
  sheet.hidden = false;
  try {
    const res = await api(`/api/notices/${encodeURIComponent(id)}/reads`);
    body.innerHTML = noticeReadsBodyHtml(res);
  } catch (err) {
    body.innerHTML = `<div class="empty" style="padding:24px">${icon("alert")}<b>${esc(err.message || "읽음 현황을 불러오지 못했습니다.")}</b></div>`;
  }
}
function closeNoticeReads() { const s = $("#noticeReadsSheet"); if (s) s.hidden = true; }
function markNoticeRead(id) {
  const p = byId(id);
  if (!p || p.kind !== "notice") return;
  api(`/api/notices/${encodeURIComponent(id)}/read`, { method: "POST", body: {} })
    .then(res => {
      if (!res || !res.ok) return;
      NOTICE_STATS[id] = { read: Number(res.readCount) || 0, total: Number(res.total) || 0 };
      const stEl = $("#noticeReadStat"); if (stEl) stEl.innerHTML = `${icon("checkc", "sm")}${noticeReadText(id)}`;
    })
    .catch(() => {});
}

/* ---------- 전체메뉴 · 게이트 · TBM · 내 계정 ---------- */
function pageMenu() {
  return `<div class="page">
    <div class="pagehead compact">
      <div class="grow">
        <h2 class="ptitle">전체메뉴</h2>
      </div>
    </div>
    <form class="menu-search" id="menuSearchForm" role="search" autocomplete="off">
      <span class="menu-search-ic" aria-hidden="true">${icon("search", "sm")}</span>
      <input class="input" id="menuSearchInput" type="search" name="q" placeholder="메뉴·문서 검색" aria-label="메뉴·문서 검색" enterkeyhint="search">
      <button class="btn ghost sm" type="submit">문서 찾기</button>
    </form>
    <div id="menuHits" aria-live="polite" hidden></div>
    ${recentMenuHtml()}
    <div class="home-menu" id="menuAcc" aria-label="전체메뉴 목록">
      ${menuAccordionHtml()}
    </div>
    <div class="menu-extra" aria-label="앱 설치와 오류·건의">
      ${installGuideCardHtml()}
      ${feedbackCardHtml()}
    </div>
    ${verFootHtml()}
  </div>`;
}
/* 최근 본 화면 — 자주 쓰는 메뉴를 한 번에 연다(이 기기에만 저장). */
function recentMenuHtml() {
  const list = recentList().filter(x => x.to !== "#/menu");
  return list.length ? `<section class="recent" id="menuRecent" aria-labelledby="recentT"><h3 class="sec-t" id="recentT">최근 본 화면</h3><div class="recent-l">${list.map(x => `<a class="recent-i" href="${x.to}">${icon(x.ic || "list", "sm")}<span>${esc(x.t)}</span></a>`).join("")}</div></section>` : "";
}
/* 전체메뉴 검색칸: 글자를 넣는 동안 메뉴를 바로 걸러 보여 준다. */
function filterMenu(v) {
  const term = String(v || "").trim(), hits = $("#menuHits"), acc = $("#menuAcc"), rec = $("#menuRecent");
  if (!hits || !acc) return;
  hits.hidden = !term; acc.hidden = !!term; if (rec) rec.hidden = !!term;
  if (!term) { hits.innerHTML = ""; return; }
  const list = menuEntries().filter(x => textMatch(x.t + " " + (x.kw || ""), term));
  hits.innerHTML = list.length
    ? `<div class="card ib-list">${list.map(x => `<a class="ib-row" href="${x.to}"><span class="ib-ic" aria-hidden="true">${icon(x.ic || "list")}</span><span class="ib-b"><b>${hl(x.t, term)}</b><span>${esc(x.g)}</span></span>${x.badge ? `<span class="acc-badge">${esc(x.badge)}</span>` : ""}${icon("chev", "sm")}</a>`).join("")}</div>`
    : `<div class="card empty is-s"><b>‘${esc(term)}’에 맞는 메뉴가 없습니다</b><span>‘문서 찾기’를 누르면 공지와 자료에서 찾습니다.</span></div>`;
}
function pageBoard() {
  const notices = POSTS.filter(p => p.kind === "notice").slice(0, 4);
  return `<div class="page">
    <div class="pagehead compact">
      <div class="grow"><h2 class="ptitle">공지·인수인계</h2><p class="desc">최근 공지와 교대 인수인계를 한곳에서 확인합니다.</p></div>
      <div class="tools"><a class="btn ${isAdmin() ? "ghost" : "solid"} sm" href="#/handover">${icon("swap", "sm")}인수인계 남기기</a>${isAdmin() ? `<a class="btn solid sm" href="#/write?kind=notice">${icon("plus", "sm")}공지 쓰기</a>` : ""}</div>
    </div>
    <div class="board-2">
      <section>
        <div class="home-sec"><h3>최근 공지</h3><a class="sec-link" href="#/notice">전체 ${counts("notice")}건 ${icon("chev", "sm")}</a></div>
        <div class="card"><div class="list">
          ${notices.map(p => `<a class="li" href="#/notice/p/${p.id}"><span class="body"><span class="ttl">${p.pinned ? badge("중요", "pin") : ""}${draftTag(p)}${esc(p.title)}</span><span class="meta"><span>${esc(mem(p.author) ? mem(p.author).name : "운영")}</span><span>${dateShort(p.date)}</span><span class="nr-stat">${icon("checkc", "sm")}${noticeReadText(p.id)}</span></span></span>${icon("chev", "sm")}</a>`).join("") || `<div class="empty"><b>등록된 공지가 없습니다</b></div>`}
        </div></div>
      </section>
      <section>
        <div class="home-sec"><h3>최근 인수인계</h3><a class="sec-link" href="#/handover">전체 보기 ${icon("chev", "sm")}</a></div>
        <div class="card" id="boardHo">${boardHandoverHtml()}</div>
      </section>
    </div>
  </div>`;
}
function boardHandoverHtml() {
  const s = HANDOVERS, empty = (t, d) => `<div class="empty"><b>${esc(t)}</b><span>${esc(d)}</span></div>`;
  if (!s.loaded) return empty("인수인계를 불러오는 중입니다", "잠시만 기다려 주세요.");
  if (s.err) return empty(s.err, "잠시 후 다시 열어 주세요.");
  if (!s.items.length) return empty("아직 인수인계 기록이 없습니다", "교대할 때 전달사항을 남겨 보세요.");
  return `<div class="list">${s.items.slice(0, 4).map(h => `<a class="li" href="#/handover"><span class="body"><span class="ttl">${h.acked ? "" : badge("확인 대기", "warn", true)}${esc(h.content)}</span><span class="meta"><span>${esc(h.zone)}</span><span>${esc(h.shift)}조</span><span>${esc(h.authorName || "운영")}</span><span>${esc(h.timeLabel || liveTimeLabel(h.createdAt))}</span></span></span>${icon("chev", "sm")}</a>`).join("")}</div>`;
}
function pageGates() {
  const stateLabel = s => s === "ok" ? "정상" : s === "warn" ? "주의" : "점검";
  return `<div class="page">
    <div class="pagehead compact"><div class="grow">      <h2 class="ptitle">게이트 현황</h2><p class="desc">${esc(CFG.site)} 운영 게이트 ${GATES.length}곳의 상태와 출입 현황입니다.</p></div></div>
    <div class="gate-list">
      ${GATES.map(g => `<div class="card gate-row">
        <span class="gate-strip" style="background:${g.state === "ok" ? "var(--ok)" : g.state === "warn" ? "var(--warn)" : "var(--bad)"};"></span>
        <div class="gate-main">
          <div class="gate-top"><b>${esc(g.name)}</b><small class="mono">${esc(g.id)}</small>${badge(stateLabel(g.state), g.state)}</div>
          <div class="gate-sub">${esc(g.sub || "")}${g.sub ? " · " : ""}담당 ${esc(g.crew || "-")}</div>
          ${g.note ? `<div class="gate-note">${esc(g.note)}</div>` : ""}
        </div>
        <div class="gate-pass"><b class="mono">${g.pass ? Number(g.pass).toLocaleString() : "-"}</b><span>${g.pass ? "명" : ""}</span></div>
      </div>`).join("")}
    </div>
  </div>`;
}
/* ---------- 시안·데모 메뉴 → 준비 중 화면 ---------- */
// 운영 기능이 아닌 시안/데모 성격 라우트(근무표·게이트·출입)는
// 가짜 샘플 데이터 대신 깔끔한 '🚧 준비 중입니다' 안내 화면을 보여 준다.
// 안전자료실(#/safety)·회사 소개(#/about)·조직도(#/about/org)·보고서·통계(#/reports)는 정식 오픈한 실제 동작 화면이다.
const SOON_ROUTES = ["shift", "gates", "access", "about"];
function soonInfo(segs) {
  const first = (segs && segs[0]) || "";
  const second = (segs && segs[1]) || "";
  if (!SOON_ROUTES.includes(first)) return null;
  if (first === "shift") {
    if (second === "table") return { key: "shift-table", label: "주간 근무표", group: "근무 · 출입 관리" };
    if (second === "list" || second === "p") return { key: "shift", label: "근무 · 교대", group: "근무 · 출입 관리" };
    return { key: "shift", label: "근무 현황", group: "근무 · 출입 관리" };
  }
  if (first === "gates") return { key: "gates", label: "게이트 상태", group: "근무 · 출입 관리" };
  if (first === "access") return { key: "access", label: "출입 · 보안", group: "근무 · 출입 관리" };
  if (first === "about") {
    if (second === "org") return null;       // 조직도는 실제 동작 화면(준비 중 아님)
    if (!second) return null;                 // 회사 소개(#/about) 정식 오픈
    if (second === "member") return { key: "about-member", label: "HS2사업팀 소개", group: "사업팀·계정 관리" };
    return { key: "about", label: "HS2사업팀 소개", group: "사업팀·계정 관리" };
  }
  return null;
}
function pageSoon(segs) {
  const info = soonInfo(segs) || { label: "준비 중", group: "메뉴" };
  return `<div class="page soon-page">
    <div class="card soon-card" id="soonCard">
      <div class="soon-ico" aria-hidden="true">${icon("cog", "lg")}</div>
      <div class="eyebrow soon-eyebrow">${icon("clock", "sm")}${esc(info.group)}</div>
      <h2 class="ptitle">준비 중입니다</h2>
      <p class="soon-desc"><b>${esc(info.label)}</b> 메뉴는 지금 준비하고 있습니다. 실제 운영 기능이 준비되면 이곳에서 바로 사용할 수 있습니다.</p>
      <div class="soon-actions">
        <a class="btn solid" href="#/" data-act="go" data-to="#/">${icon("home", "sm")}홈으로</a>
        <a class="btn ghost" href="#/menu" data-act="go" data-to="#/menu">${icon("list", "sm")}전체메뉴</a>
      </div>
    </div>
  </div>`;
}

/* ---------- 회사 소개 (#/about) — 휴먼TSS 공식 홈페이지(humantss.com) 내용 기준 ----------
   수치는 공식 홈페이지에 게시된 사실만 사용하고, 추측·과장 없이 짧게 정리한다. */
const ABOUT_KPIS = [
  { ic: "shieldc", v: "50", u: "년+", l: "보안 노하우", s: "한국안전시스템 · 에스원을 거쳐" },
  { ic: "users", v: "2,500", u: "명", l: "임직원", s: "공정한 평가와 인사관리 체계" },
  { ic: "building", v: "27", u: "개", l: "사업장", s: "수도권 · 충남 · 해외(베트남)" },
  { ic: "chart", v: "1,800", u: "억+", l: "매출액", s: "지속적으로 성장" }
];
const ABOUT_BIZ = [
  { ic: "scan", t: "출입인원 검색", d: "출입하는 모든 인원을 통제·검색해 물적·지적 자원의 외부 유출을 사전에 차단합니다.", tags: ["인원게이트", "금속 · X-ray", "안면인식", "스마트검색", "V2"] },
  { ic: "shieldc", t: "고객자산 및 보안물품 검색", d: "반출·반입되는 모든 물품을 검수해 비인가 물품의 유입과 유출을 통제합니다.", tags: ["전산 반/출입", "VPS", "DPT"] },
  { ic: "truck", t: "차량 및 적재물품 검색", d: "출입문을 통과하는 모든 차량과 적재물을 검색해 자산을 보호합니다.", tags: ["아마노 시스템", "볼라드", "반/출입 단말기"] },
  { ic: "door", t: "방문객 출입서비스", d: "출입 1선에서 출입증 발급부터 위치 안내까지 방문객의 방문을 돕습니다.", tags: ["출입증 발급", "물품 봉인·보관", "위치안내"] },
  { ic: "eye", t: "관제센터 운영 및 비상상황 대응", d: "CCTV와 감지시스템을 24시간 실시간으로 확인해 사업장을 관리합니다.", tags: ["24시간 CCTV", "적외선 · 광케이블 감지기"] },
  { ic: "walk", t: "사내·외 구역 보안 입회", d: "출입관리 외에도 사업장 내·외부의 보안관리를 위한 입회를 지원합니다.", tags: ["사업장 내·외부", "보안 입회지원"] },
  { ic: "sliders", t: "보안 컨설팅", d: "사업장 보안 현황을 분석하고 가이드라인과 적합한 보안 솔루션을 제시합니다.", tags: ["보안 현황 분석", "가이드라인", "보안 솔루션"] }
];
const ABOUT_EDU = [
  { ic: "users", t: "신입 · 기존 사원 교육", d: "가치교육과 직무교육으로 현장 맞춤형 교육을 실시합니다." },
  { ic: "scan", t: "보안장비 운용 · 판독", d: "M/D · S/G · X-Ray 운용과 판독, 감응기·감지기 실무" },
  { ic: "chat", t: "인원검색 · 고객응대(CS)", d: "검색 방법과 응대 프로세스, 인사 · 용모복장 · 대화법" },
  { ic: "hardhat", t: "산업안전 · 위험성평가", d: "산업안전보건법, 위험성평가, 안전지킴이 교육" },
  { ic: "star", t: "온라인 수강 · 자격증 상점제", d: "온라인 수강 지원 및 업무 관련 자격증 취득 상점 제도" }
];
/* ---------- ver.1 공식 버전 표기 · 업데이트 이력 (#/changelog) ---------- */
const APP_PUBLIC_VERSION = "ver.1";
function verFootHtml() {
  return `<div class="ver-foot"><span class="ver-foot-t">업데이트 이력</span><a class="ver-badge" href="#/changelog" data-act="go" data-to="#/changelog" aria-label="업데이트 이력 ${APP_PUBLIC_VERSION}">${APP_PUBLIC_VERSION}</a></div>`;
}
function pageChangelog() {
  const now = [
    { ic: "bell", t: "할 일과 알림", d: "서명, 확인, 심사처럼 내가 처리할 일을 홈과 상단 종 버튼에서 바로 보여 줍니다. 올린 제안과 의견이 처리되면 알림이 옵니다." },
    { ic: "clip", t: "내 기록", d: "내가 올린 제안과 의견, 활동보고서가 지금 어느 단계인지 한곳에서 봅니다." },
    { ic: "cal", t: "안전보건 일정", d: "법에서 정한 점검과 교육의 예정일을 미리 알려 주고, 한 일을 사진과 함께 기록합니다. 관리자가 쓰는 화면입니다." },
    { ic: "checkc", t: "상시평가 현황", d: "월 1회 평가, 주간 회의, 매일 TBM 가운데 기록이 비어 있는 날을 달력으로 보여 줍니다." },
    { ic: "file", t: "안전보건 월간 보고서", d: "한 달 기록을 결론부터 정리한 워드 보고서로 받습니다. 결론 문장은 받기 전에 고칠 수 있습니다." },
    { ic: "chart", t: "위험성 지도와 심사 등급 통계", d: "개선 전과 개선 후의 위험성을 나란히 놓아 얼마나 낮아졌는지 보여 주고, 개선제안이 가, 나, 다, 라 가운데 어느 등급을 받았는지 건수로 셉니다." },
    { ic: "refresh", t: "쓰던 내용 임시저장", d: "쓰다가 다른 화면으로 가거나 연결이 끊겨도 내용이 이 기기에 남아 이어서 쓸 수 있습니다." },
    { ic: "search", t: "빠른 검색", d: "상단 돋보기에서 메뉴와 공지, 내 기록을 바로 찾습니다. ‘ㅇㅎㅅ’처럼 자음만 넣어도 찾습니다." },
    { ic: "eye", t: "글씨 크기 고르기", d: "내 계정에서 보통, 크게, 더 크게 가운데 고르면 모든 화면에 바로 적용됩니다." },
    { ic: "list", t: "쓰기와 기록을 나눈 4대 실무 화면", d: "쓰는 칸과 지난 기록을 탭으로 나누어 긴 화면을 끝까지 내리지 않아도 됩니다. 작업 환경 안내와 위험요인 의견을 TBM에 바로 넣을 수도 있습니다." },
    { ic: "file", t: "글쓰기 단추와 미리보기", d: "공지와 자료를 쓸 때 소제목, 목록, 강조 상자, 굵게를 단추로 넣고, 올리기 전에 모양을 확인합니다. 관리자가 쓰는 화면입니다." },
    { ic: "megaphone", t: "공지와 인수인계를 한 화면에서", d: "최근 공지와 최근 인수인계를 나란히 보여 줍니다. 목록과 상세 화면에서 되풀이되던 정보를 줄이고, 눌러도 열리지 않던 링크를 없앴습니다." },
    { ic: "home", t: "홈과 로그인 화면 정돈", d: "사진을 가리던 음영을 없애고, 인사말과 할 일을 사진 아래 띠 하나에 모았습니다." },
    { ic: "grid", t: "칸과 단추 크기 통일", d: "입력칸과 단추의 크기, 목록 위 찾기 칸의 자리를 모든 화면에서 똑같이 맞췄습니다. 아이폰에서 찾기 칸이나 날짜 칸을 누를 때 화면이 커지던 것도 없앴습니다." },
    { ic: "download", t: "문서 모양 정돈", d: "워드와 엑셀, 인쇄 문서의 날짜를 연도까지 적고, 서명과 표 칸을 가지런히 맞췄습니다." }
  ];
  const rel = [
    { ic: "camera", t: "사진·파일 첨부, 한글 버튼으로", d: "사진 선택·교체·삭제를 한글 버튼 하나로 끝내고, 고른 사진은 그 자리에서 미리보기로 바로 확인합니다." },
    { ic: "star", t: "화면 전체를 한 단계 더 정돈", d: "카드 테두리와 그림자, 제목과 설명의 글자 크기·굵기, 여백과 버튼 반응을 다듬어 라이트·다크 모두에서 더 또렷하고 차분하게 보입니다." },
    { ic: "list", t: "하단 메뉴 표시선과 정렬 개선", d: "홈·실시간톡·전체메뉴 세 버튼의 표시선과 정렬을 바로잡아, 작은 화면에서도 카드와 하단 메뉴가 겹치지 않게 정리했습니다." },
    { ic: "clip", t: "위험요인 조사 21문항", d: "4개 분류 21문항을 양호·불량으로 원탭 기록하고, 불량 항목은 문제점·개선방향과 유해·위험 정도를 함께 남깁니다." },
    { ic: "checkc", t: "산안위 등급 심사표 120점", d: "위원회 심사 6개 항목 120점 채점과 최고·최저점을 제외한 절사평균으로 가·나·다·라 등급을 산출합니다." },
    { ic: "hardhat", t: "모바일 TBM 회의록 · QR 서명", d: "회의록·활동현황 양식을 모바일에서 작성하고, 현장 QR 링크로 비로그인 자필 서명까지 한곳에 모읍니다." },
    { ic: "shieldc", t: "안전지킴이 통합양식 Ⅰ~Ⅴ", d: "가능성×중대성 곱셈법으로 위험성 크기를 자동 계산하고 개선 전후 비교·개선제안 연계까지 한 화면에 담았습니다." },
    { ic: "download", t: "원클릭 엑셀 · 워드 · PDF 일괄 출력", d: "네 가지 현장 양식을 기간·구역별로 골라 공식 서식 그대로 내려받고 인쇄합니다." },
    { ic: "refresh", t: "번쩍임 · 이질감 제거 최적화", d: "버튼 한 번에 화면이 다시 그려지며 생기던 깜빡임, 스크롤 튐, 입력 중 글자 손실을 없앴습니다." },
    { ic: "star", t: "HS2사업팀 브랜드 아이콘 · 스플래시", d: "홈 화면 아이콘과 시작 화면에 공식 마크와 'HS2사업팀' 이름을 새겼습니다." }
  ];
  const prev = [
    { t: "현장 페이퍼리스 기반", d: "개선제안 · 위험성평가 의견청취 · 안전지킴이 활동보고서를 온라인으로 옮기고 자필 서명·사진 첨부·관리자 검토 흐름을 갖췄습니다." },
    { t: "공식 서식 반영", d: "위원회 심사표·최종 심사표, 위험요인 조사표, TBM 회의록 등 현장에서 쓰던 공식 양식을 화면에 맞게 정리했습니다." },
    { t: "모바일 포털 정리", d: "홈 · 실시간 톡 · 순회점검 · 이슈 조치 · 공지 · 교대 인수인계 · 안전자료실 · 보고서 · 조직도를 모바일 화면 하나로 묶었습니다." },
    { t: "운영 · 보안 강화", d: "계정과 운영 현황 관리, 개인정보 수집 동의, 화면 최적화로 대규모 현장에서 안정적으로 쓸 수 있게 다듬었습니다." }
  ];
  return `<div class="page cl-page">
    <div class="pagehead compact">
      <div class="grow">
        <h2 class="ptitle">업데이트 이력</h2>
        <p class="desc">이번에 바뀐 점과 그동안의 개선 내용을 정리했습니다.</p>
      </div>
    </div>
    <section class="cl-hero" aria-labelledby="clHeroTitle">
      <div class="cl-hero-top"><span class="cl-ver">${APP_PUBLIC_VERSION}</span><span class="cl-date">2026.12.29 업데이트</span></div>
      <h2 id="clHeroTitle">오늘 할 일부터 보이는 포털</h2>
      <p>처리할 일과 다가오는 일정을 먼저 알려 주고, 한 일은 보고서로 이어지게 했습니다.</p>
    </section>
    <div class="cl-timeline">
      ${now.map(it => `<article class="cl-item is-now">
        <div class="cl-item-top"><span class="cl-item-ic" aria-hidden="true">${icon(it.ic, "sm")}</span><b class="cl-item-t">${esc(it.t)}</b></div>
        <p class="cl-item-d">${esc(it.d)}</p>
      </article>`).join("")}
    </div>
    <div class="cl-sec-h">${APP_PUBLIC_VERSION} 공식 출시<span>2026.12.22</span></div>
    <div class="cl-timeline">
      ${rel.map(it => `<article class="cl-item">
        <div class="cl-item-top"><span class="cl-item-ic" aria-hidden="true">${icon(it.ic, "sm")}</span><b class="cl-item-t">${esc(it.t)}</b></div>
        <p class="cl-item-d">${esc(it.d)}</p>
      </article>`).join("")}
    </div>
    <div class="cl-sec-h">그 전까지의 준비<span>개발 과정 요약</span></div>
    <div class="cl-old">
      ${prev.map((it, i) => `<div class="cl-old-item"><span class="cl-old-n" aria-hidden="true">${String(i + 1).padStart(2, "0")}</span><div class="cl-old-b"><b>${esc(it.t)}</b><span>${esc(it.d)}</span></div></div>`).join("")}
    </div>
    ${verFootHtml()}
  </div>`;
}
function pageCompanyAbout() {
  const kpiHtml = ABOUT_KPIS.map(k => `<div class="abt-kpi">
      <span class="abt-kpi-ic" aria-hidden="true">${icon(k.ic, "sm")}</span>
      <b class="abt-kpi-v">${esc(k.v)}<em>${esc(k.u)}</em></b>
      <span class="abt-kpi-l">${esc(k.l)}</span>
      <span class="abt-kpi-s">${esc(k.s)}</span>
    </div>`).join("");
  const bizHtml = ABOUT_BIZ.map((b, i) => `<article class="card abt-biz${i === ABOUT_BIZ.length - 1 ? " wide" : ""}">
      <div class="abt-biz-top">
        <span class="abt-biz-ic" aria-hidden="true">${icon(b.ic, "sm")}</span>
      </div>
      <h4 class="abt-biz-t">${esc(b.t)}</h4>
      <p class="abt-biz-d">${esc(b.d)}</p>
      <div class="abt-tags">${b.tags.map(t => `<span class="abt-tag">${esc(t)}</span>`).join("")}</div>
    </article>`).join("");
  const eduHtml = ABOUT_EDU.map((e, i) => `<div class="abt-edu-row${i === ABOUT_EDU.length - 1 ? " wide" : ""}">
      <span class="abt-edu-ic" aria-hidden="true">${icon(e.ic, "sm")}</span>
      <div class="abt-edu-b"><b>${esc(e.t)}</b><span>${esc(e.d)}</span></div>
    </div>`).join("");
  return `<div class="page abt-page">
    <section class="abt-hero" aria-labelledby="abtHeroTitle">
      <h2 class="abt-hero-title" id="abtHeroTitle">휴먼TSS</h2>
      <p class="abt-hero-lead">1970년대 한국안전시스템과 에스원을 거쳐 50년 이상 축적한 노하우를 보유한 보안 서비스 전문 기업</p>
      <p class="abt-hero-sub">삼성그룹 인원뿐 아니라 관계사·협력사 관련 업무 종사자 모두가 고객이라는 자부심으로 보안서비스를 제공합니다.</p>
      <div class="abt-hero-actions">
        <a class="abt-btn abt-btn-solid" href="https://humantss.com/" target="_blank" rel="noopener noreferrer">${icon("up-r", "sm")}공식 홈페이지</a>
        <a class="abt-btn abt-btn-line" href="tel:031-299-0299">${icon("phone", "sm")}본사 031-299-0299</a>
      </div>
    </section>

    <section class="abt-kpis" aria-label="휴먼TSS 핵심 지표">${kpiHtml}</section>

    <section class="abt-sec" aria-labelledby="abtBizTitle">
      <div class="abt-sec-head">
        <div class="grow">
          <h3 class="abt-sec-title" id="abtBizTitle">7대 핵심 사업분야</h3>
        </div>
        <span class="abt-sec-note">휴먼TSS 공식 홈페이지 기준</span>
      </div>
      <div class="abt-biz-grid">${bizHtml}</div>
    </section>

    <section class="card abt-edu" aria-labelledby="abtEduTitle">
      <div class="abt-edu-head">
        <h3 class="abt-sec-title" id="abtEduTitle">교육·인재 육성 체계</h3>
        <p class="abt-edu-quote">인재를 육성하고 사람이 성장하는 것이 곧 휴먼TSS가 성장하는 것입니다.</p>
      </div>
      <div class="abt-edu-grid">${eduHtml}</div>
    </section>

    <section class="card abt-contact" aria-labelledby="abtLocTitle">
      <div class="abt-contact-b">
        <div class="abt-contact-info">
          <h3 class="abt-sec-title" id="abtLocTitle">휴먼TSS 본사</h3>
          <p class="abt-addr"><b>(우 16571)</b>경기도 수원시 권선구 권광로 141, 8층<span>서울보증보험 빌딩</span></p>
          <p class="abt-transit">${icon("walk", "sm")}분당선 수원시청역 3번 출구 도보 3분</p>
        </div>
        <div class="abt-contact-acts">
          <a class="abt-crow" href="tel:031-299-0299">
            <span class="abt-crow-ic" aria-hidden="true">${icon("phone", "sm")}</span>
            <span class="abt-crow-b"><small>대표전화</small><b>031-299-0299</b></span>
            ${icon("chev", "sm")}
          </a>
          <div class="abt-crow">
            <span class="abt-crow-ic" aria-hidden="true">${icon("print", "sm")}</span>
            <span class="abt-crow-b"><small>팩스</small><b>031-299-0290</b></span>
          </div>
          <a class="btn solid abt-site-btn" href="https://humantss.com/" target="_blank" rel="noopener noreferrer">${icon("up-r", "sm")}공식 홈페이지 바로가기</a>
        </div>
      </div>
      <div class="abt-foot-note">${icon("info", "sm")}본 내용은 휴먼TSS 공식 홈페이지(humantss.com)의 회사 소개를 기준으로 정리했습니다.</div>
    </section>
    ${verFootHtml()}
  </div>`;
}

/* ---------- 조직도 (#/about/org) — 부서 트리 · 이름 목록 · 검색 ---------- */
function orgIsSearch() { return String(ORG.q || "").trim().length > 0; }
function orgSelfHit(node, q) { return `${node.name || ""} ${node.path || ""}`.toLowerCase().includes(q); }
function orgMemberHit(u, q) {
  return [u.name, u.sabun, u.position, u.team, u.part].filter(Boolean).join(" ").toLowerCase().includes(q);
}
function orgNodeSubtreeHit(node, q) {
  if (orgSelfHit(node, q)) return true;
  if ((node.members || []).some(u => orgMemberHit(u, q))) return true;
  return (node.children || []).some(c => orgNodeSubtreeHit(c, q));
}
function orgCollectMembers(node, out) {
  for (const u of node.members || []) out.push(Object.assign({ deptPath: node.path }, u));
  for (const c of node.children || []) orgCollectMembers(c, out);
  return out;
}
function orgAllMembers() {
  const out = [];
  ((ORG.data && ORG.data.tree) || []).forEach(n => orgCollectMembers(n, out));
  return out;
}
function orgDefaultCollapsed(tree) {
  const open = { "HS2사업팀": true };
  (function walk(nodes) {
    for (const n of nodes) {
      if (Number(n.count) > 0) open[n.path] = true;
      walk(n.children || []);
    }
  })(tree || []);
  const col = {};
  (function mark(nodes) {
    for (const n of nodes) {
      if (!open[n.path]) col[n.path] = true;
      mark(n.children || []);
    }
  })(tree || []);
  return col;
}
function orgCollapseStateAll(tree) {
  const col = {};
  (function mark(nodes) { for (const n of nodes) { col[n.path] = true; mark(n.children || []); } })(tree || []);
  return col;
}
function orgMemberRowHtml(u, depth) {
  const pos = u.position || "";
  return `<div class="org-row org-member${u.isSelf ? " is-self" : ""}" style="--d:${depth}" data-org-uid="${Number(u.id) || ""}">
    <span class="org-member-ic" aria-hidden="true">${icon("user", "sm")}</span>
    <span class="org-member-name">${esc(u.name || "-")}</span>
    ${pos ? `<span class="org-member-pos">${esc(pos)}</span>` : ""}
    ${u.empStatus ? `<span class="org-status">[${esc(u.empStatus)}]</span>` : ""}
  </div>`;
}
function orgDeptNodeHtml(node, depth, q, forceAll) {
  const active = !!q;
  const selfHit = active && orgSelfHit(node, q);
  const force = forceAll || selfHit;
  const membersHit = active && !force && (node.members || []).some(u => orgMemberHit(u, q));
  const kidsHit = active && !force && (node.children || []).some(c => orgNodeSubtreeHit(c, q));
  if (active && !force && !membersHit && !kidsHit) return "";
  let members = node.members || [];
  let children = node.children || [];
  if (active && !force) {
    members = membersHit ? members.filter(u => orgMemberHit(u, q)) : [];
    children = kidsHit ? children.filter(c => orgNodeSubtreeHit(c, q)) : [];
  }
  const expanded = active ? true : !ORG.collapsed[node.path];
  const hasKids = members.length + children.length > 0;
  const kidsHtml = expanded && hasKids
    ? `<div class="org-kids" role="group">${members.map(u => orgMemberRowHtml(u, depth + 1)).join("")}${children.map(c => orgDeptNodeHtml(c, depth + 1, q, force)).join("")}</div>`
    : "";
  return `<div class="org-node" role="treeitem" aria-expanded="${expanded ? "true" : "false"}">
    <div class="org-row org-dept${selfHit ? " is-hit" : ""}" style="--d:${depth}">
      <button type="button" class="org-tog" data-act="orgToggle" data-path="${esc(node.path)}" aria-expanded="${expanded ? "true" : "false"}" aria-label="${esc(node.name)} ${expanded ? "접기" : "펼치기"}">${icon(expanded ? "folder-minus" : "folder-plus", "sm")}</button>
      <span class="org-dept-name">${esc(node.name)}</span>
      <span class="org-count">${Number(node.count) || 0}</span>
    </div>
    ${kidsHtml}
  </div>`;
}
function orgTreeHtml() {
  const q = String(ORG.q || "").trim().toLowerCase();
  const tree = (ORG.data && ORG.data.tree) || [];
  if (!tree.length) return `<div class="org-state">${icon("users", "sm")}<span>표시할 부서가 없습니다.</span></div>`;
  const html = tree.map(n => orgDeptNodeHtml(n, 0, q, false)).join("");
  if (!html.trim()) return `<div class="org-state">${icon("search", "sm")}<span>검색어와 일치하는 부서·구성원이 없습니다.</span></div>`;
  return `<div class="org-tree" role="tree">${html}</div>`;
}
function orgNameRowHtml(m) {
  return `<div class="org-name-row${m.isSelf ? " is-self" : ""}" data-org-uid="${Number(m.id) || ""}">
    <span class="org-name-av" aria-hidden="true">${esc((m.name || "?").slice(0, 1))}</span>
    <span class="org-name-main">
      <span class="org-name-top"><b>${esc(m.name || "-")}</b>${m.position ? `<span class="org-name-pos">${esc(m.position)}</span>` : ""}${m.empStatus ? `<span class="org-status">[${esc(m.empStatus)}]</span>` : ""}</span>
      <span class="org-name-sub">${esc(m.deptPath || "소속 미지정")}${m.sabun ? ` · 사번 ${esc(m.sabun)}` : ""}</span>
    </span>
  </div>`;
}
function orgNameListHtml() {
  const q = String(ORG.q || "").trim().toLowerCase();
  let all = orgAllMembers();
  if (q) all = all.filter(m => [m.name, m.sabun, m.position, m.team, m.part, m.deptPath].filter(Boolean).join(" ").toLowerCase().includes(q));
  if (!all.length) {
    return `<div class="org-state">${icon("search", "sm")}<span>${q ? "검색어와 일치하는 구성원이 없습니다." : "표시할 구성원이 없습니다."}</span></div>`;
  }
  all.sort((a, b) => String(a.name || "").localeCompare(String(b.name || ""), "ko") || Number(a.id) - Number(b.id));
  return `<div class="org-names">${all.map(orgNameRowHtml).join("")}</div>`;
}
function orgBodyHtml() {
  if (ORG.err) return `<div class="org-state org-err">${icon("alert", "sm")}<span>${esc(ORG.err)}</span><button type="button" class="btn ghost sm" data-act="orgRetry">${icon("refresh", "sm")}다시 불러오기</button></div>`;
  if (!ORG.loaded || !ORG.data) return `<div class="org-state">${icon("clock", "sm")}<span>조직도를 불러오는 중입니다…</span></div>`;
  return ORG.tab === "name" ? orgNameListHtml() : orgTreeHtml();
}
function orgTotalText() {
  if (!ORG.data) return ORG.err ? "" : "불러오는 중…";
  const total = Number(ORG.data.total || 0).toLocaleString();
  if (ORG.tab === "name") return `전체 ${total}명`;
  return `전체 ${total}명 · 부서 ${Number(ORG.data.departments || 0).toLocaleString()}개`;
}
function pageOrg() {
  const deptOn = ORG.tab !== "name";
  return `<div class="page org-page">
    <div class="pagehead compact">
      <div class="grow">
        <h2 class="ptitle">조직도</h2>
        <p class="desc">부서별 구성원과 이름·직책·사번을 확인합니다.</p>
      </div>
    </div>
    <div class="card org-card">
      <div class="org-top">
        <div class="org-tabs" role="tablist" aria-label="조직도 보기">
          <button type="button" role="tab" class="org-tab${deptOn ? " on" : ""}" id="orgTabDept" data-act="orgTab" data-tab="dept" aria-selected="${deptOn ? "true" : "false"}">부서</button>
          <button type="button" role="tab" class="org-tab${deptOn ? "" : " on"}" id="orgTabName" data-act="orgTab" data-tab="name" aria-selected="${deptOn ? "false" : "true"}">이름</button>
        </div>
        <div class="org-search">
          <span class="org-search-ic" aria-hidden="true">${icon("search", "sm")}</span>
          <input class="input org-q" id="orgQ" type="search" placeholder="검색어를 입력하세요." aria-label="조직도 검색 (이름·사번·부서·직책)" value="${esc(ORG.q || "")}" autocomplete="off">
        </div>
        <div class="org-bar">
          <span class="org-total" id="orgTotal">${esc(orgTotalText())}</span>
          <div class="org-bar-btns" id="orgBarBtns"${deptOn ? "" : " hidden"}>
            <button type="button" class="btn ghost sm" data-act="orgExpandAll">모두 펼치기</button>
            <button type="button" class="btn ghost sm" data-act="orgCollapseAll">모두 접기</button>
          </div>
        </div>
      </div>
      <div class="org-body" id="orgBody">${orgBodyHtml()}</div>
    </div>
  </div>`;
}
function paintOrg() {
  const body = $("#orgBody"); if (body) body.innerHTML = orgBodyHtml();
  const total = $("#orgTotal"); if (total) total.textContent = orgTotalText();
  const td = $("#orgTabDept"), tn = $("#orgTabName");
  if (td) { const on = ORG.tab !== "name"; td.classList.toggle("on", on); td.setAttribute("aria-selected", on ? "true" : "false"); }
  if (tn) { const on = ORG.tab === "name"; tn.classList.toggle("on", on); tn.setAttribute("aria-selected", on ? "true" : "false"); }
  const btns = $("#orgBarBtns"); if (btns) btns.hidden = ORG.tab === "name";
}
async function loadOrg(force) {
  if (ORG.loading) return;
  if (ORG.loaded && !force) { paintOrg(); return; }
  ORG.loading = true; ORG.err = "";
  if (!ORG.data) paintOrg();
  try {
    const res = await api("/api/org");
    ORG.data = { tree: res.tree || [], total: Number(res.total || 0), departments: Number(res.departments || 0) };
    ORG.loaded = true;
    if (!ORG.init) { ORG.collapsed = orgDefaultCollapsed(ORG.data.tree); ORG.init = true; }
  } catch (err) {
    ORG.err = err.message || "조직도를 불러오지 못했습니다.";
  } finally {
    ORG.loading = false;
    const { segs } = parseHash();
    if (segs[0] === "about" && segs[1] === "org") paintOrg();
  }
}
function orgSetTab(tab) {
  ORG.tab = tab === "name" ? "name" : "dept";
  paintOrg();
}
function orgTogglePath(path) {
  if (!path) return;
  if (ORG.collapsed[path]) delete ORG.collapsed[path]; else ORG.collapsed[path] = true;
  paintOrg();
}
function orgExpandAll() {
  if (!ORG.data) return;
  ORG.collapsed = {};
  paintOrg();
}
function orgCollapseAll() {
  if (!ORG.data) return;
  ORG.collapsed = orgCollapseStateAll(ORG.data.tree);
  paintOrg();
}

/* ---------- 보고서·통계 (#/reports) — 실제 DB 집계 ----------
   기간(이번 주·이번 달·최근 30일)별로 순회점검·이슈·모바일 TBM·인수인계·공지 열람·팀별 활동을
   서버(/api/reports/summary)에서 집계해 보여 준다. 외부 라이브러리 없이 CSS 막대만 쓴다. */
const REP_RANGES = [
  { key: "week", label: "이번 주" },
  { key: "month", label: "이번 달" },
  { key: "30d", label: "최근 30일" }
];
function repRangeLabel(key) { const r = REP_RANGES.find(x => x.key === key); return r ? r.label : ""; }
function repCsvUrl() { return `/api/reports/summary.csv?range=${encodeURIComponent(REPORT.range)}`; }
function repNum(n) { return Number(n || 0).toLocaleString("ko-KR"); }
function repRangeNote() {
  const d = REPORT.data;
  if (d && d.range && d.range.key === REPORT.range) {
    const a = String(d.range.from).split("-"), b = String(d.range.to).split("-");
    const toL = a[0] === b[0] ? `${b[1]}.${b[2]}` : `${b[0]}.${b[1]}.${b[2]}`;
    const lbl = d.range.key === "custom" ? "" : " · " + d.range.label;
    return `${a[0]}.${a[1]}.${a[2]} – ${toL}${lbl}`;
  }
  return repRangeLabel(REPORT.range);
}
function repEmptyHtml(msg) {
  return `<div class="rep-empty">${icon("info", "sm")}<span>${esc(msg)}</span></div>`;
}
function repKpiHtml(k) {
  return `<div class="rep-kpi t-${k.tone}">
    <span class="rep-kpi-ic" aria-hidden="true">${icon(k.ic, "sm")}</span>
    <b class="rep-kpi-v">${esc(String(k.v))}<em>${esc(k.unit)}</em></b>
    <span class="rep-kpi-l">${esc(k.label)}</span>
    <span class="rep-kpi-s">${esc(k.sub)}</span>
  </div>`;
}
// 셀 대상이 없으면 0% 대신 '-' 로 보여 준다(0%는 하나도 처리하지 못했다는 뜻으로 읽힌다).
const repRate = (rate, total) => (Number(total) ? { v: repNum(rate), unit: "%" } : { v: "-", unit: "" });
function repRateHtml(rate, total) { const r = repRate(rate, total); return `<b>${r.v}${r.unit ? `<em>${r.unit}</em>` : ""}</b>`; }
function repHBarHtml(label, pct, valueText, tone) {
  const w = Math.max(0, Math.min(100, Number(pct) || 0));
  return `<div class="rep-hbar">
    <span class="rep-hbar-lb">${esc(label)}</span>
    <span class="rep-hbar-track"><i class="rep-hbar-fill ${tone || ""}" style="width:${w}%"></i></span>
    <span class="rep-hbar-v">${esc(valueText)}</span>
  </div>`;
}
function repTrendHtml(p) {
  const days = p.daily || [];
  const max = days.reduce((m, d) => Math.max(m, d.count), 0);
  const n = days.length;
  const dense = n > 10;
  const step = dense ? Math.ceil(n / 10) : 1;
  const cols = days.map((d, i) => {
    const hp = max ? Math.round(d.count / max * 100) : 0;
    const fp = d.count ? Math.round(d.flagged / d.count * 100) : 0;
    const mm = Number(d.date.slice(5, 7)), dd = Number(d.date.slice(8, 10));
    const lb = dense ? String(dd) : `${mm}/${dd}`;
    const show = !dense || i % step === 0 || i === n - 1;
    const tip = `${d.date} · 점검 ${d.count}건 · 이상 ${d.flagged}건`;
    return `<div class="rep-trend-col${d.count ? "" : " is-zero"}" title="${esc(tip)}">
      <span class="rep-trend-val">${d.count ? d.count : ""}</span>
      <span class="rep-trend-track">${d.count ? `<span class="rep-trend-fill" style="height:${hp}%">${fp ? `<i class="rep-trend-flag" style="height:${fp}%"></i>` : ""}</span>` : ""}</span>
      <span class="rep-trend-lb">${show ? lb : ""}</span>
    </div>`;
  }).join("");
  return `<div class="rep-trend" role="img" aria-label="일자별 순회점검 추이, 총 ${p.total}건">
      <div class="rep-trend-bars${dense ? " is-dense" : ""}">${cols}</div>
    </div>
    <div class="rep-legend"><span class="rep-legend-i"><i class="rep-swatch s-total"></i>전체 점검</span><span class="rep-legend-i"><i class="rep-swatch s-flag"></i>이상·조치 필요</span></div>`;
}
function reportBodyHtml() {
  if (!REPORT.loaded) {
    return `<div class="card rep-state">${icon("clock")}<b>보고서를 집계하는 중입니다</b><span>실제 기록에서 기간별 통계를 계산하고 있습니다. 잠시만 기다려 주세요.</span></div>`;
  }
  if (REPORT.err) {
    return `<div class="card rep-state is-err">${icon("alert")}<b>보고서를 불러오지 못했습니다</b><span>${esc(REPORT.err)}</span><button class="btn ghost sm" type="button" data-act="repRetry">${icon("refresh", "sm")}다시 불러오기</button></div>`;
  }
  const d = REPORT.data;
  if (!d) return repEmptyHtml("표시할 보고서 데이터가 없습니다.");
  const p = d.patrol || { total: 0, flagged: 0, resolved: 0, daily: [], byZone: [] };
  const iss = d.issues || { total: 0, open: 0, doing: 0, done: 0, doneRate: 0, byStatus: [] };
  const t = d.tbm || { sessions: 0, closed: 0, invites: 0, signed: 0, signRate: 0, guests: 0 };
  const h = d.handovers || { total: 0, acked: 0, ackRate: 0 };
  const nt = d.notices || { activeUsers: 0, recent: [], recentCount: 0, avgReadRate: 0 };
  const teams = d.teams || [];
  const kpis = [
    { tone: "brand", ic: "walk", v: repNum(p.total), unit: "건", label: "순회점검", sub: `이상·조치 필요 ${repNum(p.flagged)}건 · 조치 후 사진 ${repNum(p.resolved)}건` },
    { tone: "ok", ic: "alert", ...repRate(iss.doneRate, iss.total), label: "이슈 처리율", sub: `조치 완료 ${repNum(iss.done)} · 조치 중 ${repNum(iss.doing)} · 미조치 ${repNum(iss.open)}` },
    { tone: "cyan", ic: "hardhat", ...repRate(t.signRate, t.invites), label: "TBM 서명률", sub: `개설 ${repNum(t.sessions)}회차 · 서명 ${repNum(t.signed)}/${repNum(t.invites)}명` },
    { tone: "violet", ic: "megaphone", v: repNum(h.total), unit: "건", label: "공지·인수인계", sub: `최근 공지 평균 열람률 ${repNum(nt.avgReadRate)}%` }
  ].map(repKpiHtml).join("");

  const zoneMax = (p.byZone || []).reduce((m, z) => Math.max(m, z.count), 0);
  const zones = (p.byZone || []).slice(0, 6);
  const patrolCard = `<section class="card rep-card">
    <div class="rep-card-h">${icon("walk", "sm")}<h3>순회점검 추이</h3><span class="rep-card-meta">총 ${repNum(p.total)}건</span></div>
    <div class="rep-card-b">
      ${p.total ? repTrendHtml(p) : repEmptyHtml("기간 내 순회점검 기록이 없습니다.")}
      <div class="rep-mini">
        <div class="rep-mini-i"><b>${repNum(p.total)}</b><span>총 점검</span></div>
        <div class="rep-mini-i is-warn"><b>${repNum(p.flagged)}</b><span>이상·조치 필요</span></div>
        <div class="rep-mini-i is-ok"><b>${repNum(p.resolved)}</b><span>조치 후 사진</span></div>
      </div>
      <div class="rep-sub-h">${icon("pin", "sm")}구역별 점검${(p.byZone || []).length > 6 ? " (상위 6곳)" : ""}</div>
      ${zones.length ? zones.map(z => repHBarHtml(z.zone, zoneMax ? Math.round(z.count / zoneMax * 100) : 0, `${repNum(z.count)}건`, "is-brand")).join("") : repEmptyHtml("구역별 기록이 없습니다.")}
    </div>
  </section>`;

  const issueCard = `<section class="card rep-card">
    <div class="rep-card-h">${icon("alert", "sm")}<h3>이슈 현황</h3><span class="rep-card-meta">총 ${repNum(iss.total)}건</span></div>
    <div class="rep-card-b">
      <div class="rep-metric">${repRateHtml(iss.doneRate, iss.total)}<span>처리율 · 조치 완료 ${repNum(iss.done)}/${repNum(iss.total)}건</span></div>
      ${iss.total ? `<div class="rep-hbars">${(iss.byStatus || []).map(s => repHBarHtml(s.label, s.pct, `${repNum(s.count)}건 · ${repNum(s.pct)}%`, s.key === "done" ? "is-ok" : s.key === "doing" ? "is-warn" : "is-bad")).join("")}</div>` : repEmptyHtml("기간 내 등록된 이슈가 없습니다.")}
    </div>
  </section>`;

  const tbmCard = `<section class="card rep-card">
    <div class="rep-card-h">${icon("hardhat", "sm")}<h3>모바일 TBM</h3><span class="rep-card-meta">개설 ${repNum(t.sessions)}회차</span></div>
    <div class="rep-card-b">
      <div class="rep-metric">${repRateHtml(t.signRate, t.invites)}<span>자필 서명률 · ${repNum(t.signed)}/${repNum(t.invites)}명</span></div>
      <div class="rep-progress" role="img" aria-label="TBM 서명률 ${repNum(t.signRate)}%"><i style="width:${Math.max(0, Math.min(100, Number(t.signRate) || 0))}%"></i></div>
      <div class="rep-mini">
        <div class="rep-mini-i"><b>${repNum(t.sessions)}</b><span>개설 회차</span></div>
        <div class="rep-mini-i"><b>${repNum(t.invites)}</b><span>초대 인원</span></div>
        <div class="rep-mini-i is-ok"><b>${repNum(t.signed)}</b><span>서명 완료</span></div>
      </div>
      <div class="rep-kv">
        <div><span>외부 게스트(QR) 서명</span><b>${repNum(t.guests)}건</b></div>
        <div><span>마감된 회차</span><b>${repNum(t.closed)}/${repNum(t.sessions)}</b></div>
      </div>
    </div>
  </section>`;

  const pr = d.proposals || { total: 0, submitted: 0, reviewing: 0, adopted: 0, hold: 0, adoptRate: 0, grades: { S: 0, A: 0, B: 0, C: 0 }, avgScore: null, byStatus: [], byCategory: [] };
  const ro = d.riskOpinions || { total: 0, open: 0, linked: 0, resolved: 0, resolveRate: 0, high: 0, mid: 0, low: 0, photos: 0, linkedPatrol: 0, byStatus: [], byLevel: [] };
  const kl = d.keeperLogs || { total: 0, pending: 0, confirmed: 0, confirmRate: 0, days: 0, warn: 0, bad: 0, byItem: [], byStatus: [] };
  const prGrades = pr.grades || { S: 0, A: 0, B: 0, C: 0 };
  const prOfficial = pr.official && Array.isArray(pr.official.grades) ? pr.official : null;   // 위원회 심사표로 정해진 가·나·다·라
  const prQuick = (Number(prGrades.S) || 0) + (Number(prGrades.A) || 0) + (Number(prGrades.B) || 0) + (Number(prGrades.C) || 0);
  const propCard = `<section class="card rep-card">
    <div class="rep-card-h">${icon("file", "sm")}<h3>개선제안 등급 심사</h3><span class="rep-card-meta">총 ${repNum(pr.total)}건</span></div>
    <div class="rep-card-b">
      <div class="rep-metric">${repRateHtml(pr.adoptRate, pr.total)}<span>채택률 · 채택 ${repNum(pr.adopted)}/${repNum(pr.total)}건${pr.avgScore == null ? "" : ` · 평균 ${repNum(pr.avgScore)}점`}</span></div>
      ${pr.total ? `<div class="rep-hbars">${(pr.byStatus || []).map(s => repHBarHtml(s.label, s.pct, `${repNum(s.count)}건 · ${repNum(s.pct)}%`, s.key === "adopted" ? "is-ok" : s.key === "reviewing" ? "is-warn" : s.key === "hold" ? "is-bad" : "is-brand")).join("")}</div>
      ${prOfficial ? `<div class="rep-sub-h">위원회 심사표 등급 <small>${prOfficial.graded ? `${repNum(prOfficial.graded)}건 심사` : "아직 없음"}</small></div>
      <div class="rep-mini is-4">${prOfficial.grades.map(g => `<div class="rep-mini-i"><b>${repNum(g.count)}</b><span>${esc(g.key)} 등급</span></div>`).join("")}</div>` : ""}
      ${!prOfficial || prQuick ? `${prOfficial ? `<div class="rep-sub-h">심사 입력 등급 <small>${repNum(prQuick)}건 입력</small></div>` : ""}<div class="rep-mini">
        <div class="rep-mini-i"><b>${repNum(prGrades.S)}</b><span>S 등급</span></div>
        <div class="rep-mini-i"><b>${repNum(prGrades.A)}</b><span>A 등급</span></div>
        <div class="rep-mini-i"><b>${repNum(prGrades.B)}</b><span>B 등급</span></div>
      </div>` : ""}` : repEmptyHtml("기간 내 접수된 개선제안이 없습니다.")}
    </div>
  </section>`;
  const riskCard = `<section class="card rep-card">
    <div class="rep-card-h">${icon("chat", "sm")}<h3>위험성평가 의견청취</h3><span class="rep-card-meta">총 ${repNum(ro.total)}건</span></div>
    <div class="rep-card-b">
      <div class="rep-metric">${repRateHtml(ro.resolveRate, ro.total)}<span>조치율 · 조치 완료 ${repNum(ro.resolved)}/${repNum(ro.total)}건</span></div>
      ${ro.total ? `<div class="rep-mini">
        <div class="rep-mini-i is-warn"><b>${repNum(ro.high)}</b><span>상 위험</span></div>
        <div class="rep-mini-i is-brand"><b>${repNum(ro.mid)}</b><span>중 위험</span></div>
        <div class="rep-mini-i is-ok"><b>${repNum(ro.low)}</b><span>하 위험</span></div>
      </div>
      <div class="rep-hbars">${(ro.byStatus || []).map(s => repHBarHtml(s.label, s.pct, `${repNum(s.count)}건 · ${repNum(s.pct)}%`, s.key === "resolved" ? "is-ok" : s.key === "linked" ? "is-brand" : "is-warn")).join("")}</div>
      <div class="rep-kv">
        <div><span>사진 첨부</span><b>${repNum(ro.photos)}건</b></div>
        <div><span>순회점검 연계</span><b>${repNum(ro.linkedPatrol)}건</b></div>
      </div>` : repEmptyHtml("기간 내 등록된 의견이 없습니다.")}
    </div>
  </section>`;
  const keeperCard = `<section class="card rep-card">
    <div class="rep-card-h">${icon("shieldc", "sm")}<h3>안전지킴이 활동보고서</h3><span class="rep-card-meta">총 ${repNum(kl.total)}건 · ${repNum(kl.days)}일</span></div>
    <div class="rep-card-b">
      <div class="rep-metric">${repRateHtml(kl.confirmRate, kl.total)}<span>확인율 · 확인 완료 ${repNum(kl.confirmed)}/${repNum(kl.total)}건</span></div>
      ${kl.total ? `<div class="rep-mini">
        <div class="rep-mini-i is-ok"><b>${repNum(kl.confirmed)}</b><span>확인 완료</span></div>
        <div class="rep-mini-i is-warn"><b>${repNum(kl.pending)}</b><span>확인 대기</span></div>
        <div class="rep-mini-i is-brand"><b>${repNum(kl.warn + kl.bad)}</b><span>주의·불량 항목</span></div>
      </div>
      <div class="rep-sub-h">${icon("shieldc", "sm")}6대 점검항목 주의·불량 <small>주의 ${repNum(kl.warn)} · 불량 ${repNum(kl.bad)}</small></div>
      <div class="rep-hbars">${(kl.byItem || []).map(it => repHBarHtml(KEEPER_ITEM_SHORT[it.key] || it.label, it.issueRate || 0, `${repNum(it.warn + it.bad)}건 (${repNum(it.warn)}/${repNum(it.bad)})`, it.bad > 0 ? "is-bad" : "is-warn")).join("")}</div>` : repEmptyHtml("기간 내 제출된 활동보고서가 없습니다.")}
    </div>
  </section>`;

  const noticeHtml = (nt.recent || []).length ? nt.recent.map(n => `<div class="rep-notice">
      <div class="rep-notice-top"><b class="rep-notice-t">${esc(n.title)}</b><span class="rep-notice-pct">${repNum(n.pct)}%</span></div>
      <div class="rep-progress"><i style="width:${Math.max(0, Math.min(100, Number(n.pct) || 0))}%"></i></div>
      <div class="rep-notice-meta"><span class="mono">${esc(fpDateLabel(n.publishedAt))}</span><span>읽음 ${repNum(n.read)} / 활성 ${repNum(n.total)}명</span></div>
    </div>`).join("") : repEmptyHtml("게시된 공지가 없습니다.");
  const hoNoticeCard = `<section class="card rep-card">
    <div class="rep-card-h">${icon("megaphone", "sm")}<h3>교대 인수인계 · 공지 열람</h3><span class="rep-card-meta">최근 공지 ${repNum(nt.recentCount)}건 기준</span></div>
    <div class="rep-card-b">
      <div class="rep-mini">
        <div class="rep-mini-i"><b>${repNum(h.total)}</b><span>기간 내 인수인계</span></div>
        <div class="rep-mini-i is-ok"><b>${repNum(h.acked)}</b><span>인계 확인 (${repNum(h.ackRate)}%)</span></div>
        <div class="rep-mini-i is-brand"><b>${(nt.recent || []).length ? `${repNum(nt.avgReadRate)}%` : "-"}</b><span>최근 공지 평균 열람률</span></div>
      </div>
      <div class="rep-sub-h">${icon("eye", "sm")}최근 공지 열람률 <small>활성 계정 ${repNum(nt.activeUsers)}명 기준</small></div>
      ${noticeHtml}
    </div>
  </section>`;

  const teamCard = `<section class="card rep-card">
    <div class="rep-card-h">${icon("users", "sm")}<h3>팀별 활동 요약</h3><span class="rep-card-meta">${repNum(teams.length)}개 팀</span></div>
    <div class="rep-card-b">
      ${teams.length ? `<div class="rep-table-wrap"><table class="rep-table">
        <thead><tr><th>팀 / 부서</th><th class="rep-num">인원</th><th class="rep-num">순회<wbr>점검</th><th class="rep-num">이슈</th><th class="rep-num">TBM 참여</th><th class="rep-num">제안</th><th class="rep-num">의견</th><th class="rep-num">지킴이</th></tr></thead>
        <tbody>${teams.map(tm => `<tr>
          <td class="rep-team">${esc(tm.team)}</td>
          <td class="rep-num">${repNum(tm.members)}</td>
          <td class="rep-num">${repNum(tm.patrols)}</td>
          <td class="rep-num">${repNum(tm.issues)}</td>
          <td class="rep-num">${repNum(tm.tbmSigned)}</td>
          <td class="rep-num">${repNum(tm.proposals)}</td>
          <td class="rep-num">${repNum(tm.risks)}</td>
          <td class="rep-num">${repNum(tm.keeper)}</td>
        </tr>`).join("")}</tbody>
      </table></div>` : repEmptyHtml("집계할 팀 활동이 없습니다.")}
    </div>
  </section>`;

  return `<div class="rep-print-only">
      <div class="rep-print-title">휴먼TSS 시설·안전 포털 — 보고서·통계</div>
      <div class="rep-print-meta">조회 기간: ${esc(repRangeNote())} · 생성: ${esc(fpDateLabel(d.generatedLabel))}</div>
    </div>
    <div class="rep-kpis">${kpis}</div>
    <section class="card rep-card" id="riskMapCard"><div class="rep-card-h"><h3>위험성 지도</h3></div><div class="rep-card-b">${riskMapHtml(d.riskMatrix)}</div></section>
    ${patrolCard}
    <div class="rep-cols">${issueCard}${tbmCard}</div>
    <div class="rep-cols">${propCard}${riskCard}</div>
    ${keeperCard}
    ${hoNoticeCard}
    ${teamCard}
    <p class="rep-foot">${icon("info", "sm")}<span>집계 기준: 순회점검·이슈·인수인계는 기간 내 등록 시각(KST), TBM은 실시일 기준입니다. 이상·조치 필요는 점검 전/후 사진이 첨부된 순회점검 건이며, 공지 열람률은 최근 게시 공지 5건을 활성 계정 기준으로 계산한 평균입니다. 생성 ${esc(fpDateLabel(d.generatedLabel))}</span></p>`;
}
function pageReports() {
  const chips = REP_RANGES.map(r => {
    const on = REPORT.range === r.key;
    return `<button type="button" class="chip${on ? " on" : ""}" data-act="repRange" data-range="${r.key}" aria-pressed="${on ? "true" : "false"}">${esc(r.label)}</button>`;
  }).join("");
  return `<div class="page rep-page">
    <div class="pagehead compact">
      <div class="grow">
        <h2 class="ptitle">보고서·통계</h2>
        <p class="desc">포털에 쌓인 기록을 기간별로 모아 보여 줍니다.</p>
      </div>
      <div class="tools rep-tools">
        <a class="btn ghost sm" id="repCsvLink" href="${repCsvUrl()}" download>${icon("download", "sm")}CSV 내보내기</a>
        <button class="btn ghost sm" type="button" data-act="print">${icon("print", "sm")}인쇄 / PDF 저장</button>
      </div>
    </div>
    <div class="card rep-toolbar">
      <div class="chips rep-chips" role="group" aria-label="조회 기간">${chips}</div>
      <span class="rep-range-note mono" id="repRangeNote">${esc(repRangeNote())}</span>
    </div>
    ${monthlyReportCardHtml()}
    <div class="rep-body" id="repBody">${reportBodyHtml()}</div>
  </div>`;
}
async function loadReport() {
  const seq = ++REPORT.seq;
  REPORT.loading = true; REPORT.err = "";
  try {
    const res = await api(`/api/reports/summary?range=${encodeURIComponent(REPORT.range)}`);
    if (seq !== REPORT.seq) return;
    REPORT.data = res; REPORT.loaded = true; REPORT.loadedAt = Date.now();
  } catch (err) {
    if (seq !== REPORT.seq) return;
    REPORT.data = null; REPORT.loaded = true; REPORT.err = err.message || "보고서를 불러오지 못했습니다.";
  } finally {
    if (seq === REPORT.seq) {
      REPORT.loading = false;
      const { segs } = parseHash();
      if ((segs[0] || "") === "reports" && !segs[1]) {
        const body = $("#repBody"); if (body) body.innerHTML = reportBodyHtml();
        const note = $("#repRangeNote"); if (note) note.textContent = repRangeNote();
        const link = $("#repCsvLink"); if (link) link.setAttribute("href", repCsvUrl());
      }
    }
  }
}
function hydrateReports() {
  const mr = $("#mrep");
  if (mr && mr.addEventListener) mr.addEventListener("toggle", () => { if (mr.open && !MREP.conclusion) loadMonthlyConclusion(); });
  if (!REPORT.loading && (!REPORT.loaded || !REPORT.loadedAt || Date.now() - REPORT.loadedAt > 60000)) loadReport();
  else { const body = $("#repBody"); if (body) body.innerHTML = reportBodyHtml(); }
}

/* ---------- 안전자료실 (#/safety) — 실제 DB(posts kind=safety) 기반 자료실 ----------
   분류(보안장비·검색 / SOP·매뉴얼 / 비상·안전수칙 / 교육·체크리스트) 칩 필터와
   실시간 키워드 검색으로 자료 카드를 보고, 누르면 #/safety/p/:id 상세로 들어간다.
   자료·첨부는 /api/bootstrap 의 posts(kind=safety) + attachments 를 그대로 쓴다. */
const SAFETY_CATS = [
  { key: "", label: "전체", ic: "grid", tone: "t-brand" },
  { key: "보안장비·검색", label: "보안장비·검색", ic: "scan", tone: "t-brand" },
  { key: "SOP·매뉴얼", label: "SOP·매뉴얼", ic: "book", tone: "t-cyan" },
  { key: "비상·안전수칙", label: "비상·안전수칙", ic: "alert", tone: "t-warn" },
  { key: "교육·체크리스트", label: "교육·체크리스트", ic: "checkc", tone: "t-ok" }
];
function safetyCatMeta(cat) {
  return SAFETY_CATS.find(c => c.key && c.key === cat) || { key: cat, label: cat || "일반", ic: "folder", tone: "t-brand" };
}
function safetyAllPosts() { return POSTS.filter(p => p.kind === "safety"); }
function safetyPosts() {
  return safetyAllPosts().slice().sort((a, b) =>
    (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0) ||
    String(b.date || "").localeCompare(String(a.date || "")) ||
    String(b.createdAt || "").localeCompare(String(a.createdAt || "")) ||
    String(a.id).localeCompare(String(b.id)));
}
function safetyHaystack(p) {
  const a = mem(p.author);
  return [p.title, p.summary, p.body, (p.tags || []).join(" "), p.cat, a ? a.name : ""].join(" ").toLowerCase();
}
function safetyFiltered() {
  const q = String(SAFETY.q || "").trim().toLowerCase();
  let arr = safetyPosts();
  if (SAFETY.cat) arr = arr.filter(p => p.cat === SAFETY.cat);
  if (q) arr = arr.filter(p => safetyHaystack(p).includes(q));
  return arr;
}
function safetyCounts() {
  const all = safetyAllPosts();
  const byCat = {};
  for (const p of all) byCat[p.cat] = (byCat[p.cat] || 0) + 1;
  return { total: all.length, pinned: all.filter(p => p.pinned).length, byCat };
}
function safetyCountText() {
  const rows = safetyFiltered();
  const all = safetyAllPosts().length;
  const cond = [];
  if (SAFETY.cat) cond.push(esc(SAFETY.cat));
  if (SAFETY.q) cond.push(`'${esc(SAFETY.q)}' 검색`);
  if (!cond.length) return "";   // 전체 건수는 바로 위 '전체' 단추에 적혀 있다
  return `${cond.join(" · ")} · 총 <b>${rows.length}</b>건 / 전체 ${all}건`;
}
function safetyCardHtml(p) {
  const a = mem(p.author);
  const m = safetyCatMeta(p.cat);
  const nf = (p.files || []).length;
  return `<a class="card hoverable sf-card${p.pinned ? " is-pin" : ""}" href="#/safety/p/${esc(p.id)}" data-cat="${esc(p.cat)}">
    <div class="sf-card-top">
      <span class="sf-cat ${m.tone}">${icon(m.ic, "sm")}${esc(p.cat || "일반")}</span>
      ${p.pinned ? `<span class="sf-pin">${icon("pin", "sm")}필독</span>` : ""}
      <span class="sf-arrow" aria-hidden="true">${icon("chev", "sm")}</span>
    </div>
    <h3 class="sf-title">${draftTag(p)}${esc(p.title)}</h3>
    <p class="sf-sum">${esc(p.summary || "")}</p>
    <div class="sf-foot">
      <span class="sf-meta-i">${icon("user", "sm")}${esc(a ? a.name : "운영")}</span>
      <span class="sf-meta-i">${icon("cal", "sm")}${dateFull(p.date)}</span>
      ${nf ? `<span class="sf-meta-i sf-files is-has">${icon("paperclip", "sm")}첨부 ${nf}개</span>` : ""}
      <span class="sf-views">${icon("eye", "sm")}${Number(p.views || 0).toLocaleString("ko-KR")}</span>
    </div>
  </a>`;
}
function safetyListHtml() {
  const rows = safetyFiltered();
  if (!rows.length) return `<div class="card sf-empty"><div class="empty">${icon("search")}<b>조건에 맞는 안전자료가 없습니다</b><span>검색어를 줄이거나 다른 분류를 선택해 보세요.</span></div></div>`;
  return `<div class="sf-grid">${rows.map(safetyCardHtml).join("")}</div>`;
}
function pageSafety() {
  const cnt = safetyCounts();
  const chips = SAFETY_CATS.map(c => {
    const on = SAFETY.cat === c.key;
    const n = c.key ? (cnt.byCat[c.key] || 0) : cnt.total;
    return `<button type="button" class="chip${on ? " on" : ""}" data-act="safetyCat" data-cat="${esc(c.key)}" aria-pressed="${on ? "true" : "false"}">${esc(c.label)} <span class="n">${n}</span></button>`;
  }).join("");
  return `<div class="page sf-page">
    <div class="pagehead compact">
      <div class="grow">
        <h2 class="ptitle">안전자료실</h2>
        <p class="desc">현장에서 바로 쓰는 보안장비 점검, 출입 검색·CS 응대 표준, 비상 대응 수칙, TBM·위험성평가 체크리스트를 모았습니다.</p>
      </div>
      <div class="tools sf-tools">
        ${isAdmin() ? `<a class="btn solid" id="safetyNewBtn" href="#/write?kind=safety">${icon("plus", "sm")}새 자료 등록</a>` : ""}
      </div>
    </div>
    <div class="card fp-toolbar">
      <div class="finput sf-search">${icon("search", "sm")}<input id="safetyQ" type="search" placeholder="제목 · 요약 · 본문 · 태그 검색" aria-label="안전자료 검색" autocomplete="off" value="${esc(SAFETY.q)}"><button type="button" class="sf-qclear" data-act="safetyQClear" aria-label="검색어 지우기"${SAFETY.q ? "" : " hidden"}>${icon("x", "sm")}</button></div>
      <div class="chips sf-chips" role="group" aria-label="안전자료 분류">${chips}</div>
      <p class="sf-count" id="safetyCount" role="status">${safetyCountText()}</p>
    </div>
    <div class="sf-list" id="safetyList">${safetyListHtml()}</div>
    <p class="sf-note">${icon("info", "sm")}<span>로그인한 전 직원이 열람·검색·첨부 다운로드를 할 수 있고, 새 자료 등록·수정·삭제는 관리자만 할 수 있습니다. · 총 ${cnt.total}건 · 필독 ${cnt.pinned}건</span></p>
  </div>`;
}
function paintSafetyList() {
  const list = $("#safetyList"); if (!list) return;
  list.innerHTML = safetyListHtml();
  const c = $("#safetyCount"); if (c) c.innerHTML = safetyCountText();
  const cb = $(".sf-qclear"); if (cb) cb.hidden = !SAFETY.q;
}
// 안전자료 상세를 열면 조회수를 1 올린다(기존 GET /api/posts/:id 가 views +1 후 최신값을 돌려줌).
async function bumpSafetyView(id) {
  const p = byId(id);
  if (!p || p.kind !== "safety") return;
  try {
    const res = await api(`/api/posts/${encodeURIComponent(id)}`);
    const n = res && res.post ? Number(res.post.views) : NaN;
    if (!isFinite(n)) return;
    p.views = n;
    const a = $("#dtViews"); if (a) a.textContent = `조회 ${n}`;
  } catch (e) { /* 조회수 기록은 실패해도 화면을 막지 않는다 */ }
}

/* ---------- 모바일 TBM (#/tbm) — 개설 · 초대 · 자필 서명 ---------- */
function tbmTodayStr() {
  const n = nowParts();
  return `${n.y}-${String(n.mo).padStart(2, "0")}-${String(n.d).padStart(2, "0")}`;
}
function tbmDateLabel(d) {
  if (!d || !/^\d{4}-\d{2}-\d{2}$/.test(d)) return d || "";
  return `${dateShort(d)} (${weekday(d)})`;
}
function tbmProgressHtml(p) {
  const total = Number(p && p.total || 0), signed = Number(p && p.signed || 0);
  const pct = total ? Math.round(signed / total * 100) : 0;
  const gc = Number(p && p.guestCount || 0);
  const sub = total - signed > 0
    ? `미서명 ${total - signed}명${gc ? ` · 현장 서명 ${gc}명 포함` : ""}`
    : (total ? `모두 서명 완료${gc ? ` · 현장 서명 ${gc}명` : ""}` : "초대된 대상자가 없습니다");
  return `<div class="tbm-progress">
    <div class="tbm-progress-top"><b>서명 ${signed} / ${total}명</b><span class="mono">${pct}%</span></div>
    <div class="bar ok" role="progressbar" aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100"><i style="width:${pct}%"></i></div>
    <div class="tbm-progress-sub">${sub}</div>
  </div>`;
}
/* ---------- TBM 상단 현황 요약 — 오늘 개설 · 진행 중 · 내 서명 대기 · 총 서명 완료 ---------- */
function tbmComputeSummary() {
  const items = TBM.items || [];
  const today = tbmTodayStr();
  return {
    today: items.filter(t => t.tbmDate === today).length,
    open: items.filter(t => t.status === "open").length,
    pending: items.filter(t => t.pending).length,
    signed: items.reduce((n, t) => n + Number(t.signedTotal != null ? t.signedTotal : ((t.signedCount || 0) + (t.guestCount || 0))), 0)
  };
}
function tbmSummaryHtml() {
  const s = TBM.summary || { today: 0, open: 0, pending: 0, signed: 0 };
  const tile = (key, ic, label, val, tone) => `<div class="tbm-sum ${tone}" data-sum="${key}">
      <span class="tbm-sum-ic" aria-hidden="true">${icon(ic, "sm")}</span>
      <b class="tbm-sum-n">${Number(val) || 0}</b>
      <span class="tbm-sum-l">${esc(label)}</span>
    </div>`;
  return `<div class="tbm-sum-grid" id="tbmSummary" role="group" aria-label="TBM 현황 요약">
    ${tile("today", "cal", "오늘 개설", s.today, "brand")}
    ${tile("open", "hardhat", "진행 중", s.open, "ok")}
    ${tile("pending", "clock", "내 서명 대기", s.pending, "warn")}
    ${tile("signed", "checkc", "총 서명 완료", s.signed, "info")}
  </div>`;
}
function tbmListLoadingHtml() {
  return `<div class="card empty">${icon("clock")}<b>TBM 목록을 불러오는 중입니다</b><span>잠시만 기다려 주세요.</span></div>`;
}
function tbmPendingBannerHtml() {
  const pending = (TBM.items || []).filter(t => t.pending);
  const n = pending.length || Number(TBM.pendingCount || 0);
  if (!n) return "";
  const firstId = pending.length ? pending[0].id : null;
  return `<div class="card tbm-pending" role="status" id="tbmPendingBannerCard">
    <span class="tbm-pending-ic" aria-hidden="true">${icon("hardhat")}</span>
    <div class="tbm-pending-txt"><b>서명 대기 ${n}건</b><span>아직 서명하지 않은 TBM이 있습니다. 내용을 확인하고 자필 서명을 완료해 주세요.</span></div>
    ${firstId ? `<a class="btn solid sm" href="#/tbm/p/${firstId}" data-act="go" data-to="#/tbm/p/${firstId}">지금 서명</a>` : ""}
  </div>`;
}
function tbmCardHtml(t) {
  const st = t.status === "closed" ? badge("마감", "neutral") : badge("진행 중", "ok");
  const mine = t.mySigned ? badge("서명 완료", "ok", true) : (t.canSign ? badge("서명 대기", "warn") : "");
  const meta = `<span>${esc(tbmDateLabel(t.tbmDate))}</span><span>${esc(t.createdByName || "운영")}</span>${Number(t.guestCount) > 0 ? `<span class="tbm-item-guest">${icon("qr", "sm")}현장 서명 ${Number(t.guestCount)}명</span>` : ""}`;
  let foot = "";
  if (t.inviteCount !== undefined) {
    const g = Number(t.guestCount || 0);
    foot = tbmProgressHtml({ total: Number(t.inviteCount || 0) + g, signed: Number(t.signedCount || 0) + g, guestCount: g });
  } else if (t.mySigned) {
    foot = `<div class="tbm-item-mine">${icon("checkc", "sm")}내 자필 서명 완료${t.mySignedLabel ? ` · ${esc(t.mySignedLabel)}` : ""}</div>`;
  } else if (t.canSign) {
    foot = `<div class="tbm-item-mine is-wait">${icon("clock", "sm")}서명 대기, 눌러서 자필 서명하기</div>`;
  } else if (t.status === "closed") {
    foot = `<div class="tbm-item-mine is-off">${icon("lock", "sm")}마감됨 · 미서명</div>`;
  }
  // 관리자 카드: QR 공유 버튼(있으면) — 버튼 클릭은 카드 이동 대신 QR 모달을 연다.
  const qrBtn = (t.inviteCount !== undefined && t.shareCode)
    ? `<button type="button" class="tbm-qr-btn" data-act="tbmQrOpen" data-id="${t.id}" data-code="${esc(t.shareCode)}" data-title="${esc(t.title)}" aria-label="QR코드·공유 링크 보기" title="공유 QR코드">${icon("qr", "sm")}<span>QR</span></button>` : "";
  return `<a class="card tbm-item${t.pending ? " is-pending" : ""}" href="#/tbm/p/${t.id}" data-act="go" data-to="#/tbm/p/${t.id}">
    <div class="tbm-item-top">${st}${mine}<span class="tbm-zone">${icon("pin", "sm")}${esc(t.zone || "구역 미지정")}</span>${qrBtn}</div>
    <b class="tbm-item-title">${esc(t.title)}</b>
    <div class="tbm-item-meta">${meta}</div>
    ${foot}
  </a>`;
}
function tbmListHtml() {
  if (TBM.err) return `<div class="card empty">${icon("alert")}<b>${esc(TBM.err)}</b><span>잠시 후 다시 시도해 주세요.</span><div style="margin-top:12px"><button type="button" class="btn ghost sm" data-act="tbmRetry">${icon("refresh", "sm")}다시 불러오기</button></div></div>`;
  if (!TBM.loaded) return tbmListLoadingHtml();
  if (!TBM.items.length) {
    return isAdmin()
      ? `<div class="card empty">${icon("hardhat")}<b>아직 개설된 TBM이 없습니다</b><span>새 TBM을 개설하고 근무자의 자필 서명을 받아 보세요.</span><div style="margin-top:12px"><a class="btn solid sm" href="#/tbm/new" data-act="go" data-to="#/tbm/new">${icon("plus", "sm")}새 TBM 개설</a></div></div>`
      : `<div class="card empty">${icon("hardhat")}<b>초대된 TBM이 없습니다</b><span>관리자가 TBM을 개설해 초대하면 이곳에 표시됩니다.</span></div>`;
  }
  const open = TBM.items.filter(t => t.status !== "closed");
  const past = TBM.items.filter(t => t.status === "closed");
  const n = Math.max(TBM_PAST_STEP, Number(TBM.pastN) || 0);
  return `${open.length ? `<section class="ib-sec"><h3 class="sec-t">진행 중 <span>${open.length}</span></h3><div class="tbm-list">${open.map(tbmCardHtml).join("")}</div></section>` : ""}
    ${past.length ? `<section class="ib-sec"><h3 class="sec-t">지난 TBM <span>${past.length}</span></h3><div class="card ib-list">${past.slice(0, n).map(tbmPastRowHtml).join("")}</div>${past.length > n ? `<button type="button" class="btn ghost" data-act="tbmMore">더 보기 (${past.length - n}건)</button>` : ""}</section>` : ""}`;
}
/* 마감된 TBM 은 한 줄로: 무엇을, 언제, 어디서, 몇 명이 서명했는지만 보이고 누르면 회의록이 열린다. */
const TBM_PAST_STEP = 10;
function tbmPastRowHtml(t) {
  const g = Number(t.guestCount || 0);
  let st;
  if (t.inviteCount !== undefined) {
    const total = Number(t.inviteCount || 0) + g, signed = Number(t.signedCount || 0) + g;
    st = total ? { tone: signed >= total ? "ok" : "soon", t: `${signed}/${total}명 서명` } : { tone: "off", t: "서명 없음" };
  } else st = t.mySigned ? { tone: "ok", t: "서명 완료" } : { tone: "off", t: "미서명" };
  return `<a class="ib-row" href="#/tbm/p/${t.id}" data-act="go" data-to="#/tbm/p/${t.id}">
      <span class="ib-b"><b>${esc(t.title)}</b><span>${esc([tbmDateLabel(t.tbmDate), t.zone || "구역 미지정", t.createdByName || "운영"].join(", "))}</span></span>
      <span class="ib-st is-${st.tone}">${st.t}</span>${icon("chev", "sm")}
    </a>`;
}
function pageTbm() {
  return `<div class="page">
    <div class="pagehead compact">
      <div class="grow">
        <h2 class="ptitle">모바일 TBM</h2>
        <p class="desc">${isAdmin() ? "TBM을 개설하고 초대한 근무자의 자필 서명을 한곳에서 모읍니다." : "초대된 TBM 내용을 확인하고 손가락으로 자필 서명해 주세요."}</p>
      </div>
      ${isAdmin() ? `<div class="tools"><a class="btn solid sm" id="tbmNewLink" href="#/tbm/new" data-act="go" data-to="#/tbm/new">${icon("plus", "sm")}새 TBM 개설</a></div>` : ""}
    </div>
    <div id="tbmPendingBanner">${tbmPendingBannerHtml()}</div>
    <div id="tbmSummaryWrap">${tbmSummaryHtml()}</div>
    <div id="tbmList">${tbmListHtml()}</div>
    ${xpToolbarHtml("tbm")}
  </div>`;
}
async function loadTbmList() {
  if (TBM.loading) return;
  TBM.loading = true; TBM.err = "";
  try {
    const res = await api("/api/tbm");
    TBM.items = res.items || [];
    TBM.isAdmin = !!res.isAdmin;
    TBM.pendingCount = Number(res.pendingCount || 0);
    TBM.summary = res.summary || null;
    if (Array.isArray(res.zones) && res.zones.length) TBM.zones = res.zones;
    TBM.loaded = true;
  } catch (err) {
    TBM.err = err.message || "TBM 목록을 불러오지 못했습니다.";
    TBM.loaded = true;
  } finally {
    TBM.loading = false;
    if (!TBM.summary) TBM.summary = tbmComputeSummary();
    paintTbmList();
  }
}
function paintTbmList() {
  const list = $("#tbmList"), banner = $("#tbmPendingBanner"), sum = $("#tbmSummaryWrap");
  if (sum) sum.innerHTML = tbmSummaryHtml();
  if (list) list.innerHTML = tbmListHtml();
  if (banner) banner.innerHTML = tbmPendingBannerHtml();
}
function tbmDetailLoadingHtml() {
  return `<div class="card empty">${icon("clock")}<b>TBM을 불러오는 중입니다</b><span>잠시만 기다려 주세요.</span></div>`;
}
function pageTbmDetail(id) {
  return `<div class="page" id="tbmDetailPage">
    <button class="backbtn" type="button" data-act="go" data-to="#/tbm">${icon("chev-l", "sm")}모바일 TBM</button>
    <div id="tbmDetail">${tbmDetailLoadingHtml()}</div>
    <div id="tbmPrintWrap" class="tbm-print-wrap" aria-hidden="true"></div>
  </div>`;
}
function tbmDetailErrHtml() {
  const forbidden = TBM.detailStatus === 403;
  return `<div class="card empty">${icon(forbidden ? "lock" : "alert")}
    <b>${esc(forbidden ? "초대된 근무자만 볼 수 있습니다" : (TBM.detailErr || "TBM을 불러오지 못했습니다."))}</b>
    <span>${forbidden ? "관리자가 초대한 근무자만 TBM 내용을 확인하고 자필 서명할 수 있습니다." : "잠시 후 다시 시도해 주세요."}</span>
    <div class="tbm-err-actions">
      ${forbidden ? "" : `<button type="button" class="btn ghost sm" data-act="tbmDetailRetry">${icon("refresh", "sm")}다시 불러오기</button>`}
      <a class="btn solid sm" href="#/tbm" data-act="go" data-to="#/tbm">${icon("list", "sm")}모바일 TBM</a>
    </div>
  </div>`;
}
function tbmHeadCardHtml(d) {
  const t = d.tbm;
  const st = t.closed ? badge("마감", "neutral") : badge("진행 중", "ok");
  return `<div class="card tbm-head">
    <div class="tbm-head-top">${st}<span class="tbm-zone">${icon("pin", "sm")}${esc(t.zone || "구역 미지정")}</span></div>
    <h2 class="tbm-title">${esc(t.title)}</h2>
    <div class="tbm-head-meta">
      <span>${icon("cal", "sm")}${esc(tbmDateLabel(t.tbmDate))}</span>
      <span>${icon("user", "sm")}${esc(t.createdByName || "운영")}</span>
      <span>${icon("clock", "sm")}${esc(t.createdLabel || "")} 개설</span>
    </div>
  </div>`;
}
function tbmContentCardHtml(d) {
  const t = d.tbm;
  const block = (label, iconName, text) => `<div class="tbm-block">
      <div class="tbm-block-h">${icon(iconName, "sm")}<b>${esc(label)}</b></div>
      <p class="tbm-block-t">${esc(text || "")}</p>
    </div>`;
  return `<div class="card tbm-content">
    ${block("작업·근무 내용", "walk", t.workContent)}
    ${block("위험요인", "alert", t.hazards)}
    ${block("안전대책", "shieldc", t.safetyMeasures)}
  </div>`;
}

/* ---------- v34 TBM 공식 회의록 카드 · 보완(관리자) ---------- */
function tbmRecordCardHtml(d) {
  const t = d && d.tbm; if (!t) return "";
  const dc = tbmDailyChecksOf(t);
  const time = (t.activityStart || t.activityEnd) ? `${esc(t.activityStart || "--:--")} ~ ${esc(t.activityEnd || "--:--")}` : "-";
  const hostSig = t.hostSignatureData ? `<img src="${esc(t.hostSignatureData)}" alt="활동주관 서명" class="kp-rec-sign">` : "";
  const photos = [];
  if (t.photo1Url) photos.push(`<a href="${esc(t.photo1Url)}" target="_blank" rel="noopener"><img src="${esc(t.photo1Url)}" alt="활동 사진 1" loading="lazy" decoding="async"><span>사진 1 · 촬영 ${esc(t.tbmDate || "")}</span></a>`);
  if (t.photo2Url) photos.push(`<a href="${esc(t.photo2Url)}" target="_blank" rel="noopener"><img src="${esc(t.photo2Url)}" alt="활동 사진 2" loading="lazy" decoding="async"><span>사진 2 · 촬영 ${esc(t.tbmDate || "")}</span></a>`);
  const kv = (label, val) => `<div><span>${esc(label)}</span><b>${esc(val || "-")}</b></div>`;
  return `<div class="card pad tbm-rec-card" id="tbmRecordCard">
    <div class="fp-sec-h">${icon("file", "sm")}TBM 회의록 <span class="v34-sub">공식 양식 별첨3-8</span></div>
    <div class="fp-kv tbm-rec-kv">
      ${kv("실시일자", tbmDateLabel(t.tbmDate))}${kv("활동시간", time)}
      ${kv("대상 Post", t.targetPost || t.zone || "-")}${kv("주기 구분", t.cycle || "-")}
      ${kv("활동주관", [t.hostOrg, t.hostPosition, t.hostName || t.createdByName].filter(Boolean).join(" · "))}${kv("촬영일자", fpDateLabel(t.tbmDate) || "-")}
    </div>
    ${hostSig ? `<div class="fp-sec" style="margin-top:8px"><div class="fp-sec-h">${icon("paperclip", "sm")}활동주관 서명</div><div class="fp-sign-box">${hostSig}</div></div>` : ""}
    <div class="fp-sec" style="margin-top:10px"><div class="fp-sec-h">${icon("alert", "sm")}잠재위험요인과 대책</div>
      <div class="fp-kv"><div><span>잠재위험요인</span><b style="white-space:pre-wrap">${esc(t.hazards || "-")}</b></div><div><span>대책</span><b style="white-space:pre-wrap">${esc(t.safetyMeasures || "-")}</b></div></div></div>
    <div class="fp-sec" style="margin-top:10px"><div class="fp-sec-h">${icon("shieldc", "sm")}중점위험요인과 대책</div>
      <div class="fp-kv"><div><span>중점위험요인</span><b style="white-space:pre-wrap">${esc(t.focusHazard || "-")}</b></div><div><span>대책</span><b style="white-space:pre-wrap">${esc(t.focusMeasure || "-")}</b></div></div></div>
    <div class="fp-sec" style="margin-top:10px"><div class="fp-sec-h">${icon("checkc", "sm")}Daily 점검사항</div>
      <div class="tbm-daily" style="margin-top:6px">${TBM_DAILY_LABELS.map(([k, lb]) => { const v = dc[k] || ""; return `<div class="tbm-daily-row"><span>${esc(lb)}</span>${badge(v === "Y" ? "Y" : v === "N" ? "N" : "미입력", v === "Y" ? "ok" : v === "N" ? "bad" : "neutral", true)}</div>`; }).join("")}</div></div>
    <div class="fp-sec" style="margin-top:10px"><div class="fp-sec-h">${icon("chat", "sm")}작업 전 · 후 메모</div>
      <div class="fp-kv"><div><span>작업 전 안전점검</span><b style="white-space:pre-wrap">${esc(t.preCheckNote || "-")}</b></div>
      <div><span>작업 후 결과</span><b style="white-space:pre-wrap">${esc(t.postResultNote || "-")}</b></div>
      <div><span>미참자 전달 · 숙지</span><b style="white-space:pre-wrap">${esc(t.absenteeNote || "-")}</b></div></div></div>
    ${photos.length ? `<div class="fp-sec" style="margin-top:10px"><div class="fp-sec-h">${icon("camera", "sm")}활동 사진 <span class="v34-sub">촬영일자 자동 표기 · ${esc(fpDateLabel(t.tbmDate))}</span></div><div class="tbm-rec-photos" style="margin-top:6px">${photos.join("")}</div></div>` : ""}
  </div>`;
}
function tbmEditFormHtml(d) {
  const t = d && d.tbm; if (!t) return "";
  const dc = tbmDailyChecksOf(t);
  return `<details class="card kp-acc tbm-edit-acc" id="tbmEditAcc">
    <summary class="kp-acc-h" style="list-style:none"><b>${icon("filter", "sm")}회의록 보완 (관리자)</b><span class="kp-acc-chev">${icon("chev", "sm")}</span></summary>
    <div class="kp-acc-b">
      <form id="tbmRecordForm" autocomplete="off" novalidate>
        <div class="fld-row">
          <div class="fld"><label for="tbmEditStart">활동 시작</label><input class="input" id="tbmEditStart" type="time" value="${esc(t.activityStart || "")}"></div>
          <div class="fld"><label for="tbmEditEnd">활동 종료</label><input class="input" id="tbmEditEnd" type="time" value="${esc(t.activityEnd || "")}"></div>
        </div>
        <div class="fld"><label for="tbmEditPost">대상 Post</label><input class="input" id="tbmEditPost" maxlength="120" value="${esc(t.targetPost || "")}"></div>
        <div class="fld"><label for="tbmEditFocusHazard">중점위험요인</label><textarea class="input" id="tbmEditFocusHazard" rows="2" maxlength="1000">${esc(t.focusHazard || "")}</textarea></div>
        <div class="fld"><label for="tbmEditFocusMeasure">중점위험요인 대책</label><textarea class="input" id="tbmEditFocusMeasure" rows="2" maxlength="1000">${esc(t.focusMeasure || "")}</textarea></div>
        <div class="fld"><label for="tbmEditPre">작업 전 안전점검 메모</label><textarea class="input" id="tbmEditPre" rows="2" maxlength="2000">${esc(t.preCheckNote || "")}</textarea></div>
        <div class="fld"><label for="tbmEditPostResult">작업 후 결과 메모</label><textarea class="input" id="tbmEditPostResult" rows="2" maxlength="2000">${esc(t.postResultNote || "")}</textarea></div>
        <div class="fld"><label for="tbmEditAbsentee">미참자 전달 · 숙지 여부</label><textarea class="input" id="tbmEditAbsentee" rows="2" maxlength="1000">${esc(t.absenteeNote || "")}</textarea></div>
        <div class="fld"><label>Daily 점검사항</label>
          <div class="tbm-daily" id="tbmEditDailyBox">${TBM_DAILY_LABELS.map(([k, lb]) => { const v = dc[k] === "N" ? "N" : "Y"; return `<div class="tbm-daily-row"><span>${esc(lb)}</span><div class="tbm-yn" role="group"><button type="button" class="${v === "Y" ? "on" : ""}" data-act="tbmEditDaily" data-k="${k}" data-v="Y" aria-pressed="${v === "Y"}">Y</button><button type="button" class="${v === "N" ? "on" : ""}" data-act="tbmEditDaily" data-k="${k}" data-v="N" aria-pressed="${v === "N"}">N</button></div></div>`; }).join("")}</div></div>
        <div class="fld"><label>활동 사진 추가 · 교체</label>
          <div class="kp-photo-grid">
            <div class="kp-photo-f"><span class="kp-photo-lb">사진 1 ${t.photo1AttachmentId ? "(등록됨)" : ""}</span><input class="ps-file-input" id="tbmEditPhoto1" type="file" accept="image/*,.heic,.heif"></div>
            <div class="kp-photo-f"><span class="kp-photo-lb">사진 2 ${t.photo2AttachmentId ? "(등록됨)" : ""}</span><input class="ps-file-input" id="tbmEditPhoto2" type="file" accept="image/*,.heic,.heif"></div>
          </div></div>
        <div class="fp-pad-card" id="tbmEditHostPadCard">
          <div class="fp-pad-lead">${icon("paperclip", "sm")} 활동주관 서명 (다시 서명하면 교체됩니다)</div>
          <div class="tbm-pad-wrap"><canvas class="tbm-pad" id="tbmEditHostPad" aria-label="활동주관 서명 패드"></canvas><span class="tbm-pad-line"></span><span class="tbm-pad-ph">여기에 서명</span></div>
          <div class="chips" style="margin-top:8px"><button type="button" class="btn ghost sm" data-act="tbmEditHostPadClear">${icon("refresh", "sm")}서명 지우기</button></div>
          <div class="form-msg" id="tbmEditHostPadMsg"></div>
        </div>
        <div class="form-msg" id="tbmRecordMsg" role="alert"></div>
        <div class="form-actions"><span class="f-hint">${badge("관리자 전용", "info", true)} 전달한 항목만 저장됩니다</span><button type="submit" class="btn solid sm" id="tbmRecordBtn">${icon("check", "sm")}회의록 저장</button></div>
      </form>
    </div>
  </details>`;
}
async function onTbmRecordSave() {
  if (TBM.recSaving) return;
  const d = TBM.detail; if (!d || !d.tbm) return;
  const val = id => (($("#" + id) && $("#" + id).value) || "").trim();
  const msg = $("#tbmRecordMsg"), btn = $("#tbmRecordBtn");
  const showErr = m => { if (msg) { msg.textContent = m; msg.classList.add("on"); } toast(m, "alert"); };
  if (msg) msg.classList.remove("on");
  const st = val("tbmEditStart"), en = val("tbmEditEnd");
  if (st && en && en < st) return showErr("활동 종료 시각은 시작 시각보다 늦어야 합니다.");
  const payload = {
    activityStart: st, activityEnd: en, targetPost: val("tbmEditPost"),
    focusHazard: val("tbmEditFocusHazard"), focusMeasure: val("tbmEditFocusMeasure"),
    preCheckNote: val("tbmEditPre"), postResultNote: val("tbmEditPostResult"), absenteeNote: val("tbmEditAbsentee")
  };
  const dc = {};
  TBM_DAILY_LABELS.forEach(([k]) => { const on = document.querySelector(`#tbmEditDailyBox [data-act="tbmEditDaily"][data-k="${k}"].on`); dc[k] = on ? (on.dataset.v || "Y") : "Y"; });
  payload.dailyChecks = dc;
  TBM.recSaving = true;
  if (btn) { btn.disabled = true; btn.textContent = "저장 중…"; }
  try {
    if (TBM.editHostPad && TBM.editHostPad.hasInk) { const sig = tbmPadDataUrlGeneric(TBM.editHostPad); if (sig) payload.hostSignatureData = sig; }
    for (const [id, key] of [["tbmEditPhoto1", "photo1AttachmentId"], ["tbmEditPhoto2", "photo2AttachmentId"]]) {
      const f = ($("#" + id) && $("#" + id).files || [])[0];
      if (f) payload[key] = await uploadPhotoFile(f);
    }
    const res = await api(`/api/tbm/${encodeURIComponent(d.tbm.id)}/record`, { method: "PATCH", body: payload });
    TBM.detail = res;
    toast("TBM 회의록을 저장했습니다", "check");
    paintTbmDetail();
  } catch (err) { showErr(err.message || "회의록을 저장하지 못했습니다."); }
  finally { TBM.recSaving = false; if (btn) { btn.disabled = false; btn.innerHTML = `${icon("check", "sm")}회의록 저장`; } }
}
function tbmSignedCardHtml(i) {
  const meta = [i.team, i.shift || i.part].filter(Boolean).join(" · ");
  return `<figure class="tbm-sign-card">
    <div class="tbm-sign-imgwrap">${i.signatureData ? `<img class="tbm-sign-img" src="${esc(i.signatureData)}" alt="${esc(i.name)} 자필 서명" loading="lazy" decoding="async">` : `<span class="tbm-sign-none">서명 이미지 없음</span>`}</div>
    <figcaption>
      <b>${esc(i.name)}</b>
      <span class="tbm-sign-sub">${esc([i.sabun, meta].filter(Boolean).join(" · "))}</span>
      <span class="tbm-sign-time mono">${icon("checkc", "sm")}${esc(i.signedLabel || "")} 서명</span>
    </figcaption>
  </figure>`;
}
// 현장(QR·링크) 외부 서명 카드 — 초대 직원 서명과 함께 표시한다.
function tbmGuestCardHtml(g) {
  return `<figure class="tbm-sign-card is-guest">
    <div class="tbm-sign-imgwrap">${g.signatureData ? `<img class="tbm-sign-img" src="${esc(g.signatureData)}" alt="${esc(g.name)} 현장 자필 서명" loading="lazy" decoding="async">` : `<span class="tbm-sign-none">서명 이미지 없음</span>`}</div>
    <figcaption>
      <b>${esc(g.name)} <span class="badge info plain tbm-guest-tag">${icon("qr", "sm")}현장</span></b>
      <span class="tbm-sign-sub">${esc([g.empNo, g.teamName].filter(Boolean).join(" · "))}</span>
      <span class="tbm-sign-time mono is-guest">${icon("qr", "sm")}${esc(g.signedLabel || "")} 현장 서명</span>
    </figcaption>
  </figure>`;
}
function tbmShareLink(code) {
  const origin = (typeof location !== "undefined" && location.origin && location.origin !== "null") ? location.origin : "";
  return `${origin}/tbm-sign/${encodeURIComponent(code)}`;
}
function tbmShareCardHtml(t) {
  if (!t || !t.shareCode) return "";
  const shareUrl = tbmShareLink(t.shareCode);
  const on = t.allowGuestSign !== false;
  return `<div class="tbm-share" id="tbmShareCard">
    <button type="button" class="tbm-share-qr" data-act="tbmQrOpen" data-id="${t.id}" data-code="${esc(t.shareCode)}" data-title="${esc(t.title)}" aria-label="공유 QR코드 크게 보기">
      <img src="/api/tbm/${encodeURIComponent(t.id)}/qr.svg?size=240" alt="TBM ${esc(t.shareCode)} 공유 QR코드" loading="lazy" decoding="async">
      <span class="tbm-share-zoom">${icon("qr", "sm")}크게 보기</span>
    </button>
    <div class="tbm-share-info">
      <div class="tbm-share-h"><b>QR · 링크 현장 서명</b>${on ? badge("허용 중", "ok", true) : badge("차단됨", "neutral", true)}</div>
      <span class="tbm-share-url" id="tbmShareUrl">${esc(shareUrl)}</span>
      <div class="tbm-share-btns">
        <button type="button" class="btn solid sm" data-act="tbmCopyLink" data-url="${esc(shareUrl)}" id="tbmCopyBtn">${icon("copy", "sm")}공유 링크 복사</button>
        <button type="button" class="btn ghost sm" data-act="tbmGuestToggle" data-id="${t.id}" data-allow="${on ? "0" : "1"}" id="tbmGuestToggleBtn">${on ? `${icon("lock", "sm")}외부 서명 차단` : `${icon("qr", "sm")}외부 서명 허용`}</button>
      </div>
      <span class="tbm-share-hint">${on ? "QR코드를 찍거나 링크를 받은 근무자는 로그인 없이 현장에서 성명·소속·사번과 자필 서명을 남길 수 있습니다." : "현재 외부(비로그인) 서명이 차단되어 있습니다. QR·링크 페이지도 닫힙니다."}</span>
    </div>
  </div>`;
}
function tbmAdminPanelHtml(d) {
  const t = d.tbm;
  const invites = d.invites || [];
  const guests = d.guestSignatures || [];
  const signed = invites.filter(i => i.signed);
  const unsigned = invites.filter(i => !i.signed);
  const p = d.progress || { total: invites.length + guests.length, signed: signed.length + guests.length, unsigned: unsigned.length, pct: 0, guestCount: guests.length };
  const csvHref = `/api/tbm/${encodeURIComponent(t.id)}/export.csv`;
  const totalSigned = signed.length + guests.length;
  const cntText = guests.length ? `서명 ${totalSigned}명 (초대 ${signed.length} · 현장 ${guests.length})` : `서명 ${signed.length}명`;
  const cards = signed.map(tbmSignedCardHtml).join("") + guests.map(tbmGuestCardHtml).join("");
  return `<div class="card tbm-admin" id="tbmAdminPanel">
    <div class="card-h">${icon("chart", "sm")}<h3>서명 현황</h3><span class="more">${badge(t.closed ? "마감" : "진행 중", t.closed ? "neutral" : "ok", true)}</span></div>
    <div class="card-b">
      ${tbmProgressHtml(p)}
      <div class="tbm-admin-actions">
        <button class="btn ghost sm" type="button" data-act="print" id="tbmPrintBtn">${icon("print", "sm")}회의록 · 서명부 인쇄 / PDF 저장</button>
        <a class="btn ghost sm" id="tbmDocxLink" href="/api/tbm/${encodeURIComponent(t.id)}/export.docx" download>${icon("file", "sm")}회의록 워드(.docx)</a>
        <a class="btn ghost sm" id="tbmCsvLink" href="${csvHref}" download>${icon("download", "sm")}엑셀(CSV) 받기</a>
        <button class="btn ${t.closed ? "solid" : "ghost"} sm" type="button" data-act="tbmStatus" data-id="${t.id}" data-status="${t.closed ? "open" : "closed"}" id="tbmStatusBtn">${t.closed ? "다시 열기" : "마감하기"}</button>
      </div>
      ${tbmShareCardHtml(t)}
    </div>
    <div class="card-h tbm-subh">${icon("checkc", "sm")}<h3>자필 서명부</h3><span class="more" id="tbmSignedCount">${esc(cntText)}</span></div>
    <div class="card-b">
      ${cards ? `<div class="tbm-sign-grid" id="tbmSignGrid">${cards}</div>` : `<div class="tbm-none">${icon("clock", "sm")}아직 자필 서명한 근무자가 없습니다.</div>`}
    </div>
    <div class="card-h tbm-subh">${icon("alert", "sm")}<h3>미서명자</h3><span class="more">${unsigned.length}명</span></div>
    <div class="card-b">
      ${unsigned.length ? `<div class="tbm-unsigned" id="tbmUnsigned">${unsigned.map(i => `<div class="tbm-u-row"><span class="tbm-u-av" aria-hidden="true">${esc((i.name || "?").slice(0, 1))}</span><span class="tbm-u-who"><b>${esc(i.name)}</b><span>${esc([i.sabun, i.team, i.shift || i.part].filter(Boolean).join(" · "))}</span></span><span class="badge warn plain">미서명</span></div>`).join("")}</div>` : `<div class="tbm-none is-ok">${icon("checkc", "sm")}모든 초대자가 서명을 완료했습니다.</div>`}
    </div>
  </div>`;
}
function tbmSignPadHtml(id) {
  return `<div class="card tbm-pad-card" id="tbmSignCard">
    <div class="card-h">${icon("file", "sm")}<h3>내 자필 서명</h3><span class="more">${badge("서명 대기", "warn", true)}</span></div>
    <div class="card-b">
      <p class="tbm-pad-lead">아래 서명 칸에 손가락으로 이름을 써 주세요. 내용을 확인했으면 <b>자필 서명 완료</b>를 눌러 주세요.</p>
      <div class="tbm-pad-wrap">
        <canvas id="tbmPad" class="tbm-pad" width="720" height="320" aria-label="자필 서명 패드"></canvas>
        <span class="tbm-pad-line" aria-hidden="true"></span>
        <span class="tbm-pad-ph" aria-hidden="true">여기에 서명</span>
      </div>
      <div class="form-msg" id="tbmSignMsg" role="alert"></div>
      <div class="form-actions">
        <button class="btn ghost sm" type="button" data-act="tbmPadClear" id="tbmPadClear">${icon("refresh", "sm")}지우기</button>
        <button class="btn solid" type="submit" form="tbmSignForm" id="tbmSignBtn">자필 서명 완료</button>
      </div>
      <form id="tbmSignForm" hidden></form>
    </div>
  </div>`;
}
function tbmSignedDoneHtml(inv) {
  return `<div class="card tbm-done-card" id="tbmSignedCard">
    <div class="card-h">${icon("checkc", "sm")}<h3>자필 서명 완료</h3><span class="more">${badge("제출됨", "ok", true)}</span></div>
    <div class="card-b">
      <div class="tbm-done-imgwrap">${inv && inv.signatureData ? `<img class="tbm-done-img" src="${esc(inv.signatureData)}" alt="내 자필 서명" decoding="async">` : `<span class="tbm-sign-none">서명 이미지 없음</span>`}</div>
      <p class="tbm-done-t">${icon("checkc", "sm")}<span><b>${esc((inv && inv.signedLabel) || "")}</b>에 자필 서명을 제출했습니다. 수정이 필요하면 관리자에게 문의해 주세요.</span></p>
    </div>
  </div>`;
}
function tbmClosedNoteHtml() {
  return `<div class="card tbm-closed-note">${icon("lock")}<b>마감된 TBM입니다</b><span>서명 기간이 끝나 더 이상 서명할 수 없습니다. 관리자에게 문의해 주세요.</span></div>`;
}
function tbmDetailHtml() {
  if (TBM.detailErr) return tbmDetailErrHtml();
  const d = TBM.detail;
  if (!d || !d.tbm) return tbmDetailLoadingHtml();
  const admin = !!d.isAdmin;
  const mine = admin ? d.myInvite : d.invite;
  let signSection = "";
  if (d.canSign) signSection = tbmSignPadHtml(d.tbm.id);
  else if (mine && mine.signed) signSection = tbmSignedDoneHtml(mine);
  else if (mine && !mine.signed && d.tbm.closed) signSection = tbmClosedNoteHtml();
  return `${tbmHeadCardHtml(d)}
    ${admin ? tbmAdminPanelHtml(d) : ""}
    ${tbmContentCardHtml(d)}
    ${tbmRecordCardHtml(d)}
    ${admin ? tbmEditFormHtml(d) : ""}
    ${signSection}`;
}
function tbmPrintHtml(d) {
  if (!d || !d.tbm || !d.isAdmin) return "";
  const t = d.tbm;
  const invites = d.invites || [];
  const guests = d.guestSignatures || [];
  const signedInv = invites.filter(i => i.signed).length;
  const signedAll = signedInv + guests.length;
  const escT = s => esc(s).replace(/\n/g, "<br>");
  const rows = invites.map((i, idx) => `<tr>
      <td class="tb-c">${idx + 1}</td>
      <td class="tb-c">초대</td>
      <td><b>${esc(i.name)}</b></td>
      <td class="mono">${esc(i.sabun)}</td>
      <td>${esc([i.team, i.shift || i.part].filter(Boolean).join(" / "))}</td>
      <td class="tb-sign">${i.signed && i.signatureData ? `<img src="${esc(i.signatureData)}" alt="${esc(i.name)} 서명" class="tbm-print-sign">` : `<span class="tbm-print-nosign">미서명</span>`}</td>
      <td class="mono tb-c">${i.signed ? esc(docStamp(i.signedAt) || i.signedLabel || "") : "—"}</td>
    </tr>`).join("")
    + guests.map((g, idx) => `<tr class="tbm-print-guest">
      <td class="tb-c">${invites.length + idx + 1}</td>
      <td class="tb-c">현장(QR)</td>
      <td><b>${esc(g.name)}</b></td>
      <td class="mono">${esc(g.empNo)}</td>
      <td>${esc(g.teamName || "")}</td>
      <td class="tb-sign">${g.signatureData ? `<img src="${esc(g.signatureData)}" alt="${esc(g.name)} 현장 서명" class="tbm-print-sign">` : `<span class="tbm-print-nosign">서명 이미지 없음</span>`}</td>
      <td class="mono tb-c">${g.signedAt ? esc(docStamp(g.signedAt) || g.signedLabel || "") : "—"}</td>
    </tr>`).join("");
  return `<div class="tbm-print">
    <h1 class="tbm-print-title">모바일 TBM 서명부</h1>
    <table class="tbm-print-meta">
      <colgroup><col style="width:16%"><col style="width:34%"><col style="width:16%"><col style="width:34%"></colgroup>
      <tbody>
        <tr><th>제목</th><td colspan="3">${esc(t.title)}</td></tr>
        <tr><th>일자</th><td>${esc(docDayW(t.tbmDate))}</td><th>구역</th><td>${esc(t.zone)}</td></tr>
        <tr><th>개설자</th><td>${esc(t.createdByName || "")}</td><th>서명 현황</th><td>서명 ${signedAll} / ${invites.length + guests.length}명 (초대 ${invites.length}명·현장 ${guests.length}명) · ${t.closed ? "마감" : "진행 중"}</td></tr>
      </tbody>
    </table>
    <div class="tbm-print-block"><h2>작업·근무 내용</h2><p>${escT(t.workContent)}</p></div>
    <div class="tbm-print-block"><h2>위험요인</h2><p>${escT(t.hazards)}</p></div>
    <div class="tbm-print-block"><h2>안전대책</h2><p>${escT(t.safetyMeasures)}</p></div>
    <h2 class="tbm-print-h2">참석·자필 서명</h2>
    <table class="tbm-print-table">
      <colgroup><col style="width:6%"><col style="width:8%"><col style="width:15%"><col style="width:18%"><col style="width:16%"><col style="width:18%"><col style="width:19%"></colgroup>
      <thead><tr><th>번호</th><th>구분</th><th>성명</th><th>사번</th><th>소속 / 근무조</th><th>자필 서명</th><th>서명시각</th></tr></thead>
      <tbody>${rows || `<tr><td colspan="7" class="tb-c">초대된 대상자가 없습니다.</td></tr>`}</tbody>
    </table>
    <p class="tbm-print-foot">휴먼TSS · HS2사업팀 — 모바일 TBM 자필 서명부</p>
  </div>`;
}
function paintTbmDetail() {
  const box = $("#tbmDetail");
  if (!box) return;
  box.innerHTML = tbmDetailHtml();
  try { enhanceFileInputs(box); } catch (e) {}   // v39: 회의록 보완 폼의 사진 추가·교체 UI
  const pw = $("#tbmPrintWrap");
  if (pw) pw.innerHTML = (TBM.detail && TBM.detail.isAdmin)
    ? (`<div class="bp-page">${tbmRecordPrintHtml(TBM.detail)}</div><div class="bp-page">${tbmPrintHtml(TBM.detail)}</div>`) : "";
  if ($("#tbmPad") && TBM.detail && TBM.detail.canSign) initTbmPad();
  const ep = $("#tbmEditHostPad");
  if (ep) tbmPadSetup(TBM.editHostPad || (TBM.editHostPad = { canvas: null, ctx: null, hasInk: false, drawing: false, lastX: 0, lastY: 0, cssW: 0, cssH: 0 }), ep, "#tbmEditHostPadCard .tbm-pad-ph", "#tbmEditHostPadMsg");
}
async function loadTbmDetail(id) {
  TBM.detailId = String(id);
  TBM.detailLoading = true; TBM.detailErr = ""; TBM.detailStatus = 0; TBM.detail = null;
  const box = $("#tbmDetail"); if (box) box.innerHTML = tbmDetailLoadingHtml();
  try {
    const res = await api(`/api/tbm/${encodeURIComponent(id)}`);
    if (TBM.detailId !== String(id)) return;
    TBM.detail = res;
  } catch (err) {
    if (TBM.detailId !== String(id)) return;
    TBM.detailErr = err.message || "TBM을 불러오지 못했습니다.";
    TBM.detailStatus = err.status || 0;
  } finally {
    if (TBM.detailId === String(id)) { TBM.detailLoading = false; paintTbmDetail(); }
  }
}
/* 자필 서명 패드 — canvas 2D. 터치(touch-action:none)와 마우스(pointer 이벤트) 모두 지원, 고해상도 DPI 대응.
   pad: 상태 객체, cv: <canvas>, phSel: '여기에 서명' 안내 선택자, msgSel: 오류 메시지 선택자 */
function tbmPadSetup(pad, cv, phSel, msgSel) {
  if (!cv || typeof cv.getContext !== "function") return;
  pad.canvas = cv; pad.hasInk = false; pad.drawing = false; pad.lastX = 0; pad.lastY = 0;
  const rect = cv.getBoundingClientRect ? cv.getBoundingClientRect() : { width: 360 };
  const cssW = Math.max(200, Math.round(rect.width || 360));
  const cssH = Math.round(cssW * 160 / 360);
  const dpr = Math.min(3, Math.max(1, window.devicePixelRatio || 1));
  cv.width = Math.round(cssW * dpr); cv.height = Math.round(cssH * dpr);
  if (cv.style) cv.style.height = cssH + "px";
  const ctx = cv.getContext("2d");
  if (!ctx) return;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.lineWidth = 2.8; ctx.lineCap = "round"; ctx.lineJoin = "round"; ctx.strokeStyle = "#0c1626";
  pad.ctx = ctx; pad.cssW = cssW; pad.cssH = cssH;
  const posOf = e => { const r = cv.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
  const markInk = () => {
    pad.hasInk = true;
    const ph = $(phSel); if (ph) ph.classList.add("off");
    if (msgSel) { const msg = $(msgSel); if (msg) msg.classList.remove("on"); }
  };
  const down = e => {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    if (e.preventDefault) e.preventDefault();
    pad.drawing = true;
    try { if (cv.setPointerCapture) cv.setPointerCapture(e.pointerId); } catch (err) { /* 무시 */ }
    const p = posOf(e); pad.lastX = p.x; pad.lastY = p.y;
    ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(p.x + 0.01, p.y + 0.01); ctx.stroke();
    markInk();
  };
  const move = e => {
    if (!pad.drawing) return;
    if (e.preventDefault) e.preventDefault();
    const p = posOf(e);
    ctx.beginPath(); ctx.moveTo(pad.lastX, pad.lastY); ctx.lineTo(p.x, p.y); ctx.stroke();
    pad.lastX = p.x; pad.lastY = p.y; markInk();
  };
  const up = () => { pad.drawing = false; };
  cv.addEventListener("pointerdown", down);
  cv.addEventListener("pointermove", move);
  cv.addEventListener("pointerup", up);
  cv.addEventListener("pointercancel", up);
  cv.addEventListener("pointerleave", up);
}
function tbmPadClearGeneric(pad, phSel, msgSel) {
  if (pad.ctx && pad.canvas) pad.ctx.clearRect(0, 0, pad.cssW, pad.cssH);
  pad.hasInk = false; pad.drawing = false;
  const ph = $(phSel); if (ph) ph.classList.remove("off");
  if (msgSel) { const msg = $(msgSel); if (msg) msg.classList.remove("on"); }
}
// 서명 캔버스 → 360×160 흰 배경 PNG DataURL (서버 200KB 제한 안의 콤팩트 크기)
function tbmPadDataUrlGeneric(pad) {
  const cv = pad.canvas;
  if (!cv || !pad.hasInk) return "";
  const out = document.createElement("canvas");
  out.width = 360; out.height = 160;
  const ctx = out.getContext("2d");
  if (!ctx) return "";
  ctx.fillStyle = "#ffffff"; ctx.fillRect(0, 0, 360, 160);
  ctx.drawImage(cv, 0, 0, cv.width, cv.height, 0, 0, 360, 160);
  return out.toDataURL("image/png");
}
function initTbmPad() {
  const cv = $("#tbmPad");
  if (!cv) return;
  tbmPadSetup(TBM.pad, cv, "#tbmSignCard .tbm-pad-ph", "#tbmSignMsg");
}
function clearTbmPad() {
  tbmPadClearGeneric(TBM.pad, "#tbmSignCard .tbm-pad-ph", "#tbmSignMsg");
}
function tbmPadDataUrl() { return tbmPadDataUrlGeneric(TBM.pad); }
async function onTbmSign() {
  const d = TBM.detail;
  if (!d || !d.tbm) return;
  const msg = $("#tbmSignMsg"), btn = $("#tbmSignBtn");
  const showErr = m => { if (msg) { msg.textContent = m; msg.classList.add("on"); } toast(m, "alert"); };
  if (msg) msg.classList.remove("on");
  if (!TBM.pad.hasInk) return showErr("서명 칸에 손가락으로 먼저 서명해 주세요.");
  const dataUrl = tbmPadDataUrl();
  if (!dataUrl) return showErr("서명을 인식하지 못했습니다. 다시 서명해 주세요.");
  if (btn && btn.disabled) return;
  if (btn) { btn.disabled = true; btn.textContent = "서명 제출 중…"; }
  try {
    await api(`/api/tbm/${encodeURIComponent(d.tbm.id)}/sign`, { method: "POST", body: { signatureData: dataUrl } });
    toast("자필 서명을 제출했습니다", "check");
    await loadTbmDetail(d.tbm.id);
    refreshBootstrap().catch(() => {});
  } catch (err) {
    showErr(err.message || "서명을 제출하지 못했습니다.");
    if (btn) { btn.disabled = false; btn.innerHTML = "자필 서명 완료"; }
  }
}
async function onTbmStatus(id, status) {
  if (!id || !status) return;
  const btn = $("#tbmStatusBtn"); if (btn) btn.disabled = true;
  try {
    await api(`/api/tbm/${encodeURIComponent(id)}/status`, { method: "PATCH", body: { status } });
    toast(status === "closed" ? "TBM을 마감했습니다" : "TBM을 다시 열었습니다", "check");
    await loadTbmDetail(id);
    if (TBM.loaded) loadTbmList();
  } catch (err) {
    toast(err.message || "상태를 바꾸지 못했습니다.", "alert");
    if (btn) btn.disabled = false;
  }
}
async function onTbmGuestToggle(id, allow) {
  if (!id) return;
  const btn = $("#tbmGuestToggleBtn"); if (btn) btn.disabled = true;
  try {
    await api(`/api/tbm/${encodeURIComponent(id)}/guest-sign`, { method: "PATCH", body: { allowGuestSign: !!allow } });
    toast(allow ? "QR · 링크 현장 서명을 허용했습니다" : "QR · 링크 현장 서명을 차단했습니다", allow ? "check" : "lock");
    await loadTbmDetail(id);
    if (TBM.loaded) loadTbmList();
  } catch (err) {
    toast(err.message || "외부 서명 설정을 바꾸지 못했습니다.", "alert");
    if (btn) btn.disabled = false;
  }
}
/* ---------- TBM 공유 QR 모달 · 링크 복사 ---------- */
function paintTbmQrModal() {
  const m = $("#tbmQrModal"); if (!m) return;
  const s = TBM.qrModal;
  if (!s) { m.hidden = true; m.innerHTML = ""; return; }
  const url = tbmShareLink(s.code);
  m.innerHTML = `<div class="modal-card qr-modal-card" role="dialog" aria-modal="true" aria-labelledby="tbmQrTitle">
    <div class="modal-h"><b id="tbmQrTitle">${icon("qr", "sm")}TBM 공유 QR코드</b>
      <button class="iconbtn" type="button" data-act="tbmQrClose" aria-label="닫기">${icon("x", "sm")}</button></div>
    <div class="modal-b">
      <p class="tbm-qr-name">${esc(s.title || "")}</p>
      <div class="tbm-qr-box"><img class="tbm-qr-big" src="/api/tbm/${encodeURIComponent(s.id)}/qr.svg?size=640" alt="TBM ${esc(s.code)} 공유 QR코드" decoding="async"></div>
      <p class="tbm-qr-hint">${icon("info", "sm")}<span>근무자에게 QR을 찍게 하거나 링크를 보내면 <b>로그인 없이</b> 소속·사번·성명과 자필 서명을 남깁니다.</span></p>
      <div class="tbm-share-link">
        <input class="input" id="tbmQrUrl" readonly value="${esc(url)}" aria-label="공유 링크">
        <button type="button" class="btn solid sm" data-act="tbmCopyLink" data-url="${esc(url)}" id="tbmQrCopy">${icon("copy", "sm")}공유 링크 복사</button>
      </div>
      <div class="tbm-qr-actions">
        <a class="btn ghost sm" href="${esc(url)}" target="_blank" rel="noopener">${icon("up-r", "sm")}서명 페이지 열기</a>
        <button type="button" class="btn ghost sm" data-act="tbmQrClose">닫기</button>
      </div>
    </div>
  </div>`;
  m.hidden = false;
}
function openTbmQrModal(id, code, title) {
  if (!id || !code) return;
  TBM.qrModal = { id: Number(id), code: String(code), title: title || "" };
  paintTbmQrModal();
}
function closeTbmQrModal() {
  if (!TBM.qrModal) return;
  TBM.qrModal = null;
  paintTbmQrModal();
}
async function copyToClipboard(text) {
  const v = String(text || "");
  if (!v) return false;
  try {
    if (typeof navigator !== "undefined" && navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(v);
      return true;
    }
  } catch (e) { /* 폴백으로 계속 */ }
  try {
    const ta = document.createElement("textarea");
    ta.value = v; ta.setAttribute("readonly", "");
    ta.style.position = "fixed"; ta.style.top = "-1000px"; ta.style.opacity = "0";
    document.body.appendChild(ta); ta.select();
    const ok = document.execCommand && document.execCommand("copy");
    document.body.removeChild(ta);
    return !!ok;
  } catch (e) { return false; }
}
async function onTbmCopyLink(url) {
  const link = url || (TBM.qrModal ? tbmShareLink(TBM.qrModal.code) : "");
  if (!link) return;
  const ok = await copyToClipboard(link);
  if (ok) { toast("공유 링크를 복사했습니다", "copy"); return; }
  const inp = $("#tbmQrUrl") || $("#tbmShareUrl");
  if (inp && inp.select) { inp.focus(); inp.select(); }
  toast("링크를 길게 눌러 복사해 주세요", "info");
}

/* ============================================================
   비로그인 현장(QR·링크) 자필 서명 — #/tbm/sign/:code · /tbm-sign/:code
   포털 로그인 화면으로 넘기지 않고 TBM 내용 + 소속·사번·성명 + 서명 패드를 바로 보여 준다.
   ============================================================ */
function guestSignCode(segs) {
  if (!segs || segs[0] !== "tbm" || segs[1] !== "sign" || !segs[2]) return "";
  const code = String(segs[2]).trim().toUpperCase();
  return /^[A-Z0-9]{4,16}$/.test(code) ? code : "";
}
function guestCodeFromPath() {
  try {
    const m = /^\/tbm-sign\/([A-Za-z0-9]{4,16})\/?$/.exec((typeof location !== "undefined" && location.pathname) || "");
    return m ? m[1].toUpperCase() : "";
  } catch (e) { return ""; }
}
function showGuestSign(code) {
  const g = TBM.guest;
  const lg = $("#login"), ap = $("#app"), pg = $("#privGate"), gs = $("#guestSign");
  if (lg) lg.hidden = true;
  if (ap) ap.hidden = true;
  if (pg) pg.hidden = true;
  if (gs) gs.hidden = false;
  stopLoginChrome();
  const fresh = g.code !== code || !g.state;
  if (fresh) {
    g.code = code; g.state = "loading"; g.data = null; g.signed = null; g.err = ""; g.errCode = ""; g.errStatus = 0;
    g.guestCount = 0; g.submitting = false; g.form = { teamName: "", empNo: "", name: "" };
    g.pad = { canvas: null, ctx: null, hasInk: false, drawing: false, lastX: 0, lastY: 0, cssW: 0, cssH: 0 };
    reloadGuestSign();
  } else {
    paintGuestSign();
  }
}
function hideGuestSign() {
  const gs = $("#guestSign"); if (gs) gs.hidden = true;
}
function reloadGuestSign() {
  const g = TBM.guest;
  const code = g.code; if (!code) return;
  g.state = "loading"; g.err = ""; g.errCode = ""; g.errStatus = 0; g.submitting = false;
  paintGuestSign();
  api(`/api/tbm/public/${encodeURIComponent(code)}`).then(res => {
    if (TBM.guest.code !== code) return;
    g.data = res.tbm || {};
    g.guestCount = Number(res.guestSignCount || 0);
    g.state = "ready";
    paintGuestSign();
  }).catch(err => {
    if (TBM.guest.code !== code) return;
    g.err = (err && err.message) || "TBM을 불러오지 못했습니다.";
    g.errCode = (err && err.code) || "";
    g.errStatus = (err && err.status) || 0;
    g.state = "err";
    paintGuestSign();
  });
}
function guestBlockHtml(label, iconName, text) {
  return `<div class="tbm-block">
      <div class="tbm-block-h">${icon(iconName, "sm")}<b>${esc(label)}</b></div>
      <p class="tbm-block-t">${esc(text || "")}</p>
    </div>`;
}
function pageGuestSignHtml() {
  const g = TBM.guest;
  const top = `<header class="gsign-top">
    <span class="gsign-mark" aria-hidden="true"><img src="/images/brand-htss-mark.webp" alt="" width="32" height="32" decoding="async"></span>
    <div class="gsign-brand"><b>휴먼TSS 시설·안전 포털</b><span>모바일 TBM 현장 서명</span></div>
    <span class="gsign-sec">${icon("shieldc", "sm")}로그인 없이 서명</span>
  </header>`;
  if (g.state === "loading" || !g.state) {
    return `${top}<div class="gsign-body"><div class="card empty">${icon("clock")}<b>TBM 내용을 불러오는 중입니다</b><span>잠시만 기다려 주세요.</span></div></div>`;
  }
  if (g.state === "err") {
    const c = g.errCode;
    const title = c === "NOT_FOUND" ? "TBM을 찾을 수 없습니다" : c === "GUEST_SIGN_DISABLED" ? "외부 서명이 허용되지 않은 TBM입니다" : "TBM을 불러오지 못했습니다";
    const body = c === "NOT_FOUND" ? "링크가 올바른지 확인하거나, 현장 담당자에게 새 링크·QR코드를 받아 주세요."
      : c === "GUEST_SIGN_DISABLED" ? "관리자가 QR·링크 현장 서명을 꺼 두었습니다. 현장 담당자에게 문의해 주세요."
        : (g.err || "잠시 후 다시 시도해 주세요.");
    return `${top}<div class="gsign-body"><div class="card empty gsign-err">${icon(c === "NOT_FOUND" ? "search" : (c === "GUEST_SIGN_DISABLED" ? "lock" : "alert"))}<b>${esc(title)}</b><span>${esc(body)}</span><div class="gsign-err-btns"><button type="button" class="btn ghost sm" data-act="tbmGuestRetry" id="tbmGuestRetry">${icon("refresh", "sm")}다시 불러오기</button></div></div></div>`;
  }
  const t = g.data || {};
  const closed = !!t.closed || t.status === "closed";
  const st = closed ? badge("마감", "neutral") : badge("진행 중", "ok");
  const headCard = `<div class="card tbm-head gsign-headcard">
    <div class="tbm-head-top">${st}<span class="tbm-zone">${icon("pin", "sm")}${esc(t.zone || "구역 미지정")}</span><span class="gsign-count">${icon("users", "sm")}현장 서명 <b>${Number(g.guestCount) || 0}</b>명</span></div>
    <h1 class="tbm-title">${esc(t.title || "")}</h1>
    <div class="tbm-head-meta"><span>${icon("cal", "sm")}${esc(tbmDateLabel(t.tbmDate))}</span></div>
  </div>`;
  const content = `<div class="card tbm-content gsign-content">
    ${guestBlockHtml("작업·근무 내용", "walk", t.workContent)}
    ${guestBlockHtml("위험요인", "alert", t.hazards)}
    ${guestBlockHtml("안전대책", "shieldc", t.safetyMeasures)}
  </div>`;
  const foot = `<p class="gsign-foot">${icon("shieldc", "sm")}입력한 소속·사번·성명과 자필 서명은 이 TBM 서명부에만 기록됩니다.</p>`;
  if (g.state === "done" && g.signed) {
    const s = g.signed;
    const sub = [s.teamName, s.empNo].filter(Boolean).join(" · ");
    return `${top}<div class="gsign-body" id="tbmGuestPage">
      ${headCard}
      <div class="card tbm-done-card gsign-done" id="tbmGuestDone">
        <div class="gsign-check" aria-hidden="true">${icon("checkc")}</div>
        <h2 class="gsign-done-h">자필 서명을 제출했습니다</h2>
        <p class="gsign-done-sub"><b>${esc(s.name || "")}</b> 님${sub ? ` <span>(${esc(sub)})</span>` : ""} · <span class="mono">${esc(s.signedLabel || "")}</span></p>
        ${s.signatureData ? `<div class="tbm-done-imgwrap gsign-signview"><img class="tbm-done-img" src="${esc(s.signatureData)}" alt="제출한 자필 서명" decoding="async"></div>` : ""}
        <p class="gsign-done-cnt">${icon("users", "sm")}지금까지 현장 서명 <b>${Number(g.guestCount) || 0}명</b> 참여</p>
        <button type="button" class="btn solid gsign-next" data-act="tbmGuestNext" id="tbmGuestNext">${icon("user", "sm")}다음 사람 서명하기</button>
      </div>
      ${foot}</div>`;
  }
  if (closed) {
    return `${top}<div class="gsign-body" id="tbmGuestPage">${headCard}${content}
      <div class="card tbm-closed-note">${icon("lock")}<b>마감된 TBM입니다</b><span>서명 기간이 끝나 더 이상 서명할 수 없습니다. 현장 담당자에게 문의해 주세요.</span></div>
      ${foot}</div>`;
  }
  const f = g.form || {};
  return `${top}<div class="gsign-body" id="tbmGuestPage">
    ${headCard}${content}
    <form class="card tbm-pad-card gsign-form" id="tbmGuestForm" autocomplete="off" novalidate>
      <div class="card-h">${icon("file", "sm")}<h3>현장 자필 서명</h3><span class="more">${badge("현장 서명", "info", true)}</span></div>
      <div class="card-b">
        <p class="tbm-pad-lead">내용을 확인했으면 <b>소속 · 사번 · 성명</b>을 적고, 아래 서명 칸에 손가락으로 이름을 써 주세요.</p>
        <div class="fld-row gsign-fields">
          <div class="fld"><label for="tbmGTeam">소속</label><input class="input" id="tbmGTeam" maxlength="60" placeholder="예: 협력사 · 시설보안" value="${esc(f.teamName || "")}" autocomplete="organization"></div>
          <div class="fld"><label for="tbmGEmp">사번</label><input class="input" id="tbmGEmp" maxlength="30" placeholder="예: 20261234" value="${esc(f.empNo || "")}" autocomplete="off"></div>
        </div>
        <div class="fld"><label for="tbmGName">성명</label><input class="input" id="tbmGName" maxlength="40" placeholder="이름" value="${esc(f.name || "")}" autocomplete="name"></div>
        <div class="tbm-pad-wrap gsign-padwrap">
          <canvas id="tbmGuestPad" class="tbm-pad" width="720" height="320" aria-label="자필 서명 패드"></canvas>
          <span class="tbm-pad-line" aria-hidden="true"></span>
          <span class="tbm-pad-ph" aria-hidden="true">여기에 서명</span>
        </div>
        <div class="form-msg" id="tbmGuestMsg" role="alert"></div>
        <div class="form-actions">
          <button class="btn ghost sm" type="button" data-act="tbmGuestPadClear" id="tbmGuestPadClear">${icon("refresh", "sm")}지우기</button>
          <button class="btn solid" type="submit" id="tbmGuestSubmit">자필 서명 제출</button>
        </div>
      </div>
    </form>
    ${foot}</div>`;
}
function initGuestPad() {
  const cv = $("#tbmGuestPad");
  if (!cv) return;
  tbmPadSetup(TBM.guest.pad, cv, "#tbmGuestForm .tbm-pad-ph", "#tbmGuestMsg");
}
function paintGuestSign() {
  const box = $("#guestSign"); if (!box) return;
  box.innerHTML = pageGuestSignHtml();
  const g = TBM.guest;
  if (g.state === "ready" && g.data && !(g.data.closed || g.data.status === "closed")) initGuestPad();
}
async function onGuestSign() {
  const g = TBM.guest;
  if (!g.data || g.submitting) return;
  const msg = $("#tbmGuestMsg"), btn = $("#tbmGuestSubmit");
  const val = id => (($("#" + id) && $("#" + id).value) || "").trim();
  const teamName = val("tbmGTeam"), empNo = val("tbmGEmp"), name = val("tbmGName");
  const showErr = m => { if (msg) { msg.textContent = m; msg.classList.add("on"); } toast(m, "alert"); };
  if (msg) msg.classList.remove("on");
  if (!teamName) return showErr("소속을 입력해 주세요.");
  if (!empNo) return showErr("사번을 입력해 주세요.");
  if (!name) return showErr("성명을 입력해 주세요.");
  if (!g.pad.hasInk) return showErr("서명 칸에 손가락으로 먼저 서명해 주세요.");
  const signatureData = tbmPadDataUrlGeneric(g.pad);
  if (!signatureData) return showErr("서명을 인식하지 못했습니다. 다시 서명해 주세요.");
  g.submitting = true;
  if (btn) { btn.disabled = true; btn.textContent = "서명 제출 중…"; }
  try {
    const res = await api(`/api/tbm/public/${encodeURIComponent(g.code)}/sign`, {
      method: "POST", body: { teamName, empNo, name, signatureData }
    });
    const gs = res.guestSignature || {};
    g.signed = { teamName, empNo, name, signatureData, signedLabel: (gs && gs.signedLabel) || res.signedLabel || "" };
    g.guestCount = Number(res.guestSignCount != null ? res.guestSignCount : (Number(g.guestCount) || 0) + 1);
    g.submitting = false;
    g.state = "done";
    g.form = { teamName: "", empNo: "", name: "" };
    paintGuestSign();
    if (typeof window !== "undefined" && window.scrollTo) window.scrollTo(0, 0);
    toast("자필 서명을 제출했습니다", "check");
  } catch (err) {
    g.submitting = false;
    if (err && (err.code === "TBM_CLOSED" || err.code === "GUEST_SIGN_DISABLED" || err.status === 404)) {
      toast(err.message || "서명할 수 없는 TBM입니다", "alert");
      reloadGuestSign();
      return;
    }
    if (btn) { btn.disabled = false; btn.innerHTML = "자필 서명 제출"; }
    showErr((err && err.message) || "서명을 제출하지 못했습니다.");
  }
}
function onGuestNext() {
  const g = TBM.guest;
  g.signed = null; g.form = { teamName: "", empNo: "", name: "" };
  g.pad = { canvas: null, ctx: null, hasInk: false, drawing: false, lastX: 0, lastY: 0, cssW: 0, cssH: 0 };
  reloadGuestSign();
  if (typeof window !== "undefined" && window.scrollTo) window.scrollTo(0, 0);
}
/* ---------- TBM 개설 (관리자) ---------- */
// 자주 쓰는 문구 단추 — 한 번 누르면 작업내용·위험요인·안전대책 칸에 들어간다
const TBM_PRESETS = {
  tbmWork: ["검색대 입출입 통제", "정문 차량 출입 통제", "방문자 안내 · 에스코트", "2인 1조 순찰", "야간 순찰 · 계단실 점검"],
  tbmHazards: ["방문자 차량·보행자 동선 겹침", "계단실 미끄럼 · 결빙", "야간 시야 불량", "비상구 · 방화셔터 장애물", "출입 대기 혼잡"],
  tbmMeasures: ["유도선 안쪽 보행 · 안전거리 유지", "2인 1조 순찰", "야간 순찰 · 계단실 미끄럼 방지", "비상구 · 방화셔터 점검", "안전 장구 착용 · 신호수 배치"]
};
function tbmPresetChipsHtml(target) {
  const list = TBM_PRESETS[target] || [];
  return `<div class="tbm-presets" role="group" aria-label="자주 쓰는 문구">
    <span class="tbm-presets-lb">자주 쓰는 문구</span>
    ${list.map(p => `<button type="button" class="tbm-chip" data-act="tbmPreset" data-target="${target}" data-text="${esc(p)}" aria-pressed="false">+ ${esc(p)}</button>`).join("")}
  </div>`;
}
function onTbmPreset(btn) {
  if (!btn) return;
  const target = btn.dataset.target || "";
  const text = btn.dataset.text || "";
  const ta = $("#" + target);
  if (!ta || !text) return;
  const cur = String(ta.value || "");
  let next;
  if (cur.includes(text)) {
    next = cur.replace(text, "").replace(/^\s*·\s*/, "").replace(/\s*·\s*$/, "").replace(/\s*·\s*·\s*/g, " · ").trim();
  } else {
    next = cur.trim() ? (cur.trim() + " · " + text) : text;
  }
  ta.value = next;
  const chips = $$(`.tbm-chip[data-target="${target}"]`);
  chips.forEach(c => {
    const on = next.includes(c.dataset.text || "");
    c.classList.toggle("on", on);
    c.setAttribute("aria-pressed", on ? "true" : "false");
  });
  const msg = $("#tbmMsg"); if (msg) msg.classList.remove("on");
}
function tbmTimeChipsHtml() {
  return TBM_TIME_PRESETS.map(p => `<button type="button" class="tbm-qchip" data-act="tbmTimePreset" data-key="${p.key}" data-start="${p.start}" data-end="${p.end}">${icon("clock", "sm")}${esc(p.label)}</button>`).join("") + `<button type="button" class="tbm-qchip" data-act="tbmTimePreset" data-key="custom" data-start="" data-end="">직접 입력</button>`;
}
function tbmCycleChipsHtml() {
  return TBM_CYCLE_PRESETS.map(c => `<button type="button" class="tbm-qchip" data-act="tbmCyclePreset" data-v="${esc(c)}">${esc(c)}</button>`).join("");
}
function tbmDailyHtml() {
  return `<div class="tbm-daily" id="tbmDailyBox">${TBM_DAILY_LABELS.map(([k, lb]) => `<div class="tbm-daily-row"><span>${esc(lb)}</span><div class="tbm-yn" role="group" aria-label="${esc(lb)}"><button type="button" class="on" data-act="tbmDaily" data-k="${k}" data-v="Y" aria-pressed="true">Y</button><button type="button" data-act="tbmDaily" data-k="${k}" data-v="N" aria-pressed="false">N</button></div></div>`).join("")}</div>`;
}
function pageTbmNew() {
  const u = AUTH.user || {};
  const org = [u.team, u.part].filter(Boolean).join(" > ");
  return `<div class="page">
    <button class="backbtn" type="button" data-act="go" data-to="#/tbm">${icon("chev-l", "sm")}모바일 TBM</button>
    <div class="pagehead compact">
      <div class="grow">
        <h2 class="ptitle">새 TBM 개설</h2>
        <p class="desc">공식 양식 별첨3-8 회의록 항목을 모바일에서 빠르게 채우고, 자필 서명을 받을 근무자를 선택합니다.</p>
      </div>
    </div>
    ${draftBarHtml("tbm")}
    <div id="tbmEnv">${workEnvHtml(true)}</div>
    <div id="tbmPicks"></div>
    <form class="card form-card" id="tbmForm" autocomplete="off" novalidate>
      <div class="fld"><label for="tbmTitle">제목</label>
        <input class="input" id="tbmTitle" maxlength="200" placeholder="예: 12/22 검색대 근무 전 안전점검 TBM"></div>
      <div class="fld-row">
        <div class="fld"><label for="tbmDate">실시일자</label>
          <input class="input" id="tbmDate" type="date" value="${tbmTodayStr()}"></div>
        <div class="fld"><label for="tbmZone">구역</label>
          <select class="select" id="tbmZone">${TBM.zones.map(z => `<option value="${esc(z)}">${esc(z)}</option>`).join("")}</select></div>
      </div>
      <div class="fld"><label for="tbmPost">대상 Post</label>
        <input class="input" id="tbmPost" maxlength="120" placeholder="예: 정문 검색대 (비우면 구역과 같게 저장)"></div>
      <div class="fld"><label>활동시간 <em>빠른 선택</em></label>
        <div class="tbm-timepair"><input class="input" id="tbmActivityStart" type="time" aria-label="활동 시작 시각"><span>~</span><input class="input" id="tbmActivityEnd" type="time" aria-label="활동 종료 시각"></div>
        <div class="tbm-quickrow" id="tbmTimeChips">${tbmTimeChipsHtml()}</div>
        <p class="tbm-helper">활동 가이드(’26.4.1 개정)의 주간 06:55~07:00, 야간 17:55~18:00을 한 번에 채울 수 있습니다.</p></div>
      <div class="fld"><label>주기 구분 <em>활동 가이드</em></label>
        <div class="tbm-quickrow" id="tbmCycleChips">${tbmCycleChipsHtml()}</div>
        <input type="hidden" id="tbmCycle" value=""></div>
      <div class="fld"><label for="tbmWork">주요작업 (작업·근무 내용)</label>
        <textarea class="input" id="tbmWork" rows="2" maxlength="1000" placeholder="예: 정문·검색대 출입통제, 방문객 안내, 정기 순찰"></textarea>
        ${tbmPresetChipsHtml("tbmWork")}</div>
      <div class="fld"><label for="tbmHazards">잠재위험요인</label>
        <textarea class="input" id="tbmHazards" rows="2" maxlength="1000" placeholder="예: 출입 차량과 보행자 동선 겹침 · 계단 결빙 · 야간 시야 불량"></textarea>
        ${tbmPresetChipsHtml("tbmHazards")}</div>
      <div class="fld"><label for="tbmMeasures">대책 <em>잠재위험요인</em></label>
        <textarea class="input" id="tbmMeasures" rows="2" maxlength="1000" placeholder="예: 유도선 안쪽 보행, 2인 1조 순찰, 미끄럼 방지 매트 확인"></textarea>
        ${tbmPresetChipsHtml("tbmMeasures")}</div>
      <div class="fld"><label for="tbmFocusHazard">중점위험요인 <em>선택</em></label>
        <textarea class="input" id="tbmFocusHazard" rows="2" maxlength="1000" placeholder="오늘 가장 중점적으로 관리할 위험요인"></textarea></div>
      <div class="fld"><label for="tbmFocusMeasure">대책 <em>중점위험요인</em></label>
        <textarea class="input" id="tbmFocusMeasure" rows="2" maxlength="1000" placeholder="중점위험요인에 대한 대책"></textarea></div>
      <div class="fld"><label>Daily 점검사항 <em>작업 전 확인</em></label>${tbmDailyHtml()}</div>
      <div class="fld"><label for="tbmPreCheck">작업 전 안전점검 메모</label>
        <textarea class="input" id="tbmPreCheck" rows="2" maxlength="2000" placeholder="위험요인 미조치 사항, TBM 내용 숙지 여부, 사고사례, Daily 점검사항 연계"></textarea></div>
      <div class="fld"><label for="tbmPostResult">작업 후 결과 메모 <em>작업 후 보완 가능</em></label>
        <textarea class="input" id="tbmPostResult" rows="2" maxlength="2000" placeholder="작업 후 특이사항·결과 (비워 두고 상세 화면에서 보완할 수 있습니다)"></textarea></div>
      <div class="fld"><label for="tbmAbsentee">미참자 전달 · 숙지 여부 메모</label>
        <textarea class="input" id="tbmAbsentee" rows="2" maxlength="1000" placeholder="예: 미참자 성명 · 회의록 전달 완료 · 숙지 확인"></textarea></div>
      <div class="fld"><label>활동주관 <em>계정에서 자동 채움</em></label>
        <div class="kp-account">
          <div class="kp-acc-i"><span>소속</span><b>${esc(org || "-")}</b></div>
          <div class="kp-acc-i"><span>직책</span><b>${esc(u.position || "-")}</b></div>
          <div class="kp-acc-i"><span>성명</span><b>${esc(u.name || "-")}</b></div>
          <div class="kp-acc-i"><span>사번</span><b>${esc(u.sabun || "-")}</b></div>
        </div>
        <div class="fp-pad-card" id="tbmHostPadCard" style="margin-top:8px">
          <div class="fp-pad-lead">${icon("paperclip", "sm")} 활동주관 서명 (선택) 아래 칸에 손가락으로 서명해 주세요.</div>
          <div class="tbm-pad-wrap">
            <canvas class="tbm-pad" id="tbmHostPad" aria-label="활동주관 자필 서명 패드"></canvas>
            <span class="tbm-pad-line"></span>
            <span class="tbm-pad-ph">여기에 서명</span>
          </div>
          <div class="chips" style="margin-top:8px"><button type="button" class="btn ghost sm" data-act="tbmHostPadClear">${icon("refresh", "sm")}서명 지우기</button></div>
          <div class="form-msg" id="tbmHostPadMsg"></div>
        </div></div>
      <div class="fld"><label>활동 사진 <em>1~2장 · 촬영일자 자동 표기</em></label>
        <div class="kp-photo-grid">
          <div class="kp-photo-f"><span class="kp-photo-lb">사진 1</span><input class="ps-file-input" id="tbmPhoto1" type="file" accept="image/*,.heic,.heif"></div>
          <div class="kp-photo-f"><span class="kp-photo-lb">사진 2</span><input class="ps-file-input" id="tbmPhoto2" type="file" accept="image/*,.heic,.heif"></div>
        </div></div>
      <details class="kp-acc" style="padding:0 0 0 0">
        <summary class="kp-acc-h" style="list-style:none;cursor:pointer"><b>${icon("building", "sm")} 조직 정보 (사업팀 · 그룹 · 부서명)</b><span class="kp-acc-chev">${icon("chev", "sm")}</span></summary>
        <div class="kp-acc-b">
          <div class="v34-grid2" style="gap:8px">
            <div class="fld"><label for="tbmBizTeam">사업팀</label><input class="input" id="tbmBizTeam" maxlength="80" value="${esc(u.team || "")}"></div>
            <div class="fld"><label for="tbmBizGroup">그룹</label><input class="input" id="tbmBizGroup" maxlength="80" value=""></div>
            <div class="fld"><label for="tbmBizDept">부서명</label><input class="input" id="tbmBizDept" maxlength="80" value="${esc(u.part || "")}"></div>
          </div>
        </div>
      </details>
      <label class="tbm-toggle-row" for="tbmAllowGuest">
        <span class="tbm-toggle-ic" aria-hidden="true">${icon("qr", "sm")}</span>
        <span class="tbm-toggle-txt"><b>QR · 링크 비로그인 서명 허용</b><span>현장에서 QR코드·링크로 로그인 없이 소속·사번·성명과 자필 서명을 받습니다. (기본 켜짐)</span></span>
        <input type="checkbox" id="tbmAllowGuest" class="tbm-switch"${TBM.allowGuest ? " checked" : ""}>
      </label>
      <fieldset class="tbm-invite-box">
        <legend>초대 대상자 <span class="tbm-inv-count" id="tbmInvCount">${tbmInvCountText()}</span></legend>
        <p class="tbm-helper">권장 참여 인원 4~10명, 최대 20명입니다. 초대한 근무자는 로그인 후 자필 서명합니다.</p>
        <div class="tbm-dept-box" id="tbmDeptBox">
          <div class="tbm-dept-head">
            <b>부서·파트별 한 번에 선택</b>
            <span>부서를 체크하면 해당 부서와 하위 파트 인원이 모두 선택·해제됩니다.</span>
          </div>
          <div class="tbm-dept-tree" id="tbmDeptTree" role="group" aria-label="부서별 초대 대상 선택">${tbmDeptTreeHtml()}</div>
        </div>
        <div class="tbm-inv-tools">
          <select class="select tbm-inv-sel" id="tbmFTeam" aria-label="소속 필터">${tbmFilterOptionsHtml("team")}</select>
          <select class="select tbm-inv-sel" id="tbmFShift" aria-label="근무조 필터">${tbmFilterOptionsHtml("shift")}</select>
          <input class="input tbm-inv-q" id="tbmFQ" type="search" placeholder="이름 · 사번 검색" aria-label="이름·사번 검색" value="${esc(TBM.inviteFilter.q || "")}">
        </div>
        <div class="tbm-inv-actions">
          <button type="button" class="btn ghost sm" data-act="tbmPickAll" id="tbmPickAllBtn">전체 선택</button>
          <button type="button" class="btn ghost sm" data-act="tbmPickClear" id="tbmPickClearBtn">전체 해제</button>
        </div>
        <div class="tbm-inv-list" id="tbmInvList" role="group" aria-label="초대 대상자 선택">${tbmInvListHtml()}</div>
      </fieldset>
      <div class="form-msg" id="tbmMsg" role="alert"></div>
      <div class="form-actions">
        <span class="f-hint">초대된 근무자만 이 TBM을 보고 자필 서명할 수 있습니다</span>
        <button class="btn solid" id="tbmSubmit" type="submit">${icon("check", "sm")}TBM 개설</button>
      </div>
    </form>
  </div>`;
}
function tbmFilterOptionsHtml(kind) {
  const c = TBM.candidates;
  const cur = TBM.inviteFilter[kind] || "all";
  if (kind === "team") {
    const teams = (c && c.teams) || [];
    return `<option value="all">소속 전체</option>` + teams.map(t => `<option value="${esc(t)}"${cur === t ? " selected" : ""}>${esc(t)}</option>`).join("");
  }
  const shifts = (c && c.shifts) || [];
  return `<option value="all">근무조 전체</option>` + shifts.map(t => `<option value="${esc(t)}"${cur === t ? " selected" : ""}>${esc(t)}</option>`).join("");
}
function tbmInvSelectedCount() { return Object.keys(TBM.inviteSel || {}).filter(k => TBM.inviteSel[k]).length; }
function tbmInvCountText() { return `${tbmInvSelectedCount()}명 선택`; }
function tbmInvFiltered() {
  const users = (TBM.candidates && TBM.candidates.users) || [];
  const f = TBM.inviteFilter || {};
  const q = String(f.q || "").trim().toLowerCase();
  return users.filter(u => {
    if (f.team && f.team !== "all" && (u.team || "") !== f.team) return false;
    if (f.shift && f.shift !== "all" && ((u.shift || u.part || "")) !== f.shift) return false;
    if (q && !(`${u.name} ${u.sabun} ${u.loginId} ${u.team} ${u.shift || ""}`.toLowerCase().includes(q))) return false;
    return true;
  });
}
function tbmInvRowHtml(u) {
  const sel = !!TBM.inviteSel[String(u.id)];
  const meta = [u.sabun, u.team, u.shift || u.part].filter(Boolean).join(" · ");
  return `<label class="tbm-inv-row${sel ? " is-sel" : ""}">
    <input type="checkbox" class="tbm-inv-check" data-tbm-uid="${u.id}" ${sel ? "checked" : ""}>
    <span class="tbm-inv-av" aria-hidden="true">${esc((u.name || "?").slice(0, 1))}</span>
    <span class="tbm-inv-who"><b>${esc(u.name)}</b><span>${esc(meta)}</span></span>
    ${u.role !== "user" ? `<span class="badge neutral plain">${esc(u.roleLabel || u.role)}</span>` : ""}
  </label>`;
}
function tbmInvListHtml() {
  if (TBM.candidatesErr) {
    return `<div class="tbm-inv-state">${icon("alert", "sm")}<span>${esc(TBM.candidatesErr)}</span><button type="button" class="btn ghost sm" data-act="tbmCandRetry">${icon("refresh", "sm")}다시 불러오기</button></div>`;
  }
  if (!TBM.candidates) return `<div class="tbm-inv-state">${icon("clock", "sm")}<span>${TBM.candidatesLoading ? "초대 대상자를 불러오는 중입니다…" : "초대 대상자를 불러오지 못했습니다."}</span></div>`;
  const rows = tbmInvFiltered();
  if (!rows.length) return `<div class="tbm-inv-state">${icon("search", "sm")}<span>조건에 맞는 근무자가 없습니다. 필터나 검색어를 바꿔 보세요.</span></div>`;
  return rows.map(tbmInvRowHtml).join("");
}
/* ---------- TBM 초대: 부서·파트별 일괄 선택 트리 ---------- */
function tbmDeptFind(tree, path) {
  for (const n of tree || []) {
    if (n.path === path) return n;
    const hit = tbmDeptFind(n.children, path);
    if (hit) return hit;
  }
  return null;
}
function tbmDeptCollectIds(node, acc) {
  for (const u of node.members || []) acc.push(Number(u.id));
  for (const c of node.children || []) tbmDeptCollectIds(c, acc);
  return acc;
}
function tbmDeptReady() { return !!(TBM.candidates && Array.isArray(TBM.candidates.org) && TBM.candidates.org.length); }
function tbmDeptInitState(tree) {
  TBM.deptCollapsed = {};
  (function mark(nodes) {
    for (const n of nodes) {
      const keepOpen = n.path === "HS2사업팀" || Number(n.count) > 0;
      if (!keepOpen) TBM.deptCollapsed[n.path] = true;
      mark(n.children || []);
    }
  })(tree || []);
  TBM.deptInit = true;
}
function tbmDeptRowHtml(node) {
  const ids = tbmDeptCollectIds(node, []);
  const selCount = ids.filter(id => TBM.inviteSel[String(id)]).length;
  const allSel = ids.length > 0 && selCount === ids.length;
  const someSel = selCount > 0 && !allSel;
  const hasKids = (node.children || []).length > 0;
  const collapsed = !!TBM.deptCollapsed[node.path];
  const kids = hasKids && !collapsed
    ? `<div class="tbm-dept-kids">${node.children.map(tbmDeptRowHtml).join("")}</div>` : "";
  const tog = hasKids
    ? `<button type="button" class="tbm-dept-tog" data-act="tbmDeptToggle" data-path="${esc(node.path)}" aria-expanded="${collapsed ? "false" : "true"}" aria-label="${esc(node.name)} ${collapsed ? "펼치기" : "접기"}">${icon(collapsed ? "folder-plus" : "folder-minus", "sm")}</button>`
    : `<span class="tbm-dept-leaf-ic" aria-hidden="true">${icon("folder", "sm")}</span>`;
  return `<div class="tbm-dept-node">
    <div class="tbm-dept-row${allSel ? " is-all" : someSel ? " is-part" : ""}">
      ${tog}
      <label class="tbm-dept-lab">
        <input type="checkbox" class="tbm-dept-check" data-tbm-dept="${esc(node.path)}" data-state="${allSel ? "all" : someSel ? "part" : "none"}"${allSel ? " checked" : ""}${ids.length === 0 ? " disabled" : ""}>
        <span class="tbm-dept-name">${esc(node.name)}</span>
        <span class="tbm-dept-n">${selCount ? `${selCount}/` : ""}${Number(node.count) || 0}</span>
      </label>
    </div>
    ${kids}
  </div>`;
}
function tbmDeptTreeHtml() {
  if (TBM.candidatesErr) return `<div class="tbm-inv-state">${icon("alert", "sm")}<span>${esc(TBM.candidatesErr)}</span></div>`;
  if (!TBM.candidates) return `<div class="tbm-inv-state">${icon("clock", "sm")}<span>${TBM.candidatesLoading ? "부서 정보를 불러오는 중입니다…" : "부서 정보를 불러오지 못했습니다."}</span></div>`;
  const tree = TBM.candidates.org || [];
  if (!tree.length) return "";
  return tree.map(tbmDeptRowHtml).join("");
}
function paintTbmDeptTree() {
  const box = $("#tbmDeptBox");
  if (box) box.hidden = !(tbmDeptReady() || TBM.candidatesErr || !TBM.candidates);
  const tree = $("#tbmDeptTree"); if (tree) tree.innerHTML = tbmDeptTreeHtml();
  tbmDeptPaintIndeterminate(tree || document);
}
function tbmDeptPaintIndeterminate(scope) {
  if (typeof document === "undefined" || !document.querySelectorAll) return;
  (scope || document).querySelectorAll(".tbm-dept-check").forEach(cb => {
    if (typeof HTMLInputElement !== "undefined" && cb instanceof HTMLInputElement) cb.indeterminate = cb.dataset.state === "part";
  });
}
/* v35 — 폴더 접기/펼치기 제자리 토글 (부서 트리 전체 innerHTML 재렌더 금지) */
function tbmDeptToggleInPlace(path) {
  if (!path) return;
  const tree = (TBM.candidates && TBM.candidates.org) || [];
  const node = tbmDeptFind(tree, path);
  if (!node) return;
  if (TBM.deptCollapsed[path]) delete TBM.deptCollapsed[path]; else TBM.deptCollapsed[path] = true;
  const collapsed = !!TBM.deptCollapsed[path];
  const btn = Array.from(document.querySelectorAll(".tbm-dept-tog")).find(b => b.dataset.path === path);
  if (!btn) return;
  const wrap = btn.closest ? btn.closest(".tbm-dept-node") : null;
  if (!wrap) return;
  let kids = null;
  for (const ch of Array.from(wrap.children)) if (ch.classList && ch.classList.contains("tbm-dept-kids")) { kids = ch; break; }
  const hasKids = (node.children || []).length > 0;
  if (!collapsed) {
    if (!kids && hasKids) {
      kids = document.createElement("div");
      kids.className = "tbm-dept-kids";
      kids.innerHTML = node.children.map(tbmDeptRowHtml).join("");
      wrap.appendChild(kids);
      tbmDeptPaintIndeterminate(kids);
    }
    if (kids) kids.hidden = false;
  } else if (kids) {
    kids.hidden = true;
  }
  btn.setAttribute("aria-expanded", collapsed ? "false" : "true");
  btn.setAttribute("aria-label", `${node.name} ${collapsed ? "펼치기" : "접기"}`);
  btn.innerHTML = icon(collapsed ? "folder-plus" : "folder-minus", "sm");
}
function tbmDeptSetChecked(path, on) {
  const tree = (TBM.candidates && TBM.candidates.org) || [];
  const node = tbmDeptFind(tree, path);
  if (!node) return 0;
  const ids = tbmDeptCollectIds(node, []);
  ids.forEach(id => { const k = String(id); if (on) TBM.inviteSel[k] = true; else delete TBM.inviteSel[k]; });
  paintTbmInvList();
  return ids.length;
}
function paintTbmInvList() {
  const list = $("#tbmInvList"); if (list) list.innerHTML = tbmInvListHtml();
  const cnt = $("#tbmInvCount"); if (cnt) cnt.textContent = tbmInvCountText();
  paintTbmDeptTree();
}
async function loadTbmCandidates() {
  if (TBM.candidates && !TBM.candidatesErr) { paintTbmInvList(); return; }
  TBM.candidatesLoading = true; TBM.candidatesErr = "";
  paintTbmInvList();
  try {
    const res = await api("/api/tbm/invitees");
    const orgTree = Array.isArray(res.org) ? res.org : [];
    TBM.candidates = { users: res.users || [], teams: res.teams || [], shifts: res.shifts || [], total: res.total || 0, org: orgTree };
    if (orgTree.length && !TBM.deptInit) tbmDeptInitState(orgTree);
  } catch (err) {
    TBM.candidatesErr = err.message || "초대 대상자를 불러오지 못했습니다.";
  } finally {
    TBM.candidatesLoading = false;
    const teamSel = $("#tbmFTeam"), shiftSel = $("#tbmFShift");
    if (teamSel) teamSel.innerHTML = tbmFilterOptionsHtml("team");
    if (shiftSel) shiftSel.innerHTML = tbmFilterOptionsHtml("shift");
    paintTbmInvList();
  }
}
function tbmFormErr(msg) {
  const el = $("#tbmMsg"); if (el) { el.textContent = msg; el.classList.add("on"); }
  toast(msg, "alert");
}
function tbmDailyValuesFromDom() {
  const out = {};
  TBM_DAILY_LABELS.forEach(([k]) => {
    const on = document.querySelector(`#tbmDailyBox [data-act="tbmDaily"][data-k="${k}"].on`);
    out[k] = on ? (on.dataset.v || "Y") : "Y";
  });
  return out;
}
/* 현장 의견 → TBM: 위험성평가 의견청취에 올라온 위험요인을 TBM 위험요인·대책 칸에 넣는다. */
async function tbmFillFromRisk(id) {
  try {
    const o = (await api("/api/risk-opinions/" + encodeURIComponent(id))).opinion;
    if (!o || !$("#tbmForm")) return;
    const z = $("#tbmZone"), t = $("#tbmTitle"), d = nowParts();
    if (z && Array.from(z.options).some(x => x.value === o.zone)) z.value = o.zone;
    if (t && !t.value.trim()) t.value = `${d.mo}/${d.d} ${o.zone || "현장"} 위험요인 공유 TBM`;
    const a = appendLine("#tbmHazards", o.hazard), b = appendLine("#tbmMeasures", o.actionResult || o.opinion);
    draftTouch("tbm");
    toast(a || b ? "위험요인 의견을 TBM 내용에 넣었습니다" : "이미 들어 있는 내용입니다", "check");
  } catch (e) { toast(e.message, "alert"); }
}
async function loadTbmRiskPicks() {
  try {
    const list = ((await api("/api/risk-opinions")).opinions || []).slice(0, 5), box = $("#tbmPicks");
    if (!box || !list.length) return;
    box.innerHTML = `<details class="fold is-card"><summary>최근 위험요인 의견에서 넣기 <span>${list.length}</span>${icon("chev", "sm")}</summary>
      <div class="ib-list">${list.map(o => `<div class="ib-row is-static"><span class="ib-b"><b>${esc(o.hazard)}</b><span>${esc([o.zone, `위험 ${o.levelLabel || ""}`, o.statusLabel].filter(Boolean).join(", "))}</span></span><button class="btn ghost sm" type="button" data-act="tbmFromRisk" data-id="${o.id}">넣기</button></div>`).join("")}</div></details>`;
  } catch (e) { /* 없어도 TBM 개설에는 지장이 없다 */ }
}
/* 임시저장을 불러온 뒤 빠른 선택 버튼의 표시를 값에 맞춘다. */
function syncTbmChips() {
  const val = id => ($("#" + id) && $("#" + id).value) || "";
  $$("#tbmTimeChips .tbm-qchip").forEach(b => b.classList.toggle("on", !!b.dataset.start && b.dataset.start === val("tbmActivityStart") && b.dataset.end === val("tbmActivityEnd")));
  $$("#tbmCycleChips .tbm-qchip").forEach(b => b.classList.toggle("on", !!val("tbmCycle") && b.dataset.v === val("tbmCycle")));
}
async function onTbmCreate() {
  if (TBM.creating) return;
  const val = id => (($("#" + id) && $("#" + id).value) || "").trim();
  const msg = $("#tbmMsg"); if (msg) msg.classList.remove("on");
  const agEl = $("#tbmAllowGuest");
  const allowGuestSign = agEl && typeof agEl.checked === "boolean" ? agEl.checked : TBM.allowGuest !== false;
  const payload = {
    title: val("tbmTitle"), tbmDate: val("tbmDate"), zone: val("tbmZone"),
    workContent: val("tbmWork"), hazards: val("tbmHazards"), safetyMeasures: val("tbmMeasures"),
    allowGuestSign,
    inviteUserIds: Object.keys(TBM.inviteSel || {}).filter(k => TBM.inviteSel[k]).map(Number),
    activityStart: val("tbmActivityStart"), activityEnd: val("tbmActivityEnd"),
    targetPost: val("tbmPost"), cycle: val("tbmCycle"),
    bizTeam: val("tbmBizTeam"), bizGroup: val("tbmBizGroup"), bizDept: val("tbmBizDept"),
    focusHazard: val("tbmFocusHazard"), focusMeasure: val("tbmFocusMeasure"),
    preCheckNote: val("tbmPreCheck"), postResultNote: val("tbmPostResult"), absenteeNote: val("tbmAbsentee"),
    dailyChecks: tbmDailyValuesFromDom()
  };
  if (!payload.title) return tbmFormErr("TBM 제목을 입력해 주세요.");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(payload.tbmDate)) return tbmFormErr("날짜를 선택해 주세요.");
  if (!payload.workContent) return tbmFormErr("작업·근무 내용을 입력해 주세요.");
  if (!payload.hazards) return tbmFormErr("잠재위험요인을 입력해 주세요.");
  if (!payload.safetyMeasures) return tbmFormErr("잠재위험요인 대책을 입력해 주세요.");
  if (!payload.inviteUserIds.length) return tbmFormErr("초대 대상자를 한 명 이상 선택해 주세요.");
  if (payload.activityStart && payload.activityEnd && payload.activityEnd < payload.activityStart) return tbmFormErr("활동 종료 시각은 시작 시각보다 늦어야 합니다.");
  const btn = $("#tbmSubmit");
  TBM.creating = true;
  if (btn) { btn.disabled = true; btn.textContent = "개설 중…"; }
  try {
    if (TBM.hostPad && TBM.hostPad.hasInk) { const sig = tbmPadDataUrlGeneric(TBM.hostPad); if (sig) payload.hostSignatureData = sig; }
    for (const [id, key] of [["tbmPhoto1", "photo1AttachmentId"], ["tbmPhoto2", "photo2AttachmentId"]]) {
      const f = ($("#" + id) && $("#" + id).files || [])[0];
      if (f) payload[key] = await uploadPhotoFile(f);
    }
    const res = await api("/api/tbm", { method: "POST", body: payload });
    TBM.inviteSel = {}; TBM.inviteFilter = { team: "all", shift: "all", q: "" };
    TBM.deptCollapsed = {}; TBM.deptInit = false;
    if (TBM.hostPad) { tbmPadClearGeneric(TBM.hostPad, "#tbmHostPadCard .tbm-pad-ph", "#tbmHostPadMsg"); }
    TBM.detail = res; TBM.detailId = String(res.tbm.id); TBM.detailErr = "";
    TBM.loaded = false;
    draftClear("tbm");
    toast("TBM을 개설했습니다. 초대한 근무자에게 서명 대기가 표시됩니다", "check");
    go(`#/tbm/p/${res.tbm.id}`);
    refreshBootstrap().catch(() => {});
  } catch (err) {
    tbmFormErr(err.message || "TBM을 개설하지 못했습니다.");
    if (btn) { btn.disabled = false; btn.innerHTML = `${icon("check", "sm")}TBM 개설`; }
  } finally {
    TBM.creating = false;
    if (btn && btn.disabled) { btn.disabled = false; btn.innerHTML = `${icon("check", "sm")}TBM 개설`; }
  }
}
function mailCardHtml() {
  const configured = MAIL.configured;
  const stateTxt = !MAIL.loaded ? "확인 중…" : configured ? "연결됨" : "미설정";
  const stateCls = !MAIL.loaded ? "neutral" : configured ? "ok" : "warn";
  const currentTo = mailCurrentTo();
  const canEdit = isAdmin();
  const shownTo = canEdit ? currentTo : (MAIL.loaded ? maskEmail(currentTo) : "확인 중…");
  const hint = !MAIL.loaded ? "받는 주소를 불러오는 중…"
    : MAIL.toSource === "db" ? "이 주소로 사진과 내용을 발송합니다."
      : `기본 주소(${MAIL.fallbackTo || MAIL.defaultReportEmail})로 발송합니다.`;
  return `<div class="card me-card" id="mailCard">
    <div class="card-h">${icon("mail", "sm")}<h3>사진·내용 자동 메일 발송</h3><span class="more">${badge(stateTxt, stateCls, true)}</span></div>
    <div class="card-b me-rows">
      <div class="me-row"><span>발송 상태</span><b>${esc(!MAIL.loaded ? "확인 중…" : configured ? "연결됨 · 바로 발송됩니다" : "미설정 · 기록만 저장됩니다")}</b></div>
      ${canEdit ? `<div class="me-row"><span>발송 방식</span><b>${esc(MAIL.providerLabel || "HTTPS 메일 API")}</b></div>
      <div class="me-row"><span>보내는 주소</span><b>${esc(MAIL.from || "-")}</b></div>` : ""}
      <div class="me-row"><span>받는 주소</span><b id="mailToNow">${esc(shownTo)}</b></div>
    </div>
    ${canEdit ? `<div class="card-b mail-edit">
      <form id="mailToForm" class="mail-to-form" autocomplete="off" novalidate>
        <label for="mailToInput">받는 이메일 주소 변경</label>
        <div class="mail-to-row">
          <input class="input" id="mailToInput" type="email" inputmode="email" maxlength="254" placeholder="이메일 주소 (예: name@company.com)" value="${esc(MAIL.loaded ? currentTo : "")}">
          <button class="btn solid sm" id="mailToBtn" type="submit">저장</button>
        </div>
        <div class="mail-to-hint" id="mailToHint">${esc(hint)}</div>
        <div class="form-msg" id="mailToMsg"></div>
      </form>
    </div>` : `<div class="card-b mail-edit"><div class="mail-to-hint mail-lock">${icon("lock", "sm")} 받는 이메일 주소는 관리자만 변경할 수 있습니다.</div></div>`}
    ${configured ? "" : `<div class="card-b" style="padding-top:0"><div class="mail-warn">
      <b>아직 메일이 설정되지 않았습니다.</b> 기록은 저장되고 메일만 나가지 않습니다.${canEdit ? " 서버 설정에 <code>BREVO_API_KEY</code>와 <code>MAIL_FROM</code>을 넣으면 바로 켜집니다." : ""}
    </div></div>`}
    ${canEdit ? `<div class="card-b" style="padding-top:0">
      <button class="btn ghost" type="button" data-act="mailTest" id="mailTestBtn">${icon("mail", "sm")}테스트 메일 보내기</button>
    </div>` : ""}
  </div>`;
}
async function onMailRecipientSave() {
  const input = $("#mailToInput"), btn = $("#mailToBtn"), msg = $("#mailToMsg");
  const email = ((input && input.value) || "").trim();
  const showErr = m => { if (msg) { msg.textContent = m; msg.classList.add("on"); } toast(m, "alert"); };
  if (msg) msg.classList.remove("on");
  if (!email) return showErr("받는 이메일 주소를 입력해 주세요.");
  if (!/^[^\s@<>",;]+@[^\s@<>",;]+\.[A-Za-z]{2,}$/.test(email)) return showErr("이메일 주소 형식이 올바르지 않습니다. 예: name@example.com");
  if (btn) { btn.disabled = true; btn.textContent = "저장 중…"; }
  try {
    const res = await api("/api/mail/recipient", { method: "PUT", body: { email } });
    MAIL.to = res.to || email;
    MAIL.toSource = res.toSource || "db";
    await loadMailStatus(true);
    toast(res.message || `받는 이메일 주소를 ${email}로 저장했습니다`, "check");
    const { segs } = parseHash();
    if (segs[0] === "me") { const v = $("#view"); if (v) v.innerHTML = pageMe(); }
  } catch (err) {
    showErr(err.message || "받는 이메일 주소를 저장하지 못했습니다.");
    if (btn) { btn.disabled = false; btn.textContent = "저장"; }
  }
}
function pwChangeCardHtml() {
  const must = !!(AUTH.user && AUTH.user.mustChangePassword);
  return `<div class="card me-card" id="pwCard">
    <div class="card-h">${icon("lock", "sm")}<h3>비밀번호 변경</h3>${must ? `<span class="more">${badge("초기 비밀번호 사용 중", "warn", true)}</span>` : ""}</div>
    <div class="card-b">
      <form id="pwChangeForm" class="pw-form" autocomplete="off" novalidate>
        <div class="fld"><label for="pwCur">현재 비밀번호</label><input class="input" id="pwCur" type="password" autocomplete="current-password" placeholder="지금 쓰는 비밀번호"></div>
        <div class="fld-row">
          <div class="fld"><label for="pwNew">새 비밀번호 (4자 이상)</label><input class="input" id="pwNew" type="password" autocomplete="new-password" placeholder="새 비밀번호"></div>
          <div class="fld"><label for="pwNew2">새 비밀번호 확인</label><input class="input" id="pwNew2" type="password" autocomplete="new-password" placeholder="한 번 더 입력"></div>
        </div>
        <div class="form-msg" id="pwMsg"></div>
        <div class="form-actions"><span class="f-hint">${icon("shieldc", "sm")} 사번(초기 비밀번호)은 새 비밀번호로 쓸 수 없습니다.</span>
          <button class="btn solid" id="pwBtn" type="submit">${icon("lock", "sm")}비밀번호 변경</button></div>
      </form>
    </div>
  </div>`;
}
async function onPasswordChange() {
  const cur = ($("#pwCur") && $("#pwCur").value) || "";
  const nw = ($("#pwNew") && $("#pwNew").value) || "";
  const nw2 = ($("#pwNew2") && $("#pwNew2").value) || "";
  const msg = $("#pwMsg"), btn = $("#pwBtn");
  const showErr = m => { if (msg) { msg.textContent = m; msg.classList.add("on"); } toast(m, "alert"); };
  if (msg) msg.classList.remove("on");
  if (!cur || !nw) return showErr("현재 비밀번호와 새 비밀번호를 모두 입력해 주세요.");
  if (nw.length < 4) return showErr("새 비밀번호는 4자 이상이어야 합니다.");
  if (nw !== nw2) return showErr("새 비밀번호 확인이 일치하지 않습니다.");
  if (nw === cur) return showErr("현재 비밀번호와 다른 비밀번호를 입력해 주세요.");
  if (btn) { btn.disabled = true; btn.textContent = "변경 중…"; }
  try {
    const res = await api("/api/me/password", { method: "POST", body: { currentPassword: cur, newPassword: nw } });
    if (AUTH.user) {
      AUTH.user.mustChangePassword = false;
      if (res.user) AUTH.user = Object.assign({}, AUTH.user, res.user);
    }
    updatePwBanner();
    toast("비밀번호를 변경했습니다. 다음 로그인부터 새 비밀번호를 사용하세요.", "check");
    const { segs } = parseHash();
    if (segs[0] === "me") { const v = $("#view"); if (v) v.innerHTML = pageMe(); }
  } catch (err) {
    showErr(err.message || "비밀번호를 변경하지 못했습니다.");
  } finally {
    if (btn) { btn.disabled = false; btn.innerHTML = `${icon("lock", "sm")}비밀번호 변경`; }
  }
}
function themeCardHtml() {
  const pref = state.themePref || "system";
  const opt = (v, ic, lb) => `<label class="theme-opt${pref === v ? " on" : ""}"><input type="radio" name="themePref" value="${v}" data-act="themeSet"${pref === v ? " checked" : ""}><span class="theme-opt-ic" aria-hidden="true">${icon(ic, "lg")}</span><span class="theme-opt-lb">${lb}</span></label>`;
  return `<div class="card me-card" id="themeCard">
    <div class="card-h">${icon("moon", "sm")}<h3>화면 테마</h3></div>
    <div class="card-b">
      <div class="theme-seg" role="radiogroup" aria-label="화면 테마">${opt("system", "auto", "시스템")}${opt("light", "sun", "라이트")}${opt("dark", "moon", "다크")}</div>
      <p class="theme-note">${pref === "system" ? "기기의 다크 모드 설정에 따라 자동으로 바뀝니다." : (pref === "dark" ? "어두운 화면을 항상 사용합니다." : "밝은 화면을 항상 사용합니다.")}</p>
    </div>
  </div>`;
}
function pageMe() {
  const u = AUTH.user || {};
  const rows = [
    ["이름", u.name || "-"], ["아이디", u.loginId || "-"], ["사번", u.sabun || "-"],
    ["권한", ROLE_LABEL[u.role] || u.role || "-"],
    ["소속 / 직책", [u.team, u.part, u.shift, u.position].filter(Boolean).join(" · ") || "-"],
    ["내 기기", myDeviceLabel()]
  ];
  const must = !!u.mustChangePassword;   // 초기 비밀번호를 쓰는 동안에는 비밀번호 변경을 맨 위에 둔다
  return `<div class="page">
    <div class="pagehead compact"><div class="grow">      <h2 class="ptitle">내 계정·설정</h2><p class="desc">계정 정보와 화면 테마, 앱 설치, 메일 설정입니다.</p></div></div>
    ${must ? pwChangeCardHtml() : ""}
    <div class="card me-card">
      <div class="card-b me-top"><span class="me-av">${esc((u.name || "?").slice(0, 1))}</span><div><b>${esc(u.name || "-")}</b><span>${esc(ROLE_LABEL[u.role] || u.role || "")}, ${esc(CFG.site)}</span></div><button class="btn ghost sm me-out" type="button" data-act="logout">${icon("out", "sm")}로그아웃</button></div>
      <div class="card-b me-rows">${rows.map(([k, v]) => `<div class="me-row"><span>${esc(k)}</span><b>${esc(String(v))}</b></div>`).join("")}</div>
    </div>
    ${fontCardHtml()}
    ${themeCardHtml()}
    ${must ? "" : pwChangeCardHtml()}
    ${installGuideCardHtml()}
    ${feedbackCardHtml()}
    ${mailCardHtml()}
    ${isAdmin() ? `<div class="card me-card"><div class="card-b me-admin-links"><a class="me-link" href="#/admin/overview"><span class="me-link-ic" aria-hidden="true">${icon("chart")}</span><span class="me-link-b"><b>운영 현황·활동 이력</b><span>가입·저장소 사용량 · 활동 이력 CSV</span></span>${icon("chev", "sm")}</a><a class="me-link" href="#/admin/users"><span class="me-link-ic" aria-hidden="true">${icon("users")}</span><span class="me-link-b"><b>계정·직원 관리</b><span>엑셀 일괄 등록 · 권한 · 비밀번호 초기화</span></span>${icon("chev", "sm")}</a></div></div>` : ""}
    <div class="ver-foot"><span class="ver-foot-t">휴먼TSS 시설·안전 포털</span><a class="ver-badge" href="#/changelog" data-act="go" data-to="#/changelog" aria-label="업데이트 이력 ver.1">ver.1</a></div>
  </div>`;
}

/* ---------- 관리자: 계정·직원 관리 (#/admin/users) ---------- */
function adminSummaryHtml() {
  const sm = ADMIN_USERS.summary || {};
  return [
    badge(`전체 ${Number(sm.total || 0).toLocaleString()}명`, "neutral"),
    badge(`활성 ${Number(sm.active || 0).toLocaleString()}명`, "ok"),
    badge(`비활성 ${Number(sm.inactive || 0).toLocaleString()}명`, sm.inactive ? "bad" : "neutral"),
    badge(`초기 비밀번호 미변경 ${Number(sm.mustChange || 0).toLocaleString()}명`, sm.mustChange ? "warn" : "neutral"),
    badge(`관리자 ${Number(sm.admins || 0).toLocaleString()}명`, "info")
  ].join("");
}
function adminTeamOptionsHtml() {
  const teams = ((ADMIN_USERS.summary && ADMIN_USERS.summary.teams) || []);
  const cur = ADMIN_USERS.team || "";
  return `<option value="">전체 팀</option>` + teams.map(t => `<option value="${esc(t.name)}"${t.name === cur ? " selected" : ""}>${esc(t.name)} (${Number(t.count || 0)}명)</option>`).join("");
}
function adminFilterOptionsHtml() {
  const list = [["all", "전체 상태"], ["active", "활성만"], ["inactive", "비활성만"], ["mustChange", "초기 비밀번호 미변경"], ["admin", "관리자만"]];
  return list.map(([v, l]) => `<option value="${v}"${ADMIN_USERS.filter === v ? " selected" : ""}>${l}</option>`).join("");
}
function adminImportResHtml() {
  const r = ADMIN_USERS.importRes;
  if (!r) return "";
  if (r.error) return esc(r.error);
  const parts = [
    `파일 <b>${esc(r.filename || "")}</b> · 읽은 행 ${Number(r.rows || 0).toLocaleString()}`,
    `신규 생성 <b>${Number(r.created || 0).toLocaleString()}명</b>`,
    `정보 업데이트 <b>${Number(r.updated || 0).toLocaleString()}명</b>`,
    `건너뜀 ${Number(r.skipped || 0).toLocaleString()}명`,
    `형식 오류 ${Number(r.invalid || 0).toLocaleString()}행`
  ];
  let html = `<div>${parts.join(" · ")}</div>`;
  if (r.skippedList && r.skippedList.length) {
    html += `<div class="ai-hint">건너뜀 예시: ${r.skippedList.slice(0, 5).map(x => `${esc(x.name || "")}(${esc(x.sabun || "")}) ${esc(x.reason || "")}`).join(" / ")}${r.skipped > 5 ? " …" : ""}</div>`;
  }
  if (r.invalidList && r.invalidList.length) {
    html += `<div class="ai-hint">오류 행 예시: ${r.invalidList.slice(0, 5).map(x => `${Number(x.row || 0)}행 ${esc(x.reason || "")}`).join(" / ")}</div>`;
  }
  if (r.created) {
    html += `<div class="ai-hint">신규 계정은 <b>아이디·초기 비밀번호 = 사번</b>으로 만들어집니다.</div>`;
  }
  return html;
}
function adminEmpStatusOptionsHtml(cur) {
  const opts = ["", "휴직", "파견", "교육"];
  if (cur && !opts.includes(cur)) opts.push(cur);
  return opts.map(v => `<option value="${esc(v)}"${v === (cur || "") ? " selected" : ""}>${v ? esc(v) : "재직"}</option>`).join("");
}
function adminUserEditHtml(u) {
  return `<form class="auser-edit" id="adminEditForm" data-id="${Number(u.id)}" autocomplete="off" novalidate>
    <div class="admin-form-grid">
      <div class="fld"><label for="aeName">이름 *</label><input class="input" id="aeName" type="text" maxlength="40" value="${esc(u.name || "")}"></div>
      <div class="fld"><label for="aePosition">직책</label><input class="input" id="aePosition" type="text" maxlength="60" placeholder="예: 선임 · 팀장" value="${esc(u.position || "")}"></div>
      <div class="fld"><label for="aeTeam">소속 (부서 경로)</label><input class="input" id="aeTeam" type="text" maxlength="120" placeholder="예: HS2사업팀 &gt; 나노2그룹 &gt; 화성1팀" value="${esc(u.team || "")}"></div>
      <div class="fld"><label for="aePart">파트</label><input class="input" id="aePart" type="text" maxlength="60" placeholder="예: A1 또는 화성1_A1" value="${esc(u.part || "")}"></div>
      <div class="fld"><label for="aeShift">근무조</label><input class="input" id="aeShift" type="text" maxlength="60" placeholder="예: 주간 · 교대-A" value="${esc(u.shift || "")}"></div>
      <div class="fld"><label for="aeStatus">상태</label><select class="select" id="aeStatus">${adminEmpStatusOptionsHtml(u.empStatus)}</select></div>
    </div>
    <div class="form-msg" id="adminEditMsg" role="alert"></div>
    <div class="auser-acts">
      <button type="submit" class="btn solid sm" id="adminEditBtn">${icon("check", "sm")}저장</button>
      <button type="button" class="btn ghost sm" data-act="adminEditCancel">취소</button>
    </div>
  </form>`;
}
function adminUserCardHtml(u) {
  const self = !!(AUTH.user && Number(u.id) === Number(AUTH.user.id));
  const editing = Number(ADMIN_USERS.editId) === Number(u.id);
  const tags = [];
  if (u.role === "superadmin") tags.push(badge("최고관리자", "warn"));
  else if (u.role === "admin") tags.push(badge("관리자", "info"));
  if (self) tags.push(badge("나", "neutral", true));
  if (!u.active) tags.push(badge("비활성", "bad"));
  if (u.empStatus) tags.push(badge(u.empStatus, "info"));
  if (u.locked) tags.push(badge("잠김", "warn"));
  if (u.mustChangePassword) tags.push(badge("초기 비밀번호 미변경", "warn", true));
  const meta = [u.position, u.team, u.part, u.shift].filter(Boolean).join(" · ");
  const idLine = `${esc(u.sabun)}${u.loginId && u.loginId !== u.sabun ? ` · 아이디 ${esc(u.loginId)}` : ""}`;
  const loginLine = u.lastLoginLabel ? `최근 로그인 ${esc(u.lastLoginLabel)}` : "로그인 기록 없음";
  const acts = [];
  acts.push(`<button type="button" class="btn ghost sm" data-act="adminEdit" data-id="${u.id}">${icon("cog", "sm")}정보 수정</button>`);
  if (!self) {
    acts.push(`<button type="button" class="btn ghost sm" data-act="adminResetPw" data-id="${u.id}" data-name="${esc(u.name)}">${icon("refresh", "sm")}비밀번호 초기화</button>`);
  }
  if (u.role !== "superadmin") {
    const nextRole = u.role === "admin" ? "user" : "admin";
    acts.push(`<button type="button" class="btn ghost sm" data-act="adminRole" data-id="${u.id}" data-role="${nextRole}" data-name="${esc(u.name)}">${icon("swap", "sm")}${u.role === "admin" ? "일반 권한으로" : "관리자 권한으로"}</button>`);
  }
  if (!self) {
    const nextActive = u.active ? "0" : "1";
    acts.push(`<button type="button" class="btn ghost sm" data-act="adminActive" data-id="${u.id}" data-active="${nextActive}" data-name="${esc(u.name)}"${u.active ? " style=\"color:var(--bad)\"" : ""}>${icon(u.active ? "lock" : "checkc", "sm")}${u.active ? "비활성화" : "다시 활성화"}</button>`);
  }
  if (u.locked) {
    acts.push(`<button type="button" class="btn ghost sm" data-act="adminUnlock" data-id="${u.id}" data-name="${esc(u.name)}">${icon("checkc", "sm")}잠금 해제</button>`);
  }
  return `<article class="card auser${u.active ? "" : " off"}" data-auser-id="${Number(u.id) || ""}">
    <div class="auser-top">
      <span class="auser-av">${esc((u.name || "?").slice(0, 1))}</span>
      <span class="auser-name">${esc(u.name || "-")}</span>
      <span class="auser-badges">${tags.join("")}</span>
    </div>
    <div class="auser-sub"><span class="mono">${idLine}</span>${meta ? ` · ${esc(meta)}` : ""}</div>
    <div class="auser-sub">${loginLine}</div>
    ${editing ? adminUserEditHtml(u) : `<div class="auser-acts">${acts.join("")}</div>`}
  </article>`;
}
function adminListHtml() {
  const s = ADMIN_USERS;
  if (s.err) return `<div class="card empty">${icon("alert")}<b>${esc(s.err)}</b><span>잠시 후 다시 시도해 주세요.</span><div style="margin-top:12px"><button type="button" class="btn ghost sm" data-act="adminRetry">${icon("refresh", "sm")}다시 불러오기</button></div></div>`;
  if (!s.loaded) return [0, 1, 2].map(() => `<div class="card auser" aria-hidden="true"><div class="sk-row"><div class="sk sk-av"></div><div style="flex:1;min-width:0"><div class="sk sk-line sk-t" style="margin:0 0 6px"></div><div class="sk sk-line sk-s" style="margin:0"></div></div></div><div class="sk-row" style="margin-top:10px"><div class="sk sk-line" style="width:84px;height:30px;margin:0"></div><div class="sk sk-line" style="width:72px;height:30px;margin:0"></div></div></div>`).join("");
  if (!s.items.length) return `<div class="card empty">${icon("users")}<b>조건에 맞는 계정이 없습니다</b><span>검색어나 필터를 바꿔 보세요.</span></div>`;
  const shown = s.items.slice(0, s.limit);
  const rest = s.items.length - shown.length;
  return shown.map(adminUserCardHtml).join("") + (rest > 0 ? `<button type="button" class="btn ghost admin-more" data-act="adminMore">${icon("down", "sm")}더 보기 (남은 ${Number(rest).toLocaleString()}명)</button>` : "");
}
function pageAdminUsers() {
  const s = ADMIN_USERS;
  return `<div class="page">
    <div class="pagehead compact">
      <div class="grow">        <h2 class="ptitle">계정·직원 관리</h2>
        <p class="desc">엑셀·CSV로 계정을 한 번에 등록하고 권한·비밀번호·사용 여부를 관리합니다.</p></div>
    </div>
    ${adminTabsHtml("users")}
    <div class="admin-sum" id="adminSummary">${adminSummaryHtml()}</div>
    <form class="card form-card admin-search" id="adminSearchForm" autocomplete="off" novalidate>
      <input class="input" id="adminQ" type="search" maxlength="40" placeholder="이름·사번·아이디 검색" value="${esc(s.q)}">
      <select class="select" id="adminTeam" aria-label="팀 필터">${adminTeamOptionsHtml()}</select>
      <select class="select" id="adminFilter" aria-label="상태 필터">${adminFilterOptionsHtml()}</select>
      <button class="btn solid sm" type="submit">${icon("search", "sm")}검색</button>
    </form>
    <div class="card admin-import" id="adminImportCard">
      <h3>${icon("file", "sm")}엑셀 · CSV 일괄 등록</h3>
      <form id="adminImportForm" autocomplete="off" novalidate>
        <div class="ai-row">
          <input id="adminImportFile" type="file" accept=".xlsx,.xls,.csv" aria-label="직원 명단 파일">
          <select class="select" id="adminImportDup" aria-label="중복 사번 처리">
            <option value="skip">중복 사번: 건너뛰기</option>
            <option value="update">중복 사번: 정보 업데이트</option>
          </select>
          <button class="btn solid sm" type="submit" id="adminImportBtn">${icon("up", "sm")}일괄 등록</button>
        </div>
        <div class="ai-hint">사번·이름·부서·파트·직책·상태·근무조·권한 컬럼을 자동으로 인식합니다. 부서는 <b>HS2사업팀 &gt; 나노2그룹 &gt; 화성1팀</b>처럼 <b>&gt;</b>로 계층을 적을 수 있습니다. <a href="/api/admin/users/import-template.csv" download>샘플 CSV 내려받기</a></div>
        <div class="ai-res${s.importRes ? " on" : ""}" id="adminImportRes">${adminImportResHtml()}</div>
      </form>
    </div>
    <details class="card admin-add" id="adminAddBox">
      <summary>${icon("plus", "sm")}직원 개별 추가<span class="more">사번·이름만 넣으면 바로 생성</span></summary>
      <form id="adminAddForm" autocomplete="off" novalidate>
        <div class="admin-form-grid">
          <div class="fld"><label for="auEmpNo">사번 *</label><input class="input" id="auEmpNo" type="text" maxlength="30" placeholder="예: 20261234"></div>
          <div class="fld"><label for="auName">이름 *</label><input class="input" id="auName" type="text" maxlength="40" placeholder="예: 홍길동"></div>
          <div class="fld"><label for="auLogin">아이디 (선택)</label><input class="input" id="auLogin" type="text" maxlength="30" placeholder="비우면 사번"></div>
          <div class="fld"><label for="auTeam">소속 (부서 경로)</label><input class="input" id="auTeam" type="text" maxlength="120" placeholder="예: HS2사업팀 &gt; 나노2그룹 &gt; 화성1팀"></div>
          <div class="fld"><label for="auPart">파트</label><input class="input" id="auPart" type="text" maxlength="60" placeholder="예: A1 또는 화성1_A1"></div>
          <div class="fld"><label for="auPosition">직책</label><input class="input" id="auPosition" type="text" maxlength="60" placeholder="예: 선임 · 팀장"></div>
          <div class="fld"><label for="auShift">근무조</label><input class="input" id="auShift" type="text" maxlength="40" placeholder="예: 주간 · 교대-A"></div>
          <div class="fld"><label for="auStatus">상태</label><select class="select" id="auStatus"><option value="">재직</option><option value="휴직">휴직</option><option value="파견">파견</option><option value="교육">교육</option></select></div>
          <div class="fld"><label for="auRole">권한</label><select class="select" id="auRole"><option value="user">일반</option><option value="admin">관리자</option></select></div>
          <div class="fld"><label for="auPw">초기 비밀번호 (선택)</label><input class="input" id="auPw" type="text" maxlength="72" placeholder="비우면 사번"></div>
        </div>
        <div class="form-msg" id="adminAddMsg"></div>
        <div class="form-actions"><span class="f-hint">${icon("info", "sm")} 초기 비밀번호는 첫 로그인 후 본인이 변경합니다.</span>
          <button class="btn solid" id="adminAddBtn" type="submit">${icon("plus", "sm")}계정 추가</button></div>
      </form>
    </details>
    <div class="home-sec"><h3>직원 계정</h3><span id="adminTotalLabel">${s.loaded ? `${Number(s.filtered || 0).toLocaleString()}명` : "불러오는 중…"}</span></div>
    <div class="admin-list" id="adminList">${adminListHtml()}</div>
  </div>`;
}
function paintAdminUsers() {
  const s = ADMIN_USERS;
  const sum = $("#adminSummary"); if (sum) sum.innerHTML = adminSummaryHtml();
  const list = $("#adminList"); if (list) list.innerHTML = adminListHtml();
  const tl = $("#adminTotalLabel"); if (tl) tl.textContent = s.loaded ? `${Number(s.filtered || 0).toLocaleString()}명` : "불러오는 중…";
  const ts = $("#adminTeam"); if (ts) { ts.innerHTML = adminTeamOptionsHtml(); ts.value = s.team || ""; }
  const fs = $("#adminFilter"); if (fs) fs.value = s.filter || "all";
}
async function loadAdminUsers() {
  const s = ADMIN_USERS;
  if (!isAdmin()) return;
  s.loading = true; s.err = "";
  const list = $("#adminList");
  if (list && !s.loaded) list.innerHTML = adminListHtml();
  try {
    const p = new URLSearchParams();
    if (s.q) p.set("q", s.q);
    if (s.team) p.set("team", s.team);
    if (s.filter === "active") p.set("active", "1");
    else if (s.filter === "inactive") p.set("active", "0");
    else if (s.filter === "mustChange") p.set("mustChange", "1");
    else if (s.filter === "admin") p.set("role", "admin");
    const res = await api("/api/admin/users" + (p.toString() ? "?" + p.toString() : ""));
    s.items = res.users || [];
    if (res.summary) s.summary = res.summary;
    s.total = Number(res.total || 0);
    s.filtered = res.filtered != null ? Number(res.filtered) : s.items.length;
    s.loaded = true; s.loading = false; s.err = "";
    paintAdminUsers();
  } catch (err) {
    s.loading = false; s.err = err.message || "계정 목록을 불러오지 못했습니다.";
    paintAdminUsers();
  }
}
function hydrateAdminUsers() {
  const teamSel = $("#adminTeam"), filterSel = $("#adminFilter");
  if (teamSel) teamSel.addEventListener("change", onAdminSearch);
  if (filterSel) filterSel.addEventListener("change", onAdminSearch);
  if (!ADMIN_USERS.loading) loadAdminUsers();
}
function onAdminSearch() {
  ADMIN_USERS.q = (($("#adminQ") && $("#adminQ").value) || "").trim();
  ADMIN_USERS.team = ($("#adminTeam") && $("#adminTeam").value) || "";
  ADMIN_USERS.filter = ($("#adminFilter") && $("#adminFilter").value) || "all";
  ADMIN_USERS.limit = 80;
  loadAdminUsers();
}
async function onAdminImport() {
  const fileEl = $("#adminImportFile"), btn = $("#adminImportBtn"), resEl = $("#adminImportRes");
  const f = fileEl && fileEl.files && fileEl.files[0];
  if (!f) { toast("올릴 엑셀(.xlsx) 또는 CSV 파일을 선택해 주세요.", "alert"); return; }
  const fd = new FormData();
  fd.append("file", f);
  fd.append("duplicate", ($("#adminImportDup") && $("#adminImportDup").value) || "skip");
  if (btn) { btn.disabled = true; btn.textContent = "등록 중…"; }
  if (resEl) { resEl.className = "ai-res on"; resEl.textContent = "파일을 읽고 계정을 만드는 중입니다…"; }
  try {
    const res = await api("/api/admin/users/import", { method: "POST", body: fd });
    ADMIN_USERS.importRes = res;
    if (resEl) { resEl.className = "ai-res on"; resEl.innerHTML = adminImportResHtml(); }
    toast(`신규 ${Number(res.created || 0).toLocaleString()}명 · 업데이트 ${Number(res.updated || 0).toLocaleString()}명`, "check");
    ADMIN_USERS.limit = 80;
    await loadAdminUsers();
  } catch (err) {
    ADMIN_USERS.importRes = null;
    if (resEl) { resEl.className = "ai-res on err"; resEl.textContent = err.message || "일괄 등록에 실패했습니다."; }
    toast(err.message || "일괄 등록에 실패했습니다.", "alert");
  } finally {
    if (btn) { btn.disabled = false; btn.innerHTML = `${icon("up", "sm")}일괄 등록`; }
  }
}
async function onAdminAdd() {
  const val = id => (($(`#${id}`) && $(`#${id}`).value) || "").trim();
  const empNo = val("auEmpNo"), name = val("auName"), username = val("auLogin"), team = val("auTeam"), part = val("auPart"), shift = val("auShift"), role = val("auRole") || "user", pw = ($("#auPw") && $("#auPw").value) || "";
  const position = val("auPosition"), empStatus = val("auStatus");
  const msg = $("#adminAddMsg"), btn = $("#adminAddBtn");
  const showErr = m => { if (msg) { msg.textContent = m; msg.classList.add("on"); } toast(m, "alert"); };
  if (msg) msg.classList.remove("on");
  if (!empNo) return showErr("사번을 입력해 주세요.");
  if (!name) return showErr("이름을 입력해 주세요.");
  if (btn) { btn.disabled = true; btn.textContent = "추가 중…"; }
  try {
    const body = { empNo, name, username: username || empNo, team, part, shift, position, empStatus, role };
    if (pw) body.initialPassword = pw;
    const res = await api("/api/admin/users", { method: "POST", body });
    toast(res.message || `${name} 계정을 추가했습니다.`, "check");
    ["auEmpNo", "auName", "auLogin", "auTeam", "auPart", "auPosition", "auShift", "auStatus", "auPw"].forEach(id => { const el = $(`#${id}`); if (el) el.value = ""; });
    ADMIN_USERS.limit = 80;
    await loadAdminUsers();
  } catch (err) {
    showErr(err.message || "계정을 추가하지 못했습니다.");
  } finally {
    if (btn) { btn.disabled = false; btn.innerHTML = `${icon("plus", "sm")}계정 추가`; }
  }
}
async function onAdminEditSave(form) {
  const id = Number((form && (form.dataset ? form.dataset.id : null)) || (form && form.getAttribute ? form.getAttribute("data-id") : 0));
  const val = k => (($("#" + k) && $("#" + k).value) || "").trim();
  const msg = $("#adminEditMsg"), btn = $("#adminEditBtn");
  const showErr = m => { if (msg) { msg.textContent = m; msg.classList.add("on"); } toast(m, "alert"); };
  if (msg) msg.classList.remove("on");
  if (!id) return showErr("수정할 계정을 찾지 못했습니다.");
  const name = val("aeName");
  if (!name) return showErr("이름을 입력해 주세요.");
  if (btn) { btn.disabled = true; btn.textContent = "저장 중…"; }
  try {
    await api(`/api/admin/users/${id}`, {
      method: "PATCH",
      body: { name, team: val("aeTeam"), part: val("aePart"), shift: val("aeShift"), position: val("aePosition"), empStatus: val("aeStatus") }
    });
    ADMIN_USERS.editId = null;
    toast("계정 정보를 수정했습니다", "check");
    await loadAdminUsers();
  } catch (err) {
    showErr(err.message || "계정 정보를 수정하지 못했습니다.");
    if (btn) { btn.disabled = false; btn.innerHTML = `${icon("check", "sm")}저장`; }
  }
}

/* ---------- 관리자: 운영 현황·활동 이력 (#/admin/overview) ---------- */
const OV = { loaded: false, loading: false, err: "", data: null, auto: { timer: null, lastAt: null, fail: false } };
const OV_AUTO_MS = 5000;
const OV_ACT = { q: "", cat: "all", from: "", to: "", items: [], total: 0, limit: 50, offset: 0, loaded: false, loading: false, err: "", seq: 0 };
const OV_CATS = [
  { key: "all", label: "전체" }, { key: "auth", label: "로그인" }, { key: "patrol", label: "순회점검" },
  { key: "issue", label: "이슈" }, { key: "live", label: "실시간 톡" }, { key: "post", label: "공지·게시글" },
  { key: "handover", label: "인수인계" }, { key: "feedback", label: "건의함" }, { key: "tbm", label: "모바일 TBM" }, { key: "duty", label: "안전보건 일정" }, { key: "admin", label: "계정·설정" }
];
const ovNum = n => Number(n || 0).toLocaleString("ko-KR");

/* 운영 현황 실시간 자동 새로고침 — 화면이 열려 있는 동안 5초마다 overview·activity 를 다시 읽는다.
   탭이 비활성(document.hidden)이거나 검색 폼 입력 중(포커스)이면 건너뛰고, 다른 화면으로 가면 render()가 타이머를 정리한다. */
function ovHms(d) {
  if (!d) return "";
  const p = v => String(v).padStart(2, "0");
  return `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}
function ovAutoWhy() {
  if (document.hidden) return "hidden";
  const el = document.activeElement;
  // 검색창·날짜 입력에 포커스가 있을 때(입력 중)만 건너뛴다. 검색 버튼에 포커스가 남은 것은 입력 중이 아니다.
  if (el && /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName || "") && typeof el.closest === "function" && el.closest("#ovActForm")) return "input";
  return "";
}
function ovAutoInnerHtml() {
  const a = OV.auto, why = ovAutoWhy();
  const last = a.lastAt ? ` · ${ovHms(a.lastAt)} 갱신` : "";
  if (why === "hidden") return `<i aria-hidden="true"></i>5초마다 자동 갱신 · 탭 비활성 일시정지`;
  if (why === "input") return `<i aria-hidden="true"></i>5초마다 자동 갱신 · 입력 중 일시정지`;
  if (a.fail) return `<i aria-hidden="true"></i>5초마다 자동 갱신 · 다시 시도 중${last}`;
  return `<i aria-hidden="true"></i>5초마다 자동 갱신${last}`;
}
function paintOvAuto() {
  const el = $("#ovAuto");
  if (!el) return;
  el.innerHTML = ovAutoInnerHtml();
  el.className = "ov-auto" + (ovAutoWhy() ? " is-paused" : (OV.auto.fail ? " is-err" : ""));
}
function stopOvAuto() {
  if (OV.auto.timer != null) { clearInterval(OV.auto.timer); OV.auto.timer = null; }
}
function startOvAuto() {
  stopOvAuto();
  OV.auto.timer = setInterval(() => { ovAutoTick(); }, OV_AUTO_MS);
  state.timers.push(OV.auto.timer);
}
async function refreshOverviewSilent() {
  if (OV.loading) return "skipped";
  OV.loading = true;
  try {
    OV.data = await api("/api/admin/overview");
    OV.loaded = true; OV.err = "";
    OV.auto.lastAt = new Date();
    return "ok";
  } catch (err) {
    return "fail";
  } finally {
    OV.loading = false;
  }
}
async function refreshActivitySilent() {
  const s = OV_ACT;
  if (s.loading || !s.loaded) return "skipped";
  const seq = ++s.seq;
  const p = new URLSearchParams();
  if (s.q) p.set("q", s.q);
  if (s.cat && s.cat !== "all") p.set("category", s.cat);
  if (s.from) p.set("from", s.from);
  if (s.to) p.set("to", s.to);
  p.set("limit", String(Math.min(200, Math.max(s.limit, s.items.length))));
  p.set("offset", "0");
  try {
    const res = await api("/api/admin/activity?" + p.toString());
    if (seq !== s.seq) return "skipped";
    const logs = res.logs || [];
    s.items = logs;
    s.total = Number(res.total || 0);
    s.offset = logs.length;
    s.err = "";
    return "ok";
  } catch (err) {
    return "fail";
  }
}
async function ovAutoTick() {
  const { segs } = parseHash();
  if (segs[0] !== "admin" || segs[1] !== "overview" || !isAdmin() || !state.authed) { stopOvAuto(); return; }
  if (ovAutoWhy()) { paintOvAuto(); return; }
  if (OV.loading || OV_ACT.loading) return;
  const results = await Promise.all([refreshOverviewSilent(), refreshActivitySilent(), refreshFeedbacksSilent()]);
  OV.auto.fail = results.includes("fail");
  const still = parseHash().segs;
  if (still[0] !== "admin" || still[1] !== "overview") return;
  paintAdminOverview();
}

function adminTabsHtml(active) {
  const tab = (key, to, label) => `<a class="adm-tab${active === key ? " on" : ""}" href="${to}"${active === key ? ' aria-current="page"' : ""}>${esc(label)}</a>`;
  return `<nav class="adm-tabs" aria-label="관리자 메뉴">${tab("overview", "#/admin/overview", "운영 현황·활동 이력")}${tab("users", "#/admin/users", "계정·직원 관리")}</nav>`;
}
function ovSkeleton(n) {
  return Array.from({ length: n }).map(() => `<div class="card ov-card" aria-hidden="true"><div class="card-b"><div class="sk sk-line sk-t" style="width:42%;margin:0 0 10px"></div><div class="sk sk-line sk-s" style="width:80%;margin:0"></div></div></div>`).join("");
}
function ovErrCard(msg) {
  return `<div class="card empty">${icon("alert")}<b>${esc(msg)}</b><span>잠시 후 다시 시도해 주세요.</span><div style="margin-top:12px"><button type="button" class="btn ghost sm" data-act="ovRefresh">${icon("refresh", "sm")}다시 불러오기</button></div></div>`;
}
function ovStatTile(label, value, unit, sub, tone) {
  return `<div class="ov-kpi${tone ? " " + tone : ""}"><span class="ov-kpi-l">${esc(label)}</span><b class="ov-kpi-v">${esc(String(value))}${unit ? `<small>${esc(unit)}</small>` : ""}</b>${sub ? `<span class="ov-kpi-s">${esc(sub)}</span>` : ""}</div>`;
}
function ovAccountsHtml(data) {
  if (!data) return OV.err ? ovErrCard("운영 현황을 불러오지 못했습니다.") : ovSkeleton(2);
  const a = data.accounts;
  const pwdPct = a.total ? Math.round(a.changed / a.total * 1000) / 10 : 0;
  return `<div class="card ov-card">
    <div class="card-h">${icon("users", "sm")}<h3>가입 · 비밀번호 변경 현황</h3><span class="more">${badge("실시간", "ok", true)}</span></div>
    <div class="card-b">
      <div class="ov-kpis">
        ${ovStatTile("전체 계정", ovNum(a.total), "명", `활성 ${ovNum(a.active)} · 비활성 ${ovNum(a.inactive)}`, "info")}
        ${ovStatTile("활성 계정", ovNum(a.active), "명", "로그인할 수 있는 계정", a.active ? "ok" : "")}
        ${ovStatTile("초기 비밀번호 미변경", ovNum(a.mustChange), "명", a.mustChange ? "첫 로그인 후 변경이 필요합니다" : "모두 변경 완료", a.mustChange ? "warn" : "ok")}
        ${ovStatTile("로그인된 기기", ovNum(a.activeSessions), "대", `${ovNum(a.activeSessionUsers)}명이 로그인 유지 중`)}
      </div>
      <div class="ov-bar-block">
        <div class="ov-bar-top"><span>비밀번호 변경 완료</span><b>${ovNum(a.changed)} / ${ovNum(a.total)}명 · ${pwdPct}%</b></div>
        <div class="bar ok" role="progressbar" aria-valuenow="${pwdPct}" aria-valuemin="0" aria-valuemax="100" aria-label="비밀번호 변경 완료율"><i style="width:${Math.min(100, Math.max(0, pwdPct))}%"></i></div>
      </div>
    </div>
    <div class="card-f"><span>최근 24시간 로그인 <b class="mono">${ovNum(a.logins24h)}회</b></span><span>포털 접속 <b class="mono">${ovNum(a.visits24h)}회</b></span></div>
  </div>`;
}
function ovStorageHtml(data) {
  if (!data) return OV.err ? "" : ovSkeleton(1);
  const s = data.storage, r2 = s.r2, db = s.db;
  const bar = q => {
    const pct = Math.min(100, Math.max(0, Number(q.usedPct) || 0));
    const cls = q.usedPct >= 90 ? "bad" : q.usedPct >= 70 ? "" : "ok";
    return `<div class="bar ${cls}" role="progressbar" aria-valuenow="${q.usedPct}" aria-valuemin="0" aria-valuemax="100"><i style="width:${pct}%"></i></div>`;
  };
  const pctTone = p => p >= 90 ? "bad" : p >= 70 ? "warn" : "ok";
  return `<div class="card ov-card">
    <div class="card-h">${icon("folder", "sm")}<h3>저장소 · 남은 용량</h3></div>
    <div class="card-b ov-sto">
      <div class="ov-sto-row">
        <div class="ov-sto-top"><b>${icon("folder", "sm")}Cloudflare R2 사진·파일</b>${badge(`${r2.usedPct}%`, pctTone(r2.usedPct), true)}</div>
        ${bar(r2)}
        <div class="ov-sto-nums"><span>사용 <b>${esc(r2.bytesLabel)}</b> · ${ovNum(r2.files)}개</span><span>남음 <b>${esc(r2.remainingLabel)}</b> / ${esc(r2.quotaLabel)}</span></div>
      </div>
      <div class="ov-sto-row">
        <div class="ov-sto-top"><b>${icon("grid", "sm")}데이터베이스 · ${db.kind === "pg" ? "PostgreSQL" : "SQLite"}</b>${badge(`${db.usedPct}%`, pctTone(db.usedPct), true)}</div>
        ${bar(db)}
        <div class="ov-sto-nums"><span>사용 <b>${esc(db.bytesLabel)}</b></span><span>남음 <b>${esc(db.remainingLabel)}</b> / ${esc(db.quotaLabel)}</span></div>
      </div>
      <div class="ov-sto-foot">전체 첨부 ${ovNum(s.attachments.total)}건 · ${esc(s.attachments.bytesLabel)}</div>
    </div>
  </div>`;
}
function ovActivityHtml(data) {
  if (!data) return OV.err ? "" : ovSkeleton(1);
  const t = data.activity;
  const rows = [
    { l: "순회점검 기록", f: d => d.patrolInspections },
    { l: "이슈 등록", f: d => d.issues.total },
    { l: "미조치", f: d => d.issues.open, s: true },
    { l: "조치 중", f: d => d.issues.doing, s: true },
    { l: "조치 완료", f: d => d.issues.done, s: true },
    { l: "실시간 톡 메시지", f: d => d.liveComments },
    { l: "공지 · 게시글", f: d => d.posts },
    { l: "공지 열람", f: d => d.postReads }
  ];
  return `<div class="card ov-card">
    <div class="card-h">${icon("chart", "sm")}<h3>포털 활동 요약</h3></div>
    <div class="card-b ov-actb">
      <div class="ov-at ov-at-head"><span>항목</span><span>오늘</span><span>최근 7일</span><span>누적</span></div>
      ${rows.map(r => `<div class="ov-at${r.s ? " is-sub" : ""}"><span>${esc(r.l)}</span><b class="mono">${ovNum(r.f(t.today))}</b><b class="mono">${ovNum(r.f(t.week))}</b><b class="mono is-total">${ovNum(r.f(t.total))}</b></div>`).join("")}
    </div>
  </div>`;
}
function ovTeamsHtml(data) {
  if (!data) return OV.err ? "" : ovSkeleton(1);
  const a = data.accounts, teams = a.teams || [];
  return `<div class="card ov-card">
    <div class="card-h">${icon("building", "sm")}<h3>팀별 참여 현황</h3><span class="more">${teams.length}개 팀</span></div>
    <div class="card-b ov-teams">
      <div class="ov-team ov-team-head"><span>팀</span><span>등록</span><span>비밀번호 변경</span><span>활성</span></div>
      ${teams.length ? teams.map(t => `<div class="ov-team"><span class="ov-team-n">${esc(t.team || "팀 미지정")}</span><b class="mono">${ovNum(t.total)}</b><b class="mono">${ovNum(t.changed)}</b><b class="mono">${ovNum(t.active)}</b></div>`).join("") : `<div class="empty"><b>등록된 계정이 없습니다</b></div>`}
    </div>
    <div class="card-f"><span>비활성 ${ovNum(a.inactive)}명</span><span>초기 비밀번호 미변경 ${ovNum(a.mustChange)}명</span></div>
  </div>`;
}
function activityCsvUrl() {
  const p = new URLSearchParams();
  if (OV_ACT.q) p.set("q", OV_ACT.q);
  if (OV_ACT.cat && OV_ACT.cat !== "all") p.set("category", OV_ACT.cat);
  if (OV_ACT.from) p.set("from", OV_ACT.from);
  if (OV_ACT.to) p.set("to", OV_ACT.to);
  const s = p.toString();
  return "/api/admin/activity.csv" + (s ? "?" + s : "");
}
function ovCatChipsHtml() {
  return OV_CATS.map(c => `<button type="button" class="chip${OV_ACT.cat === c.key ? " on" : ""}" data-act="ovCat" data-cat="${c.key}" aria-pressed="${OV_ACT.cat === c.key ? "true" : "false"}">${esc(c.label)}</button>`).join("");
}
function activityLogHtml(l) {
  const tone = { auth: "info", patrol: "ok", issue: "bad", live: "warn", post: "neutral", handover: "ok", feedback: "warn", admin: "info" }[l.category] || "neutral";
  const who = l.user_name || l.login_id || "알 수 없음";
  const meta = [l.team, l.sabun ? `사번 ${l.sabun}` : "", l.login_id].filter(Boolean).join(" · ");
  return `<article class="card ov-log">
    <div class="ov-log-top">${badge(l.actionLabel || l.action || "활동", tone, true)}<span class="ov-log-who">${esc(who)}</span><time class="ov-log-time">${esc(l.timeLabel || "")}</time></div>
    ${meta ? `<div class="ov-log-meta">${esc(meta)}</div>` : ""}
    ${(l.targetLabel || l.target) ? `<div class="ov-log-row"><span>대상</span><b>${esc(l.targetLabel || l.target)}</b></div>` : ""}
    ${l.detailText ? `<div class="ov-log-row"><span>상세</span><b>${esc(l.detailText)}</b></div>` : ""}
  </article>`;
}
function ovActListHtml() {
  const s = OV_ACT;
  if (s.err) return `<div class="card empty">${icon("alert")}<b>${esc(s.err)}</b><span>잠시 후 다시 시도해 주세요.</span><div style="margin-top:12px"><button type="button" class="btn ghost sm" data-act="ovActRetry">${icon("refresh", "sm")}다시 불러오기</button></div></div>`;
  if (!s.loaded && !(s.items && s.items.length)) return ovSkeleton(2);
  if (!s.items.length) return `<div class="card empty">${icon("search")}<b>조건에 맞는 활동 이력이 없습니다</b><span>검색어·유형·기간을 바꿔 보세요.</span></div>`;
  const rest = s.total - s.items.length;
  return s.items.map(activityLogHtml).join("") + (rest > 0 ? `<button type="button" class="btn ghost ov-more" data-act="ovMore">${icon("down", "sm")}더 보기 (남은 ${ovNum(rest)}건)</button>` : "");
}
function ovActMetaHtml() {
  const s = OV_ACT;
  if (!s.loaded) return s.loading ? "활동 이력을 불러오는 중…" : "";
  const f = [];
  if (s.q) f.push(`“${esc(s.q)}”`);
  if (s.cat !== "all") f.push(esc((OV_CATS.find(c => c.key === s.cat) || {}).label || s.cat));
  if (s.from || s.to) f.push(`${esc(s.from || "처음")} ~ ${esc(s.to || "오늘")}`);
  return `전체 <b>${ovNum(s.total)}건</b> 중 <b>${ovNum(s.items.length)}건</b> 표시${f.length ? " · " + f.join(" · ") : ""}`;
}
function fbItemHtml(f) {
  const isDone = f.status === "done";
  const tone = f.category === "오류" ? "bad" : "info";
  return `<article class="ov-fb${isDone ? " done" : ""}" data-id="${f.id}">
    <div class="ov-fb-top">${badge(f.category, tone, true)}${badge(f.statusLabel || (isDone ? "처리완료" : "접수"), isDone ? "ok" : "warn")}
      <span class="ov-fb-who">${esc(f.userName || "직원")}</span><time class="ov-fb-time mono">${esc(f.timeLabel || liveTimeLabel(f.createdAt))}</time></div>
    <p class="ov-fb-txt">${esc(f.content)}</p>
    <div class="ov-fb-foot">
      ${isDone
        ? `<span class="ov-fb-res">${icon("checkc", "sm")}${esc(f.resolvedLabel || "")} 처리완료</span><button type="button" class="btn ghost sm" data-act="fbReopen" data-id="${f.id}">${icon("refresh", "sm")}다시 열기</button>`
        : `<button type="button" class="btn solid sm" data-act="fbDone" data-id="${f.id}">${icon("check", "sm")}처리완료</button>`}
    </div>
  </article>`;
}
function ovFeedbacksHtml() {
  const s = ADMIN_FEEDBACKS;
  const sm = s.summary || { total: 0, open: 0, done: 0 };
  const head = `<div class="card-h"><h3>포털 오류·건의 접수</h3><span class="more">${badge(`접수 ${ovNum(sm.open)} · 처리완료 ${ovNum(sm.done)}`, sm.open ? "warn" : "ok", true)}</span></div>`;
  if (s.err) return `<div class="card ov-card">${head}<div class="empty">${icon("alert")}<b>${esc(s.err)}</b><div style="margin-top:12px"><button type="button" class="btn ghost sm" data-act="fbRetry">${icon("refresh", "sm")}다시 불러오기</button></div></div></div>`;
  if (!s.loaded) return `<div class="card ov-card">${head}<div class="card-b"><div class="sk sk-line sk-t" style="width:42%;margin:0 0 10px"></div><div class="sk sk-line sk-s" style="width:80%;margin:0"></div></div></div>`;
  if (!s.items.length) return `<div class="card ov-card">${head}<div class="empty">${icon("chat")}<b>접수된 오류·건의가 없습니다</b><span>직원이 #/me 또는 #/menu에서 보내면 여기에 표시됩니다.</span></div></div>`;
  return `<div class="card ov-card">${head}<div class="card-b ov-fblist">${s.items.map(fbItemHtml).join("")}</div><div class="card-f"><span>접수 ${ovNum(sm.open)}건 · 처리완료 ${ovNum(sm.done)}건</span><span>최신 접수 순</span></div></div>`;
}
function recalcFeedbackSummary() {
  const open = ADMIN_FEEDBACKS.items.filter(f => f.status === "open").length;
  return { total: ADMIN_FEEDBACKS.items.length, open, done: ADMIN_FEEDBACKS.items.length - open };
}
async function loadFeedbacks() {
  const s = ADMIN_FEEDBACKS;
  if (!isAdmin() || s.loading) return;
  s.loading = true;
  try {
    const res = await api("/api/admin/feedbacks?limit=200");
    s.items = res.feedbacks || [];
    s.summary = res.summary || recalcFeedbackSummary();
    s.loaded = true; s.err = "";
  } catch (err) {
    s.err = err.message || "오류·건의를 불러오지 못했습니다.";
    s.loaded = true;
  } finally {
    s.loading = false;
    const el = $("#ovFeedbacks"); if (el) el.innerHTML = ovFeedbacksHtml();
  }
}
async function refreshFeedbacksSilent() {
  const s = ADMIN_FEEDBACKS;
  if (s.loading || !s.loaded) return "skipped";
  try {
    const res = await api("/api/admin/feedbacks?limit=200");
    s.items = res.feedbacks || [];
    s.summary = res.summary || recalcFeedbackSummary();
    s.err = "";
    return "ok";
  } catch (err) { return "fail"; }
}
function pageAdminDenied() {
  return `<div class="page">
    <div class="card empty">
      ${icon("lock")}
      <b>관리자만 볼 수 있는 화면입니다</b>
      <span>관리자 또는 최고관리자 계정으로 로그인해 주세요. 잠시 후 홈으로 이동합니다.</span>
      <div style="margin-top:12px"><a class="btn solid sm" href="#/">${icon("home", "sm")}홈으로 이동</a></div>
    </div>
  </div>`;
}
function pageAdminOverview() {
  return `<div class="page">
    <div class="pagehead compact">
      <div class="grow">        <h2 class="ptitle">운영 현황·활동 이력</h2>
        <p class="desc">가입·비밀번호 변경, 저장소 사용량, 포털 활동과 전체 활동 이력을 확인합니다.</p></div>
      <div class="tools ov-tools"><a class="btn ghost sm ov-backup" id="ovBackupLink" href="/api/admin/backup.json" download title="공지·순회점검·이슈·실시간톡·교대 인수인계·건의함·계정 목록을 JSON 파일로 내려받습니다">${icon("download", "sm")}전체 데이터 백업 받기</a><span class="ov-auto" id="ovAuto">${ovAutoInnerHtml()}</span><button type="button" class="btn ghost sm" data-act="ovRefresh">${icon("refresh", "sm")}새로고침</button></div>
    </div>
    ${adminTabsHtml("overview")}
    <div class="ov-sec" id="ovSummary">${ovAccountsHtml(OV.data)}</div>
    <div class="ov-sec" id="ovStorage">${ovStorageHtml(OV.data)}</div>
    <div class="ov-sec" id="ovActivity">${ovActivityHtml(OV.data)}</div>
    <div class="ov-sec" id="ovTeams">${ovTeamsHtml(OV.data)}</div>
    <div class="ov-sec" id="ovFeedbacks">${ovFeedbacksHtml()}</div>
    <div class="home-sec"><h3>활동 이력</h3><span>최근 순</span></div>
    <form class="card ov-search" id="ovActForm" autocomplete="off" novalidate>
      <div class="ov-q-row">
        <input class="input" id="ovActQ" type="search" maxlength="80" placeholder="이름·사번·아이디·대상·상세 검색" value="${esc(OV_ACT.q)}" aria-label="활동 이력 검색">
        <button class="btn solid sm" type="submit">${icon("search", "sm")}검색</button>
      </div>
      <div class="ov-date-row">
        <label class="ov-date-f" for="ovActFrom"><span>시작일</span><input class="input" id="ovActFrom" type="date" value="${esc(OV_ACT.from)}"></label>
        <span class="ov-date-sep" aria-hidden="true">~</span>
        <label class="ov-date-f" for="ovActTo"><span>종료일</span><input class="input" id="ovActTo" type="date" value="${esc(OV_ACT.to)}"></label>
      </div>
      <div class="ov-search-btns">
        <button class="btn ghost sm" type="button" data-act="ovActReset">${icon("refresh", "sm")}초기화</button>
        <a class="btn ghost sm ov-csv" id="ovCsvLink" href="${esc(activityCsvUrl())}" download>${icon("download", "sm")}엑셀(CSV) 다운로드</a>
      </div>
    </form>
    <div class="chips ov-chips" id="ovActChips" role="group" aria-label="활동 유형 필터">${ovCatChipsHtml()}</div>
    <div class="ov-act-meta" id="ovActMeta">${ovActMetaHtml()}</div>
    <div class="ov-logs" id="ovActList">${ovActListHtml()}</div>
  </div>`;
}
function paintAdminOverview() {
  const { segs } = parseHash();
  if (segs[0] !== "admin" || segs[1] !== "overview") return;
  const set = (id, html) => { const el = $(id); if (el) el.innerHTML = html; };
  set("#ovSummary", ovAccountsHtml(OV.data));
  set("#ovStorage", ovStorageHtml(OV.data));
  set("#ovActivity", ovActivityHtml(OV.data));
  set("#ovTeams", ovTeamsHtml(OV.data));
  set("#ovFeedbacks", ovFeedbacksHtml());
  set("#ovActChips", ovCatChipsHtml());
  set("#ovActMeta", ovActMetaHtml());
  set("#ovActList", ovActListHtml());
  const csv = $("#ovCsvLink"); if (csv) csv.setAttribute("href", activityCsvUrl());
  // 검색창에 아직 제출하지 않은 입력 중인 글자는 자동 갱신이 덮어쓰지 않는다.
  const q = $("#ovActQ");
  if (q) {
    if (document.activeElement !== q && q.value !== OV_ACT.q && q.value === OV._qSync) q.value = OV_ACT.q;
    OV._qSync = q.value;
  }
  const f = $("#ovActFrom"); if (f) f.value = OV_ACT.from;
  const t = $("#ovActTo"); if (t) t.value = OV_ACT.to;
  paintOvAuto();
}
async function loadOverview(force) {
  if (!isAdmin()) return;
  if (OV.loading) return;
  if (OV.loaded && !force) { paintAdminOverview(); return; }
  OV.loading = true; OV.err = "";
  if (force && !OV.data) paintAdminOverview();
  try {
    OV.data = await api("/api/admin/overview");
    OV.loaded = true; OV.err = "";
    OV.auto.lastAt = new Date(); OV.auto.fail = false;
  } catch (err) {
    OV.err = err.message || "운영 현황을 불러오지 못했습니다.";
    toast(OV.err, "alert");
  } finally {
    OV.loading = false;
    paintAdminOverview();
  }
}
async function loadActivity(reset) {
  if (!isAdmin()) return;
  const s = OV_ACT;
  // v35 — 분류·기간을 바꿀 때 이미 보이는 목록을 스켈레톤으로 갈아 끼우지 않고 새 응답이 오면 교체한다.
  if (reset) { s.offset = 0; s.loaded = false; if (!(s.items && s.items.length)) s.total = 0; }
  const seq = ++s.seq;
  s.loading = true; s.err = "";
  paintAdminOverview();
  try {
    const p = new URLSearchParams();
    if (s.q) p.set("q", s.q);
    if (s.cat && s.cat !== "all") p.set("category", s.cat);
    if (s.from) p.set("from", s.from);
    if (s.to) p.set("to", s.to);
    p.set("limit", String(s.limit));
    p.set("offset", String(s.offset));
    const res = await api("/api/admin/activity?" + p.toString());
    if (seq !== s.seq) return;
    const logs = res.logs || [];
    s.total = Number(res.total || 0);
    s.items = reset ? logs : s.items.concat(logs);
    s.offset = s.offset + logs.length;
    s.loaded = true; s.err = "";
  } catch (err) {
    if (seq !== s.seq) return;
    s.err = err.message || "활동 이력을 불러오지 못했습니다.";
  } finally {
    if (seq === s.seq) { s.loading = false; paintAdminOverview(); }
  }
}
function hydrateAdminOverview() {
  loadOverview(false);
  loadActivity(true);
  loadFeedbacks();
  startOvAuto();
  const bindChange = id => {
    const el = $("#" + id);
    if (el && !el._ovBound) { el._ovBound = true; el.addEventListener("change", onActivitySearch); }
  };
  bindChange("ovActFrom"); bindChange("ovActTo");
  const form = $("#ovActForm");
  if (form && !form._ovAutoBound) {
    form._ovAutoBound = true;
    form.addEventListener("focusin", () => paintOvAuto());
    form.addEventListener("focusout", () => setTimeout(paintOvAuto, 0));
  }
  // 다른 화면으로 이동하면 render()가 state.timers 의 interval 을 정리한다 — 여기서 참조도 함께 비운다.
  if (!OV._ovHashBound) {
    OV._ovHashBound = true;
    window.addEventListener("hashchange", () => {
      const s = parseHash().segs;
      if (s[0] !== "admin" || s[1] !== "overview") stopOvAuto();
    });
    document.addEventListener("visibilitychange", () => paintOvAuto());
  }
}
function onActivitySearch() {
  const from = ($("#ovActFrom") && $("#ovActFrom").value) || "";
  const to = ($("#ovActTo") && $("#ovActTo").value) || "";
  if (from && to && from > to) { toast("시작일이 종료일보다 늦을 수 없습니다.", "alert"); return; }
  OV_ACT.q = (($("#ovActQ") && $("#ovActQ").value) || "").trim();
  OV_ACT.from = from; OV_ACT.to = to;
  loadActivity(true);
}

/* ---------- 화면 후처리 ---------- */
/* ==========================================================
   v29 — 현장 페이퍼리스 3종: 산안위 개선제안 · 위험성평가 의견청취 · 안전지킴이
   ========================================================== */
const PROPOSAL_STATUS_LABEL = { submitted: "심사 대기", reviewing: "심사 중", adopted: "채택·시행", hold: "보류" };
const PROPOSAL_STATUS_TONE = { submitted: "info", reviewing: "warn", adopted: "ok", hold: "neutral" };
const PROPOSAL_CATS = ["작업환경 개선", "보호구·안전장비", "시설·설비", "절차·교육", "아차사고 예방"];
const PROPOSAL_GRADES = ["S", "A", "B", "C", "보류"];
const RISK_LEVEL_LABEL = { high: "상", mid: "중", low: "하" };
const RISK_STATUS_LABEL = { open: "검토 중", linked: "순회점검 연계", resolved: "조치 완료" };
const RISK_STATUS_TONE = { open: "warn", linked: "info", resolved: "ok" };
const KEEPER_ITEMS = [
  { key: "ppe", label: "개인보호구 착용" },
  { key: "equip", label: "검색대·장비 안전" },
  { key: "floor", label: "통로·바닥 전도예방" },
  { key: "fire", label: "화재·난방기구" },
  { key: "exit", label: "비상구·소화기" },
  { key: "thermal", label: "한랭·온열질환 예방" }
];
const KEEPER_ITEM_SHORT = { ppe: "개인보호구", equip: "검색대·장비", floor: "통로·바닥", fire: "화재·난방", exit: "비상구·소화기", thermal: "한랭·온열" };
const KEEPER_STATE_LABEL = { ok: "양호", warn: "주의", bad: "불량" };
const KEEPER_STATUS_LABEL = { pending: "확인 대기", confirmed: "확인 완료" };
const KEEPER_STATUS_TONE = { pending: "warn", confirmed: "ok" };
const KEEPER_SHIFTS = ["주간", "야간", "교대"];
function kstTodayStr() {
  const t = new Date(Date.now() + 9 * 3600 * 1000);
  const p = v => String(v).padStart(2, "0");
  return `${t.getUTCFullYear()}-${p(t.getUTCMonth() + 1)}-${p(t.getUTCDate())}`;
}
function fpDateLabel(d) { return String(d || "").replace(/-/g, "."); }
// 인쇄물에 찍는 날짜: 3년 동안 보존하는 문서라서 언제나 한국 시간으로, 연도까지 쓴다.
function docStamp(iso) {
  const t = iso ? new Date(new Date(iso).getTime() + 9 * 3600 * 1000) : null;
  return t && !isNaN(t.getTime()) ? `${fpDateLabel(t.toISOString().slice(0, 10))} ${t.toISOString().slice(11, 16)}` : "";
}
const docDay = iso => docStamp(iso).slice(0, 10);
const docDayW = d => (/^\d{4}-\d{2}-\d{2}$/.test(d || "") ? `${fpDateLabel(d)} (${weekday(d)})` : fpDateLabel(d) || "-");
function ppGradeClass(g) {
  if (g === "S" || g === "가") return "g-s";
  if (g === "A" || g === "나") return "g-a";
  if (g === "B" || g === "다") return "g-b";
  if (g === "C" || g === "라") return "g-c";
  if (g === "보류") return "g-hold";
  return "g-none";
}

/* ---------- v33: 산안위 등급 심사표(위원회 심사 · 최종 심사) 공용 ---------- */
function round1c(n) { return Math.round((Number(n) || 0) * 10) / 10; }
function proposalCriteriaList() { return (PROPOSALS.criteria && PROPOSALS.criteria.length) ? PROPOSALS.criteria : PROPOSAL_CRITERIA_FALLBACK; }
function proposalBands() { return (PROPOSALS.gradeBands && PROPOSALS.gradeBands.length) ? PROPOSALS.gradeBands : PROPOSAL_GRADE_BANDS_FALLBACK; }
function proposalScopesList() { return (PROPOSALS.scopes && PROPOSALS.scopes.length) ? PROPOSALS.scopes : PROPOSAL_SCOPES_FALLBACK; }
function proposalNotes() { return (PROPOSALS.gradeNotes && PROPOSALS.gradeNotes.length) ? PROPOSALS.gradeNotes : PROPOSAL_GRADE_NOTES_FALLBACK; }
function proposalReviewRule() { return PROPOSALS.reviewRule || PROPOSAL_REVIEW_RULE_FALLBACK; }
function proposalTotalMax() { return Number(PROPOSALS.totalMax) || PROPOSAL_TOTAL_MAX_FALLBACK; }
function proposalGradeOfTotal(total) {
  if (total == null || !Number.isFinite(Number(total))) return null;
  const t = Number(total);
  if (t >= 101) return "가";
  if (t >= 86) return "나";
  if (t >= 71) return "다";
  return "라";
}
function proposalBand(key) { return proposalBands().find(b => b.key === key) || null; }
function cmResetForm() {
  PROPOSALS.committee = { editingId: null, reviewerName: (AUTH.user && AUTH.user.name) || "", reviewDate: kstTodayStr(), excluded: false, excludedReason: "", memo: "", scores: {}, levels: {} };
}
function cmEnsureDefaults() {
  const c = PROPOSALS.committee;
  if (!c.reviewDate) c.reviewDate = kstTodayStr();
  if (!c.reviewerName && c.editingId == null) c.reviewerName = (AUTH.user && AUTH.user.name) || "";
}
function finResetFromDetail() {
  const p = PROPOSALS.detail || {};
  PROPOSALS.finalForm = {
    chairName: p.chairName || (AUTH.user && AUTH.user.name) || "",
    finalDate: p.finalDate || kstTodayStr(),
    appliedScope: p.appliedScope || "",
    reviewOpinion: p.reviewOpinion || "",
    adjustedGrade: p.adjustedGrade || ""
  };
}
function cmScoresTotal(c) {
  let total = 0, filled = 0;
  for (const cr of proposalCriteriaList()) {
    const raw = c.scores[cr.key];
    const n = raw === "" || raw == null ? NaN : Number(raw);
    if (Number.isFinite(n)) { total += n; filled++; }
  }
  return { total: round1c(total), filled };
}
function cmSyncLevelFromScore(key, value) {
  const cr = proposalCriteriaList().find(x => x.key === key);
  if (!cr) return;
  const n = value === "" || value == null ? NaN : Number(value);
  if (!Number.isFinite(n)) { PROPOSALS.committee.levels[key] = null; return; }
  const idx = cr.presets.findIndex(p => p != null && Math.abs(p - n) < 1e-9);
  PROPOSALS.committee.levels[key] = idx >= 0 ? idx : null;
}
function cmCritHtml(cr) {
  const c = PROPOSALS.committee;
  const val = c.scores[cr.key] == null ? "" : c.scores[cr.key];
  const lv = c.levels[cr.key] == null ? -1 : Number(c.levels[cr.key]);
  const segs = cr.levels.map((label, i) => {
    const p = cr.presets[i];
    const on = lv === i;
    return `<button type="button" class="cm-seg${on ? " on" : ""}${p == null ? " is-free" : ""}" data-act="cmLevel" data-k="${esc(cr.key)}" data-i="${i}" aria-pressed="${on ? "true" : "false"}"><b>${esc(label)}</b><i>${p == null ? "직접 입력" : p + "점"}</i></button>`;
  }).join("");
  return `<div class="cm-crit" data-crit="${esc(cr.key)}">
    <div class="cm-crit-head">
      <div class="cm-crit-ttl"><b>${esc(cr.label)}</b><span class="cm-max">${cr.max}점</span></div>
      <div class="cm-score"><input class="cm-score-in" id="cmScore-${esc(cr.key)}" data-cm-score="${esc(cr.key)}" type="number" inputmode="decimal" min="0" max="${cr.max}" step="0.1" value="${esc(val)}" aria-label="${esc(cr.label)} 득점"><span>/ ${cr.max}</span></div>
    </div>
    <p class="cm-q">${esc(cr.question)}${cr.caption ? `<em>${esc(cr.caption)}</em>` : ""}</p>
    <div class="cm-segs" role="group" aria-label="${esc(cr.label)} 평가">${segs}</div>
  </div>`;
}
function committeeLiveHtml() {
  const c = PROPOSALS.committee;
  const max = proposalTotalMax();
  const crits = proposalCriteriaList();
  const st = cmScoresTotal(c);
  const grade = st.total > 0 ? proposalGradeOfTotal(st.total) : null;
  const band = grade ? proposalBand(grade) : null;
  const pct = Math.max(0, Math.min(100, Math.round(st.total / max * 100)));
  const desc = c.excluded ? "심사 제외(제척), 점수 미반영" : (band ? `${band.label} · ${band.desc}` : "6개 항목을 채점하면 예상 등급이 표시됩니다");
  return `<div class="cm-live-in">
    <div class="cm-live-top"><span class="cm-live-lb">실시간 총점</span><b id="cmTotalV">${st.total.toFixed(1)}<i> / ${max}</i></b><span class="pp-grade ${ppGradeClass(grade)}" id="cmGradeB">${c.excluded ? "제척" : (grade ? grade + " 등급" : "–")}</span></div>
    <div class="cm-pbar"><span id="cmTotalBar" style="width:${c.excluded ? 0 : pct}%"></span></div>
    <div class="cm-live-sub"><span id="cmLiveDesc">${esc(desc)}</span><span>${c.excluded ? "" : st.filled + "/" + crits.length + " 항목"}</span></div>
  </div>`;
}
function committeeFormHtml() {
  if (!isAdmin()) return "";
  cmEnsureDefaults();
  const c = PROPOSALS.committee;
  const editing = c.editingId != null ? (PROPOSALS.detailReviews || []).find(r => String(r.id) === String(c.editingId)) : null;
  const crits = proposalCriteriaList();
  return `<form class="card form-card cm-form" id="propCommitteeForm" autocomplete="off" novalidate>
    <div class="fc-title">${icon("clip", "sm")}위원회 심사표 <span class="cm-fc-sub">6개 항목 · 총 ${proposalTotalMax()}점</span>${editing ? `<span class="cm-editing">수정 중 · ${esc(editing.reviewerName)}</span>` : ""}</div>
    <div class="cm-live" id="cmLive">${committeeLiveHtml()}</div>
    <div class="fld-row">
      <div class="fld"><label for="cmName">심사위원 성명</label><input class="input" id="cmName" type="text" maxlength="40" placeholder="예: 홍길동" value="${esc(c.reviewerName)}"${editing ? " readonly" : ""}></div>
      <div class="fld"><label for="cmDate">심사일</label><input class="input" id="cmDate" type="date" value="${esc(c.reviewDate)}"></div>
    </div>
    <label class="cm-excl"><input type="checkbox" id="cmExcluded"${c.excluded ? " checked" : ""}><span class="cm-excl-t">심사 제외(제척)</span><em>${esc(proposalReviewRule())}</em></label>
    ${c.excluded ? `<div class="fld"><label for="cmReason">제척 사유 (선택)</label><input class="input" id="cmReason" type="text" maxlength="200" placeholder="예: 해당 파트 소속" value="${esc(c.excludedReason)}"></div>
      <div class="fp-note">${icon("info", "sm")}제척된 위원은 절사평균 계산에서 빠지며 점수는 입력하지 않습니다.</div>`
    : `<div class="cm-crits">${crits.map(cmCritHtml).join("")}</div>`}
    <div class="fld"><label for="cmMemo">메모 (선택)</label><input class="input" id="cmMemo" type="text" maxlength="500" value="${esc(c.memo)}" placeholder="심사 참고 메모"></div>
    <div class="form-msg" id="cmMsg"></div>
    <div class="form-actions">
      <span class="f-hint">${badge(c.excluded ? "심사 제외" : "유효 심사표", c.excluded ? "warn" : "info", true)} 같은 성명은 기존 심사표를 수정합니다</span>
      <div class="cm-acts">${editing ? `<button class="btn ghost" type="button" data-act="cmCancel">취소</button>` : ""}<button class="btn solid" id="cmSave" type="submit">${icon("check", "sm")}${editing ? "심사표 수정" : "심사표 저장"}</button></div>
    </div>
  </form>`;
}
function committeeReviewsHtml() {
  const admin = isAdmin();
  const reviews = PROPOSALS.detailReviews || [];
  if (!reviews.length) return "";
  const crits = proposalCriteriaList();
  return `<div class="cm-rv-list">${reviews.map(rv => {
    const excl = !!rv.excluded;
    return `<div class="cm-rv${excl ? " is-excl" : ""}" data-rid="${rv.id}">
      <div class="cm-rv-top">
        <span class="cm-rv-name">${esc(rv.reviewerName || "심사위원")}</span>
        ${excl ? `<span class="cm-tag is-warn">심사 제외</span>` : `<span class="pp-grade ${ppGradeClass(rv.grade)}">${esc(rv.grade || "–")}</span><b class="cm-rv-total">${esc(round1c(rv.total))}<i>/120</i></b>`}
        <span class="cm-rv-date">${esc(fpDateLabel(rv.reviewDate))}</span>
      </div>
      ${excl ? (rv.excludedReason ? `<div class="cm-rv-sub">사유 · ${esc(rv.excludedReason)}</div>` : `<div class="cm-rv-sub">제척 사유 미기재</div>`)
        : `<div class="cm-rv-sc">${crits.map(cr => `<span><i>${esc(cr.label)}</i><b>${rv.scores && rv.scores[cr.key] != null ? esc(rv.scores[cr.key]) : "-"}<em>/${cr.max}</em></b></span>`).join("")}</div>`}
      ${rv.memo ? `<div class="cm-rv-memo">${icon("chat", "sm")}${esc(rv.memo)}</div>` : ""}
      ${admin ? `<div class="cm-rv-acts"><button class="btn ghost sm" type="button" data-act="cmEdit" data-id="${rv.id}">${icon("filter", "sm")}수정</button><button class="btn ghost sm" type="button" data-act="cmDelete" data-id="${rv.id}">${icon("x", "sm")}삭제</button></div>` : ""}
    </div>`;
  }).join("")}</div>`;
}
function committeeBarsHtml(agg) {
  if (!agg || !agg.scores) return "";
  const crits = proposalCriteriaList();
  return `<div class="cm-bars">${crits.map(cr => {
    const v = Number(agg.scores[cr.key]) || 0;
    const pct = Math.max(0, Math.min(100, Math.round(v / cr.max * 100)));
    return `<div class="cm-bar" data-k="${esc(cr.key)}"><span class="cm-bar-l">${esc(cr.label)}</span><div class="cm-bar-track"><span class="cm-bar-fill" style="width:${pct}%"></span></div><span class="cm-bar-v"><b>${esc(round1c(v))}</b><i>/${cr.max}</i></span></div>`;
  }).join("")}</div>`;
}
function committeeSummaryHtml() {
  const p = PROPOSALS.detail || {};
  const agg = PROPOSALS.detailAggregate;
  const bands = proposalBands();
  const autoGrade = agg && agg.grade ? agg.grade : null;
  const adjusted = p.adjustedGrade || "";
  const finalGrade = adjusted || autoGrade || "";
  const band = finalGrade ? proposalBand(finalGrade) : null;
  const head = `<div class="cm-sum-head"><div class="fp-sec-h">${icon("clip", "sm")}산안위 등급 심사 <span class="cm-sum-sub">위원회 심사표 6개 항목 · ${proposalTotalMax()}점</span></div></div>`;
  if (!agg || !agg.validCount) {
    return `<div class="card pad cm-sum-card">${head}<div class="cm-empty">${icon("clip")}<b>아직 위원회 심사표가 없습니다</b><span>심사위원 채점이 3명 이상 모이면 최고점·최하점을 뺀 절사평균으로 등급이 자동 산출됩니다.</span></div></div>`;
  }
  const total = round1c(agg.total);
  const pct = Math.max(0, Math.min(100, Math.round(total / proposalTotalMax() * 100)));
  const dropped = agg.trimmed && agg.dropped ? `<span class="cm-chip">제외 최고 <b>${esc(agg.dropped.high)}</b> · 최저 <b>${esc(agg.dropped.low)}</b></span>` : "";
  return `<div class="card pad cm-sum-card" id="committeeSummary">
    ${head}
    <div class="cm-sum-top">
      <div class="cm-sum-grade"><span class="pp-grade cm-grade-big ${ppGradeClass(finalGrade)}">${esc(finalGrade)}</span>
        <div class="cm-sum-gtxt"><b>${esc(band ? band.label : finalGrade + " 등급")}</b><span>${esc(band ? band.desc : "")}</span>${band && band.action ? `<em>${esc(band.action)}</em>` : ""}</div></div>
      <div class="cm-sum-total"><b>${esc(total)}<i> / ${proposalTotalMax()}</i></b><div class="cm-pbar cm-pbar-sum"><span style="width:${pct}%"></span></div><span class="cm-sum-method">${esc(agg.methodLabel || "")}</span></div>
    </div>
    <div class="cm-sum-chips">
      <span class="cm-chip">유효 위원 <b>${agg.validCount}명</b></span><span class="cm-chip">제척 <b>${agg.excludedCount}명</b></span>${dropped}
      ${adjusted && autoGrade && adjusted !== autoGrade ? `<span class="cm-chip is-warn">조정 등급 <b>${esc(adjusted)}</b> · 자동 ${esc(autoGrade)}</span>` : ""}
      ${p.appliedScope ? `<span class="cm-chip is-ok">${esc(p.appliedScope)}</span>` : ""}${p.award ? `<span class="cm-award is-on">${icon("star", "sm")}대표이사 시상 대상</span>` : ""}
    </div>
    ${committeeBarsHtml(agg)}
    <div class="cm-bands">${bands.map(b => `<span class="cm-band${finalGrade === b.key ? " on" : ""}"><b>${esc(b.key)}</b><i>${esc(b.range)}</i></span>`).join("")}</div>
    ${p.hasFinal ? `<div class="cm-final-info"><div><span>최종 확정</span><b>${esc(fpDateLabel(p.finalDate) || "-")}${p.chairName ? " · 심사위원장 " + esc(p.chairName) : ""}</b></div>${p.reviewOpinion ? `<p class="cm-final-op">${icon("chat", "sm")}${esc(p.reviewOpinion)}</p>` : ""}</div>` : ""}
  </div>`;
}
function finalFormHtml() {
  if (!isAdmin()) return "";
  const p = PROPOSALS.detail || {};
  const f = PROPOSALS.finalForm;
  const agg = PROPOSALS.detailAggregate;
  const autoGrade = agg && agg.grade ? agg.grade : "";
  const scopes = proposalScopesList();
  const notes = proposalNotes();
  const award = f.appliedScope === "전 그룹" || f.appliedScope === "일부 그룹";
  return `<form class="card form-card cm-final-form" id="propFinalForm" autocomplete="off" novalidate>
    <div class="fc-title">${icon("checkc", "sm")}최종 심사표 확정 <span class="cm-fc-sub">관리자 · 심사위원장</span></div>
    <div class="fld-row">
      <div class="fld"><label for="finChair">심사위원장</label><input class="input" id="finChair" type="text" maxlength="40" value="${esc(f.chairName)}" placeholder="심사위원장 성명"></div>
      <div class="fld"><label for="finDate">심사일</label><input class="input" id="finDate" type="date" value="${esc(f.finalDate)}"></div>
    </div>
    <div class="fld"><label>적용(확대) 범위</label>
      <div class="cm-scopes" role="group" aria-label="적용 범위">${scopes.map(s => `<button type="button" class="cm-scope${f.appliedScope === s ? " on" : ""}" data-act="finScope" data-v="${esc(s)}" aria-pressed="${f.appliedScope === s ? "true" : "false"}">${esc(s)}</button>`).join("")}</div>
      <div class="cm-award${award ? " is-on" : ""}" id="finAward"${award ? "" : " hidden"}>${icon("star", "sm")}'전 그룹 · 일부 그룹' 확대 적용 → <b>대표이사 시상 대상</b>(연말 시상)</div>
    </div>
    <div class="fld"><label>등급 조정 <em class="cm-opt">원칙: 자동 등급 유지 · 검토에 따라 조정 가능</em></label>
      <div class="cm-adj" role="group" aria-label="등급 조정"><button type="button" class="cm-adjbtn${f.adjustedGrade === "" ? " on" : ""}" data-act="finGrade" data-v="" aria-pressed="${f.adjustedGrade === "" ? "true" : "false"}">자동${autoGrade ? ` (${esc(autoGrade)})` : ""}</button>${["가", "나", "다", "라"].map(g => `<button type="button" class="cm-adjbtn${f.adjustedGrade === g ? " on" : ""}" data-act="finGrade" data-v="${g}" aria-pressed="${f.adjustedGrade === g ? "true" : "false"}">${g} 등급</button>`).join("")}</div>
    </div>
    <div class="fld"><label for="finOpinion">검토 의견</label><textarea class="input" id="finOpinion" rows="2" maxlength="1000" placeholder="확대 범위·등급에 대한 검토 의견을 적어 주세요">${esc(f.reviewOpinion)}</textarea></div>
    <div class="cm-notes">${notes.map(n => `<div>${icon("info", "sm")}${esc(n)}</div>`).join("")}</div>
    <div class="form-msg" id="finMsg"></div>
    <div class="form-actions"><span class="f-hint">${badge(p.hasFinal ? "최종 확정 " + (p.finalLabel || "") : "미확정", p.hasFinal ? "ok" : "info", true)} 확정 시 상태가 '채택·시행'으로 바뀝니다</span><button class="btn solid" id="finSave" type="submit">${icon("check", "sm")}최종 심사표 확정</button></div>
  </form>`;
}
function pdLevelCells(cr, value) {
  let mark = -1;
  if (value != null && Number.isFinite(Number(value))) {
    const pos = Math.max(0, Math.min(4, Math.round(Number(value) / cr.max * 4)));
    mark = 4 - pos;
  }
  return cr.levels.map((lv, i) => `<td class="lv${i === mark ? " is-mark" : ""}">${i === mark ? "○" : ""}</td>`).join("");
}
function gradeBandsPrintTable(activeKey) {
  const bands = proposalBands();
  return `<table class="pd-print-grade"><tr>${bands.map(b => `<th${activeKey === b.key ? ' class="is-on"' : ""}>${esc(b.key)} 등급<br><span>${esc(b.desc)}</span></th>`).join("")}</tr><tr>${bands.map(b => `<td>${esc(b.range)}</td>`).join("")}</tr></table>`;
}
function committeeSheetPrintHtml(p, rv) {
  const crits = proposalCriteriaList();
  const rows = crits.map(cr => {
    const v = rv.scores && rv.scores[cr.key] != null ? Number(rv.scores[cr.key]) : null;
    return `<tr><td class="k">${esc(cr.label)}<br>(${cr.max})</td><td class="q">${esc(cr.question)}${cr.caption ? " (" + esc(cr.caption) + ")" : ""}</td>${pdLevelCells(cr, v)}<td class="sc">${v == null ? "" : esc(round1c(v))}</td></tr>`;
  }).join("");
  return `<section class="pd-sheet pd-sheet-committee">
    <h1 class="pd-print-title">안전보건 개선제안 심사표(위원회 심사)</h1>
    <table class="pd-print-meta"><tr><th>심사일</th><td>${esc(fpDateLabel(rv.reviewDate))}</td><th>심사위원</th><td>${esc(rv.reviewerName || "")} (인)</td></tr><tr><th>제 목</th><td colspan="3">${esc(p.title || "")}</td></tr></table>
    <table class="pd-print-table pd-sheet-table"><colgroup><col style="width:14%"><col style="width:30%"><col style="width:8.4%"><col style="width:8.4%"><col style="width:8.4%"><col style="width:8.4%"><col style="width:8.4%"><col style="width:14%"></colgroup>
      <thead><tr><th rowspan="2">항목(배점)</th><th rowspan="2">착안사항</th><th colspan="5">평가점수</th><th rowspan="2">득점</th></tr><tr>${crits[0].levels.map(lv => `<th class="lv">${esc(lv)}</th>`).join("")}</tr></thead>
      <tbody>${rows}</tbody>
      <tfoot><tr><th colspan="7" class="total">합 계(총 ${proposalTotalMax()}점)</th><td class="sc total">${esc(round1c(rv.total))}</td></tr></tfoot>
    </table>
    <p class="pd-print-rule"> * 심사위원 전체 평가 中 최고점/최하점을 제외한 평균 점수 반영</p>
    <p class="pd-print-rule"> * ${esc(proposalReviewRule())}</p>
    <h2 class="pd-print-h2">□ 득점에 따른 등급 적용 기준</h2>
    ${gradeBandsPrintTable(rv.grade)}
    <p class="pd-print-rule"> * [가 등급] → 본사 안전보건그룹 검토, [나 등급] → 사업팀 검토 진행</p>
    <p class="pd-print-rule"> * ${esc(proposalNotes()[1] || "")}</p>
    ${rv.memo ? `<p class="pd-print-rule">비고: ${esc(rv.memo)}</p>` : ""}
  </section>`;
}
function finalSheetPrintHtml(p, agg) {
  const crits = proposalCriteriaList();
  const finalGrade = p.adjustedGrade || (agg && agg.grade) || "";
  const scopes = proposalScopesList();
  const notes = proposalNotes();
  const bodyRows = crits.map((cr, idx) => {
    const v = agg && agg.scores && agg.scores[cr.key] != null ? Number(agg.scores[cr.key]) : null;
    return `<tr>${idx === 0 ? `<th class="grp" rowspan="${crits.length}">산업안전보건위원회 심사</th>` : ""}<td class="k">${esc(cr.label)}<br>(${cr.max})</td><td class="q">${esc(cr.question)}${cr.caption ? " (" + esc(cr.caption) + ")" : ""}</td>${pdLevelCells(cr, v)}<td class="sc">${v == null ? "" : esc(round1c(v))}</td></tr>`;
  }).join("");
  const total = agg && agg.total != null ? agg.total : "";
  const scope = p.appliedScope || "";
  return `<section class="pd-sheet pd-sheet-final">
    <h1 class="pd-print-title">안전보건 개선제안 심사표(최종 심사)</h1>
    <table class="pd-print-meta"><tr><th>심사일</th><td>${esc(fpDateLabel(p.finalDate))}</td><th>심사위원장</th><td>${esc(p.chairName || "")} (인)</td></tr><tr><th>제 목</th><td colspan="3">${esc(p.title || "")}</td></tr></table>
    <table class="pd-print-table pd-sheet-table pd-final-table"><colgroup><col style="width:5%"><col style="width:11%"><col style="width:29%"><col style="width:9.4%"><col style="width:9.4%"><col style="width:9.4%"><col style="width:9.4%"><col style="width:9.4%"><col style="width:8%"></colgroup>
      <thead><tr><th rowspan="2">구분</th><th rowspan="2">항목(배점)</th><th rowspan="2">착안사항</th><th colspan="5">평가점수</th><th rowspan="2">득점</th></tr><tr>${crits[0].levels.map(lv => `<th class="lv">${esc(lv)}</th>`).join("")}</tr></thead>
      <tbody>${bodyRows}<tr class="grade-row"><th colspan="2">적용 등급</th><td class="g" colspan="4">${esc(finalGrade ? finalGrade + " 등급" : "-")}</td><td class="sc" colspan="3">${esc(total)} / ${proposalTotalMax()}</td></tr></tbody>
    </table>
    <p class="pd-print-rule"> * 심사위원 전체 평가 中 최고점/최하점을 제외한 평균 점수 반영 (${esc(agg && agg.methodLabel ? agg.methodLabel : "")})</p>
    <p class="pd-print-rule pd-opinion-line">□ '${esc(finalGrade)} 등급' ${esc(scope ? scope + " " : "")}검토 의견 <span class="pd-si">(${esc(p.chairName || "심사위원장")} (인))</span></p>
    <table class="pd-print-table pd-scope-table"><colgroup><col style="width:12%"><col style="width:12%"><col style="width:12%"><col style="width:12%"><col style="width:12%"><col style="width:12%"><col style="width:28%"></colgroup>
      <thead><tr><th rowspan="2">항목</th><th colspan="5">확대 범위</th><th rowspan="2">검토 의견</th></tr><tr>${scopes.map(s => `<th class="lv">${esc(s)}</th>`).join("")}</tr></thead>
      <tbody><tr><td>적용 범위</td>${scopes.map(s => `<td class="lv${s === scope ? " is-mark" : ""}">${s === scope ? "○" : ""}</td>`).join("")}<td class="op">${esc(p.reviewOpinion || "")}</td></tr></tbody>
    </table>
    <p class="pd-print-rule"> * ${esc(notes[0] || "")}</p>
    <p class="pd-print-rule"> * ${esc(notes[1] || "")}</p>
  </section>`;
}
function applyProposalPayload(res) {
  if (!res) return;
  if (res.proposal) { PROPOSALS.detail = res.proposal; PROPOSALS.detailId = String(res.proposal.id); }
  if (Array.isArray(res.reviews)) PROPOSALS.detailReviews = res.reviews;
  if (res.aggregate !== undefined) PROPOSALS.detailAggregate = res.aggregate;
  if (Array.isArray(res.criteria) && res.criteria.length) PROPOSALS.criteria = res.criteria;
  if (Array.isArray(res.gradeBands) && res.gradeBands.length) PROPOSALS.gradeBands = res.gradeBands;
  if (Array.isArray(res.scopes) && res.scopes.length) PROPOSALS.scopes = res.scopes;
  if (typeof res.reviewRule === "string") PROPOSALS.reviewRule = res.reviewRule;
  if (Array.isArray(res.gradeNotes) && res.gradeNotes.length) PROPOSALS.gradeNotes = res.gradeNotes;
  if (res.totalMax) PROPOSALS.totalMax = res.totalMax;
  PROPOSALS.detailErr = ""; PROPOSALS.detailLoading = false;
  finResetFromDetail();
}
async function onCommitteeSubmit() {
  const p = PROPOSALS.detail; if (!p) return;
  const c = PROPOSALS.committee;
  const msg = $("#cmMsg"), btn = $("#cmSave");
  const showErr = m => { if (msg) { msg.textContent = m; msg.classList.add("on"); } toast(m, "alert"); };
  if (msg) msg.classList.remove("on");
  const nm = (($("#cmName") && $("#cmName").value) || "").trim(); if (nm) c.reviewerName = nm;
  const dt = (($("#cmDate") && $("#cmDate").value) || "").trim(); if (dt) c.reviewDate = dt;
  if (($("#cmExcluded") && $("#cmExcluded").checked) !== undefined) c.excluded = !!($("#cmExcluded") && $("#cmExcluded").checked);
  if (!String(c.reviewerName || "").trim()) return showErr("심사위원 성명을 입력해 주세요.");
  const scores = {};
  if (!c.excluded) {
    for (const cr of proposalCriteriaList()) {
      const inp = $("#cmScore-" + cr.key);
      const raw = inp ? inp.value : (c.scores[cr.key] == null ? "" : c.scores[cr.key]);
      const v = raw === "" ? null : Number(raw);
      if (v == null || !Number.isFinite(v) || v < 0 || v > cr.max || Math.abs(v - round1c(v)) > 1e-9) {
        return showErr(`‘${cr.label}’ 점수는 0~${cr.max} 사이, 0.1 단위로 입력해 주세요.`);
      }
      scores[cr.key] = round1c(v); c.scores[cr.key] = String(scores[cr.key]);
    }
  }
  const body = { reviewerName: c.reviewerName.trim(), reviewDate: c.reviewDate || undefined, excluded: !!c.excluded,
    excludedReason: c.excluded ? ((($("#cmReason") && $("#cmReason").value) || c.excludedReason || "").trim()) : "",
    memo: (($("#cmMemo") && $("#cmMemo").value) || c.memo || "").trim(), scores };
  if (c.editingId != null) body.reviewId = Number(c.editingId);
  if (btn) { btn.disabled = true; btn.textContent = "저장 중…"; }
  try {
    const res = await api(`/api/proposals/${encodeURIComponent(p.id)}/reviews`, { method: "POST", body });
    applyProposalPayload(res); cmResetForm();
    toast("위원회 심사표를 저장했습니다", "check");
    paintProposalDetail(); refreshBootstrap().catch(() => {}); loadWorkSummary();
  } catch (err) {
    showErr(err.message || "심사표를 저장하지 못했습니다.");
    if (btn) { btn.disabled = false; btn.innerHTML = `${icon("check", "sm")}심사표 저장`; }
  }
}
async function onCommitteeDelete(rid) {
  const p = PROPOSALS.detail; if (!p) return;
  const rv = (PROPOSALS.detailReviews || []).find(r => String(r.id) === String(rid));
  if (typeof confirm === "function" && !confirm(`'${rv ? rv.reviewerName : "심사위원"}'의 위원회 심사표를 삭제할까요?`)) return;
  try {
    const res = await api(`/api/proposals/${encodeURIComponent(p.id)}/reviews/${encodeURIComponent(rid)}`, { method: "DELETE" });
    applyProposalPayload(res);
    if (String(PROPOSALS.committee.editingId) === String(rid)) cmResetForm();
    toast("위원회 심사표를 삭제했습니다", "check");
    paintProposalDetail();
  } catch (err) { toast(err.message || "심사표를 삭제하지 못했습니다.", "alert"); }
}
function onCommitteeEdit(rid) {
  const rv = (PROPOSALS.detailReviews || []).find(r => String(r.id) === String(rid));
  if (!rv) return;
  const levels = {}, scores = {};
  for (const cr of proposalCriteriaList()) {
    const v = rv.scores && rv.scores[cr.key] != null ? rv.scores[cr.key] : "";
    scores[cr.key] = v === "" ? "" : String(v);
    const idx = cr.presets.findIndex(p => p != null && Number(v) === p);
    levels[cr.key] = idx >= 0 ? idx : null;
  }
  PROPOSALS.committee = { editingId: rv.id, reviewerName: rv.reviewerName || "", reviewDate: rv.reviewDate || kstTodayStr(), excluded: !!rv.excluded, excludedReason: rv.excludedReason || "", memo: rv.memo || "", scores, levels };
  paintProposalDetail();
  const form = $("#propCommitteeForm");
  if (form && form.scrollIntoView) form.scrollIntoView({ behavior: "smooth", block: "start" });
}
async function onFinalSubmit() {
  const p = PROPOSALS.detail; if (!p) return;
  const f = PROPOSALS.finalForm; const msg = $("#finMsg"), btn = $("#finSave");
  const showErr = m => { if (msg) { msg.textContent = m; msg.classList.add("on"); } toast(m, "alert"); };
  if (msg) msg.classList.remove("on");
  f.chairName = (($("#finChair") && $("#finChair").value) || f.chairName || "").trim();
  f.finalDate = (($("#finDate") && $("#finDate").value) || f.finalDate || "").trim();
  f.reviewOpinion = (($("#finOpinion") && $("#finOpinion").value) || f.reviewOpinion || "").trim();
  if (!f.chairName) return showErr("심사위원장 성명을 입력해 주세요.");
  if (btn) { btn.disabled = true; btn.textContent = "확정 중…"; }
  try {
    const res = await api(`/api/proposals/${encodeURIComponent(p.id)}/final`, { method: "PATCH", body: { chairName: f.chairName, finalDate: f.finalDate, appliedScope: f.appliedScope || "", reviewOpinion: f.reviewOpinion, adjustedGrade: f.adjustedGrade || "" } });
    applyProposalPayload(res);
    toast("최종 심사표를 확정했습니다", "check");
    paintProposalDetail(); refreshBootstrap().catch(() => {}); loadWorkSummary();
  } catch (err) {
    showErr(err.message || "최종 심사표를 확정하지 못했습니다.");
    if (btn) { btn.disabled = false; btn.innerHTML = `${icon("check", "sm")}최종 심사표 확정`; }
  }
}
function cmPaintLive() { const box = $("#cmLive"); if (box) box.innerHTML = committeeLiveHtml(); }
function cmPaintCritButtons(key) {
  const wrap = document.querySelector(`.cm-crit[data-crit="${key}"] .cm-segs`); if (!wrap) return;
  const lv = PROPOSALS.committee.levels[key];
  wrap.querySelectorAll(".cm-seg").forEach(b => { const on = Number(b.dataset.i) === Number(lv); if (b.classList.contains("on") !== on) b.classList.toggle("on", on); const ap = on ? "true" : "false"; if (b.getAttribute("aria-pressed") !== ap) b.setAttribute("aria-pressed", ap); });
}
/* v35 — 최종 심사표 적용 범위·등급 조정 버튼도 제자리 갱신 (전체 innerHTML 교체 금지) */
function finPaintScopeButtons() {
  const f = PROPOSALS.finalForm;
  document.querySelectorAll("#propFinalForm .cm-scope").forEach(b => {
    const on = (b.dataset.v || "") === (f.appliedScope || "");
    if (b.classList.contains("on") !== on) b.classList.toggle("on", on);
    const ap = on ? "true" : "false"; if (b.getAttribute("aria-pressed") !== ap) b.setAttribute("aria-pressed", ap);
  });
  const award = f.appliedScope === "전 그룹" || f.appliedScope === "일부 그룹";
  const aw = $("#finAward");
  if (aw) {
    if (aw.hidden === award) aw.hidden = !award;
    if (aw.classList.contains("is-on") !== award) aw.classList.toggle("is-on", award);
  }
}
function finPaintGradeButtons() {
  const g = PROPOSALS.finalForm.adjustedGrade || "";
  document.querySelectorAll("#propFinalForm .cm-adjbtn").forEach(b => {
    const on = (b.dataset.v || "") === g;
    if (b.classList.contains("on") !== on) b.classList.toggle("on", on);
    const ap = on ? "true" : "false"; if (b.getAttribute("aria-pressed") !== ap) b.setAttribute("aria-pressed", ap);
  });
}

/* ---------- 1) 산안위 개선제안 (#/proposals) ---------- */
function proposalFilterChipsHtml() {
  const s = PROPOSALS.summary || {};
  const list = [
    { k: "all", l: "전체", n: s.total || 0 },
    { k: "submitted", l: "심사 대기", n: s.submitted || 0 },
    { k: "reviewing", l: "심사 중", n: s.reviewing || 0 },
    { k: "adopted", l: "채택·시행", n: s.adopted || 0 },
    { k: "hold", l: "보류", n: s.hold || 0 }
  ];
  return list.map(f => `<button type="button" class="chip${PROPOSALS.statusFilter === f.k ? " on" : ""}" data-act="propFilter" data-f="${f.k}">${f.l} <span class="n">${f.n}</span></button>`).join("");
}
function ppCardHtml(p) {
  const sel = !!(PROPOSALS.sel && PROPOSALS.sel[p.id]);
  return `<a class="card fp-card pp-card" href="#/proposals/p/${p.id}">
    <div class="fp-card-top">
      ${isAdmin() ? `<button type="button" class="pp-selbox${sel ? " on" : ""}" data-act="propSel" data-id="${p.id}" aria-pressed="${sel ? "true" : "false"}" title="PDF 일괄 인쇄에 선택">${sel ? `${icon("check", "sm")}선택됨` : "선택"}</button>` : ""}
      ${badge(p.statusLabel || PROPOSAL_STATUS_LABEL[p.status] || p.status, PROPOSAL_STATUS_TONE[p.status] || "neutral")}
      ${p.grade ? `<span class="pp-grade ${ppGradeClass(p.grade)}">${esc(p.grade)}</span>` : ""}
      ${p.score != null ? `<span class="pp-score">${esc(p.score)}점</span>` : ""}
      ${p.finalGrade && p.finalGrade !== p.grade ? `<span class="pp-grade ${ppGradeClass(p.finalGrade)}">${esc(p.finalGrade)}</span>` : ""}
      ${p.committee && p.committee.total != null ? `<span class="pp-score pp-cm-score">${esc(round1c(p.committee.total))}/120</span>` : ""}
      ${p.award ? `<span class="pp-award">${icon("star", "sm")}시상</span>` : ""}
      <span class="pp-cat">${esc(p.category || "분류 없음")}</span>
    </div>
    <div class="fp-card-title">${esc(p.title)}</div>
    <div class="fp-card-desc">${esc(p.problem || "")}</div>
    <div class="fp-card-foot">
      <span class="fp-meta-i">${icon("user", "sm")}${esc(p.userName || "운영")}</span>
      ${p.deptPath ? `<span class="fp-meta-i">${icon("building", "sm")}${esc(p.deptPath)}</span>` : ""}
      <span class="fp-meta-i">${icon("pin", "sm")}${esc(p.zone || "구역 미지정")}</span>
      <span class="fp-meta-i">${icon("clock", "sm")}${esc(p.createdLabel || "")}</span>
      <span class="fp-arrow">${icon("chev", "sm")}</span>
    </div>
  </a>`;
}
function proposalListHtml() {
  if (PROPOSALS.err) return `<div class="card rep-state is-err">${icon("alert")}<b>개선제안을 불러오지 못했습니다</b><span>${esc(PROPOSALS.err)}</span><button class="btn ghost sm" type="button" data-act="propRetry">${icon("refresh", "sm")}다시 불러오기</button></div>`;
  if (PROPOSALS.loading && !PROPOSALS.items.length) return `<div class="card empty">${icon("clock")}<b>개선제안을 불러오는 중입니다</b><span>잠시만 기다려 주세요.</span></div>`;
  if (!PROPOSALS.loaded) return `<div class="card empty">${icon("clock")}<b>개선제안을 불러오는 중입니다</b><span>잠시만 기다려 주세요.</span></div>`;
  if (!PROPOSALS.items.length) {
    const filtered = PROPOSALS.statusFilter !== "all" || PROPOSALS.q;
    return `<div class="card"><div class="empty">${icon("file")}<b>${filtered ? "조건에 맞는 개선제안이 없습니다" : "아직 등록된 개선제안이 없습니다"}</b><span>${filtered ? "다른 상태·검색어로 찾아보세요." : "쓰기 탭에서 첫 개선제안을 써 보세요."}</span></div></div>`;
  }
  return `<div class="fp-list">${PROPOSALS.items.map(ppCardHtml).join("")}</div>`;
}
function pageProposals() {
  const zones = patrolZones();
  const cur = workTab(["write", "list"]);
  const wait = isAdmin() && WORK && WORK.proposals ? Number(WORK.proposals.pending) || 0 : 0;
  return `<div class="page fp-page pp-page">
    <div class="pagehead compact">
      <div class="grow">
        <h2 class="ptitle">산안위 개선제안</h2>
        <p class="desc">현장의 개선 아이디어를 제안하고, 산업안전보건위원회가 6개 항목(${proposalTotalMax()}점) 위원회 심사표로 채점해 가·나·다·라 등급으로 심사합니다.</p>
      </div>
    </div>
    ${viewTabsHtml("propTabs", "개선제안", [{ k: "write", t: "쓰기" }, { k: "list", t: "기록", n: wait, pre: "대기 " }], cur)}
    ${viewPanelHtml("propTabs", "write", cur, `${draftBarHtml("proposal")}
    <form class="card form-card" id="propForm" autocomplete="off" novalidate>
      <div class="fld"><label for="propTitle">제목</label><input class="input" id="propTitle" type="text" maxlength="160" placeholder="예: 검색대 앞 바닥 미끄럼 방지 매트 설치"></div>
      <div class="fld-row">
        <div class="fld"><label for="propCategory">분류</label><select class="select" id="propCategory">${PROPOSAL_CATS.map(c => `<option value="${esc(c)}">${esc(c)}</option>`).join("")}</select></div>
        <div class="fld"><label for="propZone">구역 / 게이트</label><select class="select" id="propZone">${zones.map(z => `<option value="${esc(z)}">${esc(z)}</option>`).join("")}</select></div>
      </div>
      <div class="fld"><label for="propProblem">현황 · 문제점</label><textarea class="input" id="propProblem" rows="2" maxlength="2000" placeholder="현장에서 겪은 불편·위험을 적어 주세요"></textarea></div>
      <div class="fld"><label for="propPlan">개선방안</label><textarea class="input" id="propPlan" rows="2" maxlength="2000" placeholder="어떻게 개선할지 적어 주세요"></textarea></div>
      <div class="fld"><label for="propEffect">기대효과 (선택)</label><textarea class="input" id="propEffect" rows="2" maxlength="1000" placeholder="개선 후 기대되는 효과"></textarea></div>
      <div class="fld"><label for="propPhoto">사진 첨부 (선택)</label><input class="ps-file-input" id="propPhoto" type="file" accept="image/*,.heic,.heif"></div>
      <div class="form-msg" id="propMsg"></div>
      <div class="form-actions">
        <span class="f-hint">${badge(myDeviceLabel(), "info", true)} 제안은 심사 대기로 등록됩니다</span>
        <button class="btn solid" id="propSubmit" type="submit">${icon("check", "sm")}제안 제출</button>
      </div>
    </form>`)}
    ${viewPanelHtml("propTabs", "list", cur, `<div class="card fp-toolbar">
      <div class="fp-search">${icon("search", "sm")}<input class="input" id="propQ" type="search" placeholder="제목 · 내용 · 작성자 · 등급 검색" aria-label="개선제안 검색" value="${esc(PROPOSALS.q)}"></div>
      <div class="chips fp-chips" id="propChips">${proposalFilterChipsHtml()}</div>
    </div>
    <div id="propSelBar">${propSelBarHtml()}</div>
    <div class="fp-list" id="propList">${proposalListHtml()}</div>
    ${xpToolbarHtml("proposals", `<a class="btn ghost sm" id="propCsvLink" href="/api/proposals/export.csv" download>${icon("download", "sm")}엑셀(CSV) 받기</a><a class="btn ghost sm" id="propCommitteeCsvLink" href="/api/proposals/export-reviews.csv" download>${icon("clip", "sm")}위원회 심사표 CSV</a><a class="btn ghost sm" id="propFinalCsvLink" href="/api/proposals/export-final.csv" download>${icon("checkc", "sm")}최종 심사표 CSV</a>`)}`)}
  </div>`;
}
async function loadProposals() {
  PROPOSALS.loading = true; PROPOSALS.err = "";
  try {
    const qs = new URLSearchParams();
    if (PROPOSALS.statusFilter && PROPOSALS.statusFilter !== "all") qs.set("status", PROPOSALS.statusFilter);
    if (PROPOSALS.q) qs.set("q", PROPOSALS.q);
    const res = await api("/api/proposals" + (qs.toString() ? "?" + qs.toString() : ""));
    PROPOSALS.items = res.proposals || [];
    PROPOSALS.summary = res.summary || null;
    if (PROPOSALS.sel && Object.keys(PROPOSALS.sel).length) {
      const alive = new Set(PROPOSALS.items.map(x => String(x.id)));
      Object.keys(PROPOSALS.sel).forEach(k => { if (!alive.has(String(k))) delete PROPOSALS.sel[k]; });
    }
    if (Array.isArray(res.categories) && res.categories.length) PROPOSALS.categories = res.categories;
    if (Array.isArray(res.grades) && res.grades.length) PROPOSALS.grades = res.grades;
    if (Array.isArray(res.statuses)) PROPOSALS.statuses = res.statuses;
    if (Array.isArray(res.criteria) && res.criteria.length) PROPOSALS.criteria = res.criteria;
    if (Array.isArray(res.gradeBands) && res.gradeBands.length) PROPOSALS.gradeBands = res.gradeBands;
    if (Array.isArray(res.scopes) && res.scopes.length) PROPOSALS.scopes = res.scopes;
    if (typeof res.reviewRule === "string") PROPOSALS.reviewRule = res.reviewRule;
    if (Array.isArray(res.gradeNotes) && res.gradeNotes.length) PROPOSALS.gradeNotes = res.gradeNotes;
    if (res.totalMax) PROPOSALS.totalMax = res.totalMax;
    PROPOSALS.loaded = true;
  } catch (err) {
    PROPOSALS.err = err.message || "개선제안을 불러오지 못했습니다.";
    PROPOSALS.items = [];
    PROPOSALS.loaded = true;
  } finally {
    PROPOSALS.loading = false;
    const { segs } = parseHash();
    if ((segs[0] || "") === "proposals" && !segs[1]) paintProposals();
  }
}
function paintProposals() {
  const list = $("#propList"); if (list) list.innerHTML = proposalListHtml();
  const chips = $("#propChips"); if (chips) chips.innerHTML = proposalFilterChipsHtml();
  const bar = $("#propSelBar"); if (bar) bar.innerHTML = propSelBarHtml();
  xpRefresh("proposals");
}
async function onProposalSubmit() {
  const val = id => (($("#" + id) && $("#" + id).value) || "").trim();
  const title = val("propTitle"), category = val("propCategory"), zone = val("propZone");
  const problem = val("propProblem"), plan = val("propPlan"), effect = val("propEffect");
  const msg = $("#propMsg"), btn = $("#propSubmit");
  const showErr = m => { if (msg) { msg.textContent = m; msg.classList.add("on"); } toast(m, "alert"); };
  if (msg) msg.classList.remove("on");
  if (!title) return showErr("제안 제목을 입력해 주세요.");
  if (!problem) return showErr("현황·문제점을 입력해 주세요.");
  if (!plan) return showErr("개선방안을 입력해 주세요.");
  const f = ($("#propPhoto") && $("#propPhoto").files || [])[0];
  if (btn) { btn.disabled = true; btn.textContent = "제출 중…"; }
  try {
    const photoAttachmentId = f ? await uploadPhotoFile(f) : null;
    const res = await api("/api/proposals", { method: "POST", body: { title, category, zone, problem, plan, effect, photoAttachmentId } });
    toast("개선제안을 접수했습니다", "check");
    draftClear("proposal");
    refreshBootstrap().catch(() => {});
    if (res && res.proposal && res.proposal.id) {
      PROPOSALS.statusFilter = "all"; PROPOSALS.q = "";
      go("#/proposals/p/" + res.proposal.id);
    } else { PROPOSALS.loaded = false; loadProposals(); }
  } catch (err) {
    showErr(err.message || "제안을 저장하지 못했습니다.");
  } finally {
    if (btn) { btn.disabled = false; btn.innerHTML = `${icon("check", "sm")}제안 제출`; }
  }
}
function proposalPrintHtml(p) {
  if (!p) return "";
  const isCur = !!(PROPOSALS.detail && String(PROPOSALS.detail.id) === String(p.id));
  const reviews = isCur && Array.isArray(PROPOSALS.detailReviews) ? PROPOSALS.detailReviews : (Array.isArray(p.reviews) ? p.reviews : []);
  const agg = isCur && PROPOSALS.detailAggregate ? PROPOSALS.detailAggregate : (p.committee || null);
  const hasAgg = !!(agg && agg.validCount);
  const hasLegacy = !!(p.grade || p.score != null || p.review || p.rewardPlan);
  const legacy = !hasAgg || hasLegacy;
  const legacyHtml = legacy ? `
    <h1 class="pd-print-title">산업안전보건위원회 개선제안 심사 결과서</h1>
    <p class="pd-print-sub">휴먼TSS 시설·안전 포털 — HS2사업팀</p>
    <table class="pd-print-meta">
      <tr><th>제안 번호</th><td>제 ${esc(p.id)} 호</td><th>접수일시</th><td>${esc(docStamp(p.createdAt) || p.createdLabel || "")}</td></tr>
      <tr><th>작성자</th><td>${esc(p.userName || "")}</td><th>부서</th><td>${esc(p.deptPath || "-")}</td></tr>
      <tr><th>구역</th><td>${esc(p.zone || "-")}</td><th>분류</th><td>${esc(p.category || "-")}</td></tr>
    </table>
    <table class="pd-print-table" style="margin-top:8px">
      <tr><th>제목</th><td>${esc(p.title)}</td></tr>
      <tr><th>현황 · 문제점</th><td>${esc(p.problem || "")}</td></tr>
      <tr><th>개선방안</th><td>${esc(p.plan || "")}</td></tr>
      <tr><th>기대효과</th><td>${esc(p.effect || "-")}</td></tr>
      ${p.photoUrl ? `<tr><th>첨부 사진</th><td><img class="pd-print-photo" src="${esc(p.photoUrl)}" alt="첨부 사진"></td></tr>` : ""}
    </table>
    <h2 class="pd-print-h2">산업안전보건위원회 심사 결과</h2>
    <table class="pd-print-table">
      <tr><th>심사 상태</th><td>${esc(p.statusLabel || "")}</td></tr>
      <tr><th>심사 등급</th><td>${esc(p.grade || "미심사")}</td></tr>
      <tr><th>심사 점수</th><td>${p.score == null ? "-" : esc(p.score) + "점 / 100점"}</td></tr>
      <tr><th>심사평</th><td>${esc(p.review || "-")}</td></tr>
      <tr><th>포상 · 적용계획</th><td>${esc(p.rewardPlan || "-")}</td></tr>
      <tr><th>심사자</th><td>${esc(p.reviewerName || "-")}</td></tr>
      <tr><th>심사일시</th><td>${esc(docStamp(p.reviewedAt) || p.reviewedLabel || "-")}</td></tr>
    </table>
    <p class="pd-print-foot">휴먼TSS · HS2사업팀 — 산업안전보건위원회 개선제안 심사 결과서</p>` : "";
  const sheets = hasAgg ? (reviews.filter(rv => !rv.excluded).map(rv => committeeSheetPrintHtml(p, rv)).join("") + finalSheetPrintHtml(p, agg)) : "";
  return `<div class="pd-print">
    ${legacyHtml}${sheets}
  </div>`;
}
function proposalDetailBodyHtml() {
  const p = PROPOSALS.detail;
  if (!p) {
    if (PROPOSALS.detailErr) return `<div class="card rep-state is-err">${icon("alert")}<b>개선제안을 불러오지 못했습니다</b><span>${esc(PROPOSALS.detailErr)}</span><button class="btn ghost sm" type="button" data-act="go" data-to="#/proposals">목록으로</button></div>`;
    return `<div class="card empty">${icon("clock")}<b>개선제안을 불러오는 중입니다</b><span>잠시만 기다려 주세요.</span></div>`;
  }
  const admin = isAdmin();
  const s = p.status || "submitted";
  const revs = PROPOSALS.detailReviews || [];
  return `<div class="fp-detail-head">
      <div class="chips">${badge(p.statusLabel || PROPOSAL_STATUS_LABEL[s] || s, PROPOSAL_STATUS_TONE[s] || "neutral")}<span class="pp-cat">${esc(p.category || "")}</span>${p.grade ? `<span class="pp-grade ${ppGradeClass(p.grade)}">${esc(p.grade)}</span>` : ""}${p.score != null ? `<span class="pp-score">${esc(p.score)}점</span>` : ""}</div>
      <h2 class="fp-dtitle">${esc(p.title)}</h2>
      <div class="fp-dmeta">
        <span class="fp-meta-i">${icon("user", "sm")}${esc(p.userName || "운영")}</span>
        <span class="fp-meta-i">${icon("building", "sm")}${esc(p.deptPath || "-")}</span>
        <span class="fp-meta-i">${icon("pin", "sm")}${esc(p.zone || "구역 미지정")}</span>
        <span class="fp-meta-i">${icon("clock", "sm")}${esc(p.createdLabel || "")}</span>
      </div>
      <div class="fp-detail-acts"><button class="btn ghost sm" type="button" data-act="print" id="propPrintBtn">${icon("print", "sm")}인쇄 / PDF 저장</button>${admin ? `<a class="btn ghost sm" id="propFinalCsvLink" href="/api/proposals/${esc(p.id)}/export-final.csv" download>${icon("download", "sm")}최종 심사표 CSV</a>` : ""}</div>
    </div>
    <div class="card pad"><div class="fp-sec"><div class="fp-sec-h">${icon("alert", "sm")}현황 · 문제점</div><div class="fp-sec-b">${esc(p.problem || "")}</div></div></div>
    <div class="card pad"><div class="fp-sec"><div class="fp-sec-h">${icon("checkc", "sm")}개선방안</div><div class="fp-sec-b">${esc(p.plan || "")}</div></div></div>
    ${p.effect ? `<div class="card pad"><div class="fp-sec"><div class="fp-sec-h">${icon("star", "sm")}기대효과</div><div class="fp-sec-b">${esc(p.effect)}</div></div></div>` : ""}
    ${p.photoUrl ? `<div class="card pad"><div class="fp-sec"><div class="fp-sec-h">${icon("camera", "sm")}첨부 사진</div><a class="fp-photo" href="${esc(p.photoUrl)}" target="_blank" rel="noopener"><img src="${esc(p.photoUrl)}" alt="첨부 사진" loading="lazy" decoding="async"></a></div></div>` : ""}
    ${committeeSummaryHtml()}
    ${revs.length ? `<div class="card pad cm-rv-card"><div class="fp-sec-h">${icon("users", "sm")}위원회 심사표 <span class="cm-sum-sub">위원 ${revs.length}명 · 제척 ${revs.filter(rv => rv.excluded).length}명</span></div>${committeeReviewsHtml()}</div>` : ""}
    ${committeeFormHtml()}
    ${finalFormHtml()}
    ${(() => { const agg = PROPOSALS.detailAggregate; const hasAgg = !!(agg && agg.validCount); const hasLegacy = !!(p.grade || p.score != null || p.review || p.rewardPlan); return (!hasAgg || hasLegacy) ? `<div class="card pad">
      <div class="fp-review">
        <div class="fp-card-top">
          <span class="fp-grade-big ${ppGradeClass(p.grade)}">${esc(p.grade || "미심사")}</span>
          <div class="fp-sec"><div class="fp-sec-h">${icon("star", "sm")}산안위 심사 결과</div>
            <div class="fp-dmeta"><span>${p.score != null ? `심사점수 ${esc(p.score)}점` : "점수 미입력"}</span><span>${p.reviewerName ? esc(p.reviewerName) + (p.reviewedLabel ? " · " + esc(p.reviewedLabel) : "") : "아직 심사자 없음"}</span></div>
          </div>
        </div>
        <div class="fp-sec"><div class="fp-sec-h">${icon("chat", "sm")}심사평</div><div class="fp-sec-b">${esc(p.review || "아직 심사평이 없습니다.")}</div></div>
        <div class="fp-sec"><div class="fp-sec-h">${icon("checkc", "sm")}포상 · 적용계획</div><div class="fp-sec-b">${esc(p.rewardPlan || "아직 정해지지 않았습니다.")}</div></div>
      </div>
    </div>` : ""; })()}
    ${admin ? `<form class="card form-card pp-review-form" id="propReviewForm" autocomplete="off" novalidate>
      <div class="fc-title">${icon("filter", "sm")}산안위 심사 입력</div>
      <div class="fld-row">
        <div class="fld"><label for="propRevStatus">심사 상태</label><select class="select" id="propRevStatus">${["submitted", "reviewing", "adopted", "hold"].map(k => `<option value="${k}"${s === k ? " selected" : ""}>${PROPOSAL_STATUS_LABEL[k]}</option>`).join("")}</select></div>
        <div class="fld"><label for="propRevScore">심사점수 (0~100)</label><input class="input" id="propRevScore" type="number" min="0" max="100" step="1" inputmode="numeric" value="${p.score == null ? "" : esc(p.score)}" placeholder="예: 88"></div>
      </div>
      <div class="fld"><label>심사 등급</label>
        <div class="pp-grades" role="group" aria-label="심사 등급">
          ${PROPOSAL_GRADES.map(g => `<button type="button" class="pp-gbtn${p.grade === g ? " on" : ""}" data-act="propGrade" data-g="${g}" aria-pressed="${p.grade === g ? "true" : "false"}">${g}</button>`).join("")}
        </div>
        <input type="hidden" id="propRevGrade" value="${esc(p.grade || "")}">
      </div>
      <div class="fld"><label for="propRevReview">심사평</label><textarea class="input" id="propRevReview" rows="3" maxlength="2000">${esc(p.review || "")}</textarea></div>
      <div class="fld"><label for="propRevReward">포상 · 적용계획</label><textarea class="input" id="propRevReward" rows="2" maxlength="1000">${esc(p.rewardPlan || "")}</textarea></div>
      <div class="form-msg" id="propRevMsg"></div>
      <div class="form-actions">
        <span class="f-hint">${badge(p.reviewerName ? "최근 심사 " + (p.reviewedLabel || "") : "미심사", "info", true)}</span>
        <button class="btn solid" id="propRevBtn" type="submit">${icon("check", "sm")}심사 결과 저장</button>
      </div>
    </form>` : ""}`;
}
function pageProposalDetail(id) {
  const sid = String(id);
  if (String(PROPOSALS.detailId) !== sid) {
    PROPOSALS.detailId = sid; PROPOSALS.detail = null; PROPOSALS.detailErr = ""; PROPOSALS.detailLoading = false;
    PROPOSALS.detailReviews = []; PROPOSALS.detailAggregate = null;
    cmResetForm();
    PROPOSALS.finalForm = { chairName: "", finalDate: "", appliedScope: "", reviewOpinion: "", adjustedGrade: "" };
  }
  return `<div class="page fp-detail-page pp-detail-page" id="propDetailPage">
    <button class="backbtn" type="button" data-act="go" data-to="#/proposals">${icon("chev-l", "sm")}산안위 개선제안</button>
    <div id="propDetailBody">${proposalDetailBodyHtml()}</div>
    <div class="pd-print-wrap" id="propPrintWrap">${PROPOSALS.detail ? proposalPrintHtml(PROPOSALS.detail) : ""}</div>
  </div>`;
}
function paintProposalDetail() {
  const body = $("#propDetailBody"); if (body) body.innerHTML = proposalDetailBodyHtml();
  const pw = $("#propPrintWrap"); if (pw) pw.innerHTML = PROPOSALS.detail ? proposalPrintHtml(PROPOSALS.detail) : "";
}
async function loadProposalDetail(id) {
  PROPOSALS.detailId = String(id);
  PROPOSALS.detailLoading = true; PROPOSALS.detailErr = ""; PROPOSALS.detailStatus = 0;
  const body = $("#propDetailBody"); if (body) body.innerHTML = proposalDetailBodyHtml();
  try {
    const res = await api(`/api/proposals/${encodeURIComponent(id)}`);
    if (PROPOSALS.detailId !== String(id)) return;
    applyProposalPayload(res);
    PROPOSALS.detail = res.proposal || null;
  } catch (err) {
    if (PROPOSALS.detailId !== String(id)) return;
    PROPOSALS.detail = null; PROPOSALS.detailErr = err.message || "개선제안을 불러오지 못했습니다."; PROPOSALS.detailStatus = err.status || 0;
  } finally {
    if (PROPOSALS.detailId === String(id)) { PROPOSALS.detailLoading = false; paintProposalDetail(); }
  }
}
async function onProposalReview() {
  const d = PROPOSALS.detail; if (!d) return;
  const status = ($("#propRevStatus") && $("#propRevStatus").value) || d.status;
  const grade = ($("#propRevGrade") && $("#propRevGrade").value) || "";
  const scoreRaw = (($("#propRevScore") && $("#propRevScore").value) || "").trim();
  const review = (($("#propRevReview") && $("#propRevReview").value) || "").trim();
  const rewardPlan = (($("#propRevReward") && $("#propRevReward").value) || "").trim();
  const msg = $("#propRevMsg"), btn = $("#propRevBtn");
  const showErr = m => { if (msg) { msg.textContent = m; msg.classList.add("on"); } toast(m, "alert"); };
  if (msg) msg.classList.remove("on");
  let score = null;
  if (scoreRaw !== "") {
    const n = Number(scoreRaw);
    if (!Number.isInteger(n) || n < 0 || n > 100) return showErr("심사점수는 0~100 사이의 정수로 입력해 주세요.");
    score = n;
  }
  if (status === "adopted" && (!grade || grade === "보류")) return showErr("채택·시행에는 S·A·B·C 등급을 선택해 주세요.");
  if (btn) { btn.disabled = true; btn.textContent = "저장 중…"; }
  try {
    await api(`/api/proposals/${encodeURIComponent(d.id)}/review`, { method: "PATCH", body: { status, grade, score, review, rewardPlan } });
    toast("심사 결과를 저장했습니다", "check");
    await loadProposalDetail(d.id);
    refreshBootstrap().catch(() => {});
    loadWorkSummary();
  } catch (err) {
    showErr(err.message || "심사 결과를 저장하지 못했습니다.");
  } finally {
    if (btn) { btn.disabled = false; btn.innerHTML = `${icon("check", "sm")}심사 결과 저장`; }
  }
}

/* ---------- 2) 위험성평가 의견청취 (#/risk-voice) ---------- */
function riskLevelButtonsHtml() {
  return [
    { k: "high", l: "상", c: "is-high" }, { k: "mid", l: "중", c: "is-mid" }, { k: "low", l: "하", c: "is-low" }
  ].map(l => `<button type="button" class="seg-btn ${l.c}${RISK.form.level === l.k ? " on" : ""}" data-act="riskLevel" data-l="${l.k}" aria-pressed="${RISK.form.level === l.k ? "true" : "false"}">${l.l}</button>`).join("");
}
function riskFilterChipsHtml() {
  const s = RISK.summary || {};
  const list = [
    { k: "all", l: "전체", n: s.total || 0 },
    { k: "open", l: "검토 중", n: s.open || 0 },
    { k: "linked", l: "연계", n: s.linked || 0 },
    { k: "resolved", l: "조치 완료", n: s.resolved || 0 }
  ];
  return list.map(f => `<button type="button" class="chip${RISK.statusFilter === f.k ? " on" : ""}" data-act="riskFilter" data-f="${f.k}">${f.l} <span class="n">${f.n}</span></button>`).join("");
}
function rvCardHtml(o) {
  return `<a class="card fp-card rv-card" href="#/risk-voice/p/${o.id}">
    <div class="fp-card-top">
      ${badge(o.statusLabel || RISK_STATUS_LABEL[o.status] || o.status, RISK_STATUS_TONE[o.status] || "neutral")}
      <span class="rv-lv l-${esc(o.level)}">위험 ${esc(o.levelLabel || RISK_LEVEL_LABEL[o.level] || "")}</span>
      ${o.checklistSummary ? `<span class="rv-ck-chip${o.checklistSummary.bad ? " has-bad" : ""}">${icon("clip", "sm")}21문항 · 불량 ${o.checklistSummary.bad}</span>` : ""}
      ${o.patrolId ? `<span class="rv-link-chip">${icon("walk", "sm")}점검 #${o.patrolId}</span>` : ""}
    </div>
    <div class="fp-card-title">${esc(o.hazard)}</div>
    <div class="fp-card-desc">${esc(o.opinion || "")}</div>
    <div class="fp-card-foot">
      <span class="fp-meta-i">${icon("user", "sm")}${esc(o.userName || "운영")}</span>
      <span class="fp-meta-i">${icon("pin", "sm")}${esc(o.zone || "구역 미지정")}</span>
      <span class="fp-meta-i">${icon("clock", "sm")}${esc(o.createdLabel || "")}</span>
      ${o.actionResult ? `<span class="rv-sign-ok">${icon("checkc", "sm")}조치결과</span>` : ""}
      <span class="fp-arrow">${icon("chev", "sm")}</span>
    </div>
  </a>`;
}
function riskListHtml() {
  if (RISK.err) return `<div class="card rep-state is-err">${icon("alert")}<b>의견청취 기록을 불러오지 못했습니다</b><span>${esc(RISK.err)}</span><button class="btn ghost sm" type="button" data-act="riskRetry">${icon("refresh", "sm")}다시 불러오기</button></div>`;
  if (!RISK.loaded) return `<div class="card empty">${icon("clock")}<b>의견청취 기록을 불러오는 중입니다</b><span>잠시만 기다려 주세요.</span></div>`;
  if (!RISK.items.length) {
    const filtered = RISK.statusFilter !== "all" || RISK.q;
    return `<div class="card"><div class="empty">${icon("chat")}<b>${filtered ? "조건에 맞는 의견이 없습니다" : "아직 등록된 의견이 없습니다"}</b><span>${filtered ? "다른 상태·검색어로 찾아보세요." : "쓰기 탭에서 첫 의견을 써 보세요."}</span></div></div>`;
  }
  return `<div class="fp-list">${RISK.items.map(rvCardHtml).join("")}</div>`;
}
function riskPatrolOptionsHtml(selected) {
  const insp = INSPECTIONS || [];
  return `<option value="">연계 안 함</option>` + insp.map(i => `<option value="${i.id}"${String(i.id) === String(selected || "") ? " selected" : ""}>#${i.id} · ${esc(i.zone || "구역")} · ${esc((i.content || "").slice(0, 16))}</option>`).join("");
}
/* ---------- v33: 위험요인 조사(사업장 순회점검) 21문항 점검표 ---------- */
function riskWeekdayOf(dateStr) {
  const d = new Date(String(dateStr || "") + "T00:00:00Z");
  if (isNaN(d.getTime())) return "";
  return ["일요일", "월요일", "화요일", "수요일", "목요일", "금요일", "토요일"][d.getUTCDay()];
}
function riskDayLabel(dateStr) {
  const s = String(dateStr || "").replace(/-/g, ".");
  const wd = riskWeekdayOf(dateStr);
  return wd ? `${s} (${wd})` : s;
}
function riskChecklistCounts() {
  let ok = 0, bad = 0, unanswered = 0;
  for (const q of RISK_CHECKLIST) {
    const it = RISK.checklist[q.no];
    if (!it || !it.answer) unanswered++;
    else if (it.answer === "ok") ok++;
    else if (it.answer === "bad") bad++;
  }
  return { ok, bad, unanswered, answered: ok + bad, total: RISK_CHECKLIST.length };
}
function riskGroupCounts(key) {
  let ok = 0, bad = 0, unanswered = 0;
  for (const q of RISK_CHECKLIST.filter(x => x.group === key)) {
    const it = RISK.checklist[q.no];
    if (!it || !it.answer) unanswered++;
    else if (it.answer === "ok") ok++;
    else bad++;
  }
  return { ok, bad, unanswered };
}
function riskItemHasError(q) {
  if (!RISK.showErrors) return false;
  const it = RISK.checklist[q.no];
  if (!it || !it.answer) return true;
  if (it.answer === "bad" && (!String(it.problem || "").trim() || !it.severity)) return true;
  return false;
}
function riskItemCls(ans, err) {
  return `rvq-item${ans ? " is-" + ans : " is-wait"}${err ? " is-err" : ""}`;
}
function riskFlagHtml(ans) {
  return ans === "ok" ? `<span class="rvq-flag is-ok">${icon("check", "sm")}양호</span>`
    : ans === "bad" ? `<span class="rvq-flag is-bad">${icon("alert", "sm")}불량</span>`
    : `<span class="rvq-flag is-wait">미체크</span>`;
}
function riskBadPanelHtml(q, it, err) {
  return `<div class="rvq-bad">
      <label class="rvq-bad-lb" for="rvqP${q.no}">문제점 · 개선방향 <em>필수</em></label>
      <textarea class="input rvq-bad-ta${err && !String(it.problem || "").trim() ? " is-err" : ""}" id="rvqP${q.no}" rows="2" maxlength="300" data-risk-problem="${q.no}" placeholder="불량 사유와 개선 방향을 적어 주세요">${esc(it.problem || "")}</textarea>
      <div class="rvq-sev"><span class="rvq-sev-lb">유해·위험 정도 <em>필수</em></span>
        <div class="rvq-sev-btns" role="group" aria-label="문항 ${q.no} 유해·위험 정도">${["high", "mid", "low"].map(s => `<button type="button" class="rvq-sevbtn is-${s}${it.severity === s ? " on" : ""}${err && !it.severity ? " is-err" : ""}" data-act="riskSev" data-no="${q.no}" data-v="${s}" aria-pressed="${it.severity === s ? "true" : "false"}">${RISK_SEVERITY_LABEL[s]}</button>`).join("")}</div>
      </div>
    </div>`;
}
function riskItemHtml(q) {
  const it = RISK.checklist[q.no] || {};
  const ans = it.answer || "";
  const err = riskItemHasError(q);
  const cls = riskItemCls(ans, err);
  const flag = riskFlagHtml(ans);
  const badPanel = ans === "bad" ? riskBadPanelHtml(q, it, err) : "";
  return `<div class="${cls}" data-q="${q.no}">
    <div class="rvq-head"><span class="rvq-no">${String(q.no).padStart(2, "0")}</span><div class="rvq-txt"><b>${esc(q.text)}</b>${q.caption ? `<span>${esc(q.caption)}</span>` : ""}</div>${flag}</div>
    <div class="rvq-seg" role="group" aria-label="문항 ${q.no} 양호 불량">
      <button type="button" class="rvq-btn is-ok${ans === "ok" ? " on" : ""}" data-act="riskAns" data-no="${q.no}" data-v="ok" aria-pressed="${ans === "ok" ? "true" : "false"}">${icon("check", "sm")}양호</button>
      <button type="button" class="rvq-btn is-bad${ans === "bad" ? " on" : ""}" data-act="riskAns" data-no="${q.no}" data-v="bad" aria-pressed="${ans === "bad" ? "true" : "false"}">${icon("alert", "sm")}불량</button>
    </div>
    ${badPanel}
  </div>`;
}
function riskChecklistHtml() {
  const cnt = riskChecklistCounts();
  const pct = Math.round(cnt.answered / cnt.total * 100);
  const groups = RISK_CHECKLIST_GROUPS.map(g => {
    const list = RISK_CHECKLIST.filter(q => q.group === g.key);
    const gc = riskGroupCounts(g.key);
    const open = !!RISK.openGroups[g.key];
    const chips = [gc.ok ? `<span class="rvq-gchip is-ok">양호 ${gc.ok}</span>` : "", gc.bad ? `<span class="rvq-gchip is-bad">불량 ${gc.bad}</span>` : "", gc.unanswered ? `<span class="rvq-gchip is-wait">미체크 ${gc.unanswered}</span>` : ""].filter(Boolean).join("");
    return `<section class="rvq-group${open ? " is-open" : ""}${gc.bad ? " has-bad" : ""}${gc.unanswered && cnt.answered ? " has-wait" : ""}" data-group="${g.key}">
      <button type="button" class="rvq-ghead" data-act="riskGroup" data-g="${g.key}" aria-expanded="${open ? "true" : "false"}">
        <span class="rvq-gno">${g.no}</span><span class="rvq-gttl"><b>${esc(g.title)}</b><i>${esc(g.range)}</i></span><span class="rvq-gsum">${chips}</span><span class="rvq-gchev">${icon("chev", "sm")}</span>
      </button>
      <div class="rvq-items"${open ? "" : " hidden"}>${open ? list.map(riskItemHtml).join("") : ""}</div>
    </section>`;
  }).join("");
  return `<div class="card rvq-card" id="riskChecklistCard">
    <div class="rvq-top"><div class="rvq-top-l"><div class="fc-title">${icon("clip", "sm")}위험요인 조사 21문항</div><p class="rvq-top-sub">공식 양식입니다. 양호·불량을 고르고, <b>불량만</b> 문제점과 위험 정도를 적습니다.</p></div>
      <div class="rvq-top-btns"><button type="button" class="btn ghost sm rvq-allbtn" data-act="riskAllOk" id="riskAllOk">${icon("checkc", "sm")}전체 양호</button></div></div>
    <div class="rvq-prog"><div class="rvq-prog-top"><b>${cnt.answered}<i>/ ${cnt.total}</i></b><span class="rvq-cnt is-ok">양호 ${cnt.ok}</span><span class="rvq-cnt is-bad">불량 ${cnt.bad}</span>${cnt.unanswered ? `<span class="rvq-cnt is-wait">미체크 ${cnt.unanswered}</span>` : `<span class="rvq-cnt is-done">${icon("check", "sm")}모두 확인</span>`}</div>
      <div class="rvq-prog-bar"><span style="width:${pct}%"${cnt.bad ? ' class="has-bad"' : ""}></span></div></div>
    <div class="rvq-groups">${groups}</div>
    <div class="fp-note rvq-note">${icon("info", "sm")}불량으로 표시한 문항은 문제점·개선방향과 유해·위험 정도(상/중/하)를 반드시 적어야 합니다.</div>
  </div>`;
}
function paintRiskChecklist() {
  const wrap = $("#riskChecklistWrap");
  if (wrap) wrap.innerHTML = riskChecklistHtml();
}
/* v35 — 제자리(in-place) 갱신: 전체 innerHTML 교체 없이 클래스·텍스트·속성만 바꿔 번쩍임 0 */
function refreshRiskItem(no) {
  const q = RISK_CHECKLIST.find(x => x.no === Number(no));
  const el = document.querySelector(`.rvq-item[data-q="${Number(no)}"]`);
  if (!q || !el) return;
  const it = RISK.checklist[q.no] || {};
  const ans = it.answer || "";
  const err = riskItemHasError(q);
  const cls = riskItemCls(ans, err);
  if (el.className !== cls) el.className = cls;
  const head = el.querySelector(".rvq-head");
  const flag = el.querySelector(".rvq-flag");
  if (head && flag) {
    const fcls = "rvq-flag is-" + (ans === "ok" ? "ok" : ans === "bad" ? "bad" : "wait");
    if (flag.className !== fcls) flag.className = fcls;
    const key = ans === "ok" ? "ok" : ans === "bad" ? "bad" : "wait";
    if (flag.dataset.state !== key) {
      flag.dataset.state = key;
      flag.innerHTML = ans === "ok" ? `${icon("check", "sm")}양호` : ans === "bad" ? `${icon("alert", "sm")}불량` : "미체크";
    }
  }
  el.querySelectorAll(".rvq-btn").forEach(b => {
    const on = b.dataset.v === ans;
    if (b.classList.contains("on") !== on) b.classList.toggle("on", on);
    const ap = on ? "true" : "false";
    if (b.getAttribute("aria-pressed") !== ap) b.setAttribute("aria-pressed", ap);
  });
  let panel = el.querySelector(".rvq-bad");
  if (ans === "bad") {
    if (!panel) {
      const tpl = document.createElement("template");
      tpl.innerHTML = riskBadPanelHtml(q, it, err).trim();
      panel = tpl.content.firstElementChild;
      if (panel) el.appendChild(panel);
    } else {
      // 이미 열린 불량 패널 — 입력 중인 textarea(포커스·글자)는 건드리지 않고 상태 표시만 제자리 갱신
      const ta = panel.querySelector("textarea");
      if (ta) {
        const problem = String(it.problem || "");
        if (document.activeElement !== ta && ta.value !== problem) ta.value = problem;
        const terr = !!(err && !problem.trim());
        if (ta.classList.contains("is-err") !== terr) ta.classList.toggle("is-err", terr);
      }
      panel.querySelectorAll(".rvq-sevbtn").forEach(b => {
        const on = b.dataset.v === it.severity;
        if (b.classList.contains("on") !== on) b.classList.toggle("on", on);
        const ap = on ? "true" : "false";
        if (b.getAttribute("aria-pressed") !== ap) b.setAttribute("aria-pressed", ap);
        const serr = !!(err && !it.severity);
        if (b.classList.contains("is-err") !== serr) b.classList.toggle("is-err", serr);
      });
    }
  } else if (panel) {
    panel.remove();
  }
}
function refreshRiskChecklistMeta() {
  const card = $("#riskChecklistCard");
  if (!card) return;
  const cnt = riskChecklistCounts();
  const pct = Math.round(cnt.answered / cnt.total * 100);
  const top = card.querySelector(".rvq-prog-top");
  if (top) {
    const b = top.querySelector("b");
    if (b) {
      if (b.firstChild && b.firstChild.nodeType === 3) b.firstChild.nodeValue = String(cnt.answered);
      else b.insertBefore(document.createTextNode(String(cnt.answered)), b.firstChild || null);
      const i = b.querySelector("i"); if (i) i.textContent = `/ ${cnt.total}`;
    }
    const sok = top.querySelector(".rvq-cnt.is-ok"); if (sok) { const t = `양호 ${cnt.ok}`; if (sok.textContent !== t) sok.textContent = t; }
    const sbad = top.querySelector(".rvq-cnt.is-bad"); if (sbad) { const t = `불량 ${cnt.bad}`; if (sbad.textContent !== t) sbad.textContent = t; }
    const swait = top.querySelector(".rvq-cnt.is-wait");
    const sdone = top.querySelector(".rvq-cnt.is-done");
    if (cnt.unanswered) {
      if (sdone) { sdone.className = "rvq-cnt is-wait"; const t = `미체크 ${cnt.unanswered}`; if (sdone.textContent !== t) sdone.textContent = t; }
      else if (swait) { const t = `미체크 ${cnt.unanswered}`; if (swait.textContent !== t) swait.textContent = t; }
    } else {
      if (swait) { swait.className = "rvq-cnt is-done"; swait.innerHTML = `${icon("check", "sm")}모두 확인`; swait.dataset.state = "done"; }
      else if (sdone && sdone.dataset.state !== "done") { sdone.dataset.state = "done"; sdone.innerHTML = `${icon("check", "sm")}모두 확인`; }
    }
  }
  const bar = card.querySelector(".rvq-prog-bar > span");
  if (bar) {
    const w = pct + "%"; if (bar.style.width !== w) bar.style.width = w;
    if (bar.classList.contains("has-bad") !== !!cnt.bad) bar.classList.toggle("has-bad", !!cnt.bad);
  }
  RISK_CHECKLIST_GROUPS.forEach(g => {
    const gEl = card.querySelector(`.rvq-group[data-group="${g.key}"]`);
    if (!gEl) return;
    const gc = riskGroupCounts(g.key);
    if (gEl.classList.contains("has-bad") !== !!gc.bad) gEl.classList.toggle("has-bad", !!gc.bad);
    const hw = !!(gc.unanswered && cnt.answered);
    if (gEl.classList.contains("has-wait") !== hw) gEl.classList.toggle("has-wait", hw);
    const sum = gEl.querySelector(".rvq-gsum");
    if (sum) {
      const sig = `${gc.ok}|${gc.bad}|${gc.unanswered}`;
      if (sum.dataset.sig !== sig) {
        sum.dataset.sig = sig;
        sum.innerHTML = [gc.ok ? `<span class="rvq-gchip is-ok">양호 ${gc.ok}</span>` : "", gc.bad ? `<span class="rvq-gchip is-bad">불량 ${gc.bad}</span>` : "", gc.unanswered ? `<span class="rvq-gchip is-wait">미체크 ${gc.unanswered}</span>` : ""].filter(Boolean).join("");
      }
    }
  });
}
function setRiskGroupOpen(g, open) {
  RISK.openGroups[g] = !!open;
  const group = document.querySelector(`.rvq-group[data-group="${g}"]`);
  if (!group) return;
  const box = group.querySelector(".rvq-items");
  const head = group.querySelector(".rvq-ghead");
  if (open && box && !box.childElementCount) box.innerHTML = RISK_CHECKLIST.filter(q => q.group === g).map(riskItemHtml).join("");
  if (group.classList.contains("is-open") !== !!open) group.classList.toggle("is-open", !!open);
  if (head) { const ae = open ? "true" : "false"; if (head.getAttribute("aria-expanded") !== ae) head.setAttribute("aria-expanded", ae); }
  if (box && box.hidden !== !open) box.hidden = !open;
}
function refreshRiskVisibleItems() {
  RISK_CHECKLIST_GROUPS.forEach(g => {
    if (!RISK.openGroups[g.key]) return;
    const box = document.querySelector(`.rvq-group[data-group="${g.key}"] .rvq-items`);
    if (!box || box.hidden || !box.childElementCount) return;
    RISK_CHECKLIST.filter(q => q.group === g.key).forEach(q => refreshRiskItem(q.no));
  });
}
function paintRiskLevelButtons() {
  const hid = $("#riskLevel"); if (hid && hid.value !== RISK.form.level) hid.value = RISK.form.level;
  const box = $("#riskLevelSeg"); if (!box) return;
  box.querySelectorAll(".seg-btn").forEach(b => {
    const on = b.dataset.l === RISK.form.level;
    if (b.classList.contains("on") !== on) b.classList.toggle("on", on);
    const ap = on ? "true" : "false";
    if (b.getAttribute("aria-pressed") !== ap) b.setAttribute("aria-pressed", ap);
  });
}
function riskSyncLevelFromChecklist() {
  let worst = null;
  for (const q of RISK_CHECKLIST) {
    const it = RISK.checklist[q.no];
    if (it && it.answer === "bad") {
      const s = it.severity || "";
      if (s === "high") worst = "high";
      else if (s === "mid" && worst !== "high") worst = "mid";
      else if (s === "low" && !worst) worst = "low";
    }
  }
  if (worst) RISK.form.level = worst;
  else if (RISK.form.levelAuto) RISK.form.level = "mid";
  paintRiskLevelButtons();
}
/* v35 — 필터 칩 제자리 선택 표시 (칩 컨테이너 innerHTML 재생성·포커스 소실 방지) */
function syncChipsInPlace(boxSel, isOn) {
  document.querySelectorAll(boxSel + " .chip").forEach(c => {
    const on = !!isOn(c);
    if (c.classList.contains("on") !== on) c.classList.toggle("on", on);
    const ap = on ? "true" : "false";
    if (c.getAttribute("aria-pressed") !== ap) c.setAttribute("aria-pressed", ap);
  });
}
function riskScrollToQuestion(no) {
  if (!no) return;
  const el = document.querySelector(`.rvq-item[data-q="${no}"]`);
  if (el && el.scrollIntoView) el.scrollIntoView({ behavior: "smooth", block: "center" });
}
function riskFormInitDefaults() {
  const u = AUTH.user || {};
  const dept = [u.team, u.part].filter(Boolean).join(" > ");
  if (!RISK.form.date) RISK.form.date = kstTodayStr();
  if (!RISK.form.org && dept) RISK.form.org = dept;
  if (!RISK.form.worker && u.name) RISK.form.worker = u.name;
  if (RISK.form.levelAuto === undefined) RISK.form.levelAuto = true;
  if (!RISK.form.placeAuto) {
    const zones = patrolZones();
    RISK.form.placeAuto = (zones && zones[0]) || "";
    if (!RISK.form.place) RISK.form.place = RISK.form.placeAuto;
  }
}
function riskChecklistDetailHtml(o) {
  const ck = o.checklist;
  if (!ck || !ck.items || !ck.items.length) return "";
  const byNo = {};
  for (const it of ck.items) byNo[it.no] = it;
  const sum = ck.summary || { ok: 0, bad: 0, unanswered: 0, total: 21 };
  const rows = RISK_CHECKLIST.map(q => {
    const it = byNo[q.no];
    const ans = it ? it.answer : "";
    const cls = ans === "bad" ? " is-bad" : ans === "ok" ? " is-ok" : " is-wait";
    return `<div class="rvq-ditem${cls}">
      <div class="rvq-drow"><span class="rvq-no">${String(q.no).padStart(2, "0")}</span><div class="rvq-dtxt"><b>${esc(q.text)}</b>${q.caption ? `<span>${esc(q.caption)}</span>` : ""}</div><span class="rvq-dres">${ans === "bad" ? "불량" : ans === "ok" ? "양호" : "미선택"}</span></div>
      ${ans === "bad" ? `<div class="rvq-dbad"><span class="rvq-sevtag is-${esc(it.severity || "mid")}">위해 ${esc(RISK_SEVERITY_LABEL[it.severity] || "-")}</span><p>${esc(it.problem || "")}</p></div>` : ""}
    </div>`;
  }).join("");
  return `<div class="card pad rvq-detail" id="riskChecklistDetail">
    <div class="fp-sec-h">${icon("clip", "sm")}위험요인 조사 21문항 <span class="rvq-dsum"><span class="is-ok">양호 ${sum.ok}</span><span class="is-bad">불량 ${sum.bad}</span>${sum.unanswered ? `<span class="is-wait">미선택 ${sum.unanswered}</span>` : ""}</span></div>
    <div class="rvq-dmeta"><span>${icon("cal", "sm")}${esc(ck.date ? riskDayLabel(ck.date) : "-")}</span><span>${icon("building", "sm")}${esc(o.orgPath || "-")}</span><span>${icon("user", "sm")}${esc(o.workerName || o.userName || "-")}</span>${ck.place ? `<span>${icon("pin", "sm")}${esc(ck.place)}</span>` : ""}</div>
    <div class="rvq-dlist">${rows}</div>
  </div>`;
}
function pageRiskVoice() {
  const zones = patrolZones();
  const pre = parseHash().q.get("patrol") || "";
  riskFormInitDefaults();
  const cur = workTab(["write", "list"]);
  const wait = isAdmin() && WORK && WORK.risk ? Number(WORK.risk.pending) || 0 : 0;
  return `<div class="page fp-page rv-page">
    <div class="pagehead compact">
      <div class="grow">
        <h2 class="ptitle">위험성평가 의견청취</h2>
        <p class="desc">공식 양식 21문항 점검표와 현장 의견·자필 서명으로 위험성평가 기록을 남깁니다.</p>
      </div>
    </div>
    ${viewTabsHtml("riskTabs", "위험성평가 의견청취", [{ k: "write", t: "쓰기" }, { k: "list", t: "기록", n: wait, pre: "대기 " }], cur)}
    ${viewPanelHtml("riskTabs", "write", cur, `${draftBarHtml("risk")}
    <form class="card form-card rv-form-card" id="riskForm" autocomplete="off" novalidate>
      <div class="rv-meta">
        <div class="fld"><label for="riskCheckDate">점검일 <span class="rv-weekday" id="riskWeekday">${esc(riskWeekdayOf(RISK.form.date))}</span></label><input class="input" id="riskCheckDate" type="date" value="${esc(RISK.form.date)}"></div>
        <div class="fld"><label for="riskWorker">근로자 성명</label><input class="input" id="riskWorker" type="text" maxlength="40" value="${esc(RISK.form.worker)}" placeholder="성명"></div>
        <div class="fld rv-meta-wide"><label for="riskOrg">소속 <em>그룹 / 팀 / 파트</em></label><input class="input" id="riskOrg" type="text" maxlength="120" value="${esc(RISK.form.org)}" placeholder="예: 시설보안팀 > 검색대파트"></div>
        <div class="fld rv-meta-wide"><label for="riskPlace">조사 업무 또는 점검 장소</label><input class="input" id="riskPlace" type="text" maxlength="120" value="${esc(RISK.form.place)}" placeholder="예: 검색대·정문 순회점검"></div>
      </div>
      <div id="riskChecklistWrap">${riskChecklistHtml()}</div>
      <div class="rv-subhead">${icon("hardhat", "sm")}현장 의견 · 자필 서명</div>
      <div class="fld-row">
        <div class="fld"><label for="riskZone">구역 / 게이트</label><select class="select" id="riskZone">${zones.map(z => `<option value="${esc(z)}">${esc(z)}</option>`).join("")}</select></div>
        <div class="fld"><label for="riskPatrol">연계 순회점검 (선택)</label><select class="select" id="riskPatrol">${riskPatrolOptionsHtml(pre)}</select></div>
      </div>
      <div class="fld"><label>대표 위험수준 <em>불량 항목의 최고 위험정도를 자동 반영</em></label>
        <div class="seg" id="riskLevelSeg" role="group" aria-label="위험수준">${riskLevelButtonsHtml()}</div>
        <input type="hidden" id="riskLevel" value="${esc(RISK.form.level)}">
      </div>
      <div class="fld"><label for="riskHazard">유해·위험요인</label><textarea class="input" id="riskHazard" rows="2" maxlength="500" placeholder="예: 야간 시간대 정문 앞 조도가 낮아 보행자 식별이 어렵습니다"></textarea></div>
      <div class="fld"><label for="riskOpinion">근로자 의견 (개선 요구)</label><textarea class="input" id="riskOpinion" rows="2" maxlength="1000" placeholder="예: 정문 LED 조명 증설 및 바닥 반사판 교체 요청"></textarea></div>
      <div class="fld"><label for="riskPhoto">사진 첨부 (선택)</label><input class="ps-file-input" id="riskPhoto" type="file" accept="image/*,.heic,.heif"></div>
      <div class="fp-pad-card" id="riskPadCard">
        <div class="fp-pad-lead">${icon("paperclip", "sm")} 아래 서명 칸에 손가락으로 자필 서명해 주세요.</div>
        <div class="tbm-pad-wrap">
          <canvas class="tbm-pad" id="riskPad" aria-label="근로자 자필 서명 패드"></canvas>
          <span class="tbm-pad-line"></span>
          <span class="tbm-pad-ph">여기에 서명</span>
        </div>
        <div class="chips" style="margin-top:8px"><button type="button" class="btn ghost sm" data-act="riskPadClear">${icon("refresh", "sm")}서명 지우기</button></div>
        <div class="form-msg" id="riskPadMsg"></div>
      </div>
      <div class="form-msg" id="riskMsg"></div>
      <div class="form-actions">
        <span class="f-hint">${badge(myDeviceLabel(), "info", true)} 등록 시 상태는 '검토 중'${pre ? " · 순회점검 #" + esc(pre) + " 연계" : ""}</span>
        <button class="btn solid" id="riskSubmit" type="submit">${icon("check", "sm")}조사표 제출</button>
      </div>
    </form>`)}
    ${viewPanelHtml("riskTabs", "list", cur, `<div class="card fp-toolbar">
      <div class="fp-search">${icon("search", "sm")}<input class="input" id="riskQ" type="search" placeholder="구역 · 위험요인 · 의견 검색" aria-label="의견청취 검색" value="${esc(RISK.q)}"></div>
      <div class="chips fp-chips" id="riskChips">${riskFilterChipsHtml()}</div>
    </div>
    <div class="fp-list" id="riskList">${riskListHtml()}</div>
    ${xpToolbarHtml("risk", `<a class="btn ghost sm" id="riskCsvLink" href="/api/risk-opinions/export.csv" download>${icon("download", "sm")}엑셀(CSV) 받기</a><a class="btn ghost sm" id="riskChecklistCsvLink" href="/api/risk-opinions/export-checklist.csv" download>${icon("clip", "sm")}공식 양식 21문항 CSV</a>`)}`)}
  </div>`;
}
async function loadRiskVoice() {
  RISK.loading = true; RISK.err = "";
  try {
    const qs = new URLSearchParams();
    if (RISK.statusFilter && RISK.statusFilter !== "all") qs.set("status", RISK.statusFilter);
    if (RISK.q) qs.set("q", RISK.q);
    const res = await api("/api/risk-opinions" + (qs.toString() ? "?" + qs.toString() : ""));
    RISK.items = res.opinions || [];
    RISK.summary = res.summary || null;
    if (Array.isArray(res.levels)) RISK.levels = res.levels;
    if (Array.isArray(res.statuses)) RISK.statuses = res.statuses;
    RISK.loaded = true;
  } catch (err) {
    RISK.err = err.message || "의견청취 기록을 불러오지 못했습니다.";
    RISK.items = []; RISK.loaded = true;
  } finally {
    RISK.loading = false;
    const { segs } = parseHash();
    if ((segs[0] || "") === "risk-voice" && !segs[1]) paintRisk();
  }
}
function paintRisk() {
  const list = $("#riskList"); if (list) list.innerHTML = riskListHtml();
  const chips = $("#riskChips"); if (chips) chips.innerHTML = riskFilterChipsHtml();
}
function initRiskPad() {
  const cv = $("#riskPad");
  if (!cv) return;
  tbmPadSetup(RISK.pad, cv, "#riskPadCard .tbm-pad-ph", "#riskPadMsg");
}
function clearRiskPad() { tbmPadClearGeneric(RISK.pad, "#riskPadCard .tbm-pad-ph", "#riskPadMsg"); }
function riskPrintHtml(o, patrol) {
  if (!o) return "";
  const ck = o.checklist;
  const hasCk = !!(ck && ck.items && ck.items.length);
  const official = hasCk ? `<div class="pd-official rv-print-official">
    <h1 class="pd-print-title">위험요인 조사(사업장 순회점검)</h1>
    <p class="pd-print-sub">위험성평가 근로자 의견청취 결과서 · 산업안전보건법 위험성평가</p>
    <table class="pd-print-meta pd-rv-meta">
      <tr><th>점검일</th><td>${esc(ck.date ? riskDayLabel(ck.date) : "-")}</td><th>소속</th><td>${esc(o.orgPath || "-")}</td></tr>
      <tr><th>조사 업무 또는 점검 장소</th><td>${esc(ck.place || "-")}</td><th>근로자 성명</th><td>${esc(o.workerName || o.userName || "")}</td></tr>
    </table>
    <table class="pd-print-table pd-rv-table">
      <colgroup><col style="width:8%"><col style="width:38%"><col style="width:11%"><col style="width:27%"><col style="width:16%"></colgroup>
      <thead><tr><th>구분</th><th>점검내용</th><th>양호/불량</th><th>문제점/개선방향</th><th>위험정도</th></tr></thead>
      <tbody>${RISK_CHECKLIST.map(q => {
        const it = (ck.items || []).find(x => x.no === q.no);
        const ans = it ? it.answer : "";
        const bad = ans === "bad";
        return `<tr${bad ? ' class="is-bad"' : ""}><td class="c">${q.no}</td><td class="q">${esc(q.official)}</td><td class="c">${ans === "ok" ? "양호" : bad ? "불량" : "미선택"}</td><td class="p">${bad ? esc(it.problem || "") : ""}</td><td class="c">${bad ? esc(RISK_SEVERITY_LABEL[it.severity] || "-") : "-"}</td></tr>`;
      }).join("")}</tbody>
    </table>
    <p class="pd-print-rule"> ※ 조사 내용이 '불량' 인 경우 문제점과 개선방향에 대해 작성바랍니다. 유해·위험 정도(상/중/하)를 체크바랍니다.</p>
    <h2 class="pd-print-h2 pd-newpage">현장 의견 · 조치 결과</h2>
  </div>` : "";
  const oldTitle = hasCk ? "" : `<h1 class="pd-print-title">위험성평가 근로자 의견청취 결과서</h1>
    <p class="pd-print-sub">산업안전보건법 위험성평가 — 근로자 의견 청취 기록</p>`;
  return `<div class="pd-print">
    ${official}
    ${oldTitle}
    <table class="pd-print-meta">
      <tr><th>기록 번호</th><td>의견 #${esc(o.id)}</td><th>등록일시</th><td>${esc(docStamp(o.createdAt) || o.createdLabel || "")}</td></tr>
      <tr><th>구역</th><td>${esc(o.zone || "-")}</td><th>위험수준</th><td>${esc(o.levelLabel || "")} (상/중/하)</td></tr>
      <tr><th>작성자</th><td>${esc(o.userName || "")}</td><th>부서</th><td>${esc(o.deptPath || "-")}</td></tr>
    </table>
    <table class="pd-print-table" style="margin-top:8px">
      <tr><th>유해·위험요인</th><td>${esc(o.hazard || "")}</td></tr>
      <tr><th>근로자 의견</th><td>${esc(o.opinion || "-")}</td></tr>
      <tr><th>연계 순회점검</th><td>${o.patrolId ? esc("#" + o.patrolId + (patrol ? " · " + patrol.zone + " · " + patrol.content : "")) : "연계 없음"}</td></tr>
      ${o.photoUrl ? `<tr><th>첨부 사진</th><td><img class="pd-print-photo" src="${esc(o.photoUrl)}" alt="첨부 사진"></td></tr>` : ""}
      <tr><th>조치 결과 · 답변</th><td>${esc(o.actionResult || "-")}</td></tr>
      <tr><th>조치자</th><td>${esc(o.actionBy || "-")}</td></tr>
      <tr><th>조치일시</th><td>${esc(docStamp(o.actionAt) || o.actionLabel || "-")}</td></tr>
      <tr><th>근로자 자필 서명</th><td class="pd-print-center">${o.signatureData ? `<img class="pd-print-sign" src="${esc(o.signatureData)}" alt="근로자 자필 서명">` : "-"}</td></tr>
    </table>
    <p class="pd-print-foot">휴먼TSS · HS2사업팀 — 위험성평가 근로자 의견청취 결과서 · 상태: ${esc(o.statusLabel || "")}</p>
  </div>`;
}
function riskDetailBodyHtml() {
  const o = RISK.detail;
  if (!o) {
    if (RISK.detailErr) return `<div class="card rep-state is-err">${icon("alert")}<b>의견청취 기록을 불러오지 못했습니다</b><span>${esc(RISK.detailErr)}</span><button class="btn ghost sm" type="button" data-act="go" data-to="#/risk-voice">목록으로</button></div>`;
    return `<div class="card empty">${icon("clock")}<b>의견청취 기록을 불러오는 중입니다</b><span>잠시만 기다려 주세요.</span></div>`;
  }
  const patrol = RISK.patrol;
  const admin = isAdmin();
  const s = o.status || "open";
  return `<div class="fp-detail-head">
      <div class="chips">${badge(o.statusLabel || RISK_STATUS_LABEL[s] || s, RISK_STATUS_TONE[s] || "neutral")}<span class="rv-lv l-${esc(o.level)}">위험 ${esc(o.levelLabel || RISK_LEVEL_LABEL[o.level] || "")}</span>${o.patrolId ? `<span class="rv-link-chip">${icon("walk", "sm")}순회점검 #${o.patrolId}</span>` : ""}${o.checklistSummary ? `<span class="rv-ck-chip${o.checklistSummary.bad ? " has-bad" : ""}">${icon("clip", "sm")}양호 ${o.checklistSummary.ok} · 불량 ${o.checklistSummary.bad}</span>` : ""}</div>
      <h2 class="fp-dtitle">${esc(o.hazard)}</h2>
      <div class="fp-dmeta">
        <span class="fp-meta-i">${icon("user", "sm")}${esc(o.userName || "운영")}</span>
        <span class="fp-meta-i">${icon("building", "sm")}${esc(o.deptPath || "-")}</span>
        <span class="fp-meta-i">${icon("pin", "sm")}${esc(o.zone || "구역 미지정")}</span>
        <span class="fp-meta-i">${icon("clock", "sm")}${esc(o.createdLabel || "")}</span>
      </div>
      <div class="fp-detail-acts"><button class="btn ghost sm" type="button" data-act="print">${icon("print", "sm")}인쇄 / PDF 저장</button>${admin ? `<a class="btn ghost sm" id="riskToTbm" href="#/tbm/new?risk=${o.id}">${icon("hardhat", "sm")}TBM으로 알리기</a>` : ""}</div>
    </div>
    ${riskChecklistDetailHtml(o)}
    <div class="card pad"><div class="fp-sec"><div class="fp-sec-h">${icon("alert", "sm")}유해·위험요인</div><div class="fp-sec-b">${esc(o.hazard || "")}</div></div></div>
    <div class="card pad"><div class="fp-sec"><div class="fp-sec-h">${icon("chat", "sm")}근로자 의견</div><div class="fp-sec-b">${esc(o.opinion || "-")}</div></div></div>
    ${o.photoUrl ? `<div class="card pad"><div class="fp-sec"><div class="fp-sec-h">${icon("camera", "sm")}첨부 사진</div><a class="fp-photo" href="${esc(o.photoUrl)}" target="_blank" rel="noopener"><img src="${esc(o.photoUrl)}" alt="첨부 사진" loading="lazy" decoding="async"></a></div></div>` : ""}
    ${o.patrolId ? `<span class="rv-patrol-link">${icon("walk", "sm")}<span>순회점검 #${o.patrolId}${patrol ? " · " + esc(patrol.zone) + " · " + esc(patrol.content) : ""}</span></span>` : ""}
    <div class="card pad">
      <div class="fp-review">
        <div class="fp-sec"><div class="fp-sec-h">${icon("checkc", "sm")}조치 결과 · 답변</div><div class="fp-sec-b">${esc(o.actionResult || "아직 조치 결과가 등록되지 않았습니다.")}</div></div>
        ${o.actionBy || o.actionLabel ? `<div class="fp-kv">
          <div><span>조치자</span><b>${esc(o.actionBy || "-")}</b></div>
          <div><span>조치일시</span><b>${esc(o.actionLabel || "-")}</b></div>
        </div>` : ""}
        <div class="fp-sec"><div class="fp-sec-h">${icon("paperclip", "sm")}근로자 자필 서명</div>
          <div class="fp-sign-box">${o.signatureData ? `<img src="${esc(o.signatureData)}" alt="근로자 자필 서명">` : ""}</div>
        </div>
      </div>
    </div>
    ${admin ? `<form class="card form-card rv-action-card" id="riskAdminForm" autocomplete="off" novalidate>
      <div class="fc-title">${icon("filter", "sm")}관리자 검토 · 조치</div>
      <div class="fld-row">
        <div class="fld"><label for="riskAdminStatus">상태</label><select class="select" id="riskAdminStatus">${["open", "linked", "resolved"].map(k => `<option value="${k}"${s === k ? " selected" : ""}>${RISK_STATUS_LABEL[k]}</option>`).join("")}</select></div>
        <div class="fld"><label for="riskAdminPatrol">연계 순회점검</label><select class="select" id="riskAdminPatrol">${riskPatrolOptionsHtml(o.patrolId)}</select></div>
      </div>
      <div class="fld"><label for="riskAdminAction">조치 결과 · 답변</label><textarea class="input" id="riskAdminAction" rows="3" maxlength="2000" placeholder="조치 내용과 근로자에게 전달할 답변을 적어 주세요">${esc(o.actionResult || "")}</textarea></div>
      <div class="form-msg" id="riskAdminMsg"></div>
      <div class="form-actions">
        <span class="f-hint">${badge(o.statusLabel || RISK_STATUS_LABEL[s] || s, RISK_STATUS_TONE[s] || "neutral", true)} 조치 완료 시 조치 결과 입력이 필요합니다</span>
        <button class="btn solid" id="riskAdminBtn" type="submit">${icon("check", "sm")}저장</button>
      </div>
    </form>` : ""}`;
}
function pageRiskDetail(id) {
  const sid = String(id);
  if (String(RISK.detailId) !== sid) { RISK.detailId = sid; RISK.detail = null; RISK.patrol = null; RISK.detailErr = ""; RISK.detailLoading = false; }
  return `<div class="page fp-detail-page rv-detail-page" id="riskDetailPage">
    <button class="backbtn" type="button" data-act="go" data-to="#/risk-voice">${icon("chev-l", "sm")}위험성평가 의견청취</button>
    <div id="riskDetailBody">${riskDetailBodyHtml()}</div>
    <div class="pd-print-wrap" id="riskPrintWrap">${RISK.detail ? riskPrintHtml(RISK.detail, RISK.patrol) : ""}</div>
  </div>`;
}
function paintRiskDetail() {
  const body = $("#riskDetailBody"); if (body) body.innerHTML = riskDetailBodyHtml();
  const pw = $("#riskPrintWrap"); if (pw) pw.innerHTML = RISK.detail ? riskPrintHtml(RISK.detail, RISK.patrol) : "";
}
async function loadRiskDetail(id) {
  RISK.detailId = String(id);
  RISK.detailLoading = true; RISK.detailErr = ""; RISK.detailStatus = 0;
  const body = $("#riskDetailBody"); if (body) body.innerHTML = riskDetailBodyHtml();
  try {
    const res = await api(`/api/risk-opinions/${encodeURIComponent(id)}`);
    if (RISK.detailId !== String(id)) return;
    RISK.detail = res.opinion || null; RISK.patrol = res.patrol || null;
  } catch (err) {
    if (RISK.detailId !== String(id)) return;
    RISK.detail = null; RISK.patrol = null; RISK.detailErr = err.message || "의견청취 기록을 불러오지 못했습니다."; RISK.detailStatus = err.status || 0;
  } finally {
    if (RISK.detailId === String(id)) { RISK.detailLoading = false; paintRiskDetail(); }
  }
}
async function onRiskSubmit() {
  const val = id => (($("#" + id) && $("#" + id).value) || "").trim();
  const zone = val("riskZone"), hazard = val("riskHazard"), opinion = val("riskOpinion");
  const level = val("riskLevel") || RISK.form.level;
  const patrolRaw = val("riskPatrol");
  const msg = $("#riskMsg"), pmsg = $("#riskPadMsg"), btn = $("#riskSubmit");
  const showErr = m => { if (msg) { msg.textContent = m; msg.classList.add("on"); } toast(m, "alert"); };
  if (msg) msg.classList.remove("on");
  RISK.form.date = val("riskCheckDate") || RISK.form.date;
  RISK.form.org = val("riskOrg"); RISK.form.worker = val("riskWorker"); RISK.form.place = val("riskPlace");
  // 21문항 검증 (모두 양호/불량 · 불량은 문제점 + 상/중/하 필수)
  RISK.showErrors = true;
  const cnt = riskChecklistCounts();
  let firstBadNo = null;
  const checklist = [];
  for (const q of RISK_CHECKLIST) {
    const it = RISK.checklist[q.no];
    if (!it || !it.answer) { if (firstBadNo == null) firstBadNo = q.no; continue; }
    if (it.answer === "bad") {
      const problem = String(it.problem || "").trim();
      if (!problem || !it.severity) { if (firstBadNo == null) firstBadNo = q.no; }
      checklist.push({ no: q.no, answer: "bad", problem, severity: it.severity || "" });
    } else checklist.push({ no: q.no, answer: "ok" });
  }
  if (cnt.unanswered > 0) {
    const q = RISK_CHECKLIST.find(x => x.no === firstBadNo);
    if (q) RISK.openGroups[q.group] = true;
    paintRiskChecklist(); riskScrollToQuestion(firstBadNo);
    return showErr(`아직 체크하지 않은 문항이 ${cnt.unanswered}개 있습니다. '전체 양호'로 한 번에 채우거나 해당 문항을 선택해 주세요.`);
  }
  if (firstBadNo != null) {
    const q = RISK_CHECKLIST.find(x => x.no === firstBadNo);
    if (q) RISK.openGroups[q.group] = true;
    paintRiskChecklist(); riskScrollToQuestion(firstBadNo);
    return showErr(`불량 ${firstBadNo}번 문항의 문제점·개선방향과 유해·위험 정도(상/중/하)를 입력해 주세요.`);
  }
  RISK.showErrors = false;
  if (!hazard) return showErr("유해·위험요인을 입력해 주세요.");
  if (!RISK.pad.hasInk) { scrollToEl("#riskPadCard"); if (pmsg) { pmsg.textContent = "서명 칸에 손가락으로 먼저 서명해 주세요."; pmsg.classList.add("on"); } return toast("서명 칸에 손가락으로 먼저 서명해 주세요.", "alert"); }
  const signatureData = tbmPadDataUrlGeneric(RISK.pad);
  if (!signatureData) return showErr("서명을 인식하지 못했습니다. 다시 서명해 주세요.");
  const f = ($("#riskPhoto") && $("#riskPhoto").files || [])[0];
  if (btn) { btn.disabled = true; btn.textContent = "제출 중…"; }
  try {
    const photoAttachmentId = f ? await uploadPhotoFile(f) : null;
    const res = await api("/api/risk-opinions", { method: "POST", body: {
      zone, hazard, level, opinion, photoAttachmentId, signatureData,
      patrolId: patrolRaw ? Number(patrolRaw) : null,
      orgPath: String(RISK.form.org || "").trim(), workerName: String(RISK.form.worker || "").trim(),
      checkDate: RISK.form.date, place: String(RISK.form.place || "").trim(), checklist
    } });
    toast("조사표를 등록했습니다", "check");
    draftClear("risk");
    RISK.pad.hasInk = false; RISK.form.level = "mid"; RISK.form.levelAuto = true; RISK.statusFilter = "all"; RISK.q = "";
    RISK.checklist = {}; RISK.showErrors = false; RISK.openGroups = { env: true, equip: false, chem: false, people: false };
    RISK.form.date = kstTodayStr(); RISK.form.place = RISK.form.placeAuto || "";
    refreshBootstrap().catch(() => {});
    if (res && res.opinion && res.opinion.id) go("#/risk-voice/p/" + res.opinion.id);
    else { RISK.loaded = false; loadRiskVoice(); }
  } catch (err) {
    showErr(err.message || "조사표를 등록하지 못했습니다.");
  } finally {
    if (btn) { btn.disabled = false; btn.innerHTML = `${icon("check", "sm")}조사표 제출`; }
  }
}
async function onRiskAdminSave() {
  const o = RISK.detail; if (!o) return;
  const val = id => (($("#" + id) && $("#" + id).value) || "").trim();
  const status = val("riskAdminStatus") || o.status;
  const patrolRaw = val("riskAdminPatrol");
  const actionResult = (($("#riskAdminAction") && $("#riskAdminAction").value) || "").trim();
  const msg = $("#riskAdminMsg"), btn = $("#riskAdminBtn");
  const showErr = m => { if (msg) { msg.textContent = m; msg.classList.add("on"); } toast(m, "alert"); };
  if (msg) msg.classList.remove("on");
  if (status === "resolved" && !actionResult) return showErr("조치 완료 처리 시 조치 결과·답변을 입력해 주세요.");
  if (btn) { btn.disabled = true; btn.textContent = "저장 중…"; }
  try {
    await api(`/api/risk-opinions/${encodeURIComponent(o.id)}`, { method: "PATCH", body: {
      status, actionResult, patrolId: patrolRaw ? Number(patrolRaw) : null
    } });
    toast("검토 결과를 저장했습니다", "check");
    await loadRiskDetail(o.id);
    refreshBootstrap().catch(() => {});
    loadWorkSummary();
  } catch (err) {
    showErr(err.message || "검토 결과를 저장하지 못했습니다.");
  } finally {
    if (btn) { btn.disabled = false; btn.innerHTML = `${icon("check", "sm")}저장`; }
  }
}

/* ---------- 3) 안전지킴이 (#/keeper) ---------- */
function keeperFormItemsHtml() {
  const it = KEEPER.form.items;
  return KEEPER_ITEMS.map((k, i) => `<div class="kp-irow">
      <span class="kp-irow-n">${i + 1}</span>
      <span class="kp-irow-lb">${esc(k.label)}</span>
      <div class="seg" role="group" aria-label="${esc(k.label)}">
        ${["ok", "warn", "bad"].map(s => `<button type="button" class="seg-btn is-${s}${it[k.key] === s ? " on" : ""}" data-act="keepItem" data-k="${k.key}" data-v="${s}" aria-pressed="${it[k.key] === s ? "true" : "false"}">${KEEPER_STATE_LABEL[s]}</button>`).join("")}
      </div>
    </div>`).join("");
}
function keeperStatHtml() {
  const s = KEEPER.summary || { total: 0, pending: 0, confirmed: 0, today: 0 };
  return `<div class="fp-stat-i t-brand"><span>전체 보고서</span><b>${Number(s.total) || 0}</b></div>
    <div class="fp-stat-i t-warn"><span>확인 대기</span><b>${Number(s.pending) || 0}</b></div>
    <div class="fp-stat-i t-ok"><span>확인 완료</span><b>${Number(s.confirmed) || 0}</b></div>
    <div class="fp-stat-i"><span>오늘</span><b>${Number(s.today) || 0}</b></div>`;
}
function keeperFilterChipsHtml() {
  const s = KEEPER.summary || {};
  const list = [
    { k: "all", l: "전체", n: s.total || 0 },
    { k: "pending", l: "확인 대기", n: s.pending || 0 },
    { k: "confirmed", l: "확인 완료", n: s.confirmed || 0 }
  ];
  return list.map(f => `<button type="button" class="chip${KEEPER.statusFilter === f.k ? " on" : ""}" data-act="keepFilter" data-f="${f.k}">${f.l} <span class="n">${f.n}</span></button>`).join("");
}
function kpCardHtml(l) {
  const meta = `<span class="fp-meta-i">${icon("user", "sm")}${esc(l.userName || "지킴이")}</span>
      <span class="fp-meta-i">${icon("pin", "sm")}${esc(l.zone || "구역 미지정")}</span>
      <span class="fp-meta-i">${icon("cal", "sm")}${esc(dateShort(l.logDate))}</span>`;
  if (keeperHasV34(l)) {
    const score = l.riskScore != null ? Number(l.riskScore) : (Number(l.likelihood) > 0 && Number(l.severity) > 0 ? Number(l.likelihood) * Number(l.severity) : null);
    const lv = KEEPER_RISK_LEVELS.find(x => x.label === l.riskLevel || x.key === l.riskLevel) || keeperRiskLevelOf(score);
    const tone = lv && (lv.key === "unacceptable" || lv.key === "critical") ? "bad" : lv && (lv.key === "substantial" || lv.key === "minor") ? "warn" : "ok";
    return `<a class="card fp-card kp-card" href="#/keeper/p/${l.id}">
      <div class="fp-card-top">
        ${badge(l.statusLabel || KEEPER_STATUS_LABEL[l.status] || l.status, KEEPER_STATUS_TONE[l.status] || "neutral")}
        ${lv ? `<span class="krz-lv" data-k="${lv.key}">위험성 ${score != null ? esc(score) : "-"} · ${esc(lv.label)}</span>` : ""}
        <span class="pp-cat">${esc(l.shift || "근무조")}</span>
      </div>
      <div class="fp-card-title">${esc(l.hazardFactor || l.hazardType || "활동보고서")}</div>
      <div class="fp-card-desc">${esc((l.actionContent || l.surveyResult || "").slice(0, 80))}</div>
      <div class="fp-card-foot">
        ${meta}
        ${l.proposalLinked ? `<span class="rv-sign-ok">${icon("file", "sm")}개선제안 #${esc(l.proposalId || "")}</span>` : ""}
        ${l.signatureData ? `<span class="rv-sign-ok">${icon("checkc", "sm")}서명</span>` : ""}
        <span class="fp-arrow">${icon("chev", "sm")}</span>
      </div>
    </a>`;
  }
  const it = l.items || {};
  const issues = typeof l.issues === "number" ? l.issues : KEEPER_ITEMS.filter(k => it[k.key] === "warn" || it[k.key] === "bad").length;
  return `<a class="card fp-card kp-card" href="#/keeper/p/${l.id}">
    <div class="fp-card-top">
      ${badge(l.statusLabel || KEEPER_STATUS_LABEL[l.status] || l.status, KEEPER_STATUS_TONE[l.status] || "neutral")}
      <span class="pp-cat">${esc(l.shift || "근무조")}</span>
    </div>
    <div class="fp-card-title">${issues ? `주의·불량 ${issues}건` : "6대 항목 모두 양호"}</div>
    <div class="kp-dots" aria-label="6대 점검항목 상태">${KEEPER_ITEMS.map(k => `<span class="kp-dot s-${it[k.key] || "ok"}" title="${esc(k.label)}"></span>`).join("")}</div>
    <div class="fp-card-desc">${esc((l.guidance || "계도·시정 없음").slice(0, 80))}</div>
    <div class="fp-card-foot">
      ${meta}
      ${l.signatureData ? `<span class="rv-sign-ok">${icon("checkc", "sm")}서명</span>` : ""}
      <span class="fp-arrow">${icon("chev", "sm")}</span>
    </div>
  </a>`;
}
function keeperListHtml() {
  if (KEEPER.err) return `<div class="card rep-state is-err">${icon("alert")}<b>활동보고서를 불러오지 못했습니다</b><span>${esc(KEEPER.err)}</span><button class="btn ghost sm" type="button" data-act="keepRetry">${icon("refresh", "sm")}다시 불러오기</button></div>`;
  if (!KEEPER.loaded) return `<div class="card empty">${icon("clock")}<b>활동보고서를 불러오는 중입니다</b><span>잠시만 기다려 주세요.</span></div>`;
  if (!KEEPER.items.length) {
    const filtered = KEEPER.statusFilter !== "all" || KEEPER.dateFilter;
    return `<div class="card"><div class="empty">${icon("shieldc")}<b>${filtered ? "조건에 맞는 활동보고서가 없습니다" : "아직 제출된 활동보고서가 없습니다"}</b><span>${filtered ? "다른 날짜·상태로 찾아보세요." : "쓰기 탭에서 첫 활동보고서를 써 보세요."}</span></div></div>`;
  }
  return `<div class="fp-list">${KEEPER.items.map(kpCardHtml).join("")}</div>`;
}
function keeperNumChipsHtml(kind, max, sel, txtMap) {
  const after = kind === "afterLik" || kind === "afterSev";
  return Array.from({ length: max }, (_, i) => i + 1).map(n => {
    const on = Number(sel) === n;
    return `<button type="button" class="kch${after ? " after" : ""}${on ? " on" : ""}" data-act="keepNum" data-kind="${kind}" data-n="${n}" aria-pressed="${on ? "true" : "false"}"><b>${n}</b><span>${esc(txtMap[n] || "")}</span></button>`;
  }).join("");
}
function keeperRiskPanelHtml() {
  const v = keeperV34Ensure();
  const score = (v.likelihood > 0 && v.severity > 0) ? v.likelihood * v.severity : null;
  const level = keeperRiskLevelOf(score);
  const afterScore = (v.afterLikelihood > 0 && v.afterSeverity > 0) ? v.afterLikelihood * v.afterSeverity : null;
  const afterLevel = keeperRiskLevelOf(afterScore);
  return `<div class="krz">
    <div class="krz-top">
      <div class="krz-score"><span>위험성 크기</span><b>${score == null ? "–" : score}</b></div>
      <div class="krz-info">
        ${level ? `<span class="krz-lv" data-k="${level.key}">${esc(level.label)} · ${esc(level.range)}</span><span class="krz-note">${esc(level.action)}</span>` : `<span class="krz-note">가능성(1~5)과 중대성(1~4)을 고르면 곱셈법으로 자동 계산되고, 6단계 관리 기준이 점등됩니다.</span>`}
      </div>
    </div>
    <details class="krz-ref"><summary>6단계 기준표 보기${icon("chev", "sm")}</summary><div class="krz-scale">${KEEPER_RISK_LEVELS.map(x => `<div class="krz-row${level && level.key === x.key ? " on" : ""}"><b>${esc(x.label)}</b><span class="mono">${esc(x.range)}</span><span>${esc(x.action)}</span></div>`).join("")}</div></details>
    ${afterScore != null ? `<div class="krz-cmp" style="margin:8px">${icon("checkc", "sm")}<span>개선 전 <b>${score != null ? `${score}점 · ${level ? level.label : "-"}` : "-"}</b> → 개선 후 <b>${afterScore}점 · ${afterLevel ? afterLevel.label : "-"}</b>${score != null ? ` (${score - afterScore >= 0 ? "-" : "+"}${Math.abs(score - afterScore)}점)` : ""}</span></div>` : ""}
  </div>`;
}
function keeperMeasuresHtml() {
  const v = keeperV34Ensure();
  return KEEPER_MEASURES.map(m => {
    const on = !!v.measures[m.key];
    return `<button type="button" class="kp-ms${on ? " on" : ""}" data-act="keepMeasure" data-k="${m.key}" aria-pressed="${on ? "true" : "false"}"><span class="kpm-box">${icon("check", "sm")}</span><span><b>${esc(m.label)}</b><span class="kpm-d">${esc(m.desc)}</span></span></button>`;
  }).join("");
}
function keeperProposalFieldsHtml() {
  const v = keeperV34Ensure(); const p = v.proposal;
  const fld = (k, label, ph, ta) => `<div class="fld"><label for="keepProp_${k}">${esc(label)}</label>${ta
    ? `<textarea class="input" id="keepProp_${k}" rows="2" maxlength="2000" data-keep-prop="${k}" placeholder="${esc(ph)}">${esc(p[k] || "")}</textarea>`
    : `<input class="input" id="keepProp_${k}" maxlength="160" data-keep-prop="${k}" value="${esc(p[k] || "")}" placeholder="${esc(ph)}">`}</div>`;
  return `<div class="kp-acc${v.proposalOpen ? " open" : ""}" id="keepProposalAcc">
    <button type="button" class="kp-acc-h" data-act="keepProposalToggle" aria-expanded="${v.proposalOpen ? "true" : "false"}"><span class="v34-num">5</span><b>개선 제안 연계 <span class="v34-sub">선택, 산안위 목록에 함께 등록</span></b><span class="kp-acc-chev">${icon("chev", "sm")}</span></button>
    <div class="kp-acc-b"${v.proposalOpen ? "" : " hidden"}>
      <label class="kp-switch-row" for="keepProposalLinked"><span><b>산안위 개선제안 목록에도 함께 등록</b>켜고 제출하면 같은 내용으로 개선제안이 자동 접수됩니다.</span><input type="checkbox" id="keepProposalLinked"${p.linked ? " checked" : ""}></label>
      <div class="fld"><label>구분</label><div class="chips" role="group" aria-label="개선제안 구분">${KEEPER_PROPOSAL_KINDS.map(k => `<button type="button" class="chip${p.kind === k ? " on" : ""}" data-act="keepPropKind" data-v="${esc(k)}">${esc(k)}</button>`).join("")}</div></div>
      ${fld("topic", "주제", "예: 검색대 앞 바닥 미끄럼 방지 매트 설치")}
      ${fld("purpose", "목적", "예: 우천 시 전도 사고 예방", true)}
      ${fld("current", "현행", "현재 상태", true)}
      ${fld("problem", "문제점", "현재 문제점", true)}
      ${fld("plan", "개선방안", "개선 방법", true)}
      ${fld("effect", "기대효과", "기대되는 효과", true)}
      <div class="fld"><label>희망등급</label><div class="chips" role="group" aria-label="희망등급">${KEEPER_PROPOSAL_GRADES.map(g => `<button type="button" class="chip${p.grade === g ? " on" : ""}" data-act="keepPropGrade" data-v="${esc(g)}">${esc(g)} 등급</button>`).join("")}</div></div>
      <div class="fld"><label for="keepProposalPhoto">사진 첨부 (선택)</label><input class="ps-file-input" id="keepProposalPhoto" type="file" accept="image/*,.heic,.heif"></div>
    </div>
  </div>`;
}
function pageKeeper() {
  const zones = patrolZones();
  const v = keeperV34Ensure();
  const u = AUTH.user || {};
  const dept = [u.team, u.part].filter(Boolean).join(" > ");
  const td = tbmTodayStr();
  const cur = workTab(["write", "list"]);
  const wait = isAdmin() && WORK && WORK.keeper ? Number(WORK.keeper.pending) || 0 : 0;
  return `<div class="page fp-page kp-page">
    <div class="pagehead compact">
      <div class="grow">
        <h2 class="ptitle">안전지킴이 활동보고서</h2>
        <p class="desc">공식 통합양식을 휴대폰에서 순서대로 씁니다. 위험성 크기는 가능성과 중대성을 고르면 자동으로 계산됩니다.</p>
      </div>
    </div>
    ${viewTabsHtml("keepTabs", "안전지킴이", [{ k: "write", t: "쓰기" }, { k: "list", t: "기록", n: wait, pre: "대기 " }], cur)}
    ${viewPanelHtml("keepTabs", "write", cur, `${draftBarHtml("keeper")}
    <div class="kp-steps" id="keepSteps" role="group" aria-label="활동보고서 작성 순서">${KP_STEPS.map((t, i) => `<button type="button" class="kp-step" data-act="kpStep" data-s="${i + 1}" aria-label="${i + 1}번 ${t}"><span class="kp-sn">${i + 1}</span><span class="kp-sl">${t}</span></button>`).join("")}</div>
    <form class="form-card kp-v34-form" id="keeperForm" autocomplete="off" novalidate>
      <section class="card v34-sec" id="kpS1">
        <div class="v34-sec-h"><span class="v34-num">1</span><b>기본 정보</b><span class="v34-sub">계정에서 자동으로 채움</span></div>
        <div class="v34-sec-b">
          <div class="kp-account">
            <div class="kp-acc-i"><span>성명</span><b>${esc(u.name || "-")}</b></div>
            <div class="kp-acc-i"><span>사번</span><b>${esc(u.sabun || "-")}</b></div>
            <div class="kp-acc-i"><span>소속</span><b title="${esc(dept)}">${esc(dept || "-")}</b></div>
            <div class="kp-acc-i"><span>직책</span><b>${esc(u.position || "-")}</b></div>
          </div>
          <div class="v34-grid2">
            <div class="fld"><label for="keepHireDate">입사일자</label><input class="input" id="keepHireDate" type="date" data-keep="hireDate" value="${esc(v.hireDate || "")}"></div>
            <div class="fld"><label for="keepActivityPeriod">활동기간</label><input class="input" id="keepActivityPeriod" maxlength="40" data-keep="activityPeriod" value="${esc(v.activityPeriod || keeperMonthLabel())}" placeholder="예: 2026년 12월"></div>
          </div>
          <div class="v34-grid2">
            <div class="fld"><label for="keepDate">활동일</label><input class="input" id="keepDate" type="date" value="${td}"></div>
            <div class="fld"><label for="keepShift">근무조</label><select class="select" id="keepShift">${KEEPER_SHIFTS.map(sh => `<option value="${esc(sh)}">${esc(sh)}</option>`).join("")}</select></div>
          </div>
          <div class="fld"><label for="keepZone">구역 / 게이트</label><select class="select" id="keepZone">${zones.map(z => `<option value="${esc(z)}">${esc(z)}</option>`).join("")}</select></div>
          <p class="tbm-helper">${icon("cal", "sm")} 제출 일자 : ${esc(fpDateLabel(td))} (자동 기록)</p>
        </div>
      </section>

      <section class="card v34-sec" id="kpS2">
        <div class="v34-sec-h"><span class="v34-num">2</span><b>주요 활동 내용</b><span class="v34-sub">해당하는 칸만 적기</span></div>
        <div class="v34-sec-b">
          <div class="fld"><label for="keepSurvey">유해·위험요인 조사 결과</label><textarea class="input" id="keepSurvey" rows="2" maxlength="2000" data-keep="surveyResult" placeholder="현장에서 찾은 유해·위험요인">${esc(v.surveyResult || "")}</textarea></div>
          <div class="fld"><label for="keepAction">개선 조치내용</label><textarea class="input" id="keepAction" rows="2" maxlength="2000" data-keep="actionContent" placeholder="직접 조치했거나 진행한 개선 내용">${esc(v.actionContent || "")}</textarea></div>
          <div class="fld"><label for="keepRequest">조치 요청 사항</label><textarea class="input" id="keepRequest" rows="2" maxlength="2000" data-keep="requestContent" placeholder="관리자·부서에 요청할 조치">${esc(v.requestContent || "")}</textarea></div>
          <div class="fld"><label for="keepNear">아차사고 사례 공유</label><textarea class="input" id="keepNear" rows="2" maxlength="2000" data-keep="nearMissShare" placeholder="아차사고 사례나 위험했던 순간">${esc(v.nearMissShare || "")}</textarea></div>
        </div>
      </section>

      <section class="card v34-sec" id="kpS3">
        <div class="v34-sec-h"><span class="v34-num">3</span><b>위험성평가</b><span class="v34-sub">점수는 자동 계산</span></div>
        <div class="v34-sec-b">
          <p class="tbm-helper" style="margin:0">${icon("info", "sm")} 근거 : 「사업장 위험성평가에 관한 지침」(고용노동부고시 제2026-73호, 2026. 11. 4.) · 아차사고 포함(제10조제3항)</p>
          <div class="fld"><label for="keepHazardFactor">위험요인</label><input class="input" id="keepHazardFactor" maxlength="300" data-keep="hazardFactor" value="${esc(v.hazardFactor || "")}" placeholder="예: 우천 시 검색대 앞 바닥 미끄럼"></div>
          <div class="fld"><label for="keepHazardType">주요 유형</label><input class="input" id="keepHazardType" maxlength="100" data-keep="hazardType" value="${esc(v.hazardType || "")}" placeholder="예: 전도 · 미끄럼 · 충돌"></div>
          <div class="fld"><label>가능성 <em>1~5</em></label><div class="kp-kchips" id="keepLikChips">${keeperNumChipsHtml("lik", 5, v.likelihood, KEEPER_LIK_TXT)}</div></div>
          <div class="fld"><label>중대성 <em>1~4</em></label><div class="kp-kchips" id="keepSevChips">${keeperNumChipsHtml("sev", 4, v.severity, KEEPER_SEV_TXT)}</div></div>
          <div id="keepRiskPanel">${keeperRiskPanelHtml()}</div>
          <div class="fld"><label>개선 후 가능성 <em>선택 · 개선 전후 비교</em></label><div class="kp-kchips" id="keepAfterLikChips">${keeperNumChipsHtml("afterLik", 5, v.afterLikelihood, KEEPER_LIK_TXT)}</div></div>
          <div class="fld"><label>개선 후 중대성 <em>선택</em></label><div class="kp-kchips" id="keepAfterSevChips">${keeperNumChipsHtml("afterSev", 4, v.afterSeverity, KEEPER_SEV_TXT)}</div></div>
          <div class="fld"><label>개선대책 우선순위 <em>적용한 대책 모두 선택</em></label><div class="kp-measures" id="keepMeasures">${keeperMeasuresHtml()}</div></div>
        </div>
      </section>

      <section class="card v34-sec" id="kpS4">
        <div class="v34-sec-h"><span class="v34-num">4</span><b>활동 사진</b><span class="v34-sub">개선 전후, 아차사고</span></div>
        <div class="v34-sec-b">
          <div class="kp-photo-grp"><b>${icon("camera", "sm")}개선 전 / 개선 후 (최대 2쌍)</b>
            <div class="kp-photo-grid">
              <div class="kp-photo-f"><span class="kp-photo-lb">개선 전 1</span><input class="ps-file-input" id="keepPhotoBefore1" type="file" accept="image/*,.heic,.heif"></div>
              <div class="kp-photo-f"><span class="kp-photo-lb">개선 후 1</span><input class="ps-file-input" id="keepPhotoAfter1" type="file" accept="image/*,.heic,.heif"></div>
              <div class="kp-photo-f"><span class="kp-photo-lb">개선 전 2</span><input class="ps-file-input" id="keepPhotoBefore2" type="file" accept="image/*,.heic,.heif"></div>
              <div class="kp-photo-f"><span class="kp-photo-lb">개선 후 2</span><input class="ps-file-input" id="keepPhotoAfter2" type="file" accept="image/*,.heic,.heif"></div>
            </div></div>
          <div class="kp-photo-grp"><b>${icon("alert", "sm")}아차사고 발생 가능 사항 (2장)</b>
            <div class="kp-photo-grid">
              <div class="kp-photo-f"><span class="kp-photo-lb">아차사고 1</span><input class="ps-file-input" id="keepPhotoNear1" type="file" accept="image/*,.heic,.heif"></div>
              <div class="kp-photo-f"><span class="kp-photo-lb">아차사고 2</span><input class="ps-file-input" id="keepPhotoNear2" type="file" accept="image/*,.heic,.heif"></div>
            </div></div>
          <div class="fld"><label for="keepPhotoNote">사진 위치 · 설명</label><input class="input" id="keepPhotoNote" maxlength="500" data-keep="photoNote" value="${esc(v.photoNote || "")}" placeholder="예: 정문 검색대 앞 바닥"></div>
        </div>
      </section>

      <div id="kpS5">${keeperProposalFieldsHtml()}</div>

      <div class="card v34-sec" id="kpS6">
        <div class="v34-sec-h"><span class="v34-num">6</span><b>지킴이 자필 확인</b><span class="v34-sub">제출 필수</span></div>
        <div class="v34-sec-b">
          <div class="fp-pad-card" id="keepPadCard">
            <div class="fp-pad-lead">${icon("paperclip", "sm")} 아래 서명 칸에 지킴이 자필 서명을 해 주세요.</div>
            <div class="tbm-pad-wrap">
              <canvas class="tbm-pad" id="keepPad" aria-label="안전지킴이 자필 서명 패드"></canvas>
              <span class="tbm-pad-line"></span>
              <span class="tbm-pad-ph">여기에 서명</span>
            </div>
            <div class="chips" style="margin-top:8px"><button type="button" class="btn ghost sm" data-act="keepPadClear">${icon("refresh", "sm")}서명 지우기</button></div>
            <div class="form-msg" id="keepPadMsg"></div>
          </div>
        </div>
      </div>

      <div class="form-msg" id="keepMsg"></div>
      <div class="form-actions">
        <span class="f-hint">${badge(myDeviceLabel(), "info", true)} 제출 시 상태는 '확인 대기'입니다</span>
        <button class="btn solid" id="keepSubmit" type="submit">${icon("check", "sm")}활동보고서 제출</button>
      </div>
    </form>`)}
    ${viewPanelHtml("keepTabs", "list", cur, `<div class="fp-stat" id="keepStat">${keeperStatHtml()}</div>
    <div class="card fp-toolbar">
      <div class="kp-datebar">
        <label for="keepDateFilter">활동일</label>
        <input class="input" id="keepDateFilter" type="date" value="${esc(KEEPER.dateFilter)}">
        <div class="chips fp-chips" id="keepChips">${keeperFilterChipsHtml()}</div>
      </div>
    </div>
    <div class="fp-list" id="keepList">${keeperListHtml()}</div>
    ${xpToolbarHtml("keeper", `<a class="btn ghost sm" id="keepCsvLink" href="/api/keeper-logs/export.csv" download>${icon("download", "sm")}점검 항목 CSV</a>`)}`)}
  </div>`;
}
/* 작성 순서 막대 — 어디까지 썼는지 보여 주고, 누르면 그 칸으로 간다. */
const KP_STEPS = ["기본", "활동", "위험성", "사진", "제안", "서명"];
function keeperStepDone(n) {
  const v = keeperV34Ensure(), p = v.proposal || {};
  if (n === 1) return !!(($("#keepDate") && $("#keepDate").value) && ($("#keepZone") && $("#keepZone").value));
  if (n === 2) return !!(v.surveyResult || v.actionContent || v.requestContent || v.nearMissShare);
  if (n === 3) return Number(v.likelihood) > 0 && Number(v.severity) > 0;
  if (n === 4) return $$("#kpS4 input[type=file]").some(x => x.files && x.files.length);
  if (n === 5) return !!(p.linked && p.topic && p.problem && p.plan);
  return !!KEEPER.pad.hasInk;
}
function paintKeeperSteps() {
  $$("#keepSteps .kp-step").forEach(b => {
    const n = Number(b.dataset.s), on = keeperStepDone(n);
    b.classList.toggle("is-done", on);
    b.setAttribute("aria-label", `${n}번 ${KP_STEPS[n - 1]}, ${on ? "작성함" : "아직 비어 있음"}`);
    const s = b.querySelector(".kp-sn"), want = on ? "done" : "num";
    if (s && s.dataset.s !== want) { s.dataset.s = want; s.innerHTML = on ? icon("check", "sm") : String(n); }
  });
}
function keeperStepsInit() {
  const f = $("#keeperForm");
  if (!f || !f.addEventListener) return;
  const later = () => setTimeout(paintKeeperSteps, 0);
  ["input", "change", "click", "pointerup", "touchend"].forEach(ev => f.addEventListener(ev, later, { passive: true }));
  paintKeeperSteps();
}
function keeperRepaintForm() {
  const v = keeperV34Ensure();
  $$("#keeperForm [data-keep]").forEach(el => { el.value = v[el.dataset.keep] || ""; });
  $$("#keeperForm [data-keep-prop]").forEach(el => { el.value = v.proposal[el.dataset.keepProp] || ""; });
  const lk = $("#keepProposalLinked"); if (lk) lk.checked = !!v.proposal.linked;
  paintKeeperRisk(); paintKeeperMeasures(); paintKeeperProposal();
}
function scrollToEl(sel) {
  const el = $(sel);
  if (!el || !el.scrollIntoView) return;
  const calm = !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  el.scrollIntoView({ block: "start", behavior: calm ? "auto" : "smooth" });
}
function paintKeeperRisk() {
  // v35 — 전체 innerHTML 교체 대신 칩·위험성 패널을 제자리 갱신
  ["lik", "sev", "afterLik", "afterSev"].forEach(kind => keeperSyncNumChips(kind));
  keeperPaintRiskPanel();
}
function keeperSyncNumChips(kind) {
  const v = keeperV34Ensure();
  const sel = kind === "lik" ? v.likelihood : kind === "sev" ? v.severity : kind === "afterLik" ? v.afterLikelihood : v.afterSeverity;
  document.querySelectorAll(`.kch[data-kind="${kind}"]`).forEach(b => {
    const on = Number(b.dataset.n) === Number(sel);
    if (b.classList.contains("on") !== on) b.classList.toggle("on", on);
    const ap = on ? "true" : "false"; if (b.getAttribute("aria-pressed") !== ap) b.setAttribute("aria-pressed", ap);
  });
}
function keeperPaintRiskPanel() {
  const v = keeperV34Ensure();
  const root = document.querySelector("#keepRiskPanel .krz");
  if (!root) { const el = $("#keepRiskPanel"); if (el) el.innerHTML = keeperRiskPanelHtml(); return; }
  const score = (v.likelihood > 0 && v.severity > 0) ? v.likelihood * v.severity : null;
  const level = keeperRiskLevelOf(score);
  const afterScore = (v.afterLikelihood > 0 && v.afterSeverity > 0) ? v.afterLikelihood * v.afterSeverity : null;
  const afterLevel = keeperRiskLevelOf(afterScore);
  const sc = root.querySelector(".krz-score b");
  const sTxt = score == null ? "–" : String(score);
  if (sc && sc.textContent !== sTxt) sc.textContent = sTxt;
  const info = root.querySelector(".krz-info");
  if (info) {
    const sig = level ? `${level.key}|${level.label}|${level.range}|${level.action}` : "none";
    if (info.dataset.sig !== sig) {
      info.dataset.sig = sig;
      info.innerHTML = level
        ? `<span class="krz-lv" data-k="${level.key}">${esc(level.label)} · ${esc(level.range)}</span><span class="krz-note">${esc(level.action)}</span>`
        : `<span class="krz-note">가능성(1~5)과 중대성(1~4)을 고르면 곱셈법으로 자동 계산되고, 6단계 관리 기준이 점등됩니다.</span>`;
    }
  }
  root.querySelectorAll(".krz-scale .krz-row").forEach((row, i) => {
    const x = KEEPER_RISK_LEVELS[i];
    const on = !!(level && x && level.key === x.key);
    if (row.classList.contains("on") !== on) row.classList.toggle("on", on);
  });
  let cmp = root.querySelector(".krz-cmp");
  if (afterScore != null) {
    const html = `${icon("checkc", "sm")}<span>개선 전 <b>${score != null ? `${score}점 · ${level ? level.label : "-"}` : "-"}</b> → 개선 후 <b>${afterScore}점 · ${afterLevel ? afterLevel.label : "-"}</b>${score != null ? ` (${score - afterScore >= 0 ? "-" : "+"}${Math.abs(score - afterScore)}점)` : ""}</span>`;
    if (!cmp) { cmp = document.createElement("div"); cmp.className = "krz-cmp"; cmp.style.margin = "8px"; root.appendChild(cmp); }
    if (cmp.dataset.sig !== html) { cmp.dataset.sig = html; cmp.innerHTML = html; }
  } else if (cmp) cmp.remove();
}
function paintKeeperMeasures() {
  const v = keeperV34Ensure();
  document.querySelectorAll("#keepMeasures .kp-ms").forEach(b => {
    const on = !!v.measures[b.dataset.k];
    if (b.classList.contains("on") !== on) b.classList.toggle("on", on);
    const ap = on ? "true" : "false"; if (b.getAttribute("aria-pressed") !== ap) b.setAttribute("aria-pressed", ap);
  });
}
function paintKeeperProposal() {
  const v = keeperV34Ensure();
  const acc = $("#keepProposalAcc");
  if (!acc) return;
  acc.classList.toggle("open", !!v.proposalOpen);
  const head = acc.querySelector(".kp-acc-h"); if (head) head.setAttribute("aria-expanded", v.proposalOpen ? "true" : "false");
  const body = acc.querySelector(".kp-acc-b"); if (body) body.hidden = !v.proposalOpen;
  acc.querySelectorAll('[data-act="keepPropKind"]').forEach(b => { const on = b.dataset.v === v.proposal.kind; b.classList.toggle("on", on); });
  acc.querySelectorAll('[data-act="keepPropGrade"]').forEach(b => { const on = b.dataset.v === v.proposal.grade; b.classList.toggle("on", on); });
}
async function loadKeeper() {
  KEEPER.loading = true; KEEPER.err = "";
  try {
    const qs = new URLSearchParams();
    if (KEEPER.statusFilter && KEEPER.statusFilter !== "all") qs.set("status", KEEPER.statusFilter);
    if (KEEPER.dateFilter) qs.set("date", KEEPER.dateFilter);
    if (KEEPER.q) qs.set("q", KEEPER.q);
    const res = await api("/api/keeper-logs" + (qs.toString() ? "?" + qs.toString() : ""));
    KEEPER.items = res.logs || [];
    KEEPER.summary = res.summary || null;
    if (Array.isArray(res.items) && res.items.length) KEEPER.itemsMeta = res.items;
    if (Array.isArray(res.statuses)) KEEPER.statuses = res.statuses;
    KEEPER.loaded = true;
  } catch (err) {
    KEEPER.err = err.message || "활동보고서를 불러오지 못했습니다.";
    KEEPER.items = []; KEEPER.loaded = true;
  } finally {
    KEEPER.loading = false;
    const { segs } = parseHash();
    if ((segs[0] || "") === "keeper" && !segs[1]) paintKeeper();
  }
}
function paintKeeper() {
  const list = $("#keepList"); if (list) list.innerHTML = keeperListHtml();
  const chips = $("#keepChips"); if (chips) chips.innerHTML = keeperFilterChipsHtml();
  const stat = $("#keepStat"); if (stat) stat.innerHTML = keeperStatHtml();
}
function initKeepPad() {
  const cv = $("#keepPad");
  if (!cv) return;
  tbmPadSetup(KEEPER.pad, cv, "#keepPadCard .tbm-pad-ph", "#keepPadMsg");
}
function clearKeepPad() { tbmPadClearGeneric(KEEPER.pad, "#keepPadCard .tbm-pad-ph", "#keepPadMsg"); }
function keeperPrintHtml(l) {
  if (!l) return "";
  if (keeperHasV34(l)) return keeperV34PrintHtml(l);
  return `<div class="pd-print">
    <h1 class="pd-print-title">안전지킴이 활동일지</h1>
    <p class="pd-print-sub">휴먼TSS 시설·안전 포털 — HS2사업팀</p>
    <table class="pd-print-meta">
      <tr><th>활동일</th><td>${esc(fpDateLabel(l.logDate))}</td><th>근무조</th><td>${esc(l.shift || "-")}</td></tr>
      <tr><th>구역</th><td>${esc(l.zone || "-")}</td><th>지킴이</th><td>${esc(l.userName || "")}</td></tr>
      <tr><th>부서</th><td>${esc(l.deptPath || "-")}</td><th>제출일시</th><td>${esc(docStamp(l.createdAt) || l.createdLabel || "")}</td></tr>
    </table>
    <h2 class="pd-print-h2">현장 6대 점검항목</h2>
    <table class="pd-print-table">
      ${KEEPER_ITEMS.map((k, i) => `<tr><th>${esc((i + 1) + ". " + k.label)}</th><td>${esc(KEEPER_STATE_LABEL[(l.items || {})[k.key]] || "-")}</td></tr>`).join("")}
    </table>
    <table class="pd-print-table" style="margin-top:8px">
      <tr><th>계도 · 시정 내용</th><td>${esc(l.guidance || "-")}</td></tr>
      <tr><th>특이사항</th><td>${esc(l.notes || "-")}</td></tr>
      ${l.photoUrl ? `<tr><th>첨부 사진</th><td><img class="pd-print-photo" src="${esc(l.photoUrl)}" alt="첨부 사진"></td></tr>` : ""}
      <tr><th>지킴이 자필 서명</th><td class="pd-print-center">${l.signatureData ? `<img class="pd-print-sign" src="${esc(l.signatureData)}" alt="지킴이 자필 서명">` : "-"}</td></tr>
      <tr><th>확인 상태</th><td>${esc(l.statusLabel || KEEPER_STATUS_LABEL[l.status] || l.status || "")}</td></tr>
      <tr><th>확인 코멘트</th><td>${esc(l.confirmComment || "-")}</td></tr>
      <tr><th>확인자</th><td>${esc(l.confirmedBy || "-")}</td></tr>
      <tr><th>확인일시</th><td>${esc(docStamp(l.confirmedAt) || l.confirmedLabel || "-")}</td></tr>
    </table>
    <p class="pd-print-foot">휴먼TSS · HS2사업팀 — 안전지킴이 활동일지</p>
  </div>`;
}
function keeperV34DetailHtml(l) {
  const score = l.riskScore != null ? Number(l.riskScore) : (Number(l.likelihood) > 0 && Number(l.severity) > 0 ? Number(l.likelihood) * Number(l.severity) : null);
  const lv = KEEPER_RISK_LEVELS.find(x => x.label === l.riskLevel || x.key === l.riskLevel) || keeperRiskLevelOf(score);
  const afterScore = l.afterScore != null ? Number(l.afterScore) : (Number(l.afterLikelihood) > 0 && Number(l.afterSeverity) > 0 ? Number(l.afterLikelihood) * Number(l.afterSeverity) : null);
  const afterLv = KEEPER_RISK_LEVELS.find(x => x.label === l.afterLevel || x.key === l.afterLevel) || keeperRiskLevelOf(afterScore);
  const measures = Array.isArray(l.measures) ? l.measures.map(String) : [];
  const photos = [
    ["개선 전 1", l.photoBefore1Url], ["개선 전 2", l.photoBefore2Url],
    ["개선 후 1", l.photoAfter1Url], ["개선 후 2", l.photoAfter2Url],
    ["아차사고 1", l.photoNear1Url], ["아차사고 2", l.photoNear2Url]
  ].filter(x => x[1]);
  const pj = l.proposal && typeof l.proposal === "object" ? l.proposal : {};
  const hasP = l.proposalLinked || pj.topic || pj.problem || pj.plan;
  const admin = isAdmin();
  return `<div class="fp-detail-head">
      <div class="chips">${badge(l.statusLabel || KEEPER_STATUS_LABEL[l.status] || l.status, KEEPER_STATUS_TONE[l.status] || "neutral")}<span class="pp-cat">${esc(l.shift || "근무조")}</span><span class="pp-cat">${esc(fpDateLabel(l.logDate))}</span>${lv ? `<span class="krz-lv" data-k="${lv.key}">위험성 ${score != null ? esc(score) : "-"} · ${esc(lv.label)}</span>` : ""}</div>
      <h2 class="fp-dtitle">${esc(l.userName || "지킴이")} · 안전지킴이 활동보고서</h2>
      <div class="fp-dmeta">
        <span class="fp-meta-i">${icon("user", "sm")}${esc(l.userName || "")}${l.sabun ? ` · ${esc(l.sabun)}` : ""}</span>
        <span class="fp-meta-i">${icon("building", "sm")}${esc(l.deptPath || "-")}${l.position ? ` · ${esc(l.position)}` : ""}</span>
        <span class="fp-meta-i">${icon("pin", "sm")}${esc(l.zone || "구역 미지정")}</span>
        <span class="fp-meta-i">${icon("clock", "sm")}${esc(l.createdLabel || "")}</span>
      </div>
      <div class="fp-detail-acts"><button class="btn ghost sm" type="button" data-act="print">${icon("print", "sm")}인쇄 / PDF 저장</button>${admin ? `<a class="btn ghost sm" id="keepDocxLink" href="/api/keeper-logs/${esc(l.id)}/export.docx" download>${icon("download", "sm")}워드(.docx) 받기</a>` : ""}</div>
    </div>
    <div class="card pad kp-rec-v34">
      <div class="fp-sec-h">${icon("file", "sm")}Ⅰ. 기본 정보</div>
      <div class="fp-kv">
        <div><span>입사 일자</span><b>${esc(fpDateLabel(l.hireDate) || "-")}</b></div>
        <div><span>활동 기간</span><b>${esc(l.activityPeriod || "-")}</b></div>
        <div><span>활동일 · 근무조</span><b>${esc(fpDateLabel(l.logDate) || "-")} · ${esc(l.shift || "-")}</b></div>
        <div><span>구역</span><b>${esc(l.zone || "-")}</b></div>
      </div>
    </div>
    <div class="card pad kp-rec-v34">
      <div class="fp-sec-h">${icon("clip", "sm")}Ⅱ. 주요 활동 내용</div>
      <div class="fp-sec"><div class="fp-sec-h">유해·위험요인 조사 결과</div><div class="fp-sec-b">${esc(l.surveyResult || "-")}</div></div>
      <div class="fp-sec"><div class="fp-sec-h">개선 조치내용</div><div class="fp-sec-b">${esc(l.actionContent || "-")}</div></div>
      <div class="fp-sec"><div class="fp-sec-h">조치 요청 사항</div><div class="fp-sec-b">${esc(l.requestContent || "-")}</div></div>
      <div class="fp-sec"><div class="fp-sec-h">아차사고 사례 공유</div><div class="fp-sec-b">${esc(l.nearMissShare || "-")}</div></div>
    </div>
    <div class="card pad kp-rec-v34">
      <div class="fp-sec-h">${icon("shieldc", "sm")}Ⅲ. 위험성평가 <span class="v34-sub">가능성 × 중대성 = 위험성 크기</span></div>
      <div class="fp-kv"><div><span>위험요인</span><b>${esc(l.hazardFactor || "-")}</b></div><div><span>주요 유형</span><b>${esc(l.hazardType || "-")}</b></div></div>
      <div class="krz"><div class="krz-top">
        <div class="krz-score"><span>위험성 크기</span><b>${score == null ? "–" : esc(score)}</b></div>
        <div class="krz-info">${lv ? `<span class="krz-lv" data-k="${lv.key}">${esc(lv.label)} · ${esc(lv.range)}</span><span class="krz-note">${esc(lv.action)}</span>` : `<span class="krz-note">위험성평가 미작성</span>`}<span class="krz-note">가능성 ${l.likelihood == null ? "-" : esc(l.likelihood)} × 중대성 ${l.severity == null ? "-" : esc(l.severity)}</span></div>
      </div>
      <div class="krz-scale">${KEEPER_RISK_LEVELS.map(x => `<div class="krz-row${lv && lv.key === x.key ? " on" : ""}"><b>${esc(x.label)}</b><span class="mono">${esc(x.range)}</span><span>${esc(x.action)}</span></div>`).join("")}</div>
      ${afterScore != null ? `<div class="krz-cmp" style="margin:8px">${icon("checkc", "sm")}<span>개선 전 <b>${score != null ? `${score}점 · ${lv ? lv.label : "-"}` : "-"}</b> → 개선 후 <b>${afterScore}점 · ${afterLv ? afterLv.label : "-"}</b></span></div>` : ""}
      </div>
      <div><div class="fp-sec-h">${icon("checkc", "sm")}개선대책 우선순위</div>
        <div class="kp-measures" style="margin-top:6px">${KEEPER_MEASURES.map(m => { const on = measures.includes(m.key) || measures.includes(m.label); return `<div class="kp-ms${on ? " on" : ""}" style="cursor:default"><span class="kpm-box">${on ? icon("check", "sm") : ""}</span><span><b>${esc(m.label)}</b><span class="kpm-d">${esc(m.desc)}</span></span></div>`; }).join("")}</div></div>
    </div>
    ${photos.length ? `<div class="card pad kp-rec-v34">
      <div class="fp-sec-h">${icon("camera", "sm")}Ⅳ. 활동 사진</div>
      <div class="kp-rec-photos">${photos.map(([lb, url]) => `<a class="kp-rec-photo" href="${esc(url)}" target="_blank" rel="noopener"><span>${esc(lb)}</span><img src="${esc(url)}" alt="${esc(lb)}" loading="lazy" decoding="async"></a>`).join("")}</div>
      ${l.photoNote ? `<div class="fp-kv"><div><span>위치 · 설명</span><b>${esc(l.photoNote)}</b></div></div>` : ""}
    </div>` : ""}
    ${hasP ? `<div class="card pad kp-rec-v34">
      <div class="fp-sec-h">${icon("file", "sm")}Ⅴ. 개선 제안 연계 ${l.proposalLinked ? badge("산안위 함께 등록", "ok", true) : badge("연계 안 함", "neutral", true)}</div>
      <div class="fp-kv">
        <div><span>구분</span><b>${esc(pj.kind || "-")}</b></div>
        <div><span>희망등급</span><b>${esc(pj.grade ? pj.grade + " 등급" : "-")}</b></div>
        <div><span>주제</span><b>${esc(pj.topic || "-")}</b></div>
        <div><span>목적</span><b>${esc(pj.purpose || "-")}</b></div>
        <div><span>현행</span><b>${esc(pj.current || "-")}</b></div>
        <div><span>문제점</span><b>${esc(pj.problem || "-")}</b></div>
        <div><span>개선방안</span><b>${esc(pj.plan || "-")}</b></div>
        <div><span>기대효과</span><b>${esc(pj.effect || "-")}</b></div>
      </div>
      ${l.proposalId ? `<div class="chips" style="margin-top:8px"><a class="btn ghost sm" href="#/proposals/p/${esc(l.proposalId)}" data-act="go" data-to="#/proposals/p/${esc(l.proposalId)}">${icon("file", "sm")}산안위 개선제안 #${esc(l.proposalId)} 보기</a></div>` : ""}
    </div>` : ""}
    <div class="card pad">
      <div class="fp-review">
        <div class="fp-sec"><div class="fp-sec-h">${icon("paperclip", "sm")}지킴이 자필 확인</div>
          <div class="fp-sign-box">${l.signatureData ? `<img src="${esc(l.signatureData)}" alt="지킴이 자필 서명">` : ""}</div>
        </div>
        <div class="fp-sec"><div class="fp-sec-h">${icon("checkc", "sm")}관리자 확인${l.status === "confirmed" ? badge("확인 완료", "ok", true) : ""}</div><div class="fp-sec-b">${esc(l.confirmComment || (l.status === "confirmed" ? "따로 남긴 의견이 없습니다." : "아직 확인 전입니다."))}</div></div>
        <div class="fp-kv">
          <div><span>확인자</span><b>${esc(l.confirmedBy || "-")}</b></div>
          <div><span>확인일시</span><b>${esc(l.confirmedLabel || "-")}</b></div>
        </div>
      </div>
    </div>
    ${admin && l.status !== "confirmed" ? `<form class="card form-card kp-confirm-card" id="keepConfirmForm" autocomplete="off" novalidate>
      <div class="fc-title">${icon("checkc", "sm")}활동보고서 확인</div>
      <div class="fld"><label for="keepConfirmComment">확인 코멘트 (선택)</label><textarea class="input" id="keepConfirmComment" rows="2" maxlength="1000" placeholder="현장 점검 확인 의견을 남겨 주세요"></textarea></div>
      <div class="form-msg" id="keepConfirmMsg"></div>
      <div class="form-actions">
        <span class="f-hint">${badge("확인 대기", "warn", true)} 확인 완료로 바꾸면 확인자·시각이 기록됩니다</span>
        <button class="btn solid" id="keepConfirmBtn" type="submit">${icon("check", "sm")}확인 완료 처리</button>
      </div>
    </form>` : ""}`;
}
function keeperDetailBodyHtml() {
  const l = KEEPER.detail;
  if (!l) {
    if (KEEPER.detailErr) return `<div class="card rep-state is-err">${icon("alert")}<b>활동보고서를 불러오지 못했습니다</b><span>${esc(KEEPER.detailErr)}</span><button class="btn ghost sm" type="button" data-act="go" data-to="#/keeper">목록으로</button></div>`;
    return `<div class="card empty">${icon("clock")}<b>활동보고서를 불러오는 중입니다</b><span>잠시만 기다려 주세요.</span></div>`;
  }
  if (keeperHasV34(l)) return keeperV34DetailHtml(l);
  const admin = isAdmin();
  const it = l.items || {};
  return `<div class="fp-detail-head">
      <div class="chips">${badge(l.statusLabel || KEEPER_STATUS_LABEL[l.status] || l.status, KEEPER_STATUS_TONE[l.status] || "neutral")}<span class="pp-cat">${esc(l.shift || "근무조")}</span><span class="pp-cat">${esc(fpDateLabel(l.logDate))}</span></div>
      <h2 class="fp-dtitle">${esc(l.userName || "지킴이")} · 안전지킴이 활동보고서</h2>
      <div class="fp-dmeta">
        <span class="fp-meta-i">${icon("user", "sm")}${esc(l.userName || "")}</span>
        <span class="fp-meta-i">${icon("building", "sm")}${esc(l.deptPath || "-")}</span>
        <span class="fp-meta-i">${icon("pin", "sm")}${esc(l.zone || "구역 미지정")}</span>
        <span class="fp-meta-i">${icon("clock", "sm")}${esc(l.createdLabel || "")}</span>
      </div>
      <div class="fp-detail-acts"><button class="btn ghost sm" type="button" data-act="print">${icon("print", "sm")}인쇄 / PDF 저장</button></div>
    </div>
    <div class="card pad"><div class="fp-sec"><div class="fp-sec-h">${icon("shieldc", "sm")}현장 6대 점검항목</div>
      <div class="kp-grid">${KEEPER_ITEMS.map((k, i) => { const st = it[k.key] || "ok"; return `<div class="kp-tile s-${st}"><b><i>${i + 1}</i>${esc(k.label)}</b><em>${esc(KEEPER_STATE_LABEL[st] || st)}</em></div>`; }).join("")}</div>
    </div></div>
    <div class="card pad"><div class="fp-sec"><div class="fp-sec-h">${icon("clip", "sm")}계도 · 시정 내용</div><div class="fp-sec-b">${esc(l.guidance || "-")}</div></div></div>
    <div class="card pad"><div class="fp-sec"><div class="fp-sec-h">${icon("info", "sm")}특이사항</div><div class="fp-sec-b">${esc(l.notes || "-")}</div></div></div>
    ${l.photoUrl ? `<div class="card pad"><div class="fp-sec"><div class="fp-sec-h">${icon("camera", "sm")}첨부 사진</div><a class="fp-photo" href="${esc(l.photoUrl)}" target="_blank" rel="noopener"><img src="${esc(l.photoUrl)}" alt="첨부 사진" loading="lazy" decoding="async"></a></div></div>` : ""}
    <div class="card pad">
      <div class="fp-review">
        <div class="fp-sec"><div class="fp-sec-h">${icon("paperclip", "sm")}지킴이 자필 서명</div>
          <div class="fp-sign-box">${l.signatureData ? `<img src="${esc(l.signatureData)}" alt="지킴이 자필 서명">` : ""}</div>
        </div>
        <div class="fp-sec"><div class="fp-sec-h">${icon("checkc", "sm")}관리자 확인${l.status === "confirmed" ? badge("확인 완료", "ok", true) : ""}</div><div class="fp-sec-b">${esc(l.confirmComment || (l.status === "confirmed" ? "따로 남긴 의견이 없습니다." : "아직 확인 전입니다."))}</div></div>
        <div class="fp-kv">
          <div><span>확인자</span><b>${esc(l.confirmedBy || "-")}</b></div>
          <div><span>확인일시</span><b>${esc(l.confirmedLabel || "-")}</b></div>
        </div>
      </div>
    </div>
    ${admin && l.status !== "confirmed" ? `<form class="card form-card kp-confirm-card" id="keepConfirmForm" autocomplete="off" novalidate>
      <div class="fc-title">${icon("checkc", "sm")}활동보고서 확인</div>
      <div class="fld"><label for="keepConfirmComment">확인 코멘트 (선택)</label><textarea class="input" id="keepConfirmComment" rows="2" maxlength="1000" placeholder="현장 점검 확인 의견을 남겨 주세요"></textarea></div>
      <div class="form-msg" id="keepConfirmMsg"></div>
      <div class="form-actions">
        <span class="f-hint">${badge("확인 대기", "warn", true)} 확인 완료로 바꾸면 확인자·시각이 기록됩니다</span>
        <button class="btn solid" id="keepConfirmBtn" type="submit">${icon("check", "sm")}확인 완료 처리</button>
      </div>
    </form>` : ""}`;
}
function pageKeeperDetail(id) {
  const sid = String(id);
  if (String(KEEPER.detailId) !== sid) { KEEPER.detailId = sid; KEEPER.detail = null; KEEPER.detailErr = ""; KEEPER.detailLoading = false; }
  return `<div class="page fp-detail-page kp-detail-page" id="keepDetailPage">
    <button class="backbtn" type="button" data-act="go" data-to="#/keeper">${icon("chev-l", "sm")}안전지킴이 활동보고서</button>
    <div id="keepDetailBody">${keeperDetailBodyHtml()}</div>
    <div class="pd-print-wrap" id="keepPrintWrap">${KEEPER.detail ? keeperPrintHtml(KEEPER.detail) : ""}</div>
  </div>`;
}
function paintKeeperDetail() {
  const body = $("#keepDetailBody"); if (body) body.innerHTML = keeperDetailBodyHtml();
  const pw = $("#keepPrintWrap"); if (pw) pw.innerHTML = KEEPER.detail ? keeperPrintHtml(KEEPER.detail) : "";
}
async function loadKeeperDetail(id) {
  KEEPER.detailId = String(id);
  KEEPER.detailLoading = true; KEEPER.detailErr = ""; KEEPER.detailStatus = 0;
  const body = $("#keepDetailBody"); if (body) body.innerHTML = keeperDetailBodyHtml();
  try {
    const res = await api(`/api/keeper-logs/${encodeURIComponent(id)}`);
    if (KEEPER.detailId !== String(id)) return;
    KEEPER.detail = res.log || null;
  } catch (err) {
    if (KEEPER.detailId !== String(id)) return;
    KEEPER.detail = null; KEEPER.detailErr = err.message || "활동보고서를 불러오지 못했습니다."; KEEPER.detailStatus = err.status || 0;
  } finally {
    if (KEEPER.detailId === String(id)) { KEEPER.detailLoading = false; paintKeeperDetail(); }
  }
}
async function onKeeperSubmit() {
  if (KEEPER.submitting) return;
  const v = keeperV34Ensure();
  const val = id => (($("#" + id) && $("#" + id).value) || "").trim();
  const logDate = val("keepDate") || kstTodayStr();
  const shift = val("keepShift") || "주간";
  const zone = val("keepZone");
  const msg = $("#keepMsg"), pmsg = $("#keepPadMsg"), btn = $("#keepSubmit");
  const showErr = m => { if (msg) { msg.textContent = m; msg.classList.add("on"); } toast(m, "alert"); };
  if (msg) msg.classList.remove("on");
  if (!zone) return showErr("구역을 선택해 주세요.");
  if (!KEEPER.pad.hasInk) { scrollToEl("#kpS6"); if (pmsg) { pmsg.textContent = "서명 칸에 손가락으로 먼저 서명해 주세요."; pmsg.classList.add("on"); } return toast("서명 칸에 손가락으로 먼저 서명해 주세요.", "alert"); }
  const signatureData = tbmPadDataUrlGeneric(KEEPER.pad);
  if (!signatureData) return showErr("서명을 인식하지 못했습니다. 다시 서명해 주세요.");
  const p = v.proposal;
  if (p.linked) {
    if (!p.kind) return showErr("개선제안 구분을 선택해 주세요.");
    if (!String(p.topic || "").trim()) return showErr("개선제안 주제를 입력해 주세요.");
    if (!String(p.problem || "").trim()) return showErr("개선제안 문제점을 입력해 주세요.");
    if (!String(p.plan || "").trim()) return showErr("개선제안 개선방안을 입력해 주세요.");
  }
  KEEPER.submitting = true;
  if (btn) { btn.disabled = true; btn.textContent = "제출 중…"; }
  try {
    const upload = async id => { const f = ($("#" + id) && $("#" + id).files || [])[0]; return f ? await uploadPhotoFile(f) : null; };
    const body = {
      logDate, shift, zone, signatureData,
      items: { ppe: "ok", equip: "ok", floor: "ok", fire: "ok", exit: "ok", thermal: "ok" },
      guidance: "", notes: "",
      hireDate: val("keepHireDate"), activityPeriod: val("keepActivityPeriod"),
      surveyResult: v.surveyResult, actionContent: v.actionContent, requestContent: v.requestContent, nearMissShare: v.nearMissShare,
      hazardFactor: v.hazardFactor, hazardType: v.hazardType,
      likelihood: v.likelihood || null, severity: v.severity || null,
      afterLikelihood: v.afterLikelihood || null, afterSeverity: v.afterSeverity || null,
      measures: Object.keys(v.measures || {}).filter(k => v.measures[k]),
      photoNote: v.photoNote,
      photoBefore1: await upload("keepPhotoBefore1"), photoBefore2: await upload("keepPhotoBefore2"),
      photoAfter1: await upload("keepPhotoAfter1"), photoAfter2: await upload("keepPhotoAfter2"),
      photoNear1: await upload("keepPhotoNear1"), photoNear2: await upload("keepPhotoNear2"),
      proposal: {
        linked: !!p.linked, kind: p.kind, topic: p.topic, purpose: p.purpose, current: p.current,
        problem: p.problem, plan: p.plan, effect: p.effect, grade: p.grade,
        photoAttachmentId: await upload("keepProposalPhoto")
      }
    };
    const res = await api("/api/keeper-logs", { method: "POST", body });
    toast(p.linked ? "활동보고서를 제출하고 산안위 개선제안에도 함께 등록했습니다" : "안전지킴이 활동보고서를 제출했습니다", "check");
    draftClear("keeper");
    KEEPER.pad.hasInk = false;
    KEEPER.form.v34 = null;
    KEEPER.form.items = { ppe: "ok", equip: "ok", floor: "ok", fire: "ok", exit: "ok", thermal: "ok" };
    KEEPER.statusFilter = "all"; KEEPER.dateFilter = "";
    refreshBootstrap().catch(() => {});
    if (res && res.log && res.log.id) go("#/keeper/p/" + res.log.id);
    else { KEEPER.loaded = false; loadKeeper(); }
  } catch (err) {
    showErr(err.message || "활동보고서를 저장하지 못했습니다.");
  } finally {
    KEEPER.submitting = false;
    if (btn) { btn.disabled = false; btn.innerHTML = `${icon("check", "sm")}활동보고서 제출`; }
  }
}
async function onKeeperConfirm() {
  const l = KEEPER.detail; if (!l) return;
  const comment = (($("#keepConfirmComment") && $("#keepConfirmComment").value) || "").trim();
  const msg = $("#keepConfirmMsg"), btn = $("#keepConfirmBtn");
  const showErr = m => { if (msg) { msg.textContent = m; msg.classList.add("on"); } toast(m, "alert"); };
  if (msg) msg.classList.remove("on");
  if (btn) { btn.disabled = true; btn.textContent = "처리 중…"; }
  try {
    await api(`/api/keeper-logs/${encodeURIComponent(l.id)}/confirm`, { method: "PATCH", body: { comment } });
    toast("활동보고서를 확인했습니다", "check");
    await loadKeeperDetail(l.id);
    refreshBootstrap().catch(() => {});
    loadWorkSummary();
  } catch (err) {
    showErr(err.message || "활동보고서를 확인 처리하지 못했습니다.");
  } finally {
    if (btn) { btn.disabled = false; btn.innerHTML = `${icon("check", "sm")}확인 완료 처리`; }
  }
}


/* ============================================================
   v34 — 공식 양식(TBM 회의록 별첨3-8 · 안전지킴이 활동보고서 통합양식)
            + 4대 실무 문서 일괄 출력 (엑셀 · 워드 · PDF 인쇄)
   ============================================================ */
const KEEPER_RISK_LEVELS = [
  { key: "unacceptable", label: "허용 불가", range: "20~16", min: 16, max: 20, action: "즉시 업무 중단, 작업을 지속하려면 즉시 개선이 필요한 중대 위험" },
  { key: "critical", label: "중대한", range: "15", min: 15, max: 15, action: "긴급 임시 대책 수립 후 업무수행 계획에 따라 신속히 개선해야 하는 위험" },
  { key: "substantial", label: "상당한", range: "12~9", min: 9, max: 12, action: "계획에 따라 업무를 변경하거나 환경을 개선하는 등의 대책이 필요한 위험" },
  { key: "minor", label: "경미한", range: "8~6", min: 6, max: 8, action: "위험 표지 부착, 업무절차서 표기 등의 관리적인 대책이 필요한 위험" },
  { key: "acceptable", label: "허용 가능한", range: "5~4", min: 4, max: 5, action: "안전정보를 제공하고 주기적으로 표준업무교육을 실시해야 하는 미미한 위험" },
  { key: "tolerable", label: "수용 가능한", range: "3~1", min: 1, max: 3, action: "현재의 안전대책을 유지할 수 있는, 무시 가능한 위험" }
];
const KEEPER_MEASURES = [
  { key: "1", label: "1. 본질적 대책", desc: "위험 작업 폐지·변경, 유해·위험물질 대체 조치, 설계·계획 단계에서 위험성 제거 또는 저감 조치" },
  { key: "2", label: "2. 공학적 대책", desc: "설비 안전장치, 비상정지장치, 방호덮개, 주변 안전연동장치 설치" },
  { key: "3", label: "3. 관리적 대책", desc: "업무 프로세스 재정립, 출입 제한 및 위험 표시, 교육·훈련 실시, 안전수칙 및 주의 사항 전파" },
  { key: "4", label: "4. 개인 보호구", desc: "1~3의 개선대책에도 제거 또는 감소되지 않는 위험성에 대해서만 신체 보호 차원에서 착용" }
];
const KEEPER_PROPOSAL_KINDS = ["안전보건", "운영", "경영"];
const KEEPER_PROPOSAL_GRADES = ["가", "나", "다"];
const KEEPER_LIK_TXT = { 1: "없음", 2: "낮음", 3: "있음", 4: "위험", 5: "매우 높음" };
const KEEPER_SEV_TXT = { 1: "낮음", 2: "있음", 3: "위험", 4: "매우 위험" };
const TBM_TIME_PRESETS = [
  { key: "day", label: "주간 06:55~07:00", start: "06:55", end: "07:00" },
  { key: "night", label: "야간 17:55~18:00", start: "17:55", end: "18:00" }
];
const TBM_CYCLE_PRESETS = ["고위험 Post · 매일", "저위험 Post · 매주"];
const TBM_DAILY_LABELS = [
  ["riskAssessment", "1. 위험성평가는 실시하였는가?"],
  ["fitness", "2. 근무자는 작업에 적합한 상태인가? (음주, 건강 等)"],
  ["ppe", "3. 개인 보호구는 모두 지참, 올바르게 착용하였는가?"],
  ["sop", "4. 해당 작업의 표준업무 절차를 숙지하고 있는가?"],
  ["hazardAware", "5. 해당 작업 中 발생 가능한 위험요인을 인지하는가?"]
];
function keeperRiskLevelOf(score) {
  const n = Number(score);
  if (!Number.isFinite(n) || n <= 0) return null;
  return KEEPER_RISK_LEVELS.find(l => n >= l.min && n <= l.max) || null;
}
function keeperMonthLabel() { const n = nowParts(); return `${n.y}년 ${n.mo}월`; }
function keeperV34Ensure() {
  const f = KEEPER.form;
  if (!f.v34) {
    f.v34 = {
      hireDate: "", activityPeriod: keeperMonthLabel(), surveyResult: "", actionContent: "", requestContent: "", nearMissShare: "",
      hazardFactor: "", hazardType: "", likelihood: 0, severity: 0, afterLikelihood: 0, afterSeverity: 0,
      measures: {}, photoNote: "", proposalOpen: false,
      proposal: { linked: false, kind: "안전보건", topic: "", purpose: "", current: "", problem: "", plan: "", effect: "", grade: "" }
    };
  }
  const v = f.v34;
  if (!v.proposal) v.proposal = { linked: false, kind: "안전보건", topic: "", purpose: "", current: "", problem: "", plan: "", effect: "", grade: "" };
  if (!v.measures) v.measures = {};
  return v;
}
function keeperHasV34(l) {
  if (!l) return false;
  return !!(l.riskScore != null || l.hazardFactor || l.surveyResult || l.actionContent || l.requestContent || l.nearMissShare
    || l.likelihood != null || l.hazardType || l.measure || (l.measures && l.measures.length)
    || (l.proposal && (l.proposal.topic || l.proposal.problem || l.proposal.plan)) || l.proposalLinked);
}

/* ---------- 4대 실무 문서 일괄 출력 툴바 ---------- */
const XP_PATHS = {
  proposals: { xlsx: "/api/proposals/export.xlsx", docx: "/api/proposals/export.docx", data: "/api/proposals/export-data" },
  risk: { xlsx: "/api/risk-opinions/export.xlsx", docx: "/api/risk-opinions/export.docx", data: "/api/risk-opinions/export-data" },
  keeper: { xlsx: "/api/keeper-logs/export.xlsx", docx: "/api/keeper-logs/export.docx", data: "/api/keeper-logs/export-data" },
  tbm: { xlsx: "/api/tbm/export.xlsx", docx: "/api/tbm/export.docx", data: "/api/tbm/export-data" }
};
function xpState(kind) {
  if (kind === "proposals") { if (!PROPOSALS.xp) PROPOSALS.xp = { from: "", to: "", zone: "" }; return PROPOSALS.xp; }
  if (kind === "risk") { if (!RISK.xp) RISK.xp = { from: "", to: "", zone: "" }; return RISK.xp; }
  if (kind === "keeper") { if (!KEEPER.xp) KEEPER.xp = { from: "", to: "", zone: "" }; return KEEPER.xp; }
  if (!TBM.xp) TBM.xp = { from: "", to: "", zone: "" };
  return TBM.xp;
}
function xpZonesOf(kind) {
  if (kind === "tbm") return (TBM.zones && TBM.zones.length ? TBM.zones : ["정문", "서문", "검색대", "주차장", "계단실·옥상", "기타"]);
  const z = patrolZones();
  return (z && z.length ? z : ["정문", "서문", "검색대", "주차장", "계단실·옥상", "기타"]);
}
function xpQs(kind, extra) {
  const st = xpState(kind);
  const p = new URLSearchParams();
  if (st.from) p.set("from", st.from);
  if (st.to) p.set("to", st.to);
  if (kind !== "proposals" && st.zone && st.zone !== "all") p.set("zone", st.zone);
  if (extra && extra.ids && extra.ids.length) p.set("ids", extra.ids.join(","));
  return p.toString();
}
function xpHintText(kind) {
  const st = xpState(kind);
  const period = (st.from || st.to) ? `${st.from || "처음"}~${st.to || "오늘"}` : "전체 기간";
  if (kind === "proposals") return `기간: ${period}. 지금 고른 상태의 목록을 모두 내려받습니다. 위 목록에서 ‘선택’을 누르면 PDF는 고른 건만 인쇄합니다.`;
  if (kind === "risk") return `기간: ${period}. 21문항 점검표를 엑셀(건별 시트), 워드(건당 1페이지), PDF로 출력합니다.`;
  if (kind === "keeper") return `기간: ${period}. 활동보고서를 엑셀, 워드(건당 1페이지), PDF로 출력합니다.`;
  return `기간: ${period}. 별첨3-7 활동 현황은 엑셀, 별첨3-8 회의록은 워드와 PDF(건당 1페이지)로 출력합니다.`;
}
function xpToolbarHtml(kind, csvHtml) {
  if (!isAdmin()) return "";
  const st = xpState(kind); const p = XP_PATHS[kind]; const qs = xpQs(kind);
  const zones = xpZonesOf(kind);
  const zoneSel = kind !== "proposals"
    ? `<select class="select xp-zone" id="xpZone" aria-label="구역 필터"><option value="all">구역 전체</option>${zones.map(z => `<option value="${esc(z)}"${st.zone === z ? " selected" : ""}>${esc(z)}</option>`).join("")}</select>` : "";
  const pdfLabel = kind === "proposals" ? "선택·전체 PDF 일괄 인쇄" : "PDF 일괄 인쇄";
  return `<details class="card xp-card" id="xpCard" data-kind="${kind}">
    <summary class="xp-head">${icon("download", "sm")}<b>문서 일괄 출력</b><span class="xp-sub">엑셀, 워드, PDF</span>${icon("chev", "sm")}</summary>
    <div class="xp-filters">
      <div class="xp-date"><label for="xpFrom">기간</label><input class="input" type="date" id="xpFrom" value="${esc(st.from)}" aria-label="시작일"><span>~</span><input class="input" type="date" id="xpTo" value="${esc(st.to)}" aria-label="종료일"></div>
      ${zoneSel}
      <div class="xp-quick"><button type="button" class="chip" data-act="xpQuick" data-kind="${kind}" data-q="month">이번 달</button><button type="button" class="chip" data-act="xpQuick" data-kind="${kind}" data-q="all">전체</button></div>
    </div>
    <div class="xp-btns">
      <a class="btn solid sm" id="xpXlsxLink" data-act="xpDownload" href="${p.xlsx}${qs ? "?" + esc(qs) : ""}" download>${icon("file", "sm")}<span class="xp-dl">엑셀 (.xlsx)</span></a>
      <a class="btn ghost sm" id="xpDocxLink" data-act="xpDownload" href="${p.docx}${qs ? "?" + esc(qs) : ""}" download>${icon("clip", "sm")}<span class="xp-dl">워드 (.docx)</span></a>
      <button type="button" class="btn ghost sm" id="xpPdfBtn" data-act="xpPdf" data-kind="${kind}">${icon("print", "sm")}${pdfLabel}</button>
    </div>
    <p class="xp-hint" id="xpHint">${esc(xpHintText(kind))}</p>
    ${csvHtml ? `<div class="xp-csv">${csvHtml}</div>` : ""}
  </details>`;
}
function xpRefresh(kind) {
  const qs = xpQs(kind);
  const p = XP_PATHS[kind];
  const x = $("#xpXlsxLink"), d = $("#xpDocxLink"), h = $("#xpHint");
  if (x) x.setAttribute("href", p.xlsx + (qs ? "?" + qs : ""));
  if (d) d.setAttribute("href", p.docx + (qs ? "?" + qs : ""));
  if (h) h.textContent = xpHintText(kind);
  if (kind === "proposals") { const bar = $("#propSelBar"); if (bar) bar.innerHTML = propSelBarHtml(); }
}
function xpSetQuick(kind, q) {
  const st = xpState(kind);
  if (q === "all") { st.from = ""; st.to = ""; }
  else if (q === "month") { const t = tbmTodayStr(); st.from = t.slice(0, 8) + "01"; st.to = t; }
  const f = $("#xpFrom"), to = $("#xpTo");
  if (f) f.value = st.from; if (to) to.value = st.to;
  xpRefresh(kind);
}
/* 목록 선택(개선제안) — 선택 건만 PDF 일괄 인쇄 */
function propSelIds() { return Object.keys(PROPOSALS.sel || {}).filter(k => PROPOSALS.sel[k]).map(Number); }
function propSelBarHtml() {
  if (!isAdmin()) return "";
  const n = propSelIds().length;
  if (!n) return "";
  return `<div class="pp-selbar"><span>${icon("checkc", "sm")}<b>${n}건</b> 선택됨</span><span>선택한 건만 PDF로 일괄 인쇄합니다.</span><button type="button" class="btn solid sm" data-act="propSelPdf">${icon("print", "sm")}선택 ${n}건 PDF 인쇄</button><button type="button" class="btn ghost sm" data-act="propSelClear">${icon("refresh", "sm")}선택 해제</button></div>`;
}
/** 인쇄할 사진이 모두 도착할 때까지 기다린다(늦으면 limit 까지만). 끝내 오지 않은 사진 수를 돌려준다. */
function imagesReady(root, limit = 12000) {
  const late = root ? [...root.querySelectorAll("img")].filter(im => !im.complete) : [];
  if (!late.length) return Promise.resolve(0);
  return Promise.race([
    Promise.all(late.map(im => new Promise(done => { im.addEventListener("load", done, { once: true }); im.addEventListener("error", done, { once: true }); }))),
    new Promise(done => setTimeout(done, limit))
  ]).then(() => late.filter(im => !(im.complete && im.naturalWidth > 0)).length);
}
/** 상세 화면 인쇄 — 사진이 도착한 뒤 인쇄 창을 연다. */
async function printPage() {
  const wrap = $("#tbmPrintWrap") || document.querySelector(".pd-print-wrap");
  if (wrap && [...wrap.querySelectorAll("img")].some(im => !im.complete)) { toast("사진을 불러오는 중입니다. 잠시만 기다려 주세요", "info"); await imagesReady(wrap); }
  window.print();
}
async function runBulkPrint(html, meta = {}) {
  let root = document.getElementById("bulkPrintRoot");
  if (!root) { root = document.createElement("div"); root.id = "bulkPrintRoot"; root.className = "bulk-print-root"; document.body.appendChild(root); }
  root.innerHTML = html;
  document.body.classList.add("bp-on");
  window.__bpLastHtml = html; window.__bpLastKind = meta.kind || ""; window.__bpLastCount = meta.count || 0;
  if ([...root.querySelectorAll("img")].some(im => !im.complete)) toast("사진을 불러오는 중입니다. 잠시만 기다려 주세요", "info");
  const missing = await imagesReady(root);
  toast(missing ? `사진 ${missing}장을 불러오지 못했습니다. 그 칸은 비어 있게 인쇄됩니다` : `${meta.count || 0}건을 인쇄용으로 준비했습니다. 인쇄 창에서 ‘PDF로 저장’을 골라 주세요`, missing ? "alert" : "check");
  // 휴대폰은 인쇄 창에서 용지를 바꾸면 화면을 다시 읽으므로, 화면을 다시 누를 때까지 문서를 남겨 둔다.
  const wait = ["pointerdown", "keydown", "hashchange"];
  const cleanup = () => {
    document.body.classList.remove("bp-on"); root.innerHTML = "";
    window.removeEventListener("afterprint", cleanup); wait.forEach(e => window.removeEventListener(e, cleanup, true));
  };
  if (!(navigator.maxTouchPoints > 0)) window.addEventListener("afterprint", cleanup);
  setTimeout(() => { try { window.print(); } catch (e) {} wait.forEach(e => window.addEventListener(e, cleanup, true)); }, 90);
}
let XP_BUSY = false;
async function runXpPdf(kind) {
  if (XP_BUSY) return;
  XP_BUSY = true;
  const xpBtns = document.querySelectorAll("#xpCard .btn");
  xpBtns.forEach(b => { if (b.id !== "xpPdfBtn") b.classList.add("is-busy"); });
  let extra = {};
  if (kind === "proposals") {
    const ids = propSelIds();
    if (ids.length) extra.ids = ids;
  }
  const qs = xpQs(kind, extra);
  const btn = $("#xpPdfBtn"); if (btn) btn.disabled = true;
  try {
    const d = await api(XP_PATHS[kind].data + (qs ? "?" + qs : ""));
    const items = d.items || [];
    if (!items.length) { toast("선택한 기간에 출력할 기록이 없습니다", "info"); return; }
    let html = "";
    if (kind === "proposals") html = items.map(p => `<section class="bp-page">${proposalPrintHtml(Object.assign({}, p, { committee: p.aggregate, reviews: p.reviews }))}</section>`).join("");
    else if (kind === "risk") html = items.map(o => `<section class="bp-page">${riskPrintHtml(o, null)}</section>`).join("");
    else if (kind === "keeper") html = items.map(l => `<section class="bp-page">${keeperPrintHtml(l)}</section>`).join("");
    else if (kind === "tbm") html = items.map(r => `<section class="bp-page">${tbmRecordPrintHtml(r)}</section>`).join("");
    await runBulkPrint(html, { kind, count: items.length });
  } catch (err) {
    toast(err.message || "일괄 인쇄 데이터를 불러오지 못했습니다.", "alert");
  } finally { XP_BUSY = false; xpBtns.forEach(b => b.classList.remove("is-busy")); if (btn) btn.disabled = false; }
}
function xpHydrate(kind) {
  const card = $("#xpCard"); if (!card) return;
  const st = xpState(kind);
  const f = $("#xpFrom"), to = $("#xpTo"), z = $("#xpZone");
  if (f) f.addEventListener("change", () => { st.from = f.value || ""; xpRefresh(kind); });
  if (to) to.addEventListener("change", () => { st.to = to.value || ""; xpRefresh(kind); });
  if (z) z.addEventListener("change", () => { st.zone = z.value || "all"; xpRefresh(kind); });
  // 목록의 ‘선택’ 단추는 일괄 출력을 펼친 동안에만 보인다.
  card.addEventListener("toggle", () => { const v = $("#view"); if (v) v.classList.toggle("is-picking", !!card.open); });
  xpRefresh(kind);
}

/* ---------- v34 인쇄용 HTML (PDF 저장용 · A4 공식 양식) ---------- */
function tbmRecordOf(rec) {
  const t = rec && rec.tbm ? rec.tbm : (rec || {});
  const invites = rec && Array.isArray(rec.invites) ? rec.invites : [];
  const guests = rec && (Array.isArray(rec.guestSignatures) ? rec.guestSignatures : (Array.isArray(rec.guests) ? rec.guests : []));
  return { t, invites, guests };
}
function tbmDailyChecksOf(t) {
  const d = t && t.dailyChecks && typeof t.dailyChecks === "object" ? t.dailyChecks : {};
  return d;
}
function tbmRecordPrintHtml(rec) {
  const { t, invites, guests } = tbmRecordOf(rec);
  if (!t || !t.id) return "";
  const escT = v => esc(v == null ? "" : v).replace(/\n/g, "<br>");
  const dc = tbmDailyChecksOf(t);
  const time = (t.activityStart || t.activityEnd) ? `${esc(t.activityStart || "--:--")} ~ ${esc(t.activityEnd || "--:--")}` : "-";
  const hostSig = t.hostSignatureData ? `<img class="pd-print-sign" src="${esc(t.hostSignatureData)}" alt="활동주관 서명">` : `<span class="pd-note">서명 없음</span>`;
  const rows = [];
  invites.forEach(i => rows.push(`<tr><td class="pd-col-c">${rows.length + 1}</td><td class="pd-col-c">초대</td><td><b>${esc(i.name || "")}</b></td><td class="mono">${esc(i.sabun || "")}</td><td>${esc([i.team, i.part].filter(Boolean).join(" / ") || "-")}</td><td class="pd-col-c">${i.signed && i.signatureData ? `<img class="pd-print-sign" src="${esc(i.signatureData)}" alt="서명">` : "미서명"}</td><td class="mono pd-col-c">${i.signed ? esc(docStamp(i.signedAt) || i.signedLabel || "") : "—"}</td></tr>`));
  guests.forEach(g => rows.push(`<tr><td class="pd-col-c">${rows.length + 1}</td><td class="pd-col-c">현장(QR)</td><td><b>${esc(g.name || "")}</b></td><td class="mono">${esc(g.empNo || "")}</td><td>${esc(g.teamName || "현장")}</td><td class="pd-col-c">${g.signatureData ? `<img class="pd-print-sign" src="${esc(g.signatureData)}" alt="서명">` : "—"}</td><td class="mono pd-col-c">${esc(docStamp(g.signedAt) || g.signedLabel || "")}</td></tr>`));
  const photos = [];
  if (t.photo1Url) photos.push(`<img class="pd-print-photo" src="${esc(t.photo1Url)}" alt="활동 사진 1">`);
  if (t.photo2Url) photos.push(`<img class="pd-print-photo" src="${esc(t.photo2Url)}" alt="활동 사진 2">`);
  return `<div class="pd-print tbm-rec-print">
    <h1 class="pd-print-title">사업장 TBM(Tool Box Meeting) 회의록</h1>
    <p class="pd-print-sub">휴먼TSS · HS2사업팀 — 공식 양식 별첨3-8</p>
    <table class="pd-print-meta">
      <tr><th>실시일자</th><td>${esc(docDayW(t.tbmDate))}</td><th>활동시간</th><td>${time}</td></tr>
      <tr><th>대상 Post</th><td>${esc(t.targetPost || t.zone || "-")}</td><th>주기 구분</th><td>${esc(t.cycle || "-")}</td></tr>
      <tr><th>주요작업</th><td colspan="3">${escT(t.workContent || "-")}</td></tr>
    </table>
    <table class="pd-print-table" style="margin-top:6px">
      <tr><th>활동주관</th><td>소속 : ${esc(t.hostOrg || "-")} &nbsp; 직책 : ${esc(t.hostPosition || "-")} &nbsp; 성명 : <b>${esc(t.hostName || t.createdByName || "-")}</b><div style="margin-top:4px;text-align:center">${hostSig}</div></td></tr>
      <tr><th>잠재위험요인</th><td>${escT(t.hazards || "-")}</td></tr>
      <tr><th>대 책</th><td>${escT(t.safetyMeasures || "-")}</td></tr>
      <tr><th>중점위험요인</th><td>${escT(t.focusHazard || "-")}</td></tr>
      <tr><th>대 책</th><td>${escT(t.focusMeasure || "-")}</td></tr>
      <tr><th>작업 전 안전점검</th><td>${escT(t.preCheckNote || "-")}</td></tr>
      <tr><th>작업 후 결과</th><td>${escT(t.postResultNote || "-")}</td></tr>
      <tr><th>미참자 전달·숙지</th><td>${escT(t.absenteeNote || "-")}</td></tr>
    </table>
    <h2 class="pd-print-h2">Daily 점검사항</h2>
    <table class="pd-print-grid">
      <colgroup><col style="width:78%"><col style="width:22%"></colgroup>
      <thead><tr><th>점검내용</th><th>Y / N</th></tr></thead>
      <tbody>${TBM_DAILY_LABELS.map(([k, lb]) => { const v = dc[k] || ""; return `<tr><td>${esc(lb)}</td><td class="pd-col-c ${v === "Y" ? "pd-ok" : v === "N" ? "pd-danger" : ""}">${v === "Y" ? "☑ Y" : v === "N" ? "☑ N" : "□ Y  □ N"}</td></tr>`; }).join("")}</tbody>
    </table>
    <h2 class="pd-print-h2">참석자 · 자필 서명</h2>
    <table class="pd-print-grid">
      <colgroup><col style="width:6%"><col style="width:8%"><col style="width:15%"><col style="width:16%"><col style="width:18%"><col style="width:20%"><col style="width:17%"></colgroup>
      <thead><tr><th>번호</th><th>구분</th><th>성명</th><th>사번</th><th>소속</th><th>자필 서명</th><th>서명시각</th></tr></thead>
      <tbody>${rows.length ? rows.join("") : `<tr><td colspan="7" class="pd-col-c">초대된 대상자가 없습니다.</td></tr>`}</tbody>
    </table>
    ${photos.length ? `<h2 class="pd-print-h2">활동 사진 <span class="pd-note">(촬영일자 ${esc(fpDateLabel(t.tbmDate) || "-")})</span></h2><div style="display:flex;gap:8px;justify-content:center;align-items:flex-start">${photos.join("")}</div>` : ""}
    <p class="pd-print-foot">휴먼TSS · HS2사업팀 — 사업장 TBM(Tool Box Meeting) 회의록</p>
  </div>`;
}
function keeperV34PrintHtml(l) {
  const score = l.riskScore != null ? Number(l.riskScore) : (Number(l.likelihood) > 0 && Number(l.severity) > 0 ? Number(l.likelihood) * Number(l.severity) : null);
  const level = KEEPER_RISK_LEVELS.find(x => x.label === l.riskLevel || x.key === l.riskLevel) || keeperRiskLevelOf(score);
  const afterScore = l.afterScore != null ? Number(l.afterScore) : (Number(l.afterLikelihood) > 0 && Number(l.afterSeverity) > 0 ? Number(l.afterLikelihood) * Number(l.afterSeverity) : null);
  const afterLevel = KEEPER_RISK_LEVELS.find(x => x.label === l.afterLevel || x.key === l.afterLevel) || keeperRiskLevelOf(afterScore);
  const measures = Array.isArray(l.measures) ? l.measures.map(String) : [];
  const pj = l.proposal && typeof l.proposal === "object" ? l.proposal : {};
  const escT = v => esc(v == null ? "" : v).replace(/\n/g, "<br>");
  const lik = Number(l.likelihood) || 0, sev = Number(l.severity) || 0;
  const alik = Number(l.afterLikelihood) || 0, asev = Number(l.afterSeverity) || 0;
  const phOf = url => url ? `<img class="pd-print-photo" src="${esc(url)}" alt="활동 사진">` : `<span class="pd-note">사진 없음</span>`;
  // 가능성 다섯 칸과 중대성 네 칸의 양 끝이 맞도록 한 줄을 스무 칸으로 나눈다.
  const selCell = (txt, on, span) => `<td colspan="${span}" class="pd-col-c${on ? " pd-on" : ""}">${on ? "● " : ""}${esc(txt)}</td>`;
  return `<div class="pd-print kp-v34-print">
    <h1 class="pd-print-title">안전지킴이 활동 보고서</h1>
    <p class="pd-print-sub">제출 일자 : ${esc(docDay(l.createdAt) || "-")} &nbsp;|&nbsp; 소속 : ${esc(l.deptPath || "㈜휴먼티에스에스")}</p>
    <h2 class="pd-print-h2">Ⅰ. 기본 정보</h2>
    <table class="pd-print-meta">
      <tr><th>성명</th><td><b>${esc(l.userName || "-")}</b></td><th>사번</th><td>${esc(l.sabun || "-")}</td></tr>
      <tr><th>팀/파트명</th><td>${esc(l.deptPath || "-")}</td><th>직책</th><td>${esc(l.position || "-")}</td></tr>
      <tr><th>입사 일자</th><td>${esc(fpDateLabel(l.hireDate) || "-")}</td><th>활동 기간</th><td>${esc(l.activityPeriod || "-")}</td></tr>
      <tr><th>활동일 · 근무조</th><td>${esc(fpDateLabel(l.logDate) || "-")} · ${esc(l.shift || "-")}</td><th>구역</th><td>${esc(l.zone || "-")}</td></tr>
    </table>
    <h2 class="pd-print-h2">Ⅱ. 주요 활동 내용</h2>
    <table class="pd-print-table">
      <tr><th>유해·위험요인<br>조사 결과</th><td>${escT(l.surveyResult || "-")}</td></tr>
      <tr><th>개선 조치<br>내용</th><td>${escT(l.actionContent || "-")}</td></tr>
      <tr><th>조치<br>요청 사항</th><td>${escT(l.requestContent || "-")}</td></tr>
      <tr><th>아차사고<br>사례 공유</th><td>${escT(l.nearMissShare || "-")}</td></tr>
    </table>
    <h2 class="pd-print-h2">Ⅲ. 위험성평가</h2>
    <p class="pd-note" style="font-weight:700;margin-bottom:3px">1. 조사 기준 및 위험성 결정 — 위험성 크기 = 가능성 × 중대성(곱셈법)</p>
    <table class="pd-print-table">
      <tr><th>위험요인</th><td><b>${esc(l.hazardFactor || "-")}</b></td></tr>
      <tr><th>주요 유형</th><td>${esc(l.hazardType || "-")}</td></tr>
    </table>
    <table class="pd-print-grid" style="margin-top:4px">
      <tr><th style="width:14%">가능성</th>${[1, 2, 3, 4, 5].map(n => selCell(`${n} ${KEEPER_LIK_TXT[n]}`, lik === n, 4)).join("")}</tr>
      <tr><th>중대성</th>${[1, 2, 3, 4].map(n => selCell(`${n} ${KEEPER_SEV_TXT[n]}`, sev === n, 5)).join("")}</tr>
      <tr><th>위험성 크기</th><td colspan="8" class="pd-col-c ${level && (level.key === "unacceptable" || level.key === "critical") ? "pd-danger" : "pd-on"}"><b>${score != null ? `${score}점 · ${level ? level.label : "-"}` : "-"}</b></td><th colspan="4">개선 후 크기</th><td colspan="8" class="pd-col-c">${afterScore != null ? `<b>${afterScore}점 · ${afterLevel ? afterLevel.label : "-"}</b>` : "-"}</td></tr>
    </table>
    <p class="pd-note" style="font-weight:700;margin:6px 0 3px">2. 위험성 관리 기준 — 해당하는 수준에 표시</p>
    <table class="pd-print-grid">
      <colgroup><col style="width:18%"><col style="width:14%"><col style="width:68%"></colgroup>
      <thead><tr><th>위험성 수준</th><th>위험성 크기</th><th>관리 기준</th></tr></thead>
      <tbody>${KEEPER_RISK_LEVELS.map(x => { const on = level && level.key === x.key; return `<tr class="${on ? "pd-on" : ""}"><td class="pd-col-c">${on ? "● " : ""}${esc(x.label)}</td><td class="pd-col-c">${esc(x.range)}</td><td>${esc(x.action)}</td></tr>`; }).join("")}</tbody>
    </table>
    <p class="pd-note" style="font-weight:700;margin:6px 0 3px">3. 개선대책 수립 우선순위 — 적용한 대책에 모두 표시</p>
    <table class="pd-print-grid">
      <colgroup><col style="width:26%"><col style="width:74%"></colgroup>
      <thead><tr><th>우선순위</th><th>내용</th></tr></thead>
      <tbody>${KEEPER_MEASURES.map(m => { const on = measures.includes(m.key) || measures.includes(m.label); return `<tr class="${on ? "pd-ok" : ""}"><td class="pd-col-c">${on ? "☑ " : "☐ "}${esc(m.label)}</td><td>${esc(m.desc)}</td></tr>`; }).join("")}</tbody>
    </table>
    <p class="pd-note">※ 근거 : 「사업장 위험성평가에 관한 지침」(고용노동부고시 제2026-73호, 2026. 11. 4.)</p>
    <p class="pd-note">※ 아차사고를 일으킨 유해·위험요인도 위험성평가 대상임(제10조제3항)</p>
    <h2 class="pd-print-h2 pd-newpage">Ⅳ. 활동 사진</h2>
    <table class="pd-photo-grid">
      <colgroup><col style="width:17%"><col style="width:41.5%"><col style="width:41.5%"></colgroup>
      <tr><th>개선 전</th><td>${phOf(l.photoBefore1Url)}</td><td>${phOf(l.photoBefore2Url)}</td></tr>
      <tr><th>개선 후</th><td>${phOf(l.photoAfter1Url)}</td><td>${phOf(l.photoAfter2Url)}</td></tr>
      <tr><th>아차사고<br>발생 가능 사항</th><td>${phOf(l.photoNear1Url)}</td><td>${phOf(l.photoNear2Url)}</td></tr>
      <tr><th>위치 · 설명</th><td colspan="2" class="pd-ph-note">${escT(l.photoNote || "-")}</td></tr>
    </table>
    <h2 class="pd-print-h2">Ⅴ. 개선 제안</h2>
    ${(l.proposalLinked || pj.topic || pj.problem || pj.plan) ? `<table class="pd-print-meta">
      <tr><th>구분</th><td>${esc(pj.kind || "-")}</td><th>희망등급</th><td>${esc(pj.grade ? pj.grade + " 등급" : "-")}</td></tr>
      <tr><th>주제</th><td colspan="3"><b>${esc(pj.topic || "-")}</b></td></tr>
      <tr><th>목적</th><td colspan="3">${escT(pj.purpose || "-")}</td></tr>
      <tr><th>현행</th><td colspan="3">${escT(pj.current || "-")}</td></tr>
      <tr><th>문제점</th><td colspan="3">${escT(pj.problem || "-")}</td></tr>
      <tr><th>개선방안</th><td colspan="3">${escT(pj.plan || "-")}</td></tr>
      <tr><th>기대효과</th><td colspan="3">${escT(pj.effect || "-")}</td></tr>
      <tr><th>산안위 연계</th><td colspan="3">${l.proposalLinked ? `개선제안 #${esc(l.proposalId || "-")}에 등록` : "미등록"}</td></tr>
    </table>` : `<p class="pd-note">연계한 개선제안이 없습니다.</p>`}
    <table class="pd-print-meta" style="margin-top:8px">
      <tr><th>지킴이 자필 확인</th><td>${l.signatureData ? `<img class="pd-print-sign" src="${esc(l.signatureData)}" alt="지킴이 서명">` : "-"}</td><th>확인 상태</th><td>${esc(l.statusLabel || "")}${l.confirmedBy ? ` · ${esc(l.confirmedBy)}` : ""}${l.confirmComment ? `<br>${escT(l.confirmComment)}` : ""}</td></tr>
    </table>
    <p class="pd-print-sub" style="margin-top:10px">― 이 상 ―</p>
    <p class="pd-print-sub"><b>㈜휴먼티에스에스</b></p>
    <p class="pd-print-foot">휴먼TSS · HS2사업팀 — 안전지킴이 활동 보고서</p>
  </div>`;
}

function titleFor(segs) {
  const first = segs[0] || "";
  if (!first) return "홈 · 휴먼TSS 시설·안전 포털";
  if (first === "live") return "실시간 톡 · 휴먼TSS 시설·안전 포털";
  if (first === "patrol") return "순회점검·사진 · 휴먼TSS 시설·안전 포털";
  if (first === "issues") return "이슈·조치 · 휴먼TSS 시설·안전 포털";
  if (first === "handover") return "교대 인수인계 · 휴먼TSS 시설·안전 포털";
  if (first === "menu") return "전체메뉴 · 휴먼TSS 시설·안전 포털";
  if (first === "changelog") return "업데이트 이력 · 휴먼TSS 시설·안전 포털";
  if (first === "board") return "공지·인수인계 · 휴먼TSS 시설·안전 포털";
  if (first === "me") return "내 계정·설정 · 휴먼TSS 시설·안전 포털";
  if (first === "inbox") return "할 일과 알림 · 휴먼TSS 시설·안전 포털";
  if (first === "duties") return (segs[1] === "new" ? "일정 추가" : segs[1] === "p" ? "일정 상세" : "안전보건 일정") + " · 휴먼TSS 시설·안전 포털";
  if (first === "tbm") {
    if (segs[1] === "sign") return "모바일 TBM 현장 서명 · 휴먼TSS 시설·안전 포털";
    if (segs[1] === "new") return "새 TBM 개설 · 휴먼TSS 시설·안전 포털";
    if (segs[1] === "p") return "TBM 상세 · 휴먼TSS 시설·안전 포털";
    return "모바일 TBM · 휴먼TSS 시설·안전 포털";
  }
  if (first === "admin") return (segs[1] === "overview" ? "운영 현황·활동 이력" : "계정·직원 관리") + " · 휴먼TSS 시설·안전 포털";
  if (first === "search") return "통합 검색 · 휴먼TSS 시설·안전 포털";
  if (first === "write") return "글쓰기 · 휴먼TSS 시설·안전 포털";
  if (first === "proposals") return (segs[1] === "p" ? "개선제안 상세" : "산안위 개선제안") + " · 휴먼TSS 시설·안전 포털";
  if (first === "risk-voice") return (segs[1] === "p" ? "의견청취 상세" : "위험성평가 의견청취") + " · 휴먼TSS 시설·안전 포털";
  if (first === "keeper") return (segs[1] === "p" ? "활동보고서 상세" : "안전지킴이 활동보고서") + " · 휴먼TSS 시설·안전 포털";
  if (first === "about" && segs[1] === "org") return "조직도 · 휴먼TSS 시설·안전 포털";
  if (first === "about" && !segs[1]) return "HS2사업팀 소개 · 휴먼TSS 시설·안전 포털";
  if (first === "reports") {
    if (!segs[1]) return "보고서·통계 · 휴먼TSS 시설·안전 포털";
    const rkd = KIND.report;
    if (segs[1] === "p" && byId(segs[2])) return byId(segs[2]).title + " · 휴먼TSS 시설·안전 포털";
    return rkd.label + (segs[1] === "list" ? " 목록" : "") + " · 휴먼TSS 시설·안전 포털";
  }
  if (first === "safety") {
    if (segs[1] === "p" && byId(segs[2])) return byId(segs[2]).title + " · 안전자료실 · 휴먼TSS 시설·안전 포털";
    return "안전자료실 · 휴먼TSS 시설·안전 포털";
  }
  if (soonInfo(segs)) return soonInfo(segs).label + " · 준비 중 · 휴먼TSS 시설·안전 포털";
  if (KIND[first]) {
    if (segs[1] === "p" && byId(segs[2])) return byId(segs[2]).title + " · 휴먼TSS 시설·안전 포털";
    return KIND[first].label + " · 휴먼TSS 시설·안전 포털";
  }
  return "페이지 없음 · 휴먼TSS 시설·안전 포털";
}


/* ============================================================
   v39 — 사진·파일 첨부: 한글 커스텀 업로드 버튼 + 인라인 썸네일 미리보기
   ------------------------------------------------------------
   브라우저 기본 영문 "Choose File / No file chosen" 대신 화이트&블루 톤의
   한글 버튼(사진 선택 → 사진 교체 · 삭제 ✕)과 선택 즉시 고정 종횡비 썸네일
   (.fup-prev)을 보여 준다.
   · 원본 <input type="file"> 의 id·files 는 그대로 유지하므로 제출 코드는 그대로다.
   · 순회점검(#/patrol)의 .ps-file 사진 슬롯은 자체 UI(사진 촬영/선택 + 미리보기)가 있어 건드리지 않는다.
   · 모든 동작은 render() → hydrate() 끝에서 enhanceFileInputs() 로 한 번에 붙는다.
   ============================================================ */
function fupSizeLabel(bytes) {
  const n = Number(bytes) || 0;
  if (n < 1024) return n + " B";
  if (n < 1024 * 1024) return Math.max(1, Math.round(n / 1024)) + " KB";
  return (Math.round(n / 1024 / 1024 * 10) / 10) + " MB";
}
function enhanceFileInputs(root) {
  if (typeof document === "undefined" || typeof document.querySelectorAll !== "function") return 0;
  const scope = (root && typeof root.querySelectorAll === "function") ? root : document;
  const inputs = Array.from(scope.querySelectorAll('input[type="file"]'));
  let done = 0;
  inputs.forEach(inp => {
    try {
      if (!inp || !inp.dataset || inp.dataset.fupReady === "1") return;
      if (inp.classList && inp.classList.contains("ps-file")) return;
      if (!inp.parentNode || typeof inp.parentNode.insertBefore !== "function" || typeof document.createElement !== "function") return;
      inp.dataset.fupReady = "1";
      const accept = String((inp.getAttribute && inp.getAttribute("accept")) || "");
      const isImg = /image\//.test(accept);
      const multi = !!inp.multiple;
      const compact = !!(inp.closest && inp.closest(".kp-photo-f"));
      const id = inp.id || "file";
      if (inp.removeAttribute) inp.removeAttribute("style");   // 인라인 스타일(있으면) 제거 — .fup-native 가 숨긴다
      inp.classList.add("fup-native");
      inp.setAttribute("tabindex", "-1");
      inp.setAttribute("aria-hidden", "true");

      const wrap = document.createElement("div");
      wrap.className = "fup" + (isImg ? " fup-img" : " fup-file") + (compact ? " is-compact" : "") + (multi ? " is-multi" : "");
      wrap.setAttribute("data-fup", id);
      inp.parentNode.insertBefore(wrap, inp);
      wrap.appendChild(inp);

      const bar = document.createElement("div"); bar.className = "fup-bar";
      const pick = document.createElement("button");
      pick.type = "button"; pick.className = "fup-pick"; pick.setAttribute("data-fup-act", "pick");
      const pickIdle = isImg ? "사진 선택" : "파일 선택";
      const pickSwap = multi ? "파일 다시 선택" : (isImg ? "사진 교체" : "파일 교체");
      pick.innerHTML = `${icon(isImg ? "camera" : "file", "sm")}<span class="fup-pick-t">${pickIdle}</span>`;
      const nm = document.createElement("span"); nm.className = "fup-name"; nm.setAttribute("aria-live", "polite");
      const idleText = isImg ? "선택한 사진 없음" : "선택한 파일 없음";
      nm.textContent = idleText;
      const clr = document.createElement("button");
      clr.type = "button"; clr.className = "fup-clear"; clr.setAttribute("data-fup-act", "clear");
      clr.hidden = true;
      clr.setAttribute("aria-label", isImg ? "선택한 사진 삭제" : "선택한 파일 삭제");
      clr.innerHTML = icon("x", "sm");
      bar.appendChild(pick); bar.appendChild(nm); bar.appendChild(clr);
      wrap.appendChild(bar);

      let prev = null, thumb = null, heicNote = null, list = null;
      if (isImg) {
        prev = document.createElement("div"); prev.className = "fup-prev"; prev.hidden = true;
        thumb = document.createElement("img"); thumb.className = "fup-thumb"; thumb.alt = "선택한 사진 미리보기"; thumb.decoding = "async";
        prev.appendChild(thumb);
        wrap.appendChild(prev);
        heicNote = document.createElement("span"); heicNote.className = "fup-heic"; heicNote.hidden = true;
        heicNote.innerHTML = `${icon("camera", "sm")}<span>HEIC 사진 · 미리보기는 지원되지 않지만 그대로 저장됩니다</span>`;
        wrap.appendChild(heicNote);
      }
      if (multi) {
        list = document.createElement("div"); list.className = "fup-list"; list.hidden = true;
        wrap.appendChild(list);
      }
      const pickT = pick.querySelector(".fup-pick-t");
      const revoke = () => {
        if (wrap._fupUrl && typeof URL !== "undefined" && typeof URL.revokeObjectURL === "function") {
          try { URL.revokeObjectURL(wrap._fupUrl); } catch (e) {}
        }
        wrap._fupUrl = "";
      };
      const reset = () => {
        revoke();
        wrap.classList.remove("has-file", "is-heic");
        if (pickT) pickT.textContent = pickIdle;
        nm.textContent = idleText;
        clr.hidden = true;
        if (prev) { prev.hidden = true; if (thumb && thumb.removeAttribute) thumb.removeAttribute("src"); }
        if (heicNote) heicNote.hidden = true;
        if (list) { list.hidden = true; list.innerHTML = ""; }
      };
      pick.addEventListener("click", () => { try { inp.click(); } catch (e) {} });
      clr.addEventListener("click", () => { try { inp.value = ""; } catch (e) {} reset(); });
      inp.addEventListener("change", () => {
        const files = inp.files ? Array.from(inp.files) : [];
        if (!files.length) { reset(); return; }
        revoke();
        wrap.classList.add("has-file");
        wrap.classList.remove("is-heic");
        clr.hidden = false;
        if (pickT) pickT.textContent = pickSwap;
        if (multi) {
          const shown = files.slice(0, 6);
          if (list) {
            list.innerHTML = shown.map(f => `<span class="fup-item">${icon("file", "sm")}<b>${esc(f.name)}</b><i>${esc(fupSizeLabel(f.size))}</i></span>`).join("")
              + (files.length > shown.length ? `<span class="fup-more">외 ${files.length - shown.length}개 더</span>` : "");
            list.hidden = false;
          }
          nm.textContent = `파일 ${files.length}개 선택됨`;
          return;
        }
        const f = files[0];
        nm.textContent = `${f.name} · ${fupSizeLabel(f.size)}`;
        if (!isImg) return;
        const showUrl = url => {
          if (!url || !thumb || !prev) return;
          wrap._fupUrl = url;
          thumb.src = url;
          prev.hidden = false;
          if (heicNote) heicNote.hidden = true;
        };
        if (typeof isHeicFile === "function" && isHeicFile(f)) {
          if (prev) prev.hidden = true;
          if (heicNote) heicNote.hidden = false;
          wrap.classList.add("is-heic");
          try {
            const conv = heicToJpeg(f);
            if (conv && typeof conv.then === "function") {
              conv.then(c => {
                try { if (c && c !== f && typeof URL !== "undefined" && typeof URL.createObjectURL === "function") showUrl(URL.createObjectURL(c)); }
                catch (e) {}
              }).catch(() => {});
            }
          } catch (e) {}
          return;
        }
        try { if (typeof URL !== "undefined" && typeof URL.createObjectURL === "function") showUrl(URL.createObjectURL(f)); }
        catch (e) {}
      });
      done++;
    } catch (e) { /* 입력칸 하나의 문제로 화면 전체가 막히지 않게 */ }
  });
  return done;
}

function hydrate(segs) {
  const first = segs[0] || "";

  if (!first) startHeroSlides();
  if (!first) loadWorkSummary();
  if (first === "menu") loadWorkSummary();
  if (!first || first === "live") startLiveComments();
  if (first === "patrol") hydratePatrol();
  if (first === "proposals") {
    if (segs[1] === "p" && segs[2]) loadProposalDetail(segs[2]);
    else { loadProposals(); xpHydrate("proposals"); const bar = $("#propSelBar"); if (bar) bar.innerHTML = propSelBarHtml(); draftRestore("proposal"); }
  }
  if (first === "risk-voice") {
    if (segs[1] === "p" && segs[2]) loadRiskDetail(segs[2]);
    else { draftRestore("risk"); initRiskPad(); loadRiskVoice(); xpHydrate("risk"); }
  }
  if (first === "keeper") {
    if (segs[1] === "p" && segs[2]) loadKeeperDetail(segs[2]);
    else { draftRestore("keeper"); initKeepPad(); loadKeeper(); xpHydrate("keeper"); keeperStepsInit(); }
  }
  if (first === "handover") { loadHandovers(true); draftRestore("handover"); }
  if (first === "board") loadHandovers(false);
  if (first === "inbox") hydrateInbox();
  if (first === "duties" && isAdmin()) hydrateDuties(segs);
  if (first === "about" && segs[1] === "org") loadOrg();
  if (first === "reports" && !segs[1]) hydrateReports();
  if (first === "safety" && (!segs[1] || segs[1] === "list")) {
    const qi = $("#safetyQ");
    if (qi) {
      qi.value = SAFETY.q;
      let qt = null;
      qi.addEventListener("input", () => {
        clearTimeout(qt);
        qt = setTimeout(() => { SAFETY.q = qi.value.trim(); paintSafetyList(); }, 140);
      });
    }
    const qc = $(".sf-qclear"); if (qc) qc.hidden = !SAFETY.q;
  }
  if (first === "safety" && segs[1] === "p" && segs[2]) bumpSafetyView(segs[2]);
  if (first === "tbm") {
    if (segs[1] === "new") {
      if (isAdmin()) {
        loadTbmCandidates();
        const hp = $("#tbmHostPad");
        if (hp) tbmPadSetup(TBM.hostPad, hp, "#tbmHostPadCard .tbm-pad-ph", "#tbmHostPadMsg");
        const rid = parseHash().q.get("risk");
        if (rid) tbmFillFromRisk(rid); else { draftRestore("tbm"); syncTbmChips(); }
        loadTbmRiskPicks();
        loadWorkEnv();
      }
    }
    else if (segs[1] === "p" && segs[2]) loadTbmDetail(segs[2]);
    else { loadTbmList(); xpHydrate("tbm"); }
  }
  if ((first === "patrol" || first === "issues") && !MAIL.loaded) {
    loadMailStatus().then(() => {
      const { segs: s2 } = parseHash();
      if (s2[0] !== first) return;
      document.querySelectorAll(".mail-toggle .mt-to").forEach(el => { el.textContent = "받는 곳: " + mailRecipientDisplay(); });
    }).catch(() => {});
  }
  if (first === "me") loadMailStatus(true).then(() => {
    const { segs: s2 } = parseHash();
    if (s2[0] === "me") { const c = $("#mailCard"); if (c) c.outerHTML = mailCardHtml(); }
  }).catch(() => {});

  const kind = first === "reports" ? "report" : first;
  if (kind && KIND[kind] && segs[1] === "list" && !soonInfo(segs) && first !== "safety") hydrateList(kind);
  // 공지 상세를 열면 자동으로 읽음 기록(POST /api/notices/:id/read)
  if (kind === "notice" && segs[1] === "p" && segs[2]) markNoticeRead(segs[2]);

  if (first === "write") {
    const f = $("#composeForm");
    if (f) f.addEventListener("submit", onComposeSubmit);
    if (f && !f.dataset.edit) {
      draftRestore("post");
      const st = $("#compState"), btn = $("#compSubmit"), paint = () => { btn.textContent = composeSubmitLabel(); };
      if (st && btn) { st.addEventListener("change", paint); paint(); }
    }
  }

  if (first === "admin" && segs[1] === "users" && isAdmin()) hydrateAdminUsers();
  if (first === "admin" && segs[1] === "overview" && isAdmin()) hydrateAdminOverview();
  if (first === "admin" && segs[1] === "overview" && !isAdmin()) {
    toast("관리자만 볼 수 있는 화면입니다. 홈으로 이동합니다.", "alert");
    setTimeout(() => {
      const s2 = parseHash().segs;
      if (s2[0] === "admin" && s2[1] === "overview" && !isAdmin() && location.hash !== "#/") location.hash = "#/";
    }, 1500);
  }

  if (first === "search") {
    const qi = $("#qInput");
    const q = parseHash().q.get("q") || "";
    if (qi) qi.value = q;
    const f = $("#searchPageForm");
    if (f) f.addEventListener("submit", (e) => {
      e.preventDefault();
      const v = ($("#searchPageInput").value || "").trim();
      go("#/search" + (v ? "?q=" + encodeURIComponent(v) : ""));
    });
  }

  if (first === "menu") {
    const mf = $("#menuSearchForm");
    if (mf) mf.addEventListener("submit", (e) => {
      e.preventDefault();
      const inp = $("#menuSearchInput");
      const v = ((inp && inp.value) || "").trim();
      go("#/search" + (v ? "?q=" + encodeURIComponent(v) : ""));
    });
  }
  // v39: 이 화면의 사진·파일 첨부 input 을 한글 커스텀 업로드 UI 로 바꾼다.
  try { enhanceFileInputs(document); } catch (e) {}
}

/* 첫 진입에서 서버에 닿지 못했을 때 — 로그인 화면을 띄우면 로그아웃된 것처럼 보이므로,
   연결 안내를 보여 주고 간격을 늘려 가며(5·10·20·30초) 저절로 다시 시도한다. status 0 = 요청이 서버에 닿지 못함. */
const BOOT = { timer: null, busy: false, tries: 0 };
function paintBootOffline(status) {
  const el = $("#bootOff"); if (!el) return;
  const cut = !status;
  el.innerHTML = `<h1>${cut ? "연결이 끊겨 있습니다" : "서버가 응답하지 않습니다"}</h1>
    <p>${cut ? "와이파이나 데이터 연결을 확인해 주세요." : "점검 중이거나 잠시 바쁜 상태일 수 있습니다."} 연결되면 저절로 열리고, 쓰던 글은 이 기기에 남아 있습니다.</p>
    <button class="btn solid" type="button" data-act="bootRetry">다시 시도</button>`;
  el.hidden = false;
}
async function boot(again) {
  if (BOOT.busy) return;
  BOOT.busy = true;
  clearTimeout(BOOT.timer);
  try { await bootOnce(again === true); } finally { BOOT.busy = false; }
}
async function bootOnce(again) {
  applyTheme();
  const d = $("#notifDrop");
  if (d) d.innerHTML = notifHtml();
  updateNotifDot();
  // /tbm-sign/:code 직링크 → #/tbm/sign/:code 해시 라우트로 전환 (로그인 없이 현장 서명)
  const pathCode = guestCodeFromPath();
  if (pathCode) {
    try { history.replaceState(null, "", "/#/tbm/sign/" + pathCode); }
    catch (e) { location.hash = "#/tbm/sign/" + pathCode; }
  }
  const bootGuest = guestSignCode(parseHash().segs);
  if (bootGuest) {
    state.booting = false;
    render();
    return;
  }
  state.booting = true;
  if (!again) render(); // 세션(/api/me)을 확인하는 동안에는 스플래시만 보여 줍니다 — 로그인 화면이 먼저 번쩍이지 않게.
  try {
    const me = await api("/api/me");
    AUTH.user = me.user; READS = me.reads || {};
    await refreshBootstrap();
    state.authed = true;
    state.booting = false;
    loadMailStatus().catch(() => {});
    // 주소만 바꾸고 한 번만 그린다(location.hash 로 바꾸면 hashchange 로 한 번 더 그려져 사진과 자료를 두 번 받는다).
    if (!location.hash || location.hash === "#/login") {
      try { history.replaceState(null, "", "#/"); } catch (e) { location.hash = "#/"; }
    }
    render();
  } catch (ex) {
    if (ex.status === 0 || ex.status >= 500) {
      paintBootOffline(ex.status);
      BOOT.timer = setTimeout(() => boot(true), Math.min(30000, 5000 * Math.pow(2, BOOT.tries++)) + Math.random() * 1500);
      return;
    }
    state.booting = false;
    if (ex.status !== 401) {
      const err = $("#lgErr");
      if (err) { err.textContent = ex.message; err.classList.add("on"); }
    }
    showLogin();
  }
}
window.addEventListener("hashchange", () => { closeNotif(); closePanel(); render(); });
/* 스크롤 시 상단바를 얇게 (sticky 높이 최소화) */
(function () {
  let ticking = false;
  const onScroll = () => {
    if (ticking) return;
    ticking = true;
    requestAnimationFrame(() => {
      ticking = false;
      const ab = document.getElementById("appbar");
      if (ab) {
        const compact = (window.scrollY || 0) > 24;
        if (ab.classList.contains("is-compact") !== compact) ab.classList.toggle("is-compact", compact);
      }
    });
  };
  window.addEventListener("scroll", onScroll, { passive: true });
  window.addEventListener("resize", () => { measureNav(); heroOnResize(); fitLoginPhoto(); });
})();
boot();
</script>
</body>
</html>
