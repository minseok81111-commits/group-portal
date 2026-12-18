'use strict';
/* 샘플 계정의 임시비밀번호를 바꾼다. (화면에 비밀번호 변경 메뉴가 없을 때 쓰는 관리용 스크립트)

   사용법 — 로컬 SQLite:
     node scripts/set-password.js ms.song '새비밀번호'

   사용법 — 클라우드(Neon) DB:
     DATABASE_URL="postgresql://...neon.tech/neondb?sslmode=require" node scripts/set-password.js kim.dh '새비밀번호'

   · 비밀번호는 bcrypt 해시로만 저장된다(평문 저장 안 함).
   · 성공하면 그 계정의 실패 횟수·잠금도 함께 풀린다.
*/
const bcrypt = require('bcrypt');
const db = require('../db');

const loginId = process.argv[2];
const newPw = process.argv[3];

(async () => {
  if (!loginId || !newPw) {
    console.error("사용법: node scripts/set-password.js <로그인아이디> '<새비밀번호>'");
    process.exit(1);
  }
  if (String(newPw).length < 10) {
    console.error('비밀번호는 10자 이상으로 정하세요.');
    process.exit(1);
  }
  await db.init();
  const u = await db.findUserByLoginId(loginId);
  if (!u) {
    console.error(`계정을 찾을 수 없습니다: ${loginId}`);
    await db.close();
    process.exit(1);
  }
  const hash = bcrypt.hashSync(String(newPw), 10);
  await db.run('UPDATE users SET password_hash = ?, failed_attempts = 0, locked_until = NULL WHERE id = ?', [hash, u.id]);
  await db.insertAudit({ user_id: u.id, login_id: u.login_id, action: 'user.password_set', target: u.login_id, detail: '스크립트로 비밀번호 변경', ip: 'local', created_at: new Date().toISOString() });
  console.log(`[password] ${u.login_id}(${u.name}) 비밀번호를 변경했습니다. (DB: ${db.kind()})`);
  await db.close();
})().catch(async e => { console.error('[password] 실패:', e && e.message ? e.message : e); try { await db.close(); } catch (e2) {} process.exit(1); });
