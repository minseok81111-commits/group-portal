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

  // PostgreSQL attachment_blobs 폴백을 검증한다 — 사용자 .env 의 R2 설정과 무관하게 비움
  const baseEnv = { ...process.env, DATABASE_URL, PORT: String(PORT), HOST: '127.0.0.1', COOKIE_SECURE: 'false', AUTO_SEED: 'false',
    R2_ACCOUNT_ID: '', R2_ACCESS_KEY_ID: '', R2_SECRET_ACCESS_KEY: '', R2_BUCKET: '', R2_ENDPOINT: '' };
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

  // 2-3 운영 현황 대시보드가 PG 모드에서 DB 용량(pg_database_size)과 활동 이력을 정확히 내려주는지
  {
    const l = await fetch(BASE + '/api/login', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: 'kim.dh', pw: 'Tss-admin-2026!', keep: false })
    });
    const c = (l.headers.getSetCookie ? l.headers.getSetCookie() : [l.headers.get('set-cookie')]).filter(Boolean).map(x => x.split(';')[0]).join('; ');
    const ov = await fetch(BASE + '/api/admin/overview', { headers: { Cookie: c } });
    const j = await ov.json().catch(() => ({}));
    const st = j.storage || {}; const db = st.db || {}; const act = (j.activity && j.activity.total) || {};
    if (ov.status === 200 && db.kind === 'pg' && db.bytes > 0 && db.quotaBytes === 536870912 && st.r2 && st.r2.quotaBytes === 10737418240 && act.patrolInspections >= 1 && act.issues && act.issues.total >= 1)
      ok('2-3', `PG 운영 현황: DB 용량 pg_database_size=${db.bytesLabel} · R2 기준 10GB · 활동 누적(순회 ${act.patrolInspections}·이슈 ${act.issues.total})`);
    else bad('2-3', `PG 운영 현황 이상 status=${ov.status} db=${JSON.stringify(db)} act=${JSON.stringify(act)}`);
  }

  // 2-4 포털 접속(auth.visit) 자동 기록 + 10분 쿨다운 — PG 모드에서도 같은 동작(GET /api/me)
  {
    const l = await fetch(BASE + '/api/login', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: 'kim.dh', pw: 'Tss-admin-2026!', keep: true })
    });
    const c = (l.headers.getSetCookie ? l.headers.getSetCookie() : [l.headers.get('set-cookie')]).filter(Boolean).map(x => x.split(';')[0]).join('; ');
    const visits = async () => {
      const r = await (await fetch(BASE + '/api/admin/activity?category=auth&limit=200', { headers: { Cookie: c } })).json();
      return (r.logs || []).filter(x => x.action === 'auth.visit');
    };
    const m0 = await fetch(BASE + '/api/me', { headers: { Cookie: c } });
    const v0 = await visits(); // 로그인 직후(10분 이내) → 기록 없음
    // 로그인·기존 접속 기록을 11분 전으로 되돌려 쿨다운이 지난 상태로 만든다
    await db.query("UPDATE audit_logs SET created_at = $1 WHERE user_id = (SELECT id FROM users WHERE login_id = 'kim.dh') AND action IN ('auth.login','auth.visit')",
      [new Date(Date.now() - 11 * 60 * 1000).toISOString()]);
    const m1 = await fetch(BASE + '/api/me', { headers: { Cookie: c } });
    const v1 = await visits();
    const m2 = await fetch(BASE + '/api/me', { headers: { Cookie: c } });
    const v2 = await visits();
    const ovJ = await (await fetch(BASE + '/api/admin/overview', { headers: { Cookie: c } })).json();
    const ac = ovJ.accounts || {};
    const okAll = m0.status === 200 && v0.length === 0 && m1.status === 200 && m2.status === 200
      && v1.length === 1 && v1[0].actionLabel === '포털 접속' && v1[0].category === 'auth'
      && v2.length === 1 && ac.logins24h >= 1 && ac.visits24h >= 1;
    if (okAll) ok('2-4', `PG 포털 접속(auth.visit): 로그인 직후 쿨다운 → 0건 · 11분 후 /api/me → 1건('${v1[0].actionLabel}') · 재호출 중복 없음 · visits24h=${ac.visits24h}`);
    else bad('2-4', `PG auth.visit 쿨다운 이상: me=${m0.status}/${m1.status}/${m2.status} visits=${v0.length}/${v1.length}/${v2.length} label=${v1[0] && v1[0].actionLabel} overview=${ac.logins24h}/${ac.visits24h}`);
  }

  // 2-5 운영·현장 기능 4종 — PostgreSQL 모드에서 공지 읽음·교대 인수인계·건의함·전체 백업
  {
    const loginAs = async (id, pw) => {
      const r = await fetch(BASE + '/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id, pw, keep: false }) });
      return (r.headers.getSetCookie ? r.headers.getSetCookie() : [r.headers.get('set-cookie')]).filter(Boolean).map(x => x.split(';')[0]).join('; ');
    };
    const ca = await loginAs('kim.dh', 'Tss-admin-2026!');
    const cs = await loginAs('ms.song', 'Tss-user-2026!');
    const post = (url, cookie, body) => fetch(BASE + url, { method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: cookie }, body: JSON.stringify(body || {}) });
    const nr = await post('/api/notices/n01/read', cs);
    const nrJ = await nr.json().catch(() => ({}));
    const nrReads = await (await fetch(BASE + '/api/notices/n01/reads', { headers: { Cookie: ca } })).json().catch(() => ({}));
    const ho = await post('/api/handovers', cs, { zone: '검색대', shift: '야간', content: '[PG검증] 검색대 자동문 점검 필요' });
    const hoJ = await ho.json().catch(() => ({}));
    const hoId = hoJ.handover && hoJ.handover.id;
    const ack = hoId ? await post(`/api/handovers/${hoId}/ack`, ca) : null;
    const ackJ = ack ? await ack.json().catch(() => ({})) : {};
    const fb = await post('/api/feedback', cs, { category: '건의', content: '[PG검증] 근무표 색 구분 건의' });
    const fbJ = await fb.json().catch(() => ({}));
    const fbId = fbJ.feedback && fbJ.feedback.id;
    const fbPatch = fbId ? await fetch(`${BASE}/api/admin/feedbacks/${fbId}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json', Cookie: ca }, body: JSON.stringify({ status: 'done' }) }) : null;
    const fbPatchJ = fbPatch ? await fbPatch.json().catch(() => ({})) : {};
    const bkRes = await fetch(BASE + '/api/admin/backup.json', { headers: { Cookie: ca } });
    const bkText = await bkRes.text();
    const bk = JSON.parse(bkText);
    const c = bk.meta && bk.meta.counts || {};
    const okAll = nr.status === 200 && nrJ.readCount === 1 && nrReads.readCount === 1 && nrReads.unreadCount >= 6
      && ho.status === 201 && ack && ackJ.handover && ackJ.handover.acked === true && ackJ.handover.ackByName === '김도현'
      && fb.status === 201 && fbPatch && fbPatch.status === 200 && fbPatchJ.feedback && fbPatchJ.feedback.status === 'done'
      && bkRes.status === 200 && c.handovers >= 1 && c.feedbacks >= 1 && bk.noticeReads && bk.noticeReads.length >= 1
      && !bkText.includes('password_hash') && !bkText.includes('$2b$') && bk.accounts.length >= 7;
    if (okAll) ok('2-5', `PG 운영·현장 기능 4종: 공지 읽음 ${nrJ.readCount}/${nrJ.total} · 인수인계 확인 '${ackJ.handover.ackByName}' · 건의 처리완료 · 백업 JSON(읽음 ${bk.noticeReads.length}·인수인계 ${c.handovers}·건의 ${c.feedbacks}·계정 ${c.accounts})`);
    else bad('2-5', `PG 새 기능 이상: nr=${nr.status}/${JSON.stringify(nrJ)} reads=${JSON.stringify({ r: nrReads.readCount, u: nrReads.unreadCount })} ho=${ho.status}/${hoId} ack=${ack && ack.status}/${ackJ.handover && ackJ.handover.acked} fb=${fb.status}/${fbId} patch=${fbPatch && fbPatch.status}/${fbPatchJ.feedback && fbPatchJ.feedback.status} bk=${bkRes.status}/${JSON.stringify(c)}`);
  }

  // 2-6 모바일 TBM — PostgreSQL 모드에서 개설·초대·자필 서명·중복/비초대 403·마감 400 TBM_CLOSED·CSV BOM·백업
  {
    const loginAs = async (id, pw) => {
      const r = await fetch(BASE + '/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id, pw, keep: false }) });
      return (r.headers.getSetCookie ? r.headers.getSetCookie() : [r.headers.get('set-cookie')]).filter(Boolean).map(x => x.split(';')[0]).join('; ');
    };
    const ca = await loginAs('kim.dh', 'Tss-admin-2026!');
    const cs = await loginAs('ms.song', 'Tss-user-2026!');
    const cu = await loginAs('test.pc', 'Tss-pc-2026!');
    const cp = await loginAs('test.phone', 'Tss-phone-2026!');
    const meSong = await (await fetch(BASE + '/api/me', { headers: { Cookie: cs } })).json();
    const mePhone = await (await fetch(BASE + '/api/me', { headers: { Cookie: cp } })).json();
    const songId = meSong.user && meSong.user.id, phoneId = mePhone.user && mePhone.user.id;
    const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
    const post = (url, cookie, body) => fetch(BASE + url, { method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: cookie }, body: JSON.stringify(body || {}) });
    const signReq = cookie => post('/api/tbm/' + tid + '/sign', cookie, { signatureData: png });
    const createRes = await post('/api/tbm', ca, {
      title: '[PG검증] 검색대 근무 전 모바일 TBM', tbmDate: '2026-12-19', zone: '검색대',
      workContent: '정문·검색대 출입통제', hazards: '출입 차량과 보행자 동선 겹침', safetyMeasures: '유도선 안쪽 보행',
      inviteUserIds: [songId, phoneId]
    });
    const createJ = await createRes.json().catch(() => ({}));
    const tid = createJ.tbm && createJ.tbm.id;
    const detailAdmin = await (await fetch(BASE + '/api/tbm/' + tid, { headers: { Cookie: ca } })).json().catch(() => ({}));
    const detailOther = await fetch(BASE + '/api/tbm/' + tid, { headers: { Cookie: cu } });
    const signRes = await signReq(cs);
    const signJ = await signRes.json().catch(() => ({}));
    const signDup = await signReq(cs);
    const signDupJ = await signDup.json().catch(() => ({}));
    const signOther = await signReq(cu);
    const listSong = await (await fetch(BASE + '/api/tbm', { headers: { Cookie: cs } })).json().catch(() => ({}));
    const listPhone = await (await fetch(BASE + '/api/tbm', { headers: { Cookie: cp } })).json().catch(() => ({}));
    const closeRes = await fetch(BASE + '/api/tbm/' + tid + '/status', { method: 'PATCH', headers: { 'Content-Type': 'application/json', Cookie: ca }, body: JSON.stringify({ status: 'closed' }) });
    const signClosed = await signReq(cp);
    const signClosedJ = await signClosed.json().catch(() => ({}));
    const reopenRes = await fetch(BASE + '/api/tbm/' + tid + '/status', { method: 'PATCH', headers: { 'Content-Type': 'application/json', Cookie: ca }, body: JSON.stringify({ status: 'open' }) });
    const csvRes = await fetch(BASE + '/api/tbm/' + tid + '/export.csv', { headers: { Cookie: ca } });
    const csvBuf = Buffer.from(await csvRes.arrayBuffer());
    const csvText = csvBuf.toString('utf8');
    const csvBom = csvBuf[0] === 0xef && csvBuf[1] === 0xbb && csvBuf[2] === 0xbf;
    // v23 — 공유 코드·QR SVG · 비로그인 현장 서명 · 토글
    const shareCode = createJ.tbm && createJ.tbm.shareCode;
    const qrRes = await fetch(BASE + '/api/tbm/' + tid + '/qr.svg?size=200', { headers: { Cookie: ca } });
    const qrText = await qrRes.text();
    const pubGet = await fetch(BASE + '/api/tbm/public/' + shareCode);
    const pubJ = await pubGet.json().catch(() => ({}));
    const postGuest = (empNo, name) => fetch(BASE + '/api/tbm/public/' + shareCode + '/sign', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ teamName: '협력사 A', empNo, name, signatureData: png })
    });
    const gsRes = await postGuest('C-1001', '현장원');
    const gsJ = await gsRes.json().catch(() => ({}));
    const gsDup = await postGuest('C-1001', '현장원');
    const gsDupJ = await gsDup.json().catch(() => ({}));
    const detailAdmin2 = await (await fetch(BASE + '/api/tbm/' + tid, { headers: { Cookie: ca } })).json().catch(() => ({}));
    const csvG = await (await fetch(BASE + '/api/tbm/' + tid + '/export.csv', { headers: { Cookie: ca } })).text();
    const toggleOff = await fetch(BASE + '/api/tbm/' + tid + '/guest-sign', { method: 'PATCH', headers: { 'Content-Type': 'application/json', Cookie: ca }, body: JSON.stringify({ allowGuestSign: false }) });
    const pubOff = await fetch(BASE + '/api/tbm/public/' + shareCode);
    const pubOffJ = await pubOff.json().catch(() => ({}));
    await fetch(BASE + '/api/tbm/' + tid + '/guest-sign', { method: 'PATCH', headers: { 'Content-Type': 'application/json', Cookie: ca }, body: JSON.stringify({ allowGuestSign: true }) });
    const bkRes2 = await fetch(BASE + '/api/admin/backup.json', { headers: { Cookie: ca } });
    const bk2 = await bkRes2.json().catch(() => ({}));
    const bc = (bk2.meta && bk2.meta.counts) || {};
    const bkSig = (bk2.tbmInvites || []).some(i => (i.signatureData || '').startsWith('data:image/png;base64,'));
    const bkHas = (bk2.tbmSessions || []).some(s => Number(s.id) === Number(tid));
    const bkGuest = (bk2.tbmGuestSignatures || []).some(g => Number(g.tbmId) === Number(tid) && g.name === '현장원' && (g.signatureData || '').startsWith('data:image/png;base64,'));
    const p0 = (detailAdmin.progress && detailAdmin.progress.total === 2 && detailAdmin.progress.signed === 0);
    const pGuest = detailAdmin2.progress && detailAdmin2.progress.total === 3 && detailAdmin2.progress.signed === 2 && detailAdmin2.progress.guestCount === 1 && (detailAdmin2.guestSignatures || []).length === 1;
    const okAll = createRes.status === 201 && !!tid && p0 && (detailAdmin.invites || []).length === 2
      && detailOther.status === 403 && signRes.status === 201 && signJ.invite && signJ.invite.signed === true
      && signDup.status === 400 && signDupJ.code === 'ALREADY_SIGNED' && signOther.status === 403
      && listSong.pendingCount === 0 && (listSong.items || []).some(i => i.id === tid && i.mySigned === true)
      && listPhone.pendingCount >= 1 && (listPhone.items || []).some(i => i.id === tid && i.canSign === true)
      && closeRes.status === 200 && signClosed.status === 400 && signClosedJ.code === 'TBM_CLOSED' && reopenRes.status === 200
      && csvRes.status === 200 && csvBom && csvText.includes('서명 완료') && csvText.includes('미서명') && csvText.includes('TBM제목')
      && bkRes2.status === 200 && bc.tbmSessions >= 1 && bc.tbmInvites >= 2 && bkHas && bkSig
      && /^[A-Z0-9]{8}$/.test(shareCode || '') && qrRes.status === 200 && qrText.startsWith('<svg') && qrText.includes('<path')
      && pubGet.status === 200 && pubJ.tbm && pubJ.tbm.title === '[PG검증] 검색대 근무 전 모바일 TBM' && !JSON.stringify(pubJ).includes('ms.song')
      && gsRes.status === 201 && gsJ.guestSignCount === 1 && gsDup.status === 400 && gsDupJ.code === 'ALREADY_SIGNED'
      && pGuest && csvG.includes('현장 서명(QR)') && csvG.includes('C-1001') && csvG.includes('현장원')
      && toggleOff.status === 200 && pubOff.status === 403 && pubOffJ.code === 'GUEST_SIGN_DISABLED'
      && bc.tbmGuestSignatures >= 1 && bkGuest;
    if (okAll) ok('2-6', `PG 모바일 TBM: 개설 id=${tid} 초대 2명 · 자필 서명 201 · 중복 400 ALREADY_SIGNED · 비초대 403 · 마감 후 400 TBM_CLOSED · CSV BOM · 백업(tbmSessions ${bc.tbmSessions}·tbmInvites ${bc.tbmInvites}·tbmGuestSignatures ${bc.tbmGuestSignatures}·서명 이미지 포함) · 공유코드 ${shareCode} QR SVG · 비로그인 현장 서명 201/중복 400 · 차단 403`);
    else bad('2-6', `PG TBM 이상: create=${createRes.status}/${tid} p0=${p0} inv=${(detailAdmin.invites || []).length} other=${detailOther.status} sign=${signRes.status}/${signJ.invite && signJ.invite.signed} dup=${signDup.status}/${signDupJ.code} signOther=${signOther.status} song=${listSong.pendingCount}/${(listSong.items || []).length} phone=${listPhone.pendingCount} close=${closeRes.status} closed=${signClosed.status}/${signClosedJ.code} reopen=${reopenRes.status} csv=${csvRes.status}/${csvBom}/${csvText.slice(0, 40)} bk=${bc.tbmSessions}/${bc.tbmInvites}/${bkHas}/${bkSig} share=${shareCode} qr=${qrRes.status}/${qrText.slice(0, 30)} pub=${pubGet.status} gs=${gsRes.status}/${gsJ.guestSignCount} gsDup=${gsDup.status}/${gsDupJ.code} pGuest=${JSON.stringify(detailAdmin2.progress)} csvG=${csvG.includes('현장 서명(QR)')} toggle=${toggleOff.status} pubOff=${pubOff.status}/${pubOffJ.code} bkGuest=${bc.tbmGuestSignatures}/${bkGuest}`);
  }

  // 2-7 트리형 조직도 — PostgreSQL 모드에서 GET /api/org·부서 경로·상태 배지·TBM 초대 후보 org
  {
    const loginAs = async (id, pw) => {
      const r = await fetch(BASE + '/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id, pw, keep: false }) });
      return (r.headers.getSetCookie ? r.headers.getSetCookie() : [r.headers.get('set-cookie')]).filter(Boolean).map(x => x.split(';')[0]).join('; ');
    };
    const ca = await loginAs('kim.dh', 'Tss-admin-2026!');
    const cb = await loginAs('ms.song', 'Tss-user-2026!');
    const meB = await (await fetch(BASE + '/api/me', { headers: { Cookie: cb } })).json().catch(() => ({}));
    const bid = meB.user && meB.user.id;
    const unauth = await fetch(BASE + '/api/org');
    const orgRes = await fetch(BASE + '/api/org', { headers: { Cookie: cb } });
    const orgText = await orgRes.text();
    const oj = JSON.parse(orgText);
    const byName = {}; const members = [];
    (function walk(ns) { for (const n of (ns || [])) { byName[n.name] = n; for (const m of (n.members || [])) members.push({ path: n.path, m }); walk(n.children); } })(oj.tree);
    const skeletonOk = ['대표이사', 'HS1사업팀', 'HS2사업팀', '나노1그룹', '나노2그룹', '화성1팀', '화성1_A1', '화성1_D1', '화성2팀', '화성3팀', '나노3그룹', '미래기술그룹', '2지원그룹', 'HS3사업팀', 'HS4사업팀', '휴먼티에스에스 노동조합'].every(k => byName[k]) && byName['화성1팀'].children.length === 7 && byName['HS2사업팀'].children.some(c => c.name === '2지원그룹');
    const selfOk = members.some(x => x.m.isSelf === true && Number(x.m.id) === Number(bid));
    const noLeak = !orgText.includes('password') && !orgText.includes('$2b$');
    // 부서 경로 + 직책 + 상태(휴직) 계정을 만들고 조직도에 반영되는지
    const cr = await fetch(BASE + '/api/admin/users', { method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: ca },
      body: JSON.stringify({ empNo: '20269501', name: 'PG조직검증', team: 'HS2사업팀 > 나노2그룹 > 화성1팀', part: 'B1', position: '선임', empStatus: '휴직' }) });
    const cj = await cr.json().catch(() => ({}));
    const uid = cj.user && cj.user.id;
    const oj2 = await (await fetch(BASE + '/api/org', { headers: { Cookie: cb } })).json().catch(() => ({}));
    const b2 = {}; const mem2 = [];
    (function walk(ns) { for (const n of (ns || [])) { b2[n.name] = n; for (const m of (n.members || [])) mem2.push({ path: n.path, m }); walk(n.children); } })(oj2.tree);
    const placed = mem2.find(x => Number(x.m.id) === Number(uid));
    const orgOk2 = cr.status === 201 && !!uid && placed && placed.path === 'HS2사업팀 > 나노2그룹 > 화성1팀 > 화성1_B1' && placed.m.empStatus === '휴직' && b2['HS2사업팀'].count >= 1 && b2['화성1_B1'].count === 1;
    // TBM 초대 후보의 org 트리 → 화성1팀 하위 인원 일괄 id 로 TBM 개설
    const invRes = await (await fetch(BASE + '/api/tbm/invitees', { headers: { Cookie: ca } })).json().catch(() => ({}));
    const invBy = {};
    (function walk(ns) { for (const n of (ns || [])) { invBy[n.path] = n; walk(n.children); } })(invRes.org || []);
    const collect = n => [...((n && n.members) || []).map(m => Number(m.id)), ...(((n && n.children) || []).reduce((a, c) => a.concat(collect(c)), []))];
    const h1ids = [...new Set(collect(invBy['HS2사업팀 > 나노2그룹 > 화성1팀']))];
    const tbmCr = await fetch(BASE + '/api/tbm', { method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: ca },
      body: JSON.stringify({ title: '[PG검증] 부서 일괄 초대 TBM', tbmDate: '2026-12-19', zone: '검색대', workContent: '부서 초대', hazards: '혼잡', safetyMeasures: '유도선 보행', inviteUserIds: h1ids }) });
    const tbmJ = await tbmCr.json().catch(() => ({}));
    const invIds = (tbmJ.invites || []).map(i => Number(i.userId));
    const okAll = unauth.status === 401 && orgRes.status === 200 && oj.ok === true && skeletonOk && selfOk && noLeak && orgOk2
      && invRes.org && invRes.org.length > 0 && h1ids.includes(Number(uid)) && tbmCr.status === 201 && tbmJ.tbm && invIds.includes(Number(uid)) && invIds.length === h1ids.length;
    if (okAll) ok('2-7', `PG 조직도: GET /api/org 200 · 전체 ${oj.total}명·부서 ${oj.departments}개 · HS2 골격·isSelf·해시 미노출 · 경로 계정 배치(화성1_B1·휴직) · TBM 부서 일괄 초대 ${invIds.length}명(TBM id=${tbmJ.tbm && tbmJ.tbm.id})`);
    else bad('2-7', `PG 조직도 이상: unauth=${unauth.status} org=${orgRes.status}/${oj.ok} skeleton=${skeletonOk} self=${selfOk} leak=${!noLeak} c=${cr.status}/${uid} placed=${placed && placed.path}/${placed && placed.m.empStatus} org2=${orgOk2} h1ids=${JSON.stringify(h1ids)} tbm=${tbmCr.status}/${invIds.length}`);
  }

  // 2-8 v29 현장 페이퍼리스 3종 — PostgreSQL 모드에서 작성·자필 서명·심사·확인·work-summary·보고서 집계·백업
  {
    const loginAs = async (id, pw) => {
      const r = await fetch(BASE + '/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id, pw, keep: false }) });
      return (r.headers.getSetCookie ? r.headers.getSetCookie() : [r.headers.get('set-cookie')]).filter(Boolean).map(x => x.split(';')[0]).join('; ');
    };
    const ca = await loginAs('kim.dh', 'Tss-admin-2026!');
    const cs = await loginAs('ms.song', 'Tss-user-2026!');
    const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
    const post = (url, cookie, body) => fetch(BASE + url, { method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: cookie }, body: JSON.stringify(body || {}) });
    const patch = (url, cookie, body) => fetch(BASE + url, { method: 'PATCH', headers: { 'Content-Type': 'application/json', Cookie: cookie }, body: JSON.stringify(body || {}) });
    const todayKst = new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 10);
    const pr = await post('/api/proposals', cs, { title: '[PG검증] 검색대 미끄럼 방지 매트', category: '시설·설비', zone: '검색대', problem: '미끄럼', plan: '매트 설치', effect: '전도 예방' });
    const prJ = await pr.json().catch(() => ({}));
    const pid = prJ.proposal && prJ.proposal.id;
    const rev = await patch('/api/proposals/' + pid + '/review', ca, { status: 'adopted', grade: 'A', score: 90, review: '채택', rewardPlan: '포상' });
    const revJ = await rev.json().catch(() => ({}));
    const ins = await post('/api/patrol-inspections', cs, { zone: '검색대', content: '[PG검증] 의견청취 연계용 점검', sendMail: false });
    const insJ = await ins.json().catch(() => ({}));
    const inspId = insJ.inspection && insJ.inspection.id;
    const rk = await post('/api/risk-opinions', cs, { zone: '검색대', hazard: '[PG검증] 벨트 커버 들뜸', level: 'high', opinion: '고정 조치 요청', patrolId: inspId, signatureData: png });
    const rkJ = await rk.json().catch(() => ({}));
    const rid = rkJ.opinion && rkJ.opinion.id;
    const rkUp = await patch('/api/risk-opinions/' + rid, ca, { status: 'resolved', actionResult: '[PG검증] 커버 고정 완료' });
    const rkUpJ = await rkUp.json().catch(() => ({}));
    const kp = await post('/api/keeper-logs', cs, { logDate: todayKst, shift: '주간', zone: '검색대', items: { ppe: 'ok', equip: 'warn', floor: 'ok', fire: 'ok', exit: 'bad', thermal: 'ok' }, guidance: '[PG검증] 정비 요청', signatureData: png });
    const kpJ = await kp.json().catch(() => ({}));
    const kid = kpJ.log && kpJ.log.id;
    const kpC = await patch('/api/keeper-logs/' + kid + '/confirm', ca, { comment: '[PG검증] 확인' });
    const kpCJ = await kpC.json().catch(() => ({}));
    const ws = await (await fetch(BASE + '/api/work-summary', { headers: { Cookie: cs } })).json().catch(() => ({}));
    const rep = await (await fetch(BASE + '/api/reports/summary?start=' + todayKst + '&end=' + todayKst, { headers: { Cookie: cs } })).json().catch(() => ({}));
    const csvRes = await fetch(BASE + '/api/proposals/export.csv', { headers: { Cookie: ca } });
    const csvBuf = Buffer.from(await csvRes.arrayBuffer());
    const csvBom = csvBuf[0] === 0xef && csvBuf[1] === 0xbb && csvBuf[2] === 0xbf;
    const bkRes = await fetch(BASE + '/api/admin/backup.json', { headers: { Cookie: ca } });
    const bk = await bkRes.json().catch(() => ({}));
    const bc = (bk.meta && bk.meta.counts) || {};
    const okAll = pr.status === 201 && pid && rev.status === 200 && revJ.proposal && revJ.proposal.grade === 'A' && revJ.proposal.score === 90
      && rk.status === 201 && rid && rkJ.opinion.status === 'linked' && rkUp.status === 200 && rkUpJ.opinion.status === 'resolved' && rkUpJ.opinion.actionBy === '김도현'
      && kp.status === 201 && kid && kpJ.log.issues === 2 && kpC.status === 200 && kpCJ.log.status === 'confirmed' && kpCJ.log.confirmedBy === '김도현'
      && ws.ok && ws.proposals.total >= 1 && ws.risk.total >= 1 && ws.keeper.total >= 1 && ws.keeper.today >= 1 && typeof ws.tbm.pending === 'number'
      && rep.proposals && rep.proposals.total >= 1 && rep.proposals.adopted >= 1 && rep.riskOpinions && rep.riskOpinions.resolved >= 1 && rep.keeperLogs && rep.keeperLogs.confirmed >= 1 && (rep.keeperLogs.byItem || []).length === 6
      && csvRes.status === 200 && csvBom && bkRes.status === 200 && bc.safetyProposals >= 1 && bc.riskOpinions >= 1 && bc.keeperLogs >= 1 && (bk.riskOpinions || []).some(x => x.signatureData && x.signatureData.startsWith('data:image/png;base64,')) && !JSON.stringify(bk).includes('password_hash');
    if (okAll) ok('2-8', `PG v29 현장 페이퍼리스 3종: 개선제안(id=${pid} A/90 심사) · 의견청취(id=${rid} 순회점검 #${inspId} 연계→조치 완료) · 안전지킴이(id=${kid} 주의 1·불량 1→확인 완료) · work-summary(제안 ${ws.proposals.total}·의견 ${ws.risk.total}·지킴이 ${ws.keeper.total}) · 보고서 집계·CSV BOM·백업(counts ${bc.safetyProposals}/${bc.riskOpinions}/${bc.keeperLogs})`);
    else bad('2-8', `PG v29 이상: pr=${pr.status}/${pid} rev=${rev.status}/${revJ.proposal && revJ.proposal.grade}/${revJ.proposal && revJ.proposal.score} rk=${rk.status}/${rid}/${rkJ.opinion && rkJ.opinion.status} rkUp=${rkUp.status}/${rkUpJ.opinion && rkUpJ.opinion.status}/${rkUpJ.opinion && rkUpJ.opinion.actionBy} kp=${kp.status}/${kid}/${kpJ.log && kpJ.log.issues} kpC=${kpC.status}/${kpCJ.log && kpCJ.log.status} ws=${JSON.stringify(ws.proposals)} rep=${JSON.stringify(rep.proposals)}/${JSON.stringify(rep.riskOpinions)}/${rep.keeperLogs && rep.keeperLogs.total} csv=${csvRes.status}/${csvBom} bk=${JSON.stringify(bc)}`);
  }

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
  const putMail = await fetch(BASE + '/api/mail/recipient', {
    method: 'PUT', headers: { 'Content-Type': 'application/json', Cookie: cookies },
    body: JSON.stringify({ email: 'pg-report@example.com' })
  });
  const putMailJ = await putMail.json().catch(() => ({}));
  if (putMail.status === 200 && putMailJ.to === 'pg-report@example.com' && putMailJ.toSource === 'db') ok('4-0', `PostgreSQL app_settings 에 수신 주소 저장 → ${putMailJ.to}`);
  else bad('4-0', `수신 주소 저장 실패 status=${putMail.status} ${JSON.stringify(putMailJ)}`);
  // v28 검증: v27 까지만 적용된 운영 Neon DB 상태로 되돌린다(f18~f20 없음 · safety_library_kosha_v1 없음 · v27 플래그는 유지).
  await db.query("DELETE FROM posts WHERE id IN ('f18','f19','f20')");
  await db.query("DELETE FROM app_settings WHERE key = 'safety_library_kosha_v1'");
  const preV28 = await db.query("select count(*) n from posts where kind = 'safety'");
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
    const stAfterRestart = await (await fetch(BASE + '/api/mail/status', { headers: { Cookie: c2 } })).json();
    if (stAfterRestart.to === 'pg-report@example.com' && stAfterRestart.toSource === 'db') ok('4-3', '재시작 후에도 저장된 수신 주소 유지(toSource=db)');
    else bad('4-3', `재시작 후 수신 주소 다름: to=${stAfterRestart.to} source=${stAfterRestart.toSource}`);
    const sfRestart = await (await fetch(BASE + '/api/posts?kind=safety&per=100', { headers: { Cookie: c2 } })).json().catch(() => ({}));
    const sfIdsR = (sfRestart.items || []).map(p => p.id);
    const flagsR = await db.query("select key, value from app_settings where key in ('safety_library_v27','safety_library_kosha_v1')");
    const flagMap = Object.fromEntries(flagsR.rows.map(r => [r.key, r.value]));
    if (Number(preV28.rows[0].n) === 17 && (sfRestart.items || []).length === 20 && ['f18', 'f19', 'f20'].every(id => sfIdsR.includes(id)) && flagMap.safety_library_v27 === '1' && flagMap.safety_library_kosha_v1 === '1')
      ok('4-4', `v27 적용 DB(안전자료 ${preV28.rows[0].n}건)에서 재시작 시 KOSHA 3건(f18~f20) 자동 보충 → ${(sfRestart.items || []).length}건 · safety_library_kosha_v1=1 (v27 플래그 유지)`);
    else bad('4-4', `v28 자동 보충 실패: before=${preV28.rows[0].n} items=${(sfRestart.items || []).length} ids=${sfIdsR.filter(x => /^f/.test(x)).sort().join(',')} flags=${JSON.stringify(flagMap)}`);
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
  // verify-curl.sh 의 계정 관리 검증(사번 일괄등록 등)으로 계정이 더 늘어날 수 있다. 시드 7개 이상이면 통과.
  const seedUsers = await db2.query("select count(*) n from users where login_id in ('kim.dh','park.sy','ms.song','lee.jh','test.phone','test.pc','test.wife')");
  if (Number(pc.rows[0].n) >= 53 && Number(uc.rows[0].n) >= 7 && Number(seedUsers.rows[0].n) === 7) ok('5-1', `다시 연 DB: 게시글 ${pc.rows[0].n} · 계정 ${uc.rows[0].n} (시드 7 포함)`);
  else bad('5-1', `다시 연 DB: 게시글 ${pc.rows[0].n} · 계정 ${uc.rows[0].n} · 시드 계정 ${seedUsers.rows[0].n}`);
  const sc = await db2.query("select value from app_settings where key = 'report_email'");
  if (sc.rows[0] && sc.rows[0].value === 'pg-report@example.com') ok('5-2', '다시 연 DB 의 app_settings.report_email 유지');
  else bad('5-2', 'app_settings 값 없음/다름: ' + JSON.stringify(sc.rows));
  await db2.close();

  console.log('\n=== 6. 이미 시드된 DB(운영 Neon 모사): 테이블 자동 생성 + 없는 테스트 계정만 보충 ===');
  // 배포 당시 상태로 되돌린다: live_comments 테이블 없음 · 테스트 계정 없음 · 기존 데이터는 그대로
  const dbLegacy = new PGlite(dataDir);
  await dbLegacy.waitReady;
  await dbLegacy.query('DROP TABLE IF EXISTS live_comments');
  await dbLegacy.query('DROP TABLE IF EXISTS patrol_inspections');
  await dbLegacy.query('DROP TABLE IF EXISTS issues');
  await dbLegacy.query('DROP TABLE IF EXISTS app_settings');
  await dbLegacy.query('DROP TABLE IF EXISTS notice_reads');
  await dbLegacy.query('DROP TABLE IF EXISTS handovers');
  await dbLegacy.query('DROP TABLE IF EXISTS feedbacks');
  await dbLegacy.query('DROP TABLE IF EXISTS tbm_guest_signatures');
  await dbLegacy.query('DROP TABLE IF EXISTS tbm_invites');
  // tbm_sessions 는 표를 남기고 v23 신규 컬럼만 띄운 구버전 상태로 되돌린 뒤 기존 TBM 행 1건을 넣어 둔다(공유코드 백필 대상).
  await dbLegacy.query('ALTER TABLE tbm_sessions DROP COLUMN IF EXISTS share_code');
  await dbLegacy.query('ALTER TABLE tbm_sessions DROP COLUMN IF EXISTS allow_guest_sign');
  await dbLegacy.query("DELETE FROM tbm_sessions");
  await dbLegacy.query("INSERT INTO tbm_sessions (title, tbm_date, zone, work_content, hazards, safety_measures, created_by, created_by_name, status, created_at) VALUES ('[PG검증] 레거시 TBM', '2026-12-19', '검색대', '출입통제', '동선 겹침', '유도선 보행', 1, '김도현', 'open', $1)", [new Date().toISOString()]);
  // 구버전 스키마 모사: 계정 관리용 새 컬럼이 없던 배포 당시 users 테이블로 되돌린다.
  for (const col of ['part', 'shift', 'active', 'must_change_password', 'privacy_agreed_at', 'updated_at', 'emp_status']) {
    await dbLegacy.query(`ALTER TABLE users DROP COLUMN IF EXISTS ${col}`);
  }
  // 시드 4개(최초 데모 계정)만 남기고 테스트 계정·검증용 계정을 모두 지워 배포 당시 상태를 만든다.
  await dbLegacy.query("DELETE FROM users WHERE login_id NOT IN ('kim.dh','park.sy','ms.song','lee.jh')");
  const beforePosts = Number((await dbLegacy.query('select count(*) n from posts')).rows[0].n);
  const beforeUsers = Number((await dbLegacy.query('select count(*) n from users')).rows[0].n);
  const PG_PORT2 = 6000 + Math.floor(Math.random() * 300);
  const PORT2 = 3800 + Math.floor(Math.random() * 300);
  const BASE2 = `http://127.0.0.1:${PORT2}`;
  const wireLegacy = createServer(dbLegacy);
  await new Promise(r => wireLegacy.listen(PG_PORT2, r));
  const URL2 = `postgres://postgres@127.0.0.1:${PG_PORT2}/postgres`;
  const legacyEnv = { ...baseEnv, DATABASE_URL: URL2, PORT: String(PORT2), AUTO_SEED: 'true' };
  let legacyServer = startServer(legacyEnv, logFile);
  if (!(await waitFor(BASE2 + '/api/health'))) { bad('6-0', '레거시 DB 서버 기동 실패'); }
  else {
    const t = await dbLegacy.query("select to_regclass('public.live_comments') as lc, to_regclass('public.patrol_inspections') as pi, to_regclass('public.issues') as iss, to_regclass('public.app_settings') as st, to_regclass('public.notice_reads') as nr, to_regclass('public.handovers') as ho, to_regclass('public.feedbacks') as fb, to_regclass('public.tbm_sessions') as ts, to_regclass('public.tbm_invites') as ti, to_regclass('public.tbm_guest_signatures') as tg, to_regclass('public.safety_proposals') as sp, to_regclass('public.risk_opinions') as ro, to_regclass('public.keeper_logs') as kl");
    if (t.rows[0].lc && t.rows[0].pi && t.rows[0].iss && t.rows[0].st && t.rows[0].nr && t.rows[0].ho && t.rows[0].fb && t.rows[0].ts && t.rows[0].ti && t.rows[0].tg && t.rows[0].sp && t.rows[0].ro && t.rows[0].kl) ok('6-1', '서버 재시작 시 live_comments · patrol_inspections · issues · app_settings · notice_reads · handovers · feedbacks · tbm_sessions · tbm_invites · tbm_guest_signatures · safety_proposals · risk_opinions · keeper_logs 테이블 자동 생성(CREATE TABLE IF NOT EXISTS)');
    else bad('6-1', '테이블 자동 생성 실패: ' + JSON.stringify(t.rows[0]));
    const tbmCols = await dbLegacy.query("select column_name from information_schema.columns where table_name = 'tbm_sessions' and column_name in ('share_code','allow_guest_sign')");
    const tbmLegacyRow = await dbLegacy.query("select share_code, allow_guest_sign from tbm_sessions where title = '[PG검증] 레거시 TBM'");
    const lcRow = tbmLegacyRow.rows[0] || {};
    if (tbmCols.rows.length === 2 && /^[A-Z0-9]{8}$/.test(lcRow.share_code || '') && Number(lcRow.allow_guest_sign) === 1)
      ok('6-1t', `구버전 tbm_sessions 에 share_code·allow_guest_sign 컬럼 무중단 추가 + 기존 행 공유코드 자동 백필(${lcRow.share_code})`);
    else bad('6-1t', `tbm_sessions 마이그레이션 실패: cols=${tbmCols.rows.map(r => r.column_name).join(',')} row=${JSON.stringify(lcRow)}`);
    const colsRes = await dbLegacy.query("select column_name from information_schema.columns where table_name = 'users' and column_name in ('part','shift','active','must_change_password','privacy_agreed_at','updated_at','emp_status')");
    const colNames = colsRes.rows.map(r => r.column_name).sort().join(',');
    if (colNames === 'active,emp_status,must_change_password,part,privacy_agreed_at,shift,updated_at') ok('6-1b', '구버전 users 테이블에 계정 관리·개인정보 동의·조직도 상태 컬럼 7개 무중단 자동 추가(part·shift·active·must_change_password·privacy_agreed_at·updated_at·emp_status)');
    else bad('6-1b', 'users 새 컬럼 마이그레이션 실패: ' + colNames);
    const u2 = await dbLegacy.query('select count(*) n from users');
    const ids2 = await dbLegacy.query("select login_id from users where login_id like 'test.%' order by login_id");
    if (Number(u2.rows[0].n) === 7 && ids2.rows.length === 3 && beforeUsers === 4)
      ok('6-2', `기존 계정 ${beforeUsers} → ${u2.rows[0].n} (보충: ${ids2.rows.map(r => r.login_id).join(', ')})`);
    else bad('6-2', `계정 보충 결과 이상: before=${beforeUsers} after=${u2.rows[0].n} test=${ids2.rows.length}`);
    const p2 = Number((await dbLegacy.query('select count(*) n from posts')).rows[0].n);
    if (p2 === beforePosts) ok('6-3', `기존 게시글 ${p2}건 그대로 보존`);
    else bad('6-3', `게시글이 바뀜: ${beforePosts} → ${p2}`);
    const lg = await fetch(BASE2 + '/api/login', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: 'test.phone', pw: 'Tss-phone-2026!', keep: false })
    });
    const ck = (lg.headers.getSetCookie ? lg.headers.getSetCookie() : [lg.headers.get('set-cookie')]).filter(Boolean).map(c => c.split(';')[0]).join('; ');
    if (lg.status === 200 && ck) ok('6-4', '보충된 테스트 계정(test.phone)으로 로그인 200');
    else bad('6-4', '보충된 테스트 계정 로그인 실패 ' + lg.status);
    // 구버전에서 올라온 DB에서도 계정 관리 API 가 동작하는지(마이그레이션 후 목록·필터) — 관리자 계정으로 확인
    const lgAdm = await fetch(BASE2 + '/api/login', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: 'kim.dh', pw: 'Tss-admin-2026!', keep: false })
    });
    const ckAdm = (lgAdm.headers.getSetCookie ? lgAdm.headers.getSetCookie() : [lgAdm.headers.get('set-cookie')]).filter(Boolean).map(c => c.split(';')[0]).join('; ');
    const admLegacy = await fetch(BASE2 + '/api/admin/users', { headers: { Cookie: ckAdm } });
    const admLegacyJ = await admLegacy.json().catch(() => ({}));
    if (lgAdm.status === 200 && admLegacy.status === 200 && Array.isArray(admLegacyJ.users) && admLegacyJ.users.length === 7 && admLegacyJ.users.every(u => !('password_hash' in u) && typeof u.mustChangePassword === 'boolean' && typeof u.active === 'boolean'))
      ok('6-1c', `마이그레이션된 레거시 DB에서 GET /api/admin/users 200 (${admLegacyJ.users.length}명 · 해시 미노출 · 신규 필드 포함)`);
    else bad('6-1c', `레거시 DB 계정 목록 실패 login=${lgAdm.status} status=${admLegacy.status} ${JSON.stringify(admLegacyJ).slice(0, 200)}`);
    const lc = await fetch(BASE2 + '/api/live-comments', {
      method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: ck },
      body: JSON.stringify({ content: '[PG검증] 레거시 DB 보충 후 첫 실시간 메시지', deviceLabel: '모바일 · Android' })
    });
    const lj = await lc.json();
    const lc2 = await fetch(BASE2 + '/api/live-comments', { headers: { Cookie: ck } });
    const lj2 = await lc2.json();
    if (lc.status === 201 && lj.comment && lj2.comments && lj2.comments.some(c => c.id === lj.comment.id && c.deviceLabel === '모바일 · Android'))
      ok('6-5', '보충된 DB에서 실시간 댓글 작성·조회 201/200');
    else bad('6-5', `실시간 댓글 실패 status=${lc.status}/${lc2.status}`);
    const stBefore = await (await fetch(BASE2 + '/api/mail/status', { headers: { Cookie: ck } })).json();
    // 수신 주소 변경은 관리자 전용 — 일반 계정(ck)은 403, 관리자 계정으로 저장 확인
    const putLegacyUser = await fetch(BASE2 + '/api/mail/recipient', {
      method: 'PUT', headers: { 'Content-Type': 'application/json', Cookie: ck },
      body: JSON.stringify({ email: 'nope@example.com' })
    });
    if (putLegacyUser.status === 403) ok('6-6a', '일반 계정의 수신 주소 변경은 403 (관리자 전용)');
    else bad('6-6a', '일반 계정 수신 주소 변경이 403 이 아님: ' + putLegacyUser.status);
    const lgAdmin = await fetch(BASE2 + '/api/login', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: 'kim.dh', pw: 'Tss-admin-2026!', keep: false })
    });
    const ckAdmin = (lgAdmin.headers.getSetCookie ? lgAdmin.headers.getSetCookie() : [lgAdmin.headers.get('set-cookie')]).filter(Boolean).map(c => c.split(';')[0]).join('; ');
    const putLegacy = await fetch(BASE2 + '/api/mail/recipient', {
      method: 'PUT', headers: { 'Content-Type': 'application/json', Cookie: ckAdmin },
      body: JSON.stringify({ email: 'legacy-pg@example.com' })
    });
    const putLegacyJ = await putLegacy.json().catch(() => ({}));
    const stAfterLegacy = await (await fetch(BASE2 + '/api/mail/status', { headers: { Cookie: ck } })).json();
    if (putLegacy.status === 200 && putLegacyJ.to === 'legacy-pg@example.com' && stAfterLegacy.to === 'legacy-pg@example.com' && stAfterLegacy.toSource === 'db' && stBefore.toSource !== 'db')
      ok('6-6', '레거시 DB 에서도 app_settings 자동 생성 + 수신 주소 저장·조회 200');
    else bad('6-6', `레거시 DB 수신 주소 실패: put=${putLegacy.status} before=${stBefore.to}/${stBefore.toSource} after=${stAfterLegacy.to}/${stAfterLegacy.toSource}`);
  }
  legacyServer.kill('SIGTERM');
  await sleep(800);
  try { legacyServer.kill('SIGKILL'); } catch (e) { /* 이미 종료 */ }
  await new Promise(r => wireLegacy.close(r));
  await dbLegacy.close();

  fs.rmSync(TMP, { recursive: true, force: true });
  console.log('\n================ PostgreSQL 모드 결과 ================');
  console.log(fail === 0 ? '전체 PASS' : `FAIL ${fail}건`);
  process.exit(fail === 0 ? 0 : 1);
})().catch(e => { console.error('[pg] 오류:', e && e.stack ? e.stack : e); process.exit(1); });
