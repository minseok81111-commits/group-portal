// 업로드 사진 자동 축소 유틸(compressImageFile / heicToJpeg) 단위 검증.
// 빌드된 public/index.html 의 앱 스크립트에서 해당 블록을 그대로 꺼내 브라우저 API 를 흉내 내어 실행한다.
// 사용법: node test/compress.mjs
import fs from "node:fs";
import vm from "node:vm";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const htmlPath = path.resolve(here, "../public/index.html");
const html = fs.readFileSync(htmlPath, "utf8");
const blocks = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]);
if (blocks.length !== 2) throw new Error("expected 2 script blocks, got " + blocks.length);
const app = blocks[1];

const START = "/* ---------- 업로드 사진 자동 축소";
const END = "/* ---------- 테마 ---------- */";
const s = app.indexOf(START), e = app.indexOf(END, s);
if (s < 0 || e < 0) { console.error("FAIL: index.html 에서 압축 유틸 블록을 찾지 못했습니다"); process.exit(1); }
const snippet = app.slice(s, e);

let pass = 0, fail = 0;
const check = (name, cond, detail = "") => {
  if (cond) { pass++; console.log(`  PASS ${name}`); }
  else { fail++; console.log(`  FAIL ${name}${detail ? " — " + detail : ""}`); }
};

/* ---------- 브라우저 API 목 ---------- */
const calls = { bitmap: [], img: [], canvas: [], toBlob: [], revoked: 0 };
const env = {
  bitmapMode: "ok",       // ok | throw | nofn
  bitmapDims: { w: 4032, h: 3024 },
  imgMode: "ok",          // ok | error
  imgDims: { w: 3000, h: 2000 },
  ctxMode: "ok",          // ok | null | throw
  toBlobMode: "ok",       // ok | null | throw | big | custom
  blobSize: 320 * 1024,
  blobSizeFn: null
};
class FakeFile {
  constructor(parts, name, opts = {}) {
    this.parts = parts; this.name = name; this.type = opts.type || "";
    this.size = parts.reduce((a, p) => a + (p && p.size ? p.size : 0), 0);
    this.lastModified = opts.lastModified || 0;
  }
}
const ctx = {
  fillStyle: "", drawCalls: [],
  fillRect(...a) { this.fillCalls = (this.fillCalls || []).concat([a]); },
  drawImage(...a) { this.drawCalls.push(a); }
};
function makeCanvas() {
  const cv = {
    tagName: "CANVAS", width: 0, height: 0, _ctx: null,
    getContext(kind) {
      calls.canvas.push({ kind, width: cv.width, height: cv.height });
      if (env.ctxMode === "null") return null;
      if (env.ctxMode === "throw") throw new Error("ctx fail");
      ctx.drawCalls = []; ctx.fillCalls = [];
      cv._ctx = ctx; return ctx;
    },
    toBlob(cb, type, quality) {
      calls.toBlob.push({ type, quality, width: cv.width, height: cv.height });
      if (env.toBlobMode === "throw") throw new Error("toBlob fail");
      if (env.toBlobMode === "null") { cb(null); return; }
      const size = env.blobSizeFn ? env.blobSizeFn(cv) : env.blobSize;
      Promise.resolve().then(() => cb({ size, type: type || "image/jpeg" }));
    }
  };
  return cv;
}
class FakeImage {
  constructor() { this.onload = null; this.onerror = null; this.width = 0; this.height = 0; this.naturalWidth = 0; this.naturalHeight = 0; }
  set src(v) {
    calls.img.push(v);
    Promise.resolve().then(() => {
      if (env.imgMode === "error") { if (this.onerror) this.onerror(new Error("img error")); return; }
      this.naturalWidth = this.width = env.imgDims.w;
      this.naturalHeight = this.height = env.imgDims.h;
      if (this.onload) this.onload();
    });
  }
  async decode() {}
}
const sandbox = {
  console, File: FakeFile, Date, URL: {
    createObjectURL: () => "blob:mock-url",
    revokeObjectURL: () => { calls.revoked++; }
  },
  document: { createElement: t => (String(t).toLowerCase() === "canvas" ? makeCanvas() : {}) },
  Image: FakeImage,
  createImageBitmap: async (file, opts) => {
    calls.bitmap.push({ name: file && file.name, opts });
    if (env.bitmapMode === "nofn") throw new Error("unused");
    if (env.bitmapMode === "throw") throw new Error("bitmap fail");
    return {
      width: env.bitmapDims.w, height: env.bitmapDims.h,
      closed: false, close() { this.closed = true; }
    };
  }
};
vm.createContext(sandbox);
vm.runInContext(snippet, sandbox, { filename: "compress-snippet.js" });
sandbox.__env = env; sandbox.__calls = calls;
const run = (code) => vm.runInContext(code, sandbox);
const compress = sandbox.compressImageFile;
const heicToJpeg = sandbox.heicToJpeg;

