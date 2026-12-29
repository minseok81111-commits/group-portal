/* ==========================================================
   시설보안 그룹 포털 — 서버 버전 데이터 계층
   기존 데모의 상수 데이터(POSTS·MEMBERS·GATES …)는 이제 서버 DB에서
   /api/bootstrap (fetch) 으로 받아 아래 전역 변수에 채웁니다.
   localStorage 는 테마·알림 읽음·안내 닫기 같은 "이 기기 화면 설정"에만 씁니다.
   ========================================================== */
let CFG = { site: "기흥 A캠퍼스", group: "휴먼TSS 시설보안그룹", user: null };

let MEMBERS = [];
let GATES = [];
let PATROL_ZONES = [];
let ACCESS_MIX = [];
let WEEK_PATROL = [];
let SCHEDULE = [];
let NOTIFS = [];
let POSTS = [];

let READS = {};          // post_id -> "MM/DD HH:MM" (서버 post_reads 에서 내려온 내 확인 기록)
let NOTICE_STATS = {};   // notice_id -> { read, total } (공지 읽음 N / 전체 M명)
let HANDOVERS = { items: [], zones: ["정문", "서문", "검색대", "주차장", "계단실·옥상", "기타"], shifts: ["주간", "야간", "교대"], zone: "all", loaded: false, loading: false, err: "", sending: false };
let ADMIN_FEEDBACKS = { items: [], summary: { total: 0, open: 0, done: 0 }, loaded: false, loading: false, err: "" };
let TBM = {            // 모바일 TBM (#/tbm) — 목록·상세·개설·자필 서명 패드·QR·현장 서명
  items: [], loaded: false, loading: false, err: "", isAdmin: false, pendingCount: 0,
  summary: null,
  zones: ["정문", "서문", "검색대", "주차장", "계단실·옥상", "기타"],
  detail: null, detailId: null, detailLoading: false, detailErr: "", detailStatus: 0,
  candidates: null, candidatesLoading: false, candidatesErr: "",
  inviteFilter: { team: "all", shift: "all", q: "" }, inviteSel: {},
  deptCollapsed: {}, deptInit: false,
  creating: false,
  allowGuest: true,      // 개설 화면 'QR · 링크 비로그인 서명 허용' 토글 (기본 켜짐)
  xp: { from: "", to: "", zone: "" },   // v34 문서 일괄 출력 기간·구역 필터
  hostPad: { canvas: null, ctx: null, hasInk: false, drawing: false, lastX: 0, lastY: 0, cssW: 0, cssH: 0 },
  qrModal: null,         // { id, code, title } — QR 모달 상태
  pad: { canvas: null, ctx: null, hasInk: false, drawing: false, lastX: 0, lastY: 0, cssW: 0, cssH: 0 },
  guest: {               // 비로그인 현장 서명 (#/tbm/sign/:code) 상태
    code: "", state: "", data: null, guestCount: 0, err: "", errCode: "", errStatus: 0,
    signed: null, submitting: false, form: { teamName: "", empNo: "", name: "" },
    pad: { canvas: null, ctx: null, hasInk: false, drawing: false, lastX: 0, lastY: 0, cssW: 0, cssH: 0 }
  }
};
let ORG = {            // 조직도 (#/about/org) — 부서 트리 · 이름 목록 · 검색
  loaded: false, loading: false, err: "", data: null,
  tab: "dept", q: "", collapsed: {}, init: false
};
let REPORT = {         // 보고서 · 통계 (#/reports) — 기간별 실제 DB 집계 (week | month | 30d)
  range: "month", data: null, loaded: false, loading: false, err: "", seq: 0, loadedAt: 0
};
let SAFETY = {         // 안전자료실 (#/safety) — 분류 필터 · 실시간 키워드 검색 (자료는 /api/bootstrap posts kind=safety)
  cat: "", q: ""
};
let WORK = null;       // 홈 4대 실무 실시간 건수 (/api/bootstrap work · /api/work-summary)

/* ============================================================
   v33 공식 회사 양식 2종 — 화면용 상수(서버 server.js 와 같은 내용)
   1) 위험요인 조사(사업장 순회점검) 21문항: 화면에는 짧은 text + 작은 caption,
      인쇄/CSV에는 공식 원문(official)을 쓴다. 번호 1~21 은 그대로 유지.
   2) 산안위 개선제안 등급 심사표: 6개 항목(총 120점) · 5단계 · 가/나/다/라 등급.
   ============================================================ */
