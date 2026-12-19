'use strict';
/* ============================================================================
   qr.js — 외부 패키지 없이 QR 코드(Model 2 · 바이트 모드 · 오류정정 M) SVG 생성
   - 오프라인·폐쇄망에서도 QR 이 깨지지 않도록 서버(Node)가 SVG 문자열을 직접 만든다.
   - 지원: 버전 1~15 (바이트 모드 M 기준 최대 412바이트 — 8자리 코드 URL 에 충분)
   - 사용: const qr = require('./qr'); qr.svg('https://example.com/tbm-sign/ABCD2345', { size: 260 })
   ========================================================================== */

/* ---------- GF(256) — 리드솔로몬 오류정정 (다항식 0x11D) ---------- */
const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
(function initGf() {
  let x = 1;
  for (let i = 0; i < 255; i++) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) GF_EXP[i] = GF_EXP[i - 255];
})();
function gfMul(a, b) {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[GF_LOG[a] + GF_LOG[b]];
}
function polyMul(a, b) {
  const r = new Array(a.length + b.length - 1).fill(0);
  for (let i = 0; i < a.length; i++) {
    for (let j = 0; j < b.length; j++) r[i + j] ^= gfMul(a[i], b[j]);
  }
  return r;
}
function rsGenerator(degree) {
  let poly = [1];
  for (let i = 0; i < degree; i++) poly = polyMul(poly, [1, GF_EXP[i]]);
  return poly;
}
function rsRemainder(data, ecLen) {
  const gen = rsGenerator(ecLen);
  const res = new Array(ecLen).fill(0);
  for (const b of data) {
    const factor = b ^ res[0];
    res.shift();
    res.push(0);
    for (let i = 0; i < ecLen; i++) res[i] ^= gfMul(gen[i + 1], factor);
  }
  return res;
}

/* ---------- 버전별 표 (오류정정 M) ----------
   total: 전체 코드워드 수, ec: 블록당 오류정정 코드워드 수,
   blocks: [블록 수, 블록당 데이터 코드워드] 그룹 배열                       */
const VERSIONS_M = [
  null,
  { total: 26, ec: 10, blocks: [[1, 16]] },
  { total: 44, ec: 16, blocks: [[1, 28]] },
  { total: 70, ec: 26, blocks: [[1, 44]] },
  { total: 100, ec: 18, blocks: [[2, 32]] },
  { total: 134, ec: 24, blocks: [[2, 43]] },
  { total: 172, ec: 16, blocks: [[4, 27]] },
  { total: 196, ec: 18, blocks: [[4, 31]] },
  { total: 242, ec: 22, blocks: [[2, 38], [2, 39]] },
  { total: 292, ec: 22, blocks: [[3, 36], [2, 37]] },
  { total: 346, ec: 26, blocks: [[4, 43], [1, 44]] },
  { total: 404, ec: 30, blocks: [[1, 50], [4, 51]] },
  { total: 466, ec: 22, blocks: [[6, 36], [2, 37]] },
  { total: 532, ec: 22, blocks: [[8, 37], [1, 38]] },
  { total: 581, ec: 24, blocks: [[4, 40], [5, 41]] },
  { total: 655, ec: 24, blocks: [[5, 41], [5, 42]] }
];
const ALIGN_CENTERS = [
  null, [], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34],
  [6, 22, 38], [6, 24, 42], [6, 26, 46], [6, 28, 50],
  [6, 30, 54], [6, 32, 58], [6, 34, 62], [6, 26, 46, 66], [6, 26, 48, 70]
];
const EC_LEVEL_M_BITS = 0; // M = 00

function dataCapacityBytes(version) {
  const v = VERSIONS_M[version];
  const cw = v.blocks.reduce((n, [cnt, dc]) => n + cnt * dc, 0);
  const countBits = version <= 9 ? 8 : 16;
  return cw - Math.ceil((4 + countBits) / 8);
}

