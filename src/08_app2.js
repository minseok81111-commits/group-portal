
/* ---------- 카테고리 개요 ---------- */
function pageCategory(kind) {
  if (kind === "about") return pageAbout();
  const kd = KIND[kind];
  const all = POSTS.filter(p => p.kind === kind);
  const cats = subCats(kind);
  const pinned = all.filter(p => p.pinned);
  const open = all.filter(p => p.state === "bad" || p.state === "warn").length;
  const recent = all.slice(0, 5);
  const route = kd.route;

  return `<div class="page">
    <div class="pagehead">
      <div class="grow">
        <div class="eyebrow">${icon(kd.icon, "sm")}업무 카테고리</div>
        <h2 class="ptitle">${esc(kd.label)}</h2>
        <p class="desc">${esc(kd.desc)}</p>
      </div>
      <div class="tools">
        <a class="btn" href="#/${route}/list">${icon("list", "sm")}전체 목록</a>
        ${isAdmin() ? `<a class="btn solid" href="#/write?kind=${kind}">${icon("plus", "sm")}글쓰기</a>` : ""}
        ${kind === "shift" ? `<a class="btn ghost" href="#/shift/table">${icon("cal", "sm")}주간 근무표</a>` : ""}
        <button class="btn ghost" data-act="copy" data-to="#/${route}">${icon("paperclip", "sm")}링크 복사</button>
      </div>
    </div>

    <div class="card cat-ov">
      <div class="big">${icon(kd.icon)}</div>
      <div class="ov-t">
        <h3>${esc(kd.sub)}</h3>
        <p>${kind === "notice" ? "게시일 기준 최신순으로 정렬되며, 중요 공지는 상단에 고정됩니다."
           : kind === "shift" ? "조별 편성표와 교대 기준을 확인하고, 주간 근무표에서 한 주를 한눈에 봅니다."
           : kind === "access" ? "출입 이상과 순찰 중 발견 사항, 점검 결과를 기록합니다. 미종결 건은 대시보드에 표시됩니다."
           : kind === "safety" ? "현장에서 바로 쓰는 매뉴얼과 서식입니다. 파일은 게시글에서 내려받습니다."
           : "주간·월간·분기 보고와 점검 결과입니다. 결재 상태와 보고 기간을 함께 표시합니다."}</p>
      </div>
      <div class="stats">
        <div><b>${all.length}</b><span>전체 문서</span></div>
        <div><b>${pinned.length}</b><span>중요</span></div>
        <div><b>${open}</b><span>미종결</span></div>
      </div>
    </div>

    <div class="grid g-2-1" style="margin-top:14px">
      <div>
        <div class="card">
          <div class="card-h">${icon("list", "sm")}<h3>분류별 바로가기</h3>
            <a class="more" href="#/${route}/list">전체 ${all.length}건 ${icon("chev", "sm")}</a></div>
          <div class="card-b" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:8px">
            ${cats.map(c => `<a class="shortcut" href="#/${route}/list?cat=${encodeURIComponent(c.cat)}">
              ${icon("folder", "sm")}<span>${esc(c.cat)}</span><span class="ar mono" style="font-size:11px">${c.n}</span></a>`).join("")}
            ${pinned.length ? `<a class="shortcut" href="#/${route}/list?pin=1">${icon("star", "sm")}<span>중요 문서</span><span class="ar mono" style="font-size:11px">${pinned.length}</span></a>` : ""}
          </div>
        </div>

        <div class="card" style="margin-top:14px">
          <div class="card-h">${icon("file", "sm")}<h3>최근 등록</h3><span style="margin-left:auto;font-size:11px;color:var(--ink-4)">게시일 최신순</span></div>
          <div class="list">
            ${recent.map((p, i) => `<a class="li ${p.pinned ? "pinned" : ""}" href="#/${route}/p/${p.id}">
              <span class="idx">${String(i + 1).padStart(2, "0")}</span>
              <span class="body">
                <span class="ttl">${p.pinned ? badge("중요", "pin") : ""}${esc(p.title)}${p.state ? badge(p.status || "", statusTone(p)) : ""}</span>
                <span class="sum">${esc(p.summary)}</span>
                <span class="meta"><span>${esc(mem(p.author) ? mem(p.author).name : "운영")}</span><span class="sep">·</span><span>${dateFull(p.date)}</span><span class="sep">·</span><span>${esc(p.cat)}</span><span class="sep">·</span><span>조회 ${p.views}</span>${kind === "notice" ? `<span class="sep">·</span><span class="nr-stat">${icon("checkc", "sm")}${noticeReadText(p.id)}</span>` : ""}</span>
              </span>
              <span class="right"><span>${p.files ? icon("paperclip", "sm") : ""}</span><span>${dateShort(p.date)}</span></span>
            </a>`).join("")}
          </div>
        </div>
      </div>

      <div>
        <div class="card">
          <div class="card-h">${icon("info", "sm")}<h3>이용 안내</h3></div>
          <div class="card-b" style="font-size:12.5px;color:var(--ink-2);line-height:1.75">
            ${kind === "notice" ? `<p style="margin-bottom:10px">중요 공지는 <b style="color:var(--ink)">상단 고정</b>되며, 목록에서 <b style="color:var(--ink)">중요만</b> 필터로 볼 수 있습니다.</p>
              <p style="margin-bottom:10px">공지 확인은 상세 화면의 <b style="color:var(--ink)">확인했습니다</b> 버튼으로 기록됩니다.</p>
              <p>게시 문의: 그룹장 내선 7101</p>` :
              kind === "shift" ? `<p style="margin-bottom:10px">편성표는 <b style="color:var(--ink)">주 단위</b>로 게시되며, 확정 후 변경은 대체근무 절차로만 가능합니다.</p>
              <p style="margin-bottom:10px">교대 인수인계는 <b style="color:var(--ink)">양쪽 조장 서명</b>으로 완료됩니다.</p>
              <p>편성 문의: 내선 7102</p>` :
              kind === "access" ? `<p style="margin-bottom:10px">위험요인은 발견 즉시 사진과 위치를 남겨 보고합니다.</p>
              <p style="margin-bottom:10px">미종결 건은 대시보드 위젯에 자동 표시됩니다.</p>
              <p>상황 보고: 관제 내선 7110</p>` :
              kind === "safety" ? `<p style="margin-bottom:10px">모든 자료는 <b style="color:var(--ink)">최신 개정본</b>만 사용합니다. 구판은 회수 대상입니다.</p>
              <p style="margin-bottom:10px">출력이 필요한 서식은 관리동에서 인쇄할 수 있습니다.</p>
              <p>자료 문의: 안전관리 내선 7102</p>` :
              `<p style="margin-bottom:10px">보고서는 결재 상태(대기·검토·완료)로 구분됩니다.</p>
              <p style="margin-bottom:10px">기간별 실적표와 간트는 본문 하단에서 확인합니다.</p>
              <p>결재 문의: 그룹장 내선 7101</p>`}
          </div>
        </div>
        <div class="card" style="margin-top:14px">
          <div class="card-h">${icon("alert", "sm")}<h3>담당자</h3></div>
          <div class="card-b" style="padding-top:6px">
            ${MEMBERS.filter(m => m.activities.some(id => (byId(id) || {}).kind === kind)).slice(0, 4).map(m => `
              <a class="rel" href="#/about/member/${m.id}"><div class="rt">${esc(m.name)} · ${esc(m.role)}</div><div class="rm">${esc(m.team)} · ${esc(m.tel)}</div></a>`).join("")}
          </div>
        </div>
      </div>
    </div>
  </div>`;
}

