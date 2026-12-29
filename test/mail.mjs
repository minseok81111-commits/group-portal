// 메일 자동 발송 검증 — 실제 Brevo/Resend 로 보내지 않고, 같은 HTTPS POST 규격의
// 로컬 스텁 서버를 BREVO_API_URL / RESEND_API_URL 로 가리켜 끝까지 확인한다.
//
//  확인 항목
//   1) Brevo 규격: POST <url>, 헤더 api-key, sender/to/subject/htmlContent/textContent/attachment(base64)
//   2) 사진이 실제 첨부(base64)로 실려 원본 바이트와 일치
//   3) 순회점검·이슈 등록 응답의 mailStatus=sent, 저장은 항상 성공
//   4) 체크 해제(sendMail:false) → skipped_user_off, 발송 요청 없음
//   5) 메일 API 실패(400) → mailStatus=failed + 기록은 저장
//   6) Resend 규격: Authorization Bearer, from "이름 <주소>", attachments[{filename,content}]
//   7) 미설정 상태 → skipped_not_configured (mailer.status())
//   8) 받는 이메일 주소 변경(PUT /api/mail/recipient): 형식 검증·저장·감사로그·
//      테스트/점검/이슈 메일 대상 변경·서버 재시작 후 유지
//
// 사용법: node test/mail.mjs      (npm test 실행기에 포함)
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import { spawn, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(here, "..");
const NODE = process.execPath;
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "gp-mail-"));
const DB_PATH = path.join(TMP, "portal.test.db");
const UPLOAD_DIR = path.join(TMP, "uploads");
const DEFAULT_TO = "minseok1004.song@humantss.com";
const FROM = "휴먼TSS 포털 <minseok1004.song@humantss.com>";

let pass = 0, fail = 0;
function check(name, cond, detail) {
  if (cond) { pass++; console.log(`PASS | ${name}${detail ? " | " + detail : ""}`); }
  else { fail++; console.log(`FAIL | ${name}${detail ? " | " + detail : ""}`); }
}

/* ----------------------------------------------------------- Brevo/Resend 스텁 */
const stub = { requests: [], failNext: false };
const stubServer = http.createServer((req, res) => {
  let body = "";
  req.on("data", c => { body += c; });
  req.on("end", () => {
    let json = null;
    try { json = JSON.parse(body); } catch (e) { /* 형식 오류도 기록 */ }
    stub.requests.push({ path: req.url, headers: req.headers, body, json });
    if (req.url.includes("fail") || stub.failNext) {
      res.writeHead(400, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ code: "invalid_parameter", message: "sender is not verified" }));
      return;
    }
    res.writeHead(201, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ messageId: `<stub-${stub.requests.length}@test.local>` }));
  });
});

const listen = (srv) => new Promise(r => srv.listen(0, "127.0.0.1", () => r(srv.address().port)));

/* --------------------------------------------------------------- 앱 서버 기동 */
async function startApp(env, port) {
  const log = path.join(TMP, `server-${port}.log`);
  const out = fs.openSync(log, "a");
  const child = spawn(NODE, [path.join(ROOT, "server.js")], {
    cwd: ROOT,
    env: { ...process.env, PORT: String(port), HOST: "127.0.0.1", DB_PATH, UPLOAD_DIR, AUTO_SEED: "false", COOKIE_SECURE: "false",
      // 메일 테스트는 로컬 uploads/ 폴백 모드로 고정 (사용자 .env 의 R2 설정과 무관)
      R2_ACCOUNT_ID: "", R2_ACCESS_KEY_ID: "", R2_SECRET_ACCESS_KEY: "", R2_BUCKET: "", R2_ENDPOINT: "", ...env },
    stdio: ["ignore", out, out]
  });
  let exited = null;
  child.on("exit", c => { exited = c; });
  const base = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 100; i++) {
    if (exited !== null) throw new Error("서버가 일찍 종료했습니다: " + fs.readFileSync(log, "utf8"));
    try { const r = await fetch(base + "/api/health"); if (r.ok) return { child, base }; } catch (e) {}
    await new Promise(r => setTimeout(r, 150));
  }
  throw new Error("서버 기동 시간 초과\n" + fs.readFileSync(log, "utf8"));
}
function stopApp(child) {
  return new Promise(r => { child.once("exit", () => r()); child.kill("SIGTERM"); setTimeout(() => { try { child.kill("SIGKILL"); } catch (e) {} r(); }, 1500); });
}