function chooseVersion(byteLen) {
  for (let v = 1; v < VERSIONS_M.length; v++) {
    const cw = VERSIONS_M[v].blocks.reduce((n, [cnt, dc]) => n + cnt * dc, 0);
    const countBits = v <= 9 ? 8 : 16;
    if (4 + countBits + byteLen * 8 <= cw * 8) return v;
  }
  throw new Error('QR 데이터가 너무 깁니다 (최대 ' + dataCapacityBytes(15) + '바이트)');
}

function buildCodewords(bytes, version) {
  const spec = VERSIONS_M[version];
  const dataCw = spec.blocks.reduce((n, [cnt, dc]) => n + cnt * dc, 0);
  const bits = [];
  const push = (val, len) => { for (let i = len - 1; i >= 0; i--) bits.push((val >>> i) & 1); };
  push(0b0100, 4);                                  // 바이트 모드
  push(bytes.length, version <= 9 ? 8 : 16);        // 문자 수
  for (const b of bytes) push(b, 8);
  const capBits = dataCw * 8;
  push(0, Math.min(4, capBits - bits.length));       // 종료자
  while (bits.length % 8 !== 0) bits.push(0);
  const out = [];
  for (let i = 0; i < bits.length; i += 8) {
    let b = 0;
    for (let j = 0; j < 8; j++) b = (b << 1) | bits[i + j];
    out.push(b);
  }
  for (let pad = 0xec; out.length < dataCw; pad ^= 0xec ^ 0x11) out.push(pad);

  // 블록 분할 → 오류정정 코드워드 계산 → 인터리브
  const blocks = [];
  let pos = 0;
  for (const [cnt, dc] of spec.blocks) {
    for (let i = 0; i < cnt; i++) {
      const data = out.slice(pos, pos + dc);
      pos += dc;
      blocks.push({ data, ec: rsRemainder(data, spec.ec) });
    }
  }
  const maxData = Math.max(...blocks.map(b => b.data.length));
  const result = [];
  for (let i = 0; i < maxData; i++) for (const b of blocks) if (i < b.data.length) result.push(b.data[i]);
  for (let i = 0; i < spec.ec; i++) for (const b of blocks) result.push(b.ec[i]);
  return result;
}

