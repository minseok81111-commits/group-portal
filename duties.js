'use strict';
/* ============================================================================
   duties.js — 안전보건 일정(#/duties)의 주기 계산과 기본 항목
   - 날짜 계산은 모두 'YYYY-MM-DD' 문자열(한국 날짜)만 받는 순수 함수다. DB·시각을 읽지 않는다.
   - 기본 항목(DUTY_TEMPLATES)은 관리자가 '기본 항목 불러오기'를 눌렀을 때만 저장된다.
     저장한 뒤에는 화면에서 자유롭게 고치거나 지울 수 있고, 다시 불러와도 이미 있는 항목은 건드리지 않는다.
   - 근거는 2026-12-29 에 고용노동부·국가법령정보센터 자료로 확인한 내용이다.
     법령은 바뀔 수 있으므로 화면에 원문 주소와 확인 날짜를 함께 보여 준다.
   ========================================================================== */

const BASIS_CHECKED_AT = '2026-12-29';

const DUTY_CYCLES = [
  { key: 'weekly', label: '매주' },
  { key: 'monthly', label: '매월' },
  { key: 'quarterly', label: '분기마다' },
  { key: 'half', label: '반기마다' },
  { key: 'yearly', label: '매년' },
  { key: 'biennial', label: '2년마다' },
  { key: 'once', label: '한 번만' }
];
const DUTY_CYCLE_KEYS = DUTY_CYCLES.map(c => c.key);
const DUTY_CYCLE_LABEL = Object.fromEntries(DUTY_CYCLES.map(c => [c.key, c.label]));
const CYCLE_MONTHS = { monthly: 1, quarterly: 3, half: 6, yearly: 12, biennial: 24 };

const DUTY_CATEGORIES = ['위험성평가', '산업안전보건위원회', '안전보건교육', '건강진단', '중대재해 예방', '도급 안전', '계절 대비', '기타'];

/* ---------------------------------------------------------------- 날짜 계산 */
const pad2 = n => String(n).padStart(2, '0');
const parts = s => s.split('-').map(Number);
const lastDayOf = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();       // m = 1~12
const fmt = (y, m, d) => `${y}-${pad2(m)}-${pad2(d)}`;
function addDays(dateStr, n) {
  const [y, m, d] = parts(dateStr);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}
// 말일은 말일로 이어 간다(1/31 → 2/28 → 3/31).
function addMonths(dateStr, n) {
  const [y, m, d] = parts(dateStr);
  const wasLast = d === lastDayOf(y, m);
  const idx = y * 12 + (m - 1) + n;
  const ny = Math.floor(idx / 12), nm = idx % 12 + 1;
  const last = lastDayOf(ny, nm);
  return fmt(ny, nm, wasLast ? last : Math.min(d, last));
}
function diffDays(from, to) {
  const a = parts(from), b = parts(to);
  return Math.round((Date.UTC(b[0], b[1] - 1, b[2]) - Date.UTC(a[0], a[1] - 1, a[2])) / 86400000);
}
const dowOf = s => { const [y, m, d] = parts(s); return new Date(Date.UTC(y, m - 1, d)).getUTCDay(); }; // 0=일

function stepDue(due, cycle) {
  if (cycle === 'weekly') return addDays(due, 7);
  if (CYCLE_MONTHS[cycle]) return addMonths(due, CYCLE_MONTHS[cycle]);
  return '';
}
/* 완료를 남겼을 때의 다음 예정일.
   한 주기 뒤로 옮기되, 여러 번 밀려 그날보다도 이르면 지난 주기는 건너뛰고 한 날 이후의 첫 예정일로 맞춘다. */
function nextDueAfter(due, cycle, doneDate) {
  if (cycle === 'once') return '';
  let next = stepDue(due || doneDate, cycle);
  for (let i = 0; next && next < doneDate && i < 600; i++) next = stepDue(next, cycle);
  return next;
}

/* 완료 기록이 이번 예정일을 채우는지 판단한다.
   한 주기 전 예정일이거나 그보다 이른 날에 한 일이면 지난 기간의 기록으로만 남기고, 예정일은 그대로 둔다.
   (예: 1월 31일이 예정일인 매월 항목에 12월 29일 실시 기록을 남기면 1월분은 여전히 남는다) */
