# 시설보안 그룹 포털 — 서버 버전

기존 단일 HTML 데모(`mini-apps/group-security-portal/index.html`)의 화면·구조·데이터를 그대로 살리고,
데이터 계층만 `localStorage` → **서버 API(fetch)** 로 바꾼 버전입니다.
A PC에서 쓴 글을 B PC에서 로그인해도 같은 글이 보입니다.

- 스택: **Node.js(20+) + Express 5 + SQLite(better-sqlite3) 또는 PostgreSQL(pg) + bcrypt + multer**
  - `DATABASE_URL` 이 없으면 SQLite → 집 PC·회사 PC 로컬 실행(지금까지의 방식 그대로)
  - `DATABASE_URL` 이 있으면 PostgreSQL → 클라우드 배포(무료 호스팅 테스트). 첨부도 DB에 저장
  - `R2_ACCOUNT_ID`·`R2_ACCESS_KEY_ID`·`R2_SECRET_ACCESS_KEY`·`R2_BUCKET` 이 모두 있으면 첨부를 **Cloudflare R2**(S3 호환)에 영구 저장 → Render 재시작·재배포(임시 디스크 초기화)에도 사진이 남습니다. 하나라도 없으면 기존 저장소(로컬 `uploads/` 또는 PostgreSQL `attachment_blobs`)로 폴백합니다.
  - 클라우드 배포 절차는 **`downloads/cloud-deploy-guide.md`** 참고
- 외부 CDN 의존 0 (모든 CSS/JS/SVG 가 `public/` 안에 있음)
- 세션: httpOnly 쿠키(`gp_sid`) + 서버 세션 테이블
- 첨부: R2 모드면 오브젝트 스토리지, 아니면 `uploads/` 에 무작위 이름으로 저장(또는 PostgreSQL `attachment_blobs`), **정적 제공 안 함** · 인증된 다운로드 API로만 내려줌
- 주민등록번호 칼럼 없음 (사번 `sabun` 으로 식별)

---

## 1. 실행 방법 (3줄)

**Windows PC — 설치 파일 없이 한 번에**

1. 압축을 풀고 폴더 안의 **`start-windows.bat`** 을 더블클릭합니다.
2. Node.js 가 없으면 안내와 함께 https://nodejs.org 가 열립니다. LTS 버전을 설치한 뒤 다시 실행하세요.
3. 이후는 자동입니다 — 필요한 패키지 설치(`npm install`) → `.env` 생성 → 예시 데이터 생성 → 서버 실행 → 브라우저로 `http://localhost:3000` 열기.
   (검은 명령 창을 닫으면 서버가 꺼집니다. 다시 켤 때도 같은 파일을 더블클릭하면 됩니다.)

> `start-windows.bat` 이 "Windows의 PC 보호" 또는 스마트스크린 경고를 띄우면 **추가 정보 → 실행**을 누르면 됩니다.
> 압축을 풀 때는 폴더째 풀어 주세요(압축 파일 안에서 바로 실행하면 설치가 실패할 수 있습니다).

**macOS · Linux**

```bash
cd projects/group-portal
npm install            # 최초 1회
./start.sh             # (또는 DB가 없으면 npm run seed 후 npm start)
```

- 최초 실행 시 `data/portal.db` 가 없으면 자동으로 시드(게시글 52 · 구성원 9 · 게이트 6 · 계정 7)를 만듭니다.
- **모바일 우선 현장 실무 앱**: 첫 화면(`#/`)은 메인 사진 히어로(메인 사진 + `HUMAN TSS · HS2 사업팀` 인사) 하나만으로 상단바와 하단 탭바 사이를 가득 채우고, 그 아래에는 아무것도 두지 않습니다.
  로그인 화면 왼쪽 히어로 배경은 같은 실사 7종 중 화면에 들어올 때마다 무작위로 한 장을 골라 보여 줍니다(`applyLoginBg`).
  전체메뉴(`#/menu`)에 대분류 4개 아코디언과 검색창을 두며, 상단 앱바 맨 왼쪽 `≡` 버튼(일반 화면 → `#/menu`)이 `#/menu`에서는 `✕`(직전 화면·홈으로 복귀)로 바뀝니다. 하단 고정 탭바(홈 · 실시간톡 · 순회사진 · 이슈 · 전체메뉴)로 구성됩니다. 우리 근무자 3D 이미지 3장(`hero-3d-team.webp` → `hero-3d-couple.webp` → `hero-3d-scanner.webp`)을 풀블리드 히어로로 사용하며, 4.5초마다 0.9초 크로스페이드로 자동 순환합니다(앱을 벗어나면 타이머를 정리하고, `prefers-reduced-motion`에서는 즉시 전환). 세로 모바일 화면에서는 같은 사진을 블러로 깐 배경 레이어 위에 원본 16:9 구도 그대로(확대 0, 위아래 페더링) 띄워 양옆 인물이 잘리지 않게 하고, 폭 700px 이상 넓은 화면에서는 사진 한 장으로 히어로를 꽉 채웁니다.
- **실시간 현장 톡**: 홈 미니 입력창 또는 `#/live`에서 누구나 메시지를 남길 수 있습니다.
  2.5초 자동 폴링으로 다른 기기(휴대폰·PC)에서 보낸 메시지가 새로고침 없이 바로 표시되며, 기기 뱃지(모바일 · Android / PC · Windows …)로 어느 기기인지 구분됩니다.
  - 메시지는 DB `live_comments` 테이블에 저장되고, 100건까지 표시, 본인 또는 관리자만 삭제할 수 있습니다.
- **순회점검·조치사진 (`#/patrol`)**: 구역/게이트 선택, 점검 내용, **점검 전 / 조치 후 사진** 업로드(기존 `attachments` + `attachment_blobs`/`uploads` 재활용) 및 사진 카드 피드. 업로드 사진은 브라우저에서 긴 변 최대 1440px·JPEG quality 0.82 로 자동 축소(약 250~500KB)해 올리며, PDF·문서 등 비이미지 파일과 GIF(움짤)·이미 작은 사진은 원본 그대로 둡니다. 같은 축소가 공지·게시글 첨부 사진(`#/compose`)과 이슈 사진에도 적용됩니다.
- **이슈·조치 (`#/issues`)**: 이슈 리스트업 + 상태 필터(전체/미조치/조치중/조치완료) + 카드에서 원탭으로 상태 변경(미조치 → 조치중 → 조치완료 → 다시 열기) + 사진 첨부 신규 이슈 등록.
- **실시간 현장 날씨**: 홈 3×3 타일 바로 아래에 Open-Meteo 무료 API(키 불필요) 기반 날씨 위젯 — 화성 반월동/수원/오산/평택 선택, 현재 기온·상태·시간별 예보, 실패 시 저장값/재시도 폴백.
- 접속: `http://localhost:3000` (같은 사내 네트워크의 다른 PC에서는 `http://<서버 PC IP>:3000`).
- 테스트: `npm test` — 임시 DB로 서버를 띄워 ① curl 검증(241개 항목: 세션·권한·잠금·업로드·실시간톡·순회점검·이슈·TBM·보고서·안전자료실·PWA 파일·메일 응답)
  ② DOM 셰임 라우트 검증(66개 라우트) ③ 메일 발송 검증(42개: Brevo·Resend 규격·첨부 base64)을 차례로 돌립니다.
  PostgreSQL 모드까지 보려면 `npm install --no-save @electric-sql/pglite pglite-server` 후 `npm run test:pg`
  (로컬에서 같은 PostgreSQL 엔진을 띄워 설치·재시작·영속성까지 검사). 메일만 보려면 `npm run test:mail`.
- 클라우드(무료 호스팅)에 올리는 방법은 **`downloads/cloud-deploy-guide.md`** 를 보세요.
  클라우드에서는 `DATABASE_URL` 만 넣으면 PostgreSQL 모드로 동작합니다.

## 2. 샘플 계정 (임시비밀번호 — **화면에는 표시하지 않음**, 운영 전 반드시 변경)

| 아이디 | 사번 | 이름 | 권한 | 임시비밀번호 |
|---|---|---|---|---|
| `kim.dh` | TSS-2016-0301 | 김도현 | 최고관리자 (계정·감사로그) | `Tss-admin-2026!` |
| `park.sy` | TSS-2017-0801 | 박세윤 | 관리자 (작성·수정·삭제·업로드) | `Tss-manager-2026!` |
| `ms.song` | TSS-2019-0417 | 송민석 | 일반 (조회·확인) | `Tss-user-2026!` |
| `lee.jh` | TSS-2018-0501 | 이준호 | 일반 (조회·확인) | `Tss-user2-2026!` |

### 실기기 3대 동시 접속 테스트 계정 (신규 3개)

| 아이디 | 사번 | 이름 | 권한 | 임시비밀번호 |
|---|---|---|---|---|
| `test.phone` | TEST-0001 | 테스트-휴대폰 (① 휴대폰용) | 일반 | `Tss-phone-2026!` |
| `test.pc` | TEST-0002 | 테스트-집PC (② 집 컴퓨터용) | 일반 | `Tss-pc-2026!` |
| `test.wife` | TEST-0003 | 테스트-와이프 (③ 와이프 노트북용) | 일반 | `Tss-wife-2026!` |

- 이미 시드가 끝난 DB(운영 Neon 포함)에도 서버가 시작될 때 `ensureBootstrapped()` 가 **없는 테스트 계정만** `INSERT ... ON CONFLICT DO NOTHING` 으로 보충합니다(기존 데이터·계정·비밀번호는 그대로).
- 로그인 아이디 또는 **사번**으로 로그인할 수 있습니다.
- 비밀번호를 5회 잘못 입력하면 해당 계정이 **15분간 잠깁니다**(423 응답). 시간이 지나면 자동 해제됩니다.
- 계정을 바꾸려면 `seed.js` 의 `ACCOUNTS` 를 고친 뒤 `npm run seed`(DB 초기화) 또는 별도 도구로 해시를 갱신하세요.
- 운영 중 계정 추가·권한 변경·비번 초기화·퇴사자 비활성화는 관리자 화면 `#/admin/users`(7.9장)에서 합니다.
- 외부 회원가입 기능은 없습니다(계정 발급은 관리자가 직접).

## 3. 폴더 구조

```
projects/group-portal/
├─ server.js          Express API·인증·업로드·정적 서빙 (비즈니스 로직)
├─ db.js              ★ 모든 SQL 이 한 파일에 모여 있음 (DB 교체 시 이 파일만 교체)
├─ org.js             트리형 조직도 — 기본 부서 골격(HS2사업팀 등)·부서 경로(`>`) 파싱·계층 트리 생성
├─ mailer.js          순회점검·이슈 사진/내용 자동 메일 발송 (Brevo → Resend, HTTPS API)
├─ duties.js          안전보건 일정(#/duties) — 주기·다음 예정일 계산, 법정 기본 항목 16종(근거·원문 주소·확인 날짜)
├─ r2.js              Cloudflare R2(S3 호환) 오브젝트 스토리지 — Node 내장 crypto 로 SigV4 서명(외부 패키지 0)
├─ office.js          (v34) 공식 양식 문서 생성기 — 엑셀(.xlsx, ExcelJS)·워드(.docx, docx) · TBM 회의록(별첨3-8)·TBM 활동현황(별첨3-7)·안전지킴이 활동보고서(통합양식)·개선제안 심사표·위험요인 조사 21문항·위험성평가 6단계/우선순위 상수
├─ seed.js            시드 스크립트 (기존 데모 52건 등을 DB에 넣음)
├─ seed-data.json     기존 데모에서 추출한 원본 데이터 (scripts/extract-demo-data.mjs 로 재생성 가능)
├─ safety-seed.js     안전자료실(#/safety) 기본 자료 5건(v27)·기존 데모 안전자료 4분류 정리·체크리스트 CSV·KOSHA 공식 자료 3건(v28) — server.js ensureSafetyLibrary() · ensureSafetyLibraryKosha() 가 각각 1회 적용
├─ build.mjs          src/ 조각 → public/index.html 빌드
├─ start.sh           설치 확인 + .env 생성 + 첫 시드 + 서버 실행 (macOS/Linux)
├─ start-windows.bat  Windows용 실행 파일 (Node.js 확인 → 설치 → 실행 → 브라우저 열기)
├─ .env.example       환경변수 예시 (.env 로 복사)
├─ public/
│  ├─ index.html      빌드된 화면 (외부 의존 0 — 직접 수정하지 말 것)
│  ├─ manifest.webmanifest  홈 화면 앱 설치(PWA) 매니페스트 — start_url·scope "/"
│  ├─ sw.js           Service Worker (연결이 끊기면 마지막 화면 또는 안내 화면, /api/* 는 절대 캐시 안 함)
│  ├─ favicon.png
│  ├─ icons/          icon-192.png · icon-512.png · apple-touch-icon.png
│  ├─ images/hero-3d-team.webp · hero-3d-couple.webp · hero-3d-scanner.webp · hero-3d-lobby2~4.webp   홈 히어로 자동 순환 이미지(모바일용 *-portrait.webp · hero-3d-lobby-portrait.webp 포함 7종)
│  ├─ images/brand-htss-mark.webp  화면에 쓰는 공식 마크(4.5KB · 원본은 같은 이름의 png)
│  └─ assets/hero-team.svg      비상용(이미지 로드 실패 시) 폴백 일러스트
├─ src/               화면 소스 조각
│  ├─ 01_head.html(색·글자·간격 토큰), 02_appcss.html, 03_shell.html, 04_data.js, 07~10_app*.js
│  ├─ 02b_v40.css     화면 정돈 층 — build.mjs 가 </style> 바로 앞에 붙이므로 같은 선택자면 여기 규칙이 이긴다
│  ├─ 09b_inbox.js    할 일·알림·내 기록, 빠른 검색, 임시저장, 글씨 크기, 연결 끊김 안내
│  └─ 09c_duties.js   안전보건 일정, 상시평가 현황, 위험성 지도, 안전보건 월간 보고서
├─ scripts/
│  ├─ make-icons.py   홈 화면 아이콘 생성(Pillow) — npm run icons
│  ├─ verify-org.py   조직도·TBM 부서 일괄 초대 실브라우저(Playwright) 전수 점검 + 스크린샷
│  ├─ verify-tbm-v23.py  모바일 TBM 고도화(QR·프리셋·비로그인 현장 서명·메뉴/탭바) 실브라우저 점검 + 스크린샷
│  ├─ verify-about-v25.py  회사 소개(#/about) 정식 오픈 실브라우저 점검(메뉴→소개 전환·반응형·라이트/다크) + 스크린샷
│  ├─ verify-reports-v26.py  보고서·통계(#/reports) 정식 오픈 실브라우저 점검(기간 전환·CSV·인쇄·반응형·라이트/다크) + 스크린샷
│  ├─ verify-safety-v27.py  안전자료실(#/safety) 정식 오픈 실브라우저 점검(분류 필터·실시간 검색·상세·첨부 다운로드·반응형·라이트/다크) + 스크린샷
│  ├─ verify-safety-v28.py  안전자료실 KOSHA 공식 자료 3건·본문 URL 클릭 링크 실브라우저 점검(목록 20건·새 탭 열림·가로 넘침 0·라이트/다크) + 스크린샷
│  ├─ verify-v29.py         v29 현장 페이퍼리스 4대 실무 실브라우저 점검(홈 카드·등록·자필 서명·심사·확인·인쇄·라우트 순회·가로 넘침 0) + 스크린샷
│  ├─ verify-v30.py         v30 내비·홈 정리 실브라우저 점검(사이드 메뉴 0·탭바 3개·히어로 축소·4대 실무→실시간톡·순회/이슈 내비 숨김·의견청취 등록·직접 URL·대비 AA·라우트 순회) + 스크린샷
│  ├─ verify-v31.py         v31 홈 히어로 사진 자동 맞춤 실브라우저 점검(잘림 0·contain/cover+blur 두 겹·비율 자동 높이·크로스페이드 높이 튐 0·문구 여백·전체메뉴 4그룹) + 스크린샷
│  ├─ verify-v32.py         v32 홈 히어로 그림자·비녜트 제거 실브라우저 점검(box-shadow 0·배경 blur+원래 밝기·하단 얇은 페이드만·7장 문구 대비 AA 실측·v31 회귀) + 스크린샷
│  ├─ verify-v33.py         v33 공식 양식 2종(위험요인 조사 21문항 4카테고리·양호/불량·조건부 입력·인쇄/CSV · 산안위 위원회/최종 심사표 6항목 120점·절사평균·등급·적용 범위) 실브라우저 점검 + 스크린샷
│  ├─ verify-v34.py         (v34) 대회 제출급 무결점 점검 — TBM 회의록·안전지킴이 활동보고서·4대 실무 문서 일괄 출력(엑셀·워드·PDF·선택 인쇄) · CLS/깜빡임 0 · 360/390/1280 가로 넘침 0 · 44px 터치/대비 AA · 실제 파일 openpyxl/XML 무결성 · 더블클릭 방지 + 스크린샷
│  ├─ verify-v35.py         (v35 · ver.1) 번쩍임 전면 제거(제자리 갱신 opacity<1 0·DOM 유지·scrollY Δ0) · #/changelog · ver.1 배지 · HS2사업팀 아이콘/스플래시 · 홈 로고/블러0·cover · AA 대비 + 스크린샷
│  ├─ verify-v38.py         v38 홈 실시간 톡 미리보기 제거 · 전 기종 한 화면(100dvh) 자동 맞춤 실브라우저 점검(7개 뷰포트·390×844 라이트/다크·scrollHeight=innerHeight·탭바 위 4대 카드·히어로 자동 초점·#/live 탭 클릭·배지) + 스크린샷
│  ├─ verify-v39.py         v39 UI·디자인 전면 고도화 실브라우저 점검(7개 뷰포트 홈 실측·탭 표시선 걸침 0·4대 실무 카드/버튼 클릭 opacity<1 0프레임·scrollY Δ0·한글 파일 첨부 UI(.fup)+인라인 썸네일·전 라우트 가로 넘침/콘솔 오류 0·대비 AA·changelog) + 스크린샷
│  ├─ backup.js       백업 스크립트
│  └─ set-password.js 샘플 계정 비밀번호 변경(관리용)
├─ uploads/           첨부 저장소 (정적 공개 X, .gitignore)
├─ data/              SQLite 파일 (portal.db, .gitignore)
└─ test/
   ├─ run-all.mjs     SQLite 모드 전체 검증 실행기 (npm test)
   ├─ verify-curl.sh  curl + 쿠키 항아리 검증 (세션 공유·403·잠금·업로드·감사로그·PWA 파일·메일 응답)
   ├─ smoke.mjs       기존 방식의 DOM 셰임 라우트 렌더 검증
   ├─ mail.mjs        메일 발송 검증 (로컬 스텁으로 Brevo·Resend 규격·첨부 base64 확인)
   ├─ r2.mjs          Cloudflare R2 저장 모드 검증 (모의 S3 서버 — 업로드·조회·다운로드·삭제·메일·재시작 유지)
   └─ pg-smoke.cjs    PostgreSQL 모드 검증 (npm run test:pg — 설치·재시작·영속성 포함)
```

## 4. 환경변수 (`.env`, 예시는 `.env.example`)

| 변수 | 기본 | 설명 |
|---|---|---|
| `DATABASE_URL` | (없음) | **있으면 PostgreSQL, 없으면 SQLite.** 예: `postgresql://...neon.tech/neondb?sslmode=require` |
| `PORT` | 3000 | 서버 포트 (클라우드는 호스팅이 자동 지정) |
| `HOST` | 0.0.0.0 | 같은 네트워크 다른 PC 접속 허용. 로컬만 쓰려면 `127.0.0.1` |
| `DB_PATH` | ./data/portal.db | SQLite 파일 경로 (SQLite 모드에서만 사용) |
| `UPLOAD_DIR` | ./uploads | 첨부 저장 폴더 (SQLite 모드에서만 사용) |
| `SESSION_HOURS` | 8 | '이 기기 유지' 꺼짐일 때 세션 유지 시간 |
| `KEEP_DAYS` | 14 | '이 기기 유지' 켜짐일 때 유지 일수 |
| `COOKIE_SECURE` | false | HTTPS 운영 시 `true` (클라우드에서는 **true**) |
| `TRUST_PROXY` | false | Nginx·클라우드 호스팅 뒤에 둘 때 `true` (클라우드에서는 **true**) |
| `AUTO_SEED` | true | 빈 DB일 때 자동 시드. 운영에서는 `false` 권장 |
| `BREVO_API_KEY` | (없음) | **있으면 메일 발송이 켜집니다(1순위).** Brevo > SMTP & API > API Keys 에서 발급 |
| `RESEND_API_KEY` | (없음) | Brevo 키가 없을 때 쓰는 대안(2순위). Resend API Keys |
| `MAIL_FROM` | 인증/기본 주소 | 보내는 사람. 예: `휴먼TSS 포털 <minseok1004.song@humantss.com>` — **Brevo 에서 인증한 주소여야 발송됩니다** |
| `DEFAULT_REPORT_EMAIL` | minseok1004.song@humantss.com | 점검·이슈 자동 메일을 받을 **기본** 주소. 포털 `#/me` 에서 받는 주소를 바꾸면 DB(`app_settings.report_email`) 값이 이 환경변수보다 우선합니다 |
| `MAIL_MAX_ATTACH_MB` | 6 | 한 통에 첨부할 원본 사진 총 용량 상한(초과분은 본문에 이름만 적고 제외) |
| `BREVO_API_URL` / `RESEND_API_URL` | 공식 주소 | 테스트용 스텁 주소로 바꿀 때만 사용(`test/mail.mjs`) |
| `R2_ACCOUNT_ID` | (없음) | Cloudflare 계정 ID. 아래 4개가 **모두** 있으면 첨부를 Cloudflare R2 에 영구 저장 |
| `R2_ACCESS_KEY_ID` | (없음) | R2 API 토큰의 Access Key ID (R2 → Manage API Tokens → Object Read & Write 권한) |
| `R2_SECRET_ACCESS_KEY` | (없음) | R2 API 토큰의 Secret Access Key |
| `R2_BUCKET` | (없음) | R2 버킷 이름 (예: `htss-portal-photos`) |
| `R2_ENDPOINT` | `https://<R2_ACCOUNT_ID>.r2.cloudflarestorage.com` | (선택) 엔드포인트 재정의 — 테스트용 모의 서버(`test/r2.mjs`)에서만 사용 |

## 5. API 목록 (최소 요구 + 보조)

모든 응답은 JSON이며 실패 시 `{ "ok": false, "error": "한국어 메시지", "code": "..." }` 입니다.