function buildMatrix(text, opts = {}) {
  const bytes = Array.from(Buffer.from(String(text), 'utf8'));
  const version = chooseVersion(bytes.length);
  const codewords = buildCodewords(bytes, version);
  const size = 17 + 4 * version;
  const modules = Array.from({ length: size }, () => new Uint8Array(size));
  const isFn = Array.from({ length: size }, () => new Uint8Array(size));

  const set = (x, y, dark, fn) => {
    if (x < 0 || y < 0 || x >= size || y >= size) return;
    modules[y][x] = dark ? 1 : 0;
    if (fn) isFn[y][x] = 1;
  };
  const getBit = (v, i) => ((v >>> i) & 1) !== 0;

  // 파인더 패턴 + 분리자
  const drawFinder = (cx, cy) => {
    for (let dy = -1; dy <= 7; dy++) {
      for (let dx = -1; dx <= 7; dx++) {
        const x = cx + dx, y = cy + dy;
        if (x < 0 || y < 0 || x >= size || y >= size) continue;
        const inBox = dx >= 0 && dx <= 6 && dy >= 0 && dy <= 6;
        const dark = inBox && (dx === 0 || dx === 6 || dy === 0 || dy === 6 || (dx >= 2 && dx <= 4 && dy >= 2 && dy <= 4));
        set(x, y, dark, true);
      }
    }
  };
  drawFinder(0, 0); drawFinder(size - 7, 0); drawFinder(0, size - 7);

  // 타이밍 패턴 — 파인더·분리자 영역은 건드리지 않는다.
  for (let i = 0; i < size; i++) {
    if (!isFn[6][i]) set(i, 6, i % 2 === 0, true);
    if (!isFn[i][6]) set(6, i, i % 2 === 0, true);
  }

  // 정렬 패턴
  const centers = ALIGN_CENTERS[version];
  for (let i = 0; i < centers.length; i++) {
    for (let j = 0; j < centers.length; j++) {
      const cx = centers[i], cy = centers[j];
      if ((i === 0 && j === 0) || (i === 0 && j === centers.length - 1) || (i === centers.length - 1 && j === 0)) continue;
      for (let dy = -2; dy <= 2; dy++) {
        for (let dx = -2; dx <= 2; dx++) {
          const dark = Math.max(Math.abs(dx), Math.abs(dy)) !== 1;
          set(cx + dx, cy + dy, dark, true);
        }
      }
    }
  }

  // 형식 정보 자리 확보(더미 0) + 다크 모듈
  const drawFormat = (mask) => {
    let data = (EC_LEVEL_M_BITS << 3) | mask;
    let rem = data;
    for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
    const bits = ((data << 10) | rem) ^ 0x5412;
    for (let i = 0; i <= 5; i++) set(8, i, getBit(bits, i), true);
    set(8, 7, getBit(bits, 6), true);
    set(8, 8, getBit(bits, 7), true);
    set(7, 8, getBit(bits, 8), true);
    for (let i = 9; i < 15; i++) set(14 - i, 8, getBit(bits, i), true);
    for (let i = 0; i < 8; i++) set(size - 1 - i, 8, getBit(bits, i), true);
    for (let i = 8; i < 15; i++) set(8, size - 15 + i, getBit(bits, i), true);
    set(8, size - 8, true, true);
  };
  drawFormat(0);

  // 버전 정보 (버전 7 이상)
  if (version >= 7) {
    let rem = version;
    for (let i = 0; i < 12; i++) rem = (rem << 1) ^ ((rem >>> 11) * 0x1f25);
    const bits = (version << 12) | rem;
    for (let i = 0; i < 18; i++) {
      const bit = getBit(bits, i);
      const a = size - 11 + (i % 3), b = Math.floor(i / 3);
      set(a, b, bit, true);
      set(b, a, bit, true);
    }
  }

  // 데이터 비트 배치 (두 열씩 지그재그)
  let bitIdx = 0;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let vert = 0; vert < size; vert++) {
      for (let j = 0; j < 2; j++) {
        const x = right - j;
        const upward = ((right + 1) & 2) === 0;
        const y = upward ? size - 1 - vert : vert;
        if (!isFn[y][x] && bitIdx < codewords.length * 8) {
          modules[y][x] = getBit(codewords[bitIdx >>> 3], 7 - (bitIdx & 7)) ? 1 : 0;
          bitIdx++;
        }
      }
    }
  }

  const maskFn = (m, x, y) => {
    switch (m) {
      case 0: return (x + y) % 2 === 0;
      case 1: return y % 2 === 0;
      case 2: return x % 3 === 0;
      case 3: return (x + y) % 3 === 0;
      case 4: return (Math.floor(y / 2) + Math.floor(x / 3)) % 2 === 0;
      case 5: return ((x * y) % 2) + ((x * y) % 3) === 0;
      case 6: return (((x * y) % 2) + ((x * y) % 3)) % 2 === 0;
      default: return (((x + y) % 2) + ((x * y) % 3)) % 2 === 0;
    }
  };
  const applyMask = (m) => {
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        if (!isFn[y][x] && maskFn(m, x, y)) modules[y][x] ^= 1;
      }
    }
  };

  // 페널티 점수 — 가장 낮은 마스크 선택
  const penalty = () => {
    let score = 0;
    // 1) 같은 색 5개 이상 연속
    for (let y = 0; y < size; y++) {
      let run = 1;
      for (let x = 1; x < size; x++) {
        if (modules[y][x] === modules[y][x - 1]) { run++; if (run === 5) score += 3; else if (run > 5) score += 1; }
        else run = 1;
      }
    }
    for (let x = 0; x < size; x++) {
      let run = 1;
      for (let y = 1; y < size; y++) {
        if (modules[y][x] === modules[y - 1][x]) { run++; if (run === 5) score += 3; else if (run > 5) score += 1; }
        else run = 1;
      }
    }
    // 2) 2×2 같은 색 블록
    for (let y = 0; y < size - 1; y++) {
      for (let x = 0; x < size - 1; x++) {
        const c = modules[y][x];
        if (c === modules[y][x + 1] && c === modules[y + 1][x] && c === modules[y + 1][x + 1]) score += 3;
      }
    }
    // 3) 파인더 유사 패턴 (1:1:3:1:1 + 밝은 여백 4칸)
    const pat1 = [1, 0, 1, 1, 1, 0, 1, 0, 0, 0, 0];
    const pat2 = [0, 0, 0, 0, 1, 0, 1, 1, 1, 0, 1];
    const eq = (get, start, pat) => { for (let k = 0; k < 11; k++) if (get(start + k) !== pat[k]) return false; return true; };
    for (let y = 0; y < size; y++) {
      const get = i => modules[y][i];
      for (let x = 0; x + 11 <= size; x++) { if (eq(get, x, pat1) || eq(get, x, pat2)) score += 40; }
    }
    for (let x = 0; x < size; x++) {
      const get = i => modules[i][x];
      for (let y = 0; y + 11 <= size; y++) { if (eq(get, y, pat1) || eq(get, y, pat2)) score += 40; }
    }
    // 4) 밝은/어두운 비율
    let dark = 0;
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) dark += modules[y][x];
    const total = size * size;
    const k = Math.floor(Math.abs(dark * 20 - total * 10) / total);
    score += k * 10;
    return score;
  };

  let bestMask = 0, bestScore = Infinity;
  const forced = Number.isInteger(opts.mask) && opts.mask >= 0 && opts.mask < 8 ? opts.mask : null;
  if (forced !== null) {
    bestMask = forced;
  } else {
    for (let m = 0; m < 8; m++) {
      applyMask(m);
      drawFormat(m);
      const sc = penalty();
      if (sc < bestScore) { bestScore = sc; bestMask = m; }
      applyMask(m); // 되돌리기 (XOR)
    }
  }
  applyMask(bestMask);
  drawFormat(bestMask);
  return { size, modules, version, mask: bestMask };
}

