/* ============================================================================
   휴먼TSS 시설·안전 포털 — Service Worker (최소·안전 버전)
   ----------------------------------------------------------------------------
   원칙
     1) /api/* 요청은 절대 캐시하지 않는다. (로그인·점검·이슈는 항상 서버 최신값)
     2) GET 이외(POST·PATCH·DELETE)는 건드리지 않고 그대로 네트워크로 보낸다.
     3) 화면 이동(navigation)은 네트워크 우선 → 실패하면 마지막으로 받은 화면,
        그것도 없으면 오프라인 안내 화면.
     4) 아이콘·manifest 같은 정적 파일만 캐시 우선(백그라운드 갱신).
   캐시 이름을 바꾸면 예전 캐시는 activate 에서 자동 삭제된다.
   ========================================================================== */
const VERSION = 'htss-portal-v35';
const SHELL_CACHE = VERSION + '-shell';
const STATIC_CACHE = VERSION + '-static';
const SHELL_URL = '/';
const PRECACHE = ['/manifest.webmanifest', '/images/brand-htss-mark.png', '/icons/icon-192.png', '/icons/icon-512.png', '/icons/apple-touch-icon.png', '/favicon.png', '/fonts/PretendardVariable.subset.woff2',
  '/images/hero-3d-team.webp', '/images/hero-3d-couple.webp', '/images/hero-3d-scanner.webp',
  '/images/hero-3d-team-portrait.webp', '/images/hero-3d-couple-portrait.webp', '/images/hero-3d-scanner-portrait.webp',
  '/images/hero-3d-lobby-portrait.webp', '/images/hero-3d-lobby2.webp', '/images/hero-3d-lobby2-portrait.webp',
  '/images/hero-3d-lobby3.webp', '/images/hero-3d-lobby3-portrait.webp',
  '/images/hero-3d-lobby4.webp', '/images/hero-3d-lobby4-portrait.webp'];

const OFFLINE_HTML = `<!DOCTYPE html><html lang="ko"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="theme-color" content="#F3F8FE"><title>오프라인 · 휴먼TSS 시설·안전 포털</title>
<style>
  :root{--bg:#F3F8FE;--card:#FFFFFF;--ink:#0C1626;--ink2:#33425A;--line:#DCE8F5;--brand:#0D66B8}
  @media (prefers-color-scheme: dark){:root{--bg:#070B13;--card:#0D1421;--ink:#EDF2FA;--ink2:#B4C0D6;--line:rgba(148,170,205,.2);--brand:#2A7FCF}}
  html,body{margin:0;height:100%;background:var(--bg);color:var(--ink);
    font-family:"Pretendard Variable",Pretendard,-apple-system,"Malgun Gothic",sans-serif;-webkit-text-size-adjust:100%}
  .w{min-height:100dvh;display:grid;place-items:center;padding:28px 20px}
  .c{max-width:360px;text-align:center;background:var(--card);border:1px solid var(--line);border-radius:20px;padding:28px 22px}
  .b{width:56px;height:56px;border-radius:16px;margin:0 auto 16px;
    background:linear-gradient(150deg,#1782D2,#0A4C8E);display:grid;place-items:center;
    font-weight:800;color:#fff;font-size:11px;letter-spacing:-.01em}
  h1{font-size:18px;margin:0 0 8px;letter-spacing:-.02em}
  p{font-size:13.5px;line-height:1.65;color:var(--ink2);margin:0 0 18px}
  button{min-height:46px;padding:0 20px;border:0;border-radius:12px;font:inherit;font-weight:700;
    background:var(--brand);color:#fff}
</style></head><body><div class="w"><div class="c">
<div class="b">HS2사업팀</div><h1>지금은 연결이 끊겨 있습니다</h1>
<p>현장 와이파이나 데이터 연결을 확인한 뒤 다시 시도해 주세요.<br>
메뉴 화면은 저장되어 있지만 점검·이슈 기록은 연결되어야 저장됩니다.</p>
<button onclick="location.reload()">다시 시도</button>
</div></div></body></html>`;

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    try {
      const cache = await caches.open(STATIC_CACHE);
      await cache.addAll(PRECACHE);
    } catch (e) { /* 일부 파일이 없어 미리 받지 못해도 설치는 계속한다 */ }
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(k => !k.startsWith(VERSION)).map(k => caches.delete(k)));
    await self.clients.claim();
  })());
});

function isStaticAsset(url) {
  return /^\/(icons\/|manifest\.webmanifest$|favicon\.png$|assets\/|images\/)/.test(url.pathname) ||
    /\.(png|jpg|jpeg|gif|webp|svg|ico|css|js|woff2?)$/i.test(url.pathname);
}

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET') return;              // 쓰기 요청은 절대 캐시·가로채기 없음
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/')) return;   // API 는 항상 네트워크 (캐시 금지)

  // 화면 이동: 네트워크 우선, 실패하면 저장된 화면 → 오프라인 안내
  if (req.mode === 'navigate') {
    event.respondWith((async () => {
      try {
        const fresh = await fetch(req);
        if (fresh && fresh.ok) {
          const cache = await caches.open(SHELL_CACHE);
          cache.put(SHELL_URL, fresh.clone());
        }
        return fresh;
      } catch (e) {
        const cached = await caches.match(SHELL_URL);
        if (cached) return cached;
        return new Response(OFFLINE_HTML, { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
      }
    })());
    return;
  }

  // 정적 파일: 캐시 우선 + 백그라운드 갱신
  if (isStaticAsset(url)) {
    event.respondWith((async () => {
      const cache = await caches.open(STATIC_CACHE);
      const cached = await cache.match(req);
      const network = fetch(req).then(res => {
        if (res && res.ok) cache.put(req, res.clone());
        return res;
      }).catch(() => null);
      return cached || (await network) || Response.error();
    })());
  }
});
