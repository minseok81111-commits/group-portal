'use strict';
/* ============================================================================
   seed.js — 기존 데모(단일 HTML)의 데이터를 그대로 DB에 넣는다.
   - 게시글 52건(첨부 메타 포함), 구성원 9명, 게이트 6곳, 순찰 기록 40건, 근무표 13주
   - 계정 7개(기존 4: 최고관리자 1 · 관리자 1 · 일반 2 + 테스트 3: 휴대폰·집PC·와이프 노트북)
     — 임시비밀번호는 README.md 에만 적는다.
   주의: 실행하면 기존 데이터를 모두 지우고 다시 만든다.
   사용법:
     node seed.js                       → SQLite (data/portal.db)
     DATABASE_URL=postgres://... node seed.js   → PostgreSQL
   ========================================================================== */

const fs = require('fs');
const path = require('path');
const bcrypt = require('bcrypt');
const db = require('./db');

const SEED_FILE = path.join(__dirname, 'seed-data.json');

// 샘플 계정 4개. 임시비밀번호이므로 실제 운영 전 반드시 변경한다(README 참고).
// 화면에는 절대 표시하지 않는다.
const ACCOUNTS = [
  { login_id: 'kim.dh',  sabun: 'TSS-2016-0301', name: '김도현', team: '관리',  position: '그룹장',      role: 'superadmin', member_id: 'm2', temp_pw: 'Tss-admin-2026!' },
  { login_id: 'park.sy', sabun: 'TSS-2017-0801', name: '박세윤', team: '관리',  position: '안전관리',    role: 'admin',      member_id: 'm3', temp_pw: 'Tss-manager-2026!' },
  { login_id: 'ms.song', sabun: 'TSS-2019-0417', name: '송민석', team: '주간조', position: '출입·검색대', role: 'user',       member_id: 'm1', temp_pw: 'Tss-user-2026!' },
  { login_id: 'lee.jh',  sabun: 'TSS-2018-0501', name: '이준호', team: '관제',   position: '관제반장',    role: 'user',       member_id: 'm4', temp_pw: 'Tss-user2-2026!' }
];

// 실기기 3대(① 휴대폰 ② 집 PC ③ 와이프 노트북) 동시 접속 테스트용 계정.
// 이미 시드가 끝난 DB(운영 Neon 등)에도 server.js 의 ensureBootstrapped() 가
// "없는 계정만" INSERT ... ON CONFLICT DO NOTHING 으로 안전하게 보충한다.
const TEST_ACCOUNTS = [
  { login_id: 'test.phone', sabun: 'TEST-0001', name: '테스트-휴대폰', team: '테스트', position: '휴대폰', role: 'user', member_id: null, temp_pw: 'Tss-phone-2026!' },
  { login_id: 'test.pc',    sabun: 'TEST-0002', name: '테스트-집PC',  team: '테스트', position: 'PC',     role: 'user', member_id: null, temp_pw: 'Tss-pc-2026!' },
  { login_id: 'test.wife',  sabun: 'TEST-0003', name: '테스트-와이프', team: '테스트', position: '노트북', role: 'user', member_id: null, temp_pw: 'Tss-wife-2026!' }
];
const ALL_ACCOUNTS = [...ACCOUNTS, ...TEST_ACCOUNTS];

const BASE_MONDAY = '2026-12-14'; // 데모 pageShiftTable 의 기준 주(월요일)
const SEED_WEEK_FROM = -4;
const SEED_WEEK_TO = 8;

