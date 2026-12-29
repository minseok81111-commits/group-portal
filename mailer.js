'use strict';
/* ============================================================================
   mailer.js — 순회점검·이슈 사진/내용 자동 메일 발송
   ----------------------------------------------------------------------------
   Render 무료 플랜은 SMTP(465/587) 아웃바운드가 막히는 경우가 있어,
   HTTPS(443) REST API 만 사용합니다.

     1순위  Brevo  : POST https://api.brevo.com/v3/smtp/email      (헤더 api-key)
                      무료 하루 300통, 카드 등록 없음
                      첨부: attachment: [{ name, content(base64) }]
     2순위  Resend : POST https://api.resend.com/emails            (Bearer)
                      첨부: attachments: [{ filename, content(base64) }]

   설정 환경변수
     BREVO_API_KEY        Brevo API 키 (있으면 Brevo 우선)
     RESEND_API_KEY       Resend API 키 (Brevo 키가 없을 때 사용)
     MAIL_FROM            보내는 사람 주소 (Brevo 에서 '인증'한 주소여야 발송됨)
     DEFAULT_REPORT_EMAIL 받는 사람 기본값 (기본 minseok1004.song@humantss.com)
                          ※ 포털 #/me 에서 받는 주소를 바꾸면 DB(app_settings.report_email)의
                            값이 환경변수보다 우선한다. (server.js 가 to 로 넘겨준다)
     MAIL_MAX_ATTACH_MB   한 통에 첨부할 원본 사진 총 용량 상한 (기본 6MB)

   키가 없으면 발송하지 않고 status:'skipped_not_configured' 를 돌려줍니다.
   점검/사진 저장은 메일과 무관하게 항상 먼저 성공합니다.
   ========================================================================== */

const DEFAULT_REPORT_EMAIL = 'minseok1004.song@humantss.com';
const BREVO_URL = () => (process.env.BREVO_API_URL || 'https://api.brevo.com/v3/smtp/email');
const RESEND_URL = () => (process.env.RESEND_API_URL || 'https://api.resend.com/emails');
const TIMEOUT_MS = Number(process.env.MAIL_TIMEOUT_MS || 15000);

const STATUS = {
  SENT: 'sent',
  SKIPPED_NOT_CONFIGURED: 'skipped_not_configured',
  SKIPPED_USER_OFF: 'skipped_user_off',
  FAILED: 'failed'
};

const EMAIL_RE = /^[^\s@<>",;]+@[^\s@<>",;]+\.[A-Za-z]{2,}$/;

function envTrim(name) {
  const v = process.env[name];
  return v == null ? '' : String(v).trim();
}

