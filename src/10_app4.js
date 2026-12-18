
<script>
"use strict";

/* ---------- 확인 버튼 ---------- */
function ackHtml(p) {
  const acked = READS[p.id] || "";
  return acked
    ? `<button class="btn done" data-act="ack" data-id="${p.id}">${icon("checkc", "sm")}확인 완료</button>
       <span class="ackstate">${icon("checkc", "sm")}${esc(acked)} 기록됨</span>`
    : `<button class="btn solid" data-act="ack" data-id="${p.id}">${icon("check", "sm")}확인했습니다</button>
       <span style="font-size:11.5px;color:var(--ink-4);align-self:center">확인 기록이 남습니다</span>`;
}
function stamp() { const n = nowParts(); return `${n.mo}/${n.d} ${n.hh}:${n.mm}`; }

/* ---------- 액체 배경 ---------- */
window.__liquid = (function () {
  let cv = null, ctx = null, W = 0, H = 0, t = 0, raf = null, started = false, last = 0;
  const blobs = [
    { c: "rgba(255,146,26,.85)",  ax: .34, ay: .26, sx: .00042, sy: .00031, r: .52 },
    { c: "rgba(196,52,96,.72)",   ax: .30, ay: .34, sx: .00033, sy: .00047, r: .46 },
    { c: "rgba(28,110,132,.78)",  ax: .38, ay: .22, sx: .00051, sy: .00036, r: .50 },
    { c: "rgba(112,60,168,.68)",  ax: .26, ay: .30, sx: .00029, sy: .00055, r: .42 },
    { c: "rgba(255,190,70,.45)",  ax: .22, ay: .18, sx: .00061, sy: .00043, r: .30 }
  ];
  function resize() {
    cv = document.getElementById("liquid");
    if (!cv) return;
    W = cv.clientWidth || window.innerWidth;
    H = cv.clientHeight || window.innerHeight;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
    ctx = cv.getContext("2d");
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    paint();
  }
  function paint() {
    if (!ctx) return;
    const g0 = ctx.createLinearGradient(0, 0, W, H);
    g0.addColorStop(0, "#05090f"); g0.addColorStop(.5, "#070d18"); g0.addColorStop(1, "#0b0713");
    ctx.globalCompositeOperation = "source-over";
    ctx.fillStyle = g0; ctx.fillRect(0, 0, W, H);
    ctx.globalCompositeOperation = "lighter";
    const base = Math.min(W, H);
    blobs.forEach((b, i) => {
      const cx = (0.5 + Math.sin(t * b.sx + i * 1.7) * b.ax) * W;
      const cy = (0.5 + Math.cos(t * b.sy + i * 2.3) * b.ay) * H;
      const rad = b.r * base;
      const grd = ctx.createRadialGradient(cx, cy, 0, cx, cy, rad);
      grd.addColorStop(0, b.c);
      grd.addColorStop(.55, b.c.replace(/[\d.]+\)$/, "0.18)"));
      grd.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = grd;
      ctx.beginPath(); ctx.arc(cx, cy, rad, 0, Math.PI * 2); ctx.fill();
    });
    ctx.globalCompositeOperation = "source-over";
  }
  function loop(ts) {
    raf = requestAnimationFrame(loop);
    if (ts - last < 32) return;
    last = ts; t += 16;
    paint();
  }
  function start() {
    if (started) return;
    started = true;
    if (window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches) { paint(); return; }
    raf = requestAnimationFrame(loop);
  }
  function stop() { if (raf) cancelAnimationFrame(raf); raf = null; started = false; }
  function recolor() { paint(); }
  window.addEventListener("resize", () => { if (!document.getElementById("login").hidden) resize(); });
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) stop();
    else if (!document.getElementById("login").hidden) { started = false; start(); }
  });
  return { resize, start, stop, recolor };
})();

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
function closeNav() { $("#sidebar").classList.remove("open"); $("#scrim").classList.remove("on"); }

