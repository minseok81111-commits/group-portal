'use strict';
/* ============================================================================
   r2.js — Cloudflare R2 (S3 호환) 오브젝트 스토리지 — 외부 패키지 없이 Node 내장
   crypto 로 AWS Signature V4 를 직접 서명한다. (Render 재시작·재배포에도 사진 유지)

   환경변수 (아래 4개가 모두 있어야 R2 모드로 동작하고, 하나라도 없으면 기존
   로컬 uploads/ 폴더(또는 PostgreSQL attachment_blobs) 폴백을 그대로 쓴다.)
     R2_ACCOUNT_ID         Cloudflare 계정 ID (대시보드 오른쪽 위 Account ID)
     R2_ACCESS_KEY_ID      R2 API 토큰의 Access Key ID
     R2_SECRET_ACCESS_KEY  R2 API 토큰의 Secret Access Key
     R2_BUCKET             버킷 이름 (예: htss-portal-photos)
     R2_ENDPOINT           (선택) 미지정 시 https://<R2_ACCOUNT_ID>.r2.cloudflarestorage.com
                           테스트용 모의 서버 주소로 바꿀 때만 쓴다.

   저장 위치 표시: attachments.stored_name 에 'r2:attachments/2026/12/<랜덤>.png' 처럼
   'r2:' 접두어를 붙인다. 그래서 R2 도입 전에 로컬 uploads/·DB(BYTEA)에 저장된
   기존 레코드는 그대로 폴백 조회되고, 새 업로드만 R2 로 간다.
   ========================================================================== */

const crypto = require('crypto');

const MARKER = 'r2:';
const KEY_PREFIX = 'attachments/';
const DEFAULT_TIMEOUT_MS = 20000;
const REGION = 'auto'; // R2 는 리전을 'auto' 로 받는다.
const SERVICE = 's3';

function envTrim(name) {
  const v = process.env[name];
  return v == null ? '' : String(v).trim();
}

function config() {
  const accountId = envTrim('R2_ACCOUNT_ID');
  const accessKeyId = envTrim('R2_ACCESS_KEY_ID');
  const secretAccessKey = envTrim('R2_SECRET_ACCESS_KEY');
  const bucket = envTrim('R2_BUCKET');
  const override = envTrim('R2_ENDPOINT');
  const endpoint = (override || (accountId ? `https://${accountId}.r2.cloudflarestorage.com` : '')).replace(/\/+$/, '');
  const enabled = !!(accountId && accessKeyId && secretAccessKey && bucket);
  return { enabled, accountId, accessKeyId, secretAccessKey, bucket, endpoint };
}

function isEnabled() {
  return config().enabled;
}

/* attachments.stored_name <-> R2 오브젝트 키 표시 */
function isMarker(storedName) {
  return typeof storedName === 'string' && storedName.startsWith(MARKER);
}
function markerFor(key) {
  return MARKER + key;
}
function keyFromMarker(storedName) {
  return String(storedName).slice(MARKER.length);
}

// 새 오브젝트 키: attachments/<UTC 연>/<월>/<무작위 24hex>.<확장자>
function newObjectKey(ext) {
  const e = String(ext == null ? '' : ext).toLowerCase().replace(/^\.+/, '');
  const safeExt = /^[a-z0-9]{1,10}$/.test(e) ? '.' + e : '';
  const d = new Date();
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  return `${KEY_PREFIX}${y}/${m}/${crypto.randomBytes(12).toString('hex')}${safeExt}`;
}

/* ------------------------------------------------------------ SigV4 서명 */