// "이름 <주소>" 또는 "주소" 를 { name, email } 로 나눈다.
function parseAddress(raw) {
  const s = String(raw == null ? '' : raw).trim();
  const m = /^(.*)<([^>]+)>$/.exec(s);
  if (m) {
    const name = m[1].trim().replace(/^["']|["']$/g, '');
    return { name: name || '', email: m[2].trim() };
  }
  return { name: '', email: s };
}

// 환경변수 DEFAULT_REPORT_EMAIL → 없으면 기본 주소. (DB 설정이 없을 때의 fallback)
function fallbackReportEmail() {
  return envTrim('DEFAULT_REPORT_EMAIL') || DEFAULT_REPORT_EMAIL;
}

// 받는 주소 형식 검사 (공백·따옴표·꺾쇠 등 머리글자 깨뜨릴 문자 금지)
function isValidEmail(raw) {
  const s = String(raw == null ? '' : raw).trim();
  return s.length > 0 && s.length <= 254 && EMAIL_RE.test(s);
}

function config(toOverride) {
  const brevoKey = envTrim('BREVO_API_KEY');
  const resendKey = envTrim('RESEND_API_KEY');
  const provider = brevoKey ? 'brevo' : (resendKey ? 'resend' : null);
  const to = String(toOverride == null ? '' : toOverride).trim() || fallbackReportEmail();
  const rawFrom = envTrim('MAIL_FROM');
  // Brevo 는 '인증한 주소'면 개인·회사 메일 모두 발신자로 쓸 수 있어서
  // MAIL_FROM 이 없으면 받는 주소를 그대로 발신자 기본값으로 둔다.
  // Resend 는 인증한 도메인 주소만 발신 가능하므로 테스트 주소를 기본값으로 둔다.
  const fallbackFrom = provider === 'resend' ? '휴먼TSS 포털 <onboarding@resend.dev>' : DEFAULT_REPORT_EMAIL;
  const from = parseAddress(rawFrom || fallbackFrom);
  return {
    provider,
    providerLabel: provider === 'brevo' ? 'Brevo' : provider === 'resend' ? 'Resend' : '',
    apiKey: provider === 'brevo' ? brevoKey : provider === 'resend' ? resendKey : '',
    url: provider === 'brevo' ? BREVO_URL() : provider === 'resend' ? RESEND_URL() : '',
    fromName: from.name || '휴먼TSS 시설·안전 포털',
    fromEmail: from.email,
    fromIsDefault: !rawFrom,
    to,
    maxAttachBytes: Math.max(1, Number(envTrim('MAIL_MAX_ATTACH_MB') || 6)) * 1024 * 1024
  };
}

// 화면(#/me)에 보여 줄 현재 설정 상태 (키 값 자체는 절대 내보내지 않는다)
//   to      : 지금 실제로 메일을 받는 주소 (DB 설정 → 환경변수 → 기본값 순)
//   toSource: 'db'(포털에서 바꾼 주소) | 'env'(DEFAULT_REPORT_EMAIL) | 'default'
function status(toOverride, toSource) {
  const c = config(toOverride);
  const source = toSource || (String(toOverride == null ? '' : toOverride).trim()
    ? 'db' : (envTrim('DEFAULT_REPORT_EMAIL') ? 'env' : 'default'));
  return {
    ok: true,
    configured: !!c.provider,
    provider: c.provider,
    providerLabel: c.providerLabel,
    transport: 'https-api',
    from: c.fromEmail,
    fromName: c.fromName,
    fromIsDefault: c.fromIsDefault,
    to: c.to,
    toSource: source,
    defaultReportEmail: DEFAULT_REPORT_EMAIL,
    fallbackTo: fallbackReportEmail(),
    settingKey: 'report_email',
    maxAttachMb: Math.round(c.maxAttachBytes / (1024 * 1024)),
    envKeys: {
      apiKey: c.provider === 'brevo' ? 'BREVO_API_KEY' : c.provider === 'resend' ? 'RESEND_API_KEY' : 'BREVO_API_KEY',
      from: 'MAIL_FROM',
      to: 'DEFAULT_REPORT_EMAIL'
    }
  };
}

/* ------------------------------------------------------------------ helpers */
function escHtml(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function kstLabel(iso) {
  try {
    const t = new Date(new Date(iso).getTime() + 9 * 3600 * 1000);
    const p = v => String(v).padStart(2, '0');
    return `${t.getUTCFullYear()}.${p(t.getUTCMonth() + 1)}.${p(t.getUTCDate())} ${p(t.getUTCHours())}:${p(t.getUTCMinutes())} (한국 시간)`;
  } catch (e) { return String(iso || ''); }
}
function fmtBytes(n) {
  const b = Number(n) || 0;
  if (b >= 1024 * 1024) return (b / (1024 * 1024)).toFixed(1).replace(/\.0$/, '') + 'MB';
  if (b >= 1024) return Math.round(b / 1024) + 'KB';
  return b + 'B';
}
function emailSafeName(name) {
  const s = String(name || 'photo').replace(/[\\/:*?"<>|\r\n]+/g, '_').slice(0, 80);
  return s || 'photo';
}

/* -------------------------------------------------------------- mail bodies */
function mailShell(title, kicker, rows, contentHtml, footerNote) {
  const rowHtml = rows.filter(r => r && r[1] != null && r[1] !== '')
    .map(([k, v]) => `<tr>
        <th align="left" style="padding:8px 12px 8px 0;font:600 12px/1.5 -apple-system,'Malgun Gothic',sans-serif;color:#7b8aa6;white-space:nowrap;vertical-align:top">${escHtml(k)}</th>
        <td style="padding:8px 0;font:400 13px/1.6 -apple-system,'Malgun Gothic',sans-serif;color:#111c2f;vertical-align:top">${v}</td>
      </tr>`).join('');
  const body = contentHtml
    ? `<div style="margin-top:14px;padding:12px 14px;background:#f5f7fb;border-left:3px solid #ffb02e;border-radius:0 8px 8px 0;font:400 13px/1.7 -apple-system,'Malgun Gothic',sans-serif;color:#1b2740;white-space:pre-wrap">${contentHtml}</div>`
    : '';
  return `<!DOCTYPE html><html lang="ko"><body style="margin:0;padding:0;background:#eef1f7">
  <div style="max-width:640px;margin:0 auto;padding:20px 14px">
    <div style="background:#05080f;border-radius:14px 14px 0 0;padding:16px 20px">
      <div style="font:700 11px/1.4 -apple-system,'Malgun Gothic',sans-serif;letter-spacing:.14em;color:#ffb02e">HUMAN TSS · ${escHtml(kicker)}</div>
      <div style="margin-top:6px;font:700 19px/1.35 -apple-system,'Malgun Gothic',sans-serif;color:#e9eef8">${escHtml(title)}</div>
    </div>
    <div style="background:#ffffff;border-radius:0 0 14px 14px;padding:18px 20px 16px">
      <table cellpadding="0" cellspacing="0" border="0" style="width:100%;border-collapse:collapse">${rowHtml}</table>
      ${body}
      ${footerNote ? `<div style="margin-top:16px;font:400 11.5px/1.6 -apple-system,'Malgun Gothic',sans-serif;color:#7b8aa6">${footerNote}</div>` : ''}
    </div>
    <div style="padding:12px 4px 0;font:400 11px/1.6 -apple-system,'Malgun Gothic',sans-serif;color:#93a0b6">
      휴먼TSS 시설·안전 포털에서 자동 발송된 메일입니다. 이 메일에 회신해도 발신자에게 전달되지 않습니다.
    </div>
  </div>
</body></html>`;
}

/**
 * 순회점검 메일 제목·본문
 * @param {object} insp  { zone, content, authorName, authorRole, deviceLabel, createdAt, id }
 * @param {object} opt   { attachments:[{filename,size}], dropped:[{filename,size,reason}] }
 */
function buildInspectionMail(insp, opt = {}) {
  const zone = insp.zone || '구역 미지정';
  const when = kstLabel(insp.createdAt);
  const subject = `[휴먼TSS] 순회점검 · ${zone} · ${when.slice(0, 16)}`;
  const rows = [
    ['구역 / 게이트', escHtml(zone)],
    ['점검 내용', insp.content ? '' : '—'],
    ['작성자', escHtml(insp.authorName || '운영')],
    ['작성 시간', escHtml(when)],
    ['기기', escHtml(insp.deviceLabel || '—')],
    ['점검 번호', escHtml('#' + (insp.id == null ? '-' : insp.id))]
  ];
  const contentHtml = escHtml(insp.content || '');
  const att = opt.attachments || [];
  const dropped = opt.dropped || [];
  const attNote = att.length
    ? `첨부 사진 ${att.length}장: ${att.map(a => `${escHtml(a.filename)} (${fmtBytes(a.size)})`).join(', ')}`
    : '첨부된 사진이 없습니다.';
  const dropNote = dropped.length
    ? `<br>용량이 커서 메일에 넣지 못한 사진: ${dropped.map(d => `${escHtml(d.filename)} (${fmtBytes(d.size)})`).join(', ')} — 포털 순회점검 화면에서 확인하세요.`
    : '';
  const html = mailShell(`순회점검 · ${zone}`, '순회점검 · 조치사진', rows, contentHtml,
    `${attNote}${dropNote}`);
  const text = [
    `[휴먼TSS] 순회점검 · ${zone}`,
    '',
    `구역 / 게이트 : ${zone}`,
    `작성자        : ${insp.authorName || '운영'}`,
    `작성 시간     : ${when}`,
    `기기          : ${insp.deviceLabel || '-'}`,
    `점검 번호     : #${insp.id == null ? '-' : insp.id}`,
    '',
    '[점검 내용]',
    insp.content || '-',
    '',
    att.length ? `첨부 사진 ${att.length}장: ${att.map(a => `${a.filename} (${fmtBytes(a.size)})`).join(', ')}` : '첨부된 사진이 없습니다.',
    dropped.length ? `메일에 넣지 못한 사진: ${dropped.map(d => `${d.filename} (${fmtBytes(d.size)})`).join(', ')} — 포털에서 확인` : '',
    '',
    '휴먼TSS 시설·안전 포털 자동 발송'
  ].filter(l => l !== '').join('\n');
  return { subject, html, text, attachments: att };
}

/**
 * 이슈 등록 메일 제목·본문
 * @param {object} issue { title, description, location, statusLabel, authorName, createdAt, id }
 */
function buildIssueMail(issue, opt = {}) {
  const title = issue.title || '이슈';
  const when = kstLabel(issue.createdAt);
  const subject = `[휴먼TSS] 이슈 등록 · ${title}`;
  const rows = [
    ['제목', escHtml(title)],
    ['위치 / 구역', escHtml(issue.location || '위치 미지정')],
    ['상태', escHtml(issue.statusLabel || '미조치')],
    ['작성자', escHtml(issue.authorName || '운영')],
    ['등록 시간', escHtml(when)],
    ['이슈 번호', escHtml('#' + (issue.id == null ? '-' : issue.id))]
  ];
  const contentHtml = escHtml(issue.description || '');
  const att = opt.attachments || [];
  const dropped = opt.dropped || [];
  const attNote = att.length
    ? `첨부 사진 ${att.length}장: ${att.map(a => `${escHtml(a.filename)} (${fmtBytes(a.size)})`).join(', ')}`
    : '첨부된 사진이 없습니다.';
  const dropNote = dropped.length
    ? `<br>용량이 커서 메일에 넣지 못한 사진: ${dropped.map(d => `${escHtml(d.filename)} (${fmtBytes(d.size)})`).join(', ')} — 포털 이슈 화면에서 확인하세요.`
    : '';
  const html = mailShell(title, '이슈 등록', rows, contentHtml, `${attNote}${dropNote}`);
  const text = [
    `[휴먼TSS] 이슈 등록 · ${title}`,
    '',
    `제목          : ${title}`,
    `위치 / 구역   : ${issue.location || '위치 미지정'}`,
    `상태          : ${issue.statusLabel || '미조치'}`,
    `작성자        : ${issue.authorName || '운영'}`,
    `등록 시간     : ${when}`,
    `이슈 번호     : #${issue.id == null ? '-' : issue.id}`,
    '',
    '[설명]',
    issue.description || '-',
    '',
    att.length ? `첨부 사진 ${att.length}장: ${att.map(a => `${a.filename} (${fmtBytes(a.size)})`).join(', ')}` : '첨부된 사진이 없습니다.',
    dropped.length ? `메일에 넣지 못한 사진: ${dropped.map(d => `${d.filename} (${fmtBytes(d.size)})`).join(', ')} — 포털에서 확인` : '',
    '',
    '휴먼TSS 시설·안전 포털 자동 발송'
  ].filter(l => l !== '').join('\n');
  return { subject, html, text, attachments: att };
}

/* ------------------------------------------------------------- attachments */
/**
 * 파일 목록을 메일 첨부(base64)로 만든다. 한도(기본 6MB)를 넘는 파일은 건너뛰고
 * 사유를 dropped 에 담아 본문에 정직하게 적는다.
 * @param {Array<{filename:string, buffer:Buffer}>} files
 */
function prepareAttachments(files, maxBytes) {
  const limit = maxBytes || config().maxAttachBytes;
  const perFile = Math.min(limit, 4 * 1024 * 1024); // Brevo 템플릿 첨부 기준 4MB
  const out = { attachments: [], dropped: [] };
  let total = 0;
  for (const f of files || []) {
    if (!f || !f.buffer || !f.buffer.length) continue;
    const name = emailSafeName(f.filename);
    const size = f.buffer.length;
    if (size > perFile) { out.dropped.push({ filename: name, size, reason: 'too_large' }); continue; }
    if (total + size > limit) { out.dropped.push({ filename: name, size, reason: 'total_limit' }); continue; }
    total += size;
    out.attachments.push({ filename: name, size, content: Buffer.from(f.buffer).toString('base64') });
  }
  return out;
}

/* ------------------------------------------------------------------ sending */
function providerErrorText(provider, httpStatus, bodyText) {
  let detail = '';
  try {
    const j = JSON.parse(bodyText);
    detail = (j && (j.message || j.error || j.detail)) || '';
    if (typeof detail !== 'string') detail = JSON.stringify(detail);
  } catch (e) { detail = String(bodyText || '').slice(0, 200); }
  const lower = String(detail).toLowerCase();
  if (httpStatus === 401 || httpStatus === 403) {
    return `${provider === 'brevo' ? 'Brevo' : 'Resend'} API 키가 올바르지 않거나 권한이 없습니다. (${detail || httpStatus})`;
  }
  if (httpStatus === 429) return '메일 발송 한도를 넘었습니다. 잠시 뒤 다시 시도해 주세요.';
  if (lower.includes('sender') && (lower.includes('not') || lower.includes('invalid') || lower.includes('verif'))) {
    return `보내는 주소(MAIL_FROM)가 아직 인증되지 않았습니다. ${provider === 'brevo' ? 'Brevo > Senders 에서 주소 인증(6자리 코드)' : 'Resend > Domains 에서 도메인 인증'} 후 다시 시도해 주세요. (${detail})`;
  }
  return `${provider === 'brevo' ? 'Brevo' : 'Resend'} 발송 실패 (HTTP ${httpStatus}) ${detail ? '- ' + detail : ''}`.trim();
}

async function postJson(url, headers, payload) {
  const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
  const timer = ctrl ? setTimeout(() => ctrl.abort(), TIMEOUT_MS) : null;
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', accept: 'application/json', ...headers },
      body: JSON.stringify(payload),
      ...(ctrl ? { signal: ctrl.signal } : {})
    });
    const text = await res.text().catch(() => '');
    return { ok: res.ok, status: res.status, text };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/**
 * 메일 한 통 발송.
 * @param {object} mail { subject, html, text, attachments?:[{filename,content(base64)}], to? }
 * @returns {Promise<{status:string, provider:string|null, to:string, messageId?:string, error?:string, at:string, attachmentCount:number}>}
 *   status: 'sent' | 'skipped_not_configured' | 'failed'
 */
async function sendMail(mail) {
  const c = config(mail && mail.to);
  const to = c.to;
  const at = new Date().toISOString();
  const attachmentCount = (mail && mail.attachments ? mail.attachments.length : 0);
  const base = { provider: c.provider, to, at, attachmentCount };

  if (!c.provider) {
    return {
      ...base,
      status: STATUS.SKIPPED_NOT_CONFIGURED,
      error: '메일 발송이 아직 설정되지 않았습니다. Render 환경변수에 BREVO_API_KEY(또는 RESEND_API_KEY)와 MAIL_FROM 을 넣어 주세요.'
    };
  }
  if (!mail || !mail.subject) {
    return { ...base, status: STATUS.FAILED, error: '메일 제목이 없습니다.' };
  }
  // 제목에 줄바꿈이 섞이면 헤더가 깨질 수 있어 한 줄로 정리한다.
  const subject = String(mail.subject).replace(/[\r\n]+/g, ' ').trim().slice(0, 200);
  if (!EMAIL_RE.test(to)) {
    return { ...base, status: STATUS.FAILED, error: `받는 주소가 올바르지 않습니다: ${to}` };
  }

  const attachments = (mail.attachments || []).map(a => ({ filename: emailSafeName(a.filename), content: a.content }));
  let payload;
  let headers;
  if (c.provider === 'brevo') {
    headers = { 'api-key': c.apiKey };
    payload = {
      sender: { email: c.fromEmail, name: c.fromName },
      to: [{ email: to }],
      subject,
      htmlContent: mail.html || undefined,
      textContent: mail.text || undefined,
      // Brevo 규격: attachment: [{ name, content(base64) }]
      ...(attachments.length ? { attachment: attachments.map(a => ({ name: a.filename, content: a.content })) } : {})
    };
  } else {
    headers = { Authorization: `Bearer ${c.apiKey}` };
    payload = {
      from: `${c.fromName} <${c.fromEmail}>`,
      to: [to],
      subject,
      html: mail.html || undefined,
      text: mail.text || undefined,
      ...(attachments.length ? { attachments } : {})
    };
  }

  try {
    const r = await postJson(c.url, headers, payload);
    if (!r.ok) {
      return { ...base, status: STATUS.FAILED, error: providerErrorText(c.provider, r.status, r.text) };
    }
    let messageId = '';
    try {
      const j = JSON.parse(r.text);
      messageId = (j && (j.messageId || (Array.isArray(j.messageIds) && j.messageIds[0]) || j.id)) || '';
    } catch (e) { /* 응답 본문이 비어 있어도 성공은 성공 */ }
    return { ...base, status: STATUS.SENT, messageId };
  } catch (e) {
    const msg = e && e.name === 'AbortError'
      ? `메일 서버 응답이 ${TIMEOUT_MS / 1000}초 안에 오지 않았습니다.`
      : `메일 서버에 연결하지 못했습니다: ${(e && e.message) || e}`;
    return { ...base, status: STATUS.FAILED, error: msg };
  }
}

module.exports = {
  DEFAULT_REPORT_EMAIL,
  STATUS,
  fallbackReportEmail,
  isValidEmail,
  config,
  status,
  sendMail,
  buildInspectionMail,
  buildIssueMail,
  prepareAttachments,
  parseAddress,
  _internal: { escHtml, kstLabel, fmtBytes, providerErrorText, emailSafeName }
};