const fakeFile = (name, type, size) => ({ name, type, size, isFakeOriginal: true });
const reset = () => {
  calls.bitmap.length = 0; calls.img.length = 0; calls.canvas.length = 0; calls.toBlob.length = 0; calls.revoked = 0;
  env.bitmapMode = "ok"; env.bitmapDims = { w: 4032, h: 3024 };
  env.imgMode = "ok"; env.imgDims = { w: 3000, h: 2000 };
  env.ctxMode = "ok"; env.toBlobMode = "ok"; env.blobSize = 320 * 1024; env.blobSizeFn = null;
};

console.log("=== 업로드 사진 자동 축소 유틸 검증 ===");

/* 1. 비이미지 통과 */
{
  reset();
  const pdf = fakeFile("공고문.pdf", "application/pdf", 5 * 1024 * 1024);
  const out = await compress(pdf);
  check("PDF(비이미지)는 그대로 통과", out === pdf && calls.bitmap.length === 0 && calls.canvas.length === 0);
  const xls = fakeFile("명단.xlsx", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", 80 * 1024);
  const out2 = await compress(xls);
  check("엑셀(비이미지)은 그대로 통과", out2 === xls && calls.canvas.length === 0);
  const zip = fakeFile("자료.zip", "", 2 * 1024 * 1024);
  check("확장자 없는 MIME(zip)도 그대로 통과", (await compress(zip)) === zip);
}

/* 2. GIF 원본 유지 */
{
  reset();
  const gif = fakeFile("움짤.gif", "image/gif", 3 * 1024 * 1024);
  const out = await compress(gif);
  check("GIF(움짤)는 크기와 무관하게 원본 유지", out === gif && calls.bitmap.length === 0 && calls.toBlob.length === 0);
}

/* 3. 이미 작은 사진은 재인코딩 없이 원본 유지 */
{
  reset();
  env.bitmapDims = { w: 1200, h: 900 };
  const small = fakeFile("small.jpg", "image/jpeg", 200 * 1024);
  const out = await compress(small);
  check("이미 작은 사진(<=1440px, <=450KB) 원본 유지", out === small && calls.toBlob.length === 0 && calls.bitmap.length === 1);
  check("createImageBitmap 에 imageOrientation:'from-image' 전달", calls.bitmap[0].opts && calls.bitmap[0].opts.imageOrientation === "from-image");
}

/* 4. 큰 사진(4032×3024, 4.5MB) → 1440×1080 JPEG 0.82 */
{
  reset();
  const big = fakeFile("IMG_1234.JPG", "image/jpeg", 4.5 * 1024 * 1024);
  const out = await compress(big);
  check("큰 사진은 새 JPEG File 로 반환", out !== big && out instanceof FakeFile && out.type === "image/jpeg" && out.name === "IMG_1234.jpg", JSON.stringify({ name: out.name, type: out.type }));
  check("긴 변 1440px 로 축소(4032×3024 → 1440×1080)", calls.toBlob.length === 1 && calls.toBlob[0].width === 1440 && calls.toBlob[0].height === 1080, JSON.stringify(calls.toBlob));
  check("toBlob(type='image/jpeg', quality=0.82)", calls.toBlob[0].type === "image/jpeg" && calls.toBlob[0].quality === 0.82);
  check("결과 크기 320KB (원본 4.5MB 보다 작음)", out.size === 320 * 1024);
}

/* 5. 해상도는 작지만 용량이 큰 사진(450KB 초과) → 리사이즈 없이 재압축 */
{
  reset();
  env.bitmapDims = { w: 1440, h: 1000 };
  const heavy = fakeFile("heavy.png", "image/png", 1200 * 1024);
  const out = await compress(heavy);
  check("1440px 이하라도 450KB 초과면 JPEG 로 재압축", out !== heavy && out.name === "heavy.jpg" && calls.toBlob.length === 1 && calls.toBlob[0].width === 1440 && calls.toBlob[0].height === 1000);
}

/* 6. 변환 후보가 원본보다 크면 원본 유지 */
{
  reset();
  const big = fakeFile("photo.jpg", "image/jpeg", 500 * 1024);
  env.blobSize = 900 * 1024;
  const out = await compress(big);
  check("변환 결과가 원본보다 크면 원본 유지", out === big);
}

/* 7. 실패 시 원본 폴백 */
{
  reset();
  const big = fakeFile("photo.jpg", "image/jpeg", 4 * 1024 * 1024);
  env.bitmapMode = "throw"; env.imgMode = "error";
  check("디코딩 실패(HEIC 미지원 등) → 원본 폴백", (await compress(big)) === big);

  reset();
  env.bitmapDims = { w: 4032, h: 3024 };
  env.ctxMode = "null";
  check("Canvas 2D 컨텍스트 없음 → 원본 폴백", (await compress(big)) === big);

  reset();
  env.toBlobMode = "null";
  check("toBlob 결과 없음 → 원본 폴백", (await compress(big)) === big);

  reset();
  env.toBlobMode = "throw";
  check("toBlob 예외(오래된 인앱 브라우저) → 원본 폴백", (await compress(big)) === big);
}

/* 8. createImageBitmap 미지원 → <img> 디코딩 폴백 */
{
  reset();
  sandbox.createImageBitmap = undefined;
  env.imgDims = { w: 3000, h: 2000 };
  const big = fakeFile("photo.jpg", "image/jpeg", 3 * 1024 * 1024);
  const out = await compress(big);
  check("createImageBitmap 없으면 <img> 경로로 축소", out !== big && out.name === "photo.jpg" && calls.toBlob.length === 1 && calls.toBlob[0].width === 1440 && calls.toBlob[0].height === 960 && calls.img.length === 1, JSON.stringify(calls.toBlob));
  check("<img> 경로에서도 objectURL 해제", calls.revoked === 1);
  sandbox.createImageBitmap = async (file, opts) => { calls.bitmap.push({ name: file && file.name, opts }); return { width: env.bitmapDims.w, height: env.bitmapDims.h, close() {} }; };
}

/* 9. HEIC/HEIF → JPEG 변환 + 리사이징 */
{
  reset();
  env.bitmapDims = { w: 3000, h: 2000 };
  const heic = fakeFile("IMG_0001.HEIC", "", 2 * 1024 * 1024);
  const out = await compress(heic);
  check("HEIC 는 JPEG 로 변환(확장자 .jpg)", out !== heic && out.name === "IMG_0001.jpg" && out.type === "image/jpeg");
  check("HEIC 도 긴 변 1440px 로 축소(3000×2000 → 1440×960)", calls.toBlob[0].width === 1440 && calls.toBlob[0].height === 960);
  reset();
  env.bitmapDims = { w: 1000, h: 800 };
  env.blobSize = 100 * 1024; // 원본(180KB)보다 작게 변환되는 경우
  const smallHeic = fakeFile("small.heif", "image/heif", 180 * 1024);
  const out2 = await compress(smallHeic);
  check("작은 HEIC 도 JPEG 로는 변환", out2 !== smallHeic && out2.name === "small.jpg" && calls.toBlob.length === 1);
  reset();
  env.bitmapDims = { w: 1000, h: 800 };
  env.blobSize = 300 * 1024; // 변환 결과(300KB)가 원본(180KB)보다 큰 경우
  const outBigger = await compress(smallHeic);
  check("HEIC 도 변환 결과가 원본보다 크면 원본 유지", outBigger === smallHeic);
  reset();
  env.bitmapDims = { w: 1000, h: 800 };
  env.blobSize = 100 * 1024;
  const out3 = await heicToJpeg(smallHeic);
  check("heicToJpeg() 도 같은 축소 로직 사용", out3 !== smallHeic && out3.name === "small.jpg" && out3.type === "image/jpeg");
  const jpg = fakeFile("a.jpg", "image/jpeg", 100 * 1024);
  check("heicToJpeg() 는 비HEIC 파일을 건드리지 않음", (await heicToJpeg(jpg)) === jpg);
}

/* 10. 옵션 지정(maxSide 1280, quality 0.8) + 투명 PNG 흰 배경 */
{
  reset();
  env.bitmapDims = { w: 4000, h: 3000 };
  const png = fakeFile("투명.png", "image/png", 5 * 1024 * 1024);
  const before = JSON.stringify(calls.canvas);
  const out = await compress(png, { maxSide: 1280, quality: 0.8 });
  check("옵션 maxSide=1280, quality=0.8 적용(4000×3000 → 1280×960)", out.name === "투명.jpg" && calls.toBlob[0].width === 1280 && calls.toBlob[0].height === 960 && calls.toBlob[0].quality === 0.8);
  check("PNG → JPEG 시 흰 배경 채움", ctx.fillStyle === "#ffffff" && Array.isArray(ctx.fillCalls) && ctx.fillCalls.length === 1, JSON.stringify(ctx.fillCalls));
  void before;
}

/* 11. 세로 사진(3024×4032) → 1080×1440 */
{
  reset();
  env.bitmapDims = { w: 3024, h: 4032 };
  const tall = fakeFile("portrait.jpg", "image/jpeg", 4 * 1024 * 1024);
  const out = await compress(tall);
  check("세로 사진은 긴 변 기준 1080×1440", out !== tall && calls.toBlob[0].width === 1080 && calls.toBlob[0].height === 1440);
}

/* 12. 업로드 경로 배선 확인: 공지/게시글 첨부(/api/uploads) · 순회점검·이슈 사진(/api/photos) */
{
  const grab = (startMarker, endMarker) => {
    const i = app.indexOf(startMarker); const j = app.indexOf(endMarker, i + 1);
    return i < 0 || j < 0 ? "" : app.slice(i, j);
  };
  const compose = grab("async function onComposeSubmit", "/* ---------- 실시간 현장 톡");
  const uploadPhoto = grab("async function uploadPhotoFile", "async function onInspectionSubmit");
  const adminImport = grab("async function onAdminImport", "async function onAdminAdd");
  check("공지·게시글 첨부 업로드가 compressImageFile 사용", compose.includes("/api/uploads") && compose.includes("compressImageFile("));
  check("순회점검·이슈 사진 업로드가 compressImageFile 사용", uploadPhoto.includes("/api/photos") && uploadPhoto.includes("compressImageFile("));
  check("직원 일괄등록(엑셀/CSV)은 압축 유틸 미적용", adminImport.includes("/api/admin/users/import") && !adminImport.includes("compressImageFile"));
  check("index.html 에 압축 기본값(1440px / 0.82 / 450KB) 포함", snippet.includes("IMG_COMPRESS_MAX_SIDE = 1440") && snippet.includes("IMG_COMPRESS_QUALITY = 0.82") && snippet.includes("IMG_COMPRESS_KEEP_BYTES = 450 * 1024"));
}

console.log(`\n결과: PASS ${pass} / FAIL ${fail}`);
process.exit(fail === 0 ? 0 : 1);