function completionOf(due, cycle, doneDate) {
  if (!due) return { covers: false, nextDue: '' };
  if (cycle === 'once') return { covers: true, nextDue: '' };
  const prev = cycle === 'weekly' ? addDays(due, -7) : addMonths(due, -(CYCLE_MONTHS[cycle] || 12));
  if (doneDate <= prev) return { covers: false, nextDue: due };
  return { covers: true, nextDue: nextDueAfter(due, cycle, doneDate) };
}
/* 예정일이 '곧'으로 바뀌는 때 — 주기가 짧은 일은 가까워졌을 때만 알린다(매주 항목이 늘 떠 있지 않게). */
const SOON_DAYS = { weekly: 2, monthly: 7, quarterly: 14, half: 30, yearly: 30, biennial: 30, once: 7 };
const SOON_MAX_DAYS = 30;
// 상태: late(지남) · soon(곧) · ok(여유) · done(끝난 1회성) · off(쓰지 않음)
function dutyState(duty, today) {
  if (!duty.active) return { state: 'off', daysLeft: null };
  if (!duty.nextDue) return { state: 'done', daysLeft: null };
  const left = diffDays(today, duty.nextDue);
  return { state: left < 0 ? 'late' : left <= (SOON_DAYS[duty.cycle] ?? 7) ? 'soon' : 'ok', daysLeft: left };
}

/* 기본 항목을 처음 불러올 때의 예정일 — 이번 주기의 끝. 며칠 남지 않았으면 다음 주기부터 시작한다. */
function firstDue(tpl, today) {
  const [y, m] = parts(today);
  if (tpl.dueOn) {                                    // 'MM-DD' 로 정해진 계절 항목
    const [mm, dd] = tpl.dueOn.split('-').map(Number);
    const cand = fmt(y, mm, dd);
    return cand >= today ? cand : fmt(y + 1, mm, dd);
  }
  if (tpl.cycle === 'weekly') {                       // 이번 주 금요일(주말이면 다음 주)
    const add = (5 - dowOf(today) + 7) % 7;
    return addDays(today, add);
  }
  const span = { monthly: 1, quarterly: 3, half: 6, yearly: 12, biennial: 12 }[tpl.cycle] || 1;
  const minLeft = { monthly: 7, quarterly: 14, half: 30, yearly: 60, biennial: 60 }[tpl.cycle] || 0;
  const endMonth = Math.ceil(m / span) * span;
  const end = fmt(y, endMonth, lastDayOf(y, endMonth));
  return diffDays(today, end) >= minLeft ? end : addMonths(end, span);
}

/* ------------------------------------------------------- 월(상시평가) 달력 계산 */
function monthRange(month) {
  const [y, m] = month.split('-').map(Number);
  const last = lastDayOf(y, m);
  const days = [];
  for (let d = 1; d <= last; d++) days.push(fmt(y, m, d));
  return { from: days[0], to: days[last - 1], days };
}
// 월~일 한 주. 목요일이 들어 있는 달의 주로 센다(달이 바뀌는 주를 두 번 세지 않는다).
function weeksOfMonth(month) {
  const { from, to } = monthRange(month);
  const out = [];
  let mon = addDays(from, -((dowOf(from) + 6) % 7));
  while (mon <= to) {
    const thu = addDays(mon, 3);
    if (thu.slice(0, 7) === month) out.push({ from: mon, to: addDays(mon, 6) });
    mon = addDays(mon, 7);
  }
  return out;
}

/* ------------------------------------------------------------------ 기본 항목 */
const LAW = 'https://www.law.go.kr';
const RISK_RULE = '「사업장 위험성평가에 관한 지침」(고용노동부고시 제2026-73호, 2026. 11. 4. 시행)';
const RISK_RULE_URL = `${LAW}/행정규칙/사업장위험성평가에관한지침`;