async function login(base, id, pw) {
  const res = await fetch(base + "/api/login", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ id, pw, keep: false })
  });
  if (!res.ok) throw new Error(`로그인 실패 ${id}: ${res.status}`);
  const cookies = typeof res.headers.getSetCookie === "function" ? res.headers.getSetCookie() : [res.headers.get("set-cookie")];
  return (cookies || []).filter(Boolean).map(c => c.split(";")[0]).join("; ");
}
async function jfetch(base, cookie, p, opts = {}) {
  const method = opts.method || (opts.json !== undefined || opts.form ? "POST" : "GET");
  const init = { method, headers: { ...(opts.headers || {}) } };
  if (cookie) init.headers.Cookie = cookie;
  if (opts.json !== undefined) { init.headers["Content-Type"] = "application/json"; init.body = JSON.stringify(opts.json); }
  if (opts.form) { init.body = opts.form; }
  const res = await fetch(base + p, init);
  let data = null;
  try { data = await res.json(); } catch (e) {}
  return { status: res.status, data };
}

// 1x1 PNG (진짜 PNG 바이트)
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
async function uploadPhoto(base, cookie, name) {
  const fd = new FormData();
  fd.append("file", new Blob([PNG], { type: "image/png" }), name);
  const r = await jfetch(base, cookie, "/api/photos", { form: fd });
  return { status: r.status, id: r.data && r.data.attachment && r.data.attachment.id };
}

const wait = ms => new Promise(r => setTimeout(r, ms));

