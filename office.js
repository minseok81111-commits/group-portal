'use strict';
/* ============================================================================
   office.js — v34 서식 문서 생성 (Excel .xlsx · Word .docx)
   - exceljs(Workbook) / docx(Document) 로 서버에서 버퍼를 만들어 바로 내려준다.
   - Render 512MB 환경을 고려해 시트·문서를 하나씩 순차 생성하고, 사진은
     필요할 때만(단건 워드/인쇄용) 싣는다.
   - 공개 저장소(Public)이므로 실제 인물·내부 사업장 이름 예시는 쓰지 않는다.
   ========================================================================== */
const ExcelJS = require('exceljs');
const {
  Document, Packer, Paragraph, TextRun, Table, TableRow, TableCell, WidthType, AlignmentType,
  BorderStyle, ShadingType, PageBreak, VerticalAlign, ImageRun, Footer, TableLayoutType
} = require('docx');

/* ----------------------------------------------------------- 공용 상수 */
const OFFICIAL_CHECKLIST = [
  { no: 1, group: '① 업무환경·위치', text: '업무 위치나 프로세스가 위험을 만드는가?' },
  { no: 2, group: '① 업무환경·위치', text: '업무 지역에 접근할 적절한 보행로 및 통행로가 있는가?' },
  { no: 3, group: '① 업무환경·위치', text: '근무자가 고온에 노출되는가? (기후, 장비 열기 등)' },
  { no: 4, group: '① 업무환경·위치', text: '업무 환경(고온, 한랭, 바람, 분진)이 위험을 만드는가?' },
  { no: 5, group: '② 고소·장비·끼임', text: '적절한 안전난간이 설치되지 않은 고소(사다리, 작업 발판, 지붕 등) 작업인가?' },
  { no: 6, group: '② 고소·장비·끼임', text: '업무 도구 및 장비가 위험을 만드는가?' },
  { no: 7, group: '② 고소·장비·끼임', text: '업무 환경과 사용하는 장비에서 과도한 소음 및 진동이 있는가?' },
  { no: 8, group: '② 고소·장비·끼임', text: '복장이나 신체 일부가 장비, 차량 등에 끼이거나 감길 수 있는가?' },
  { no: 9, group: '② 고소·장비·끼임', text: '업무 도구 및 장비가 해당 업무에 적절한가?' },
  { no: 10, group: '③ 화학·전기·낙하', text: '화학물질이 사용되거나 화학물질에 노출되고 있는가?' },
  { no: 11, group: '③ 화학·전기·낙하', text: '근무자가 화학물질 또는 독성가스에 접촉될 수 있는가?' },
  { no: 12, group: '③ 화학·전기·낙하', text: '업무 장소에 있는 화학물질이 대기 중으로 누출되고 있는가?' },
  { no: 13, group: '③ 화학·전기·낙하', text: '근무자가 전기적 위험(감전, 스파크)에 노출되는가?' },
  { no: 14, group: '③ 화학·전기·낙하', text: '업무 지역에 추락 위험이 있는가? (모든 예상 가능한 추락)' },
  { no: 15, group: '③ 화학·전기·낙하', text: '근무자가 압력, 스팀 또는 낙하물과 같은 위험요인에 노출되는가?' },
  { no: 16, group: '③ 화학·전기·낙하', text: '장비가 자동으로 가동 및 정지되는가?' },
  { no: 17, group: '④ 인적·보호구·비상대응', text: '근무자는 해당 작업을 수행하기에 적절한가? (지식, 경험, 훈련, 적합성, 피로 문제 등)' },
  { no: 18, group: '④ 인적·보호구·비상대응', text: '재료를 올리거나, 운반하거나, 밀거나 또는 당기는 작업에서 상해의 위험이 있는가? (문서 수발, 시표 폐기, 소각 이동 등등)' },
  { no: 19, group: '④ 인적·보호구·비상대응', text: '해당 업무에 적절한 개인 보호구를 사용하는가?' },
  { no: 20, group: '④ 인적·보호구·비상대응', text: '사용 장비의 비상 장치가 설치되어 있는가? (에너지 차단, 내용물 제거, 가스 제거, 지역 격리, 멈춤 등)' },
  { no: 21, group: '④ 인적·보호구·비상대응', text: '비상 조치계획이 있고 근무자는 그 것을 잘 알고 있는가?' }
];
const PROPOSAL_CRITERIA = [
  { key: 'validity', label: '타당성', max: 15, question: '발생 가능한 위험·위생·관리 Risk 인가?' },
  { key: 'creativity', label: '창의성', max: 20, question: '발굴되지 않은 위험·위생·관리 Risk 인가? 대책·제안이 참신한가?' },
  { key: 'efficiency', label: '효율성', max: 25, question: '인력·시간·비용 등 투입 대비 효과적인 제안인가?' },
  { key: 'contribution', label: '기여도', max: 25, question: '사망·질병 억제, 위험개선, 시·공간·비용 절감 등 목표를 달성할 수 있는가?' },
  { key: 'continuity', label: '지속성', max: 20, question: '개선 후 장기간에 걸쳐 지속 관리할 수 있는가?' },
  { key: 'effort', label: '노력 정도', max: 15, question: '제안서의 완성도·분석·기간 등 제안자의 노력 정도는 어떠한가?' }
];
const PROPOSAL_TOTAL_MAX = 120;
const PROPOSAL_GRADE_BANDS = [
  { key: '가', label: '가 등급', range: '101점 이상', desc: '전사/일부 확대 검토' },
  { key: '나', label: '나 등급', range: '86~100점', desc: '사업팀 내 확대 검토' },
  { key: '다', label: '다 등급', range: '71~85점', desc: '그룹 내 적용' },
  { key: '라', label: '라 등급', range: '70점 이하', desc: '단순 조치' }
];
const KEEPER_RISK_LEVELS = [
  { key: 'unacceptable', label: '허용 불가', range: '20~16', min: 16, max: 20, action: '즉시 업무 중단, 작업을 지속하려면 즉시 개선이 필요한 중대 위험' },
  { key: 'critical', label: '중대한', range: '15', min: 15, max: 15, action: '긴급 임시 대책 수립 후 업무수행 계획에 따라 신속히 개선해야 하는 위험' },
  { key: 'substantial', label: '상당한', range: '12~9', min: 9, max: 12, action: '계획에 따라 업무를 변경하거나 환경을 개선하는 등의 대책이 필요한 위험' },
  { key: 'minor', label: '경미한', range: '8~6', min: 6, max: 8, action: '위험 표지 부착, 업무절차서 표기 등의 관리적인 대책이 필요한 위험' },
  { key: 'acceptable', label: '허용 가능한', range: '5~4', min: 4, max: 5, action: '안전정보를 제공하고 주기적으로 표준업무교육을 실시해야 하는 미미한 위험' },
  { key: 'tolerable', label: '수용 가능한', range: '3~1', min: 1, max: 3, action: '현재의 안전대책을 유지할 수 있는, 무시 가능한 위험' }
];
const KEEPER_MEASURES = [
  { key: '1', label: '1. 본질적 대책', desc: '위험 작업 폐지·변경, 유해·위험물질 대체 조치, 설계·계획 단계에서 위험성 제거 또는 저감 조치' },
  { key: '2', label: '2. 공학적 대책', desc: '설비 안전장치, 비상정지장치, 방호덮개, 주변 안전연동장치 설치' },
  { key: '3', label: '3. 관리적 대책', desc: '업무 프로세스 재정립, 출입 제한 및 위험 표시, 교육·훈련 실시, 안전수칙 및 주의 사항 전파' },
  { key: '4', label: '4. 개인 보호구', desc: '1~3의 개선대책에도 제거 또는 감소되지 않는 위험성에 대해서만 신체 보호 차원에서 착용' }
];
function keeperRiskLevelOf(score) {
  const n = Number(score);
  if (!Number.isFinite(n) || n <= 0) return null;
  return KEEPER_RISK_LEVELS.find(l => n >= l.min && n <= l.max) || null;
}

/* ============================================================================
   1) Excel (.xlsx) — 공용 시트 빌더
   ========================================================================== */
const XL_THIN = { style: 'thin', color: { argb: 'FFB9C4D4' } };
const XL_BORDER = { top: XL_THIN, left: XL_THIN, bottom: XL_THIN, right: XL_THIN };
const XL_NAVY = 'FF0F3F73';
const XL_NAVY2 = 'FF1667B4';
const XL_SOFT = 'FFEAF2FB';
const XL_LABEL = 'FFEFF4FA';
const XL_ALT = 'FFF8FAFD';
const XL_WARN = 'FFFDF2E3';
const XL_BAD = 'FFFBE9EB';
const XL_OK = 'FFE6F5EE';

