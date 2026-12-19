'use strict';
/* ============================================================================
   user-import.js — 직원 계정 일괄 등록용 엑셀(.xlsx)·CSV 가벼운 파서 (외부 의존성 0)

   - .xlsx : ZIP 컨테이너를 zlib 로 풀어 sharedStrings.xml + worksheet XML 을 읽는다.
             (엑셀에서 저장한 일반적인 .xlsx 파일 전용. 외부 패키지 없이 Node 내장 모듈만 사용)
   - .csv  : UTF-8(BOM 포함) 우선, 깨진 문자가 있으면 EUC-KR 로 다시 읽는다.
             따옴표("")·줄바꿈이 들어간 셀도 처리한다.
   - .xls  : 구형 바이너리 형식은 직접 읽지 않고, 안에 HTML 표가 들어 있는 경우만 읽는다.
             (그 외에는 엑셀에서 .xlsx 또는 .csv 로 다시 저장하라고 안내한다)

   컬럼 이름은 실제 사내 근태 엑셀(PAMESR01600 …: 사원번호·성명·부서·근무조)과
   일반 양식(사번/아이디·성명/이름·부서/팀·파트·근무조·권한)을 모두 자동 인식한다.
   ========================================================================== */

const zlib = require('zlib');
const { normalizeTeamInput, normalizeEmpStatus } = require('./org');

/* -------------------------------------------------------------- XML helpers */

function xmlUnescape(s) {
  return String(s == null ? '' : s).replace(/&(#x[0-9a-fA-F]+|#\d+|amp|lt|gt|quot|apos);/g, (m, e) => {
    if (e === 'amp') return '&';
    if (e === 'lt') return '<';
    if (e === 'gt') return '>';
    if (e === 'quot') return '"';
    if (e === 'apos') return "'";
    if (e[0] === '#') {
      const code = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      if (Number.isFinite(code) && code > 0) { try { return String.fromCodePoint(code); } catch (err) { return m; } }
    }
    return m;
  });
}

function parseSharedStrings(xml) {
  const out = [];
  if (!xml) return out;
  const siRe = /<si\b[^>]*>([\s\S]*?)<\/si>/g;
  let m;
  while ((m = siRe.exec(xml))) {
    const inner = m[1] || '';
    let text = '';
    const tRe = /<t\b[^>]*>([\s\S]*?)<\/t>/g;
    let t;
    while ((t = tRe.exec(inner))) text += xmlUnescape(t[1]);
    out.push(text);
  }
  return out;
}

function colIndexFromRef(ref) {
  const m = /^([A-Za-z]+)/.exec(String(ref || ''));
  if (!m) return -1;
  let n = 0;
  const letters = m[1].toUpperCase();
  for (let i = 0; i < letters.length; i++) n = n * 26 + (letters.charCodeAt(i) - 64);
  return n - 1;
}

function normalizeNumberText(v) {
  const s = String(v == null ? '' : v).trim();
  if (/^-?\d+\.0+$/.test(s)) return s.replace(/\.0+$/, '');
  if (/^-?\d+(\.\d+)?[eE][+-]?\d+$/.test(s)) {
    const n = Number(s);
    if (Number.isFinite(n) && Number.isSafeInteger(n)) return String(n);
  }
  return s;
}

