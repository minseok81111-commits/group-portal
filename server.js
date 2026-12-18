'use strict';
/* ============================================================================
   시설보안 그룹 포털 — 서버 버전 (Node.js + Express + SQLite/PostgreSQL)
   - 화면: public/index.html (기존 단일 HTML 데모의 CSS·구조 유지, 데이터 계층만 fetch)
   - API : /api/*  (로그인·게시글·첨부·구성원·근무표·순찰・감사로그)
   - DB  : db.js — DATABASE_URL 이 있으면 PostgreSQL, 없으면 SQLite
           첨부: SQLite 는 uploads/ 폴더, PostgreSQL 은 attachment_blobs(BYTEA)

   운영 전환 시 바꿀 자리는 주석에 "[운영]" 으로 표시했습니다.
   ========================================================================== */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const express = require('express');
const multer = require('multer');
const bcrypt = require('bcrypt');
const db = require('./db');
const mailer = require('./mailer');
const { BASE_MONDAY, TEST_ACCOUNTS } = require('./seed');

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
const ALLOWED_EXT = new Set(['.pdf', '.hwp', '.hwpx', '.doc', '.docx', '.xls', '.xlsx', '.ppt', '.pptx', '.csv', '.txt', '.zip', '.jpg', '.jpeg', '.png', '.gif', '.webp']);
const PHOTO_EXT = new Set(['.jpg', '.jpeg', '.png', '.gif', '.webp']);
const ISSUE_STATUS = ['open', 'doing', 'done'];
const ISSUE_STATUS_LABEL = { open: '미조치', doing: '조치중', done: '조치완료' };
const PHOTO_MIME = { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.gif': 'image/gif', '.webp': 'image/webp' };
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
})();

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