function xlIsSpec(v) {
  return !!(v && typeof v === 'object' && !Array.isArray(v) && Object.prototype.hasOwnProperty.call(v, 'v'));
}
function xlVal(v) { return xlIsSpec(v) ? v.v : v; }
function xlStyleCell(cell, o = {}) {
  const val = xlVal(o.raw !== undefined ? o.raw : cell.value);
  if (o.raw !== undefined) cell.value = xlVal(o.raw);
  cell.font = { name: '맑은 고딕', size: o.size || 10, bold: !!o.bold, color: { argb: o.color || 'FF14213A' }, italic: !!o.italic };
  if (o.fill) cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: o.fill } };
  cell.border = XL_BORDER;
  cell.alignment = {
    vertical: o.valign || 'middle',
    horizontal: o.align || 'left',
    wrapText: o.wrap !== false,
    indent: o.indent || 0
  };
  if (o.numFmt) cell.numFmt = o.numFmt;
  return val;
}
function addXlsxSheet(wb, spec) {
  const cols = Array.isArray(spec.widths) ? spec.widths : [];
  const ncol = cols.length || (spec.header ? spec.header.length : 1);
  const F = { title: 15, sub: 9.5, head: 10, body: 0, note: 9, ...(spec.fonts || {}) };
  const zoom = spec.zoom ? { zoomScale: spec.zoom } : {};
  const ws = wb.addWorksheet(spec.name, {
    views: spec.freeze === false ? (spec.zoom ? [zoom] : []) : [{ ...zoom, state: 'frozen', ySplit: spec.freezeY != null ? spec.freezeY : (spec.title ? (spec.subtitle ? 3 : 2) + (spec.header ? 1 : 0) : (spec.header ? 1 : 0)), xSplit: spec.freezeX || 0 }],
    pageSetup: {
      paperSize: 9, orientation: spec.landscape === false ? 'portrait' : 'landscape',
      fitToPage: true, fitToWidth: 1, fitToHeight: 0,
      margins: { left: 0.35, right: 0.35, top: 0.5, bottom: 0.5, header: 0.25, footer: 0.25, gutter: 0 }
    },
    properties: { defaultRowHeight: 20 }
  });
  for (let i = 0; i < ncol; i++) ws.getColumn(i + 1).width = cols[i] || 14;
  let r = 1;
  const span = (row, c1, c2) => { if (c2 > c1) ws.mergeCells(row, c1, row, c2); };
  if (spec.title) {
    span(r, 1, ncol);
    const c = ws.getCell(r, 1);
    c.value = spec.title;
    c.font = { name: '맑은 고딕', size: F.title, bold: true, color: { argb: 'FF0F2D52' } };
    c.alignment = { horizontal: 'center', vertical: 'middle' };
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: XL_SOFT } };
    ws.getRow(r).height = Math.max(30, F.title * 2);
    r++;
  }
  if (spec.subtitle) {
    span(r, 1, ncol);
    const c = ws.getCell(r, 1);
    c.value = spec.subtitle;
    c.font = { name: '맑은 고딕', size: F.sub, color: { argb: 'FF4B5B73' } };
    c.alignment = { horizontal: 'right', vertical: 'middle' };
    ws.getRow(r).height = Math.max(18, F.sub * 1.9);
    r++;
  }
  const headerRowIndex = r;
  if (spec.header) {
    const row = ws.getRow(r);
    spec.header.forEach((h, i) => {
      const c = row.getCell(i + 1);
      c.value = h;
      xlStyleCell(c, { bold: true, color: 'FFFFFFFF', fill: XL_NAVY, align: 'center', size: F.head });
    });
    row.height = Math.max(30, F.head * 2.2);
    r++;
  }
  const firstDataRow = r;
  (spec.rows || []).forEach((rowArr, ri) => {
    const row = ws.getRow(r);
    let c = 1;
    (rowArr || []).forEach((cellSpec) => {
      const sp = xlIsSpec(cellSpec) ? cellSpec : { v: cellSpec };
      const colSpan = Math.max(1, Number(sp.span) || 1);
      const cell = row.getCell(c);
      let o = {
        bold: sp.bold, size: sp.size || F.body || undefined, color: sp.color, fill: sp.fill, align: sp.align, valign: sp.valign,
        wrap: sp.wrap, numFmt: sp.numFmt, italic: sp.italic,
        indent: spec.indent && (!sp.align || sp.align === 'left') ? spec.indent : 0
      };
      if (spec.rowStyle) Object.assign(o, spec.rowStyle(ri, sp) || {});
      if (!sp.fill && ri % 2 === 1) o.fill = XL_ALT;
      cell.value = sp.v == null ? '' : sp.v;
      xlStyleCell(cell, o);
      if (colSpan > 1) {
        for (let k = 1; k < colSpan; k++) xlStyleCell(row.getCell(c + k), { ...o, raw: '' });
        span(r, c, c + colSpan - 1);
      }
      c += colSpan;
    });
    if (spec.rowHeights && spec.rowHeights[ri]) row.height = spec.rowHeights[ri];
    r++;
  });
  if (spec.footerNote) {
    r++;
    span(r, 1, ncol);
    const c = ws.getCell(r, 1);
    c.value = spec.footerNote;
    c.font = { name: '맑은 고딕', size: F.note, color: { argb: 'FF4B5B73' } };
    c.alignment = { horizontal: 'left', vertical: 'middle', wrapText: true };
    ws.getRow(r).height = Math.max(26, F.note * 3.4);
  }
  if (spec.autoFilter && spec.header && spec.rows && spec.rows.length) {
    ws.autoFilter = { from: { row: headerRowIndex, column: 1 }, to: { row: headerRowIndex + spec.rows.length, column: ncol } };
  }
  return ws;
}
async function xlsxBuffer(sheets) {
  const wb = new ExcelJS.Workbook();
  wb.creator = '휴먼TSS HS2 포털';
  wb.lastModifiedBy = '휴먼TSS HS2 포털';
  wb.created = new Date();
  wb.modified = new Date();
  wb.company = '휴먼TSS';
  for (const spec of sheets) addXlsxSheet(wb, spec);
  const buf = await wb.xlsx.writeBuffer();
  return Buffer.from(buf);
}

/* ============================================================================
   2) Word (.docx) — 공용 빌더
   ========================================================================== */
const DOC_FONT = { ascii: 'Malgun Gothic', hAnsi: 'Malgun Gothic', eastAsia: 'Malgun Gothic', cs: 'Malgun Gothic' };
const DOC_BORDER = { style: BorderStyle.SINGLE, size: 4, color: '8C9AAF' };
const DOC_TABLE_BORDERS = { top: DOC_BORDER, bottom: DOC_BORDER, left: DOC_BORDER, right: DOC_BORDER, insideHorizontal: DOC_BORDER, insideVertical: DOC_BORDER };
const DOC_ALIGN = { left: AlignmentType.LEFT, center: AlignmentType.CENTER, right: AlignmentType.RIGHT, both: AlignmentType.BOTH, distribute: AlignmentType.DISTRIBUTE };

function dr(text, o = {}) {
  return new TextRun({
    text: String(text == null ? '' : text),
    bold: !!o.bold, italics: !!o.italics, size: o.size || 19, color: o.color || '14213A', font: DOC_FONT, underline: o.underline ? {} : undefined
  });
}
function dLines(text) {
  const s = String(text == null ? '' : text);
  const parts = s.replace(/\r\n/g, '\n').split('\n');
  return parts.length ? parts : [''];
}
function dp(content, o = {}) {
  const children = Array.isArray(content) ? content : [dr(content, o)];
  return new Paragraph({
    children,
    alignment: DOC_ALIGN[o.align || 'left'] || AlignmentType.LEFT,
    spacing: { before: o.before || 0, after: o.after == null ? 40 : o.after, line: o.line || 260 },
    keepNext: !!o.keepNext,
    border: o.bottomBorder ? { bottom: { style: BorderStyle.SINGLE, size: 6, color: o.bottomBorder, space: 2 } } : undefined,
    indent: o.indent || undefined
  });
}
function dTitle(text, o = {}) { return dp(text, { align: 'center', bold: true, size: o.size || 30, color: o.color || '0F2D52', after: o.after == null ? 60 : o.after, line: 300 }); }
function dSub(text) { return dp(text, { align: 'center', size: 15, color: '4B5B73', after: 120 }); }
function dH2(text) { return dp(text, { bold: true, size: 22, color: '0F3F73', before: 180, after: 70, keepNext: true, bottomBorder: 'B9C9DD' }); }
function dNote(text, o = {}) { return dp(text, { size: 14, color: o.color || '4B5B73', after: 40, line: 230 }); }
function dSpace(h = 60) { return new Paragraph({ children: [new TextRun({ text: '', size: 4 })], spacing: { before: 0, after: h } }); }
function dPageBreak() { return new Paragraph({ children: [new PageBreak()], spacing: { before: 0, after: 0 } }); }