const RISK_CHECKLIST_GROUPS = [
  { key: "env", no: "1", title: "작업환경·위치", range: "1–4" },
  { key: "equip", no: "2", title: "고소·장비·끼임", range: "5–9" },
  { key: "chem", no: "3", title: "화학·전기·낙하", range: "10–16" },
  { key: "people", no: "4", title: "인적·보호구·비상대응", range: "17–21" }
];
const RISK_CHECKLIST = [
  { no: 1, group: "env", text: "업무 위치·프로세스가 위험을 만드는가?", caption: "", official: "업무 위치나 프로세스가 위험을 만드는가?" },
  { no: 2, group: "env", text: "접근에 적절한 보행로·통행로가 있는가?", caption: "", official: "업무 지역에 접근할 적절한 보행로 및 통행로가 있는가?" },
  { no: 3, group: "env", text: "고온에 노출되는가?", caption: "기후, 장비 열기 등", official: "근무자가 고온에 노출되는가? (기후, 장비 열기 등)" },
  { no: 4, group: "env", text: "업무 환경이 위험을 만드는가?", caption: "고온, 한랭, 바람, 분진", official: "업무 환경(고온, 한랭, 바람, 분진)이 위험을 만드는가?" },
  { no: 5, group: "equip", text: "안전난간 없는 고소 작업인가?", caption: "사다리, 작업 발판, 지붕 등", official: "적절한 안전난간이 설치되지 않은 고소(사다리, 작업 발판, 지붕 등) 작업인가?" },
  { no: 6, group: "equip", text: "업무 도구·장비가 위험을 만드는가?", caption: "", official: "업무 도구 및 장비가 위험을 만드는가?" },
  { no: 7, group: "equip", text: "과도한 소음·진동이 있는가?", caption: "업무 환경과 사용하는 장비에서", official: "업무 환경과 사용하는 장비에서 과도한 소음 및 진동이 있는가?" },
  { no: 8, group: "equip", text: "복장·신체가 장비·차량에 끼이거나 감길 수 있는가?", caption: "", official: "복장이나 신체 일부가 장비, 차량 등에 끼이거나 감길 수 있는가?" },
  { no: 9, group: "equip", text: "업무 도구·장비가 이 업무에 적절한가?", caption: "", official: "업무 도구 및 장비가 해당 업무에 적절한가?" },
  { no: 10, group: "chem", text: "화학물질이 사용되거나 노출되고 있는가?", caption: "", official: "화학물질이 사용되거나 화학물질에 노출되고 있는가?" },
  { no: 11, group: "chem", text: "화학물질·독성가스에 접촉될 수 있는가?", caption: "", official: "근무자가 화학물질 또는 독성가스에 접촉될 수 있는가?" },
  { no: 12, group: "chem", text: "화학물질이 대기 중으로 누출되고 있는가?", caption: "", official: "업무 장소에 있는 화학물질이 대기 중으로 누출되고 있는가?" },
  { no: 13, group: "chem", text: "전기적 위험에 노출되는가?", caption: "감전, 스파크", official: "근무자가 전기적 위험(감전, 스파크)에 노출되는가?" },
  { no: 14, group: "chem", text: "업무 지역에 추락 위험이 있는가?", caption: "모든 예상 가능한 추락", official: "업무 지역에 추락 위험이 있는가? (모든 예상 가능한 추락)" },
  { no: 15, group: "chem", text: "압력·스팀·낙하물 등 위험요인에 노출되는가?", caption: "", official: "근무자가 압력, 스팀 또는 낙하물과 같은 위험요인에 노출되는가?" },
  { no: 16, group: "chem", text: "장비가 자동으로 가동·정지되는가?", caption: "", official: "장비가 자동으로 가동 및 정지되는가?" },
  { no: 17, group: "people", text: "이 작업을 수행하기에 적절한가?", caption: "지식, 경험, 훈련, 적합성, 피로 문제 등", official: "근무자는 해당 작업을 수행하기에 적절한가? (지식, 경험, 훈련, 적합성, 피로 문제 등)" },
  { no: 18, group: "people", text: "재료를 올리고·운반하고·밀고·당기는 작업에 상해 위험이 있는가?", caption: "문서 수발, 시표 폐기, 소각 이동 등", official: "재료를 올리거나, 운반하거나, 밀거나 또는 당기는 작업에서 상해의 위험이 있는가? (문서 수발, 시표 폐기, 소각 이동 등등)" },
  { no: 19, group: "people", text: "업무에 적절한 개인 보호구를 사용하는가?", caption: "", official: "해당 업무에 적절한 개인 보호구를 사용하는가?" },
  { no: 20, group: "people", text: "사용 장비에 비상 장치가 설치되어 있는가?", caption: "에너지 차단, 내용물 제거, 가스 제거, 지역 격리, 멈춤 등", official: "사용 장비의 비상 장치가 설치되어 있는가? (에너지 차단, 내용물 제거, 가스 제거, 지역 격리, 멈춤 등)" },
  { no: 21, group: "people", text: "비상 조치계획이 있고, 근무자가 잘 알고 있는가?", caption: "", official: "비상 조치계획이 있고 근무자는 그 것을 잘 알고 있는가?" }
];
const RISK_SEVERITY_LABEL = { high: "상", mid: "중", low: "하" };