(async () => {
  // ---- 0. 준비
  fs.mkdirSync(UPLOAD_DIR, { recursive: true });
  let r = spawnSync(NODE, [path.join(ROOT, "seed.js")], { cwd: ROOT, env: { ...process.env, DB_PATH }, encoding: "utf8" });
  if (r.status !== 0) throw new Error("시드 실패: " + (r.stderr || r.stdout));
  const stubPort = await listen(stubServer);
  const STUB = `http://127.0.0.1:${stubPort}`;
  console.log(`[stub] ${STUB} · [tmp] ${TMP}`);

  // mailer 직접 확인 (서버 없이)
  const mailer = (await import(path.join(ROOT, "mailer.js"))).default;
  const oldEnv = { ...process.env };
  delete process.env.BREVO_API_KEY; delete process.env.RESEND_API_KEY;
  const st0 = mailer.status();
  check("0-1 미설정 상태 인식", st0.configured === false && st0.to === DEFAULT_TO, `configured=${st0.configured}, to=${st0.to}`);
  const prep = mailer.prepareAttachments([
    { filename: "a.png", buffer: Buffer.alloc(1024) },
    { filename: "big.png", buffer: Buffer.alloc(5 * 1024 * 1024) }
  ], 2 * 1024 * 1024);
  check("0-2 용량 초과 사진은 첨부에서 제외하고 이름 남김",
    prep.attachments.length === 1 && prep.dropped.length === 1 && prep.dropped[0].filename === "big.png",
    `첨부 ${prep.attachments.length}, 제외 ${prep.dropped.length}`);
  check("0-3 이메일 형식 검사",
    mailer.isValidEmail("soft8111@naver.com") === true && mailer.isValidEmail("minseok8111@gmail.com") === true
      && mailer.isValidEmail("not-an-email") === false && mailer.isValidEmail("a b@c.com") === false && mailer.isValidEmail("") === false,
    "valid/invalid 구분");

  const PORT1 = 3300 + Math.floor(Math.random() * 200);
  const app = await startApp({
    BREVO_API_KEY: "test-brevo-key",
    BREVO_API_URL: `${STUB}/brevo`,
    MAIL_FROM: FROM,
    DEFAULT_REPORT_EMAIL: DEFAULT_TO
  }, PORT1);
  const cookie = await login(app.base, "test.phone", "Tss-phone-2026!");

  // ---- 1. 메일 설정 상태
  const st = await jfetch(app.base, cookie, "/api/mail/status");
  check("1-1 설정 상태 API", st.status === 200 && st.data.configured === true && st.data.provider === "brevo" && st.data.from === DEFAULT_TO && st.data.to === DEFAULT_TO,
    `configured=${st.data && st.data.configured}, provider=${st.data && st.data.provider}`);
  check("1-2 키 값은 응답에 없음", !JSON.stringify(st.data).includes("test-brevo-key"), "apiKey 미노출");

  // ---- 2. 순회점검 + 사진 → Brevo 규격 발송
  stub.requests.length = 0;
  const ph1 = await uploadPhoto(app.base, cookie, "점검전.png");
  const ph2 = await uploadPhoto(app.base, cookie, "조치후.png");
  check("2-1 사진 업로드", ph1.status === 201 && ph2.status === 201, `id=${ph1.id}, ${ph2.id}`);
  const ins = await jfetch(app.base, cookie, "/api/patrol-inspections", {
    json: { zone: "G1 검색대", content: "[메일검증] 소화기 압력 정상, 표지판 재부착", beforeAttachmentId: ph1.id, afterAttachmentId: ph2.id, deviceLabel: "모바일 · Android" }
  });
  check("2-2 점검 저장 + mailStatus=sent",
    ins.status === 201 && ins.data.mailStatus === "sent" && ins.data.mailTo === DEFAULT_TO && ins.data.mailProvider === "brevo",
    `status=${ins.status}, mailStatus=${ins.data && ins.data.mailStatus}, to=${ins.data && ins.data.mailTo}`);
  check("2-3 사진 2장이 메일에 첨부됨", ins.data.mailAttachmentCount === 2, `count=${ins.data.mailAttachmentCount}`);
  await wait(100);

  const call1 = stub.requests[0];
  check("2-4 Brevo 엔드포인트로 POST", !!call1 && call1.path === "/brevo", call1 ? call1.path : "요청 없음");
  check("2-5 api-key 헤더", !!call1 && call1.headers["api-key"] === "test-brevo-key", call1 ? String(call1.headers["api-key"]) : "-");
  const body1 = (call1 && call1.json) || {};
  check("2-6 sender/to/subject",
    body1.sender && body1.sender.email === DEFAULT_TO && Array.isArray(body1.to) && body1.to[0].email === DEFAULT_TO && /G1 검색대/.test(body1.subject || ""),
    `subject=${body1.subject}`);
  check("2-7 HTML 본문에 구역·내용·작성자·시간",
    /G1 검색대/.test(body1.htmlContent || "") && /소화기 압력 정상/.test(body1.htmlContent || "") && /테스트-휴대폰/.test(body1.htmlContent || "") && /\d{4}\.\d{2}\.\d{2} \d{2}:\d{2} \(한국 시간\)/.test(body1.htmlContent || ""),
    `${(body1.htmlContent || "").length} bytes`);
  check("2-8 텍스트 본문도 함께", /\[점검 내용\]/.test(body1.textContent || "") && /G1 검색대/.test(body1.textContent || ""), `${(body1.textContent || "").length} bytes`);
  const atts = body1.attachment || [];
  const decoded1 = atts[0] ? Buffer.from(atts[0].content, "base64") : Buffer.alloc(0);
  check("2-9 첨부 base64 가 원본 PNG 와 일치 · name 포함",
    atts.length === 2 && decoded1.equals(PNG) && /\.png$/.test(atts[0].name || "") && atts[1].name !== atts[0].name,
    atts.map(a => a.name).join(", "));

  // ---- 3. 테스트 메일
  stub.requests.length = 0;
  const mt = await jfetch(app.base, cookie, "/api/mail/test", { method: "POST" });
  check("3-1 테스트 메일 발송", mt.status === 200 && mt.data.mailStatus === "sent" && /메일 발송 테스트/.test((stub.requests[0] || {}).json ? stub.requests[0].json.subject : ""),
    `mailStatus=${mt.data && mt.data.mailStatus}, subject=${stub.requests[0] && stub.requests[0].json && stub.requests[0].json.subject}`);
  check("3-2 테스트 메일 안내 문구", /받은편지함/.test(mt.data.message || ""), String(mt.data.message).slice(0, 60));
  check("3-2b 기본 상태에서는 환경변수 주소 사용(toSource=env)", st.data.toSource === "env" && st.data.fallbackTo === DEFAULT_TO, `toSource=${st.data && st.data.toSource}`);

  // ---- 3B. 받는 이메일 주소 직접 변경 (PUT /api/mail/recipient) — 관리자 전용
  const NEW_TO = "soft8111@naver.com";
  const adminCookie = await login(app.base, "kim.dh", "Tss-admin-2026!");
  const putUnauth = await jfetch(app.base, "", "/api/mail/recipient", { method: "PUT", json: { email: NEW_TO } });
  check("3-3 비로그인 수신 주소 변경 → 401", putUnauth.status === 401, `status=${putUnauth.status}`);
  const putUser = await jfetch(app.base, cookie, "/api/mail/recipient", { method: "PUT", json: { email: "hacked@example.com" } });
  check("3-3b 일반 계정 수신 주소 변경 → 403 (관리자 전용)", putUser.status === 403, `status=${putUser.status}`);
  const stAfterUser = await jfetch(app.base, cookie, "/api/mail/status");
  check("3-3c 일반 계정의 변경 시도는 저장되지 않음", stAfterUser.data.to === DEFAULT_TO && stAfterUser.data.toSource === "env", `to=${stAfterUser.data && stAfterUser.data.to}, source=${stAfterUser.data && stAfterUser.data.toSource}`);
  const putBad = await jfetch(app.base, adminCookie, "/api/mail/recipient", { method: "PUT", json: { email: "not-an-email" } });
  const putEmpty = await jfetch(app.base, adminCookie, "/api/mail/recipient", { method: "PUT", json: { email: "  " } });
  check("3-4 잘못된 이메일 형식 → 400 + 코드",
    putBad.status === 400 && putBad.data.code === "BAD_EMAIL" && putEmpty.status === 400 && putEmpty.data.code === "EMPTY_EMAIL",
    `bad=${putBad.status}/${putBad.data && putBad.data.code}, empty=${putEmpty.status}/${putEmpty.data && putEmpty.data.code}`);
  const stAfterBad = await jfetch(app.base, cookie, "/api/mail/status");
  check("3-5 잘못된 입력은 저장되지 않음", stAfterBad.data.to === DEFAULT_TO && stAfterBad.data.toSource === "env", `to=${stAfterBad.data && stAfterBad.data.to}`);

  const putOk = await jfetch(app.base, adminCookie, "/api/mail/recipient", { method: "PUT", json: { email: NEW_TO } });
  check("3-6 관리자 수신 주소 저장 200 + to/toSource",
    putOk.status === 200 && putOk.data.ok === true && putOk.data.to === NEW_TO && putOk.data.toSource === "db" && !!putOk.data.updatedAt,
    `status=${putOk.status}, to=${putOk.data && putOk.data.to}, source=${putOk.data && putOk.data.toSource}`);
  const stNew = await jfetch(app.base, cookie, "/api/mail/status");
  check("3-7 상태 API 에 새 주소 반영(환경변수보다 우선)",
    stNew.data.to === NEW_TO && stNew.data.toSource === "db" && stNew.data.fallbackTo === DEFAULT_TO && stNew.data.settingKey === "report_email",
    `to=${stNew.data && stNew.data.to}, source=${stNew.data && stNew.data.toSource}, fallback=${stNew.data && stNew.data.fallbackTo}`);

  stub.requests.length = 0;
  const mtNew = await jfetch(app.base, adminCookie, "/api/mail/test", { method: "POST" });
  await wait(100);
  const bodyMtNew = (stub.requests[0] && stub.requests[0].json) || {};
  check("3-8 테스트 메일 대상이 새 주소로 바뀜",
    mtNew.status === 200 && mtNew.data.mailStatus === "sent" && mtNew.data.mailTo === NEW_TO
      && ((bodyMtNew.to || [])[0] || {}).email === NEW_TO && /soft8111@naver\.com/.test(mtNew.data.message || ""),
    `mailTo=${mtNew.data && mtNew.data.mailTo}, sentTo=${((bodyMtNew.to || [])[0] || {}).email}`);

  stub.requests.length = 0;
  const insNew = await jfetch(app.base, cookie, "/api/patrol-inspections", { json: { zone: "G2 정문", content: "[메일검증] 바뀐 주소로 순회점검 메일", deviceLabel: "모바일 · Android" } });
  await wait(100);
  const bodyInsNew = (stub.requests[0] && stub.requests[0].json) || {};
  check("3-9 순회점검 메일도 저장된 새 주소로 발송",
    insNew.status === 201 && insNew.data.mailStatus === "sent" && insNew.data.mailTo === NEW_TO && ((bodyInsNew.to || [])[0] || {}).email === NEW_TO,
    `mailTo=${insNew.data && insNew.data.mailTo}`);

  // ---- 4. 이슈 등록 (사진 1장)
  stub.requests.length = 0;
  const iss = await jfetch(app.base, cookie, "/api/issues", {
    json: { title: "[메일검증] 순찰 단말기 충전 불량", description: "거치대 접촉 불량", location: "G4", photoAttachmentId: ph1.id }
  });
  const body2 = (stub.requests[0] && stub.requests[0].json) || {};
  check("4-1 이슈 저장 + 메일 sent", iss.status === 201 && iss.data.mailStatus === "sent" && iss.data.issue.status === "open", `mailStatus=${iss.data && iss.data.mailStatus}`);
  check("4-2 이슈 메일 본문·첨부", /순찰 단말기 충전 불량/.test(body2.htmlContent || "") && (body2.attachment || []).length === 1 && /이슈 등록/.test(body2.subject || ""), body2.subject);
  check("4-3 이슈 메일도 저장된 새 주소로 발송", iss.data.mailTo === NEW_TO && ((body2.to || [])[0] || {}).email === NEW_TO, `mailTo=${iss.data && iss.data.mailTo}`);

  // ---- 5. 체크 해제
  stub.requests.length = 0;
  const off = await jfetch(app.base, cookie, "/api/patrol-inspections", { json: { zone: "주차장", content: "[메일검증] 체크 해제", sendMail: false } });
  await wait(100);
  check("5-1 sendMail=false → skipped_user_off", off.status === 201 && off.data.mailStatus === "skipped_user_off", `mailStatus=${off.data && off.data.mailStatus}`);
  check("5-2 발송 요청 없음", stub.requests.length === 0, `${stub.requests.length}건`);

  // ---- 6. 메일 API 실패 → 기록은 저장
  stub.failNext = true;
  stub.requests.length = 0;
  const bad = await jfetch(app.base, cookie, "/api/patrol-inspections", { json: { zone: "계단실·옥상", content: "[메일검증] 실패 경로" } });
  stub.failNext = false;
  check("6-1 실패해도 201 + mailStatus=failed", bad.status === 201 && bad.data.mailStatus === "failed" && !!bad.data.inspection.id, `mailStatus=${bad.data && bad.data.mailStatus}`);
  check("6-2 실패 사유를 한국어로 안내", /인증|실패|sender/i.test(bad.data.mailMessage || ""), String(bad.data.mailMessage).slice(0, 90));
  const list = await jfetch(app.base, cookie, "/api/patrol-inspections?limit=50");
  check("6-3 실패한 기록도 목록에 남음", (list.data.inspections || []).some(x => x.id === bad.data.inspection.id), `id=${bad.data.inspection.id}`);

  // 감사로그
  const audit = await jfetch(app.base, adminCookie, "/api/audit?limit=200");
  const acts = (audit.data.logs || []).filter(x => String(x.action).startsWith("mail.")).map(x => x.action);
  check("6-4 감사로그 mail.send / mail.test", acts.includes("mail.send") && acts.includes("mail.test"), acts.join(","));
  const putLogs = (audit.data.logs || []).filter(x => x.action === "mail.recipient.update");
  check("6-5 감사로그 mail.recipient.update (변경자·새 주소)",
    putLogs.some(x => x.target === NEW_TO && x.login_id === "kim.dh"),
    putLogs.map(x => `${x.target} by ${x.login_id}`).join(", ") || "없음");

  await stopApp(app.child);

  // ---- 7. Resend 규격
  const PORT2 = PORT1 + 1;
  const app2 = await startApp({
    RESEND_API_KEY: "test-resend-key",
    RESEND_API_URL: `${STUB}/resend`,
    MAIL_FROM: FROM,
    DEFAULT_REPORT_EMAIL: DEFAULT_TO
  }, PORT2);
  const cookie2 = await login(app2.base, "test.pc", "Tss-pc-2026!");
  const stRestart = await jfetch(app2.base, cookie2, "/api/mail/status");
  check("7-0 서버 재시작 후에도 저장된 수신 주소 유지(환경변수보다 우선)",
    stRestart.status === 200 && stRestart.data.to === NEW_TO && stRestart.data.toSource === "db" && stRestart.data.fallbackTo === DEFAULT_TO,
    `to=${stRestart.data && stRestart.data.to}, source=${stRestart.data && stRestart.data.toSource}`);
  stub.requests.length = 0;
  const ph3 = await uploadPhoto(app2.base, cookie2, "이슈사진.png");
  const iss2 = await jfetch(app2.base, cookie2, "/api/issues", { json: { title: "[메일검증] Resend 경로", location: "로비·검색대", photoAttachmentId: ph3.id } });
  await wait(100);
  const call2 = stub.requests[0] || {};
  const body3 = call2.json || {};
  check("7-1 Resend 로도 sent", iss2.status === 201 && iss2.data.mailStatus === "sent" && iss2.data.mailProvider === "resend", `mailStatus=${iss2.data && iss2.data.mailStatus}`);
  check("7-2 Bearer 인증 · from 형식", call2.path === "/resend" && call2.headers.authorization === "Bearer test-resend-key" && String(body3.from || "").includes("<" + DEFAULT_TO + ">"), String(body3.from));
  check("7-3 Resend 첨부 규격(filename/content)", (body3.attachments || []).length === 1 && Buffer.from(body3.attachments[0].content, "base64").equals(PNG) && /\.png$/.test(body3.attachments[0].filename || ""), (body3.attachments || []).map(a => a.filename).join(","));
  check("7-4 Resend html/text", /Resend 경로/.test(body3.html || "") && /Resend 경로/.test(body3.text || ""), `${(body3.html || "").length}b`);
  check("7-5 Resend 에서도 저장된 새 주소로 발송", Array.isArray(body3.to) && body3.to[0] === NEW_TO && iss2.data.mailTo === NEW_TO, `to=${JSON.stringify(body3.to)}`);

  await stopApp(app2.child);

  Object.assign(process.env, oldEnv);
  stubServer.close();
  fs.rmSync(TMP, { recursive: true, force: true });

  console.log(`\n메일 발송 검증: PASS ${pass} / FAIL ${fail}`);
  process.exit(fail ? 1 : 0);
})().catch(async e => {
  console.error("메일 검증 실행 오류:", e && e.stack ? e.stack : e);
  try { stubServer.close(); } catch (err) {}
  process.exit(1);
});