// RFC 3986 인코딩 (encodeURIComponent 가 남기는 ! ' ( ) * 까지 %XX 로)
function rfc3986(s) {
  return encodeURIComponent(String(s)).replace(/[!'()*]/g, c => '%' + c.charCodeAt(0).toString(16).toUpperCase());
}

function sha256Hex(data) {
  const buf = Buffer.isBuffer(data) ? data : (data ? Buffer.from(data) : Buffer.alloc(0));
  return crypto.createHash('sha256').update(buf).digest('hex');
}
function hmac(key, data) {
  return crypto.createHmac('sha256', key).update(data).digest();
}
function amzDateOf(now) {
  const d = now instanceof Date ? now : new Date(now);
  return d.toISOString().replace(/[:-]|\.\d{3}/g, ''); // 20261218T143000Z
}

/**
 * AWS Signature V4 로 요청 헤더를 서명한다. (순수 함수 — 테스트에서 AWS 예제 벡터로 검증)
 * 반환: { headers, signature, signedHeaders, canonicalRequest, stringToSign, amzDate, payloadHash }
 *   headers 에는 서명한 헤더 전부 + authorization 이 들어 있다. (host 는 fetch 가 자동으로
 *   같은 값을 보내므로 실제 요청에서는 빼고 보낸다.)
 */
function signV4(opts) {
  const method = String(opts.method || 'GET').toUpperCase();
  const url = new URL(opts.url);
  const region = opts.region || REGION;
  const service = opts.service || SERVICE;
  const now = opts.now ? new Date(opts.now) : new Date();
  const amz = amzDateOf(now);
  const date = amz.slice(0, 8);
  const body = opts.body === undefined || opts.body === null
    ? Buffer.alloc(0)
    : (Buffer.isBuffer(opts.body) ? opts.body : Buffer.from(opts.body));
  const payloadHash = opts.payloadHash || sha256Hex(body);

  const h = {};
  for (const [k, v] of Object.entries(opts.headers || {})) {
    if (v === undefined || v === null) continue;
    h[String(k).toLowerCase()] = String(v).trim().replace(/\s+/g, ' ');
  }
  h['host'] = url.host;
  h['x-amz-content-sha256'] = payloadHash;
  h['x-amz-date'] = amz;

  const names = Object.keys(h).sort();
  const canonicalHeaders = names.map(n => `${n}:${h[n]}\n`).join('');
  const signedHeaders = names.join(';');

  const canonicalUri = url.pathname || '/';
  const query = [...url.searchParams.entries()].map(([k, v]) => [rfc3986(k), rfc3986(v)])
    .sort((a, b) => (a[0] === b[0] ? (a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0) : (a[0] < b[0] ? -1 : 1)))
    .map(([k, v]) => `${k}=${v}`).join('&');

  const canonicalRequest = [method, canonicalUri, query, canonicalHeaders, signedHeaders, payloadHash].join('\n');
  const scope = `${date}/${region}/${service}/aws4_request`;
  const stringToSign = ['AWS4-HMAC-SHA256', amz, scope, sha256Hex(canonicalRequest)].join('\n');

  const kDate = hmac('AWS4' + opts.secretAccessKey, date);
  const kRegion = hmac(kDate, region);
  const kService = hmac(kRegion, service);
  const kSigning = hmac(kService, 'aws4_request');
  const signature = crypto.createHmac('sha256', kSigning).update(stringToSign).digest('hex');

  const authorization = `AWS4-HMAC-SHA256 Credential=${opts.accessKeyId}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;
  return {
    headers: { ...h, authorization },
    signature,
    signedHeaders,
    canonicalRequest,
    stringToSign,
    amzDate: amz,
    payloadHash
  };
}

/* ------------------------------------------------------------ 오브젝트 요청 */

function objectUrl(cfg, key) {
  const safeKey = String(key).replace(/^\/+/, '').split('/').map(rfc3986).join('/');
  return `${cfg.endpoint}/${rfc3986(cfg.bucket)}/${safeKey}`;
}

async function request(method, key, opts = {}) {
  const cfg = config();
  if (!cfg.enabled) throw new Error('R2 환경변수가 설정되지 않았습니다.');
  const url = objectUrl(cfg, key);
  const body = opts.body === undefined || opts.body === null ? Buffer.alloc(0) : opts.body;
  const signed = signV4({
    method, url, headers: opts.headers || {}, body,
    accessKeyId: cfg.accessKeyId, secretAccessKey: cfg.secretAccessKey,
    region: REGION, service: SERVICE
  });
  const headers = { ...signed.headers };
  delete headers.host; // fetch 가 URL 의 host 로 자동 설정 (서명한 값과 같음)

  const timeoutMs = Number(process.env.R2_TIMEOUT_MS || DEFAULT_TIMEOUT_MS);
  let res;
  try {
    res = await fetch(url, {
      method,
      headers,
      body: (method === 'GET' || method === 'HEAD' || method === 'DELETE') ? undefined : body,
      signal: AbortSignal.timeout(Number.isFinite(timeoutMs) && timeoutMs > 0 ? timeoutMs : DEFAULT_TIMEOUT_MS)
    });
  } catch (e) {
    const err = new Error(`R2 ${method} 요청 실패: ${e && e.message ? e.message : e}`);
    err.code = 'R2_NETWORK';
    throw err;
  }
  return res;
}

async function readErrorText(res) {
  try { return (await res.text()).replace(/\s+/g, ' ').slice(0, 300); } catch (e) { return ''; }
}

/** 오브젝트 업로드 */
async function putObject(key, buffer, contentType) {
  const body = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer || []);
  const headers = {};
  if (contentType) headers['content-type'] = String(contentType);
  const res = await request('PUT', key, { headers, body });
  if (!res.ok) {
    const text = await readErrorText(res);
    const err = new Error(`R2 업로드 실패 (HTTP ${res.status}) ${text}`);
    err.status = res.status;
    throw err;
  }
  try { await res.arrayBuffer(); } catch (e) { /* 응답 본문 없음 */ }
  return { key, etag: res.headers.get('etag') || null };
}

/** 오브젝트 조회 — 없으면 null, 그 밖의 오류는 throw */
async function getObject(key) {
  const res = await request('GET', key);
  if (res.status === 404) {
    try { await res.arrayBuffer(); } catch (e) { /* 무시 */ }
    return null;
  }
  if (!res.ok) {
    const text = await readErrorText(res);
    const err = new Error(`R2 조회 실패 (HTTP ${res.status}) ${text}`);
    err.status = res.status;
    throw err;
  }
  return Buffer.from(await res.arrayBuffer());
}

/** 오브젝트 삭제 — 이미 없어도 성공으로 본다 */
async function deleteObject(key) {
  const res = await request('DELETE', key);
  if (res.ok || res.status === 404) {
    try { await res.arrayBuffer(); } catch (e) { /* 204 No Content */ }
    return true;
  }
  const text = await readErrorText(res);
  const err = new Error(`R2 삭제 실패 (HTTP ${res.status}) ${text}`);
  err.status = res.status;
  throw err;
}

module.exports = {
  config,
  isEnabled,
  isMarker,
  markerFor,
  keyFromMarker,
  newObjectKey,
  signV4,
  putObject,
  getObject,
  deleteObject,
  objectUrl,
  MARKER
};
