'use strict';
/* 백업
   - SQLite 모드: WAL 중에도 안전한 online backup API 로 portal.db 를 복사하고 uploads/ 폴더도 함께 복사한다.
       사용법: node scripts/backup.js   → backups/<시각>/portal.db, backups/<시각>/uploads/
   - PostgreSQL 모드(클라우드): 서버가 아니라 DB 서비스에서 백업한다.
       · Neon 은 콘솔의 Branches / Restore 로 되돌리거나, PC 에 psql·pg_dump 가 있으면
         pg_dump "$DATABASE_URL" -Fc -f backup.dump  로 받을 수 있다.
*/
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
const destDir = path.join(root, 'backups', stamp);

if (process.env.DATABASE_URL) {
  console.log('[backup] PostgreSQL 모드입니다. 서버가 아니라 DB 서비스에서 백업하세요.');
  console.log('[backup]  · Neon 콘솔 → 프로젝트 → Branches (또는 Restore) 에서 시점 복원');
  console.log('[backup]  · 또는 PC 에서: pg_dump "$DATABASE_URL" -Fc -f backup.dump');
  process.exit(0);
}

const Database = require('better-sqlite3');
const dbPath = process.env.DB_PATH ? path.resolve(root, process.env.DB_PATH) : path.join(root, 'data', 'portal.db');
const uploads = process.env.UPLOAD_DIR ? path.resolve(root, process.env.UPLOAD_DIR) : path.join(root, 'uploads');
fs.mkdirSync(destDir, { recursive: true });

(async () => {
  if (!fs.existsSync(dbPath)) throw new Error('DB 파일이 없습니다: ' + dbPath);
  const db = new Database(dbPath);
  await db.backup(path.join(destDir, 'portal.db'));
  db.close();
  if (fs.existsSync(uploads)) fs.cpSync(uploads, path.join(destDir, 'uploads'), { recursive: true });
  console.log(`[backup] ${destDir}`);
  console.log('[backup] portal.db + uploads/ 복사 완료');
})().catch(e => { console.error('[backup] 실패:', e.message); process.exit(1); });
