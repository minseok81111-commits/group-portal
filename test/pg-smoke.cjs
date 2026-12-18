'use strict';
/* ============================================================================
   pg-smoke.cjs — PostgreSQL 모드(클라우드 배포 형태) 검증

   실제 서버(Neon 등)에 붙이지 않고, 같은 PostgreSQL 엔진(WASM)을 로컬에서 띄워
   DATABASE_URL 경로를 끝까지 돌려 본다. 검사 항목:
     1) DATABASE_URL 로 시드 → 서버 기동
     2) test/verify-curl.sh (로그인·권한·잠금·업로드·감사로그, 24개 항목)
     3) 첨부 파일이 DB(bytea)에 저장되고 다운로드가 원본과 일치
     4) 서버를 껐다 켜도 글·첨부가 그대로 (영구 저장 확인)
     5) DB 파일을 새로 열어도 데이터가 남아 있음 (디스크 영속성)

   준비(한 번):  npm install --no-save @electric-sql/pglite pglite-server
   실행:         npm run test:pg
   ========================================================================== */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const NODE = process.execPath;

function loadPglite() {
  const tries = [ROOT, process.cwd()];
  if (process.env.PGLITE_PATH) tries.unshift(process.env.PGLITE_PATH);
  for (const base of tries) {
    try {
      const { createRequire } = require('module');
      const req = createRequire(path.join(base, 'noop.js'));
      return { PGlite: req('@electric-sql/pglite').PGlite, createServer: req('pglite-server').createServer };
    } catch (e) { /* 다음 경로 시도 */ }
  }
  console.error('[pg] @electric-sql/pglite / pglite-server 가 없습니다. 먼저 설치하세요:');
  console.error('     npm install --no-save @electric-sql/pglite pglite-server');
  process.exit(2);
}

const sleep = ms => new Promise(r => setTimeout(r, ms));

async function waitFor(url, tries = 200, ms = 150) {
  for (let i = 0; i < tries; i++) {
    try { const r = await fetch(url); if (r.status < 500) return true; } catch (e) { /* 아직 */ }
    await sleep(ms);
  }
  return false;
}

function startServer(env, logFile) {
  const out = fs.openSync(logFile, 'a');
  const child = spawn(NODE, [path.join(ROOT, 'server.js')], { cwd: ROOT, env, stdio: ['ignore', out, out] });
  child.on('exit', c => { if (c) console.error('[pg] 서버가 종료됨 code=' + c); });
  return child;
}