function escAttr(v) {
  return String(v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

/* QR SVG 문자열 — margin 은 조용한 영역(모듈 수, 기본 4), size 는 px */
function buildSvg(text, opts = {}) {
  const res = buildMatrix(text);
  const size = res.size;
  const mods = res.modules;
  const margin = opts.margin === undefined ? 4 : Math.max(0, Number(opts.margin) || 0);
  const dark = opts.dark || '#0B1626';
  const light = opts.light || '#FFFFFF';
  const n = size + margin * 2;
  const px = opts.size ? Math.max(40, Math.round(Number(opts.size) || n)) : null;
  let d = '';
  for (let y = 0; y < size; y++) {
    let x = 0;
    while (x < size) {
      if (!mods[y][x]) { x++; continue; }
      const start = x;
      while (x < size && mods[y][x]) x++;
      d += `M${start + margin} ${y + margin}h${x - start}v1h-${x - start}z`;
    }
  }
  const dim = px ? ` width="${px}" height="${px}"` : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${n} ${n}"${dim} shape-rendering="crispEdges" role="img" aria-label="${escAttr(opts.label || 'QR 코드')}">`
    + `<rect width="${n}" height="${n}" fill="${escAttr(light)}"/>`
    + `<path fill="${escAttr(dark)}" d="${d}"/></svg>`;
}

module.exports = { buildMatrix, svg: buildSvg, dataCapacityBytes };
