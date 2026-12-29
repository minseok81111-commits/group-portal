'use strict';
/* ============================================================================
   시설보안 그룹 포털 — 서버 버전 (Node.js + Express + SQLite/PostgreSQL)
   - 화면: public/index.html (기존 단일 HTML 데모의 CSS·구조 유지, 데이터 계층만 fetch)
   - API : /api/*  (로그인·게시글·첨부·구성원·근무표·순찰・감사로그)
   - DB  : db.js — DATABASE_URL 이 있으면 PostgreSQL, 없으면 SQLite
           첨부: R2 환경변수(R2_ACCOUNT_ID·R2_ACCESS_KEY_ID·R2_SECRET_ACCESS_KEY·R2_BUCKET)가
                 모두 있으면 Cloudflare R2(r2.js), 없으면 SQLite 는 uploads/ 폴더,
                 PostgreSQL 은 attachment_blobs(BYTEA) 폴백

   운영 전환 시 바꿀 자리는 주석에 "[운영]" 으로 표시했습니다.
   ========================================================================== */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const zlib = require('zlib');
const express = require('express');
const multer = require('multer');
const bcrypt = require('bcrypt');
const db = require('./db');
const mailer = require('./mailer');
const r2 = require('./r2');
const { parseImportFile } = require('./user-import');
const org = require('./org');
const qr = require('./qr');
const office = require('./office');
const duties = require('./duties');
const { BASE_MONDAY, TEST_ACCOUNTS } = require('./seed');
const { SAFETY_CATEGORIES, SAFETY_SEED_KEY, SAFETY_KOSHA_KEY, LEGACY_CAT_FALLBACK, LEGACY_POST_CAT, SAFETY_DEFAULTS, SAFETY_KOSHA_DEFAULTS } = require('./safety-seed');

/* ------------------------------------------------------------------ .env */
(function loadDotEnv() {
  const file = path.join(__dirname, '.env');
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/.exec(line);
    if (!m || line.trim().startsWith('#')) continue;
    const v = m[2].replace(/^["']|["']$/g, '');
    if (process.env[m[1]] === undefined) process.env[m[1]] = v;
  }
})();

const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || '0.0.0.0';
const DB_PATH = process.env.DB_PATH ? path.resolve(__dirname, process.env.DB_PATH) : path.join(__dirname, 'data', 'portal.db');
const UPLOAD_DIR = process.env.UPLOAD_DIR ? path.resolve(__dirname, process.env.UPLOAD_DIR) : path.join(__dirname, 'uploads');
const COOKIE_SECURE = process.env.COOKIE_SECURE === 'true';
const SESSION_HOURS = Number(process.env.SESSION_HOURS || 8);
const KEEP_DAYS = Number(process.env.KEEP_DAYS || 14);
const MAX_UPLOAD_MB = 10;
const MAX_UPLOAD_BYTES = MAX_UPLOAD_MB * 1024 * 1024;
const MAX_FAILED_LOGINS = 5;
const LOCK_MINUTES = 15;
const ALLOWED_EXT = new Set(['.pdf', '.hwp', '.hwpx', '.doc', '.docx', '.xls', '.xlsx', '.ppt', '.pptx', '.csv', '.txt', '.zip', '.jpg', '.jpeg', '.png', '.gif', '.webp', '.heic', '.heif']);
const PHOTO_EXT = new Set(['.jpg', '.jpeg', '.png', '.gif', '.webp', '.heic', '.heif']);
const ISSUE_STATUS = ['open', 'doing', 'done'];
const ISSUE_STATUS_LABEL = { open: '미조치', doing: '조치 중', done: '조치 완료' };
const HANDOVER_ZONES = ['정문', '서문', '검색대', '주차장', '계단실·옥상', '기타'];
const HANDOVER_SHIFTS = ['주간', '야간', '교대'];
const FEEDBACK_CATEGORIES = ['오류', '건의'];
const FEEDBACK_STATUS_LABEL = { open: '접수', done: '처리완료' };
const TBM_ZONES = ['정문', '서문', '검색대', '주차장', '계단실·옥상', '기타'];
const TBM_STATUS_LABEL = { open: '진행 중', closed: '마감' };
const TBM_SIGN_MAX_BYTES = 200 * 1024;                       // 자필 서명 이미지(PNG) 최대 200KB
const TBM_SIGN_RE = /^data:image\/png;base64,[A-Za-z0-9+/]+=*$/;
const PROPOSAL_CATEGORIES = ['작업환경 개선', '보호구·안전장비', '시설·설비', '절차·교육', '아차사고 예방'];
const PROPOSAL_STATUS = ['submitted', 'reviewing', 'adopted', 'hold'];
const PROPOSAL_STATUS_LABEL = { submitted: '심사 대기', reviewing: '심사 중', adopted: '채택·시행', hold: '보류' };
const PROPOSAL_GRADES = ['S', 'A', 'B', 'C', '보류'];
const RISK_LEVELS = ['high', 'mid', 'low'];
const RISK_LEVEL_LABEL = { high: '상', mid: '중', low: '하' };
const RISK_STATUS = ['open', 'linked', 'resolved'];
const RISK_STATUS_LABEL = { open: '검토 중', linked: '순회점검 연계', resolved: '조치 완료' };
const KEEPER_SHIFTS = ['주간', '야간', '교대'];
const KEEPER_ITEMS = ['ppe', 'equip', 'floor', 'fire', 'exit', 'thermal'];
const KEEPER_ITEM_LABEL = { ppe: '개인보호구 착용', equip: '검색대·장비 안전', floor: '통로·바닥 전도예방', fire: '화재·난방기구', exit: '비상구·소화기', thermal: '한랭·온열질환 예방' };
const KEEPER_STATES = ['ok', 'warn', 'bad'];
const KEEPER_STATE_LABEL = { ok: '양호', warn: '주의', bad: '불량' };
const KEEPER_STATUS = ['pending', 'confirmed'];
const KEEPER_STATUS_LABEL = { pending: '확인 대기', confirmed: '확인 완료' };

/* ============================================================
   v33 — 공식 회사 양식 2종
   1) 위험요인 조사(사업장 순회점검) 21문항  → #/risk-voice
   2) 산안위 안전보건 개선제안 등급 심사표(위원회 심사 · 최종 심사) → #/proposals
   ※ 공식 양식의 번호·의미·배점·등급·인쇄 열 순서는 그대로 두고,
     화면에는 짧은 문장(text) + 작은 보조 설명(caption), 인쇄/CSV에는 공식 원문(official)을 쓴다.
   ============================================================ */
const RISK_CHECKLIST_GROUPS = [
  { key: 'env', no: '①', title: '작업환경·위치', range: '1–4' },
  { key: 'equip', no: '②', title: '고소·장비·끼임', range: '5–9' },
  { key: 'chem', no: '③', title: '화학·전기·낙하', range: '10–16' },
  { key: 'people', no: '④', title: '인적·보호구·비상대응', range: '17–21' }
];
const RISK_CHECKLIST = [
  { no: 1, group: 'env', text: '업무 위치·프로세스가 위험을 만드는가?', caption: '', official: '업무 위치나 프로세스가 위험을 만드는가?' },
  { no: 2, group: 'env', text: '접근에 적절한 보행로·통행로가 있는가?', caption: '', official: '업무 지역에 접근할 적절한 보행로 및 통행로가 있는가?' },
  { no: 3, group: 'env', text: '고온에 노출되는가?', caption: '기후, 장비 열기 등', official: '근무자가 고온에 노출되는가? (기후, 장비 열기 등)' },
  { no: 4, group: 'env', text: '업무 환경이 위험을 만드는가?', caption: '고온, 한랭, 바람, 분진', official: '업무 환경(고온, 한랭, 바람, 분진)이 위험을 만드는가?' },
  { no: 5, group: 'equip', text: '안전난간 없는 고소 작업인가?', caption: '사다리, 작업 발판, 지붕 등', official: '적절한 안전난간이 설치되지 않은 고소(사다리, 작업 발판, 지붕 등) 작업인가?' },
  { no: 6, group: 'equip', text: '업무 도구·장비가 위험을 만드는가?', caption: '', official: '업무 도구 및 장비가 위험을 만드는가?' },
  { no: 7, group: 'equip', text: '과도한 소음·진동이 있는가?', caption: '업무 환경과 사용하는 장비에서', official: '업무 환경과 사용하는 장비에서 과도한 소음 및 진동이 있는가?' },
  { no: 8, group: 'equip', text: '복장·신체가 장비·차량에 끼이거나 감길 수 있는가?', caption: '', official: '복장이나 신체 일부가 장비, 차량 등에 끼이거나 감길 수 있는가?' },
  { no: 9, group: 'equip', text: '업무 도구·장비가 이 업무에 적절한가?', caption: '', official: '업무 도구 및 장비가 해당 업무에 적절한가?' },
  { no: 10, group: 'chem', text: '화학물질이 사용되거나 노출되고 있는가?', caption: '', official: '화학물질이 사용되거나 화학물질에 노출되고 있는가?' },
  { no: 11, group: 'chem', text: '화학물질·독성가스에 접촉될 수 있는가?', caption: '', official: '근무자가 화학물질 또는 독성가스에 접촉될 수 있는가?' },
  { no: 12, group: 'chem', text: '화학물질이 대기 중으로 누출되고 있는가?', caption: '', official: '업무 장소에 있는 화학물질이 대기 중으로 누출되고 있는가?' },
  { no: 13, group: 'chem', text: '전기적 위험에 노출되는가?', caption: '감전, 스파크', official: '근무자가 전기적 위험(감전, 스파크)에 노출되는가?' },
  { no: 14, group: 'chem', text: '업무 지역에 추락 위험이 있는가?', caption: '모든 예상 가능한 추락', official: '업무 지역에 추락 위험이 있는가? (모든 예상 가능한 추락)' },
  { no: 15, group: 'chem', text: '압력·스팀·낙하물 등 위험요인에 노출되는가?', caption: '', official: '근무자가 압력, 스팀 또는 낙하물과 같은 위험요인에 노출되는가?' },
  { no: 16, group: 'chem', text: '장비가 자동으로 가동·정지되는가?', caption: '', official: '장비가 자동으로 가동 및 정지되는가?' },
  { no: 17, group: 'people', text: '이 작업을 수행하기에 적절한가?', caption: '지식, 경험, 훈련, 적합성, 피로 문제 등', official: '근무자는 해당 작업을 수행하기에 적절한가? (지식, 경험, 훈련, 적합성, 피로 문제 등)' },
  { no: 18, group: 'people', text: '재료를 올리고·운반하고·밀고·당기는 작업에 상해 위험이 있는가?', caption: '문서 수발, 시표 폐기, 소각 이동 등', official: '재료를 올리거나, 운반하거나, 밀거나 또는 당기는 작업에서 상해의 위험이 있는가? (문서 수발, 시표 폐기, 소각 이동 등등)' },
  { no: 19, group: 'people', text: '업무에 적절한 개인 보호구를 사용하는가?', caption: '', official: '해당 업무에 적절한 개인 보호구를 사용하는가?' },
  { no: 20, group: 'people', text: '사용 장비에 비상 장치가 설치되어 있는가?', caption: '에너지 차단, 내용물 제거, 가스 제거, 지역 격리, 멈춤 등', official: '사용 장비의 비상 장치가 설치되어 있는가? (에너지 차단, 내용물 제거, 가스 제거, 지역 격리, 멈춤 등)' },
  { no: 21, group: 'people', text: '비상 조치계획이 있고, 근무자가 잘 알고 있는가?', caption: '', official: '비상 조치계획이 있고 근무자는 그 것을 잘 알고 있는가?' }
];
const RISK_CHECKLIST_BY_NO = Object.fromEntries(RISK_CHECKLIST.map(it => [it.no, it]));
const RISK_CHECKLIST_GROUP_LABEL = Object.fromEntries(RISK_CHECKLIST_GROUPS.map(g => [g.key, g.no + ' ' + g.title]));
const RISK_SEVERITIES = ['high', 'mid', 'low'];
const RISK_SEVERITY_LABEL = { high: '상', mid: '중', low: '하' };

/* 위원회 심사표 — 6개 항목(총 120점). presets 의 null 칸은 공식 양식에도 숫자가 비어 있어
   직접 입력(0.1 단위)으로 받는다. */
const PROPOSAL_CRITERIA = [
  { key: 'validity', label: '타당성', max: 15, presets: [15, null, 8, null, 0],
    levels: ['매우 높음', '다소 높음', '보통', '일부 있음', '가능성 없음'],
    question: '발생 가능한 위험·위생·관리 Risk 인가?', caption: '' },
  { key: 'creativity', label: '창의성', max: 20, presets: [20, null, 10, null, 0],
    levels: ['매우 우수', '우수', '보통', '일부 참고', '일부 모방'],
    question: '발굴되지 않은 위험·위생·관리 Risk 인가? 대책·제안이 참신한가?', caption: '' },
  { key: 'efficiency', label: '효율성', max: 25, presets: [25, null, 13, null, 0],
    levels: ['매우 우수', '우수', '보통', '미흡', '매우 미흡'],
    question: '인력·시간·비용 등 투입 대비 효과적인 제안인가?', caption: '' },
  { key: 'contribution', label: '기여도', max: 25, presets: [25, null, 13, null, 0],
    levels: ['매우 우수', '우수', '보통', '미흡', '매우 미흡'],
    question: '사망·질병 억제, 위험개선, 시·공간·비용 절감 등 목표를 달성할 수 있는가?', caption: '' },
  { key: 'continuity', label: '지속성', max: 20, presets: [20, null, 10, null, 0],
    levels: ['매우 우수', '우수', '보통', '미흡', '매우 미흡'],
    question: '개선 후 장기간에 걸쳐 지속 관리할 수 있는가?', caption: '환경 변화 시 실효성 고려' },
  { key: 'effort', label: '노력 정도', max: 15, presets: [15, null, 8, null, 0],
    levels: ['매우 우수', '우수', '보통', '미흡', '매우 미흡'],
    question: '제안서의 완성도·분석·기간 등 제안자의 노력 정도는 어떠한가?', caption: '' }
];
const PROPOSAL_CRITERION_BY_KEY = Object.fromEntries(PROPOSAL_CRITERIA.map(c => [c.key, c]));
const PROPOSAL_TOTAL_MAX = PROPOSAL_CRITERIA.reduce((a, c) => a + c.max, 0); // 120
const PROPOSAL_GRADE_BANDS = [
  { key: '가', label: '가 등급', range: '101점 이상', desc: '전사/일부 확대 검토', action: '본사 안전보건그룹 검토' },
  { key: '나', label: '나 등급', range: '86~100점', desc: '사업팀 내 확대 검토', action: '사업팀 검토' },
  { key: '다', label: '다 등급', range: '71~85점', desc: '그룹 내 적용', action: '' },
  { key: '라', label: '라 등급', range: '70점 이하', desc: '단순 조치', action: '' }
];
const PROPOSAL_GRADE_BY_KEY = Object.fromEntries(PROPOSAL_GRADE_BANDS.map(b => [b.key, b]));
const PROPOSAL_SCOPES = ['전 그룹', '일부 그룹', '사업팀 내', '해당 그룹', '해당 없음'];
const PROPOSAL_AWARD_SCOPES = ['전 그룹', '일부 그룹'];
const PROPOSAL_GRADE_NOTES = [
  "'전 그룹, 일부 그룹' 확대 적용 시 '대표이사 시상' 대상 반영(연말 시상)",
  '안전보건그룹, 사업팀의 적용범위 검토에 따라 등급 조정 가능'
];
const PROPOSAL_REVIEW_RULE = '심사위원이 해당 파트, 팀 소속 부서장/동료인 경우는 심사 제외';
function round1(n) { return Math.round((Number(n) || 0) * 10) / 10; }
function proposalGradeOf(total) {
  if (total == null || !Number.isFinite(Number(total))) return null;
  const t = Number(total);
  if (t >= 101) return '가';
  if (t >= 86) return '나';
  if (t >= 71) return '다';
  return '라';
}
function weekdayKr(dateStr) {
  const d = new Date(dateStr + 'T00:00:00Z');
  if (isNaN(d.getTime())) return '';
  return ['일요일', '월요일', '화요일', '수요일', '목요일', '금요일', '토요일'][d.getUTCDay()];
}
const PHOTO_MIME = { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.gif': 'image/gif', '.webp': 'image/webp', '.heic': 'image/heic', '.heif': 'image/heif' };
const KINDS = ['notice', 'shift', 'access', 'safety', 'report'];
const CFG = { site: '기흥 A캠퍼스', group: '휴먼TSS 시설보안그룹' };
const SEED_FILE = path.join(__dirname, 'seed-data.json');

/* ------------------------------------------------------------------ setup */
// [운영] uploads/ 는 웹 루트(public/) 밖에 두고, 정적 제공하지 않습니다.
//        파일은 인증된 /api/attachments/:id/download 로만 내려줍니다.
//        PostgreSQL 모드에서는 파일을 DB(attachment_blobs)에 넣어 재배포에도 남깁니다.
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

// DB 연결과 (빈 DB일 때) 최초 시드는 서버가 포트를 열기 전에 끝내야 한다.
const ready = (async () => {
  await db.init({ dbPath: DB_PATH });
  await db.deleteExpiredSessions(new Date().toISOString());

  // DB가 비어 있으면 최초 1회 자동 시드 (AUTO_SEED=false 로 끌 수 있음)
  if (process.env.AUTO_SEED !== 'false') {
    const n = await db.countUsers();
    if (n === 0) {
      console.log('[server] 빈 DB입니다. 시드 데이터를 넣습니다 (node seed.js 와 동일)...');
      const { seed } = require('./seed');
      await seed({ silent: true, dbPath: DB_PATH });
    }
  }
  // 이미 시드가 끝난 DB(운영 Neon 포함)에도 테스트 계정이 없으면 보충한다.
  // live_comments 테이블은 db.init() 의 CREATE TABLE IF NOT EXISTS 로 자동 생성된다.
  try { await ensureBootstrapped(); }
  catch (e) { console.error('[server] ensureBootstrapped 실패:', e && e.message ? e.message : e); }
  // 안전자료실(#/safety) 정식 오픈 — 기존 시드 자료 분류 정리 + 실무 기본 자료 1회 보충 (운영 Neon 포함 무중단).
  try { await ensureSafetyLibrary(); }
  catch (e) { console.error('[server] ensureSafetyLibrary 실패:', e && e.message ? e.message : e); }
  // v28 — 안전보건공단(KOSHA) 공식 자료 3건(f18~f20)을 별도 플래그(safety_library_kosha_v1)로 1회 보충.
  try { await ensureSafetyLibraryKosha(); }
  catch (e) { console.error('[server] ensureSafetyLibraryKosha 실패:', e && e.message ? e.message : e); }
  // v40 — 180일이 지난 개인 알림은 지운다(서버를 켤 때와 하루에 한 번).
  await pruneOldNotifications();
  setInterval(pruneOldNotifications, 24 * 3600 * 1000).unref();
})();
const NOTIFICATION_KEEP_DAYS = 180;
async function pruneOldNotifications() {
  try { await db.pruneNotifications(new Date(Date.now() - NOTIFICATION_KEEP_DAYS * 86400000).toISOString()); }
  catch (e) { console.error('[server] 지난 알림 정리 실패:', e && e.message ? e.message : e); }
}

// 없는 테스트 계정만 INSERT ... ON CONFLICT DO NOTHING 으로 채운다(기존 데이터 보존).
async function ensureBootstrapped() {
  if (process.env.ENSURE_TEST_ACCOUNTS === 'false') return;
  const created = [];
  for (const a of TEST_ACCOUNTS) {
    const existing = await db.findUserByLoginId(a.login_id);
    if (existing) continue;
    const r = await db.insertUserIfAbsent({
      login_id: a.login_id, sabun: a.sabun, name: a.name, team: a.team, position: a.position,
      role: a.role, status: 'active', password_hash: bcrypt.hashSync(a.temp_pw, 10),
      member_id: a.member_id || null, created_at: nowIso()
    });
    if (r && r.changes > 0) created.push(a.login_id);
  }
  if (created.length) {
    await db.insertAudit({
      user_id: null, login_id: null, action: 'user.bootstrap', target: created.join(','),
      detail: { accounts: created, source: 'ensureBootstrapped' }, ip: null, created_at: nowIso()
    });
    console.log(`[server] 테스트 계정 ${created.length}개를 보충했습니다: ${created.join(', ')}`);
  }
  return created;
}

/* ---------------------------------------------- 안전자료실(#/safety) 기본 시드 v27 */
// 안전자료실을 처음 정식 오픈할 때 한 번만 실행한다(app_settings key=safety_library_v27).
//   1) 기존 데모 안전자료(f01~f12)의 분류를 현장 실무 4분류로 옮긴다 (내용·첨부·조회수는 그대로).
//   2) 실무 기본 자료 5건(f13~f17)을 추가한다 — 이미 같은 번호가 있으면 건너뛴다.
//   3) 기본 자료에 붙은 체크리스트(CSV)는 업로드와 같은 저장소(R2 / PostgreSQL BYTEA / uploads/)에 넣는다.
// 서버를 다시 켜도 한 번 표시가 남아 있어 중복 추가하지 않는다(운영 Neon에도 무중단 1회 적용).
async function ensureSafetyLibrary() {
  if (process.env.ENSURE_SAFETY_SEED === 'false') return { skipped: true };
  const mark = await db.getSetting(SAFETY_SEED_KEY);
  if (mark && String(mark.value || '') === '1') return { skipped: true };
  const now = nowIso();
  const result = await db.tx(async () => {
    const posts = (await db.listPosts({ kind: 'safety', includeDrafts: true })).items;
    const existing = new Map(posts.map(p => [String(p.id), p]));
    const members = await db.listMembers();
    const authorId = members.some(m => m.id === 'm3') ? 'm3' : ((members[0] && members[0].id) || 'm3');

    // 1) 기존 안전자료 분류 정리 — 이미 새 분류인 자료는 건드리지 않는다.
    const recategorized = [];
    for (const p of posts) {
      if (SAFETY_CATEGORIES.includes(p.cat)) continue;
      const to = LEGACY_POST_CAT[p.id] || LEGACY_CAT_FALLBACK[p.cat] || null;
      if (!to || !SAFETY_CATEGORIES.includes(to) || to === p.cat) continue;
      await db.updatePostCategory(p.id, to, now);
      recategorized.push(`${p.id}:${p.cat}→${to}`);
    }

    // 2) 실무 기본 자료 보충 (같은 id 가 이미 있으면 그대로 둔다).
    const inserted = [];
    const defaultIds = new Set(SAFETY_DEFAULTS.map(d => d.id));
    for (const d of SAFETY_DEFAULTS) {
      if (existing.has(d.id)) continue;
      const related = Array.isArray(d.related)
        ? d.related.filter(id => existing.has(id) || defaultIds.has(id)) : [];
      await db.insertPost({
        id: d.id, kind: 'safety', cat: d.cat, title: d.title, summary: d.summary || '', body: d.body,
        author_id: authorId, publish_state: 'published', pinned: d.pinned ? 1 : 0,
        work_status: null, tone: null, place: null, occurred_at: null, period: null,
        tags_json: JSON.stringify(d.tags || []), table_json: null, gantt_json: null,
        related_json: JSON.stringify(related), views: 0, published_at: d.date,
        created_at: now, updated_at: now, created_by: null, updated_by: null
      });
      inserted.push(d.id);
      // 3) 기본 첨부(체크리스트 CSV) — 실패해도 글·다른 자료 등록은 막지 않는다.
      for (const f of (d.attachments || [])) {
        try {
          const buf = Buffer.from('\uFEFF' + String(f.content || ''), 'utf8');
          const stored = await storeSeedAttachmentFile(f.ext || 'txt', f.mime || 'text/plain', buf);
          const aid = await db.insertAttachment({
            post_id: d.id, filename: f.filename, stored_name: stored.storedName,
            ext: f.ext || '', mime: f.mime || null, size_bytes: buf.length, size_label: formatSize(buf.length),
            is_demo: 0, uploaded_by: null, created_at: now
          });
          if (!stored.r2Key && db.kind() === 'pg') await db.putAttachmentBlob(aid, buf);
        } catch (e) {
          console.error('[safety-seed] 기본 첨부 저장 실패:', d.id, f.filename, e && e.message);
        }
      }
    }

    await db.setSetting(SAFETY_SEED_KEY, '1', now);
    if (inserted.length || recategorized.length) {
      await db.insertAudit({
        user_id: null, login_id: null, action: 'safety.seed', target: inserted.join(',') || recategorized.map(x => x.split(':')[0]).join(','),
        detail: { inserted, recategorized, source: 'ensureSafetyLibrary' }, ip: null, created_at: now
      });
    }
    return { inserted, recategorized };
  });
  if (result.inserted.length || result.recategorized.length) {
    console.log(`[server] 안전자료실 기본 준비: 기본 자료 ${result.inserted.length}건 보충(${result.inserted.join(', ') || '-'}) · 분류 정리 ${result.recategorized.length}건`);
  }
  return result;
}
/* ---------------------------------------------- 안전자료실(#/safety) KOSHA 공식 자료 v28 */
// v27 과 별개 플래그(app_settings key=safety_library_kosha_v1)로 1회만 실행한다.
// KOSHA 공식 자료 3건(f18~f20)을 추가하며, 이미 같은 ID의 자료가 있으면 건너뛴다.
async function ensureSafetyLibraryKosha() {
  if (process.env.ENSURE_SAFETY_SEED === 'false') return { skipped: true };
  const mark = await db.getSetting(SAFETY_KOSHA_KEY);
  if (mark && String(mark.value || '') === '1') return { skipped: true };
  const now = nowIso();
  const result = await db.tx(async () => {
    const posts = (await db.listPosts({ kind: 'safety', includeDrafts: true })).items;
    const existing = new Set(posts.map(p => String(p.id)));
    const members = await db.listMembers();
    const authorId = members.some(m => m.id === 'm3') ? 'm3' : ((members[0] && members[0].id) || 'm3');
    const koshaIds = new Set(SAFETY_KOSHA_DEFAULTS.map(d => d.id));
    const inserted = [];
    for (const d of SAFETY_KOSHA_DEFAULTS) {
      if (existing.has(d.id)) continue;
      const related = Array.isArray(d.related)
        ? d.related.filter(id => existing.has(id) || koshaIds.has(id)) : [];
      await db.insertPost({
        id: d.id, kind: 'safety', cat: d.cat, title: d.title, summary: d.summary || '', body: d.body,
        author_id: authorId, publish_state: 'published', pinned: d.pinned ? 1 : 0,
        work_status: null, tone: null, place: null, occurred_at: null, period: null,
        tags_json: JSON.stringify(d.tags || []), table_json: null, gantt_json: null,
        related_json: JSON.stringify(related), views: 0, published_at: d.date,
        created_at: now, updated_at: now, created_by: null, updated_by: null
      });
      inserted.push(d.id);
    }
    await db.setSetting(SAFETY_KOSHA_KEY, '1', now);
    if (inserted.length) {
      await db.insertAudit({
        user_id: null, login_id: null, action: 'safety.kosha', target: inserted.join(','),
        detail: { inserted, source: 'ensureSafetyLibraryKosha' }, ip: null, created_at: now
      });
    }
    return { inserted };
  });
  if (result.inserted.length) {
    console.log(`[server] 안전자료실 KOSHA 공식 자료 ${result.inserted.length}건 보충(${result.inserted.join(', ')})`);
  }
  return result;
}
// 기본 자료의 체크리스트 파일을 업로드와 같은 저장소에 넣는다(R2 → 표시자 / PostgreSQL → BYTEA / SQLite → uploads/).
async function storeSeedAttachmentFile(ext, mime, buf) {
  if (r2.isEnabled()) {
    const key = r2.newObjectKey(ext);
    await r2.putObject(key, buf, mime || 'application/octet-stream');
    return { storedName: r2.markerFor(key), r2Key: key };
  }
  if (db.kind() === 'pg') return { storedName: null, r2Key: null };
  const name = crypto.randomBytes(12).toString('hex') + '.' + ext;
  fs.mkdirSync(UPLOAD_DIR, { recursive: true });
  fs.writeFileSync(path.join(UPLOAD_DIR, name), buf);
  return { storedName: name, r2Key: null };
}

const app = express();
app.disable('x-powered-by');
if (process.env.TRUST_PROXY === 'true') app.set('trust proxy', 1); // [운영] 리버스 프록시·클라우드 뒤라면 true

app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'same-origin');
  next();
});
app.use(express.json({ limit: '1mb' }));

// 큰 API 응답(처음 받는 자료·긴 목록)은 압축해 보낸다. 4KB 보다 작으면 그대로 보내는 편이 빠르다.
app.use('/api', (req, res, next) => {
  if (!/\bgzip\b/.test(String(req.headers['accept-encoding'] || ''))) return next();
  const plain = res.json.bind(res);
  res.json = body => {
    const text = JSON.stringify(body);
    if (typeof text !== 'string' || text.length < 4096) return plain(body);
    zlib.gzip(text, (e, buf) => {
      if (res.headersSent) return;
      if (e) return plain(body);
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Content-Encoding', 'gzip');
      res.vary('Accept-Encoding');
      res.send(buf);
    });
    return res;
  };
  next();
});

/* --------------------------------------------------------------- helpers */
const nowIso = () => new Date().toISOString();
function kstDate(d = new Date()) {
  return new Date(d.getTime() + 9 * 3600 * 1000).toISOString().slice(0, 10);
}
function kstShort(iso) {
  // 화면 표시용 "MM/DD HH:MM" (한국시간). 올해가 아닌 기록은 헷갈리지 않게 "YYYY.MM.DD HH:MM" 로 연도까지 쓴다.
  const t = new Date(new Date(iso).getTime() + 9 * 3600 * 1000);
  const p = v => String(v).padStart(2, '0');
  const y = t.getUTCFullYear(), day = `${p(t.getUTCMonth() + 1)}/${p(t.getUTCDate())}`;
  return `${!y || String(y) === kstDate().slice(0, 4) ? day : `${y}.${day.replace('/', '.')}`} ${p(t.getUTCHours())}:${p(t.getUTCMinutes())}`;
}
// 요청한 User-Agent 로 기기 구분 라벨을 만든다 (예: 모바일 · Android, PC · Windows).
function detectDeviceLabel(ua) {
  const s = String(ua || '');
  let type = 'PC';
  let os = '';
  if (/iPad|Tablet|PlayBook|Silk/i.test(s) || (/Android/i.test(s) && !/Mobile/i.test(s))) type = '태블릿';
  else if (/iPhone|iPod|Android.*Mobile|Windows Phone|Mobi/i.test(s)) type = '모바일';
  if (/Android/i.test(s)) os = 'Android';
  else if (/iPhone|iPad|iPod/i.test(s)) os = 'iOS';
  else if (/Windows/i.test(s)) os = 'Windows';
  else if (/Mac OS X|Macintosh/i.test(s)) os = 'Mac';
  else if (/CrOS/i.test(s)) os = 'ChromeOS';
  else if (/Linux/i.test(s)) os = 'Linux';
  return os ? `${type} · ${os}` : type;
}
// 클라이언트가 보낸 라벨이 안전한 짧은 문자열이면 쓰고, 아니면 UA 로 자동 판별한다.
function normalizeDeviceLabel(raw, req) {
  const s = String(raw == null ? '' : raw).trim().replace(/\s+/g, ' ');
  if (s && s.length <= 40 && /^[\w가-힣·.\-()+ ]+$/.test(s)) return s;
  return detectDeviceLabel(req.headers && req.headers['user-agent']);
}
function liveCommentView(c, user) {
  const own = !!user && Number(c.authorId) === Number(user.id);
  return {
    ...c,
    authorRoleLabel: ROLE_LABEL[c.authorRole] || c.authorRole,
    timeLabel: kstShort(c.createdAt),
    mine: own,
    canDelete: own || isAdmin(user)
  };
}
function inspectionView(r, user) {
  return {
    ...r,
    authorRoleLabel: ROLE_LABEL[r.authorRole] || r.authorRole,
    timeLabel: kstShort(r.createdAt),
    beforeUrl: r.beforeAttachmentId ? `/api/attachments/${r.beforeAttachmentId}/view` : null,
    afterUrl: r.afterAttachmentId ? `/api/attachments/${r.afterAttachmentId}/view` : null,
    mine: !!user && Number(r.authorId) === Number(user.id)
  };
}
function issueView(r, user) {
  return {
    ...r,
    authorRoleLabel: ROLE_LABEL[r.authorRole] || r.authorRole,
    statusLabel: ISSUE_STATUS_LABEL[r.status] || r.status,
    timeLabel: kstShort(r.createdAt),
    updatedLabel: kstShort(r.updatedAt || r.createdAt),
    resolvedLabel: r.resolvedAt ? kstShort(r.resolvedAt) : null,
    photoUrl: r.photoAttachmentId ? `/api/attachments/${r.photoAttachmentId}/view` : null,
    mine: !!user && Number(r.authorId) === Number(user.id)
  };
}
function handoverView(r, user) {
  const mine = !!user && Number(r.authorId) === Number(user.id);
  return {
    ...r,
    timeLabel: kstShort(r.createdAt),
    acked: !!r.ackAt,
    ackLabel: r.ackAt ? kstShort(r.ackAt) : null,
    mine,
    canAck: !r.ackAt && !mine
  };
}
function noticeReadUserView(r) {
  return {
    userId: Number(r.userId), loginId: r.loginId, sabun: r.sabun, name: r.name,
    team: r.team || '', part: r.part || '', shift: r.shift || '', position: r.position || '',
    role: r.role, roleLabel: ROLE_LABEL[r.role] || r.role,
    readAt: r.readAt || null, readLabel: r.readAt ? kstShort(r.readAt) : null
  };
}
function feedbackView(r) {
  return {
    ...r,
    statusLabel: FEEDBACK_STATUS_LABEL[r.status] || r.status,
    timeLabel: kstShort(r.createdAt),
    resolvedLabel: r.resolvedAt ? kstShort(r.resolvedAt) : null
  };
}
/* ---------- 모바일 TBM 뷰 ---------- */
function tbmView(s) {
  return {
    id: Number(s.id), title: s.title, tbmDate: s.tbmDate, zone: s.zone,
    workContent: s.workContent, hazards: s.hazards, safetyMeasures: s.safetyMeasures,
    createdBy: s.createdBy, createdByName: s.createdByName,
    status: s.status, statusLabel: TBM_STATUS_LABEL[s.status] || s.status, closed: s.status === 'closed',
    createdAt: s.createdAt, createdLabel: kstShort(s.createdAt),
    shareCode: s.shareCode || '', allowGuestSign: s.allowGuestSign !== false,
    // v34 — 공식 양식 별첨3-8 TBM 회의록 · 별첨3-7 활동 현황
    activityStart: s.activityStart || '', activityEnd: s.activityEnd || '',
    targetPost: s.targetPost || '', cycle: s.cycle || '',
    bizTeam: s.bizTeam || '', bizGroup: s.bizGroup || '', bizDept: s.bizDept || '',
    hostOrg: s.hostOrg || '', hostPosition: s.hostPosition || '', hostName: s.hostName || '',
    focusHazard: s.focusHazard || '', focusMeasure: s.focusMeasure || '',
    preCheckNote: s.preCheckNote || '', postResultNote: s.postResultNote || '',
    absenteeNote: s.absenteeNote || '', dailyChecks: parseDailyChecksJson(s.dailyChecksJson),
    photo1AttachmentId: s.photo1AttachmentId == null ? null : Number(s.photo1AttachmentId),
    photo2AttachmentId: s.photo2AttachmentId == null ? null : Number(s.photo2AttachmentId),
    photo1Url: s.photo1AttachmentId ? `/api/attachments/${s.photo1AttachmentId}/view` : null,
    photo2Url: s.photo2AttachmentId ? `/api/attachments/${s.photo2AttachmentId}/view` : null,
    hasRecord: tbmHasRecord(s)
  };
}
function tbmGuestView(r) {
  return {
    id: Number(r.id), teamName: r.teamName || '', empNo: r.empNo || '', name: r.name || '',
    signedAt: r.signedAt || null, signedLabel: r.signedAt ? kstShort(r.signedAt) : null,
    signatureData: r.signatureData || null
  };
}
// 공개(비로그인) TBM — 관리자 개인정보·초대자 명단은 절대 넣지 않는다.
function tbmPublicView(s, guestCount) {
  return {
    title: s.title, tbmDate: s.tbmDate, zone: s.zone,
    workContent: s.workContent, hazards: s.hazards, safetyMeasures: s.safetyMeasures,
    status: s.status, statusLabel: TBM_STATUS_LABEL[s.status] || s.status, closed: s.status === 'closed',
    allowGuestSign: s.allowGuestSign !== false, guestSignCount: Number(guestCount || 0)
  };
}
function tbmInviteView(r) {
  const signed = !!r.signedAt;
  return {
    userId: Number(r.userId), loginId: r.loginId, sabun: r.sabun, name: r.name,
    team: r.team || '', part: r.part || '', shift: r.shift || '', position: r.position || '',
    role: r.role, roleLabel: ROLE_LABEL[r.role] || r.role,
    signed, signedAt: r.signedAt || null, signedLabel: r.signedAt ? kstShort(r.signedAt) : null,
    signatureData: signed ? (r.signatureData || null) : null
  };
}
// 초대 직원 + 현장(QR·링크) 서명을 합친 진행률
function tbmProgressOf(invites, guests) {
  const list = invites || [], gl = guests || [];
  const inviteTotal = list.length, inviteSigned = list.filter(x => x.signedAt).length;
  const guestCount = gl.length;
  const total = inviteTotal + guestCount, signed = inviteSigned + guestCount;
  return {
    total, signed, unsigned: Math.max(0, inviteTotal - inviteSigned),
    pct: total ? Math.round(signed / total * 100) : 0,
    inviteTotal, inviteSigned, guestCount
  };
}
// 목록 카드용 — 관리자에게는 초대·서명 집계와 내 초대 여부를, 일반 근무자에게는 내 서명 정보만.
function tbmSummaryView(r, opts = {}) {
  const inviteCount = Number(r.inviteCount || 0), signedCount = Number(r.signedCount || 0);
  const guestCount = Number(r.guestCount || 0);
  const totalCount = inviteCount + guestCount, signedTotal = signedCount + guestCount;
  const base = {
    id: Number(r.id), title: r.title, tbmDate: r.tbmDate, zone: r.zone,
    status: r.status, statusLabel: TBM_STATUS_LABEL[r.status] || r.status, closed: r.status === 'closed',
    createdByName: r.createdByName, createdAt: r.createdAt, createdLabel: kstShort(r.createdAt),
    shareCode: r.shareCode || '', allowGuestSign: r.allowGuestSign !== false, guestCount,
    activityStart: r.activityStart || '', activityEnd: r.activityEnd || '', targetPost: r.targetPost || '',
    hasRecord: tbmHasRecord(r)
  };
  const my = {
    myInvited: !!r.myInvited, mySigned: !!r.mySigned,
    mySignedAt: r.mySignedAt || null, mySignedLabel: r.mySignedAt ? kstShort(r.mySignedAt) : null,
    canSign: !!(r.myInvited && !r.mySigned && r.status === 'open'),
    pending: !!(r.myInvited && !r.mySigned && r.status === 'open')
  };
  if (!opts.admin) return { ...base, ...my, signedTotal };
  return {
    ...base, ...my,
    inviteCount, signedCount, unsignedCount: Math.max(0, inviteCount - signedCount),
    totalCount, signedTotal, pct: totalCount ? Math.round(signedTotal / totalCount * 100) : 0
  };
}
/* ---------- 현장 페이퍼리스 3종 뷰 (v29) ---------- */
const deptPathOf = u => [u && u.team, u && u.part].map(s => String(s || '').trim()).filter(Boolean).join(' > ');

/* ---------- v33: 위원회 심사표 집계(절사평균) + 21문항 점검표 정리 ---------- */
// 유효 위원(제척 제외) 3명 이상이면 최고점·최하점 위원 1명씩을 빼고 평균(절사평균).
// 2명 이하면 전체 평균임을 methodLabel 로 알린다.
function proposalAggregate(reviews) {
  const all = Array.isArray(reviews) ? reviews : [];
  const valid = all.filter(r => !r.excluded);
  const base = { count: all.length, validCount: valid.length, excludedCount: all.length - valid.length };
  if (!valid.length) {
    return { ...base, method: 'none', methodLabel: '', trimmed: false, dropped: null, scores: null, total: null,
      grade: null, gradeLabel: '', gradeDesc: '', gradeAction: '', gradeRange: '' };
  }
  const trimmed = valid.length >= 3;
  let use = valid;
  let dropped = null;
  if (trimmed) {
    let hi = 0, lo = 0;
    valid.forEach((r, i) => {
      const t = Number(r.total) || 0;
      if (t > (Number(valid[hi].total) || 0)) hi = i;
      if (t < (Number(valid[lo].total) || 0)) lo = i;
    });
    if (hi === lo) { hi = 0; lo = valid.length - 1; }
    dropped = { high: round1(valid[hi].total), low: round1(valid[lo].total) };
    use = valid.filter((_, i) => i !== hi && i !== lo);
  }
  const scores = {};
  for (const c of PROPOSAL_CRITERIA) {
    const vals = use.map(r => Number(r.scores && r.scores[c.key]) || 0);
    scores[c.key] = round1(vals.reduce((a, b) => a + b, 0) / Math.max(1, vals.length));
  }
  const total = round1(PROPOSAL_CRITERIA.reduce((a, c) => a + (scores[c.key] || 0), 0));
  const grade = proposalGradeOf(total);
  const band = PROPOSAL_GRADE_BY_KEY[grade] || null;
  return {
    ...base, method: trimmed ? 'trimmed' : 'average',
    methodLabel: trimmed ? '절사평균 · 최고점·최하점 제외' : '전체 평균 · 유효 위원 2명 이하',
    trimmed, dropped, usedCount: use.length, scores, total, grade,
    gradeLabel: band ? band.label : '', gradeDesc: band ? band.desc : '', gradeAction: band ? band.action : '', gradeRange: band ? band.range : ''
  };
}
function reviewView(r, aggregateGrade) {
  const g = r.excluded ? null : proposalGradeOf(r.total);
  return { ...r, grade: g, gradeLabel: g ? (PROPOSAL_GRADE_BY_KEY[g] ? PROPOSAL_GRADE_BY_KEY[g].label : '') : '' };
}
function parseChecklist(raw) {
  if (!raw) return null;
  let obj = null;
  if (typeof raw === 'string') { try { obj = JSON.parse(raw); } catch (e) { obj = null; } }
  else if (typeof raw === 'object') obj = raw;
  if (!obj) return null;
  const items = Array.isArray(obj.items) ? obj.items : [];
  const normItems = [];
  for (const it of items) {
    if (!it || !RISK_CHECKLIST_BY_NO[it.no]) continue;
    const answer = it.answer === 'ok' || it.answer === 'bad' ? it.answer : '';
    if (!answer) continue;
    normItems.push({
      no: Number(it.no), answer,
      problem: answer === 'bad' ? String(it.problem || '') : '',
      severity: answer === 'bad' && RISK_SEVERITIES.includes(it.severity) ? it.severity : ''
    });
  }
  normItems.sort((a, b) => a.no - b.no);
  const date = typeof obj.date === 'string' && validKstDateStr(obj.date) ? obj.date : '';
  const summary = { ok: 0, bad: 0, unanswered: 0, total: RISK_CHECKLIST.length };
  for (const it of normItems) { if (it.answer === 'ok') summary.ok++; else if (it.answer === 'bad') summary.bad++; }
  summary.unanswered = Math.max(0, summary.total - normItems.length);
  return {
    date, weekday: date ? weekdayKr(date) : (typeof obj.weekday === 'string' ? obj.weekday : ''),
    place: String(obj.place || ''), items: normItems, summary
  };
}
function proposalView(r, user, aggregate) {
  const mine = !!user && Number(r.userId) === Number(user.id);
  const agg = aggregate || null;
  const autoGrade = agg && agg.grade ? agg.grade : null;
  const finalGrade = r.adjustedGrade || autoGrade || '';
  const band = finalGrade ? (PROPOSAL_GRADE_BY_KEY[finalGrade] || null) : null;
  return {
    ...r,
    statusLabel: PROPOSAL_STATUS_LABEL[r.status] || r.status,
    photoUrl: r.photoAttachmentId ? `/api/attachments/${r.photoAttachmentId}/view` : null,
    createdLabel: kstShort(r.createdAt), updatedLabel: kstShort(r.updatedAt || r.createdAt),
    reviewedLabel: r.reviewedAt ? kstShort(r.reviewedAt) : null,
    committee: agg,
    autoGrade, finalGrade, finalGradeLabel: band ? band.label : '', finalGradeDesc: band ? band.desc : '',
    finalLabel: r.finalAt ? kstShort(r.finalAt) : null,
    award: !!r.appliedScope && PROPOSAL_AWARD_SCOPES.includes(r.appliedScope),
    hasFinal: !!r.finalAt,
    mine
  };
}
function riskView(r, user) {
  const mine = !!user && Number(r.userId) === Number(user.id);
  const checklist = parseChecklist(r.checklistJson);
  return {
    ...r,
    levelLabel: RISK_LEVEL_LABEL[r.level] || r.level,
    statusLabel: RISK_STATUS_LABEL[r.status] || r.status,
    photoUrl: r.photoAttachmentId ? `/api/attachments/${r.photoAttachmentId}/view` : null,
    createdLabel: kstShort(r.createdAt), updatedLabel: kstShort(r.updatedAt || r.createdAt),
    actionLabel: r.actionAt ? kstShort(r.actionAt) : null,
    checklist,
    checklistSummary: checklist ? checklist.summary : null,
    mine
  };
}
function keeperView(r, user) {
  const mine = !!user && Number(r.userId) === Number(user.id);
  const counts = { ok: 0, warn: 0, bad: 0 };
  let issues = 0;
  for (const k of KEEPER_ITEMS) {
    const v = r.items && r.items[k];
    if (counts[v] != null) counts[v]++;
    if (v === 'warn' || v === 'bad') issues++;
  }
  const photoUrlOf = id => (id ? `/api/attachments/${id}/view` : null);
  const measures = parseJsonArray(r.measuresJson);
  const proposal = parseJsonObject(r.proposalJson);
  return {
    ...r,
    statusLabel: KEEPER_STATUS_LABEL[r.status] || r.status,
    itemLabels: Object.fromEntries(KEEPER_ITEMS.map(k => [k, KEEPER_ITEM_LABEL[k]])),
    itemStates: Object.fromEntries(KEEPER_ITEMS.map(k => [k, KEEPER_STATE_LABEL[(r.items || {})[k]] || ''])),
    counts, issues,
    photoUrl: r.photoAttachmentId ? `/api/attachments/${r.photoAttachmentId}/view` : null,
    createdLabel: kstShort(r.createdAt), updatedLabel: kstShort(r.updatedAt || r.createdAt),
    confirmedLabel: r.confirmedAt ? kstShort(r.confirmedAt) : null,
    mine,
    sabun: r.sabun || r.authorSabun || '', position: r.position || r.authorPosition || '',
    photoBefore1Url: photoUrlOf(r.photoBefore1), photoBefore2Url: photoUrlOf(r.photoBefore2),
    photoAfter1Url: photoUrlOf(r.photoAfter1), photoAfter2Url: photoUrlOf(r.photoAfter2),
    photoNear1Url: photoUrlOf(r.photoNear1), photoNear2Url: photoUrlOf(r.photoNear2),
    measures, proposal, proposalLinked: !!r.proposalLinked
  };
}
function parsePhotoId(raw) {
  if (raw === undefined || raw === null || raw === '') return { id: null };
  const n = Number(raw);
  if (!Number.isInteger(n) || n <= 0) return { error: '사진 첨부 번호가 올바르지 않습니다.' };
  return { id: n };
}
async function checkPhotoAttachment(id) {
  if (!id) return null;
  const a = await db.getAttachment(id);
  if (!a || a.is_demo) return '첨부된 사진을 찾을 수 없습니다. 다시 올려 주세요.';
  const ext = '.' + String(a.ext || '').toLowerCase().replace(/^\./, '');
  if (!PHOTO_EXT.has(ext)) return '사진 파일(jpg, png, gif, webp, heic)만 첨부할 수 있습니다.';
  return null;
}
// 첨부(사진)의 실제 바이트를 읽어 온다. 우선순위
//   1) R2 저장 레코드(stored_name 이 'r2:' 로 시작) → Cloudflare R2 에서 조회
//   2) PostgreSQL 모드의 기존 레코드 → attachment_blobs(BYTEA)
//   3) 그 밖의 로컬 레코드 → uploads/ 폴더 (R2 도입 전 파일도 그대로 읽힌다)
async function fetchAttachmentBuffer(a) {
  if (!a) return null;
  if (r2.isMarker(a.stored_name)) return await r2.getObject(r2.keyFromMarker(a.stored_name));
  if (db.kind() === 'pg') return (await db.getAttachmentBlob(a.id)) || null;
  if (!a.stored_name) return null;
  const file = path.join(UPLOAD_DIR, path.basename(a.stored_name));
  return fs.existsSync(file) ? fs.readFileSync(file) : null;
}
// 메일 첨부용: 저장소 오류로 메일 전체가 실패하지 않도록 읽기 실패는 null 로 바꾼다.
async function readAttachmentBuffer(a) {
  if (!a) return null;
  try {
    return await fetchAttachmentBuffer(a);
  } catch (e) {
    console.error('[mail] 첨부 읽기 실패:', a && a.id, e && e.message);
    return null;
  }
}
// 현재 첨부 저장소 종류 (health·시작 로그용)
function storageKind() {
  if (r2.isEnabled()) return 'r2';
  return db.kind() === 'pg' ? 'pg-blob' : 'local';
}
/* 받는 메일 주소: 포털 설정(app_settings.report_email) → DEFAULT_REPORT_EMAIL 환경변수 → 기본 주소 순으로 고른다. */
const REPORT_EMAIL_KEY = 'report_email';
async function getReportRecipient() {
  try {
    const row = await db.getSetting(REPORT_EMAIL_KEY);
    const v = row && row.value ? String(row.value).trim() : '';
    if (v && mailer.isValidEmail(v)) return { to: v, source: 'db', updatedAt: row.updatedAt || null };
  } catch (e) {
    console.error('[mail] app_settings 조회 실패:', e && e.message);
  }
  const env = process.env.DEFAULT_REPORT_EMAIL == null ? '' : String(process.env.DEFAULT_REPORT_EMAIL).trim();
  return { to: env || mailer.DEFAULT_REPORT_EMAIL, source: env ? 'env' : 'default', updatedAt: null };
}
async function mailStatusPayload() {
  const r = await getReportRecipient();
  return mailer.status(r.to, r.source);
}
// 응답에 싣는 메일 결과 (키·내부 주소는 노출하지 않는다)
function mailResultView(r) {
  if (!r) return { mailStatus: mailer.STATUS.SKIPPED_USER_OFF };
  return {
    mailStatus: r.status,
    mailTo: r.to || null,
    mailProvider: r.provider || null,
    mailMessage: r.error || null,
    mailSentAt: r.status === mailer.STATUS.SENT ? r.at : null,
    mailAttachmentCount: r.attachmentCount || 0
  };
}
// 저장은 이미 끝난 상태에서 메일만 보낸다. 실패해도 저장 결과는 유지된다.
async function sendReportMail(req, kind, view, photoIds) {
  const recipient = await getReportRecipient();
  try {
    const files = [];
    for (const id of photoIds.filter(Boolean)) {
      const a = await db.getAttachment(id);
      const buf = await readAttachmentBuffer(a);
      if (buf && buf.length) files.push({ filename: a.filename || `photo-${id}.jpg`, buffer: buf });
    }
    const prep = mailer.prepareAttachments(files);
    const mail = kind === 'issue'
      ? mailer.buildIssueMail({ ...view, createdAt: view.createdAt }, prep)
      : mailer.buildInspectionMail({ ...view, createdAt: view.createdAt }, prep);
    // 받는 주소는 저장된 포털 설정(app_settings.report_email)을 따른다.
    const result = await mailer.sendMail({ ...mail, to: recipient.to });
    await audit(req, 'mail.send', `${kind}:${view.id}`, {
      kind, target: result.to, status: result.status, provider: result.provider,
      attachments: result.attachmentCount, dropped: prep.dropped.map(d => d.filename),
      ...(result.error ? { error: String(result.error).slice(0, 300) } : {})
    });
    return result;
  } catch (e) {
    console.error('[mail] 발송 준비 실패:', e && e.message);
    return { status: mailer.STATUS.FAILED, provider: mailer.config(recipient.to).provider, to: recipient.to, error: '메일 발송 준비 중 오류가 발생했습니다.', at: nowIso(), attachmentCount: 0 };
  }
}
function wantsMail(body) {
  const v = body && body.sendMail;
  if (v === undefined || v === null || v === '') return true; // 기본 ON
  if (typeof v === 'boolean') return v;
  const s = String(v).trim().toLowerCase();
  return !(s === 'false' || s === '0' || s === 'off' || s === 'no');
}
function formatSize(bytes) {
  if (bytes >= 1024 * 1024) return (bytes / (1024 * 1024)).toFixed(1).replace(/\.0$/, '') + ' MB';
  if (bytes >= 1024) return Math.round(bytes / 1024) + ' KB';
  return bytes + ' B';
}
function clientIp(req) {
  const ip = req.ip || (req.socket && req.socket.remoteAddress) || '';
  return String(ip).replace(/^::ffff:/, '');
}
function parseCookies(req) {
  const out = {};
  const raw = req.headers.cookie;
  if (!raw) return out;
  for (const part of raw.split(';')) {
    const i = part.indexOf('=');
    if (i < 0) continue;
    out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}
function publicUser(u) {
  const must = u.mustChangePassword !== undefined ? !!u.mustChangePassword : !!Number(u.must_change_password);
  const agreedAt = u.privacyAgreedAt !== undefined ? (u.privacyAgreedAt || null) : (u.privacy_agreed_at || null);
  return {
    id: Number(u.id), loginId: u.login_id, sabun: u.sabun, name: u.name, team: u.team || '',
    part: u.part || '', shift: u.shift || '', position: u.position || '', empStatus: u.emp_status || '', role: u.role, memberId: u.member_id,
    mustChangePassword: must,
    privacyAgreed: !!agreedAt,
    privacyAgreedAt: agreedAt
  };
}
// 관리자 화면용 계정 표현 — 비밀번호 해시는 절대 넣지 않는다.
function adminUserView(r) {
  const now = nowIso();
  const locked = !!(r.locked_until && r.locked_until > now);
  return {
    id: Number(r.id), loginId: r.login_id, sabun: r.sabun, name: r.name,
    team: r.team || '', part: r.part || '', shift: r.shift || '', position: r.position || '',
    role: r.role, active: r.status !== 'disabled' && Number(r.active) !== 0,
    empStatus: r.emp_status || '',
    mustChangePassword: Number(r.must_change_password) === 1,
    locked, failedAttempts: Number(r.failed_attempts || 0),
    lastLoginAt: r.last_login_at || null, lastLoginLabel: r.last_login_at ? kstShort(r.last_login_at) : null,
    createdAt: r.created_at || null, updatedAt: r.updated_at || null
  };
}
function cleanUserField(v, max = 60) {
  return String(v == null ? '' : v).replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
}
const VALID_LOGIN_ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,29}$/;
const MIN_PASSWORD_LEN = 4;
const MAX_PASSWORD_BYTES = 72; // bcrypt 는 72바이트까지만 사용한다
function parseBoolFlag(v) {
  if (v === true || v === 1 || v === '1' || v === 'true' || v === 'on') return true;
  if (v === false || v === 0 || v === '0' || v === 'false' || v === 'off') return false;
  return null;
}
const ROLE_LABEL = { user: '일반', admin: '관리자', superadmin: '최고관리자' };
const isAdmin = u => !!u && (u.role === 'admin' || u.role === 'superadmin');
const isSuper = u => !!u && u.role === 'superadmin';

async function audit(req, action, target, detail, userOverride) {
  const u = userOverride !== undefined ? userOverride : req.user;
  try {
    await db.insertAudit({
      user_id: u ? u.id : null, login_id: u ? (u.login_id || null) : null,
      action, target: target == null ? null : String(target),
      detail: detail == null ? null : detail, ip: clientIp(req), created_at: nowIso()
    });
  } catch (e) {
    console.error('[audit] 기록 실패:', e && e.message);
  }
}

// '이 기기 유지' 세션으로 앱을 새로 열거나 새로고침할 때(GET /api/me) 포털 접속(auth.visit)을 남긴다.
// 폴링·짧은 화면 이동으로 로그가 쌓이지 않도록 같은 사용자의 최근 로그인(auth.login) 또는
// 접속(auth.visit)이 10분 이내에 있으면 건너뛴다 (로그인 직후 10분은 생략, 그 뒤 다시 열면 1건).
const VISIT_COOLDOWN_MS = 10 * 60 * 1000;
async function recordVisit(req) {
  const u = req.user;
  if (!u) return false;
  try {
    const since = new Date(Date.now() - VISIT_COOLDOWN_MS).toISOString();
    if (await db.lastAuthSeenAt(u.id, since)) return false;
    await audit(req, 'auth.visit', u.login_id, null);
    return true;
  } catch (e) {
    console.error('[visit] 기록 실패:', e && e.message);
    return false;
  }
}

async function readLabels(userId) {
  const raw = await db.getReadsForUser(userId);
  const out = {};
  for (const k of Object.keys(raw)) out[k] = kstShort(raw[k]);
  return out;
}

function err(res, status, message, code) {
  return res.status(status).json({ ok: false, error: message, ...(code ? { code } : {}) });
}

/* ------------------------------------------------------- auth middleware */
// 화면 파일·사진·글꼴에는 로그인 정보가 필요 없으므로 API 요청에서만 세션을 찾는다(파일마다 DB를 읽지 않는다).
app.use('/api', async (req, res, next) => {
  try {
    const token = parseCookies(req).gp_sid;
    if (token) {
      const s = await db.findSession(token);
      // 비활성(active=0)으로 바뀐 계정의 기존 세션도 즉시 거부한다.
      if (s && s.expires_at > nowIso() && s.status === 'active' && Number(s.active) !== 0) {
        req.sid = token;
        req.user = {
          id: s.user_id, login_id: s.login_id, sabun: s.sabun, name: s.name,
          team: s.team, part: s.part || '', shift: s.shift || '', position: s.position, role: s.role,
          member_id: s.member_id, must_change_password: s.must_change_password,
          privacy_agreed_at: s.privacy_agreed_at || null
        };
      }
    }
    next();
  } catch (e) { next(e); }
});

function requireAuth(req, res, next) {
  if (!req.user) return err(res, 401, '로그인이 필요합니다. 다시 로그인해 주세요.', 'UNAUTHENTICATED');
  next();
}
async function requireAdmin(req, res, next) {
  if (!req.user) return err(res, 401, '로그인이 필요합니다. 다시 로그인해 주세요.', 'UNAUTHENTICATED');
  if (!isAdmin(req.user)) {
    await audit(req, 'access.denied', `${req.method} ${req.originalUrl}`, '권한 없는 쓰기 요청');
    return err(res, 403, '권한이 없습니다. 관리자만 할 수 있는 작업입니다.', 'FORBIDDEN');
  }
  next();
}

/* ---------------------------------------------------------- health (공개) */
// 클라우드 호스팅의 상태 확인용. 로그인 없이 "서버가 살아 있는지"만 알려준다.
app.get('/api/health', async (req, res) => {
  try {
    await db.get('SELECT 1 AS ok');
    res.json({ ok: true, mode: db.kind(), storage: storageKind(), time: nowIso() });
  } catch (e) {
    res.status(503).json({ ok: false, mode: db.kind(), error: 'DB 연결 실패' });
  }
});

/* ------------------------------------------------------------ login/logout */
app.post('/api/login', async (req, res) => {
  const { id, pw, keep } = req.body || {};
  const loginId = String(id || '').trim();
  const password = String(pw || '');
  if (!loginId || !password) return err(res, 400, '아이디와 비밀번호를 모두 입력해 주세요.', 'EMPTY_CREDENTIALS');

  const u = await db.findUserByLoginId(loginId);
  if (!u) {
    await audit(req, 'auth.login_failed', loginId, '없는 계정', null);
    return err(res, 401, '아이디 또는 비밀번호가 올바르지 않습니다.', 'BAD_CREDENTIALS');
  }
  if (u.status === 'disabled' || Number(u.active) === 0) {
    await audit(req, 'auth.login_failed', loginId, '비활성 계정', { id: u.id, login_id: u.login_id });
    return err(res, 403, '비활성화된 계정입니다. 관리자에게 문의해 주세요.', 'ACCOUNT_DISABLED');
  }
  const now = new Date();
  let attempts = u.failed_attempts || 0;
  if (u.locked_until) {
    const until = new Date(u.locked_until);
    if (until > now) {
      const min = Math.max(1, Math.ceil((until - now) / 60000));
      await audit(req, 'auth.login_blocked', loginId, `잠금 중 (${min}분 남음)`, { id: u.id, login_id: u.login_id });
      return err(res, 423, `비밀번호를 ${MAX_FAILED_LOGINS}회 잘못 입력하여 계정이 잠겼습니다. 약 ${min}분 후에 다시 시도해 주세요.`, 'ACCOUNT_LOCKED');
    }
    attempts = 0; // 잠금 해제 시간이 지났으면 처음부터 다시
  }

  const ok = bcrypt.compareSync(password, u.password_hash);
  if (!ok) {
    attempts += 1;
    if (attempts >= MAX_FAILED_LOGINS) {
      const lockedUntil = new Date(now.getTime() + LOCK_MINUTES * 60000).toISOString();
      await db.recordLoginFailure(u.id, attempts, lockedUntil);
      await audit(req, 'auth.login_locked', u.login_id, `비밀번호 ${MAX_FAILED_LOGINS}회 오류 → ${LOCK_MINUTES}분 잠금`, { id: u.id, login_id: u.login_id });
      return res.status(423).json({
        ok: false, code: 'ACCOUNT_LOCKED', lockedUntil,
        error: `비밀번호를 ${MAX_FAILED_LOGINS}회 잘못 입력하여 계정이 잠겼습니다. ${LOCK_MINUTES}분 후에 다시 시도해 주세요.`
      });
    }
    await db.recordLoginFailure(u.id, attempts, null);
    await audit(req, 'auth.login_failed', u.login_id, `비밀번호 오류 (${attempts}/${MAX_FAILED_LOGINS})`, { id: u.id, login_id: u.login_id });
    const left = MAX_FAILED_LOGINS - attempts;
    return res.status(401).json({
      ok: false, code: 'BAD_CREDENTIALS', attemptsLeft: left,
      error: `아이디 또는 비밀번호가 올바르지 않습니다. ${left}회 더 잘못 입력하면 계정이 잠깁니다.`
    });
  }

  // 성공: 잠금·실패 횟수 초기화, 서버 세션 생성
  await db.recordLoginSuccess(u.id, now.toISOString());
  await db.deleteExpiredSessions(now.toISOString());
  const token = crypto.randomBytes(32).toString('hex');
  const ms = keep ? KEEP_DAYS * 86400000 : SESSION_HOURS * 3600000;
  const expires = new Date(now.getTime() + ms).toISOString();
  await db.insertSession({
    token, user_id: u.id, created_at: now.toISOString(), expires_at: expires,
    ip: clientIp(req), user_agent: String(req.headers['user-agent'] || '').slice(0, 200)
  });
  res.cookie('gp_sid', token, {
    httpOnly: true, sameSite: 'lax', secure: COOKIE_SECURE, path: '/',
    ...(keep ? { maxAge: ms } : {})
  });
  await audit(req, 'auth.login', u.login_id, keep ? '로그인 유지' : '세션 쿠키', { id: u.id, login_id: u.login_id });
  res.json({ ok: true, user: publicUser(u), reads: await readLabels(u.id) });
});

app.post('/api/logout', async (req, res) => {
  if (req.sid) await db.deleteSession(req.sid);
  if (req.user) await audit(req, 'auth.logout', req.user.login_id, null);
  res.clearCookie('gp_sid', { httpOnly: true, sameSite: 'lax', secure: COOKIE_SECURE, path: '/' });
  res.json({ ok: true });
});

app.get('/api/me', requireAuth, async (req, res) => {
  await recordVisit(req);
  res.json({ ok: true, user: publicUser(req.user), reads: await readLabels(req.user.id) });
});

/* ------------------------------------------------------------- bootstrap */
let STATIC_DEMO = null;
function staticDemo() {
  if (!STATIC_DEMO) {
    const d = JSON.parse(fs.readFileSync(SEED_FILE, 'utf8'));
    STATIC_DEMO = { ACCESS_MIX: d.ACCESS_MIX, WEEK_PATROL: d.WEEK_PATROL, SCHEDULE: d.SCHEDULE, NOTIFS: d.NOTIFS };
  }
  return STATIC_DEMO;
}

app.get('/api/bootstrap', requireAuth, async (req, res) => {
  const posts = (await db.listPosts({ includeDrafts: isAdmin(req.user) })).items;
  const d = staticDemo();
  // 공지 카드의 '읽음 N / 전체 M명' — 전체 M명은 활성 계정 수(관리자 포함).
  const totalUsers = await db.countActiveUsers();
  const noticeStats = {};
  for (const p of posts) if (p.kind === 'notice') noticeStats[p.id] = { read: 0, total: totalUsers };
  for (const r of await db.noticeReadCounts()) {
    if (noticeStats[r.notice_id]) noticeStats[r.notice_id].read = Number(r.n || 0);
  }
  res.json({
    ok: true,
    user: publicUser(req.user),
    reads: await readLabels(req.user.id),
    noticeStats,
    tbmPending: await db.countTbmPending(req.user.id),
    work: await db.workSummary(req.user.id),
    inbox: await inboxBrief(req.user),
    posts,
    members: await db.listMembers(),
    gates: await db.listGates(),
    patrol: await db.getPatrolSummary(),
    shifts: await buildShifts(0),
    issues: (await db.listIssues()).map(r => issueView(r, req.user)),
    patrolInspections: (await db.listInspections(100)).map(r => inspectionView(r, req.user)),
    accessMix: d.ACCESS_MIX,
    weekPatrol: d.WEEK_PATROL,
    schedule: d.SCHEDULE,
    notifs: d.NOTIFS,
    config: CFG
  });
});

/* ------------------------------------------------------------------ posts */
app.get('/api/posts', requireAuth, async (req, res) => {
  const kind = req.query.kind ? String(req.query.kind) : '';
  if (kind && !KINDS.includes(kind)) return err(res, 400, '알 수 없는 카테고리입니다.', 'BAD_KIND');
  const page = Math.max(1, Number(req.query.page || 1) || 1);
  const per = Math.min(100, Math.max(1, Number(req.query.per || req.query.size || 10) || 10));
  const sort = ['latest', 'views', 'title'].includes(req.query.sort) ? req.query.sort : 'latest';
  const result = await db.listPosts({
    kind: kind || undefined, cat: req.query.cat ? String(req.query.cat) : undefined,
    q: req.query.q ? String(req.query.q) : undefined, pin: req.query.pin === '1' || req.query.pin === 'true',
    page, per, sort, includeDrafts: isAdmin(req.user)
  });
  res.json({ ok: true, ...result });
});

app.get('/api/posts/:id', requireAuth, async (req, res) => {
  const post = await db.getPost(req.params.id);
  if (!post) return err(res, 404, '문서를 찾을 수 없습니다.', 'NOT_FOUND');
  if (post.postState === 'draft' && !isAdmin(req.user)) return err(res, 404, '문서를 찾을 수 없습니다.', 'NOT_FOUND');
  await db.incrementViews(post.id);
  post.views += 1;
  res.json({ ok: true, post });
});

function parseTags(v) {
  if (Array.isArray(v)) return v.map(s => String(s).trim()).filter(Boolean).slice(0, 20);
  if (typeof v === 'string') return v.split(',').map(s => s.trim()).filter(Boolean).slice(0, 20);
  return [];
}
function deriveSummary(body, summary) {
  if (summary && String(summary).trim()) return String(summary).trim().slice(0, 300);
  return String(body || '').replace(/[#>*|`\-]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120);
}
function validDate(s) { return typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : null; }

function postFieldsFromBody(body, user, existing) {
  const kind = existing ? existing.kind : String(body.kind || '');
  if (!existing && !KINDS.includes(kind)) return { error: '카테고리(kind)가 올바르지 않습니다.' };
  const title = String(body.title || '').trim();
  if (!title) return { error: '제목을 입력해 주세요.' };
  if (title.length > 200) return { error: '제목은 200자 이하로 입력해 주세요.' };
  const bodyText = String(body.body || '').trim();
  if (!bodyText) return { error: '본문을 입력해 주세요.' };
  const publishState = ['draft', 'published'].includes(body.publishState || body.state) ? (body.publishState || body.state) : (existing ? existing.postState : 'published');
  const tags = body.tags !== undefined ? parseTags(body.tags) : (existing ? existing.tags : []);
  const related = Array.isArray(body.related) ? body.related.map(String).slice(0, 20) : (existing ? existing.related : []);
  const now = nowIso();
  return {
    fields: {
      kind,
      cat: String(body.cat || (existing ? existing.cat : '일반')).trim().slice(0, 40) || '일반',
      title, summary: deriveSummary(bodyText, body.summary !== undefined ? body.summary : (existing ? existing.summary : '')),
      body: bodyText, author_id: existing ? existing.author : (user.member_id || user.id),
      publish_state: publishState, pinned: (body.pinned !== undefined ? !!body.pinned : (existing ? existing.pinned : false)) ? 1 : 0,
      work_status: body.status !== undefined ? (body.status || null) : (existing ? (existing.status || null) : null),
      tone: body.tone !== undefined ? (body.tone || null) : (existing ? (existing.state || null) : null),
      place: body.place !== undefined ? (body.place || null) : (existing ? (existing.place || null) : null),
      occurred_at: body.at !== undefined ? (body.at || null) : (existing ? (existing.at || null) : null),
      period: body.period !== undefined ? (body.period || null) : (existing ? (existing.period || null) : null),
      tags_json: JSON.stringify(tags),
      table_json: body.table ? JSON.stringify(body.table) : (existing && existing.table ? JSON.stringify(existing.table) : null),
      gantt_json: body.gantt ? JSON.stringify(body.gantt) : (existing && existing.gantt ? JSON.stringify(existing.gantt) : null),
      related_json: JSON.stringify(related),
      views: existing ? existing.views : 0,
      published_at: validDate(body.date) || (existing ? existing.date : kstDate()),
      created_at: existing ? existing.createdAt : now,
      updated_at: now,
      created_by: existing ? (existing.createdBy || null) : user.id,
      updated_by: user.id
    },
    attachmentIds: Array.isArray(body.attachments) ? body.attachments.map(Number).filter(Boolean) : []
  };
}

async function linkAttachments(postId, ids) {
  for (const id of ids) await db.linkAttachmentToPost(id, postId);
}

app.post('/api/posts', requireAdmin, async (req, res) => {
  const body = req.body || {};
  const parsed = postFieldsFromBody(body, req.user, null);
  if (parsed.error) return err(res, 400, parsed.error, 'VALIDATION');
  const id = body.id ? String(body.id).trim() : await db.nextPostId(parsed.fields.kind);
  if (!/^[a-z0-9][a-z0-9_-]{0,19}$/i.test(id)) return err(res, 400, '문서 번호가 올바르지 않습니다.', 'VALIDATION');
  if (await db.getPost(id)) return err(res, 409, '이미 같은 문서 번호가 있습니다.', 'DUPLICATE_ID');
  await db.insertPost({ ...parsed.fields, id });
  await linkAttachments(id, parsed.attachmentIds);
  await audit(req, 'post.create', id, { title: parsed.fields.title, kind: parsed.fields.kind, state: parsed.fields.publish_state });
  if (parsed.fields.publish_state === 'published') await notifyNewNotice(req, id, parsed.fields);
  res.status(201).json({ ok: true, post: await db.getPost(id) });
});

app.put('/api/posts/:id', requireAdmin, async (req, res) => {
  const existing = await db.getPost(req.params.id);
  if (!existing) return err(res, 404, '문서를 찾을 수 없습니다.', 'NOT_FOUND');
  const parsed = postFieldsFromBody(req.body || {}, req.user, existing);
  if (parsed.error) return err(res, 400, parsed.error, 'VALIDATION');
  await db.updatePost(existing.id, parsed.fields);
  await linkAttachments(existing.id, parsed.attachmentIds);
  await audit(req, 'post.update', existing.id, { title: parsed.fields.title });
  if (existing.postState === 'draft' && parsed.fields.publish_state === 'published') await notifyNewNotice(req, existing.id, parsed.fields);
  res.json({ ok: true, post: await db.getPost(existing.id) });
});

app.delete('/api/posts/:id', requireAdmin, async (req, res) => {
  const post = await db.getPost(req.params.id);
  if (!post) return err(res, 404, '문서를 찾을 수 없습니다.', 'NOT_FOUND');
  const atts = await db.getAttachmentsForPost(post.id);
  await db.deletePost(post.id);
  for (const a of atts) {
    if (a.stored_name && !a.is_demo) {
      try {
        if (r2.isMarker(a.stored_name)) await r2.deleteObject(r2.keyFromMarker(a.stored_name));
        else fs.unlinkSync(path.join(UPLOAD_DIR, path.basename(a.stored_name)));
      } catch (e) {
        // 이미 없거나 저장소 오류 — 원본 정리가 실패해도 글·기록 삭제는 진행한다.
        console.error('[attachments] 파일 삭제 실패:', a.id, e && e.message);
      }
    }
    await db.deleteAttachment(a.id);
  }
  await audit(req, 'post.delete', post.id, { title: post.title, kind: post.kind, by: req.user.login_id });
  res.json({ ok: true, deleted: post.id });
});

app.post('/api/posts/:id/read', requireAuth, async (req, res) => {
  const post = await db.getPost(req.params.id);
  if (!post) return err(res, 404, '문서를 찾을 수 없습니다.', 'NOT_FOUND');
  if (post.postState === 'draft' && !isAdmin(req.user)) return err(res, 404, '문서를 찾을 수 없습니다.', 'NOT_FOUND');
  const checked = !(req.body && req.body.checked === false);
  if (!checked) {
    await db.deleteRead(post.id, req.user.id);
    await audit(req, 'post.unread', post.id, { title: post.title });
    return res.json({ ok: true, checked: false });
  }
  const at = nowIso();
  await db.upsertRead(post.id, req.user.id, at);
  await audit(req, 'post.read', post.id, { title: post.title });
  res.json({ ok: true, checked: true, readAt: at, readLabel: kstShort(at) });
});

/* ------------------------------------------------- 공지사항 읽음 확인 (notice_reads) */
// 공지 상세를 열면 자동으로 호출된다. 공지사항만 허용, 처음 읽은 시각만 기록한다.
app.post('/api/notices/:id/read', requireAuth, async (req, res) => {
  const post = await db.getPost(req.params.id);
  if (!post || (post.postState === 'draft' && !isAdmin(req.user))) return err(res, 404, '공지를 찾을 수 없습니다.', 'NOT_FOUND');
  if (post.kind !== 'notice') return err(res, 400, '공지사항만 읽음 기록을 남길 수 있습니다.', 'NOT_NOTICE');
  const at = nowIso();
  const first = await db.recordNoticeRead(post.id, req.user.id, at);
  if (first) await audit(req, 'notice.read', post.id, { title: post.title });
  const stat = await db.getNoticeReadStat(post.id);
  res.json({
    ok: true, noticeId: post.id, firstRead: !!first,
    readAt: at, readLabel: kstShort(at), readCount: stat.read, total: stat.total
  });
});

// 관리자 읽음 현황 — 읽은 인원 + 미열람자 명단 (일반 계정 403)
app.get('/api/notices/:id/reads', requireAdmin, async (req, res) => {
  const post = await db.getPost(req.params.id);
  if (!post) return err(res, 404, '공지를 찾을 수 없습니다.', 'NOT_FOUND');
  if (post.kind !== 'notice') return err(res, 400, '공지사항만 읽음 현황을 볼 수 있습니다.', 'NOT_NOTICE');
  const s = await db.getNoticeReadSummary(post.id);
  res.json({
    ok: true,
    notice: { id: post.id, title: post.title, date: post.date },
    total: s.total, readCount: s.readers.length, unreadCount: s.unread.length,
    readers: s.readers.map(noticeReadUserView), unread: s.unread.map(noticeReadUserView)
  });
});

// 관리자 읽음 현황 CSV — 활성 계정 전체를 읽음/미열람으로 표시(엑셀 UTF-8 BOM)
app.get('/api/notices/:id/reads.csv', requireAdmin, async (req, res) => {
  const post = await db.getPost(req.params.id);
  if (!post) return err(res, 404, '공지를 찾을 수 없습니다.', 'NOT_FOUND');
  if (post.kind !== 'notice') return err(res, 400, '공지사항만 읽음 현황을 내려받을 수 있습니다.', 'NOT_NOTICE');
  const s = await db.getNoticeReadSummary(post.id);
  const header = ['이름', '사번', '아이디', '소속', '근무조', '읽음여부', '읽은시각'];
  const lines = [header.join(',')];
  const row = (u, read) => [u.name, u.sabun, u.loginId, u.team, u.shift || u.part, read ? '읽음' : '미열람', read ? kstFull(read) : ''].map(csvCell).join(',');
  for (const u of s.unread) lines.push(row(u, null));
  for (const u of s.readers) lines.push(row(u, u.readAt));
  await audit(req, 'notice.reads_export', post.id, { title: post.title, total: s.total, readCount: s.readers.length, unread: s.unread.length });
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="hs2-notice-${String(post.id).replace(/[^a-z0-9_-]/gi, '')}-reads.csv"`);
  res.setHeader('Cache-Control', 'no-store');
  res.send('\uFEFF' + lines.join('\r\n') + '\r\n');
});

/* ---------------------------------------------------------------- uploads */
function decodeName(name) {
  // 브라우저가 보낸 UTF-8 파일명이 latin1 로 풀리는 경우를 되돌린다.
  try {
    const fixed = Buffer.from(String(name), 'latin1').toString('utf8');
    return /\uFFFD/.test(fixed) ? String(name) : fixed;
  } catch (e) { return String(name); }
}

// R2 모드·PostgreSQL 모드: 메모리에 받아 저장소(R2 또는 BYTEA)에 넣는다.
// SQLite + R2 미설정 모드: uploads/ 폴더에 바로 저장 (기존 동작).
function usesMemoryUpload() {
  return r2.isEnabled() || db.kind() === 'pg';
}
// multer 로 받은 파일을 저장소에 넣는다. R2 가 켜져 있으면 R2 에 먼저 올리고
// attachments.stored_name 에 'r2:<키>' 표시를 돌려준다.
async function storeUploadedFile(file, ext, mime) {
  if (r2.isEnabled()) {
    const key = r2.newObjectKey(ext);
    await r2.putObject(key, file.buffer, mime || 'application/octet-stream');
    return { storedName: r2.markerFor(key), r2Key: key };
  }
  return { storedName: (file.filename) || null, r2Key: null };
}
// attachments 레코드를 만들고, R2 가 아닌 PostgreSQL 모드면 본문을 BYTEA 로 저장한다.
// DB 저장이 실패하면 방금 올린 R2 오브젝트를 정리한다.
async function insertUploadedAttachment(fields, file, stored) {
  let id;
  try {
    id = await db.insertAttachment({ ...fields, stored_name: stored.storedName });
  } catch (e) {
    if (stored.r2Key) {
      try { await r2.deleteObject(stored.r2Key); } catch (e2) { /* 정리 실패는 원래 오류만 남긴다 */ }
    }
    throw e;
  }
  if (!stored.r2Key && db.kind() === 'pg') await db.putAttachmentBlob(id, file.buffer);
  return id;
}
const diskStorage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, UPLOAD_DIR),
  filename: (req, file, cb) => {
    const ext = path.extname(decodeName(file.originalname)).toLowerCase();
    cb(null, crypto.randomBytes(12).toString('hex') + ext);
  }
});
const uploadDisk = multer({
  storage: diskStorage,
  limits: { fileSize: MAX_UPLOAD_BYTES, files: 1 },
  fileFilter: uploadFilter
});
const uploadMemory = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_UPLOAD_BYTES, files: 1 },
  fileFilter: uploadFilter
});
const uploadPhotoDisk = multer({
  storage: diskStorage,
  limits: { fileSize: MAX_UPLOAD_BYTES, files: 1 },
  fileFilter: photoFilter
});
const uploadPhotoMemory = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_UPLOAD_BYTES, files: 1 },
  fileFilter: photoFilter
});
// 직원 계정 일괄 등록(엑셀·CSV): 어느 DB 모드에서도 메모리로 받아 바로 파싱한다.
const uploadImportMemory = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_UPLOAD_BYTES, files: 1 },
  fileFilter: (req, file, cb) => {
    const ext = path.extname(decodeName(file.originalname)).toLowerCase();
    if (!['.xlsx', '.xls', '.csv'].includes(ext)) {
      const e = new Error('엑셀(.xlsx/.xls) 또는 CSV(.csv) 파일만 올릴 수 있습니다.');
      e.code = 'EXT_NOT_ALLOWED';
      return cb(e);
    }
    cb(null, true);
  }
});
function uploadFilter(req, file, cb) {
  const ext = path.extname(decodeName(file.originalname)).toLowerCase();
  if (!ALLOWED_EXT.has(ext)) {
    const e = new Error('허용되지 않는 파일 형식입니다.');
    e.code = 'EXT_NOT_ALLOWED';
    return cb(e);
  }
  cb(null, true);
}
function photoFilter(req, file, cb) {
  const ext = path.extname(decodeName(file.originalname)).toLowerCase();
  if (!PHOTO_EXT.has(ext)) {
    const e = new Error('사진 파일만 올릴 수 있습니다.');
    e.code = 'EXT_NOT_ALLOWED';
    return cb(e);
  }
  cb(null, true);
}

app.post('/api/uploads', requireAdmin, (req, res, next) => {
  const pick = usesMemoryUpload() ? uploadMemory.single('file') : uploadDisk.single('file');
  pick(req, res, (e) => {
    if (e) {
      if (e.code === 'LIMIT_FILE_SIZE') return err(res, 413, `파일은 ${MAX_UPLOAD_MB}MB 이하만 올릴 수 있습니다.`, 'FILE_TOO_LARGE');
      if (e.code === 'EXT_NOT_ALLOWED') {
        const ext = path.extname(decodeName((req.file && req.file.originalname) || '')).toLowerCase();
        return err(res, 400, `허용되지 않는 파일 형식입니다(${ext || '확장자 없음'}). 허용: pdf, hwp, docx, xlsx, pptx, jpg, png, heic, zip 등`, 'EXT_NOT_ALLOWED');
      }
      return err(res, 400, '파일 업로드에 실패했습니다. 다시 시도해 주세요.', 'UPLOAD_ERROR');
    }
    if (!req.file) return err(res, 400, '업로드할 파일이 없습니다.', 'NO_FILE');
    (async () => {
      const filename = decodeName(req.file.originalname);
      const ext = path.extname(filename).toLowerCase().replace(/^\./, '');
      const size = req.file.size || (req.file.buffer ? req.file.buffer.length : 0);
      const mime = req.file.mimetype || null;
      let stored;
      try {
        stored = await storeUploadedFile(req.file, ext, mime);
      } catch (e) {
        console.error('[storage] 파일 저장 실패:', e && e.message);
        return err(res, 502, '파일을 저장소에 올리지 못했습니다. 잠시 후 다시 시도해 주세요.', 'STORAGE_ERROR');
      }
      const id = await insertUploadedAttachment({
        post_id: null, filename,
        ext, mime, size_bytes: size,
        size_label: formatSize(size), is_demo: 0, uploaded_by: req.user.id, created_at: nowIso()
      }, req.file, stored);
      await audit(req, 'upload.create', id, { filename, size });
      res.status(201).json({
        ok: true,
        attachment: { id, filename, ext, size, sizeLabel: formatSize(size), url: `/api/attachments/${id}/download` }
      });
    })().catch(next);
  });
});

// 현장 사진 업로드: 로그인한 누구나(관리자 전용 아님) 이미지 1장을 올리고 attachment id 를 받는다.
// 이후 순회점검·이슈 등록에서 그 id 를 참조한다(저장은 기존 attachments + R2/attachment_blobs/uploads 재활용).
app.post('/api/photos', requireAuth, (req, res, next) => {
  const pick = usesMemoryUpload() ? uploadPhotoMemory.single('file') : uploadPhotoDisk.single('file');
  pick(req, res, (e) => {
    if (e) {
      if (e.code === 'LIMIT_FILE_SIZE') return err(res, 413, `사진은 ${MAX_UPLOAD_MB}MB 이하만 올릴 수 있습니다.`, 'FILE_TOO_LARGE');
      if (e.code === 'EXT_NOT_ALLOWED') return err(res, 400, '사진 파일(jpg, png, gif, webp, heic)만 올릴 수 있습니다.', 'EXT_NOT_ALLOWED');
      return err(res, 400, '사진 업로드에 실패했습니다. 다시 시도해 주세요.', 'UPLOAD_ERROR');
    }
    if (!req.file) return err(res, 400, '업로드할 사진이 없습니다.', 'NO_FILE');
    (async () => {
      const filename = decodeName(req.file.originalname);
      const ext = path.extname(filename).toLowerCase().replace(/^\./, '');
      const size = req.file.size || (req.file.buffer ? req.file.buffer.length : 0);
      const mime = req.file.mimetype || PHOTO_MIME['.' + ext] || 'application/octet-stream';
      let stored;
      try {
        stored = await storeUploadedFile(req.file, ext, mime);
      } catch (e) {
        console.error('[storage] 사진 저장 실패:', e && e.message);
        return err(res, 502, '사진을 저장소에 올리지 못했습니다. 잠시 후 다시 시도해 주세요.', 'STORAGE_ERROR');
      }
      const id = await insertUploadedAttachment({
        post_id: null, filename,
        ext, mime,
        size_bytes: size, size_label: formatSize(size), is_demo: 0, uploaded_by: req.user.id, created_at: nowIso()
      }, req.file, stored);
      await audit(req, 'photo.upload', id, { filename, size });
      res.status(201).json({
        ok: true,
        attachment: { id, filename, ext, size, sizeLabel: formatSize(size), viewUrl: `/api/attachments/${id}/view` }
      });
    })().catch(next);
  });
});

// 사진 미리보기(인라인 표시). 게시글(공지 등)·순회점검·이슈에 붙은 이미지 첨부를
// 인증된 사용자 누구나 브라우저 <img> 로 바로 볼 수 있게 내려준다. 이미지 첨부만 허용.
app.get('/api/attachments/:id/view', requireAuth, async (req, res) => {
  const a = await db.getAttachment(Number(req.params.id));
  if (!a || a.is_demo) return err(res, 404, '사진을 찾을 수 없습니다.', 'NOT_FOUND');
  const ext = '.' + String(a.ext || '').toLowerCase().replace(/^\./, '');
  if (!PHOTO_EXT.has(ext)) return err(res, 400, '사진 첨부만 미리 볼 수 있습니다.', 'NOT_IMAGE');
  // 업로드 당시 MIME 이 비어 있거나 application/octet-stream 이어도 <img> 가 인식하도록
  // 허용 확장자에서 이미지 MIME 을 확정한다.
  res.setHeader('Content-Type', PHOTO_MIME[ext] || 'application/octet-stream');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  const ascii = a.filename.replace(/[^\x20-\x7E]/g, '_').replace(/"/g, '');
  res.setHeader('Content-Disposition', `inline; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(a.filename)}`);
  res.setHeader('Cache-Control', 'private, max-age=3600');
  let buf;
  try {
    buf = await fetchAttachmentBuffer(a);
  } catch (e) {
    console.error('[attachments] 사진 조회 실패:', a.id, e && e.message);
    return err(res, 502, '저장된 사진을 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.', 'STORAGE_ERROR');
  }
  if (!buf) return err(res, 404, '저장된 사진을 찾을 수 없습니다.', 'FILE_MISSING');
  res.setHeader('Content-Length', buf.length);
  return res.end(buf);
});

app.get('/api/attachments/:id/download', requireAuth, async (req, res) => {
  const a = await db.getAttachment(Number(req.params.id));
  if (!a) return err(res, 404, '첨부 파일을 찾을 수 없습니다.', 'NOT_FOUND');
  if (a.is_demo) return err(res, 404, '샘플 데이터의 첨부는 실제 파일이 저장되어 있지 않습니다.', 'DEMO_ATTACHMENT');
  const ascii = a.filename.replace(/[^\x20-\x7E]/g, '_').replace(/"/g, '');
  res.setHeader('Content-Type', 'application/octet-stream');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Disposition', `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(a.filename)}`);

  let buf;
  try {
    buf = await fetchAttachmentBuffer(a);
  } catch (e) {
    console.error('[attachments] 첨부 다운로드 실패:', a.id, e && e.message);
    return err(res, 502, '저장된 파일을 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.', 'STORAGE_ERROR');
  }
  if (!buf) return err(res, 404, '저장된 파일을 찾을 수 없습니다. 관리자에게 문의해 주세요.', 'FILE_MISSING');
  res.setHeader('Content-Length', buf.length);
  return res.end(buf);
});

/* ------------------------------------------------- members / shifts / patrol */
app.get('/api/members', requireAuth, async (req, res) => {
  res.json({ ok: true, members: await db.listMembers() });
});

/* --------------------------------------------------- 조직도 (#/about/org) */
// 활성 계정(비밀번호 해시 제외)을 부서 경로(team / part 또는 `>` 구분 경로) 기준으로 계층 트리화한다.
// 사진의 HS2사업팀 기본 부서 골격은 계정이 없어도 인원 0 으로 내려가고, 계정이 생기면 자동으로 합산된다.
app.get('/api/org', requireAuth, async (req, res) => {
  const users = await db.listUsers({ active: true });
  const d = org.buildOrgTree(users, { selfId: req.user.id });
  res.json({ ok: true, generatedAt: nowIso(), total: d.total, departments: d.departmentCount, tree: d.tree });
});

function addDays(iso, n) {
  const d = new Date(iso + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
async function buildShifts(week) {
  const start = addDays(BASE_MONDAY, week * 7);
  const end = addDays(start, 6);
  const days = Array.from({ length: 7 }, (_, i) => {
    const iso = addDays(start, i);
    const d = new Date(iso + 'T00:00:00Z');
    return { iso, w: '일월화수목금토'[d.getUTCDay()], m: d.getUTCMonth() + 1, d: d.getUTCDate() };
  });
  const rows = await db.getShiftsBetween(start, end);
  const members = (await db.listMembers()).map(m => {
    const codes = days.map(dt => {
      const r = rows.find(x => x.member_id === m.id && x.work_date === dt.iso);
      return r ? r.shift_code : null;
    });
    return { id: m.id, name: m.name, role: m.role, codes };
  });
  const hasData = rows.length > 0;
  const counts = {
    day: days.map((_, i) => members.filter(m => m.codes[i] === '주').length),
    night: days.map((_, i) => members.filter(m => m.codes[i] === '야').length)
  };
  return { week, start, end, hasData, days, members, counts };
}

app.get('/api/shifts', requireAuth, async (req, res) => {
  const week = Math.max(-52, Math.min(52, Number(req.query.week || 0) || 0));
  res.json({ ok: true, ...(await buildShifts(week)) });
});

app.get('/api/patrols', requireAuth, async (req, res) => {
  res.json({ ok: true, ...(await db.getPatrolSummary()) });
});

/* ------------------------------------------------------------------ audit */
app.get('/api/audit', requireAuth, async (req, res) => {
  if (!isSuper(req.user)) return err(res, 403, '권한이 없습니다. 최고관리자만 볼 수 있습니다.', 'FORBIDDEN');
  const limit = Number(req.query.limit || 100) || 100;
  res.json({ ok: true, logs: await db.listAudit(limit) });
});

/* ------------------------------------------- administrator overview & activity */
// 운영 현황 대시보드(#/admin/overview) · 750명 활동 이력 — 관리자 전용(requireAdmin)
const ACTIVITY_CATEGORIES = [
  { key: 'all', label: '전체' },
  { key: 'auth', label: '로그인' },
  { key: 'patrol', label: '순회점검' },
  { key: 'issue', label: '이슈' },
  { key: 'live', label: '실시간 톡' },
  { key: 'post', label: '공지·게시글' },
  { key: 'handover', label: '인수인계' },
  { key: 'feedback', label: '건의함' },
  { key: 'tbm', label: '모바일 TBM' },
  { key: 'proposal', label: '개선제안' },
  { key: 'risk', label: '의견청취' },
  { key: 'keeper', label: '안전지킴이' },
  { key: 'duty', label: '안전보건 일정' },
  { key: 'admin', label: '계정·설정' }
];
const ACTIVITY_CATEGORY_LABEL = Object.fromEntries(ACTIVITY_CATEGORIES.map(c => [c.key, c.label]));
const ACTIVITY_ACTION_LABEL = {
  'auth.login': '로그인', 'auth.visit': '포털 접속', 'auth.logout': '로그아웃', 'auth.login_failed': '로그인 실패',
  'auth.login_locked': '로그인 잠금', 'auth.login_blocked': '잠금 중 로그인 시도',
  'access.denied': '권한 없는 접근',
  'post.create': '공지·게시글 작성', 'post.update': '공지·게시글 수정', 'post.delete': '공지·게시글 삭제',
  'post.read': '공지 확인', 'post.unread': '공지 확인 해제',
  'upload.create': '파일 업로드', 'photo.upload': '사진 업로드',
  'patrol.create': '순회점검 기록', 'issue.create': '이슈 등록', 'issue.status': '이슈 상태 변경',
  'patrol.export': '순회점검 엑셀 받기', 'issue.export': '이슈 엑셀 받기',
  'notice.read': '공지 읽음', 'notice.reads_export': '공지 읽음 현황 엑셀',
  'handover.create': '교대 인수인계 작성', 'handover.ack': '교대 인수인계 확인',
  'feedback.create': '포털 오류·건의 접수', 'feedback.status': '건의 처리 상태 변경',
  'tbm.create': '모바일 TBM 개설', 'tbm.sign': 'TBM 자필 서명',
  'tbm.status': 'TBM 마감 상태 변경', 'tbm.export': 'TBM 서명부 엑셀',
  'tbm.guest_sign': 'TBM 현장(QR) 자필 서명', 'tbm.guest_toggle': 'TBM 외부 서명 허용 설정',
  'report.export': '보고서 CSV 내보내기', 'report.monthly': '월간 보고서 워드 받기',
  'proposal.create': '개선제안 작성', 'proposal.review': '개선제안 등급 심사', 'proposal.export': '개선제안 엑셀 받기',
  'proposal.review_save': '위원회 심사표 저장', 'proposal.review_delete': '위원회 심사표 삭제', 'proposal.final': '최종 심사표 확정',
  'proposal.export_committee': '위원회 심사표 엑셀 받기', 'proposal.export_final': '최종 심사표 엑셀 받기',
  'risk.create': '위험성평가 의견 등록', 'risk.update': '위험성평가 의견 조치', 'risk.export': '의견청취 엑셀 받기',
  'risk.export_checklist': '위험요인 조사표(21문항) 엑셀 받기',
  'keeper.create': '활동보고서 제출', 'keeper.confirm': '활동보고서 확인', 'keeper.export': '안전지킴이 엑셀 받기',
  'duty.create': '안전보건 일정 추가', 'duty.update': '안전보건 일정 수정', 'duty.delete': '안전보건 일정 삭제',
  'duty.done': '안전보건 일정 완료 기록', 'duty.undo': '안전보건 일정 완료 취소',
  'duty.import': '안전보건 기본 항목 불러오기', 'duty.export': '안전보건 일정 엑셀 받기',
  'safety.seed': '안전자료실 기본 자료 준비',
  'safety.kosha': '안전자료실 KOSHA 공식 자료 보충',
  'admin.backup': '전체 데이터 백업',
  'auth.privacy_agree': '개인정보 동의',
  'live.comment.create': '실시간 톡 메시지', 'live.comment.delete': '실시간 톡 삭제',
  'mail.send': '자동 메일 발송', 'mail.recipient.update': '받는 이메일 변경', 'mail.test': '테스트 메일',
  'user.bootstrap': '테스트 계정 보충', 'user.password.change': '비밀번호 변경',
  'user.password.change_failed': '비밀번호 변경 실패', 'user.create': '계정 추가',
  'user.import': '계정 일괄 등록', 'user.update': '계정 수정', 'user.reset_password': '비밀번호 초기화'
};
function activityCategory(action) {
  const a = String(action || '');
  if (a.startsWith('auth.')) return 'auth';
  if (a.startsWith('patrol.')) return 'patrol';
  if (a.startsWith('issue.')) return 'issue';
  if (a.startsWith('live.')) return 'live';
  if (a.startsWith('post.') || a.startsWith('upload.') || a.startsWith('photo.') || a.startsWith('notice.')) return 'post';
  if (a.startsWith('handover.')) return 'handover';
  if (a.startsWith('feedback.')) return 'feedback';
  if (a.startsWith('tbm.')) return 'tbm';
  if (a.startsWith('proposal.')) return 'proposal';
  if (a.startsWith('risk.')) return 'risk';
  if (a.startsWith('keeper.')) return 'keeper';
  if (a.startsWith('duty.')) return 'duty';
  return 'admin';
}
// 상세(detail) JSON 의 키를 사람이 읽기 쉬운 이름으로 바꿔 한 줄 텍스트로 만든다.
const DETAIL_KEY_LABEL = {
  device: '기기', length: '길이', zone: '구역', before: '점검 전', after: '조치 후', title: '제목', kind: '분류',
  state: '상태', location: '위치', from: '이전', to: '변경', by: '처리자', targetId: '계정 번호', sabun: '사번',
  name: '이름', team: '팀', part: '파트', shift: '근무조', role: '권한', filename: '파일', size: '크기',
  duplicateMode: '중복 처리', created: '신규', updated: '수정', skipped: '건너뜀', invalid: '오류', sheets: '시트',
  dataRows: '데이터 행', unique: '고유 사번', reason: '사유', otherSessionsRevoked: '다른 기기 세션 종료',
  autoPassword: '초기 비밀번호 자동', status: '결과', provider: '발송 방식', attachments: '첨부', dropped: '제외',
  error: '오류', changes: '변경 내용', tempPasswordIsSabun: '사번으로 초기화', moderated: '관리자 삭제', author: '작성자',
  accounts: '계정', source: '출처', fromSource: '이전 출처',
  count: '건수', filter: '필터', agreed: '동의',
  readCount: '읽음', total: '전체', unread: '미열람', handover: '인수인계', feedback: '건의',
  category: '분류', notices: '공지', patrol: '순회점검', issues: '이슈', live: '실시간 톡',
  handovers: '인수인계', feedbacks: '건의함', backups: '백업',
  tbm: 'TBM', date: '날짜', invites: '초대 인원', signed: '서명 완료', guests: '현장 서명',
  allowGuestSign: '외부 서명 허용', name: '성명', empNo: '사번',
  period: '기간', start: '시작일', end: '종료일'
};
DETAIL_KEY_LABEL.grade = '등급';
DETAIL_KEY_LABEL.score = '심사점수';
DETAIL_KEY_LABEL.patrol = '연계 순회점검';
DETAIL_KEY_LABEL.level = '위험수준';
DETAIL_KEY_LABEL.logDate = '활동일';
Object.assign(DETAIL_KEY_LABEL, { doneDate: '실시일', due: '예정일', nextDue: '다음 예정일', cycle: '주기', month: '대상 월', log: '기록 번호' });
function detailToText(d) {
  if (d == null || d === '') return '';
  try {
    const o = JSON.parse(d);
    if (o && typeof o === 'object' && !Array.isArray(o)) {
      return Object.entries(o).map(([k, v]) => `${DETAIL_KEY_LABEL[k] || k}=${v !== null && typeof v === 'object' ? JSON.stringify(v) : v}`).join('; ');
    }
  } catch (e) { /* JSON 이 아니면 원문 그대로 */ }
  return String(d);
}
// 대상(target)도 행위에 맞게 읽기 좋은 이름으로 바꾼다 (예: live.comment.create 의 댓글 번호 → 메시지 #12).
function activityTargetLabel(action, target) {
  const t = target == null ? '' : String(target);
  if (!t) return '';
  const a = String(action || '');
  if (a.startsWith('live.comment.')) return `메시지 #${t}`;
  if (a.startsWith('patrol.')) return `점검 #${t}`;
  if (a.startsWith('issue.')) return `이슈 #${t}`;
  if (a.startsWith('post.')) return `문서 ${t}`;
  if (a.startsWith('notice.')) return `공지 ${t}`;
  if (a.startsWith('handover.')) return `인수인계 #${t}`;
  if (a.startsWith('feedback.')) return `건의 #${t}`;
  if (a.startsWith('tbm.')) return `TBM #${t}`;
  if (a.startsWith('proposal.')) return `개선제안 #${t}`;
  if (a.startsWith('risk.')) return `의견청취 #${t}`;
  if (a.startsWith('keeper.')) return `안전지킴이 #${t}`;
  if (a.startsWith('duty.') && /^\d+$/.test(t)) return `안전보건 일정 #${t}`;
  if (a.startsWith('upload.') || a.startsWith('photo.')) return `첨부 #${t}`;
  if (a === 'user.create' || a === 'user.update' || a === 'user.reset_password') return `계정 ${t}`;
  if (a === 'mail.send' && t.includes(':')) return `${t.split(':')[0] === 'issue' ? '이슈' : '순회점검'} #${t.split(':').slice(1).join(':')}`;
  return t;
}
function kstFull(iso) {
  const d = new Date(iso);
  if (isNaN(d.getTime())) return String(iso || '');
  const t = new Date(d.getTime() + 9 * 3600 * 1000);
  const p = v => String(v).padStart(2, '0');
  return `${t.getUTCFullYear()}-${p(t.getUTCMonth() + 1)}-${p(t.getUTCDate())} ${p(t.getUTCHours())}:${p(t.getUTCMinutes())}:${p(t.getUTCSeconds())}`;
}
// 엑셀(CSV)에 넣을 사진 주소를 절대 URL 로 만든다(클릭하면 바로 열림). 호스트를 알 수 없으면 경로만 둔다.
function absUrl(req, path) {
  const proto = String((req.headers && req.headers['x-forwarded-proto']) || req.protocol || 'https').split(',')[0].trim() || 'https';
  const host = (req.headers && (req.headers['x-forwarded-host'] || req.headers.host)) || '';
  return host ? `${proto}://${host}${path}` : String(path || '');
}
function photoUrlCell(req, id) {
  return id ? absUrl(req, `/api/attachments/${id}/view`) : '';
}
function activityLogView(r) {
  const action = String(r.action || '');
  const cat = activityCategory(action);
  return {
    ...r,
    actionLabel: ACTIVITY_ACTION_LABEL[action] || action,
    category: cat,
    categoryLabel: ACTIVITY_CATEGORY_LABEL[cat] || cat,
    targetLabel: activityTargetLabel(action, r.target),
    detailText: detailToText(r.detail),
    timeLabel: kstShort(r.created_at)
  };
}
// 쿼리 파라미터(q·category·from·to)를 검증해 DB 필터로 바꾼다. from/to 는 한국 시간 날짜(YYYY-MM-DD) 기준.
function activityFilterFromQuery(query) {
  const raw = query || {};
  const q = String(raw.q == null ? '' : raw.q).trim().slice(0, 80);
  const categoryRaw = String(raw.category == null || raw.category === '' ? 'all' : raw.category).trim().toLowerCase();
  if (!ACTIVITY_CATEGORIES.some(c => c.key === categoryRaw)) {
    return { error: '알 수 없는 유형 필터입니다.', code: 'BAD_CATEGORY' };
  }
  const fromRaw = raw.from == null ? '' : String(raw.from).trim();
  const toRaw = raw.to == null ? '' : String(raw.to).trim();
  const validKstDate = s => {
    if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
    const d = new Date(s + 'T00:00:00Z');
    return !isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
  };
  if (fromRaw && !validKstDate(fromRaw)) return { error: '시작일이 올바른 날짜가 아닙니다. YYYY-MM-DD 형식으로 입력해 주세요.', code: 'BAD_DATE' };
  if (toRaw && !validKstDate(toRaw)) return { error: '종료일이 올바른 날짜가 아닙니다. YYYY-MM-DD 형식으로 입력해 주세요.', code: 'BAD_DATE' };
  if (fromRaw && toRaw && fromRaw > toRaw) return { error: '시작일이 종료일보다 늦을 수 없습니다.', code: 'BAD_RANGE' };
  const fromIso = fromRaw ? new Date(fromRaw + 'T00:00:00+09:00').toISOString() : null;
  const toIso = toRaw ? new Date(new Date(toRaw + 'T00:00:00+09:00').getTime() + 86400000).toISOString() : null;
  return { q, category: categoryRaw, from: fromRaw, to: toRaw, fromIso, toIso };
}

/* ------------------------------------------- 보고서 · 통계 (#/reports) 기간 계산 */
function validKstDateStr(s) {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(s + 'T00:00:00Z');
  return !isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}
function kstShiftDate(dateStr, addDays) {
  const d = new Date(dateStr + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + addDays);
  return d.toISOString().slice(0, 10);
}
// range=week(이번 주 월~일) | month(이번 달 1일~말일) | 30d(오늘 포함 최근 30일) 또는 start·end(YYYY-MM-DD, KST).
function reportRangeFromQuery(query, now = new Date()) {
  const raw = query || {};
  const today = kstDate(now);
  const rangeRaw = String(raw.range == null ? '' : raw.range).trim().toLowerCase();
  const startRaw = raw.start == null ? '' : String(raw.start).trim();
  const endRaw = raw.end == null ? '' : String(raw.end).trim();
  const custom = !!(startRaw || endRaw);
  let key, label, from, to;
  if (custom) {
    if (startRaw && !validKstDateStr(startRaw)) return { error: '시작일이 올바른 날짜가 아닙니다. YYYY-MM-DD 형식으로 입력해 주세요.', code: 'BAD_DATE' };
    if (endRaw && !validKstDateStr(endRaw)) return { error: '종료일이 올바른 날짜가 아닙니다. YYYY-MM-DD 형식으로 입력해 주세요.', code: 'BAD_DATE' };
    to = endRaw || today;
    from = startRaw || kstShiftDate(to, -29);
    if (from > to) return { error: '시작일이 종료일보다 늦을 수 없습니다.', code: 'BAD_RANGE' };
    key = 'custom'; label = `${from} ~ ${to}`;
  } else {
    key = rangeRaw || 'month';
    if (!['week', 'month', '30d'].includes(key)) return { error: '기간은 week(이번 주)·month(이번 달)·30d(최근 30일) 중 하나여야 합니다.', code: 'BAD_RANGE' };
    if (key === 'week') {
      const dow = new Date(today + 'T00:00:00Z').getUTCDay(); // 0=일요일
      from = kstShiftDate(today, -((dow + 6) % 7));
      to = kstShiftDate(from, 6);
      label = '이번 주';
    } else if (key === 'month') {
      from = today.slice(0, 7) + '-01';
      const d = new Date(from + 'T00:00:00Z');
      d.setUTCMonth(d.getUTCMonth() + 1);
      to = kstShiftDate(d.toISOString().slice(0, 10), -1);
      label = '이번 달';
    } else {
      to = today; from = kstShiftDate(today, -29); label = '최근 30일';
    }
  }
  const dayCount = Math.round((new Date(to + 'T00:00:00Z') - new Date(from + 'T00:00:00Z')) / 86400000) + 1;
  if (dayCount < 1) return { error: '조회 기간이 올바르지 않습니다.', code: 'BAD_RANGE' };
  if (dayCount > 366) return { error: '조회 기간은 최대 366일까지 지원합니다.', code: 'BAD_RANGE' };
  const days = [];
  for (let i = 0; i < dayCount; i++) days.push(kstShiftDate(from, i));
  return {
    key, label, from, to, days,
    fromIso: new Date(from + 'T00:00:00+09:00').toISOString(),
    toIso: new Date(new Date(to + 'T00:00:00+09:00').getTime() + 86400000).toISOString()
  };
}
function formatBytesLabel(bytes) {
  const n = Math.max(0, Number(bytes) || 0);
  const GB = 1024 ** 3, MB = 1024 ** 2, KB = 1024;
  if (n >= GB) return (n / GB).toFixed(2).replace(/\.?0+$/, '') + ' GB';
  if (n >= MB) return (n / MB).toFixed(1).replace(/\.0$/, '') + ' MB';
  if (n >= KB) return Math.round(n / KB) + ' KB';
  return n + ' B';
}
function decorateOverview(d) {
  const st = d.storage;
  const withLabel = q => ({
    ...q,
    bytesLabel: formatBytesLabel(q.bytes),
    quotaLabel: formatBytesLabel(q.quotaBytes),
    remainingLabel: formatBytesLabel(q.remainingBytes)
  });
  return {
    ...d,
    storage: {
      ...st,
      r2: withLabel(st.r2),
      db: withLabel(st.db),
      attachments: { ...st.attachments, bytesLabel: formatBytesLabel(st.attachments.bytes) }
    }
  };
}
function csvCell(v) {
  const s = v == null ? '' : String(v);
  return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}

// 가입·로그인 현황, 저장소(R2 10GB·DB 0.5GB) 사용량, 포털 활동 요약.
app.get('/api/admin/overview', requireAdmin, async (req, res) => {
  const now = new Date();
  const nowIso = now.toISOString();
  const todayStartIso = new Date(kstDate(now) + 'T00:00:00+09:00').toISOString();
  const weekStartIso = new Date(now.getTime() - 7 * 86400000).toISOString();
  const data = await db.adminOverview({ nowIso, todayStartIso, weekStartIso });
  res.json({ ok: true, ...decorateOverview(data) });
});

// 750명 활동 이력(감사로그) — 검색·유형·기간·페이지네이션
app.get('/api/admin/activity', requireAdmin, async (req, res) => {
  const f = activityFilterFromQuery(req.query);
  if (f.error) return err(res, 400, f.error, f.code);
  const limit = Math.min(200, Math.max(1, Math.floor(Number(req.query.limit) || 50)));
  const offset = Math.max(0, Math.floor(Number(req.query.offset) || 0));
  const r = await db.adminActivity({ q: f.q, category: f.category, fromIso: f.fromIso, toIso: f.toIso, limit, offset });
  const logs = r.logs.map(activityLogView);
  res.json({
    ok: true, logs, total: r.total, limit: r.limit, offset: r.offset,
    hasMore: r.offset + logs.length < r.total,
    categories: ACTIVITY_CATEGORIES,
    filters: { q: f.q, category: f.category, from: f.from, to: f.to }
  });
});

// 활동 이력 CSV(엑셀에서 바로 열리도록 UTF-8 BOM 포함)
app.get('/api/admin/activity.csv', requireAdmin, async (req, res) => {
  const f = activityFilterFromQuery(req.query);
  if (f.error) return err(res, 400, f.error, f.code);
  const rows = (await db.adminActivityExport({ q: f.q, category: f.category, fromIso: f.fromIso, toIso: f.toIso })).map(activityLogView);
  const header = ['번호', '일시', '유형', '행위', '설명', '아이디', '사번', '이름', '팀', '권한', '대상', '상세', 'IP'];
  const lines = [header.join(',')];
  for (const r of rows) {
    lines.push([
      r.id, kstFull(r.created_at), r.categoryLabel, r.action, r.actionLabel,
      r.login_id, r.sabun, r.user_name, r.team, ROLE_LABEL[r.role] || r.role,
      r.targetLabel || r.target, r.detailText, r.ip
    ].map(csvCell).join(','));
  }
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="hs2-activity-log.csv"');
  res.setHeader('Cache-Control', 'no-store');
  res.send('\uFEFF' + lines.join('\r\n') + '\r\n');
});

/* ------------------------------------------- 관리자 전체 데이터 백업 (JSON 파일) */
// 공지·순회점검·이슈·실시간톡·교대 인수인계·건의함·계정 목록을 JSON 파일로 내려받는다.
// 민감 정보(password_hash, 세션 토큰, 첨부 파일 본문)는 넣지 않는다.
app.get('/api/admin/backup.json', requireAdmin, async (req, res) => {
  const generatedAt = nowIso();
  const filename = `hs2-portal-backup-${kstDate(new Date()).replace(/-/g, '')}.json`;
  const [noticeRes, members, inspections, issues, live, handovers, feedbacks, userRows, noticeReadRows, tbmSessions, tbmInvites, tbmGuests, proposals, riskOpinions, keeperLogs, proposalReviews, dutyItems, dutyLogs] = await Promise.all([
    db.listPosts({ kind: 'notice', includeDrafts: true }),
    db.listMembers(),
    db.listInspectionsForExport(50000),
    db.listIssuesForExport(null, 50000),
    db.listAllLiveComments(50000),
    db.listHandovers({ limit: 50000 }),
    db.listFeedbacks({ limit: 50000 }),
    db.listUsers({}),
    db.listAllNoticeReads(200000),
    db.listTbmSessions(),
    db.listAllTbmInvites(200000),
    db.listAllTbmGuestSignatures(200000),
    db.listProposalsForExport(50000),
    db.listRiskOpinionsForExport(50000),
    db.listKeeperLogsForExport(50000),
    db.listAllProposalReviews(50000),
    db.listDuties({ includeInactive: true }),
    db.listDutyLogs({ limit: 50000 })
  ]);
  const memberName = id => { const m = members.find(x => x.id === id); return m ? m.name : ''; };
  const notices = noticeRes.items.map(p => ({
    id: p.id, cat: p.cat, title: p.title, summary: p.summary, body: p.body,
    authorId: p.author, authorName: memberName(p.author), state: p.postState, pinned: !!p.pinned,
    workStatus: p.status || null, tone: p.state || null, place: p.place || null,
    occurredAt: p.at || null, period: p.period || null, tags: p.tags || [], related: p.related || [],
    views: Number(p.views || 0), publishedAt: p.date, createdAt: p.createdAt, updatedAt: p.updatedAt,
    files: (p.files || []).map(f => ({ filename: f[0], ext: f[1], sizeLabel: f[2], attachmentId: f[3], hasFile: !!f[4] }))
  }));
  const backup = {
    meta: {
      app: '휴먼TSS 시설·안전 포털 (HS2 포털)', format: 'hs2-portal-backup', formatVersion: 3,
      generatedAt, generatedLabel: kstFull(generatedAt),
      generatedBy: { loginId: req.user.login_id, name: req.user.name, role: req.user.role },
      excludes: ['비밀번호 해시', '세션 토큰', '로그인 실패·잠금 정보', '첨부 파일 본문', '개인 알림'],
      signaturesIncluded: true,
      counts: {
        notices: notices.length,
        noticeReads: noticeReadRows.length,
        patrolInspections: inspections.length,
        issues: issues.length,
        liveComments: live.length,
        handovers: handovers.length,
        feedbacks: feedbacks.length,
        tbmSessions: tbmSessions.length,
        tbmInvites: tbmInvites.length,
        tbmGuestSignatures: tbmGuests.length,
        safetyProposals: proposals.length,
        riskOpinions: riskOpinions.length,
        keeperLogs: keeperLogs.length,
        proposalReviews: proposalReviews.length,
        safetyDuties: dutyItems.length,
        dutyLogs: dutyLogs.length,
        accounts: userRows.length
      }
    },
    notices,
    noticeReads: noticeReadRows.map(r => ({ noticeId: r.notice_id, userId: Number(r.user_id), readAt: r.read_at })),
    patrolInspections: inspections.map(r => ({
      id: r.id, zone: r.zone, content: r.content,
      beforeAttachmentId: r.beforeAttachmentId, afterAttachmentId: r.afterAttachmentId,
      authorId: r.authorId, authorName: r.authorName, authorRole: r.authorRole, deviceLabel: r.deviceLabel,
      createdAt: r.createdAt, authorLoginId: r.authorLoginId || '', authorSabun: r.authorSabun || ''
    })),
    issues: issues.map(r => ({
      id: r.id, title: r.title, description: r.description, location: r.location, status: r.status,
      photoAttachmentId: r.photoAttachmentId, authorId: r.authorId, authorName: r.authorName, authorRole: r.authorRole,
      createdAt: r.createdAt, updatedAt: r.updatedAt, resolvedAt: r.resolvedAt || null,
      resolvedBy: r.resolvedBy || null, resolvedByName: r.resolvedByName || null,
      authorLoginId: r.authorLoginId || '', authorSabun: r.authorSabun || ''
    })),
    liveComments: live.map(c => ({
      id: c.id, authorId: c.authorId, authorName: c.authorName, authorRole: c.authorRole,
      deviceLabel: c.deviceLabel, content: c.content, createdAt: c.createdAt
    })),
    handovers: handovers.map(h => ({
      id: h.id, zone: h.zone, shift: h.shift, content: h.content,
      authorId: h.authorId, authorName: h.authorName, createdAt: h.createdAt,
      ackById: h.ackById, ackByName: h.ackByName, ackAt: h.ackAt
    })),
    feedbacks: feedbacks.map(f => ({
      id: f.id, category: f.category, content: f.content, userId: f.userId, userName: f.userName,
      status: f.status, createdAt: f.createdAt, resolvedAt: f.resolvedAt
    })),
    tbmSessions: tbmSessions.map(s => ({
      id: s.id, title: s.title, tbmDate: s.tbmDate, zone: s.zone,
      workContent: s.workContent, hazards: s.hazards, safetyMeasures: s.safetyMeasures,
      createdBy: s.createdBy, createdByName: s.createdByName, status: s.status,
      createdAt: s.createdAt, inviteCount: s.inviteCount, signedCount: s.signedCount,
      guestCount: s.guestCount || 0, shareCode: s.shareCode || '', allowGuestSign: s.allowGuestSign !== false
    })),
    tbmInvites: tbmInvites.map(i => ({
      tbmId: i.tbmId, userId: i.userId, loginId: i.loginId, sabun: i.sabun, name: i.name,
      signedAt: i.signedAt, signatureData: i.signatureData
    })),
    tbmGuestSignatures: tbmGuests.map(g => ({
      id: g.id, tbmId: g.tbmId, teamName: g.teamName, empNo: g.empNo, name: g.name,
      signedAt: g.signedAt, createdAt: g.createdAt, signatureData: g.signatureData
    })),
    safetyProposals: proposals.map(p => ({
      id: p.id, title: p.title, category: p.category, zone: p.zone, problem: p.problem, plan: p.plan, effect: p.effect,
      photoAttachmentId: p.photoAttachmentId, userId: p.userId, userName: p.userName, deptPath: p.deptPath,
      authorLoginId: p.authorLoginId || '', authorSabun: p.authorSabun || '',
      status: p.status, grade: p.grade, score: p.score, review: p.review, rewardPlan: p.rewardPlan,
      reviewerId: p.reviewerId, reviewerName: p.reviewerName, reviewedAt: p.reviewedAt,
      chairName: p.chairName, finalDate: p.finalDate, appliedScope: p.appliedScope, reviewOpinion: p.reviewOpinion,
      adjustedGrade: p.adjustedGrade, finalBy: p.finalBy, finalById: p.finalById, finalAt: p.finalAt,
      createdAt: p.createdAt, updatedAt: p.updatedAt
    })),
    proposalReviews: proposalReviews.map(rv => ({
      id: rv.id, proposalId: rv.proposalId, reviewerName: rv.reviewerName, reviewerId: rv.reviewerId,
      reviewDate: rv.reviewDate, excluded: rv.excluded, excludedReason: rv.excludedReason,
      scores: rv.scores, total: rv.total, memo: rv.memo, createdAt: rv.createdAt, updatedAt: rv.updatedAt
    })),
    riskOpinions: riskOpinions.map(r => ({
      id: r.id, zone: r.zone, hazard: r.hazard, level: r.level, opinion: r.opinion,
      photoAttachmentId: r.photoAttachmentId, patrolId: r.patrolId, signatureData: r.signatureData,
      userId: r.userId, userName: r.userName, deptPath: r.deptPath,
      orgPath: r.orgPath || '', workerName: r.workerName || '', checklist: parseChecklist(r.checklistJson),
      authorLoginId: r.authorLoginId || '', authorSabun: r.authorSabun || '',
      status: r.status, actionResult: r.actionResult, actionBy: r.actionBy, actionById: r.actionById, actionAt: r.actionAt,
      createdAt: r.createdAt, updatedAt: r.updatedAt
    })),
    keeperLogs: keeperLogs.map(k => ({
      id: k.id, logDate: k.logDate, shift: k.shift, zone: k.zone,
      userId: k.userId, userName: k.userName, deptPath: k.deptPath,
      authorLoginId: k.authorLoginId || '', authorSabun: k.authorSabun || '',
      items: k.items, guidance: k.guidance, notes: k.notes,
      photoAttachmentId: k.photoAttachmentId, signatureData: k.signatureData,
      status: k.status, confirmComment: k.confirmComment, confirmedBy: k.confirmedBy,
      confirmedById: k.confirmedById, confirmedAt: k.confirmedAt,
      createdAt: k.createdAt, updatedAt: k.updatedAt
    })),
    safetyDuties: dutyItems.map(d => ({
      id: d.id, templateKey: d.tplKey, title: d.title, category: d.category, cycle: d.cycle, nextDue: d.nextDue,
      ownerName: d.ownerName, basis: d.basis, basisUrl: d.basisUrl, note: d.note, checkNeeded: d.checkNeeded, active: d.active,
      createdByName: d.createdByName, createdAt: d.createdAt, updatedAt: d.updatedAt
    })),
    dutyLogs: dutyLogs.map(l => ({
      id: l.id, dutyId: l.dutyId, dutyTitle: l.dutyTitle, dueDate: l.dueDate, doneDate: l.doneDate, memo: l.memo,
      attachmentId: l.attachmentId, byId: l.byId, byName: l.byName, createdAt: l.createdAt
    })),
    accounts: userRows.map(u => ({
      id: Number(u.id), loginId: u.login_id, sabun: u.sabun, name: u.name,
      team: u.team || '', part: u.part || '', shift: u.shift || '', position: u.position || '',
      role: u.role, status: u.status, active: u.status !== 'disabled' && Number(u.active) !== 0,
      mustChangePassword: Number(u.must_change_password) === 1, memberId: u.member_id || null,
      createdAt: u.created_at || null, updatedAt: u.updated_at || null, lastLoginAt: u.last_login_at || null
    }))
  };
  await audit(req, 'admin.backup', filename, { counts: backup.meta.counts });
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.setHeader('Cache-Control', 'no-store');
  res.send(JSON.stringify(backup, null, 2));
});

/* --------------------------------------------------- patrol inspections & issues */
app.get('/api/patrol-inspections', requireAuth, async (req, res) => {
  const limit = Math.min(200, Math.max(1, Number(req.query.limit || 100) || 100));
  const rows = await db.listInspections(limit);
  res.json({ ok: true, inspections: rows.map(r => inspectionView(r, req.user)) });
});

app.post('/api/patrol-inspections', requireAuth, async (req, res) => {
  const body = req.body || {};
  const zone = String(body.zone == null ? '' : body.zone).trim().slice(0, 60);
  const content = String(body.content == null ? '' : body.content).replace(/\r\n/g, '\n').trim();
  if (!zone) return err(res, 400, '구역 또는 게이트를 선택해 주세요.', 'EMPTY_ZONE');
  if (!content) return err(res, 400, '점검 내용을 입력해 주세요.', 'EMPTY_CONTENT');
  if (content.length > 1000) return err(res, 400, '점검 내용은 1000자 이하로 입력해 주세요.', 'TOO_LONG');
  const before = parsePhotoId(body.beforeAttachmentId);
  if (before.error) return err(res, 400, before.error, 'VALIDATION');
  const after = parsePhotoId(body.afterAttachmentId);
  if (after.error) return err(res, 400, after.error, 'VALIDATION');
  const photoErr = (await checkPhotoAttachment(before.id)) || (await checkPhotoAttachment(after.id));
  if (photoErr) return err(res, 400, photoErr, 'BAD_PHOTO');
  const deviceLabel = normalizeDeviceLabel(body.deviceLabel, req);
  const createdAt = nowIso();
  const id = await db.insertInspection({
    zone, content, before_attachment_id: before.id, after_attachment_id: after.id,
    author_id: req.user.id, author_name: req.user.name || req.user.login_id,
    author_role: req.user.role, device_label: deviceLabel, created_at: createdAt
  });
  await audit(req, 'patrol.create', id, { zone, before: before.id, after: after.id, length: content.length });
  const saved = await db.getInspection(id);
  const view = inspectionView(saved, req.user);
  // "메일로도 전송" — 기본 ON. 저장은 이미 성공했고, 메일 결과만 정직하게 알려 준다.
  const mail = wantsMail(body) ? await sendReportMail(req, 'inspection', view, [before.id, after.id]) : null;
  res.status(201).json({ ok: true, inspection: view, ...mailResultView(mail) });
});

app.get('/api/issues', requireAuth, async (req, res) => {
  const status = req.query.status ? String(req.query.status) : '';
  if (status && !ISSUE_STATUS.includes(status)) return err(res, 400, '알 수 없는 상태입니다.', 'BAD_STATUS');
  const rows = await db.listIssues(status || undefined);
  res.json({ ok: true, issues: rows.map(r => issueView(r, req.user)) });
});

app.post('/api/issues', requireAuth, async (req, res) => {
  const body = req.body || {};
  const title = String(body.title == null ? '' : body.title).trim().slice(0, 160);
  const description = String(body.description == null ? '' : body.description).replace(/\r\n/g, '\n').trim().slice(0, 1000);
  const location = String(body.location == null ? '' : body.location).trim().slice(0, 60);
  if (!title) return err(res, 400, '이슈 제목을 입력해 주세요.', 'EMPTY_TITLE');
  const photo = parsePhotoId(body.photoAttachmentId);
  if (photo.error) return err(res, 400, photo.error, 'VALIDATION');
  const photoErr = await checkPhotoAttachment(photo.id);
  if (photoErr) return err(res, 400, photoErr, 'BAD_PHOTO');
  const now = nowIso();
  const id = await db.insertIssue({
    title, description, location, status: 'open', photo_attachment_id: photo.id,
    author_id: req.user.id, author_name: req.user.name || req.user.login_id,
    author_role: req.user.role, created_at: now, updated_at: now
  });
  await audit(req, 'issue.create', id, { title, location });
  const view = issueView(await db.getIssue(id), req.user);
  const mail = wantsMail(body) ? await sendReportMail(req, 'issue', view, [photo.id]) : null;
  res.status(201).json({ ok: true, issue: view, ...mailResultView(mail) });
});

app.patch('/api/issues/:id/status', requireAuth, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) return err(res, 400, '이슈 번호가 올바르지 않습니다.', 'VALIDATION');
  const status = String((req.body && req.body.status) || '');
  if (!ISSUE_STATUS.includes(status)) return err(res, 400, '상태는 open(미조치)·doing(조치 중)·done(조치 완료) 중 하나여야 합니다.', 'BAD_STATUS');
  const existing = await db.getIssue(id);
  if (!existing) return err(res, 404, '이슈를 찾을 수 없습니다.', 'NOT_FOUND');
  if (existing.status === status) return res.json({ ok: true, issue: issueView(existing, req.user), unchanged: true });
  const now = nowIso();
  const done = status === 'done';
  await db.updateIssueStatus(id, {
    status, updated_at: now,
    resolved_at: done ? now : null,
    resolved_by: done ? req.user.login_id : null,
    resolved_by_name: done ? (req.user.name || req.user.login_id) : null
  });
  await audit(req, 'issue.status', id, { from: existing.status, to: status, by: req.user.login_id });
  res.json({ ok: true, issue: issueView(await db.getIssue(id), req.user) });
});

/* ------------------------------------ 순회점검 · 이슈 엑셀(CSV) 내려받기 (관리자) */
// 엑셀에서 바로 열리도록 UTF-8 BOM · CRLF · KST 일시. 사진은 눌러서 열 수 있는 주소로 넣는다.
app.get('/api/patrol-inspections.csv', requireAdmin, async (req, res) => {
  const rows = await db.listInspectionsForExport();
  const header = ['번호', '등록일시', '구역', '점검내용', '작성자', '아이디', '사번', '기기', '점검전사진', '조치후사진'];
  const lines = [header.join(',')];
  for (const r of rows) {
    lines.push([
      r.id, kstFull(r.createdAt), r.zone, r.content,
      r.authorName, r.authorLoginId, r.authorSabun, r.deviceLabel,
      photoUrlCell(req, r.beforeAttachmentId), photoUrlCell(req, r.afterAttachmentId)
    ].map(csvCell).join(','));
  }
  await audit(req, 'patrol.export', null, { count: rows.length });
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="hs2-patrol-inspections.csv"');
  res.setHeader('Cache-Control', 'no-store');
  res.send('\uFEFF' + lines.join('\r\n') + '\r\n');
});

app.get('/api/issues.csv', requireAdmin, async (req, res) => {
  const raw = String(req.query.status == null || req.query.status === '' ? 'all' : req.query.status).trim().toLowerCase();
  if (raw !== 'all' && !ISSUE_STATUS.includes(raw)) return err(res, 400, '상태는 all(전체)·open(미조치)·doing(조치 중)·done(조치 완료) 중 하나여야 합니다.', 'BAD_STATUS');
  const status = raw === 'all' ? null : raw;
  const rows = await db.listIssuesForExport(status);
  const header = ['번호', '등록일시', '상태', '위치', '제목', '설명', '작성자', '아이디', '사번', '사진', '조치자', '수정일시'];
  const lines = [header.join(',')];
  for (const r of rows) {
    lines.push([
      r.id, kstFull(r.createdAt), ISSUE_STATUS_LABEL[r.status] || r.status,
      r.location, r.title, r.description,
      r.authorName, r.authorLoginId, r.authorSabun,
      photoUrlCell(req, r.photoAttachmentId),
      r.resolvedByName || r.resolvedBy || '', kstFull(r.updatedAt || r.createdAt)
    ].map(csvCell).join(','));
  }
  await audit(req, 'issue.export', null, { filter: status ? ISSUE_STATUS_LABEL[status] : '전체', count: rows.length });
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="hs2-issues.csv"');
  res.setHeader('Cache-Control', 'no-store');
  res.send('\uFEFF' + lines.join('\r\n') + '\r\n');
});

/* ======================================================================
   v29 — 현장 페이퍼리스 3종: 산안위 개선제안 · 위험성평가 의견청취 · 안전지킴이
   ====================================================================== */

/* ------------------------------------------- 1) 산안위 개선제안 등급 심사 */
const PROPOSAL_MAX = { title: 160, zone: 60, problem: 2000, plan: 2000, effect: 1000, review: 2000, rewardPlan: 1000 };
app.get('/api/proposals', requireAuth, async (req, res) => {
  const status = req.query.status ? String(req.query.status).trim() : '';
  if (status && status !== 'all' && !PROPOSAL_STATUS.includes(status)) return err(res, 400, '알 수 없는 상태입니다.', 'BAD_STATUS');
  const category = req.query.category ? String(req.query.category).trim() : '';
  if (category && !PROPOSAL_CATEGORIES.includes(category)) return err(res, 400, '알 수 없는 분류입니다.', 'BAD_CATEGORY');
  const q = String(req.query.q == null ? '' : req.query.q).trim().slice(0, 80);
  const [rows, allReviews] = await Promise.all([
    db.listProposals({ status: status && status !== 'all' ? status : undefined, category: category || undefined, q: q || undefined, limit: 300 }),
    db.listAllProposalReviews(20000)
  ]);
  const byPid = new Map();
  for (const rv of allReviews) { if (!byPid.has(rv.proposalId)) byPid.set(rv.proposalId, []); byPid.get(rv.proposalId).push(rv); }
  res.setHeader('Cache-Control', 'no-store');
  res.json({
    ok: true, categories: PROPOSAL_CATEGORIES, statuses: PROPOSAL_STATUS.map(k => ({ key: k, label: PROPOSAL_STATUS_LABEL[k] })),
    grades: PROPOSAL_GRADES, criteria: PROPOSAL_CRITERIA, gradeBands: PROPOSAL_GRADE_BANDS, scopes: PROPOSAL_SCOPES,
    reviewRule: PROPOSAL_REVIEW_RULE, gradeNotes: PROPOSAL_GRADE_NOTES, totalMax: PROPOSAL_TOTAL_MAX,
    summary: await db.proposalSummary(),
    proposals: rows.map(r => { const rvs = byPid.get(r.id) || []; return proposalView(r, req.user, proposalAggregate(rvs)); })
  });
});
// 엑셀(CSV) 내려받기 — /:id 보다 먼저 등록해야 'export.csv' 가 id 로 잡히지 않는다.
app.get('/api/proposals/export.csv', requireAdmin, async (req, res) => {
  const rows = await db.listProposalsForExport();
  const header = ['번호', '접수일시', '상태', '등급', '심사점수', '분류', '구역', '제목', '현황·문제점', '개선방안', '기대효과',
    '작성자', '아이디', '사번', '부서', '사진', '심사평', '포상·적용계획', '심사자', '심사일시'];
  const lines = [header.join(',')];
  for (const r of rows) {
    lines.push([
      r.id, kstFull(r.createdAt), PROPOSAL_STATUS_LABEL[r.status] || r.status, r.grade || '',
      r.score == null ? '' : r.score, r.category, r.zone, r.title, r.problem, r.plan, r.effect,
      r.userName, r.authorLoginId, r.authorSabun, r.deptPath, photoUrlCell(req, r.photoAttachmentId),
      r.review, r.rewardPlan, r.reviewerName, r.reviewedAt ? kstFull(r.reviewedAt) : ''
    ].map(csvCell).join(','));
  }
  await audit(req, 'proposal.export', null, { count: rows.length });
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="hs2-safety-proposals.csv"');
  res.setHeader('Cache-Control', 'no-store');
  res.send('\uFEFF' + lines.join('\r\n') + '\r\n');
});
/* ---------- v33 공식 양식 CSV ① 위원회 심사표(심사위원별 채점) ----------
   열: 번호·제목·심사일·심사위원·제척 여부·제척 사유·6개 항목(배점)·총점(120)·비고 */
const PROPOSAL_COMMITTEE_CSV_HEADER = ['번호', '제목', '심사일', '심사위원', '제척 여부', '제척 사유',
  ...PROPOSAL_CRITERIA.map(c => `${c.label}(${c.max})`), `총점(${PROPOSAL_TOTAL_MAX})`, '비고'];
function committeeCsvRow(p, rv) {
  return [
    p ? p.id : rv.proposalId, p ? p.title : '', rv.reviewDate || '', rv.reviewerName,
    rv.excluded ? '제외' : '유효', rv.excluded ? rv.excludedReason : '',
    ...PROPOSAL_CRITERIA.map(c => (rv.scores && rv.scores[c.key] != null ? rv.scores[c.key] : '')),
    rv.excluded ? '' : round1(rv.total), rv.memo || ''
  ].map(csvCell).join(',');
}
app.get('/api/proposals/export-reviews.csv', requireAdmin, async (req, res) => {
  const [props, reviews] = await Promise.all([db.listProposalsForExport(50000), db.listAllProposalReviews(50000)]);
  const byId = new Map(props.map(p => [p.id, p]));
  const lines = [PROPOSAL_COMMITTEE_CSV_HEADER.map(csvCell).join(',')];
  for (const rv of reviews) lines.push(committeeCsvRow(byId.get(rv.proposalId), rv));
  await audit(req, 'proposal.export_committee', null, { count: reviews.length });
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="hs2-proposal-committee-sheets.csv"');
  res.setHeader('Cache-Control', 'no-store');
  res.send('\uFEFF' + lines.join('\r\n') + '\r\n');
});
/* ---------- v33 공식 양식 CSV ② 최종 심사표(항목별 절사평균·등급·적용 범위) ----------
   열: 번호·심사일·심사위원장·제목·6개 항목(배점)·총점(120)·등급·조정 등급·적용 등급·적용 범위·검토 의견·유효 위원·제척 위원·평균 방식 */
const PROPOSAL_FINAL_CSV_HEADER = ['번호', '심사일', '심사위원장', '제목',
  ...PROPOSAL_CRITERIA.map(c => `${c.label}(${c.max})`), `총점(${PROPOSAL_TOTAL_MAX})`, '등급', '조정 등급', '적용 등급', '적용 범위', '검토 의견', '유효 위원', '제척 위원', '평균 방식'];
function finalCsvRow(p, agg) {
  const finalGrade = p.adjustedGrade || (agg && agg.grade) || '';
  return [
    p.id, p.finalDate || '', p.chairName || '', p.title,
    ...PROPOSAL_CRITERIA.map(c => (agg && agg.scores && agg.scores[c.key] != null ? agg.scores[c.key] : '')),
    agg && agg.total != null ? agg.total : '', agg && agg.grade ? agg.grade + ' 등급' : '', p.adjustedGrade ? p.adjustedGrade + ' 등급' : '',
    finalGrade ? finalGrade + ' 등급' : '', p.appliedScope || '', p.reviewOpinion || '',
    agg ? agg.validCount : 0, agg ? agg.excludedCount : 0, agg ? agg.methodLabel : ''
  ].map(csvCell).join(',');
}
app.get('/api/proposals/export-final.csv', requireAdmin, async (req, res) => {
  const [props, reviews] = await Promise.all([db.listProposalsForExport(50000), db.listAllProposalReviews(50000)]);
  const byPid = new Map();
  for (const rv of reviews) { if (!byPid.has(rv.proposalId)) byPid.set(rv.proposalId, []); byPid.get(rv.proposalId).push(rv); }
  const lines = [PROPOSAL_FINAL_CSV_HEADER.map(csvCell).join(',')];
  for (const p of props) lines.push(finalCsvRow(p, proposalAggregate(byPid.get(p.id) || [])));
  await audit(req, 'proposal.export_final', null, { count: props.length });
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="hs2-proposal-final-sheets.csv"');
  res.setHeader('Cache-Control', 'no-store');
  res.send('\uFEFF' + lines.join('\r\n') + '\r\n');
});
app.get('/api/proposals/:id/export-final.csv', requireAdmin, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) return err(res, 400, '제안 번호가 올바르지 않습니다.', 'VALIDATION');
  const p = await db.getProposal(id);
  if (!p) return err(res, 404, '개선제안을 찾을 수 없습니다.', 'NOT_FOUND');
  const agg = proposalAggregate(await db.listProposalReviews(id));
  const lines = [PROPOSAL_FINAL_CSV_HEADER.map(csvCell).join(','), finalCsvRow(p, agg)];
  await audit(req, 'proposal.export_final', id, { count: 1 });
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="hs2-proposal-${id}-final-sheet.csv"`);
  res.setHeader('Cache-Control', 'no-store');
  res.send('\uFEFF' + lines.join('\r\n') + '\r\n');
});
app.post('/api/proposals', requireAuth, async (req, res) => {
  const body = req.body || {};
  const title = String(body.title == null ? '' : body.title).trim();
  const category = String(body.category == null ? '' : body.category).trim();
  const zone = String(body.zone == null ? '' : body.zone).trim().slice(0, PROPOSAL_MAX.zone);
  const problem = String(body.problem == null ? '' : body.problem).replace(/\r\n/g, '\n').trim();
  const plan = String(body.plan == null ? '' : body.plan).replace(/\r\n/g, '\n').trim();
  const effect = String(body.effect == null ? '' : body.effect).replace(/\r\n/g, '\n').trim();
  if (!title) return err(res, 400, '제안 제목을 입력해 주세요.', 'EMPTY_TITLE');
  if (title.length > PROPOSAL_MAX.title) return err(res, 400, '제목은 160자 이하로 입력해 주세요.', 'TOO_LONG');
  if (!PROPOSAL_CATEGORIES.includes(category)) return err(res, 400, '분류를 선택해 주세요(작업환경 개선·보호구·안전장비·시설·설비·절차·교육·아차사고 예방).', 'BAD_CATEGORY');
  if (!problem) return err(res, 400, '현황·문제점을 입력해 주세요.', 'EMPTY_PROBLEM');
  if (!plan) return err(res, 400, '개선방안을 입력해 주세요.', 'EMPTY_PLAN');
  if (problem.length > PROPOSAL_MAX.problem || plan.length > PROPOSAL_MAX.plan) return err(res, 400, '현황·개선방안은 2000자 이하로 입력해 주세요.', 'TOO_LONG');
  if (effect.length > PROPOSAL_MAX.effect) return err(res, 400, '기대효과는 1000자 이하로 입력해 주세요.', 'TOO_LONG');
  const photo = parsePhotoId(body.photoAttachmentId);
  if (photo.error) return err(res, 400, photo.error, 'VALIDATION');
  const photoErr = await checkPhotoAttachment(photo.id);
  if (photoErr) return err(res, 400, photoErr, 'BAD_PHOTO');
  const now = nowIso();
  const id = await db.insertProposal({
    title, category, zone, problem, plan, effect, photo_attachment_id: photo.id,
    user_id: req.user.id, user_name: req.user.name || req.user.login_id, dept_path: deptPathOf(req.user),
    status: 'submitted', created_at: now, updated_at: now
  });
  await audit(req, 'proposal.create', id, { title, category, zone, photo: photo.id });
  res.status(201).json({ ok: true, proposal: proposalView(await db.getProposal(id), req.user) });
});

/* ============================================================
   v34 산안위 개선제안 문서 출력 (관리자) — 관리양식 엑셀 · 위원회/최종 심사표 워드 · 일괄 인쇄 데이터
   ============================================================ */
app.get('/api/proposals/export.xlsx', requireAdmin, async (req, res) => {
  const q = parseRangeQuery(req);
  if (q.error) return err(res, 400, q.error, 'BAD_DATE');
  q.dept = req.query.dept ? String(req.query.dept).trim() : '';
  q.ids = parseIdsQuery(req);
  const recs = await buildProposalExportRecords(req, q);
  const buf = await proposalAdminWorkbook(recs, q);
  await audit(req, 'proposal.export_xlsx', null, { count: recs.length, from: q.from, to: q.to, dept: q.dept });
  sendDocFile(res, buf, `hs2-proposals-admin-${todayKstLabel().replace(/-/g, '')}.xlsx`, XLSX_MIME);
});
app.get('/api/proposals/export.docx', requireAdmin, async (req, res) => {
  const q = parseRangeQuery(req);
  if (q.error) return err(res, 400, q.error, 'BAD_DATE');
  q.dept = req.query.dept ? String(req.query.dept).trim() : '';
  q.ids = parseIdsQuery(req);
  const recs = await buildProposalExportRecords(req, q);
  const buf = await office.proposalBulkDocx(recs);
  await audit(req, 'proposal.export_docx', null, { count: recs.length, from: q.from, to: q.to, bulk: true });
  sendDocFile(res, buf, `hs2-proposal-sheets-${todayKstLabel().replace(/-/g, '')}.docx`, DOCX_MIME);
});
app.get('/api/proposals/export-data', requireAdmin, async (req, res) => {
  const q = parseRangeQuery(req);
  if (q.error) return err(res, 400, q.error, 'BAD_DATE');
  q.dept = req.query.dept ? String(req.query.dept).trim() : '';
  q.ids = parseIdsQuery(req);
  const items = await buildProposalExportRecords(req, q);
  res.setHeader('Cache-Control', 'no-store');
  res.json({ ok: true, from: q.from, to: q.to, count: items.length, items,
    criteria: PROPOSAL_CRITERIA, totalMax: PROPOSAL_TOTAL_MAX, gradeBands: PROPOSAL_GRADE_BANDS, scopes: PROPOSAL_SCOPES, reviewRule: PROPOSAL_REVIEW_RULE });
});
app.get('/api/proposals/:id/export.docx', requireAdmin, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) return err(res, 400, '제안 번호가 올바르지 않습니다.', 'VALIDATION');
  const p = await db.getProposal(id);
  if (!p) return err(res, 404, '개선제안을 찾을 수 없습니다.', 'NOT_FOUND');
  const rvs = (await db.listProposalReviews(id)).map(rv => reviewView(rv));
  const agg = proposalAggregate(rvs);
  const rec = { ...proposalView(p, req.user, agg), reviews: rvs, aggregate: agg };
  const buf = await office.proposalDocx(rec);
  await audit(req, 'proposal.export_docx', id, { title: p.title, bulk: false });
  sendDocFile(res, buf, `hs2-proposal-${id}-sheets.docx`, DOCX_MIME);
});

app.get('/api/proposals/:id', requireAuth, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) return err(res, 400, '제안 번호가 올바르지 않습니다.', 'VALIDATION');
  const p = await db.getProposal(id);
  if (!p) return err(res, 404, '개선제안을 찾을 수 없습니다.', 'NOT_FOUND');
  const payload = await proposalDetailPayload(p, req.user);
  res.setHeader('Cache-Control', 'no-store');
  res.json({ ...payload, categories: PROPOSAL_CATEGORIES, grades: PROPOSAL_GRADES });
});
app.patch('/api/proposals/:id/review', requireAdmin, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) return err(res, 400, '제안 번호가 올바르지 않습니다.', 'VALIDATION');
  const existing = await db.getProposal(id);
  if (!existing) return err(res, 404, '개선제안을 찾을 수 없습니다.', 'NOT_FOUND');
  const body = req.body || {};
  let status = body.status !== undefined && body.status !== '' ? String(body.status).trim() : existing.status;
  if (!PROPOSAL_STATUS.includes(status)) return err(res, 400, '상태는 submitted(심사 대기)·reviewing(심사 중)·adopted(채택·시행)·hold(보류) 중 하나여야 합니다.', 'BAD_STATUS');
  let grade = body.grade !== undefined ? String(body.grade == null ? '' : body.grade).trim() : (existing.grade || '');
  if (grade === '') grade = null;
  if (grade !== null && !PROPOSAL_GRADES.includes(grade)) return err(res, 400, '등급은 S·A·B·C·보류 중 하나여야 합니다.', 'BAD_GRADE');
  let score = existing.score;
  if (body.score !== undefined) {
    if (body.score === null || body.score === '') score = null;
    else {
      const n = Number(body.score);
      if (!Number.isFinite(n) || !Number.isInteger(n) || n < 0 || n > 100) return err(res, 400, '심사점수는 0~100 사이의 정수여야 합니다.', 'BAD_SCORE');
      score = n;
    }
  }
  const review = body.review !== undefined ? String(body.review == null ? '' : body.review).replace(/\r\n/g, '\n').trim() : existing.review;
  const rewardPlan = body.rewardPlan !== undefined ? String(body.rewardPlan == null ? '' : body.rewardPlan).replace(/\r\n/g, '\n').trim() : existing.rewardPlan;
  if (review.length > PROPOSAL_MAX.review) return err(res, 400, '심사평은 2000자 이하로 입력해 주세요.', 'TOO_LONG');
  if (rewardPlan.length > PROPOSAL_MAX.rewardPlan) return err(res, 400, '포상·적용계획은 1000자 이하로 입력해 주세요.', 'TOO_LONG');
  if (grade === '보류' && body.status === undefined) status = 'hold';
  if (status === 'adopted' && grade === '보류') return err(res, 400, '채택·시행 상태에는 S·A·B·C 등급을 지정해 주세요.', 'BAD_GRADE');
  const now = nowIso();
  await db.reviewProposal(id, {
    status, grade, score, review, reward_plan: rewardPlan,
    reviewer_id: req.user.id, reviewer_name: req.user.name || req.user.login_id, reviewed_at: now, updated_at: now
  });
  await audit(req, 'proposal.review', id, { status, from: existing.status, grade: grade || '', score: score == null ? '' : score });
  if (status !== existing.status) await notifyProposal(req, existing, status, grade ? `등급 ${grade}` : '');
  res.json({ ok: true, proposal: proposalView(await db.getProposal(id), req.user) });
});

/* ------------------------------------------- 1-b) v33 위원회 심사표 · 최종 심사표 */
async function proposalDetailPayload(p, user) {
  const reviews = await db.listProposalReviews(p.id);
  const aggregate = proposalAggregate(reviews);
  return {
    ok: true, proposal: proposalView(p, user, aggregate), reviews: reviews.map(rv => reviewView(rv)), aggregate,
    criteria: PROPOSAL_CRITERIA, gradeBands: PROPOSAL_GRADE_BANDS, scopes: PROPOSAL_SCOPES,
    reviewRule: PROPOSAL_REVIEW_RULE, gradeNotes: PROPOSAL_GRADE_NOTES, totalMax: PROPOSAL_TOTAL_MAX
  };
}
// 0.1 단위 이하의 소수(예: 7.2)만 득점으로 인정한다.
function parseScore10(raw, max) {
  if (raw === '' || raw == null) return null;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0 || n > max) return null;
  const r = Math.round(n * 10) / 10;
  return Math.abs(n - r) <= 1e-9 ? r : null;
}
// 위원회 심사표 1명분 저장(같은 성명이 있으면 수정, reviewId 를 주면 그 행을 수정)
app.post('/api/proposals/:id/reviews', requireAdmin, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) return err(res, 400, '제안 번호가 올바르지 않습니다.', 'VALIDATION');
  const p = await db.getProposal(id);
  if (!p) return err(res, 404, '개선제안을 찾을 수 없습니다.', 'NOT_FOUND');
  const body = req.body || {};
  const reviewerName = String(body.reviewerName == null ? '' : body.reviewerName).trim().replace(/\s+/g, ' ').slice(0, 40);
  if (!reviewerName) return err(res, 400, '심사위원 성명을 입력해 주세요.', 'EMPTY_REVIEWER');
  let reviewDate = String(body.reviewDate == null ? '' : body.reviewDate).trim();
  if (!reviewDate) reviewDate = kstDate(new Date());
  if (!validKstDateStr(reviewDate)) return err(res, 400, '심사일은 YYYY-MM-DD 형식이어야 합니다.', 'BAD_DATE');
  const excluded = body.excluded === true || body.excluded === 'true' || body.excluded === 1 || body.excluded === '1';
  const excludedReason = String(body.excludedReason == null ? '' : body.excludedReason).replace(/\r\n/g, '\n').trim();
  if (excludedReason.length > 200) return err(res, 400, '제척 사유는 200자 이하여야 합니다.', 'TOO_LONG');
  const memo = String(body.memo == null ? '' : body.memo).replace(/\r\n/g, '\n').trim();
  if (memo.length > 500) return err(res, 400, '메모는 500자 이하여야 합니다.', 'TOO_LONG');
  const rawScores = body.scores && typeof body.scores === 'object' && !Array.isArray(body.scores) ? body.scores : {};
  const scores = {};
  let total = 0;
  if (!excluded) {
    for (const c of PROPOSAL_CRITERIA) {
      const v = parseScore10(rawScores[c.key], c.max);
      if (v == null) {
        return err(res, 400, `‘${c.label}’ 점수는 0~${c.max} 사이, 0.1 단위로 입력해 주세요.`, 'BAD_SCORE');
      }
      scores[c.key] = v; total += v;
    }
    total = round1(total);
  }
  let existing = null;
  if (body.reviewId !== undefined && body.reviewId !== null && body.reviewId !== '') {
    const rid = Number(body.reviewId);
    if (!Number.isInteger(rid) || rid <= 0) return err(res, 400, '심사표 번호가 올바르지 않습니다.', 'VALIDATION');
    existing = await db.getProposalReview(rid);
    if (!existing || Number(existing.proposalId) !== id) return err(res, 404, '위원회 심사표를 찾을 수 없습니다.', 'NOT_FOUND');
  } else {
    existing = await db.findProposalReviewByName(id, reviewerName);
  }
  const duplicated = !existing || (existing.reviewerName || '').trim().toLowerCase() === reviewerName.toLowerCase()
    ? null : await db.findProposalReviewByName(id, reviewerName);
  if (duplicated && duplicated.id !== existing.id) {
    return err(res, 409, '같은 성명의 심사표가 이미 있습니다. 그 위원의 심사표를 수정해 주세요.', 'DUPLICATE_REVIEWER');
  }
  const now = nowIso();
  const row = {
    proposal_id: id, reviewer_name: reviewerName, reviewer_id: req.user.id, review_date: reviewDate,
    excluded, excluded_reason: excluded ? excludedReason : '', scores_json: JSON.stringify(scores), total,
    memo, created_at: existing ? existing.createdAt : now, updated_at: now
  };
  let reviewId;
  if (existing) { await db.updateProposalReview(existing.id, row); reviewId = existing.id; }
  else reviewId = await db.insertProposalReview(row);
  if (p.status === 'submitted') {
    await db.updateProposalStatus(id, 'reviewing', now);
    await notifyProposal(req, p, 'reviewing', '');
  }
  await audit(req, 'proposal.review_save', reviewId, { proposal: id, reviewer: reviewerName, excluded, total, updated: !!existing });
  const updated = await db.getProposal(id);
  res.status(existing ? 200 : 201).json({ ...(await proposalDetailPayload(updated, req.user)), reviewId });
});
app.delete('/api/proposals/:id/reviews/:rid', requireAdmin, async (req, res) => {
  const id = Number(req.params.id), rid = Number(req.params.rid);
  if (!Number.isInteger(id) || id <= 0 || !Number.isInteger(rid) || rid <= 0) return err(res, 400, '심사표 번호가 올바르지 않습니다.', 'VALIDATION');
  const p = await db.getProposal(id);
  if (!p) return err(res, 404, '개선제안을 찾을 수 없습니다.', 'NOT_FOUND');
  const rv = await db.getProposalReview(rid);
  if (!rv || Number(rv.proposalId) !== id) return err(res, 404, '위원회 심사표를 찾을 수 없습니다.', 'NOT_FOUND');
  await db.deleteProposalReview(rid);
  await audit(req, 'proposal.review_delete', rid, { proposal: id, reviewer: rv.reviewerName, total: rv.total });
  res.json(await proposalDetailPayload(p, req.user));
});
// 최종 심사표 — 관리자·심사위원장 확정 (적용 범위 5지선다 · 검토 의견 · 등급 조정)
app.patch('/api/proposals/:id/final', requireAdmin, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) return err(res, 400, '제안 번호가 올바르지 않습니다.', 'VALIDATION');
  const existing = await db.getProposal(id);
  if (!existing) return err(res, 404, '개선제안을 찾을 수 없습니다.', 'NOT_FOUND');
  const body = req.body || {};
  let chairName = body.chairName !== undefined ? String(body.chairName == null ? '' : body.chairName).trim() : (existing.chairName || '');
  if (!chairName) chairName = req.user.name || req.user.login_id || '';
  if (chairName.length > 40) return err(res, 400, '심사위원장 성명은 40자 이하여야 합니다.', 'TOO_LONG');
  let finalDate = body.finalDate !== undefined ? String(body.finalDate == null ? '' : body.finalDate).trim() : (existing.finalDate || '');
  if (!finalDate) finalDate = kstDate(new Date());
  if (!validKstDateStr(finalDate)) return err(res, 400, '심사일은 YYYY-MM-DD 형식이어야 합니다.', 'BAD_DATE');
  let appliedScope = body.appliedScope !== undefined ? String(body.appliedScope == null ? '' : body.appliedScope).trim() : (existing.appliedScope || '');
  if (appliedScope && !PROPOSAL_SCOPES.includes(appliedScope)) {
    return err(res, 400, '적용 범위는 전 그룹·일부 그룹·사업팀 내·해당 그룹·해당 없음 중 하나여야 합니다.', 'BAD_SCOPE');
  }
  let adjustedGrade = body.adjustedGrade !== undefined ? String(body.adjustedGrade == null ? '' : body.adjustedGrade).trim() : (existing.adjustedGrade || '');
  if (adjustedGrade && !PROPOSAL_GRADE_BY_KEY[adjustedGrade]) return err(res, 400, '조정 등급은 가·나·다·라 중 하나여야 합니다.', 'BAD_GRADE');
  const reviewOpinion = body.reviewOpinion !== undefined ? String(body.reviewOpinion == null ? '' : body.reviewOpinion).replace(/\r\n/g, '\n').trim() : (existing.reviewOpinion || '');
  if (reviewOpinion.length > 1000) return err(res, 400, '검토 의견은 1000자 이하여야 합니다.', 'TOO_LONG');
  const now = nowIso();
  await db.updateProposalFinal(id, {
    chair_name: chairName, final_date: finalDate, applied_scope: appliedScope, review_opinion: reviewOpinion,
    adjusted_grade: adjustedGrade, final_by: req.user.name || req.user.login_id || '', final_by_id: req.user.id,
    final_at: now, updated_at: now
  });
  if (existing.status !== 'hold') await db.updateProposalStatus(id, 'adopted', now);
  const agg = proposalAggregate(await db.listProposalReviews(id));
  const finalGrade = adjustedGrade || agg.grade || '';
  await audit(req, 'proposal.final', id, { scope: appliedScope, adjustedGrade, finalGrade, total: agg.total, valid: agg.validCount, award: PROPOSAL_AWARD_SCOPES.includes(appliedScope) });
  if (!existing.finalAt) {
    await notify(req, existing.userId, {
      kind: 'proposal', title: '개선제안 최종 심사가 끝났습니다', link: `#/proposals/p/${id}`,
      body: [existing.title, finalGrade && `${finalGrade} 등급`, appliedScope && `적용 범위 ${appliedScope}`].filter(Boolean).join(', ')
    });
  }
  res.json(await proposalDetailPayload(await db.getProposal(id), req.user));
});

/* ------------------------------------------- 2) 위험성평가 근로자 의견청취 */
app.get('/api/risk-opinions', requireAuth, async (req, res) => {
  const status = req.query.status ? String(req.query.status).trim() : '';
  if (status && status !== 'all' && !RISK_STATUS.includes(status)) return err(res, 400, '알 수 없는 상태입니다.', 'BAD_STATUS');
  const level = req.query.level ? String(req.query.level).trim() : '';
  if (level && !RISK_LEVELS.includes(level)) return err(res, 400, '위험수준은 high·mid·low 중 하나여야 합니다.', 'BAD_LEVEL');
  const q = String(req.query.q == null ? '' : req.query.q).trim().slice(0, 80);
  const patrolId = req.query.patrolId ? Number(req.query.patrolId) : undefined;
  const rows = await db.listRiskOpinions({ status: status && status !== 'all' ? status : undefined, level: level || undefined, q: q || undefined, patrolId: Number.isInteger(patrolId) ? patrolId : undefined, limit: 300 });
  res.setHeader('Cache-Control', 'no-store');
  res.json({
    ok: true, levels: RISK_LEVELS.map(k => ({ key: k, label: RISK_LEVEL_LABEL[k] })),
    statuses: RISK_STATUS.map(k => ({ key: k, label: RISK_STATUS_LABEL[k] })),
    summary: await db.riskSummary(), opinions: rows.map(r => riskView(r, req.user))
  });
});
app.get('/api/risk-opinions/export.csv', requireAdmin, async (req, res) => {
  const rows = await db.listRiskOpinionsForExport();
  const header = ['번호', '등록일시', '상태', '위험수준', '구역', '유해·위험요인', '근로자의견', '작성자', '아이디', '사번', '부서', '사진',
    '연계순회점검', '연계점검구역', '조치결과·답변', '조치자', '조치일시', '자필서명'];
  const lines = [header.join(',')];
  for (const r of rows) {
    lines.push([
      r.id, kstFull(r.createdAt), RISK_STATUS_LABEL[r.status] || r.status, RISK_LEVEL_LABEL[r.level] || r.level,
      r.zone, r.hazard, r.opinion, r.userName, r.authorLoginId, r.authorSabun, r.deptPath,
      photoUrlCell(req, r.photoAttachmentId),
      r.patrolId ? `#${r.patrolId}` + (r.patrolZone ? ` ${r.patrolZone}` : '') : '', r.patrolZone || '',
      r.actionResult, r.actionBy, r.actionAt ? kstFull(r.actionAt) : '', r.signatureData ? '제출' : ''
    ].map(csvCell).join(','));
  }
  await audit(req, 'risk.export', null, { count: rows.length });
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="hs2-risk-opinions.csv"');
  res.setHeader('Cache-Control', 'no-store');
  res.send('\uFEFF' + lines.join('\r\n') + '\r\n');
});
/* ---------- v33 공식 양식 CSV — 위험요인 조사(사업장 순회점검) 21문항 ----------
   공식 양식 열 순서: 구분 · 점검내용 · 양호/불량 · 문제점/개선방향 · 위험정도
   한 기록이 21문항 × 1행(긴 형식)으로 펼쳐진다. 기존 기록(21문항 미작성)은 한 행으로 남는다. */
const RISK_CHECKLIST_CSV_HEADER = ['번호', '점검일', '소속', '조사 업무 또는 점검 장소', '근로자 성명',
  '구분', '점검내용', '양호/불량', '문제점/개선방향', '위험정도', '작성자', '상태'];
app.get('/api/risk-opinions/export-checklist.csv', requireAdmin, async (req, res) => {
  const rows = await db.listRiskOpinionsForExport();
  const lines = [RISK_CHECKLIST_CSV_HEADER.map(csvCell).join(',')];
  for (const r of rows) {
    const ck = parseChecklist(r.checklistJson);
    const meta = [r.id, ck && ck.date ? ck.date : '', r.orgPath || '', ck ? ck.place || '' : '', r.workerName || r.userName];
    const tail = [r.userName, RISK_STATUS_LABEL[r.status] || r.status];
    if (!ck || !ck.items.length) {
      lines.push([...meta, '', '(21문항 미작성)', '', '', '', ...tail].map(csvCell).join(','));
      continue;
    }
    const byNo = new Map(ck.items.map(it => [it.no, it]));
    for (const q of RISK_CHECKLIST) {
      const it = byNo.get(q.no);
      const answerLabel = !it ? '미선택' : (it.answer === 'ok' ? '양호' : '불량');
      const bad = it && it.answer === 'bad';
      lines.push([
        ...meta, q.no, q.official, answerLabel,
        bad ? it.problem : '', bad ? (RISK_SEVERITY_LABEL[it.severity] || '') : '', ...tail
      ].map(csvCell).join(','));
    }
  }
  await audit(req, 'risk.export_checklist', null, { count: rows.length });
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="hs2-risk-checklist.csv"');
  res.setHeader('Cache-Control', 'no-store');
  res.send('\uFEFF' + lines.join('\r\n') + '\r\n');
});
// v33 21문항 점검표 본문 검증·정리 (양호/불량 21개 모두 선택 · 불량은 문제점·개선방향 + 상/중/하 필수)
function normalizeRiskChecklist(body) {
  const orgPath = String(body.orgPath == null ? '' : body.orgPath).trim().slice(0, 120);
  const workerName = String(body.workerName == null ? '' : body.workerName).trim().replace(/\s+/g, ' ').slice(0, 40);
  const raw = body.checklist;
  const hasChecklist = raw !== undefined && raw !== null && raw !== '' && !(Array.isArray(raw) && raw.length === 0);
  if (!hasChecklist) return { error: null, orgPath, workerName, checklist_json: '', summary: null };
  if (!Array.isArray(raw)) return { error: { message: '점검표 형식이 올바르지 않습니다.', code: 'BAD_CHECKLIST' } };
  const byNo = new Map();
  for (const item of raw) {
    if (!item || typeof item !== 'object') return { error: { message: '점검표 항목이 올바르지 않습니다.', code: 'BAD_CHECKLIST' } };
    const no = Number(item.no);
    if (!Number.isInteger(no) || !RISK_CHECKLIST_BY_NO[no]) return { error: { message: '점검표 문항 번호는 1~21 이어야 합니다.', code: 'BAD_CHECKLIST' } };
    if (byNo.has(no)) return { error: { message: `문항 ${no}번이 두 번 들어 있습니다.`, code: 'BAD_CHECKLIST' } };
    const answer = item.answer === 'ok' || item.answer === 'bad' ? item.answer : '';
    if (!answer) return { error: { message: `문항 ${no}번의 양호/불량을 선택해 주세요.`, code: 'BAD_CHECKLIST' } };
    let problem = '';
    let severity = '';
    if (answer === 'bad') {
      problem = String(item.problem == null ? '' : item.problem).replace(/\r\n/g, '\n').trim();
      severity = String(item.severity == null ? '' : item.severity).trim();
      if (!problem) return { error: { message: `문항 ${no}번(불량)의 문제점·개선방향을 입력해 주세요.`, code: 'EMPTY_CHECKLIST_PROBLEM' } };
      if (problem.length > 300) return { error: { message: '문제점·개선방향은 문항당 300자 이하여야 합니다.', code: 'TOO_LONG' } };
      if (!RISK_SEVERITIES.includes(severity)) return { error: { message: `문항 ${no}번(불량)의 유해·위험 정도(상·중·하)를 선택해 주세요.`, code: 'BAD_SEVERITY' } };
    }
    byNo.set(no, { no, answer, problem, severity });
  }
  if (byNo.size !== RISK_CHECKLIST.length) {
    return { error: { message: `아직 선택하지 않은 문항이 ${RISK_CHECKLIST.length - byNo.size}개 있습니다. 21문항을 모두 선택해 주세요.`, code: 'INCOMPLETE_CHECKLIST' } };
  }
  let checkDate = String(body.checkDate == null ? '' : body.checkDate).trim();
  if (!checkDate) checkDate = kstDate(new Date());
  if (!validKstDateStr(checkDate)) return { error: { message: '점검일은 YYYY-MM-DD 형식이어야 합니다.', code: 'BAD_DATE' } };
  const place = String(body.place == null ? '' : body.place).replace(/\r\n/g, '\n').trim().slice(0, 120);
  const items = [...byNo.values()].sort((a, b) => a.no - b.no);
  const ok = items.filter(i => i.answer === 'ok').length;
  const bad = items.filter(i => i.answer === 'bad').length;
  return {
    error: null, orgPath, workerName, checklist_json: JSON.stringify({ date: checkDate, weekday: weekdayKr(checkDate), place, items }),
    summary: { ok, bad, total: RISK_CHECKLIST.length }
  };
}
app.post('/api/risk-opinions', requireAuth, async (req, res) => {
  const body = req.body || {};
  const zone = String(body.zone == null ? '' : body.zone).trim().slice(0, 60);
  const hazard = String(body.hazard == null ? '' : body.hazard).replace(/\r\n/g, '\n').trim();
  const level = String(body.level == null ? '' : body.level).trim();
  const opinion = String(body.opinion == null ? '' : body.opinion).replace(/\r\n/g, '\n').trim();
  if (!zone) return err(res, 400, '구역을 선택해 주세요.', 'EMPTY_ZONE');
  if (!hazard) return err(res, 400, '유해·위험요인을 입력해 주세요.', 'EMPTY_HAZARD');
  if (hazard.length > 500) return err(res, 400, '유해·위험요인은 500자 이하로 입력해 주세요.', 'TOO_LONG');
  if (!RISK_LEVELS.includes(level)) return err(res, 400, '위험수준을 선택해 주세요(상·중·하).', 'BAD_LEVEL');
  if (opinion.length > 1000) return err(res, 400, '근로자 의견은 1000자 이하로 입력해 주세요.', 'TOO_LONG');
  const photo = parsePhotoId(body.photoAttachmentId);
  if (photo.error) return err(res, 400, photo.error, 'VALIDATION');
  const photoErr = await checkPhotoAttachment(photo.id);
  if (photoErr) return err(res, 400, photoErr, 'BAD_PHOTO');
  let patrolId = null;
  if (body.patrolId !== undefined && body.patrolId !== null && body.patrolId !== '' && body.patrolId !== 'none') {
    const pid = Number(body.patrolId);
    if (!Number.isInteger(pid) || pid <= 0) return err(res, 400, '연계할 순회점검 번호가 올바르지 않습니다.', 'BAD_PATROL');
    const ins = await db.getInspection(pid);
    if (!ins) return err(res, 400, '연계할 순회점검 기록을 찾을 수 없습니다.', 'BAD_PATROL');
    patrolId = pid;
  }
  const sig = tbmSignError(body.signatureData);
  if (sig) return err(res, 400, sig.error, sig.code);
  const chk = normalizeRiskChecklist(body);
  if (chk.error) return err(res, 400, chk.error.message, chk.error.code);
  const now = nowIso();
  const id = await db.insertRiskOpinion({
    zone, hazard, level, opinion, photo_attachment_id: photo.id, patrol_id: patrolId,
    signature_data: String(body.signatureData).trim(), user_id: req.user.id,
    user_name: req.user.name || req.user.login_id, dept_path: deptPathOf(req.user),
    org_path: chk.orgPath || deptPathOf(req.user), worker_name: chk.workerName || req.user.name || req.user.login_id,
    checklist_json: chk.checklist_json,
    status: patrolId ? 'linked' : 'open', created_at: now, updated_at: now
  });
  await audit(req, 'risk.create', id, { zone, level, patrol: patrolId || '', photo: photo.id,
    ...(chk.summary ? { checklist: `양호 ${chk.summary.ok} · 불량 ${chk.summary.bad}` } : {}) });
  res.status(201).json({ ok: true, opinion: riskView(await db.getRiskOpinion(id), req.user) });
});

/* ============================================================
   v34 위험요인 조사(사업장 순회점검) 문서 출력 (관리자) — 엑셀(요약+건별 21문항 시트) · 워드 · 인쇄 데이터
   ============================================================ */
app.get('/api/risk-opinions/export.xlsx', requireAdmin, async (req, res) => {
  const q = parseRangeQuery(req);
  if (q.error) return err(res, 400, q.error, 'BAD_DATE');
  q.zone = req.query.zone ? String(req.query.zone).trim() : '';
  const recs = await buildRiskExportRecords(req, q);
  const buf = await riskAdminWorkbook(recs, q);
  await audit(req, 'risk.export_xlsx', null, { count: recs.length, from: q.from, to: q.to, zone: q.zone });
  sendDocFile(res, buf, `hs2-risk-checklist-admin-${todayKstLabel().replace(/-/g, '')}.xlsx`, XLSX_MIME);
});
app.get('/api/risk-opinions/export.docx', requireAdmin, async (req, res) => {
  const q = parseRangeQuery(req);
  if (q.error) return err(res, 400, q.error, 'BAD_DATE');
  q.zone = req.query.zone ? String(req.query.zone).trim() : '';
  const recs = await buildRiskExportRecords(req, q);
  const buf = await office.riskBulkDocx(recs);
  await audit(req, 'risk.export_docx', null, { count: recs.length, from: q.from, to: q.to, bulk: true });
  sendDocFile(res, buf, `hs2-risk-checklist-${todayKstLabel().replace(/-/g, '')}.docx`, DOCX_MIME);
});
app.get('/api/risk-opinions/export-data', requireAdmin, async (req, res) => {
  const q = parseRangeQuery(req);
  if (q.error) return err(res, 400, q.error, 'BAD_DATE');
  q.zone = req.query.zone ? String(req.query.zone).trim() : '';
  const items = await buildRiskExportRecords(req, q);
  res.setHeader('Cache-Control', 'no-store');
  res.json({ ok: true, from: q.from, to: q.to, count: items.length, items, checklist: RISK_CHECKLIST, severityLabel: RISK_SEVERITY_LABEL });
});
app.get('/api/risk-opinions/:id/export.docx', requireAdmin, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) return err(res, 400, '의견 번호가 올바르지 않습니다.', 'VALIDATION');
  const o = await db.getRiskOpinion(id);
  if (!o) return err(res, 404, '의견청취 기록을 찾을 수 없습니다.', 'NOT_FOUND');
  const full = (await db.listRiskOpinionsForExport(50000)).find(x => Number(x.id) === id);
  const rec = { ...riskView(full || o, req.user), patrolZone: full ? full.patrolZone : '', patrolContent: full ? full.patrolContent : '' };
  const buf = await office.riskDocx(rec);
  await audit(req, 'risk.export_docx', id, { bulk: false });
  sendDocFile(res, buf, `hs2-risk-checklist-${id}.docx`, DOCX_MIME);
});

app.get('/api/risk-opinions/:id', requireAuth, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) return err(res, 400, '의견 번호가 올바르지 않습니다.', 'VALIDATION');
  const o = await db.getRiskOpinion(id);
  if (!o) return err(res, 404, '의견청취 기록을 찾을 수 없습니다.', 'NOT_FOUND');
  let patrol = null;
  if (o.patrolId) {
    const ins = await db.getInspection(o.patrolId);
    if (ins) patrol = { id: ins.id, zone: ins.zone, content: ins.content, createdAt: ins.createdAt, createdLabel: kstShort(ins.createdAt), authorName: ins.authorName };
  }
  res.setHeader('Cache-Control', 'no-store');
  res.json({ ok: true, opinion: riskView(o, req.user), patrol });
});
app.patch('/api/risk-opinions/:id', requireAdmin, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) return err(res, 400, '의견 번호가 올바르지 않습니다.', 'VALIDATION');
  const existing = await db.getRiskOpinion(id);
  if (!existing) return err(res, 404, '의견청취 기록을 찾을 수 없습니다.', 'NOT_FOUND');
  const body = req.body || {};
  let status = body.status !== undefined && body.status !== '' ? String(body.status).trim() : existing.status;
  let patrolId = existing.patrolId;
  if (body.patrolId !== undefined) {
    if (body.patrolId === null || body.patrolId === '' || body.patrolId === 'none') patrolId = null;
    else {
      const pid = Number(body.patrolId);
      if (!Number.isInteger(pid) || pid <= 0) return err(res, 400, '연계할 순회점검 번호가 올바르지 않습니다.', 'BAD_PATROL');
      if (!(await db.getInspection(pid))) return err(res, 400, '연계할 순회점검 기록을 찾을 수 없습니다.', 'BAD_PATROL');
      patrolId = pid;
    }
    if (body.status === undefined) status = patrolId ? (existing.status === 'resolved' ? 'resolved' : 'linked') : (existing.status === 'linked' ? 'open' : existing.status);
  }
  if (!RISK_STATUS.includes(status)) return err(res, 400, '상태는 open(검토 중)·linked(순회점검 연계)·resolved(조치 완료) 중 하나여야 합니다.', 'BAD_STATUS');
  const actionResult = body.actionResult !== undefined ? String(body.actionResult == null ? '' : body.actionResult).replace(/\r\n/g, '\n').trim() : existing.actionResult;
  if (actionResult.length > 2000) return err(res, 400, '조치결과·답변은 2000자 이하로 입력해 주세요.', 'TOO_LONG');
  if (status === 'resolved' && !actionResult) return err(res, 400, '조치 완료 처리 시 조치결과·답변을 입력해 주세요.', 'EMPTY_ACTION');
  const now = nowIso();
  const resolvedNow = status === 'resolved';
  await db.updateRiskOpinion(id, {
    status, action_result: actionResult,
    action_by: resolvedNow ? (req.user.name || req.user.login_id) : (existing.actionBy || ''),
    action_by_id: resolvedNow ? req.user.id : existing.actionById,
    action_at: resolvedNow ? (existing.status === 'resolved' && existing.actionAt ? existing.actionAt : now) : null,
    patrol_id: patrolId, updated_at: now
  });
  await audit(req, 'risk.update', id, { status, from: existing.status, patrol: patrolId || '', resolved: resolvedNow });
  if (status !== existing.status) {
    const title = { resolved: '올려 주신 위험요인 의견을 조치했습니다', linked: '올려 주신 위험요인 의견을 순회점검과 연계했습니다', open: '올려 주신 위험요인 의견을 다시 검토합니다' }[status];
    await notify(req, existing.userId, { kind: 'risk', title, body: resolvedNow ? actionResult : existing.hazard, link: `#/risk-voice/p/${id}` });
  }
  res.json({ ok: true, opinion: riskView(await db.getRiskOpinion(id), req.user) });
});

/* ------------------------------------------- 3) 안전지킴이 활동일지 */
app.get('/api/keeper-logs', requireAuth, async (req, res) => {
  const status = req.query.status ? String(req.query.status).trim() : '';
  if (status && status !== 'all' && !KEEPER_STATUS.includes(status)) return err(res, 400, '알 수 없는 상태입니다.', 'BAD_STATUS');
  const date = req.query.date ? String(req.query.date).trim() : '';
  if (date && !validKstDateStr(date)) return err(res, 400, '활동일은 YYYY-MM-DD 형식이어야 합니다.', 'BAD_DATE');
  const from = req.query.from ? String(req.query.from).trim() : '';
  const to = req.query.to ? String(req.query.to).trim() : '';
  if ((from && !validKstDateStr(from)) || (to && !validKstDateStr(to))) return err(res, 400, '기간은 YYYY-MM-DD 형식이어야 합니다.', 'BAD_DATE');
  const q = String(req.query.q == null ? '' : req.query.q).trim().slice(0, 80);
  const rows = await db.listKeeperLogs({
    status: status && status !== 'all' ? status : undefined, date: date || undefined,
    from: from || undefined, to: to || undefined, q: q || undefined, limit: 300
  });
  const authorCache = new Map();
  for (const r of rows) {
    if (!authorCache.has(r.userId)) authorCache.set(r.userId, await db.findUserById(r.userId));
    const u = authorCache.get(r.userId);
    if (u) { r.sabun = u.sabun || ''; r.position = u.position || ''; }
  }
  res.setHeader('Cache-Control', 'no-store');
  res.json({
    ok: true, statuses: KEEPER_STATUS.map(k => ({ key: k, label: KEEPER_STATUS_LABEL[k] })),
    items: KEEPER_ITEMS.map(k => ({ key: k, label: KEEPER_ITEM_LABEL[k] })),
    states: KEEPER_STATES.map(k => ({ key: k, label: KEEPER_STATE_LABEL[k] })),
    summary: await db.keeperSummary(), logs: rows.map(r => keeperView(r, req.user))
  });
});
app.get('/api/keeper-logs/export.csv', requireAdmin, async (req, res) => {
  const rows = await db.listKeeperLogsForExport();
  const header = ['번호', '활동일', '근무조', '구역', '지킴이', '아이디', '사번', '부서',
    '① 개인보호구 착용', '② 검색대·장비 안전', '③ 통로·바닥 전도예방', '④ 화재·난방기구', '⑤ 비상구·소화기', '⑥ 한랭·온열질환 예방',
    '계도·시정 내용', '특이사항', '사진', '자필서명', '확인상태', '확인 코멘트', '확인자', '확인일시', '제출일시'];
  const lines = [header.join(',')];
  for (const r of rows) {
    const it = r.items || {};
    lines.push([
      r.id, r.logDate, r.shift, r.zone, r.userName, r.authorLoginId, r.authorSabun, r.deptPath,
      ...KEEPER_ITEMS.map(k => KEEPER_STATE_LABEL[it[k]] || it[k] || ''),
      r.guidance, r.notes, photoUrlCell(req, r.photoAttachmentId), r.signatureData ? '제출' : '',
      KEEPER_STATUS_LABEL[r.status] || r.status, r.confirmComment, r.confirmedBy,
      r.confirmedAt ? kstFull(r.confirmedAt) : '', kstFull(r.createdAt)
    ].map(csvCell).join(','));
  }
  await audit(req, 'keeper.export', null, { count: rows.length });
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="hs2-keeper-logs.csv"');
  res.setHeader('Cache-Control', 'no-store');
  res.send('\uFEFF' + lines.join('\r\n') + '\r\n');
});
app.post('/api/keeper-logs', requireAuth, async (req, res) => {
  const body = req.body || {};
  const logDate = body.logDate ? String(body.logDate).trim() : kstDate();
  if (!validKstDateStr(logDate)) return err(res, 400, '활동일은 YYYY-MM-DD 형식이어야 합니다.', 'BAD_DATE');
  const shift = String(body.shift == null ? '' : body.shift).trim();
  if (!KEEPER_SHIFTS.includes(shift)) return err(res, 400, '근무조를 선택해 주세요(주간·야간·교대).', 'BAD_SHIFT');
  const zone = String(body.zone == null ? '' : body.zone).trim().slice(0, 60);
  if (!zone) return err(res, 400, '구역을 선택해 주세요.', 'EMPTY_ZONE');
  const rawItems = body.items === undefined || body.items === null ? { ppe: 'ok', equip: 'ok', floor: 'ok', fire: 'ok', exit: 'ok', thermal: 'ok' } : body.items;
  if (!rawItems || typeof rawItems !== 'object' || Array.isArray(rawItems)) return err(res, 400, '6대 점검항목을 모두 선택해 주세요.', 'EMPTY_ITEMS');
  const items = {};
  for (const k of KEEPER_ITEMS) {
    const v = rawItems[k] === undefined ? 'ok' : String(rawItems[k]).trim();
    if (!KEEPER_STATES.includes(v)) return err(res, 400, `점검항목(${KEEPER_ITEM_LABEL[k]}) 값은 ok·warn·bad 중 하나여야 합니다.`, 'BAD_ITEM');
    items[k] = v;
  }
  const guidance = String(body.guidance == null ? '' : body.guidance).replace(/\r\n/g, '\n').trim();
  const notes = String(body.notes == null ? '' : body.notes).replace(/\r\n/g, '\n').trim();
  if (guidance.length > 1000 || notes.length > 1000) return err(res, 400, '계도·시정 내용과 특이사항은 1000자 이하로 입력해 주세요.', 'TOO_LONG');
  const photo = parsePhotoId(body.photoAttachmentId);
  if (photo.error) return err(res, 400, photo.error, 'VALIDATION');
  const photoErr = await checkPhotoAttachment(photo.id);
  if (photoErr) return err(res, 400, photoErr, 'BAD_PHOTO');
  const sig = tbmSignError(body.signatureData);
  if (sig) return err(res, 400, sig.error, sig.code);
  // v34 — 안전지킴이 활동보고서 통합양식 (Ⅰ~Ⅴ)
  const v34 = await normalizeKeeperV34(body);
  if (v34.error) return err(res, 400, v34.error, v34.code || 'VALIDATION');
  const now = nowIso();
  const id = await db.insertKeeperLog({
    log_date: logDate, shift, zone, user_id: req.user.id,
    user_name: req.user.name || req.user.login_id, dept_path: deptPathOf(req.user),
    items, guidance, notes, photo_attachment_id: photo.id, signature_data: String(body.signatureData).trim(),
    status: 'pending', created_at: now, updated_at: now,
    ...v34.fields
  });
  let proposalId = null;
  if (v34.proposal && v34.proposal.linked) {
    proposalId = await createProposalFromKeeper(v34.proposal, { zone, user: req.user, now });
    await db.updateKeeperLogProposal(id, proposalId, v34.fields.proposal_json);
  }
  await audit(req, 'keeper.create', id, { logDate, shift, zone, items, photo: photo.id,
    risk: v34.fields.risk_score ? `${v34.fields.likelihood}×${v34.fields.severity}=${v34.fields.risk_score} (${v34.fields.risk_level})` : '',
    proposal: proposalId || '' });
  const savedLog = await attachKeeperAuthor(await db.getKeeperLog(id));
  res.status(201).json({ ok: true, log: keeperView(savedLog, req.user), proposalId });
});

/* ============================================================
   v34 안전지킴이 활동보고서 문서 출력 (관리자) — 엑셀 · 워드(건당 1페이지) · 인쇄 데이터
   ============================================================ */
app.get('/api/keeper-logs/export.xlsx', requireAdmin, async (req, res) => {
  const q = parseRangeQuery(req);
  if (q.error) return err(res, 400, q.error, 'BAD_DATE');
  q.zone = req.query.zone ? String(req.query.zone).trim() : '';
  const recs = await buildKeeperExportRecords(req, q);
  const buf = await keeperAdminWorkbook(recs, q);
  await audit(req, 'keeper.export_xlsx', null, { count: recs.length, from: q.from, to: q.to, zone: q.zone });
  sendDocFile(res, buf, `hs2-keeper-reports-${todayKstLabel().replace(/-/g, '')}.xlsx`, XLSX_MIME);
});
app.get('/api/keeper-logs/export.docx', requireAdmin, async (req, res) => {
  const q = parseRangeQuery(req);
  if (q.error) return err(res, 400, q.error, 'BAD_DATE');
  q.zone = req.query.zone ? String(req.query.zone).trim() : '';
  const recs = await buildKeeperExportRecords(req, q);
  if (recs.length <= 40) { for (const rec of recs) await attachKeeperPhotos(rec); }
  const buf = await office.keeperBulkDocx(recs);
  await audit(req, 'keeper.export_docx', null, { count: recs.length, from: q.from, to: q.to, bulk: true });
  sendDocFile(res, buf, `hs2-keeper-reports-${todayKstLabel().replace(/-/g, '')}.docx`, DOCX_MIME);
});
app.get('/api/keeper-logs/export-data', requireAdmin, async (req, res) => {
  const q = parseRangeQuery(req);
  if (q.error) return err(res, 400, q.error, 'BAD_DATE');
  q.zone = req.query.zone ? String(req.query.zone).trim() : '';
  const items = await buildKeeperExportRecords(req, q);
  res.setHeader('Cache-Control', 'no-store');
  res.json({ ok: true, from: q.from, to: q.to, count: items.length, items,
    riskLevels: office.KEEPER_RISK_LEVELS, measureDefs: office.KEEPER_MEASURES });
});
app.get('/api/keeper-logs/:id/export.docx', requireAdmin, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) return err(res, 400, '활동보고서 번호가 올바르지 않습니다.', 'VALIDATION');
  const l = await db.getKeeperLog(id);
  if (!l) return err(res, 404, '활동보고서를 찾을 수 없습니다.', 'NOT_FOUND');
  await attachKeeperAuthor(l);
  const rec = keeperView(l, req.user);
  await attachKeeperPhotos(rec);
  const buf = await office.keeperDocx(rec);
  await audit(req, 'keeper.export_docx', id, { bulk: false });
  sendDocFile(res, buf, `hs2-keeper-report-${id}.docx`, DOCX_MIME);
});

app.get('/api/keeper-logs/:id', requireAuth, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) return err(res, 400, '활동보고서 번호가 올바르지 않습니다.', 'VALIDATION');
  const l = await db.getKeeperLog(id);
  if (!l) return err(res, 404, '활동보고서를 찾을 수 없습니다.', 'NOT_FOUND');
  await attachKeeperAuthor(l);
  res.setHeader('Cache-Control', 'no-store');
  res.json({ ok: true, log: keeperView(l, req.user), items: KEEPER_ITEMS.map(k => ({ key: k, label: KEEPER_ITEM_LABEL[k] })),
    riskLevels: office.KEEPER_RISK_LEVELS, measureDefs: office.KEEPER_MEASURES });
});
app.patch('/api/keeper-logs/:id/confirm', requireAdmin, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) return err(res, 400, '활동보고서 번호가 올바르지 않습니다.', 'VALIDATION');
  const existing = await db.getKeeperLog(id);
  if (!existing) return err(res, 404, '활동보고서를 찾을 수 없습니다.', 'NOT_FOUND');
  if (existing.status === 'confirmed') return res.json({ ok: true, log: keeperView(existing, req.user), unchanged: true });
  const body = req.body || {};
  const comment = String(body.comment == null ? '' : body.comment).replace(/\r\n/g, '\n').trim();
  if (comment.length > 1000) return err(res, 400, '확인 코멘트는 1000자 이하로 입력해 주세요.', 'TOO_LONG');
  const now = nowIso();
  await db.confirmKeeperLog(id, {
    status: 'confirmed', confirm_comment: comment,
    confirmed_by: req.user.name || req.user.login_id, confirmed_by_id: req.user.id,
    confirmed_at: now, updated_at: now
  });
  await audit(req, 'keeper.confirm', id, { logDate: existing.logDate, by: req.user.login_id, hasComment: !!comment });
  await notify(req, existing.userId, {
    kind: 'keeper', title: '제출하신 활동보고서를 확인했습니다', link: `#/keeper/p/${id}`,
    body: `${kstMonthDay(existing.logDate)} ${existing.zone || ''} 활동${comment ? `. 확인 의견: ${comment}` : ''}`
  });
  res.json({ ok: true, log: keeperView(await attachKeeperAuthor(await db.getKeeperLog(id)), req.user) });
});

/* ------------------------------------------- 홈 4대 실무 실시간 건수 */
app.get('/api/work-summary', requireAuth, async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.json({ ok: true, ...(await db.workSummary(req.user.id)), generatedAt: nowIso() });
});

/* ------------------------------------------- v40 개인 알림 · 할 일 (#/inbox) */
// 알림은 '내 기록에 생긴 변화'만 보낸다. 본인이 직접 처리한 일은 알리지 않고,
// 알림 저장에 실패해도 원래 작업(심사·확인 등)은 그대로 끝낸다.
function clipText(s, n) {
  const t = String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
  return t.length > n ? t.slice(0, n - 1) + '…' : t;
}
function kstMonthDay(dateStr) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(dateStr || ''));
  return m ? `${Number(m[2])}월 ${Number(m[3])}일` : '';
}
// 안전보건 일정은 다음 해까지 이어지므로 올해가 아니면 연도를 붙인다.
function kstDayLabel(dateStr) {
  const s = String(dateStr || ''), md = kstMonthDay(s);
  return md && s.slice(0, 4) !== kstDate(new Date()).slice(0, 4) ? `${s.slice(0, 4)}년 ${md}` : md;
}
async function notify(req, userId, n) {
  const uid = Number(userId);
  if (!uid || (req.user && uid === Number(req.user.id))) return;
  try {
    await db.insertNotification({ user_id: uid, kind: n.kind, title: n.title, body: clipText(n.body, 120), link: n.link || '', created_at: nowIso() });
  } catch (e) { console.error('[notify] 저장 실패:', e && e.message ? e.message : e); }
}
// 새 공지는 전 직원에게 알린다. 상단에 고정한 필독 공지는 '할 일'에 뜨므로 알림을 따로 보내지 않는다.
async function notifyNewNotice(req, id, fields) {
  if (fields.kind !== 'notice' || fields.pinned) return;
  try {
    await db.insertNotificationForAll({ kind: 'notice', title: '새 공지가 올라왔습니다', body: clipText(fields.title, 120), link: `#/notice/p/${id}`, created_at: nowIso() }, req.user.id);
  } catch (e) { console.error('[notify] 새 공지 알림 저장 실패:', e && e.message ? e.message : e); }
}
async function notifyProposal(req, p, status, extra) {
  const title = {
    reviewing: '개선제안 심사를 시작했습니다', adopted: '개선제안이 채택되었습니다',
    hold: '개선제안이 보류되었습니다', submitted: '개선제안을 다시 접수했습니다'
  }[status];
  await notify(req, p.userId, { kind: 'proposal', title, body: [p.title, extra].filter(Boolean).join(', '), link: `#/proposals/p/${p.id}` });
}
function notificationView(n) {
  return { id: n.id, kind: n.kind, title: n.title, body: n.body, link: n.link, createdAt: n.createdAt, timeLabel: kstShort(n.createdAt), read: !!n.readAt };
}
function ddayLabel(left) {
  if (left == null) return '';
  if (left < 0) return `${-left}일 지남`;
  return left === 0 ? '오늘까지' : `${left}일 남음`;
}
function dutyView(d, today) {
  const st = duties.dutyState(d, today);
  return {
    ...d, ...st, ddayLabel: ddayLabel(st.daysLeft),
    cycleLabel: duties.DUTY_CYCLE_LABEL[d.cycle] || d.cycle,
    nextDueLabel: kstDayLabel(d.nextDue), lastDoneLabel: kstDayLabel(d.lastDone)
  };
}
// 할 일은 저장하지 않고 볼 때마다 실제 기록에서 계산한다(처리하면 바로 사라진다). 한 줄이 한 건이다.
async function buildTodos(user) {
  const today = kstDate(new Date());
  const since = new Date(Date.now() - 2 * 86400000).toISOString();
  const [tbms, hands, notices] = await Promise.all([
    db.listTbmToSign(user.id, 10), db.listHandoversToAck(user.id, user.team, since, 5), db.listNoticesToAck(user.id, 10)
  ]);
  const late = [], now = [], soon = [];
  if (isAdmin(user)) {
    const [pend, dueRows] = await Promise.all([db.adminPending(), db.listDutiesDue(kstShiftDate(today, duties.SOON_MAX_DAYS), 100)]);
    for (const row of dueRows) {
      const d = dutyView(row, today);
      if (d.state !== 'late' && d.state !== 'soon') continue;
      (d.state === 'late' ? late : soon).push({
        key: `duty-${d.id}`, type: 'duty', title: d.title, body: `${d.category}, 예정일 ${d.nextDueLabel}`,
        status: d.ddayLabel, tone: d.state === 'late' ? 'late' : 'soon', link: `#/duties/p/${d.id}`
      });
    }
    const wait = (p, type, title, link) => {
      if (!p.count) return;
      const days = p.oldest ? Math.max(0, duties.diffDays(kstDate(new Date(p.oldest)), today)) : 0;
      now.push({ key: `admin-${type}`, type, title, body: days ? `가장 오래된 접수가 ${days}일 지났습니다.` : '오늘 접수했습니다.', status: `${p.count}건`, tone: 'now', count: p.count, link });
    };
    wait(pend.risk, 'risk', '위험요인 의견 조치하기', '#/risk-voice?tab=list');
    wait(pend.keeper, 'keeper', '안전지킴이 활동보고서 확인하기', '#/keeper?tab=list');
    wait(pend.proposals, 'proposal', '개선제안 심사하기', '#/proposals?tab=list');
    wait(pend.feedback, 'feedback', '포털 건의 처리하기', '#/admin/overview');
  }
  const mine = [];
  for (const t of tbms) mine.push({ key: `tbm-${t.id}`, type: 'tbm', title: 'TBM 서명하기', body: `${kstMonthDay(t.tbmDate)} ${t.title}`, status: t.tbmDate < today ? '서명 늦음' : '서명 대기', tone: t.tbmDate < today ? 'late' : 'now', link: `#/tbm/p/${t.id}` });
  for (const h of hands) mine.push({ key: `handover-${h.id}`, type: 'handover', title: '인수인계 확인하기', body: `${h.zone} ${h.shift}: ${clipText(h.content, 60)}`, status: '확인 대기', tone: 'now', link: '#/handover' });
  for (const n of notices) mine.push({ key: `notice-${n.id}`, type: 'notice', title: '필독 공지 확인하기', body: n.title, status: '확인 전', tone: 'now', link: `#/notice/p/${n.id}` });
  if (Number(user.must_change_password) === 1) soon.push({ key: 'password', type: 'account', title: '초기 비밀번호 바꾸기', body: '처음 받은 비밀번호를 그대로 쓰고 있습니다.', status: '권장', tone: 'soon', link: '#/me' });
  return [...mine.filter(x => x.tone === 'late'), ...late, ...mine.filter(x => x.tone !== 'late'), ...now, ...soon];
}
async function inboxBrief(user) {
  const [todos, unread] = await Promise.all([buildTodos(user), db.countUnreadNotifications(user.id)]);
  return { todoCount: todos.length, unread, first: todos[0] || null };
}
app.get('/api/inbox/count', requireAuth, async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.json({ ok: true, inbox: await inboxBrief(req.user) });
});
app.get('/api/inbox', requireAuth, async (req, res) => {
  const [todos, notifications, unread] = await Promise.all([
    buildTodos(req.user), db.listNotifications(req.user.id, 60), db.countUnreadNotifications(req.user.id)
  ]);
  res.setHeader('Cache-Control', 'no-store');
  res.json({ ok: true, todos, notifications: notifications.map(notificationView), inbox: { todoCount: todos.length, unread, first: todos[0] || null } });
});
// 읽음 처리 — {ids:[1,2]} 는 그 알림만, {all:true} 는 전부. 다른 사람의 알림 번호는 무시된다.
app.post('/api/notifications/read', requireAuth, async (req, res) => {
  const body = req.body || {};
  let ids = null;
  if (body.all !== true) {
    if (!Array.isArray(body.ids)) return err(res, 400, '읽음으로 바꿀 알림을 골라 주세요.', 'VALIDATION');
    ids = [...new Set(body.ids.map(Number).filter(n => Number.isInteger(n) && n > 0))].slice(0, 200);
  }
  const changed = await db.markNotificationsRead(req.user.id, ids, nowIso());
  res.json({ ok: true, changed, unread: await db.countUnreadNotifications(req.user.id) });
});

/* 내 기록 — 내가 올린 제안·의견·일지·인수인계·서명이 지금 어느 단계인지 */
app.get('/api/my-records', requireAuth, async (req, res) => {
  const r = await db.listMyRecords(req.user.id, 40);
  const items = [];
  const push = (type, typeLabel, id, title, meta, link, at, steps, step, statusLabel, tone) =>
    items.push({ key: `${type}-${id}`, type, typeLabel, id, title: clipText(title, 80), meta, link, at, timeLabel: kstShort(at), steps, step, done: step >= steps.length, statusLabel, tone });
  for (const p of r.proposals) {
    const step = { submitted: 1, reviewing: 2, adopted: 3, hold: 3 }[p.status] || 1;
    push('proposal', '개선제안', p.id, p.title, p.category || '', `#/proposals/p/${p.id}`, p.createdAt, ['접수', '심사', p.status === 'hold' ? '보류' : '채택'], step,
      PROPOSAL_STATUS_LABEL[p.status] || '', { adopted: 'ok', hold: 'off' }[p.status] || 'now');
  }
  for (const o of r.risks) {
    const step = { open: 1, linked: 2, resolved: 3 }[o.status] || 1;
    push('risk', '위험요인 의견', o.id, o.hazard, o.zone, `#/risk-voice/p/${o.id}`, o.createdAt, ['접수', '점검 연계', '조치'], step,
      RISK_STATUS_LABEL[o.status] || '', o.status === 'resolved' ? 'ok' : 'now');
  }
  for (const k of r.keepers) {
    push('keeper', '안전지킴이', k.id, `${kstMonthDay(k.logDate)} 활동보고서`, [k.zone, k.shift].filter(Boolean).join(' '), `#/keeper/p/${k.id}`, k.createdAt, ['제출', '확인'], k.status === 'confirmed' ? 2 : 1,
      KEEPER_STATUS_LABEL[k.status] || '', k.status === 'confirmed' ? 'ok' : 'now');
  }
  for (const h of r.handovers) {
    push('handover', '인수인계', h.id, h.content, `${h.zone} ${h.shift}`, '#/handover', h.createdAt, ['작성', '확인'], h.ackAt ? 2 : 1,
      h.ackAt ? `${h.ackByName} 님 확인` : '확인 대기', h.ackAt ? 'ok' : 'now');
  }
  for (const t of r.tbms) push('tbm', 'TBM 서명', t.id, t.title, `${kstMonthDay(t.tbmDate)} ${t.zone}`, `#/tbm/p/${t.id}`, t.signedAt, ['서명'], 1, '서명 완료', 'ok');
  items.sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0));
  res.setHeader('Cache-Control', 'no-store');
  res.json({ ok: true, items: items.slice(0, 100), waiting: items.filter(i => !i.done).length });
});

/* ------------------------------------------- v40 안전보건 일정 (#/duties) · 관리자 */
// 법정 점검·회의·교육·검진을 주기와 근거까지 함께 관리한다. 날짜 계산과 기본 항목은 duties.js 에 있다.
const DUTY_MAX = { title: 120, category: 20, ownerName: 40, basis: 300, basisUrl: 500, note: 500, memo: 1000 };   // 화면 입력칸의 maxlength 와 같게 유지
function dutyFieldsFromBody(body, existing) {
  const f = {}, has = k => body[k] !== undefined;
  const text = (k, label, required) => {
    const v = String(body[k] == null ? '' : body[k]).replace(/\r\n/g, '\n').trim();
    if (required && !v) return `${label}을 입력해 주세요.`;
    if (v.length > DUTY_MAX[k]) return `${label}은 ${DUTY_MAX[k]}자 이하로 입력해 주세요.`;
    f[{ ownerName: 'owner_name', basisUrl: 'basis_url' }[k] || k] = v;
    return null;
  };
  for (const [k, label, required] of [['title', '일정 이름', true], ['category', '분류 이름', false], ['ownerName', '담당자 이름', false], ['basis', '근거 내용', false], ['basisUrl', '근거 주소 글', false], ['note', '안내 글', false]]) {
    if (!has(k) && (existing || !required)) continue;
    const e = text(k, label, required);
    if (e) return { error: e, code: required && !f.title ? 'EMPTY_TITLE' : 'TOO_LONG' };
  }
  if (f.basis_url && !/^https?:\/\/\S+$/i.test(f.basis_url)) return { error: '근거 주소는 http 또는 https로 시작해야 합니다.', code: 'BAD_URL' };
  if (has('cycle') || !existing) {
    const c = String(body.cycle || '').trim();
    if (!duties.DUTY_CYCLE_KEYS.includes(c)) return { error: '주기를 골라 주세요.', code: 'BAD_CYCLE' };
    f.cycle = c;
  }
  if (has('nextDue') || !existing) {
    const d = String(body.nextDue || '').trim();
    if (!validKstDateStr(d)) return { error: '다음 예정일을 골라 주세요.', code: 'BAD_DATE' };
    f.next_due = d;
  }
  if (has('checkNeeded')) f.check_needed = parseBoolFlag(body.checkNeeded) ? 1 : 0;
  if (has('active')) f.active = parseBoolFlag(body.active) === false ? 0 : 1;
  return { fields: f };
}
function dutyLogView(l) {
  return { ...l, doneLabel: kstDayLabel(l.doneDate), dueLabel: kstDayLabel(l.dueDate), photoUrl: l.attachmentId ? `/api/attachments/${l.attachmentId}/view` : null };
}
async function dutyFromParam(req, res) {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) { err(res, 400, '일정 번호가 올바르지 않습니다.', 'VALIDATION'); return null; }
  const d = await db.getDuty(id);
  if (!d) { err(res, 404, '안전보건 일정을 찾을 수 없습니다.', 'NOT_FOUND'); return null; }
  return d;
}
app.get('/api/duties', requireAdmin, async (req, res) => {
  const today = kstDate(new Date());
  const items = (await db.listDuties({ includeInactive: true })).map(d => dutyView(d, today));
  const have = new Set(items.map(d => d.tplKey).filter(Boolean));
  const n = st => items.filter(d => d.state === st).length;
  res.setHeader('Cache-Control', 'no-store');
  res.json({
    ok: true, today, items, summary: { total: items.filter(d => d.active).length, late: n('late'), soon: n('soon'), ok: n('ok') },
    cycles: duties.DUTY_CYCLES, categories: duties.DUTY_CATEGORIES, basisCheckedAt: duties.BASIS_CHECKED_AT,
    templates: duties.DUTY_TEMPLATES.map(t => ({
      key: t.key, title: t.title, category: t.category, cycleLabel: duties.DUTY_CYCLE_LABEL[t.cycle], basis: t.basis, basisUrl: t.url,
      note: t.note, checkNeeded: !!t.checkNeeded, imported: have.has(t.key), firstDue: duties.firstDue(t, today)
    }))
  });
});
app.post('/api/duties', requireAdmin, async (req, res) => {
  const p = dutyFieldsFromBody(req.body || {}, null);
  if (p.error) return err(res, 400, p.error, p.code);
  const now = nowIso();
  const id = await db.insertDuty({ ...p.fields, active: true, created_by: req.user.id, created_by_name: req.user.name || req.user.login_id, created_at: now });
  await audit(req, 'duty.create', id, { title: p.fields.title, cycle: duties.DUTY_CYCLE_LABEL[p.fields.cycle], nextDue: p.fields.next_due });
  res.status(201).json({ ok: true, duty: dutyView(await db.getDuty(id), kstDate(new Date())) });
});
// 기본 항목 불러오기 — 고른 항목만 추가하고, 이미 있는 항목은 건드리지 않는다.
app.post('/api/duties/import-template', requireAdmin, async (req, res) => {
  const raw = (req.body || {}).keys;
  if (!Array.isArray(raw) || !raw.length) return err(res, 400, '불러올 항목을 하나 이상 골라 주세요.', 'VALIDATION');
  const keys = new Set(raw.map(String));
  const picked = duties.DUTY_TEMPLATES.filter(t => keys.has(t.key));
  if (!picked.length) return err(res, 400, '불러올 항목을 찾을 수 없습니다. 화면을 새로 고쳐 주세요.', 'VALIDATION');
  const have = new Set((await db.listDuties({ includeInactive: true })).map(d => d.tplKey).filter(Boolean));
  const today = kstDate(new Date()), now = nowIso();
  const added = [];
  for (const t of picked) {
    if (have.has(t.key)) continue;
    await db.insertDuty({
      tpl_key: t.key, title: t.title, category: t.category, cycle: t.cycle, next_due: duties.firstDue(t, today), owner_name: '',
      basis: t.basis, basis_url: t.url, note: t.note, check_needed: t.checkNeeded ? 1 : 0,
      created_by: req.user.id, created_by_name: req.user.name || req.user.login_id, created_at: now
    });
    added.push(t.title);
  }
  if (added.length) await audit(req, 'duty.import', added.length === 1 ? added[0] : `${added.length}건`, { count: added.length });
  res.json({ ok: true, added: added.length, skipped: picked.length - added.length });
});
app.get('/api/duties/export.xlsx', requireAdmin, async (req, res) => {
  const today = kstDate(new Date());
  const [items, logs] = await Promise.all([db.listDuties({ includeInactive: true }), db.listDutyLogs({ limit: 5000 })]);
  const buf = await office.dutyWorkbook({
    today, dateLabel: kstLongDate(today), siteLabel: '휴먼TSS HS2사업팀', checkedLabel: kstLongDate(duties.BASIS_CHECKED_AT),
    items: items.map(d => dutyView(d, today)), logs: logs.map(l => ({ ...dutyLogView(l), photoLink: l.attachmentId ? absUrl(req, `/api/attachments/${l.attachmentId}/view`) : '' }))
  });
  await audit(req, 'duty.export', `${items.length}건`, { count: items.length });
  sendDocFile(res, buf, `hs2-safety-duties-${today.replace(/-/g, '')}.xlsx`, XLSX_MIME);
});
app.get('/api/duties/:id', requireAdmin, async (req, res) => {
  const d = await dutyFromParam(req, res);
  if (!d) return;
  res.setHeader('Cache-Control', 'no-store');
  res.json({ ok: true, today: kstDate(new Date()), duty: dutyView(d, kstDate(new Date())), logs: (await db.listDutyLogs({ dutyId: d.id, limit: 200 })).map(dutyLogView), cycles: duties.DUTY_CYCLES, categories: duties.DUTY_CATEGORIES, basisCheckedAt: duties.BASIS_CHECKED_AT });
});
app.patch('/api/duties/:id', requireAdmin, async (req, res) => {
  const d = await dutyFromParam(req, res);
  if (!d) return;
  const p = dutyFieldsFromBody(req.body || {}, d);
  if (p.error) return err(res, 400, p.error, p.code);
  if (!Object.keys(p.fields).length) return err(res, 400, '바꿀 내용이 없습니다.', 'VALIDATION');
  await db.updateDuty(d.id, p.fields, nowIso());
  await audit(req, 'duty.update', d.id, { title: p.fields.title || d.title, nextDue: p.fields.next_due || d.nextDue });
  res.json({ ok: true, duty: dutyView(await db.getDuty(d.id), kstDate(new Date())) });
});
app.delete('/api/duties/:id', requireAdmin, async (req, res) => {
  const d = await dutyFromParam(req, res);
  if (!d) return;
  // 이행 기록이 남아 있으면 지우지 않는다 — 기록은 3년간 보존해야 하므로 '쓰지 않음'으로 바꾸도록 안내한다.
  if (d.logCount) return err(res, 409, `완료 기록 ${d.logCount}건이 있어 삭제할 수 없습니다. ‘쓰지 않기’를 누르면 기록은 남고 할 일에서만 빠집니다.`, 'HAS_LOGS');
  await db.deleteDuty(d.id);
  await audit(req, 'duty.delete', d.id, { title: d.title });
  res.json({ ok: true, deleted: d.id });
});
// 완료 기록 — 화면에서 본 예정일(due)과 지금 예정일이 다르면(다른 관리자가 먼저 완료) 409 로 알린다.
app.post('/api/duties/:id/logs', requireAdmin, async (req, res) => {
  const d = await dutyFromParam(req, res);
  if (!d) return;
  const body = req.body || {}, today = kstDate(new Date());
  const doneDate = String(body.doneDate || today).trim();
  if (!validKstDateStr(doneDate)) return err(res, 400, '실시한 날짜를 골라 주세요.', 'BAD_DATE');
  if (doneDate > today) return err(res, 400, '실시한 날짜는 오늘까지만 고를 수 있습니다.', 'FUTURE_DATE');
  const memo = String(body.memo == null ? '' : body.memo).replace(/\r\n/g, '\n').trim();
  if (memo.length > DUTY_MAX.memo) return err(res, 400, `내용은 ${DUTY_MAX.memo}자 이하로 입력해 주세요.`, 'TOO_LONG');
  if (body.due !== undefined && String(body.due) !== d.nextDue) {
    return err(res, 409, '그 사이 예정일이 바뀌었습니다. 화면을 새로 고친 뒤 다시 확인해 주세요.', 'STALE');
  }
  const photo = parsePhotoId(body.attachmentId);
  if (photo.error) return err(res, 400, photo.error, 'VALIDATION');
  const photoErr = await checkPhotoAttachment(photo.id);
  if (photoErr) return err(res, 400, photoErr, 'BAD_PHOTO');
  const c = duties.completionOf(d.nextDue, d.cycle, doneDate);
  const now = nowIso();
  const logId = await db.completeDuty(d.id, c.covers ? { from: d.nextDue, to: c.nextDue } : null, {
    duty_id: d.id, due_date: c.covers ? d.nextDue : '', done_date: doneDate, memo, attachment_id: photo.id,
    by_id: req.user.id, by_name: req.user.name || req.user.login_id, created_at: now
  }, now);
  if (!logId) return err(res, 409, '다른 관리자가 먼저 완료를 기록했습니다. 화면을 새로 고쳐 확인해 주세요.', 'STALE');
  await audit(req, 'duty.done', d.id, { title: d.title, doneDate, nextDue: c.nextDue || '-' });
  res.status(201).json({ ok: true, covers: c.covers, duty: dutyView(await db.getDuty(d.id), today), log: dutyLogView(await db.getDutyLog(logId)) });
});
app.delete('/api/duties/:id/logs/:logId', requireAdmin, async (req, res) => {
  const d = await dutyFromParam(req, res);
  if (!d) return;
  const log = await db.getDutyLog(Number(req.params.logId) || 0);
  if (!log || log.dutyId !== d.id) return err(res, 404, '완료 기록을 찾을 수 없습니다.', 'NOT_FOUND');
  const restored = await db.removeDutyLog(log, nowIso());
  await audit(req, 'duty.undo', d.id, { title: d.title, doneDate: log.doneDate, log: log.id });
  res.json({ ok: true, restored, duty: dutyView(await db.getDuty(d.id), kstDate(new Date())) });
});

/* 상시평가 이행 현황 — 한 달 동안 포털에 남은 기록(의견청취·주간 회의·TBM)을 세어 보여 준다. */
const validMonthStr = s => /^\d{4}-(0[1-9]|1[0-2])$/.test(String(s || ''));
const monthLabel = m => `${Number(m.slice(0, 4))}년 ${Number(m.slice(5, 7))}월`;
const kstLongDate = s => (/^\d{4}-\d{2}-\d{2}$/.test(String(s || '')) ? `${Number(s.slice(0, 4))}년 ${Number(s.slice(5, 7))}월 ${Number(s.slice(8, 10))}일` : '');
const kstRangeIso = (from, to) => ({
  fromIso: new Date(from + 'T00:00:00+09:00').toISOString(),
  toIso: new Date(new Date(to + 'T00:00:00+09:00').getTime() + 86400000).toISOString()
});
async function continuousAssessment(month) {
  const today = kstDate(new Date());
  const { from, to, days } = duties.monthRange(month);
  const weeks = duties.weeksOfMonth(month);
  const [data, monthlyLogs, weeklyLogs, monthlyDuty, weeklyDuty] = await Promise.all([
    db.continuousAssessmentData({ from, to, ...kstRangeIso(from, to) }),
    db.listDutyLogs({ tplKey: 'risk_monthly', from, to }),
    db.listDutyLogs({ tplKey: 'risk_weekly', from: weeks[0].from, to: weeks[weeks.length - 1].to }),
    db.getDutyByTpl('risk_monthly'), db.getDutyByTpl('risk_weekly')
  ]);
  const weekRows = weeks.map((w, i) => {
    const logs = weeklyLogs.filter(l => l.doneDate >= w.from && l.doneDate <= w.to).map(dutyLogView);
    return { no: i + 1, from: w.from, to: w.to, label: `${kstMonthDay(w.from)}~${kstMonthDay(w.to)}`, state: logs.length ? 'done' : w.from > today ? 'future' : w.to >= today ? 'now' : 'none', logs };
  });
  const dayRows = days.map(date => {
    const t = data.tbmByDay.get(date);
    return { date, dow: new Date(date + 'T00:00:00Z').getUTCDay(), sessions: t ? t.sessions : 0, invited: t ? t.invited : 0, signed: t ? t.signed : 0, state: t ? 'done' : date > today ? 'future' : date === today ? 'now' : 'none' };
  });
  const past = dayRows.filter(d => d.date <= today).length;
  const dutyRef = d => (d ? { id: d.id, active: d.active } : null);
  return {
    month, label: monthLabel(month), today, isCurrent: month === today.slice(0, 7), isFuture: from > today,
    monthly: { ...data.opinions, logs: monthlyLogs.map(dutyLogView), state: monthlyLogs.length ? 'done' : data.opinions.count ? 'partial' : 'none', duty: dutyRef(monthlyDuty) },
    weekly: { weeks: weekRows, done: weekRows.filter(w => w.state === 'done').length, past: weekRows.filter(w => w.from <= today).length, duty: dutyRef(weeklyDuty) },
    daily: { days: dayRows, done: dayRows.filter(d => d.state === 'done').length, past },
    basis: duties.CONTINUOUS_BASIS
  };
}
app.get('/api/continuous-assessment', requireAdmin, async (req, res) => {
  const month = String(req.query.month || kstDate(new Date()).slice(0, 7));
  if (!validMonthStr(month)) return err(res, 400, '월은 YYYY-MM 형식이어야 합니다.', 'BAD_MONTH');
  res.setHeader('Cache-Control', 'no-store');
  res.json({ ok: true, ...(await continuousAssessment(month)) });
});

/* ------------------------------------------- 구역별 교대 인수인계 (#/handover) */
// 근무자가 구역·근무조와 전달사항을 남기면, 다음 조 근무자가 '인계 확인'으로 확인자·시각을 기록한다.
app.get('/api/handovers', requireAuth, async (req, res) => {
  const zone = req.query.zone ? String(req.query.zone).trim() : '';
  const shift = req.query.shift ? String(req.query.shift).trim() : '';
  if (zone && !HANDOVER_ZONES.includes(zone)) return err(res, 400, '알 수 없는 구역입니다.', 'BAD_ZONE');
  if (shift && !HANDOVER_SHIFTS.includes(shift)) return err(res, 400, '근무조는 주간·야간·교대 중 하나여야 합니다.', 'BAD_SHIFT');
  const limit = Math.min(200, Math.max(1, Number(req.query.limit || 100) || 100));
  const rows = await db.listHandovers({ zone: zone || undefined, shift: shift || undefined, limit });
  res.json({ ok: true, handovers: rows.map(r => handoverView(r, req.user)), zones: HANDOVER_ZONES, shifts: HANDOVER_SHIFTS });
});

app.post('/api/handovers', requireAuth, async (req, res) => {
  const body = req.body || {};
  const zone = String(body.zone == null ? '' : body.zone).trim();
  const shift = String(body.shift == null ? '' : body.shift).trim();
  const content = String(body.content == null ? '' : body.content).replace(/\r\n/g, '\n').trim();
  if (!HANDOVER_ZONES.includes(zone)) return err(res, 400, '구역을 선택해 주세요(정문·서문·검색대 등).', 'BAD_ZONE');
  if (!HANDOVER_SHIFTS.includes(shift)) return err(res, 400, '근무조를 선택해 주세요(주간·야간·교대).', 'BAD_SHIFT');
  if (!content) return err(res, 400, '인수인계 내용을 입력해 주세요.', 'EMPTY_CONTENT');
  if (content.length > 1000) return err(res, 400, '인수인계 내용은 1000자 이하로 입력해 주세요.', 'TOO_LONG');
  const createdAt = nowIso();
  const id = await db.insertHandover({
    zone, shift, content, author_id: req.user.id, author_name: req.user.name || req.user.login_id, created_at: createdAt
  });
  await audit(req, 'handover.create', id, { zone, shift, length: content.length });
  res.status(201).json({ ok: true, handover: handoverView(await db.getHandover(id), req.user) });
});

app.post('/api/handovers/:id/ack', requireAuth, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) return err(res, 400, '인수인계 번호가 올바르지 않습니다.', 'VALIDATION');
  const existing = await db.getHandover(id);
  if (!existing) return err(res, 404, '인수인계를 찾을 수 없습니다.', 'NOT_FOUND');
  if (existing.ackAt) return res.json({ ok: true, handover: handoverView(existing, req.user), unchanged: true });
  if (Number(existing.authorId) === Number(req.user.id)) {
    return err(res, 400, '작성자 본인은 인계 확인을 할 수 없습니다. 다음 조 근무자가 확인해 주세요.', 'SELF_ACK');
  }
  const at = nowIso();
  const changed = await db.ackHandover(id, req.user.id, req.user.name || req.user.login_id, at);
  if (changed) {
    await audit(req, 'handover.ack', id, { zone: existing.zone, shift: existing.shift, author: existing.authorName, by: req.user.login_id });
    await notify(req, existing.authorId, {
      kind: 'handover', title: `${req.user.name || req.user.login_id} 님이 인수인계를 확인했습니다`,
      body: `${existing.zone} ${existing.shift}: ${existing.content || ''}`, link: '#/handover'
    });
  }
  const saved = await db.getHandover(id);
  res.json({ ok: true, handover: handoverView(saved, req.user), unchanged: !changed });
});

/* ---------------------------------------------- 보고서 · 통계 (#/reports) */
// 로그인한 직원 모두가 현장 통계를 열람한다(기존 현장 기능과 같은 requireAuth 정책).
// 집계는 실제 DB 테이블만 사용하며, 기간은 KST 날짜 기준 range=week|month|30d 또는 start·end 로 받는다.
// 공식 심사표의 등급(가·나·다·라)은 위원 점수로 계산하는 값이라 여기서 세어 붙인다. 최종 심사표에서 조정했으면 조정한 등급을 쓴다.
async function reportData(r) {
  const opts = { from: r.from, to: r.to, days: r.days, nowIso: nowIso(), ...kstRangeIso(r.from, r.to) };
  const [data, reviewed] = await Promise.all([db.reportSummary(opts), db.listReviewedProposals(opts)]);
  const n = Object.fromEntries(PROPOSAL_GRADE_BANDS.map(b => [b.key, 0]));
  let graded = 0;
  for (const p of reviewed) {
    const g = p.adjustedGrade || proposalAggregate(p.reviews).grade;
    if (n[g] != null) { n[g]++; graded++; }
  }
  data.proposals.official = { graded, grades: PROPOSAL_GRADE_BANDS.map(b => ({ key: b.key, range: b.range, count: n[b.key] })) };
  return data;
}
app.get('/api/reports/summary', requireAuth, async (req, res) => {
  const r = reportRangeFromQuery(req.query);
  if (r.error) return err(res, 400, r.error, r.code);
  const data = await reportData(r);
  res.setHeader('Cache-Control', 'no-store');
  res.json({
    ok: true,
    generatedLabel: kstFull(data.generatedAt),
    range: { key: r.key, label: r.label, from: r.from, to: r.to, fromIso: r.fromIso, toIso: r.toIso, days: r.days.length },
    ...data
  });
});

// 보고서 CSV 내보내기 — 엑셀에서 바로 열리도록 UTF-8 BOM · CRLF. 로그인한 직원 모두 가능.
function reportCsvBody(data, range, req) {
  const lines = [];
  const row = (...cells) => lines.push(cells.map(csvCell).join(','));
  const blank = () => lines.push('');
  row('휴먼TSS 시설·안전 포털 — 보고서·통계');
  row('생성 일시', kstFull(data.generatedAt));
  row('생성자', `${req.user.name || req.user.login_id} (${req.user.login_id})`);
  row('조회 기간', `${range.label} (${range.from} ~ ${range.to})`);
  blank();
  row('[핵심 지표]');
  row('지표', '값', '비고');
  row('순회점검', data.patrol.total, `이상·조치 필요 ${data.patrol.flagged}건 · 조치 후 사진 ${data.patrol.resolved}건`);
  row('이슈 처리율', `${data.issues.doneRate}%`, `조치 완료 ${data.issues.done} · 조치 중 ${data.issues.doing} · 미조치 ${data.issues.open} (총 ${data.issues.total}건)`);
  row('TBM 서명률', `${data.tbm.signRate}%`, `개설 ${data.tbm.sessions}회차 · 서명 ${data.tbm.signed}/${data.tbm.invites}명 · 현장 서명 ${data.tbm.guests}건`);
  row('산안위 개선제안', data.proposals.total, `채택·시행 ${data.proposals.adopted}건 (${data.proposals.adoptRate}%) · 평균 점수 ${data.proposals.avgScore == null ? '-' : data.proposals.avgScore + '점'}`);
  row('위험성평가 의견청취', data.riskOpinions.total, `조치 완료 ${data.riskOpinions.resolved}건 (${data.riskOpinions.resolveRate}%) · 상 위험 ${data.riskOpinions.high}건 · 순회점검 연계 ${data.riskOpinions.linkedPatrol}건`);
  row('안전지킴이 활동보고서', data.keeperLogs.total, `확인 완료 ${data.keeperLogs.confirmed}건 (${data.keeperLogs.confirmRate}%) · 주의 ${data.keeperLogs.warn} · 불량 ${data.keeperLogs.bad}`);
  row('공지·인수인계', `인수인계 ${data.handovers.total}건`, `인계 확인 ${data.handovers.acked}건 (${data.handovers.ackRate}%) · 최근 공지 평균 열람률 ${data.notices.avgReadRate}%`);
  blank();
  row('[순회점검 일자별 추이]');
  row('일자', '점검 건수', '이상·조치 필요');
  for (const d of data.patrol.daily) row(d.date, d.count, d.flagged);
  blank();
  row('[순회점검 구역별]');
  row('구역', '점검 건수');
  for (const z of data.patrol.byZone) row(z.zone, z.count);
  blank();
  row('[이슈 현황]');
  row('상태', '건수', '비율');
  for (const s of data.issues.byStatus) row(s.label, s.count, `${s.pct}%`);
  row('합계', data.issues.total, data.issues.total ? '100%' : '0%');
  blank();
  row('[모바일 TBM]');
  row('항목', '값');
  row('개설 회차', data.tbm.sessions);
  row('초대 인원', data.tbm.invites);
  row('자필 서명 완료', data.tbm.signed);
  row('서명률', `${data.tbm.signRate}%`);
  row('외부 게스트 서명', data.tbm.guests);
  blank();
  row('[교대 인수인계 · 공지 열람]');
  row('인수인계 건수', data.handovers.total);
  row('인계 확인', data.handovers.acked);
  row('최근 공지 평균 열람률', `${data.notices.avgReadRate}%`);
  row('활성 계정 수', data.notices.activeUsers);
  row('공지 제목', '게시일', '읽음', '전체', '열람률');
  for (const n of data.notices.recent) row(n.title, n.publishedAt, n.read, n.total, `${n.pct}%`);
  blank();
  row('[팀별 활동 요약]');
  row('팀 / 부서', '인원', '순회점검', '이슈', 'TBM 참여', '개선제안', '의견청취', '안전지킴이');
  for (const t of data.teams) row(t.team, t.members, t.patrols, t.issues, t.tbmSigned, t.proposals, t.risks, t.keeper);
  blank();
  row('[산안위 개선제안 등급 심사]');
  row('상태', '건수', '비율');
  for (const s of data.proposals.byStatus) row(s.label, s.count, `${s.pct}%`);
  row('합계', data.proposals.total, data.proposals.total ? '100%' : '0%');
  for (const g of data.proposals.official.grades) row(`위원회 심사표 ${g.key} 등급`, g.count, g.range);
  row('등급 S', data.proposals.grades.S, '');
  row('등급 A', data.proposals.grades.A, '');
  row('등급 B', data.proposals.grades.B, '');
  row('등급 C', data.proposals.grades.C, '');
  row('평균 점수', data.proposals.avgScore == null ? '-' : data.proposals.avgScore, '');
  row('분류', '건수');
  for (const c of data.proposals.byCategory) row(c.category, c.count);
  blank();
  row('[위험성평가 의견청취]');
  row('상태', '건수', '비율');
  for (const s of data.riskOpinions.byStatus) row(s.label, s.count, `${s.pct}%`);
  row('위험수준', '건수', '비율');
  for (const l of data.riskOpinions.byLevel) row(l.label, l.count, `${l.pct}%`);
  row('사진 첨부', data.riskOpinions.photos, '');
  row('순회점검 연계', data.riskOpinions.linkedPatrol, '');
  blank();
  row('[안전지킴이 활동보고서]');
  row('항목', '값');
  row('보고서 건수', data.keeperLogs.total);
  row('확인 완료', data.keeperLogs.confirmed);
  row('확인 대기', data.keeperLogs.pending);
  row('활동 일수', data.keeperLogs.days);
  row('주의 항목 수', data.keeperLogs.warn);
  row('불량 항목 수', data.keeperLogs.bad);
  row('6대 점검항목', '주의', '불량');
  for (const it of data.keeperLogs.byItem) row(it.label, it.warn, it.bad);
  return lines.join('\r\n') + '\r\n';
}

app.get('/api/reports/summary.csv', requireAuth, async (req, res) => {
  const r = reportRangeFromQuery(req.query);
  if (r.error) return err(res, 400, r.error, r.code);
  const data = await reportData(r);
  const body = reportCsvBody(data, r, req);
  await audit(req, 'report.export', `${r.from}~${r.to}`, { period: r.label, start: r.from, end: r.to, count: data.patrol.total + data.issues.total });
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="hs2-report-${r.key}-${r.from}_${r.to}.csv"`);
  res.setHeader('Cache-Control', 'no-store');
  res.send('\uFEFF' + body);
});

/* ------------------------------------------- v40 월간 보고서 (워드) · 관리자 */
// 한 달 실적을 결론부터 정리한 보고서. 첫 장에 결론과 숫자, 이어서 이유·한 일·남은 일·다음 달·요청 순서다.
async function monthlyReportData(month) {
  const prevMonth = duties.addMonths(month + '-01', -1).slice(0, 7);
  const nextMonth = duties.addMonths(month + '-01', 1).slice(0, 7);
  const cur = duties.monthRange(month), prev = duties.monthRange(prevMonth), next = duties.monthRange(nextMonth);
  const today = kstDate(new Date());
  const [now, before, ca, items, logs, pending] = await Promise.all([
    reportData(cur), reportData(prev), continuousAssessment(month), db.listDuties(), db.listDutyLogs({ from: cur.from, to: cur.to, limit: 500 }), db.adminPending()
  ]);
  const dutyItems = items.map(d => dutyView(d, today));
  const late = dutyItems.filter(d => d.state === 'late');
  const upcoming = dutyItems.filter(d => d.nextDue && d.nextDue <= next.to && d.state !== 'late');
  return { month, label: monthLabel(month), prevLabel: monthLabel(prevMonth), nextLabel: monthLabel(nextMonth), today, range: cur, now, before, ca, late, upcoming, logs: logs.map(dutyLogView), pending };
}
// 결론 문장 — 관리자가 직접 쓰지 않으면 숫자로 만든다.
function monthlyConclusion(d) {
  const m = `${Number(d.month.slice(5, 7))}월`;
  const { riskOpinions: r, proposals: p, keeperLogs: k, tbm: t } = d.now;
  const did = [];
  if (r.total) did.push(`위험요인 의견 ${r.total}건 가운데 ${r.resolved}건을 조치했습니다`);
  if (t.sessions) did.push(`TBM을 ${t.sessions}회 열어 서명률 ${t.signRate}%를 기록했습니다`);
  if (k.total) did.push(`안전지킴이 활동보고서 ${k.total}건 가운데 ${k.confirmed}건을 확인했습니다`);
  if (p.total) did.push(`개선제안 ${p.total}건을 받았습니다`);
  const first = did.length ? `${m}에는 ${did.slice(0, 2).join('. ')}.` : `${m}에는 포털에 남은 안전보건 기록이 없습니다.`;
  const left = [];
  if (d.pending.risk.count) left.push(`의견 조치 ${d.pending.risk.count}건`);
  if (d.pending.proposals.count) left.push(`제안 심사 ${d.pending.proposals.count}건`);
  if (d.pending.keeper.count) left.push(`활동보고서 확인 ${d.pending.keeper.count}건`);
  if (d.late.length) left.push(`예정일이 지난 일정 ${d.late.length}건`);
  const second = left.length ? `남은 일은 ${left.join(', ')}입니다.` : '남은 조치는 없습니다.';
  return `${first} ${second}`;
}
app.get('/api/reports/monthly', requireAdmin, async (req, res) => {
  const month = String(req.query.month || kstDate(new Date()).slice(0, 7));
  if (!validMonthStr(month)) return err(res, 400, '월은 YYYY-MM 형식이어야 합니다.', 'BAD_MONTH');
  const d = await monthlyReportData(month);
  res.setHeader('Cache-Control', 'no-store');
  res.json({ ok: true, month, label: d.label, conclusion: monthlyConclusion(d) });
});
app.post('/api/reports/monthly.docx', requireAdmin, async (req, res) => {
  const body = req.body || {};
  const month = String(body.month || '');
  if (!validMonthStr(month)) return err(res, 400, '보고서를 만들 달을 골라 주세요.', 'BAD_MONTH');
  if (month > kstDate(new Date()).slice(0, 7)) return err(res, 400, '아직 시작하지 않은 달은 보고서를 만들 수 없습니다.', 'FUTURE_MONTH');
  const text = (v, n) => String(v == null ? '' : v).replace(/\r\n/g, '\n').trim().slice(0, n);
  const conclusion = text(body.conclusion, 1000), request = text(body.request, 1000);
  const d = await monthlyReportData(month);
  const buf = await office.monthlyReportDocx({
    ...d, conclusion: conclusion || monthlyConclusion(d), request,
    dateLabel: kstLongDate(d.today), author: req.user.name || req.user.login_id, orgLabel: '휴먼TSS HS2사업팀',
    checkedLabel: kstLongDate(duties.BASIS_CHECKED_AT)
  });
  await audit(req, 'report.monthly', month, { month: d.label });
  sendDocFile(res, buf, `hs2-monthly-report-${month}.docx`, DOCX_MIME);
});

/* ------------------------------------------------ 포털 오류·건의함 (feedbacks) */
// 직원은 #/me · #/menu 에서 제출, 관리자는 #/admin/overview 접수 목록에서 처리완료로 바꾼다.
app.post('/api/feedback', requireAuth, async (req, res) => {
  const body = req.body || {};
  const category = String(body.category == null ? '오류' : body.category).trim();
  const content = String(body.content == null ? '' : body.content).replace(/\r\n/g, '\n').trim();
  if (!FEEDBACK_CATEGORIES.includes(category)) return err(res, 400, '분류는 오류·건의 중 하나여야 합니다.', 'BAD_CATEGORY');
  if (!content) return err(res, 400, '의견 내용을 입력해 주세요.', 'EMPTY_CONTENT');
  if (content.length > 1000) return err(res, 400, '내용은 1000자 이하로 입력해 주세요.', 'TOO_LONG');
  const createdAt = nowIso();
  const id = await db.insertFeedback({
    category, content, user_id: req.user.id, user_name: req.user.name || req.user.login_id,
    status: 'open', created_at: createdAt, resolved_at: null
  });
  await audit(req, 'feedback.create', id, { category, length: content.length });
  res.status(201).json({ ok: true, feedback: feedbackView(await db.getFeedback(id)) });
});

app.get('/api/admin/feedbacks', requireAdmin, async (req, res) => {
  const raw = String(req.query.status == null ? '' : req.query.status).trim().toLowerCase();
  if (raw && raw !== 'open' && raw !== 'done' && raw !== 'all') return err(res, 400, '상태는 open·done·all 중 하나여야 합니다.', 'BAD_STATUS');
  const status = raw === 'open' || raw === 'done' ? raw : undefined;
  const limit = Math.min(500, Math.max(1, Number(req.query.limit || 200) || 200));
  const rows = await db.listFeedbacks({ status, limit });
  res.json({ ok: true, feedbacks: rows.map(feedbackView), summary: await db.feedbackSummary(), categories: FEEDBACK_CATEGORIES });
});

app.patch('/api/admin/feedbacks/:id', requireAdmin, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) return err(res, 400, '건의 번호가 올바르지 않습니다.', 'VALIDATION');
  const existing = await db.getFeedback(id);
  if (!existing) return err(res, 404, '접수된 건의를 찾을 수 없습니다.', 'NOT_FOUND');
  const body = req.body || {};
  const raw = body.status !== undefined ? body.status : body.resolved;
  const status = (raw === 'done' || raw === 'resolved' || raw === true || raw === 'true' || raw === 1 || raw === '1') ? 'done'
    : (raw === 'open' || raw === false || raw === 'false' || raw === 0 || raw === '0') ? 'open' : null;
  if (!status) return err(res, 400, '상태는 done(처리완료) 또는 open(접수) 이어야 합니다.', 'BAD_STATUS');
  if (existing.status === status) return res.json({ ok: true, feedback: feedbackView(existing), unchanged: true });
  const now = nowIso();
  await db.updateFeedbackStatus(id, status, status === 'done' ? now : null);
  await audit(req, 'feedback.status', id, { from: existing.status, to: status, category: existing.category, by: req.user.login_id });
  if (status === 'done') await notify(req, existing.userId, { kind: 'feedback', title: `보내 주신 ${existing.category === '오류' ? '오류 신고' : '건의'}를 처리했습니다`, body: existing.content, link: '#/inbox?tab=alerts' });
  res.json({ ok: true, feedback: feedbackView(await db.getFeedback(id)) });
});

/* ------------------------------------------------------- 모바일 TBM (#/tbm) */
// 작업 전 안전점검(TBM) 일지 — 관리자가 개설·초대하고, 초대된 근무자가 손가락 자필 서명(canvas PNG)을 남긴다.
function tbmId(raw) {
  const n = Number(raw);
  return Number.isInteger(n) && n > 0 ? n : null;
}
function tbmSignError(sig) {
  if (typeof sig !== 'string' || !sig.trim()) return { code: 'EMPTY_SIGNATURE', error: '서명 데이터가 필요합니다.' };
  const s = sig.trim();
  if (s.length > 400000 || !TBM_SIGN_RE.test(s)) return { code: 'BAD_SIGNATURE', error: '서명 이미지는 PNG DataURL(data:image/png;base64,...) 형식이어야 합니다.' };
  const buf = Buffer.from(s.slice('data:image/png;base64,'.length), 'base64');
  if (buf.length < 8 || buf[0] !== 0x89 || buf[1] !== 0x50 || buf[2] !== 0x4e || buf[3] !== 0x47) {
    return { code: 'BAD_SIGNATURE', error: '서명 이미지가 올바른 PNG가 아닙니다.' };
  }
  if (buf.length > TBM_SIGN_MAX_BYTES) return { code: 'SIGNATURE_TOO_LARGE', error: '서명 이미지는 200KB 이하로 보내 주세요.' };
  return null;
}
// 상세 응답 — 관리자는 초대자 전원(서명 이미지 포함)·현장 서명·진행률, 일반은 본인 초대/서명 정보만.
function tbmDetailPayload(session, invites, user, guests = []) {
  const admin = isAdmin(user);
  const mine = invites.find(x => Number(x.userId) === Number(user.id)) || null;
  const base = { ok: true, isAdmin: admin, tbm: admin ? { ...tbmView(session), hostSignatureData: session.hostSignatureData || '' } : tbmView(session) };
  if (admin) {
    const guestList = (guests || []).map(tbmGuestView);
    return {
      ...base,
      progress: tbmProgressOf(invites, guests),
      invites: invites.map(tbmInviteView),
      guestSignatures: guestList,
      myInvite: mine ? tbmInviteView(mine) : null,
      canSign: !!(mine && !mine.signedAt && session.status === 'open')
    };
  }
  return { ...base, invite: tbmInviteView(mine), canSign: !!(mine && !mine.signedAt && session.status === 'open') };
}
function tbmCreateErr(msg, code) { return { error: msg, code }; }
// 공유 링크·QR 의 기준 주소 (Render 등 리버스 프록시의 X-Forwarded-* 우선)
function publicBaseUrl(req) {
  const proto = String((req.headers && (req.headers['x-forwarded-proto'] || req.headers['x-forwarded-proto'])) || req.protocol || 'http').split(',')[0].trim() || 'http';
  const host = String((req.headers && (req.headers['x-forwarded-host'] || req.headers.host)) || '').split(',')[0].trim();
  return host ? `${proto}://${host}` : '';
}
function isUniqueViolation(e) {
  const s = String((e && e.message) || '');
  return !!(e && (e.code === '23505' || /unique constraint|duplicate key/i.test(s)));
}
function tbmShareCodeOf(raw) {
  const code = String(raw || '').trim().toUpperCase();
  return /^[A-Z0-9]{4,16}$/.test(code) ? code : '';
}


/* ============================================================
   v34 — TBM 회의록(별첨3-8·3-7) · 안전지킴이 활동보고서 · 4대 실무 문서 일괄 출력
   ============================================================ */
const KEEPER_MEASURE_KEYS = ['1', '2', '3', '4'];
const KEEPER_PROPOSAL_KINDS = ['안전보건', '운영', '경영'];
const KEEPER_PROPOSAL_GRADES = ['가', '나', '다'];
const KEEPER_PROPOSAL_CAT = { '안전보건': '작업환경 개선', '운영': '절차·교육', '경영': '절차·교육' };
const KEEPER_PHOTO_INPUTS = [
  ['photoBefore1', 'photo_before_1', '개선 전 사진 1'],
  ['photoBefore2', 'photo_before_2', '개선 전 사진 2'],
  ['photoAfter1', 'photo_after_1', '개선 후 사진 1'],
  ['photoAfter2', 'photo_after_2', '개선 후 사진 2'],
  ['photoNear1', 'photo_near_1', '아차사고 사진 1'],
  ['photoNear2', 'photo_near_2', '아차사고 사진 2']
];
const TBM_RECORD_TEXT_INPUTS = [
  ['targetPost', 'target_post', 120, '대상 Post'],
  ['cycle', 'cycle', 80, '주기 구분'],
  ['bizTeam', 'biz_team', 80, '사업팀'],
  ['bizGroup', 'biz_group', 80, '그룹'],
  ['bizDept', 'biz_dept', 80, '부서명'],
  ['hostOrg', 'host_org', 120, '활동주관 소속'],
  ['hostPosition', 'host_position', 40, '활동주관 직책'],
  ['hostName', 'host_name', 40, '활동주관 성명'],
  ['focusHazard', 'focus_hazard', 1000, '중점위험요인'],
  ['focusMeasure', 'focus_measure', 1000, '중점위험요인 대책'],
  ['preCheckNote', 'pre_check_note', 2000, '작업 전 안전점검 메모'],
  ['postResultNote', 'post_result_note', 2000, '작업 후 결과 메모'],
  ['absenteeNote', 'absentee_note', 1000, '미참자 전달·숙지 여부 메모'],
  ['hazards', 'hazards', 1000, '잠재위험요인'],
  ['safetyMeasures', 'safety_measures', 1000, '잠재위험요인 대책'],
  ['workContent', 'work_content', 1000, '주요작업']
];
function parseJsonObject(raw) {
  if (!raw) return null;
  if (typeof raw === 'object') return raw;
  try { const o = JSON.parse(raw); return o && typeof o === 'object' && !Array.isArray(o) ? o : null; } catch (e) { return null; }
}
function parseJsonArray(raw) {
  if (Array.isArray(raw)) return raw;
  if (!raw) return [];
  try { const o = JSON.parse(raw); return Array.isArray(o) ? o : []; } catch (e) { return []; }
}
function parseDailyChecksJson(raw) {
  const o = parseJsonObject(raw) || {};
  const out = {};
  for (const k of ['riskAssessment', 'fitness', 'ppe', 'sop', 'hazardAware']) out[k] = (o[k] === 'Y' || o[k] === 'N') ? o[k] : '';
  return out;
}
function tbmHasRecord(s) {
  if (!s) return false;
  return !!(s.focusHazard || s.focusMeasure || s.preCheckNote || s.postResultNote || s.absenteeNote || s.hostSignatureData
    || s.photo1AttachmentId || s.photo2AttachmentId || s.activityStart || s.activityEnd || s.hostOrg || s.hostPosition
    || s.cycle || s.targetPost || (s.dailyChecksJson && String(s.dailyChecksJson) !== '' && String(s.dailyChecksJson) !== '{}'));
}
function kstDayOfIso(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (isNaN(d.getTime())) return String(iso).slice(0, 10);
  return kstDate(d);
}
function inDateRange(day, from, to) {
  if (!from && !to) return true;
  if (!day) return false;
  if (from && day < from) return false;
  if (to && day > to) return false;
  return true;
}
function parseRangeQuery(req) {
  const from = req.query.from ? String(req.query.from).trim() : '';
  const to = req.query.to ? String(req.query.to).trim() : '';
  if (from && !validKstDateStr(from)) return { error: '기간 시작일(from)은 YYYY-MM-DD 형식이어야 합니다.' };
  if (to && !validKstDateStr(to)) return { error: '기간 종료일(to)는 YYYY-MM-DD 형식이어야 합니다.' };
  if (from && to && from > to) return { error: '기간 시작일이 종료일보다 늦습니다.' };
  return { from, to };
}
// 문서 부제목에 쓰는 기간: '전체 기간' 또는 '기간 2026.12.01 ~ 2026.12.31'
const periodLabel = (from, to) => (from || to ? `기간 ${rangeLabel(from, to)}` : rangeLabel(from, to));
function rangeLabel(from, to) {
  if (!from && !to) return '전체 기간';
  return `${office.docDay(from) || '처음'} ~ ${office.docDay(to) || '오늘'}`;
}
function todayKstLabel() { return kstDate(new Date()); }
function sendDocFile(res, buf, filename, mime) {
  res.setHeader('Content-Type', mime);
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.setHeader('Content-Length', String(buf.length));
  res.setHeader('Cache-Control', 'no-store');
  res.send(buf);
}
const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const DOCX_MIME = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

async function attachmentDataUrl(aid) {
  if (!aid) return null;
  try {
    const a = await db.getAttachment(aid);
    if (!a) return null;
    const buf = await fetchAttachmentBuffer(a);
    if (!buf || !buf.length) return null;
    const mime = a.mime || PHOTO_MIME[('.' + String(a.ext || '').toLowerCase()).replace(/^\.\./, '.')] || 'image/jpeg';
    return `data:${mime};base64,${buf.toString('base64')}`;
  } catch (e) { return null; }
}

// 받침에 맞는 조사를 붙인다: 활동기간은, 입사일자는
const withTopic = s => { const c = String(s).charCodeAt(String(s).length - 1) - 0xAC00; return s + (c >= 0 && c < 11172 && c % 28 ? '은' : '는'); };
/* ---------- TBM 회의록 입력 정리 (생성·보완 공용) ---------- */
async function normalizeTbmRecordInput(body, req, opts = {}) {
  const b = body || {};
  const partial = !!opts.partial;
  const has = k => Object.prototype.hasOwnProperty.call(b, k);
  const fields = {};
  for (const [ck, col, max, label] of TBM_RECORD_TEXT_INPUTS) {
    if (partial && !has(ck)) continue;
    const v = String(b[ck] == null ? '' : b[ck]).replace(/\r\n/g, '\n').trim();
    if (v.length > max) return { error: `${withTopic(label)} ${max}자 이하로 입력해 주세요.`, code: 'TOO_LONG' };
    fields[col] = v;
  }
  if (opts.forCreate) {
    // 계정 정보로 자동 채움 (비어 있으면)
    const u = req.user || {};
    if (!fields.biz_team) fields.biz_team = u.team || '';
    if (!fields.biz_dept) fields.biz_dept = u.part || '';
    if (!fields.host_org) fields.host_org = deptPathOf(u);
    if (!fields.host_position) fields.host_position = u.position || '';
    if (!fields.host_name) fields.host_name = u.name || u.login_id || '';
    if (!fields.target_post) fields.target_post = opts.zone || '';
  }
  for (const [ck, col, label] of [['activityStart', 'activity_start', '활동 시작 시각'], ['activityEnd', 'activity_end', '활동 종료 시각']]) {
    if (partial && !has(ck)) continue;
    const v = String(b[ck] == null ? '' : b[ck]).trim();
    if (v && !/^([01]\d|2[0-3]):[0-5]\d$/.test(v)) return { error: `${withTopic(label)} 06:55처럼 입력해 주세요.`, code: 'BAD_TIME' };
    fields[col] = v;
  }
  if (fields.activity_start !== undefined && fields.activity_end !== undefined && fields.activity_start && fields.activity_end && fields.activity_end < fields.activity_start) {
    return { error: '활동 종료 시각은 시작 시각보다 늦어야 합니다.', code: 'BAD_TIME' };
  }
  if (!partial || has('dailyChecks')) {
    if (b.dailyChecks !== undefined) {
      const dc = parseDailyChecksJson(b.dailyChecks);
      if (b.dailyChecks && typeof b.dailyChecks === 'object') {
        for (const k of Object.keys(b.dailyChecks)) {
          if (!['riskAssessment', 'fitness', 'ppe', 'sop', 'hazardAware'].includes(k)) continue;
          const raw = String(b.dailyChecks[k] == null ? '' : b.dailyChecks[k]).trim().toUpperCase();
          if (raw && raw !== 'Y' && raw !== 'N') return { error: 'Daily 점검사항은 Y 또는 N이어야 합니다.', code: 'BAD_CHECK' };
          dc[k] = raw;
        }
      }
      fields.daily_checks_json = Object.values(dc).some(Boolean) ? JSON.stringify(dc) : '';
    }
  }
  if (!partial || has('hostSignatureData')) {
    if (b.hostSignatureData !== undefined || opts.forCreate) {
      const raw = b.hostSignatureData == null ? '' : String(b.hostSignatureData).trim();
      if (raw) {
        const bad = tbmSignError(raw);
        if (bad) return { error: '활동주관 서명 : ' + bad.error, code: bad.code };
      }
      fields.host_signature_data = raw;
    }
  }
  for (const [ck, col, label] of [['photo1AttachmentId', 'photo1_attachment_id', '활동 사진 1'], ['photo2AttachmentId', 'photo2_attachment_id', '활동 사진 2']]) {
    if (partial && !has(ck)) continue;
    if (partial && (b[ck] === undefined || b[ck] === null || b[ck] === '')) { fields[col] = null; continue; }
    const ph = parsePhotoId(b[ck]);
    if (ph.error) return { error: `${label} : ${ph.error}`, code: 'VALIDATION' };
    const pe = await checkPhotoAttachment(ph.id);
    if (pe) return { error: `${label} : ${pe}`, code: 'BAD_PHOTO' };
    fields[col] = ph.id;
  }
  return { error: null, fields };
}

/* ---------- TBM 내보내기 레코드 ---------- */
async function listTbmForExport(q) {
  const rows = await db.listTbmSessions();
  const idSet = q.ids && q.ids.length ? new Set(q.ids.map(Number)) : null;
  return rows.filter(s => inDateRange(s.tbmDate, q.from, q.to)
    && (!q.zone || q.zone === 'all' || String(s.zone || '') === q.zone)
    && (!idSet || idSet.has(Number(s.id))));
}
async function tbmExportRecordOf(s, opts = {}) {
  let invites = [], guests = [];
  if (opts.detail !== false) {
    const [inv, gst] = await Promise.all([db.listTbmInvites(s.id), db.listTbmGuestSignatures(s.id)]);
    invites = inv.map(tbmInviteView);
    guests = gst.map(tbmGuestView);
  }
  const signedInv = invites.filter(i => i.signed).length;
  const rec = {
    ...s,
    ...tbmView(s),
    hostSignatureData: s.hostSignatureData || '',
    weekday: weekdayKr(s.tbmDate || ''),
    createdByName: s.createdByName || '',
    invites, guests,
    counts: {
      invite: invites.length, signedInvite: signedInv, guest: guests.length,
      target: invites.length + guests.length, attend: signedInv + guests.length,
      absent: Math.max(0, invites.length - signedInv)
    },
    hasRecord: tbmHasRecord(s)
  };
  if (opts.withPhotos) {
    rec.photo1DataUrl = await attachmentDataUrl(rec.photo1AttachmentId);
    rec.photo2DataUrl = await attachmentDataUrl(rec.photo2AttachmentId);
  }
  return rec;
}
function tbmActivityWorkbook(rows, q) {
  const header = ['NO', '사업팀', '그룹', '부서명', '활동일자', '활동시간', '대상 Post', '대상자', '참석자', '미참자', 'TBM 주관', '사진1', '사진2', '회의록 작성(Y/N)', '비고'];
  const widths = [6, 13, 12, 16, 12, 14, 18, 8, 8, 8, 20, 14, 14, 12, 30];
  const data = rows.map((s, i) => {
    const invite = Number(s.inviteCount || 0), signed = Number(s.signedCount || 0), guest = Number(s.guestCount || 0);
    const target = invite + guest, attend = signed + guest, absent = Math.max(0, invite - signed);
    const host = [s.hostName || s.createdByName || '', s.hostPosition || ''].filter(Boolean).join(' · ') || '-';
    const time = (s.activityStart || s.activityEnd) ? `${s.activityStart || '--:--'} ~ ${s.activityEnd || '--:--'}` : '';
    const p1 = s.photo1AttachmentId ? `촬영 ${office.docDay(s.tbmDate)}` : '';
    const p2 = s.photo2AttachmentId ? `촬영 ${office.docDay(s.tbmDate)}` : '';
    const note = [
      s.absenteeNote ? `미참자: ${s.absenteeNote}` : '',
      s.cycle ? `주기: ${s.cycle}` : '',
      s.closed ? '마감' : ''
    ].filter(Boolean).join(' / ');
    return [
      { v: i + 1, align: 'center' },
      s.bizTeam || '', s.bizGroup || '', s.bizDept || '',
      { v: office.docDay(s.tbmDate), align: 'center' },
      { v: time, align: 'center' },
      s.targetPost || s.zone || '',
      { v: target, align: 'center' },
      { v: attend, align: 'center' },
      { v: absent, align: 'center', bold: absent > 0 },
      host,
      { v: p1, align: 'center' },
      { v: p2, align: 'center' },
      { v: tbmHasRecord(s) ? 'Y' : 'N', align: 'center', bold: true, fill: tbmHasRecord(s) ? 'FFE6F5EE' : 'FFFDF2E3' },
      note
    ];
  });
  const totalAttend = rows.reduce((n, s) => n + Number(s.signedCount || 0) + Number(s.guestCount || 0), 0);
  const totalTarget = rows.reduce((n, s) => n + Number(s.inviteCount || 0) + Number(s.guestCount || 0), 0);
  return office.xlsxBuffer([{
    name: '활동현황',
    title: '(HS2 사업팀) 사업장 TBM활동 현황',
    subtitle: `${periodLabel(q.from, q.to)} · 총 ${rows.length}건 · 참석 ${totalAttend}/${totalTarget}명 · 출력일 ${office.docDay(todayKstLabel())}`,
    header, widths, rows: data,
    rowHeights: undefined,
    footerNote: "※ 미참자(초대 후 미서명)는 회의록 전달·숙지 여부를 비고에 기록합니다. · 사진1·사진2는 촬영일자(활동일)를 표기합니다.",
    autoFilter: true
  }]);
}

/* ---------- 개선제안 내보내기 레코드 ---------- */
async function buildProposalExportRecords(req, q) {
  const [props, reviews] = await Promise.all([db.listProposalsForExport(50000), db.listAllProposalReviews(20000)]);
  const byPid = new Map();
  for (const rv of reviews) { const k = Number(rv.proposalId); if (!byPid.has(k)) byPid.set(k, []); byPid.get(k).push(rv); }
  const idSet = q.ids && q.ids.length ? new Set(q.ids.map(Number)) : null;
  const out = [];
  for (const p of props) {
    if (!inDateRange(kstDayOfIso(p.createdAt), q.from, q.to)) continue;
    if (q.dept && q.dept !== 'all' && !String(p.deptPath || '').toLowerCase().includes(String(q.dept).toLowerCase())) continue;
    if (idSet && !idSet.has(Number(p.id))) continue;
    const rvs = (byPid.get(Number(p.id)) || []).map(rv => reviewView(rv));
    const agg = proposalAggregate(rvs);
    out.push({ ...proposalView(p, req.user, agg), reviews: rvs, aggregate: agg, authorSabun: p.authorSabun || '', authorLoginId: p.authorLoginId || '' });
  }
  return out;
}
function proposalAdminWorkbook(recs, q) {
  const crit = PROPOSAL_CRITERIA;
  const allReviews = recs.reduce((a, p) => a.concat(p.reviews || []), []);
  const validRevs = allReviews.filter(r => !r.excluded);
  const totals = recs.map(p => (p.aggregate && p.aggregate.total != null ? Number(p.aggregate.total) : null)).filter(v => v != null);
  const gradeCount = k => recs.filter(p => (p.adjustedGrade || (p.aggregate && p.aggregate.grade) || '') === k).length;
  const statusCount = k => recs.filter(p => p.status === k).length;
  const summaryRows = [
    ['총 제안', { v: recs.length, bold: true }],
    ['심사 대기', { v: statusCount('submitted') }],
    ['심사 중', { v: statusCount('reviewing') }],
    ['채택·시행', { v: statusCount('adopted') }],
    ['보류', { v: statusCount('hold') }],
    ['가 등급', { v: gradeCount('가') }],
    ['나 등급', { v: gradeCount('나') }],
    ['다 등급', { v: gradeCount('다') }],
    ['라 등급', { v: gradeCount('라') }],
    ['등급 미정', { v: recs.filter(p => !(p.adjustedGrade || (p.aggregate && p.aggregate.grade))).length }],
    ['위원회 심사표', `${allReviews.length}건 (유효 ${validRevs.length} · 제척 ${allReviews.length - validRevs.length})`],
    ['절사평균 총점 평균', totals.length ? (Math.round(totals.reduce((a, b) => a + b, 0) / totals.length * 10) / 10) + ` / ${PROPOSAL_TOTAL_MAX}` : '-'],
    ['기간', rangeLabel(q.from, q.to)],
    ['추출일시', office.docStamp(nowIso())]
  ];
  const listHeader = ['번호', '접수일시', '상태', '분류', '구역', '제목', '작성자', '사번', '부서', '현황·문제점', '개선방안', '기대효과',
    '위원(유효/제척)', '절사평균 총점', '자동 등급', '최종 등급', '적용 범위', '검토 의견', '심사위원장', '최종 심사일'];
  const listWidths = [6, 18, 12, 17, 13, 28, 13, 16, 17, 32, 32, 24, 12, 12, 9, 9, 12, 28, 10, 12];
  const listRows = recs.map(p => {
    const agg = p.aggregate || {};
    const finalGrade = p.adjustedGrade || agg.grade || '';
    return [
      { v: p.id, align: 'center' }, { v: office.docStamp(p.createdAt), align: 'center' }, p.statusLabel || '',
      p.category || '', p.zone || '', { v: p.title || '', bold: true }, p.userName || '', p.authorSabun || '', p.deptPath || '',
      p.problem || '', p.plan || '', p.effect || '',
      { v: agg.validCount ? `${agg.validCount}/${agg.excludedCount || 0}` : '-', align: 'center' },
      { v: agg.total != null ? agg.total : '-', align: 'center', bold: true },
      { v: agg.grade ? agg.grade + ' 등급' : '-', align: 'center' },
      { v: finalGrade ? finalGrade + ' 등급' : '-', align: 'center', bold: true, fill: finalGrade ? 'FFE6F5EE' : undefined },
      p.appliedScope || '', p.reviewOpinion || '', p.chairName || '', office.docDay(p.finalDate)
    ];
  });
  const committeeHeader = ['번호', '제목', '심사일', '심사위원', '제척 여부', '제척 사유', ...crit.map(c => `${c.label}(${c.max})`), `총점(${PROPOSAL_TOTAL_MAX})`, '메모'];
  const committeeWidths = [6, 26, 12, 12, 9, 16, ...crit.map(() => 8), 10, 26];
  const committeeRows = [];
  for (const p of recs) {
    for (const rv of (p.reviews || [])) {
      committeeRows.push([
        { v: p.id, align: 'center' }, p.title || '', { v: office.docDay(rv.reviewDate), align: 'center' }, rv.reviewerName || '',
        { v: rv.excluded ? '제외' : '유효', align: 'center', fill: rv.excluded ? 'FFFDF2E3' : undefined },
        rv.excluded ? (rv.excludedReason || '') : '',
        ...crit.map(c => ({ v: !rv.excluded && rv.scores && rv.scores[c.key] != null ? rv.scores[c.key] : '', align: 'center' })),
        { v: rv.excluded ? '' : rv.total, align: 'center', bold: true }, rv.memo || ''
      ]);
    }
  }
  const finalHeader = ['번호', '최종 심사일', '심사위원장', '제목', ...crit.map(c => `${c.label} 평균(${c.max})`), `총점(${PROPOSAL_TOTAL_MAX})`, '자동 등급', '조정 등급', '적용 등급', '적용 범위', '검토 의견', '유효 위원', '제척 위원', '평균 방식'];
  const finalWidths = [6, 12, 11, 26, ...crit.map(() => 10), 10, 9, 9, 9, 12, 28, 9, 9, 22];
  const finalRows = recs.map(p => {
    const agg = p.aggregate || {};
    const finalGrade = p.adjustedGrade || agg.grade || '';
    return [
      { v: p.id, align: 'center' }, office.docDay(p.finalDate), p.chairName || '', p.title || '',
      ...crit.map(c => ({ v: agg.scores && agg.scores[c.key] != null ? agg.scores[c.key] : '-', align: 'center' })),
      { v: agg.total != null ? agg.total : '-', align: 'center', bold: true },
      { v: agg.grade ? agg.grade + ' 등급' : '-', align: 'center' },
      { v: p.adjustedGrade ? p.adjustedGrade + ' 등급' : '-', align: 'center' },
      { v: finalGrade ? finalGrade + ' 등급' : '-', align: 'center', bold: true },
      p.appliedScope || '', p.reviewOpinion || '',
      { v: agg.validCount || 0, align: 'center' }, { v: agg.excludedCount || 0, align: 'center' }, agg.methodLabel || ''
    ];
  });
  return office.xlsxBuffer([
    { name: '요약', title: '산안위 개선제안 관리양식 — 요약', subtitle: `${periodLabel(q.from, q.to)} · 출력일 ${office.docDay(todayKstLabel())}`, header: ['항목', '값'], widths: [38, 52], rows: summaryRows, landscape: false, autoFilter: false },
    { name: '제안 목록', title: '산안위 안전보건 개선제안 목록', subtitle: `총 ${recs.length}건 · ${periodLabel(q.from, q.to)}`, header: listHeader, widths: listWidths, rows: listRows, autoFilter: true },
    { name: '위원회 심사표', title: '산업안전보건위원회 개선제안 등급 심사표 (위원회 심사)', subtitle: `심사표 ${allReviews.length}건 (유효 ${validRevs.length} · 제척 ${allReviews.length - validRevs.length})`, header: committeeHeader, widths: committeeWidths, rows: committeeRows, footerNote: '※ 심사위원이 해당 파트, 팀 소속 부서장/동료인 경우는 심사 제외(제척). 총점 120점.' },
    { name: '최종 심사표', title: '산업안전보건위원회 개선제안 등급 심사표 (최종 심사)', subtitle: `총 ${recs.length}건 · 유효 위원 3명 이상이면 최고점·최하점 위원을 뺀 절사평균`, header: finalHeader, widths: finalWidths, rows: finalRows, footerNote: "※ 가 등급(101점 이상, 전사/일부 확대 검토) · 나 등급(86~100) · 다 등급(71~85) · 라 등급(70점 이하)" }
  ]);
}

/* ---------- 위험요인 조사 내보내기 레코드 ---------- */
async function buildRiskExportRecords(req, q) {
  const rows = await db.listRiskOpinionsForExport(50000);
  const out = [];
  for (const r of rows) {
    const rec = riskView(r, req.user);
    const day = rec.checklist && rec.checklist.date ? rec.checklist.date : kstDayOfIso(r.createdAt);
    if (!inDateRange(day, q.from, q.to)) continue;
    if (q.zone && q.zone !== 'all' && String(r.zone || '') !== q.zone) continue;
    if (q.ids && q.ids.length && !q.ids.map(Number).includes(Number(r.id))) continue;
    out.push({ ...rec, authorSabun: r.authorSabun || '', authorLoginId: r.authorLoginId || '', patrolZone: r.patrolZone || '', patrolContent: r.patrolContent || '' });
  }
  return out;
}
function riskAdminWorkbook(recs, q) {
  const SEV = { high: '상', mid: '중', low: '하' };
  const sheet = [];
  let totalOk = 0, totalBad = 0, sevHigh = 0, sevMid = 0, sevLow = 0;
  for (const o of recs) {
    const ck = o.checklist;
    if (ck) {
      for (const it of ck.items) {
        if (it.answer === 'ok') totalOk++;
        else if (it.answer === 'bad') { totalBad++; if (it.severity === 'high') sevHigh++; else if (it.severity === 'mid') sevMid++; else if (it.severity === 'low') sevLow++; }
      }
    }
  }
  const summaryRows = [
    ['총 조사 건수', { v: recs.length, bold: true }],
    ['21문항 점검표 작성', { v: recs.filter(o => o.checklist && o.checklist.items.length).length }],
    ['양호 / 불량 응답', `${totalOk} / ${totalBad}`],
    ['불량 위험정도 (상/중/하)', `${sevHigh} / ${sevMid} / ${sevLow}`],
    ['조치 상태 (검토 중/연계/조치 완료)', `${recs.filter(o => o.status === 'open').length} / ${recs.filter(o => o.status === 'linked').length} / ${recs.filter(o => o.status === 'resolved').length}`],
    ['기간', rangeLabel(q.from, q.to)],
    ['추출일시', office.docStamp(nowIso())]
  ];
  sheet.push({ name: '요약', title: '위험요인 조사(사업장 순회점검) — 요약', subtitle: `${periodLabel(q.from, q.to)} · 출력일 ${office.docDay(todayKstLabel())}`, header: ['항목', '값'], widths: [38, 52], rows: summaryRows, landscape: false });
  const L = v => ({ v, bold: true, fill: 'FFEFF4FA' });
  const HEAD = v => ({ v, bold: true, color: 'FFFFFFFF', fill: 'FF0F3F73', align: 'center' });
  for (const o of recs) {
    const ck = o.checklist;
    const hasCk = !!(ck && ck.items && ck.items.length);
    const rows = [];
    rows.push([L('점검일'), { v: hasCk && ck.date ? `${office.docDay(ck.date)}${ck.weekday ? ` (${ck.weekday})` : ''}` : '-' }, L('소속'), { v: o.orgPath || '-', span: 2 }]);
    rows.push([L('조사 업무 또는\n점검 장소'), { v: (hasCk && ck.place) || '-', span: 2 }, L('근로자 성명'), { v: o.workerName || o.userName || '-' }]);
    rows.push([L('기록 번호'), { v: `#${o.id}` }, L('상태'), { v: o.statusLabel || '-', span: 2 }]);
    if (hasCk) {
      rows.push([HEAD('구분'), HEAD('점검내용'), HEAD('양호/불량'), HEAD('문제점/개선방향'), HEAD('위험정도')]);
      const byNo = new Map(ck.items.map(it => [it.no, it]));
      for (const qq of RISK_CHECKLIST) {
        const it = byNo.get(qq.no);
        const ans = it ? it.answer : '';
        const bad = ans === 'bad';
        rows.push([
          { v: qq.no, align: 'center' }, qq.official,
          { v: ans === 'ok' ? '양호' : bad ? '불량' : '미선택', align: 'center', fill: bad ? 'FFFBE9EB' : undefined, bold: bad },
          bad ? (it.problem || '') : '',
          { v: bad ? (SEV[it.severity] || '-') : '-', align: 'center' }
        ]);
      }
      rows.push([{ v: "※ 조사 내용이 '불량' 인 경우 문제점과 개선방향을 작성하고 유해·위험 정도(상/중/하)를 체크합니다.", italic: true, size: 9, span: 5 }]);
    }
    rows.push([L('구역 / 위험수준'), { v: `${o.zone || '-'} / ${o.levelLabel || '-'}`, span: 2 }, L('작성자 / 부서'), { v: `${o.userName || '-'} / ${o.deptPath || '-'}` }]);
    rows.push([L('유해·위험요인'), { v: o.hazard || '-', span: 4 }]);
    rows.push([L('근로자 의견'), { v: o.opinion || '-', span: 4 }]);
    rows.push([L('연계 순회점검'), { v: o.patrolId ? `#${o.patrolId} ${o.patrolZone || ''}${o.patrolContent ? ' · ' + o.patrolContent : ''}` : '연계 없음', span: 4 }]);
    rows.push([L('조치 결과·답변'), { v: o.actionResult || '-', span: 4 }]);
    rows.push([L('조치자 / 일시'), { v: `${o.actionBy || '-'} / ${office.docStamp(o.actionAt) || '-'}`, span: 2 }, L('등록일시'), { v: office.docStamp(o.createdAt) || '-' }]);
    sheet.push({
      name: `조사 #${o.id}`,
      title: '위험요인 조사(사업장 순회점검)',
      subtitle: `위험성평가 근로자 의견청취 · 조사 #${o.id}`,
      widths: [16, 48, 13, 26, 18],
      rows, freeze: false, autoFilter: false, landscape: false
    });
  }
  return office.xlsxBuffer(sheet);
}

/* ---------- 안전지킴이 내보내기 레코드 ---------- */
async function buildKeeperExportRecords(req, q) {
  const rows = await db.listKeeperLogsForExport(50000);
  return rows.filter(r => inDateRange(r.logDate, q.from, q.to) && (!q.zone || q.zone === 'all' || String(r.zone || '') === q.zone)
    && (!q.ids || !q.ids.length || q.ids.map(Number).includes(Number(r.id))))
    .map(r => keeperView(r, req.user));
}
async function attachKeeperPhotos(rec) {
  const pairs = [
    ['photoBefore1DataUrl', rec.photoBefore1], ['photoBefore2DataUrl', rec.photoBefore2],
    ['photoAfter1DataUrl', rec.photoAfter1], ['photoAfter2DataUrl', rec.photoAfter2],
    ['photoNear1DataUrl', rec.photoNear1], ['photoNear2DataUrl', rec.photoNear2]
  ];
  for (const [key, aid] of pairs) rec[key] = await attachmentDataUrl(aid);
  rec.photoBefore1DataUrl = rec.photoBefore1DataUrl || null;
  return rec;
}
function keeperAdminWorkbook(recs, q) {
  const lvOf = (score, stored) => {
    const lv = office.KEEPER_RISK_LEVELS.find(x => x.label === stored || x.key === stored) || office.keeperRiskLevelOf(score);
    return lv ? lv.label : (stored || '');
  };
  const measureLabel = key => (office.KEEPER_MEASURES.find(m => m.key === String(key)) || {}).label || String(key);
  const header = ['번호', '활동일', '근무조', '구역', '성명', '사번', '소속(팀/파트)', '직책', '입사일자', '활동기간', '제출일시',
    'Ⅱ 유해·위험요인 조사 결과', 'Ⅱ 개선 조치내용', 'Ⅱ 조치 요청 사항', 'Ⅱ 아차사고 사례 공유',
    'Ⅲ 위험요인', 'Ⅲ 주요 유형', 'Ⅲ 가능성', 'Ⅲ 중대성', 'Ⅲ 위험성 크기', 'Ⅲ 관리 수준',
    'Ⅲ 개선 후 가능성', 'Ⅲ 개선 후 중대성', 'Ⅲ 개선 후 크기', 'Ⅲ 개선 후 수준', 'Ⅲ 개선대책 우선순위',
    'Ⅳ 사진 수', 'Ⅳ 사진 위치·설명', 'Ⅴ 개선제안 연계', 'Ⅴ 연계 제안번호', 'Ⅴ 제안 주제', 'Ⅴ 희망등급', '확인상태', '확인자', '확인일시'];
  const widths = [6, 13, 9, 13, 13, 16, 17, 12, 14, 14, 18, 28, 28, 24, 20, 22, 12, 8, 8, 10, 12, 10, 10, 10, 12, 20, 8, 20, 11, 10, 22, 9, 10, 9, 18];
  const rows = recs.map((l, i) => {
    const score = l.riskScore != null ? l.riskScore : (Number(l.likelihood) > 0 && Number(l.severity) > 0 ? Number(l.likelihood) * Number(l.severity) : null);
    const afterScore = l.afterScore != null ? l.afterScore : (Number(l.afterLikelihood) > 0 && Number(l.afterSeverity) > 0 ? Number(l.afterLikelihood) * Number(l.afterSeverity) : null);
    const measures = parseJsonArray(l.measuresJson).map(measureLabel).join(', ');
    const pj = l.proposal || {};
    const photoCount = [l.photoBefore1, l.photoBefore2, l.photoAfter1, l.photoAfter2, l.photoNear1, l.photoNear2].filter(Boolean).length;
    return [
      { v: i + 1, align: 'center' }, { v: office.docDay(l.logDate), align: 'center' }, l.shift || '', l.zone || '',
      { v: l.userName || '', bold: true }, l.sabun || '', l.deptPath || '', l.position || '', office.docDay(l.hireDate), l.activityPeriod || '',
      { v: office.docStamp(l.createdAt), align: 'center' },
      l.surveyResult || '', l.actionContent || '', l.requestContent || '', l.nearMissShare || '',
      l.hazardFactor || '', l.hazardType || '',
      { v: l.likelihood == null ? '' : l.likelihood, align: 'center' }, { v: l.severity == null ? '' : l.severity, align: 'center' },
      { v: score == null ? '' : score, align: 'center', bold: true, fill: score >= 15 ? 'FFFBE9EB' : undefined },
      lvOf(score, l.riskLevel),
      { v: l.afterLikelihood == null ? '' : l.afterLikelihood, align: 'center' }, { v: l.afterSeverity == null ? '' : l.afterSeverity, align: 'center' },
      { v: afterScore == null ? '' : afterScore, align: 'center' },
      lvOf(afterScore, l.afterLevel), measures,
      { v: photoCount, align: 'center' }, l.photoNote || '',
      { v: l.proposalLinked ? 'Y' : 'N', align: 'center', bold: true, fill: l.proposalLinked ? 'FFE6F5EE' : undefined },
      l.proposalId || '', pj.topic || '', pj.grade || '',
      l.statusLabel || '', l.confirmedBy || '', office.docStamp(l.confirmedAt)
    ];
  });
  const summaryRows = [
    ['총 활동보고서', { v: recs.length, bold: true }],
    ['확인 대기 / 확인 완료', `${recs.filter(l => l.status === 'pending').length} / ${recs.filter(l => l.status === 'confirmed').length}`],
    ['위험성평가 작성', { v: recs.filter(l => l.riskScore != null).length }],
    ['허용 불가·중대한 (15점 이상)', { v: recs.filter(l => Number(l.riskScore) >= 15).length }],
    ['개선제안 연계', { v: recs.filter(l => l.proposalLinked).length }],
    ['기간', rangeLabel(q.from, q.to)],
    ['추출일시', office.docStamp(nowIso())]
  ];
  return office.xlsxBuffer([
    { name: '요약', title: '안전지킴이 활동보고서 — 요약', subtitle: `${periodLabel(q.from, q.to)} · 출력일 ${office.docDay(todayKstLabel())}`, header: ['항목', '값'], widths: [38, 52], rows: summaryRows, landscape: false },
    { name: '활동보고서', title: '안전지킴이 활동보고서 (통합양식)', subtitle: `총 ${recs.length}건 · 위험성 크기 = 가능성(1~5) × 중대성(1~4) · 출력일 ${office.docDay(todayKstLabel())}`, header, widths, rows, autoFilter: true, footerNote: '※ 근거 : 「사업장 위험성평가에 관한 지침」(고용노동부고시 제2026-73호, 2026.11.4.) · 아차사고 포함(제10조제3항)' }
  ]);
}

/* ---------- 안전지킴이 v34 입력 검증 ---------- */
async function normalizeKeeperV34(body) {
  const b = body || {};
  const fields = {};
  const str = (key, max, label) => {
    const v = String(b[key] == null ? '' : b[key]).replace(/\r\n/g, '\n').trim();
    if (v.length > max) return `${withTopic(label)} ${max}자 이하로 입력해 주세요.`;
    return null;
  };
  const textDefs = [
    ['hireDate', 'hire_date', 20, '입사일자'], ['activityPeriod', 'activity_period', 40, '활동기간'],
    ['surveyResult', 'survey_result', 2000, '유해·위험요인 조사 결과'], ['actionContent', 'action_content', 2000, '개선 조치내용'],
    ['requestContent', 'request_content', 2000, '조치 요청 사항'], ['nearMissShare', 'near_miss_share', 2000, '아차사고 사례 공유'],
    ['hazardFactor', 'hazard_factor', 300, '위험요인'], ['hazardType', 'hazard_type', 100, '주요 유형'],
    ['photoNote', 'photo_note', 500, '사진 위치·설명']
  ];
  for (const [ck, col, max, label] of textDefs) {
    const err = str(ck, max, label);
    if (err) return { error: err, code: 'TOO_LONG' };
    fields[col] = String(b[ck] == null ? '' : b[ck]).replace(/\r\n/g, '\n').trim();
  }
  if (fields.hire_date && !/^\d{4}-\d{2}-\d{2}$/.test(fields.hire_date)) return { error: '입사일자는 YYYY-MM-DD 형식이어야 합니다.', code: 'BAD_HIRE_DATE' };
  if (fields.hire_date && !validKstDateStr(fields.hire_date)) return { error: '입사일자가 올바른 날짜가 아닙니다.', code: 'BAD_HIRE_DATE' };
  // Ⅲ 위험성평가 — 가능성(1~5) × 중대성(1~4)
  const intOrNull = v => (v === undefined || v === null || v === '' ? null : Number(v));
  const lik = intOrNull(b.likelihood), sev = intOrNull(b.severity);
  if (lik != null || sev != null) {
    if (!Number.isInteger(lik) || lik < 1 || lik > 5) return { error: '가능성은 1~5 중 선택해 주세요.', code: 'BAD_LIKELIHOOD' };
    if (!Number.isInteger(sev) || sev < 1 || sev > 4) return { error: '중대성은 1~4 중 선택해 주세요.', code: 'BAD_SEVERITY' };
    const score = lik * sev;
    fields.likelihood = lik; fields.severity = sev; fields.risk_score = score; fields.risk_level = (office.keeperRiskLevelOf(score) || {}).label || '';
  } else { fields.likelihood = null; fields.severity = null; fields.risk_score = null; fields.risk_level = ''; }
  const aLik = intOrNull(b.afterLikelihood), aSev = intOrNull(b.afterSeverity);
  if (aLik != null || aSev != null) {
    if (!Number.isInteger(aLik) || aLik < 1 || aLik > 5) return { error: '개선 후 가능성은 1~5 중 선택해 주세요.', code: 'BAD_AFTER_LIKELIHOOD' };
    if (!Number.isInteger(aSev) || aSev < 1 || aSev > 4) return { error: '개선 후 중대성은 1~4 중 선택해 주세요.', code: 'BAD_AFTER_SEVERITY' };
    const sc = aLik * aSev;
    fields.after_likelihood = aLik; fields.after_severity = aSev; fields.after_score = sc; fields.after_level = (office.keeperRiskLevelOf(sc) || {}).label || '';
  } else { fields.after_likelihood = null; fields.after_severity = null; fields.after_score = null; fields.after_level = ''; }
  // 개선대책 우선순위 (다중 선택)
  if (b.measures !== undefined) {
    if (!Array.isArray(b.measures)) return { error: '개선대책 우선순위 형식이 올바르지 않습니다.', code: 'BAD_MEASURES' };
    const ms = [...new Set(b.measures.map(String).filter(k => KEEPER_MEASURE_KEYS.includes(k)))];
    if (ms.length !== b.measures.length) return { error: '개선대책 우선순위는 1~4 중에서 선택해 주세요.', code: 'BAD_MEASURES' };
    fields.measures_json = JSON.stringify(ms);
  } else fields.measures_json = '';
  // Ⅳ 활동 사진 6칸
  for (const [ck, col, label] of KEEPER_PHOTO_INPUTS) {
    const ph = parsePhotoId(b[ck]);
    if (ph.error) return { error: `${label} : ${ph.error}`, code: 'VALIDATION' };
    const pe = await checkPhotoAttachment(ph.id);
    if (pe) return { error: `${label} : ${pe}`, code: 'BAD_PHOTO' };
    fields[col] = ph.id;
  }
  // Ⅴ 개선제안 연계
  const rawP = b.proposal && typeof b.proposal === 'object' && !Array.isArray(b.proposal) ? b.proposal : null;
  const linked = !!(rawP && (rawP.linked === true || rawP.linked === 'true' || rawP.linked === 1 || rawP.linked === '1'));
  let proposal = null;
  if (rawP && (linked || rawP.topic || rawP.problem || rawP.plan)) {
    const kind = String(rawP.kind == null ? '' : rawP.kind).trim();
    const topic = String(rawP.topic == null ? '' : rawP.topic).trim();
    const purpose = String(rawP.purpose == null ? '' : rawP.purpose).replace(/\r\n/g, '\n').trim();
    const current = String(rawP.current == null ? '' : rawP.current).replace(/\r\n/g, '\n').trim();
    const problem = String(rawP.problem == null ? '' : rawP.problem).replace(/\r\n/g, '\n').trim();
    const plan = String(rawP.plan == null ? '' : rawP.plan).replace(/\r\n/g, '\n').trim();
    const effect = String(rawP.effect == null ? '' : rawP.effect).replace(/\r\n/g, '\n').trim();
    const grade = String(rawP.grade == null ? '' : rawP.grade).trim();
    if (linked) {
      if (!KEEPER_PROPOSAL_KINDS.includes(kind)) return { error: '개선제안 구분을 선택해 주세요(안전보건·운영·경영).', code: 'BAD_PROPOSAL_KIND' };
      if (!topic) return { error: '개선제안 주제를 입력해 주세요.', code: 'EMPTY_PROPOSAL_TOPIC' };
      if (topic.length > 160) return { error: '개선제안 주제는 160자 이하로 입력해 주세요.', code: 'TOO_LONG' };
      if (!problem) return { error: '개선제안 문제점을 입력해 주세요.', code: 'EMPTY_PROPOSAL_PROBLEM' };
      if (!plan) return { error: '개선제안 개선방안을 입력해 주세요.', code: 'EMPTY_PROPOSAL_PLAN' };
      if (grade && !KEEPER_PROPOSAL_GRADES.includes(grade)) return { error: '희망등급은 가·나·다 중 하나여야 합니다.', code: 'BAD_PROPOSAL_GRADE' };
      if (problem.length > 2000 || plan.length > 2000) return { error: '문제점·개선방안은 2000자 이하로 입력해 주세요.', code: 'TOO_LONG' };
    }
    const ph = parsePhotoId(rawP.photoAttachmentId);
    if (ph.error) return { error: '개선제안 사진 : ' + ph.error, code: 'VALIDATION' };
    const pe = await checkPhotoAttachment(ph.id);
    if (pe) return { error: '개선제안 사진 : ' + pe, code: 'BAD_PHOTO' };
    proposal = { linked, kind, topic, purpose, current, problem, plan, effect, grade, photoAttachmentId: ph.id };
    fields.proposal_json = JSON.stringify(proposal);
  } else {
    fields.proposal_json = '';
  }
  fields.proposal_linked = 0;
  return { error: null, fields, proposal };
}
async function createProposalFromKeeper(pj, ctx) {
  const now = ctx.now || nowIso();
  const title = pj.topic.slice(0, 160);
  const problem = `[현행]\n${pj.current || '-'}\n\n[문제점]\n${pj.problem}`.slice(0, 2000);
  const plan = pj.plan.slice(0, 2000);
  const effect = `[목적]\n${pj.purpose || '-'}\n\n[기대효과]\n${pj.effect || '-'}${pj.grade ? `\n\n[희망등급] ${pj.grade} 등급` : ''}`.slice(0, 1000);
  return db.insertProposal({
    title, category: KEEPER_PROPOSAL_CAT[pj.kind] || '작업환경 개선', zone: ctx.zone || '',
    problem, plan, effect, photo_attachment_id: pj.photoAttachmentId ?? null,
    user_id: ctx.user.id, user_name: ctx.user.name || ctx.user.login_id, dept_path: deptPathOf(ctx.user),
    status: 'submitted', created_at: now, updated_at: now
  });
}
async function attachKeeperAuthor(log) {
  if (!log) return log;
  if (!log.sabun || !log.position) {
    try {
      const u = await db.findUserById(log.userId);
      if (u) { log.sabun = log.sabun || u.sabun || ''; log.position = log.position || u.position || ''; }
    } catch (e) {}
  }
  return log;
}

// 초대 대상자 후보(활성 사용자) — 관리자 개설 화면의 체크리스트·소속/근무조 필터용
app.get('/api/tbm/invitees', requireAdmin, async (req, res) => {
  const raw = await db.listUsers({ active: true });
  const rows = raw.map(u => ({
    id: Number(u.id), loginId: u.login_id, sabun: u.sabun, name: u.name,
    team: u.team || '', part: u.part || '', shift: u.shift || '', position: u.position || '', empStatus: u.emp_status || '',
    role: u.role, roleLabel: ROLE_LABEL[u.role] || u.role
  }));
  const uniq = arr => [...new Set(arr.filter(Boolean))].sort((a, b) => a.localeCompare(b, 'ko'));
  res.json({
    ok: true, users: rows, total: rows.length, zones: TBM_ZONES,
    teams: uniq(rows.map(u => u.team)), shifts: uniq(rows.map(u => u.shift || u.part)),
    // 부서·파트별 일괄 선택용 조직 트리 (구성원 id 포함 · 활성 계정만)
    org: org.buildOrgTree(raw, { selfId: req.user.id }).tree
  });
});

// TBM 목록 — 관리자는 전체(초대 수·서명 완료 수·현장 서명 수), 일반은 본인이 초대된 TBM 만
// + 상단 현황 요약(오늘 개설 · 진행 중 · 내 서명 대기 · 총 서명 완료)
app.get('/api/tbm', requireAuth, async (req, res) => {
  const today = kstDate(new Date());
  if (isAdmin(req.user)) {
    const [rows, mine] = await Promise.all([db.listTbmSessions(), db.listTbmForUser(req.user.id)]);
    const mineById = new Map(mine.map(m => [Number(m.id), m]));
    const items = rows.map(r => {
      const m = mineById.get(Number(r.id));
      return tbmSummaryView({
        ...r, myInvited: !!m, mySigned: !!(m && m.mySigned), mySignedAt: m ? m.mySignedAt : null
      }, { admin: true });
    });
    const pendingCount = items.filter(i => i.pending).length;
    const summary = {
      today: items.filter(i => i.tbmDate === today).length,
      open: items.filter(i => i.status === 'open').length,
      pending: pendingCount,
      signed: items.reduce((n, i) => n + Number(i.signedTotal || 0), 0)
    };
    return res.json({ ok: true, isAdmin: true, items, pendingCount, summary, zones: TBM_ZONES });
  }
  const rows = await db.listTbmForUser(req.user.id);
  const items = rows.map(r => tbmSummaryView({ ...r, myInvited: true }, { admin: false }));
  const pendingCount = items.filter(i => i.pending).length;
  const summary = {
    today: items.filter(i => i.tbmDate === today).length,
    open: items.filter(i => i.status === 'open').length,
    pending: pendingCount,
    signed: items.reduce((n, i) => n + Number(i.signedTotal || 0), 0)
  };
  res.json({ ok: true, isAdmin: false, items, pendingCount, summary, zones: TBM_ZONES });
});

// 새 TBM 개설(관리자) — 제목·날짜·구역·작업내용·위험요인·안전대책 + 초대 대상자(inviteUserIds)
app.post('/api/tbm', requireAdmin, async (req, res) => {
  const body = req.body || {};
  const title = String(body.title == null ? '' : body.title).replace(/\r\n/g, '\n').trim();
  const tbmDate = validDate(body.tbmDate || body.date);
  const zone = String(body.zone == null ? '' : body.zone).trim();
  const workContent = String(body.workContent == null ? '' : body.workContent).replace(/\r\n/g, '\n').trim();
  const hazards = String(body.hazards == null ? '' : body.hazards).replace(/\r\n/g, '\n').trim();
  const safetyMeasures = String(body.safetyMeasures == null ? '' : body.safetyMeasures).replace(/\r\n/g, '\n').trim();
  if (!title) return err(res, 400, 'TBM 제목을 입력해 주세요.', 'EMPTY_TITLE');
  if (title.length > 200) return err(res, 400, '제목은 200자 이하로 입력해 주세요.', 'TOO_LONG');
  if (!tbmDate) return err(res, 400, '날짜를 YYYY-MM-DD 형식으로 입력해 주세요.', 'BAD_DATE');
  if (!TBM_ZONES.includes(zone)) return err(res, 400, '구역을 선택해 주세요(정문·서문·검색대 등).', 'BAD_ZONE');
  if (!workContent) return err(res, 400, '작업·근무 내용을 입력해 주세요.', 'EMPTY_WORK_CONTENT');
  if (workContent.length > 1000) return err(res, 400, '작업·근무 내용은 1000자 이하로 입력해 주세요.', 'TOO_LONG');
  if (!hazards) return err(res, 400, '위험요인을 입력해 주세요.', 'EMPTY_HAZARDS');
  if (hazards.length > 1000) return err(res, 400, '위험요인은 1000자 이하로 입력해 주세요.', 'TOO_LONG');
  if (!safetyMeasures) return err(res, 400, '안전대책을 입력해 주세요.', 'EMPTY_SAFETY_MEASURES');
  if (safetyMeasures.length > 1000) return err(res, 400, '안전대책은 1000자 이하로 입력해 주세요.', 'TOO_LONG');
  // v34 — 공식 양식 별첨3-8 회의록 필드 (모두 선택 · 기존 개설 요청은 그대로 동작)
  const recInput = await normalizeTbmRecordInput(body, req, { forCreate: true, zone });
  if (recInput.error) return err(res, 400, recInput.error, recInput.code);
  const rawInv = body.inviteUserIds !== undefined ? body.inviteUserIds : body.invitees;
  if (!Array.isArray(rawInv) || !rawInv.length) return err(res, 400, '초대 대상자를 한 명 이상 선택해 주세요.', 'EMPTY_INVITEES');
  const ids = [...new Set(rawInv.map(Number).filter(n => Number.isInteger(n) && n > 0))];
  if (!ids.length) return err(res, 400, '초대 대상자를 한 명 이상 선택해 주세요.', 'EMPTY_INVITEES');
  if (ids.length > 1000) return err(res, 400, '초대 대상자는 1000명 이하로 선택해 주세요.', 'TOO_MANY_INVITEES');
  const active = new Set((await db.findActiveUserIds(ids)).map(r => Number(r.id)));
  const invalid = ids.filter(id => !active.has(id));
  if (invalid.length) return err(res, 400, '초대 대상자 중 활성 계정이 아닌 사용자가 있습니다.', 'INVALID_INVITEE');
  const allowRaw = body.allowGuestSign === undefined ? true : parseBoolFlag(body.allowGuestSign);
  if (allowRaw === null) return err(res, 400, '외부 서명 허용 값이 올바르지 않습니다.', 'BAD_ALLOW_GUEST');
  const createdAt = nowIso();
  const id = await db.tx(async () => {
    const newId = await db.insertTbmSession({
      title, tbm_date: tbmDate, zone, work_content: workContent, hazards, safety_measures: safetyMeasures,
      created_by: req.user.id, created_by_name: req.user.name || req.user.login_id, status: 'open', created_at: createdAt,
      allow_guest_sign: allowRaw ? 1 : 0,
      ...recInput.fields
    });
    await db.addTbmInvites(newId, ids);
    return newId;
  });
  await audit(req, 'tbm.create', id, { title, date: tbmDate, zone, invites: ids.length, allowGuestSign: allowRaw });
  const saved = await db.getTbmSession(id);
  const invites = await db.listTbmInvites(id);
  res.status(201).json({ ...tbmDetailPayload(saved, invites, req.user, []), created: true });
});


/* ============================================================
   v34 TBM 문서 출력 (관리자) — 별첨3-7 활동 현황 · 별첨3-8 회의록
   ============================================================ */
// TBM 회의록 보완(관리자) — 전달한 필드만 갱신
app.patch('/api/tbm/:id/record', requireAdmin, async (req, res) => {
  const id = tbmId(req.params.id);
  if (!id) return err(res, 400, 'TBM 번호가 올바르지 않습니다.', 'VALIDATION');
  const existing = await db.getTbmSession(id);
  if (!existing) return err(res, 404, 'TBM을 찾을 수 없습니다.', 'NOT_FOUND');
  const input = await normalizeTbmRecordInput(req.body || {}, req, { partial: true });
  if (input.error) return err(res, 400, input.error, input.code);
  if (!Object.keys(input.fields).length) return err(res, 400, '보완할 내용이 없습니다.', 'EMPTY');
  await db.updateTbmRecord(id, input.fields);
  await audit(req, 'tbm.record_update', id, { fields: Object.keys(input.fields) });
  const saved = await db.getTbmSession(id);
  const [invites, guests] = await Promise.all([db.listTbmInvites(id), db.listTbmGuestSignatures(id)]);
  res.json(tbmDetailPayload(saved, invites, req.user, guests));
});
function parseIdsQuery(req) {
  const raw = req.query.ids ? String(req.query.ids) : '';
  return raw.split(',').map(x => Number(x.trim())).filter(n => Number.isInteger(n) && n > 0).slice(0, 500);
}
// 별첨3-7 사업장 TBM 활동 현황 — .xlsx
app.get('/api/tbm/export.xlsx', requireAdmin, async (req, res) => {
  const q = parseRangeQuery(req);
  if (q.error) return err(res, 400, q.error, 'BAD_DATE');
  q.zone = req.query.zone ? String(req.query.zone).trim() : '';
  const rows = await listTbmForExport(q);
  const buf = await tbmActivityWorkbook(rows, q);
  await audit(req, 'tbm.export_xlsx', null, { count: rows.length, from: q.from, to: q.to, zone: q.zone });
  sendDocFile(res, buf, `hs2-tbm-activity-status-${todayKstLabel().replace(/-/g, '')}.xlsx`, XLSX_MIME);
});
// 별첨3-8 TBM 회의록 — 일괄 .docx (건당 1페이지)
app.get('/api/tbm/export.docx', requireAdmin, async (req, res) => {
  const q = parseRangeQuery(req);
  if (q.error) return err(res, 400, q.error, 'BAD_DATE');
  q.zone = req.query.zone ? String(req.query.zone).trim() : '';
  q.ids = parseIdsQuery(req);
  const rows = await listTbmForExport(q);
  const withPhotos = rows.length <= 30;
  const recs = [];
  for (const s of rows) recs.push(await tbmExportRecordOf(s, { withPhotos }));
  const buf = await office.tbmBulkDocx(recs);
  await audit(req, 'tbm.export_docx', null, { count: recs.length, from: q.from, to: q.to, bulk: true });
  sendDocFile(res, buf, `hs2-tbm-minutes-${todayKstLabel().replace(/-/g, '')}.docx`, DOCX_MIME);
});
// TBM 일괄 PDF 인쇄용 데이터
app.get('/api/tbm/export-data', requireAdmin, async (req, res) => {
  const q = parseRangeQuery(req);
  if (q.error) return err(res, 400, q.error, 'BAD_DATE');
  q.zone = req.query.zone ? String(req.query.zone).trim() : '';
  q.ids = parseIdsQuery(req);
  const rows = await listTbmForExport(q);
  const items = [];
  for (const s of rows) items.push(await tbmExportRecordOf(s, { detail: true }));
  res.setHeader('Cache-Control', 'no-store');
  res.json({ ok: true, from: q.from, to: q.to, count: items.length, items });
});
// 건별 TBM 회의록 — .docx (활동 사진 포함)
app.get('/api/tbm/:id/export.docx', requireAdmin, async (req, res) => {
  const id = tbmId(req.params.id);
  if (!id) return err(res, 400, 'TBM 번호가 올바르지 않습니다.', 'VALIDATION');
  const session = await db.getTbmSession(id);
  if (!session) return err(res, 404, 'TBM을 찾을 수 없습니다.', 'NOT_FOUND');
  const rec = await tbmExportRecordOf(session, { withPhotos: true });
  const buf = await office.tbmDocx(rec);
  await audit(req, 'tbm.export_docx', id, { title: session.title, bulk: false });
  sendDocFile(res, buf, `hs2-tbm-minute-${id}.docx`, DOCX_MIME);
});

// TBM 상세 — 관리자는 초대자 전원(자필 서명 이미지·서명시각·미서명자)+현장 서명, 일반은 본인 초대/서명 정보(비초대 403)
app.get('/api/tbm/:id', requireAuth, async (req, res) => {
  const id = tbmId(req.params.id);
  if (!id) return err(res, 400, 'TBM 번호가 올바르지 않습니다.', 'VALIDATION');
  const session = await db.getTbmSession(id);
  if (!session) return err(res, 404, 'TBM을 찾을 수 없습니다.', 'NOT_FOUND');
  const invites = await db.listTbmInvites(id);
  const invited = invites.some(x => Number(x.userId) === Number(req.user.id));
  if (!isAdmin(req.user) && !invited) return err(res, 403, '초대된 근무자만 볼 수 있는 TBM입니다.', 'FORBIDDEN');
  const guests = isAdmin(req.user) ? await db.listTbmGuestSignatures(id) : [];
  res.json(tbmDetailPayload(session, invites, req.user, guests));
});

/* ---------- 비로그인 현장(QR·링크) 서명 — 공개 API ---------- */
// 공개 조회: allow_guest_sign=1 인 TBM 의 제목·일자·구역·작업내용·위험요인·안전대책·상태·외부 서명 수만.
app.get('/api/tbm/public/:code', async (req, res) => {
  const code = tbmShareCodeOf(req.params.code);
  const session = code ? await db.getTbmSessionByShareCode(code) : null;
  if (!session) return err(res, 404, 'TBM을 찾을 수 없습니다. 링크를 다시 확인해 주세요.', 'NOT_FOUND');
  if (session.allowGuestSign === false) return err(res, 403, '이 TBM은 QR·링크 외부 서명이 허용되지 않았습니다. 현장 담당자에게 문의해 주세요.', 'GUEST_SIGN_DISABLED');
  const guestCount = await db.countTbmGuestSignatures(session.id);
  res.setHeader('Cache-Control', 'no-store');
  res.json({ ok: true, tbm: tbmPublicView(session, guestCount), guestSignCount: guestCount });
});

// 공개 서명 제출: { teamName, empNo, name, signatureData } — 마감 400 TBM_CLOSED · 비허용 403 · 중복 400 ALREADY_SIGNED
app.post('/api/tbm/public/:code/sign', async (req, res) => {
  const code = tbmShareCodeOf(req.params.code);
  const session = code ? await db.getTbmSessionByShareCode(code) : null;
  if (!session) return err(res, 404, 'TBM을 찾을 수 없습니다. 링크를 다시 확인해 주세요.', 'NOT_FOUND');
  if (session.allowGuestSign === false) return err(res, 403, '이 TBM은 QR·링크 외부 서명이 허용되지 않았습니다. 현장 담당자에게 문의해 주세요.', 'GUEST_SIGN_DISABLED');
  if (session.status !== 'open') return err(res, 400, '마감된 TBM에는 서명할 수 없습니다.', 'TBM_CLOSED');
  const body = req.body || {};
  const teamName = cleanUserField(body.teamName, 60);
  const empNo = cleanUserField(body.empNo, 30);
  const name = cleanUserField(body.name, 40);
  if (!teamName) return err(res, 400, '소속을 입력해 주세요.', 'EMPTY_TEAM');
  if (!empNo) return err(res, 400, '사번을 입력해 주세요.', 'EMPTY_EMP_NO');
  if (!name) return err(res, 400, '성명을 입력해 주세요.', 'EMPTY_NAME');
  const raw = body.signatureData;
  const bad = tbmSignError(raw);
  if (bad) return err(res, 400, bad.error, bad.code);
  const signatureData = String(raw).trim();
  if (await db.findTbmGuestSignature(session.id, empNo, name)) {
    return err(res, 400, '이미 서명하신 TBM입니다.', 'ALREADY_SIGNED');
  }
  const signedAt = nowIso();
  try {
    await db.insertTbmGuestSignature({
      tbm_id: session.id, team_name: teamName, emp_no: empNo, name,
      signed_at: signedAt, signature_data: signatureData, created_at: signedAt
    });
  } catch (e) {
    if (isUniqueViolation(e)) return err(res, 400, '이미 서명하신 TBM입니다.', 'ALREADY_SIGNED');
    throw e;
  }
  await audit(req, 'tbm.guest_sign', session.id, {
    title: session.title, zone: session.zone, date: session.tbmDate, name, empNo, team: teamName
  }, null);
  const guestCount = await db.countTbmGuestSignatures(session.id);
  res.status(201).json({
    ok: true, signedAt, signedLabel: kstShort(signedAt),
    guestSignature: { teamName, empNo, name, signedAt, signedLabel: kstShort(signedAt), signatureData },
    guestSignCount: guestCount
  });
});

// TBM 공유 QR코드 (관리자) — 외부 패키지 없이 서버에서 SVG 로 생성 · 오프라인에서도 깨지지 않음
app.get('/api/tbm/:id/qr.svg', requireAdmin, async (req, res) => {
  const id = tbmId(req.params.id);
  if (!id) return err(res, 400, 'TBM 번호가 올바르지 않습니다.', 'VALIDATION');
  const session = await db.getTbmSession(id);
  if (!session) return err(res, 404, 'TBM을 찾을 수 없습니다.', 'NOT_FOUND');
  if (!session.shareCode) return err(res, 404, '공유 코드가 없습니다.', 'NO_SHARE_CODE');
  const base = publicBaseUrl(req);
  const url = `${base}/tbm-sign/${session.shareCode}`;
  try {
    const size = Math.max(120, Math.min(720, Number(req.query.size) || 260));
    const svg = qr.svg(url, { size, margin: 4, dark: '#0B1626', light: '#FFFFFF', label: `TBM ${session.title} 공유 QR코드` });
    res.setHeader('Content-Type', 'image/svg+xml; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    res.send(svg);
  } catch (e) {
    console.error('[server] QR 생성 실패:', e && e.message ? e.message : e);
    return err(res, 500, 'QR코드를 생성하지 못했습니다.', 'QR_FAILED');
  }
});

// QR·링크 비로그인 서명 허용/차단 전환(관리자)
app.patch('/api/tbm/:id/guest-sign', requireAdmin, async (req, res) => {
  const id = tbmId(req.params.id);
  if (!id) return err(res, 400, 'TBM 번호가 올바르지 않습니다.', 'VALIDATION');
  const session = await db.getTbmSession(id);
  if (!session) return err(res, 404, 'TBM을 찾을 수 없습니다.', 'NOT_FOUND');
  const allow = parseBoolFlag(req.body ? req.body.allowGuestSign : undefined);
  if (allow === null) return err(res, 400, '외부 서명 허용 값이 올바르지 않습니다.', 'BAD_ALLOW_GUEST');
  if (session.allowGuestSign === allow) return res.json({ ok: true, tbm: tbmView(session), allowGuestSign: allow, unchanged: true });
  await db.setTbmAllowGuestSign(id, allow ? 1 : 0);
  await audit(req, 'tbm.guest_toggle', id, { title: session.title, allowGuestSign: allow, by: req.user.login_id });
  res.json({ ok: true, tbm: tbmView(await db.getTbmSession(id)), allowGuestSign: allow });
});

// 자필 서명 제출 — 초대된 근무자만, 진행 중(open)인 TBM 에 한 번만. 미초대 403 · 마감 400 TBM_CLOSED · 중복 400 ALREADY_SIGNED
app.post('/api/tbm/:id/sign', requireAuth, async (req, res) => {
  const id = tbmId(req.params.id);
  if (!id) return err(res, 400, 'TBM 번호가 올바르지 않습니다.', 'VALIDATION');
  const session = await db.getTbmSession(id);
  if (!session) return err(res, 404, 'TBM을 찾을 수 없습니다.', 'NOT_FOUND');
  const invite = await db.getTbmInvite(id, req.user.id);
  if (!invite) {
    await audit(req, 'access.denied', `POST /api/tbm/${id}/sign`, '초대되지 않은 TBM 서명 시도');
    return err(res, 403, '초대된 근무자만 서명할 수 있습니다.', 'FORBIDDEN');
  }
  if (session.status !== 'open') return err(res, 400, '마감된 TBM에는 서명할 수 없습니다.', 'TBM_CLOSED');
  if (invite.signedAt) return err(res, 400, '이미 자필 서명을 완료했습니다.', 'ALREADY_SIGNED');
  const raw = req.body ? req.body.signatureData : undefined;
  const bad = tbmSignError(raw);
  if (bad) return err(res, 400, bad.error, bad.code);
  const signatureData = String(raw).trim();
  const signedAt = nowIso();
  const changed = await db.signTbmInvite(id, req.user.id, signatureData, signedAt);
  if (!changed) return err(res, 400, '이미 자필 서명을 완료했습니다.', 'ALREADY_SIGNED');
  await audit(req, 'tbm.sign', id, { title: session.title, zone: session.zone, date: session.tbmDate, by: req.user.login_id });
  const saved = await db.getTbmInvite(id, req.user.id);
  const progress = await db.getTbmProgress(id);
  res.status(201).json({ ok: true, invite: tbmInviteView(saved), signedAt, signedLabel: kstShort(signedAt), progress });
});

// TBM 마감 ↔ 다시 열기(관리자)
app.patch('/api/tbm/:id/status', requireAdmin, async (req, res) => {
  const id = tbmId(req.params.id);
  if (!id) return err(res, 400, 'TBM 번호가 올바르지 않습니다.', 'VALIDATION');
  const session = await db.getTbmSession(id);
  if (!session) return err(res, 404, 'TBM을 찾을 수 없습니다.', 'NOT_FOUND');
  const status = String((req.body && req.body.status) || '');
  if (!['open', 'closed'].includes(status)) return err(res, 400, '상태는 open(진행 중)·closed(마감) 중 하나여야 합니다.', 'BAD_STATUS');
  if (session.status === status) return res.json({ ok: true, tbm: tbmView(session), unchanged: true });
  await db.setTbmStatus(id, status);
  await audit(req, 'tbm.status', id, { title: session.title, from: session.status, to: status, by: req.user.login_id });
  res.json({ ok: true, tbm: tbmView(await db.getTbmSession(id)) });
});

// TBM 참석·서명부 CSV(엑셀 UTF-8 BOM) — 관리자 전용 · 초대 직원 + 현장(QR·링크) 서명 구분 출력
app.get('/api/tbm/:id/export.csv', requireAdmin, async (req, res) => {
  const id = tbmId(req.params.id);
  if (!id) return err(res, 400, 'TBM 번호가 올바르지 않습니다.', 'VALIDATION');
  const session = await db.getTbmSession(id);
  if (!session) return err(res, 404, 'TBM을 찾을 수 없습니다.', 'NOT_FOUND');
  const [invites, guests] = await Promise.all([db.listTbmInvites(id), db.listTbmGuestSignatures(id)]);
  const header = ['번호', '구분', 'TBM제목', 'TBM일자', '구역', '이름', '사번', '아이디', '소속', '파트', '근무조', '서명여부', '서명시각'];
  const lines = [header.join(',')];
  let no = 0;
  invites.forEach(i => {
    no += 1;
    lines.push([
      no, '초대 직원', session.title, session.tbmDate, session.zone, i.name, i.sabun, i.loginId,
      i.team, i.part, i.shift, i.signedAt ? '서명 완료' : '미서명', i.signedAt ? kstFull(i.signedAt) : ''
    ].map(csvCell).join(','));
  });
  guests.forEach(g => {
    no += 1;
    lines.push([
      no, '현장 서명(QR)', session.title, session.tbmDate, session.zone, g.name, g.empNo, '',
      g.teamName, '', '', '서명 완료', g.signedAt ? kstFull(g.signedAt) : ''
    ].map(csvCell).join(','));
  });
  await audit(req, 'tbm.export', id, {
    title: session.title, total: invites.length, signed: invites.filter(i => i.signedAt).length, guests: guests.length
  });
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="hs2-tbm-${id}-signatures.csv"`);
  res.setHeader('Cache-Control', 'no-store');
  res.send('\uFEFF' + lines.join('\r\n') + '\r\n');
});

/* -------------------------------------------------------- live comments */
// 실시간 현장 톡: 로그인한 누구나 작성, 최근 100건 또는 ?after_id= 증분 조회,
// 본인 또는 관리자만 삭제. 다른 기기에서 보낸 메시지도 같은 DB에서 조회된다.
app.get('/api/live-comments', requireAuth, async (req, res) => {
  const afterRaw = req.query.after_id;
  if (afterRaw !== undefined && afterRaw !== '') {
    const afterId = Math.max(0, Math.floor(Number(afterRaw) || 0));
    const rows = await db.listLiveCommentsAfter(afterId, 200);
    const comments = rows.map(c => liveCommentView(c, req.user));
    return res.json({
      ok: true, incremental: true, comments,
      latestId: comments.length ? comments[comments.length - 1].id : afterId
    });
  }
  const limit = Math.min(100, Math.max(1, Number(req.query.limit || 100) || 100));
  const rows = await db.listLiveComments(limit);
  const comments = rows.map(c => liveCommentView(c, req.user));
  res.json({
    ok: true, incremental: false, comments,
    latestId: comments.length ? comments[comments.length - 1].id : 0
  });
});

app.post('/api/live-comments', requireAuth, async (req, res) => {
  const body = req.body || {};
  const content = String(body.content == null ? '' : body.content).replace(/\r\n/g, '\n').trim();
  if (!content) return err(res, 400, '메시지 내용을 입력해 주세요.', 'EMPTY_CONTENT');
  if (content.length > 500) return err(res, 400, '메시지는 500자 이하로 입력해 주세요.', 'TOO_LONG');
  const deviceLabel = normalizeDeviceLabel(body.deviceLabel, req);
  const createdAt = nowIso();
  const id = await db.insertLiveComment({
    author_id: req.user.id, author_name: req.user.name || req.user.login_id,
    author_role: req.user.role, device_label: deviceLabel, content, created_at: createdAt
  });
  await audit(req, 'live.comment.create', id, { device: deviceLabel, length: content.length });
  const saved = await db.getLiveComment(id);
  res.status(201).json({ ok: true, comment: liveCommentView(saved, req.user) });
});

app.delete('/api/live-comments/:id', requireAuth, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) return err(res, 400, '메시지 번호가 올바르지 않습니다.', 'VALIDATION');
  const c = await db.getLiveComment(id);
  if (!c) return err(res, 404, '메시지를 찾을 수 없습니다.', 'NOT_FOUND');
  const own = Number(c.authorId) === Number(req.user.id);
  if (!own && !isAdmin(req.user)) {
    await audit(req, 'access.denied', `DELETE /api/live-comments/${id}`, '본인 메시지 아님');
    return err(res, 403, '본인 메시지 또는 관리자만 삭제할 수 있습니다.', 'FORBIDDEN');
  }
  await db.deleteLiveComment(id);
  await audit(req, 'live.comment.delete', id, { author: c.authorName, by: req.user.login_id, moderated: !own });
  res.json({ ok: true, deleted: id });
});

/* ------------------------------------------------------------------ mail */
// 현재 메일 발송 설정 상태 — #/me 설정 화면에서 보여 준다. (키 값은 내려보내지 않는다)
app.get('/api/mail/status', requireAuth, async (req, res) => {
  res.json(await mailStatusPayload());
});

// 받는 이메일 주소 변경 — 관리자 전용(일반 계정은 403). app_settings.report_email 에 저장하고 감사로그를 남긴다.
// 이후 순회점검·이슈 메일과 테스트 메일이 모두 이 주소로 발송된다.
app.put('/api/mail/recipient', requireAdmin, async (req, res) => {
  const body = req.body || {};
  const raw = body.email !== undefined ? body.email : (body.reportEmail !== undefined ? body.reportEmail : body.to);
  const email = String(raw == null ? '' : raw).trim();
  if (!email) return err(res, 400, '받는 이메일 주소를 입력해 주세요.', 'EMPTY_EMAIL');
  if (email.length > 254 || !mailer.isValidEmail(email)) {
    return err(res, 400, '이메일 주소 형식이 올바르지 않습니다. 예: name@example.com', 'BAD_EMAIL');
  }
  const prev = await getReportRecipient();
  const saved = await db.setSetting(REPORT_EMAIL_KEY, email, nowIso());
  await audit(req, 'mail.recipient.update', email, { from: prev.to, fromSource: prev.source, to: email });
  res.json({
    ok: true, to: email, toSource: 'db', updatedAt: saved.updatedAt,
    mail: mailer.status(email, 'db'),
    message: `받는 이메일 주소를 ${email}로 저장했습니다.`
  });
});

// 테스트 메일 보내기. 미설정이어도 200 으로 "왜 못 보냈는지"를 정직하게 알려 준다.
app.post('/api/mail/test', requireAuth, async (req, res) => {
  const recipient = await getReportRecipient();
  const st = mailer.status(recipient.to, recipient.source);
  const at = nowIso();
  if (!st.configured) {
    const result = {
      status: mailer.STATUS.SKIPPED_NOT_CONFIGURED,
      provider: null, to: st.to, at, attachmentCount: 0,
      error: '메일 발송이 아직 설정되지 않았습니다. Render 환경변수에 BREVO_API_KEY(또는 RESEND_API_KEY)와 MAIL_FROM 을 넣으면 바로 켜집니다.'
    };
    await audit(req, 'mail.test', 'setup', { status: result.status, target: st.to });
    return res.json({ ok: true, configured: false, ...mailResultView(result), message: result.error });
  }
  const subject = '[휴먼TSS] 메일 발송 테스트';
  const html = mailer.buildInspectionMail({
    id: 'test', zone: '설정 확인', content: '이 메일이 보이면 메일 발송 설정이 정상입니다.\n순회점검·이슈 등록 시 사진과 내용이 이 주소로 자동 발송됩니다.',
    authorName: req.user.name || req.user.login_id, deviceLabel: detectDeviceLabel(req.headers['user-agent']), createdAt: at
  }, { attachments: [] });
  const result = await mailer.sendMail({ ...html, subject: subject + ' · ' + kstDate(), to: st.to });
  await audit(req, 'mail.test', 'setup', {
    status: result.status, provider: result.provider, target: result.to,
    ...(result.error ? { error: String(result.error).slice(0, 300) } : {})
  });
  res.json({
    ok: true, configured: true, ...mailResultView(result),
    message: result.status === mailer.STATUS.SENT
      ? `${result.to}로 테스트 메일을 보냈습니다. 받은편지함(스팸함 포함)을 확인해 주세요.`
      : (result.error || '테스트 메일을 보내지 못했습니다.')
  });
});

/* ============================================================================
   계정 관리 — 본인 비밀번호 변경 · 관리자 개별/일괄 계정 관리
   - 아이디=사번, 초기 비밀번호=사번, must_change_password=1 로 계정을 만들고
     첫 로그인 때 본인이 새 비밀번호로 바꾸게 한다.
   - 관리자 기능은 requireAdmin, 모든 변경은 audit_logs 에 남긴다.
   ========================================================================== */

// 본인 비밀번호 변경 (로그인한 누구나)
app.post('/api/me/privacy-agree', requireAuth, async (req, res) => {
  const body = req.body || {};
  const agreed = parseBoolFlag(body.agreed);
  if (agreed !== true) return err(res, 400, '개인정보 수집·이용에 동의한 뒤 계속해 주세요.', 'NOT_AGREED');
  const now = nowIso();
  await db.setPrivacyAgreed(req.user.id, now);
  await audit(req, 'auth.privacy_agree', req.user.login_id, { agreed: true });
  const u = await db.findUserById(req.user.id);
  req.user = { ...req.user, privacy_agreed_at: now };
  res.json({
    ok: true, user: publicUser(u || { ...req.user, privacy_agreed_at: now }),
    message: '개인정보 수집·이용에 동의했습니다. 시설보안 포털을 이용할 수 있습니다.'
  });
});

app.post('/api/me/password', requireAuth, async (req, res) => {
  const body = req.body || {};
  const currentPassword = body.currentPassword !== undefined ? String(body.currentPassword)
    : (body.current !== undefined ? String(body.current) : (body.oldPassword !== undefined ? String(body.oldPassword) : ''));
  const rawNew = body.newPassword !== undefined ? body.newPassword : (body.new !== undefined ? body.new : body.password);
  const newPassword = rawNew === undefined || rawNew === null ? '' : String(rawNew);
  if (!currentPassword || !newPassword) return err(res, 400, '현재 비밀번호와 새 비밀번호를 모두 입력해 주세요.', 'EMPTY_PASSWORD');
  const u = await db.findUserById(req.user.id);
  if (!u) return err(res, 401, '로그인이 필요합니다. 다시 로그인해 주세요.', 'UNAUTHENTICATED');
  if (!bcrypt.compareSync(currentPassword, u.password_hash || '')) {
    await audit(req, 'user.password.change_failed', u.login_id, { reason: '현재 비밀번호 불일치' });
    return err(res, 400, '현재 비밀번호가 올바르지 않습니다.', 'BAD_CURRENT_PASSWORD');
  }
  if (newPassword.length < MIN_PASSWORD_LEN) return err(res, 400, `새 비밀번호는 ${MIN_PASSWORD_LEN}자 이상이어야 합니다.`, 'WEAK_PASSWORD');
  if (Buffer.byteLength(newPassword, 'utf8') > MAX_PASSWORD_BYTES) return err(res, 400, '새 비밀번호는 72바이트 이하로 입력해 주세요.', 'TOO_LONG_PASSWORD');
  if (newPassword === currentPassword) return err(res, 400, '현재 비밀번호와 다른 비밀번호를 입력해 주세요.', 'SAME_PASSWORD');
  if (newPassword === String(u.sabun) || newPassword === String(u.login_id)) {
    return err(res, 400, '사번(초기 비밀번호)은 새 비밀번호로 사용할 수 없습니다.', 'INITIAL_PASSWORD_FORBIDDEN');
  }
  const now = nowIso();
  await db.setUserPassword(u.id, bcrypt.hashSync(newPassword, 10), 0, now);
  if (req.sid) await db.deleteOtherUserSessions(u.id, req.sid); // 다른 기기에 남은 세션은 끊는다
  await audit(req, 'user.password.change', u.login_id, { by: 'self', otherSessionsRevoked: true });
  res.json({
    ok: true, user: publicUser({ ...u, must_change_password: 0 }),
    message: '비밀번호를 변경했습니다. 다음 로그인부터 새 비밀번호를 사용하세요.'
  });
});

// 전체 계정 목록 + 요약(팀 필터·상태 필터용)
app.get('/api/admin/users', requireAdmin, async (req, res) => {
  const q = String(req.query.q || '').trim();
  const team = String(req.query.team || '').trim();
  const activeRaw = req.query.active;
  let active;
  if (activeRaw === '1' || activeRaw === 'true') active = true;
  else if (activeRaw === '0' || activeRaw === 'false') active = false;
  const mustChange = req.query.mustChange === '1' || req.query.mustChange === 'true' || req.query.mustChange === 'must';
  const role = req.query.role === 'admin' ? 'admin' : undefined;
  const rows = await db.listUsers({ q, team, active, mustChange, role });
  const summary = await db.usersSummary();
  res.json({ ok: true, users: rows.map(adminUserView), filtered: rows.length, total: summary.total, summary });
});

// 샘플 양식 CSV 다운로드
app.get('/api/admin/users/import-template.csv', requireAdmin, (req, res) => {
  const csv = '\uFEFF사번,성명,부서,파트,근무조,직책,상태,권한\r\n'
    + '20260001,홍길동,HS2사업팀 > 나노2그룹 > 화성1팀,화성1_A1,교대-A,선임,,일반\r\n'
    + '20260002,김영희,HS2사업팀 > 나노2그룹 > 화성2팀,,주간,팀장,휴직,관리자\r\n';
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="employees-sample.csv"; filename*=UTF-8''${encodeURIComponent('직원_일괄등록_샘플.csv')}`);
  res.send(csv);
});

// 개별 직원 추가 — 사번·이름만 넣으면 아이디=사번, 초기 비번=사번, must_change_password=1
app.post('/api/admin/users', requireAdmin, async (req, res) => {
  const body = req.body || {};
  const empNo = cleanUserField(body.empNo !== undefined ? body.empNo : (body.sabun !== undefined ? body.sabun : (body.username !== undefined ? body.username : body.loginId)), 30);
  const username = cleanUserField(body.username !== undefined ? body.username : (body.loginId !== undefined ? body.loginId : empNo), 30);
  const name = cleanUserField(body.name, 40);
  if (!empNo) return err(res, 400, '사번을 입력해 주세요.', 'EMPTY_SABUN');
  if (!VALID_LOGIN_ID.test(empNo)) return err(res, 400, '사번은 영문·숫자·. _ - 조합 30자 이하로 입력해 주세요.', 'BAD_SABUN');
  if (!VALID_LOGIN_ID.test(username)) return err(res, 400, '아이디는 영문·숫자·. _ - 조합 30자 이하로 입력해 주세요.', 'BAD_USERNAME');
  if (!name) return err(res, 400, '이름을 입력해 주세요.', 'EMPTY_NAME');
  const role = cleanUserField(body.role || 'user', 20) || 'user';
  // 최고관리자(superadmin)는 최고관리자만 새로 지정할 수 있다. 일반 관리자는 user/admin만.
  const allowedRoles = isSuper(req.user) ? ['user', 'admin', 'superadmin'] : ['user', 'admin'];
  if (!allowedRoles.includes(role)) return err(res, 400, '권한은 user(일반) 또는 admin(관리자)만 지정할 수 있습니다.', 'BAD_ROLE');
  const team = org.normalizeTeamInput(cleanUserField(body.team, 120)), part = cleanUserField(body.part, 60), shift = cleanUserField(body.shift, 60), position = cleanUserField(body.position, 60);
  const empStatus = org.normalizeEmpStatus(body.empStatus !== undefined ? body.empStatus : body.emp_status);

  const dup = (await db.findUserByLoginId(empNo)) || (username.toLowerCase() !== empNo.toLowerCase() ? await db.findUserByLoginId(username) : null);
  if (dup) return err(res, 409, '이미 같은 사번 또는 아이디의 계정이 있습니다.', 'DUPLICATE_USER');

  const providedRaw = body.initialPassword !== undefined ? body.initialPassword : (body.password !== undefined ? body.password : body.pw);
  let initial = providedRaw === undefined || providedRaw === null ? '' : String(providedRaw);
  let autoPassword = false;
  if (!initial) { initial = empNo; autoPassword = true; }
  else {
    if (initial.length < MIN_PASSWORD_LEN) return err(res, 400, `초기 비밀번호는 ${MIN_PASSWORD_LEN}자 이상이어야 합니다.`, 'WEAK_PASSWORD');
    if (Buffer.byteLength(initial, 'utf8') > MAX_PASSWORD_BYTES) return err(res, 400, '초기 비밀번호는 72바이트 이하로 입력해 주세요.', 'TOO_LONG_PASSWORD');
  }
  const mc = parseBoolFlag(body.mustChangePassword);
  const mustChange = mc === null ? 1 : (mc ? 1 : 0);
  const now = nowIso();
  const id = await db.insertUser({
    login_id: username, sabun: empNo, name, team, part, shift, position, emp_status: empStatus, role,
    status: 'active', active: 1, password_hash: bcrypt.hashSync(initial, 10),
    must_change_password: mustChange, member_id: null, created_at: now, updated_at: now
  });
  await audit(req, 'user.create', username, { targetId: id, sabun: empNo, name, team, part, shift, position, empStatus, role, autoPassword });
  const created = await db.findUserById(id);
  res.status(201).json({
    ok: true, user: adminUserView(created), autoPassword,
    tempPassword: autoPassword ? initial : undefined,
    message: autoPassword ? `${name} 계정을 추가했습니다. 초기 비밀번호는 사번(${empNo})입니다.` : `${name} 계정을 추가했습니다.`
  });
});

// 엑셀(.xlsx/.xls)·CSV 일괄 등록
app.post('/api/admin/users/import', requireAdmin, (req, res, next) => {
  uploadImportMemory.single('file')(req, res, (e) => {
    if (e) {
      if (e.code === 'LIMIT_FILE_SIZE') return err(res, 413, `파일은 ${MAX_UPLOAD_MB}MB 이하만 올릴 수 있습니다.`, 'FILE_TOO_LARGE');
      if (e.code === 'EXT_NOT_ALLOWED') return err(res, 400, e.message || '엑셀(.xlsx/.xls) 또는 CSV(.csv) 파일만 올릴 수 있습니다.', 'EXT_NOT_ALLOWED');
      return err(res, 400, '파일 업로드에 실패했습니다. 다시 시도해 주세요.', 'UPLOAD_ERROR');
    }
    if (!req.file || !req.file.buffer || !req.file.buffer.length) return err(res, 400, '등록할 파일이 없습니다.', 'NO_FILE');
    (async () => {
      const filename = decodeName(req.file.originalname || 'employees.xlsx');
      const body = req.body || {};
      const dupRaw = String(body.duplicate !== undefined ? body.duplicate : (body.onDuplicate !== undefined ? body.onDuplicate : body.mode || 'skip')).toLowerCase();
      const dupMode = dupRaw === 'update' ? 'update' : 'skip';

      let parsed;
      try { parsed = parseImportFile(req.file.buffer, filename); }
      catch (pe) { return err(res, 400, pe.message || '파일을 읽지 못했습니다.', 'BAD_IMPORT_FILE'); }

      const existing = await db.listUsers({});
      const bySabun = new Map();
      const byLogin = new Map();
      for (const u of existing) {
        bySabun.set(String(u.sabun || '').toUpperCase(), u);
        byLogin.set(String(u.login_id || '').toLowerCase(), u);
      }
      const now = nowIso();
      const toCreate = [];
      const toUpdate = [];
      const skipped = [];
      for (const p of parsed.people) {
        const key = String(p.sabun).toUpperCase();
        const ex = bySabun.get(key);
        if (ex) {
          if (dupMode !== 'update') { skipped.push({ sabun: p.sabun, name: p.name, reason: '이미 등록된 사번' }); continue; }
          if (ex.role === 'superadmin') { skipped.push({ sabun: p.sabun, name: p.name, reason: '최고관리자 계정은 변경하지 않음' }); continue; }
          const cur = { name: ex.name || '', team: ex.team || '', part: ex.part || '', shift: ex.shift || '', position: ex.position || '', emp_status: ex.emp_status || '' };
          const nxt = {
            name: p.name || cur.name, team: p.team ? org.normalizeTeamInput(p.team) : cur.team, part: p.part || cur.part,
            shift: p.shift || cur.shift, position: p.position || cur.position,
            emp_status: p.empStatus !== null && p.empStatus !== undefined ? p.empStatus : cur.emp_status
          };
          const changed = Object.keys(nxt).some(k => String(nxt[k] || '') !== String(cur[k] || ''));
          if (!changed) { skipped.push({ sabun: p.sabun, name: p.name, reason: '이미 등록됨 · 변경 내용 없음' }); continue; }
          toUpdate.push({ id: Number(ex.id), ...nxt });
          continue;
        }
        const login = p.loginId || p.sabun;
        if (byLogin.has(login.toLowerCase()) || bySabun.has(login.toUpperCase())) {
          skipped.push({ sabun: p.sabun, name: p.name, reason: `아이디 중복(${login})` });
          continue;
        }
        byLogin.set(login.toLowerCase(), { login_id: login, sabun: p.sabun });
        bySabun.set(key, { login_id: login, sabun: p.sabun });
        toCreate.push({
          login_id: login, sabun: p.sabun, name: p.name, team: p.team || '', part: p.part || '', shift: p.shift || '',
          position: p.position || '', emp_status: p.empStatus || '', role: p.role === 'admin' ? 'admin' : 'user', status: 'active', active: 1,
          must_change_password: 1, member_id: null, created_at: now, updated_at: now
        });
      }

      // 750명 규모를 고려해 해시는 비동기로 묶음 처리한다. 초기 비밀번호(사번)는 첫 로그인 후 변경되므로
      // 일괄 등록 시에는 cost 8 로 빠르게 해시하고, 본인이 바꾼 비밀번호는 cost 10 으로 저장한다.
      const HASH_ROUNDS = 8;
      const BATCH = 100;
      for (let i = 0; i < toCreate.length; i += BATCH) {
        const part = toCreate.slice(i, i + BATCH);
        const hashes = await Promise.all(part.map(u => bcrypt.hash(u.sabun, HASH_ROUNDS)));
        part.forEach((u, j) => { u.password_hash = hashes[j]; });
      }

      if (toCreate.length || toUpdate.length) {
        await db.tx(async () => {
          if (toCreate.length) await db.insertUsersBulk(toCreate);
          for (const u of toUpdate) await db.updateUserProfile(u.id, u, now);
        });
      }

      await audit(req, 'user.import', filename, {
        filename, duplicateMode: dupMode, sheets: parsed.stats.sheets, dataRows: parsed.stats.dataRows,
        unique: parsed.stats.unique, created: toCreate.length, updated: toUpdate.length,
        skipped: skipped.length, invalid: parsed.stats.invalidCount
      });

      res.json({
        ok: true, filename, duplicateMode: dupMode,
        sheets: parsed.stats.sheets, rows: parsed.stats.dataRows, unique: parsed.stats.unique,
        created: toCreate.length, updated: toUpdate.length, skipped: skipped.length,
        invalid: parsed.stats.invalidCount,
        skippedList: skipped.slice(0, 30), invalidList: parsed.stats.invalid,
        createdSample: toCreate.slice(0, 5).map(u => ({ sabun: u.sabun, name: u.name, team: u.team, part: u.part, shift: u.shift, position: u.position, empStatus: u.emp_status })),
        message: `신규 ${toCreate.length}명 · 업데이트 ${toUpdate.length}명 · 건너뜀 ${skipped.length}명`
      });
    })().catch(next);
  });
});

// 계정 정보·권한·활성 상태 변경
app.patch('/api/admin/users/:id', requireAdmin, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) return err(res, 400, '계정 번호가 올바르지 않습니다.', 'VALIDATION');
  const target = await db.findUserById(id);
  if (!target) return err(res, 404, '계정을 찾을 수 없습니다.', 'NOT_FOUND');
  if (target.role === 'superadmin' && !isSuper(req.user)) return err(res, 403, '최고관리자 계정은 최고관리자만 변경할 수 있습니다.', 'FORBIDDEN');
  const body = req.body || {};
  const isSelf = Number(target.id) === Number(req.user.id);

  const updates = {};
  const detail = {};
  for (const f of ['name', 'team', 'part', 'shift', 'position']) {
    if (body[f] === undefined) continue;
    let v = cleanUserField(body[f], f === 'name' ? 40 : (f === 'team' ? 120 : 60));
    if (f === 'team') v = org.normalizeTeamInput(v);
    if (f === 'name' && !v) return err(res, 400, '이름은 비울 수 없습니다.', 'EMPTY_NAME');
    if (v !== String(target[f] || '')) { updates[f] = v; detail[f] = { from: target[f] || '', to: v }; }
  }
  const empRaw = body.empStatus !== undefined ? body.empStatus : body.emp_status;
  if (empRaw !== undefined) {
    const v = org.normalizeEmpStatus(empRaw);
    if (v !== String(target.emp_status || '')) { updates.emp_status = v; detail.empStatus = { from: target.emp_status || '', to: v }; }
  }
  if (body.role !== undefined) {
    const role = String(body.role).trim();
    if (!['user', 'admin'].includes(role)) return err(res, 400, '권한은 user(일반) 또는 admin(관리자)만 지정할 수 있습니다.', 'BAD_ROLE');
    if (isSelf && role !== 'admin') return err(res, 400, '본인 계정의 관리자 권한은 해제할 수 없습니다.', 'SELF_DEMOTION');
    if (target.role === 'superadmin') return err(res, 400, '최고관리자 권한은 변경할 수 없습니다.', 'PROTECTED_SUPERADMIN');
    if (role !== target.role) { updates.role = role; detail.role = { from: target.role, to: role }; }
  }
  let deactivate = false;
  if (body.active !== undefined) {
    const on = parseBoolFlag(body.active);
    if (on === null) return err(res, 400, 'active 값은 true 또는 false 여야 합니다.', 'BAD_ACTIVE');
    const currentlyActive = target.status !== 'disabled' && Number(target.active) !== 0;
    if (!on && isSelf) return err(res, 400, '본인 계정은 비활성화할 수 없습니다.', 'SELF_DEACTIVATE');
    if (on !== currentlyActive) {
      if (!on) deactivate = true;
      updates.active = on ? 1 : 0;
      updates.status = on ? 'active' : 'disabled';
      detail.active = { from: currentlyActive, to: on };
    }
  }
  const unlock = parseBoolFlag(body.unlock) === true;
  const willUnlock = unlock && (!!target.locked_until || Number(target.failed_attempts || 0) > 0);
  if (willUnlock) detail.unlock = true;
  if (!Object.keys(updates).length && !willUnlock) return res.json({ ok: true, user: adminUserView(target), unchanged: true });

  const now = nowIso();
  if (Object.keys(updates).length) { updates.updated_at = now; await db.updateUserFields(id, updates); }
  if (willUnlock) await db.unlockUser(id, now);
  // 비활성화·관리자 권한 해제는 기존 세션도 즉시 끊는다.
  if (deactivate || updates.role === 'user') await db.deleteUserSessions(id);
  await audit(req, 'user.update', target.login_id, { targetId: id, by: req.user.login_id, changes: detail });
  const updated = await db.findUserById(id);
  res.json({ ok: true, user: adminUserView(updated) });
});

// 비밀번호를 사번으로 초기화(첫 로그인 후 변경하도록 must_change_password=1)
app.post('/api/admin/users/:id/reset-password', requireAdmin, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) return err(res, 400, '계정 번호가 올바르지 않습니다.', 'VALIDATION');
  const target = await db.findUserById(id);
  if (!target) return err(res, 404, '계정을 찾을 수 없습니다.', 'NOT_FOUND');
  if (target.role === 'superadmin' && !isSuper(req.user)) return err(res, 403, '최고관리자 계정은 최고관리자만 초기화할 수 있습니다.', 'FORBIDDEN');
  if (Number(target.id) === Number(req.user.id)) return err(res, 400, '본인 비밀번호는 [내 계정·설정] 화면에서 변경해 주세요.', 'SELF_RESET');
  const temp = String(target.sabun || target.login_id || '').trim();
  if (!temp) return err(res, 400, '이 계정에는 사번이 없어 초기화할 비밀번호를 정할 수 없습니다.', 'NO_SABUN');
  const now = nowIso();
  await db.setUserPassword(id, bcrypt.hashSync(temp, 10), 1, now);
  await db.deleteUserSessions(id);
  await audit(req, 'user.reset_password', target.login_id, { targetId: id, by: req.user.login_id, tempPasswordIsSabun: true });
  const updated = await db.findUserById(id);
  res.json({
    ok: true, user: adminUserView(updated), tempPassword: temp,
    message: `비밀번호를 사번(${temp})으로 초기화했습니다.`
  });
});

/* ------------------------------------------------------------ static & 404 */
// 첫 화면(index.html)은 압축해 내려 모바일 첫 로딩을 줄인다. (의존성 추가 없이 Node 내장 zlib)
// ETag 를 함께 보내므로 화면이 바뀌지 않았으면 다음 접속부터는 본문을 다시 받지 않는다(304).
const INDEX_HTML = path.join(__dirname, 'public', 'index.html');
let __indexCache = { mtimeMs: 0, raw: null, gz: null, br: null, etag: '' };
function readIndexHtml() {
  const st = fs.statSync(INDEX_HTML);
  if (__indexCache.mtimeMs !== st.mtimeMs) {
    const raw = fs.readFileSync(INDEX_HTML);
    const c = { mtimeMs: st.mtimeMs, raw, gz: zlib.gzipSync(raw, { level: 9 }), br: null, etag: `W/"${crypto.createHash('sha1').update(raw).digest('hex').slice(0, 20)}"` };
    // 브로틀리는 더 작지만 만드는 데 몇 초 걸린다. 뒤에서 만들어 두고 준비되면 그때부터 쓴다.
    const q = zlib.constants;
    zlib.brotliCompress(raw, { params: { [q.BROTLI_PARAM_QUALITY]: 11, [q.BROTLI_PARAM_MODE]: q.BROTLI_MODE_TEXT, [q.BROTLI_PARAM_SIZE_HINT]: raw.length } }, (e, buf) => { if (!e) c.br = buf; });
    __indexCache = c;
  }
  return __indexCache;
}
function sendIndexHtml(req, res, next) {
  try {
    const c = readIndexHtml();
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Vary', 'Accept-Encoding');
    res.setHeader('ETag', c.etag);
    if (req.fresh) { res.statusCode = 304; return res.end(); }
    const accept = String(req.headers['accept-encoding'] || '');
    if (c.br && /\bbr\b/.test(accept)) {
      res.setHeader('Content-Encoding', 'br');
      return res.end(c.br);
    }
    if (/\bgzip\b/.test(accept)) {
      res.setHeader('Content-Encoding', 'gzip');
      return res.end(c.gz);
    }
    return res.end(c.raw);
  } catch (e) { return next(); }
}
app.get(['/', '/index.html'], sendIndexHtml);
// 현장(비로그인) 서명 직링크 — /tbm-sign/:code 로 들어와도 같은 화면(index.html)을 내려 해시 라우트로 넘긴다.
app.get(/^\/tbm-sign\/[A-Za-z0-9]{4,16}\/?$/, sendIndexHtml);
app.use(express.static(path.join(__dirname, 'public'), {
  index: 'index.html', maxAge: 0,
  // 글꼴·사진은 거의 바뀌지 않으므로 다시 묻지 않게 한다. 화면 파일과 sw.js 는 늘 새로 확인한다.
  setHeaders(res, file) {
    if (/[\\/]fonts[\\/]/.test(file)) res.setHeader('Cache-Control', 'public, max-age=2592000');
    else if (/[\\/](images|icons)[\\/]/.test(file)) res.setHeader('Cache-Control', 'public, max-age=86400');
  }
}));
app.use('/api', (req, res) => err(res, 404, '요청한 API 주소를 찾을 수 없습니다.', 'NOT_FOUND'));

// 마지막 오류 처리: 사용자에게 읽을 수 있는 한국어 메시지만 내려준다.
app.use((e, req, res, next) => {
  console.error('[error]', e && e.stack ? e.stack : e);
  if (res.headersSent) return next(e);
  if (e && e.type === 'entity.too.large') return err(res, 413, '요청 본문이 너무 큽니다.', 'TOO_LARGE');
  if (e && e.type === 'entity.parse.failed') return err(res, 400, '요청 형식이 올바르지 않습니다.', 'BAD_JSON');
  err(res, 500, '서버 오류가 발생했습니다. 잠시 후 다시 시도해 주세요.', 'SERVER_ERROR');
});

/* ------------------------------------------------------------------ start */
if (require.main === module) {
  ready.then(() => {
    app.listen(PORT, HOST, () => {
      console.log(`[server] 시설보안 그룹 포털 — http://localhost:${PORT} (bind ${HOST})`);
      console.log(`[server] DB=${db.kind() === 'pg' ? 'PostgreSQL (DATABASE_URL)' : DB_PATH}`);
      console.log(`[server] uploads=${r2.isEnabled() ? `Cloudflare R2 (bucket ${r2.config().bucket})` : (db.kind() === 'pg' ? 'PostgreSQL attachment_blobs' : UPLOAD_DIR)} (정적 제공 안 함 · 인증 다운로드만)`);
    });
  }).catch(e => {
    console.error('[server] 시작 실패:', e && e.stack ? e.stack : e);
    process.exit(1);
  });
  // 클라우드(예: Render)에서 정상 종료 신호를 받으면 DB 연결을 닫고 끝낸다.
  for (const sig of ['SIGTERM', 'SIGINT']) {
    process.on(sig, () => { db.close().catch(() => {}).then(() => process.exit(0)); });
  }
}

module.exports = app;
module.exports.ready = ready;
