'use strict';
/* ============================================================================
   org.js — 트리형 조직도 (#/about/org) 데이터 만들기

   - 사내 그룹웨어 조직도 사진의 HS2사업팀 기본 부서 골격(ORG_SKELETON)을 뼈대로 두고,
     활성 계정의 소속(team)/파트(part)를 부서 경로로 바꿔 트리에 합친다.
   - 부서 경로는 `HS2사업팀 > 나노2그룹 > 화성1팀 > 화성1_A1` 처럼 `>` 로 구분한 경로를
     그대로 받거나, 기존 계정처럼 team / part 가 나뉘어 있어도 자연스럽게 붙인다.
       · team='화성1팀', part='A1'            → HS2사업팀 > 나노2그룹 > 화성1팀 > 화성1_A1
       · team='화성1팀', part='화성1_A1'      → HS2사업팀 > 나노2그룹 > 화성1팀 > 화성1_A1
       · team='기흥1팀', part='A1'            → 기흥1팀 > 기흥1_A1 (골격에 없는 부서는 새로 만든다)
       · team='HS2사업팀 > 나노2그룹 > 화성1팀' → 그대로 경로
   - 부서별 인원수(count)는 하위 부서 인원까지 합한 값(사진의 파란 숫자와 같은 방식).
   - 비밀번호 해시 등 민감 필드는 절대 넣지 않는다.
   ========================================================================== */

/* 사진(사내 그룹웨어 조직도)의 기본 부서 골격 — 계정이 없어도 인원 0 으로 보인다. */
const ORG_SKELETON = [
  { name: '대표이사' },
  { name: 'HS1사업팀' },
  {
    name: 'HS2사업팀', children: [
      { name: '나노1그룹' },
      {
        name: '나노2그룹', children: [
          {
            name: '화성1팀', children: ['화성1_A1', '화성1_A2', '화성1_B1', '화성1_B2', '화성1_C1', '화성1_C2', '화성1_D1']
              .map(name => ({ name }))
          },
          { name: '화성2팀' },
          { name: '화성3팀' }
        ]
      },
      { name: '나노3그룹' },
      { name: '미래기술그룹' },
      { name: '2지원그룹' }
    ]
  },
  { name: 'HS3사업팀' },
  { name: 'HS4사업팀' },
  { name: '휴먼티에스에스 노동조합' }
];

const UNASSIGNED_NAME = '소속 미지정';

/* 골격 노드 이름 → 골격 안의 전체 경로 (예: '화성1팀' → ['HS2사업팀','나노2그룹','화성1팀']) */
const SKELETON_INDEX = (() => {
  const map = new Map();
  (function walk(nodes, prefix) {
    for (const n of nodes) {
      const path = [...prefix, n.name];
      if (!map.has(n.name)) map.set(n.name, path);
      if (n.children) walk(n.children, path);
    }
  })(ORG_SKELETON, []);
  return map;
})();

/* `>` 구분 부서 경로 → 구간 배열 */
function splitPath(team) {
  return String(team == null ? '' : team)
    .replace(/\s*>\s*/g, '>')
    .split('>')
    .map(s => s.replace(/\s+/g, ' ').trim())
    .filter(Boolean);
}

/* 저장용 부서 경로 문자열 정리: `HS2사업팀>나노2그룹` → `HS2사업팀 > 나노2그룹` */
function normalizeTeamInput(team) {
  return splitPath(team).join(' > ').slice(0, 120);
}

/* 재직 상태 표시값 정리 — '' 는 재직(배지 없음), '휴직' 등은 그대로 배지로 보인다. */
function normalizeEmpStatus(v) {
  const s = String(v == null ? '' : v).replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 20);
  if (!s) return '';
  if (/^(재직|재직중|재직 중|active|정상|없음|-)$/i.test(s)) return '';
  return s;
}

/* 팀 이름 아래에 붙일 파트 노드 이름 — 사진처럼 '화성1팀' + 'A1' → '화성1_A1' */
function partNodeName(teamSeg, part) {
  const last = String(teamSeg || '').trim();
  const base = last.replace(/팀$/, '');
  const p = String(part || '').replace(/\s+/g, ' ').trim();
  if (!p) return '';
  if (p === last || p === base) return '';
  if (p.startsWith(base + '_') || p.startsWith(last + '_')) return p;
  if (last.endsWith('_' + p)) return '';
  return base + '_' + p;
}

/* 계정의 team / part → 부서 경로 구간 배열 */
function resolveOrgPath(team, part) {
  let segs = splitPath(team);
  const p = String(part == null ? '' : part).replace(/\s+/g, ' ').trim();
  if (!segs.length) return p ? [p] : [];
  if (segs.length === 1) {
    const sk = SKELETON_INDEX.get(segs[0]);
    if (sk) segs = sk.slice();           // 기존 계정의 팀 이름이 골격에 있으면 그 자리에 붙인다
  }
  if (p) {
    const last = segs[segs.length - 1];
    const node = partNodeName(last, p);
    if (node && node !== p) segs.push(node);
    else if (node && p.startsWith((last.replace(/팀$/, '')) + '_')) segs.push(p);
  }
  return segs;
}