(async () => {
  const { PGlite, createServer } = loadPglite();
  const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'gp-pg-'));
  const dataDir = path.join(TMP, 'pgdata');
  const logFile = path.join(TMP, 'server.log');
  const PORT = 3500 + Math.floor(Math.random() * 300);
  const PG_PORT = 5600 + Math.floor(Math.random() * 300);
  const BASE = `http://127.0.0.1:${PORT}`;
  const DATABASE_URL = `postgres://postgres@127.0.0.1:${PG_PORT}/postgres`;
  let fail = 0;
  const ok = (n, m) => console.log(`PASS | ${n} | ${m}`);
  const bad = (n, m) => { fail++; console.log(`FAIL | ${n} | ${m}`); };

  const db = new PGlite(dataDir);
  await db.waitReady;
  const wire = createServer(db);
  await new Promise(r => wire.listen(PG_PORT, r));
  console.log(`[pg] PostgreSQL(WASM) ${DATABASE_URL}`);

  const baseEnv = { ...process.env, DATABASE_URL, PORT: String(PORT), HOST: '127.0.0.1', COOKIE_SECURE: 'false', AUTO_SEED: 'false' };
  delete baseEnv.DB_PATH;

  console.log('\n=== 1. DATABASE_URL 로 시드 ===');
  const seedRes = await new Promise(res => {
    const p = spawn(NODE, [path.join(ROOT, 'seed.js')], { cwd: ROOT, env: baseEnv });
    let out = '';
    p.stdout.on('data', d => out += d);
    p.stderr.on('data', d => out += d);
    p.on('exit', c => res({ code: c, out }));
  });
  process.stdout.write(seedRes.out);
  if (seedRes.code === 0) ok('1-1', 'PostgreSQL 에 시드 완료'); else bad('1-1', '시드 실패 code=' + seedRes.code);

  console.log('\n=== 2. 서버 기동 + API 검증(verify-curl.sh) ===');
  let server = startServer(baseEnv, logFile);
  if (!(await waitFor(BASE + '/api/health'))) { bad('2-0', '서버 기동 실패'); console.log(fs.readFileSync(logFile, 'utf8')); process.exit(1); }
  const health = await (await fetch(BASE + '/api/health')).json();
  if (health.ok && health.mode === 'pg') ok('2-1', `/api/health → mode=${health.mode}`); else bad('2-1', 'health 응답 이상: ' + JSON.stringify(health));

  const work = path.join(TMP, 'verify');
  fs.mkdirSync(work, { recursive: true });
  const apiExit = await new Promise(res => {
    const p = spawn('bash', [path.join(ROOT, 'test', 'verify-curl.sh')], { cwd: ROOT, env: { ...process.env, BASE, WORK: work, NODE_BIN: NODE } });
    p.stdout.on('data', d => process.stdout.write(d));
    p.stderr.on('data', d => process.stderr.write(d));
    p.on('exit', c => res(c));
  });
  if (apiExit === 0) ok('2-2', 'verify-curl.sh 통과'); else bad('2-2', 'verify-curl.sh 실패');

  console.log('\n=== 3. 첨부가 DB(bytea)에 저장되는지 ===');
  const cookieJar = path.join(work, 'pg.jar');
  const login = await fetch(BASE + '/api/login', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ id: 'kim.dh', pw: 'Tss-admin-2026!', keep: false })
  });
  const cookies = (login.headers.getSetCookie ? login.headers.getSetCookie() : [login.headers.get('set-cookie')]).filter(Boolean).map(c => c.split(';')[0]).join('; ');
  const sample = 'PG 모드 첨부 검증 ' + new Date().toISOString() + '\n';
  const form = new FormData();
  form.append('file', new Blob([sample], { type: 'text/plain' }), 'pg검증.txt');
  const upRes = await fetch(BASE + '/api/uploads', { method: 'POST', headers: { Cookie: cookies }, body: form });
  const up = await upRes.json();
  if (upRes.status === 201) ok('3-1', `업로드 id=${up.attachment.id} (${up.attachment.sizeLabel})`); else bad('3-1', '업로드 실패 ' + JSON.stringify(up));
  const blobCount = await db.query('select count(*) n from attachment_blobs where attachment_id = $1', [up.attachment.id]);
  if (Number(blobCount.rows[0].n) === 1) ok('3-2', `attachment_blobs 에 id=${up.attachment.id} 저장됨`); else bad('3-2', 'attachment_blobs 행 수: ' + blobCount.rows[0].n);
  const dl = await fetch(`${BASE}/api/attachments/${up.attachment.id}/download`, { headers: { Cookie: cookies } });
  const dlText = await dl.text();
  if (dl.status === 200 && dlText === sample) ok('3-3', '다운로드 내용이 원본과 동일'); else bad('3-3', `다운로드 불일치 status=${dl.status}`);

  console.log('\n=== 4. 서버 재시작 후에도 데이터 유지 ===');
  const created = await (await fetch(BASE + '/api/posts', {
    method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: cookies },
    body: JSON.stringify({ kind: 'notice', cat: '운영', title: '[PG검증] 재시작 후에도 남는 글', body: '서버를 껐다 켜도 보여야 합니다.' })
  })).json();
  const pid = created.post && created.post.id;
  server.kill('SIGTERM');
  await sleep(1200);
  server = startServer(baseEnv, logFile);
  if (!(await waitFor(BASE + '/api/health'))) { bad('4-0', '재기동 실패'); } else {
    const login2 = await fetch(BASE + '/api/login', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: 'kim.dh', pw: 'Tss-admin-2026!', keep: false })
    });
    const c2 = (login2.headers.getSetCookie ? login2.headers.getSetCookie() : [login2.headers.get('set-cookie')]).filter(Boolean).map(c => c.split(';')[0]).join('; ');
    const got = await fetch(`${BASE}/api/posts/${pid}`, { headers: { Cookie: c2 } });
    if (got.status === 200 && (await got.json()).post.title === '[PG검증] 재시작 후에도 남는 글') ok('4-1', `재시작 후 글 ${pid} 조회 200`);
    else bad('4-1', `재시작 후 글 조회 ${got.status}`);
    const dl2 = await fetch(`${BASE}/api/attachments/${up.attachment.id}/download`, { headers: { Cookie: c2 } });
    if (dl2.status === 200 && (await dl2.text()) === sample) ok('4-2', '재시작 후 첨부 다운로드 유지');
    else bad('4-2', '재시작 후 첨부 다운로드 실패 ' + dl2.status);
  }
  server.kill('SIGTERM');
  await sleep(800);
  try { server.kill('SIGKILL'); } catch (e) { /* 이미 종료 */ }

  console.log('\n=== 5. DB 파일을 새로 열어도 남아 있는지 ===');
  await new Promise(r => wire.close(r));
  await db.close();
  const db2 = new PGlite(dataDir);
  await db2.waitReady;
  const pc = await db2.query('select count(*) n from posts');
  const uc = await db2.query('select count(*) n from users');
  if (Number(pc.rows[0].n) >= 53 && Number(uc.rows[0].n) === 4) ok('5-1', `다시 연 DB: 게시글 ${pc.rows[0].n} · 계정 ${uc.rows[0].n}`);
  else bad('5-1', `다시 연 DB: 게시글 ${pc.rows[0].n} · 계정 ${uc.rows[0].n}`);
  await db2.close();

  fs.rmSync(TMP, { recursive: true, force: true });
  console.log('\n================ PostgreSQL 모드 결과 ================');
  console.log(fail === 0 ? '전체 PASS' : `FAIL ${fail}건`);
  process.exit(fail === 0 ? 0 : 1);
})().catch(e => { console.error('[pg] 오류:', e && e.stack ? e.stack : e); process.exit(1); });