const PROPOSAL_CRITERIA_FALLBACK = [
  { key: "validity", label: "타당성", max: 15, presets: [15, null, 8, null, 0], levels: ["매우 높음", "다소 높음", "보통", "일부 있음", "가능성 없음"], question: "발생 가능한 위험·위생·관리 Risk 인가?", caption: "" },
  { key: "creativity", label: "창의성", max: 20, presets: [20, null, 10, null, 0], levels: ["매우 우수", "우수", "보통", "일부 참고", "일부 모방"], question: "발굴되지 않은 위험·위생·관리 Risk 인가? 대책·제안이 참신한가?", caption: "" },
  { key: "efficiency", label: "효율성", max: 25, presets: [25, null, 13, null, 0], levels: ["매우 우수", "우수", "보통", "미흡", "매우 미흡"], question: "인력·시간·비용 등 투입 대비 효과적인 제안인가?", caption: "" },
  { key: "contribution", label: "기여도", max: 25, presets: [25, null, 13, null, 0], levels: ["매우 우수", "우수", "보통", "미흡", "매우 미흡"], question: "사망·질병 억제, 위험개선, 시·공간·비용 절감 등 목표를 달성할 수 있는가?", caption: "" },
  { key: "continuity", label: "지속성", max: 20, presets: [20, null, 10, null, 0], levels: ["매우 우수", "우수", "보통", "미흡", "매우 미흡"], question: "개선 후 장기간에 걸쳐 지속 관리할 수 있는가?", caption: "환경 변화 시 실효성 고려" },
  { key: "effort", label: "노력 정도", max: 15, presets: [15, null, 8, null, 0], levels: ["매우 우수", "우수", "보통", "미흡", "매우 미흡"], question: "제안서의 완성도·분석·기간 등 제안자의 노력 정도는 어떠한가?", caption: "" }
];
const PROPOSAL_GRADE_BANDS_FALLBACK = [
  { key: "가", label: "가 등급", range: "101점 이상", desc: "전사/일부 확대 검토", action: "본사 안전보건그룹 검토" },
  { key: "나", label: "나 등급", range: "86~100점", desc: "사업팀 내 확대 검토", action: "사업팀 검토" },
  { key: "다", label: "다 등급", range: "71~85점", desc: "그룹 내 적용", action: "" },
  { key: "라", label: "라 등급", range: "70점 이하", desc: "단순 조치", action: "" }
];
const PROPOSAL_SCOPES_FALLBACK = ["전 그룹", "일부 그룹", "사업팀 내", "해당 그룹", "해당 없음"];
const PROPOSAL_GRADE_NOTES_FALLBACK = [
  "'전 그룹, 일부 그룹' 확대 적용 시 '대표이사 시상' 대상 반영(연말 시상)",
  "안전보건그룹, 사업팀의 적용범위 검토에 따라 등급 조정 가능"
];
const PROPOSAL_REVIEW_RULE_FALLBACK = "심사위원이 해당 파트, 팀 소속 부서장/동료인 경우는 심사 제외";
const PROPOSAL_TOTAL_MAX_FALLBACK = 120;
let PROPOSALS = {      // 산안위 개선제안 등급 심사 (#/proposals)
  items: [], summary: null, statuses: [], categories: [], grades: ["S", "A", "B", "C", "보류"],
  loaded: false, loading: false, err: "", statusFilter: "all", q: "",
  detail: null, detailId: null, detailLoading: false, detailErr: "", detailStatus: 0, reviewing: false,
  // v33 위원회 심사표(120점) · 최종 심사표
  criteria: [], gradeBands: [], scopes: [], reviewRule: "", gradeNotes: [], totalMax: 120,
  detailReviews: [], detailAggregate: null, saving: false,
  xp: { from: "", to: "" }, sel: {},   // v34 문서 일괄 출력·선택 인쇄
  committee: { editingId: null, reviewerName: "", reviewDate: "", excluded: false, excludedReason: "", memo: "", scores: {}, levels: {} },
  finalForm: { chairName: "", finalDate: "", appliedScope: "", reviewOpinion: "", adjustedGrade: "" }
};
let RISK = {           // 위험성평가 근로자 의견청취 (#/risk-voice)
  xp: { from: "", to: "", zone: "" },   // v34 문서 일괄 출력 기간·구역
  items: [], summary: null, statuses: [], levels: [],
  loaded: false, loading: false, err: "", statusFilter: "all", q: "",
  detail: null, patrol: null, detailId: null, detailLoading: false, detailErr: "", detailStatus: 0, saving: false,
  form: { level: "mid", date: "", org: "", worker: "", place: "", placeAuto: "" },
  checklist: {},        // { [no 1..21]: { answer: "ok"|"bad", problem: "", severity: "" } }
  openGroups: { env: true, equip: false, chem: false, people: false },
  showErrors: false,
  pad: { canvas: null, ctx: null, hasInk: false, drawing: false, lastX: 0, lastY: 0, cssW: 0, cssH: 0 }
};
let KEEPER = {         // 안전지킴이 활동 보고서 (#/keeper)
  xp: { from: "", to: "", zone: "" },   // v34 문서 일괄 출력 기간·구역
  items: [], summary: null, statuses: [], itemsMeta: [], states: [],
  loaded: false, loading: false, err: "", statusFilter: "all", dateFilter: "", q: "",
  detail: null, detailId: null, detailLoading: false, detailErr: "", detailStatus: 0, saving: false,
  form: { items: { ppe: "ok", equip: "ok", floor: "ok", fire: "ok", exit: "ok", thermal: "ok" } },
  pad: { canvas: null, ctx: null, hasInk: false, drawing: false, lastX: 0, lastY: 0, cssW: 0, cssH: 0 }
};
let AUTH = { user: null }; // 로그인한 사용자 (서버 /api/me)
let SHIFT_CACHE = {};    // week -> { week, start, end, hasData, days, members, counts }
let PATROL = { total: 0, done: 0, pct: 0, zones: [] };
let LIVE = { items: [], lastId: 0, fullAt: 0, loading: false, sending: false, timer: null, loaded: false }; // 실시간 현장 톡
let ISSUES = [];          // 이슈·조치 (미조치 open / 조치 중 doing / 조치 완료 done)
let INSPECTIONS = [];     // 순회점검·조치사진 피드
let ISSUE_FILTER = "all"; // 이슈 상태 필터
let ADMIN_USERS = {       // 관리자 계정·직원 관리 화면 상태
  items: [], summary: { total: 0, active: 0, inactive: 0, mustChange: 0, admins: 0, teams: [] },
  total: 0, filtered: 0, loaded: false, loading: false, err: "",
  q: "", team: "", filter: "all", limit: 80, importRes: null, editId: null
};