/* ---------- 클릭 위임 ---------- */
document.addEventListener("click", function (e) {
  if (!e.target.closest("#searchBox")) closePanel();
  if (!e.target.closest("#notifDrop") && !e.target.closest("#notifBtn")) closeNotif();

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

    case "back": e.preventDefault(); back(); break;

    case "theme": toggleTheme(); break;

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
        toast(`'${el.dataset.n}' — 샘플 데이터의 첨부라 실제 파일이 저장되어 있지 않습니다`, "file");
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

    case "print": window.print(); break;

    case "cat": {
      const v = el.dataset.cat;
      LIST.pin = v === "__pin";
      LIST.cat = LIST.pin ? "" : v;
      LIST.page = 1;
      $$("#catChips .chip").forEach(c => c.classList.toggle("on", c === el));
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
      $("#view").innerHTML = pageShiftTable();
      if (!SHIFT_CACHE[shiftWeek]) {
        ensureShift(shiftWeek).then(() => {
          const { segs } = parseHash();
          if (segs[0] === "shift" && segs[1] === "table") { const v = $("#view"); if (v) v.innerHTML = pageShiftTable(); }
        }).catch(err => toast(err.message || "근무표를 불러오지 못했습니다.", "alert"));
      }
      break;
    }

    case "openNav": {
      if (typeof window !== "undefined" && window.innerWidth > 920) {
        const appEl = $("#app"); if (appEl) appEl.classList.toggle("nav-collapsed");
      } else {
        $("#sidebar").classList.add("open");
        $("#scrim").classList.add("on");
      }
      break;
    }

    case "closeNav": closeNav(); break;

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

    case "logout": {
      state.authed = false; AUTH.user = null; READS = {};
      resetLiveComments();
      api("/api/logout", { method: "POST" }).catch(() => {}).finally(() => {
        closeNav(); closeNotif();
        if (location.hash === "#/login") render(); else location.hash = "#/login";
        toast("로그아웃했습니다", "out");
      });
      break;
    }
  }
});

/* ---------- 실시간 톡 전송 (Enter / 버튼) ---------- */
document.addEventListener("submit", function (e) {
  if (e.target && e.target.id === "liveForm") { e.preventDefault(); sendLiveComment(); }
});

/* ---------- 키보드 ---------- */
document.addEventListener("keydown", function (e) {
  if (e.target && e.target.id === "liveInput" && e.key === "Enter" && !e.isComposing) {
    e.preventDefault(); sendLiveComment(); return;
  }
  const tag = (document.activeElement || {}).tagName;
  if (e.key === "/" && tag !== "INPUT" && tag !== "TEXTAREA" && !$("#app").hidden) {
    e.preventDefault(); const q = $("#qInput"); if (q) q.focus();
  }
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
    e.preventDefault(); const q = $("#qInput"); if (q) { q.focus(); q.select(); }
  }
  if (e.key === "Escape") { closePanel(); closeNotif(); closeNav(); }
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
      if (window.__liquid) window.__liquid.stop();
      if (location.hash && location.hash !== "#/login" && location.hash !== "#/") render();
      else { location.hash = "#/"; render(); }
      toast(`환영합니다, ${AUTH.user.name} 님 — ${CFG.site} 시설보안 포털`, "shieldc");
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
})();