| 메서드 | 경로 | 권한 | 설명 |
|---|---|---|---|
| GET | `/api/health` | 누구나 | 서버·DB 살아 있는지 (`{ok:true, mode:'pg'|'sqlite'}`) — 클라우드 상태 확인용 |
| POST | `/api/login` | 누구나 | `{id, pw, keep}` → 세션 쿠키 발급 |
| POST | `/api/logout` | 로그인 | 세션 삭제 |
| GET | `/api/me` | 로그인 | 내 정보 + 내 확인기록(`reads`). 앱을 새로 열거나 새로고침할 때 호출되며, 감사로그에 `auth.visit`('포털 접속')을 남긴다 — 같은 사용자의 최근 `auth.login`/`auth.visit` 이 10분 이내면 건너뜀(10분 쿨다운) |
| GET | `/api/org` | 로그인 | **트리형 조직도**(`#/about/org`) — 활성 계정(비번 해시 제외)을 부서 경로(`team`/`part` 또는 `>` 구분 경로) 기준으로 계층 트리화. 사진의 HS2사업팀 기본 부서 골격(나노1~3그룹·화성1팀 7파트·화성2/3팀·미래기술·2지원·대표이사·HS1/3/4사업팀·노동조합)은 계정이 없어도 인원 0 으로 내려가고 계정이 생기면 상위 부서 인원이 자동 합산됩니다. 응답: `{ok,total,departments,tree:[{name,path,members,children,count,directCount}]}` — 구성원 `{id,loginId,sabun,name,team,part,shift,position,role,empStatus,isSelf}` |
| GET | `/api/bootstrap` | 로그인 | 화면 초기 데이터 일괄(게시글·구성원·게이트·순찰·근무표·알림) + `noticeStats`(공지별 `{read, total}` — 카드의 `읽음 N / 전체 M명`) + `tbmPending`(내 서명 대기 TBM 건수) |
| GET | `/api/posts?cat=&q=&page=&per=&kind=&sort=&pin=` | 로그인 | 게시글 목록·검색·페이지 — 안전자료실은 `kind=safety` 로 조회하며 분류(`cat=보안장비·검색|SOP·매뉴얼|비상·안전수칙|교육·체크리스트`)·검색(`q=`)·필독(`pin=1`)을 그대로 씁니다 |
| GET | `/api/posts/:id` | 로그인 | 상세(조회수 +1) |
| POST | `/api/posts` | 관리자·최고관리자 | 게시글 작성 |
| PUT | `/api/posts/:id` | 관리자·최고관리자 | 수정 |
| DELETE | `/api/posts/:id` | 관리자·최고관리자 | 삭제 (일반 계정은 403) |
| POST | `/api/posts/:id/read` | 로그인 | `{checked:true/false}` 확인 기록 |
| POST | `/api/notices/:id/read` | 로그인 | 공지 상세 진입 시 자동 읽음 기록(`notice_reads`) — 공지사항만(그 외 400 `NOT_NOTICE`), 처음 읽은 시각만 유지, 감사로그 `notice.read`, 응답 `{firstRead, readCount, total}` |
| GET | `/api/notices/:id/reads` | 관리자·최고관리자(일반 403) | 공지 읽음 현황 — 읽은 인원(`readers`, `readLabel`) + 미열람자 명단(`unread`) + 활성 계정 기준 전체 인원 |
| GET | `/api/notices/:id/reads.csv` | 관리자·최고관리자(일반 403) | 읽음 현황 CSV(UTF-8 BOM, `hs2-notice-<id>-reads.csv`) — 미열람 먼저, 이름·사번·아이디·소속·근무조·읽음여부·읽은시각 |
| GET | `/api/handovers?zone=&shift=&limit=` | 로그인 | 구역별 교대 인수인계 목록(최신순, `canAck`·`acked`·`ackLabel` 포함) |
| POST | `/api/handovers` | 로그인 | `{zone, shift, content}` — 구역(정문·서문·검색대·주차장·계단실·옥상·기타)·근무조(주간·야간·교대), 1000자 이하, 감사로그 `handover.create` |
| POST | `/api/handovers/:id/ack` | 로그인 | 인계 확인 — 작성자 본인은 400 `SELF_ACK`, 다음 조 근무자가 확인하면 `ack_by_id`·`ack_by_name`·`ack_at` 기록(감사로그 `handover.ack`, 중복 확인은 `unchanged:true`) |
| POST | `/api/feedback` | 로그인 | `{category, content}` — 분류 `오류`/`건의`, 1000자 이하 → `feedbacks` 접수(`open`), 감사로그 `feedback.create` |
| GET | `/api/admin/feedbacks?status=open|done` | 관리자·최고관리자(일반 403) | 포털 오류·건의 접수 목록 + 요약(접수/처리완료) |
| PATCH | `/api/admin/feedbacks/:id` | 관리자·최고관리자(일반 403) | `{status: done|open}` — 처리완료 전환 시 `resolved_at` 기록, 감사로그 `feedback.status` |
| GET | `/api/tbm` | 로그인 | 모바일 TBM 목록 — 관리자는 전체(초대 `inviteCount`·서명 `signedCount`·현장 서명 `guestCount`·`signedTotal`·`pct`·내 미서명 여부 `pending`), 일반 근무자는 본인이 초대된 TBM만(`mySigned`·`canSign`), `pendingCount`·`summary`(오늘 개설·진행 중·내 서명 대기·총 서명 완료)·`zones` |
| GET | `/api/tbm/public/:code` | 비로그인(공개) | 공유 코드 TBM 의 제목·일자·구역·작업내용·위험요인·안전대책·상태·`guestSignCount` 만(초대자·개설자 정보 없음) — 비허용 403 `GUEST_SIGN_DISABLED`, 없음 404 |
| POST | `/api/tbm/public/:code/sign` | 비로그인(공개) | `{teamName, empNo, name, signatureData}` — 현장(QR·링크) 자필 서명. 마감 400 `TBM_CLOSED` · 비허용 403 · 중복 `(empNo,name)` 400 `ALREADY_SIGNED`, 감사로그 `tbm.guest_sign` |
| GET | `/api/tbm/:id/qr.svg` | 관리자·최고관리자 | TBM 공유 QR코드 SVG(외부 패키지 0 · `/tbm-sign/<share_code>` 인코딩) |
| PATCH | `/api/tbm/:id/guest-sign` | 관리자·최고관리자 | `{allowGuestSign}` — QR·링크 비로그인 서명 허용/차단 전환 |
| GET | `/api/tbm/:id` | 로그인 | TBM 상세 — 관리자는 초대자 전원(`invites`·`signatureData`·`signedLabel`·미서명자·현장 서명 `guestSignatures`·합산 `progress`), 일반은 본인 초대/서명 정보만(`invite`·`canSign`), 비초대 일반 403 |
| GET | `/api/tbm/invitees` | 관리자·최고관리자(일반 403) | TBM 초대 대상자 후보 — 활성 계정 목록(`id·name·sabun·loginId·team·part·shift·position·empStatus·role`) + 소속(`teams`)·근무조(`shifts`) 필터 + 부서·파트별 일괄 선택용 조직 트리(`org`, `/api/org`와 같은 노드 구조·구성원 id 포함) |
| POST | `/api/tbm` | 관리자·최고관리자(일반 403) | `{title, tbmDate, zone, workContent, hazards, safetyMeasures, inviteUserIds[]}` — 구역(정문·서문·검색대·주차장·계단실·옥상·기타), 활성 계정만 초대, 201 + 상세 응답, 감사로그 `tbm.create` |
| GET | `/api/tbm/:id` | 로그인 | TBM 상세 — 관리자는 초대자 전원(`invites`·`signatureData`·`signedLabel`·미서명자·`progress`), 일반은 본인 초대/서명 정보만(`invite`·`canSign`), 비초대 일반 403 |
| POST | `/api/tbm/:id/sign` | 로그인(초대된 근무자) | `{signatureData}` — `data:image/png;base64,...`(360×160 자필 서명 PNG DataURL, 200KB 이하) 제출. 미초대 403 · 마감 400 `TBM_CLOSED` · 중복 400 `ALREADY_SIGNED` · 잘못된 서명 400 `BAD_SIGNATURE`/`EMPTY_SIGNATURE`/`SIGNATURE_TOO_LARGE`, 감사로그 `tbm.sign` |
| GET | `/api/tbm/:id/qr.svg` | 관리자·최고관리자 | TBM 공유 QR코드 SVG(외부 패키지 없는 로컬 생성 · `/tbm-sign/<share_code>` 인코딩 · `?size=120~720`) |
| PATCH | `/api/tbm/:id/status` | 관리자·최고관리자(일반 403) | `{status: open|closed}` — 마감 ↔ 다시 열기(같은 상태 `unchanged:true`), 감사로그 `tbm.status` |
| GET | `/api/tbm/:id/export.csv` | 관리자·최고관리자(일반 403) | TBM 참석·서명부 CSV(UTF-8 BOM, `hs2-tbm-<id>-signatures.csv`) — 번호·구분(초대 직원 / 현장 서명(QR))·TBM제목·TBM일자·구역·이름·사번·아이디·소속·파트·근무조·서명여부·서명시각(미서명 먼저, 이어서 현장 서명), 감사로그 `tbm.export` |
| GET | `/api/admin/backup.json` | 관리자·최고관리자(일반 403) | 전체 데이터 백업 JSON 파일(`hs2-portal-backup-YYYYMMDD.json`) — 공지·읽음·순회점검·이슈·실시간톡·교대 인수인계·건의함·모바일 TBM(`tbmSessions`·`tbmInvites`, 자필 서명 이미지 포함)·v29 신규 3종(`safetyProposals`·`riskOpinions`·`keeperLogs`, 자필 서명 이미지 포함)·계정 목록(비밀번호 해시·세션 토큰·잠금 정보 제외), 감사로그 `admin.backup`('전체 데이터 백업') |
| POST | `/api/uploads` | 관리자·최고관리자 | multipart `file` 1개, 10MB 이하, 허용 확장자만 |
| GET | `/api/attachments/:id/download` | 로그인 | 첨부 다운로드(attachment 헤더) |
| GET | `/api/members` | 로그인 | 구성원 |
| GET | `/api/shifts?week=0` | 로그인 | 주간 근무표(기준 주 2026-12-14, ±주) |
| GET | `/api/patrols` | 로그인 | 순찰 요약·기록 |
| GET | `/api/audit?limit=100` | 최고관리자 | 감사로그 |
| GET | `/api/live-comments?limit=100` | 로그인 | 실시간 현장 톡 최근 100건(`{ok, incremental:false, comments, latestId}`) |
| GET | `/api/live-comments?after_id=123` | 로그인 | 증분 조회 — 해당 id 보다 새 메시지만(`{ok, incremental:true, comments, latestId}`) |
| POST | `/api/live-comments` | 로그인 | `{content, deviceLabel?}` — 500자 이하, 기기 라벨은 UA 자동 감지 또는 안전한 짧은 문자열 |
| DELETE | `/api/live-comments/:id` | 로그인 | 본인 메시지 또는 관리자만 삭제(남의 메시지는 403) |
| POST | `/api/photos` | 로그인 | 현장 사진 1장 업로드(multipart `file`, jpg/png/gif/webp, 10MB) → `attachment.id` · `viewUrl` |
| GET | `/api/attachments/:id/view` | 로그인 | 사진 인라인 미리보기(이미지 첨부만, `Content-Disposition: inline`) |
| GET | `/api/patrol-inspections` | 로그인 | 순회점검·조치사진 피드(최근 100건, 전/후 사진 URL 포함) |
| POST | `/api/patrol-inspections` | 로그인 | `{zone, content, beforeAttachmentId?, afterAttachmentId?, deviceLabel?}` |
| GET | `/api/issues?status=open|doing|done` | 로그인 | 이슈 목록(미조치 → 조치 중 → 조치 완료 순) |
| POST | `/api/issues` | 로그인 | `{title, description?, location?, photoAttachmentId?}` — 초기 상태 `open`(미조치) |
| PATCH | `/api/issues/:id/status` | 로그인 | `{status: open|doing|done}` — 원탭 상태 변경, 완료 시 `resolved_at` 기록 |
| GET | `/api/mail/status` | 로그인 | 메일 발송 설정 상태 `{configured, provider, providerLabel, from, to, toSource, fallbackTo, transport:'https-api'}` — **키 값은 내려주지 않음**. `toSource`: `db`(포털에서 바꾼 주소) / `env`(`DEFAULT_REPORT_EMAIL`) / `default` |
| PUT | `/api/mail/recipient` | 관리자 | `{email}` — 받는 이메일 주소를 바꿔 `app_settings.report_email` 에 저장(형식 검증, 잘못되면 400 `BAD_EMAIL`/`EMPTY_EMAIL`). 감사로그 `mail.recipient.update` 기록. 저장 즉시 테스트 메일·순회점검·이슈 메일 대상이 바뀜 |
| POST | `/api/mail/test` | 로그인 | 테스트 메일 발송. 미설정이어도 **200 + `mailStatus:'skipped_not_configured'`** 와 설정 방법 안내 |
| POST | `/api/me/password` | 로그인 | 본인 비밀번호 변경 `{currentPassword, newPassword}` — 현재 비번 확인, 새 비번 4자 이상·현재/사번과 다름, 다른 기기 세션 종료, 감사로그 `user.password.change` |
| GET | `/api/admin/users?q=&team=&active=1|0&mustChange=1&role=admin` | 관리자·최고관리자 | 전체 계정 목록(비밀번호 해시 제외) + 요약(전체/활성/비활성/초기비번 미변경/관리자/팀별 인원) |
| POST | `/api/admin/users` | 관리자·최고관리자 | 개별 직원 추가 `{empNo, name, team?, part?, shift?, role?, username?, initialPassword?}` — 아이디=사번(기본), 초기 비번=사번(기본), `must_change_password=1` |
| POST | `/api/admin/users/import` | 관리자·최고관리자 | 엑셀(.xlsx/.xls)·CSV 일괄 등록(multipart `file`, `duplicate=skip|update`, 10MB). 사번/사원번호·성명/이름·부서/팀·파트·근무조·권한 컬럼 자동 인식, 사번 반복행은 한 명으로 합침. 신규 계정은 **아이디=사번, 초기 비밀번호=사번, `must_change_password=1`** |
| PATCH | `/api/admin/users/:id` | 관리자·최고관리자 | `{name?, team?, part?, shift?, position?, role?:'user'|'admin', active?:true|false, unlock?:true}` — 본인 권한 해재·비활성화 불가, 비활성화 시 기존 세션 종료 |
| POST | `/api/admin/users/:id/reset-password` | 관리자·최고관리자 | 비밀번호를 사번으로 초기화 + `must_change_password=1` + 기존 세션 종료(본인 계정은 불가) |
| GET | `/api/admin/users/import-template.csv` | 관리자·최고관리자 | 일괄 등록 샘플 CSV 양식 다운로드 |
| GET | `/api/admin/overview` | 관리자·최고관리자(일반 403) | 운영 현황 대시보드 — 가입·비밀번호 변경 현황(전체/활성/비활성/미변경/활성 세션/최근 24시간 로그인 `logins24h`·포털 접속 `visits24h`/팀별), 저장소(R2 10GB·DB 0.5GB 기준 사용률·남은 용량, R2 파일 건수·용량, 전체 첨부), 포털 활동 요약(오늘/최근 7일/누적: 순회점검·이슈 상태별·실시간 톡·게시글·열람) |
| GET | `/api/admin/activity?q=&category=&from=&to=&limit=50&offset=0` | 관리자·최고관리자(일반 403) | 750명 활동 이력(`audit_logs` + `users` 조인, 최신순). `category`: `all`/`auth`/`patrol`/`issue`/`live`/`post`/`handover`/`feedback`/`tbm`/`admin`, `from`·`to` 는 한국시간 `YYYY-MM-DD`(포함), `limit` 최대 200 |
| GET | `/api/admin/activity.csv?…같은 필터…` | 관리자·최고관리자(일반 403) | 활동 이력 CSV 다운로드(UTF-8 BOM, `Content-Disposition: attachment; filename="hs2-activity-log.csv"`, 최대 10,000행) |
| GET | `/api/proposals?status=&category=&q=` | 로그인 | 산업안전보건위원회 개선제안 목록(`safety_proposals`) — 상태 필터(`submitted`/`reviewing`/`adopted`/`hold`)·분류 필터·검색, `summary{total,submitted,reviewing,adopted,hold,pending}`, `categories`·`statuses`·`grades` 메타. 잘못된 상태/분류 400 `BAD_STATUS`·`BAD_CATEGORY` |
| POST | `/api/proposals` | 로그인 | 개선제안 작성 — `title`·`category`(작업환경 개선/보호구·안전장비/시설·설비/절차·교육/아차사고 예방)·`zone`·`problem`·`plan`(필수)·`effect`·`photoAttachmentId`(선택, `POST /api/photos` 사진), 상태 `submitted`(접수대기), 감사로그 `proposal.create`. 검증 400 `EMPTY_TITLE`·`BAD_CATEGORY`·`EMPTY_PROBLEM`·`EMPTY_PLAN`·`BAD_PHOTO` |
| GET | `/api/proposals/:id` | 로그인 | 개선제안 상세(사진 `photoUrl` 포함), 없으면 404 `NOT_FOUND` |
| PATCH | `/api/proposals/:id/review` | 관리자·최고관리자(일반 403) | 산안위 등급 심사 — `status`(submitted/reviewing/adopted/hold)·`grade`(S/A/B/C/보류)·`score`(0~100 정수)·`review`(심사평)·`rewardPlan`(포상/적용계획), 심사자·심사일시 기록, 감사로그 `proposal.review`. `grade=보류`만 보내면 `hold`, `adopted`+`보류` 등급 모순은 400 `BAD_GRADE`·`BAD_SCORE`·`BAD_STATUS` |
| GET | `/api/proposals/export.csv` | 관리자·최고관리자(일반 403) | 개선제안 CSV(UTF-8 BOM · `hs2-safety-proposals.csv` · 20열: 번호·접수일시·상태·등급·심사점수·분류·구역·제목·현황·문제점·개선방안·기대효과·작성자·아이디·사번·부서·사진·심사평·포상·적용계획·심사자·심사일시), 감사로그 `proposal.export` |
| POST | `/api/proposals/:id/reviews` | 관리자·최고관리자(일반 403) | (v33) 위원회 심사표 1명분 저장 — `reviewerName`·`reviewDate`·`excluded`(제척)·`excludedReason`·`scores{validity,creativity,efficiency,contribution,continuity,effort}`(항목별 0~배점·0.1 단위)·`memo`. 같은 성명이면 수정, `reviewId` 로 지정 수정. 총점(120)은 서버 계산, 접수대기 제안은 심사중으로 자동 전환 |
| DELETE | `/api/proposals/:id/reviews/:rid` | 관리자·최고관리자(일반 403) | (v33) 위원회 심사표 삭제 |
| PATCH | `/api/proposals/:id/final` | 관리자·최고관리자(일반 403) | (v33) 최종 심사표 확정 — `chairName`·`finalDate`·`appliedScope`(전 그룹/일부 그룹/사업팀 내/해당 그룹/해당 없음)·`reviewOpinion`·`adjustedGrade`(가/나/다/라, ''=자동). 확정 시 상태 `adopted`(보류 제외), `'전 그룹·일부 그룹'`은 `award:true`(대표이사 시상 대상) |
| GET | `/api/proposals/export-reviews.csv` | 관리자·최고관리자(일반 403) | (v33) 위원회 심사표 CSV(UTF-8 BOM · `hs2-proposal-committee-sheets.csv`) — 번호·제목·심사일·심사위원·제척 여부·제척 사유·타당성(15)·창의성(20)·효율성(25)·기여도(25)·지속성(20)·노력 정도(15)·총점(120)·비고 |
| GET | `/api/proposals/export-final.csv` · `/api/proposals/:id/export-final.csv` | 관리자·최고관리자(일반 403) | (v33) 최종 심사표 CSV(`hs2-proposal-final-sheets.csv`) — 번호·심사일·심사위원장·제목·6개 항목 절사평균·총점(120)·등급·조정 등급·적용 등급·적용 범위·검토 의견·유효 위원·제척 위원·평균 방식 |
| GET | `/api/risk-opinions?status=&level=&q=&patrolId=` | 로그인 | 위험성평가 근로자 의견청취 목록(`risk_opinions`) — 상태(`open` 검토 중/`linked` 순회점검 연계/`resolved` 조치 완료)·위험수준(`high`/`mid`/`low`)·검색, `summary{total,open,linked,resolved,high,mid,low,pending}`, `levels`·`statuses` 메타 |
| POST | `/api/risk-opinions` | 로그인 | 의견 등록 — `zone`·`hazard`(유해·위험요인)·`level`(high/mid/low)·`opinion`·`photoAttachmentId`·`patrolId`(선택, 기존 순회점검 연계 시 상태 `linked`)·`signatureData`(자필 서명 PNG DataURL, 휴대폰 손가락 패드), 감사로그 `risk.create`. 검증 400 `EMPTY_ZONE`·`EMPTY_HAZARD`·`BAD_LEVEL`·`EMPTY_SIGNATURE`·`BAD_SIGNATURE`·`SIGNATURE_TOO_LARGE`·`BAD_PATROL` |
| GET | `/api/risk-opinions/:id` | 로그인 | 의견 상세 + 연계 순회점검 요약(`patrol{id,zone,content,createdLabel}`), 없으면 404 |
| PATCH | `/api/risk-opinions/:id` | 관리자·최고관리자(일반 403) | 관리자 검토·조치 — `status`(open/linked/resolved)·`actionResult`(조치결과/답변, `resolved` 시 필수)·`patrolId`(연계/해제, 상태 미지정 시 `linked`/`open` 자동), 조치자·조치일시 기록, 감사로그 `risk.update`. 400 `EMPTY_ACTION`·`BAD_STATUS`·`BAD_PATROL` |
| GET | `/api/risk-opinions/export.csv` | 관리자·최고관리자(일반 403) | 의견청취 CSV(UTF-8 BOM · `hs2-risk-opinions.csv` · 18열: 번호·등록일시·상태·위험수준·구역·유해·위험요인·근로자의견·작성자·아이디·사번·부서·사진·연계순회점검·연계점검구역·조치결과·답변·조치자·조치일시·자필서명(제출)), 감사로그 `risk.export` |
| GET | `/api/risk-opinions/export-checklist.csv` | 관리자·최고관리자(일반 403) | (v33) 공식 양식 「위험요인 조사(사업장 순회점검)」 21문항 CSV(UTF-8 BOM · `hs2-risk-checklist.csv`) — 번호·점검일·소속·조사 업무 또는 점검 장소·근로자 성명·구분·점검내용(공식 원문)·양호/불량·문제점/개선방향·위험정도·작성자·상태 (기록당 21행) |
| GET | `/api/keeper-logs?status=&date=&from=&to=&q=` | 로그인 | 안전지킴이 활동일지 목록(`keeper_logs`) — 상태(`pending` 확인 대기/`confirmed` 확인 완료)·활동일(`date=YYYY-MM-DD`)·기간·검색, `summary{total,pending,confirmed,today}`, `items`(현장 6대 점검항목 메타)·`states`·`statuses` |
| POST | `/api/keeper-logs` | 로그인 | 활동일지 제출 — `logDate`(기본 오늘 KST)·`shift`(주간/야간/교대)·`zone`·`items{ppe,equip,floor,fire,exit,thermal}`(각 `ok` 양호/`warn` 주의/`bad` 불량, 빠진 항목은 `ok`)·`guidance`(계도·시정)·`notes`·`photoAttachmentId`·`signatureData`(지킴이 자필 서명 PNG DataURL), 상태 `pending`, 감사로그 `keeper.create`. 검증 400 `BAD_DATE`·`BAD_SHIFT`·`EMPTY_ZONE`·`BAD_ITEM`·`EMPTY_SIGNATURE`·`BAD_SIGNATURE`·`BAD_PHOTO` |
| POST | `/api/keeper-logs` (v34 확장) | 로그인 | 통합양식 필드 추가 허용 — `hireDate`·`activityPeriod`·`surveyResult`·`actionContent`·`requestContent`·`nearMissShare`·`hazardFactor`·`hazardType`·`likelihood`(1~5)·`severity`(1~4)·`afterLikelihood`·`afterSeverity`·`measures`(1~4 다중)·`photoBefore1~2`·`photoAfter1~2`·`photoNear1~2`·`photoNote`·`proposal{linked,kind,topic,purpose,current,problem,plan,effect,grade}` → 위험성 크기 자동 계산(6단계 라벨) · `proposal.linked=true` 면 `safety_proposals` 자동 생성 후 `proposal_id` 연결(기존 6대 항목·서명 필수 검증 유지)
| GET | `/api/keeper-logs/:id` | 로그인 | 활동일지 상세, 없으면 404 |
| PATCH | `/api/keeper-logs/:id/confirm` | 관리자·최고관리자(일반 403) | 관리자 일지 확인 — `comment`(확인 코멘트), 확인자·확인일시 기록(이미 확인된 일지는 `unchanged:true`), 감사로그 `keeper.confirm` |
| GET | `/api/keeper-logs/export.csv` | 관리자·최고관리자(일반 403) | 안전지킴이 CSV(UTF-8 BOM · `hs2-keeper-logs.csv` · 23열: 번호·활동일·근무조·구역·지킴이·아이디·사번·부서·①~⑥ 6대 항목(양호/주의/불량)·계도·시정 내용·특이사항·사진·자필서명(제출)·확인상태·확인 코멘트·확인자·확인일시·제출일시), 감사로그 `keeper.export` |
| PATCH | `/api/tbm/:id/record` | 관리자·최고관리자(일반 403) | (v34) TBM 회의록 보완(별첨3-8) — `activityStart`·`activityEnd`(HH:MM)·`targetPost`·`focusHazard`·`focusMeasure`·`preCheckNote`·`postResultNote`·`absenteeNote`·`dailyChecks{riskAssessment,fitness,ppe,sop,hazardAware}`(Y/N)·`hostSignatureData`(PNG DataURL)·`photo1AttachmentId`·`photo2AttachmentId`. 보낸 필드만 수정, 없으면 400 `EMPTY` |
| GET | `/api/tbm/export.xlsx?from=&to=&zone=` | 관리자·최고관리자(일반 403) | (v34) 별첨3-7 「사업장 TBM 활동 현황」 엑셀 — 열 순서 `NO·사업팀·그룹·부서명·활동일자·활동시간·대상 Post·대상자·참석자·미참자·TBM 주관·사진1·사진2·회의록 작성(Y/N)·비고` · 파일명 `hs2-tbm-activity-status-YYYYMMDD.xlsx` |
| GET | `/api/tbm/export.docx?from=&to=&zone=` · `/api/tbm/:id/export.docx` | 관리자·최고관리자(일반 403) | (v34) TBM 회의록(별첨3-8) 워드 — 일괄은 건당 1페이지(페이지 나눔) · 건별 `hs2-tbm-minute-ID.docx` |
| GET | `/api/tbm/export-data?from=&to=&zone=&ids=` | 관리자·최고관리자(일반 403) | (v34) TBM 일괄 PDF 인쇄용 JSON(회의록 필드·참석자 서명·사진 URL 포함) |
| GET | `/api/proposals/export.xlsx?from=&to=&dept=` | 관리자·최고관리자(일반 403) | (v34) 개선제안 관리양식 엑셀 4시트 — `요약`·`제안 목록`·`위원회 심사표`·`최종 심사표`(절사평균·등급·적용 범위·검토 의견) |
| GET | `/api/proposals/export.docx?from=&to=&dept=` · `/api/proposals/:id/export.docx` | 관리자·최고관리자(일반 403) | (v34) 위원회/최종 심사표 워드 — 일괄 페이지 나눔 · 건별 `hs2-proposal-ID-sheets.docx` |
| GET | `/api/proposals/export-data?from=&to=&ids=` | 관리자·최고관리자(일반 403) | (v34) 개선제안 일괄 PDF 인쇄용 JSON(선택 `ids` 지원) |
| GET | `/api/risk-opinions/export.xlsx?from=&to=&zone=` | 관리자·최고관리자(일반 403) | (v34) 위험요인 조사 관리 엑셀 — `요약` 시트 + 건별 21문항 시트(`조사 #id` · 공식 5열: 구분·점검내용·양호/불량·문제점/개선방향·위험정도) |
| GET | `/api/risk-opinions/export.docx?from=&to=&zone=` · `/api/risk-opinions/:id/export.docx` | 관리자·최고관리자(일반 403) | (v34) 위험요인 조사 21문항 워드 — 일괄 페이지 나눔 · 건별 `hs2-risk-checklist-ID.docx` |
| GET | `/api/risk-opinions/export-data?from=&to=&zone=` | 관리자·최고관리자(일반 403) | (v34) 위험요인 조사 일괄 PDF 인쇄용 JSON(21문항·서명·요약) |
| GET | `/api/keeper-logs/export.xlsx?from=&to=&zone=` | 관리자·최고관리자(일반 403) | (v34) 안전지킴이 활동보고서 엑셀 — `요약`·`활동보고서`(35열: 기본정보·활동내용·위험성 크기/수준·개선 후·우선순위·사진·개선제안 연계) |
| GET | `/api/keeper-logs/export.docx?from=&to=&zone=` · `/api/keeper-logs/:id/export.docx` | 관리자·최고관리자(일반 403) | (v34) 안전지킴이 활동보고서(통합양식 Ⅰ~Ⅴ) 워드 — 일괄 페이지 나눔 · 건별 `hs2-keeper-report-ID.docx` |
| GET | `/api/keeper-logs/export-data?from=&to=&zone=` | 관리자·최고관리자(일반 403) | (v34) 안전지킴이 일괄 PDF 인쇄용 JSON(6단계 `riskLevels`·우선순위 `measureDefs` 포함) |
| GET | `/api/work-summary` | 로그인 | 홈 4대 실무 바로가기 카드 실시간 건수 — `proposals{total,pending}`, `risk{total,pending}`, `keeper{total,today,pending}`, `tbm{total,open,pending}`(내 미서명). `GET /api/bootstrap` 응답에도 `work` 로 포함 |
| GET | `/api/inbox/count` | 로그인 | (v40) 종 버튼·홈의 할 일 띠에 쓰는 요약 — `inbox{todoCount,unread,first}`. `GET /api/bootstrap` 에도 같은 값이 들어 있다 |
| GET | `/api/inbox` | 로그인 | (v40) 할 일과 알림 — `todos[{key,type,title,body,status,tone,link}]`(서명·확인·심사·법정 일정 등을 실제 기록에서 그때그때 계산) · `notifications[…]`(최근 60건) |
| POST | `/api/notifications/read` | 로그인 | (v40) `{ids:[…]}` 또는 `{all:true}` → `{changed,unread}` — 본인 알림만 바뀌고 다른 사람의 번호는 무시 |
| GET | `/api/my-records` | 로그인 | (v40) 내가 올린 제안·의견·활동보고서·인수인계·TBM 서명의 진행 단계 `items[{type,title,steps,step,done,statusLabel,link}]` + `waiting` |
| GET | `/api/duties` | 관리자·최고관리자(일반 403) | (v40) 안전보건 일정 `items` + `summary{total,late,soon,ok}` + 법정 기본 항목 `templates`(이미 넣은 것은 `imported:true`) + 근거를 확인한 날짜 `basisCheckedAt` |
| POST | `/api/duties` | 관리자·최고관리자(일반 403) | (v40) 일정 추가 — `title`·`category`·`cycle`(once/weekly/monthly/quarterly/half/yearly/biennial)·`nextDue`·`ownerName`·`basis`·`basisUrl`·`note`·`checkNeeded`. 오류 `EMPTY_TITLE`·`TOO_LONG`·`BAD_URL`·`BAD_CYCLE`·`BAD_DATE` |
| POST | `/api/duties/import-template` | 관리자·최고관리자(일반 403) | (v40) `{keys:[…]}` → `{added,skipped}` — 고른 법정 기본 항목만 넣고, 이미 있는 항목은 건드리지 않음 |
| GET · PATCH · DELETE | `/api/duties/:id` | 관리자·최고관리자(일반 403) | (v40) 상세(완료 기록 포함)·수정·삭제 — 완료 기록이 있으면 삭제 409 `HAS_LOGS`(‘쓰지 않기’로 안내) |
| POST | `/api/duties/:id/logs` | 관리자·최고관리자(일반 403) | (v40) 완료 기록 `{doneDate,memo,attachmentId,due}` → 다음 예정일 자동 계산. 다른 사람이 먼저 처리했으면 409 `STALE`, 앞날이면 400 `FUTURE_DATE` |
| DELETE | `/api/duties/:id/logs/:logId` | 관리자·최고관리자(일반 403) | (v40) 완료 기록 취소 — 가장 최근 기록이면 예정일도 되돌림(`restored`) |
| GET | `/api/duties/export.xlsx` | 관리자·최고관리자(일반 403) | (v40) 안전보건 일정과 이행 기록 엑셀(맑은 고딕 · 2시트) |
| GET | `/api/continuous-assessment?month=YYYY-MM` | 관리자·최고관리자(일반 403) | (v40) 상시평가 현황 — 월 1회 근로자 참여 평가, 주간 점검회의, 작업일 TBM 기록이 있는 날과 빈 날 |
| GET | `/api/reports/monthly?month=YYYY-MM` | 관리자·최고관리자(일반 403) | (v40) 월간 보고서 결론 문장 초안 `{month,label,conclusion}` |
| POST | `/api/reports/monthly.docx` | 관리자·최고관리자(일반 403) | (v40) `{month,conclusion,request}` → 안전보건 월간 보고서 워드(`hs2-monthly-report-YYYY-MM.docx`). 결론·요청은 1,000자 이하, `BAD_MONTH`·`FUTURE_MONTH` |
| GET | `/api/reports/summary?range=week|month|30d` | 로그인 | 보고서·통계 집계(가짜 샘플 0 · 실제 테이블 `patrol_inspections`·`issues`·`tbm_sessions`·`tbm_invites`·`tbm_guest_signatures`·`handovers`·`posts`·`notice_reads`·`users`). `range=month`(이번 달 1일~말일, 기본)·`week`(이번 주 월~일)·`30d`(오늘 포함 최근 30일) 또는 `start`·`end`(YYYY-MM-DD, KST · 최대 366일). 응답: `range`, `patrol{total,flagged,needsAction,resolved,daily,byZone}`, `issues{total,open,doing,done,doneRate,byStatus}`, `tbm{sessions,closed,invites,signed,signRate,guests}`, `handovers{total,acked,ackRate}`, `notices{activeUsers,recent,avgReadRate}(최근 발행 공지 5건)`, `teams[{team,members,patrols,issues,tbmSigned}]`, (v40) `riskMatrix`(개선 전·후 가능성×중대성 건수), `proposals.official{graded,grades[{key,range,count}]}`(위원회 심사표 가·나·다·라 등급). 잘못된 기간 400 `BAD_RANGE`·`BAD_DATE` |
| GET | `/api/reports/summary.csv?range=…` | 로그인 | 보고서 CSV(UTF-8 BOM · CRLF · `hs2-report-<range>-<from>_<to>.csv`) — 핵심 지표·순회점검 일자별/구역별·이슈 현황·모바일 TBM·인수인계·공지 열람률·팀별 활동 요약, (v40) `위원회 심사표 ○ 등급`, 감사로그 `report.export`(보고서 CSV 내보내기) |

