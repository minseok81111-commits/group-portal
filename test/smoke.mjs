// 기존 데모의 DOM 셰임(가상 document/localStorage) 테스트를 서버 버전 화면(public/index.html)에 적용한다.
// 데이터는 실제 서버의 /api/bootstrap 응답(JSON 파일)을 주입해 렌더링한다.
// 사용법: node test/smoke.mjs <bootstrap.json>     (npm test 가 자동으로 만들어 넘김)
import fs from "node:fs";
import vm from "node:vm";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const htmlPath = path.resolve(here, "../public/index.html");
const bootPath = process.argv[2] ? path.resolve(process.argv[2]) : path.resolve(here, "fixture-bootstrap.json");
if (!fs.existsSync(bootPath)) {
  console.error(`bootstrap JSON 이 없습니다: ${bootPath}\n  npm test 를 쓰거나, 서버에서 /api/bootstrap 응답을 받아 파일로 넘기세요.`);
  process.exit(2);
}
const fixture = JSON.parse(fs.readFileSync(bootPath, "utf8"));
const html = fs.readFileSync(htmlPath, "utf8");
const blocks = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]);
if (blocks.length !== 2) throw new Error("expected 2 script blocks, got " + blocks.length);

/* ---------- tiny DOM shim (기존 smoke.mjs 와 동일한 방식) ---------- */
class El {
  constructor(tag = "div") {
    this.tagName = String(tag).toUpperCase();
    this._html = ""; this.textContent = ""; this.value = ""; this.type = "text";
    this.hidden = false; this.disabled = false; this.dataset = {}; this.attributes = {};
    this.style = new Proxy({}, { set: (t, k, v) => { t[k] = v; return true; }, get: (t, k) => t[k] ?? "" });
    this.classList = {
      _s: new Set(),
      add: (...c) => c.forEach(x => this.classList._s.add(x)),
      remove: (...c) => c.forEach(x => this.classList._s.delete(x)),
      contains: c => this.classList._s.has(c),
      toggle: (c, f) => { const on = f ?? !this.classList._s.has(c); on ? this.classList._s.add(c) : this.classList._s.delete(c); return on; }
    };
    this.clientWidth = 390; this.clientHeight = 780;
  }
  set innerHTML(v) { this._html = String(v); }
  get innerHTML() { return this._html; }
  addEventListener() {} removeEventListener() {} dispatchEvent() {}
  appendChild(c) { return c; } replaceWith() {} remove() {}
  focus() {} blur() {} scrollIntoView() {} scrollTo() {}
  closest() { return null; }
  querySelector() { return null; } querySelectorAll() { return []; }
  setAttribute(k, v) { this.attributes[k] = v; } getAttribute(k) { return this.attributes[k] ?? null; }
  removeAttribute(k) { delete this.attributes[k]; }
  requestSubmit() { this.submitted = true; }
  getBoundingClientRect() { return { width: 390, height: 100, top: 0, left: 0 }; }
  getContext() { return ctx2d; }
}
const ctx2d = new Proxy({}, { get: (t, k) => {
  if (k === "createLinearGradient" || k === "createRadialGradient") return () => ({ addColorStop() {} });
  if (k === "canvas") return new El("canvas");
  return () => {};
} });

const memo = new Map();
const store = new Map();
const location = { hash: "#/login", origin: "http://x", pathname: "/index.html", hostname: "x" };
const sandbox = {};
Object.assign(sandbox, {
  console,
  document: {
    documentElement: new El("html"),
    body: new El("body"),
    title: "",
    hidden: false,
    createElement: t => new El(t),
    getElementById: id => { const k = "#" + id; if (!memo.has(k)) memo.set(k, new El("div")); return memo.get(k); },
    querySelector: sel => { if (!memo.has(sel)) memo.set(sel, new El("div")); return memo.get(sel); },
    querySelectorAll: () => [],
    addEventListener() {}, removeEventListener() {}
  },
  localStorage: {
    getItem: k => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: k => store.delete(k)
  },
  location,
  history: { length: 2, back() {}, replaceState() {}, pushState() {} },
  navigator: { clipboard: null },
  matchMedia: () => ({ matches: false }),
  devicePixelRatio: 2,
  requestAnimationFrame: () => 0,
  cancelAnimationFrame: () => {},
  setTimeout: (fn) => 0,
  clearTimeout: () => {},
  setInterval: () => 0,
  clearInterval: () => {},
  innerWidth: 390,
  innerHeight: 844,
  scrollTo: () => {},
  URLSearchParams, URL, Math, Date, JSON, RegExp,
  // 실제 서버 대신 응답이 오지 않는 fetch (부팅 시 /api/me 자동 확인이 테스트를 방해하지 않도록)
  fetch: () => new Promise(() => {})
});
sandbox.window = sandbox;
sandbox.globalThis = sandbox;
sandbox.window.addEventListener = () => {};
sandbox.window.confirm = () => true;
vm.createContext(sandbox);

// 1주차(다음 주) 근무표는 서버 /api/shifts?week=1 응답 모양을 흉내 내어 채운다.
const week1 = JSON.parse(JSON.stringify(fixture.shifts));
week1.week = 1;
week1.days = week1.days.map(d => {
  const t = new Date(d.iso + "T00:00:00Z"); t.setUTCDate(t.getUTCDate() + 7);
  return { iso: t.toISOString().slice(0, 10), w: "일월화수목금토"[t.getUTCDay()], m: t.getUTCMonth() + 1, d: t.getUTCDate() };
});
week1.members.forEach(m => { m.codes = m.codes.map((_, i) => m.codes[(i + 3) % 7]); });
sandbox.__fixture = fixture;
sandbox.__week1 = week1;

vm.runInContext(blocks[0], sandbox, { filename: "data.js" });
vm.runInContext(blocks[1], sandbox, { filename: "app.js" });

// 서버에서 받아온 데이터를 주입하고 로그인 상태로 만든다(실제로는 boot() 의 /api/me + /api/bootstrap).
vm.runInContext(`
  applyBootstrap(__fixture);
  SHIFT_CACHE[1] = __week1;
  state.authed = true;
  state.booting = false;   // boot() 의 /api/me 대기는 셰임에서 끝나지 않으므로 첫 진입 스플래시 상태를 직접 해제한다.
  // 기존 화면 렌더 검증은 '이미 개인정보 동의를 마친 계정'을 기준으로 한다.
  // (첫 로그인 동의 게이트는 아래에서 따로 검증한다.)
  if (AUTH.user) AUTH.user.privacyAgreed = true;
`, sandbox);

const view = sandbox.document.querySelector("#view");
const nav = sandbox.document.querySelector("#nav");
const crumb = sandbox.document.querySelector("#crumb");
const listBody = sandbox.document.querySelector("#listBody");
const pagerEl = sandbox.document.querySelector("#pager");

const routes = [
  "#/", "#/notice", "#/notice/list", "#/notice/list?cat=운영", "#/notice/list?pin=1&page=2",
  "#/notice/p/n01", "#/notice/p/n02", "#/notice/p/n14",
  "#/shift", "#/shift/list", "#/shift/p/s01", "#/shift/table",
  "#/access", "#/access/list?cat=순찰", "#/access/p/a01", "#/access/p/a10",
  "#/safety", "#/safety/list", "#/safety/p/f01", "#/safety/p/f18",
  "#/reports", "#/reports/list", "#/reports/p/r01", "#/reports/p/r08",
  "#/about", "#/about/member/m1", "#/about/member/m8", "#/about/org",
  "#/write?kind=notice", "#/write?edit=n01",
  "#/live", "#/live?x=1", "#/patrol", "#/issues", "#/handover", "#/menu", "#/board", "#/gates", "#/me", "#/tbm", "#/admin/users", "#/admin/overview",
  "#/proposals", "#/proposals/p/1", "#/risk-voice", "#/risk-voice?patrol=1", "#/risk-voice/p/1", "#/keeper", "#/keeper/p/1",
  "#/proposals?tab=write", "#/risk-voice?tab=write", "#/keeper?tab=write", "#/proposals?tab=list", "#/risk-voice?tab=list", "#/keeper?tab=list",
  "#/inbox", "#/inbox?tab=alerts", "#/inbox?tab=mine", "#/duties", "#/duties?tab=month", "#/duties/new", "#/duties/p/1",
  "#/search?q=검색대", "#/search?q=없는말", "#/search", "#/nope"
];

