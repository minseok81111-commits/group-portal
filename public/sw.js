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
const VERSION = 'htss-portal-v40';
const SHELL_CACHE = VERSION + '-shell';
const STATIC_CACHE = VERSION + '-static';
const SHELL_URL = '/';
// 첫 화면에 꼭 필요한 것만 미리 받는다. 사진은 화면에 처음 나올 때 저장되어 다음부터 바로 뜬다.
const PRECACHE = ['/manifest.webmanifest', '/images/brand-htss-mark.webp', '/icons/icon-192.png', '/favicon.png', '/fonts/PretendardVariable.subset.woff2'];

// 저장된 화면조차 없을 때만 나오는 안내 — 색은 src/01_head.html 의 토큰과 같게 유지한다.
const OFFLINE_HTML = `<!DOCTYPE html><html lang="ko"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="theme-color" content="#FFFFFF" media="(prefers-color-scheme: light)">
<meta name="theme-color" content="#121C2A" media="(prefers-color-scheme: dark)">
<title>연결 끊김 · 휴먼TSS 시설·안전 포털</title>
<style>
  @font-face{font-family:"Pretendard Variable";src:url("/fonts/PretendardVariable.subset.woff2") format("woff2");font-weight:45 920;font-display:swap}
  :root{color-scheme:light dark;--bg:#F4F6F9;--ink:#14202F;--ink2:#33425A;--brand:#0B4F94}
  @media (prefers-color-scheme: dark){:root{--bg:#0B121C;--ink:#EEF3F9;--ink2:#C2CEDF;--brand:#1A69B5}}
  html,body{margin:0;height:100%;background:var(--bg);color:var(--ink);word-break:keep-all;
    font-family:"Pretendard Variable",Pretendard,-apple-system,"Malgun Gothic",sans-serif;-webkit-text-size-adjust:100%}
  main{box-sizing:border-box;min-height:100dvh;max-width:400px;margin:0 auto;padding:28px 20px;display:flex;flex-direction:column;justify-content:center}
  img{width:48px;height:48px;object-fit:contain;padding:3px;border-radius:10px;background:#fff}
  h1{font-size:24px;line-height:1.3;margin:20px 0 8px;letter-spacing:-.03em}
  p{font-size:16px;line-height:1.65;color:var(--ink2);margin:0 0 24px}
  button{min-height:50px;width:100%;border:0;border-radius:10px;font:inherit;font-size:16px;font-weight:700;background:var(--brand);color:#fff}
  button:focus-visible{outline:3px solid var(--ink);outline-offset:3px}
</style></head><body><main>
<img src="/images/brand-htss-mark.webp" alt="" width="48" height="48">
<h1>연결이 끊겨 있습니다</h1>
<p>와이파이나 데이터 연결을 확인한 뒤 다시 시도해 주세요. 쓰던 글은 이 기기에 임시저장되어 있습니다.</p>
<button type="button" onclick="location.reload()">다시 시도</button>
</main></body></html>`;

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