function dCell(content, o = {}) {
  const items = Array.isArray(content) ? content : dLines(content).map((ln, i) => dp(ln === '' ? ' ' : ln, {
    size: o.size || 17, bold: o.bold, color: o.color, align: o.align || 'left', after: 0, line: 230
  }));
  return new TableCell({
    children: items.length ? items : [dp(' ')],
    width: (o.width != null && o.width > 0) ? { size: o.width, type: WidthType.PERCENTAGE } : undefined,
    columnSpan: o.span || 1,
    rowSpan: o.rowSpan || 1,
    verticalAlign: o.valign === 'top' ? VerticalAlign.TOP : VerticalAlign.CENTER,
    shading: o.fill ? { type: ShadingType.CLEAR, color: 'auto', fill: o.fill } : undefined,
    margins: { top: 55, bottom: 55, left: 80, right: 80 }
  });
}
function dRow(cells, o = {}) {
  return new TableRow({
    children: cells,
    tableHeader: !!o.header,
    cantSplit: true,
    height: o.height ? { value: o.height, rule: 'atLeast' } : undefined
  });
}
function dTable(rows, o = {}) {
  if (!Array.isArray(rows) || rows.some(r => !r)) throw new Error('dTable: 잘못된 행(' + (Array.isArray(rows) ? rows.map(r => (r ? 'ok' : 'undef')).join(',') : typeof rows) + ')');
  return new Table({
    rows,
    width: o.width ? { size: o.width, type: WidthType.PERCENTAGE } : { size: 100, type: WidthType.PERCENTAGE },
    layout: TableLayoutType.FIXED,
    borders: DOC_TABLE_BORDERS,
    margins: undefined
  });
}
/* 헤더 + 데이터 표. rows: 2차원 배열 (셀은 문자열 또는 {v, bold, fill, color, align, span, size}) */
function dGrid(header, rows, widths, o = {}) {
  const out = [];
  if (header) out.push(dRow(header.map((h, i) => dCell(h, { bold: true, color: 'FFFFFF', fill: o.headerFill || '0F3F73', align: 'center', width: widths[i], size: 16 })), { header: true }));
  rows.forEach((r, ri) => {
    const cells = [];
    r.forEach((c, ci) => {
      const sp = (c && typeof c === 'object' && !Array.isArray(c)) ? c : { v: c };
      const w = sp.span ? (widths.slice(ci, ci + sp.span).reduce((a, b) => a + b, 0)) : widths[ci];
      let fill = sp.fill;
      if (!fill && o.zebra && ri % 2 === 1) fill = 'F6F9FD';
      cells.push(dCell(sp.v == null ? '' : sp.v, {
        width: w, span: sp.span || 1, bold: sp.bold, color: sp.color, align: sp.align || o.align || 'left', fill, size: sp.size || o.size
      }));
      for (let k = 1; k < (sp.span || 1); k++) { /* columnSpan covers width */ }
    });
    out.push(dRow(cells));
  });
  return dTable(out, o);
}
/* 라벨-값 표: pairs = [[라벨, 값], ...] (2열) 또는 [[라벨, 값, 라벨, 값], ...] (4열) */
function dKv(pairs, o = {}) {
  const rows = pairs.map(r => {
    if (r.length === 4 || (r.length === 2 && Array.isArray(r[0]))) {
      const cells = [];
      for (let i = 0; i < r.length; i += 2) {
        cells.push(dCell(r[i], { bold: true, fill: o.labelFill || 'EAF1F9', align: 'center', width: o.labelWidth || 17, size: 16 }));
        const val = r[i + 1];
        const sp = (val && typeof val === 'object' && !Array.isArray(val)) ? val : { v: val };
        cells.push(dCell(sp.v == null ? '' : sp.v, { width: o.valueWidth || 33, span: sp.span || 1, align: sp.align || 'left', bold: sp.bold, fill: sp.fill, size: 16 }));
      }
      return dRow(cells);
    }
    const val = r[1];
    const sp = (val && typeof val === 'object' && !Array.isArray(val)) ? val : { v: val };
    return dRow([
      dCell(r[0], { bold: true, fill: o.labelFill || 'EAF1F9', align: 'center', width: o.labelWidth || 20, size: 16 }),
      dCell(sp.v == null ? '' : sp.v, { width: 100 - (o.labelWidth || 20), align: sp.align || 'left', bold: sp.bold, fill: sp.fill, size: 16 })
    ]);
  });
  return dTable(rows, o);
}
function dBullet(children, o = {}) {
  return dp(children, { indent: { left: 220, hanging: 140 }, after: o.after == null ? 30 : o.after, size: o.size });
}

/* 이미지 data URL → {buf, type, w, h} (픽셀 크기로 비율 유지) */
function parseDataUrl(dataUrl) {
  if (!dataUrl || typeof dataUrl !== 'string') return null;
  const m = /^data:image\/([a-zA-Z0-9.+-]+);base64,(.+)$/s.exec(dataUrl.trim());
  if (!m) return null;
  let buf;
  try { buf = Buffer.from(m[2], 'base64'); } catch (e) { return null; }
  if (!buf.length) return null;
  const mt = m[1].toLowerCase();
  const type = mt === 'jpeg' ? 'jpg' : (mt === 'png' ? 'png' : (mt === 'gif' ? 'gif' : 'jpg'));
  let w = 0, h = 0;
  try {
    if (type === 'png' && buf.length > 24 && buf.readUInt32BE(0) === 0x89504e47) {
      w = buf.readUInt32BE(16); h = buf.readUInt32BE(20);
    } else if (buf[0] === 0xff && buf[1] === 0xd8) {
      let i = 2;
      while (i + 9 < buf.length) {
        if (buf[i] !== 0xff) { i++; continue; }
        const mk = buf[i + 1];
        if ((mk >= 0xc0 && mk <= 0xc3) || (mk >= 0xc5 && mk <= 0xc7) || (mk >= 0xc9 && mk <= 0xcb) || (mk >= 0xcd && mk <= 0xcf)) {
          h = buf.readUInt16BE(i + 5); w = buf.readUInt16BE(i + 7); break;
        }
        const len = buf.readUInt16BE(i + 2);
        if (len < 2) break;
        i += 2 + len;
      }
    }
  } catch (e) { w = 0; h = 0; }
  if (!w || !h) { w = 4; h = 3; }
  return { buf, type, w, h };
}
function dImage(dataUrl, maxW, maxH) {
  const im = parseDataUrl(dataUrl);
  if (!im) return null;
  const ratio = Math.min(maxW / im.w, maxH / im.h);
  const width = Math.max(20, Math.round(im.w * ratio));
  const height = Math.max(14, Math.round(im.h * ratio));
  return new ImageRun({ type: im.type, data: im.buf, transformation: { width, height }, altText: { title: '첨부 이미지', description: '첨부 이미지', name: 'image' } });
}
function dImageCell(dataUrl, maxW, maxH, o = {}) {
  const img = dImage(dataUrl, maxW, maxH);
  if (!img) return dCell(o.empty || '사진 없음', { align: 'center', color: '7A879B', size: 15, width: o.width, fill: o.fill });
  return new TableCell({
    children: [new Paragraph({ children: [img], alignment: AlignmentType.CENTER, spacing: { before: 20, after: 20 } })],
    width: (o.width != null && o.width > 0) ? { size: o.width, type: WidthType.PERCENTAGE } : undefined,
    columnSpan: o.span || 1,
    verticalAlign: VerticalAlign.CENTER,
    shading: o.fill ? { type: ShadingType.CLEAR, color: 'auto', fill: o.fill } : undefined,
    margins: { top: 40, bottom: 40, left: 50, right: 50 }
  });
}
async function docxBuffer(children, opts = {}) {
  const footerText = opts.footer || '휴먼TSS · HS2사업팀';
  const doc = new Document({
    creator: '휴먼TSS HS2 포털',
    title: opts.title || 'HS2 포털 문서',
    description: '휴먼TSS HS2사업팀',
    styles: {
      default: {
        document: {
          run: { font: DOC_FONT, size: 19, color: '14213A' },
          paragraph: { spacing: { line: 260, after: 40 } }
        }
      }
    },
    sections: [{
      properties: {
        page: {
          size: { width: 11906, height: 16838 },
          margin: { top: 720, bottom: 720, left: 800, right: 800, header: 360, footer: 360 }
        }
      },
      footers: {
        default: new Footer({
          children: [new Paragraph({
            alignment: AlignmentType.RIGHT,
            children: [new TextRun({ text: footerText, size: opts.footerSize || 14, color: '6B7A90', font: DOC_FONT })]
          })]
        })
      },
      children
    }]
  });
  return await Packer.toBuffer(doc);
}

/* ============================================================================
   3) 문서 도메인 빌더
   ========================================================================== */