/* ---------- 목록 ---------- */
const LIST = { kind: "notice", q: "", cat: "", sort: "latest", page: 1, pin: false, per: 6 };

/* 공지 읽음 현황 — NOTICE_STATS[notice_id] = { read, total } (전체 = 활성 계정 수) */
function noticeStat(id) {
  const s = NOTICE_STATS[id];
  return { read: s ? Number(s.read || 0) : 0, total: s ? Number(s.total || 0) : 0 };
}
function noticeReadText(id) {
  const s = noticeStat(id);
  return `읽음 ${s.read} / 전체 ${s.total}명`;
}

function pageList(kind) {
  const kd = KIND[kind];
  const cats = subCats(kind);
  return `<div class="page">
    <button class="backbtn" data-act="back">${icon("chev-l", "sm")}${esc(kd.label)} 개요</button>
    <div class="pagehead">
      <div class="grow">
        <div class="eyebrow">${icon(kd.icon, "sm")}${esc(kd.label)} · 목록</div>
        <h2 class="ptitle">${esc(kd.label)} 전체 목록</h2>
        <p class="desc" id="listDesc">제목·요약·본문·작성자로 검색할 수 있습니다.</p>
      </div>
      <div class="tools">
        ${isAdmin() ? `<a class="btn solid" href="#/write?kind=${kind}">${icon("plus", "sm")}글쓰기</a>` : ""}
        <a class="btn ghost" href="#/${kd.route}">${icon("grid", "sm")}개요로</a>
      </div>
    </div>

    <div class="card">
      <div class="filterbar">
        <div class="chips" id="catChips">
          <button class="chip on" data-act="cat" data-cat="">전체 <span class="n">${counts(kind)}</span></button>
          ${cats.map(c => `<button class="chip" data-act="cat" data-cat="${esc(c.cat)}">${esc(c.cat)} <span class="n">${c.n}</span></button>`).join("")}
          <button class="chip" data-act="cat" data-cat="__pin">중요 <span class="n">${POSTS.filter(p => p.kind === kind && p.pinned).length}</span></button>
        </div>
        <div style="margin-left:auto;display:flex;gap:8px;align-items:center;flex-wrap:wrap">
          <div class="finput">${icon("search", "sm")}<input id="listSearch" type="search" placeholder="목록 내 검색" aria-label="목록 내 검색" autocomplete="off"></div>
          <select class="select" id="listSort" aria-label="정렬">
            <option value="latest">최신순</option>
            <option value="views">조회순</option>
            <option value="title">제목순</option>
          </select>
        </div>
      </div>
      <div id="listCount" style="padding:10px 16px;border-bottom:1px solid var(--line);font-size:11.5px;color:var(--ink-4)"></div>
      <div id="listBody"></div>
      <div class="pager" id="pager"></div>
    </div>
  </div>`;
}

function filterPosts() {
  let arr = POSTS.filter(p => p.kind === LIST.kind);
  if (LIST.pin) arr = arr.filter(p => p.pinned);
  if (LIST.cat) arr = arr.filter(p => p.cat === LIST.cat);
  if (LIST.q) {
    const q = LIST.q.toLowerCase();
    arr = arr.filter(p => (p.title + " " + p.summary + " " + p.body + " " + (p.tags || []).join(" ") + " " + (mem(p.author) || {}).name).toLowerCase().includes(q));
  }
  if (LIST.sort === "views") arr = arr.slice().sort((a, b) => b.views - a.views);
  else if (LIST.sort === "title") arr = arr.slice().sort((a, b) => a.title.localeCompare(b.title, "ko"));
  else arr = arr.slice().sort((a, b) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0) || b.date.localeCompare(a.date));
  return arr;
}

