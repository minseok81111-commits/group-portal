// Cloudflare R2 영구 저장 모드 검증
// 실제 Cloudflare 대신 같은 S3(SigV4) 규격의 로컬 모의 서버를 R2_ENDPOINT 로 가리켜
// 업로드·조회·다운로드·삭제·메일 첨부·장애 처리·재시작(빈 디스크) 후 유지까지 끝까지 확인한다.
//
//  확인 항목
//  1) SigV4 서명이 AWS 공식 예제 벡터와 일치 (crypto 만으로 구현한 서명 정확성)
//  2) R2 환경변수 4개 미설정/부분 설정 → 비활성, 모두 설정 → 활성, 엔드포인트 기본값·재정의
//  3) 로컬 폴백 모드(환경변수 없음): 업로드가 uploads/ 폴더에 저장 (기존 동작 유지)
//  4) R2 모드: 공지 첨부·현장 사진 업로드가 R2(PUT) 로 가고 로컬 디스크에는 안 쌓임
//  5) 기존 로컬 레코드(stored_name 이 로컬 파일명)는 R2 모드에서도 폴백 조회 가능
//  6) R2 저장 사진 인라인 조회(/view: Content-Type·inline·Cache-Control·nosniff) / 다운로드(/download)
//  7) 순회점검 전/후 사진·이슈 사진이 R2 에서 조회됨
//  8) 메일 자동 발송 시 R2 에서 읽은 사진이 base64 첨부로 원본과 일치
//  9) R2 업로드 실패 → 502 STORAGE_ERROR + DB·저장소에 찌꺼기 없음 / 조회 실패 → 502
// 10) 글 삭제 시 R2 오브젝트 DELETE + 로컬 레코드 삭제
// 11) 서버 재시작 + 빈 디스크(재배포 모사) 후에도 R2 사진 조회 유지
//
// 사용법: node test/r2.mjs      (npm test 실행기에 포함)
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import crypto from "node:crypto";
import { spawn, spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(here, "..");
const NODE = process.execPath;
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "gp-r2-"));
const DB_PATH = path.join(TMP, "portal.test.db");
const UPLOAD_DIR = path.join(TMP, "uploads");

const BUCKET = "portal-r2-test";
const ACCESS = "TESTACCESSKEY123456";
const SECRET = "test-secret-key-abcdef0123456789";
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
const PNG2 = Buffer.concat([PNG, Buffer.from("after-photo")]); // 내용이 다른 두 번째 사진
const SAMPLE_TEXT = Buffer.from(`R2 첨부 문서 검증 ${new Date().toISOString()}\n두 번째 줄\n`, "utf8");

let pass = 0, fail = 0;
function check(name, cond, detail) {
  if (cond) { pass++; console.log(`PASS | ${name}${detail ? " | " + detail : ""}`); }
  else { fail++; console.log(`FAIL | ${name}${detail ? " | " + detail : ""}`); }
}
const sha256hex = (buf) => crypto.createHash("sha256").update(buf).digest("hex");
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

/* ------------------------------------------------------- R2 모의 서버 */
const objects = new Map(); // key(버킷 뒤 경로) → { body, contentType }
const r2log = [];
let failNextPut = false;
let failNextGet = false;