function parseSheetXml(xml, shared) {
  const rows = [];
  if (!xml) return rows;
  const rowRe = /<row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/row>)/g;
  let rm;
  while ((rm = rowRe.exec(xml))) {
    const body = rm[2] || '';
    const row = [];
    let nextCol = 0;
    if (body) {
      const cellRe = /<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g;
      let cm;
      while ((cm = cellRe.exec(body))) {
        const attrs = cm[1] || '';
        const inner = cm[2] || '';
        const refM = /\br="([^"]+)"/.exec(attrs);
        const typeM = /\bt="([^"]+)"/.exec(attrs);
        const type = typeM ? typeM[1] : '';
        let col = refM ? colIndexFromRef(refM[1]) : nextCol;
        if (col < 0) col = nextCol;
        let val = '';
        if (type === 'inlineStr') {
          const tRe = /<t\b[^>]*>([\s\S]*?)<\/t>/g;
          let tm;
          while ((tm = tRe.exec(inner))) val += xmlUnescape(tm[1]);
        } else {
          const vm = /<v\b[^>]*>([\s\S]*?)<\/v>/.exec(inner);
          const raw = vm ? xmlUnescape(vm[1]) : '';
          if (type === 's') {
            const idx = Number(raw);
            val = Number.isInteger(idx) && shared[idx] != null ? shared[idx] : '';
          } else if (type === '' || type === 'n') {
            val = normalizeNumberText(raw);
          } else {
            val = raw;
          }
        }
        row[col] = val;
        nextCol = col + 1;
      }
    }
    // 빈 행은 건너뛴다 (열 위치는 유지)
    if (row.some(v => String(v == null ? '' : v).trim() !== '')) rows.push(row.map(v => (v == null ? '' : String(v))));
  }
  return rows;
}

/* ------------------------------------------------------------- ZIP (xlsx) */

function readZip(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 22) throw new Error('엑셀 파일이 손상되었거나 비어 있습니다.');
  let eocd = -1;
  const min = Math.max(0, buf.length - 65557);
  for (let i = buf.length - 22; i >= min; i--) {
    if (buf[i] === 0x50 && buf[i + 1] === 0x4b && buf[i + 2] === 0x05 && buf[i + 3] === 0x06) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('엑셀(.xlsx) 파일 형식이 아닙니다.');
  const entriesCount = buf.readUInt16LE(eocd + 10);
  const cdSize = buf.readUInt32LE(eocd + 12);
  const cdOffset = buf.readUInt32LE(eocd + 16);
  if (entriesCount === 0xffff || cdOffset === 0xffffffff || cdSize === 0xffffffff) {
    throw new Error('파일이 너무 큽니다(ZIP64). 파일을 나눠 올리거나 CSV로 저장해 주세요.');
  }
  const files = new Map();
  let p = cdOffset;
  const end = Math.min(buf.length, cdOffset + cdSize);
  while (p + 46 <= end && buf.readUInt32LE(p) === 0x02014b50) {
    const method = buf.readUInt16LE(p + 10);
    const compSize = buf.readUInt32LE(p + 20);
    const uncompSize = buf.readUInt32LE(p + 24);
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    const localOff = buf.readUInt32LE(p + 42);
    const name = buf.slice(p + 46, p + 46 + nameLen).toString('utf8');
    p += 46 + nameLen + extraLen + commentLen;
    if (!name || name.endsWith('/')) continue;
    if (compSize > 40 * 1024 * 1024 || uncompSize > 80 * 1024 * 1024) throw new Error('엑셀 내부 파일이 비정상적으로 큽니다.');
    if (localOff + 30 > buf.length || buf.readUInt32LE(localOff) !== 0x04034b50) continue;
    const lNameLen = buf.readUInt16LE(localOff + 26);
    const lExtraLen = buf.readUInt16LE(localOff + 28);
    const dataStart = localOff + 30 + lNameLen + lExtraLen;
    if (dataStart + compSize > buf.length) continue;
    const comp = buf.slice(dataStart, dataStart + compSize);
    try {
      if (method === 0) files.set(name, comp);
      else if (method === 8) files.set(name, zlib.inflateRawSync(comp));
    } catch (e) { /* 깨진 내부 파일은 건너뛴다 */ }
  }
  return files;
}

function parseXlsx(buf) {
  const files = readZip(buf);
  const sharedBuf = files.get('xl/sharedStrings.xml');
  const shared = parseSharedStrings(sharedBuf ? sharedBuf.toString('utf8') : '');
  const sheetNames = [...files.keys()]
    .filter(n => /^xl\/worksheets\/sheet\d+\.xml$/i.test(n))
    .sort((a, b) => Number((/sheet(\d+)\.xml/i.exec(a) || [])[1] || 0) - Number((/(\d+)\.xml/i.exec(b) || [])[1] || 0));
  if (!sheetNames.length) throw new Error('엑셀에서 시트를 찾지 못했습니다. .xlsx 파일인지 확인해 주세요.');
  return sheetNames.map((name, i) => ({
    name: '시트' + (i + 1),
    rows: parseSheetXml(files.get(name).toString('utf8'), shared)
  }));
}