/* ---------- 3-1. TBM 회의록 (별첨3-8) ---------- */
const DAILY_CHECK_LABELS = [
  ['riskAssessment', '1. 위험성평가는 실시하였는가?'],
  ['fitness', '2. 근무자는 작업에 적합한 상태인가? (음주, 건강 等)'],
  ['ppe', '3. 개인 보호구는 모두 지참, 올바르게 착용하였는가?'],
  ['sop', '4. 해당 작업의 표준업무 절차를 숙지하고 있는가?'],
  ['hazardAware', '5. 해당 작업 中 발생 가능한 위험요인을 인지하는가?']
];
function parseDailyChecks(raw) {
  if (!raw) return {};
  if (typeof raw === 'object') return raw;
  try { const o = JSON.parse(raw); return o && typeof o === 'object' ? o : {}; } catch (e) { return {}; }
}
function tbmRecordBlocks(r, opt = {}) {
  const blocks = [];
  const dateLabel = r.tbmDate ? `${r.tbmDate}${r.weekday ? ` (${r.weekday})` : ''}` : '-';
  const timeLabel = (r.activityStart || r.activityEnd) ? `${r.activityStart || '--:--'} ~ ${r.activityEnd || '--:--'}` : '-';
  blocks.push(dTitle('사업장 TBM(Tool Box Meeting) 회의록'));
  blocks.push(dSub('휴먼TSS · HS2사업팀 — 공식 양식 별첨3-8'));
  blocks.push(dKv([
    ['실시일자', { v: dateLabel, bold: true }, '활동시간', { v: timeLabel, bold: true }],
    ['대상 Post', r.targetPost || r.zone || '-', '주기 구분', r.cycle || '-'],
    ['주요작업', { v: r.workContent || '-', span: 3 }]
  ], { labelWidth: 14, valueWidth: 36 }));
  blocks.push(dSpace(40));
  // 활동주관 (소속·직책·성명 + 서명)
  const hostCells = [
    dCell('활동주관', { bold: true, fill: 'EAF1F9', align: 'center', width: 14 }),
    dCell(`소속 : ${r.hostOrg || '-'}    직책 : ${r.hostPosition || '-'}    성명 : ${r.hostName || r.createdByName || '-'}`, { width: 62, bold: true }),
    new TableCell({
      children: [new Paragraph({ alignment: AlignmentType.CENTER, children: (() => { const im = dImage(r.hostSignatureData, 110, 46); return im ? [im] : [dr('서명', { size: 15, color: '7A879B' })]; })() })],
      width: { size: 24, type: WidthType.PERCENTAGE }, verticalAlign: VerticalAlign.CENTER,
      margins: { top: 40, bottom: 40, left: 50, right: 50 }
    })
  ];
  blocks.push(dTable([dRow([hostCells[0], hostCells[1], hostCells[2]])]));
  blocks.push(dSpace(40));
  // 잠재위험요인 ↔ 대책 · 중점위험요인 ↔ 대책
  const pairTable = dGrid(['잠재위험요인', '대 책'], [[r.hazards || '-', r.safetyMeasures || '-']], [46, 54], { headerFill: '1667B4' });
  blocks.push(pairTable);
  blocks.push(dSpace(40));
  blocks.push(dGrid(['중점위험요인', '대 책'], [[r.focusHazard || '-', r.focusMeasure || '-']], [46, 54], { headerFill: '1667B4' }));
  blocks.push(dSpace(60));
  // Daily 점검사항
  const dc = parseDailyChecks(r.dailyChecksJson);
  blocks.push(dH2('Daily 점검사항'));
  const dcRows = DAILY_CHECK_LABELS.map(([k, label]) => {
    const v = dc[k] === 'N' ? 'N' : (dc[k] === 'Y' ? 'Y' : '-');
    return [label, { v: v === 'Y' ? '☑ Y' : (v === 'N' ? '☐ N' : '□ Y  □ N'), align: 'center', bold: v === 'N', fill: v === 'N' ? 'FBE9EB' : undefined }];
  });
  blocks.push(dGrid(['점검내용', 'Y / N'], dcRows, [80, 20]));
  blocks.push(dSpace(60));
  // 메모 3종
  blocks.push(dH2('작업 전 안전점검 실시'));
  blocks.push(dp(r.preCheckNote || '-', { size: 17 }));
  blocks.push(dNote('※ 위험요인 미조치 사항, 근로자 TBM 내용 숙지여부, 사고사례, Daily 점검사항 연계 작성'));
  blocks.push(dH2('작업 후 결과 메모'));
  blocks.push(dp(r.postResultNote || '-', { size: 17 }));
  blocks.push(dH2('미참자 전달 · 숙지 여부'));
  blocks.push(dp(r.absenteeNote || '-', { size: 17 }));
  blocks.push(dH2('참석자 · 자필 서명'));
  const inv = r.invites || [];
  const guest = r.guests || [];
  const attRows = [];
  let attNo = 0;
  inv.forEach((i) => {
    attNo += 1;
    attRows.push([
      String(attNo), i.name || '', i.sabun || '', [i.team, i.part].filter(Boolean).join(' / ') || '-',
      i.signed ? (i.signedLabel || '서명') : '미서명',
      i.signed && i.signatureData ? { v: i.signatureData } : ''
    ]);
  });
  guest.forEach(g => {
    attNo += 1;
    attRows.push([String(attNo), g.name || '', g.empNo || '', g.teamName || '현장(QR)', g.signedLabel || '서명', { v: g.signatureData || '' }]);
  });
  const attHeader = ['번호', '성명', '사번', '소속', '서명시각', '자필 서명'];
  const attWidths = [8, 18, 14, 22, 16, 22];
  const headRow = dRow(attHeader.map((h, i) => dCell(h, { bold: true, color: 'FFFFFF', fill: '0F3F73', align: 'center', width: attWidths[i], size: 15 })), { header: true });
  const bodyRows = (attRows.length ? attRows : [['-', '초대된 대상자가 없습니다.', '', '', '', '']]).map(rr => dRow(rr.map((c, ci) => {
    if (ci === 5 && c && typeof c === 'object' && c.v) return dImageCell(c.v, 100, 40, { width: attWidths[ci], empty: '이미지 없음' });
    const sp = (c && typeof c === 'object') ? c : { v: c };
    return dCell(sp.v == null ? '' : sp.v, { width: attWidths[ci], align: ci === 0 ? 'center' : 'left', size: 15, bold: ci === 1 });
  })));
  blocks.push(dTable([headRow, ...bodyRows]));
  if (!opt.noPhotos && (r.photo1DataUrl || r.photo2DataUrl)) {
    blocks.push(dH2('활동 사진'));
    const phRow = dRow([
      dImageCell(r.photo1DataUrl, 240, 180, { width: 50, empty: '사진 1 없음' }),
      dImageCell(r.photo2DataUrl, 240, 180, { width: 50, empty: '사진 2 없음' })
    ]);
    blocks.push(dTable([phRow]));
    blocks.push(dNote(`※ 촬영일자 자동 표기 : ${r.tbmDate || '-'}`));
  }
  return blocks;
}
async function tbmDocx(record) {
  return docxBuffer(tbmRecordBlocks(record), { title: `TBM 회의록 · ${record.title || ''}`, footer: '휴먼TSS · HS2사업팀 — 사업장 TBM(Tool Box Meeting) 회의록' });
}
async function tbmBulkDocx(records) {
  const children = [];
  (records || []).forEach((r, i) => {
    if (i > 0) children.push(dPageBreak());
    children.push(...tbmRecordBlocks(r));
  });
  if (!children.length) children.push(dTitle('사업장 TBM(Tool Box Meeting) 회의록'), dSub('선택한 기간에 해당하는 TBM 회의록이 없습니다.'));
  return docxBuffer(children, { title: 'TBM 회의록 일괄', footer: '휴먼TSS · HS2사업팀 — 사업장 TBM(Tool Box Meeting) 회의록' });
}