const r2Server = http.createServer((req, res) => {
  const chunks = [];
  req.on("data", c => chunks.push(c));
  req.on("end", () => {
    const body = Buffer.concat(chunks);
    const u = new URL(req.url, "http://127.0.0.1");
    const auth = String(req.headers.authorization || "");
    const m = /^AWS4-HMAC-SHA256 Credential=([^/]+)\/(\d{8})\/([^/]+)\/([^/]+)\/aws4_request, SignedHeaders=([^,]+), Signature=([0-9a-f]{64})$/.exec(auth);
    const payloadHash = sha256hex(body);
    const entry = {
      method: req.method,
      path: u.pathname,
      headers: req.headers,
      bodyLen: body.length,
      authOk: false
    };
    if (m) {
      const signed = m[5].split(";");
      entry.scope = `${m[2]}/${m[3]}/${m[4]}`;
      entry.authOk = m[1] === ACCESS && m[3] === "auto" && m[4] === "s3"
        && signed.includes("host") && signed.includes("x-amz-content-sha256") && signed.includes("x-amz-date")
        && req.headers["x-amz-content-sha256"] === payloadHash
        && /^\d{8}T\d{6}Z$/.test(String(req.headers["x-amz-date"] || ""));
    }
    r2log.push(entry);

    if (!entry.authOk) {
      res.writeHead(403, { "Content-Type": "application/xml" });
      res.end("<Error><Code>SignatureDoesNotMatch</Code><Message>bad auth</Message></Error>");
      return;
    }

    const rel = u.pathname.replace(/^\/+/, "");
    const slash = rel.indexOf("/");
    const bucket = slash < 0 ? rel : rel.slice(0, slash);
    const key = slash < 0 ? "" : rel.slice(slash + 1);
    entry.bucket = bucket;
    entry.key = key;

    if (bucket !== BUCKET) {
      res.writeHead(404, { "Content-Type": "application/xml" });
      res.end("<Error><Code>NoSuchBucket</Code><Message>no bucket</Message></Error>");
      return;
    }

    if (req.method === "PUT") {
      if (failNextPut) {
        failNextPut = false;
        res.writeHead(500, { "Content-Type": "application/xml" });
        res.end("<Error><Code>InternalError</Code><Message>simulated failure</Message></Error>");
        return;
      }
      objects.set(key, { body, contentType: req.headers["content-type"] || "application/octet-stream" });
      res.writeHead(200, { ETag: `"${sha256hex(body).slice(0, 32)}"` });
      res.end();
      return;
    }
    if (req.method === "GET") {
      if (failNextGet) {
        failNextGet = false;
        res.writeHead(500, { "Content-Type": "application/xml" });
        res.end("<Error><Code>InternalError</Code><Message>simulated failure</Message></Error>");
        return;
      }
      const obj = objects.get(key);
      if (!obj) {
        res.writeHead(404, { "Content-Type": "application/xml" });
        res.end("<Error><Code>NoSuchKey</Code><Message>not found</Message></Error>");
        return;
      }
      res.writeHead(200, { "Content-Type": obj.contentType, "Content-Length": obj.body.length });
      res.end(obj.body);
      return;
    }
    if (req.method === "DELETE") {
      objects.delete(key);
      res.writeHead(204);
      res.end();
      return;
    }
    res.writeHead(405);
    res.end();
  });
});
const listen = (srv) => new Promise(r => srv.listen(0, "127.0.0.1", () => r(srv.address().port)));

/* ------------------------------------------------------- 메일(Brevo) 스텁 */
const mailStub = { requests: [] };
const mailServer = http.createServer((req, res) => {
  let body = "";
  req.on("data", c => { body += c; });
  req.on("end", () => {
    let json = null;
    try { json = JSON.parse(body); } catch (e) { /* 무시 */ }
    mailStub.requests.push({ path: req.url, headers: req.headers, json });
    res.writeHead(201, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ messageId: `<r2-stub-${mailStub.requests.length}@test.local>` }));
  });
});