순회점검·이슈 등록은 본문에 `sendMail`(기본 `true`)을 받고, 응답에 다음을 함께 내려줍니다.
**저장은 메일과 무관하게 항상 먼저 성공**하며, 메일 결과만 정직하게 알려 줍니다.

```json
{ "ok": true, "inspection": { … },
  "mailStatus": "sent" | "skipped_not_configured" | "skipped_user_off" | "failed",
  "mailTo": "minseok1004.song@humantss.com", "mailProvider": "brevo",
  "mailMessage": null, "mailSentAt": "2026-12-18T05:10:46.326Z", "mailAttachmentCount": 2 }
```

**쓰기 요청은 모두 권한 확인 + `audit_logs` 기록**을 남깁니다.
기록되는 행위: `auth.login`, `auth.login_failed`, `auth.login_locked`, `auth.logout`, `post.create`, `post.update`, `post.delete`, `post.read`, `post.unread`, `notice.read`, `notice.reads_export`, `upload.create`, `live.comment.create`, `live.comment.delete`, `photo.upload`, `patrol.create`, `issue.create`, `issue.status`, `report.export`(보고서 CSV 내보내기), `handover.create`, `handover.ack`, `feedback.create`, `feedback.status`, `tbm.create`, `tbm.sign`, `tbm.status`, `tbm.export`, `proposal.create`, `proposal.review`, `proposal.export`, `risk.create`, `risk.update`, `risk.export`, `keeper.create`, `keeper.confirm`, `keeper.export`, `admin.backup`, `mail.send`(점검·이슈 메일 결과), `mail.test`(테스트 메일), `mail.recipient.update`(받는 이메일 주소 변경), `user.bootstrap`(테스트 계정 보충), `safety.seed`(안전자료실 v27 기본 자료 보충), `safety.kosha`(안전자료실 v28 KOSHA 공식 자료 보충), `user.create`, `user.update`, `user.reset_password`, `user.import`, `user.password.change`, `user.password.change_failed`, `access.denied`(권한 없는 쓰기 시도).

허용 업로드 확장자: `pdf, hwp, hwpx, doc, docx, xls, xlsx, ppt, pptx, csv, txt, zip, jpg, jpeg, png, gif, webp`
(그 외는 400 `EXT_NOT_ALLOWED`, 10MB 초과는 413 `FILE_TOO_LARGE`).

## 6. DB 테이블

설계안 3장 그대로: `users`, `posts`, `post_reads`, `attachments`, `patrol_logs`, `shift_assignments`, `audit_logs`
화면에 필요한 보조 테이블: `members`, `gates`, `sessions`, `live_comments`, `patrol_inspections`, `issues`, `app_settings`
- `app_settings`: key, value, updated_at — 포털 전역 설정(`report_email` = 자동 메일 받는 주소, `safety_library_v27` = 안전자료실 기본 자료 보충(1회) 완료 표시, `safety_library_kosha_v1` = 안전자료실 KOSHA 공식 자료 3건 보충(1회) 완료 표시). 서버 시작 시 `CREATE TABLE IF NOT EXISTS` 로 자동 생성(기존 운영 DB 무중단 호환)
- `live_comments`: id, author_id, author_name, author_role, device_label, content, created_at
- `patrol_inspections`: id, zone, content, before_attachment_id, after_attachment_id, author_id, author_name, author_role, device_label, created_at (사진은 `attachments` + `attachment_blobs`/`uploads` 재활용)
- `issues`: id, title, description, location, status(open/doing/done), photo_attachment_id, author_id, author_name, author_role, created_at, updated_at, resolved_at, resolved_by, resolved_by_name
- `notice_reads`: notice_id, user_id, read_at, PRIMARY KEY(notice_id, user_id) — 공지 상세 진입 시 자동 읽음 기록(처음 읽은 시각 유지). `post_reads`(확인 버튼)와 별개
- `handovers`: id, zone, shift, content, author_id, author_name, created_at, ack_by_id, ack_by_name, ack_at — 구역별 교대 인수인계
- `feedbacks`: id, category(오류/건의), content, user_id, user_name, status(open/done), created_at, resolved_at — 포털 오류·건의함
- `tbm_sessions`: id, title, tbm_date(YYYY-MM-DD), zone, work_content, hazards, safety_measures, created_by, created_by_name, status(open/closed), created_at, share_code(고유 8자리 영숫자), allow_guest_sign(1=비로그인 서명 허용) — 모바일 TBM 일지
- `tbm_invites`: tbm_id, user_id, signed_at, signature_data(자필 서명 PNG DataURL 360×160), PRIMARY KEY(tbm_id, user_id) — TBM 초대·서명 기록
- `tbm_guest_signatures`: id, tbm_id, team_name, emp_no, name, signed_at, signature_data, created_at — TBM 현장(QR·링크) 외부 서명(유니크 `tbm_id, emp_no, name`)
- 위 테이블 모두 서버 시작 시 `CREATE TABLE IF NOT EXISTS` 로 자동 생성 — 이미 시드된 Neon PostgreSQL·로컬 SQLite 공통 (기존 데이터 유지)
- `users`: login_id, sabun, name, team, part, shift, position, emp_status('' = 재직 · '휴직' 등은 조직도 `[휴직]` 배지), role(user/admin/superadmin), status, active(1/0), password_hash(bcrypt), must_change_password(1=초기 비번 사용 중), failed_attempts, locked_until, member_id, created_at, updated_at
  - 기존 운영 DB(SQLite·PostgreSQL)에는 서버 시작 시 `part`, `shift`, `emp_status`, `active`, `must_change_password`, `privacy_agreed_at`, `updated_at` 컬럼을 자동으로 추가(무중단 마이그레이션)
- `posts`: kind, cat, title, summary, body, author_id, publish_state(draft/published), pinned, work_status, tone, place, occurred_at, period, tags_json, table_json, gantt_json, related_json, views, published_at, created_at, updated_at
- `post_reads`: post_id + user_id + read_at (사용자별 확인 기록)
- `attachments`: post_id, filename, stored_name, ext, size_bytes, is_demo, uploaded_by
  - PostgreSQL 모드에서는 파일 본문을 `attachment_blobs`(attachment_id, data bytea)에 저장합니다.
  - **R2 모드**(`R2_*` 환경변수 4개 설정): 새 업로드는 `stored_name` 이 `r2:attachments/<연>/<월>/<무작위>.<확장>` 로 저장되고 본문은 R2 버킷에 있습니다. `stored_name` 이 `r2:` 로 시작하지 않는 기존 레코드(로컬 `uploads/` 파일·PostgreSQL `attachment_blobs`)는 그대로 폴백 조회됩니다.
  - 업로드 경로(공지·게시글 첨부 `POST /api/uploads`, 순회점검 전/후·이슈 사진 `POST /api/photos`) 모두 같은 저장소를 씁니다. 조회는 `GET /api/attachments/:id/view`(사진 인라인)·`GET /api/attachments/:id/download`(다운로드)이며 URL 구조는 그대로입니다.
- `safety_proposals`(v29): id, title, category, zone, problem, plan, effect, photo_attachment_id, user_id, user_name, dept_path, status(submitted/reviewing/adopted/hold), grade(S/A/B/C/보류), score(0~100), review, reward_plan, reviewer_id, reviewer_name, reviewed_at, created_at, updated_at — 산업안전보건위원회 개선제안 등급 심사
- `risk_opinions`(v29): id, zone, hazard, level(high/mid/low), opinion, photo_attachment_id, patrol_id(순회점검 연계), signature_data(자필 서명 PNG DataURL), user_id, user_name, dept_path, status(open/linked/resolved), action_result, action_by, action_by_id, action_at, created_at, updated_at — 위험성평가 근로자 의견청취
- `keeper_logs`(v29): id, log_date(YYYY-MM-DD KST), shift(주간/야간/교대), zone, user_id, user_name, dept_path, items_json(6대 항목 ok/warn/bad), guidance, notes, photo_attachment_id, signature_data, status(pending/confirmed), confirm_comment, confirmed_by, confirmed_by_id, confirmed_at, created_at, updated_at — 안전지킴이 활동일지
- `audit_logs`: user_id, login_id, action, target, detail, ip, created_at
- `proposal_reviews`(v33): id, proposal_id, reviewer_name, reviewer_id, review_date, excluded(1=제척), excluded_reason, scores_json(항목별 득점), total(0~120), memo, created_at, updated_at — 제척 제외 유효 위원 3명 이상이면 최고점·최하점 위원을 뺀 절사평균, 2명 이하면 전체 평균
- `risk_opinions`(v33 추가 컬럼 · 무중단 자동 추가): org_path(소속), worker_name(근로자 성명), checklist_json(점검일·요일·장소·21문항 {no, answer(ok/bad), problem, severity(high/mid/low)})
- `safety_proposals`(v33 추가 컬럼 · 무중단 자동 추가): chair_name, final_date, applied_scope, review_opinion, adjusted_grade, final_by, final_by_id, final_at

- `tbm_sessions`(v34 추가 컬럼 · SQLite `PRAGMA table_info` / PostgreSQL `ADD COLUMN IF NOT EXISTS` 자동): activity_start, activity_end, target_post, cycle, biz_team, biz_group, biz_dept, host_org, host_position, host_name, host_signature_data, focus_hazard, focus_measure, pre_check_note, post_result_note, absentee_note, daily_checks_json, photo1_attachment_id, photo2_attachment_id
- `keeper_logs`(v34 추가 컬럼 · 자동): hire_date, activity_period, survey_result, action_content, request_content, near_miss_share, hazard_factor, hazard_type, likelihood, severity, risk_score, risk_level, after_likelihood, after_severity, after_score, after_level, measures_json, photo_before_1, photo_before_2, photo_after_1, photo_after_2, photo_near_1, photo_near_2, photo_note, proposal_linked, proposal_id, proposal_json
- 문서 생성 패키지(v34): `exceljs@4.4.0`(서버 .xlsx) · `docx@9.19.0`(서버 .docx) — Render 512MB 환경에서 표·테두리·여백을 서버에서 가볍게 생성하고, PDF 는 한글 폰트/OOM 없이 클라이언트 `@media print` A4 공식 양식(`window.print()` → 인쇄 / PDF 저장, 일괄은 건당 1페이지)으로 출력

- `notifications`(v40): id, user_id, kind, title, body, link, created_at, read_at — 내가 올린 기록의 처리 결과와 새 공지 알림
- `safety_duties`(v40): id, tpl_key, title, category, cycle, next_due(YYYY-MM-DD), owner_name, basis, basis_url, note, check_needed, active(0 = 쓰지 않음), created_by, created_by_name, created_at, updated_at — 안전보건 일정
- `duty_logs`(v40): id, duty_id, due_date, done_date, memo, attachment_id, by_id, by_name, created_at — 안전보건 일정의 이행 기록
- 세 테이블 모두 서버 시작 때 자동으로 만들어지며(SQLite·PostgreSQL 공통) 기존 표와 데이터는 바꾸지 않습니다. 일정과 이행 기록은 전체 백업 JSON 에도 들어갑니다(개인 알림은 제외).

**주민등록번호 칼럼은 없습니다.** 개인정보 처리방침 초안은 `downloads/privacy-kit/` 를 그대로 쓰세요(이 프로젝트에서 새로 만들지 않음).

## 7. 백업과 복구

**SQLite 모드(로컬)**

```bash
npm run backup     # → backups/<시각>/portal.db + uploads/ 복사 (SQLite online backup)
```

- 백업 대상은 두 가지뿐입니다: `data/portal.db` 와 `uploads/`.
- 복구: 서버를 끄고 해당 폴더의 `portal.db`·`uploads/` 를 제자리에 되돌린 뒤 다시 실행합니다.
- `npm run seed` 는 **기존 DB를 지우고** 시드 상태로 되돌리므로 운영 중에는 절대 실행하지 마세요.

**PostgreSQL 모드(클라우드)** — 서버가 아니라 DB 서비스에서 백업합니다.

- Neon: 콘솔 → 프로젝트 → **Branches / Restore** 에서 시점 복원(무료 플랜도 6시간 이력).
- PC 에 `pg_dump` 가 있으면: `pg_dump "$DATABASE_URL" -Fc -f backup.dump`
- `npm run backup` 은 PostgreSQL 모드에서 백업 대신 위 방법을 안내하고 종료합니다.

## 7.5 화면 구성과 주소

- **상단바**: 공식 마크와 `휴먼TSS HS2사업팀`, 날짜와 캠퍼스 · 찾기 · 종(할 일과 알림 수) · 내 계정. PC(960px 이상)에서는 홈·실시간톡·전체메뉴도 상단바에 있습니다.
- **하단 탭바**(휴대폰): `홈` · `실시간톡` · `전체메뉴`.
- **홈 `#/`**: 자동으로 바뀌는 사진 7장 + 인사말 + `할 일` 띠 + 4대 실무 카드 4개. 휴대폰에서는 스크롤 없이 한 화면에 들어옵니다.
- **주요 주소**
  - 할 일: `#/inbox`(할 일 · 알림 · 내 기록), `#/duties`(안전보건 일정 · 상시평가 현황, 관리자)
  - 4대 실무: `#/proposals` 산안위 개선제안, `#/risk-voice` 위험성평가 의견청취, `#/tbm` 모바일 TBM, `#/keeper` 안전지킴이 활동보고서
  - 소통: `#/live` 실시간 톡, `#/handover` 교대 인수인계, `#/board` 공지·인수인계
  - 자료: `#/safety` 안전자료실, `#/reports` 보고서·통계(위험성 지도 · 안전보건 월간 보고서)
  - 사업팀·계정: `#/about` HS2사업팀 소개, `#/about/org` 조직도, `#/changelog` 업데이트 이력, `#/me` 내 계정·설정, `#/admin/overview` 운영 현황·활동 이력, `#/admin/users` 계정·직원 관리
  - 메뉴에는 없지만 주소로 열리는 화면: `#/patrol` 순회점검·사진, `#/issues` 이슈·조치, `#/gates`, `#/access`, `#/shift`
- 메뉴·경로·제목·창 이름은 **한 화면에 한 이름**만 씁니다(`COPY-STYLE.md` 4장).
- **이미지**: `public/images/hero-3d-*.webp` 7장면(가로 7장 · 휴대폰용 `*-portrait.webp` 포함, 장당 53~98KB). 홈은 지금 보이는 사진과 다음 사진만 내려받습니다.
- **날씨**: Open-Meteo 무료 API를 브라우저에서 직접 호출(키 불필요). 화성 반월동/수원/오산/평택 선택(10분 캐시·오프라인 저장값 폴백).

## 7.6 홈 화면(바탕화면) 앱 설치 — 정식 PWA (2026-12-18)

- `public/manifest.webmanifest`: `name "휴먼TSS 시설·안전 포털"`, `short_name "HS2 포털"`,
  `start_url "/"`, `scope "/"`, `display "standalone"`, 테마/배경 `#05080f`, PNG 아이콘 192·512(+maskable),
  바로가기 3개(순회점검·이슈·실시간톡). **절대 주소가 없어 어떤 도메인에서도 그대로 동작합니다.**
- `public/icons/`: `npm run icons`(=`python3 scripts/make-icons.py`, Pillow)로 만든 **휴먼TSS 공식 HS2 로고**(파란 그라데이션 H 마크 + HS2 문구) 흰 바탕 아이콘. 원본은 `scripts/source-logo.jpg`.
- `public/sw.js`: 화면(navigation)은 네트워크 우선 + 마지막 화면 폴백, 아이콘·manifest만 캐시 우선,
  **`/api/*` 와 GET 이외 요청은 절대 캐시하지 않습니다.** 첫 화면에 필요한 5개 파일만 미리 받고 사진은 처음 나올 때 저장합니다.
- 연결이 끊긴 채 열면 로그인 칸 대신 **‘연결이 끊겨 있습니다’** 화면이 나오고, 연결되면 저절로 이어집니다(5·10·20·30초 간격으로 다시 시도). 쓰던 중에 끊기면 상단에 안내 띠가 뜨고 글은 이 기기에 임시저장됩니다.
- 화면: 홈과 `#/me` 에 **`📲 바탕화면(홈 화면)에 앱 추가`** 버튼.
  - `beforeinstallprompt` 를 잡아 두었다가 버튼을 누르면 **설치 창을 바로** 띄웁니다(안드로이드 크롬·엣지·PC 크롬).
  - 자동 설치가 없는 브라우저(아이폰 사파리, 삼성 인터넷, 이미 설치된 기기)에서는 **브라우저별 ‘메뉴 → 홈 화면에 추가’ 안내 시트**를 띄웁니다.
  - 이미 앱으로 실행 중(`display-mode: standalone`)이면 버튼 대신 **‘앱으로 실행 중입니다’** 표시.
- 설치 후에도 로그인은 그대로입니다(세션 쿠키는 도메인 단위). 홈 화면 아이콘으로 열면 주소창 없이 전체 화면으로 뜨고,
  홈 화면·앱 서랍에 `HS2 포털` 이름으로 남습니다.