function paintList() {
  const kind = LIST.kind, kd = KIND[kind], route = kd.route;
  const all = filterPosts();
  const pages = Math.max(1, Math.ceil(all.length / LIST.per));
  if (LIST.page > pages) LIST.page = pages;
  const start = (LIST.page - 1) * LIST.per;
  const rows = all.slice(start, start + LIST.per);
  const body = $("#listBody"), pager = $("#pager"), cnt = $("#listCount");
  if (!body) return;

  cnt.innerHTML = `${LIST.q ? `<b style="color:var(--ink-2)">'${esc(LIST.q)}'</b> 검색 결과 ` : ""}총 <b style="color:var(--ink-2)">${all.length}</b>건 · ${LIST.page}/${pages} 페이지`;

  if (!rows.length) {
    body.innerHTML = `<div class="empty">${icon("search")}<b>조건에 맞는 문서가 없습니다</b><span>검색어를 줄이거나 다른 분류를 선택해 보세요.</span></div>`;
    pager.innerHTML = "";
    return;
  }

  if (kind === "safety") {
    body.innerHTML = `<div class="card-b" style="display:grid;grid-template-columns:repeat(auto-fill,minmax(258px,1fr));gap:12px">
      ${rows.map(p => `<a class="card hoverable res" href="#/${route}/p/${p.id}">
        <div class="top">${fileChip(p)}<div style="min-width:0"><h4>${esc(p.title)}</h4>
          <div style="font-size:10.5px;color:var(--ink-4);margin-top:3px">${esc(p.cat)} · ${dateShort(p.date)}</div></div></div>
        <div class="desc">${esc(p.summary)}</div>
        <div class="foot2"><span>${esc(mem(p.author) ? mem(p.author).name : "운영")}</span><span>${p.files ? p.files.length + "개 파일" : ""} · 조회 ${p.views}</span></div>
      </a>`).join("")}</div>`;
  } else {
    body.innerHTML = `<div class="list">${rows.map((p, i) => {
      const a = mem(p.author);
      const inner = `<span class="idx">${String(start + i + 1).padStart(2, "0")}</span>
        <span class="body">
          <span class="ttl">${p.pinned ? badge("중요", "pin") : ""}${esc(p.title)}
            ${p.state ? badge(p.status || "", statusTone(p)) : ""}
            ${p.files ? `<span style="color:var(--ink-4);display:inline-flex;align-items:center;gap:3px;font-size:11px">${icon("paperclip", "sm")}${p.files.length}</span>` : ""}</span>
          <span class="sum">${esc(p.summary)}</span>
          <span class="meta"><span>${esc(a ? a.name : "운영")}</span><span class="sep">·</span><span>${dateFull(p.date)} (${weekday(p.date)})</span><span class="sep">·</span><span>${esc(p.cat)}</span><span class="sep">·</span><span>조회 ${p.views}</span>${kind === "notice" ? `<span class="sep">·</span><span class="nr-stat" id="nrStat-${esc(p.id)}">${icon("checkc", "sm")}${noticeReadText(p.id)}</span>` : ""}</span>
        </span>
        <span class="right">${p.pinned && LIST.page === 1 ? `<span class="new">고정</span>` : ""}<span>${dateShort(p.date)}</span></span>`;
      if (kind === "notice" && isAdmin()) {
        return `<div class="li nr-row${p.pinned ? " pinned" : ""}">
          <a class="li-a" href="#/${route}/p/${p.id}">${inner}</a>
          <span class="nr-act"><button type="button" class="btn ghost sm nr-btn" data-act="noticeReads" data-id="${esc(p.id)}">${icon("eye", "sm")}읽음 현황</button></span>
        </div>`;
      }
      return `<a class="li ${p.pinned ? "pinned" : ""}" href="#/${route}/p/${p.id}">${inner}</a>`;
    }).join("")}</div>`;
  }

  pager.innerHTML = pages <= 1 ? "" : `
    <button data-act="page" data-p="${LIST.page - 1}" ${LIST.page === 1 ? "disabled" : ""} aria-label="이전 페이지">${icon("chev-l", "sm")}</button>
    ${pageNums(LIST.page, pages).map(n => n === "…" ? `<span style="color:var(--ink-4);padding:0 4px">…</span>`
      : `<button data-act="page" data-p="${n}" class="${n === LIST.page ? "on" : ""}">${n}</button>`).join("")}
    <button data-act="page" data-p="${LIST.page + 1}" ${LIST.page === pages ? "disabled" : ""} aria-label="다음 페이지">${icon("chev", "sm")}</button>`;
}
function pageNums(cur, total) {
  if (total <= 7) return Array.from({ length: total }, (_, i) => i + 1);
  const out = [1];
  if (cur > 3) out.push("…");
  for (let i = Math.max(2, cur - 1); i <= Math.min(total - 1, cur + 1); i++) out.push(i);
  if (cur < total - 2) out.push("…");
  out.push(total);
  return out;
}
function fileChip(p) {
  const f = (p.files || [])[0];
  const ext = f ? f[1] : "doc";
  const cls = ["pdf"].includes(ext) ? "pdf" : ["xls", "csv"].includes(ext) ? "xls" : ["doc", "hwp"].includes(ext) ? "doc" : "img";
  return `<span class="ft ${cls}">${(f ? f[0].split(".").pop() : "DOC").toUpperCase().slice(0, 4)}</span>`;
}

function hydrateList(kind) {
  LIST.kind = kind;
  const { q } = parseHash();
  LIST.q = q.get("q") || "";
  LIST.cat = q.get("cat") || "";
  LIST.pin = q.get("pin") === "1";
  LIST.page = Math.max(1, Number(q.get("page") || 1));
  LIST.sort = q.get("sort") || "latest";

  const input = $("#listSearch"); if (input) input.value = LIST.q;
  const sel = $("#listSort"); if (sel) sel.value = LIST.sort;
  $$("#catChips .chip").forEach(c => {
    const v = c.dataset.cat;
    c.classList.toggle("on", (v === "__pin" && LIST.pin) || (v === LIST.cat) || (!v && !LIST.cat && !LIST.pin));
  });
  paintList();

  if (input) {
    let t = null;
    input.addEventListener("input", () => {
      clearTimeout(t);
      t = setTimeout(() => { LIST.q = input.value.trim(); LIST.page = 1; paintList(); }, 180);
    });
  }
  if (sel) sel.addEventListener("change", () => { LIST.sort = sel.value; LIST.page = 1; paintList(); });
}