/* ------------------------------------------------------- 앱 서버 도우미 */
async function startApp(env, label) {
  const port = 4100 + Math.floor(Math.random() * 800);
  const log = path.join(TMP, `server-${label}.log`);
  const out = fs.openSync(log, "a");
  const child = spawn(NODE, [path.join(ROOT, "server.js")], {
    cwd: ROOT,
    env: { ...env, PORT: String(port), HOST: "127.0.0.1", DB_PATH, UPLOAD_DIR, AUTO_SEED: "false", COOKIE_SECURE: "false", TRUST_PROXY: "false" },
    stdio: ["ignore", out, out]
  });
  let exited = null;
  child.on("exit", c => { exited = c; });
  const base = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 120; i++) {
    if (exited !== null) throw new Error(`서버(${label})가 일찍 종료: ` + fs.readFileSync(log, "utf8"));
    try { const r = await fetch(base + "/api/health"); if (r.ok) return { child, base, log }; } catch (e) {}
    await sleep(150);
  }
  throw new Error(`서버(${label}) 기동 시간 초과\n` + fs.readFileSync(log, "utf8"));
}
function stopApp(child) {
  return new Promise(r => {
    child.once("exit", () => r());
    child.kill("SIGTERM");
    setTimeout(() => { try { child.kill("SIGKILL"); } catch (e) {} r(); }, 2000);
  });
}
async function login(base, id, pw) {
  const res = await fetch(base + "/api/login", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ id, pw, keep: false })
  });
  if (!res.ok) throw new Error(`로그인 실패 ${id}: ${res.status}`);
  const arr = typeof res.headers.getSetCookie === "function" ? res.headers.getSetCookie() : [res.headers.get("set-cookie")];
  return (arr || []).filter(Boolean).map(c => c.split(";")[0]).join("; ");
}
async function jfetch(base, cookie, p, opts = {}) {
  const method = opts.method || (opts.json !== undefined || opts.form ? "POST" : "GET");
  const init = { method, headers: { ...(opts.headers || {}) } };
  if (cookie) init.headers.Cookie = cookie;
  if (opts.json !== undefined) { init.headers["Content-Type"] = "application/json"; init.body = JSON.stringify(opts.json); }
  if (opts.form) init.body = opts.form;
  const res = await fetch(base + p, init);
  let data = null;
  try { data = await res.json(); } catch (e) {}
  return { status: res.status, data };
}
async function uploadFile(base, cookie, kind, buffer, type, filename) {
  const fd = new FormData();
  fd.append("file", new Blob([buffer], { type }), filename);
  const r = await jfetch(base, cookie, kind === "photo" ? "/api/photos" : "/api/uploads", { form: fd });
  return { status: r.status, data: r.data, id: r.data && r.data.attachment && r.data.attachment.id };
}
const localFiles = () => {
  try { return fs.readdirSync(UPLOAD_DIR).filter(f => f !== ".gitkeep").sort(); }
  catch (e) { return []; }
};
function readStoredName(id) {
  const req = createRequire(path.join(ROOT, "noop.js"));
  const Database = req("better-sqlite3");
  const db = new Database(DB_PATH, { readonly: true });
  try {
    const row = db.prepare("SELECT stored_name FROM attachments WHERE id = ?").get(id);
    return row ? row.stored_name : null;
  } finally { db.close(); }
}
function countAttachments() {
  const req = createRequire(path.join(ROOT, "noop.js"));
  const Database = req("better-sqlite3");
  const db = new Database(DB_PATH, { readonly: true });
  try { return db.prepare("SELECT COUNT(*) n FROM attachments").get().n; }
  finally { db.close(); }
}