/* --------------------------------------------------------------- helpers */
const nowIso = () => new Date().toISOString();
function kstDate(d = new Date()) {
  return new Date(d.getTime() + 9 * 3600 * 1000).toISOString().slice(0, 10);
}
function kstShort(iso) {
  // post_reads 확인 표시용 "MM/DD HH:MM" (한국시간)
  const t = new Date(new Date(iso).getTime() + 9 * 3600 * 1000);
  const p = v => String(v).padStart(2, '0');
  return `${p(t.getUTCMonth() + 1)}/${p(t.getUTCDate())} ${p(t.getUTCHours())}:${p(t.getUTCMinutes())}`;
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
  if (!PHOTO_EXT.has(ext)) return '사진 파일(jpg, png, gif, webp)만 첨부할 수 있습니다.';
  return null;
}
// 첨부(사진)의 실제 바이트를 읽어 온다. SQLite 는 uploads/ 파일, PostgreSQL 은 DB(BYTEA).
async function readAttachmentBuffer(a) {
  if (!a) return null;
  try {
    if (db.kind() === 'pg') return (await db.getAttachmentBlob(a.id)) || null;
    if (!a.stored_name) return null;
    const file = path.join(UPLOAD_DIR, path.basename(a.stored_name));
    return fs.existsSync(file) ? fs.readFileSync(file) : null;
  } catch (e) {
    console.error('[mail] 첨부 읽기 실패:', a && a.id, e && e.message);
    return null;
  }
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
  return {
    id: u.id, loginId: u.login_id, sabun: u.sabun, name: u.name, team: u.team,
    position: u.position, role: u.role, memberId: u.member_id
  };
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
app.use(async (req, res, next) => {
  try {
    const token = parseCookies(req).gp_sid;
    if (token) {
      const s = await db.findSession(token);
      if (s && s.expires_at > nowIso() && s.status === 'active') {
        req.sid = token;
        req.user = {
          id: s.user_id, login_id: s.login_id, sabun: s.sabun, name: s.name,
          team: s.team, position: s.position, role: s.role, member_id: s.member_id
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
    res.json({ ok: true, mode: db.kind(), time: nowIso() });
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
  if (u.status === 'disabled') {
    await audit(req, 'auth.login_failed', loginId, '비활성 계정', { id: u.id, login_id: u.login_id });
    return err(res, 403, '사용이 중지된 계정입니다. 관리자에게 문의해 주세요.', 'ACCOUNT_DISABLED');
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
  res.json({
    ok: true,
    user: publicUser(req.user),
    reads: await readLabels(req.user.id),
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
  res.json({ ok: true, post: await db.getPost(existing.id) });
});

app.delete('/api/posts/:id', requireAdmin, async (req, res) => {
  const post = await db.getPost(req.params.id);
  if (!post) return err(res, 404, '문서를 찾을 수 없습니다.', 'NOT_FOUND');
  const atts = await db.getAttachmentsForPost(post.id);
  await db.deletePost(post.id);
  for (const a of atts) {
    if (a.stored_name && !a.is_demo) {
      try { fs.unlinkSync(path.join(UPLOAD_DIR, path.basename(a.stored_name))); } catch (e) { /* 이미 없으면 무시 */ }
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

/* ---------------------------------------------------------------- uploads */
function decodeName(name) {
  // 브라우저가 보낸 UTF-8 파일명이 latin1 로 풀리는 경우를 되돌린다.
  try {
    const fixed = Buffer.from(String(name), 'latin1').toString('utf8');
    return /\uFFFD/.test(fixed) ? String(name) : fixed;
  } catch (e) { return String(name); }
}

// SQLite 모드: uploads/ 폴더에 저장 / PostgreSQL 모드: 메모리에 받아 DB(BYTEA)에 저장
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
  const pick = db.kind() === 'pg' ? uploadMemory.single('file') : uploadDisk.single('file');
  pick(req, res, (e) => {
    if (e) {
      if (e.code === 'LIMIT_FILE_SIZE') return err(res, 413, `파일은 ${MAX_UPLOAD_MB}MB 이하만 올릴 수 있습니다.`, 'FILE_TOO_LARGE');
      if (e.code === 'EXT_NOT_ALLOWED') {
        const ext = path.extname(decodeName((req.file && req.file.originalname) || '')).toLowerCase();
        return err(res, 400, `허용되지 않는 파일 형식입니다(${ext || '확장자 없음'}). 허용: pdf, hwp, docx, xlsx, pptx, jpg, png, zip 등`, 'EXT_NOT_ALLOWED');
      }
      return err(res, 400, '파일 업로드에 실패했습니다. 다시 시도해 주세요.', 'UPLOAD_ERROR');
    }
    if (!req.file) return err(res, 400, '업로드할 파일이 없습니다.', 'NO_FILE');
    (async () => {
      const filename = decodeName(req.file.originalname);
      const ext = path.extname(filename).toLowerCase().replace(/^\./, '');
      const size = req.file.size || (req.file.buffer ? req.file.buffer.length : 0);
      const id = await db.insertAttachment({
        post_id: null, filename,
        stored_name: req.file.filename || null,
        ext, mime: req.file.mimetype || null, size_bytes: size,
        size_label: formatSize(size), is_demo: 0, uploaded_by: req.user.id, created_at: nowIso()
      });
      if (db.kind() === 'pg') await db.putAttachmentBlob(id, req.file.buffer);
      await audit(req, 'upload.create', id, { filename, size });
      res.status(201).json({
        ok: true,
        attachment: { id, filename, ext, size, sizeLabel: formatSize(size), url: `/api/attachments/${id}/download` }
      });
    })().catch(next);
  });
});

// 현장 사진 업로드: 로그인한 누구나(관리자 전용 아님) 이미지 1장을 올리고 attachment id 를 받는다.
// 이후 순회점검·이슈 등록에서 그 id 를 참조한다(저장은 기존 attachments + attachment_blobs/uploads 재활용).
app.post('/api/photos', requireAuth, (req, res, next) => {
  const pick = db.kind() === 'pg' ? uploadPhotoMemory.single('file') : uploadPhotoDisk.single('file');
  pick(req, res, (e) => {
    if (e) {
      if (e.code === 'LIMIT_FILE_SIZE') return err(res, 413, `사진은 ${MAX_UPLOAD_MB}MB 이하만 올릴 수 있습니다.`, 'FILE_TOO_LARGE');
      if (e.code === 'EXT_NOT_ALLOWED') return err(res, 400, '사진 파일(jpg, png, gif, webp)만 올릴 수 있습니다.', 'EXT_NOT_ALLOWED');
      return err(res, 400, '사진 업로드에 실패했습니다. 다시 시도해 주세요.', 'UPLOAD_ERROR');
    }
    if (!req.file) return err(res, 400, '업로드할 사진이 없습니다.', 'NO_FILE');
    (async () => {
      const filename = decodeName(req.file.originalname);
      const ext = path.extname(filename).toLowerCase().replace(/^\./, '');
      const size = req.file.size || (req.file.buffer ? req.file.buffer.length : 0);
      const id = await db.insertAttachment({
        post_id: null, filename, stored_name: req.file.filename || null,
        ext, mime: req.file.mimetype || PHOTO_MIME['.' + ext] || 'application/octet-stream',
        size_bytes: size, size_label: formatSize(size), is_demo: 0, uploaded_by: req.user.id, created_at: nowIso()
      });
      if (db.kind() === 'pg') await db.putAttachmentBlob(id, req.file.buffer);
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
  if (db.kind() === 'pg') {
    const buf = await db.getAttachmentBlob(a.id);
    if (!buf) return err(res, 404, '저장된 사진을 찾을 수 없습니다.', 'FILE_MISSING');
    res.setHeader('Content-Length', buf.length);
    return res.end(buf);
  }
  if (!a.stored_name) return err(res, 404, '저장된 사진을 찾을 수 없습니다.', 'FILE_MISSING');
  const file = path.join(UPLOAD_DIR, path.basename(a.stored_name));
  if (!fs.existsSync(file)) return err(res, 404, '저장된 사진을 찾을 수 없습니다.', 'FILE_MISSING');
  res.setHeader('Content-Length', fs.statSync(file).size);
  fs.createReadStream(file).pipe(res);
});

app.get('/api/attachments/:id/download', requireAuth, async (req, res) => {
  const a = await db.getAttachment(Number(req.params.id));
  if (!a) return err(res, 404, '첨부 파일을 찾을 수 없습니다.', 'NOT_FOUND');
  if (a.is_demo) return err(res, 404, '샘플 데이터의 첨부는 실제 파일이 저장되어 있지 않습니다.', 'DEMO_ATTACHMENT');
  const ascii = a.filename.replace(/[^\x20-\x7E]/g, '_').replace(/"/g, '');
  res.setHeader('Content-Type', 'application/octet-stream');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Disposition', `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(a.filename)}`);

  if (db.kind() === 'pg') {
    const buf = await db.getAttachmentBlob(a.id);
    if (!buf) return err(res, 404, '저장된 파일을 찾을 수 없습니다. 관리자에게 문의해 주세요.', 'FILE_MISSING');
    res.setHeader('Content-Length', buf.length);
    return res.end(buf);
  }

  if (!a.stored_name) return err(res, 404, '저장된 파일을 찾을 수 없습니다. 관리자에게 문의해 주세요.', 'FILE_MISSING');
  const file = path.join(UPLOAD_DIR, path.basename(a.stored_name));
  if (!fs.existsSync(file)) return err(res, 404, '저장된 파일을 찾을 수 없습니다. 관리자에게 문의해 주세요.', 'FILE_MISSING');
  res.setHeader('Content-Length', fs.statSync(file).size);
  fs.createReadStream(file).pipe(res);
});

/* ------------------------------------------------- members / shifts / patrol */
app.get('/api/members', requireAuth, async (req, res) => {
  res.json({ ok: true, members: await db.listMembers() });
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
  // "📧 메일로도 전송" — 기본 ON. 저장은 이미 성공했고, 메일 결과만 정직하게 알려 준다.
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
  if (!ISSUE_STATUS.includes(status)) return err(res, 400, '상태는 open(미조치)·doing(조치중)·done(조치완료) 중 하나여야 합니다.', 'BAD_STATUS');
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

// 받는 이메일 주소 변경 — 로그인한 누구나. app_settings.report_email 에 저장하고 감사로그를 남긴다.
// 이후 순회점검·이슈 메일과 테스트 메일이 모두 이 주소로 발송된다.
app.put('/api/mail/recipient', requireAuth, async (req, res) => {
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
    message: `받는 이메일 주소를 ${email} 로 저장했습니다.`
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
      ? `${result.to} 로 테스트 메일을 보냈습니다. 받은편지함(스팸함 포함)을 확인해 주세요.`
      : (result.error || '테스트 메일을 보내지 못했습니다.')
  });
});

/* ------------------------------------------------------------ static & 404 */
app.use(express.static(path.join(__dirname, 'public'), { index: 'index.html', maxAge: 0 }));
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
      console.log(`[server] uploads=${db.kind() === 'pg' ? 'PostgreSQL attachment_blobs' : UPLOAD_DIR} (정적 제공 안 함 · 인증 다운로드만)`);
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