/* ---------- 상세 ---------- */
function proseHtml(src) {
  const lines = String(src).split("\n");
  let out = "", list = null, table = null;
  const closeList = () => { if (list) { out += `</${list}>`; list = null; } };
  const closeTable = () => {
    if (table) {
      const head = table[0] || [];
      const rows = table.slice(1);
      out += `<table><thead><tr>${head.map(h => `<th>${inline(h)}</th>`).join("")}</tr></thead><tbody>${
        rows.map(r => `<tr>${r.map(c => `<td>${inline(c)}</td>`).join("")}</tr>`).join("")}</tbody></table>`;
      table = null;
    }
  };
  for (const raw of lines) {
    const line = raw.replace(/\s+$/, "");
    if (!line.trim()) continue;
    if (line.startsWith("## ")) { closeList(); closeTable(); out += `<h4>${inline(line.slice(3))}</h4>`; continue; }
    if (line.startsWith("|")) { closeList(); (table = table || []).push(line.replace(/^\|/, "").replace(/\|$/, "").split("|").map(s => s.trim())); continue; }
    closeTable();
    if (line.startsWith("> ")) { closeList(); out += `<div class="note">${inline(line.slice(2))}</div>`; continue; }
    if (line.startsWith("- ")) { if (list !== "ul") { closeList(); out += "<ul>"; list = "ul"; } out += `<li>${inline(line.slice(2))}</li>`; continue; }
    if (/^\d+\.\s/.test(line)) { if (list !== "ol") { closeList(); out += "<ol>"; list = "ol"; } out += `<li>${inline(line.replace(/^\d+\.\s/, ""))}</li>`; continue; }
    closeList();
    out += `<p>${inline(line)}</p>`;
  }
  closeList(); closeTable();
  return out;
}
function linkify(escaped) {
  return escaped.replace(/https?:\/\/[A-Za-z0-9\-._~:\/?#@!$&()*+,;=%\[\]]+/g, (raw) => {
    let url = raw, trail = "";
    // 문장 끝에 붙은 마침표·쉼표 등은 링크 밖으로 (HTML 엔티티의 세미콜론은 보호)
    while (/[.,;:!?]$/.test(url) && !/&[a-zA-Z]+;$/.test(url)) {
      trail = url.slice(-1) + trail;
      url = url.slice(0, -1);
    }
    // 짝 없는 닫는 괄호는 링크 밖으로
    while (url.endsWith(")") && (url.match(/\(/g) || []).length < (url.match(/\)/g) || []).length) {
      trail = ")" + trail;
      url = url.slice(0, -1);
    }
    if (!/^https?:\/\/[^/\s]+/i.test(url)) return raw;
    return `<a class="prose-link" href="${url}" target="_blank" rel="noopener noreferrer">${url}</a>${trail}`;
  });
}
function inline(s) {
  const bolded = esc(s).replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>");
  return linkify(bolded);
}

/* 첨부 파일 배열 [파일명, 확장자, 크기표시, 첨부id, 실제파일여부] 중
   실제 파일이 저장된 사진(jpg/jpeg/png/gif/webp)은 상세 화면에서 바로 크게 보여 준다. */
const PHOTO_FILE_EXT = ["jpg", "jpeg", "png", "gif", "webp", "heic", "heif"];
function isImageAttachment(f) {
  if (!Array.isArray(f) || !f[3] || !Number(f[4])) return false;
  const ext = String(f[1] || "").toLowerCase().replace(/^\./, "");
  const nameExt = String(f[0] || "").split(".").pop().toLowerCase();
  return PHOTO_FILE_EXT.includes(ext) || PHOTO_FILE_EXT.includes(nameExt);
}
function attachmentViewUrl(f) { return `/api/attachments/${encodeURIComponent(f[3])}/view`; }