/* 직책 정렬 순서 — 사진의 순서처럼 (사업)팀장·그룹장 → 팀장·파트장 → 대리 → 주임 → 선임 → 사원 */
const POSITION_RULES = [
  [/사업팀장|그룹장|본부장|실장/, 0],
  [/팀장|파트장|반장|조장|센터장/, 1],
  [/부장|차장|과장/, 2],
  [/대리/, 3],
  [/주임/, 4],
  [/선임/, 5],
  [/사원|조원|경비|관리원/, 6]
];
function positionRank(pos) {
  const s = String(pos || '');
  for (const [re, rank] of POSITION_RULES) if (re.test(s)) return rank;
  return 7;
}

function memberView(u, selfId) {
  return {
    id: Number(u.id), loginId: u.login_id || '', sabun: u.sabun || '', name: u.name || '',
    team: u.team || '', part: u.part || '', shift: u.shift || '', position: u.position || '',
    role: u.role || 'user', empStatus: u.emp_status || '',
    isSelf: selfId != null && Number(u.id) === Number(selfId)
  };
}

function cloneSkeleton(nodes, parentPath) {
  return nodes.map(s => {
    const path = parentPath ? parentPath + ' > ' + s.name : s.name;
    const node = { name: s.name, path, members: [], children: [], count: 0, directCount: 0, _sk: true };
    node.children = s.children ? cloneSkeleton(s.children, path) : [];
    return node;
  });
}

function finalizeNode(node) {
  node.members.sort((a, b) =>
    positionRank(a.position) - positionRank(b.position) ||
    a.name.localeCompare(b.name, 'ko') || a.id - b.id);
  const sk = node.children.filter(c => c._sk);
  const added = node.children.filter(c => !c._sk).sort((a, b) => a.name.localeCompare(b.name, 'ko'));
  node.children = [...sk, ...added];
  let total = node.members.length;
  for (const c of node.children) { finalizeNode(c); total += c.count; }
  node.directCount = node.members.length;
  node.count = total;
  delete node._sk;
  return node;
}

/**
 * buildOrgTree(users, { selfId }) →
 *   { tree: [부서 노드...], total: 활성 인원 수, departmentCount: 부서 노드 수 }
 *   부서 노드: { name, path, members: [...], children: [...], count, directCount }
 *   (users 는 db.listUsers({active:true}) 행 — password_hash 없는 행)
 */
function buildOrgTree(users, opts = {}) {
  const selfId = opts.selfId != null ? Number(opts.selfId) : null;
  const roots = cloneSkeleton(ORG_SKELETON, '');
  const index = new Map();
  (function walk(nodes) { for (const n of nodes) { index.set(n.path, n); walk(n.children); } })(roots);

  const list = [...(users || [])].sort((a, b) =>
    String(a.name || '').localeCompare(String(b.name || ''), 'ko') || Number(a.id) - Number(b.id));

  let unassigned = null;
  for (const u of list) {
    const segs = resolveOrgPath(u.team, u.part);
    let node = null;
    if (!segs.length) {
      if (!unassigned) {
        unassigned = { name: UNASSIGNED_NAME, path: UNASSIGNED_NAME, members: [], children: [], count: 0, directCount: 0, _sk: false };
        index.set('#' + UNASSIGNED_NAME, unassigned);
      }
      node = unassigned;
    } else {
      let parent = null, curPath = '';
      for (const seg of segs) {
        curPath = curPath ? curPath + ' > ' + seg : seg;
        let cur = index.get(curPath);
        if (!cur) {
          cur = { name: seg, path: curPath, members: [], children: [], count: 0, directCount: 0, _sk: false };
          index.set(curPath, cur);
          if (parent) parent.children.push(cur); else roots.push(cur);
        }
        parent = cur;
      }
      node = parent;
    }
    node.members.push(memberView(u, selfId));
  }

  const skRoots = roots.filter(n => n._sk);
  const addedRoots = roots.filter(n => !n._sk && n !== unassigned).sort((a, b) => a.name.localeCompare(b.name, 'ko'));
  const finalRoots = [...skRoots, ...addedRoots];
  if (unassigned) finalRoots.push(unassigned);

  let total = 0, departmentCount = 0;
  const countDepts = n => { departmentCount++; (n.children || []).forEach(countDepts); };
  for (const r of finalRoots) { finalizeNode(r); total += r.count; countDepts(r); }
  return { tree: finalRoots, total, departmentCount };
}

module.exports = {
  ORG_SKELETON, UNASSIGNED_NAME,
  splitPath, normalizeTeamInput, normalizeEmpStatus, partNodeName, resolveOrgPath,
  positionRank, buildOrgTree
};