/* ---------------------------------------------------------------------- CSV */

function decodeText(buf) {
  const utf8 = new TextDecoder('utf-8', { fatal: false }).decode(buf);
  if (!utf8.includes('\uFFFD')) return utf8.replace(/^\uFEFF/, '');
  try {
    return new TextDecoder('euc-kr').decode(buf).replace(/^\uFEFF/, '');
  } catch (e) {
    return utf8.replace(/^\uFEFF/, '');
  }
}

function parseCsvText(text) {
  const s = String(text || '').replace(/^\uFEFF/, '');
  if (!s.trim()) return [];
  // 첫 5줄에서 쉼표/탭 개수를 보고 구분자를 고른다.
  const sample = s.split(/\r?\n/).slice(0, 5).join('\n');
  const delim = (sample.split('\t').length > sample.split(',').length) ? '\t' : ',';
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (quoted) {
      if (ch === '"') {
        if (s[i + 1] === '"') { cell += '"'; i++; }
        else quoted = false;
      } else cell += ch;
    } else if (ch === '"' && cell === '') {
      quoted = true;
    } else if (ch === delim) {
      row.push(cell); cell = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && s[i + 1] === '\n') i++;
      row.push(cell); cell = '';
      if (row.some(v => String(v).trim() !== '')) rows.push(row.map(v => String(v)));
      row = [];
    } else cell += ch;
  }
  if (cell !== '' || row.length) {
    row.push(cell);
    if (row.some(v => String(v).trim() !== '')) rows.push(row.map(v => String(v)));
  }
  return rows;
}