## 7.7 사진·내용 자동 메일 발송 (Brevo / Resend — HTTPS API)

순회점검·이슈를 등록할 때 **📧 메일로도 전송**(기본 ON)을 켜 두면, 업로드한 **점검 전/조치 후 사진을 실제 첨부파일(base64)** 로
받는 주소에 보냅니다. 본문에는 구역/제목/작성자/시간/내용이 HTML+텍스트로 들어갑니다.

- **받는 주소 우선순위**: 포털 `#/me` 에서 저장한 값(`app_settings.report_email`) → `DEFAULT_REPORT_EMAIL` 환경변수 → `minseok1004.song@humantss.com`.
- 회사 메일(Knox)이 외부 발송 도메인을 차단하면 `#/me` 의 **받는 이메일 주소 변경** 칸에 개인 네이버/Gmail 주소를 넣고 **저장**하면, 테스트 메일·순회점검·이슈 메일이 모두 그 주소로 갑니다. 순회점검·이슈 폼의 체크박스 옆에도 현재 받는 주소가 표시됩니다. (저장은 DB에 남아 Render 재배포·재시작 후에도 유지)

- Render 무료 플랜은 SMTP(465/587) 아웃바운드가 막히는 경우가 있어 **HTTPS(443) REST API 만** 씁니다.
- 1순위 **Brevo**: `POST https://api.brevo.com/v3/smtp/email`, 헤더 `api-key`, 본문 `sender·to·subject·htmlContent·textContent·attachment[{name, content(base64)}]`
  (무료 하루 300통, 카드 등록 없음, 20MB까지)
- 2순위 **Resend**: `POST https://api.resend.com/emails`, 헤더 `Authorization: Bearer`, 본문 `from·to·subject·html·text·attachments[{filename, content(base64)}]`
- 사진이 너무 크면(기본 6MB 초과) 그 사진은 첨부에서 빼고 **본문에 파일명을 적어** 알려 줍니다. 점검·이슈 기록 자체는 언제나 저장됩니다.
- 응답의 `mailStatus` 로 화면 토스트가 솔직하게 알려 줍니다: `sent` / `skipped_not_configured` / `skipped_user_off`(체크 해제) / `failed`.
- `#/me` 에서 현재 상태(연결됨/미설정)·보내는 주소·받는 주소를 보고 **테스트 메일 보내기**로 바로 확인할 수 있습니다.

### Brevo 무료 API 키 — 3단계 (5분)

1. **brevo.com 가입**(무료, 카드 없음) → 오른쪽 위 프로필 → **SMTP & API → API Keys → Create a new API key** → 키 복사(`xkeysib-...`).
2. **Senders, Domains & IPs → Senders → Add a sender** 에서 보내는 주소(예: `minseok1004.song@humantss.com`)를 추가하고,
   그 주소로 온 **6자리 인증 코드**를 넣어 인증합니다. (회사 메일함을 열 수 있어야 합니다. 회사 메일을 쓰기 어려우면 본인 Gmail 주소로 인증해도 발송은 됩니다.)
3. Render 대시보드 → 서비스 → **Environment** 에 `BREVO_API_KEY`(1번 키), `MAIL_FROM`(2번에서 인증한 주소)을 넣고 저장 → 자동 재배포(1~2분).
   그 뒤 포털 `#/me` → **테스트 메일 보내기** 로 확인하세요.

## 7.8 주소(도메인) 바꾸기 — `htss-hs2` · `htss-hs2.co.kr`

코드에 `onrender.com` 같은 주소가 **하나도 하드코딩되어 있지 않습니다.** 쿠키·세션·매니페스트·Service Worker 가 모두
상대 경로/요청 도메인 기준이라, 주소를 바꾸거나 도메인을 새로 연결해도 로그인·PWA 가 그대로 동작합니다.
(검증: `npm test` 의 10-7·10-8 — 화면·manifest 에 onrender 문자열 0건, 다른 Host 로 들어와도 같은 세션 유지)

**Render 서비스 이름을 `htss-hs2` 로 바꾸는 방법(10초)**