/* ---------- 3-2. 산안위 개선제안 위원회 심사표 · 최종 심사표 ---------- */
function proposalCommitteeBlocks(p, rv, idx) {
  const blocks = [];
  blocks.push(dTitle('산업안전보건위원회 안전보건 개선제안 등급 심사표', { size: 26 }));
  blocks.push(dSub('(위원회 심사) · 휴먼TSS HS2사업팀'));
  blocks.push(dKv([
    ['제안 번호', `제 ${p.id} 호`, '심사일', rv && rv.reviewDate ? rv.reviewDate : '-'],
    ['심사위원', { v: rv ? rv.reviewerName : '-', bold: true }, '제척 여부', rv && rv.excluded ? `제외 (${rv.excludedReason || '제척'})` : '유효'],
    ['제목', { v: p.title || '-', span: 3, bold: true }],
    ['작성자', p.userName || '-', '부서', p.deptPath || '-'],
    ['분류', p.category || '-', '구역', p.zone || '-']
  ], { labelWidth: 15, valueWidth: 35 }));
  blocks.push(dSpace(50));
  const scores = (rv && rv.scores) || {};
  const rows = PROPOSAL_CRITERIA.map(c => [
    `${c.label} (${c.max})`, c.question, { v: rv && !rv.excluded && scores[c.key] != null ? String(scores[c.key]) : '-', align: 'center', bold: true }
  ]);
  rows.push([{ v: '총 점', bold: true, align: 'center', fill: 'EAF1F9', span: 2 }, { v: rv && !rv.excluded ? `${rv.total} / ${PROPOSAL_TOTAL_MAX}` : '제외', align: 'center', bold: true, fill: 'EAF1F9' }]);
  blocks.push(dGrid(['평가 항목 (배점)', '평가지표', '득점'], rows, [24, 56, 20]));
  blocks.push(dSpace(50));
  blocks.push(dKv([
    ['비고 (메모)', rv && rv.memo ? rv.memo : '-'],
    ['예상 등급', rv && !rv.excluded && rv.grade ? `${rv.grade} 등급` : '-']
  ], { labelWidth: 18 }));
  blocks.push(dNote('※ 심사위원이 해당 파트, 팀 소속 부서장/동료인 경우는 심사 제외'));
  return blocks;
}
function proposalFinalBlocks(p, agg) {
  const blocks = [];
  const finalGrade = p.adjustedGrade || (agg && agg.grade) || '';
  const band = PROPOSAL_GRADE_BANDS.find(b => b.key === finalGrade);
  blocks.push(dTitle('산업안전보건위원회 안전보건 개선제안 등급 심사표', { size: 26 }));
  blocks.push(dSub('(최종 심사) · 휴먼TSS HS2사업팀'));
  blocks.push(dKv([
    ['제안 번호', `제 ${p.id} 호`, '최종 심사일', p.finalDate || '-'],
    ['심사위원장', { v: p.chairName || '-', bold: true }, '적용 등급', { v: finalGrade ? `${finalGrade} 등급` : '미심사', bold: true }],
    ['제목', { v: p.title || '-', span: 3, bold: true }],
    ['작성자', p.userName || '-', '부서', p.deptPath || '-'],
    ['분류', p.category || '-', '구역', p.zone || '-'],
    ['적용(확대) 범위', { v: p.appliedScope || '-', span: 3 }]
  ], { labelWidth: 15, valueWidth: 35 }));
  blocks.push(dSpace(50));
  const hasAgg = !!(agg && agg.validCount);
  const rows = PROPOSAL_CRITERIA.map(c => [
    `${c.label} (${c.max})`,
    { v: hasAgg && agg.scores && agg.scores[c.key] != null ? String(agg.scores[c.key]) : '-', align: 'center', bold: true },
    { v: hasAgg && agg.grade ? `${agg.grade} 등급` : '-', align: 'center' }
  ]);
  rows.push([{ v: '총 점', bold: true, align: 'center', fill: 'EAF1F9' }, { v: hasAgg ? `${agg.total} / ${PROPOSAL_TOTAL_MAX}` : '-', align: 'center', bold: true, fill: 'EAF1F9' }, { v: hasAgg && agg.grade ? `${agg.grade} 등급` : '-', align: 'center', bold: true, fill: 'EAF1F9' }]);
  blocks.push(dGrid(['평가 항목 (배점)', '절사평균 득점', '등급'], rows, [40, 32, 28]));
  blocks.push(dSpace(40));
  blocks.push(dKv([
    ['자동 등급', hasAgg && agg.grade ? `${agg.grade} 등급 (${agg.gradeLabel || ''})` : '-', '조정 등급', p.adjustedGrade ? `${p.adjustedGrade} 등급` : '자동 등급 그대로'],
    ['적용 등급', finalGrade ? `${finalGrade} 등급${band ? ` · ${band.desc}` : ''}` : '-', '유효 / 제척 위원', hasAgg ? `${agg.validCount}명 / ${agg.excludedCount}명` : '-'],
    ['평균 방식', hasAgg ? agg.methodLabel : '-'],
    ['검토 의견', { v: p.reviewOpinion || '-', span: 1 }],
    ['확정자', p.finalBy || '-', '확정일시', p.finalAt ? String(p.finalAt).slice(0, 16).replace('T', ' ') : '-']
  ], { labelWidth: 17 }));
  if (hasAgg && agg.dropped) blocks.push(dNote(`※ 절사평균 : 최고 ${agg.dropped.high}점 · 최하점 ${agg.dropped.low}점 위원 각 1명 제외, 유효 ${agg.usedCount}명 평균`));
  blocks.push(dH2('제안 요지'));
  blocks.push(dKv([
    ['현황 · 문제점', p.problem || '-'],
    ['개선방안', p.plan || '-'],
    ['기대효과', p.effect || '-']
  ], { labelWidth: 17 }));
  blocks.push(dNote("※ '전 그룹, 일부 그룹' 확대 적용 시 '대표이사 시상' 대상 반영(연말 시상) · 안전보건그룹, 사업팀의 적용범위 검토에 따라 등급 조정 가능"));
  return blocks;
}
function proposalBlocks(p) {
  const blocks = [];
  const reviews = Array.isArray(p.reviews) ? p.reviews : [];
  const agg = p.aggregate || (p.committee || null);
  if (reviews.length) {
    reviews.forEach((rv, i) => {
      if (i > 0) blocks.push(dPageBreak());
      blocks.push(...proposalCommitteeBlocks(p, rv, i));
    });
    blocks.push(dPageBreak());
  } else if (!agg || !agg.validCount) {
    blocks.push(...proposalCommitteeBlocks(p, null, 0));
    blocks.push(dPageBreak());
  }
  blocks.push(...proposalFinalBlocks(p, agg));
  return blocks;
}
async function proposalDocx(p) {
  return docxBuffer(proposalBlocks(p), { title: `개선제안 심사표 · ${p.title || ''}`, footer: '휴먼TSS · HS2사업팀 — 산업안전보건위원회 개선제안 등급 심사표' });
}
async function proposalBulkDocx(list) {
  const children = [];
  (list || []).forEach((p, i) => {
    if (i > 0) children.push(dPageBreak());
    children.push(...proposalBlocks(p));
  });
  if (!children.length) children.push(dTitle('산업안전보건위원회 안전보건 개선제안 등급 심사표'), dSub('선택한 기간에 해당하는 개선제안이 없습니다.'));
  return docxBuffer(children, { title: '개선제안 심사표 일괄', footer: '휴먼TSS · HS2사업팀 — 산업안전보건위원회 개선제안 등급 심사표' });
}

/* ---------- 3-3. 위험요인 조사(사업장 순회점검) 21문항 ---------- */
const SEV_LABEL = { high: '상', mid: '중', low: '하' };
function riskRecordBlocks(o) {
  const blocks = [];
  const ck = o.checklist;
  const hasCk = !!(ck && ck.items && ck.items.length);
  if (hasCk) {
    blocks.push(dTitle('위험요인 조사(사업장 순회점검)'));
    blocks.push(dSub('휴먼TSS · HS2사업팀 — 위험성평가 근로자 의견청취'));
    blocks.push(dKv([
      ['점검일', { v: ck.date ? `${ck.date}${ck.weekday ? ` (${ck.weekday})` : ''}` : '-', bold: true }, '소속', o.orgPath || '-'],
      ['조사 업무 또는\n점검 장소', ck.place || '-', '근로자 성명', { v: o.workerName || o.userName || '-', bold: true }]
    ], { labelWidth: 17, valueWidth: 33 }));
    blocks.push(dSpace(40));
    const byNo = new Map((ck.items || []).map(it => [it.no, it]));
    const rows = OFFICIAL_CHECKLIST.map(q => {
      const it = byNo.get(q.no);
      const ans = it ? it.answer : '';
      const bad = ans === 'bad';
      return [
        { v: String(q.no), align: 'center' },
        q.text,
        { v: ans === 'ok' ? '양호' : bad ? '불량' : '미선택', align: 'center', bold: bad, fill: bad ? 'FBE9EB' : undefined },
        bad ? (it.problem || '') : '',
        { v: bad ? (SEV_LABEL[it.severity] || '-') : '-', align: 'center', bold: bad }
      ];
    });
    blocks.push(dGrid(['구분', '점검내용', '양호/불량', '문제점/개선방향', '위험정도'], rows, [8, 38, 12, 27, 15], { size: 15 }));
    blocks.push(dNote("※ 조사 내용이 '불량' 인 경우 문제점과 개선방향에 대해 작성바랍니다. 유해·위험 정도(상/중/하)를 체크바랍니다."));
    blocks.push(dH2('현장 의견 · 조치 결과'));
  } else {
    blocks.push(dTitle('위험성평가 근로자 의견청취 결과서'));
    blocks.push(dSub('산업안전보건법 위험성평가 — 근로자 의견 청취 기록 · 휴먼TSS HS2사업팀'));
  }
  blocks.push(dKv([
    ['기록 번호', `의견 #${o.id}`, '등록일시', o.createdLabel || '-'],
    ['구역', o.zone || '-', '위험수준', `${o.levelLabel || ''} (상/중/하)`],
    ['작성자', o.userName || '-', '부서', o.deptPath || '-'],
    ['유해·위험요인', { v: o.hazard || '-', span: 3, bold: true }],
    ['근로자 의견', { v: o.opinion || '-', span: 3 }],
    ['연계 순회점검', { v: o.patrolId ? `#${o.patrolId}${o.patrolZone ? ` · ${o.patrolZone}` : ''}${o.patrolContent ? ` · ${o.patrolContent}` : ''}` : '연계 없음', span: 3 }],
    ['조치 결과 · 답변', { v: o.actionResult || '-', span: 3 }],
    ['조치자', o.actionBy || '-', '조치일시', o.actionLabel || '-'],
    ['상태', o.statusLabel || '-', '자필 서명', o.signatureData ? '' : '-']
  ], { labelWidth: 15, valueWidth: 35 }));
  if (o.signatureData) {
    const img = dImage(o.signatureData, 130, 58);
    const cell = new TableCell({
      children: [new Paragraph({ alignment: AlignmentType.CENTER, children: img ? [img] : [dr('-')] })],
      columnSpan: 3, verticalAlign: VerticalAlign.CENTER, margins: { top: 40, bottom: 40, left: 50, right: 50 }
    });
    blocks.push(dTable([dRow([dCell('근로자 자필 서명', { bold: true, fill: 'EAF1F9', align: 'center', width: 15, size: 16 }), cell])]));
  }
  return blocks;
}
async function riskDocx(o) {
  return docxBuffer(riskRecordBlocks(o), { title: `위험요인 조사 · #${o.id}`, footer: '휴먼TSS · HS2사업팀 — 위험요인 조사(사업장 순회점검)' });
}
async function riskBulkDocx(list) {
  const children = [];
  (list || []).forEach((o, i) => {
    if (i > 0) children.push(dPageBreak());
    children.push(...riskRecordBlocks(o));
  });
  if (!children.length) children.push(dTitle('위험요인 조사(사업장 순회점검)'), dSub('선택한 기간에 해당하는 조사 기록이 없습니다.'));
  return docxBuffer(children, { title: '위험요인 조사 일괄', footer: '휴먼TSS · HS2사업팀 — 위험요인 조사(사업장 순회점검)' });
}