const DUTY_TEMPLATES = [
  {
    key: 'risk_monthly', category: '위험성평가', cycle: 'monthly',
    title: '근로자 참여 위험성평가 (상시평가)',
    basis: `${RISK_RULE} 제16조제1항제1호`, url: RISK_RULE_URL,
    note: '최초평가 뒤 매월 1회 이상 근로자가 참여하는 평가를 하면 정기평가를 한 것으로 봅니다. 포털의 의견청취 기록이 참여 근거가 됩니다.'
  },
  {
    key: 'risk_weekly', category: '위험성평가', cycle: 'weekly',
    title: '주간 안전점검회의 (상시평가)',
    basis: `${RISK_RULE} 제16조`, url: RISK_RULE_URL,
    note: '관리자가 모여 평가 결과와 개선 상황을 확인하고 공유합니다. 매 작업일 TBM으로 근로자에게 전합니다.'
  },
  {
    key: 'risk_regular', category: '위험성평가', cycle: 'yearly',
    title: '위험성평가 정기평가',
    basis: `${RISK_RULE} 제14조`, url: RISK_RULE_URL,
    note: '매년 1회 이상 합니다. 상시평가(제16조)를 빠짐없이 이행했다면 정기평가를 한 것으로 봅니다.'
  },
  {
    key: 'risk_record', category: '위험성평가', cycle: 'yearly',
    title: '위험성평가 기록 3년 보존 점검',
    basis: '산업안전보건법 제36조제5항, 같은 법 시행규칙 제37조의4', url: `${LAW}/법령/산업안전보건법/제36조`,
    note: '평가 결과와 조치 기록을 3년간 보존합니다. 운영 현황 화면의 전체 백업을 함께 받아 두면 좋습니다.'
  },
  {
    key: 'oshc', category: '산업안전보건위원회', cycle: 'quarterly',
    title: '산업안전보건위원회 정기회의',
    basis: '산업안전보건법 제24조, 같은 법 시행령 제34조·제37조·별표 9', url: `${LAW}/법령/산업안전보건법시행령/제37조`,
    note: '분기마다 정기회의를 열고 회의록을 남깁니다. 사업지원 서비스업은 상시근로자 300명 이상이면 대상입니다.'
  },
  {
    key: 'sapa_half', category: '중대재해 예방', cycle: 'half',
    title: '안전보건 확보의무 이행 점검',
    basis: '중대재해 처벌 등에 관한 법률 시행령 제4조·제5조', url: `${LAW}/법령/중대재해처벌등에관한법률시행령/제4조`,
    note: '상반기(1~6월)와 하반기(7~12월)에 각각 1회 이상 점검하고, 필요한 조치와 결과를 남깁니다.'
  },
  {
    key: 'edu_regular', category: '안전보건교육', cycle: 'half', checkNeeded: true,
    title: '근로자 정기 안전보건교육',
    basis: '산업안전보건법 제29조, 같은 법 시행규칙 별표 4', url: `${LAW}/법령/산업안전보건법/제29조`,
    note: '사무직은 매반기 6시간 이상, 그 밖의 근로자는 매반기 12시간 이상입니다. 시행령 별표 1에 일부 적용이 제외되는 업종이 있으니 우리 업종 코드로 확인해 주세요.'
  },
  {
    key: 'edu_supervisor', category: '안전보건교육', cycle: 'yearly', checkNeeded: true,
    title: '관리감독자 정기교육',
    basis: '산업안전보건법 제29조, 같은 법 시행규칙 별표 4', url: `${LAW}/법령/산업안전보건법/제29조`,
    note: '연간 16시간 이상입니다. 시행령 별표 1에 일부 적용이 제외되는 업종이 있으니 우리 업종 코드로 확인해 주세요.'
  },
  {
    key: 'health_field', category: '건강진단', cycle: 'yearly',
    title: '일반건강진단 (현장 근무자)',
    basis: '산업안전보건법 제129조, 같은 법 시행규칙 제197조', url: `${LAW}/법령/산업안전보건법시행규칙/제197조`,
    note: '사무직이 아닌 근로자는 1년에 1회 이상 합니다.'
  },
  {
    key: 'health_office', category: '건강진단', cycle: 'biennial',
    title: '일반건강진단 (사무직)',
    basis: '산업안전보건법 제129조, 같은 법 시행규칙 제197조', url: `${LAW}/법령/산업안전보건법시행규칙/제197조`,
    note: '사무직은 2년에 1회 이상 합니다.'
  },
  {
    key: 'health_night', category: '건강진단', cycle: 'yearly',
    title: '야간작업 특수건강진단',
    basis: '산업안전보건법 제130조, 같은 법 시행규칙 별표 22·별표 23', url: `${LAW}/법령/산업안전보건법/제130조`,
    note: '6개월 동안 밤 12시~오전 5시를 포함한 계속 8시간 작업이 월평균 4회 이상이거나, 오후 10시~오전 6시 작업이 월평균 60시간 이상이면 대상입니다. 배치 후 6개월 이내에 처음 받고 이후 12개월마다 받습니다.'
  },
  {
    key: 'contract_council', category: '도급 안전', cycle: 'monthly', checkNeeded: true,
    title: '도급 안전보건 협의체 회의',
    basis: '산업안전보건법 제64조, 같은 법 시행규칙 제79조', url: `${LAW}/법령/산업안전보건법시행규칙/제79조`,
    note: '도급인이 매월 1회 이상 여는 회의입니다. 수급인이라면 참석과 회의 결과 전달을 기록해 주세요.'
  },
  {
    key: 'contract_patrol', category: '도급 안전', cycle: 'weekly', checkNeeded: true,
    title: '도급 사업장 순회점검',
    basis: '산업안전보건법 제64조, 같은 법 시행규칙 제80조', url: `${LAW}/법령/산업안전보건법시행규칙/제80조`,
    note: '도급인 의무입니다. 건설업·제조업 등은 2일에 1회 이상, 그 밖의 사업은 1주일에 1회 이상입니다. 우리 계약에서 누가 맡는지 확인해 주세요.'
  },
  {
    key: 'contract_joint', category: '도급 안전', cycle: 'quarterly', checkNeeded: true,
    title: '도급 합동 안전보건점검',
    basis: '산업안전보건법 제64조, 같은 법 시행규칙 제82조', url: `${LAW}/법령/산업안전보건법시행규칙/제82조`,
    note: '도급인과 수급인이 함께 점검합니다. 건설업·선박 건조업은 2개월에 1회 이상, 그 밖의 사업은 분기에 1회 이상입니다.'
  },
  {
    key: 'season_cold', category: '계절 대비', cycle: 'yearly', dueOn: '11-15',
    title: '한파 대비 한랭질환 예방 점검',
    basis: '고용노동부 한파 대비 대책(2026. 11. 15.~2027. 3. 15.)', url: 'https://www.moel.go.kr/news/enews/report/enewsView.do?news_seq=20249',
    note: '따뜻한 옷, 따뜻한 쉼터, 따뜻한 물, 작업시간대 조정, 119 신고의 5대 기본수칙을 점검합니다.'
  },
  {
    key: 'season_heat', category: '계절 대비', cycle: 'yearly', dueOn: '05-31',
    title: '폭염 대비 온열질환 예방 점검',
    basis: '산업안전보건기준에 관한 규칙(폭염 작업 보건조치)', url: 'https://www.korea.kr/news/policyNewsView.do?newsId=148946031',
    note: '체감온도 31도 이상에서 2시간 이상 작업하면 냉방·통풍, 작업시간 조정, 휴식 가운데 필요한 조치를 합니다. 33도 이상이면 2시간마다 20분 이상 쉽니다.'
  }
];

// 상시평가 현황 화면에 함께 보여 주는 기준과 원문 주소
const CONTINUOUS_BASIS = {
  checkedAt: BASIS_CHECKED_AT,
  rule: RISK_RULE,
  penaltyFrom: '2027-01-01',
  sources: [
    { label: '사업장 위험성평가에 관한 지침 원문', url: RISK_RULE_URL },
    { label: '고용노동부 고시 전부개정 안내', url: 'https://www.moel.go.kr/info/lawinfo/instruction/view.do?bbs_seq=20261100126' },
    { label: '위험성평가 과태료 시행 안내', url: 'https://www.moel.go.kr/news/enews/report/enewsView.do?news_seq=18908' }
  ]
};

module.exports = {
  BASIS_CHECKED_AT, DUTY_CYCLES, DUTY_CYCLE_KEYS, DUTY_CYCLE_LABEL, DUTY_CATEGORIES, DUTY_TEMPLATES, CONTINUOUS_BASIS,
  SOON_MAX_DAYS, addDays, addMonths, diffDays, nextDueAfter, completionOf, dutyState, firstDue, monthRange, weeksOfMonth
};