function addDays(iso, n) {
  const d = new Date(iso + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

async function seed(opts = {}) {
  const data = JSON.parse(fs.readFileSync(SEED_FILE, 'utf8'));
  const dbPath = opts.dbPath || (process.env.DB_PATH ? path.resolve(__dirname, process.env.DB_PATH) : path.join(__dirname, 'data', 'portal.db'));
  await db.init({ dbPath });
  await db.reset();
  const now = new Date().toISOString();

  await db.tx(async () => {
    // 1) 구성원 9명
    for (const [i, m] of data.MEMBERS.entries()) await db.insertMember(m, i + 1);

    // 2) 게이트 6곳
    for (const [i, g] of data.GATES.entries()) await db.insertGate(g, i + 1);

    // 3) 게시글 52건 + 첨부 메타(가상 파일)
    for (const p of data.POSTS) {
      await db.insertPost({
        id: p.id, kind: p.kind, cat: p.cat, title: p.title, summary: p.summary || '', body: p.body,
        author_id: p.author, publish_state: 'published', pinned: p.pinned ? 1 : 0,
        work_status: p.status || null, tone: p.state || null, place: p.place || null,
        occurred_at: p.at || null, period: p.period || null,
        tags_json: JSON.stringify(p.tags || []),
        table_json: p.table ? JSON.stringify(p.table) : null,
        gantt_json: p.gantt ? JSON.stringify(p.gantt) : null,
        related_json: JSON.stringify(p.related || []),
        views: p.views || 0,
        published_at: p.date,
        created_at: p.date + 'T09:00:00+09:00',
        updated_at: p.date + 'T09:00:00+09:00',
        created_by: null, updated_by: null
      });
      for (const f of (p.files || [])) {
        await db.insertAttachment({
          post_id: p.id, filename: f[0], stored_name: null, ext: f[1] || '', mime: null,
          size_bytes: 0, size_label: f[2] || '', is_demo: 1, uploaded_by: null, created_at: now
        });
      }
    }

    // 4) 순찰 기록 40건(4개 구역 × 10지점). 데모의 구역별 완료/전체 수치 그대로.
    const handlers = ['최민아', '최민아', '윤태경', '윤태경']; // 데모 구성원(순찰조장·야간 순찰)
    let point = 0;
    for (let zi = 0; zi < data.PATROL_ZONES.length; zi++) {
      const z = data.PATROL_ZONES[zi];
      for (let k = 0; k < z.total; k++) {
        const hh = String(7 + Math.floor(point * 25 / 60)).padStart(2, '0');
        const mm = String((point * 25) % 60).padStart(2, '0');
        await db.insertPatrolLog({
          gate: z.name, occurred_at: `2026-12-18 ${hh}:${mm}`, type: '정기순찰',
          action_status: k < z.done ? '완료' : '미완료', handler: handlers[zi] || '순찰조',
          note: `${z.name} ${k + 1}번 지점`
        });
        point++;
      }
    }

    // 5) 근무표: 기준 주(2026-12-14) 앞뒤 주차. 데모 pageShiftTable 의 계산식과 동일.
    const shifts = [];
    for (let w = SEED_WEEK_FROM; w <= SEED_WEEK_TO; w++) {
      for (let i = 0; i < 7; i++) {
        const date = addDays(BASE_MONDAY, w * 7 + i);
        for (const m of data.MEMBERS) {
          const pat = data.PAT[m.id] || data.PAT.m1;
          const code = pat[((i + w * 3) % 7 + 7) % 7];
          shifts.push({ memberId: m.id, workDate: date, code, gate: m.gate });
        }
      }
    }
    await db.insertShiftsBulk(shifts);

    // 6) 계정 7개 = 기존 4 + 테스트 3 (bcrypt 해시)
    for (const a of ALL_ACCOUNTS) {
      await db.insertUser({
        login_id: a.login_id, sabun: a.sabun, name: a.name, team: a.team, position: a.position,
        role: a.role, status: 'active', password_hash: bcrypt.hashSync(a.temp_pw, 10),
        member_id: a.member_id, created_at: now
      });
    }
  });

  if (!opts.silent) {
    const n = async t => Number((await db.get(`SELECT COUNT(*) AS n FROM ${t}`)).n);
    console.log(`[seed] ${db.kind() === 'pg' ? 'PostgreSQL (DATABASE_URL)' : dbPath}`);
    console.log(`[seed] 게시글 ${await n('posts')} · 첨부 ${await n('attachments')} · 구성원 ${await n('members')} · 게이트 ${await n('gates')} · 순찰기록 ${await n('patrol_logs')} · 근무표 ${await n('shift_assignments')} · 계정 ${await n('users')}`);
    console.log('[seed] 샘플 계정(임시비밀번호)은 README.md 를 확인하세요. 화면에는 표시하지 않습니다.');
  }
  return true;
}

module.exports = { seed, ACCOUNTS, TEST_ACCOUNTS, BASE_MONDAY };

if (require.main === module) {
  seed()
    .then(() => db.close())
    .catch(e => { console.error('[seed] 실패:', e && e.stack ? e.stack : e); process.exit(1); });
}