/* ---------- 글쓰기 / 수정 저장 ---------- */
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
    for (const file of files) {
      const fd = new FormData(); fd.append("file", file);
      const up = await api("/api/uploads", { method: "POST", body: fd });
      attachmentIds.push(up.attachment.id);
    }
    if (attachmentIds.length) payload.attachments = attachmentIds;
    const saved = editId
      ? await api(`/api/posts/${encodeURIComponent(editId)}`, { method: "PUT", body: payload })
      : await api("/api/posts", { method: "POST", body: payload });
    await refreshBootstrap();
    const p = saved.post;
    toast(editId ? "문서를 수정했습니다" : "문서를 게시했습니다");
    const route = p.kind === "report" ? "reports" : p.kind;
    go(`#/${route}/p/${p.id}`);
  } catch (err) {
    showErr(err.message || "저장하지 못했습니다. 다시 시도해 주세요.");
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = editId ? "수정 저장" : "게시하기"; }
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
  return `<section class="card livechat ${compact ? "compact" : "full"}" aria-label="실시간 현장 톡">
    <div class="card-h">
      ${icon("chat", "sm")}<h3>실시간 현장 톡</h3>
      <span class="live"><i></i>실시간</span>
      <span class="lc-count" id="liveCount">불러오는 중…</span>
      ${compact ? `<a class="more" href="#/live">크게 보기 ${icon("chev", "sm")}</a>` : ""}
    </div>
    <div class="lc-list" id="liveList" aria-live="polite">
      <div class="lc-empty">${icon("chat")}<b>메시지를 불러오는 중입니다</b><span>잠시만 기다려 주세요.</span></div>
    </div>
    <form class="lc-form" id="liveForm" autocomplete="off">
      <span class="lc-me">${badge(myDeviceLabel(), "info", true)}</span>
      <input class="lc-input" id="liveInput" type="text" maxlength="500" placeholder="${esc(me)} 님, 현장 상황을 입력하세요 (Enter 전송)" aria-label="메시지 입력">
      <button class="btn solid lc-send" id="liveSend" type="submit">${icon("arrow-r", "sm")}전송</button>
    </form>
  </section>`;
}
function pageLive() {
  const u = AUTH.user;
  return `<div class="page">
    <div class="pagehead">
      <div class="grow">
        <div class="eyebrow">${icon("chat", "sm")}실시간 현장 톡</div>
        <h2 class="ptitle">실시간 현장 톡</h2>
        <p class="desc">로그인한 누구나 메시지를 남길 수 있습니다. 2.5초마다 자동으로 새 메시지를 불러오며, 기기 뱃지로 어느 기기에서 보냈는지 구분합니다.</p>
      </div>
      <div class="tools">
        ${badge("자동 동기화 2.5초", "ok")}
        ${badge((u ? u.name : "나") + " · " + myDeviceLabel(), "info")}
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
  if (!list) return;
  const items = LIVE.items;
  const cnt = $("#liveCount");
  if (cnt) cnt.textContent = items.length ? `메시지 ${items.length}개` : "메시지 없음";
  const navCnt = $("#navLiveCnt");
  if (navCnt) navCnt.textContent = String(items.length);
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

/* ---------- 화면 후처리 ---------- */
function titleFor(segs) {
  const first = segs[0] || "";
  if (!first) return "대시보드 · 시설보안 그룹 포털";
  if (first === "live") return "실시간 현장 톡 · 시설보안 그룹 포털";
  if (first === "search") return "통합 검색 · 시설보안 그룹 포털";
  if (first === "write") return "글쓰기 · 시설보안 그룹 포털";
  if (first === "about") {
    if (segs[1] === "member" && mem(segs[2])) return mem(segs[2]).name + " · 그룹소개";
    if (segs[1] === "org") return "조직·교대 체계 · 그룹소개";
    return "그룹소개 · 시설보안 그룹 포털";
  }
  const k = first === "reports" ? "report" : first;
  if (KIND[k]) {
    if (segs[1] === "p" && byId(segs[2])) return byId(segs[2]).title;
    if (segs[1] === "list") return KIND[k].label + " 목록";
    if (segs[1] === "table") return "주간 근무표";
    return KIND[k].label + " · 시설보안 그룹 포털";
  }
  return "시설보안 그룹 포털";
}

function hydrate(segs) {
  const first = segs[0] || "";

  if (!first) startLive();
  if (!first || first === "live") startLiveComments();

  const kind = first === "reports" ? "report" : first;
  if (kind && KIND[kind] && segs[1] === "list") hydrateList(kind);

  if (first === "write") {
    const f = $("#composeForm");
    if (f) f.addEventListener("submit", onComposeSubmit);
  }

  if (first === "shift" && segs[1] === "table" && !SHIFT_CACHE[shiftWeek]) {
    ensureShift(shiftWeek).then(() => {
      const { segs: s2 } = parseHash();
      if (s2[0] === "shift" && s2[1] === "table") { const v = $("#view"); if (v) v.innerHTML = pageShiftTable(); }
    }).catch(err => toast(err.message || "근무표를 불러오지 못했습니다.", "alert"));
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
}

async function boot() {
  applyTheme();
  const d = $("#notifDrop");
  if (d) d.innerHTML = notifHtml();
  updateNotifDot();
  render(); // 로그인 전에는 로그인 화면을 먼저 보여 줍니다.
  try {
    const me = await api("/api/me");
    AUTH.user = me.user; READS = me.reads || {};
    await refreshBootstrap();
    state.authed = true;
    if (!location.hash || location.hash === "#/login") location.hash = "#/";
    render();
  } catch (ex) {
    if (ex.status !== 401) {
      const err = $("#lgErr");
      if (err) { err.textContent = ex.message; err.classList.add("on"); }
    }
    showLogin();
  }
}
window.addEventListener("hashchange", () => { closeNotif(); closePanel(); closeNav(); render(); });
boot();
</script>
</body>
</html>
