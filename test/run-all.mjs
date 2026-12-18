// 전체 검증 실행기: 임시 DB 를 시드하고 서버를 띄운 뒤
//  1) curl 기반 API·세션·권한·잠금·첨부·감사로그 검증 (test/verify-curl.sh)
//  2) DOM 셰임 라우트 렌더 검증 (test/smoke.mjs)
//  3) 메일 자동 발송 검증 (test/mail.mjs)
//  4) Cloudflare R2 저장 모드 검증 (test/r2.mjs — 모의 S3 서버)
//  5) 업로드 사진 자동 축소 유틸 검증 (test/compress.mjs)
// 을 차례로 돌린다. 사용법: npm test  (또는 node test/run-all.mjs)
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(here, "..");
const NODE = process.execPath;
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "gp-test-"));
const DB_PATH = path.join(TMP, "portal.test.db");
const UPLOAD_DIR = path.join(TMP, "uploads");
const PORT = 3100 + Math.floor(Math.random() * 400);
const BASE = `http://127.0.0.1:${PORT}`;
const logFile = path.join(TMP, "server.log");

function run(cmd, args, opts = {}) {
  return spawnSync(cmd, args, { cwd: ROOT, encoding: "utf8", ...opts });
}

console.log("=== 0. 임시 DB 시드 ===");
fs.mkdirSync(UPLOAD_DIR, { recursive: true });
let r = run(NODE, [path.join(ROOT, "seed.js")], { env: { ...process.env, DB_PATH } });
process.stdout.write(r.stdout || ""); process.stderr.write(r.stderr || "");
if (r.status !== 0) { console.error("시드 실패"); process.exit(1); }

console.log("\n=== 서버 기동 (임시 DB, port " + PORT + ") ===");
const out = fs.openSync(logFile, "w");
const server = spawn(NODE, [path.join(ROOT, "server.js")], {
  cwd: ROOT,
  env: { ...process.env, PORT: String(PORT), HOST: "127.0.0.1", DB_PATH, UPLOAD_DIR, AUTO_SEED: "false", COOKIE_SECURE: "false",
    // 로컬 폴백 모드(디스크)를 검증한다 — 사용자 .env 의 R2 설정과 무관하게 비움
    R2_ACCOUNT_ID: "", R2_ACCESS_KEY_ID: "", R2_SECRET_ACCESS_KEY: "", R2_BUCKET: "", R2_ENDPOINT: "" },
  stdio: ["ignore", out, out]
});
let serverExit = null;
server.on("exit", c => { serverExit = c; });

async function waitServer() {
  for (let i = 0; i < 80; i++) {
    if (serverExit !== null) throw new Error("서버가 일찍 종료했습니다: " + fs.readFileSync(logFile, "utf8"));
    try { const res = await fetch(BASE + "/"); if (res.ok) return; } catch (e) {}
    await new Promise(r => setTimeout(r, 150));
  }
  throw new Error("서버 응답 대기 시간 초과");
}

let apiExit = 1, smokeExit = 1, mailExit = 1, r2Exit = 1, compressExit = 1;
try {
  await waitServer();
  console.log(fs.readFileSync(logFile, "utf8").trim());

  // smoke 용 bootstrap 은 데이터 변조 전에 받아 둔다.
  const login = await fetch(BASE + "/api/login", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ id: "kim.dh", pw: "Tss-admin-2026!", keep: false })
  });
  if (!login.ok) throw new Error("bootstrap 용 로그인 실패: " + login.status);
  const setCookies = typeof login.headers.getSetCookie === "function" ? login.headers.getSetCookie() : [login.headers.get("set-cookie")];
  const cookie = (setCookies || []).filter(Boolean).map(c => c.split(";")[0]).join("; ");
  const boot = await fetch(BASE + "/api/bootstrap", { headers: { Cookie: cookie } });
  if (!boot.ok) throw new Error("bootstrap 실패: " + boot.status);
  const bootPath = path.join(TMP, "bootstrap.json");
  fs.writeFileSync(bootPath, JSON.stringify(await boot.json()));
  console.log(`[bootstrap] 게시글 ${JSON.parse(fs.readFileSync(bootPath, "utf8")).posts.length}건 확보`);

  console.log("\n=== [검증 1~5, 7] curl 기반 검증 ===");
  const work = path.join(TMP, "verify");
  fs.mkdirSync(work, { recursive: true });
  r = run("bash", [path.join(ROOT, "test", "verify-curl.sh")], {
    env: { ...process.env, BASE, WORK: work, AUDIT_DB: DB_PATH, NODE_BIN: NODE }
  });
  process.stdout.write(r.stdout || ""); process.stderr.write(r.stderr || "");
  apiExit = r.status;

  console.log("\n=== [검증 6] DOM 셰임 라우트 렌더 ===");
  r = run(NODE, [path.join(ROOT, "test", "smoke.mjs"), bootPath], { env: { ...process.env } });
  process.stdout.write(r.stdout || ""); process.stderr.write(r.stderr || "");
  smokeExit = r.status;

  console.log("\n=== [검증 8] 메일 자동 발송 (Brevo·Resend 규격 스텁) ===");
  r = run(NODE, [path.join(ROOT, "test", "mail.mjs")], { env: { ...process.env } });
  process.stdout.write(r.stdout || ""); process.stderr.write(r.stderr || "");
  mailExit = r.status;

  console.log("\n=== [검증 9] Cloudflare R2 저장 모드 (모의 S3 서버) ===");
  r = run(NODE, [path.join(ROOT, "test", "r2.mjs")], { env: { ...process.env } });
  process.stdout.write(r.stdout || ""); process.stderr.write(r.stderr || "");
  r2Exit = r.status;

  console.log("\n=== [검증 10] 업로드 사진 자동 축소 유틸 ===");
  r = run(NODE, [path.join(ROOT, "test", "compress.mjs")], { env: { ...process.env } });
  process.stdout.write(r.stdout || ""); process.stderr.write(r.stderr || "");
  compressExit = r.status;
} catch (e) {
  console.error("실행 오류:", e.message || e);
  try { console.error(fs.readFileSync(logFile, "utf8")); } catch (e2) {}
} finally {
  server.kill("SIGTERM");
  await new Promise(r => setTimeout(r, 300));
  try { server.kill("SIGKILL"); } catch (e) {}
  fs.rmSync(TMP, { recursive: true, force: true });
}

console.log("\n================ 최종 결과 ================");
console.log(`API·세션 검증 (verify-curl.sh): ${apiExit === 0 ? "PASS" : "FAIL"}`);
console.log(`라우트 렌더 검증 (smoke.mjs): ${smokeExit === 0 ? "PASS" : "FAIL"}`);
console.log(`메일 발송 검증 (mail.mjs): ${mailExit === 0 ? "PASS" : "FAIL"}`);
console.log(`R2 저장 모드 검증 (r2.mjs): ${r2Exit === 0 ? "PASS" : "FAIL"}`);
console.log(`사진 자동 축소 검증 (compress.mjs): ${compressExit === 0 ? "PASS" : "FAIL"}`);
process.exit(apiExit === 0 && smokeExit === 0 && mailExit === 0 && r2Exit === 0 && compressExit === 0 ? 0 : 1);