const ROLE_LABEL = { user: "일반", admin: "관리자", superadmin: "최고관리자" };
const ROLE_TONE = { user: "neutral", admin: "info", superadmin: "warn" };
const MAX_UPLOAD_MB = 10;

function applyBootstrap(d) {
  if (!d) return;
  if (d.user) AUTH.user = d.user;
  CFG.user = AUTH.user ? {
    id: AUTH.user.loginId, name: AUTH.user.name, role: AUTH.user.position,
    sabun: AUTH.user.sabun, mid: AUTH.user.memberId
  } : null;
  READS = d.reads || {};
  NOTICE_STATS = d.noticeStats || {};
  TBM.pendingCount = Number(d.tbmPending || 0);
  if (d.work) WORK = d.work;
  POSTS = d.posts || [];
  MEMBERS = d.members || [];
  GATES = d.gates || [];
  PATROL = d.patrol || { total: 0, done: 0, pct: 0, zones: [] };
  PATROL_ZONES = (d.patrol && d.patrol.zones) || [];
  ACCESS_MIX = d.accessMix || [];
  WEEK_PATROL = d.weekPatrol || [];
  SCHEDULE = d.schedule || [];
  NOTIFS = d.notifs || [];
  ISSUES = d.issues || [];
  INSPECTIONS = d.patrolInspections || [];
  if (d.shifts) SHIFT_CACHE[d.shifts.week] = d.shifts;
  if (d.config) { CFG.site = d.config.site || CFG.site; CFG.group = d.config.group || CFG.group; }
  if (d.inbox) applyInboxBrief(d.inbox);
}