1. [dashboard.render.com](https://dashboard.render.com) → 서비스 선택 → 왼쪽 **Settings**
2. **Name** 칸을 `htss-hs2` 로 바꾸고 **Save Changes**
3. 잠시 뒤 `https://htss-hs2.onrender.com` 으로 접속됩니다(기존 주소는 더 이상 안 열립니다).

**직접 산 도메인(`htss-hs2.co.kr`)을 연결하려면**

1. 도메인 등록업체(가비아·후이즈·카페24 등)에서 `.co.kr` 구매(연 1.5~2.5만 원)
2. Render → 서비스 → **Settings → Custom Domains → Add Custom Domain** 에 `htss-hs2.co.kr` 입력
3. 안내되는 **CNAME**(보통 `htss-hs2.onrender.com`)을 도메인 업체 DNS에 추가 → 인증서 자동 발급(수 분)
4. `COOKIE_SECURE=true`, `TRUST_PROXY=true` 유지(HTTPS 쿠키·프록시 인식)

## 8. 화면(UI) — 디자인 규칙과 사진 교체

**디자인 규칙** (2026-12-29 정리 · `src/01_head.html` 의 토큰과 `src/02b_v40.css`)

| 항목 | 규칙 |
|---|---|
| 색 | 공식 마크의 파랑과 회색, 상태색(정상·주의·위험)만 사용. 그라데이션과 장식 무늬는 쓰지 않음 |
| 글자 | Pretendard 한 가지, 크기 10단계(`--fs-2xs` 12px ~ `--fs-4xl` 34px), 내 계정에서 보통·크게·더 크게 선택 |
| 사진 | 사진 위에는 음영도 글자도 얹지 않음. 인사말·할 일·제목은 사진 아래 남색 띠에 둠(홈과 로그인이 같은 뼈대: 상단바 → 사진 → 남색 띠 → 내용) |
| 카드 | 1px 선으로만 구분. 그림자는 검색창·대화상자·알림처럼 화면 위에 뜨는 것에만 사용 |
| 화면 머리 | 제목 → 한 줄 설명 → 탭(`쓰기` / `기록`) 순서로 모든 화면이 같음 |
| 누르는 칸 | 입력칸·고르는 칸·단추 높이 44px, 고르기 단추(`.chip`)와 PC에서 그 옆에 놓인 찾기 칸은 40px. 키보드로 이동할 때 파란 테두리 표시 |
| 칸 안의 글자 | 입력칸 16px(이보다 작으면 아이폰이 화면을 확대한다), 작은 단추와 고르기 단추 14px |
| 목록 위 줄 | 어느 목록이든 찾기 칸이 먼저, 고르기 단추가 다음 |
| 라이트·다크 | 색을 각각 골라 쓰며 글자 대비 4.5:1 이상 |

**사진 바꾸는 방법**

1. `public/images/` 에 새 사진을 넣습니다. PC용은 가로 사진, 휴대폰용은 이름 끝에 `-portrait` 를 붙인 세로 사진이며 100KB 안팎의 WebP를 권합니다.
2. `src/10_app4.js` 의 `HOME_HERO_SLIDES` 에서 파일 이름과 설명을 바꿉니다. 얼굴 위치가 다르면 `m`(휴대폰)·`d`(PC) 초점 값과, 머리 맨 윗선 위치인 `HERO_HEAD_M`·`HERO_HEAD_D` 값도 맞춥니다(로그인 사진은 이 값으로 얼굴이 잘리지 않게 자동으로 맞춰집니다).
3. 로그인 화면에서도 같은 사진을 쓰므로 `src/03_shell.html` 의 `data-pool` 도 함께 바꿉니다.
4. `npm run build` 로 `public/index.html` 을 다시 만듭니다.

## 9. 호스팅(클라우드) — 무료 테스트 배포

**무료로 한 번 돌려 보는 구성은 이미 넣어 두었습니다.** 절차는 `downloads/cloud-deploy-guide.md` (한국어 단계별).

- 추천 구성: **Render 무료 웹 서비스 + Neon 무료 PostgreSQL** (둘 다 신용카드 불필요)
  - Render 무료: 15분 무트래픽이면 슬립 → 첫 접속 약 1분, 파일시스템은 임시(재배포 시 초기화)
  - Neon 무료: 1GB 저장, 5분 미사용 시 컴퓨트만 정지(데이터 유지·자동 재개) → **글이 사라지지 않음**
- 클라우드에서는 `DATABASE_URL`(Neon 연결 문자열) 하나만 넣으면 PostgreSQL 모드로 동작합니다.
  첨부 파일도 `attachment_blobs`(bytea)에 저장되므로 재배포해도 남습니다.

### Cloudflare R2 첨부 영구 저장 (Render 재배포·재시작 대비)

Render 무료 서버는 재시작·재배포 때 로컬 디스크가 초기화됩니다. 첨부 사진을 확실히 남기려면 **Cloudflare R2** 버킷을 연결하세요(무료 플랜: 저장 10GB·월 100만 쓰기·월 1000만 읽기).

1. [dash.cloudflare.com](https://dash.cloudflare.com) → 왼쪽 **R2 Object Storage** → **Create bucket** → 버킷 이름(예: `htss-portal-photos`) → 생성.
2. R2 → **Manage API Tokens** → **Create API Token** → *Object Read & Write* 권한 → 생성 후 **Access Key ID · Secret Access Key** 를 복사(한 번만 보임).
3. 대시보드 오른쪽 위(또는 R2 개요)의 **Account ID** 를 복사.
4. Render 대시보드 → 서비스 → **Environment** 에 아래 환경변수를 넣고 저장(자동 재배포):
   - `R2_ACCOUNT_ID` — Cloudflare Account ID
   - `R2_ACCESS_KEY_ID` — R2 API 토큰 Access Key ID
   - `R2_SECRET_ACCESS_KEY` — R2 API 토큰 Secret Access Key
   - `R2_BUCKET` — 버킷 이름
   (`R2_ENDPOINT` 는 비워 두세요 — 미지정 시 `https://<R2_ACCOUNT_ID>.r2.cloudflarestorage.com` 을 자동 사용합니다.)
5. 확인: 배포 후 `GET /api/health` 에 `"storage":"r2"` 가 보이면 R2 모드입니다. 새 공지 첨부·순회점검 사진을 올린 뒤 같은 버킷에 `attachments/2026/12/…` 오브젝트가 생기는지 보면 됩니다.

- 같은 버킷을 쓰는 이전 로컬·DB 저장 첨부(`r2:` 표시 없는 레코드)는 기존 방식으로 계속 조회되고, 새로 올리는 파일만 R2 로 갑니다.
- R2 관련 코드는 `r2.js` 하나이며 외부 패키지를 추가하지 않았습니다(Node 내장 `crypto` 로 AWS SigV4 서명).
- `npm run test:r2` — 모의 S3 서버로 업로드·조회·다운로드·삭제·메일 첨부·장애 처리·재시작 후 유지를 검증합니다(`npm test` 에 포함).
- `COOKIE_SECURE=true`, `TRUST_PROXY=true` 를 함께 넣으세요(HTTPS).
- `GET /api/health` 로 서버·DB 상태를 로그인 없이 확인할 수 있습니다.

**실제 운영으로 갈 때 남은 일** (무료 테스트 범위 밖 — 동의·결제·계약 필요)

1. **상시 구동 + 도메인**: 유료 인스턴스(Render $7/월 등) 또는 국내 VPS(가비아·카페24·NHN Cloud) + `pm2`,
   도메인 연결 + HTTPS. 이때도 `COOKIE_SECURE=true`, `TRUST_PROXY=true`.
2. **첨부 저장소**: 데이터가 커지면 `attachment_blobs` → 오브젝트 스토리지(NCP Object Storage / S3).
3. **계정 운영**: 임시비밀번호 전원 변경(`node scripts/set-password.js <아이디> '<새비밀번호>'`),
   퇴사·이동 시 계정 `status='disabled'`, 6개월 미접속 잠금,
   개인정보 처리방침 게시(초안은 `downloads/privacy-kit/`), 회사 보안담당 승인(고객사 시설정보 반입 전).
4. **정기 백업**: PostgreSQL 은 Neon Branches/Restore 또는 `pg_dump` 를 정기 실행, SQLite 는 `npm run backup` 을 cron 으로.
5. **로그·감사**: DB를 지우지 말고 보존 기간을 정하세요. `GET /api/audit` 는 최고관리자만 조회 가능.

> 참고: 설계안 9장대로, 이 포털에 고객사 시설정보·출입기록·CCTV·순찰경로를 올리기 전에 **고객사와의 보안서약·계약 및
> 회사 보안담당 승인**이 먼저입니다. 이 문서는 법률 자문이 아닙니다.

## 7.9 사번 일괄등록 · 계정 관리 (2026-12-18)

750명 규모 운영을 위해 **아이디=사번, 초기 비밀번호=사번**으로 계정을 한 번에 만들고, 첫 로그인 때 본인이 새 비밀번호로 바꾸는 흐름입니다.

- **관리자 화면 `#/admin/users`** (관리자에게만 노출 — 전체메뉴 `계정·직원 관리`, 내 계정 `#/me` 바로가기)
  - 엑셀(`.xlsx`)·CSV 일괄 등록: 파일을 고르고 `중복 사번: 건너뛰기 / 정보 업데이트`를 선택 → 등록 결과(신규·업데이트·건너뜀·형식 오류) 표시. **샘플 양식 CSV 다운로드** 버튼 제공.
  - 자동 인식 컬럼: `사번/사원번호/사번·아이디`, `성명/이름`, `부서/팀`, `파트`, `근무조`, `권한`, `직책`, `상태`. 실제 근태 엑셀(`PAMESR01600…`: 사원번호·성명·부서·근무조)과 일반 양식 모두 처리하며, **사원번호가 여러 날 반복돼도 한 명당 계정 하나**로 합칩니다. `부서`가 `기흥2_D1` 처럼 팀_파트로 되어 있으면 팀 `기흥2` · 파트 `D1`로 나눕니다. 총계·합계·머리글 반복 행은 건너뜁니다.
  - **부서 경로(`>`) · 직책 · 상태** — `부서`에 `HS2사업팀 > 나노2그룹 > 화성1팀`처럼 `>`로 계층을 적으면 조직도 트리에 그대로 붙습니다(파트 `A1` → `화성1_A1`, `화성1_A1` 전체 이름도 가능). `상태` 컬럼은 `재직`(빈값) 또는 `휴직`·`파견`·`교육` 등으로 조직도에 `[휴직]` 배지로 표시됩니다. 개별 추가·**정보 수정**(각 직원 카드의 `정보 수정` → 이름·직책·소속 경로·파트·근무조·상태 저장)에서도 같습니다.
  - 개별 추가(사번·이름만 넣으면 생성), 검색(이름·사번·아이디·팀·파트·직책·상태), 팀/상태 필터, 직원별 **정보 수정 · 비번 초기화 · 권한 전환(관리자↔일반) · 비활성화/다시 활성화 · 잠금 해제** 버튼.
  - 본인 계정의 관리자 권한 해제·비활성화·비번 초기화는 서버에서 거부됩니다.
- **초기 비밀번호 사용 계정**: 로그인하면 상단에 `초기 비밀번호(사번)로 로그인하셨습니다. 보안을 위해 새 비밀번호로 변경해 주세요.` 배너가 뜨고 `#/me`의 **비밀번호 변경** 카드로 바로 이동합니다. 바꾸면 배너가 사라집니다.
- **비활성화(퇴사자·사용 중지)**: `active=0`/`status='disabled'` → 로그인 403(`ACCOUNT_DISABLED`, "비활성화된 계정입니다. 관리자에게 문의하세요.")이고 기존 세션도 즉시 거부·삭제됩니다.
- **비밀번호 초기화**: 관리자가 버튼 한 번으로 사번으로 초기화 + `must_change_password=1` + 기존 세션 종료.
- **본인 비밀번호 변경**: 현재 비번 확인 → 새 비번 4자 이상, 현재 비번·사번과 다르게 → bcrypt(cost 10) 저장, 다른 기기 세션 종료, 감사로그 기록.
- **파서는 외부 패키지 없이 내장 모듈만 사용**(`user-import.js`): `.xlsx` 는 ZIP(zlib) 안 `sharedStrings.xml`·시트 XML을 직접 읽고, `.csv` 는 UTF-8/EUC-KR·따옴표를 처리합니다. **구형 바이너리 `.xls` 는 직접 읽지 않으며** 엑셀에서 `.xlsx` 또는 `.csv`로 저장해 올리라는 안내를 냅니다(HTML 표로 저장된 `.xls`는 읽음).
- **750명 성능**: 일괄 등록의 초기 비밀번호(사번) 해시는 비동기 cost 8·100명 묶음으로 처리해(초기 비번은 첫 로그인 후 변경) 몇 초 안에 끝나며, 개별 추가·본인 변경 비번은 cost 10으로 저장합니다. 계정 INSERT는 50개씩 다중행으로 넣어 SQLite·PostgreSQL 모두 빠릅니다. 화면 목록은 80명씩 더 보기로 불러옵니다.

## 10. 변경 이력
- 2026-12-29: **v40 할 일부터 보이는 포털 — 화면 전면 정돈 · 할 일과 알림 · 안전보건 일정 · 월간 보고서 · SW v40**
  무엇이 달라졌나: 들어오자마자 **내가 처리할 일**이 보이고, 처리한 기록이 **일정 → 이행 기록 → 월간 보고서**로 이어집니다.
  ① **할 일과 알림(`#/inbox`)** — 서명·확인·심사·필독 공지·법정 일정 가운데 본인이 처리할 것만 실제 기록에서 계산해 홈의 `할 일` 띠와 상단 종 버튼에 표시합니다. 내가 올린 제안·의견·활동보고서·인수인계·건의가 처리되면 알림이 남고(`notifications`), `내 기록` 탭에서 진행 단계를 봅니다.
  ② **안전보건 일정(`#/duties`, 관리자)** — 위험성평가, 산업안전보건위원회, 안전보건교육, 건강진단, 중대재해 예방, 도급, 계절 대비 등 법정 기본 항목 16종을 근거 조문·원문 주소와 함께 골라 넣습니다. 완료를 누르면 메모·사진이 이행 기록으로 남고 다음 예정일이 주기에 맞춰 넘어갑니다. 엑셀로 받을 수 있습니다.
  ③ **상시평가 현황** — 「사업장 위험성평가에 관한 지침」(고용노동부고시 제2026-73호, 2026-11-04 시행) 제16조에 맞춰 월 1회 근로자 참여 평가, 주간 안전점검회의, 작업일 TBM 기록이 비어 있는 날을 달력으로 보여 줍니다.
  ④ **안전보건 월간 보고서(`#/reports`, 관리자)** — 결론부터 쓰는 문답형 워드 문서입니다(맑은 고딕 · 제목 24 · 날짜와 소속 16 · 대제목 18 · 소제목과 내용 16 · 설명 12). 결론 문장은 받기 전에 고칠 수 있습니다. 같은 화면에 개선 전후를 나란히 놓은 **위험성 지도**가 있습니다.
  ⑤ **쓰기 편하게** — 4대 실무 화면을 `쓰기` / `기록` 탭으로 나누고, 활동보고서는 6단계 표시를 붙였습니다. 쓰던 내용은 기기에 임시저장되며, 빠른 검색(`Ctrl+K`, 초성 검색), 글씨 크기 3단계, 오늘 작업 환경과 최근 위험요인 의견을 TBM에 넣는 단추를 더했습니다. 공지와 자료를 쓰는 화면(`#/write`)에는 소제목·목록·강조 상자·굵게 단추와 미리보기가 있고, 새 글도 임시저장됩니다.
  ⑥ **화면 정돈** — 그라데이션·그림자·장식 라벨을 걷어내고 색·글자 크기(36가지 → 10단계)·모서리·여백을 토큰으로 통일했습니다. 홈과 로그인은 같은 뼈대로 맞추고 사진을 가리던 음영을 없앴습니다(인사말과 할 일은 사진 아래 남색 띠). PC에서는 전체메뉴가 처음부터 모두 펼쳐 보이고 상단바에도 메뉴가 있습니다. 휴대폰에서는 묶음마다 들어 있는 메뉴 이름을 함께 적어, 펼치지 않아도 무엇이 있는지 알 수 있습니다. 화면 이름과 상태 이름을 한 가지로 맞췄습니다(`COPY-STYLE.md` 4장). `#/notice` 는 개요를 거치지 않고 목록이 바로 열리며, `#/board` 는 최근 공지와 **실제 인수인계 기록**을 나란히 보여 줍니다. 준비 중인 화면(근무·교대, 출입, 구성원 소개)은 주소만 남기고 그곳으로 가는 링크를 모두 뺐습니다(`postOpen`). 다섯 가지였던 입력칸 높이와 네 가지였던 고르기 단추 높이를 하나씩으로 맞추고, 목록마다 달랐던 찾기 칸과 고르기 단추의 순서도 같게 했습니다(8장 디자인 규칙 표). 입력칸 글자가 모두 16px 이상이라 아이폰에서 칸을 눌러도 화면이 확대되지 않습니다.
  ⑦ **빠르고 덜 끊기게** — 첫 접속 때 받는 양이 휴대폰 기준 1,490KB → 896KB, 다시 접속할 때 246KB → 71KB(화면 파일 ETag·압축, 큰 API 응답 압축, 홈 사진은 보이는 것과 다음 것만). 연결이 끊긴 채 열면 로그인 칸 대신 연결 안내가 나오고 저절로 이어집니다.
  ⑧ **문서 정돈** — 워드·엑셀·인쇄물의 날짜를 모두 한국 시간으로 연도까지 적습니다(`office.docDay`·`docStamp`, 화면 쪽 `docDay`·`docStamp`). 워드 표는 본문 너비에 맞추고 제목 칸 너비를 통일했으며, 활동보고서는 인쇄와 워드 모두 2장입니다. 공지와 안전자료를 인쇄하면 본문과 첨부 목록만 나옵니다. 엑셀은 글자가 테두리에 붙지 않게 한 칸 들이고 잘리던 칸을 넓혔습니다.
  ⑨ **바로잡은 결함** — (1) PostgreSQL 모드에서 동시에 들어온 요청이 같은 트랜잭션 연결을 함께 쓸 수 있던 문제를 요청별로 분리했습니다(`AsyncLocalStorage`). (2) 보고서의 개선제안 통계가 심사 입력 등급(S·A·B)만 세고 위원회 심사표 등급(가·나·다·라)을 빠뜨리던 것을 고쳤습니다. (3) 자정부터 오전 9시 사이에 올린 활동보고서의 `제출 일자`가 하루 전으로, 최종 심사표의 `확정일시`가 9시간 이르게 찍히던 것을 한국 시간으로 바로잡았습니다. (4) 활동보고서 워드의 가능성·중대성 칸에 `[object Object]` 가 찍히던 오류와 자필 서명이 줄 높이에 잘리던 문제를 고쳤습니다. (5) 어두운 화면을 쓰는 기기에서 인쇄하면 글자가 흐리게 나오던 것을 항상 흰 종이·검은 글자로 나오게 했습니다. (6) 상세 화면에서 자필 서명 그림이 상자 밖으로 넘쳐 잘리던 것(PC에서는 약 70%)을 상자 안에 다 들어오게 했습니다. (7) 비공개 글이 관리자 목록에 아무 표시 없이 섞여 보이던 것을 `비공개` 로 표시합니다(직원에게는 이전과 같이 보이지 않습니다).
  ⑩ **검증** — `npm test` PASS(API 242 · 라우트 렌더 66 · 메일 42 · R2 28 · 압축 31), `npm run test:pg` 전체 PASS(API 234). 새 API와 문서는 `test/verify-curl.sh` [28] 13묶음, 새 화면은 `test/smoke.mjs` v40 묶음에서 확인합니다. v39로 만든 DB를 그대로 열어도 기록과 로그인이 유지되고, v39로 되돌려도 기록이 그대로 열리는 것을 SQLite와 PostgreSQL 양쪽에서 확인했습니다. SW 캐시 `htss-portal-v40`.
- 2026-12-22: **v39 UI·디자인 전면 고도화 — 한글 사진·파일 첨부 버튼 + 인라인 썸네일 · 카드/타이포/버튼/탭바 정돈 · SW v39**
  ① **하단 탭바 표시선 걸침 수정(v38 결함)** — 홈 활성 탭의 파란 상단 표시선(`.tab-item.active::before`)이 `top: -6px` 로 탭바 위 테두리 밖까지 1~2px 걸치던 문제를 탭 안쪽(`top: 2px`, 20×3 둥근 바)으로 옮겨 정리했습니다(모바일 ≤699px). 4대 실무 카드와 탭바 사이 여유도 `calc(var(--nav-h) + 6px)` 로 넓혀(2.1px → 8.1px) 경계가 또렷합니다. 홈 한 화면(100dvh) 자동 맞춤·4대 카드 한눈 노출·히어로·스플래시 구조는 그대로입니다.
  ② **사진·파일 첨부 한글 커스텀 UI + 인라인 썸네일(`enhanceFileInputs`, `.fup`)** — 브라우저 기본 영문 `Choose File / No file chosen` 을 화이트&블루 톤의 한글 버튼(`사진 선택` → `사진 교체` · 파일명·크기 · 삭제 ✕)으로 바꿨습니다. 사진을 고르면 고정 종횡비(단일 16:9 · 2열 카드 4:3) 썸네일이 그 자리에서 바로 뜨고(HEIC 미지원 기기는 안내 문구), 원본 `<input type="file">` 의 id·files 는 그대로라 제출 코드는 변경 0입니다. 4대 실무(`#/risk-voice` · `#/proposals` · `#/keeper` 7칸 · `#/tbm/new` 2칸 · `#/tbm/p/:id` 보완 폼 2칸)와 `#/issues` · `#/write`(다중 파일 목록) · `#/admin/users`(엑셀·CSV)에 모두 적용했고, `label.kp-photo-f` 는 `div.kp-photo-f` 로 바꿔 네이티브 선택기가 중복으로 뜨지 않게 했습니다(순회점검 `#/patrol` 의 자체 사진 슬롯은 그대로).
  ③ **UI·디자인 정교화(화이트 & 코퍼레이트 블루)** — 카드 테두리·미세 그림자(라이트/다크 inset 하이라이트 포함 · `.hsc-card` 18px 라운드), 제목/부제/라벨/배지 타이포 위계(`.ptitle` · `.fc-title` 밑줄 · `.fld > label`), 버튼·칩 그라데이션·눌림/포커스 피드백, 상단 앱바·탭바 활성 알약 링, 전체메뉴 아코디언 카드화 + 검색창 필드형, 문서 일괄 출력 카드 상단 그라데이션 액센트, 안전지킴이 `Ⅰ~Ⅴ` 섹션 헤더, 업데이트 이력(`#/changelog`) 카드·타임라인을 다듬었습니다. 홈·탭바·카드 글자 대비 WCAG AA 이상(라이트 최소 4.58:1 · 다크 최소 6.21:1).
  ④ **업데이트 이력** — `#/changelog` 맨 위에 사용자 친화적 문구 3건(사진·파일 첨부 한글 버튼 / 화면 전체 정돈 / 하단 메뉴 표시선·정렬)을 추가했습니다(사용자 노출 버전 표기는 `ver.1` 유지 · 내부 용어 0).
  ⑤ **검증** — `scripts/verify-v39.py`(Playwright) 8컨텍스트(360×640 · 360×780 · 390×844 라이트/다크 · 393×852 · 412×915 · 430×932 · 1280×800)에서 scrollHeight=innerHeight(+0) · 가로 넘침 0 · 카드–탭바 여유 8.1px · 활성 표시선 탭 안쪽(걸침 0) · 히어로 7장 cover/천장 크롭 · 4대 실무 카드 클릭 opacity<1 0프레임/scrollY Δ0 · 양호/불량 등 제자리 클릭 opacity<1 0프레임 · 파일 UI(사진 선택→교체→삭제→재선택, 썸네일 naturalWidth>0, 16:9·4:3 비율, 44px 터치) · 전 라우트 22개 가로 넘침/콘솔 오류 0 · 대비 AA · changelog 확인. `npm test` PASS(API 229 · 라우트 렌더 · 메일 42 · R2 28 · 압축 31), `npm run test:pg` 전체 PASS. 스크린샷 `downloads/group-portal-v39/`(v39-home-360x640 · v39-home-390x844-light · v39-home-390x844-dark · v39-risk-form-light · v39-keeper-form-light · v39-proposals-dark · v39-menu-light 등).
- 2026-12-22: **v38 홈 한 화면 자동 맞춤 — 실시간 톡 미리보기 제거 · 모든 휴대폰 기종 100dvh 맞춤 · SW v38**
  ① **실시간 톡 미리보기 제거** — 홈(`#/`)에서 `#homeLive` 실시간 톡 카드를 완전히 뺐습니다. 홈은 상단 헤더 + 히어로 사진 + 2×2 4대 실무 카드 + 하단 탭바뿐이고, 실시간 톡은 하단 탭바 `실시간톡`(`#/live`)으로 들어가야 보입니다. `#/live` 기능·2.5초 수신·탭바 배지는 그대로이며, 홈에 `#liveList` 가 없어도 `paintLiveComments()` 가 탭바 배지를 먼저 갱신하도록 정리했습니다.
  ② **전 기종 한 화면(100dvh) 자동 맞춤** — 홈일 때만 `#app.is-home-fit` 을 붙여(mobile ≤959px) `height: 100dvh`(폴백 100svh) flex 세로 배분: 헤더·탭바 고정, 홈 본문 안에서 히어로 `flex: 1 1 auto; min-height: 180px` 가 남는 세로 공간을 기종마다 자동으로 채우고, 4대 실무 카드는 `flex: 0 0 auto`. `max-height: 700px` 소형폰(360×640)에서는 카드 패딩·아이콘·간격을 컴팩트하게 자동 조정. 다른 화면(`#/menu`·`#/live` 등)은 클래스가 붙지 않아 스크롤 영향 0.
  ③ **소형 화면 히어로 초점 자동 보정(`heroFit`)** — 360×640에서 히어로가 약 303px로 낮아져도 머리·얼굴이 잘리지 않도록 사진별 머리 안전선(`HERO_HEAD_M`)을 지키는 범위에서 세로 초점을 위로 당깁니다(390×844 이상에서는 v37 초점 그대로 · `ResizeObserver` 로 높이 변동 시 재계산 · 자동 순환 중 높이 흔들림 0).
  ④ **검증** — `scripts/verify-v38.py` 7개 뷰포트(360×640 · 360×780 · 390×844 라이트/다크 · 393×852 · 412×915 · 430×932 · 1280×800) 전수: scrollHeight = innerHeight (+0) · 가로 넘침 0 · 탭바 위 4대 카드 4장 완전히 · 홈 실시간 톡 DOM/텍스트 0 · 콘솔/네트워크 오류 0 · 자동 순환 높이 흔들림 0 · 탭 클릭 `#/live` 정상 · 메시지 전송 후 홈 탭바 배지 유지. `npm test` PASS · `npm run test:pg` 전체 PASS.
- 2026-12-22: **v35 · 공식 버전 `ver.1` — 번쩍임 전면 제거 · 업데이트 이력 · HS2사업팀 아이콘/스플래시 · 화이트&로고 블루 · 홈 로고/히어로 cover · SW v35**
  ① **번쩍임·이질감 제거** — `#/risk-voice` 양호/불량/위험정도/그룹 토글/전체 양호, `#/proposals` 5단계 점수·적용 범위·등급 조정, `#/keeper` 가능성×중대성·우선순위·개선 전후 칩, `#/tbm/new` 시간·주기·Daily·프리셋 칩, 목록 필터 칩·부서 트리 접기·관리자 활동 필터를 모두 **제자리(in-place) 갱신**으로 바꿨습니다(전체 innerHTML 재렌더·`rvqIn` opacity 페이드 제거, 입력 중 글자/포커스 보존).
  ② **`ver.1` 공식 표기 · `#/changelog`** — 로그인 하단·전체메뉴·마이탭·회사소개 하단·스플래시 하단 `ver.1` 배지(탭 → 업데이트 이력), 타임라인 카드(출시 요약 7 + 이전 과정 4), 메뉴 아코디언 `업데이트 이력 (ver.1)` 링크. 비로그인 상태에서도 열림(로그인 화면 배지에서 진입).
  ③ **브랜드** — 아이콘·스플래시 `HS2사업팀`(아이콘 PNG 4종 재생성 · `scripts/make-icons.py` Pretendard Bold 자동 맞춤), manifest `name`/`short_name` `HS2사업팀`, CSS 토큰 화이트&코퍼레이트 블루(라이트 `#F3F8FE`/`#0D66B8`, 다크 `#060B14`/`#1668B8`), 홈 히어로 상단 공식 H 마크 로고 배치 + 양옆 블러 레이어 제거·`cover`(50% 20%) 확대.
  ④ **검증** — `scripts/verify-v35.py`(Playwright: opacity<1 0프레임·scrollY Δ0·DOM 노드 유지·AA 대비·7장 히어로 cover·가로 넘침 0·콘솔 오류 0), `npm test` PASS, `npm run test:pg` PASS. SW 캐시 `htss-portal-v35`.
- 2026-12-22: **v34 모바일 TBM 공식 회의록(별첨3-8) · 안전지킴이 활동보고서 통합양식 · 4대 실무 원클릭 엑셀/워드/PDF 일괄 출력 · SW v34**
  현장은 폰으로 몇 번 탭해 끝내고 → 데이터는 DB 한곳에 쌓이고 → 관리자는 버튼 한 번으로 제출용 엑셀·워드·PDF를 뽑는 구조를 완성했습니다.
  ① **`#/tbm`** — 빠른 시간 칩(주간 06:55~07:00 / 야간 17:55~18:00 / 직접 입력)·주기 가이드 칩(고위험 Post 매일 / 저위험 Post 매주)·권장 4~10명 안내, 대상 Post, 활동주관(소속·직책·성명 자동 채움 + 자필 서명 패드), 잠재위험요인↔대책·중점위험요인↔대책, Daily 점검 5항목(Y/N), 작업 전 안전점검·작업 후 결과·미참자 전달 숙지 메모, 활동 사진 1~2장(촬영일자 자동 표기). 상세에 회의록 카드 + 관리자 '회의록 보완' 폼(`PATCH /api/tbm/:id/record`), 별첨3-7 활동현황 `.xlsx`(공식 15열)·회의록 `.docx`·인쇄/PDF(회의록+서명부 2페이지). QR 비로그인 현장 서명 유지.
  ② **`#/keeper`** — 통합양식 Ⅰ 기본정보(계정 자동 채움·입사일자·활동기간) / Ⅱ 주요 활동 4칸 / Ⅲ 위험성평가(근거 「사업장 위험성평가에 관한 지침」 고용노동부고시 제2026-73호 · 아차사고 포함 제10조제3항, 가능성 1~5 × 중대성 1~4 곱셈법 자동 계산 → 20~16 허용 불가 · 15 중대한 · 12~9 상당한 · 8~6 경미한 · 5~4 허용 가능한 · 3~1 수용 가능한 6단계 배지 점등, 개선 후 전/후 비교, 개선대책 우선순위 4종 다중 선택) / Ⅳ 활동 사진(개선 전·후 최대 2쌍 + 아차사고 2장 + 위치·설명) / Ⅴ 개선 제안 연계 아코디언(구분·주제·목적·현행·문제점·개선방안·기대효과·희망등급 + 토글 켜고 제출 시 `safety_proposals` 자동 생성 연결).
  ③ **4대 실무 문서 일괄 출력** — 모든 목록 화면 상단 `문서 일괄 출력` 카드(기간 from/to·구역/부서 필터·이번 달/전체 빠른 선택)로 `.xlsx`·`.docx` 다운로드 + `PDF 일괄 인쇄`(선택 건/필터 전체, 건당 1페이지 `@media print` A4 공식 양식, `#/proposals`는 목록 선택 상자로 고른 건만 인쇄). `office.js`(ExcelJS/docx)가 서버에서 헤더 배경색·테두리·열 너비·줄바꿈·요약 시트를 만들고, 파일명은 ASCII(`hs2-*.xlsx|docx`).
  ④ **안정성** — 저장·제출·PDF 버튼 로딩/disabled 상태 + 더블클릭 중복 요청 차단(일괄 PDF export-data 1회·회의록 PATCH 1회), 신규 컨트롤 44px 터치, 다크/라이트·360/390/1280에서 가로 넘침 0.
  ⑤ **검증** — `test/verify-curl.sh` [27] v34 API 6항(개설·보완·검증 오류 코드·4대 실무 엑셀/워드 실제 openpyxl·XML 검증·권한 403), `test/smoke.mjs` v34 화면/인쇄 스펙, `npm test` PASS(API 229 + 라우트 31 + 메일 42 + R2 28 + 압축 31), `npm run test:pg` 전체 PASS, `scripts/verify-v34.py` 대회 제출급 무결점 점검 전체 통과(CLS·깜빡임 0, 라우트 23개 × 4환경 가로 넘침/잘림/깨진 이미지 0, 실제 다운로드 파일 12/12 무결성, 일괄 PDF 4종 + PDF 저장, UI 엑셀/워드 다운로드, 더블클릭 방지). SW 캐시 `htss-portal-v34`.

- 2026-12-22: **v33 공식 양식 2종 — 위험요인 조사(사업장 순회점검) 21문항 · 산안위 안전보건 개선제안 등급 심사표(위원회 심사 · 최종 심사) · SW v33** —
  사용자가 회사 공식 양식 DOCX 3종을 올리며 그대로 하지 말고 깔끔하게 가공해서 반영해 달라고 지시한 것을 반영했습니다. ① **`#/risk-voice` 위험요인 조사 21문항** — 기존 입력칸(구역·순회점검 연계·유해·위험요인·의견·사진·자필 서명)은 그대로 두고, 상단 메타(점검일·요일 자동, 소속, 조사 업무/점검 장소, 근로자 성명)와 21문항을 4개 카테고리 아코디언(① 작업환경·위치 1–4 ② 고소·장비·끼임 5–9 ③ 화학·전기·낙하 10–16 ④ 인적·보호구·비상대응 17–21)으로 묶어 추가했습니다. 문항은 짧은 핵심 문장 + 작은 보조 캡션으로 다듬고 인쇄/CSV에는 공식 원문을 그대로 씁니다. `전체 양호` 원탭, 카테고리별 양호/불량/미체크 배지, 44px+ 양호/불량 버튼, 불량 선택 시에만 조건부 `문제점·개선방향` + `상/중/하`(최고 정도를 대표 위험수준에 자동 반영), 미체크·누락 시 제출 차단. 상세는 21문항 카드, 인쇄는 공식 열 순서(구분·점검내용·양호/불량·문제점/개선방향·위험정도) 21행, 관리자용 공식 양식 21문항 CSV 추가(`/api/risk-opinions/export-checklist.csv`).
  ② **`#/proposals` 산안위 등급 심사표** — 6개 항목(타당성 15·창의성 20·효율성 25·기여도 25·지속성 20·노력 정도 15 = 120점)을 모던 채점 카드로 구성(5단계 버튼: 최고/보통/최저 프리셋 + 중간 2칸 직접 입력 0.1 단위, 실시간 총점 프로그레스·예상 등급). `proposal_reviews` 에 위원별 심사표 저장(제척 포함), 유효 위원 3명 이상이면 최고점·최하점을 뺀 절사평균·2명 이하면 전체 평균, 항목별 평균·총점·가(101+)/나(86~100)/다(71~85)/라(70 이하) 등급 자동 산출. 최종 심사표에서 심사위원장·심사일·등급 조정·적용(확대) 범위 5지선다(`전 그룹`·`일부 그룹` 선택 시 `대표이사 시상 대상` 배지)·검토 의견을 확정하면 상태가 채택·시행으로 바뀝니다. 인쇄는 위원회 심사표(유효 위원별) + 최종 심사표를 공식 표로 출력, CSV 2종(`/api/proposals/export-reviews.csv`, `/api/proposals/export-final.csv`·`/:id/export-final.csv`) 추가.
  ③ **DB 무중단 마이그레이션** `migrateFpV33Columns`(risk_opinions 3컬럼·safety_proposals 8컬럼, SQLite/PostgreSQL 공통) + `proposal_reviews` 테이블. ④ 테스트: `test/verify-curl.sh` 26-1~26-4(21문항 검증·CSV / 위원회 절사평균·2명 전체평균 / 최종 확정·CSV / 백업), `test/smoke.mjs` v33 스펙 12건, `scripts/verify-v33.py` Playwright(모바일 다크·라이트·데스크톱, 콘솔/네트워크 오류 0·가로 넘침 0·대비 AA·44px 터치) 통과. `public/sw.js` 캐시 `htss-portal-v33`.


- 2026-12-21: **v32 홈 히어로 사진 그림자·비녜트 제거(밝고 깨끗한 사진 + 하단 문구 가독성 유지) · SW v32** —
  사용자가 v31 홈 히어로 스크린샷을 보고 `"사진에 그림자 같은거 하지마"`라고 지시해, 사진을 어둡게 덮던 효과를 걷어냈습니다. ① **스크림**(`.home-hero-scrim`) — 상단·좌우 어두운 비녜트(좌우 `90deg` 그라데이션 `rgba(…,.42)`)와 중앙을 덮던 세로 그라데이션(`64% .46 → 100% .9`)을 제거하고, 문구가 놓이는 **맨 아래 구간에만 얇은 하단 페이드 하나**를 둡니다(위쪽 약 73%는 완전 투명 · 모바일 `0%→75% 0 → 81% .30 → 90% .50 → 100% .64`, 데스크톱 `0%→73% 0 → 80% .48 → 90% .64 → 100% .72`). ② **블러 배경**(`.home-hero-bg`) — `brightness(.66)`(어둡게 누름)을 제거하고 `blur(26px) brightness(.96) saturate(1.04)`로 원래 밝기에 가깝게 부드럽게만 블러해, 모바일 좌우 블러 여백이 검은 띠가 아니라 사진 색감 그대로의 밝은 면으로 이어집니다(라이트 모드에서도 깨끗). ③ **그림자 제거** — 히어로·전면 사진(`.home-hero-img.hero-slide`)·배경 레이어에 `box-shadow: none`, 전면 사진 필터 없음, 로드 전 기본 배경은 `#0b1220`(검정) 대신 `var(--surface-2)`(테마 색). ④ **문구 가독성(WCAG AA)** — 인사 문구 `text-shadow`를 `0 2px 14px rgba(0,0,0,.6)` → `0 1px 2px rgba(0,0,0,.45)`로 최소화하고 kicker(`HUMAN TSS · HS2 사업팀`)는 `#FFFFFF` + `0 1px 2px rgba(0,0,0,.5)`. 얇은 하단 페이드와 함께 7장 모든 사진에서 대비를 실측했습니다 — 모바일 다크 kicker 최소 10.23:1 · 인사 12.42:1 / 모바일 라이트 kicker 4.92:1 · 인사 7.85:1 / 데스크톱 kicker 5.36:1 · 인사 7.83:1(문구 뒤 실제 배경 픽셀 중앙값 밝기 기준 · 가시성 유지). v31의 장점(사진 비율 자동 계산 `heroFit` · `contain` 잘림 0% · 7종 크로스페이드 높이·카드 튐 0 · 전체메뉴 4그룹 14/12링크 · 왼쪽 여백 18px)은 그대로 유지합니다. 수정 파일: `src/02_appcss.html`, `src/10_app4.js`(스크림 `aria-hidden`·주석) → `node build.mjs`, `public/sw.js` `htss-portal-v32`, `scripts/verify-v32.py`(신규: v31 검증 + `check_hero_no_shadow` — box-shadow 0 · 배경 blur+brightness≥0.9 · 스크림 단일 하단 페이드(90deg 없음·70% 미만 알파 0·최대 ≤0.75) · text-shadow blur ≤4px · 7장 문구 대비 AA 실측), `README.md`. 검증: `npm test` · `npm run test:pg` 전체 PASS, `scripts/verify-v32.py` RC=0, 스크린샷 `downloads/group-portal-overview/v32-mobile-dark-home.png` · `v32-mobile-light-home.png` · `v32-desktop-home.png` · `v32-mobile-dark-menu.png` · `v32-desktop-menu.png`.

- 2026-12-21: **v31 홈 히어로 사진 자동 맞춤(잘림 0) · 전체메뉴 준비중 그룹(근무 · 출입 관리) 숨김 · SW v31** —
  ① **히어로 사진 자동 맞춤** — v30의 `object-fit: cover` + 고정 높이(모바일 40dvh ≈ 338px)는 세로 사진을 위아래로 50% 가까이 잘라 인물이 허벅지·가슴 위에서 잘렸습니다. 이제 히어로는 두 겹입니다: **(1) 배경 레이어** = 같은 사진을 `object-fit: cover` + `blur(24px) brightness(.66)` + `scale(1.16)` 으로 박스 전체를 채우고(모바일은 세로형 사진과 같은 원본을 씀), **(2) 전면 레이어** = 원본 사진을 `object-fit: contain` 으로 박스 안에 통째로(잘림 0, 머리끝부터 원본 하단까지 전부) 보여 줍니다. 전면 사진 좌우 가장자리는 `mask-image` 로 최대 24px 페이드해 블러 배경과 부드럽게 잇고, 그 위에 다크 그라데이션(세로 + 좌우 비녜트)을 올려 경계를 잇고 문구를 항상 또렷하게 했습니다. 히어로 높이는 사진 로드 시 원본 비율(`naturalWidth/naturalHeight`)을 읽어 JS `heroFit()` 이 `min(상한, 폭/비율)` 로 자동 계산합니다 — 상한 모바일 약 44vh(390×844에서 371px) · 데스크톱 400px, 하한 모바일 220px · 데스크톱 260px, 로드 전에는 9:16·16:9 비율 placeholder 로 자리를 잡아 CLS 0. 사진 비율이 달라 높이가 바뀔 때만 0.45초 높이 보간, 같은 비율이면 그대로 두어 7종 크로스페이드 중 높이·카드 위치 튐 0입니다. 히어로 문구(`HUMAN TSS · HS2 사업팀`·인사말)는 왼쪽 여백을 `page-pad + 4px`(모바일 18px)로 넓히고 그라데이션 위에 올려 가장자리에 걸리지 않게 했습니다.
  ② **첫 화면 균형** — 모바일 390×844에서 히어로 371px + 4대 실무 카드 4장(2×2, 세로 간격 10px 유지) + 실시간 톡 헤더까지 첫 화면에 들어오도록 히어로 상한과 세로 간격을 조정했습니다(카드 자르기·숨김 없음). 데스크톱 1280×800은 4열 유지.
  ③ **전체메뉴 준비중 그룹 숨김** — 사용하지 않는 `준비중` 메뉴 그룹 **`근무 · 출입 관리`**(주간 근무표 `#/shift/table` · 근무 현황 `#/shift` · 게이트 상태 `#/gates` · 출입 · 보안 `#/access`)를 `menuGroups()` 에서 제거해 전체메뉴가 실제 사용·구현된 **4개 그룹**(`현장 페이퍼리스 4대 실무` · `현장 소통 · 점검` · `안전 · 교육 자료` · `사업팀 · 계정 관리`)으로 정리됩니다(관리자 14링크 · 일반 12링크 · 준비중 배지 0). v30 순회/이슈처럼 라우트·화면 코드는 그대로 두고 URL 직접 접근 시 기존 준비중 안내 화면이 나옵니다.
  `public/sw.js` 캐시 `htss-portal-v31`. 테스트: `test/smoke.mjs` v31 스펙(메뉴 4그룹 · 링크 14/12 · 준비중 0 · 근무·출입 링크 없음, v30 스펙 유지), `scripts/verify-v31.py` Playwright 390×844 다크·라이트 + 1280×800에서 히어로 잘림 0(contain·표시 영역 vs 원본 비율·박스 안 온전히·배경 같은 사진 cover+blur)·비율 자동 맞춤(9:16·3:4·1:1·4:3·16:9·21:9 합성 실측)·7종 크로스페이드(높이·카드 튐 0)·문구 여백/잘림·첫 화면 카드 4장+실시간 톡 헤더·전체메뉴 4그룹(스크린샷 `v31-mobile-dark-menu.png`)·v30 회귀·/sw.js `htss-portal-v31` 확인, 스크린샷 `downloads/group-portal-overview/v31-*.png`. `npm test` · `npm run test:pg` 전체 PASS.

- 2026-12-21: **v30 내비게이션·홈 정리 — 사이드 메뉴 전면 제거 · 히어로 축소 · 홈 4대 실무 → 실시간톡 · 순회사진/이슈 내비 숨김 · SW v30** —
  ① **사이드 메뉴 전면 제거** — 상단 앱바 왼쪽 `≡`/`✕` 버튼(`#menuBtn`)과 슬라이드 드로어·데스크톱 사이드바 관련 DOM/JS(`openNav`·`closeNav`·`menuToggle`·`paintMenuBtn`·`nav-collapsed`)·CSS(`.sidebar`·`.side-*`·`.brand`·`.nav-item`·`.subwrap`·`.scrim`·`#navToggle`)를 모두 삭제. 상단바 왼쪽은 아바타 + 포털 제목만 남김(간격 10px).
  ② **하단 탭바 3개(홈 · 실시간톡 · 전체메뉴)** — `NAV_TABS` 배열 한 곳에서 관리하고 CSS 변수 `--tab-n` 으로 열 수를 균등 배분(나중에 2개로 줄일 때 배열 한 줄만 빼면 됨). 라벨 13px · 항목 60px · 대비 강화.
  ③ **홈 재구성** — 히어로를 모바일 40dvh(390×844에서 338px, 기존 약 475px 대비 -29%) · 데스크톱 최대 340px로 줄이고, 바로 아래 4대 실무 카드(모바일 2×2 · 데스크톱 4열, 카드 제목 14px · 숫자 24px · 대기 배지 11px · 카드 높이 116px) → 그 아래 실시간 톡 카드(기존 `liveCardHtml({compact:true})` 그대로) 순으로 배치. 첫 화면(스크롤 없이)에 카드 4장과 실시간 톡 헤더가 보이며 그 밖의 홈 블록은 없다. WCAG AA 대비 확인(다크 최소 6.56:1 · 라이트 최소 5.66:1).
  ④ **순회사진 · 이슈 내비 숨김(삭제 아님)** — 하단 탭바와 전체메뉴 아코디언에서 `순회점검 · 사진`(`#/patrol`) · `이슈 · 조치`(`#/issues`) 링크를 제거(전체메뉴 20→18링크). 위험성평가 의견 상세의 순회점검 항목은 링크 대신 정보 표시로 변경. 라우트 `#/patrol` · `#/issues` 화면·API·DB·보고서 집계·백업·`#/risk-voice` 연계 드롭다운(순회점검이 없으면 '연계 안 함')은 그대로 보존하고 URL 직접 접근 시 정상 동작한다 — **화면 내비게이션에서만 숨긴 상태**라 추후 되돌리기 쉽다.
  `public/sw.js` 캐시 `htss-portal-v30`. 테스트: `test/smoke.mjs` v30 스펙(사이드 메뉴 0 · 탭 3개 · 홈 hero→카드4→실시간톡 · 전체메뉴 18/16링크 · 순회/이슈 링크 0 · 의견청취 빈 목록 '연계 안 함'), `scripts/verify-v30.py` Playwright 390×844 다크·라이트 + 1280×800에서 히어로/카드/탭바 · 전체메뉴 · 실시간톡 · 위험성평가 등록·자필 서명 · 직접 URL · 라우트 순회(콘솔/네트워크 오류 0 · 가로 넘침 0 · 탭바 가림 0), 스크린샷 `downloads/group-portal-overview/v30-*.png`. `npm test` · `npm run test:pg` 전체 PASS.

- 2026-12-21: **v29 현장 페이퍼리스 4대 실무 전면 개편 (SW v29)** —
  홈(`#/`) 히어로 바로 아래 최상단에 **현장 페이퍼리스 4대 실무** 바로가기 카드 4장(모바일 2×2 · 데스크톱 4열: 산안위 개선제안 · 위험성평가 의견청취 · 모바일 TBM · 안전지킴이)을 놓고, 각 카드에 아이콘·실시간 건수(`/api/work-summary`)와 대기 배지(`심사 대기 N`·`검토 N`·`미서명 N`·`확인 대기 N`)를 표시합니다(대기 0이면 배지 숨김). 전체메뉴(`#/menu`)는 5개 아코디언으로 재편해 첫 그룹 `현장 페이퍼리스 4대 실무`에 4개 실무(어드민 대기 배지 포함)를, 나머지 기존 메뉴는 `현장 소통 · 점검`·`근무 · 출입 관리`·`안전 · 교육 자료`·`사업팀 · 계정 관리` 4그룹으로 유지합니다. 신규 실무 3종은 **PostgreSQL·SQLite 겸용 DB CRUD + 권한 분리(작성 로그인 · 심사/확인/CSV 관리자) + R2/로컬 사진 첨부 + 자필 서명 패드 + CSV(UTF-8 BOM) + 인쇄/PDF 뷰 + 감사로그**로 구축했습니다: (1) **산안위 개선제안 등급 심사 `#/proposals`** — 제목·분류 5종·구역·문제점·개선방안·기대효과·사진 작성, 상태 접수대기/심사중/채택·시행/보류, S/A/B/C·보류 등급, 심사점수 0~100, 심사평·포상/적용계획, 산안위 심사 결과서 인쇄, CSV 20열. (2) **위험성평가 의견청취 `#/risk-voice`** — 구역·유해·위험요인·위험수준 상/중/하·의견·사진·자필 서명 등록, 기존 순회점검(`#/patrol`) 연계(`patrolId`·점검 카드의 `의견청취 연계` 버튼·화면 상단 `의견청취` 바로가기·`#/risk-voice?patrol=` 자동 선택), 관리자 조치결과/답변, 법정 증빙용 의견청취 결과서 인쇄, CSV 18열. (3) **안전지킴이 `#/keeper`** — 활동일 기본 오늘(KST)·근무조·구역, 현장 6대 점검항목 원탭(양호/주의/불량)·계도·시정·특이사항·사진·자필 서명 일지 제출, 관리자 확인 코멘트, 활동일지 인쇄, CSV 23열. 보고서·통계(`/api/reports/summary`·CSV)에 개선제안·의견청취·안전지킴이 카드·KPI·섹션·팀 표 3열을, 전체 백업(`/api/admin/backup.json`, `formatVersion` 3)에 `safetyProposals`·`riskOpinions`·`keeperLogs`(자필 서명 포함)를 추가하고 활동 이력 카테고리 `proposal`·`risk`·`keeper` 를 넣었습니다. `public/sw.js` 캐시 `htss-portal-v29`. 테스트: `test/verify-curl.sh` [22]~[25] 28건(권한·검증·작성·심사·조치·확인·CSV BOM·보고서·백업·work-summary·활동이력), `test/smoke.mjs`(홈 카드 4·배지·메뉴 5그룹 20링크·신규 3종 화면/상세/인쇄/권한)·`test/pg-smoke.cjs` 2-8(PostgreSQL 모드 전체 흐름)·6-1(레거시 DB 자동 테이블 생성), 실브라우저 Playwright(`scripts/verify-v29.py`) 390×844 다크·라이트(Android Chrome) + 1280×800 데스크톱에서 등록·자필 서명(캔버스)·관리자 심사/조치/확인·인쇄 매체 전환·필터·검색·라우트 순회(콘솔/네트워크 오류 0 · 가로 넘침 0 · 탭바 가림 0), 스크린샷 `downloads/group-portal-overview/v29-*.png`. `npm test`·`npm run test:pg` 전체 PASS.

- 2026-12-20: **안전자료실 KOSHA 공식 자료 3건 추가(f18~f20) · 본문 URL 클릭 가능 링크 · SW v28** —
  안전보건공단(KOSHA) 공식 자료 3건을 안전자료실에 추가해 총 17건 → **20건**이 되었습니다(작성자 m3 박세윤 · 게시일 2026-12-20): `[KOSHA] 업무직 직종별 안전작업 절차 — 경비원 편`(분류 `SOP·매뉴얼` · 경비·출입통제 / 순찰·미끄러짐 예방 / 초소·감정노동·뇌심혈관 관리 / 교통정리 핵심 + 8대 재해사례 + 14항목 자율점검표 + 공단 자료실 상세·PDF 내려받기 링크) · `[KOSHA] 겨울철 한파·한랭질환 예방 가이드 & 자율점검표`(분류 `비상·안전수칙` · 3겹 방한복 등 따뜻한 옷·물·장소 3대 수칙, 영하 7℃ 이하 금속 맨손 접촉 금지, 한파 단계별 대응, 저체온증·동상 응급조치 + 자율점검표·예방 가이드 링크) · `[KOSHA] 안전보건 실무길잡이 — 건물등의 종합관리사업`(분류 `교육·체크리스트` · 위험성평가 절차, 정기 안전보건교육 기준, 근골격계·뇌심혈관·직무스트레스 관리 + 공단 자료실 링크). `safety-seed.js` 에 `SAFETY_KOSHA_DEFAULTS`·`SAFETY_KOSHA_KEY`(`safety_library_kosha_v1`)를 추가하고 서버 부팅 시 `ensureSafetyLibraryKosha()` 가 v27 과 별개 플래그(`safety_library_kosha_v1`)로 1회만 보충하며(이미 같은 ID가 있으면 건너뜀 · 감사로그 `safety.kosha`), 이미 v27 이 적용된 운영 Neon DB에도 재시작만으로 자동 반영됩니다. 본문(`.prose`) 렌더러 `inline()` 에 `linkify()` 를 넣어 `https://…` URL 을 이스케이프한 뒤 새 탭 링크(`<a class="prose-link" target="_blank" rel="noopener noreferrer">`)로 바꾸고, 문장 끝 구두점은 링크 밖으로 두며 `javascript:` 등은 링크하지 않습니다(XSS 이스케이프 유지 · 긴 URL 줄바꿈 CSS 추가). `public/sw.js` 캐시 `htss-portal-v28`. 테스트: `test/verify-curl.sh` [21] 총 20건·분류 3/7/5/5·KOSHA 3건 분류·제목·작성자·게시일·본문 URL·`safety_library_kosha_v1`·`safety.kosha` 감사로그, `test/smoke.mjs`(카드 20 · KOSHA 3건 상세 링크 2/2/1 · `inline()` XSS·링크 검증), `test/pg-smoke.cjs` 4-4(v27 적용 DB에서 재시작 시 17→20 자동 보충), 실브라우저 Playwright(`scripts/verify-safety-v28.py`) 390×844 다크·라이트(Android Chrome·삼성 인터넷)·1280×800 다크·라이트·일반 직원 계정에서 목록 20건, f18~f20 상세 공식 출처 링크 클릭 가능·실제 클릭 시 새 탭 열림·`target`/`rel`·가로 넘침 0·콘솔/네트워크 오류 0, 라우트 순회(46개) 확인. 스크린샷 `downloads/group-portal-overview/v28-*.png`. `npm test`·`npm run test:pg` 전체 PASS.
- 2026-12-20: **안전자료실(`#/safety`) 정식 오픈 — 실제 DB(`posts` kind=safety + `attachments`) 기반 자료실 · 분류 4종·실시간 검색·필독·첨부 · SW v27** —
  전체메뉴 `안전 · 교육 자료`의 `안전자료실`에서 `준비중` 배지를 떼고(준비중 5곳→4곳: `#/shift/table`, `#/shift`, `#/gates`, `#/access`), 로그인한 전 직원이 열람·검색·첨부 다운로드할 수 있는 안전자료실을 열었습니다. (1) **백엔드·기본 시드** — `posts(kind='safety')` 와 `attachments`, 기존 `GET /api/posts?kind=safety&cat=&q=&pin=`·`GET /api/posts/:id`(조회수 +1)·`POST/PUT/DELETE /api/posts`(관리자 전용, 일반 403)·`/api/attachments/:id/download` 를 그대로 살렸습니다. 서버 시작 시 `ensureSafetyLibrary()`(`safety-seed.js`)가 `app_settings.safety_library_v27` 표시로 **한 번만** 실행되어, 기존 데모 안전자료 12건(f01~f12)은 내용·첨부·조회수를 그대로 둔 채 실무 4분류로 분류만 옮기고(보안장비·검색 3 / SOP·매뉴얼 6 / 비상·안전수칙 4 / 교육·체크리스트 4, 총 17건), 실무 기본 자료 5건(f13~f17)을 보충합니다: `M/D · S/G · X-Ray 보안장비 기본 점검`(필독) · `출입인원 검색 및 CS 응대 표준` · `비상상황 대응 및 한랭질환 예방 수칙` · `TBM · 위험성평가 체크리스트` · `X-Ray 화상 판독 기본 — 반입금지 물품 식별 기준`. f13·f16 에는 체크리스트 CSV 2개를 업로드와 같은 저장소(R2 / PostgreSQL BYTEA / uploads)에 실제 첨부로 넣었고, 감사로그 `safety.seed` 를 남깁니다. (2) **화면 `#/safety`** — 분류 필터 칩 5개(`전체` / `보안장비·검색` / `SOP·매뉴얼` / `비상·안전수칙` / `교육·체크리스트`, 건수 표시)와 실시간 키워드 검색창(제목·요약·본문·태그·작성자·분류, 140ms 디바운스, 검색어 지우기), 관리자에게만 보이는 `+ 새 자료 등록`(`#/write?kind=safety`), 자료 카드(분류 배지 · `필독` 핀 · 요약 2줄 · 작성자 · 작성일 · 첨부 개수 · 조회수)를 1열(모바일)·2열(데스크톱)로 보여 주고, 카드를 누르면 `#/safety/p/:id` 상세(본문 · 사진 미리보기 · 첨부 다운로드 · `목록으로 돌아가기` · 관리자 수정/삭제)로 들어가며 상세 열람 시 조회수가 1씩 올라갑니다(`GET /api/posts/:id`). `#/safety/list` 도 같은 화면으로 동작합니다. 라우팅: `soonInfo()` 에서 `safety` 제거 · `menuGroups()` `soon:true` 제거, `render()` `#/safety` 분기, 제목(`안전자료실 · 휴먼TSS 시설·안전 포털`) · 브레드크럼 추가. CSS 는 기존 토큰만 써서 라이트·다크에 자동 반응(`src/02_appcss.html` 의 `.sf-*`). `public/sw.js` 캐시 `htss-portal-v27`. 테스트: `test/verify-curl.sh` [21] 안전자료실 시드·분류·검색·조회수·첨부 다운로드·권한·관리자 등록/수정/삭제, `test/smoke.mjs`(준비중 배지 5→4 · `#/safety` 셸/칩 5/카드 17/필독/분류 필터/실시간 검색/빈 상태/관리자 전용 버튼/상세·첨부·목록 복귀/사진 미리보기/`#/safety/list`/404 · CSS 감사), 실브라우저 Playwright(`scripts/verify-safety-v27.py`) 390×844 다크·라이트(Android Chrome·삼성 인터넷)·1280×800 다크·라이트·일반 직원 계정에서 `#/menu` → `#/safety` 클릭 진입(빈 화면 0회), 분류 필터(비상·안전수칙 4건), 키워드 검색(한랭질환 1건→지우기→빈 상태), 상세 열람·CSV 첨부 다운로드 200·BOM·목록 복귀, 콘솔/네트워크 오류 0·가로 넘침 0·탭바 가림 0 확인. 스크린샷 `downloads/group-portal-overview/v27-*.png`. `npm test`·`npm run test:pg` 전체 PASS.
- 2026-12-20: **보고서 · 통계(`#/reports`) 정식 오픈 — 실제 DB 집계 대시보드 · CSV · 인쇄/PDF · SW v26** —
  전체메뉴 `안전 · 교육 자료`의 `보고서 · 통계`에서 `준비중` 배지를 떼고, 가짜 샘플 없이 실제 DB 테이블(`patrol_inspections`·`issues`·`tbm_sessions`·`tbm_invites`·`tbm_guest_signatures`·`handovers`·`posts`·`notice_reads`·`users`)만 집계하는 현장 통계 화면을 열었습니다. (1) **API** — `GET /api/reports/summary?range=week|month|30d`(+`start`·`end` YYYY-MM-DD KST, 최대 366일, 기본 `month`)와 `GET /api/reports/summary.csv?range=…`(UTF-8 BOM · CRLF · `hs2-report-<range>-<from>_<to>.csv` · 감사로그 `report.export`). 로그인한 직원 모두 열람·내보내기 가능(기존 현장 기능과 같은 `requireAuth`, 비로그인 401). 집계 항목: 순회점검 총 건수·이상/조치 필요(`점검 전/후 사진 첨부` 기분 건)·일자별 추이·구역별, 이슈 등록·상태별(조치완료/조치중/미조치)·처리율, 모바일 TBM 개설 회차·초대 대비 자필 서명률·외부(QR) 게스트 서명, 인수인계 건수·인계 확인, 최근 발행 공지 5건의 활성 계정 기준 평균 열람률, 팀/부서별 순회·이슈·TBM 참여 표. (2) **화면 `#/reports`** — 기간 전환 칩(`이번 주`/`이번 달`/`최근 30일`) · `CSV 내보내기` · `인쇄 / PDF 저장`(`window.print()`), 핵심 KPI 4칸(모바일 2×2 · 데스크톱 4열: 순회점검 · 이슈 처리율 · TBM 서명률 · 공지·인수인계), 순회점검 일자별 세로 막대(총 점검 + 이상·조치 필요 구간, 30·31일은 좁은 막대로 모바일에서도 한 화면에), 구역별·이슈 상태별 가로 막대, TBM 서명률 진행 막대, 최근 공지 열람률, 팀별 요약 표. 외부 라이브러리 없이 CSS 막대만 사용하고 기존 토큰(`--brand*`·`--surface*`·`--ink*`·`--ok`·`--warn`·`--bad`·`--cyan`·`--violet`)으로 라이트·다크 테마에 자동 반응(`src/02_appcss.html`의 `.rep-*`). `@media print`에서는 도구·머리·탭바를 숨기고 흰 배경·보고서 머리글(기간·생성 시각)·KPI 4열·카드 잘림 방지로 인쇄/PDF 레이아웃을 읽게 다듬었습니다. 라우팅: `soonInfo()`에서 `reports` 제거·`menuGroups()` `soon:true` 제거, `render()` `#/reports` → `pageReports()`, 하위 `#/reports/list`·`#/reports/p/:id`는 기존 보고서 문서 화면으로 동작, 제목(`보고서 · 통계 · 휴먼TSS 시설·안전 포털`)·브레드크럼 추가. `public/sw.js` 캐시 `htss-portal-v26`. 테스트: `test/verify-curl.sh` [20] 보고서 API·기간 검증·실제 기록 생성 델타·이슈 상태 전이·CSV BOM·감사로그, `test/smoke.mjs`(준비중 배지 6→5 · `#/reports` 셸/기간 칩/KPI 4/막대/표/인쇄 머리글/로딩·오류/기간 전환 CSV URL/하위 문서 경로 · CSS 감사), 실브라우저 Playwright(`scripts/verify-reports-v26.py`) 390×844 다크·라이트(Android Chrome·삼성 인터넷)·1280×800 다크·라이트·일반 직원 계정에서 `#/menu` → `#/reports` 클릭 진입(빈 화면 0회), 기간 칩 3회 전환(31→7→30→31칸, 빈 본문 0회), CSV 200·BOM, 인쇄 미디어 레이아웃·`window.print()` 호출, 콘솔/네트워크 오류 0·가로 넘침 0·탭바 가림 0 확인. 스크린샷 `downloads/group-portal-overview/v26-*.png`. `npm test`·`npm run test:pg` 전체 PASS.
- 2026-12-20: **회사 소개(`#/about`) 정식 오픈 — 휴먼TSS 공식 홈페이지(humantss.com) 내용 반영 · SW v25** —
  전체메뉴 `HS2 사업팀 소개`의 `준비중` 배지를 떼고, 사용자가 공유한 휴먼TSS 공식 홈페이지의 사실만으로 `#/about` 화면을 새로 만들었습니다(추측·과장 없음). (1) **Hero** — 브랜드 블루 그라데이션 위에 격자·방패 문양을 은은하게 깔고 `휴먼TSS` · "1970년대 한국안전시스템과 에스원을 거쳐 50년 이상 축적한 노하우를 보유한 보안 서비스 전문 기업" · 고객 철학(삼성그룹 인원뿐 아니라 관계사·협력사 관련 업무 종사자 모두가 고객) · `공식 홈페이지`(`https://humantss.com/`, 새 탭 `noopener noreferrer`) · `본사 031-299-0299`(`tel:`) 버튼. (2) **KPI 4칸**(모바일 2×2 · 데스크톱 4열) — `50년+` 보안 노하우 · `2,500명` 임직원 · `27개` 사업장(수도권·충남·해외 베트남) · `1,800억+` 매출액. (3) **7대 핵심 사업분야** — 1열(모바일)·2열(데스크톱, 마지막 카드 전체 폭) 아이콘·태그 카드: 출입인원 검색(인원게이트·금속/X-ray·안면인식·스마트검색·V2) · 고객자산 및 보안물품 검색(전산 반/출입·VPS·DPT) · 차량 및 적재물품 검색(아마노·볼라드·반/출입 단말기) · 방문객 출입서비스(출입증 발급·물품 봉인/보관·위치안내) · 관제센터 운영 및 비상상황 대응(24시간 CCTV·적외선/광케이블 감지기) · 사내·외 구역 보안 입회 · 보안 컨설팅. (4) **교육·인재 육성 체계** 카드 — 신입·기존 사원 가치/직무교육, 보안장비(M/D·S/G·X-Ray) 운용·판독, 인원검색·고객응대(CS), 산업안전·위험성평가, 온라인 수강 및 자격증 취득 상점 제도. (5) **본사 오시는 길·연락처** — (우 16571) 경기도 수원시 권선구 권광로 141, 8층(서울보증보험 빌딩) · 분당선 수원시청역 3번 출구 도보 3분 · 전화 `031-299-0299`(`tel:031-299-0299`) · 팩스 `031-299-0290` · 공식 홈페이지 버튼. 라우팅: `render()`에 `#/about` → `pageCompanyAbout()` 분기 및 제목(`HS2 사업팀 소개 · 휴먼TSS 시설·안전 포털`)·브레드크럼 추가, `menuGroups()`의 `soon:true` 제거, `soonInfo()`는 `#/about`·`#/about/org`는 정식 화면(null)으로 두고 미구현 하위 경로(`#/about/member/...` 등)는 기존처럼 `준비 중` 안전 화면으로 유지. CSS는 기존 토큰(`--brand*`·`--surface*`·`--ink*`·`--r*`·`--sh*`·`--fs*`)만 써서 라이트·다크 테마에 그대로 반응(`src/02_appcss.html`의 `.abt-*`). `public/sw.js` 캐시 `htss-portal-v25`. 테스트: `test/smoke.mjs`(준비중 배지 7→6 · `#/about` 준비중 아님 · Hero/KPI 4/사업분야 7/교육 5/주소·전화·팩스·공식 링크 · `#/about/member/...` 안전 화면 · 라우트 45/45 · CSS 감사 통과). 실브라우저 Playwright(`scripts/verify-about-v25.py`) 390×844 다크(Android Chrome)·라이트(삼성 인터넷)·1280×800 다크·라이트에서 `#/menu` → `#/about` 클릭 진입(전환 시 빈 화면 0회 · 콘솔/네트워크 오류 0 · 가로 넘침 0 · 탭바 가림 0), 테마별 명암·레이아웃·링크 속성 확인. 스크린샷 `downloads/group-portal-overview/v25-*.png`. `npm test`·`npm run test:pg` 전체 PASS.
- 2026-12-20: **새 로비 실사 사진 3장 히어로 추가(5→7종) — 모바일 세로형 · 데스크톱 16:9 가로 대응본 · SW v24** —
  새로 받은 로비 정장 남녀 실사 사진 3장을 모두 모바일용 9:16 세로형(`*-portrait.webp`, 756×1344)과 데스크톱용 16:9 가로 대응본(`*.webp`)으로 만들어 추가했습니다. (1) 리스가 걸린 유리창 로비에 나란히 선 실사(1152×2048) — `hero-3d-lobby2-portrait.webp`(76KB) / `hero-3d-lobby2.webp`(1152×648, 59KB), (2) 로비 벽면 안내 스크린(월패드·키오스크)을 함께 확인하는 실사(1024×1536) — `hero-3d-lobby3-portrait.webp`(85KB, 9:16 크롭) / `hero-3d-lobby3.webp`(1024×576, 61KB), (3) 리셉션 데스크에서 방문객을 안내하는 실사(1024×1536) — `hero-3d-lobby4-portrait.webp`(64KB, 9:16 크롭) / `hero-3d-lobby4.webp`(1024×576, 53KB). 세로형은 위아래 여백 없이 화면을 꽉 채우고 인물이 잘리지 않게 크롭·배치했으며, 데스크톱 가로본은 얼굴·정장·장면(리스·키오스크·방문 안내 데스크)이 자연스럽게 남는 구도로 잘랐습니다. `HOME_HERO_SLIDES` 5~7번째 슬라이드로 넣어 홈 히어로가 `team → couple → scanner → lobby → lobby2 → lobby3 → lobby4` 7장을 4.5초마다 크로스페이드로 순환하고, 작은 화면(≤699px)은 `<picture><source>`로 세로형을, 그 이상은 16:9 가로본을 내려 줍니다. 로그인 히어로 배경 풀(`LOGIN_BG_POOL`·`#loginBg data-pool`)도 7종으로 늘리고, 모바일 로그인 배너 세로형은 `object-position`(lobby2 50% 24% · lobby3 50% 28% · lobby4 50% 38%), 홈 세로형은 `50% 30%`, 데스크톱 가로본은 `50% 18~20%`으로 맞췄습니다. `public/sw.js` 캐시 `htss-portal-v24` + PRECACHE에 새 이미지 6장 추가. 테스트: `test/smoke.mjs`(히어로 7장 순서·`<picture>` 7개·로그인 풀 7종·랜덤 시작/비반복 7종) 갱신. Playwright 390×844(다크·라이트)·1280×800(다크·라이트) 로그인·홈 확인 — 새 사진 3장 모두 위아래 여백 없이 꽉 차고 인물 잘림 없음, 콘솔·네트워크 오류 0(로그인 전 세션 확인 401 제외)·가로 넘침 0, 7장 자동 순환 동작. 스크린샷 `downloads/group-portal-overview/v24-*.png`. `npm test`·`npm run test:pg` 전체 PASS.
- 2026-12-19: **모바일 TBM 고도화 — QR·링크 비로그인 현장 서명 · 프리셋 칩 · 상단 현황 요약 · 메뉴/탭바 정돈 · SW v23** —
  (1) **DB** — `tbm_sessions.share_code`(고유 8자리 영숫자, 기존 행은 서버 기동 시 자동 백필)·`allow_guest_sign`(기본 1) 컬럼과 `tbm_guest_signatures(id, tbm_id, team_name, emp_no, name, signed_at, signature_data, created_at)` 테이블 추가(SQLite·PostgreSQL 공통 무중단 마이그레이션, `(tbm_id, emp_no, name)` 중복 방지 유니크 인덱스).
  (2) **API** — `GET /api/tbm/public/:code`(비로그인: 제목·일자·구역·내용·상태·외부 서명 수만 — 초대자·개설자 정보 미노출, 비허용 403 `GUEST_SIGN_DISABLED`), `POST /api/tbm/public/:code/sign`(비로그인 `{teamName, empNo, name, signatureData}` — 마감 400 `TBM_CLOSED` · 비허용 403 · 중복 400 `ALREADY_SIGNED`, 감사로그 `tbm.guest_sign`), `GET /api/tbm/:id/qr.svg`(관리자, 외부 패키지 없는 `qr.js` 로컬 SVG QR 생성), `PATCH /api/tbm/:id/guest-sign`(허용/차단 전환), `GET /api/tbm` 응답에 `summary`(오늘 개설·진행 중·내 서명 대기·총 서명 완료)·`shareCode`·`guestCount`·`signedTotal`, `GET /api/tbm/:id` 에 `guestSignatures`, CSV 에 `구분` 열(초대 직원 / 현장 서명(QR)), 백업 JSON 에 `tbmGuestSignatures`, `/tbm-sign/:code` 직링크 라우트.
  (3) **화면** — `#/tbm` 상단 4칸 현황 요약·관리자 카드 QR 버튼, `#/tbm/new` 작업내용/위험요인/안전대책 프리셋 칩 + `QR · 링크 비로그인 서명 허용` 토글(기본 켜짐), `#/tbm/p/:id` QR 공유 카드·큰 QR 모달·`공유 링크 복사`·초대/현장 서명 합산 진행률·현장 서명 카드·인쇄 서명부 `구분` 열, `#/tbm/sign/:code` 및 `/tbm-sign/:code` 비로그인 현장 서명 페이지(소속·사번·성명 + 손가락 `<canvas>` 자필 서명 → 완료 화면 + `다음 사람 서명하기`). 전체메뉴 아코디언(대분류 14.5px·하위 링크 12.5px)·사이드바 네비·하단 탭바 라벨(9.5px)을 한 단계 작고 정갈하게 정돈.
  테스트: `test/verify-curl.sh` 18-16~18-21(공유 코드·QR SVG·공개 조회·비로그인 서명·중복/마감/비허용 차단·CSV/백업/감사로그 통합), `test/smoke.mjs`(현황 요약·프리셋 칩·토글·QR 모달·현장 서명 페이지·인쇄 구분 열), `test/pg-smoke.cjs` 2-6(PG 현장 서명·토글)·6-1t(`tbm_sessions` 컬럼 자동 추가·공유코드 백필·`tbm_guest_signatures` 자동 생성). 실브라우저 Playwright(`scripts/verify-tbm-v23.py`) 390×844 다크/라이트·1280×800 — 개설→QR 모달(QR 실제 디코드 일치)→`/tbm-sign/:code` 비로그인 터치 서명→관리자 취합·인쇄/PDF·CSV→차단/마감→전체 라우트 순회(콘솔/네트워크 오류 0 · 가로 넘침 0 · 탭바 가림 0). 스크린샷 `downloads/group-portal-overview/v23-*.png`. `npm test`·`npm run test:pg` 전체 PASS. SW 캐시 `htss-portal-v23`.
- 2026-12-19: **트리형 조직도(`#/about/org`) 정식 오픈 + 모바일 TBM 부서·파트별 일괄 초대 · SW v22** —
  (1) **DB·조직도 모듈** — `users.emp_status` 컬럼 추가(빈값 = 재직, `휴직` 등은 조직도 배지 · 기존 운영 DB 무중단 자동 마이그레이션). `org.js` 신설: 사진의 HS2사업팀 기본 부서 골격(대표이사·HS1사업팀·HS2사업팀 아래 나노1/2/3그룹·화성1팀(화성1_A1~D1 7파트)·화성2/3팀·미래기술그룹·2지원그룹·HS3/4사업팀·휴먼티에스에스 노동조합) + 부서 경로 파싱(`A > B > C`, 기존 `team`/`part` → `화성1_A1`식 파트 노드, 골격 이름은 자동 편입) + 계층 트리·하위 인원 합산.
  (2) **API** — `GET /api/org`(로그인): 활성 계정(비번 해시 제외) 트리 `{total,departments,tree}` — 구성원 `empStatus`·`isSelf` 포함, 계정이 없어도 골격 인원 0, 계정 등록/수정 시 상위 부서 인원 자동 합산. `GET /api/tbm/invitees`에 부서 일괄 선택용 `org` 트리 추가. `POST /api/admin/users`·`PATCH /api/admin/users/:id`·CSV/엑셀 일괄 등록이 `>` 부서 경로 정리 저장·`직책(position)`·`상태(empStatus)` 입력/수정 지원(샘플 CSV 머리글 `사번,성명,부서,파트,근무조,직책,상태,권한`).
  (3) **화면 조직도 `#/about/org`** — 전체메뉴 `조직도`의 `준비중` 배지 제거(준비중 8곳 → 7곳: `#/shift/table`, `#/shift`, `#/gates`, `#/access`, `#/safety`, `#/reports`, `#/about`). 상단 `부서`/`이름` 탭 + 검색창(이름·사번·부서·직책 즉시 필터, 일치 부서 자동 펼침) · 폴더 `+`/`-` 접기·펼치기 · 세로 트리 가이드선 · 파란 인원수 · 구성원 행(사람 아이콘+이름+직책+`[휴직]` 등 상태 배지) · 본인 행 강조 · `모두 펼치기`/`모두 접기`. `이름` 탭은 전 직원 가나다순(부서 경로·직책·사번).
  (4) **모바일 TBM `#/tbm/new`** — 초대 대상자 영역에 `부서·파트별 한 번에 선택` 트리(접기/펼치기·부서 체크 시 하위 파트 인원 일괄 체크/해제·부분 선택 표시·선택/전체 인원 `n/N`).
  (5) **관리자 `#/admin/users`** — 개별 추가 폼에 `소속 (부서 경로)`·`파트`·`직책`·`상태` 필드, 직원 카드에 `정보 수정` 인라인 폼(이름·직책·소속 경로·파트·근무조·상태), 카드에 직책·상태 배지 표시.
  테스트: `test/verify-curl.sh` 19-1~19-5(조직도 API 401/200·골격·합산 일치·isSelf·해시 미노출, `>` 경로 등록·기존 팀+파트 배치·상태 배지, TBM 초대 후보 org → 부서 일괄 TBM 개설, CSV `직책`·`상태` 등록/업데이트), `test/smoke.mjs`(조직도 화면·탭·검색·접기/펼치기·이름 탭, 준비중 7라우트, TBM 부서 트리 체크/해제/부분선택, 관리자 수정 폼), `test/pg-smoke.cjs` 2-7(PostgreSQL 조직도·부서 일괄 초대)·6-1b(`emp_status` 자동 추가). 실브라우저 Playwright(`scripts/verify-org.py`) 390×844 다크/라이트·1280×800 — 콘솔/네트워크 오류 0 · 가로 넘침 0 · 탭바 가림 0, 스크린샷 `downloads/group-portal-overview/v22-*.png`. `npm test`·`npm run test:pg` 전체 PASS. SW 캐시 `htss-portal-v22`.
- 2026-12-19: **모바일 TBM(`#/tbm`) 정식 구현 + 시안 메뉴 8종 `준비중` 전환 · SW v21** —
  (1) **DB** — `tbm_sessions(id, title, tbm_date, zone, work_content, hazards, safety_measures, created_by, created_by_name, status open/closed, created_at)` · `tbm_invites(tbm_id, user_id, signed_at, signature_data, PRIMARY KEY(tbm_id, user_id))` (SQLite·PostgreSQL 공통 `CREATE TABLE IF NOT EXISTS` 자동 마이그레이션, `admin/backup.json`에 `tbmSessions`·`tbmInvites` — 자필 서명 이미지 포함, `formatVersion: 2`).
  (2) **API** — `GET /api/tbm`(관리자 전체: 초대·서명 수·내 미서명, 일반: 본인 초대만), `GET /api/tbm/invitees`(관리자: 활성 계정 후보·소속/근무조 필터), `POST /api/tbm`(관리자: 제목·날짜·구역·작업내용·위험요인·안전대책 + `inviteUserIds` 활성 계정 검증, 감사로그 `tbm.create`), `GET /api/tbm/:id`(관리자 초대자 전원·서명 이미지·서명시각·미서명자·진행률, 일반 본인 정보만 — 비초대 403), `POST /api/tbm/:id/sign`(초대 근무자 자필 서명 PNG DataURL 360×160·200KB 이하 — 미초대 403, 마감 400 `TBM_CLOSED`, 중복 400 `ALREADY_SIGNED`, 감사로그 `tbm.sign`), `PATCH /api/tbm/:id/status`(open↔closed), `GET /api/tbm/:id/export.csv`(관리자, UTF-8 BOM 참석·서명부). `bootstrap.tbmPending`, 활동 이력 새 유형 `모바일 TBM`(`tbm.*`)·라벨(`모바일 TBM 개설`, `TBM 자필 서명`, `TBM 마감 상태 변경`, `TBM 서명부 엑셀`) 추가.
  (3) **화면** — `#/tbm` 목록(관리자 `+ 새 TBM 개설`, 직원 `서명 대기 N건` 상단 배너·전체메뉴 배지), `#/tbm/new` 개설 폼(제목·날짜 기본 오늘·구역·작업내용·위험요인·안전대책 + 초대 대상자 체크리스트 — 전체 선택/해제·소속/근무조 필터·이름/사번 검색), `#/tbm/p/:id` 상세(관리자: 진행률 바 `서명 N / M명`·자필 서명 카드 그리드·미서명자 명단·`🖨️ 서명부 인쇄 / PDF 저장`(`@media print` 전용 표 레이아웃)·`↓ 엑셀(CSV) 받기`·마감/다시 열기, 초대 근무자: 내용 확인 + HTML5 `<canvas>` 자필 서명 패드 — `이동/마우스` 포인터 이벤트·`touch-action: none`·고해상도 DPI·`지우기`·빈 캔버스 제출 방지·`✍️ 자필 서명 완료`).
  (4) **시안 메뉴 준비중 전환** — 실제 운영 기능(`#/`, `#/live`, `#/patrol`, `#/issues`, `#/handover`, `#/board`, `#/tbm`, `#/me`, `#/admin/overview`, `#/admin/users`, 공지 상세/목록)은 그대로 두고, 시안/데모 메뉴(`#/shift/table`, `#/shift`, `#/gates`, `#/access`, `#/safety`, `#/reports`, `#/about`, `#/about/org` 및 그 하위 경로)는 전체메뉴 아코디언에 작은 `준비중` 배지를 달고, 라우트 진입 시 가짜 샘플 데이터 대신 `🚧 준비 중입니다` 화면(안내 문구 + `홈으로`/`전체메뉴` 버튼)을 보여 줍니다. `menuGroups()`의 `TBM 일지` 이름은 `모바일 TBM`으로 변경했습니다.
  테스트: `test/verify-curl.sh` 18-1~18-15(개설·검증·초대·상세 403·서명 형식·중복 `ALREADY_SIGNED`·마감 `TBM_CLOSED`·CSV BOM·초대 후보·백업·활동 이력·목록 진행률), `test/smoke.mjs`(준비중 화면 8종·실제 라우트 유지·아코디언 `준비중` 8배지·`모바일 TBM` 이름·`서명 대기 N건` 배지·TBM 목록/상세/인쇄/서명 패드/개설 체크리스트·활동 칩 10개), `test/pg-smoke.cjs` 2-6(PostgreSQL 모드 TBM 전체 흐름)·6-1(`tbm_sessions`·`tbm_invites` 자동 생성). 실브라우저 Playwright(`scripts/verify-tbm.py`) 390×844 다크(Android Chrome UA)·라이트(삼성 인터넷 UA)·1280×800 에서 관리자 개설 → 직원 폰 터치 자필 서명(빈 캔버스 차단·지우기) → 관리자 서명 취합·미서명자·인쇄 미리보기/PDF·CSV 다운로드·마감/재개·비초대 403·준비중 8종·전체 라우트 순회 콘솔·네트워크 오류 0 · 가로 넘침 0 · 탭바 가림 0. 스크린샷 `downloads/group-portal-overview/v21-*.png`. `npm test`·`npm run test:pg` 전체 PASS. SW 캐시 `htss-portal-v21`.

- 2026-12-19: **운영·현장 기능 4종 (전체 데이터 백업 · 공지 읽음 확인 · 구역별 교대 인수인계 · 앱 추가 안내 + 오류·건의함) · SW v20** —
  (1) **관리자 전체 데이터 백업** — `GET /api/admin/backup.json`(`requireAdmin`, 일반 403·비로그인 401). 공지(본문·태그·첨부 메타)·공지 읽음·순회점검·이슈·실시간톡·교대 인수인계·건의함·계정 목록을 `hs2-portal-backup-YYYYMMDD.json`(`Content-Disposition: attachment`, `Cache-Control: no-store`)으로 내려받고 감사로그 `admin.backup`('전체 데이터 백업')을 남깁니다. **민감 정보 제외**: 비밀번호 해시 · 세션 토큰 · 로그인 실패·잠금 정보 · 첨부 파일 본문. `#/admin/overview` 상단에 **💾 전체 데이터 백업 받기** 버튼(390px 에서는 도구 줄이 줄바꿈으로 모두 보이도록 `ov-tools` 보정).
  (2) **공지사항 읽음 확인(미열람자 파악)** — `notice_reads(notice_id, user_id, read_at, PRIMARY KEY(notice_id, user_id))` 테이블(SQLite·PostgreSQL 공통 `CREATE TABLE IF NOT EXISTS`). 공지 상세를 열면 `POST /api/notices/:id/read` 가 자동으로 읽음을 기록하고(공지 외 400 `NOT_NOTICE`, 처음 읽은 시각 유지, 감사로그 `notice.read`), 공지 카드·상세에 `읽음 N / 전체 M명`(전체 M = 활성 계정 수, `bootstrap.noticeStats`)을 표시합니다. 관리자에게만 **읽음 현황** 버튼이 보이며 시트에서 읽은 인원·미열람자 명단과 `GET /api/notices/:id/reads.csv`(UTF-8 BOM) 다운로드를 제공합니다(`GET /api/notices/:id/reads` — 모두 일반 403).
  (3) **구역별 교대 인수인계 (`#/handover`)** — `handovers` 테이블(id, zone, shift, content, author_id, author_name, created_at, ack_by_id, ack_by_name, ack_at). 구역(정문·서문·검색대·주차장·계단실·옥상·기타)과 근무조(주간·야간·교대)를 골라 전달사항을 남기면(`POST /api/handovers`), 다음 조 근무자가 **✅ 인계 확인**(`POST /api/handovers/:id/ack`)으로 확인자·확인시각을 기록합니다(작성자 본인 400 `SELF_ACK`, 중복 확인 `unchanged:true`, 감사로그 `handover.create`·`handover.ack`). 전체메뉴 아코디언 `현장 소통 · 점검` 에 `구역별 교대 인수인계` 링크(17개 링크)와 구역 필터 칩을 추가했습니다.
  (4) **바탕화면(홈 화면) 앱 추가 10초 안내 + 포털 오류·건의함** — `#/me` 와 `#/menu` 에 **📱 바탕화면에 앱으로 추가하기** 카드(10초 배지, 지금 기기 브라우저의 순서를 펼치고 안드로이드 크롬 · 삼성 인터넷 · 아이폰 사파리 안내를 위치·순서까지 상세히 접어서 제공, 앱 추가 버튼). `feedbacks` 테이블과 `POST /api/feedback`(로그인, `오류`/`건의`) · `GET /api/admin/feedbacks` · `PATCH /api/admin/feedbacks/:id`(관리자, `done`/`open`)를 추가하고, 직원은 `#/me`·`#/menu` 의 **💬 포털 오류·건의 보내기** 폼으로 제출, 관리자는 `#/admin/overview` 의 `포털 오류·건의 접수` 카드에서 **처리완료**(다시 열기 가능)로 바꿉니다. 5초 자동 갱신에도 함께 새로고침됩니다.
  활동 이력에 새 유형 `인수인계`(`handover.*`)·`건의함`(`feedback.*`)과 라벨(`공지 읽음`, `공지 읽음 현황 엑셀`, `교대 인수인계 작성/확인`, `포털 오류·건의 접수`, `건의 처리 상태 변경`, `전체 데이터 백업`)을 추가했습니다(`notice.*` 는 `공지·게시글` 유형).
  테스트: `test/verify-curl.sh` 17-1~17-20(백업 파일명·건수 일치·비밀정보 미포함·감사로그, 읽음 기록·bootstrap noticeStats·읽음 현황 403/200·CSV BOM·공지 외 400, 인수인계 작성/본인 확인 거부/확인/중복/검증 400·404, 건의 제출·목록·처리완료·403/400/404, 활동 이력 새 유형·라벨), `test/smoke.mjs`(아코디언 17링크·읽음 표시·관리자 전용 버튼·읽음 현황 시트·인수인계 카드 3상태·설치 안내 3종·건의 폼·관리자 접수 카드·백업 버튼·활동 유형 칩 9개, 라우트 45/45), `test/pg-smoke.cjs` 2-5(PostgreSQL 모드 4종 기능)·6-1(레거시 DB 자동 테이블 생성). 실브라우저 Playwright(`scripts/verify-ops-features.py`) 390×844 다크(Android Chrome UA)·라이트(삼성 인터넷 UA)·1280×800 에서 직원 제출→관리자 처리완료/인계 확인/CSV·백업 실제 다운로드와 전체 라우트 순회 결과 콘솔·네트워크 오류 0 · 가로 넘침 0 · 탭바 가림 0. 스크린샷 `downloads/group-portal-overview/v20-*.png`. `npm test`·`npm run test:pg` 전체 PASS. SW 캐시 `htss-portal-v20`.

- 2026-12-19: **전수 점검(오류·충돌·화면 전환 이질감) 후속 수정 7건 · SW v19** —
  실브라우저(390×844 다크·라이트 · 1280×800)로 로그인·개인정보 동의 게이트·홈 4종 슬라이드·전체 43개 라우트 전환·≡/✕·테마 전환·관리자 5초 자동 갱신·CSV 다운로드를 점검해 찾은 이질감을 바로 고쳤습니다.
  (1) **첫 진입 스플래시(`#bootSplash`)** — '이 기기 유지' 세션으로 앱을 새로 열거나 새로고침할 때 `/api/me` 응답 전에 로그인 화면이 먼저 번쩍이던 문제를 없앴습니다. `state.booting` 동안에는 로고·진행 막대 스플래시만 보여 주고, 세션이 확인되면 홈(`#/`)·동의 게이트·로그인 화면으로 바로 넘어갑니다.
  (2) **세션 복원 시 로그인 화면 애니메이션 정지** — `render()`가 앱·동의 화면을 보여 줄 때 `stopLoginChrome()`으로 액체 배경 캔버스(`__liquid`, rAF)와 로그인 시계 interval(`state.loginTimer`)을 멈춥니다. 전에는 세션 복원 경로에서 보이지 않는 캔버스가 초당 30프레임으로 계속 그려졌습니다.
  (3) **`#/me` 테마 변경이 페이지만 다시 그리던 문제** — `paintThemeCard()`가 `#view` 전체를 다시 그리는 대신 `#themeCard` 카드만 제자리에서 바꿉니다. 테마를 바꿀 때 `pageIn` 애니메이션이 다시 재생되고 비밀번호 변경 입력칸에 쓰던 값이 지워지던 현상을 없앴습니다.
  (4) **화면별 브라우저 제목** — `render()`에서 `document.title = titleFor(segs)`를 반영합니다(전에는 늘 '휴먼TSS 시설·안전 포털').
  (5) **모바일 앱바 테마 버튼** — 예전 상단바(`.topbar`) 때의 `@media (max-width:700px) #themeBtn{display:none}` 규칙이 새 앱바의 테마 버튼까지 숨기던 CSS 충돌을 `.topbar #themeBtn`으로 한정해 고쳤습니다. 폰에서도 앱바에서 바로 다크/라이트를 바꿀 수 있습니다(1/2/3단 전체 선택은 `#/me`).
  (6) **로그인 배경 회전 대응** — 화면 폭이 699px 경계를 넘나들면(폰 회전·창 조절) 로그인 배경 사진도 세로형↔가로형으로 다시 적용합니다.
  (7) **컴팩트 상단바 4px 튀는 현상** — 스크롤 24px를 지날 때 `.is-compact`가 세로 패딩·최소 높이를 줄여 본문이 4px 점프하던 것을, 날짜 줄 숨김·아바타 축소·그림자만 바꾸도록 정리해 높이는 그대로 둡니다.
  또한 실시간 톡 화면을 나갔을 때 `LIVE.timer` 참조가 남던 것을 `render()`의 `stopLiveComments()`로 정리했습니다. 점검 결과 콘솔 오류는 비로그인 `/api/me` 401(정상) 외 0건, 43개 라우트 가로 넘침·탭바 가림 0건, 관리자 5초 자동 갱신은 이탈 시 타이머·요청 0건, CSV 3종 UTF-8 BOM·한글 정상, 일반 계정 CSV 미노출·관리자 화면 차단 확인. `npm test`·`npm run test:pg` 전체 PASS. SW 캐시 `htss-portal-v19`.

- 2026-12-19: **로그인 화면 배경 사진 랜덤 3종 + 홈 히어로 시작 사진 랜덤** —
  로그인 화면 왼쪽 히어로(`.login-hero`)에 홈 히어로 실사 3종(`hero-3d-team.webp` · `hero-3d-couple.webp` · `hero-3d-scanner.webp`) 중 **한 장을 화면에 들어올 때마다 무작위로 골라** 배경으로 보여 줍니다. `showLogin()` → `applyLoginBg()`가 `LOGIN_BG_POOL`(3종)에서 `pickLoginBg()`로 1장을 고릅니다. 바로 직전에 보여 준 사진은 `sessionStorage('gp.loginBg')`로 기억해 피하므로 새로고침할 때마다 배경이 바뀝니다(로그인 성공 시 선택을 비워 로그아웃 뒤 재진입도 새 랜덤). 사진은 `#loginBg` 안 `#loginPhoto`가 `object-fit: cover`(사진별 `object-position`)로 채우고, 로드되면 `.is-ready`로 0.6초 페이드 인됩니다. 기존 `#0B3F7A → #1A74BE` 톤의 파란 스크림(`.login-scrim`)을 덮어 텍스트 대비와 톤을 유지합니다. 데스크톱(폭 760px 이상)처럼 히어로 칸이 세로로 길면 양옆 인물이 잘리지 않도록 같은 사진의 블러 배경(`#loginBgBlur`) 위에 원본 16:9 구도를 그대로(확대 0, 위아래 페더링) 띄워 보여 줍니다. `public/sw.js` PRECACHE 에 3종 이미지가 이미 들어 있어 오프라인도 동작합니다. 또 로그인 직후 홈 메인 사진이 늘 3명 사진으로 시작하지 않도록 `startHeroSlides()`가 `pickRandomStart()`로 시작 슬라이드를 무작위로 고릅니다(직전 시작 슬라이드는 `sessionStorage('gp.heroStart')`로 기억해 피하고, 4.5초 자동 순환은 그대로). 테스트: `test/smoke.mjs`(로그인 배경 풀 3종·랜덤 선택·직전 반복 없음·`is-ready` 적용, 홈 시작 슬라이드 랜덤) 추가. Playwright 390×844 · 1280×800(다크·라이트)에서 새로고침 9회마다 배경이 바뀌고 3종 모두 표시되며 `naturalWidth > 0` · 가로 넘침 0 확인, 스크린샷 `downloads/group-portal-overview/14~25-login-*.png` · `26-home-mobile-start-random.png`. SW 캐시 `htss-portal-v16`.

- 2026-12-19: **포털 접속(`auth.visit`) 자동 기록 + 운영 현황 5초 실시간 자동 새로고침** —
  (1) '이 기기 유지' 세션 사용자가 앱을 새로 열거나 새로고침할 때 호출되는 `GET /api/me` 가 로그인 사용자(`req.user`)에 대해 `audit_logs` 에 `auth.visit`('포털 접속')을 남깁니다. 폴링·짧은 화면 이동으로 로그가 쌓이지 않도록 **최근 10분 이내 같은 사용자의 `auth.login` 또는 `auth.visit` 기록이 있으면 기록하지 않는 쿨다운**(`VISIT_COOLDOWN_MS = 10분`, `db.lastAuthSeenAt`)을 두었습니다 — 로그인 직후 10분은 생략, 그 뒤 다시 열면 1건. `category: 'auth'`(`action LIKE 'auth.%'`)에 자동 포함되고 `ACTIVITY_ACTION_LABEL['auth.visit'] = '포털 접속'` 으로 활동 이력·CSV 에 표시됩니다. 운영 현황 `accounts` 는 기존 `logins24h`(실제 로그인)를 유지하고 `visits24h`(포털 접속)를 추가해 카드 하단에 `최근 24시간 로그인 N회 · 포털 접속 N회`로 구분 표시합니다. `audit_logs(user_id, action, created_at DESC)` 인덱스를 추가했습니다.
  (2) `#/admin/overview` 가 열려 있는 동안 **5초 간격**(`OV_AUTO_MS = 5000`)으로 `GET /api/admin/overview` 와 현재 필터(`q`·`category`·`from`·`to`) 상태의 `GET /api/admin/activity` 를 조용히 다시 읽어 화면을 갱신합니다(오류 시 토스트 없이 '다시 시도 중' 표시, 데이터는 유지). 다른 라우트로 이동하면 `render()` · `hashchange` 가 타이머를 정리하고, 탭이 비활성(`document.hidden`)이거나 검색 폼의 입력창(`input`/`textarea`/`select`)에 포커스가 있을 때는 건너뜁니다. 화면 상단 `새로고침` 버튼 옆에 `● 5초마다 자동 갱신 · HH:MM:SS 갱신` 상태 알약(`#ovAuto`)을 표시하며 일시정지 중에는 '탭 비활성 일시정지' / '입력 중 일시정지'로 바뀝니다. 수동 `새로고침` 버튼은 그대로 둡니다.
  테스트: `test/verify-curl.sh` 14-1~14-5(`/api/me` 로그인 직후 미기록 · 10분 쿨다운 경과 후 `auth.visit` 1건·라벨 '포털 접속' · 연속 호출 중복 없음 · `visits24h` · CSV), `test/smoke.mjs`(자동 갱신 상태 알약·시간·탭 비활성/입력 포커스 일시정지·버튼 포커스 비일시정지), `test/pg-smoke.cjs` 2-4(PG 모드 `auth.visit` 쿨다운). 실브라우저(390×844) 확인: 가만히 두면 5초마다 overview·activity 요청(11.5초에 +2회), 입력창 포커스 중 0회, 다른 화면 이동 후 0회, 콘솔 오류 0·가로 넘침 0. 스크린샷 `downloads/group-portal-overview/10~12-ov-auto-*.png`. SW 캐시 `htss-portal-v15`.
- 2026-12-19: **관리자 운영 현황 · 활동 이력 대시보드 (`#/admin/overview`)** —
  관리자·최고관리자가 750명 규모 포털의 운영 상태를 한 화면에서 보도록 구현했습니다. 백엔드는 `GET /api/admin/overview`(가입·비밀번호 변경·활성 세션·24시간 로그인·팀별 집계, R2 10GB·DB 0.5GB 기준 사용률과 남은 용량, 오늘/최근 7일/누적 활동 요약), `GET /api/admin/activity`(이름·사번·아이디·대상·상세 검색, 유형 7종 필터, 기간, limit 50·최대 200, offset), `GET /api/admin/activity.csv`(UTF-8 BOM CSV, `hs2-activity-log.csv`)이며 모두 `requireAdmin`(일반 계정 403 `FORBIDDEN`). DB 집계는 SQLite·PostgreSQL 공통 SQL(`pg_database_size` 는 PG 모드)로 `db.js` 에 추가했고, 기존 주요 쓰기 API(로그인·순회점검·이슈·실시간 톡·공지·메일 설정·계정관리)가 모두 `audit_logs` 에 남는 것을 CSV 검사로 확인했습니다. 화면은 기존 디자인 토큰·3단 테마를 따르라 390×844에서 가로 넘침 0건이며, 상단 전환 탭·전체메뉴 `사업팀 · 계정 관리`·`#/me` 관리자 바로가기에서 이동합니다(일반 계정은 권한 안내 후 `#/`로 이동). 활동 이력은 더 보기(50건씩), 유형 칩, 검색, 기간 선택, 엑셀(CSV) 다운로드 버튼을 제공합니다. 테스트는 `test/verify-curl.sh` 13-1~13-7(overview/activity/CSV·일반 403·날짜 검증·감사로그 15종 일관성), `test/smoke.mjs`, `test/pg-smoke.cjs` 2-3(PG `pg_database_size`)에 추가했고 `npm test`·`npm run test:pg` 전체 PASS, Playwright 스크린샷은 `downloads/group-portal-overview/`. SW 캐시 `htss-portal-v14`.
- 2026-12-19: **모바일 스크롤 렉 성능 최적화** —
  Android Chrome·삼성 인터넷·인앱 브라우저에서 포털을 위아래로 스크롤할 때 버벅이던 문제를 줄이기 위해 `src/01_head.html`·`src/02_appcss.html`·`src/10_app4.js` 를 전수 점검했습니다.
  (1) **모바일 `backdrop-filter` 끄기** — `@media (max-width: 900px), (hover: none) and (pointer: coarse)` 에서 `.appbar`·`.tabbar`·`.topbar`·`.sheet`·`.scrim`·`.fi-photo figcaption`·`.brand-hero` 칩류·`.cc-icon`/`.cc-count` 의 `backdrop-filter` 를 `none` 으로 하고 `color-mix(in srgb, var(--bg/surface) 97~98%, transparent)` 등 근불투명 표면색으로 대체해 다크·라이트 톤을 유지했습니다(스크롤 매 프레임 배경 재블러 제거).
  (2) **홈 히어로 블러 배경 GPU 부하 제거** — `.home-hero-bg` 에 `transform: translate3d(0,0,0) scale(1.12)` · `will-change: opacity` · `contain: strict` · `backface-visibility: hidden` 을 적용하고, 비활성 슬라이드(배경·전경 모두)는 `visibility: hidden` 으로 두어 평소 활성 1장(크로스페이드 0.9초 동안만 2장)만 합성되게 했습니다.
  (3) **`transition: .16s` 류의 `all` 단축 제거** — `02_appcss.html` 의 15곳을 배경·글자·테두리·`transform`·`opacity` 등 필요한 속성만 명시하도록 바꾸고, 상단바 `.is-compact` 전환이 레이아웃 속성(`min-height`·`padding`·`width`·`height`)을 애니메이션하지 않도록 `box-shadow` 전환만 남겼습니다(스크롤 시 상단바 축소가 레이아웃을 흔들지 않음). `html, body` 에 `overscroll-behavior-y: contain; touch-action: manipulation` 추가, 모바일은 `body { background-attachment: scroll }` 로 배경 재합성 제거. 무한 반복 점멸(`@keyframes ping`)은 `box-shadow` 대신 `transform`·`opacity` 로 바꿔 합성 전용으로 동작합니다.
  (4) **긴 목록·이미지** — `.feed-item`(순회사진) · `.iss-card`(이슈) · `.li`(게시글 목록) · `.auser`(계정 목록)에 `content-visibility: auto; contain-intrinsic-size: auto …` 적용, 목록·상세 사진 `<img>` 에 `decoding="async"`(이미 `loading="lazy"` 있던 곳 포함) 를 추가하고 홈 히어로 첫 장 외 슬라이드는 `loading="lazy"` 로 낮췄습니다.
  시각·레이아웃 회귀 없음(Playwright 390×844 로 홈·실시간 톡·순회점검·이슈·전체메뉴 확인, 콘솔 오류 0). SW 캐시 `htss-portal-v13`.
- 2026-12-19: **업로드 사진 자동 축소(긴 변 1440px · JPEG 0.82)** —
  현장 스마트폰 사진(4~5MB)을 그대로 올리면 모바일 데이터 소모와 로딩이 크고 R2 무료 10GB 가 빨리 차는 문제를 막기 위해, 업로드 직전에 브라우저에서 사진을 축소·압축합니다.
  공통 유틸 `compressImageFile(file, { maxSide: 1440, quality: 0.82 })`(기본값 `IMG_COMPRESS_MAX_SIDE=1440` · `IMG_COMPRESS_QUALITY=0.82` · 450KB 이하 소형 사진 유지)을 `src/07_app1.js` 에 추가하고, 이미지 업로드 경로 두 곳 — 공지·게시글 첨부 `POST /api/uploads`(`onComposeSubmit`) · 순회점검 전/후·이슈 사진 `POST /api/photos`(`uploadPhotoFile`) — 에서 `heicToJpeg()` 대신 사용합니다(직원 일괄등록 엑셀·CSV 는 비이미지라 그대로 통과).
  `image/*` 또는 `.heic`/`.heif` 만 변환하고 PDF·문서·엑셀 등은 손대지 않으며, GIF(움짤)와 이미 작은 사진(긴 변 ≤ maxSide 이고 ≤ 450KB)은 재인코딩 없이 원본 유지, 변환 결과가 원본보다 커지면 원본 유지, Canvas 변환 실패(오래된 인앱 브라우저 등) 시에도 업로드가 막히지 않고 원본 그대로 폴백합니다. EXIF 회전은 `createImageBitmap(file, { imageOrientation: "from-image" })` 또는 `<img>` 디코딩으로 반영하고, 투명 PNG→JPEG 는 흰 배경을 깝니다. 기존 아이폰 HEIC/HEIF 변환(`heicToJpeg`)도 이 축소 로직을 함께 적용하며 최대 2560px→1440px 로 낮췄습니다.
  `test/compress.mjs`(31항목: 비이미지·GIF·소형 사진 통과, 4032×3024→1440×1080·quality 0.82, 원본보다 커질 때 유지, 디코딩·Canvas 실패 폴백, `<img>` 경로, HEIC 변환, 흰 배경, 업로드 경로 배선)를 `npm test` 실행기에 포함(`npm run test:compress`). Playwright Chromium 실브라우저 검증 15항목 PASS(3000×2000 노이즈 JPEG 2.65MB→523KB·1440×960, 세로 3024×4032→1080×1440, EXIF Orientation=6 → 1440×960, 투명 PNG 흰 배경, `<img>` 폴백, Canvas 실패 폴백). `npm test` · `npm run test:pg` 전체 PASS. SW 캐시 `htss-portal-v12`.

- 2026-12-18: **Cloudflare R2 사진 영구 저장 연결** —
  Render 무료 서버가 재시작·재배포될 때 임시 디스크(`uploads/`)가 비어 사진이 사라지는 문제를 막기 위해 S3 호환 오브젝트 스토리지 R2 연동을 추가했습니다.
  `r2.js`(Node 내장 `crypto` 로 AWS SigV4 서명 — 외부 패키지 0)에 환경변수 `R2_ACCOUNT_ID`·`R2_ACCESS_KEY_ID`·`R2_SECRET_ACCESS_KEY`·`R2_BUCKET`(+선택 `R2_ENDPOINT`) 연동을 넣고, 4개가 모두 설정되면 `POST /api/uploads`(공지·게시글 첨부) · `POST /api/photos`(순회점검 전/후·이슈 사진)가 R2(PUT) 로 저장됩니다(`attachments.stored_name = r2:attachments/<연>/<월>/<무작위>.<확장>`). 설정되지 않으면 기존 로컬 `uploads/`·PostgreSQL `attachment_blobs` 폴백을 그대로 유지합니다.
  조회 `GET /api/attachments/:id/view`(Content-Type·inline·Cache-Control·nosniff 유지)·`GET /api/attachments/:id/download`(attachment 헤더 유지)는 R2 에서 읽어 응답하고, `r2:` 표시가 없는 기존 로컬·DB 레코드는 폴백 조회합니다. 글 삭제 시 R2 오브젝트도 DELETE 하며, 메일 자동 발송은 R2 에서 읽은 사진을 그대로 base64 첨부합니다(R2 업로드·조회 실패는 `502 STORAGE_ERROR` 로 안내하고 DB·저장소에 찌꺼기를 남기지 않음). `/api/health` 에 `storage`(`r2`·`pg-blob`·`local`) 추가.
  테스트 `test/r2.mjs`(모의 S3 서버: SigV4 AWS 공식 벡터·업로드/조회/다운로드/삭제·기존 로컬 레코드 폴백·순회점검/이슈 사진·메일 첨부·실패 처리·빈 디스크 재시작 후 유지 28항목) 추가, `npm test` 실행기에 포함. SW 캐시 `htss-portal-v11`.
  `npm test` · `npm run test:pg` 전체 PASS.

- 2026-12-18: **홈 히어로 모바일 줌 해제 — 블러 배경 + 원본 비율 전경(2중 레이어)** —
  세로 휴대폰(390×844)에서 16:9 사진을 `object-fit: cover`로 채우던 탓에 약 3배 확대되어 양옆 인물이 잘리던 문제를 고쳤습니다.
  각 슬라이드에 같은 사진의 **배경 레이어**(`.home-hero-bg`, `object-fit: cover; filter: blur(26px) brightness(.55); transform: scale(1.12)`)를 깔아 레터박스 없이 화면을 은은하게 채우고,
  **전경 레이어**(`.hero-slide`, `object-fit: contain`, 원본 16:9 비율 그대로 줌 0)를 `top: 43%` 중앙에 띄워 `hero-3d-team` 3명 · `hero-3d-couple` 2명 · `hero-3d-scanner` 2명+게이트가 모두 온전히 보이게 했습니다.
  전경 위아래 경계는 `mask-image: linear-gradient(to bottom, transparent 0%, #000 8%, #000 92%, transparent 100%)`로 페더링하고, 두 레이어는 배경·전경이 같은 타이밍으로 0.9초 크로스페이드됩니다.
  폭 700px 이상(데스크톱·태블릿)은 기존처럼 `object-fit: cover; object-position: center 22%`(사진별 가로 초점 유지)로 히어로를 꽉 채웁니다. 홈 구조(히어로 1개 섹션 · `HUMAN TSS · HS2 사업팀` + 인사 한 줄 · 4.5초 자동 순환 · 상단 왼쪽 `≡` 버튼)는 그대로입니다. SW 캐시 `htss-portal-v10`.
  `npm test` · `npm run test:pg` 전체 PASS, Playwright 390×844 다크/라이트 3장 모두 스크린샷 확인(인물 잘림 0 · 가로 넘침 0 · 스크롤 0).

- 2026-12-18: **홈 히어로 자동 슬라이드쇼(3장)** —
  홈(`#/`) 메인 사진을 `hero-3d-team.webp` → `hero-3d-couple.webp` → `hero-3d-scanner.webp` 순서로 4.5초마다 0.9초 크로스페이드(opacity)로 자동 순환합니다. 세 장을 같은 `<section class="home-hero bleed">` 안에 겹쳐 두고 `.hero-slide.is-active`로 전환하며, 휴대폰 세로 히어로에서도 얼굴이 잘리지 않도록 사진별 `object-position`(세로 22%)을 맞췄습니다. 화면을 옮기면 `render()`가 `stopHeroSlides()`로 `state.heroTimer`를 반드시 지우고, `prefers-reduced-motion: reduce`에서는 전환을 즉시(transition 없음) 수행합니다. 새 이미지 2장(`hero-3d-couple.webp` 1200×675, `hero-3d-scanner.webp` 1200×675)을 추가하고 원본 PNG는 1200px 이하로 리사이즈·WebP quality 82로 변환했습니다. SW 캐시 `htss-portal-v9`(히어로 이미지 3장 PRECACHE 추가).
  `npm test`(라우트 43/43 · 슬라이드 3장·순서·첫 장 활성·타이머 정리 검사) · `npm run test:pg` 전체 PASS, Playwright 390×844에서 4.5초 주기 순환·가로 넘침 0·스크롤 0 확인.

- 2026-12-18: **홈 클린 정리 · 전체메뉴 전용 아코디언 · 상단바 ≡/✕ 버튼** —
  홈(`#/`)은 메인 사진 히어로(`HUMAN TSS · HS2 사업팀` + 짧은 인사) 하나만 남기고 그 아래 아코디언·목록·카드·버튼을 모두 제거. 히어로가 상단바와 하단 탭바 사이를 화면에 딱 맞게 채운다(스크롤 0).
  대분류 4개 아코디언(현장 소통 · 점검 / 근무 · 출입 관리 / 안전 · 교육 자료 / 사업팀 · 계정 관리)과 상단 검색창은 전체메뉴(`#/menu`)에만 유지.
  상단 앱바 맨 왼쪽에 터치 영역 44×44px `≡` 버튼(일반 화면 → `#/menu`)을 추가하고, `#/menu`에서는 `✕` 버튼으로 바뀌어 직전 화면(없으면 홈 `#/`)으로 돌아간다. SW 캐시 `htss-portal-v8`.
  `npm test`(라우트 43/43 · 홈/전체메뉴/≡·✕ 검사) · `npm run test:pg` 전체 PASS, 390×844 다크/라이트 가로 넘침 0 · 스크롤 0.

- 2026-12-18: **홈 아코디언 메인 개편** —
  홈(`#/`)을 풀블리드 히어로(메인 사진 + `HUMAN TSS · HS2 사업팀` 인사 한 줄)와 대분류 4개 미니멀 아코디언(현장 소통 · 점검 / 근무 · 출입 관리 / 안전 · 교육 자료 / 사업팀 · 계정 관리, 한 번에 하나만 열림)으로 재구성하고 타일·오늘 한눈에·설치 띠·전체메뉴 버튼을 제거.
  전체메뉴(`#/menu`)도 같은 아코디언 + 상단 검색창으로 통일. 라이트/다크 토큰(`--acc-panel`)을 써서 두 테마 모두 조화. SW 캐시 `htss-portal-v7`.
  `npm test`(라우트 43/43 · 새 아코디언 검사) · `npm run test:pg` 전체 PASS, 390×844 Playwright 가로 넘침 0건.

- 2026-12-18: **디자인 시스템 v2 · 라이트/다크 테마 · 모바일 고도화** —
  `src/01_head.html` 에 디자인 토큰(색 3단·텍스트 3단·브랜드 블루 `#1667B4`/#6FB8F5·상태색·4px 간격·반지름·그림자 3단·타이포 8단)을 `:root`(라이트 기본) / `@media (prefers-color-scheme: dark)` / `:root[data-theme="dark"|"light"]` 구조로 정의하고,
  `src/02_appcss.html` 끝에 v2 레이어(모바일 우선 셸·탭바·카드·타일·관리자 화면·44px 터치 영역)를 덧붙였다. Pretendard 가변 폰트를 KS X 1001 서브셋(`public/fonts/PretendardVariable.subset.woff2`, 425KB)으로 자체 호스팅.
  테마는 `localStorage['htss-theme']`(system/light/dark, 기본 system·기기 설정 추종)로 저장하고 `#/me` 에 3단 선택 컨트롤을 추가. 홈은 풀블리드 히어로 + 접히는 '오늘 한눈에' 요약 + 바로가기 타일의 브랜드형 랜딩으로 정리.
  아이콘은 24px 격자 SVG 스프라이트(`i-home`·`i-camera`·`i-hardhat`·날씨 8종 등)로 통일하고 이모지를 제거.
  `index.html` 은 gzip(약 100KB 전송)·히어로 이미지는 WebP(59KB)로 줄여 Slow 3G 첫 화면(FCP) 6.0s→2.2s.
  SW 캐시 `htss-portal-v6`, 매니페스트 `theme_color #1667B4`.
- 2026-12-18: **버그 수정(전수 점검 GP-01~05·07)** — 메일 상태 레이스(`loadMailStatus` 진행 중 Promise 반환), 카카오톡·네이버·인스타·페이스북 인앱 UA 설치 안내 분기(`isInAppBrowser`), `.view:focus-visible` 아웃라인 제거, 목록/통합 검색 `aria-label`, `100vh→100dvh` 폴백, 다크/라이트 `--ink-3`/`--ink-4` 저대비 해소.
- 2026-12-18: **아이폰 HEIC/HEIF 사진 지원 · 받는 이메일 변경 관리자 전용** — 사진 `<input accept="image/*,.heic,.heif">`, 클라이언트 `heicToJpeg()`(createImageBitmap→Canvas→JPEG, 디코딩 불가 기기는 원본 그대로 업로드하고 미리보기 자리에 안내), 서버 `PHOTO_EXT`/`ALLOWED_EXT` 에 `.heic`/`.heif`(`image/heic`, `image/heif`). `PUT /api/mail/recipient` 는 `requireAdmin`(일반 계정 403), `#/me` 변경 폼은 관리자만, 순회점검·이슈의 '받는 곳'은 일반 직원에게 `min***@humantss.com` 마스킹.

- 2026-12-18: **사번 일괄등록 · 계정 관리** — `users` 컬럼 추가(`part`, `shift`, `active`, `must_change_password`, `updated_at`, 기존 DB 무중단 자동 마이그레이션),
  `POST /api/me/password`, `GET/POST /api/admin/users`, `POST /api/admin/users/import`, `PATCH /api/admin/users/:id`, `POST /api/admin/users/:id/reset-password`, `GET /api/admin/users/import-template.csv`,
  외부 의존성 없는 엑셀(.xlsx)·CSV 파서 `user-import.js`, `#/admin/users` 관리자 화면(검색·필터·일괄 등록·개별 추가·비번 초기화·권한 전환·비활성화/잠금 해제),
  `#/me` 비밀번호 변경 카드와 초기 비밀번호 배너, SW 캐시 `htss-portal-v5`. `npm test` API 109 + 라우트 43 + 메일 40, `npm run test:pg` 전체 PASS, 360×800 Playwright 오버플로 0건.

- 2026-12-18: **받는 이메일 주소 직접 변경** — `app_settings` 테이블(`getSetting`/`setSetting`, SQLite·PostgreSQL 자동 생성),
  `PUT /api/mail/recipient`(형식 검증 + 감사로그 `mail.recipient.update`), `#/me` 메일 카드에 받는 이메일 입력·저장,
  순회점검·이슈 폼 체크박스 옆 현재 받는 주소 표시. 수신 주소 우선순위: DB 설정 → `DEFAULT_REPORT_EMAIL` → 기본 주소.
  테스트·순회점검·이슈 메일 모두 저장된 주소로 발송되며 재시작 후에도 유지(`npm test` API 82 + 라우트 42 + 메일 40, `npm run test:pg` 전체 PASS).

- 2026-12-18: **홈 화면 앱 설치(정식 PWA) + 사진·내용 자동 메일 발송 + 도메인 유연성** —
  `manifest.webmanifest`·`sw.js`·PNG 아이콘(192/512/apple)·`beforeinstallprompt` 설치 버튼(홈·`#/me`)·브라우저별 안내 시트,
  `mailer.js`(Brevo 1순위 / Resend 대안, HTTPS API, 사진 base64 첨부, `mailStatus` 정직 응답), `GET /api/mail/status`·`POST /api/mail/test`,
  점검·이슈 폼 `📧 메일로도 전송`(기본 ON)과 `#/me` 설정 카드, `onrender.com` 하드코딩 0건 확인,
  `npm test` 3단계(API 75 + 라우트 42 + 메일 27)로 확장.

- 2026-12-18: 서버 버전 구축(Express + SQLite + bcrypt + 첨부 업로드 + 감사로그), 기존 화면 데이터 계층 fetch 교체,
  UI 리프레시(풀블리드 히어로·부드러운 카드·미니멀 상단바·서랍 전환).
- 2026-12-18: **클라우드 배포 대비** — `DATABASE_URL` 이 있으면 PostgreSQL로 동작(없으면 지금처럼 SQLite).
  `db.js` 를 비동기·양쪽 DB 겸용으로 바꾸고 모든 라우트를 await 로 정리, 첨부는 PostgreSQL 모드에서
  `attachment_blobs`(bytea)에 저장, `/api/health` 추가, `POST` 중복 id 검사·감사로그 실패 내성 보강,
  `scripts/set-password.js` 추가, PostgreSQL 모드 검증 `npm run test:pg` 추가.
- 2026-12-18: **실시간 현장 톡(실시간 댓글창)** — `live_comments` 테이블·`/api/live-comments` 3개 API·
  대시보드 상단 카드·전용 화면 `#/live`·사이드바 메뉴 추가(2.5초 자동 폴링, Enter/버튼 전송, 기기 뱃지, 본인/관리자 삭제).
  실기기 테스트 계정 3개(`test.phone`, `test.pc`, `test.wife`) 추가 + `ensureBootstrapped()` 로 기존 DB에도 안전 보충.
- 2026-12-18: **모바일 우선 실무 포털로 전면 개편** — 하단 고정 탭바 앱 셸, 3×3 타일 홈(`#/`) + 근무자·안전점검 이미지,
  실시간 날씨 위젯(Open-Meteo), 홈 미니 실시간 톡, 순회점검 전/후 사진(`patrol_inspections`·`/api/photos`·`/api/patrol-inspections`),
  이슈·조치(`issues`·원탭 상태 변경 `/api/issues/:id/status`), 전체메뉴·게이트 현황·TBM·교육·내 계정 화면 추가.