/* ---------- 3-4. 안전지킴이 활동 보고서 (통합양식) ---------- */
function keeperMeasuresOf(raw) {
  let arr = [];
  if (Array.isArray(raw)) arr = raw;
  else if (typeof raw === 'string' && raw) { try { const o = JSON.parse(raw); if (Array.isArray(o)) arr = o; } catch (e) {} }
  return arr.map(String);
}
function keeperRecordBlocks(l) {
  const blocks = [];
  const score = l.riskScore != null ? Number(l.riskScore) : (Number(l.likelihood) > 0 && Number(l.severity) > 0 ? Number(l.likelihood) * Number(l.severity) : null);
  const level = KEEPER_RISK_LEVELS.find(x => x.label === l.riskLevel || x.key === l.riskLevel) || keeperRiskLevelOf(score);
  const afterScore = l.afterScore != null ? Number(l.afterScore) : (Number(l.afterLikelihood) > 0 && Number(l.afterSeverity) > 0 ? Number(l.afterLikelihood) * Number(l.afterSeverity) : null);
  const afterLevel = KEEPER_RISK_LEVELS.find(x => x.label === l.afterLevel || x.key === l.afterLevel) || keeperRiskLevelOf(afterScore);
  const measures = keeperMeasuresOf(l.measuresJson);
  blocks.push(dTitle('안전지킴이 활동 보고서'));
  blocks.push(dSub(`제출 일자 : ${(l.createdAt || '').slice(0, 10) || '-'}    |    소속 : ${l.deptPath || '㈜휴먼티에스에스'}`));
  blocks.push(dH2('Ⅰ. 기본 정보'));
  blocks.push(dKv([
    ['성명', { v: l.userName || '-', bold: true }, '사번', l.sabun || '-'],
    ['팀/파트명', l.deptPath || '-', '직책', l.position || '-'],
    ['입사 일자', l.hireDate || '-', '활동 기간', { v: l.activityPeriod || '-', bold: true }],
    ['활동일 · 근무조', `${l.logDate || '-'} · ${l.shift || '-'}`, '구역', l.zone || '-']
  ], { labelWidth: 17, valueWidth: 33 }));
  blocks.push(dH2('Ⅱ. 주요 활동 내용'));
  blocks.push(dKv([
    ['유해·위험요인\n조사 결과', l.surveyResult || '-'],
    ['개선 조치\n내용', l.actionContent || '-'],
    ['조치\n요청 사항', l.requestContent || '-'],
    ['아차사고\n사례 공유', l.nearMissShare || '-']
  ], { labelWidth: 20 }));
  blocks.push(dH2('Ⅲ. 위험성평가'));
  blocks.push(dp([dr('1. 조사 기준 및 위험성 결정 ', { bold: true, size: 19 }), dr('위험성 크기 = 가능성 × 중대성(곱셈법)', { size: 17, color: '4B5B73' })], { after: 60 }));
  blocks.push(dKv([
    ['위험요인', { v: l.hazardFactor || '-', span: 3, bold: true }],
    ['주요 유형', { v: l.hazardType || '-', span: 3 }]
  ], { labelWidth: 15, valueWidth: 35 }));
  blocks.push(dSpace(30));
  // 가능성 1~5 / 중대성 1~4 선택 표시
  const lik = Number(l.likelihood) || 0, sev = Number(l.severity) || 0;
  const cellSel = (v, on, fill) => ({ v: on ? `● ${v}` : String(v), align: 'center', bold: on, fill: on ? fill : undefined });
  blocks.push(dTable([
    dRow([
      dCell('가능성', { bold: true, fill: 'EAF1F9', align: 'center', width: 14 }),
      ...[1, 2, 3, 4, 5].map(n => dCell(cellSel(`${n}\n${['없음', '낮음', '있음', '위험', '매우 높음'][n - 1]}`, lik === n, 'FDE9CE'), { align: 'center', width: 17, size: 15 }))
    ]),
    dRow([
      dCell('중대성', { bold: true, fill: 'EAF1F9', align: 'center', width: 14 }),
      ...[1, 2, 3, 4].map(n => dCell(cellSel(`${n}\n${['낮음', '있음', '위험', '매우 위험'][n - 1]}`, sev === n, 'FDE9CE'), { align: 'center', width: 21, size: 15 }))
    ])
  ]));
  blocks.push(dSpace(30));
  blocks.push(dKv([
    ['위험성 크기', { v: score != null ? `${score}점 · ${level ? level.label : '-'}` : '-', bold: true, align: 'center', fill: level && level.key === 'unacceptable' ? 'FBE9EB' : 'EAF1F9' },
      '개선 후 크기', { v: afterScore != null ? `${afterScore}점 · ${afterLevel ? afterLevel.label : '-'}` : '-', bold: true, align: 'center' }],
    ['산출', `${lik || '-'} × ${sev || '-'} ${score != null ? `= ${score}` : ''}`, '개선 후 산출', afterScore != null ? `${l.afterLikelihood || '-'} × ${l.afterSeverity || '-'} = ${afterScore}` : '-']
  ], { labelWidth: 17, valueWidth: 33 }));
  blocks.push(dSpace(40));
  blocks.push(dp('2. 위험성 관리 기준', { bold: true, size: 19, after: 50 }));
  const lvRows = KEEPER_RISK_LEVELS.map(x => {
    const on = level && level.key === x.key;
    return [
      { v: on ? `● ${x.label}` : x.label, bold: on, align: 'center', fill: on ? (x.key === 'unacceptable' || x.key === 'critical' ? 'FBE9EB' : 'FDF3E3') : undefined },
      { v: x.range, align: 'center', bold: on },
      x.action
    ];
  });
  blocks.push(dGrid(['위험성 수준', '위험성 크기', '관리 기준'], lvRows, [20, 15, 65], { size: 15 }));
  blocks.push(dSpace(40));
  blocks.push(dp('3. 개선대책 수립 우선순위', { bold: true, size: 19, after: 50 }));
  const msRows = KEEPER_MEASURES.map(m => {
    const on = measures.includes(m.key) || measures.includes(m.label);
    return [{ v: on ? `☑ ${m.label}` : `☐ ${m.label}`, bold: on, align: 'center', fill: on ? 'E6F5EE' : undefined }, m.desc];
  });
  blocks.push(dGrid(['우선순위 (적용한 대책에 모두 표시)', '내용'], msRows, [28, 72], { size: 15 }));
  blocks.push(dSpace(30));
  blocks.push(dNote('※ 근거 : 「사업장 위험성평가에 관한 지침」(고용노동부고시 제2026-73호, 2026. 11. 4.)'));
  blocks.push(dNote('※ 아차사고를 일으킨 유해·위험요인도 위험성평가 대상임(제10조제3항)'));
  blocks.push(dH2('Ⅳ. 활동 사진'));
  const ph = [
    ['개선 전', l.photoBefore1DataUrl, l.photoBefore2DataUrl],
    ['개선 후', l.photoAfter1DataUrl, l.photoAfter2DataUrl],
    ['아차사고 발생 가능 사항', l.photoNear1DataUrl, l.photoNear2DataUrl]
  ];
  for (const [label, a, b] of ph) {
    blocks.push(dp(label, { bold: true, size: 16, after: 30 }));
    blocks.push(dTable([dRow([
      dImageCell(a, 230, 150, { width: 50, empty: `${label} 사진 1 없음` }),
      dImageCell(b, 230, 150, { width: 50, empty: `${label} 사진 2 없음` })
    ])]));
    blocks.push(dSpace(40));
  }
  if (l.photoNote) blocks.push(dKv([['사진 위치 · 설명', l.photoNote]], { labelWidth: 20 }));
  blocks.push(dH2('Ⅴ. 개선 제안 (선택)'));
  const pj = l.proposal && typeof l.proposal === 'object' ? l.proposal : (() => { try { return JSON.parse(l.proposalJson || '{}'); } catch (e) { return {}; } })();
  const linked = !!l.proposalLinked;
  if (linked || (pj && (pj.topic || pj.plan || pj.problem))) {
    blocks.push(dKv([
      ['구분', pj.kind || '-', '희망 등급', pj.grade ? `${pj.grade} 등급` : '-'],
      ['주제', { v: pj.topic || '-', span: 3, bold: true }],
      ['목적', { v: pj.purpose || '-', span: 3 }],
      ['현행', { v: pj.current || '-', span: 3 }],
      ['문제점', { v: pj.problem || '-', span: 3 }],
      ['개선방안', { v: pj.plan || '-', span: 3 }],
      ['기대효과', { v: pj.effect || '-', span: 3 }],
      ['산안위 연계', linked ? `#/proposals 개선제안 #${l.proposalId || '-'} 에 함께 등록됨` : '미등록']
    ], { labelWidth: 17, valueWidth: 33 }));
  } else {
    blocks.push(dNote('개선 제안 연계 없음'));
  }
  blocks.push(dSpace(60));
  if (l.signatureData) {
    const img = dImage(l.signatureData, 130, 58);
    blocks.push(dTable([dRow([
      dCell('지킴이 자필 확인', { bold: true, fill: 'EAF1F9', align: 'center', width: 20, size: 16 }),
      new TableCell({ children: [new Paragraph({ children: img ? [img] : [dr('-')], alignment: AlignmentType.CENTER })], columnSpan: 2, verticalAlign: VerticalAlign.CENTER, margins: { top: 40, bottom: 40, left: 50, right: 50 } }),
      dCell(`확인 상태 : ${l.status === 'confirmed' ? '확인 완료' : '확인 대기'}${l.confirmedBy ? ` · ${l.confirmedBy}` : ''}${l.confirmComment ? `\n${l.confirmComment}` : ''}`, { width: 45, size: 15 })
    ])]));
  }
  blocks.push(dSpace(40));
  blocks.push(dp('― 이 상 ―', { align: 'center', bold: true, size: 16, color: '4B5B73', before: 80 }));
  blocks.push(dp('㈜휴먼티에스에스', { align: 'center', bold: true, size: 18, color: '0F3F73', before: 60 }));
  return blocks;
}
async function keeperDocx(l) {
  return docxBuffer(keeperRecordBlocks(l), { title: `안전지킴이 활동 보고서 · ${l.userName || ''}`, footer: '휴먼TSS · HS2사업팀 — 안전지킴이 활동 보고서' });
}
async function keeperBulkDocx(list) {
  const children = [];
  (list || []).forEach((l, i) => {
    if (i > 0) children.push(dPageBreak());
    children.push(...keeperRecordBlocks(l));
  });
  if (!children.length) children.push(dTitle('안전지킴이 활동 보고서'), dSub('선택한 기간에 해당하는 활동 보고서가 없습니다.'));
  return docxBuffer(children, { title: '안전지킴이 활동 보고서 일괄', footer: '휴먼TSS · HS2사업팀 — 안전지킴이 활동 보고서' });
}

