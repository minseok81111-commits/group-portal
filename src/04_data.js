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
let PROPOSALS = {      // 산안위 개선제안 등급 심사 (#/proposals)
  items: [], summary: null, statuses: [], categories: [], grades: ["S", "A", "B", "C", "보류"],
  loaded: false, loading: false, err: "", statusFilter: "all", q: "",
  detail: null, detailId: null, detailLoading: false, detailErr: "", detailStatus: 0, reviewing: false
};
let RISK = {           // 위험성평가 근로자 의견청취 (#/risk-voice)
  items: [], summary: null, statuses: [], levels: [],
  loaded: false, loading: false, err: "", statusFilter: "all", q: "",
  detail: null, patrol: null, detailId: null, detailLoading: false, detailErr: "", detailStatus: 0, saving: false,
  form: { level: "mid" },
  pad: { canvas: null, ctx: null, hasInk: false, drawing: false, lastX: 0, lastY: 0, cssW: 0, cssH: 0 }
};
let KEEPER = {         // 안전지킴이 활동일지 (#/keeper)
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
let ISSUES = [];          // 이슈·조치 (미조치 open / 조치중 doing / 조치완료 done)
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
}