(async () => {
  /* ---------- 0. 단위 검증: 환경변수 인식 · SigV4 서명 ---------- */
  console.log("=== 0. r2.js 단위 검증 ===");
  const r2 = createRequire(path.join(ROOT, "noop.js"))("./r2.js");
  const savedEnv = {};
  for (const k of ["R2_ACCOUNT_ID", "R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY", "R2_BUCKET", "R2_ENDPOINT"]) savedEnv[k] = process.env[k];
  const clearR2 = () => { for (const k of Object.keys(savedEnv)) delete process.env[k]; };
  const restoreR2 = () => { for (const [k, v] of Object.entries(savedEnv)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; } };

  clearR2();
  const c0 = r2.config();
  check("0-1 R2 환경변수 없음 → 비활성(로컬 폴백)", c0.enabled === false && c0.endpoint === "", `enabled=${c0.enabled}`);
  process.env.R2_ACCOUNT_ID = "acct123";
  process.env.R2_ACCESS_KEY_ID = "key";
  process.env.R2_SECRET_ACCESS_KEY = "sec";
  const cPartial = r2.config();
  check("0-2 일부만 설정(R2_BUCKET 없음) → 비활성", cPartial.enabled === false, `enabled=${cPartial.enabled}`);
  process.env.R2_BUCKET = "my-bucket";
  const cFull = r2.config();
  check("0-3 4개 모두 설정 → 활성 · 기본 엔드포인트",
    cFull.enabled === true && cFull.endpoint === "https://acct123.r2.cloudflarestorage.com",
    `endpoint=${cFull.endpoint}`);
  process.env.R2_ENDPOINT = "http://127.0.0.1:9999/";
  const cOverride = r2.config();
  check("0-4 R2_ENDPOINT 지정 시 그 주소(끝 슬래시 제거)", cOverride.endpoint === "http://127.0.0.1:9999", cOverride.endpoint);
  check("0-5 오브젝트 키 표시(marker) 왕복",
    r2.isMarker("r2:attachments/2026/12/abc.png") && !r2.isMarker("deadbeef.png")
      && r2.keyFromMarker(r2.markerFor("attachments/x.png")) === "attachments/x.png"
      && /^attachments\/\d{4}\/\d{2}\/[0-9a-f]{24}\.png$/.test(r2.newObjectKey(".png")),
    r2.newObjectKey(".png"));
  restoreR2();

  // AWS 공식 문서의 SigV4(GET Object) 예제 벡터
  const vec = r2.signV4({
    method: "GET",
    url: "https://examplebucket.s3.amazonaws.com/test.txt",
    headers: { Range: "bytes=0-9" },
    body: Buffer.alloc(0),
    now: new Date("2013-05-24T00:00:00Z"),
    region: "us-east-1", service: "s3",
    accessKeyId: "AKIAIOSFODNN7EXAMPLE",
    secretAccessKey: "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY"
  });
  check("0-6 SigV4 서명 = AWS 공식 예제와 일치",
    vec.signature === "f0e8bdb87c964420e857bd35b5d6ed310bd44f0170aba48dd91039c6036bdb41"
      && vec.signedHeaders === "host;range;x-amz-content-sha256;x-amz-date"
      && vec.payloadHash === "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
    vec.signature);

  /* ---------- 준비: 모의 서버 + 임시 DB 시드 ---------- */
  const r2Port = await listen(r2Server);
  const mailPort = await listen(mailServer);
  const R2_ENDPOINT = `http://127.0.0.1:${r2Port}`;
  const BREVO_URL = `http://127.0.0.1:${mailPort}/send`;
  console.log(`\n[stub] R2=${R2_ENDPOINT} bucket=${BUCKET} · mail=${BREVO_URL} · [tmp] ${TMP}`);

  fs.mkdirSync(UPLOAD_DIR, { recursive: true });
  const baseEnv = { ...process.env };
  delete baseEnv.DATABASE_URL;
  delete baseEnv.BREVO_API_KEY; delete baseEnv.RESEND_API_KEY; delete baseEnv.BREVO_API_URL; delete baseEnv.RESEND_API_URL;
  // 사용자 .env 에 R2 값이 생겨도 테스트가 흔들리지 않도록 빈 문자열로 덮어쓴다(loadDotEnv 는 undefined 일 때만 채움).
  for (const k of ["R2_ACCOUNT_ID", "R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY", "R2_BUCKET", "R2_ENDPOINT"]) baseEnv[k] = "";

  const seedRes = spawnSync(NODE, [path.join(ROOT, "seed.js")], { cwd: ROOT, env: { ...baseEnv, DB_PATH }, encoding: "utf8" });
  if (seedRes.status !== 0) throw new Error("시드 실패: " + (seedRes.stderr || seedRes.stdout));
  console.log("[seed] 임시 DB 시드 완료");

  /* ---------- 1. 로컬 폴백 모드 (R2 환경변수 없음) ---------- */
  console.log("\n=== 1. 로컬 폴백 모드 (R2 미설정) ===");
  let srv = await startApp(baseEnv, "local");
  let health = await (await fetch(srv.base + "/api/health")).json();
  check("1-1 /api/health storage=local", health.ok === true && health.mode === "sqlite" && health.storage === "local", JSON.stringify(health));
  const adminLocal = await login(srv.base, "kim.dh", "Tss-admin-2026!");
  const userLocal = await login(srv.base, "ms.song", "Tss-user-2026!");
  const upLegacy = await uploadFile(srv.base, userLocal, "photo", PNG, "image/png", "기존로컬사진.png");
  check("1-2 로컬 모드 사진 업로드 201", upLegacy.status === 201 && !!upLegacy.id, `id=${upLegacy.id}`);
  const LEG_ID = upLegacy.id;
  const legStored = readStoredName(LEG_ID);
  const legView = await fetch(`${srv.base}/api/attachments/${LEG_ID}/view`, { headers: { Cookie: adminLocal } });
  const legViewBuf = Buffer.from(await legView.arrayBuffer());
  check("1-3 로컬 업로드는 uploads/ 폴더에 저장 · 조회 동일",
    !!legStored && !legStored.startsWith("r2:") && localFiles().includes(legStored) && legView.status === 200 && legViewBuf.equals(PNG),
    `stored=${legStored} files=${localFiles().length}`);
  await stopApp(srv.child);

  /* ---------- 2. R2 모드 ---------- */
  console.log("\n=== 2. R2 모드 기동 ===");
  const r2Env = {
    ...baseEnv,
    R2_ACCOUNT_ID: "test-account-id",
    R2_ACCESS_KEY_ID: ACCESS,
    R2_SECRET_ACCESS_KEY: SECRET,
    R2_BUCKET: BUCKET,
    R2_ENDPOINT,
    BREVO_API_KEY: "test-brevo-key",
    BREVO_API_URL: BREVO_URL,
    MAIL_FROM: "휴먼TSS 포털 <minseok1004.song@humantss.com>"
  };
  srv = await startApp(r2Env, "r2");
  health = await (await fetch(srv.base + "/api/health")).json();
  check("2-1 /api/health storage=r2", health.ok === true && health.storage === "r2", JSON.stringify(health));
  const admin = await login(srv.base, "kim.dh", "Tss-admin-2026!");
  const user = await login(srv.base, "ms.song", "Tss-user-2026!");

  // 2-2 기존 로컬 레코드 폴백 조회
  const legInR2 = await fetch(`${srv.base}/api/attachments/${LEG_ID}/view`, { headers: { Cookie: admin } });
  const legInR2Buf = Buffer.from(await legInR2.arrayBuffer());
  check("2-2 R2 모드에서도 기존 로컬 레코드(stored_name 로컬) 폴백 조회 200",
    legInR2.status === 200 && legInR2Buf.equals(PNG), `status=${legInR2.status}`);

  // 2-3 공지 첨부 문서 업로드 → R2 PUT
  const filesBefore = localFiles().length;
  const upDoc = await uploadFile(srv.base, admin, "upload", SAMPLE_TEXT, "text/plain", "검증문서.txt");
  const DOC_ID = upDoc.id;
  const docStored = readStoredName(DOC_ID);
  const docKey = docStored && docStored.startsWith("r2:") ? r2.keyFromMarker(docStored) : null;
  const docPut = r2log.filter(e => e.method === "PUT").slice(-1)[0];
  check("2-3 문서 업로드 201 → R2 에 저장(stored_name=r2:…, 로컬 디스크 증가 없음)",
    upDoc.status === 201 && !!docKey && docKey.startsWith("attachments/") && docKey.endsWith(".txt")
      && objects.has(docKey) && objects.get(docKey).body.equals(SAMPLE_TEXT)
      && localFiles().length === filesBefore,
    `id=${DOC_ID} key=${docKey}`);
  check("2-4 R2 PUT 요청 서명 형식·리전·서비스(scope …/auto/s3, 페이로드 해시 일치)",
    !!docPut && docPut.authOk && /^[0-9]{8}\/auto\/s3$/.test(docPut.scope || "")
      && docPut.path === `/${BUCKET}/${docKey}` && docPut.bodyLen === SAMPLE_TEXT.length,
    `scope=${docPut && docPut.scope} path=${docPut && docPut.path}`);

  // 2-5 다운로드(다른 세션) — R2 GET + 헤더 유지
  const dl = await fetch(`${srv.base}/api/attachments/${DOC_ID}/download`, { headers: { Cookie: user } });
  const dlBuf = Buffer.from(await dl.arrayBuffer());
  const dlDisp = dl.headers.get("content-disposition") || "";
  const docGet = r2log.filter(e => e.method === "GET" && e.key === docKey).slice(-1)[0];
  check("2-5 R2 문서 다운로드 200 · 원본 동일 · attachment 헤더 · octet-stream",
    dl.status === 200 && dlBuf.equals(SAMPLE_TEXT)
      && dl.headers.get("content-type") === "application/octet-stream"
      && dl.headers.get("x-content-type-options") === "nosniff"
      && dlDisp.includes("attachment") && dlDisp.includes(encodeURIComponent("검증문서.txt"))
      && !!docGet && docGet.authOk,
    `status=${dl.status} ctype=${dl.headers.get("content-type")}`);

  // 2-6 공지 첨부 사진 업로드 → 게시글 작성 → 인라인 조회
  const upPostPic = await uploadFile(srv.base, admin, "upload", PNG, "image/png", "현장 사진.png");
  const POSTPIC_ID = upPostPic.id;
  const postStored = readStoredName(POSTPIC_ID);
  const postKey = postStored && r2.isMarker(postStored) ? r2.keyFromMarker(postStored) : null;
  check("2-6 공지 첨부사진 업로드 201 → R2 저장",
    upPostPic.status === 201 && !!postKey && objects.has(postKey) && objects.get(postKey).body.equals(PNG),
    `id=${POSTPIC_ID} key=${postKey}`);
  const postRes = await jfetch(srv.base, admin, "/api/posts", {
    json: {
      kind: "notice", cat: "운영", title: "[R2검증] 사진 첨부 공지", summary: "R2 저장 사진",
      body: "R2 모드 사진 첨부 공지입니다.", attachments: [POSTPIC_ID, DOC_ID]
    }
  });
  const POST_ID = postRes.data && postRes.data.post && postRes.data.post.id;
  check("2-7 사진 첨부 공지 작성 201", postRes.status === 201 && !!POST_ID, `post=${POST_ID}`);

  const pv = await fetch(`${srv.base}/api/attachments/${POSTPIC_ID}/view`, { headers: { Cookie: user } });
  const pvBuf = Buffer.from(await pv.arrayBuffer());
  const pvDisp = pv.headers.get("content-disposition") || "";
  check("2-8 R2 사진 인라인 조회 200 (image/png · inline · private max-age=3600 · nosniff · 원본 동일)",
    pv.status === 200 && pvBuf.equals(PNG)
      && pv.headers.get("content-type") === "image/png"
      && pv.headers.get("cache-control") === "private, max-age=3600"
      && pv.headers.get("x-content-type-options") === "nosniff"
      && pvDisp.includes("inline"),
    `status=${pv.status} cc=${pv.headers.get("cache-control")}`);

  // 2-9 순회점검 전/후 사진 (일반 사용자 업로드 → R2 → 조회)
  const upBefore = await uploadFile(srv.base, user, "photo", PNG, "image/png", "점검전.png");
  const upAfter = await uploadFile(srv.base, user, "photo", PNG2, "image/png", "조치후.png");
  const PH1 = upBefore.id, PH2 = upAfter.id;
  const ph1Key = r2.keyFromMarker(readStoredName(PH1) || "");
  const ph2Key = r2.keyFromMarker(readStoredName(PH2) || "");
  check("2-9 순회점검 전/후 사진 업로드 → R2 저장",
    upBefore.status === 201 && upAfter.status === 201
      && objects.has(ph1Key) && objects.get(ph1Key).body.equals(PNG)
      && objects.has(ph2Key) && objects.get(ph2Key).body.equals(PNG2),
    `before=${PH1} after=${PH2}`);
  const patrolRes = await jfetch(srv.base, user, "/api/patrol-inspections", {
    json: {
      zone: "G1 검색대", content: "[R2검증] 순회점검 전/후 사진", 
      beforeAttachmentId: PH1, afterAttachmentId: PH2, sendMail: false
    }
  });
  const insp = patrolRes.data && patrolRes.data.inspection;
  const inspViewBefore = insp ? await fetch(srv.base + insp.beforeUrl, { headers: { Cookie: admin } }) : null;
  const inspViewAfter = insp ? await fetch(srv.base + insp.afterUrl, { headers: { Cookie: admin } }) : null;
  const inspBeforeBuf = inspViewBefore ? Buffer.from(await inspViewBefore.arrayBuffer()) : Buffer.alloc(0);
  const inspAfterBuf = inspViewAfter ? Buffer.from(await inspViewAfter.arrayBuffer()) : Buffer.alloc(0);
  check("2-10 순회점검 등록 201 · beforeUrl/afterUrl 이 R2 사진을 그대로 조회",
    patrolRes.status === 201 && patrolRes.data.mailStatus === "skipped_user_off"
      && insp.beforeUrl === `/api/attachments/${PH1}/view` && insp.afterUrl === `/api/attachments/${PH2}/view`
      && inspViewBefore.status === 200 && inspBeforeBuf.equals(PNG)
      && inspViewAfter.status === 200 && inspAfterBuf.equals(PNG2),
    `inspection=${insp && insp.id} mail=${patrolRes.data.mailStatus}`);

  // 2-11 이슈 사진 + 자동 메일 (R2 에서 읽은 사진이 base64 첨부로 실림)
  const upIssue = await uploadFile(srv.base, user, "photo", PNG, "image/png", "이슈사진.png");
  const IPH = upIssue.id;
  const mailCountBefore = mailStub.requests.length;
  const issueRes = await jfetch(srv.base, user, "/api/issues", {
    json: {
      title: "[R2검증] 이슈 사진 메일", description: "R2 에 저장된 사진이 메일 첨부로 가야 합니다.",
      location: "G2", photoAttachmentId: IPH, sendMail: true
    }
  });
  const mailReq = mailStub.requests[mailCountBefore];
  const mailAtt = mailReq && mailReq.json && Array.isArray(mailReq.json.attachment) ? mailReq.json.attachment[0] : null;
  const mailAttBuf = mailAtt ? Buffer.from(mailAtt.content || "", "base64") : Buffer.alloc(0);
  check("2-11 이슈 등록 201 · 메일 sent · R2 사진이 base64 첨부(원본과 일치)",
    issueRes.status === 201 && issueRes.data.mailStatus === "sent" && issueRes.data.mailAttachmentCount === 1
      && !!mailAtt && mailAtt.name === "이슈사진.png" && mailAttBuf.equals(PNG),
    `status=${issueRes.data && issueRes.data.mailStatus} attachments=${issueRes.data && issueRes.data.mailAttachmentCount} name=${mailAtt && mailAtt.name}`);
  const issueViewUrl = issueRes.data && issueRes.data.issue && issueRes.data.issue.photoUrl;
  const issuePic = await fetch(srv.base + issueViewUrl, { headers: { Cookie: admin } });
  const issuePicBuf = Buffer.from(await issuePic.arrayBuffer());
  check("2-12 이슈 photoUrl R2 사진 조회 200 · 원본 동일",
    issuePic.status === 200 && issuePicBuf.equals(PNG), `url=${issueViewUrl} status=${issuePic.status}`);

  // 2-13 R2 업로드 실패 → 502 STORAGE_ERROR, DB·로컬·R2 에 찌꺼기 없음
  const attCountBefore = countAttachments();
  const objCountBefore = objects.size;
  const filesBeforeFail = localFiles().length;
  failNextPut = true;
  const upFail = await uploadFile(srv.base, user, "photo", PNG, "image/png", "실패사진.png");
  check("2-13 R2 업로드 실패 → 502 STORAGE_ERROR · DB 행/오브젝트/로컬 파일 증가 없음",
    upFail.status === 502 && upFail.data && upFail.data.code === "STORAGE_ERROR"
      && countAttachments() === attCountBefore && objects.size === objCountBefore
      && localFiles().length === filesBeforeFail,
    `status=${upFail.status} code=${upFail.data && upFail.data.code} att=${attCountBefore}→${countAttachments()}`);

  // 2-14 R2 조회 실패 → 502 STORAGE_ERROR
  failNextGet = true;
  const viewFail = await fetch(`${srv.base}/api/attachments/${PH1}/view`, { headers: { Cookie: admin } });
  let viewFailJson = null;
  try { viewFailJson = await viewFail.json(); } catch (e) {}
  check("2-14 R2 조회 실패 → 502 STORAGE_ERROR",
    viewFail.status === 502 && viewFailJson && viewFailJson.code === "STORAGE_ERROR",
    `status=${viewFail.status} code=${viewFailJson && viewFailJson.code}`);

  // 2-15 글 삭제 → R2 오브젝트 DELETE + 첨부 레코드 삭제
  const delRes = await jfetch(srv.base, admin, `/api/posts/${POST_ID}`, { method: "DELETE" });
  const delKeys = r2log.filter(e => e.method === "DELETE").map(e => e.key);
  const gone1 = await fetch(`${srv.base}/api/attachments/${POSTPIC_ID}/view`, { headers: { Cookie: user } });
  const gone2 = await fetch(`${srv.base}/api/attachments/${DOC_ID}/download`, { headers: { Cookie: user } });
  check("2-15 글 삭제 200 → R2 DELETE(사진·문서) · 오브젝트 제거 · 이후 조회 404",
    delRes.status === 200 && delKeys.includes(postKey) && delKeys.includes(docKey)
      && !objects.has(postKey) && !objects.has(docKey)
      && gone1.status === 404 && gone2.status === 404,
    `delete=${delKeys.join(",")} view=${gone1.status} dl=${gone2.status}`);

  // 2-16 모든 R2 요청이 유효한 SigV4 인증을 통과
  const badAuth = r2log.filter(e => !e.authOk);
  check("2-16 R2 모의 서버가 받은 모든 요청 SigV4 인증 통과",
    r2log.length > 0 && badAuth.length === 0 && r2log.some(e => e.method === "PUT") && r2log.some(e => e.method === "GET") && r2log.some(e => e.method === "DELETE"),
    `요청 ${r2log.length}건 (PUT ${r2log.filter(e => e.method === "PUT").length} · GET ${r2log.filter(e => e.method === "GET").length} · DELETE ${r2log.filter(e => e.method === "DELETE").length})`);

  await stopApp(srv.child);

  /* ---------- 3. 재시작 + 빈 디스크(재배포 모사) ---------- */
  console.log("\n=== 3. 서버 재시작 + 빈 디스크(재배포 모사) → R2 사진 유지 ===");
  for (const f of localFiles()) { try { fs.unlinkSync(path.join(UPLOAD_DIR, f)); } catch (e) {} }
  srv = await startApp(r2Env, "r2-restart");
  const admin2 = await login(srv.base, "kim.dh", "Tss-admin-2026!");
  const ph1After = await fetch(`${srv.base}/api/attachments/${PH1}/view`, { headers: { Cookie: admin2 } });
  const ph1AfterBuf = Buffer.from(await ph1After.arrayBuffer());
  const issueAfter = await fetch(`${srv.base}/api/attachments/${IPH}/view`, { headers: { Cookie: admin2 } });
  const issueAfterBuf = Buffer.from(await issueAfter.arrayBuffer());
  check("3-1 빈 디스크로 재기동 후에도 순회점검 사진 조회 200 · 원본 동일",
    ph1After.status === 200 && ph1AfterBuf.equals(PNG) && localFiles().length === 0,
    `status=${ph1After.status} localFiles=${localFiles().length}`);
  check("3-2 재기동 후에도 이슈 사진 조회 200 · 원본 동일",
    issueAfter.status === 200 && issueAfterBuf.equals(PNG), `status=${issueAfter.status}`);
  const delPatrolPhoto = await fetch(`${srv.base}/api/attachments/${PH2}/view`, { headers: { Cookie: admin2 } });
  check("3-3 재기동 후 조치 후 사진(다른 내용)도 200 · 원본 일치",
    delPatrolPhoto.status === 200 && Buffer.from(await delPatrolPhoto.arrayBuffer()).equals(PNG2),
    `status=${delPatrolPhoto.status}`);
  await stopApp(srv.child);

  r2Server.close();
  mailServer.close();
  fs.rmSync(TMP, { recursive: true, force: true });

  console.log(`\nR2 저장 모드 검증: PASS ${pass} / FAIL ${fail}`);
  process.exit(fail === 0 ? 0 : 1);
})().catch(e => {
  console.error("[r2-test] 오류:", e && e.stack ? e.stack : e);
  try { r2Server.close(); mailServer.close(); } catch (e2) {}
  process.exit(1);
});