/* ---------- 3-6. v40 안전보건 일정 (엑셀) ---------- */
// 새로 만드는 보고 문서의 글씨 크기 — 제목 24 · 날짜·소속 16 · 대제목 18 · 소제목·내용 16 · 부연 12 (맑은 고딕)
const REPORT_PT = { title: 24, sub: 16, h1: 18, body: 16, note: 12 };
// 줄바꿈된 칸이 잘리지 않도록 글자 수로 줄 수를 어림해 행 높이를 정한다(한글은 두 칸으로 센다).
function xlLines(text, width, size) {
  const perLine = Math.max(4, width * 11 / size * 0.92);
  return String(text == null ? '' : text).split('\n').reduce((n, line) => {
    let u = 0;
    for (const ch of line) u += ch.charCodeAt(0) > 0x2E80 ? 2 : 1;
    return n + Math.max(1, Math.ceil(u / perLine));
  }, 0);
}
function xlRowHeights(rows, widths, size) {
  return rows.map(r => Math.min(400, Math.max(1, ...r.map((c, i) => xlLines(xlVal(c), widths[i], size))) * size * 1.55 + 10));
}
const DUTY_STATE_LABEL = { late: '지남', soon: '곧', ok: '여유', done: '끝남', off: '쓰지 않음' };
async function dutyWorkbook({ items, logs, dateLabel, siteLabel, checkedLabel }) {
  const fonts = { title: REPORT_PT.title, sub: REPORT_PT.sub, head: REPORT_PT.body, body: REPORT_PT.body, note: REPORT_PT.note };
  const cur = items.filter(d => d.active);
  const count = st => cur.filter(d => d.state === st).length;
  const w1 = [30, 46, 14, 18, 17, 14, 18, 56, 64];
  const rows1 = items.map(d => [
    d.category, { v: d.title, bold: true }, { v: d.cycleLabel, align: 'center' }, { v: d.nextDue || '-', align: 'center' },
    { v: d.ddayLabel || DUTY_STATE_LABEL[d.state], align: 'center', bold: d.state === 'late', fill: d.state === 'late' ? XL_BAD : d.state === 'soon' ? XL_WARN : undefined },
    { v: d.ownerName || '-', align: 'center' }, { v: d.lastDone || '-', align: 'center' },
    d.basisUrl ? `${d.basis}\n${d.basisUrl}` : d.basis, `${d.checkNeeded ? '[적용 여부 확인] ' : ''}${d.note}`
  ]);
  const w2 = [18, 46, 30, 18, 14, 64, 20];
  const rows2 = logs.map(l => [
    { v: l.doneDate, align: 'center' }, { v: l.dutyTitle, bold: true }, l.dutyCategory, { v: l.dueDate || '-', align: 'center' },
    { v: l.byName || '-', align: 'center' }, l.memo || '-', l.photoLink ? { v: { text: '사진 열기', hyperlink: l.photoLink }, color: 'FF0B4F94', align: 'center' } : { v: '-', align: 'center' }
  ]);
  return xlsxBuffer([
    {
      name: '안전보건 일정', title: '안전보건 일정', subtitle: `${dateLabel}, ${siteLabel}`,
      header: ['구분', '할 일', '주기', '다음 예정일', '남은 날', '담당', '최근 실시일', '근거', '기준과 확인할 점'],
      widths: w1, rows: rows1, rowHeights: xlRowHeights(rows1, w1, REPORT_PT.body), fonts, zoom: 70, indent: 1, autoFilter: true,
      footerNote: `쓰는 일정 ${cur.length}건 가운데 예정일이 지난 일정 ${count('late')}건, 곧 다가오는 일정 ${count('soon')}건입니다. 근거는 ${checkedLabel}에 확인했으며, 법령은 바뀔 수 있으니 원문을 함께 확인해 주세요.`
    },
    {
      name: '이행 기록', title: '안전보건 일정 이행 기록', subtitle: `${dateLabel}, ${siteLabel}`,
      header: ['실시일', '할 일', '구분', '채운 예정일', '기록자', '내용', '증빙 사진'],
      widths: w2, rows: rows2, rowHeights: xlRowHeights(rows2.map(r => r.slice(0, 6)), w2, REPORT_PT.body), fonts, zoom: 70, indent: 1, autoFilter: true,
      footerNote: rows2.length ? `최근 기록부터 ${rows2.length}건입니다. 증빙 사진은 포털에 로그인한 상태에서 열립니다.` : '아직 남긴 이행 기록이 없습니다.'
    }
  ]);
}

