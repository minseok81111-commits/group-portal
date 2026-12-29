
/* 준비 중인 게시판(근무·교대, 출입·순찰)의 글은 눌러도 열리지 않는다. 검색과 관련 문서에도 내놓지 않는다. */
const postOpen = p => !soonInfo([KIND[p.kind].route, "p", p.id]);
/* 비공개 글은 관리자 목록에만 보인다. 모두가 보는 글로 오해하지 않게 어디서나 표시한다. */
const draftTag = p => p.postState === "draft" ? badge("비공개", "warn", true) : "";
/* 사람 한 줄 — 구성원 소개 화면은 준비 중이므로 링크 없이 직책, 조, 내선을 그 자리에 다 적는다. */
const personRowHtml = (m, term) => `<div class="ct-row"><span class="ct-av" aria-hidden="true">${esc(m.name.slice(0, 1))}</span>
  <span class="ct-b"><b>${hl(m.name, term)}</b><span>${hl(m.role, term)}</span></span><span class="ct-r">${esc(m.team)}<br>${esc(m.tel)}</span></div>`;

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
    <button class="backbtn" type="button" data-act="go" data-to="${kind === "report" ? "#/reports" : "#/board"}">${icon("chev-l", "sm")}${kind === "report" ? "보고서·통계" : "공지·인수인계"}</button>
    <div class="pagehead compact">
      <div class="grow">
        <h2 class="ptitle">${esc(kd.label)}</h2>
        <p class="desc" id="listDesc">제목, 요약, 본문, 작성자로 찾을 수 있습니다.</p>
      </div>
      ${isAdmin() ? `<div class="tools"><a class="btn solid sm" href="#/write?kind=${kind}">${icon("plus", "sm")}글쓰기</a></div>` : ""}
    </div>

    <div class="card">
      <div class="filterbar">
        <div class="list-find">
          <div class="finput">${icon("search", "sm")}<input id="listSearch" type="search" placeholder="목록에서 찾기" aria-label="목록에서 찾기" autocomplete="off"></div>
          <select class="select" id="listSort" aria-label="정렬">
            <option value="latest">최신순</option>
            <option value="views">조회순</option>
            <option value="title">제목순</option>
          </select>
        </div>
        <div class="chips" id="catChips">
          <button class="chip on" data-act="cat" data-cat="">전체 <span class="n">${counts(kind)}</span></button>
          ${cats.map(c => `<button class="chip" data-act="cat" data-cat="${esc(c.cat)}">${esc(c.cat)} <span class="n">${c.n}</span></button>`).join("")}
          <button class="chip" data-act="cat" data-cat="__pin">중요 <span class="n">${POSTS.filter(p => p.kind === kind && p.pinned).length}</span></button>
        </div>
      </div>
      <div class="list-cnt" id="listCount"></div>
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

  cnt.innerHTML = `${LIST.q ? `<b>'${esc(LIST.q)}'</b> 검색 결과 ` : ""}<b>${all.length}</b>건${pages > 1 ? ` 가운데 ${start + 1}~${start + rows.length}번째` : ""}`;

  if (!rows.length) {
    body.innerHTML = `<div class="empty">${icon("search")}<b>조건에 맞는 문서가 없습니다</b><span>검색어를 줄이거나 다른 분류를 선택해 보세요.</span></div>`;
    pager.innerHTML = "";
    return;
  }

  body.innerHTML = `<div class="list">${rows.map(p => {
    const a = mem(p.author), nf = (p.files || []).length, admin = kind === "notice" && isAdmin();
    const read = kind === "notice" ? `<span class="nr-stat">${icon("checkc", "sm")}${noticeReadText(p.id)}</span>` : "";
    const inner = `<span class="body">
          <span class="ttl">${p.pinned ? badge("중요", "pin") : ""}${draftTag(p)}${esc(p.title)}${p.state ? " " + badge(p.status || "", statusTone(p)) : ""}</span>
          <span class="sum">${esc(p.summary)}</span>
          <span class="meta">${[esc(a ? a.name : "운영"), esc(p.cat), `조회 ${p.views}`, nf ? `첨부 ${nf}개` : ""].filter(Boolean).map(x => `<span>${x}</span>`).join("")}${read}</span>
        </span>
        <span class="right">${dateShort(p.date)}</span>`;
    if (admin) {
      return `<div class="li nr-row">
          <a class="li-a" href="#/${route}/p/${p.id}">${inner}</a>
          <span class="nr-act">${read}<button type="button" class="btn ghost sm nr-btn" data-act="noticeReads" data-id="${esc(p.id)}">${icon("eye", "sm")}읽음 현황</button></span>
        </div>`;
    }
    return `<a class="li" href="#/${route}/p/${p.id}">${inner}</a>`;
  }).join("")}</div>`;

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
  const related = (p.related || []).map(byId).filter(x => x && postOpen(x));
  const relMembers = (p.related || []).map(mem).filter(Boolean);
  const kindOf = x => x.kind === "report" ? "reports" : x.kind;
  const photoFiles = (p.files || []).filter(isImageAttachment);

  // 작성자·날짜·조회·읽음·첨부는 제목 아래에 이미 있으므로 여기서는 되풀이하지 않는다.
  const metaVals = [
    ...(kind === "report" && p.period ? [["보고 기간", esc(p.period)]] : []),
    ["분류", esc(p.cat)],
    ...(kind === "access" ? [["발생", esc(p.at || "-")], ["장소", esc(p.place || "-")]] : []),
    ...(p.status ? [["상태", badge(p.status, statusTone(p))]] : []),
    ["문서 번호", esc(p.id.toUpperCase())]
  ];

  return `<div class="page">
    <button class="backbtn" type="button" data-act="go" data-to="#/${route}">${icon("chev-l", "sm")}${esc(kd.label)}</button>
    <div class="detail-grid">
      <div>
        <article class="card article">
          <div class="a-head">
            <div class="row" style="gap:6px">
              ${badge(kd.label, "neutral", true)}${draftTag(p)}
              ${kind === "safety"
                ? `<span class="sf-cat ${safetyCatMeta(p.cat).tone}">${icon(safetyCatMeta(p.cat).ic, "sm")}${esc(p.cat || "일반")}</span>${p.pinned ? `<span class="sf-pin">${icon("pin", "sm")}필독</span>` : ""}`
                : (p.pinned ? badge("중요", "pin") : badge(p.cat, "info", true))}
              ${p.state ? badge(p.status || "", statusTone(p)) : ""}
            </div>
            <h1>${esc(p.title)}</h1>
            <div class="a-meta">
              <span class="au"><span class="av">${esc((a ? a.name : "운").slice(0, 1))}</span>${esc(a ? a.name : "운영")} <span style="color:var(--ink-4);font-weight:500">· ${esc(a ? a.role : "")}</span></span>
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
            <h5 style="font-size:var(--fs-xs);color:var(--ink-3);font-weight:650;margin-bottom:14px;display:flex;align-items:center;gap:6px">${icon("cal", "sm")}추진 일정 (2026.10 – 2027.01)</h5>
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
            <a class="btn ghost" href="${kind === "safety" ? "#/safety" : `#/${route}/list`}">${icon("list", "sm")}목록으로</a>
            <button class="btn ghost" data-act="copy" data-to="#/${route}/p/${p.id}">${icon("paperclip", "sm")}링크 복사</button>
            <button class="btn ghost" data-act="print">${icon("print", "sm")}인쇄</button>
            ${kind === "notice" && isAdmin() ? `<button class="btn ghost" type="button" data-act="noticeReads" data-id="${esc(p.id)}">${icon("eye", "sm")}읽음 현황</button>` : ""}
            ${isAdmin() ? `<a class="btn ghost" href="#/write?edit=${p.id}">${icon("file", "sm")}수정</a>
              <button class="btn ghost" data-act="del" data-id="${p.id}" data-title="${esc(p.title)}" data-route="${route}" style="color:var(--bad)">${icon("x", "sm")}삭제</button>` : ""}
          </div>
        </article>

        <div class="prevnext">
          ${newer ? `<a class="pn" href="#/${route}/p/${newer.id}"><div class="k">${icon("up", "sm")}더 최근 글</div><div class="t">${esc(newer.title)}</div></a>`
                  : `<div class="pn" style="opacity:.45"><div class="k">${icon("up", "sm")}더 최근 글</div><div class="t">가장 최근 글입니다</div></div>`}
          ${older ? `<a class="pn next" href="#/${route}/p/${older.id}"><div class="k">더 지난 글${icon("down", "sm")}</div><div class="t">${esc(older.title)}</div></a>`
                  : `<div class="pn next" style="opacity:.45"><div class="k">더 지난 글${icon("down", "sm")}</div><div class="t">가장 오래된 글입니다</div></div>`}
        </div>
      </div>

      <aside>
        <div class="card side-card">
          <div class="card-h">${icon("info", "sm")}<h3>문서 정보</h3></div>
          <div class="card-b" style="padding-top:6px">
            ${metaVals.map(([k, v]) => `<div class="kv"><span class="k">${esc(k)}</span><span class="v">${v}</span></div>`).join("")}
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
            ${relMembers.map(r => personRowHtml(r)).join("")}
          </div>
        </div>` : ""}

        <div class="card" style="margin-top:12px">
          <div class="card-h">${icon("users", "sm")}<h3>담당·문의</h3></div>
          <div class="card-b">
            ${personRowHtml(a || { name: "운영", role: "", team: "", tel: "" })}
            <p class="ct-note">긴급 상황은 관제실 <b>7110</b>으로 먼저 연락합니다.</p>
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
        <div class="chips" style="margin-top:10px">${m.tags.map(t => `<span class="chip" style="min-height:26px;padding:3px 10px;font-size:var(--fs-2xs);pointer-events:none">${esc(t)}</span>`).join("")}</div>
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
          <div class="kv" style="display:flex;justify-content:space-between;padding:9px 0;border-bottom:1px dashed var(--line);font-size:var(--fs-xs)"><span style="color:var(--ink-3)">근무조</span><b>${esc(m.team)}</b></div>
          <div class="kv" style="display:flex;justify-content:space-between;padding:9px 0;border-bottom:1px dashed var(--line);font-size:var(--fs-xs)"><span style="color:var(--ink-3)">근무 시간</span><b class="mono">${esc(m.shiftTime)}</b></div>
          <div class="kv" style="display:flex;justify-content:space-between;padding:9px 0;border-bottom:1px dashed var(--line);font-size:var(--fs-xs)"><span style="color:var(--ink-3)">상시 위치</span><b>${esc(m.gate)}</b></div>
          <div class="kv" style="display:flex;justify-content:space-between;padding:9px 0;border-bottom:1px dashed var(--line);font-size:var(--fs-xs)"><span style="color:var(--ink-3)">연락</span><b>${esc(m.tel)}</b></div>
          <div class="kv" style="display:flex;justify-content:space-between;padding:9px 0;font-size:var(--fs-xs)"><span style="color:var(--ink-3)">입사</span><b class="mono">${esc(m.joined)}</b></div>
        </div>
      </div>
      <div class="card">
        <div class="card-h">${icon("checkc", "sm")}<h3>담당 업무</h3></div>
        <div class="card-b">
          ${m.duties.map((d, i) => `<div style="display:flex;gap:9px;align-items:flex-start;padding:6px 0;font-size:var(--fs-xs);color:var(--ink-2)">
            <span class="mono" style="color:var(--amber);font-size:var(--fs-2xs);padding-top:1px">0${i + 1}</span><span>${esc(d)}</span></div>`).join("")}
        </div>
        <div class="card-f"><span>자격·이수</span><span>${m.certs.length}건</span></div>
        <div class="card-b" style="padding-top:0;display:flex;gap:5px;flex-wrap:wrap">${m.certs.map(c => badge(c, "info")).join("")}</div>
      </div>
      <div class="card">
        <div class="card-h">${icon("users", "sm")}<h3>같은 조</h3></div>
        <div class="card-b" style="padding-top:6px">
          ${team.length ? team.map(t => `<a class="rel" href="#/about/member/${t.id}"><div class="rt">${esc(t.name)} · ${esc(t.role)}</div><div class="rm">${esc(t.shiftTime)} · ${esc(t.tel)}</div></a>`).join("")
            : `<div style="font-size:var(--fs-xs);color:var(--ink-3)">같은 조에 다른 구성원이 없습니다.</div>`}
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

/* ---------- 글쓰기 / 수정 (관리자 · 최고관리자) ---------- */
/* 글 모양 단추 — 본문은 줄 머리 기호(## · - · >)와 **굵게** 로 저장되지만, 쓰는 사람은 기호를 몰라도 된다. */
const COMP_FMT = [{ k: "h", t: "소제목", m: "## " }, { k: "li", t: "목록", m: "- " }, { k: "note", t: "강조 상자", m: "> " }, { k: "b", t: "굵게" }];
/* 고른 범위(a~b)에 모양을 넣는다. 이미 그 모양이면 뺀다. 바꿀 구간(s~e)과 새 글, 바꾼 뒤 고를 범위를 돌려준다. */
function compFormatText(v, a, b, k) {
  const HEAD = /^(## |- |> |\d+\. )/;
  if (k === "b") {
    if (a === b) return { s: a, e: a, text: "**굵게 쓸 말**", a: a + 2, b: a + 8 };
    const parts = v.slice(a, b).split("\n").map(l => { const m = l.match(/^(\s*(?:## |- |> |\d+\. )?)(.*?)(\s*)$/); return m && m[2] ? m : l; });
    const on = parts.every(m => typeof m === "string" || /^\*\*.+\*\*$/.test(m[2]));
    const text = parts.map(m => typeof m === "string" ? m : m[1] + (on ? m[2].slice(2, -2) : "**" + m[2].replace(/\*\*/g, "") + "**") + m[3]).join("\n");
    return { s: a, e: b, text, a, b: a + text.length };
  }
  const mark = COMP_FMT.find(f => f.k === k).m, s = v.lastIndexOf("\n", a - 1) + 1;
  let e = v.indexOf("\n", b); if (e < 0) e = v.length;
  const lines = v.slice(s, e).split("\n"), some = lines.some(l => l.trim()), on = some && lines.every(l => !l.trim() || l.startsWith(mark));
  const text = lines.map(l => !l.trim() && some ? l : (on ? "" : mark) + l.replace(HEAD, "")).join("\n");
  return { s, e, text, a: s + text.length, b: s + text.length };
}
function compFormat(k) {
  const t = $("#compBody"); if (!t) return;
  const r = compFormatText(t.value, t.selectionStart, t.selectionEnd, k);
  t.focus(); t.setSelectionRange(r.s, r.e);
  // insertText 로 넣으면 되돌리기(Ctrl+Z)가 된다. 지원하지 않는 브라우저에서만 직접 바꾼다.
  let ok = false; try { ok = document.execCommand("insertText", false, r.text); } catch (e) {}
  if (!ok) t.setRangeText(r.text, r.s, r.e, "end");
  t.setSelectionRange(r.a, r.b);
  draftTouchFrom(t);
}
function compPreview() {
  const box = $("#compPreview"), t = $("#compBody"), btn = $(".comp-prev-btn"); if (!box || !t || !btn) return;
  const on = box.hidden, body = t.value.trim();
  if (on) box.innerHTML = `<h3>${esc($("#compTitle").value.trim() || "제목 없음")}</h3><div class="prose">${body ? proseHtml(body) : "<p>본문을 쓰면 여기에 보입니다.</p>"}</div>`;
  box.hidden = !on; t.hidden = on;
  btn.setAttribute("aria-pressed", on ? "true" : "false"); btn.querySelector("span").textContent = on ? "이어서 쓰기" : "미리보기";
  $$("[data-act=compFmt]").forEach(x => { x.disabled = on; });
  if (!on) t.focus();
}
function pageCompose(segs, q) {
  const editId = (q && q.get("edit")) || "";
  const existing = editId ? byId(editId) : null;
  if (editId && !existing) return page404("수정할 문서를 찾을 수 없습니다");
  if (!isAdmin()) {
    return `<div class="page"><div class="card empty" style="padding:70px 20px">
      ${icon("lock")}<b>권한이 없습니다</b>
      <span>문서 작성·수정은 관리자와 최고관리자만 할 수 있습니다.</span>
      <div style="margin-top:16px"><a class="btn solid" href="#/">홈으로</a></div>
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
        <h2 class="ptitle">${existing ? "문서 수정" : esc(kd.label) + " 글쓰기"}</h2>
        <p class="desc">게시하면 모든 직원이 휴대폰과 PC에서 바로 볼 수 있습니다.</p>
      </div>
    </div>
    ${existing ? "" : draftBarHtml("post")}
    <form class="card" id="composeForm" data-edit="${esc(editId)}" novalidate>
      <div class="field-row">
        <div class="field">
          <label for="compKind">게시판</label>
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
            <option value="published" ${state === "published" ? "selected" : ""}>게시</option>
            <option value="draft" ${state === "draft" ? "selected" : ""}>비공개 (관리자만 봄)</option>
          </select>
        </div>
      </div>
      <div class="field">
        <label for="compTitle">제목</label>
        <input class="input" id="compTitle" maxlength="200" placeholder="제목을 입력하세요" value="${esc(v("title", ""))}" style="padding-left:13px">
      </div>
      <div class="field">
        <label for="compSummary">요약</label>
        <input class="input" id="compSummary" maxlength="300" placeholder="비우면 본문에서 자동으로 만듭니다" value="${esc(v("summary", ""))}" style="padding-left:13px">
      </div>
      <div class="field">
        <div class="comp-lb"><label for="compBody">본문</label>
          <button type="button" class="btn ghost sm comp-prev-btn" data-act="compPreview" aria-pressed="false" aria-controls="compPreview">${icon("eye", "sm")}<span>미리보기</span></button></div>
        <div class="comp-fmt" role="toolbar" aria-label="글 모양">${COMP_FMT.map(f => `<button type="button" class="btn ghost sm" data-act="compFmt" data-k="${f.k}">${f.t}</button>`).join("")}</div>
        <textarea class="input" id="compBody" rows="12" placeholder="본문을 입력하세요" style="padding-left:13px">${esc(v("body", ""))}</textarea>
        <div class="comp-view" id="compPreview" hidden></div>
      </div>
      <div class="field-row">
        <div class="field">
          <label for="compTags">태그</label>
          <input class="input" id="compTags" placeholder="쉼표로 구분 (예: 연말, 출입통제)" value="${esc((v("tags", []) || []).join(", "))}" style="padding-left:13px">
        </div>
        <div class="field">
          <label for="compFiles">첨부 파일</label>
          <input id="compFiles" type="file" multiple accept=".pdf,.hwp,.hwpx,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.csv,.txt,.zip,.jpg,.jpeg,.png,.gif,.webp,.heic,.heif" style="padding:9px 0;font-size:var(--fs-xs);color:var(--ink-2)">
          <div class="hint">파일당 ${typeof MAX_UPLOAD_MB !== "undefined" ? MAX_UPLOAD_MB : 10}MB 이하 · pdf, hwp, docx, xlsx, jpg, png, zip 등</div>
        </div>
      </div>
      <div class="field">
        <label class="check" style="font-size:var(--fs-xs)"><input type="checkbox" id="compPinned" ${existing && existing.pinned ? "checked" : ""}><span class="box"><svg viewBox="0 0 24 24" fill="none"><path d="M5 12.5l4.6 4.6L19 7"/></svg></span>중요 문서로 상단 고정</label>
      </div>
      <div class="compose-err" id="compErr"></div>
      <div class="comp-actions">
        <button class="btn ghost" type="button" data-act="back">취소</button>
        <button class="btn solid" id="compSubmit" type="submit">${existing ? "수정 저장" : "게시하기"}</button>
      </div>
    </form>
  </div>`;
}