// 구형 .xls 중 일부 프로그램이 내보내는 HTML 표 형식만 최소한으로 읽는다.
function parseHtmlTableText(text) {
  if (!/<table[\s>]/i.test(text)) return null;
  const rows = [];
  const trRe = /<tr\b[^>]*>([\s\S]*?)<\/tr>/gi;
  let tr;
  while ((tr = trRe.exec(text))) {
    const cells = [];
    const tdRe = /<t[dh]\b[^>]*>([\s\S]*?)<\/t[dh]>/gi;
    let td;
    while ((td = tdRe.exec(tr[1]))) {
      cells.push(xmlUnescape(String(td[1]).replace(/<br\s*\/?>/gi, ' ').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim());
    }
    if (cells.some(v => v !== '')) rows.push(cells);
  }
  return rows.length ? [{ name: '시트1', rows }] : null;
}

/* ----------------------------------------------------------- 컬럼 자동 인식 */

function normHeader(s) {
  return String(s == null ? '' : s)
    .replace(/^\uFEFF/, '').replace(/\(.*?\)/g, '').replace(/\s+/g, '')
    .toLowerCase().replace(/[_/\-.]/g, '');
}

const ALIASES = {
  sabun: ['사번', '사원번호', '사원번호사번', '사번아이디', '사번/아이디', '사번(아이디)', 'empno', 'employeeno', '사원넘버', '인사번호', '사번코드'],
  loginId: ['아이디', '계정', '계정아이디', 'loginid', 'id', 'userid', '사용자아이디'],
  name: ['성명', '이름', '성함', '사원명', '직원명', 'name', '이름성명'],
  team: ['부서', '팀', '소속', '소속팀', '부서명', '팀명', 'team', 'dept', 'department'],
  part: ['파트', '파트명', '세부팀', 'part', '반'],
  shift: ['근무조', '근무조명', '근무형태', '조', '교대', '조구분', 'shift'],
  position: ['직책', '직위', '직급', 'position', 'title'],
  empStatus: ['상태', '재직상태', '근무상태', '직원상태', '고용상태', '재직여부', 'status', 'empstatus', 'employeestatus'],
  role: ['권한', '권한구분', '계정권한', 'role', '등급']
};
const ALIAS_LOOKUP = (() => {
  const map = new Map();
  for (const [field, list] of Object.entries(ALIASES)) {
    for (const a of list) map.set(normHeader(a), field);
  }
  return map;
})();

function detectHeader(row) {
  const cols = {};
  let hits = 0;
  for (let i = 0; i < (row || []).length; i++) {
    const h = normHeader(row[i]);
    if (!h) continue;
    const field = ALIAS_LOOKUP.get(h);
    if (field && cols[field] === undefined) { cols[field] = i; hits++; }
  }
  if (cols.sabun === undefined && cols.loginId !== undefined) { cols.sabun = cols.loginId; delete cols.loginId; }
  else if (cols.sabun !== undefined && cols.loginId !== undefined && cols.sabun === cols.loginId) delete cols.loginId;
  if (cols.sabun === undefined || cols.name === undefined) return null;
  return cols;
}

const INVALID_SABUN = /^(총계|합계|소계|계|total|합)$/i;
const TOTAL_WORDS = /^(총계|합계|소계|계|total)$/i;

function cleanCell(v, max = 80) {
  return String(v == null ? '' : v).replace(/^'+/, '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
}

// 부서 칸이 "기흥1_B1", "TU_D1" 처럼 팀_파트로 합쳐져 있고 별도 파트 칸이 없으면 나눈다.
// 단 `HS2사업팀 > 나노2그룹 > 화성1팀` 처럼 `>` 로 쓴 부서 경로는 나누지 않는다.
function splitTeamPart(team, part) {
  if (!part && team && team.includes('_') && !team.includes('>')) {
    const i = team.indexOf('_');
    const t = team.slice(0, i).trim();
    const p = team.slice(i + 1).trim();
    if (t && p) return { team: t, part: p };
  }
  return { team, part };
}

function parseRole(v) {
  const s = normHeader(v);
  if (!s) return 'user';
  if (['관리자', 'admin', '관리', '팀장', '담당자'].includes(s)) return 'admin';
  return 'user';
}

/* ---------------------------------------------------------- 행 → 직원 목록 */

/**
 * parseImportFile(buf, filename) →
 *   { people: [{ sabun, loginId, name, team, part, shift, position, role }],
 *     stats: { sheets, dataRows, unique, invalid: [{ row, reason }] } }
 */
function parseImportFile(buf, filename) {
  const ext = (String(filename || '').match(/\.[A-Za-z0-9]+$/) || [''])[0].toLowerCase();
  let sheets;
  if (ext === '.xlsx') {
    sheets = parseXlsx(buf);
  } else if (ext === '.csv') {
    sheets = [{ name: 'CSV', rows: parseCsvText(decodeText(buf)) }];
  } else if (ext === '.xls') {
    // 1) 실제 내용이 xlsx(ZIP)인 경우
    if (buf.length > 4 && buf[0] === 0x50 && buf[1] === 0x4b) {
      sheets = parseXlsx(buf);
    } else {
      // 2) HTML 표로 저장된 확장자만 .xls 인 경우
      const html = parseHtmlTableText(decodeText(buf));
      if (!html) throw new Error('구형 엑셀(.xls) 형식은 직접 읽을 수 없습니다. 엑셀에서 "다른 이름으로 저장 → Excel 통합 문서(*.xlsx)" 또는 CSV로 저장해 다시 올려 주세요.');
      sheets = html;
    }
  } else {
    throw new Error('엑셀(.xlsx/.xls) 또는 CSV(.csv) 파일만 올릴 수 있습니다.');
  }

  const map = new Map(); // key: upper(sabun)
  const invalid = [];
  let dataRows = 0;
  let headerFound = false;

  for (const sheet of sheets) {
    const rows = sheet.rows || [];
    let headerIdx = -1;
    let cols = null;
    for (let i = 0; i < Math.min(rows.length, 25); i++) {
      const c = detectHeader(rows[i]);
      if (c) { headerIdx = i; cols = c; break; }
    }
    if (!cols) continue; // 요약 시트 등 머리글 없는 시트는 건너뜀
    headerFound = true;

    for (let r = headerIdx + 1; r < rows.length; r++) {
      const row = rows[r];
      if (!row || !row.some(v => String(v == null ? '' : v).trim() !== '')) continue;
      const rawSabun = cleanCell(row[cols.sabun], 30);
      const rawName = cleanCell(row[cols.name], 60);
      // 시트 중간에 반복되는 머리글·총계 행은 건너뛴다
      if (!rawSabun && !rawName) continue;
      if (/^(사번|사원번호|사번아이디)$/.test(normHeader(rawSabun)) || /^(성명|이름)$/.test(normHeader(rawName))) continue;
      if (INVALID_SABUN.test(rawSabun) || TOTAL_WORDS.test(rawName)) continue;
      if (!rawSabun || !rawName) {
        invalid.push({ row: r + 1, reason: rawSabun ? '이름 없음' : '사번 없음' });
        continue;
      }
      dataRows++;
      const sabun = rawSabun.replace(/\s+/g, '');
      if (!/^[A-Za-z0-9][A-Za-z0-9._-]{1,29}$/.test(sabun)) {
        invalid.push({ row: r + 1, reason: `사번 형식이 올바르지 않음(${rawSabun.slice(0, 20)})` });
        continue;
      }
      const name = rawName.slice(0, 40);
      let team = cols.team !== undefined ? cleanCell(row[cols.team], 60) : '';
      let part = cols.part !== undefined ? cleanCell(row[cols.part], 60) : '';
      let shift = cols.shift !== undefined ? cleanCell(row[cols.shift], 60) : '';
      let position = cols.position !== undefined ? cleanCell(row[cols.position], 60) : '';
      // 상태 컬럼이 아예 없는 명단이면 null (기존 상태 유지) · 있으면 정리한 값('' = 재직, '휴직' 등)
      let empStatus = cols.empStatus !== undefined ? normalizeEmpStatus(cleanCell(row[cols.empStatus], 20)) : null;
      let loginId = cols.loginId !== undefined ? cleanCell(row[cols.loginId], 30).replace(/\s+/g, '') : '';
      if (loginId && !/^[A-Za-z0-9][A-Za-z0-9._-]{0,29}$/.test(loginId)) loginId = '';
      if (cols.part === undefined) { const sp = splitTeamPart(team, part); team = sp.team; part = sp.part; }
      if (team && team.includes('>')) team = normalizeTeamInput(team);
      const role = cols.role !== undefined ? parseRole(row[cols.role]) : 'user';

      const key = sabun.toUpperCase();
      if (map.has(key)) {
        // 같은 사번이 여러 날 반복되는 근태 엑셀 → 한 명으로 합치고 빈 칸만 보충
        const p = map.get(key);
        if (!p.name && name) p.name = name;
        if (!p.team && team) p.team = team;
        if (!p.part && part) p.part = part;
        if (!p.shift && shift) p.shift = shift;
        if (!p.position && position) p.position = position;
        if ((p.empStatus === null || p.empStatus === '') && empStatus !== null) p.empStatus = empStatus;
        if (!p.loginId && loginId) p.loginId = loginId;
        if (role === 'admin') p.role = 'admin';
      } else {
        map.set(key, { sabun, loginId, name, team, part, shift, position, empStatus, role });
      }
    }
  }

  if (!headerFound) {
    throw new Error('사번과 이름 컬럼을 찾지 못했습니다. 첫 줄에 사번·이름·팀·근무조 머리글이 있는지 확인해 주세요.');
  }
  const people = [...map.values()];
  if (!people.length) {
    throw new Error('등록할 직원 행이 없습니다. 사번과 이름이 채워진 행이 있는지 확인해 주세요.');
  }
  return {
    people,
    stats: { sheets: sheets.map(s => s.name), dataRows, unique: people.length, invalid: invalid.slice(0, 50), invalidCount: invalid.length }
  };
}

module.exports = { parseImportFile, parseCsvText, parseXlsx, parseSheetXml, parseSharedStrings, detectHeader, decodeText };