/* ---------- 3-7. v40 안전보건 월간 보고서 (워드) ---------- */
// 결론부터 쓰고, 읽는 사람이 묻는 순서대로 문답 제목을 단다.
const RP = { title: REPORT_PT.title * 2, sub: REPORT_PT.sub * 2, h1: REPORT_PT.h1 * 2, body: REPORT_PT.body * 2, note: REPORT_PT.note * 2 };
const mP = (text, o = {}) => dp(text, { size: RP.body, line: 320, after: 100, ...o });
const mH = text => dp(text, { size: RP.h1, bold: true, color: '0B4F94', before: 320, after: 120, line: 300, keepNext: true });
const mNote = text => dp(text, { size: RP.note, color: '4B5B73', line: 270, after: 50 });
const mCell = (text, o = {}) => ({ v: text, size: RP.body, ...o });
function mTable(header, rows, widths) {
  // 16pt 글자가 칸 위쪽에서 잘리지 않도록 줄 간격을 넉넉히 준 문단으로 채운다.
  const cell = (sp, i, extra = {}) => dCell(dLines(sp.v).map(t => mP(t || ' ', { line: 300, after: 0, bold: sp.bold, align: sp.align || 'left', color: sp.color, ...extra })), { width: widths[i], fill: sp.fill });
  const head = dRow(header.map((h, i) => cell({ v: h, bold: true, color: 'FFFFFF', fill: '0B4F94', align: 'center' }, i)), { header: true });
  const body = rows.map(r => dRow(r.map((c, i) => cell(c && typeof c === 'object' ? c : { v: c }, i))));
  return dTable([head, ...body]);
}
function monthlyReportBlocks(d) {
  const { now, before, ca } = d;
  const m = `${Number(d.month.slice(5, 7))}월`, pm = d.prevLabel.replace(/^.*년 /, '');
  const c = v => mCell(v, { align: 'center' });
  const cnt = (n, extra) => (n ? `${n}건${extra ? ` (${extra})` : ''}` : '없음');
  const tbmText = t => (t.sessions ? `${t.sessions}회 (서명률 ${t.signRate}%)` : '없음');
  const lvl = Object.fromEntries((now.riskOpinions.byLevel || []).map(x => [x.key, x.count]));
  const graded = ((now.proposals.official && now.proposals.official.grades) || []).filter(g => g.count);
  const out = [
    dp(`${d.label} 안전보건 월간 보고서`, { size: RP.title, bold: true, align: 'center', color: '0A2F5C', line: 320, before: 60, after: 100 }),
    dp(`${d.dateLabel}, ${d.orgLabel} ${d.author}`, { size: RP.sub, align: 'center', color: '4B5B73', after: 200, line: 300 }),
    mH(`1. ${m}은 어땠나요?`),
    dTable([dRow([dCell(dLines(d.conclusion).map(t => mP(t || ' ', { bold: true, after: 0 })), { fill: 'EAF2FB', width: 100 })])]),
    dSpace(160),
    mTable(['항목', m, pm], [
      [mCell('위험요인 의견', { bold: true }), c(cnt(now.riskOpinions.total, `조치 ${now.riskOpinions.resolved}건`)), c(cnt(before.riskOpinions.total, `조치 ${before.riskOpinions.resolved}건`))],
      [mCell('TBM', { bold: true }), c(tbmText(now.tbm)), c(tbmText(before.tbm))],
      [mCell('안전지킴이 활동보고서', { bold: true }), c(cnt(now.keeperLogs.total, `확인 ${now.keeperLogs.confirmed}건`)), c(cnt(before.keeperLogs.total, `확인 ${before.keeperLogs.confirmed}건`))],
      [mCell('개선제안', { bold: true }), c(cnt(now.proposals.total, `채택 ${now.proposals.adopted}건`)), c(cnt(before.proposals.total, `채택 ${before.proposals.adopted}건`))]
    ], [32, 34, 34]),
    ...(graded.length ? [mNote(`심사표로 심사를 마친 개선제안의 등급은 ${graded.map(g => `${g.key} ${g.count}건`).join(', ')}입니다.`)] : []),
    mH('2. 왜 하는 일인가요?'),
    mP('새 위험성평가 지침이 2026년 11월 4일부터 시행되었습니다. 최초평가 뒤 매월 근로자가 참여하는 평가를 하면 정기평가를 한 것으로 봅니다.'),
    mP('상시근로자 50명 이상 사업장은 2027년 1월 1일부터 위험성평가를 하지 않거나 근로자 참여, 결과 공유, 기록 보존을 지키지 않으면 과태료 대상입니다.'),
    mH('3. 상시평가는 어떻게 이행했나요?'),
    mTable(['기준', '포털 기록', '상태'], [
      ['매월 근로자 참여 평가', c(`의견 ${ca.monthly.count}건, ${ca.monthly.participants}명 참여`), c({ done: '평가 완료', partial: '평가 기록 필요', none: '기록 없음' }[ca.monthly.state])],
      ['매주 관리자 점검회의', c(`${ca.weekly.past}주 가운데 ${ca.weekly.done}주 실시`), c(ca.weekly.done >= ca.weekly.past && ca.weekly.past ? '모두 실시' : ca.weekly.done ? '일부 실시' : '기록 없음')],
      ['매 작업일 TBM', c(`${ca.daily.past}일 가운데 ${ca.daily.done}일 실시`), c(ca.daily.done >= ca.daily.past && ca.daily.past ? '모두 실시' : ca.daily.done ? '일부 실시' : '기록 없음')]
    ], [38, 36, 26]),
    mNote('포털에 남은 기록을 센 결과입니다. 이행 여부는 지침 원문과 함께 판단해 주세요.'),
    mH('4. 어떤 위험이 나왔나요?')
  ];
  const items = (now.keeperLogs.byItem || []).map(i => ({ label: i.label, n: i.warn + i.bad })).filter(i => i.n).sort((a, b) => b.n - a.n).slice(0, 3);
  if (now.riskOpinions.total) out.push(mP(`위험요인 의견의 위험 수준은 상 ${lvl.high || 0}건, 중 ${lvl.mid || 0}건, 하 ${lvl.low || 0}건입니다.`));
  if (items.length) out.push(mP(`안전지킴이 점검에서 주의나 불량이 많았던 항목은 ${items.map(i => `${i.label} ${i.n}건`).join(', ')}입니다.`));
  if (now.riskMatrix && now.riskMatrix.compared) out.push(mP(`개선 전후를 비교한 ${now.riskMatrix.compared}건의 평균 위험성은 ${now.riskMatrix.avgBefore}점에서 ${now.riskMatrix.avgAfter}점이 되었습니다.`));
  if (!now.riskOpinions.total && !items.length && !(now.riskMatrix && now.riskMatrix.compared)) out.push(mP(`${m}에 새로 등록된 위험요인이 없습니다. 현장 의견을 더 받을 필요가 있는지 확인해 주세요.`));
  out.push(mH('5. 무엇이 남았나요?'));
  const left = [];
  if (d.pending.risk.count) left.push(['위험요인 의견 조치', c(`${d.pending.risk.count}건`)]);
  if (d.pending.proposals.count) left.push(['개선제안 심사', c(`${d.pending.proposals.count}건`)]);
  if (d.pending.keeper.count) left.push(['안전지킴이 활동보고서 확인', c(`${d.pending.keeper.count}건`)]);
  for (const x of d.late.slice(0, 6)) left.push([x.title, mCell(x.ddayLabel, { align: 'center', bold: true, color: 'B3261E' })]);
  if (left.length) out.push(mTable(['남은 일', '건수 또는 기한'], left, [66, 34]));
  else out.push(mP('오늘 기준으로 남은 조치가 없습니다.'));
  if (left.length) out.push(mNote(`${d.dateLabel} 기준입니다.${d.late.length > 6 ? ` 지난 일정 ${d.late.length - 6}건은 포털의 안전보건 일정에서 확인할 수 있습니다.` : ''}`));
  out.push(mH('6. 다음에는 무엇을 하나요?'));
  if (d.upcoming.length) {
    out.push(mTable(['할 일', '예정일', '담당'], d.upcoming.slice(0, 8).map(x => [x.title, c(x.nextDueLabel), c(x.ownerName || '정하기')]), [52, 26, 22]));
    if (d.upcoming.length > 8) out.push(mNote(`이 밖에 ${d.upcoming.length - 8}건이 더 있습니다.`));
  } else out.push(mP(`${d.nextLabel}까지 예정된 안전보건 일정이 없습니다. 포털의 안전보건 일정에서 기본 항목을 불러올 수 있습니다.`));
  out.push(mH('7. 무엇을 결정해 주셔야 하나요?'));
  for (const t of dLines(d.request || '이번 달에는 결정이 필요한 사항이 없습니다.')) out.push(mP(t || ' '));
  out.push(dp('근거 자료', { size: RP.body, bold: true, before: 320, after: 80, line: 300, keepNext: true }));
  for (const x of ca.basis.sources) out.push(mNote(`${x.label}: ${x.url}`));
  out.push(mNote(`법령과 고시는 ${d.checkedLabel}에 확인했습니다. 제출 전에 원문을 다시 확인해 주세요.`));
  return out;
}
async function monthlyReportDocx(d) {
  return docxBuffer(monthlyReportBlocks(d), { title: `${d.label} 안전보건 월간 보고서`, footer: d.orgLabel, footerSize: RP.note });
}

module.exports = {
  dutyWorkbook, monthlyReportDocx,
  OFFICIAL_CHECKLIST, PROPOSAL_CRITERIA, PROPOSAL_TOTAL_MAX, PROPOSAL_GRADE_BANDS,
  KEEPER_RISK_LEVELS, KEEPER_MEASURES, keeperRiskLevelOf, DAILY_CHECK_LABELS,
  xlsxBuffer, docxBuffer,
  tbmDocx, tbmBulkDocx, proposalDocx, proposalBulkDocx, riskDocx, riskBulkDocx, keeperDocx, keeperBulkDocx,
  // 낱개 도우미 (인쇄용 데이터 가공 등에 재사용)
  dTitle, dSub, dH2, dp, dr, dNote, dSpace, dPageBreak, dGrid, dKv,
};