function pageDetail(kind, id) {
  const p = byId(id);
  const kd = KIND[kind], route = kd.route;
  if (!p || p.kind !== kind) return page404("문서를 찾을 수 없습니다");
  const a = mem(p.author);
  const sibs = POSTS.filter(x => x.kind === kind).slice().sort((x, y) => y.date.localeCompare(x.date));
  const idx = sibs.findIndex(x => x.id === p.id);
  const newer = sibs[idx - 1], older = sibs[idx + 1];
  const related = (p.related || []).map(byId).filter(Boolean);
  const relMembers = (p.related || []).map(mem).filter(Boolean);
  const kindOf = x => x.kind === "report" ? "reports" : x.kind;
  const photoFiles = (p.files || []).filter(isImageAttachment);
  const nStat = noticeStat(p.id);

  const metaVals = [
    ["작성자", a ? `<a href="#/about/member/${a.id}" style="color:var(--amber)">${esc(a.name)}</a>` : "운영"],
    [kind === "report" ? "보고 기간" : "게시일", kind === "report" ? esc(p.period || "") : `${dateFull(p.date)}`],
    ["분류", esc(p.cat)],
    ["조회", `<span class="mono" id="dtViewsKv">${p.views}</span>`],
    ...(kind === "notice" ? [["읽음", `<span class="mono" id="noticeReadKv">${nStat.read} / ${nStat.total}명</span>`]] : []),
    ["첨부", p.files ? `${p.files.length}개` : "없음"],
    kind === "access" ? ["발생", `<span class="mono">${esc(p.at || "")}</span>`] : ["상태", p.status ? badge(p.status, statusTone(p)) : badge("게시", "neutral", true)],
    kind === "access" ? ["장소", esc(p.place || "")] : ["문서 번호", `<span class="mono">${esc(p.id.toUpperCase())}</span>`]
  ];

  return `<div class="page">
    <button class="backbtn" data-act="back">${icon("chev-l", "sm")}${esc(kind === "safety" ? "안전자료실" : kd.label + " 목록")}</button>
    <div class="detail-grid">
      <div>
        <article class="card article">
          <div class="a-head">
            <div class="row" style="gap:6px">
              ${badge(kd.label, "neutral", true)}
              ${kind === "safety"
                ? `<span class="sf-cat ${safetyCatMeta(p.cat).tone}">${icon(safetyCatMeta(p.cat).ic, "sm")}${esc(p.cat || "일반")}</span>${p.pinned ? `<span class="sf-pin">${icon("pin", "sm")}필독</span>` : ""}`
                : (p.pinned ? badge("중요", "pin") : badge(p.cat, "info", true))}
              ${p.state ? badge(p.status || "", statusTone(p)) : ""}
              <span style="margin-left:auto;font-size:11px;color:var(--ink-4)" class="mono">${esc(p.id.toUpperCase())}</span>
            </div>
            <h1>${esc(p.title)}${p.postState === "draft" ? " " + badge("임시", "warn") : ""}</h1>
            <div class="a-meta">
              <a class="au" href="#/about/member/${p.author}"><span class="av">${esc((a ? a.name : "운").slice(0, 1))}</span>${esc(a ? a.name : "운영")} <span style="color:var(--ink-4);font-weight:500">· ${esc(a ? a.role : "")}</span></a>
              <span>${dateFull(p.date)} (${weekday(p.date)})</span>
              <span id="dtViews">조회 ${p.views}</span>
              ${kind === "notice" ? `<span class="nr-stat" id="noticeReadStat">${icon("checkc", "sm")}${noticeReadText(p.id)}</span>` : ""}
              ${p.files ? `<span style="display:inline-flex;align-items:center;gap:4px">${icon("paperclip", "sm")}${p.files.length}</span>` : ""}
            </div>
          </div>

          <div class="prose">${proseHtml(p.body)}</div>

          ${p.table ? `<div class="tw" style="margin-top:8px"><table class="tb">
            <thead><tr>${p.table.head.map(h => `<th>${esc(h)}</th>`).join("")}</tr></thead>
            <tbody>${p.table.rows.map(r => `<tr>${r.map((c, i) => `<td class="${i === 0 ? "" : ""}">${esc(c)}</td>`).join("")}</tr>`).join("")}</tbody>
          </table></div>` : ""}

          ${p.gantt ? `<div style="margin-top:20px">
            <h5 style="font-size:12px;color:var(--ink-3);font-weight:650;margin-bottom:14px;display:flex;align-items:center;gap:6px">${icon("cal", "sm")}추진 일정 (2026.10 – 2027.01)</h5>
            <div class="tw"><div class="gantt">
              <div class="head"><span>구분</span>${["10", "11", "12", "1"].map(m => `<span style="grid-column:span 3">${m}월</span>`).join("")}</div>
              ${p.gantt.map(g => `<div class="g-row"><span class="nm">${esc(g.n)}</span>
                <div class="cells">
                  ${Array.from({ length: 12 }, (_, i) => `<div class="cell ${i >= 3 && i <= 4 ? "on" : ""}"></div>`).join("")}
                  <div class="gbar ${g.t || ""}" style="left:${(g.s - 1) / 12 * 100}%;width:${Math.max(4, (g.e - g.s + 1) / 12 * 100)}%"></div>
                </div></div>`).join("")}
              <div class="today-line" style="left:calc(148px + (100% - 148px) * 0.68)"></div>
            </div></div>
          </div>` : ""}

          ${photoFiles.length ? `<div class="post-photos">
            <h5>${icon("eye", "sm")}첨부 사진 ${photoFiles.length}장 <span class="post-photos-hint">사진을 누르면 원본이 새 탭에서 열립니다</span></h5>
            ${photoFiles.map(f => {
              const url = attachmentViewUrl(f);
              return `<figure class="post-photo">
                <a href="${url}" target="_blank" rel="noopener" aria-label="${esc(f[0])} 원본 사진 새 탭에서 보기"><img src="${url}" alt="${esc(f[0])}" loading="lazy" decoding="async" onerror="this.closest('figure').classList.add('ph-fail');this.remove()"></a>
                <div class="post-photo-fail">${icon("camera", "sm")}<span>HEIC 사진 · 이 브라우저에서는 미리보기를 지원하지 않습니다.</span><a class="btn ghost sm" href="/api/attachments/${encodeURIComponent(f[3])}/download">내려받기</a></div>
                <figcaption class="post-photo-cap">
                  <span class="post-photo-nm">${esc(f[0])}</span>
                  <span class="post-photo-sz">${esc(f[2] || "")}</span>
                  <a class="post-photo-zoom" href="${url}" target="_blank" rel="noopener">${icon("up-r", "sm")}원본 보기</a>
                </figcaption>
              </figure>`;
            }).join("")}
          </div>` : ""}

          ${p.files ? `<div class="files">
            <h5>${icon("paperclip", "sm")}첨부 파일 ${p.files.length}</h5>
            ${p.files.map(f => {
              const cls = ["pdf"].includes(f[1]) ? "pdf" : ["xls", "csv"].includes(f[1]) ? "xls" : ["doc", "hwp"].includes(f[1]) ? "doc" : "img";
              return `<button class="file" data-act="file" data-n="${esc(f[0])}" data-id="${f[3] || ""}" data-real="${f[4] ? "1" : "0"}">
                <span class="ft ${cls}">${esc(f[0].split(".").pop().toUpperCase())}</span>
                <span class="fn">${esc(f[0])}</span><span class="fs">${esc(f[2])}</span>${icon("download", "sm")}</button>`;
            }).join("")}
          </div>` : ""}

          <div class="a-actions">
            ${kind !== "safety" ? `<span id="ackArea" style="display:contents">${ackHtml(p)}</span>` : ""}
            ${kind === "notice" && isAdmin() ? `<button class="btn ghost" type="button" data-act="noticeReads" data-id="${esc(p.id)}">${icon("eye", "sm")}읽음 현황</button>` : ""}
            ${isAdmin() ? `<a class="btn ghost" href="#/write?edit=${p.id}">${icon("file", "sm")}수정</a>
              <button class="btn ghost" data-act="del" data-id="${p.id}" data-title="${esc(p.title)}" data-route="${route}" style="color:var(--bad)">${icon("x", "sm")}삭제</button>` : ""}
            <a class="btn ghost" href="${kind === "safety" ? "#/safety" : `#/${route}/list`}">${icon("list", "sm")}${kind === "safety" ? "목록으로 돌아가기" : "목록으로"}</a>
            <button class="btn ghost" data-act="copy" data-to="#/${route}/p/${p.id}">${icon("paperclip", "sm")}링크 복사</button>
            <button class="btn ghost" data-act="print">${icon("print", "sm")}인쇄</button>
          </div>
        </article>

        <div class="prevnext">
          ${newer ? `<a class="pn" href="#/${route}/p/${newer.id}"><div class="k">${icon("up", "sm")}이전 글 (최신)</div><div class="t">${esc(newer.title)}</div></a>`
                  : `<div class="pn" style="opacity:.45"><div class="k">${icon("up", "sm")}이전 글</div><div class="t">첫 번째 글입니다</div></div>`}
          ${older ? `<a class="pn next" href="#/${route}/p/${older.id}"><div class="k">다음 글 (이전)${icon("down", "sm")}</div><div class="t">${esc(older.title)}</div></a>`
                  : `<div class="pn next" style="opacity:.45"><div class="k">다음 글${icon("down", "sm")}</div><div class="t">마지막 글입니다</div></div>`}
        </div>
      </div>

      <aside>
        <div class="card side-card">
          <div class="card-h">${icon("info", "sm")}<h3>문서 정보</h3></div>
          <div class="card-b" style="padding-top:6px">
            ${metaVals.map(([k, v]) => `<div class="kv"><span class="k">${esc(k)}</span><span class="v ${k === "조회" || k === "문서 번호" ? "mono" : ""}">${v}</span></div>`).join("")}
          </div>
        </div>

        ${related.length ? `<div class="card" style="margin-top:12px">
          <div class="card-h">${icon("folder", "sm")}<h3>관련 문서 ${related.length}</h3></div>
          <div class="card-b" style="padding-top:4px">
            ${related.map(r => `<a class="rel" href="#/${kindOf(r)}/p/${r.id}">
              <div class="rt">${esc(r.title)}</div>
              <div class="rm">${esc(KIND[r.kind].label)} · ${dateShort(r.date)}</div></a>`).join("")}
          </div>
        </div>` : ""}

        ${relMembers.length ? `<div class="card" style="margin-top:12px">
          <div class="card-h">${icon("users", "sm")}<h3>관련 구성원</h3></div>
          <div class="card-b" style="padding-top:8px;display:flex;flex-direction:column;gap:6px">
            ${relMembers.map(r => `<a class="rel" href="#/about/member/${r.id}">
              <div class="rt">${esc(r.name)} · ${esc(r.role)}</div>
              <div class="rm">${esc(r.team)} · ${esc(r.tel)}</div></a>`).join("")}
          </div>
        </div>` : ""}

        <div class="card" style="margin-top:12px">
          <div class="card-h">${icon("users", "sm")}<h3>담당·문의</h3></div>
          <div class="card-b" style="padding-top:8px">
            <a class="row" href="#/about/member/${p.author}" style="gap:10px">
              <span class="av" style="width:38px;height:38px;border-radius:11px;display:grid;place-items:center;font-weight:750;background:linear-gradient(150deg,#2a3b5c,#16213a);border:1px solid var(--line-2)">${esc((a ? a.name : "운").slice(0, 1))}</span>
              <span><b style="display:block;font-size:13px">${esc(a ? a.name : "운영")}</b>
                <span style="font-size:11px;color:var(--ink-3)">${esc(a ? a.role + " · " + a.tel : "")}</span></span>
              ${icon("chev", "sm")}
            </a>
            <div style="margin-top:10px;padding-top:10px;border-top:1px dashed var(--line);font-size:11.5px;color:var(--ink-3)">
              긴급 상황은 관제실 <b class="mono" style="color:var(--ink)">7110</b>으로 먼저 연락합니다.
            </div>
          </div>
        </div>
      </aside>
    </div>
  </div>`;
}

/* ---------- 구성원 ---------- */
function pageMember(id) {
  const m = mem(id);
  if (!m) return page404("구성원을 찾을 수 없습니다");
  const acts = m.activities.map(byId).filter(Boolean);
  const team = MEMBERS.filter(x => x.team === m.team && x.id !== m.id);
  return `<div class="page">
    <button class="backbtn" data-act="back">${icon("chev-l", "sm")}그룹소개</button>
    <div class="card mem-hero">
      <span class="av">${esc(m.name.slice(0, 1))}</span>
      <div style="flex:1;min-width:200px">
        <h2>${esc(m.name)}</h2>
        <div class="r">${esc(m.role)} · ${esc(m.team)}</div>
        <div class="m">${esc(m.bio)}</div>
        <div class="chips" style="margin-top:10px">${m.tags.map(t => `<span class="chip" style="min-height:26px;padding:3px 10px;font-size:11px;pointer-events:none">${esc(t)}</span>`).join("")}</div>
      </div>
      <div style="display:flex;gap:8px;flex-wrap:wrap">
        <a class="btn" href="#/access/list?q=${encodeURIComponent(m.name)}">${icon("search", "sm")}작성 문서</a>
        <button class="btn ghost" data-act="copy" data-to="#/about/member/${m.id}">${icon("paperclip", "sm")}링크</button>
      </div>
    </div>

    <div class="grid g-3" style="margin-top:14px">
      <div class="card">
        <div class="card-h">${icon("clock", "sm")}<h3>근무 정보</h3></div>
        <div class="card-b" style="padding-top:6px">
          <div class="kv" style="display:flex;justify-content:space-between;padding:9px 0;border-bottom:1px dashed var(--line);font-size:12px"><span style="color:var(--ink-3)">근무조</span><b>${esc(m.team)}</b></div>
          <div class="kv" style="display:flex;justify-content:space-between;padding:9px 0;border-bottom:1px dashed var(--line);font-size:12px"><span style="color:var(--ink-3)">근무 시간</span><b class="mono">${esc(m.shiftTime)}</b></div>
          <div class="kv" style="display:flex;justify-content:space-between;padding:9px 0;border-bottom:1px dashed var(--line);font-size:12px"><span style="color:var(--ink-3)">상시 위치</span><b>${esc(m.gate)}</b></div>
          <div class="kv" style="display:flex;justify-content:space-between;padding:9px 0;border-bottom:1px dashed var(--line);font-size:12px"><span style="color:var(--ink-3)">연락</span><b>${esc(m.tel)}</b></div>
          <div class="kv" style="display:flex;justify-content:space-between;padding:9px 0;font-size:12px"><span style="color:var(--ink-3)">입사</span><b class="mono">${esc(m.joined)}</b></div>
        </div>
      </div>
      <div class="card">
        <div class="card-h">${icon("checkc", "sm")}<h3>담당 업무</h3></div>
        <div class="card-b">
          ${m.duties.map((d, i) => `<div style="display:flex;gap:9px;align-items:flex-start;padding:6px 0;font-size:12.5px;color:var(--ink-2)">
            <span class="mono" style="color:var(--amber);font-size:11px;padding-top:1px">0${i + 1}</span><span>${esc(d)}</span></div>`).join("")}
        </div>
        <div class="card-f"><span>자격·이수</span><span>${m.certs.length}건</span></div>
        <div class="card-b" style="padding-top:0;display:flex;gap:5px;flex-wrap:wrap">${m.certs.map(c => badge(c, "info")).join("")}</div>
      </div>
      <div class="card">
        <div class="card-h">${icon("users", "sm")}<h3>같은 조</h3></div>
        <div class="card-b" style="padding-top:6px">
          ${team.length ? team.map(t => `<a class="rel" href="#/about/member/${t.id}"><div class="rt">${esc(t.name)} · ${esc(t.role)}</div><div class="rm">${esc(t.shiftTime)} · ${esc(t.tel)}</div></a>`).join("")
            : `<div style="font-size:12px;color:var(--ink-3)">같은 조에 다른 구성원이 없습니다.</div>`}
        </div>
      </div>
    </div>

    <div class="card" style="margin-top:14px">
      <div class="card-h">${icon("file", "sm")}<h3>최근 작성·관련 문서</h3><a class="more" href="#/access/list">전체 ${icon("chev", "sm")}</a></div>
      <div class="list">
        ${acts.map(p => `<a class="li" href="#/${p.kind === "report" ? "reports" : p.kind}/p/${p.id}">
          <span class="body"><span class="ttl">${esc(p.title)}</span>
            <span class="meta"><span>${esc(KIND[p.kind].label)}</span><span class="sep">·</span><span>${dateFull(p.date)}</span><span class="sep">·</span><span>${esc(p.cat)}</span></span></span>
          <span class="right"><span>${dateShort(p.date)}</span></span></a>`).join("")}
      </div>
    </div>
  </div>`;
}

function pageAbout() {
  const teams = ["관리", "주간조", "야간조", "관제"];
  return `<div class="page">
    <div class="cat-ov card">
      <div class="big">${icon("users")}</div>
      <div class="ov-t">
        <h3>휴먼TSS 시설보안그룹</h3>
        <p>기흥 A캠퍼스의 출입·순찰·관제를 담당하는 9명의 그룹입니다. 주간조·야간조 2교대로 24시간 운영하며, 관제실에서 전 게이트를 원격 지원합니다.</p>
      </div>
      <div class="stats">
        <div><b>${MEMBERS.length}</b><span>구성원</span></div>
        <div><b>2</b><span>교대 조</span></div>
        <div><b>${GATES.length}</b><span>게이트</span></div>
        <div><b>40</b><span>순찰 지점</span></div>
      </div>
    </div>

    ${teams.map(t => {
      const list = MEMBERS.filter(m => m.team === t);
      if (!list.length) return "";
      return `<div class="spread" style="margin:20px 0 10px">
        <h3 style="font-size:14px;font-weight:720;display:flex;align-items:center;gap:8px">${icon("users", "sm")}${t}
          <span style="font-size:11px;color:var(--ink-4);font-weight:500">${list.length}명</span></h3>
        <a class="sec-link" href="#/about/org">교대 체계 ${icon("chev", "sm")}</a>
      </div>
      <div class="grid g-4 keep2">
        ${list.map(m => `<a class="card hoverable mem" href="#/about/member/${m.id}">
          <span class="av">${esc(m.name.slice(0, 1))}</span>
          <b>${esc(m.name)}</b>
          <span class="role">${esc(m.role)}</span>
          <span class="meta">${esc(m.shiftTime)} · ${esc(m.tel)}</span>
          <span class="tags">${m.tags.map(x => `<span>${esc(x)}</span>`).join("")}</span>
        </a>`).join("")}
      </div>`;
    }).join("")}
  </div>`;
}

function pageOrg() {
  const row = (label, ids) => `<div style="display:flex;gap:10px;justify-content:center;flex-wrap:wrap">${ids.map(id => {
    const m = mem(id); return `<a class="card hoverable" href="#/about/member/${id}" style="padding:11px 16px;min-width:132px;text-align:center">
      <b style="display:block;font-size:13px">${esc(m.name)}</b><span style="font-size:10.5px;color:var(--ink-3)">${esc(m.role)}</span></a>`;
  }).join("")}</div>`;
  return `<div class="page">
    <button class="backbtn" data-act="back">${icon("chev-l", "sm")}그룹소개</button>
    <div class="pagehead"><div class="grow"><div class="eyebrow">${icon("users", "sm")}조직</div>
      <h2 class="ptitle">조직·교대 체계</h2><p class="desc">주간조·야간조 2교대 24시간 운영. 관제실이 전 게이트를 상시 지원합니다.</p></div></div>

    <div class="card" style="padding:22px">
      <div style="text-align:center;margin-bottom:18px">
        <a class="card" href="#/about/member/m2" style="display:inline-block;padding:12px 26px;border-color:var(--amber-line);background:var(--amber-soft)">
          <b style="font-size:14px;color:var(--amber)">김도현 · 그룹장</b><br><span style="font-size:10.5px;color:var(--ink-3)">총괄 · 결재</span></a>
      </div>
      <div style="width:1px;height:22px;background:var(--line-2);margin:0 auto"></div>
      <div style="text-align:center;margin:10px 0 16px">${row("관리", ["m3"])}</div>
      <div class="grid g-3" style="margin-top:8px">
        <div style="text-align:center">
          <div style="font-size:11px;color:var(--ink-3);margin-bottom:8px">주간조 07:00–19:00</div>
          <div style="display:flex;gap:8px;justify-content:center;flex-wrap:wrap">${["m5", "m1", "m6", "m7"].map(id => {
            const m = mem(id); return `<a class="card hoverable" href="#/about/member/${id}" style="padding:9px 12px;min-width:96px"><b style="font-size:12.5px;display:block">${esc(m.name)}</b><span style="font-size:10px;color:var(--ink-3)">${esc(m.role)}</span></a>`;
          }).join("")}</div>
        </div>
        <div style="text-align:center">
          <div style="font-size:11px;color:var(--ink-3);margin-bottom:8px">야간조 19:00–07:00</div>
          <div style="display:flex;gap:8px;justify-content:center;flex-wrap:wrap">${["m8", "m9"].map(id => {
            const m = mem(id); return `<a class="card hoverable" href="#/about/member/${id}" style="padding:9px 12px;min-width:96px"><b style="font-size:12.5px;display:block">${esc(m.name)}</b><span style="font-size:10px;color:var(--ink-3)">${esc(m.role)}</span></a>`;
          }).join("")}</div>
        </div>
        <div style="text-align:center">
          <div style="font-size:11px;color:var(--ink-3);margin-bottom:8px">관제실 24시간</div>
          <div style="display:flex;gap:8px;justify-content:center;flex-wrap:wrap">${["m4"].map(id => {
            const m = mem(id); return `<a class="card hoverable" href="#/about/member/${id}" style="padding:9px 12px;min-width:96px"><b style="font-size:12.5px;display:block">${esc(m.name)}</b><span style="font-size:10px;color:var(--ink-3)">${esc(m.role)}</span></a>`;
          }).join("")}</div>
        </div>
      </div>
    </div>

    <div class="card" style="margin-top:14px">
      <div class="card-h">${icon("clock", "sm")}<h3>교대 시간표</h3></div>
      <div class="tw"><table class="tb">
        <thead><tr><th>구분</th><th>시간</th><th>인원</th><th>주요 업무</th><th>인수인계</th></tr></thead>
        <tbody>
          <tr><td><b>주간조</b></td><td class="mono">07:00 – 19:00</td><td class="num">6</td><td>검색대·방문객·주간 순찰</td><td class="mono">19:00</td></tr>
          <tr><td><b>야간조</b></td><td class="mono">19:00 – 07:00</td><td class="num">5</td><td>야간 순찰·비상 대응</td><td class="mono">07:00</td></tr>
          <tr><td><b>관제</b></td><td class="mono">24시간</td><td class="num">2</td><td>CCTV·출입 기록·원격 지원</td><td class="mono">09:00</td></tr>
          <tr><td><b>안전관리</b></td><td class="mono">08:30 – 18:00</td><td class="num">1</td><td>위험성평가·교육</td><td>-</td></tr>
        </tbody></table></div>
    </div>
  </div>`;
}

/* ---------- 글쓰기 / 수정 (관리자 · 최고관리자) ---------- */
function pageCompose(segs, q) {
  const editId = (q && q.get("edit")) || "";
  const existing = editId ? byId(editId) : null;
  if (editId && !existing) return page404("수정할 문서를 찾을 수 없습니다");
  if (!isAdmin()) {
    return `<div class="page"><div class="card empty" style="padding:70px 20px">
      ${icon("lock")}<b>권한이 없습니다</b>
      <span>문서 작성·수정은 관리자와 최고관리자만 할 수 있습니다.</span>
      <div style="margin-top:16px"><a class="btn solid" href="#/">대시보드로</a></div>
    </div></div>`;
  }
  const wantKind = q && q.get("kind");
  const kind = existing ? existing.kind : (KIND[wantKind] ? wantKind : "notice");
  const kd = KIND[kind];
  const cats = Array.from(new Set(POSTS.filter(p => p.kind === kind).map(p => p.cat))).filter(Boolean);
  const v = (k, d = "") => existing && existing[k] !== undefined && existing[k] !== null ? existing[k] : d;
  const state = existing ? (existing.postState || "published") : "published";
  return `<div class="page">
    <button class="backbtn" data-act="back">${icon("chev-l", "sm")}${existing ? "문서로 돌아가기" : esc(kd.label)}</button>
    <div class="pagehead">
      <div class="grow">
        <div class="eyebrow">${icon(existing ? "file" : "plus", "sm")}${existing ? "문서 수정" : "새 문서 작성"}</div>
        <h2 class="ptitle">${existing ? "문서 수정" : esc(kd.label) + " 글쓰기"}</h2>
        <p class="desc">저장하면 서버 데이터베이스에 기록되어, 다른 PC에서 로그인해도 같은 글이 보입니다.</p>
      </div>
    </div>
    <form class="card" id="composeForm" data-edit="${esc(editId)}" style="padding:18px" novalidate>
      <div class="field-row">
        <div class="field">
          <label for="compKind">카테고리</label>
          <select class="select" id="compKind" ${existing ? "disabled" : ""} style="width:100%;height:42px">
            ${KIND_ORDER.map(k => `<option value="${k}" ${k === kind ? "selected" : ""}>${esc(KIND[k].label)}</option>`).join("")}
          </select>
        </div>
        <div class="field">
          <label for="compCat">분류</label>
          <input class="input" id="compCat" list="compCatList" placeholder="예: 운영, 점검, 교육" value="${esc(v("cat", ""))}" style="padding-left:13px" maxlength="40">
          <datalist id="compCatList">${cats.map(c => `<option value="${esc(c)}"></option>`).join("")}</datalist>
        </div>
        <div class="field">
          <label for="compState">게시 상태</label>
          <select class="select" id="compState" style="width:100%;height:42px">
            <option value="published" ${state === "published" ? "selected" : ""}>발행</option>
            <option value="draft" ${state === "draft" ? "selected" : ""}>임시 저장</option>
          </select>
        </div>
      </div>
      <div class="field">
        <label for="compTitle">제목</label>
        <input class="input" id="compTitle" maxlength="200" placeholder="제목을 입력하세요" value="${esc(v("title", ""))}" style="padding-left:13px">
      </div>
      <div class="field">
        <label for="compSummary">요약</label>
        <input class="input" id="compSummary" maxlength="300" placeholder="목록에 표시할 한두 줄 요약 (비우면 본문에서 자동 생성)" value="${esc(v("summary", ""))}" style="padding-left:13px">
      </div>
      <div class="field">
        <label for="compBody">본문</label>
        <textarea class="input" id="compBody" rows="12" placeholder="본문을 입력하세요. ## 소제목, - 목록, > 안내문, **굵게** 표기를 그대로 쓸 수 있습니다." style="padding-left:13px">${esc(v("body", ""))}</textarea>
        <div class="hint">## 소제목 · - 목록 · &gt; 강조상자 · **굵게**</div>
      </div>
      <div class="field-row">
        <div class="field">
          <label for="compTags">태그</label>
          <input class="input" id="compTags" placeholder="쉼표로 구분 (예: 연말, 출입통제)" value="${esc((v("tags", []) || []).join(", "))}" style="padding-left:13px">
        </div>
        <div class="field">
          <label for="compFiles">첨부 파일</label>
          <input id="compFiles" type="file" multiple accept=".pdf,.hwp,.hwpx,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.csv,.txt,.zip,.jpg,.jpeg,.png,.gif,.webp,.heic,.heif" style="padding:9px 0;font-size:12.5px;color:var(--ink-2)">
          <div class="hint">파일당 ${typeof MAX_UPLOAD_MB !== "undefined" ? MAX_UPLOAD_MB : 10}MB 이하 · pdf, hwp, docx, xlsx, jpg, png, zip 등</div>
        </div>
      </div>
      <div class="field">
        <label class="check" style="font-size:12.5px"><input type="checkbox" id="compPinned" ${existing && existing.pinned ? "checked" : ""}><span class="box"><svg viewBox="0 0 24 24" fill="none"><path d="M5 12.5l4.6 4.6L19 7"/></svg></span>중요 문서로 상단 고정</label>
      </div>
      <div class="compose-err" id="compErr"></div>
      <div class="comp-actions">
        <button class="btn ghost" type="button" data-act="back">취소</button>
        <button class="btn solid" id="compSubmit" type="submit">${existing ? "수정 저장" : "게시하기"}</button>
      </div>
    </form>
  </div>`;
}