let fail = 0;
let routeOk = 0;
// 시안·데모 메뉴(준비 중으로 전환한 라우트) — 가짜 샘플 목록 대신 '준비 중입니다' 화면을 보여 줘야 한다.
// 안전자료실(#/safety)·조직도(#/about/org)·회사 소개(#/about)·보고서·통계(#/reports)는 실제 동작 화면이 되었다(준비 중 8곳→7곳→6곳→5곳→4곳).
// 미구현 하위 경로(#/about/member/... 등)는 기존처럼 안전하게 준비 중 화면으로 받는다.
const SOON_ROUTE = /^#\/(shift|gates|access)(\/|$|\?)|^#\/about(\/|\?)/;
const isSoonRoute = h => SOON_ROUTE.test(h) && !/^#\/about(\?|$)|^#\/about\/org(\/|\?|$)/.test(h);
for (const h of routes) {
  location.hash = h;
  try {
    sandbox.render();
  } catch (e) {
    console.log(`FAIL ${h}\n   ${e.stack.split("\n").slice(0, 3).join("\n   ")}`);
    fail++;
    continue;
  }
  const out = view.innerHTML || "";
  const bad = [];
  if (out.length < 400 && !h.includes("nope")) bad.push(`short output (${out.length})`);
  if (/undefined/.test(out)) bad.push("contains 'undefined'");
  if (/\[object Object\]/.test(out)) bad.push("contains [object Object]");
  if (/NaN/.test(out)) bad.push("contains NaN");
  const open = (out.match(/<div/g) || []).length - (out.match(/<\/div>/g) || []).length;
  if (Math.abs(open) > 0) bad.push(`div imbalance ${open}`);
  const t = (out.match(/<table/g) || []).length - (out.match(/<\/table>/g) || []).length;
  if (t) bad.push(`table imbalance ${t}`);
  if (isSoonRoute(h)) {
    if (!out.includes('class="soon-ico"') || !out.includes("준비 중입니다") || !out.includes("홈으로") || !out.includes("전체메뉴")) bad.push("soon screen missing");
    if (out.includes('id="listBody"') || out.includes('class="tb"') || out.includes('class="gate-list"')) bad.push("soon route still shows sample data");
  } else if (h !== "#/nope" && out.includes("soon-card")) {
    bad.push("normal route shows soon screen");
  }
  console.log(`${bad.length ? "WARN" : " ok "} ${h.padEnd(34)} ${String(out.length).padStart(7)} bytes  ${bad.join(", ")}`);
  if (bad.length) fail++; else routeOk++;
  if (!nav.innerHTML.includes("tab-item")) { console.log("   ! tabbar not rendered"); fail++; }
  // 홈에서는 '홈 > 홈'이 되므로 경로를 비워 두고, 그 밖의 화면에는 항상 홈으로 가는 경로가 있어야 한다.
  if (h === "#/" ? crumb.innerHTML !== "" : !crumb.innerHTML.includes("홈")) { console.log("   ! crumb not rendered"); fail++; }
  if ((h.endsWith("/list") || h.includes("/list?")) && !isSoonRoute(h)) {
    const rows = (listBody.innerHTML.match(/class="li[ "]/g) || []).length + (listBody.innerHTML.match(/class="card hoverable res/g) || []).length;
    if (listBody.innerHTML.length < 600 || rows === 0) { console.log(`   ! list body empty (${listBody.innerHTML.length}b, ${rows} rows)`); fail++; }
    else console.log(`      list: ${rows} rows, pager ${pagerEl.innerHTML.length}b`);
  }
}

/* data sanity */
const D = vm.runInContext("JSON.parse(JSON.stringify({posts: POSTS.map(p=>({id:p.id,kind:p.kind,author:p.author,related:p.related||[]})), members: MEMBERS.map(m=>({id:m.id,activities:m.activities})), gates: GATES.map(g=>({id:g.id,state:g.state}))}))", sandbox);
const P = D.posts, M = D.members, G = D.gates;
const ids = new Set(P.map(p => p.id));
const mids = new Set(M.map(m => m.id));
const dup = P.map(p => p.id).filter((x, i, a) => a.indexOf(x) !== i);
console.log(`\ndata: ${P.length} posts, ${M.length} members, ${G.length} gates`);
if (dup.length) { console.log("duplicate ids:", dup); fail++; }
for (const p of P) for (const r of p.related || []) if (!ids.has(r) && !mids.has(r)) { console.log("dangling related:", p.id, "->", r); fail++; }
for (const p of P) if (!M.find(m => m.id === p.author)) { console.log("unknown author:", p.id, p.author); fail++; }
for (const m of M) for (const a of m.activities) if (!ids.has(a)) { console.log("unknown activity:", m.id, a); fail++; }
for (const g of G) if (!["ok", "warn", "bad"].includes(g.state)) { console.log("bad gate state", g.id); fail++; }

/* ---------- 상호작용 ---------- */
function rowsIn(sel) {
  const el = sandbox.document.querySelector(sel);
  return (el.innerHTML.match(/class="li[ "]/g) || []).length + (el.innerHTML.match(/class="card hoverable res/g) || []).length;
}
const ix = [];
function check(name, cond, extra) { ix.push([name, !!cond, extra || ""]); if (!cond) fail++; }

// 페이지네이션: 공지 14건 / 6건씩 = 3쪽
vm.runInContext('LIST.kind="notice"; LIST.q=""; LIST.cat=""; LIST.pin=false; LIST.sort="latest"; LIST.page=1; paintList();', sandbox);
check("notice p1 rows=6", rowsIn("#listBody") === 6, rowsIn("#listBody"));
vm.runInContext('LIST.page=3; paintList();', sandbox);
check("notice p3 rows=2", rowsIn("#listBody") === 2, rowsIn("#listBody"));
check("pager has numbers", /data-act="page"/.test(sandbox.document.querySelector("#pager").innerHTML));

// 정렬: 조회순 1위는 n02(518)
vm.runInContext('LIST.page=1; LIST.sort="views"; paintList();', sandbox);
check("sort by views", sandbox.document.querySelector("#listBody").innerHTML.includes("연말연시 출입통제"));

// 분류 필터
vm.runInContext('LIST.sort="latest"; LIST.cat="인사"; paintList();', sandbox);
check("cat filter 인사 = 3", rowsIn("#listBody") === 3, rowsIn("#listBody"));

// 검색
vm.runInContext('LIST.cat=""; LIST.q="결빙"; paintList();', sandbox);
check("search 결빙", rowsIn("#listBody") >= 2, rowsIn("#listBody"));

// 자료실 카드형
vm.runInContext('LIST.kind="safety"; LIST.q=""; LIST.page=1; paintList();', sandbox);
check("safety cards = 6", rowsIn("#listBody") === 6, rowsIn("#listBody"));

// 확인 버튼 상태 — 서버 post_reads 에서 내려온 READS 를 사용
vm.runInContext('delete READS["n01"]', sandbox);
check("ack off", vm.runInContext('ackHtml(byId("n01"))', sandbox).includes("확인했습니다"));
vm.runInContext('READS["n01"]="12/18 07:10"', sandbox);
check("ack on", vm.runInContext('ackHtml(byId("n01"))', sandbox).includes("확인 완료"));

// 테마 전환 (htss-theme: system | light | dark, 기본 system = 기기 설정)
const before = sandbox.document.documentElement.attributes["data-theme"];
sandbox.toggleTheme();
const after = sandbox.document.documentElement.attributes["data-theme"];
check("theme toggles", before !== after, `${before} → ${after}`);
check("theme persisted", store.get("htss-theme") === after, `htss-theme=${store.get("htss-theme")}`);
sandbox.toggleTheme();
vm.runInContext('setThemePref("system")', sandbox);
check("theme system follows OS (shim = light)", sandbox.document.documentElement.attributes["data-theme"] === "light" && store.get("htss-theme") === "system");
vm.runInContext('setThemePref("dark")', sandbox);
check("theme dark override beats OS", sandbox.document.documentElement.attributes["data-theme"] === "dark" && store.get("htss-theme") === "dark");
vm.runInContext('setThemePref("light")', sandbox);
check("theme light override beats OS", sandbox.document.documentElement.attributes["data-theme"] === "light" && store.get("htss-theme") === "light");
vm.runInContext('setThemePref("system")', sandbox);

// 알림 / 검색 패널
check("notif list", vm.runInContext('notifHtml()', sandbox).includes("위험요인 보고 접수"));
vm.runInContext('NOTIFS.forEach(n=>localStorage.setItem("gs.read."+n.id,"1")); updateNotifDot();', sandbox);
check("notif all read", !vm.runInContext('notifHtml()', sandbox).includes("nt unread"));
vm.runInContext('buildSearchPanel("검색대")', sandbox);
const sp = sandbox.document.querySelector("#searchPanel").innerHTML;
check("search panel groups", sp.includes("문서") && sp.includes("sp-item"), sp.length + "b");

// 근무표 주 이동 — 서버 /api/shifts 응답(SHIFT_CACHE) 기반
const w0 = vm.runInContext('pageShiftTable()', sandbox);
vm.runInContext('shiftWeek = 1', sandbox);
const w1 = vm.runInContext('pageShiftTable()', sandbox);
check("shift table week shift", w0 !== w1 && (w1.match(/class="tb"/g) || []).length === 1);
vm.runInContext('shiftWeek = 0', sandbox);

// 홈 = 메인 사진 히어로 + 회사·사업팀 인사만 (아래에는 아무것도 없음) · 상단바 왼쪽 ≡ 버튼
location.hash = "#/"; sandbox.render();
const homeHtml = view.innerHTML;
check("home view flagged is-home (full-height hero)", view.classList.contains("is-home"));
const bootBlock = (html.match(/<div class="boot" id="bootSplash"[\s\S]*?<\/div>/) || [""])[0];
check("boot splash fades out once app is shown (v37: no logo inside #bootSplash)", html.includes('id="bootSplash"') && (sandbox.document.querySelector("#bootSplash").hidden === true || sandbox.document.querySelector("#bootSplash").classList.contains("is-out")) && !!bootBlock && bootBlock.includes("boot-bar") && bootBlock.includes("ver.1") && !bootBlock.includes("<img") && !bootBlock.includes("boot-mark") && !bootBlock.includes("HS2사업팀") && !bootBlock.includes("휴먼TSS"), bootBlock.slice(0, 120));
vm.runInContext('paintBootOffline(0)', sandbox); const cutHtml = sandbox.document.querySelector("#bootOff").innerHTML;
vm.runInContext('paintBootOffline(503)', sandbox); const downHtml = sandbox.document.querySelector("#bootOff").innerHTML;
check("first load without a connection shows a retry screen, not the login form", html.includes('id="bootOff"') && cutHtml.includes("연결이 끊겨 있습니다") && downHtml.includes("서버가 응답하지 않습니다") && [cutHtml, downHtml].every(h => h.includes('data-act="bootRetry"') && h.includes("이 기기에 남아 있습니다")) && vm.runInContext('showBootSplash(); hideBootSplash(); document.querySelector("#bootOff").hidden', sandbox) === true);
check("document.title follows the screen", sandbox.document.title === "홈 · 휴먼TSS 시설·안전 포털", sandbox.document.title);
check("login clock interval stopped in app · no background animation left", !html.includes("__liquid") && !html.includes('id="liquid"') &&  vm.runInContext('state.loginTimer = 777; state.authed = true; state.booting = false; location.hash = "#/"; render(); state.loginTimer === null', sandbox));
check("home hero image (full bleed)", homeHtml.includes('class="home-hero bleed"') && homeHtml.includes("hero-3d-team.webp"));
check("home hero slideshow 7 slides in order (team → couple → scanner → lobby → lobby2 → lobby3 → lobby4)", (homeHtml.match(/class="home-hero-img hero-slide/g) || []).length === 7 && homeHtml.indexOf("hero-3d-team.webp") < homeHtml.indexOf("hero-3d-couple.webp") && homeHtml.indexOf("hero-3d-couple.webp") < homeHtml.indexOf("hero-3d-scanner.webp") && homeHtml.indexOf("hero-3d-scanner.webp") < homeHtml.indexOf("hero-3d-lobby-portrait.webp") && homeHtml.indexOf("hero-3d-lobby-portrait.webp") < homeHtml.indexOf("hero-3d-lobby2.webp") && homeHtml.indexOf("hero-3d-lobby2.webp") < homeHtml.indexOf("hero-3d-lobby3.webp") && homeHtml.indexOf("hero-3d-lobby3.webp") < homeHtml.indexOf("hero-3d-lobby4.webp"));
// 모바일(390px)은 세로형(9:16) 사진을 <picture><source> 로 내려 줘 위아래 빈 공간 없이 채운다
const heroPics = homeHtml.match(/<picture><source media="\(max-width: 699px\)" srcset="\/images\/hero-3d-[a-z0-9-]+\.webp">/g) || [];
check("home hero 7 slides wrapped in <picture> with mobile portrait source", heroPics.length === 7 && heroPics.some(p => p.includes("hero-3d-team-portrait.webp")) && heroPics.some(p => p.includes("hero-3d-couple-portrait.webp")) && heroPics.some(p => p.includes("hero-3d-scanner-portrait.webp")) && heroPics.some(p => p.includes("srcset=\"/images/hero-3d-lobby-portrait.webp\"")) && heroPics.some(p => p.includes("srcset=\"/images/hero-3d-lobby2-portrait.webp\"")) && heroPics.some(p => p.includes("srcset=\"/images/hero-3d-lobby3-portrait.webp\"")) && heroPics.some(p => p.includes("srcset=\"/images/hero-3d-lobby4-portrait.webp\"")));
check("home hero desktop keeps landscape 16:9 sources", homeHtml.includes('src="/images/hero-3d-team.webp"') && homeHtml.includes('src="/images/hero-3d-couple.webp"') && homeHtml.includes('src="/images/hero-3d-scanner.webp"') && homeHtml.includes('src="/images/hero-3d-lobby2.webp"') && homeHtml.includes('src="/images/hero-3d-lobby3.webp"') && homeHtml.includes('src="/images/hero-3d-lobby4.webp"'));
check("home hero first slide active, others inactive", /class="home-hero-img hero-slide is-active"[^>]*src="\/images\/hero-3d-team.webp"/.test(homeHtml.replace(/\n\s*/g, " ")) && (homeHtml.match(/is-active/g) || []).length === 1);
// 로그인 히어로 배경 — 홈 히어로 실사 7종 중 진입·새로고침마다 무작위 1장
const lbgPool = vm.runInContext('LOGIN_BG_POOL', sandbox);
check("login hero bg pool = 7 hero images", lbgPool.length === 7 && lbgPool.includes("/images/hero-3d-team.webp") && lbgPool.includes("/images/hero-3d-couple.webp") && lbgPool.includes("/images/hero-3d-scanner.webp") && lbgPool.includes("/images/hero-3d-lobby-portrait.webp") && lbgPool.includes("/images/hero-3d-lobby2.webp") && lbgPool.includes("/images/hero-3d-lobby3.webp") && lbgPool.includes("/images/hero-3d-lobby4.webp"));
check("login hero bg markup has pool + single photo img", /id="loginBg"[^>]*data-pool="\/images\/hero-3d-team\.webp,\/images\/hero-3d-couple\.webp,\/images\/hero-3d-scanner\.webp,\/images\/hero-3d-lobby-portrait\.webp,\/images\/hero-3d-lobby2\.webp,\/images\/hero-3d-lobby3\.webp,\/images\/hero-3d-lobby4\.webp"/.test(html) && /id="loginPhoto"/.test(html));
const lbgPicks = vm.runInContext('(function(){ const a = []; for (let i = 0; i < 80; i++) a.push(pickLoginBg()); return a; })()', sandbox);
check("login hero bg pick is random from pool, never repeats previous", lbgPicks.every((s, i) => lbgPool.includes(s) && (i === 0 || s !== lbgPicks[i - 1])) && new Set(lbgPicks).size === 7);
vm.runInContext('applyLoginBg()', sandbox);
const lbgPhoto = sandbox.document.querySelector("#loginPhoto");
if (lbgPhoto && typeof lbgPhoto.onload === "function") lbgPhoto.onload();
const lbgPortraits = vm.runInContext('LOGIN_BG_POOL.map(src => heroSrcFor(HOME_HERO_SLIDES.find(s => s.src === src), true))', sandbox);
check("login hero bg applied to photo img (세로 사진) + ready fade", lbgPortraits.length === 7 && lbgPortraits.every(p => /-portrait\.webp$/.test(p)) && lbgPortraits[lbgPool.indexOf(vm.runInContext('loginBgShown', sandbox))] === lbgPhoto.src && sandbox.document.querySelector("#loginBg").classList.contains("is-ready"));
// 홈 히어로 시작 슬라이드도 매번 무작위(직전 시작 슬라이드는 피한다)
const heroStarts = vm.runInContext('(function(){ const a = []; let p = -1; for (let i = 0; i < 80; i++) { p = pickRandomStart(7, p); a.push(p); } return a; })()', sandbox);
check("home hero random start covers all 7 and never repeats previous", new Set(heroStarts).size === 7 && heroStarts.every((v, i) => v >= 0 && v < 7 && (i === 0 || v !== heroStarts[i - 1])));
check("home hero autoplay timer is cleared on route change", vm.runInContext('state.heroTimer = 123; state.heroFadeTimer = 456; stopHeroSlides(); state.heroTimer === null && state.heroFadeTimer === null', sandbox));
check("home branding + greeting only (no chips/buttons/numbers)", homeHtml.includes('aria-label="휴먼TSS HS2사업팀"') && homeHtml.includes("님</h2>") && !homeHtml.includes("hero-actions") && !homeHtml.includes("hero-meta") && !homeHtml.includes("hero-lead") && !homeHtml.includes("hh-meta"));
// v38 — 히어로 → 현장 페이퍼리스 4대 실무 카드까지. 실시간 톡 미리보기 카드는 홈에서 완전히 뺐고(탭바 '실시간톡' #/live 로만 진입),
//       홈일 때만 .app 에 is-home-fit 이 붙어 100dvh 한 화면 자동 맞춤. 그 밖의 홈 블록은 없다.
const homeAfterHero = homeHtml.replace(/^[\s\S]*?<\/section>/, "").trim();
const homeShortAt = homeAfterHero.indexOf('class="home-shortcuts"');
check("v38 home = hero → 4 shortcut cards only (no live chat preview), nothing else", (homeHtml.match(/<section/g) || []).length === 1 && homeAfterHero.startsWith('<div class="home-shortcuts" id="homeShortcuts"') && homeShortAt >= 0 && /^<div class="home-shortcuts"[^>]*>\s*<div class="hsc-grid">[\s\S]*<\/div>\s*<\/div>$/.test(homeAfterHero) && !homeHtml.includes("homeLive") && !homeHtml.includes("home-live") && !homeHtml.includes("liveList") && !homeHtml.includes("liveForm") && !homeHtml.includes('aria-label="실시간 톡"') && !homeAfterHero.includes("home-body") && !homeAfterHero.includes("home-menu") && !homeAfterHero.includes("wxCard") && !homeAfterHero.includes("install-cta") && !homeAfterHero.includes('href="#/patrol"') && !homeAfterHero.includes('href="#/issues"') && !homeAfterHero.includes("<p") && !homeAfterHero.includes("<ul"), JSON.stringify({ sec: (homeHtml.match(/<section/g) || []).length, homeShortAt, head: homeAfterHero.slice(0, 100), tail: homeAfterHero.slice(-60), live: homeHtml.includes("homeLive") || homeHtml.includes("liveList") || homeHtml.includes('aria-label="실시간 현장 톡"'), p: homeAfterHero.includes("<p"), ul: homeAfterHero.includes("<ul") }));
check("v38 home #app flagged is-home-fit (100dvh one-screen fit)", sandbox.document.querySelector("#app").classList.contains("is-home-fit"));
check("v38 home has no 실시간 톡 preview text in #view", !view.innerHTML.includes("실시간 톡") && !view.innerHTML.includes("실시간 현장 톡"));
check("home 4 shortcut cards (route · icon · count) in order", (homeAfterHero.match(/class="hsc-card /g) || []).length === 4 && ["#/proposals", "#/risk-voice", "#/tbm", "#/keeper"].every((r, i) => homeAfterHero.indexOf('href="' + r + '"') > 0 && homeAfterHero.indexOf('href="' + r + '"') < (i < 3 ? homeAfterHero.indexOf('href="' + ["#/proposals", "#/risk-voice", "#/tbm", "#/keeper"][i + 1] + '"') : 1e9)) && ["산안위 개선제안", "위험성평가 의견청취", "모바일 TBM", "안전지킴이"].every(t => homeAfterHero.includes('>' + t + '</span>')) && ["#i-file", "#i-chat", "#i-hardhat", "#i-shieldc"].every(i => homeAfterHero.includes(i)) && (homeAfterHero.match(/class="hsc-n"><b>(–|0)<\/b>/g) || []).length === 4);
vm.runInContext('WORK = { proposals: { total: 5, pending: 2, submitted: 2, reviewing: 0, adopted: 3 }, risk: { total: 4, pending: 1, open: 1, linked: 0, resolved: 3 }, keeper: { total: 7, today: 2, pending: 3, confirmed: 4 }, tbm: { total: 6, open: 2, pending: 1 } }; location.hash = "#/"; render();', sandbox);
const homeWorkHtml = view.innerHTML;
check("home shortcut cards live counts + wait badges", homeWorkHtml.includes('<b>5</b>건') && homeWorkHtml.includes('심사 대기 2') && homeWorkHtml.includes('<b>4</b>건') && homeWorkHtml.includes('검토 중 1') && homeWorkHtml.includes('<b>2</b>회 진행') && homeWorkHtml.includes('미서명 1') && homeWorkHtml.includes('<b>2</b>건 · 오늘') && homeWorkHtml.includes('확인 대기 3') && (homeWorkHtml.match(/class="hsc-badge"/g) || []).length === 4);
vm.runInContext('WORK = null; location.hash = "#/"; render();', sandbox);
// v30 — 사이드 메뉴(드로어·데스크톱 사이드바)와 상단 ≡/✕ 버튼을 전면 제거. 상단바 왼쪽은 아바타 + 제목뿐.
check("v30 no sidebar / drawer / hamburger menu button in shell or scripts", !html.includes('id="menuBtn"') && !html.includes("ab-menu") && !html.includes('id="sidebar"') && !html.includes('class="sidebar"') && !html.toLowerCase().includes("sidebar") && !html.includes("navToggle") && !html.includes("nav-collapsed") && !html.includes("openNav") && !html.includes("closeNav") && !html.includes('data-act="menuToggle"') && !html.includes('href="#i-menu"'));
check("v37 appbar left = official H logo + 휴먼TSS HS2사업팀 title (no avatar)", /<header class="appbar" id="appbar">\s*<div class="ab-left">\s*<span class="ab-brand"[^>]*><img src="\/images\/brand-htss-mark\.webp"/.test(html) && /<div class="ab-title">\s*<b class="ab-brand-name">휴먼TSS <em class="ab-hs">HS2사업팀<\/em><\/b>/.test(html) && !html.includes('class="ab-av"') && !html.includes('id="userAv"') && !html.includes('class="home-brand"'));
check("v30 menuToggle helpers removed from scripts", vm.runInContext('typeof paintMenuBtn === "undefined" && typeof menuToggleTarget === "undefined"', sandbox));
check("v30 bottom tabbar = 홈 · 실시간톡 · 전체메뉴 3 tabs (순회사진·이슈 없음)", vm.runInContext('NAV_TABS.map(t => t.key).join(",") === "home,live,menu"', sandbox) && (nav.innerHTML.match(/class="tab-item/g) || []).length === 3 && nav.innerHTML.includes('href="#/"') && nav.innerHTML.includes('href="#/live"') && nav.innerHTML.includes('href="#/menu"') && ["홈", "실시간톡", "전체메뉴"].every(t => nav.innerHTML.includes(">" + t + "</span>")) && !nav.innerHTML.includes("#/patrol") && !nav.innerHTML.includes("#/issues") && !nav.innerHTML.includes("순회사진") && !nav.innerHTML.includes(">이슈<"));

// 전체메뉴(#/menu)에만 대분류 4개 아코디언 + 검색창 · 15개 라우트 (기본 닫힘 · 한 번에 하나만)
location.hash = "#/menu"; sandbox.render();
check("menu view not is-home", !view.classList.contains("is-home") && !sandbox.document.querySelector("#app").classList.contains("is-home-fit"));
const menuHtml = view.innerHTML;
const accItems = menuHtml.match(/class="acc-item/g) || [];
const accBtns = menuHtml.match(/class="acc-btn"/g) || [];
check("v31 menu accordion 4 categories closed by default", accItems.length === 4 && accBtns.length === 4 && (menuHtml.match(/aria-expanded="false"/g) || []).length === 4 && !menuHtml.includes("acc-item open") && !menuHtml.includes('aria-hidden="false"'));
const accTitles = ["현장 페이퍼리스 4대 실무", "현장 소통·점검", "안전·교육 자료", "사업팀·계정 관리"];
check("v31 menu accordion category titles (4, 근무 · 출입 관리 없음)", accTitles.every(t => menuHtml.includes(">" + t + "</span>")) && !menuHtml.includes("근무 · 출입 관리") && !menuHtml.includes('data-acc="duty"'), accTitles.filter(t => !menuHtml.includes(">" + t + "</span>")).join(",") || "4/4");
const accRoutes = ["#/proposals", "#/risk-voice", "#/tbm", "#/keeper", "#/inbox", "#/live", "#/handover", "#/board", "#/duties", "#/safety", "#/reports", "#/about", "#/about/org", "#/me", "#/admin/overview", "#/admin/users"];
check("v31 menu accordion links every route (16) without patrol/issues/준비 중 그룹", accRoutes.every(r => menuHtml.includes('href="' + r + '"')) && !menuHtml.includes('href="#/shift/table"') && !menuHtml.includes('href="#/shift"') && !menuHtml.includes('href="#/gates"') && !menuHtml.includes('href="#/access"'), accRoutes.filter(r => !menuHtml.includes('href="' + r + '"')).join(",") || "16/16");
check("v30 menu has no 순회점검/이슈 links", !menuHtml.includes('href="#/patrol"') && !menuHtml.includes('href="#/issues"') && !menuHtml.includes(">순회점검 · 사진<") && !menuHtml.includes(">이슈 · 조치<") && !menuHtml.includes('data-acc="patrol"'));
const accLabels = ["산안위 개선제안", "위험성평가 의견청취", "모바일 TBM", "안전지킴이 활동보고서", "할 일과 알림", "안전보건 일정", "실시간 톡", "교대 인수인계", "공지·인수인계", "안전자료실", "보고서·통계", "HS2사업팀 소개", "조직도", "내 계정·설정", "운영 현황·활동 이력", "계정·직원 관리"];
check("v31 menu accordion link labels (16)", accLabels.every(t => menuHtml.includes(">" + t + "</span>")) && !menuHtml.includes(">주간 근무표<") && !menuHtml.includes(">근무 현황<") && !menuHtml.includes(">게이트 상태<") && !menuHtml.includes(">출입 · 보안<"), accLabels.filter(t => !menuHtml.includes(">" + t + "</span>")).join(",") || "16/16");
check("menu accordion 4대 실무 group first (paperless)", menuHtml.indexOf('data-acc="paperless"') > 0 && menuHtml.indexOf('data-acc="paperless"') < menuHtml.indexOf('data-acc="field"') && ["#/proposals", "#/risk-voice", "#/tbm", "#/keeper"].every(r => menuHtml.indexOf('data-acc="field"') > menuHtml.indexOf('href="' + r + '"')));
check("v31 menu accordion has no 준비 중 badges (hidden soon group) · real menus no badge", (menuHtml.match(/class="acc-soon"/g) || []).length === 0 && menuHtml.includes('href="#/safety"><span class="acc-link-t">안전자료실</span></a>') && menuHtml.includes('href="#/reports"><span class="acc-link-t">보고서·통계</span></a>') && menuHtml.includes('href="#/about/org"><span class="acc-link-t">조직도</span></a>') && menuHtml.includes('href="#/about"><span class="acc-link-t">HS2사업팀 소개</span></a>'));
check("menu uses same accordion (no card grid)", accItems.length === 4 && accBtns.length === 4 && !menuHtml.includes("class=\"menu-grid\"") && !menuHtml.includes("class=\"menu-item\""));
check("menu top search box", menuHtml.includes('id="menuSearchForm"') && menuHtml.includes('id="menuSearchInput"') && menuHtml.includes('role="search"') && menuHtml.includes('id="acc-field"'));
check("menu accordion shows admin links for admin", menuHtml.includes('href="#/admin/users"') && menuHtml.includes('href="#/admin/overview"') && menuHtml.includes('href="#/duties"') && (menuHtml.match(/class="acc-link"/g) || []).length === 17);
check("menu accordion has 업데이트 이력 (ver.1) link", menuHtml.includes('href="#/changelog"') && menuHtml.includes('업데이트 이력 (ver.1)'));
// 아코디언 동작: 한 번에 하나만 열림 · 다시 누르면 닫힘 · 화면 이동 시 초기화
vm.runInContext('state.openAcc = null', sandbox);
check("accordion toggle open", vm.runInContext('accToggleKey("field")', sandbox) === "field");
check("accordion only one open at a time", vm.runInContext('accToggleKey("duty")', sandbox) === "duty");
check("accordion toggle closes on second press", vm.runInContext('accToggleKey("duty")', sandbox) === null);
vm.runInContext('state.openAcc = "field"; location.hash = "#/menu"; render();', sandbox);
const openHtml = view.innerHTML;
check("menu accordion open state renders exactly one panel", (openHtml.match(/class="acc-item open"/g) || []).length === 1 && openHtml.includes('data-acc="field"') && (openHtml.match(/aria-expanded="true"/g) || []).length === 1 && (openHtml.match(/aria-hidden="false"/g) || []).length === 1 && openHtml.includes('id="acc-field" role="region" aria-labelledby="acc-field-t" aria-hidden="false"'));
vm.runInContext('location.hash = "#/live"; render(); state.openAcc = "field"; location.hash = "#/menu"; render();', sandbox);
check("accordion resets to closed after route change", !view.innerHTML.includes("acc-item open") && (view.innerHTML.match(/aria-expanded="false"/g) || []).length === 4);
vm.runInContext('AUTH.user.role = "user"; location.hash = "#/menu"; render();', sandbox);
check("menu accordion hides admin links for staff", !view.innerHTML.includes('href="#/admin/users"') && !view.innerHTML.includes('href="#/admin/overview"') && !view.innerHTML.includes('href="#/duties"') && (view.innerHTML.match(/class="acc-item/g) || []).length === 4 && (view.innerHTML.match(/class="acc-link"/g) || []).length === 14);
const clHtml = vm.runInContext('pageChangelog()', sandbox);
check("v35 changelog page: ver.1 timeline + previous steps + ver badge", ['cl-ver', 'ver.1', '2026.12.22', 'cl-timeline', 'cl-old-item', '#/changelog'].every(t => clHtml.includes(t)) && (clHtml.match(/cl-item is-now/g) || []).length === 15 && (clHtml.match(/cl-old-item/g) || []).length === 4);
// v39 — UI·디자인 고도화: 한글 커스텀 사진·파일 첨부(.fup) + 인라인 썸네일 · 카드/타입/탭바 정돈 · 사용자 친화적 업데이트 이력
check("v39 changelog has v39 items in plain Korean (no internal terms)", ["사진·파일 첨부, 한글 버튼으로", "화면 전체를 한 단계 더 정돈", "하단 메뉴 표시선과 정렬 개선"].every(t => clHtml.includes(t)) && !/v39|v38|fup|SW/i.test(clHtml));
check("v39 photo fields use div.kp-photo-f + kp-photo-lb (no label wrapper that triggers native picker)", !html.includes('<label class="kp-photo-f"') && (html.match(/class="kp-photo-lb"/g) || []).length === 10);
check("v39 enhanceFileInputs() exists and stays safe without DOM (shim)", vm.runInContext('typeof enhanceFileInputs === "function" && enhanceFileInputs(document) === 0 && enhanceFileInputs(null) === 0', sandbox));
check("v39 CSS: custom Korean upload button + fixed-ratio thumbnail preview", [".fup-pick", ".fup-prev", ".fup-thumb", ".fup-clear", "aspect-ratio: 16 / 9", "aspect-ratio: 4 / 3", ".fup > input.fup-native"].every(k => html.includes(k)) && html.includes("사진 선택") && html.includes("사진 교체"));
check("v39 CSS: tab indicator sits inside the tab (no overhang above tabbar)", html.includes("top: 2px; left: 50%; width: 20px; height: 3px") && html.includes("padding-bottom: calc(var(--nav-h, 65px) + 6px)"));
check("v39 four key form photo inputs keep their ids for submit code", ["riskPhoto", "propPhoto", "keepProposalPhoto", "keepPhotoBefore1", "keepPhotoAfter1", "keepPhotoNear1", "tbmPhoto1", "tbmPhoto2", "tbmEditPhoto1", "issuePhoto"].every(id => html.includes('id="' + id + '"')) && vm.runInContext(`pageRiskVoice().includes("riskPhoto") && pageKeeper().includes("keepPhotoBefore1") && pageProposals().includes("propPhoto")`, sandbox));
check("v39 home shortcut cards keep rounded premium card style + tabbar 3 tabs unchanged", vm.runInContext('NAV_TABS.length === 3 && pageHome().includes("homeShortcuts") && !pageHome().includes("homeLive")', sandbox));
check("v35 ver.1 foot on menu/me/about", ['pageMenu()', 'pageMe()', 'pageCompanyAbout()'].every(f => vm.runInContext(f, sandbox).includes('ver-foot') && vm.runInContext(f, sandbox).includes('ver.1')));
vm.runInContext('TBM.pendingCount = 2; location.hash = "#/menu"; render();', sandbox);
check("menu accordion TBM badge 서명 대기 N건", view.innerHTML.includes('href="#/tbm"><span class="acc-link-t">모바일 TBM</span><span class="acc-badge">서명 대기 2건</span></a>'));
vm.runInContext('TBM.pendingCount = 0; render();', sandbox);
check("menu accordion TBM badge hidden when no pending", !view.innerHTML.includes("acc-badge") && view.innerHTML.includes('href="#/tbm"><span class="acc-link-t">모바일 TBM</span></a>'));
vm.runInContext('WORK = { proposals: { total: 5, pending: 2 }, risk: { total: 4, pending: 1 }, keeper: { total: 7, pending: 3, today: 2 } }; TBM.pendingCount = 2; location.hash = "#/menu"; render();', sandbox);
check("menu 4대 실무 group badges (심사 대기 · 검토 · 확인 대기 · 서명 대기)", ["심사 대기 2건", "검토 중 1건", "확인 대기 3건", "서명 대기 2건"].every(t => view.innerHTML.includes(t)) && (view.innerHTML.match(/class="acc-badge"/g) || []).length === 4);
vm.runInContext('WORK = null; TBM.pendingCount = 0; render();', sandbox);

// ===== v29 현장 페이퍼리스 4대 실무 — 개선제안 · 의견청취 · 안전지킴이 =====
check("new routes titles/crumb + not soon", vm.runInContext('titleFor(["proposals"])', sandbox) === "산안위 개선제안 · 휴먼TSS 시설·안전 포털" && vm.runInContext('titleFor(["risk-voice"])', sandbox) === "위험성평가 의견청취 · 휴먼TSS 시설·안전 포털" && vm.runInContext('titleFor(["keeper"])', sandbox) === "안전지킴이 활동보고서 · 휴먼TSS 시설·안전 포털" && vm.runInContext('titleFor(["proposals","p","1"])', sandbox).includes("개선제안 상세") && vm.runInContext('soonInfo(["proposals"]) === null && soonInfo(["risk-voice"]) === null && soonInfo(["keeper"]) === null', sandbox));
vm.runInContext('AUTH.user.role = "superadmin"; location.hash = "#/proposals"; render();', sandbox);
const propShell = view.innerHTML;
check("proposals page shell (form · list · filters · admin CSV)", crumb.innerHTML.includes("산안위 개선제안") && propShell.includes('id="propForm"') && propShell.includes('id="propTitle"') && propShell.includes('id="propCategory"') && propShell.includes('id="propZone"') && propShell.includes('id="propProblem"') && propShell.includes('id="propPlan"') && propShell.includes('id="propEffect"') && propShell.includes('id="propPhoto"') && propShell.includes('id="propList"') && propShell.includes('data-act="propFilter"') && propShell.includes("심사 대기") && propShell.includes("심사 중") && propShell.includes("채택·시행") && propShell.includes("보류") && propShell.includes('id="propCsvLink"') && propShell.includes('href="/api/proposals/export.csv"') && !propShell.includes("soon-card"));
vm.runInContext('AUTH.user.role = "user"; location.hash = "#/proposals"; render();', sandbox);
check("proposals CSV button hidden for staff", !view.innerHTML.includes("propCsvLink") && !view.innerHTML.includes("/api/proposals/export.csv") && view.innerHTML.includes('id="propForm"'));
vm.runInContext('AUTH.user.role = "superadmin";', sandbox);
const ppSample = { id: 7, title: "검색대 바닥 매트", category: "시설·설비", zone: "검색대", problem: "비 오는 날 미끄럼", plan: "미끄럼 방지 매트 설치", effect: "전도 예방", photoAttachmentId: null, userId: 3, userName: "송민석", deptPath: "주간조 > A1", status: "adopted", statusLabel: "채택·시행", grade: "A", score: 88, review: "현장 적용 우수", rewardPlan: "포상 5만원", reviewerId: 1, reviewerName: "김도현", reviewedAt: "2026-12-21T07:00:00.000Z", reviewedLabel: "12/21 16:00", photoUrl: null, createdLabel: "12/21 15:00", updatedLabel: "12/21 16:00", mine: false };
const ppCard = vm.runInContext('ppCardHtml(' + JSON.stringify(ppSample) + ')', sandbox);
check("proposal card (status · grade · score · category · meta)", ppCard.includes('href="#/proposals/p/7"') && ppCard.includes("채택·시행") && ppCard.includes("pp-grade g-a") && ppCard.includes("88점") && ppCard.includes("시설·설비") && ppCard.includes("송민석") && ppCard.includes("검색대"));
vm.runInContext('PROPOSALS.detail = ' + JSON.stringify(ppSample) + '; PROPOSALS.detailId = "7"; PROPOSALS.detailErr = "";', sandbox);
const ppDetail = vm.runInContext('proposalDetailBodyHtml()', sandbox);
check("proposal detail (sections · review · admin form)", ppDetail.includes("현황 · 문제점") && ppDetail.includes("개선방안") && ppDetail.includes("기대효과") && ppDetail.includes("fp-grade-big g-a") && ppDetail.includes("심사평") && ppDetail.includes("현장 적용 우수") && ppDetail.includes("포상 5만원") && ppDetail.includes("김도현") && ppDetail.includes('id="propReviewForm"') && ppDetail.includes('data-act="propGrade"') && ppDetail.includes('id="propRevScore"') && ppDetail.includes('id="propRevStatus"') && ppDetail.includes('data-act="print"'));
const ppPrint = vm.runInContext('proposalPrintHtml(PROPOSALS.detail)', sandbox);
check("proposal print view (산안위 심사 결과서)", ppPrint.includes("산업안전보건위원회 개선제안 심사 결과서") && ppPrint.includes("검색대 바닥 매트") && ppPrint.includes("88점 / 100점") && ppPrint.includes("김도현") && ppPrint.includes("pd-print-table"));
check("proposal review form hidden for staff", !vm.runInContext('AUTH.user.role = "user"; const ppd = proposalDetailBodyHtml(); AUTH.user.role = "superadmin"; ppd', sandbox).includes("propReviewForm"));
vm.runInContext('AUTH.user.role = "user"; location.hash = "#/risk-voice"; render();', sandbox);
const riskShell = view.innerHTML;
check("risk-voice page shell (form · level seg · pad · filters, staff no CSV)", crumb.innerHTML.includes("위험성평가 의견청취") && riskShell.includes('id="riskForm"') && riskShell.includes('id="riskZone"') && riskShell.includes('id="riskPatrol"') && riskShell.includes('data-act="riskLevel"') && riskShell.includes('id="riskLevelSeg"') && riskShell.includes('id="riskHazard"') && riskShell.includes('id="riskOpinion"') && riskShell.includes('id="riskPhoto"') && riskShell.includes('id="riskPad"') && riskShell.includes('data-act="riskPadClear"') && riskShell.includes('id="riskList"') && riskShell.includes('data-act="riskFilter"') && !riskShell.includes("riskCsvLink") && !riskShell.includes("/api/risk-opinions/export.csv") && !riskShell.includes("soon-card"));
check("v30 risk-voice patrol select falls back to 연계 안 함 when no inspections", vm.runInContext('(function(){ const saved = INSPECTIONS; INSPECTIONS = []; const h = riskPatrolOptionsHtml(""); INSPECTIONS = saved; return h === \'<option value="">연계 안 함</option>\'; })()', sandbox));
vm.runInContext('location.hash = "#/risk-voice?patrol=99"; render();', sandbox);
check("risk-voice patrol prefill hint", view.innerHTML.includes("순회점검 #99 연계"));
vm.runInContext('AUTH.user.role = "superadmin"; location.hash = "#/risk-voice"; render();', sandbox);
check("risk-voice CSV button for admin", view.innerHTML.includes('id="riskCsvLink"') && view.innerHTML.includes('href="/api/risk-opinions/export.csv"'));
const rvSample = { id: 3, zone: "정문", hazard: "야간 조도 부족", level: "high", levelLabel: "상", opinion: "조명 증설 요청", photoAttachmentId: null, patrolId: 5, signatureData: "data:image/png;base64,AAAA", userId: 3, userName: "송민석", deptPath: "주간조", status: "resolved", statusLabel: "조치 완료", actionResult: "LED 2개 교체", actionBy: "김도현", actionById: 1, actionAt: "2026-12-21T07:10:00.000Z", actionLabel: "12/21 16:10", photoUrl: null, createdLabel: "12/21 15:10", updatedLabel: "12/21 16:10", mine: false };
const rvCard = vm.runInContext('rvCardHtml(' + JSON.stringify(rvSample) + ')', sandbox);
check("risk card (level · status · patrol link chip)", rvCard.includes('href="#/risk-voice/p/3"') && rvCard.includes("rv-lv l-high") && rvCard.includes("조치 완료") && rvCard.includes("점검 #5") && rvCard.includes("야간 조도 부족"));
vm.runInContext('RISK.detail = ' + JSON.stringify(rvSample) + '; RISK.patrol = { id: 5, zone: "정문", content: "조명 점검", createdLabel: "12/21 14:00" }; RISK.detailId = "3";', sandbox);
const rvDetail = vm.runInContext('riskDetailBodyHtml()', sandbox);
check("risk detail (hazard · opinion · signature · patrol info without link · admin form)", rvDetail.includes("야간 조도 부족") && rvDetail.includes("조명 증설 요청") && rvDetail.includes("fp-sign-box") && rvDetail.includes("data:image/png;base64,AAAA") && !rvDetail.includes('href="#/patrol"') && rvDetail.includes('class="rv-patrol-link"') && rvDetail.includes("순회점검 #5") && rvDetail.includes("LED 2개 교체") && rvDetail.includes('id="riskAdminForm"') && rvDetail.includes('id="riskAdminStatus"') && rvDetail.includes('id="riskAdminPatrol"') && rvDetail.includes('id="riskAdminAction"'));
const rvPrint = vm.runInContext('riskPrintHtml(RISK.detail, RISK.patrol)', sandbox);
check("risk print view (위험성평가 근로자 의견청취 결과서)", rvPrint.includes("위험성평가 근로자 의견청취 결과서") && rvPrint.includes("야간 조도 부족") && rvPrint.includes("상 (상/중/하)") && rvPrint.includes("연계 순회점검") && rvPrint.includes("#5 · 정문") && rvPrint.includes("data:image/png;base64,AAAA") && rvPrint.includes("조치 결과 · 답변"));
check("risk admin form hidden for staff", !vm.runInContext('AUTH.user.role = "user"; const rvd = riskDetailBodyHtml(); AUTH.user.role = "superadmin"; rvd', sandbox).includes("riskAdminForm"));
vm.runInContext('AUTH.user.role = "superadmin"; location.hash = "#/keeper"; render();', sandbox);
const keepShell = view.innerHTML;
check("keeper page shell (v34 활동보고서 1~6 순서 · 위험성평가 자동계산 · pad · stats · filters · admin 문서 출력)", crumb.innerHTML.includes("안전지킴이") && keepShell.includes('id="keeperForm"') && keepShell.includes('id="keepDate"') && keepShell.includes('id="keepShift"') && keepShell.includes('id="keepZone"') && ["1", "2", "3", "4", "5", "6"].every(t => keepShell.includes('<span class="v34-num">' + t + '</span>') && keepShell.includes('data-act="kpStep" data-s="' + t + '"')) && ["기본 정보", "주요 활동 내용", "위험성평가", "활동 사진", "개선 제안 연계"].every(t => keepShell.includes(t)) && keepShell.includes('id="keepHireDate"') && keepShell.includes('id="keepActivityPeriod"') && keepShell.includes('id="keepSurvey"') && keepShell.includes('id="keepAction"') && keepShell.includes('id="keepRequest"') && keepShell.includes('id="keepNear"') && keepShell.includes('id="keepLikChips"') && keepShell.includes('id="keepSevChips"') && keepShell.includes('id="keepRiskPanel"') && keepShell.includes('id="keepAfterLikChips"') && keepShell.includes('id="keepMeasures"') && keepShell.includes('id="keepProposalLinked"') && keepShell.includes('id="keepPhotoBefore1"') && keepShell.includes('id="keepPhotoNear2"') && keepShell.includes('id="keepPad"') && keepShell.includes('data-act="keepPadClear"') && keepShell.includes('id="keepStat"') && keepShell.includes('id="keepDateFilter"') && keepShell.includes('data-act="keepFilter"') && keepShell.includes('id="keepCsvLink"') && keepShell.includes('href="/api/keeper-logs/export.csv"') && keepShell.includes('/api/keeper-logs/export.xlsx') && keepShell.includes('/api/keeper-logs/export.docx') && keepShell.includes('data-act="xpPdf"') && !keepShell.includes("soon-card"));
check("keeper item tap state renders on", vm.runInContext('KEEPER.form.items.equip = "warn"; const kh = keeperFormItemsHtml(); KEEPER.form.items.equip = "ok"; kh', sandbox).includes('class="seg-btn is-warn on" data-act="keepItem" data-k="equip" data-v="warn"'));
vm.runInContext('AUTH.user.role = "user"; location.hash = "#/keeper"; render();', sandbox);
check("keeper CSV button hidden for staff", !view.innerHTML.includes("keepCsvLink") && !view.innerHTML.includes("/api/keeper-logs/export.csv"));
vm.runInContext('AUTH.user.role = "superadmin";', sandbox);
const kpSample = { id: 9, logDate: "2026-12-21", shift: "주간", zone: "검색대", userId: 3, userName: "송민석", deptPath: "주간조", items: { ppe: "ok", equip: "warn", floor: "ok", fire: "ok", exit: "bad", thermal: "ok" }, guidance: "벨트 커버 조치", notes: "이상 없음", photoAttachmentId: null, signatureData: "data:image/png;base64,BBBB", status: "pending", statusLabel: "확인 대기", confirmComment: "", confirmedBy: "", confirmedById: null, confirmedAt: null, confirmedLabel: null, photoUrl: null, createdLabel: "12/21 16:20", updatedLabel: "12/21 16:20", mine: true };
const kpCard = vm.runInContext('kpCardHtml(' + JSON.stringify(kpSample) + ')', sandbox);
check("keeper card (status · 6 dots · issue count)", kpCard.includes('href="#/keeper/p/9"') && kpCard.includes("확인 대기") && (kpCard.match(/class="kp-dot s-/g) || []).length === 6 && kpCard.includes("kp-dot s-warn") && kpCard.includes("kp-dot s-bad") && kpCard.includes("주의·불량 2건") && kpCard.includes(vm.runInContext('dateShort("2026-12-21")', sandbox)));
vm.runInContext('KEEPER.detail = ' + JSON.stringify(kpSample) + '; KEEPER.detailId = "9";', sandbox);
const kpDetail = vm.runInContext('keeperDetailBodyHtml()', sandbox);
check("keeper detail (6 tiles · guidance · signature · admin confirm form)", kpDetail.includes("kp-tile s-warn") && kpDetail.includes("kp-tile s-bad") && kpDetail.includes("검색대·장비 안전") && kpDetail.includes("벨트 커버 조치") && kpDetail.includes("data:image/png;base64,BBBB") && kpDetail.includes('id="keepConfirmForm"') && kpDetail.includes('id="keepConfirmComment"'));
const kpPrint = vm.runInContext('keeperPrintHtml(KEEPER.detail)', sandbox);
check("keeper print view (안전지킴이 활동일지)", kpPrint.includes("안전지킴이 활동일지") && kpPrint.includes("2026.12.21") && kpPrint.includes("주의") && kpPrint.includes("불량") && kpPrint.includes("벨트 커버 조치") && kpPrint.includes("확인 대기") && kpPrint.includes("1. 개인보호구 착용"));
const kpConfirmed = JSON.stringify(Object.assign({}, kpSample, { status: "confirmed", statusLabel: "확인 완료", confirmedBy: "김도현", confirmedLabel: "12/21 16:30", confirmComment: "확인했습니다" }));
check("keeper confirmed detail hides confirm form and shows confirmation", vm.runInContext('KEEPER.detail = ' + kpConfirmed + '; const kcd = keeperDetailBodyHtml(); kcd', sandbox).includes("확인 완료") && !vm.runInContext('keeperDetailBodyHtml()', sandbox).includes("keepConfirmForm"));
vm.runInContext('KEEPER.detail = ' + JSON.stringify(kpSample) + ';', sandbox);

// ===== v33 공식 양식 2종 — 위험요인 조사 21문항 · 산안위 등급 심사표 =====
check("v33 risk checklist meta: 21 items in 4 groups with official texts",
  vm.runInContext('RISK_CHECKLIST.length === 21 && RISK_CHECKLIST_GROUPS.length === 4 && RISK_CHECKLIST.filter(q => q.group === "env").length === 4 && RISK_CHECKLIST.filter(q => q.group === "equip").length === 5 && RISK_CHECKLIST.filter(q => q.group === "chem").length === 7 && RISK_CHECKLIST.filter(q => q.group === "people").length === 5 && RISK_CHECKLIST[0].official === "업무 위치나 프로세스가 위험을 만드는가?" && RISK_CHECKLIST[20].official === "비상 조치계획이 있고 근무자는 그 것을 잘 알고 있는가?" && RISK_CHECKLIST.every((q, i) => q.no === i + 1 && q.text && q.official)', sandbox));
const rv33AllOpen = vm.runInContext('(function(){ const s = RISK.openGroups; RISK.openGroups = { env: true, equip: true, chem: true, people: true }; const h = riskChecklistHtml(); RISK.openGroups = s; return h; })()', sandbox);
check("v33 risk checklist html: 4 accordions · 21 items · 42 양호/불량 buttons · 전체 양호",
  (rv33AllOpen.match(/class="rvq-item /g) || []).length === 21 && (rv33AllOpen.match(/data-act="riskAns"/g) || []).length === 42 && (rv33AllOpen.match(/class="rvq-group[ "]/g) || []).length === 4 && rv33AllOpen.includes('id="riskAllOk"') && rv33AllOpen.includes('data-act="riskGroup"') && rv33AllOpen.includes("미체크 21") && rv33AllOpen.includes("작업환경·위치"));
const rv33Bad = vm.runInContext('(function(){ const s = RISK.checklist; RISK.checklist = { 3: { answer: "bad", problem: "장비 열기", severity: "high" } }; const h = riskChecklistHtml(); RISK.checklist = s; return h; })()', sandbox);
check("v33 risk checklist 불량 → conditional 문제점·개선방향 + 상/중/하",
  rv33Bad.includes('class="rvq-bad"') && rv33Bad.includes('data-risk-problem="3"') && (rv33Bad.match(/data-act="riskSev"/g) || []).length === 3 && rv33Bad.includes('data-v="high"') && rv33Bad.includes("상") && rv33Bad.includes("양호 20") === false && rv33Bad.includes("불량 1"));
vm.runInContext('AUTH.user.role = "user"; location.hash = "#/risk-voice"; render();', sandbox);
const rv33Shell = view.innerHTML;
check("v33 risk-voice page shell: meta fields · checklist wrap · 기존 입력칸 유지",
  rv33Shell.includes('id="riskCheckDate"') && rv33Shell.includes('id="riskWeekday"') && rv33Shell.includes('id="riskOrg"') && rv33Shell.includes('id="riskWorker"') && rv33Shell.includes('id="riskPlace"') && rv33Shell.includes('id="riskChecklistWrap"') && rv33Shell.includes('<h2 class="ptitle">위험성평가 의견청취</h2>') && rv33Shell.includes("공식 양식 21문항 점검표") && rv33Shell.includes('id="riskZone"') && rv33Shell.includes('id="riskHazard"') && rv33Shell.includes('id="riskOpinion"') && rv33Shell.includes('id="riskPad"') && rv33Shell.includes('data-act="riskLevel"') && rv33Shell.includes('type="date"'));
vm.runInContext('AUTH.user.role = "superadmin"; location.hash = "#/risk-voice"; render();', sandbox);
check("v33 risk-voice admin CSV buttons (기존 + 공식 양식 21문항)", view.innerHTML.includes('id="riskCsvLink"') && view.innerHTML.includes('href="/api/risk-opinions/export.csv"') && view.innerHTML.includes('id="riskChecklistCsvLink"') && view.innerHTML.includes('href="/api/risk-opinions/export-checklist.csv"'));
const rv33ck = { date: "2026-12-22", weekday: "화요일", place: "검색대 순회점검", items: [{ no: 1, answer: "ok" }, { no: 3, answer: "bad", problem: "장비 열기로 고온", severity: "high" }], summary: { ok: 1, bad: 1, unanswered: 19, total: 21 } };
const rv33Sample = Object.assign({}, rvSample, { orgPath: "시설보안팀 > 검색대파트", workerName: "송민석", checklist: rv33ck, checklistSummary: rv33ck.summary });
const rv33Detail = vm.runInContext('(function(){ const s = RISK.detail; RISK.detail = ' + JSON.stringify(rv33Sample) + '; const h = riskDetailBodyHtml(); RISK.detail = s; return h; })()', sandbox);
check("v33 risk detail shows 21문항 card (official meta · 불량 problem · severity)",
  rv33Detail.includes('id="riskChecklistDetail"') && rv33Detail.includes("위험요인 조사 21문항") && rv33Detail.includes("시설보안팀 &gt; 검색대파트") && rv33Detail.includes("2026.12.22 (화요일)") && rv33Detail.includes("장비 열기로 고온") && rv33Detail.includes("위해 상") && rv33Detail.includes("불량 1") && (rv33Detail.match(/class="rvq-ditem/g) || []).length === 21);
const rv33Print = vm.runInContext('riskPrintHtml(' + JSON.stringify(rv33Sample) + ', RISK.patrol)', sandbox);
check("v33 risk print = official 위험요인 조사(사업장 순회점검) columns",
  rv33Print.includes("위험요인 조사(사업장 순회점검)") && rv33Print.includes(">구분</th>") && rv33Print.includes(">점검내용</th>") && rv33Print.includes(">양호/불량</th>") && rv33Print.includes(">문제점/개선방향</th>") && rv33Print.includes(">위험정도</th>") && rv33Print.includes("근무자가 고온에 노출되는가?") && rv33Print.includes("장비 열기로 고온") && rv33Print.includes("(화요일)") && (rv33Print.match(/<td class="c">\d+<\/td>/g) || []).length >= 21);
check("v33 proposal grade bands (101/86/71/70.9)",
  vm.runInContext('proposalGradeOfTotal(101) === "가" && proposalGradeOfTotal(100.9) === "나" && proposalGradeOfTotal(86) === "나" && proposalGradeOfTotal(85.9) === "다" && proposalGradeOfTotal(71) === "다" && proposalGradeOfTotal(70.9) === "라" && proposalGradeOfTotal(70) === "라" && proposalGradeOfTotal(120) === "가"', sandbox));
const rv33Collab = { validity: 12, creativity: 18, efficiency: 22, contribution: 20, continuity: 17, effort: 13 };
const rv33Reviews = [
  { id: 1, proposalId: 7, reviewerName: "검증위원1", reviewDate: "2026-12-22", excluded: false, excludedReason: "", scores: rv33Collab, total: 102, memo: "최고점", grade: "가", gradeLabel: "가 등급" },
  { id: 2, proposalId: 7, reviewerName: "검증위원2", reviewDate: "2026-12-22", excluded: false, excludedReason: "", scores: rv33Collab, total: 90, memo: "", grade: "나", gradeLabel: "나 등급" },
  { id: 3, proposalId: 7, reviewerName: "검증위원3", reviewDate: "2026-12-22", excluded: true, excludedReason: "해당 파트 소속", scores: {}, total: 0, memo: "", grade: null, gradeLabel: "" }
];
const rv33Agg = { count: 3, validCount: 2, excludedCount: 1, method: "average", methodLabel: "전체 평균 · 유효 위원 2명 이하", trimmed: false, dropped: null, usedCount: 2, scores: { validity: 12, creativity: 18, efficiency: 22, contribution: 20, continuity: 17, effort: 13 }, total: 102, grade: "가", gradeLabel: "가 등급", gradeDesc: "전사/일부 확대 검토", gradeAction: "본사 안전보건그룹 검토", gradeRange: "101점 이상" };
vm.runInContext('AUTH.user.role = "superadmin"; PROPOSALS.detail = ' + JSON.stringify(Object.assign({}, ppSample, { committee: rv33Agg, autoGrade: "가", finalGrade: "가", finalGradeLabel: "가 등급", hasFinal: false, chairName: "", finalDate: "", appliedScope: "", reviewOpinion: "", adjustedGrade: "" })) + '; PROPOSALS.detailId = "7"; PROPOSALS.detailAggregate = ' + JSON.stringify(rv33Agg) + '; PROPOSALS.detailReviews = ' + JSON.stringify(rv33Reviews) + '; PROPOSALS.criteria = PROPOSAL_CRITERIA_FALLBACK; PROPOSALS.gradeBands = PROPOSAL_GRADE_BANDS_FALLBACK; PROPOSALS.scopes = PROPOSAL_SCOPES_FALLBACK; PROPOSALS.gradeNotes = PROPOSAL_GRADE_NOTES_FALLBACK; PROPOSALS.reviewRule = PROPOSAL_REVIEW_RULE_FALLBACK; PROPOSALS.totalMax = 120; cmResetForm(); finResetFromDetail();', sandbox);
const pp33Detail = vm.runInContext('proposalDetailBodyHtml()', sandbox);
check("v33 proposal detail: 위원회 심사 요약 카드 (등급·총점·바 차트·등급 밴드)",
  pp33Detail.includes('id="committeeSummary"') && pp33Detail.includes("102") && pp33Detail.includes("전사/일부 확대 검토") && (pp33Detail.match(/class="cm-bar"/g) || []).length === 6 && (pp33Detail.match(/class="cm-band[ "]/g) || []).length === 4 && pp33Detail.includes("유효 위원 <b>2명</b>") && pp33Detail.includes("제척 <b>1명</b>") && pp33Detail.includes("전체 평균"), JSON.stringify({sum:pp33Detail.includes('id="committeeSummary"'),t102:pp33Detail.includes("102"),desc:pp33Detail.includes("전사/일부 확대 검토"),bars:(pp33Detail.match(/class="cm-bar"/g)||[]).length,bands:(pp33Detail.match(/class="cm-band/g)||[]).length,vw:pp33Detail.includes("유효 위원 <b>2명</b>"),ex:pp33Detail.includes("제척 <b>1명</b>"),avg:pp33Detail.includes("전체 평균"),len:pp33Detail.length}));
check("v33 proposal detail: 위원회 심사표 목록(제척 포함) + 작성 폼(6항목·30버튼) + 최종 심사표 폼(5범위·등급 조정)",
  pp33Detail.includes('class="cm-rv') && pp33Detail.includes("심사 제외") && pp33Detail.includes("해당 파트 소속") && pp33Detail.includes('id="propCommitteeForm"') && (pp33Detail.match(/class="cm-crit"/g) || []).length === 6 && (pp33Detail.match(/class="cm-seg[ "]/g) || []).length === 30 && pp33Detail.includes('data-act="cmLevel"') && pp33Detail.includes('id="cmScore-validity"') && pp33Detail.includes('id="cmExcluded"') && pp33Detail.includes("심사위원이 해당 파트, 팀 소속 부서장/동료인 경우는 심사 제외") && pp33Detail.includes('id="propFinalForm"') && (pp33Detail.match(/data-act="finScope"/g) || []).length === 5 && (pp33Detail.match(/data-act="finGrade"/g) || []).length === 5 && pp33Detail.includes("전 그룹, 일부 그룹") && pp33Detail.includes("확대 적용 시") && pp33Detail.includes("대표이사 시상") && pp33Detail.includes("대상 반영(연말 시상)") && pp33Detail.includes("안전보건그룹, 사업팀의 적용범위 검토에 따라 등급 조정 가능") && pp33Detail.includes('id="propFinalCsvLink"'), JSON.stringify({rv:pp33Detail.includes('class="cm-rv'),excl:pp33Detail.includes("심사 제외"),reason:pp33Detail.includes("해당 파트 소속"),form:pp33Detail.includes('id="propCommitteeForm"'),crit:(pp33Detail.match(/class="cm-crit"/g)||[]).length,seg:(pp33Detail.match(/class="cm-seg/g)||[]).length,lvl:pp33Detail.includes('data-act="cmLevel"'),sc:pp33Detail.includes('id="cmScore-validity"'),cb:pp33Detail.includes('id="cmExcluded"'),rule:pp33Detail.includes("심사위원이 해당 파트, 팀 소속 부서장/동료인 경우는 심사 제외"),ff:pp33Detail.includes('id="propFinalForm"'),scope:(pp33Detail.match(/data-act="finScope"/g)||[]).length,grade:(pp33Detail.match(/data-act="finGrade"/g)||[]).length,n1:pp33Detail.includes("전 그룹, 일부 그룹") && pp33Detail.includes("확대 적용 시") && pp33Detail.includes("대표이사 시상") && pp33Detail.includes("대상 반영(연말 시상)"),n2:pp33Detail.includes("안전보건그룹, 사업팀의 적용범위 검토에 따라 등급 조정 가능"),csv:pp33Detail.includes('id="propFinalCsvLink"')}));
const pp33Print = vm.runInContext('proposalPrintHtml(PROPOSALS.detail)', sandbox);
check("v33 proposal print: 위원회 심사표 + 최종 심사표 (공식 표·등급 기준·적용 범위 5지선다)",
  pp33Print.includes("안전보건 개선제안 심사표(위원회 심사)") && pp33Print.includes("안전보건 개선제안 심사표(최종 심사)") && pp33Print.includes("항목(배점)") && pp33Print.includes("착안사항") && pp33Print.includes("평가점수") && pp33Print.includes("합 계(총 120점)") && pp33Print.includes("득점에 따른 등급 적용 기준") && pp33Print.includes("101점 이상") && pp33Print.includes("86~100점") && pp33Print.includes("71~85점") && pp33Print.includes("70점 이하") && pp33Print.includes("전 그룹") && pp33Print.includes("해당 없음") && pp33Print.includes("적용 등급") && pp33Print.includes("검토 의견"));
vm.runInContext('PROPOSALS.detail = ' + JSON.stringify(ppSample) + '; PROPOSALS.detailId = "7"; PROPOSALS.detailAggregate = null; PROPOSALS.detailReviews = [];', sandbox);
check("v33 proposal legacy print still contains old 결과서 when no committee data", vm.runInContext('proposalPrintHtml(PROPOSALS.detail)', sandbox).includes("산업안전보건위원회 개선제안 심사 결과서") && !vm.runInContext('proposalPrintHtml(PROPOSALS.detail)', sandbox).includes("안전보건 개선제안 심사표(위원회 심사)"));

vm.runInContext('AUTH.user.role = "superadmin"; location.hash = "#/live"; render();', sandbox);
check("weather body renders", vm.runInContext('weatherBodyHtml()', sandbox).includes("실시간 현장 날씨") && vm.runInContext('weatherInfo(0).t', sandbox) === "맑음");location.hash = "#/live"; sandbox.render();
check("live page renders", view.innerHTML.includes('id="liveList"') && view.innerHTML.includes('id="liveInput"') && view.innerHTML.includes('type="submit"') && !sandbox.document.querySelector("#app").classList.contains("is-home-fit"));
check("live item html", vm.runInContext('liveItemHtml({id:1,authorId:2,authorName:"테스트",authorRole:"user",authorRoleLabel:"일반",deviceLabel:"모바일 · Android",content:"현장 확인",createdAt:new Date().toISOString(),timeLabel:"12/18 13:30",canDelete:true})', sandbox).includes("lc-del"));
location.hash = "#/patrol"; sandbox.render();
check("patrol form", view.innerHTML.includes('id="inspForm"') && view.innerHTML.includes('id="inspBefore"') && view.innerHTML.includes('id="inspAfter"'));
check("patrol mail toggle shows recipient (admin sees full address)", view.innerHTML.includes('class="mt-to"') && view.innerHTML.includes("받는 곳: minseok1004.song@humantss.com"));
vm.runInContext('AUTH.user.role = "user"; location.hash = "#/patrol"; render();', sandbox);
check("patrol mail toggle masks recipient for staff", view.innerHTML.includes("받는 곳: min***@humantss.com") && !view.innerHTML.includes("minseok1004.song@humantss.com"));
vm.runInContext('AUTH.user.role = "superadmin"; location.hash = "#/patrol"; render();', sandbox);
// 엑셀(CSV) 받기 — 관리자에게만 피드 헤더에 버튼, 일반 계정에는 미노출
check("patrol CSV button for admin", view.innerHTML.includes('id="patrolCsvLink"') && view.innerHTML.includes('href="/api/patrol-inspections.csv"') && view.innerHTML.includes("엑셀(CSV) 받기"));
check("patrol 의견청취 바로가기 + 순회점검별 연계 버튼", view.innerHTML.includes('href="#/risk-voice"') && (vm.runInContext('INSPECTIONS.length', sandbox) === 0 || view.innerHTML.includes('href="#/risk-voice?patrol=')));
vm.runInContext('AUTH.user.role = "user"; location.hash = "#/patrol"; render();', sandbox);
check("patrol CSV button hidden for staff", !view.innerHTML.includes('patrolCsvLink') && !view.innerHTML.includes("/api/patrol-inspections.csv"));
vm.runInContext('AUTH.user.role = "superadmin"; ISSUE_FILTER = "open"; location.hash = "#/issues"; render();', sandbox);
check("issues CSV button for admin follows status filter", view.innerHTML.includes('id="issCsvLink"') && view.innerHTML.includes('/api/issues.csv?status=open') && view.innerHTML.includes("엑셀(CSV) 받기"));
check("issues CSV url helper (all → no query)", vm.runInContext('ISSUE_FILTER = "all"; issuesCsvUrl()', sandbox) === "/api/issues.csv");
vm.runInContext('AUTH.user.role = "user"; location.hash = "#/issues"; render();', sandbox);
check("issues CSV button hidden for staff", !view.innerHTML.includes('issCsvLink') && !view.innerHTML.includes("/api/issues.csv"));
vm.runInContext('AUTH.user.role = "superadmin"; location.hash = "#/patrol"; render();', sandbox);
location.hash = "#/me"; sandbox.render();
check("me mail recipient form", view.innerHTML.includes('id="mailToForm"') && view.innerHTML.includes('id="mailToInput"') && view.innerHTML.includes('id="mailToBtn"') && view.innerHTML.includes('data-act="mailTest"'));
check("me password change card", view.innerHTML.includes('id="pwChangeForm"') && view.innerHTML.includes('id="pwCur"') && view.innerHTML.includes('id="pwNew"') && view.innerHTML.includes('id="pwNew2"'));
check("me admin users link (admin only)", view.innerHTML.includes('#/admin/users'));
check("me admin overview link (admin only)", view.innerHTML.includes('#/admin/overview') && view.innerHTML.includes("운영 현황·활동 이력"));
check("me mail recipient edit is admin-only (shown for admin)", view.innerHTML.includes('id="mailToForm"'));
vm.runInContext('AUTH.user.role = "user"; location.hash = "#/me"; render();', sandbox);
check("me mail recipient edit hidden for staff", !view.innerHTML.includes('id="mailToForm"') && view.innerHTML.includes("관리자만 변경할 수 있습니다"));
check("me admin links hidden for staff", !view.innerHTML.includes('#/admin/overview') && !view.innerHTML.includes('#/admin/users'));
vm.runInContext('AUTH.user.role = "superadmin"; location.hash = "#/me"; render();', sandbox);
check("me theme control (system/light/dark)", view.innerHTML.includes('id="themeCard"') && (view.innerHTML.match(/class="theme-opt(?: on)?"/g) || []).length === 3 && view.innerHTML.includes('data-act="themeSet"') && view.innerHTML.includes("시스템") && view.innerHTML.includes("라이트") && view.innerHTML.includes("다크"));

// 초기 비밀번호(사번) 로그인 배너 — mustChangePassword 가 켜지면 상단 배너 + #/me 버튼
vm.runInContext('AUTH.user.mustChangePassword = true; location.hash = "#/"; render();', sandbox);
const bannerHtml = sandbox.document.querySelector("#pwBanner").innerHTML;
check("initial password banner shown", bannerHtml.includes("초기 비밀번호(사번)로 로그인하셨습니다") && bannerHtml.includes('href="#/me"') && sandbox.document.querySelector("#pwBanner").hidden === false);
vm.runInContext('location.hash = "#/me"; render();', sandbox);
check("initial password banner on #/me has no duplicate link", sandbox.document.querySelector("#pwBanner").innerHTML.includes("초기 비밀번호(사번)") && !sandbox.document.querySelector("#pwBanner").innerHTML.includes('href="#/me"'));
vm.runInContext('AUTH.user.mustChangePassword = false; render();', sandbox);
check("initial password banner hidden after change", sandbox.document.querySelector("#pwBanner").hidden === true);

// 첫 로그인 개인정보 동의 게이트 — privacyAgreed=false 이면 다른 화면 전에 동의 카드만 보인다
vm.runInContext('AUTH.user.privacyAgreed = false; location.hash = "#/"; render();', sandbox);
const pGate = sandbox.document.querySelector("#privGate");
check("privacy gate shown before any screen for new user", pGate.hidden === false && sandbox.document.querySelector("#app").hidden === true && sandbox.document.querySelector("#login").hidden === true);
const pGateHtml = html.includes("id=\"privGate\"") ? html : "";
check("privacy gate content (items · purpose · retention · agree button)", pGateHtml.includes("개인정보 수집·이용 동의") && pGateHtml.includes("수집 항목") && pGateHtml.includes("이용 목적") && pGateHtml.includes("보유 기간") && pGateHtml.includes("id=\"pgAgree\"") && pGateHtml.includes("동의하고 계속하기") && pGateHtml.includes("시설보안 현장 운영 및 안전관리"));
vm.runInContext('AUTH.user.privacyAgreed = true; location.hash = "#/"; render();', sandbox);
check("privacy gate hidden after agreement", sandbox.document.querySelector("#privGate").hidden === true && sandbox.document.querySelector("#app").hidden === false);

// 관리자 계정·직원 관리 화면
location.hash = "#/admin/users"; sandbox.render();
check("admin users page renders", view.innerHTML.includes('id="adminSearchForm"') && view.innerHTML.includes('id="adminImportForm"') && view.innerHTML.includes('id="adminAddForm"') && view.innerHTML.includes('id="adminList"') && view.innerHTML.includes('/api/admin/users/import-template.csv'));
const auCard = vm.runInContext('adminUserCardHtml({id:9,loginId:"20261234",sabun:"20261234",name:"홍길동",team:"기흥1팀",part:"A1",shift:"주간",role:"user",active:true,mustChangePassword:true,locked:false,lastLoginLabel:null})', sandbox);
check("admin user card actions", auCard.includes('data-act="adminResetPw"') && auCard.includes('data-act="adminRole"') && auCard.includes('data-act="adminActive"') && auCard.includes("초기 비밀번호 미변경"));
const auCardLocked = vm.runInContext('adminUserCardHtml({id:10,loginId:"20261235",sabun:"20261235",name:"김잠김",role:"user",active:true,mustChangePassword:false,locked:true})', sandbox);
check("admin locked user card unlock action", auCardLocked.includes('data-act="adminUnlock"') && auCardLocked.includes("잠김"));
const auCardSelf = vm.runInContext('adminUserCardHtml({id:1,loginId:"kim.dh",sabun:"TSS-2016-0301",name:"김도현",role:"superadmin",active:true,mustChangePassword:false,locked:false})', sandbox);
check("admin self/superadmin protections in UI", !auCardSelf.includes('data-act="adminActive"') && !auCardSelf.includes('data-act="adminRole"'));
vm.runInContext('AUTH.user.role = "user"; location.hash = "#/admin/users"; render();', sandbox);
check("non-admin blocked from admin users page", view.innerHTML.includes("관리자만 볼 수 있는 화면입니다"));
check("admin users page has switch tab to overview", (() => { location.hash = "#/admin/users"; vm.runInContext('AUTH.user.role = "superadmin"; render();', sandbox); return view.innerHTML.includes('class="adm-tab" href="#/admin/overview"') && view.innerHTML.includes('class="adm-tab on" href="#/admin/users"'); })());

// 관리자 운영 현황·활동 이력 (#/admin/overview)
location.hash = "#/admin/overview"; sandbox.render();
const ovPage = view.innerHTML;
check("admin overview page renders shell", ["ovSummary", "ovStorage", "ovActivity", "ovTeams", "ovActForm", "ovActQ", "ovActFrom", "ovActTo", "ovActChips", "ovActList", "ovCsvLink"].every(id => ovPage.includes('id="' + id + '"')));
check("admin overview has switch tabs (overview active, users link)", ovPage.includes('class="adm-tab on" href="#/admin/overview"') && ovPage.includes('class="adm-tab" href="#/admin/users"'));
check("admin overview skeleton before data", ovPage.includes('class="sk sk-line') && !ovPage.includes("undefined"));
const ovSample = {
  generatedAt: "2026-12-19T00:00:00.000Z", ranges: {},
  accounts: { total: 750, active: 742, inactive: 8, mustChange: 121, changed: 629, activeSessions: 37, activeSessionUsers: 33, logins24h: 88, visits24h: 61,
    teams: [{ team: "기흥1팀", total: 300, active: 298, inactive: 2, mustChange: 50, changed: 250 }, { team: "", total: 5, active: 5, inactive: 0, mustChange: 0, changed: 5 }] },
  storage: {
    r2: { files: 120, bytes: 3221225472, quotaBytes: 10737418240, usedPct: 30, remainingBytes: 7516192768, overQuota: false, bytesLabel: "3 GB", quotaLabel: "10 GB", remainingLabel: "7 GB" },
    attachments: { total: 450, bytes: 3221225472, bytesLabel: "3 GB" },
    db: { kind: "pg", bytes: 104857600, quotaBytes: 536870912, usedPct: 19.5, remainingBytes: 432013312, overQuota: false, bytesLabel: "100 MB", quotaLabel: "512 MB", remainingLabel: "412 MB" }
  },
  activity: {
    today: { patrolInspections: 3, issues: { total: 2, open: 1, doing: 1, done: 0 }, liveComments: 12, posts: 0, postReads: 20 },
    week: { patrolInspections: 21, issues: { total: 9, open: 3, doing: 2, done: 4 }, liveComments: 64, posts: 2, postReads: 210 },
    total: { patrolInspections: 120, issues: { total: 33, open: 5, doing: 4, done: 24 }, liveComments: 400, posts: 55, postReads: 3100 }
  }
};
vm.runInContext('OV.data = ' + JSON.stringify(ovSample) + '; OV.loaded = true;', sandbox);
const ovAccHtml = vm.runInContext('ovAccountsHtml(OV.data)', sandbox);
check("overview accounts summary", ["750", "742", "121", "88", "37", "비밀번호 변경 완료", "83.9%", "width:83.9%"].every(t => ovAccHtml.includes(t)));
check("overview accounts footer separates logins and visits", ovAccHtml.includes("최근 24시간 로그인") && ovAccHtml.includes("88회") && ovAccHtml.includes("포털 접속") && ovAccHtml.includes("61회"));
// 운영 현황 실시간 자동 새로고침 — 5초 주기·일시정지 상태 표시
check("overview auto-refresh status pill (5s)", ovPage.includes('id="ovAuto"') && ovPage.includes("5초마다 자동 갱신") && ovPage.includes('data-act="ovRefresh"'));
check("overview auto-refresh timer constants/functions", vm.runInContext('OV_AUTO_MS === 5000 && typeof startOvAuto === "function" && typeof stopOvAuto === "function" && typeof ovAutoTick === "function" && typeof refreshOverviewSilent === "function" && typeof refreshActivitySilent === "function"', sandbox));
const autoOn = vm.runInContext('OV.auto.lastAt = new Date(2026, 11, 19, 10, 12, 5); document.hidden = false; ovAutoInnerHtml()', sandbox);
check("overview auto-refresh shows last updated time", autoOn.includes("5초마다 자동 갱신") && autoOn.includes("10:12:05 갱신"));
const autoHidden = vm.runInContext('document.hidden = true; ovAutoInnerHtml()', sandbox);
check("overview auto-refresh pauses when tab hidden", autoHidden.includes("탭 비활성 일시정지"));
const autoInput = vm.runInContext('document.hidden = false; document.activeElement = { tagName: "INPUT", closest: sel => sel === "#ovActForm" ? {} : null }; ovAutoInnerHtml()', sandbox);
check("overview auto-refresh pauses while search form focused", autoInput.includes("입력 중 일시정지") && vm.runInContext('ovAutoWhy()', sandbox) === "input");
const autoBtn = vm.runInContext('document.activeElement = { tagName: "BUTTON", closest: sel => sel === "#ovActForm" ? {} : null }; ovAutoWhy()', sandbox);
check("overview auto-refresh not paused by search button focus", autoBtn === "");
vm.runInContext('document.activeElement = undefined; OV.auto.lastAt = null;', sandbox);
check("overview auto-refresh resumes when idle", vm.runInContext('ovAutoWhy() === "" && ovAutoInnerHtml().includes("5초마다 자동 갱신")', sandbox));
const ovStoHtml = vm.runInContext('ovStorageHtml(OV.data)', sandbox);
check("overview storage r2 10GB + db 0.5GB bars", ["Cloudflare R2", "3 GB", "7 GB", "10 GB", "30%", "width:30%", "PostgreSQL", "100 MB", "512 MB", "412 MB", "width:19.5%", "450건"].every(t => ovStoHtml.includes(t)));
const ovActHtml = vm.runInContext('ovActivityHtml(OV.data)', sandbox);
check("overview activity summary today/week/total", ["포털 활동 요약", "오늘", "최근 7일", "누적", "120", "3,100", "순회점검 기록", "미조치", "조치 완료"].every(t => ovActHtml.includes(t)));
const ovTeamHtml = vm.runInContext('ovTeamsHtml(OV.data)', sandbox);
check("overview team table", ["팀별 참여 현황", "기흥1팀", "팀 미지정", "비밀번호 변경", "300", "250", "298"].every(t => ovTeamHtml.includes(t)));
const ovLogHtml = vm.runInContext('activityLogHtml({id:1,user_id:2,login_id:"kim.dh",sabun:"TSS-2016-0301",user_name:"김도현",team:"관리",role:"superadmin",action:"live.comment.create",actionLabel:"실시간 톡 메시지",category:"live",categoryLabel:"실시간 톡",target:"12",targetLabel:"메시지 #12",detail:"x",detailText:"기기=모바일 · Android; 길이=18",timeLabel:"12/19 09:06"})', sandbox);
check("activity log card", ["실시간 톡 메시지", "김도현", "관리 · 사번 TSS-2016-0301 · kim.dh", "대상", "메시지 #12", "상세", "기기=모바일 · Android; 길이=18", "12/19 09:06"].every(t => ovLogHtml.includes(t)));
check("admin overview date fields labelled", ovPage.includes('<span>시작일</span>') && ovPage.includes('<span>종료일</span>') && ovPage.includes('id="ovActFrom" type="date"') && ovPage.includes('id="ovActTo" type="date"'));
vm.runInContext('OV_ACT.q="김"; OV_ACT.cat="auth"; OV_ACT.from="2026-12-01"; OV_ACT.to="2026-12-19";', sandbox);
const csvU = vm.runInContext('activityCsvUrl()', sandbox);
check("activity CSV url carries filters", csvU.startsWith("/api/admin/activity.csv?") && csvU.includes("category=auth") && csvU.includes("from=2026-12-01") && csvU.includes("to=2026-12-19") && csvU.includes("q="));
vm.runInContext('OV_ACT.q=""; OV_ACT.cat="all"; OV_ACT.from=""; OV_ACT.to="";', sandbox);
const chips = vm.runInContext('ovCatChipsHtml()', sandbox);
check("activity category chips (11) with all selected", (chips.match(/data-act="ovCat"/g) || []).length === 11 && chips.includes('data-cat="duty"') && chips.includes('class="chip on" data-act="ovCat" data-cat="all"') && chips.includes('data-cat="admin"') && chips.includes('data-cat="handover"') && chips.includes('data-cat="feedback"') && chips.includes('data-cat="tbm"'));
location.hash = "#/admin/overview"; sandbox.render();
check("admin overview renders data when loaded", view.innerHTML.includes("750") && view.innerHTML.includes("Cloudflare R2") && view.innerHTML.includes("팀별 참여 현황"));
vm.runInContext('AUTH.user.role = "user"; location.hash = "#/admin/overview"; render();', sandbox);
check("non-admin blocked from admin overview (notice + home redirect)", view.innerHTML.includes("관리자만 볼 수 있는 화면입니다") && view.innerHTML.includes("잠시 후 홈으로 이동합니다") && sandbox.document.querySelector("#toast").innerHTML.includes("홈으로 이동합니다"));
vm.runInContext('AUTH.user.role = "superadmin"; OV.data = null; OV.loaded = false;', sandbox);
check("mail toggle reflects changed recipient", vm.runInContext('MAIL.loaded = true; MAIL.to = "soft8111@naver.com"; MAIL.toSource = "db"; mailToggleHtml("issueMail")', sandbox).includes("받는 곳: soft8111@naver.com"));
vm.runInContext('MAIL.loaded = false; MAIL.to = ""; MAIL.toSource = "";', sandbox);
location.hash = "#/issues"; sandbox.render();
check("issues form+filter", view.innerHTML.includes('id="issueForm"') && view.innerHTML.includes('data-act="issueFilter"'));
check("issue card status button", vm.runInContext('issueCardHtml({id:1,title:"테스트",location:"G1",status:"open",statusLabel:"미조치",timeLabel:"12/18 13:30",updatedLabel:"12/18 13:30",authorName:"테스트",photoUrl:"/api/attachments/1/view"})', sandbox).includes('data-act="issueNext"'));
check("issue filter state", vm.runInContext('ISSUE_FILTER = "all"; issuesBodyHtml()', sandbox).includes("전체") && vm.runInContext('issuesBodyHtml()', sandbox).includes("미조치"));

// 글쓰기 화면 (관리자)
location.hash = "#/write?kind=notice"; sandbox.render();
check("compose form renders", view.innerHTML.includes('id="composeForm"') && view.innerHTML.includes("제목"));
location.hash = "#/notice/p/n01"; sandbox.render();
check("admin sees edit/delete", view.innerHTML.includes('data-act="del"') && view.innerHTML.includes("#/write?edit=n01"));

// 공지 상세 — 이미지 첨부는 본문 아래 사진으로 바로 보이고, 파일 버튼·다운로드는 그대로 유지
const photoDetail = vm.runInContext(`(function(){
  const p = { id:"nphoto", kind:"notice", cat:"운영", title:"사진 첨부 테스트", summary:"사진 확인", body:"본문입니다.", author:"m1", date:"2026-12-18", views:0, status:"게시", state:"ok",
    files:[["현장 사진.png","png","120 KB",9001,1],["안내문.pdf","pdf","50 KB",9002,1],["샘플.jpg","jpg","10 KB",9003,0],["대문자.JPG","JPG","20 KB",9004,1]] };
  POSTS.push(p);
  try { return pageDetail("notice", "nphoto"); } finally { POSTS.pop(); }
})()`, sandbox);
check("image attachment rendered inline", photoDetail.includes('<img src="/api/attachments/9001/view"') && photoDetail.includes('href="/api/attachments/9001/view" target="_blank"'));
check("uppercase image ext rendered inline", photoDetail.includes('<img src="/api/attachments/9004/view"'));
check("non-image attachment not inlined", !photoDetail.includes('/api/attachments/9002/view'));
check("demo attachment not inlined", !photoDetail.includes('/api/attachments/9003/view'));
check("download buttons kept for all files", (photoDetail.match(/data-act="file"/g) || []).length === 4);

// ===== 운영·현장 기능 4종 (공지 읽음 · 교대 인수인계 · 오류·건의함 · 앱 추가 안내) =====
// 1) 공지 읽음 확인 — 카드의 '읽음 N / 전체 M명', 관리자만 읽음 현황 버튼
vm.runInContext('NOTICE_STATS = Object.assign({}, NOTICE_STATS, { n01: { read: 3, total: 12 }, n02: { read: 12, total: 12 } });', sandbox);
check("notice read text helper", vm.runInContext('noticeReadText("n01")', sandbox) === "읽음 3 / 전체 12명" && vm.runInContext('noticeStat("n02").read', sandbox) === 12);
vm.runInContext('LIST.kind="notice"; LIST.q=""; LIST.cat=""; LIST.pin=false; LIST.sort="latest"; LIST.page=1; paintList();', sandbox);
const noticeListHtml = sandbox.document.querySelector("#listBody").innerHTML;
check("notice list card shows 읽음 N / 전체 M명", noticeListHtml.includes("읽음 3 / 전체 12명") && noticeListHtml.includes("nr-stat"));
check("notice list admin sees 읽음 현황 button", noticeListHtml.includes('data-act="noticeReads" data-id="n01"') && noticeListHtml.includes("읽음 현황") && noticeListHtml.includes('class="li nr-row'));
vm.runInContext('AUTH.user.role = "user"; paintList();', sandbox);
const noticeListStaff = sandbox.document.querySelector("#listBody").innerHTML;
check("notice list staff hides 읽음 현황 button (still shows count)", !noticeListStaff.includes('data-act="noticeReads"') && noticeListStaff.includes("읽음 3 / 전체 12명"));
vm.runInContext('AUTH.user.role = "superadmin";', sandbox);

location.hash = "#/notice/p/n01"; sandbox.render();
check("notice detail shows read stat (once) + admin 읽음 현황", view.innerHTML.includes('id="noticeReadStat"') && (view.innerHTML.match(/읽음 3 \/ 전체 12명/g) || []).length === 1 && view.innerHTML.includes('data-act="noticeReads" data-id="n01"'));
vm.runInContext('AUTH.user.role = "user"; location.hash = "#/notice/p/n01"; render();', sandbox);
check("notice detail staff has no 읽음 현황 button", !view.innerHTML.includes('data-act="noticeReads"') && view.innerHTML.includes('id="noticeReadStat"'));
vm.runInContext('AUTH.user.role = "superadmin";', sandbox);

const nrBody = vm.runInContext('noticeReadsBodyHtml({ notice:{id:"n01"}, total:2, readers:[{name:"김도현", sabun:"TSS-2016-0301", team:"관리", shift:"", part:"", readLabel:"12/19 10:05"}], unread:[{name:"이지현", sabun:"TSS-2019-0412", team:"주간조", shift:"주간", part:""}] })', sandbox);
check("notice reads panel: counts + unread list + CSV link", nrBody.includes("읽음 1") && nrBody.includes("전체 2명") && nrBody.includes("미열람 1명") && nrBody.includes("이지현") && nrBody.includes("김도현") && nrBody.includes("/api/notices/n01/reads.csv") && nrBody.includes("엑셀(CSV) 다운로드"));
check("notice reads panel all-read state", vm.runInContext('noticeReadsBodyHtml({ notice:{id:"n01"}, total:1, readers:[{name:"김도현", readLabel:"12/19 10:05"}], unread:[] })', sandbox).includes("모두 읽음"));
check("shell has noticeReadsSheet + closeReads", html.includes('id="noticeReadsSheet"') && html.includes('data-act="closeReads"') && html.includes('id="noticeReadsBody"'));

// 2) 구역별 교대 인수인계 (#/handover)
location.hash = "#/handover"; sandbox.render();
const hoPage = view.innerHTML;
check("handover page: form (zone·shift·content) + zones + shifts", ["handoverForm", "hoZone", "hoShift", "hoContent", "정문", "서문", "검색대", "주간", "야간", "교대", "인수인계 남기기"].every(t => hoPage.includes(t)));
check("handover route title/crumb", sandbox.document.title.includes("교대 인수인계") && crumb.innerHTML.includes("교대 인수인계") && vm.runInContext('titleFor(["handover"])', sandbox).includes("교대 인수인계"));
const hoWait = vm.runInContext('handoverCardHtml({id:5, zone:"정문", shift:"주간", content:"차량 2대 등록", authorName:"김도현", timeLabel:"12/19 09:00", acked:false, canAck:true, mine:false})', sandbox);
check("handover card: 다른 근무자에게 인계 확인 버튼", hoWait.includes('data-act="handoverAck" data-id="5"') && hoWait.includes("인계 확인") && hoWait.includes("정문") && hoWait.includes("주간조") && hoWait.includes("확인 대기"));
const hoAck = vm.runInContext('handoverCardHtml({id:5, zone:"검색대", shift:"야간", content:"이상 없음", authorName:"김도현", timeLabel:"12/19 09:00", acked:true, canAck:false, mine:false, ackByName:"이지현", ackLabel:"12/19 18:05"})', sandbox);
check("handover card: 확인 완료 표시(확인자·시각)", hoAck.includes("이지현") && hoAck.includes("12/19 18:05 확인") && hoAck.includes("is-acked") && !hoAck.includes('data-act="handoverAck"'));
const hoMine = vm.runInContext('handoverCardHtml({id:6, zone:"정문", shift:"주간", content:"내 글", authorName:"김도현", timeLabel:"12/19 09:00", acked:false, canAck:false, mine:true})', sandbox);
check("handover card: 내 글은 다음 조 대기 표시", hoMine.includes("다음 조 근무자 확인 대기") && hoMine.includes("내가 작성") && !hoMine.includes('data-act="handoverAck"'));
vm.runInContext('HANDOVERS.items = [{id:5, zone:"정문", shift:"주간", content:"차량 2대", authorName:"김도현", timeLabel:"12/19 09:00", acked:false, canAck:true, mine:false}]; HANDOVERS.loaded = true; HANDOVERS.zone = "all"; paintHandovers();', sandbox);
check("handover list + zone chips render", sandbox.document.querySelector("#handoverList").innerHTML.includes("차량 2대") && sandbox.document.querySelector("#hoChips").innerHTML.includes('data-act="hoFilter" data-zone="정문"'));
vm.runInContext('HANDOVERS.zone = "서문"; paintHandovers();', sandbox);
check("handover zone filter", sandbox.document.querySelector("#handoverList").innerHTML.includes("서문 구역 인수인계가 없습니다"));
vm.runInContext('HANDOVERS.zone = "all"; HANDOVERS.items = []; HANDOVERS.loaded = false;', sandbox);
check("handover/feedback/read functions exist", vm.runInContext('typeof markNoticeRead === "function" && typeof openNoticeReads === "function" && typeof onHandoverSubmit === "function" && typeof onFeedbackSubmit === "function" && typeof loadHandovers === "function"', sandbox));

// 3) 포털 오류·건의함 + 바탕화면(홈 화면) 앱 추가 10초 안내 (#/menu · #/me)
location.hash = "#/menu"; sandbox.render();
check("menu has install guide card (10초)", view.innerHTML.includes('id="installGuideCard"') && view.innerHTML.includes('<details class="fold is-card ig-card"') && view.innerHTML.includes("바탕화면에 앱으로 추가하기") && view.innerHTML.includes("10초") && view.innerHTML.includes("안드로이드 · 크롬") && view.innerHTML.includes("삼성 인터넷") && view.innerHTML.includes("아이폰 · 사파리"));
check("install guide has position/order detail", view.innerHTML.includes("오른쪽 위") && view.innerHTML.includes("오른쪽 아래") && view.innerHTML.includes("아래 가운데") && view.innerHTML.includes("홈 화면에 추가") && view.innerHTML.includes("공유 버튼") && view.innerHTML.includes("위로 올려"));
check("menu has feedback form", view.innerHTML.includes('id="feedbackForm"') && /<details[^>]*id="feedbackCard"/.test(view.innerHTML) && view.innerHTML.includes("포털 오류·건의 보내기") && view.innerHTML.includes('id="fbCategory"') && view.innerHTML.includes("오류") && view.innerHTML.includes("건의") && view.innerHTML.includes('id="fbSubmit"'));
location.hash = "#/me"; sandbox.render();
check("me has install guide card + feedback form", view.innerHTML.includes('id="installGuideCard"') && view.innerHTML.includes('id="feedbackForm"') && view.innerHTML.includes("바탕화면에 앱으로 추가하기"));
const fbDoneHtml = vm.runInContext('fbItemHtml({id:3, category:"오류", content:"사진이 두 번 올라가요", userName:"이지현", timeLabel:"12/19 10:00", status:"open", statusLabel:"접수"})', sandbox);
check("admin feedback item: open → 처리완료 button", fbDoneHtml.includes('data-act="fbDone" data-id="3"') && fbDoneHtml.includes("처리완료") && fbDoneHtml.includes("사진이 두 번 올라가요") && fbDoneHtml.includes("이지현"));
const fbClosed = vm.runInContext('fbItemHtml({id:3, category:"건의", content:"근무표 색 구분", userName:"이지현", timeLabel:"12/19 10:00", status:"done", statusLabel:"처리완료", resolvedLabel:"12/19 11:00"})', sandbox);
check("admin feedback item: done → 다시 열기 button + resolved time", fbClosed.includes('data-act="fbReopen" data-id="3"') && fbClosed.includes("12/19 11:00 처리완료") && !fbClosed.includes('data-act="fbDone"'));
vm.runInContext('ADMIN_FEEDBACKS.items = [{id:3, category:"오류", content:"사진이 두 번 올라가요", userName:"이지현", timeLabel:"12/19 10:00", status:"open", statusLabel:"접수"}]; ADMIN_FEEDBACKS.summary = { total:1, open:1, done:0 }; ADMIN_FEEDBACKS.loaded = true; ADMIN_FEEDBACKS.err = "";', sandbox);
const fbCardHtml = vm.runInContext('ovFeedbacksHtml()', sandbox);
check("admin overview feedback panel", fbCardHtml.includes("포털 오류·건의 접수") && fbCardHtml.includes("접수 1 · 처리완료 0") && fbCardHtml.includes('data-act="fbDone"'));
location.hash = "#/admin/overview"; sandbox.render();
check("admin overview has backup button + feedbacks section", view.innerHTML.includes('id="ovBackupLink"') && view.innerHTML.includes('href="/api/admin/backup.json"') && view.innerHTML.includes("전체 데이터 백업 받기") && view.innerHTML.includes('id="ovFeedbacks"') && view.innerHTML.includes("포털 오류·건의 접수"));
vm.runInContext('ADMIN_FEEDBACKS.items = []; ADMIN_FEEDBACKS.summary = { total:0, open:0, done:0 }; ADMIN_FEEDBACKS.loaded = false;', sandbox);

// ===== 시안·데모 메뉴 → 준비 중 전환 (안전자료실·조직도·회사소개·보고서 제외 4개) =====
for (const h of ["#/shift/table", "#/shift", "#/gates", "#/access"]) {
  location.hash = h; sandbox.render();
  const out = view.innerHTML;
  check("soon screen " + h, out.includes('class="soon-ico"') && out.includes("준비 중입니다") && out.includes("soon-card") && out.includes('href="#/"') && out.includes('data-to="#/"') && out.includes("홈으로") && out.includes('data-to="#/menu"') && out.includes("전체메뉴"));
}
location.hash = "#/shift/table"; sandbox.render();
check("soon screen names the menu + title/crumb", view.innerHTML.includes("주간 근무표") && sandbox.document.title.includes("준비 중") && crumb.innerHTML.includes("준비 중") && vm.runInContext('titleFor(["shift","table"])', sandbox).includes("주간 근무표"));
location.hash = "#/about/org"; sandbox.render();
check("조직도(#/about/org) is not soon screen", !view.innerHTML.includes("soon-card") && !view.innerHTML.includes("준비 중입니다") && sandbox.document.title.includes("조직도") && !sandbox.document.title.includes("준비 중") && crumb.innerHTML.includes("조직도") && vm.runInContext('soonInfo(["about","org"])', sandbox) === null);

// ===== 회사 소개 (#/about) 정식 오픈 — 휴먼TSS 공식 홈페이지(humantss.com) 기준 =====
location.hash = "#/about"; sandbox.render();
const aboutHtml = view.innerHTML;
check("#/about is not soon screen (정식 오픈)", !aboutHtml.includes("soon-card") && !aboutHtml.includes("준비 중입니다") && aboutHtml.includes("abt-hero") && vm.runInContext('soonInfo(["about"])', sandbox) === null);
check("about page title/crumb", sandbox.document.title === "HS2사업팀 소개 · 휴먼TSS 시설·안전 포털" && crumb.innerHTML.includes("HS2사업팀 소개") && vm.runInContext('titleFor(["about"])', sandbox) === "HS2사업팀 소개 · 휴먼TSS 시설·안전 포털");
check("about hero: company intro + customer philosophy", aboutHtml.includes('id="abtHeroTitle"') && aboutHtml.includes("휴먼TSS") && aboutHtml.includes("한국안전시스템") && aboutHtml.includes("에스원") && aboutHtml.includes("50년 이상") && aboutHtml.includes("관계사·협력사") && aboutHtml.includes("모두가 고객"));
check("about KPI 4: 50년+ · 2,500명 · 27개 · 1,800억+", (aboutHtml.match(/class="abt-kpi"/g) || []).length === 4 && ["50<em>년+</em>", "2,500<em>명</em>", "27<em>개</em>", "1,800<em>억+</em>", "보안 노하우", "임직원", "사업장", "매출액", "해외(베트남)"].every(t => aboutHtml.includes(t)));
check("about official homepage link (new tab, noopener)", aboutHtml.includes('href="https://humantss.com/" target="_blank" rel="noopener noreferrer"'));
check("about 7 business areas: cards + titles + tags", (aboutHtml.match(/class="card abt-biz/g) || []).length === 7 && ["7대 핵심 사업분야", "출입인원 검색", "고객자산 및 보안물품 검색", "차량 및 적재물품 검색", "방문객 출입서비스", "관제센터 운영 및 비상상황 대응", "사내·외 구역 보안 입회", "보안 컨설팅", "인원게이트", "금속 · X-ray", "안면인식", "스마트검색", "V2", "전산 반/출입", "VPS", "DPT", "아마노 시스템", "볼라드", "반/출입 단말기", "출입증 발급", "물품 봉인·보관", "위치안내", "24시간 CCTV", "적외선 · 광케이블 감지기", "사업장 내·외부", "보안 입회지원", "보안 현황 분석", "가이드라인", "보안 솔루션"].every(t => aboutHtml.includes(t)));
check("about education: training system items", ["교육·인재 육성 체계", "신입 · 기존 사원 교육", "보안장비 운용 · 판독", "M/D · S/G · X-Ray", "인원검색 · 고객응대(CS)", "산업안전 · 위험성평가", "위험성평가", "온라인 수강", "자격증 취득 상점"].every(t => aboutHtml.includes(t)) && (aboutHtml.match(/class="abt-edu-row/g) || []).length === 5);
check("about contact: address · transit · tel/fax · site button", aboutHtml.includes("(우 16571)") && aboutHtml.includes("경기도 수원시 권선구 권광로 141, 8층") && aboutHtml.includes("서울보증보험 빌딩") && aboutHtml.includes("수원시청역 3번 출구") && aboutHtml.includes('href="tel:031-299-0299"') && aboutHtml.includes("031-299-0299") && aboutHtml.includes("031-299-0290") && aboutHtml.includes("공식 홈페이지 바로가기") && aboutHtml.includes('rel="noopener noreferrer"'));
check("about page functions exist", vm.runInContext('typeof pageCompanyAbout === "function" && typeof ABOUT_KPIS === "object" && ABOUT_KPIS.length === 4 && ABOUT_BIZ.length === 7 && ABOUT_EDU.length === 5', sandbox));
location.hash = "#/about/member/m1"; sandbox.render();
check("#/about/member/... stays safe soon screen", view.innerHTML.includes("soon-card") && view.innerHTML.includes("준비 중입니다") && sandbox.document.title.includes("준비 중") && vm.runInContext('JSON.stringify(soonInfo(["about","member","m1"]))', sandbox).includes("about-member"));
location.hash = "#/about"; sandbox.render();
for (const h of ["#/", "#/live", "#/patrol", "#/issues", "#/handover", "#/board", "#/tbm", "#/me", "#/admin/overview", "#/admin/users"]) {
  location.hash = h; sandbox.render();
  check("real route kept " + h, !view.innerHTML.includes("soon-card"));
}

// ===== 보고서 · 통계 (#/reports) 정식 오픈 — 실제 DB 집계 대시보드 =====
location.hash = "#/reports"; sandbox.render();
const repShell = view.innerHTML;
check("reports page shell: title/crumb/chips/export/print, not soon", sandbox.document.title === "보고서·통계 · 휴먼TSS 시설·안전 포털" && vm.runInContext('titleFor(["reports"])', sandbox) === "보고서·통계 · 휴먼TSS 시설·안전 포털" && crumb.innerHTML.includes("보고서·통계") && repShell.includes("rep-page") && !repShell.includes("soon-card") && !repShell.includes("준비 중입니다") && repShell.includes("보고서를 집계하는 중입니다") && ["이번 주", "이번 달", "최근 30일"].every(t => repShell.includes(">" + t + "</button>")) && repShell.includes('data-act="repRange" data-range="week"') && repShell.includes('data-act="repRange" data-range="month"') && repShell.includes('data-act="repRange" data-range="30d"') && repShell.includes('class="chip on" data-act="repRange" data-range="month"') && repShell.includes('id="repCsvLink"') && repShell.includes('href="/api/reports/summary.csv?range=month"') && repShell.includes('data-act="print"') && repShell.includes("CSV 내보내기") && repShell.includes("인쇄 / PDF 저장"));
check("reports route helpers/menu/soonInfo", vm.runInContext('soonInfo(["reports"]) === null && soonInfo(["reports","list"]) === null && typeof pageReports === "function" && typeof loadReport === "function" && typeof hydrateReports === "function" && typeof reportBodyHtml === "function" && typeof repTrendHtml === "function" && typeof repHBarHtml === "function" && typeof repRangeNote === "function" && REP_RANGES.length === 3 && REPORT.range === "month" && JSON.stringify(menuGroups().find(g => g.k === "safety").items.find(i => i.to === "#/reports")).indexOf("soon") < 0 && repCsvUrl() === "/api/reports/summary.csv?range=month"', sandbox));
const repFixture = {
  ok: true, generatedAt: "2026-12-20T05:00:00.000Z", generatedLabel: "2026-12-20 14:00:00",
  range: { key: "month", label: "이번 달", from: "2026-12-01", to: "2026-12-31", days: 31 },
  patrol: {
    total: 12, flagged: 3, needsAction: 1, resolved: 2,
    daily: Array.from({ length: 31 }, (_, i) => ({ date: "2026-12-" + String(i + 1).padStart(2, "0"), count: i === 1 ? 2 : i === 2 ? 5 : 0, flagged: i === 1 ? 1 : i === 2 ? 2 : 0 })),
    byZone: [{ zone: "G1 검색대", count: 6 }, { zone: "정문", count: 4 }, { zone: "주차장", count: 2 }]
  },
  issues: { total: 5, open: 1, doing: 1, done: 3, doneRate: 60, byStatus: [
    { key: "done", label: "조치 완료", count: 3, pct: 60 }, { key: "doing", label: "조치 중", count: 1, pct: 20 }, { key: "open", label: "미조치", count: 1, pct: 20 }
  ] },
  tbm: { sessions: 3, closed: 1, invites: 10, signed: 8, unsigned: 2, signRate: 80, guests: 2 },
  handovers: { total: 4, acked: 3, ackRate: 75 },
  notices: { activeUsers: 20, recentCount: 2, avgReadRate: 55, recent: [
    { id: "n01", title: "연말연시 출입통제 안내", publishedAt: "2026-12-18", read: 14, total: 20, pct: 70 },
    { id: "n02", title: "동절기 근무복 착용 안내", publishedAt: "2026-12-15", read: 8, total: 20, pct: 40 }
  ] },
  teams: [{ team: "주간조", members: 5, patrols: 6, issues: 2, tbmSigned: 3, total: 11 }, { team: "관리", members: 2, patrols: 1, issues: 1, tbmSigned: 1, total: 3 }]
};
vm.runInContext('REPORT.range = "month"; REPORT.loaded = true; REPORT.err = ""; REPORT.data = ' + JSON.stringify(repFixture) + ';', sandbox);
const repHtml = vm.runInContext('reportBodyHtml()', sandbox);
const repPage = vm.runInContext('pageReports()', sandbox);
check("reports KPI 4 (순회점검·이슈 처리율·TBM 서명률·공지·인수인계)", (repHtml.match(/class="rep-kpi /g) || []).length === 4 && ["t-brand", "t-ok", "t-cyan", "t-violet", "순회점검", "이상·조치 필요 3건 · 조치 후 사진 2건", "이슈 처리율", "60<em>%</em>", "조치 완료 3 · 조치 중 1 · 미조치 1", "TBM 서명률", "80<em>%</em>", "개설 3회차 · 서명 8/10명", "공지·인수인계", "최근 공지 평균 열람률 55%"] .every(t => repHtml.includes(t)));
check("reports 순회점검 일자별 추이 막대(31일) + 이상 표시 + 구역별 가로 막대", (repHtml.match(/class="rep-trend-col/g) || []).length === 31 && (repHtml.match(/class="rep-trend-fill"/g) || []).length === 2 && (repHtml.match(/class="rep-trend-flag"/g) || []).length === 2 && repHtml.includes("rep-trend-bars is-dense") && repHtml.includes("title=\"2026-12-03 · 점검 5건 · 이상 2건\"") && repHtml.includes('style="height:100%"') && (repHtml.match(/class="rep-hbar"/g) || []).length === 6 && repHtml.includes("G1 검색대") && repHtml.includes("6건") && repHtml.includes("전체 점검") && repHtml.includes("이상·조치 필요"));
check("reports 이슈 현황(처리율·상태별 가로 막대)", repHtml.includes("처리율 · 조치 완료 3/5건") && repHtml.includes("조치 완료") && repHtml.includes("3건 · 60%") && repHtml.includes("조치 중") && repHtml.includes("1건 · 20%") && repHtml.includes("미조치") && repHtml.includes('class="rep-hbar-fill is-ok"') && repHtml.includes('class="rep-hbar-fill is-warn"') && repHtml.includes('class="rep-hbar-fill is-bad"'));
check("reports 모바일 TBM(서명률·게스트·마감)", repHtml.includes("자필 서명률 · 8/10명") && repHtml.includes('aria-label="TBM 서명률 80%"') && repHtml.includes("style=\"width:80%\"") && repHtml.includes("외부 게스트(QR) 서명") && repHtml.includes("2건") && repHtml.includes("마감된 회차") && repHtml.includes("1/3") && repHtml.includes("개설 3회차"));
check("reports 인수인계·공지 열람률", repHtml.includes("기간 내 인수인계") && repHtml.includes("인계 확인 (75%)") && repHtml.includes("최근 공지 평균 열람률") && repHtml.includes("활성 계정 20명 기준") && repHtml.includes("연말연시 출입통제 안내") && repHtml.includes("70%") && repHtml.includes("읽음 14 / 활성 20명") && repHtml.includes("동절기 근무복 착용 안내") && repHtml.includes("40%"));
check("reports 팀별 활동 요약 표", repHtml.includes('<table class="rep-table">') && ["팀 / 부서", "인원", "순회점검", "이슈", "TBM 참여", "주간조", "관리"].every(t => repHtml.includes(t)) && repHtml.includes(">5</td>") && repHtml.includes(">6</td>") && repHtml.includes(">3</td>") && repHtml.includes("2개 팀"));
check("reports print header/footnote + period note", repHtml.includes("rep-print-only") && repHtml.includes("휴먼TSS 시설·안전 포털 — 보고서·통계") && repHtml.includes("조회 기간: 2026.12.01 – 12.31 · 이번 달") && repHtml.includes("집계 기준") && repHtml.includes("2026.12.20 14:00:00") && repPage.includes("repBody") && repPage.includes("2026.12.01 – 12.31 · 이번 달"));
check("reports loading/error/retry states", vm.runInContext('REPORT.loaded = false; reportBodyHtml()', sandbox).includes("보고서를 집계하는 중입니다") && (function(){ const eh = vm.runInContext('REPORT.loaded = true; REPORT.err = "연결 실패"; reportBodyHtml()', sandbox); return eh.includes("보고서를 불러오지 못했습니다") && eh.includes("연결 실패") && eh.includes('data-act="repRetry"') && eh.includes("다시 불러오기"); })());
// 기간 변경 시 CSV 링크·범위 문구가 함께 바뀐다
vm.runInContext('REPORT.err = ""; REPORT.data = ' + JSON.stringify(repFixture) + '; REPORT.range = "week";', sandbox);
check("reports range switch updates CSV url", vm.runInContext('repCsvUrl()', sandbox) === "/api/reports/summary.csv?range=week");
vm.runInContext('REPORT.data = Object.assign({}, REPORT.data, { proposals: { total: 4, submitted: 1, reviewing: 1, adopted: 1, hold: 1, adoptRate: 25, grades: { S: 1, A: 1, B: 1, C: 0 }, avgScore: 82, byStatus: [{ key: "adopted", label: "채택·시행", count: 1, pct: 25 }], byCategory: [] }, riskOpinions: { total: 3, open: 1, linked: 1, resolved: 1, resolveRate: 33, high: 1, mid: 1, low: 1, photos: 2, linkedPatrol: 1, byStatus: [{ key: "resolved", label: "조치 완료", count: 1, pct: 33 }], byLevel: [] }, keeperLogs: { total: 5, pending: 2, confirmed: 3, confirmRate: 60, days: 2, warn: 3, bad: 1, byItem: [{ key: "equip", label: "검색대·장비 안전", warn: 3, bad: 1, issueRate: 80 }], byStatus: [] } });', sandbox);
const fpRep = vm.runInContext('reportBodyHtml()', sandbox);
check("reports v29 cards (개선제안 · 의견청취 · 안전지킴이)", fpRep.includes("개선제안 등급 심사") && fpRep.includes("채택률 · 채택 1/4건 · 평균 82점") && fpRep.includes("S 등급") && fpRep.includes("위험성평가 의견청취") && fpRep.includes("조치율 · 조치 완료 1/3건") && fpRep.includes("사진 첨부") && fpRep.includes("순회점검 연계") && fpRep.includes("안전지킴이 활동보고서") && fpRep.includes("확인율 · 확인 완료 3/5건") && fpRep.includes("주의 3 · 불량 1") && fpRep.includes("검색대·장비") && fpRep.includes("4건 (3/1)") && fpRep.includes("제안") && fpRep.includes("지킴이"));
const repOff = vm.runInContext('REPORT.data.proposals.official = { graded: 2, grades: [{ key: "가", count: 0 }, { key: "나", count: 2 }, { key: "다", count: 0 }, { key: "라", count: 0 }] }; reportBodyHtml()', sandbox);
const repOffOnly = vm.runInContext('REPORT.data.proposals.grades = { S: 0, A: 0, B: 0, C: 0 }; reportBodyHtml()', sandbox);
check("reports 위원회 심사표 등급(가·나·다·라) 표시 · 심사 입력 등급은 있을 때만", ["가 등급", "나 등급", "다 등급", "라 등급", "2건 심사"].every(t => repOff.includes(t)) && repOff.includes("<b>2</b><span>나 등급</span>") && repOff.includes("S 등급") && repOff.includes("3건 입력") && repOffOnly.includes("나 등급") && !repOffOnly.includes("S 등급"));
const repZero = vm.runInContext('(function(){ const keep = REPORT.data; REPORT.data = Object.assign({}, keep, { issues: { total: 0, open: 0, doing: 0, done: 0, doneRate: 0, byStatus: [] } }); const h = reportBodyHtml(); REPORT.data = keep; return h; })()', sandbox);
check("reports 대상이 없으면 0% 대신 '-'", repZero.includes('<b>-</b><span>처리율 · 조치 완료 0/0건</span>') && repZero.includes('<b class="rep-kpi-v">-<em></em></b>'));
vm.runInContext('REPORT.range = "month"; REPORT.loaded = true;', sandbox);
// 하위 경로(#/reports/list · /p/:id)는 기존 보고서 문서 화면으로 동작
location.hash = "#/reports/list"; sandbox.render();
check("#/reports/list renders report post list (not dashboard/soon)", !view.innerHTML.includes("soon-card") && vm.runInContext('typeof LIST !== "undefined" && LIST.kind', sandbox) === "report" && vm.runInContext('filterPosts().length', sandbox) >= 1);
location.hash = "#/reports/p/r01"; sandbox.render();
check("#/reports/p/:id renders report post detail", view.innerHTML.includes("article") && sandbox.document.title.includes(vm.runInContext('byId("r01").title', sandbox)) && crumb.innerHTML.includes("보고서"));
location.hash = "#/reports"; sandbox.render();

// ===== 안전자료실 (#/safety) 정식 오픈 — 실제 DB(posts kind=safety) 기반 자료실 =====
location.hash = "#/safety"; sandbox.render();
const sfShell = view.innerHTML;
check("safety page shell: title/crumb/heading/search/chips/new, not soon", sandbox.document.title === "안전자료실 · 휴먼TSS 시설·안전 포털" && vm.runInContext('titleFor(["safety"])', sandbox) === "안전자료실 · 휴먼TSS 시설·안전 포털" && crumb.innerHTML.includes("안전자료실") && sfShell.includes("sf-page") && !sfShell.includes("soon-card") && !sfShell.includes("준비 중입니다") && sfShell.includes('<h2 class="ptitle">안전자료실</h2>') && sfShell.includes('id="safetyQ"') && sfShell.includes('id="safetyList"') && sfShell.includes('id="safetyCount"') && sfShell.includes('id="safetyNewBtn"') && sfShell.includes('href="#/write?kind=safety"') && sfShell.includes("새 자료 등록"));
check("safety route helpers/menu/soonInfo", vm.runInContext('soonInfo(["safety"]) === null && soonInfo(["safety","list"]) === null && soonInfo(["safety","p","f01"]) === null && typeof pageSafety === "function" && typeof paintSafetyList === "function" && typeof safetyListHtml === "function" && typeof safetyCatMeta === "function" && typeof bumpSafetyView === "function" && SAFETY_CATS.length === 5 && JSON.stringify(menuGroups().find(g => g.k === "safety").items.find(i => i.to === "#/safety")).indexOf("soon") < 0', sandbox));
const sfCatLabels = ["전체", "보안장비·검색", "SOP·매뉴얼", "비상·안전수칙", "교육·체크리스트"];
check("safety category filter chips (5) with 전체 selected", (sfShell.match(/data-act="safetyCat"/g) || []).length === 5 && sfCatLabels.every(t => sfShell.includes(">" + t + ' <span class="n">')) && sfShell.includes('class="chip on" data-act="safetyCat" data-cat="" aria-pressed="true"') && sfShell.includes('data-act="safetyCat" data-cat="보안장비·검색"') && sfShell.includes('data-act="safetyCat" data-cat="SOP·매뉴얼"') && sfShell.includes('data-act="safetyCat" data-cat="비상·안전수칙"') && sfShell.includes('data-act="safetyCat" data-cat="교육·체크리스트"'));
const sfData = JSON.parse(vm.runInContext('JSON.stringify((function(){ const s = POSTS.filter(p => p.kind === "safety"); const cats = {}; s.forEach(p => cats[p.cat] = (cats[p.cat]||0)+1); return { total: s.length, cats: cats, ids: s.map(p=>p.id).sort(), pinned: s.filter(p=>p.pinned).map(p=>p.id).sort(), legacy: s.filter(p=>["매뉴얼","서식","교육","법령"].includes(p.cat)).length, withFiles: s.filter(p=>(p.files||[]).length>0).map(p=>p.id).sort() }; })())', sandbox));
const sfCatsExpected = ["보안장비·검색", "SOP·매뉴얼", "비상·안전수칙", "교육·체크리스트"].sort().join("|");
check("safety seed: 실무 4분류로 정리 + 기본 자료 f13~f17 + KOSHA f18~f20 + 필독 핀 + 실제 첨부", sfData.total >= 20 && Object.keys(sfData.cats).sort().join("|") === sfCatsExpected && Object.values(sfData.cats).every(n => n >= 1) && ["f13", "f14", "f15", "f16", "f17", "f18", "f19", "f20"].every(id => sfData.ids.includes(id)) && sfData.legacy === 0 && sfData.pinned.includes("f13") && sfData.pinned.includes("f01") && sfData.withFiles.includes("f13") && sfData.withFiles.includes("f16"), JSON.stringify(sfData));
const sfCards = (sfShell.match(/class="card hoverable sf-card/g) || []).length;
check("safety cards = all safety posts, pinned first with 필독 badge", sfCards === sfData.total && sfShell.includes("sf-card is-pin") && sfShell.includes('class="sf-pin"') && sfShell.includes(">필독</span>") && sfShell.indexOf("M/D · S/G · X-Ray 보안장비 기본 점검") < sfShell.indexOf("야간 순찰 표준 절차서") && sfShell.includes("박세윤") && sfShell.includes("2026.12.20") && sfShell.includes("출근 직후와 교대 인계 때 3분 안에") && sfShell.includes("첨부 2개") && sfShell.includes("첨부 1개") && !sfShell.includes("첨부 0개") && (sfShell.match(/sf-files is-has/g) || []).length === sfData.withFiles.length, sfCards + "/" + sfData.total);
check("safety cards have category badge + author + date + file count + views", (sfShell.match(/class="sf-cat t-/g) || []).length === sfData.total && sfShell.includes('class="sf-cat t-brand"') && sfShell.includes('class="sf-cat t-cyan"') && sfShell.includes('class="sf-cat t-warn"') && sfShell.includes('class="sf-cat t-ok"') && sfShell.includes('class="sf-foot"') && sfShell.includes("sf-files is-has") && sfShell.includes('class="sf-views"'));
// 분류 칩 필터
vm.runInContext('SAFETY.cat = "보안장비·검색"; SAFETY.q = ""; paintSafetyList();', sandbox);
const sfFiltered = sandbox.document.querySelector("#safetyList").innerHTML;
const sfCnt1 = sandbox.document.querySelector("#safetyCount").innerHTML;
check("safety category filter → only that category cards", (sfFiltered.match(/class="card hoverable sf-card/g) || []).length === sfData.cats["보안장비·검색"] && sfFiltered.includes('data-cat="보안장비·검색"') && !sfFiltered.includes('data-cat="비상·안전수칙"') && sfCnt1.includes("보안장비·검색") && sfCnt1.includes("총 <b>" + sfData.cats["보안장비·검색"] + "</b>건"));
// 실시간 키워드 검색
vm.runInContext('SAFETY.cat = ""; SAFETY.q = "한랭질환"; paintSafetyList();', sandbox);
const sfSearch = sandbox.document.querySelector("#safetyList").innerHTML;
check("safety realtime keyword search (한랭질환 — f15·f19 2건)", sfSearch.includes("비상상황 대응 및 한랭질환 예방 수칙") && sfSearch.includes("[KOSHA] 겨울철 한파·한랭질환 예방 가이드") && !sfSearch.includes("X-Ray 화상 판독 기본") && sandbox.document.querySelector("#safetyCount").innerHTML.includes("'한랭질환' 검색") && sandbox.document.querySelector("#safetyCount").innerHTML.includes("총 <b>2</b>건 / 전체 " + sfData.total + "건"));
vm.runInContext('SAFETY.q = "X-Ray"; SAFETY.cat = "보안장비·검색"; paintSafetyList();', sandbox);
const sfBoth = sandbox.document.querySelector("#safetyList").innerHTML;
check("safety search + category combined (X-Ray · 보안장비·검색)", sfBoth.includes("M/D · S/G · X-Ray 보안장비 기본 점검") && sfBoth.includes("X-Ray 화상 판독 기본") && !sfBoth.includes("TBM · 위험성평가 체크리스트") && !sfBoth.includes('data-cat="비상·안전수칙"'));
vm.runInContext('SAFETY.q = "없는검색어zzz"; SAFETY.cat = ""; paintSafetyList();', sandbox);
check("safety search empty state", sandbox.document.querySelector("#safetyList").innerHTML.includes("조건에 맞는 안전자료가 없습니다") && sandbox.document.querySelector("#safetyCount").innerHTML.includes("총 <b>0</b>건"));
vm.runInContext('SAFETY.q = ""; SAFETY.cat = ""; paintSafetyList();', sandbox);
// 관리자에게만 보이는 새 자료 등록 버튼
vm.runInContext('AUTH.user.role = "user"; location.hash = "#/safety"; render();', sandbox);
check("safety 새 자료 등록 button is admin-only (hidden for staff)", !view.innerHTML.includes("safetyNewBtn") && !view.innerHTML.includes("#/write?kind=safety") && view.innerHTML.includes("sf-page") && view.innerHTML.includes('id="safetyList"'));
vm.runInContext('AUTH.user.role = "superadmin"; location.hash = "#/safety"; render();', sandbox);
// 상세 (#/safety/p/:id) — 본문 · 첨부 다운로드 · 필독 · 목록으로 돌아가기
location.hash = "#/safety/p/f13"; sandbox.render();
const sfDetail = view.innerHTML;
check("safety detail: title/crumb + 본문 + 필독 + 첨부 다운로드 + 목록으로", sandbox.document.title === "M/D · S/G · X-Ray 보안장비 기본 점검 · 안전자료실 · 휴먼TSS 시설·안전 포털" && crumb.innerHTML.includes("안전자료실") && crumb.innerHTML.includes("M/D · S/G · X-Ray 보안장비 기본 점검") && sfDetail.includes("article") && sfDetail.includes("prose") && sfDetail.includes("M/D (금속탐지기 · 핸드헬드)") && sfDetail.includes('class="sf-cat t-brand"') && sfDetail.includes('class="sf-pin"') && sfDetail.includes(">필독</span>") && /<a [^>]*href="#\/safety"[^>]*>(?:(?!<\/a>)[\s\S])*목록으로<\/a>/.test(sfDetail) && sfDetail.includes('data-act="file"') && sfDetail.includes('data-real="1"') && sfDetail.includes("MDSG_XRay_일일점검표.csv") && sfDetail.includes("#/write?edit=f13") && sfDetail.includes('data-act="del"') && sfDetail.includes('id="dtViews"') && (sfDetail.match(/조회 \d/g) || []).length === 1);
// 상세: 사진 미리보기 + 파일 다운로드 버튼 (실제 첨부가 있는 자료)
const sfPhoto = vm.runInContext(`(function(){
  const p = { id:"fphoto", kind:"safety", cat:"교육·체크리스트", title:"사진 첨부 안전자료", summary:"사진 확인", body:"본문입니다.", author:"m3", date:"2026-12-20", views:0,
    files:[["현장 사진.png","png","120 KB",9101,1],["점검표.pdf","pdf","50 KB",9102,1]] };
  POSTS.push(p);
  try { return pageDetail("safety", "fphoto"); } finally { POSTS.pop(); }
})()`, sandbox);
check("safety detail: 사진 미리보기 + 파일 다운로드 버튼", sfPhoto.includes('<img src="/api/attachments/9101/view"') && sfPhoto.includes('data-act="file" data-n="점검표.pdf"') && sfPhoto.includes('data-real="1"') && (sfPhoto.match(/data-act="file"/g) || []).length === 2);
// v28 KOSHA 공식 자료 3건 — 분류·제목·작성자(m3 박세윤)·게시일(2026-12-20)·본문 내 공식 출처 URL 링크
const sfKosha = JSON.parse(vm.runInContext(`JSON.stringify((function(){
  const out = {};
  for (const id of ["f18","f19","f20"]) {
    const p = POSTS.find(x => x.id === id) || {};
    const html = pageDetail("safety", id);
    const prose = (html.match(/<div class="prose">[\\s\\S]*?<\\/div>/) || [""])[0];
    out[id] = {
      cat: p.cat || "", title: p.title || "", author: p.author || "", date: p.date || "", summary: p.summary || "",
      anchors: (prose.match(/<a class="prose-link" href="https?:[^"]+" target="_blank" rel="noopener noreferrer">https?:[^<]+<\\/a>/g) || []).length,
      rawKosha: prose.includes("https://www.kosha.or.kr") || prose.includes("https://oshri.kosha.or.kr"),
      sourceHeading: html.includes("공식 출처")
    };
  }
  const m = mem("m3") || {};
  return { out: out, m3: m.name || "", inline: {
    amp: inline("https://www.kosha.or.kr/x?a=1&b=2"),
    xss: inline("<script>alert(1)<\\/script> javascript:alert(1)"),
    bold: inline("**https://a.example/path**"),
    trail: inline("자료: https://a.example/x. 다음")
  } };
})())`, sandbox));
check("safety KOSHA v28: f18~f20 분류·제목·작성자 m3(박세윤)·게시일 2026-12-20", sfKosha.out.f18.cat === "SOP·매뉴얼" && sfKosha.out.f18.title === "[KOSHA] 업무직 직종별 안전작업 절차 — 경비원 편" && sfKosha.out.f19.cat === "비상·안전수칙" && sfKosha.out.f19.title === "[KOSHA] 겨울철 한파·한랭질환 예방 가이드 & 자율점검표" && sfKosha.out.f20.cat === "교육·체크리스트" && sfKosha.out.f20.title === "[KOSHA] 안전보건 실무길잡이 — 건물등의 종합관리사업" && ["f18", "f19", "f20"].every(id => sfKosha.out[id].author === "m3" && sfKosha.out[id].date === "2026-12-20" && sfKosha.out[id].summary && sfKosha.out[id].sourceHeading) && sfKosha.m3 === "박세윤", JSON.stringify(sfKosha.out));
check("safety KOSHA v28: 상세 본문 URL이 새 탭 클릭 가능 링크(target=_blank rel=noopener noreferrer)로 렌더링 — f18 2개·f19 2개·f20 1개", sfKosha.out.f18.anchors === 2 && sfKosha.out.f19.anchors === 2 && sfKosha.out.f20.anchors === 1 && sfKosha.out.f18.rawKosha && sfKosha.out.f19.rawKosha && sfKosha.out.f20.rawKosha, JSON.stringify({ f18: sfKosha.out.f18.anchors, f19: sfKosha.out.f19.anchors, f20: sfKosha.out.f20.anchors }));
check("inline URL 링크: & 이스케이프 유지 · XSS/javascript: 링크 안 됨 · **굵게**와 함께 동작 · 문장 끝 마침표는 링크 밖", sfKosha.inline.amp.includes('href="https://www.kosha.or.kr/x?a=1&amp;b=2" target="_blank" rel="noopener noreferrer"') && sfKosha.inline.xss.includes("&lt;script&gt;") && !sfKosha.inline.xss.includes("<script") && !sfKosha.inline.xss.includes("<a ") && sfKosha.inline.bold === '<strong><a class="prose-link" href="https://a.example/path" target="_blank" rel="noopener noreferrer">https://a.example/path</a></strong>' && sfKosha.inline.trail === '자료: <a class="prose-link" href="https://a.example/x" target="_blank" rel="noopener noreferrer">https://a.example/x</a>. 다음', JSON.stringify(sfKosha.inline));
// 하위 목록 경로(#/safety/list)도 같은 안전자료실 화면
location.hash = "#/safety/list"; sandbox.render();
check("#/safety/list renders the same 안전자료실 page", view.innerHTML.includes("sf-page") && view.innerHTML.includes('id="safetyList"') && !view.innerHTML.includes("soon-card") && !view.innerHTML.includes('id="listBody"'));
location.hash = "#/safety/unknown"; sandbox.render();
check("unknown #/safety/... subpath → 404 page", view.innerHTML.includes("페이지를 찾을 수 없습니다"));
location.hash = "#/safety"; sandbox.render();

// ===== 트리형 조직도 (#/about/org) — 부서 탭 · 이름 탭 · 검색 · 접기/펼치기 =====
location.hash = "#/about/org"; sandbox.render();
const orgPageHtml = view.innerHTML;
check("org page shell: tabs + search + expand/collapse buttons", orgPageHtml.includes('id="orgTabDept"') && orgPageHtml.includes('id="orgTabName"') && orgPageHtml.includes('id="orgQ"') && orgPageHtml.includes("검색어를 입력하세요.") && orgPageHtml.includes('id="orgBody"') && orgPageHtml.includes("모두 펼치기") && orgPageHtml.includes("모두 접기") && orgPageHtml.includes(">부서</button>") && orgPageHtml.includes(">이름</button>") && orgPageHtml.includes('data-act="orgExpandAll"') && orgPageHtml.includes('data-act="orgCollapseAll"'));
check("org page title/crumb", sandbox.document.title === "조직도 · 휴먼TSS 시설·안전 포털" && crumb.innerHTML.includes("조직도"));
check("org page loading state", vm.runInContext('ORG.loaded = false; ORG.data = null; ORG.err = ""; orgBodyHtml()', sandbox).includes("조직도를 불러오는 중입니다"));
vm.runInContext('ORG.err = "조직도를 불러오지 못했습니다."; orgBodyHtml()', sandbox);
check("org page error state + retry", vm.runInContext('ORG.err = "연결 실패"; orgBodyHtml()', sandbox).includes('data-act="orgRetry"') && vm.runInContext('orgBodyHtml()', sandbox).includes("org-err"));

const mkMem = (id, name, position, extra) => Object.assign({ id, loginId: "u" + id, sabun: "TSS-000" + id, name, team: "", part: "", shift: "", position, role: "user", empStatus: "", isSelf: false }, extra || {});
const orgFixture = {
  total: 4, departments: 5,
  tree: [{
    name: "HS2사업팀", path: "HS2사업팀", count: 4, directCount: 1, children: [
      { name: "나노2그룹", path: "HS2사업팀 > 나노2그룹", count: 3, directCount: 1, children: [
        { name: "화성1팀", path: "HS2사업팀 > 나노2그룹 > 화성1팀", count: 2, directCount: 0, children: [
          { name: "화성1_A1", path: "HS2사업팀 > 나노2그룹 > 화성1팀 > 화성1_A1", count: 2, directCount: 2, children: [], members: [ mkMem(3, "이상희", "주임", { empStatus: "휴직", sabun: "TSS-2020-0001" }), mkMem(4, "송민석", "선임", { isSelf: true, sabun: "TSS-2019-0417" }) ] }
        ], members: [] }
      ], members: [ mkMem(2, "강호석", "그룹장") ] },
      { name: "2지원그룹", path: "HS2사업팀 > 2지원그룹", count: 0, directCount: 0, children: [], members: [] }
    ], members: [ mkMem(1, "김성천", "사업팀장") ]
  }]
};
vm.runInContext('ORG.data = ' + JSON.stringify(orgFixture) + '; ORG.loaded = true; ORG.loading = false; ORG.err = ""; ORG.init = true; ORG.tab = "dept"; ORG.q = ""; ORG.collapsed = orgDefaultCollapsed(ORG.data.tree);', sandbox);
let orgTree = vm.runInContext('orgTreeHtml()', sandbox);
check("org tree default: HS2 open, member rows, blue counts, folder +/- icons", ["org-tree", 'data-act="orgToggle"', "HS2사업팀", "김성천", "사업팀장", "나노2그룹", "강호석", "화성1팀", "화성1_A1", "이상희", "[휴직]", "송민석", "is-self", 'class="org-count">4<', 'class="org-count">3<', 'class="org-count">2<', "#i-folder-minus", "#i-folder-plus", "org-kids"].every(t => orgTree.includes(t)));
check("org tree collapsed zero-count dept (2지원그룹) has no kids", !orgTree.includes("HS2사업팀 > 2지원그룹") && orgTree.includes("2지원그룹"));
check("org member row: icon + name + position + status badge + self highlight", orgTree.includes('class="org-row org-member is-self"') && orgTree.includes("org-member-ic") && orgTree.includes("[휴직]") && orgTree.includes('class="org-status"'));
// 접기·펼치기
vm.runInContext('orgTogglePath("HS2사업팀")', sandbox);
orgTree = vm.runInContext('orgTreeHtml()', sandbox);
check("org toggle collapse hides members/children + aria-expanded=false", !orgTree.includes("김성천") && !orgTree.includes("나노2그룹") && orgTree.includes('aria-expanded="false"') && orgTree.includes("#i-folder-plus"));
vm.runInContext('orgTogglePath("HS2사업팀")', sandbox);
check("org toggle expand shows members again", vm.runInContext('orgTreeHtml()', sandbox).includes("김성천"));
vm.runInContext('orgExpandAll()', sandbox);
orgTree = vm.runInContext('orgTreeHtml()', sandbox);
check("org expand all shows every dept + member", ["김성천", "강호석", "이상희", "송민석", "2지원그룹", "화성1_A1"].every(t => orgTree.includes(t)));
vm.runInContext('orgCollapseAll()', sandbox);
orgTree = vm.runInContext('orgTreeHtml()', sandbox);
check("org collapse all keeps top-level rows only", orgTree.includes("HS2사업팀") && !orgTree.includes("나노2그룹") && !orgTree.includes("김성천") && orgTree.includes("#i-folder-plus"));
// 검색: 구성원 이름/직책/사번 · 부서명 → 자동 펼침
vm.runInContext('ORG.q = "이상희";', sandbox);
orgTree = vm.runInContext('orgTreeHtml()', sandbox);
check("org search member: matches + auto-expands ancestors, hides non-matches", orgTree.includes("이상희") && !orgTree.includes("김성천") && !orgTree.includes("강호석") && !orgTree.includes("2지원그룹") && orgTree.includes("나노2그룹") && orgTree.includes("화성1팀") && orgTree.includes("화성1_A1") && orgTree.includes("org-kids"));
vm.runInContext('ORG.q = "사업팀장";', sandbox);
check("org search position", vm.runInContext('orgTreeHtml()', sandbox).includes("김성천") && !vm.runInContext('orgTreeHtml()', sandbox).includes("강호석"));
vm.runInContext('ORG.q = "TSS-2019-0417";', sandbox);
check("org search sabun", vm.runInContext('orgTreeHtml()', sandbox).includes("송민석") && !vm.runInContext('orgTreeHtml()', sandbox).includes("이상희"));
vm.runInContext('ORG.collapsed = orgCollapseStateAll(ORG.data.tree); ORG.q = "화성1_A1";', sandbox);
orgTree = vm.runInContext('orgTreeHtml()', sandbox);
check("org search dept: auto-expands matching dept even if collapsed + is-hit", orgTree.includes("송민석") && orgTree.includes("이상희") && orgTree.includes("org-dept is-hit") && !orgTree.includes("김성천"));
vm.runInContext('ORG.q = "없는사람zzz";', sandbox);
check("org search no match empty state", vm.runInContext('orgTreeHtml()', sandbox).includes("org-state") && vm.runInContext('orgTreeHtml()', sandbox).includes("일치하는 부서·구성원이 없습니다"));
// 이름 탭
vm.runInContext('ORG.q = ""; ORG.tab = "name";', sandbox);
const orgNamesHtml = vm.runInContext('orgNameListHtml()', sandbox);
const nameOrder = ["강호석", "김성천", "송민석", "이상희"].map(n => orgNamesHtml.indexOf(">" + n + "</b>"));
check("org name tab: 가나다 order + dept path + position + sabun + status + self", nameOrder.every(i => i > 0) && nameOrder[0] < nameOrder[1] && nameOrder[1] < nameOrder[2] && nameOrder[2] < nameOrder[3] && orgNamesHtml.includes("HS2사업팀 &gt; 나노2그룹 &gt; 화성1팀 &gt; 화성1_A1") && orgNamesHtml.includes("사번 TSS-2019-0417") && orgNamesHtml.includes("주임") && orgNamesHtml.includes("[휴직]") && orgNamesHtml.includes("org-name-row is-self"));
vm.runInContext('ORG.q = "TSS-2019-0417";', sandbox);
check("org name tab search", vm.runInContext('orgNameListHtml()', sandbox).includes("송민석") && !vm.runInContext('orgNameListHtml()', sandbox).includes("김성천"));
// 탭 전환 (paintOrg)
vm.runInContext('ORG.q = ""; ORG.tab = "dept"; location.hash = "#/about/org"; render(); ORG.tab = "name"; paintOrg();', sandbox);
check("org tab switch paints name list + hides expand buttons + total", sandbox.document.querySelector("#orgBody").innerHTML.includes("org-name-row") && sandbox.document.querySelector("#orgBarBtns").hidden === true && sandbox.document.querySelector("#orgTotal").textContent === "전체 4명" && vm.runInContext('ORG.tab = "dept"; paintOrg(); document.querySelector("#orgBarBtns").hidden', sandbox) === false && sandbox.document.querySelector("#orgBody").innerHTML.includes("org-tree"));

// ===== 모바일 TBM (#/tbm) — 개설·초대·자필 서명·서명부 인쇄·CSV =====
vm.runInContext('AUTH.user.role = "superadmin"; TBM.pendingCount = 0; TBM.loaded = false; TBM.loading = false; TBM.items = []; TBM.err = ""; TBM.detail = null; TBM.detailErr = ""; TBM.detailStatus = 0; location.hash = "#/tbm"; render();', sandbox);
check("tbm page (admin) shell: title + 새 TBM 개설 + list container", view.innerHTML.includes("모바일 TBM") && view.innerHTML.includes('id="tbmNewLink"') && view.innerHTML.includes("#/tbm/new") && view.innerHTML.includes('id="tbmList"') && view.innerHTML.includes('id="tbmPendingBanner"'));
check("tbm route title/crumb", sandbox.document.title.includes("모바일 TBM") && crumb.innerHTML.includes("모바일 TBM") && vm.runInContext('titleFor(["tbm"])', sandbox).includes("모바일 TBM") && vm.runInContext('titleFor(["tbm","new"])', sandbox).includes("새 TBM 개설"));
const tbmAdminItem = vm.runInContext('tbmCardHtml({id:3,title:"검색대 TBM",tbmDate:"2026-12-19",zone:"검색대",status:"open",statusLabel:"진행 중",createdByName:"김도현",createdLabel:"12/19 09:00",inviteCount:2,signedCount:1,unsignedCount:1,pct:50,myInvited:true,mySigned:false,canSign:true,pending:true})', sandbox);
check("tbm admin card: progress + pending + link", tbmAdminItem.includes("서명 1 / 2명") && tbmAdminItem.includes("50%") && tbmAdminItem.includes("미서명 1명") && tbmAdminItem.includes("#/tbm/p/3") && tbmAdminItem.includes("is-pending") && tbmAdminItem.includes("서명 대기"));
const tbmStaffItem = vm.runInContext('tbmCardHtml({id:4,title:"정문 TBM",tbmDate:"2026-12-19",zone:"정문",status:"open",statusLabel:"진행 중",createdByName:"김도현",createdAt:"2026-12-19T00:00:00.000Z",myInvited:true,mySigned:false,canSign:true,pending:true})', sandbox);
check("tbm staff card: 서명 대기 (no counts)", tbmStaffItem.includes("서명 대기") && tbmStaffItem.includes("눌러서 자필 서명하기") && !tbmStaffItem.includes("서명 1 / 2명"));
vm.runInContext('TBM.isAdmin = true; TBM.items = [{id:3,title:"검색대 TBM",tbmDate:"2026-12-19",zone:"검색대",status:"open",statusLabel:"진행 중",createdByName:"김도현",inviteCount:2,signedCount:1,unsignedCount:1,pct:50,myInvited:false,mySigned:false,canSign:false,pending:false},{id:4,title:"정문 TBM",tbmDate:"2026-12-19",zone:"정문",status:"open",statusLabel:"진행 중",createdByName:"김도현",myInvited:true,mySigned:false,canSign:true,pending:true}]; TBM.loaded = true; TBM.pendingCount = 1; paintTbmList();', sandbox);
check("tbm list + pending banner (서명 대기 1건)", sandbox.document.querySelector("#tbmList").innerHTML.includes("검색대 TBM") && sandbox.document.querySelector("#tbmPendingBanner").innerHTML.includes("서명 대기 1건") && sandbox.document.querySelector("#tbmPendingBanner").innerHTML.includes("#/tbm/p/4"));

const tbmDetailFixture = { isAdmin: true, canSign: false, tbm: { id: 3, title: "검색대 TBM", tbmDate: "2026-12-19", zone: "검색대", workContent: "출입통제", hazards: "동선 겹침", safetyMeasures: "유도선 보행", createdByName: "김도현", createdLabel: "12/19 09:00", status: "open", statusLabel: "진행 중", closed: false }, progress: { total: 2, signed: 1, unsigned: 1, pct: 50 }, invites: [ { userId: 2, loginId: "ms.song", sabun: "TSS-2019-0417", name: "송민석", team: "주간조", shift: "", signed: true, signedLabel: "12/19 10:05", signatureData: "data:image/png;base64,iVBORw0KGgo=" }, { userId: 5, loginId: "test.phone", sabun: "TEST-0001", name: "테스트-휴대폰", team: "테스트", shift: "", signed: false, signedLabel: null, signatureData: null } ], myInvite: null };
vm.runInContext('TBM.detail = ' + JSON.stringify(tbmDetailFixture) + '; TBM.detailErr = ""; TBM.detailStatus = 0;', sandbox);
const tbmDetailHtml = vm.runInContext('tbmDetailHtml()', sandbox);
check("tbm detail (admin): progress + signature grid + unsigned + print/CSV/docx/status + v34 회의록", ["서명 1 / 2명", "자필 서명부", 'id="tbmSignGrid"', 'class="tbm-sign-img"', "송민석", "12/19 10:05 서명", 'id="tbmUnsigned"', "테스트-휴대폰", "미서명", "회의록 · 서명부 인쇄 / PDF 저장", 'data-act="print"', 'id="tbmCsvLink"', "/api/tbm/3/export.csv", 'id="tbmDocxLink"', "/api/tbm/3/export.docx", 'data-act="tbmStatus"', "마감하기", "작업·근무 내용", "위험요인", "안전대책", 'id="tbmRecordCard"', 'id="tbmRecordForm"', "Daily 점검사항", "중점위험요인"].every(t => tbmDetailHtml.includes(t)));
check("tbm detail (admin): no sign pad for non-invited admin", !tbmDetailHtml.includes('id="tbmPad"'));
const tbmPrint = vm.runInContext('tbmPrintHtml(TBM.detail)', sandbox);
check("tbm print layout: table + signature image + 미서명", tbmPrint.includes("모바일 TBM 서명부") && tbmPrint.includes("tbm-print-table") && tbmPrint.includes("tbm-print-sign") && tbmPrint.includes("tbm-print-nosign") && tbmPrint.includes("미서명") && tbmPrint.includes("출입통제") && tbmPrint.includes("12/19 10:05"));
check("shell has print-only wrap in tbm detail page", vm.runInContext('pageTbmDetail(3)', sandbox).includes('id="tbmPrintWrap"'));
const tbmPadHtml = vm.runInContext('tbmSignPadHtml(3)', sandbox);
check("tbm sign pad: canvas + 지우기 + 자필 서명 완료", tbmPadHtml.includes('id="tbmPad"') && tbmPadHtml.includes("<canvas") && tbmPadHtml.includes('data-act="tbmPadClear"') && tbmPadHtml.includes("지우기") && tbmPadHtml.includes("자필 서명 완료</button>") && tbmPadHtml.includes('id="tbmSignForm"') && tbmPadHtml.includes("tbm-pad-ph"));
const tbmStaffFixture = { isAdmin: false, canSign: true, tbm: tbmDetailFixture.tbm, invite: { userId: 2, name: "송민석", sabun: "TSS-2019-0417", team: "주간조", signed: false, signedLabel: null, signatureData: null } };
vm.runInContext('TBM.detail = ' + JSON.stringify(tbmStaffFixture) + ';', sandbox);
const tbmStaffHtml = vm.runInContext('tbmDetailHtml()', sandbox);
check("tbm detail (staff, unsigned): content + sign pad, no admin panel", tbmStaffHtml.includes('id="tbmPad"') && tbmStaffHtml.includes("위험요인") && !tbmStaffHtml.includes('id="tbmAdminPanel"') && !tbmStaffHtml.includes("tbmSignGrid"));
const tbmStaffDone = Object.assign({}, tbmStaffFixture, { canSign: false, invite: Object.assign({}, tbmStaffFixture.invite, { signed: true, signedLabel: "12/19 10:05", signatureData: "data:image/png;base64,iVBORw0KGgo=" }) });
vm.runInContext('TBM.detail = ' + JSON.stringify(tbmStaffDone) + ';', sandbox);
const tbmDoneHtml = vm.runInContext('tbmDetailHtml()', sandbox);
check("tbm detail (staff, signed): done card with signature image, no pad", tbmDoneHtml.includes('id="tbmSignedCard"') && tbmDoneHtml.includes("자필 서명 완료") && tbmDoneHtml.includes("tbm-done-img") && tbmDoneHtml.includes("12/19 10:05") && !tbmDoneHtml.includes('id="tbmPad"'));
const tbmClosedFixture = Object.assign({}, tbmStaffFixture, { canSign: false, tbm: Object.assign({}, tbmDetailFixture.tbm, { status: "closed", statusLabel: "마감", closed: true }) });
vm.runInContext('TBM.detail = ' + JSON.stringify(tbmClosedFixture) + ';', sandbox);
check("tbm detail (staff, closed): 마감 note, no pad", vm.runInContext('tbmDetailHtml()', sandbox).includes("마감된 TBM입니다") && !vm.runInContext('tbmDetailHtml()', sandbox).includes('id="tbmPad"'));
check("tbm detail error (403) message", vm.runInContext('TBM.detail = null; TBM.detailErr = "초대된 근무자만 볼 수 있는 TBM입니다."; TBM.detailStatus = 403; tbmDetailHtml()', sandbox).includes("모바일 TBM") && !vm.runInContext('tbmDetailHtml()', sandbox).includes("tbmDetailRetry"));
vm.runInContext('TBM.detailErr = ""; TBM.detailStatus = 0; TBM.detail = null;', sandbox);

// 개설 화면 (관리자) — 초대 대상자 체크리스트·소속/근무조 필터·이름/사번 검색
vm.runInContext('AUTH.user.role = "superadmin"; TBM.candidates = null; TBM.candidatesErr = ""; TBM.inviteFilter = { team: "all", shift: "all", q: "" }; TBM.inviteSel = {}; location.hash = "#/tbm/new"; render();', sandbox);
const tbmNewHtml = view.innerHTML;
check("tbm new page (admin): form fields + invite box", ["tbmForm", "tbmTitle", "tbmDate", "tbmZone", "tbmWork", "tbmHazards", "tbmMeasures", "tbmInvList", "tbmPickAllBtn", "tbmPickClearBtn", "tbmFTeam", "tbmFShift", "tbmFQ", "tbmSubmit", "초대 대상자", "전체 선택", "전체 해제"].every(t => tbmNewHtml.includes(t)));
check("tbm new default date is today", /id="tbmDate" type="date" value="\d{4}-\d{2}-\d{2}"/.test(tbmNewHtml));
vm.runInContext('TBM.candidates = { users: [ {id:2,loginId:"ms.song",sabun:"TSS-2019-0417",name:"송민석",team:"주간조",part:"",shift:"",position:"",role:"user",roleLabel:"일반"}, {id:6,loginId:"20261234",sabun:"20261234",name:"검증직원",team:"기흥2팀",part:"B2",shift:"교대-B",position:"",role:"user",roleLabel:"일반"} ], teams: ["기흥2팀","주간조"], shifts: ["교대-B"], total: 2 }; TBM.inviteSel = {}; paintTbmInvList();', sandbox);
check("tbm invite checklist rows render", sandbox.document.querySelector("#tbmInvList").innerHTML.includes('data-tbm-uid="2"') && sandbox.document.querySelector("#tbmInvList").innerHTML.includes("송민석") && sandbox.document.querySelector("#tbmInvList").innerHTML.includes("검증직원"));
vm.runInContext('TBM.inviteFilter.team = "기흥2팀"; paintTbmInvList();', sandbox);
check("tbm invite team filter", sandbox.document.querySelector("#tbmInvList").innerHTML.includes("검증직원") && !sandbox.document.querySelector("#tbmInvList").innerHTML.includes("송민석"));
vm.runInContext('TBM.inviteFilter.team = "all"; TBM.inviteFilter.q = "0417"; paintTbmInvList();', sandbox);
check("tbm invite name/sabun search", sandbox.document.querySelector("#tbmInvList").innerHTML.includes("송민석") && !sandbox.document.querySelector("#tbmInvList").innerHTML.includes("검증직원"));
vm.runInContext('TBM.inviteFilter.q = ""; TBM.inviteSel = { "2": true }; paintTbmInvList();', sandbox);
check("tbm invite selected count text + selected row", vm.runInContext('tbmInvCountText()', sandbox) === "1명 선택" && sandbox.document.querySelector("#tbmInvList").innerHTML.includes("is-sel"));
vm.runInContext('TBM.inviteFilter = { team: "all", shift: "all", q: "" }; TBM.inviteSel = {}; TBM.candidates = null; TBM.inviteFilter.shift = "교대-B";', sandbox);
// 초대 대상자 필터 — 근무조
vm.runInContext('TBM.candidates = { users: [ {id:2,loginId:"ms.song",sabun:"TSS-2019-0417",name:"송민석",team:"주간조",part:"",shift:"",position:"",role:"user",roleLabel:"일반"}, {id:6,loginId:"20261234",sabun:"20261234",name:"검증직원",team:"기흥2팀",part:"B2",shift:"교대-B",position:"",role:"user",roleLabel:"일반"} ], teams: ["기흥2팀","주간조"], shifts: ["교대-B"], total: 2 }; paintTbmInvList();', sandbox);
check("tbm invite shift filter", sandbox.document.querySelector("#tbmInvList").innerHTML.includes("검증직원") && !sandbox.document.querySelector("#tbmInvList").innerHTML.includes("송민석"));
vm.runInContext('TBM.inviteFilter = { team: "all", shift: "all", q: "" }; TBM.inviteSel = {}; TBM.candidates = null;', sandbox);
vm.runInContext('AUTH.user.role = "user"; location.hash = "#/tbm/new"; render();', sandbox);
check("tbm new blocked for staff", view.innerHTML.includes("관리자만 TBM을 개설할 수 있습니다"));
vm.runInContext('AUTH.user.role = "superadmin"; TBM.loaded = false; TBM.items = []; TBM.pendingCount = 0; location.hash = "#/tbm"; render();', sandbox);
check("tbm functions exist", vm.runInContext('typeof loadTbmList === "function" && typeof loadTbmDetail === "function" && typeof loadTbmCandidates === "function" && typeof onTbmCreate === "function" && typeof onTbmSign === "function" && typeof onTbmStatus === "function" && typeof initTbmPad === "function" && typeof clearTbmPad === "function" && typeof tbmPadDataUrl === "function" && typeof tbmPrintHtml === "function" && typeof tbmDeptSetChecked === "function" && typeof tbmDeptTreeHtml === "function" && typeof tbmDeptInitState === "function"', sandbox));

// ===== v23: 모바일 TBM 고도화 — 상단 현황 요약 · 프리셋 칩 · QR 모달 · 비로그인 현장 서명 =====
vm.runInContext('AUTH.user.role = "superadmin"; TBM.summary = { today: 2, open: 3, pending: 1, signed: 7 };', sandbox);
const tbmSumHtml = vm.runInContext('tbmSummaryHtml()', sandbox);
check("tbm summary 4 tiles: 오늘 개설·진행 중·내 서명 대기·총 서명 완료", tbmSumHtml.includes('id="tbmSummary"') && ["data-sum=\"today\"", "data-sum=\"open\"", "data-sum=\"pending\"", "data-sum=\"signed\"", "오늘 개설", "진행 중", "내 서명 대기", "총 서명 완료"].every(t => tbmSumHtml.includes(t)) && tbmSumHtml.includes(">2<") && tbmSumHtml.includes(">3<") && tbmSumHtml.includes(">1<") && tbmSumHtml.includes(">7<"));
vm.runInContext('TBM.summary = null; TBM.items = [ { id: 3, tbmDate: tbmTodayStr(), status: "open", pending: false, signedCount: 1, guestCount: 1, inviteCount: 2 }, { id: 4, tbmDate: "2020-01-01", status: "closed", pending: true } ];', sandbox);
check("tbm summary fallback computed from items", vm.runInContext('(function(){ var s = tbmComputeSummary(); return s.today + "/" + s.open + "/" + s.pending + "/" + s.signed; })()', sandbox) === "1/1/1/2");
const tbmCardShare = vm.runInContext('tbmCardHtml({id:3,title:"검색대 TBM",tbmDate:"2026-12-19",zone:"검색대",status:"open",statusLabel:"진행 중",createdByName:"김도현",inviteCount:2,signedCount:1,guestCount:1,shareCode:"ABCD2345",allowGuestSign:true,myInvited:false,mySigned:false,canSign:false,pending:false})', sandbox);
check("tbm admin card: QR button + guest count in progress (서명 2 / 3명 · 현장 서명 1명)", tbmCardShare.includes('data-act="tbmQrOpen"') && tbmCardShare.includes('data-code="ABCD2345"') && tbmCardShare.includes('class="tbm-qr-btn"') && tbmCardShare.includes("서명 2 / 3명") && tbmCardShare.includes("현장 서명 1명"));
const tbmStaffCard = vm.runInContext('tbmCardHtml({id:4,title:"정문 TBM",tbmDate:"2026-12-19",zone:"정문",status:"open",statusLabel:"진행 중",createdByName:"김도현",myInvited:true,mySigned:false,canSign:true,pending:true,shareCode:"WXYZ6789"})', sandbox);
check("tbm staff card has no QR button", !tbmStaffCard.includes('tbmQrOpen'));

const tbmV23Detail = JSON.parse(JSON.stringify(tbmDetailFixture));
tbmV23Detail.tbm.shareCode = "ABCD2345"; tbmV23Detail.tbm.allowGuestSign = true;
tbmV23Detail.progress = { total: 3, signed: 2, unsigned: 1, pct: 67, inviteTotal: 2, inviteSigned: 1, guestCount: 1 };
tbmV23Detail.guestSignatures = [ { id: 1, teamName: "협력사 A", empNo: "C-1001", name: "현장원", signedAt: "2026-12-19T01:20:00.000Z", signedLabel: "12/19 10:20", signatureData: "data:image/png;base64,iVBORw0KGgo=" } ];
vm.runInContext('TBM.detail = ' + JSON.stringify(tbmV23Detail) + '; TBM.detailErr = ""; TBM.detailStatus = 0;', sandbox);
const tbmV23Html = vm.runInContext('tbmDetailHtml()', sandbox);
check("tbm detail v23: combined progress + guest signature card + QR share card", ["서명 2 / 3명", "67%", "현장원", "C-1001", "협력사 A", "현장", "tbm-sign-card is-guest", 'id="tbmShareCard"', '/api/tbm/3/qr.svg?size=240', 'data-act="tbmQrOpen"', 'id="tbmCopyBtn"', 'data-act="tbmCopyLink"', 'id="tbmGuestToggleBtn"', 'data-act="tbmGuestToggle"', "외부 서명 차단", "초대 1 · 현장 1"].every(t => tbmV23Html.includes(t)));
check("tbm detail v23: share link uses /tbm-sign/CODE", tbmV23Html.includes("http://x/tbm-sign/ABCD2345"));
const tbmV23Print = vm.runInContext('tbmPrintHtml(TBM.detail)', sandbox);
check("tbm print v23: 구분 column + 현장(QR) row", tbmV23Print.includes("<th>구분</th>") && tbmV23Print.includes("<td class=\"tb-c\">초대</td>") && tbmV23Print.includes("현장(QR)") && tbmV23Print.includes("현장원") && tbmV23Print.includes("C-1001") && tbmV23Print.includes("tbm-print-guest"));
const tbmV23Closed = JSON.parse(JSON.stringify(tbmV23Detail));
tbmV23Closed.tbm.allowGuestSign = false;
vm.runInContext('TBM.detail = ' + JSON.stringify(tbmV23Closed) + ';', sandbox);
const tbmV23OffHtml = vm.runInContext('tbmDetailHtml()', sandbox);
check("tbm detail v23: guest signing disabled → 차단됨 badge + 외부 서명 허용 button", tbmV23OffHtml.includes("차단됨") && tbmV23OffHtml.includes("외부 서명 허용") && tbmV23OffHtml.includes('data-allow="1"'));
vm.runInContext('TBM.detail = null;', sandbox);

// QR 모달
vm.runInContext('TBM.qrModal = null;', sandbox);
vm.runInContext('openTbmQrModal(3, "ABCD2345", "검색대 TBM")', sandbox);
const tbmQrModalEl = sandbox.document.querySelector("#tbmQrModal");
check("tbm QR modal: big QR 640 · link · copy button · open link", tbmQrModalEl.hidden === false && tbmQrModalEl.innerHTML.includes('/api/tbm/3/qr.svg?size=640') && tbmQrModalEl.innerHTML.includes("http://x/tbm-sign/ABCD2345") && tbmQrModalEl.innerHTML.includes('data-act="tbmCopyLink"') && tbmQrModalEl.innerHTML.includes('id="tbmQrUrl"') && tbmQrModalEl.innerHTML.includes("공유 링크 복사") && tbmQrModalEl.innerHTML.includes('data-act="tbmQrClose"') && tbmQrModalEl.innerHTML.includes("서명 페이지 열기"));
vm.runInContext('closeTbmQrModal()', sandbox);
check("tbm QR modal closes", tbmQrModalEl.hidden === true && tbmQrModalEl.innerHTML === "");

// 개설 화면 — 프리셋 칩 + 비로그인 서명 토글
vm.runInContext('AUTH.user.role = "superadmin"; TBM.allowGuest = true; location.hash = "#/tbm/new"; render();', sandbox);
const tbmNewV23 = view.innerHTML;
check("tbm new v23: preset chips for work/hazards/measures", tbmNewV23.includes('class="tbm-presets"') && (tbmNewV23.match(/data-act="tbmPreset"/g) || []).length >= 15 && ["검색대 입출입 통제", "방문자 차량·보행자 동선 겹침", "2인 1조 순찰", "야간 순찰 · 계단실 미끄럼 방지", "비상구 · 방화셔터 점검", "유도선 안쪽 보행 · 안전거리 유지"].every(t => tbmNewV23.includes(t)) && tbmNewV23.includes('data-target="tbmWork"') && tbmNewV23.includes('data-target="tbmHazards"') && tbmNewV23.includes('data-target="tbmMeasures"'));
check("tbm new v23: QR · 링크 비로그인 서명 허용 toggle (default on)", tbmNewV23.includes('id="tbmAllowGuest"') && /id="tbmAllowGuest"[^>]*checked/.test(tbmNewV23) && tbmNewV23.includes("QR · 링크 비로그인 서명 허용"));
vm.runInContext('var __ta = document.querySelector("#tbmWork"); __ta.value = ""; var __btn = { dataset: { target: "tbmWork", text: "검색대 입출입 통제" }, classList: { add(){}, remove(){}, toggle(){}, contains(){ return false; } }, setAttribute(){} }; var __btn2 = { dataset: { target: "tbmWork", text: "2인 1조 순찰" }, classList: { add(){}, remove(){}, toggle(){}, contains(){ return false; } }, setAttribute(){} }; onTbmPreset(__btn);', sandbox);
check("tbm preset chip fills textarea", vm.runInContext('document.querySelector("#tbmWork").value', sandbox) === "검색대 입출입 통제");
vm.runInContext('onTbmPreset(__btn2);', sandbox);
check("tbm preset chip appends with separator", vm.runInContext('document.querySelector("#tbmWork").value', sandbox) === "검색대 입출입 통제 · 2인 1조 순찰");
vm.runInContext('onTbmPreset(__btn);', sandbox);
check("tbm preset chip removes text on re-tap", vm.runInContext('document.querySelector("#tbmWork").value', sandbox) === "2인 1조 순찰");
vm.runInContext('TBM.allowGuest = true;', sandbox);

// 비로그인 현장 서명 페이지
check("guestSignCode parses #/tbm/sign/:code", vm.runInContext('guestSignCode(["tbm","sign","abcd2345"]) === "ABCD2345" && guestSignCode(["tbm","sign"]) === "" && guestSignCode(["tbm","p","3"]) === "" && titleFor(["tbm","sign","ABCD2345"]).includes("현장 서명")', sandbox));
const guestData = { title: "검색대 TBM", tbmDate: "2026-12-19", zone: "검색대", workContent: "출입통제", hazards: "동선 겹침", safetyMeasures: "유도선 보행", status: "open", closed: false, allowGuestSign: true, guestSignCount: 1 };
vm.runInContext('TBM.guest.code = "ABCD2345"; TBM.guest.state = "ready"; TBM.guest.data = ' + JSON.stringify(guestData) + '; TBM.guest.guestCount = 1; TBM.guest.signed = null;', sandbox);
const guestFormHtml = vm.runInContext('pageGuestSignHtml()', sandbox);
check("guest sign page: TBM content + 소속·사번·성명 + canvas pad + submit", ["검색대 TBM", "작업·근무 내용", "출입통제", "위험요인", "동선 겹침", "안전대책", "유도선 보행", "로그인 없이 서명", 'id="tbmGuestForm"', 'id="tbmGTeam"', 'id="tbmGEmp"', 'id="tbmGName"', 'id="tbmGuestPad"', "<canvas", 'data-act="tbmGuestPadClear"', 'id="tbmGuestSubmit"', "현장 자필 서명"].every(t => guestFormHtml.includes(t)));
vm.runInContext('TBM.guest.state = "done"; TBM.guest.signed = { teamName: "협력사 A", empNo: "C-1001", name: "현장원", signedLabel: "12/19 10:20", signatureData: "data:image/png;base64,iVBORw0KGgo=" }; TBM.guest.guestCount = 2;', sandbox);
const guestDoneHtml = vm.runInContext('pageGuestSignHtml()', sandbox);
check("guest sign done page: submitted + count + 다음 사람 서명하기", guestDoneHtml.includes('id="tbmGuestDone"') && guestDoneHtml.includes("자필 서명을 제출했습니다") && guestDoneHtml.includes("현장원") && guestDoneHtml.includes("협력사 A") && guestDoneHtml.includes("12/19 10:20") && guestDoneHtml.includes("2명") && guestDoneHtml.includes('data-act="tbmGuestNext"') && guestDoneHtml.includes("다음 사람 서명하기"));
vm.runInContext('TBM.guest.state = "ready"; TBM.guest.data = ' + JSON.stringify(Object.assign({}, guestData, { status: "closed", closed: true })) + ';', sandbox);
check("guest sign page: closed TBM shows 마감 note (no form)", (function(){ const h = vm.runInContext('pageGuestSignHtml()', sandbox); return h.includes("마감된 TBM입니다") && !h.includes('id="tbmGuestForm"'); })());
vm.runInContext('TBM.guest.state = "err"; TBM.guest.errCode = "GUEST_SIGN_DISABLED"; TBM.guest.err = "";', sandbox);
check("guest sign page: disabled link message", vm.runInContext('pageGuestSignHtml()', sandbox).includes("외부 서명이 허용되지 않은 TBM입니다"));
vm.runInContext('TBM.guest.state = "err"; TBM.guest.errCode = "NOT_FOUND";', sandbox);
check("guest sign page: not found message + retry", vm.runInContext('pageGuestSignHtml()', sandbox).includes("TBM을 찾을 수 없습니다") && vm.runInContext('pageGuestSignHtml()', sandbox).includes('data-act="tbmGuestRetry"'));
// 로그아웃 상태에서 #/tbm/sign/:code 로 들어가도 로그인 화면으로 튕기지 않는다.
vm.runInContext('TBM.guest.code = ""; TBM.guest.state = ""; state.authed = false; AUTH.user = null; location.hash = "#/tbm/sign/ABCD2345"; render();', sandbox);
check("guest route renders without login (no login screen)", sandbox.document.querySelector("#guestSign").hidden === false && sandbox.document.querySelector("#login").hidden === true && sandbox.document.querySelector("#app").hidden === true && sandbox.document.querySelector("#guestSign").innerHTML.includes("불러오는 중"));
vm.runInContext('location.hash = "#/login"; render();', sandbox);
check("leaving guest route hides guest page", sandbox.document.querySelector("#guestSign").hidden === true);
// 이후 테스트를 위해 로그인 상태 복구
vm.runInContext('AUTH.user = __fixture.user; state.authed = true; state.booting = false; if (AUTH.user) AUTH.user.privacyAgreed = true; location.hash = "#/tbm"; render();', sandbox);
check("tbm v23 functions exist", vm.runInContext('typeof tbmSummaryHtml === "function" && typeof tbmSummaryHtml === "function" && typeof tbmGuestCardHtml === "function" && typeof tbmShareCardHtml === "function" && typeof tbmShareLink === "function" && typeof openTbmQrModal === "function" && typeof closeTbmQrModal === "function" && typeof paintTbmQrModal === "function" && typeof onTbmPreset === "function" && typeof onTbmCopyLink === "function" && typeof onTbmGuestToggle === "function" && typeof guestSignCode === "function" && typeof guestCodeFromPath === "function" && typeof showGuestSign === "function" && typeof reloadGuestSign === "function" && typeof paintGuestSign === "function" && typeof pageGuestSignHtml === "function" && typeof initGuestPad === "function" && typeof onGuestSign === "function" && typeof onGuestNext === "function" && typeof tbmPadSetup === "function" && typeof tbmPadDataUrlGeneric === "function"', sandbox));

// ===== 모바일 TBM 부서·파트별 일괄 초대 (#/tbm/new) =====
const tbmOrgFixture = [{
  name: "HS2사업팀", path: "HS2사업팀", count: 4, directCount: 1, children: [
    { name: "나노2그룹", path: "HS2사업팀 > 나노2그룹", count: 3, directCount: 1, children: [
      { name: "화성1팀", path: "HS2사업팀 > 나노2그룹 > 화성1팀", count: 2, directCount: 0, children: [
        { name: "화성1_A1", path: "HS2사업팀 > 나노2그룹 > 화성1팀 > 화성1_A1", count: 2, directCount: 2, children: [], members: [ mkMem(3, "이상희", "주임"), mkMem(4, "송민석", "선임") ] }
      ], members: [] }
    ], members: [ mkMem(2, "강호석", "그룹장") ] },
    { name: "2지원그룹", path: "HS2사업팀 > 2지원그룹", count: 0, directCount: 0, children: [], members: [] }
  ], members: [ mkMem(1, "김성천", "사업팀장") ]
}];
const tbmUsersFixture = [ mkMem(1, "김성천", "사업팀장"), mkMem(2, "강호석", "그룹장"), mkMem(3, "이상희", "주임"), mkMem(4, "송민석", "선임") ].map(u => ({ id: u.id, loginId: u.loginId, sabun: u.sabun, name: u.name, team: "", part: "", shift: "", position: u.position, role: "user", roleLabel: "일반" }));

vm.runInContext('AUTH.user.role = "superadmin"; TBM.candidates = null; TBM.candidatesErr = ""; TBM.candidatesLoading = false; TBM.inviteSel = {}; TBM.inviteFilter = { team: "all", shift: "all", q: "" }; TBM.deptCollapsed = {}; TBM.deptInit = false; location.hash = "#/tbm/new"; render();', sandbox);
const tbmNewDeptHtml = view.innerHTML;
check("tbm new page has dept bulk picker box", tbmNewDeptHtml.includes('id="tbmDeptBox"') && tbmNewDeptHtml.includes('id="tbmDeptTree"') && tbmNewDeptHtml.includes("부서·파트별 한 번에 선택") && tbmNewDeptHtml.includes("하위 파트 인원"));
vm.runInContext('TBM.candidates = { users: ' + JSON.stringify(tbmUsersFixture) + ', teams: [], shifts: [], total: 4, org: ' + JSON.stringify(tbmOrgFixture) + ' }; TBM.deptCollapsed = {}; TBM.deptInit = false; tbmDeptInitState(TBM.candidates.org); paintTbmInvList();', sandbox);
const deptTreeHtml = sandbox.document.querySelector("#tbmDeptTree").innerHTML;
check("tbm dept tree rows: checkbox + dept name + count + collapse toggle", deptTreeHtml.includes('data-tbm-dept="HS2사업팀"') && deptTreeHtml.includes('data-tbm-dept="HS2사업팀 &gt; 나노2그룹 &gt; 화성1팀 &gt; 화성1_A1"') && deptTreeHtml.includes("화성1_A1") && deptTreeHtml.includes('class="tbm-dept-n">4<') && deptTreeHtml.includes('data-act="tbmDeptToggle"') && deptTreeHtml.includes("#i-folder-minus") && deptTreeHtml.includes("2지원그룹"));
check("tbm dept tree: zero-count dept checkbox disabled + collapsed by default", deptTreeHtml.includes('data-tbm-dept="HS2사업팀 &gt; 2지원그룹"') && /data-tbm-dept="HS2사업팀 &gt; 2지원그룹"[^>]*disabled/.test(deptTreeHtml) && sandbox.document.querySelector("#tbmDeptBox").hidden === false);
// 하위 파트 체크 → 해당 파트 인원 일괄 선택
vm.runInContext('tbmDeptSetChecked("HS2사업팀 > 나노2그룹 > 화성1팀 > 화성1_A1", true)', sandbox);
check("tbm dept bulk check: part selects only its members (2명)", vm.runInContext('JSON.stringify(Object.keys(TBM.inviteSel).sort())', sandbox) === '["3","4"]' && vm.runInContext('tbmInvCountText()', sandbox) === "2명 선택");
const deptTreePart = sandbox.document.querySelector("#tbmDeptTree").innerHTML;
check("tbm dept tree shows partial/all states (is-part + is-all + n/total)", deptTreePart.includes("tbm-dept-row is-part") && deptTreePart.includes("tbm-dept-row is-all") && deptTreePart.includes("2/2") && deptTreePart.includes("data-state=\"part\"") && deptTreePart.includes("data-state=\"all\""));
// 상위 부서 체크 → 부서·하위 파트 전원 선택 · 해제
vm.runInContext('tbmDeptSetChecked("HS2사업팀 > 나노2그룹", false)', sandbox);
check("tbm dept bulk uncheck clears subtree", vm.runInContext('Object.keys(TBM.inviteSel).length', sandbox) === 0 && vm.runInContext('tbmInvCountText()', sandbox) === "0명 선택");
check("tbm dept bulk check: team selects all descendants (4명)", vm.runInContext('tbmDeptSetChecked("HS2사업팀", true)', sandbox) === 4 && vm.runInContext('JSON.stringify(Object.keys(TBM.inviteSel).sort())', sandbox) === '["1","2","3","4"]' && vm.runInContext('tbmInvCountText()', sandbox) === "4명 선택");
// 개별 체크 해제 → 상위 부서가 부분 선택 상태로 바뀜
vm.runInContext('delete TBM.inviteSel["2"]; paintTbmInvList();', sandbox);
check("tbm dept tree reacts to individual uncheck (partial)", sandbox.document.querySelector("#tbmDeptTree").innerHTML.includes("tbm-dept-row is-part") && sandbox.document.querySelector("#tbmDeptTree").innerHTML.includes("3/4"));
// 부서 트리 접기/펼치기
vm.runInContext('TBM.deptCollapsed["HS2사업팀"] = true; paintTbmDeptTree();', sandbox);
check("tbm dept tree collapse hides children", !sandbox.document.querySelector("#tbmDeptTree").innerHTML.includes("나노2그룹") && sandbox.document.querySelector("#tbmDeptTree").innerHTML.includes("HS2사업팀"));
check("tbm dept tree no org → box hidden", vm.runInContext('TBM.candidates = { users: [], teams: [], shifts: [], total: 0 }; paintTbmInvList(); document.querySelector("#tbmDeptBox").hidden', sandbox) === true);
vm.runInContext('TBM.candidates = null; TBM.deptCollapsed = {}; TBM.deptInit = false; TBM.inviteSel = {}; TBM.inviteFilter = { team: "all", shift: "all", q: "" };', sandbox);
// 관리자 계정 관리 — 수정 폼 · 새 필드
const adminEditCard = vm.runInContext('ADMIN_USERS.editId = 7; adminUserCardHtml({ id: 7, loginId: "20261234", sabun: "20261234", name: "홍길동", team: "HS2사업팀 > 나노2그룹 > 화성1팀", part: "화성1_A1", shift: "주간", position: "선임", empStatus: "휴직", role: "user", active: true, locked: false, mustChangePassword: false, lastLoginLabel: null })', sandbox);
check("admin user card edit form: fields + status options + save/cancel", adminEditCard.includes('id="adminEditForm"') && adminEditCard.includes('id="aeName"') && adminEditCard.includes('id="aeTeam"') && adminEditCard.includes("HS2사업팀 &gt; 나노2그룹 &gt; 화성1팀") && adminEditCard.includes('id="aePosition"') && adminEditCard.includes('id="aeStatus"') && adminEditCard.includes('<option value="휴직" selected>휴직</option>') && adminEditCard.includes('data-act="adminEditCancel"') && adminEditCard.includes("저장") && adminEditCard.includes('<span class="badge info">휴직</span>') && adminEditCard.includes("선임"));
vm.runInContext('ADMIN_USERS.editId = null;', sandbox);
const adminCardEditBtn = vm.runInContext('adminUserCardHtml({ id: 7, loginId: "20261234", sabun: "20261234", name: "홍길동", team: "화성1팀", part: "화성1_A1", shift: "", position: "선임", empStatus: "", role: "user", active: true, locked: false, mustChangePassword: false, lastLoginLabel: null })', sandbox);
check("admin user card has 정보 수정 button + no status badge when 재직", adminCardEditBtn.includes('data-act="adminEdit" data-id="7"') && adminCardEditBtn.includes("정보 수정") && !adminCardEditBtn.includes('<span class="badge info">휴직</span>') && !adminCardEditBtn.includes('id="adminEditForm"'));
location.hash = "#/admin/users"; sandbox.render();
check("admin users add form: position + status + dept path fields", ["auPosition", "auStatus", "auTeam", "auPart", "부서 경로", "화성1_A1", "재직", "휴직", "파견", "교육"].every(t => view.innerHTML.includes(t)) && view.innerHTML.includes("HS2사업팀 &gt; 나노2그룹 &gt; 화성1팀"));

console.log("\n--- interaction ---");
for (const [n, ok, extra] of ix) console.log(`${ok ? " ok " : "FAIL"} ${n}${extra ? "  (" + extra + ")" : ""}`);

/* ---------- 정적 감사 ---------- */
const cssText = (html.match(/<style>([\s\S]*?)<\/style>/) || ["", ""])[1];
const definedClasses = new Set([...cssText.matchAll(/\.([a-zA-Z][\w-]*)/g)].map(m => m[1]));
const definedVars = new Set([...cssText.matchAll(/--([\w-]+)\s*:/g)].map(m => m[1]));
const handledActs = new Set([...blocks[1].matchAll(/case "([\w-]+)"/g)].map(m => m[1]));
const usedActs = new Set();
const usedClasses = new Set();
const usedVars = new Set();
const hrefs = new Set();
let dupIds = 0;

const knownRoutes = new Set(["", "login", "search", "about", "write", "live", "patrol", "issues", "handover", "menu", "board", "gates", "me", "tbm", "notice", "shift", "access", "safety", "reports", "admin", "proposals", "risk-voice", "keeper", "changelog", "inbox", "duties"]);

for (const h of routes) {
  location.hash = h;
  sandbox.render();
  const chunk = [view.innerHTML, nav.innerHTML, crumb.innerHTML, sandbox.document.querySelector("#notifDrop").innerHTML].join("\n");
  for (const m of chunk.matchAll(/class="([^"]*)"/g)) m[1].split(/\s+/).filter(Boolean).forEach(c => usedClasses.add(c));
  for (const m of chunk.matchAll(/var\(--([\w-]+)/g)) usedVars.add(m[1]);
  for (const m of chunk.matchAll(/data-act="([\w-]+)"/g)) usedActs.add(m[1]);
  for (const m of chunk.matchAll(/href="#([^"]*)"/g)) hrefs.add(m[1]);
  const ids2 = [...chunk.matchAll(/\sid="([^"]+)"/g)].map(m => m[1]);
  const d = ids2.filter((x, i, a) => a.indexOf(x) !== i);
  if (d.length) { console.log("duplicate ids:", h, d); dupIds++; }
  const badSpan = (chunk.match(/<span/g) || []).length - (chunk.match(/<\/span>/g) || []).length;
  if (badSpan) { console.log("span imbalance:", h, badSpan); fail++; }
}

const repUsed = new Set();
for (const chunk of [repHtml, repPage, vm.runInContext('REPORT.loaded = false; reportBodyHtml()', sandbox), vm.runInContext('REPORT.loaded = true; REPORT.err = "x"; reportBodyHtml()', sandbox)]) {
  for (const m of String(chunk).matchAll(/class="([^"]*)"/g)) m[1].split(/\s+/).filter(Boolean).forEach(c => repUsed.add(c));
}
const repUnknown = [...repUsed].filter(c => !definedClasses.has(c) && c !== "on");
console.log("report classes used:", repUsed.size, "| not in CSS:", repUnknown.length, repUnknown.join(", "));
if (repUnknown.length) fail++;
vm.runInContext('REPORT.err = ""; REPORT.loaded = true;', sandbox);
const unknownClasses = [...usedClasses].filter(c => !definedClasses.has(c) && !c.startsWith("i-") && c !== "on");
const unknownVars = [...usedVars].filter(v => !definedVars.has(v));
const unknownActs = [...usedActs].filter(a => !handledActs.has(a));
const badHrefs = [...hrefs].filter(x => !x.startsWith("i-")).filter(x => !knownRoutes.has(x.replace(/^\/?/, "").split("/")[0].split("?")[0]));

console.log("\n--- audit ---");
console.log("classes used:", usedClasses.size, "| not in CSS:", unknownClasses.length, unknownClasses.slice(0, 12).join(", "));
console.log("css vars used:", usedVars.size, "| undefined:", unknownVars.length, unknownVars.join(", "));
console.log("data-act used:", usedActs.size, "| unhandled:", unknownActs.join(", ") || "none");
console.log("internal links:", hrefs.size, "| unknown route:", badHrefs.join(", ") || "none");
console.log("duplicate id pages:", dupIds);
if (unknownClasses.length || unknownVars.length || unknownActs.length || badHrefs.length || dupIds) fail++;

/* login screen check */
vm.runInContext("state.authed = false; AUTH.user = null", sandbox);
location.hash = "#/";
sandbox.render();
const loginEl = sandbox.document.querySelector("#login");
const appEl = sandbox.document.querySelector("#app");
if (loginEl.hidden !== false || appEl.hidden !== true) { console.log("login: not shown for signed-out state"); fail++; }
else console.log("\nlogin screen: shown when signed out");


// ===== v34 — TBM 회의록(별첨3-8) · 안전지킴이 활동보고서 · 4대 실무 문서 일괄 출력 =====
vm.runInContext('AUTH.user = { id: 1, loginId: "kim.dh", role: "superadmin", name: "김도현", team: "HS2 사업팀", part: "검색대", position: "그룹장", sabun: "TSS-1" };', sandbox);
const v34TbmRec = { isAdmin: true, tbm: { id: 31, title: "v34 검색대 TBM", tbmDate: "2026-12-22", zone: "검색대", workContent: "출입통제", hazards: "차량 동선", safetyMeasures: "유도선 보행", focusHazard: "바닥 결빙", focusMeasure: "제설", preCheckNote: "점검 완료", postResultNote: "이상 없음", absenteeNote: "전달 완료", activityStart: "06:55", activityEnd: "07:00", targetPost: "정문 검색대", hostOrg: "HS2 사업팀", hostPosition: "그룹장", hostName: "김도현", createdByName: "김도현", dailyChecks: { riskAssessment: "Y", fitness: "Y", ppe: "Y", sop: "N", hazardAware: "Y" }, status: "open", statusLabel: "진행 중", closed: false }, invites: [{ name: "송민석", sabun: "TSS-1", team: "HS2", part: "검색대", signed: true, signedLabel: "12/22 07:01", signatureData: "data:image/png;base64,AAAA" }, { name: "박현장", sabun: "TSS-2", team: "HS2", part: "검색대", signed: false }], guestSignatures: [] };
const v34New = vm.runInContext('pageTbmNew()', sandbox);
check("v34 TBM new form: 빠른 시간 칩 · 주기 가이드 · Daily 점검 · 활동주관 서명 · 사진 2장 · 조직 정보",
  ["data-act=\"tbmTimePreset\"", "주간 06:55~07:00", "야간 17:55~18:00", "직접 입력", "data-act=\"tbmCyclePreset\"", "고위험 Post · 매일", "저위험 Post · 매주",
    "권장 참여 인원 4~10명", 'id="tbmFocusHazard"', 'id="tbmFocusMeasure"', 'id="tbmPreCheck"', 'id="tbmPostResult"', 'id="tbmAbsentee"', 'id="tbmDailyBox"',
    "data-act=\"tbmDaily\"", 'id="tbmHostPad"', 'id="tbmPhoto1"', 'id="tbmPhoto2"', 'id="tbmBizTeam"', 'id="tbmBizGroup"', 'id="tbmBizDept"'].every(t => v34New.includes(t)));
const tbmRecPrint = vm.runInContext('tbmRecordPrintHtml(' + JSON.stringify(v34TbmRec) + ')', sandbox);
check("v34 TBM 회의록 인쇄: 공식 양식 제목 · 잠재/중점 위험요인 ↔ 대책 · Daily · 참석자 서명",
  ["사업장 TBM(Tool Box Meeting) 회의록", "실시일자", "활동시간", "대상 Post", "활동주관", "잠재위험요인", "중점위험요인", "Daily 점검사항", "참석자 · 자필 서명", "초대", "송민석"].every(t => tbmRecPrint.includes(t)));
check("v34 keeperRiskLevelOf 6단계 (20~16 허용 불가 · 15 중대한 · 12~9 상당한 · 8~6 경미한 · 5~4 허용 가능한 · 3~1 수용 가능한)",
  vm.runInContext('keeperRiskLevelOf(20).label === "허용 불가" && keeperRiskLevelOf(16).label === "허용 불가" && keeperRiskLevelOf(15).label === "중대한" && keeperRiskLevelOf(12).label === "상당한" && keeperRiskLevelOf(9).label === "상당한" && keeperRiskLevelOf(8).label === "경미한" && keeperRiskLevelOf(6).label === "경미한" && keeperRiskLevelOf(5).label === "허용 가능한" && keeperRiskLevelOf(4).label === "허용 가능한" && keeperRiskLevelOf(3).label === "수용 가능한" && keeperRiskLevelOf(1).label === "수용 가능한" && keeperRiskLevelOf(0) === null', sandbox));
vm.runInContext('KEEPER.form.v34 = null; const _v = keeperV34Ensure(); _v.likelihood = 4; _v.severity = 3; _v.afterLikelihood = 2; _v.afterSeverity = 2; _v.measures = {"2": true};', sandbox);
const krzHtml = vm.runInContext('keeperRiskPanelHtml()', sandbox);
const kpMsHtml = vm.runInContext('keeperMeasuresHtml()', sandbox);
check("v34 위험성평가 자동 계산: 4×3=12 상당한 · 개선 후 2×2=4 허용 가능한 · 관리기준 6단계 표시",
  krzHtml.includes("<b>12</b>") && krzHtml.includes("상당한 · 12~9") && krzHtml.includes("개선 전 <b>12점 · 상당한</b> → 개선 후 <b>4점 · 허용 가능한</b>") && krzHtml.includes("허용 불가") && krzHtml.includes("수용 가능한") && (krzHtml.match(/class="krz-row/g) || []).length === 6 && krzHtml.includes('krz-row on'));
check("v34 개선대책 우선순위 4종 다중 선택 칩", (kpMsHtml.match(/data-act="keepMeasure"/g) || []).length === 4 && ["1. 본질적 대책", "2. 공학적 대책", "3. 관리적 대책", "4. 개인 보호구"].every(t => kpMsHtml.includes(t)) && kpMsHtml.includes('kp-ms on'));
const kpV34Sample = { id: 77, logDate: "2026-12-22", shift: "주간", zone: "검색대", userName: "송민석", sabun: "TSS-1", position: "사원", deptPath: "HS2 > 검색대", hireDate: "2025-01-01", activityPeriod: "2026년 12월", createdAt: "2026-12-22T01:00:00Z", updatedAt: "2026-12-22T01:00:00Z", createdLabel: "12/22 10:00", status: "pending", statusLabel: "확인 대기", surveyResult: "바닥 미끄럼", actionContent: "매트 배치", requestContent: "조명 교체", nearMissShare: "없음", hazardFactor: "젖은 바닥", hazardType: "전도", likelihood: 4, severity: 3, riskScore: 12, riskLevel: "상당한", afterLikelihood: 2, afterSeverity: 2, afterScore: 4, afterLevel: "허용 가능한", measures: ["2", "4"], measuresJson: "[\"2\",\"4\"]", photoNote: "검색대 앞", photoBefore1Url: "/api/attachments/1/view", photoAfter1Url: "/api/attachments/2/view", signatureData: "data:image/png;base64,AAAA", confirmComment: "", confirmedBy: "", confirmedLabel: null, proposalLinked: true, proposalId: 9, proposal: { kind: "안전보건", topic: "미끄럼 방지 매트", purpose: "전도 예방", current: "없음", problem: "미끄럼", plan: "매트 설치", effect: "부상 감소", grade: "나" } };
vm.runInContext('KEEPER.detail = ' + JSON.stringify(kpV34Sample) + '; KEEPER.detailId = "77";', sandbox);
const kpV34Detail = vm.runInContext('keeperDetailBodyHtml()', sandbox);
check("v34 keeper 상세: Ⅰ~Ⅴ 카드 · 위험성 12 상당한 · 개선대책 · 개선제안 연계 #9 · 확인 폼",
  kpV34Detail.includes("kp-rec-v34") && kpV34Detail.includes("Ⅰ. 기본 정보") && kpV34Detail.includes("Ⅱ. 주요 활동 내용") && kpV34Detail.includes("Ⅲ. 위험성평가") && kpV34Detail.includes("Ⅳ. 활동 사진") && kpV34Detail.includes("Ⅴ. 개선 제안 연계") && kpV34Detail.includes("상당한") && kpV34Detail.includes("허용 가능한") && kpV34Detail.includes("#/proposals/p/9") && kpV34Detail.includes('id="keepConfirmForm"') && kpV34Detail.includes("/api/keeper-logs/77/export.docx"));
const kpV34Print = vm.runInContext('keeperPrintHtml(KEEPER.detail)', sandbox);
check("v34 keeper 인쇄(PDF): 통합양식 Ⅰ~Ⅴ · 위험성 크기 · 6단계 관리기준 · 우선순위 · 근거 문구",
  ["안전지킴이 활동 보고서", "Ⅰ. 기본 정보", "Ⅱ. 주요 활동 내용", "Ⅲ. 위험성평가", "Ⅳ. 활동 사진", "Ⅴ. 개선 제안", "허용 불가", "중대한", "상당한", "경미한", "허용 가능한", "수용 가능한", "고용노동부고시 제2026-73호", "제10조제3항", "1. 본질적 대책", "4. 개인 보호구", "12점 · 상당한", "4점 · 허용 가능한"].every(t => kpV34Print.includes(t)));
const xpProp = vm.runInContext('xpToolbarHtml("proposals")', sandbox);
const xpRisk = vm.runInContext('xpToolbarHtml("risk")', sandbox);
const xpKeep = vm.runInContext('xpToolbarHtml("keeper")', sandbox);
const xpTbm = vm.runInContext('xpToolbarHtml("tbm")', sandbox);
check("v34 4대 실무 문서 일괄 출력 툴바 (엑셀·워드·PDF 버튼 + 기간/구역 필터)",
  xpProp.includes("/api/proposals/export.xlsx") && xpProp.includes("/api/proposals/export.docx") && xpProp.includes('data-act="xpPdf"') && xpProp.includes('id="xpFrom"') &&
  xpRisk.includes("/api/risk-opinions/export.xlsx") && xpRisk.includes("/api/risk-opinions/export.docx") && xpRisk.includes('id="xpZone"') &&
  xpKeep.includes("/api/keeper-logs/export.xlsx") && xpKeep.includes("/api/keeper-logs/export.docx") &&
  xpTbm.includes("/api/tbm/export.xlsx") && xpTbm.includes("/api/tbm/export.docx") && xpTbm.includes("PDF 일괄 인쇄"));
check("v34 제안 선택 PDF (목록 선택 상자·선택 바)", vm.runInContext('PROPOSALS.items = [{ id: 5, title: "샘플 제안", status: "submitted", statusLabel: "심사 대기", category: "시설·설비", userName: "송민석", createdLabel: "12/22 10:00", problem: "문제" }]; PROPOSALS.loaded = true; PROPOSALS.err = ""; PROPOSALS.sel = {"5": true}; const _bar = propSelBarHtml(); const _list = proposalListHtml(); PROPOSALS.sel = {}; _bar.includes("1건") && _bar.includes("propSelPdf") && _list.includes("data-act=\\"propSel\\"")', sandbox));
// 인쇄물 날짜 — 밤 12시~아침 9시(세계 표준시로는 전날) 기록도 한국 날짜로, 연도까지 찍는다
check("print dates use KST with year", vm.runInContext(`(function(){
  const at = "2026-12-28T20:30:00.000Z";
  const r = riskPrintHtml({ id: 1, createdAt: at, createdLabel: "12/29 05:30", actionAt: at, actionLabel: "12/29 05:30" }, null);
  const k = keeperV34PrintHtml({ createdAt: at, logDate: "2026-12-29", items: {} });
  const m = tbmRecordPrintHtml({ tbm: { id: 1, tbmDate: "2026-12-29" }, invites: [{ name: "가", signed: true, signedAt: at }], guestSignatures: [] });
  return r.includes("<th>등록일시</th><td>2026.12.29 05:30</td>") && r.includes("<th>조치일시</th><td>2026.12.29 05:30</td>") && k.includes("제출 일자 : 2026.12.29") && m.includes("2026.12.29 (화)") && m.includes("2026.12.29 05:30");
})()`, sandbox));
// 인쇄 양식 — 가능성(5칸)과 중대성(4칸)의 칸 수 합이 같고, 사진 표에 빈 칸이 남지 않는다
check("keeper print rows line up", vm.runInContext(`(function(){
  const h = keeperV34PrintHtml({ createdAt: "2026-12-28T20:30:00.000Z", logDate: "2026-12-29", likelihood: 4, severity: 3, items: {} });
  const row = label => (h.match(new RegExp("<tr><th[^>]*>" + label + "</th>.*?</tr>", "s")) || [""])[0];
  const sum = s => (s.match(/colspan="(\\d+)"/g) || []).reduce((n, c) => n + Number(c.replace(/\\D/g, "")), 0);
  const photo = row("개선 전");
  return sum(row("가능성")) === 20 && sum(row("중대성")) === 20 && (photo.match(/<td/g) || []).length === 2 && !/undefined|NaN|\\[object/.test(h);
})()`, sandbox));
// 일괄 인쇄 — 사진이 늦게 와도 다 온 뒤에 인쇄 창이 열린다(끝내 오지 않은 사진 수를 알려 준다)
{
  const late = () => { const on = {}; return { complete: false, naturalWidth: 0, addEventListener: (k, f) => { on[k] = f; }, fire(k) { this.complete = true; this.naturalWidth = k === "load" ? 10 : 0; on[k] && on[k](); } }; };
  const a = late(), b = late(); let left = -1;
  const ready = vm.runInContext("imagesReady", sandbox);
  const job = ready({ querySelectorAll: () => [a, b, { complete: true, naturalWidth: 10 }] }).then(n => { left = n; });
  a.fire("load"); await new Promise(r => setTimeout(r, 5)); const early = left;
  b.fire("error"); await job;
  check("bulk print waits for photos", early === -1 && left === 1 && (await ready({ querySelectorAll: () => [] })) === 0);
}
// 홈과 로그인은 같은 뼈대이고, 사진 위에는 음영도 글자도 얹지 않는다
check("photos stay clean: no scrim, greeting and title sit in the band below", (() => {
  const css = html.slice(html.indexOf("<style"), html.indexOf("</style>"));
  const hero = html.slice(html.indexOf('<div class="login-hero">'), html.indexOf('<div class="login-body">'));
  return /\.home-hero\.bleed \.home-hero-scrim \{ display: none; \}/.test(css) && /\.home-hero\.bleed \.home-hero-txt \{[^}]*background: none;/.test(css)
    && !html.includes("login-scrim") && hero.indexOf('id="loginPhoto"') < hero.indexOf('class="login-band"') && hero.indexOf('class="login-band"') < hero.indexOf('class="login-title"')
    && html.includes('class="appbar login-bar"');
})());
check("login photo focus keeps heads inside any frame", vm.runInContext(`(function(){
  const box = document.querySelector("#loginBg"), img = document.querySelector("#loginPhoto"), keep = loginBgShown, out = [];
  for (const [w, h] of [[390, 252], [360, 112], [820, 589], [820, 901], [768, 407]]) for (let i = 0; i < 7; i++) {
    loginBgShown = LOGIN_BG_POOL[i]; box.clientWidth = w; box.clientHeight = h; img.naturalWidth = 756; img.naturalHeight = 1344; img.style.objectPosition = "";
    fitLoginPhoto();
    const drawH = 1344 * Math.max(w / 756, h / 1344), rest = drawH - h, y = parseFloat(String(img.style.objectPosition).split(" ")[1]) / 100 * rest;
    const head = HERO_HEAD_M[i] * drawH - y;            // 상자 안에서 머리 맨 윗선까지의 거리
    out.push(head >= 0 && head <= h * .6);
  }
  loginBgShown = keep; return out.length === 35 && out.every(Boolean);
})()`, sandbox));
check("dates of another year carry the year", vm.runInContext('dateShort("2025-12-29") === "2025.12.29" && dateShort(kstTodayStr()) === kstTodayStr().slice(5).replace("-", "/") && dateShort(kstTodayStr().slice(0, 4) + "-01-05") === "01/05"', sandbox));
check("v34 bulk print root & helpers", vm.runInContext('typeof runBulkPrint === "function" && typeof runXpPdf === "function" && typeof xpHydrate === "function" && typeof onTbmRecordSave === "function" && typeof keeperV34PrintHtml === "function"', sandbox));

// ===== v40 — 할 일·알림·내 기록 · 안전보건 일정 · 위험성 지도 · 월간 보고서 · 빠른 검색 · 임시저장 · 글씨 크기 =====
const v40From = ix.length;
const run = code => vm.runInContext(code, sandbox);
const page = (hash, role) => { run(`state.authed = true; state.booting = false; AUTH.user = { id: 1, loginId: "kim.dh", role: "${role || "superadmin"}", name: "김도현", team: "HS2 사업팀", part: "", position: "그룹장", sabun: "TSS-1", privacyAgreed: true };`); location.hash = hash; sandbox.render(); return view.innerHTML; };
const count = (h, re) => (h.match(re) || []).length;
const TODO = (key, tone, title, link) => ({ key, type: "tbm", title, body: "검색대", status: tone === "late" ? "2일 지남" : "오늘", tone, link });

// 할 일과 알림
run('resetInbox(); INBOX.todos = null; INBOX.alerts = null;');
const ibPage = page("#/inbox");
check("v40 inbox: 탭 3개(할 일·알림·내 기록) + 첫 탭만 보임", count(ibPage, /role="tab"/g) === 3 && count(ibPage, /role="tabpanel"/g) === 3 && count(ibPage, /aria-selected="true"/g) === 1 && ibPage.includes('id="ibTabs-p-todo" aria-labelledby="ibTabs-t-todo">') && count(ibPage, /role="tabpanel"[^>]* hidden>/g) === 2);
check("v40 inbox: 주소의 tab 값으로 해당 칸이 열림", page("#/inbox?tab=mine").includes('id="ibTabs-p-mine" aria-labelledby="ibTabs-t-mine">') && page("#/inbox?tab=wrong").includes('id="ibTabs-p-todo" aria-labelledby="ibTabs-t-todo">'));
run(`INBOX.todos = ${JSON.stringify([TODO("a", "late", "늦은 서명", "#/tbm/p/1"), TODO("b", "now", "오늘 서명", "#/tbm/p/2"), TODO("c", "now", "<img src=x onerror=1>", "#/tbm/p/3")])};`);
const todoHtml = run("todoListHtml()");
check("v40 할 일: 늦은 일이 먼저, 빈 묶음은 숨김, 글자는 안전하게", todoHtml.indexOf("늦은 일") > 0 && todoHtml.indexOf("늦은 일") < todoHtml.indexOf("지금 할 일") && !todoHtml.includes("곧 할 일") && count(todoHtml, /class="ib-row"/g) === 3 && !todoHtml.includes("<img src=x"));
check("v40 할 일이 없으면 다음 행동을 권함", (run("INBOX.todos = []; todoListHtml()")).includes("지금 처리할 일이 없습니다") && run("todoListHtml()").includes('href="#/risk-voice?tab=write"'));
run('INBOX.alerts = [{id:1,kind:"notice",title:"새 공지",body:"1월 근무표",link:"#/notice/p/1",timeLabel:"방금",read:false},{id:2,kind:"risk",title:"의견 조치 완료",body:"매트 교체",link:"#/risk-voice/p/1",timeLabel:"어제",read:true}];');
const alHtml = run("alertListHtml()");
check("v40 알림: 안 읽은 것만 표시 + 모두 읽음 단추", count(alHtml, /is-unread/g) === 1 && count(alHtml, /class="ib-new"/g) === 1 && /data-act="alertAll">/.test(alHtml) && /data-act="alertAll" disabled/.test(run("INBOX.alerts.forEach(n => { n.read = true; }); alertListHtml()")));
run('INBOX.records = [{key:"p1",type:"proposal",typeLabel:"개선제안",id:1,title:"매트 교체",meta:"검색대",link:"#/proposals/p/1",timeLabel:"12월 3일",steps:["접수","심사","결정"],step:2,done:false,statusLabel:"심사 중",tone:"now"},{key:"r1",type:"risk",typeLabel:"의견청취",id:1,title:"바닥 물기",meta:"정문",link:"#/risk-voice/p/1",timeLabel:"12월 1일",steps:["접수","조치"],step:2,done:true,statusLabel:"조치 완료",tone:"ok"}]; INBOX.recFilter = "";');
const recHtml = run("myRecordsHtml()");
check("v40 내 기록: 진행 중만 먼저, 단계 표시", recHtml.includes("매트 교체") && !recHtml.includes("바닥 물기") && count(recHtml, /<i class="on">/g) === 2 && run('INBOX.recFilter = "all"; myRecordsHtml()').includes("바닥 물기"));
run('applyInboxBrief({ todoCount: 3, unread: 2, first: { key: "a", type: "tbm", title: "늦은 서명", body: "", status: "2일 지남", tone: "late", link: "#/tbm/p/1" } });');
check("v40 종 표시: 할 일 + 새 알림 합계, 없으면 숨김", run('$("#inboxCount").textContent') === "5" && run('$("#inboxCount").hidden') === false && run('applyInboxBrief({}); $("#inboxCount").hidden') === true);
check("v40 홈 할 일 띠: 하나면 바로 그 화면, 여럿이면 목록", run('applyInboxBrief({ todoCount: 1, unread: 0, first: { title: "서명", status: "오늘", tone: "now", link: "#/tbm/p/1" } }); homeTodoHtml()').includes('href="#/tbm/p/1"') && run('applyInboxBrief({ todoCount: 3, unread: 0, first: { title: "서명", status: "오늘", tone: "now", link: "#/tbm/p/1" } }); homeTodoHtml()').includes("그 밖에 2건") && run("homeTodoHtml()").includes('href="#/inbox"') && run("applyInboxBrief({}); homeTodoHtml()") === "");
const we = (feels, code) => run(`(workEnvGuide({ feels: ${feels}, code: ${code}, temp: ${feels} }) || { title: "" }).title`);
check("v40 작업 환경 안내: 체감 31·33·38도, 영하, 비 기준", we(38, 0).includes("멈춰") && we(33, 0).includes("2시간마다 20분") && we(31, 0).includes("더위") && we(20, 0) === "" && we(-3, 0).includes("추위") && we(-3, 71).includes("결빙") && we(15, 61).includes("비"));

// 안전보건 일정(관리자)
const dutyFx = (id, state, title) => ({ id, tplKey: "", title, category: "위험성평가", cycle: "monthly", cycleLabel: "매월", nextDue: "2026-12-31", nextDueLabel: "12월 31일", ownerName: "박세윤", basis: "고시 제16조", basisUrl: "https://www.law.go.kr/", note: "", checkNeeded: false, active: state !== "off", lastDone: "", lastDoneLabel: "", state, daysLeft: 2, ddayLabel: state === "late" ? "3일 지남" : "2일 남음" });
const dutyShell = page("#/duties");
check("v40 일정 화면: 탭 2개 + 추가·불러오기·엑셀", count(dutyShell, /role="tab"/g) === 2 && dutyShell.includes('href="#/duties/new"') && dutyShell.includes('data-act="dutyTpl"') && dutyShell.includes('href="/api/duties/export.xlsx"'));
check("v40 일정은 관리자만", page("#/duties", "user").includes("관리자만 볼 수 있는 화면입니다") && page("#/duties/new", "user").includes("관리자만 볼 수 있는 화면입니다") && page("#/duties/p/1", "user").includes("관리자만 볼 수 있는 화면입니다"));
page("#/duties");
run(`DUTY.data = ${JSON.stringify({ items: [dutyFx(1, "late", "정기평가"), dutyFx(2, "soon", "주간 회의"), dutyFx(3, "off", "안 쓰는 일정")], summary: { late: 1, soon: 1 }, templates: [{ key: "risk_monthly", title: "상시평가", cycleLabel: "매월", firstDue: "2026-12-31", note: "안내", basis: "고시", basisUrl: "https://www.law.go.kr/", checkNeeded: false, imported: false }, { key: "contract_joint", title: "합동점검", cycleLabel: "분기마다", firstDue: "2027-03-31", note: "안내", basis: "규칙", basisUrl: "https://www.law.go.kr/", checkNeeded: true, imported: false }], basisCheckedAt: "2026-12-29" })}; DUTY.err = ""; DUTY.tplOpen = true;`);
const dutyHtml = run("dutyListHtml()"), tplHtml = run("dutyTplHtml()");
check("v40 일정 목록: 결론 한 줄 → 지난 것 → 곧 할 것, 쓰지 않는 일정은 접음", dutyHtml.includes("예정일이 지난 일정이 1건, 곧 할 일정이 1건 있습니다.") && dutyHtml.indexOf("정기평가") < dutyHtml.indexOf("주간 회의") && /<details class="fold"><summary>쓰지 않는 일정/.test(dutyHtml));
check("v40 기본 일정: 확인이 필요한 항목은 미리 고르지 않음, 근거 링크 표시", /value="risk_monthly" checked/.test(tplHtml) && /value="contract_joint">/.test(tplHtml) && count(tplHtml, /원문 보기/g) === 2);
run(`DUTY.detail = ${JSON.stringify({ duty: dutyFx(1, "late", "정기평가"), logs: [{ id: 9, doneLabel: "11월 30일", dueLabel: "11월 30일", memo: "완료", byName: "박세윤" }], today: "2026-12-29", cycles: [{ key: "monthly", label: "매월" }], categories: ["위험성평가"], basisCheckedAt: "2026-12-29" })}; DUTY.detailErr = "";`);
const dutyDt = run("dutyDetailHtml()");
check("v40 일정 상세: 근거 링크 · 완료 기록 양식 · 미래 날짜 막음 · 기록이 있으면 삭제 단추 없음", dutyDt.includes('id="dutyDoneForm"') && dutyDt.includes('max="2026-12-29"') && dutyDt.includes("원문 보기") && dutyDt.includes('data-act="dutyUndo"') && !dutyDt.includes('data-act="dutyDel"'));
const contFx = { ok: true, month: "2026-12", label: "2026년 12월", isCurrent: true, isFuture: false, monthly: { count: 2, participants: 2, resolved: 1, logs: [], state: "partial", duty: { id: 1, active: true } }, weekly: { weeks: [{ no: 1, label: "11월 30일~12월 6일", state: "none", logs: [] }], done: 0, past: 1, duty: null }, daily: { days: [{ date: "2026-12-01", dow: 2, state: "done", sessions: 1, invited: 5, signed: 4 }, { date: "2026-12-02", dow: 3, state: "none", sessions: 0, invited: 0, signed: 0 }, { date: "2026-12-03", dow: 4, state: "future" }], done: 1, past: 2 }, basis: { rule: "「사업장 위험성평가에 관한 지침」(고용노동부고시 제2026-73호)", penaltyFrom: "2027-01-01", checkedAt: "2026-12-29", sources: [{ label: "지침 원문", url: "https://www.law.go.kr/" }] } };
run(`DUTY.cont = ${JSON.stringify(contFx)}; DUTY.contErr = "";`);
const contHtml = run("continuousHtml()");
check("v40 상시평가 현황: 비어 있는 것 요약 + 달력 + 근거", contHtml.includes("기록이 비어 있는 것은 월 1회 근로자 참여 평가, 주간 회의 1주, TBM 1일입니다.") && count(contHtml, /class="cal-d is-/g) === 3 && contHtml.includes("grid-column:span 1") && contHtml.includes("제2026-73호"));

// 위험성 지도 · 월간 보고서
const cells = f => [5, 4, 3, 2, 1].map(l => [1, 2, 3, 4].map(v => ({ likelihood: l, severity: v, score: l * v, count: f(l, v) })));
const rmHtml = run(`riskMapHtml(${JSON.stringify({ rated: 2, compared: 1, lowered: 1, avgBefore: 12, avgAfter: 4, before: cells((l, v) => (l === 4 && v === 3 ? 2 : 0)), after: cells((l, v) => (l === 2 && v === 2 ? 1 : 0)) })})`);
check("v40 위험성 지도: 5×4칸 두 장 + 문장 + 표", count(rmHtml, /class="rm-c is-/g) === 40 && count(rmHtml, /rm-c is-mid has/g) === 1 && count(rmHtml, /rm-c is-lo has/g) === 1 && rmHtml.includes("1건의 위험성이 낮아졌습니다") && count(rmHtml, /<tr><th scope="row">/g) === 3 && run("riskMapHtml(null)").includes("활동보고서가 없습니다"));
const mrep = page("#/reports");
check("v40 월간 보고서 양식: 12개월 선택 · 결론 · 요청 · 워드 받기", mrep.includes('id="mrepForm"') && count((mrep.match(/<select class="select" id="mrepMonth">[\s\S]*?<\/select>/) || [""])[0], /<option/g) === 12 && mrep.includes('id="mrepText"') && mrep.includes('id="mrepReq"') && mrep.includes("워드 파일 받기") && !page("#/reports", "user").includes('id="mrepForm"'));

// 빠른 검색 · 임시저장 · 글씨 크기
page("#/");
check("v40 찾기: 띄어쓰기 무시 · 초성 · 관련 낱말", run('textMatch("위험성평가 의견청취", "위험성 평가") && textMatch("위험성평가 의견청취", "ㅇㅎㅅ") && !textMatch("위험성평가 의견청취", "ㅋㅋ")') && run('paletteListHtml("건강진단")').includes('href="#/duties"') && run('paletteListHtml("없는낱말zz")').includes("결과가 없습니다"));
page("#/", "user");
check("v40 찾기: 일반 계정에는 관리자 메뉴가 나오지 않음", !run('paletteListHtml("일정")').includes('href="#/duties"') && !run('paletteListHtml("")').includes('href="#/tbm/new"') && run('paletteListHtml("")').includes('href="#/risk-voice?tab=write"'));
page("#/proposals?tab=write");
run('$("#propTitle").value = "쓰던 제목"; draftSave("proposal");');
check("v40 임시저장: 계정별 보관 · 2주 뒤 만료 · 비우면 삭제", run('draftRead("proposal").v.f.propTitle') === "쓰던 제목" && run('AUTH.user.id = 2; draftRead("proposal")') === null && run('AUTH.user.id = 1; const _d = JSON.parse(lsGet(draftKey("proposal"), "null")); _d.at -= 15 * 86400000; lsSet(draftKey("proposal"), JSON.stringify(_d)); draftRead("proposal")') === null && run('$("#propTitle").value = ""; draftSave("proposal"); lsGet(draftKey("proposal"), "없음")') === "없음");
check("v40 글씨 크기: 3단계, 이상한 값이면 보통", count(run("fontCardHtml()"), /name="fontSize"/g) === 3 && run('setFontScale("1.25"); fontScale()') === "1.25" && run('lsSet("gs.fs", "9"); fontScale()') === "1" && run('setFontScale("1"); fontScale()') === "1");

// 화면 통일: 창 제목 · 작성/기록 탭 · 지난 TBM · 메일 설정 범위
const titled = routes.map(h => { location.hash = h; sandbox.render(); return [h, sandbox.document.title]; }).filter(([, t]) => !t.endsWith("휴먼TSS 시설·안전 포털"));
check("v40 창 제목이 모든 화면에서 같은 이름으로 끝남", !titled.length, titled.map(x => x.join(" ")).join(", ").slice(0, 200));
check("v40 관리자는 기록 칸, 현장 근무자는 쓰기 칸이 먼저", ["proposals", "risk-voice", "keeper"].every(r => /aria-selected="true"[^>]*data-k="list"/.test(page("#/" + r)) && /aria-selected="true"[^>]*data-k="write"/.test(page("#/" + r, "user"))));
run('TBM.isAdmin = true; TBM.items = Array.from({ length: 14 }, (_, i) => ({ id: i + 1, title: "TBM " + (i + 1), tbmDate: "2026-12-0" + (1 + i % 9), zone: "정문", status: i ? "closed" : "open", statusLabel: i ? "마감" : "진행 중", createdByName: "김도현", inviteCount: 5, signedCount: 5, unsignedCount: 0, pct: 100 })); TBM.loaded = true; TBM.err = ""; paintTbmList();');
const tbmSplit = run('$("#tbmList").innerHTML');
check("v40 TBM 목록: 진행 중은 카드, 마감된 것은 10건씩 간단히", tbmSplit.includes("진행 중") && tbmSplit.includes("지난 TBM") && count(tbmSplit, /class="ib-row/g) === 10 && tbmSplit.includes('data-act="tbmMore"'));
run('MAIL.loaded = true; MAIL.configured = true; MAIL.from = "portal@example.test"; MAIL.providerLabel = "메일 서비스"; TBM.items = [];');
page("#/me", "user");
check("v40 메일 설정: 보내는 주소와 방식은 관리자에게만", !run("mailCardHtml()").includes("portal@example.test") && !run("mailCardHtml()").includes("메일 서비스") && (page("#/me"), run("mailCardHtml()").includes("portal@example.test")));
// 글꼴에 없는 기호(①·Ⅰ·★ 등)와 그림문자를 화면 문구에 쓰지 않는다(공식 양식 표기 Ⅰ~Ⅴ 는 상세·인쇄에만).
const odd = routes.map(h => { const t = page(h).replace(/<[^>]+>/g, " "); return [h, [...new Set(t.match(/[①-⑳Ⅰ-Ⅻ㎡÷★☆●○■□▲▼◆‰\u{1F300}-\u{1FAFF}\u2600-\u27BF]/gu) || [])].join("")]; }).filter(x => x[1]);
check("v40 화면에 글꼴 밖 기호·그림문자가 없음", !odd.length, odd.map(x => x.join(" ")).join(", ").slice(0, 200));

// 글쓰기 — 단추로 모양 넣기(다시 누르면 풀림) · 새 글만 임시저장 · 비공개로 저장
const fmt = (v, a, b, k) => { const r = run(`compFormatText(${JSON.stringify(v)}, ${a}, ${b}, ${JSON.stringify(k)})`); return v.slice(0, r.s) + r.text + v.slice(r.e) + "|" + r.a + "|" + r.b; };
const mk = run("COMP_FMT.map(f => f.k)");
check("v40 글쓰기 단추: 소제목·목록·강조 상자·굵게", mk.length === 4 && fmt("가\n나\n다", 2, 5, mk[1]) === "가\n- 나\n- 다|9|9" && fmt("- 나\n- 다", 0, 7, mk[1]) === "나\n다|3|3" && fmt("- 나", 0, 3, mk[0]) === "## 나|4|4" && fmt("", 0, 0, mk[2]).startsWith("> ")
  && fmt("가나다", 1, 2, "b") === "가**나**다|1|6" && fmt("가**나**다", 1, 6, "b") === "가나다|1|2" && fmt("가", 1, 1, "b") === "가**굵게 쓸 말**|3|9");
const wrNew = page("#/write?kind=notice"), wrEdit = page("#/write?edit=n01");
check("v40 글쓰기: 단추 4개와 미리보기, 임시저장은 새 글에만", count(wrNew, /data-act="compFmt"/g) === 4 && wrNew.includes('data-act="compPreview"') && wrNew.includes('id="df-post"') && !wrEdit.includes('id="df-post"') && wrNew.includes(">비공개 (관리자만 봄)</option>") && !/발행|임시 저장/.test(wrNew.replace(/<[^>]+>/g, " ")));
// 목록 — 한 줄에 같은 정보를 두 번 적지 않는다 · 공지사항은 목록이 첫 화면
const ntHtml = (page("#/notice"), run('LIST.kind = "notice"; LIST.q = ""; LIST.cat = ""; LIST.pin = false; LIST.page = 1; paintList();'), sandbox.document.querySelector("#listBody").innerHTML);
const ntRows = ntHtml.split('class="li nr-row"').slice(1);
check("v40 공지사항: 목록이 바로 열리고 날짜는 한 줄에 한 번, 빈 첨부는 숨김", page("#/notice").includes('id="listBody"') && page("#/notice").includes("<h2 class=\"ptitle\">공지사항</h2>") && ntRows.length === 6 && ntRows.every(r => count(r.replace(/<[^>]+>/g, " "), /(?:^|\s)\d\d\/\d\d(?=\s|$)/g) === 1) && !/첨부 0개|>고정</.test(ntHtml), ntRows.length);
// 기록 탭의 숫자는 전체 건수가 아니라 처리할 건수라고 적는다
run("KEEPER.summary = { total: 11, pending: 3, confirmed: 8, today: 0 };");
check("v40 기록 탭: 숫자 앞에 대기라고 적음", /id="keepTabs-n-list">대기 \d+</.test(run('viewTabsHtml("keepTabs", "x", [{ k: "list", t: "기록", n: 3, pre: "대기 " }], "list")')) && ["proposals", "risk-voice", "keeper"].every(h => /-n-list"(?: hidden)?>대기 \d+</.test(page("#/" + h))));
// 비공개 글 — 관리자가 보는 모든 목록에서 표시한다
const dTag = '<span class="badge warn plain">비공개</span>', keepState = run('JSON.stringify([byId("n01").postState, byId("f13").postState])');
run('byId("n01").postState = "draft"; byId("f13").postState = "draft";');
const dfList = (page("#/notice"), run("LIST.page = 1; paintList();"), sandbox.document.querySelector("#listBody").innerHTML), dfSeen = [dfList, page("#/notice/p/n01"), page("#/board"), page("#/safety"), page("#/safety/p/f13"), page("#/search?q=" + encodeURIComponent(run('byId("n01").title')))].map(h => count(h, new RegExp(dTag.replace(/[/]/g, "\\$&"), "g")));
run(`(function(k){ byId("n01").postState = k[0]; byId("f13").postState = k[1]; })(${keepState})`);
check("v40 비공개 글: 목록·상세·공지·자료실·검색에 표시, 공개 글에는 없음", dfSeen.every(n => n >= 1) && !page("#/board").includes(dTag) && !page("#/safety").includes(dTag), dfSeen.join(","));
// 공지·인수인계 — 예시 글이 아니라 실제 인수인계 기록을 보여 준다
const keepHo = run("JSON.stringify(HANDOVERS)");
run('HANDOVERS.loaded = true; HANDOVERS.err = ""; HANDOVERS.items = [1,2,3,4,5].map(i => ({ id: i, zone: "검색대", shift: "야간", content: i === 1 ? "<b>벨트</b> 점검 요청" : "전달 " + i, authorName: "송민석", acked: i > 1, timeLabel: "12/29 22:0" + i }));');
const bdHtml = page("#/board"), bdHo = bdHtml.slice(bdHtml.indexOf('id="boardHo"'));
run("HANDOVERS.items = [];"); const bdNone = page("#/board"); run(`Object.assign(HANDOVERS, ${keepHo})`);
check("v40 공지·인수인계: 최근 인수인계 4건과 확인 대기, 없으면 안내", count(bdHo, /class="li" href="#\/handover"/g) === 4 && count(bdHo, /확인 대기/g) === 1 && bdHo.includes("&lt;b&gt;벨트&lt;/b&gt;") && bdNone.includes("아직 인수인계 기록이 없습니다") && count(bdHtml, /href="#\/notice\/p\//g) === 4);
// 막다른 링크 — 준비 중인 화면으로는 어디서도 안내하지 않는다(모든 화면·글 상세·검색·빠른 검색)
const deep = [...routes, ...run('POSTS.filter(postOpen).map(p => "#/" + KIND[p.kind].route + "/p/" + p.id)'), ...["검색대", "결빙", "인수인계", "위험성평가", "연말", "근무표", "교대", "출입"].map(q => "#/search?q=" + encodeURIComponent(q))];
const soonLinks = [...new Set(["superadmin", "user"].flatMap(r => deep.flatMap(h => [...page(h, r).matchAll(/(?:href|data-to)="#\/?([^"?]*)/g)].map(m => m[1]))))].filter(x => run(`!!soonInfo(${JSON.stringify(x.split("/").filter(Boolean))})`));
check("v40 준비 중인 화면으로 가는 링크가 없음", deep.length > 90 && !soonLinks.length && run('!searchAll("교대").posts.some(p => !postOpen(p))'), soonLinks.slice(0, 6).join(", "));
check("v40 글 인쇄: 옆 상자와 단추 없이 본문만", /@media print \{(?:(?!\n\})[\s\S])*\.detail-grid > aside, [^{]*\.pager \{ display: none !important; \}/.test(html) && /<\/div>\s*<aside>/.test(page("#/notice/p/n01")));
// 칸 크기와 자리 — 어느 목록이든 찾기 칸이 먼저, 입력칸 글자는 16px(작으면 아이폰이 화면을 확대한다)
const order = [["#/notice", 'id="listSearch"', 'id="catChips"'], ["#/safety", 'id="safetyQ"', 'data-act="safetyCat"'], ["#/proposals", 'id="propQ"', 'data-act="propFilter"'], ["#/risk-voice", 'id="riskQ"', 'data-act="riskFilter"'], ["#/keeper", 'id="keepDateFilter"', 'data-act="keepFilter"']].filter(([h, a, b]) => { const t = page(h), i = t.indexOf(a), j = t.indexOf(b); return i < 0 || j < 0 || i > j; }).map(x => x[0]);
check("v40 칸 크기와 자리: 찾기 칸 먼저, 입력칸 44px·16px, 고르기 단추 40px", !order.length && /\.finput input, \.fp-search input \{ height: var\(--tap\)[^}]*font-size: var\(--fs-base\)/.test(html) && /\n\.chip, [^{]*\{ min-height: 40px; padding: 0 14px; font-size: var\(--fs-sm\)/.test(html), order.join(", "));
// 상세 화면의 서명 그림 — 칸 높이를 넘지 않게 묶는다
check("v40 서명 상자: 그림이 상자 밖으로 잘리지 않음", /\.fp-sign-box \{[^}]*grid-template: minmax\(0, 1fr\) \/ minmax\(0, 1fr\)/.test(html));

console.log("\n--- v40 ---");
for (const [n, okk, ex] of ix.slice(v40From)) console.log(`${okk ? " ok " : "FAIL"} ${n}${ex && !okk ? "  (" + ex + ")" : ""}`);

for (const [n, okk, ex] of ix) if (!okk) console.log("   FAIL detail:", n, ex ? "→ " + ex : "");
console.log(`\nroutes rendered cleanly: ${routeOk}/${routes.length}`);
console.log(fail ? `${fail} problem(s)` : "all routes rendered cleanly");
process.exit(fail ? 1 : 0);
