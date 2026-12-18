#!/usr/bin/env bash
# 서버 버전 핵심 검증 — curl 과 쿠키 항아리(--cookie-jar)만 사용한다.
# 사용법: BASE=http://127.0.0.1:3100 WORK=/tmp/gp-verify ./test/verify-curl.sh
#   (npm test 인 test/run-all.mjs 가 임시 DB 로 서버를 띄운 뒤 실행한다)
set -u
BASE="${BASE:-http://127.0.0.1:3100}"
WORK="${WORK:-$(mktemp -d)}"
mkdir -p "$WORK"
PASS=0; FAIL=0

ok()  { PASS=$((PASS+1)); echo "PASS | $1 | $2"; }
bad() { FAIL=$((FAIL+1)); echo "FAIL | $1 | $2"; }
check() { # name, expected, actual, note
  if [ "$2" = "$3" ]; then ok "$1" "$4 (expected=$2)"; else bad "$1" "$4 (expected=$2, got=$3)"; fi
}
jget() { python3 -c "import json,sys; d=json.load(open(sys.argv[1],encoding='utf-8')); v=eval(sys.argv[2],{'d':d}); print(v if isinstance(v,str) else json.dumps(v, ensure_ascii=False))" "$1" "$2" 2>/dev/null; }

A="$WORK/a.jar"; B="$WORK/b.jar"; L="$WORK/lock.jar"
rm -f "$A" "$B" "$L"

echo "=== [1] A 세션 로그인 → 게시글 작성 → 조회 → 다른 세션(B)에서 같은 글 조회 ==="
code=$(curl -s -o "$WORK/login_a.json" -w "%{http_code}" -c "$A" -H "Content-Type: application/json" \
  -d '{"id":"kim.dh","pw":"Tss-admin-2026!","keep":false}' "$BASE/api/login")
name=$(jget "$WORK/login_a.json" "d['user']['name']"); role=$(jget "$WORK/login_a.json" "d['user']['role']")
check "1-1" "200|김도현|superadmin|1" "$code|$name|$role|$(grep -c 'gp_sid' "$A")" "관리자 로그인·세션 쿠키 발급"
if grep -q '^#HttpOnly_' "$A"; then ok "1-2" "세션 쿠키 HttpOnly 확인"; else bad "1-2" "세션 쿠키 HttpOnly 아님"; fi

code=$(curl -s -o "$WORK/create.json" -w "%{http_code}" -b "$A" -H "Content-Type: application/json" \
  -d '{"kind":"notice","cat":"운영","title":"[검증] A세션이 작성한 공유 테스트 글","summary":"서버 공유 확인용","body":"## 공유 확인\nA PC 세션에서 작성한 글입니다. 다른 쿠키 세션 B에서도 같은 글이 조회되어야 합니다.","tags":["검증","공유"]}' \
  "$BASE/api/posts")
PID=$(jget "$WORK/create.json" "d['post']['id']")
check "1-3" "201|notice|operating_x" "$code|$(jget "$WORK/create.json" "d['post']['kind']")|$( [ -n "$PID" ] && echo operating_x )" "게시글 작성(POST /api/posts) → id=$PID"

codeA=$(curl -s -o "$WORK/get_a.json" -w "%{http_code}" -b "$A" "$BASE/api/posts/$PID")
titleA=$(jget "$WORK/get_a.json" "d['post']['title']")
codeB_login=$(curl -s -o "$WORK/login_b.json" -w "%{http_code}" -c "$B" -H "Content-Type: application/json" \
  -d '{"id":"ms.song","pw":"Tss-user-2026!","keep":false}' "$BASE/api/login")
codeB=$(curl -s -o "$WORK/get_b.json" -w "%{http_code}" -b "$B" "$BASE/api/posts/$PID")
titleB=$(jget "$WORK/get_b.json" "d['post']['title']")
check "1-4" "200|200|200|same" "$codeA|$codeB_login|$codeB|$( [ "$titleA" = "$titleB" ] && [ "$titleA" = "[검증] A세션이 작성한 공유 테스트 글" ] && echo same || echo diff )" "A 작성 글을 A·B 서로 다른 쿠키로 조회 (title=$titleB)"
found=$(curl -s -b "$B" --get --data-urlencode "q=공유 테스트" --data-urlencode "kind=notice" "$BASE/api/posts" | python3 -c "import json,sys; d=json.load(sys.stdin); print('yes' if any(p['id']=='$PID' for p in d.get('items',[])) else 'no')")
check "1-5" "yes" "$found" "B 세션 목록 검색(GET /api/posts?q=)에도 같은 글 노출"

echo "=== [2] 권한 없는 계정(일반)의 삭제 시도 → 403 ==="
code=$(curl -s -o "$WORK/del_forbidden.json" -w "%{http_code}" -b "$B" -X DELETE "$BASE/api/posts/$PID")
err=$(jget "$WORK/del_forbidden.json" "d.get('error','')")
check "2-1" "403" "$code" "일반 계정 DELETE /api/posts/:id → 403 (${err})"

echo "=== [3] 잘못된 비밀번호 5회 → 계정 잠금 ==="
CODES=""
for i in 1 2 3 4 5; do
  c=$(curl -s -o "$WORK/lock_$i.json" -w "%{http_code}" -c "$L" -H "Content-Type: application/json" \
    -d '{"id":"lee.jh","pw":"wrong-password","keep":false}' "$BASE/api/login")
  CODES="${CODES:+$CODES,}$c"
done
lock_msg=$(jget "$WORK/lock_5.json" "d.get('error','')")
check "3-1" "401,401,401,401,423" "$CODES" "오류 5회차에 423 잠금 (${lock_msg})"
c_after=$(curl -s -o "$WORK/lock_after.json" -w "%{http_code}" -c "$L" -H "Content-Type: application/json" \
  -d '{"id":"lee.jh","pw":"Tss-user2-2026!","keep":false}' "$BASE/api/login")
check "3-2" "423" "$c_after" "잠긴 동안에는 올바른 비밀번호도 거부"

echo "=== [4] 첨부 업로드 → 다운로드 / 허용되지 않는 확장자·용량 거부 ==="
printf '%%PDF-1.4\n%% 시설보안 그룹 포털 업로드 검증 샘플\n' > "$WORK/sample.pdf"
code=$(curl -s -o "$WORK/upload.json" -w "%{http_code}" -b "$A" -F "file=@$WORK/sample.pdf;filename=검증문서.pdf" "$BASE/api/uploads")
AID=$(jget "$WORK/upload.json" "d['attachment']['id']")
fname=$(jget "$WORK/upload.json" "d['attachment']['filename']")
check "4-1" "201|검증문서.pdf" "$code|$fname" "pdf 업로드(POST /api/uploads) → attachment id=$AID"

dlcode=$(curl -s -D "$WORK/dl.headers" -o "$WORK/downloaded.pdf" -w "%{http_code}" -b "$B" "$BASE/api/attachments/$AID/download")
same=$(cmp -s "$WORK/sample.pdf" "$WORK/downloaded.pdf" && echo identical || echo different)
disp=$(grep -i '^content-disposition:' "$WORK/dl.headers" | tr -d '\r' | grep -c 'attachment')
check "4-2" "200|identical|1" "$dlcode|$same|$disp" "다른 세션(B)에서 다운로드 성공 · 원본과 동일 · attachment 헤더"
unauth=$(curl -s -o /dev/null -w "%{http_code}" "$BASE/api/attachments/$AID/download")
check "4-3" "401" "$unauth" "로그인 없이 첨부 다운로드 거부"

printf 'MZ fake exe' > "$WORK/bad.exe"; printf '<script>alert(1)</script>' > "$WORK/bad.html"
for f in bad.exe bad.html; do
  c=$(curl -s -o "$WORK/up_$f.json" -w "%{http_code}" -b "$A" -F "file=@$WORK/$f" "$BASE/api/uploads")
  e=$(jget "$WORK/up_$f.json" "d.get('code','')")
  check "4-4($f)" "400|EXT_NOT_ALLOWED" "$c|$e" "허용되지 않는 확장자 거부"
done
head -c 10500000 /dev/zero > "$WORK/big.pdf"
c=$(curl -s -o "$WORK/up_big.json" -w "%{http_code}" -b "$A" -F "file=@$WORK/big.pdf" "$BASE/api/uploads")
e=$(jget "$WORK/up_big.json" "d.get('code','')")
check "4-5" "413|FILE_TOO_LARGE" "$c|$e" "10MB 초과 파일 거부"
static_code=$(curl -s -o /dev/null -w "%{http_code}" "$BASE/uploads/")
check "4-6" "404" "$static_code" "uploads 폴더는 정적으로 제공되지 않음"

echo "=== [5] 게시글 수정·삭제 + audit_logs 쓰기 기록 ==="
code=$(curl -s -o "$WORK/update.json" -w "%{http_code}" -b "$A" -X PUT -H "Content-Type: application/json" \
  -d '{"title":"[검증] A세션이 작성한 공유 테스트 글 (수정)","body":"## 공유 확인\n수정된 본문입니다."}' "$BASE/api/posts/$PID")
check "5-1" "200|[검증] A세션이 작성한 공유 테스트 글 (수정)" "$code|$(jget "$WORK/update.json" "d['post']['title']")" "관리자 수정(PUT /api/posts/:id)"

code=$(curl -s -o "$WORK/read.json" -w "%{http_code}" -b "$B" -H "Content-Type: application/json" -d '{"checked":true}' "$BASE/api/posts/$PID/read")
rl=$(jget "$WORK/read.json" "d.get('readLabel','')")
check "5-2" "200|true" "$code|$(jget "$WORK/read.json" "d.get('checked')")" "확인 기록(POST /api/posts/:id/read) → ${rl}"

code=$(curl -s -o "$WORK/del_ok.json" -w "%{http_code}" -b "$A" -X DELETE "$BASE/api/posts/$PID")
gone=$(curl -s -o /dev/null -w "%{http_code}" -b "$B" "$BASE/api/posts/$PID")
check "5-3" "200|404" "$code|$gone" "관리자 삭제(DELETE) 후 B 세션에서 404"

curl -s -b "$A" "$BASE/api/audit?limit=100" -o "$WORK/audit.json"
if [ ! -s "$WORK/audit.json" ] || [ "$(jget "$WORK/audit.json" "d.get('ok')")" != "true" ]; then
  bad "5-4" "감사 로그 API 호출 실패"; AUDIT_SUMMARY=""
else
  AUDIT_SUMMARY=$(python3 - "$WORK/audit.json" <<'PY'
import json,sys,collections
d=json.load(open(sys.argv[1],encoding='utf-8'))
c=collections.Counter(x['action'] for x in d['logs'])
need=['auth.login','auth.login_failed','auth.login_locked','post.create','post.update','post.delete','post.read','upload.create','access.denied']
missing=[a for a in need if c.get(a,0)==0]
print(('OK' if not missing else 'MISSING:'+','.join(missing))+' '+ ' '.join(f"{k}={c[k]}" for k in need))
PY
)
  status=$(echo "$AUDIT_SUMMARY" | awk '{print $1}')
  check "5-4" "OK" "$status" "audit_logs 기록 확인 — $(echo "$AUDIT_SUMMARY" | cut -d' ' -f2-)"
fi
# DB에 실제로 남았는지도 별도 확인(임시 DB 파일 경로는 환경변수 AUDIT_DB 가 있을 때)
if [ -n "${AUDIT_DB:-}" ] && [ -f "$AUDIT_DB" ]; then
  dbrows=$(${NODE_BIN:-node} -e "const D=require('$PWD/node_modules/better-sqlite3'); const db=new D(process.argv[1],{readonly:true}); console.log(db.prepare('select count(*) n from audit_logs').get().n)" "$AUDIT_DB" 2>/dev/null || echo "")
  [ -n "$dbrows" ] && [ "$dbrows" -gt 0 ] && ok "5-5" "DB audit_logs 테이블 ${dbrows}행" || bad "5-5" "DB audit_logs 확인 실패"
fi

echo "=== [7] 서로 다른 쿠키 항아리 2개 동시 접속 — 세션·데이터 격리 ==="
TA=$(awk '$6=="gp_sid"{print $7}' "$A" | tail -1); TB=$(awk '$6=="gp_sid"{print $7}' "$B" | tail -1)
check "7-1" "different" "$( [ -n "$TA" ] && [ -n "$TB" ] && [ "$TA" != "$TB" ] && echo different || echo same )" "두 세션의 세션 토큰이 서로 다름"

( curl -s -b "$A" "$BASE/api/me" -o "$WORK/me_a.json" ) &
( curl -s -b "$B" "$BASE/api/me" -o "$WORK/me_b.json" ) &
wait
check "7-2" "김도현|superadmin|송민석|user" "$(jget "$WORK/me_a.json" "d['user']['name']")|$(jget "$WORK/me_a.json" "d['user']['role']")|$(jget "$WORK/me_b.json" "d['user']['name']")|$(jget "$WORK/me_b.json" "d['user']['role']")" "동시 요청에도 각 세션의 사용자 신원이 섞이지 않음"

code=$(curl -s -o "$WORK/create2.json" -w "%{http_code}" -b "$A" -H "Content-Type: application/json" \
  -d '{"kind":"access","cat":"점검","title":"[검증] 동시 세션 격리 확인 글","body":"A 세션이 access 카테고리에 작성했습니다.","tags":["검증"]}' "$BASE/api/posts")
PID2=$(jget "$WORK/create2.json" "d['post']['id']")
codeBview=$(curl -s -o /dev/null -w "%{http_code}" -b "$B" "$BASE/api/posts/$PID2")
codeBpost=$(curl -s -o /dev/null -w "%{http_code}" -b "$B" -H "Content-Type: application/json" -d '{"kind":"notice","title":"일반 계정 작성 시도","body":"x"}' "$BASE/api/posts")
check "7-3" "201|200|403" "$code|$codeBview|$codeBpost" "A 작성은 201, B 조회는 200, B 작성 시도는 403 (id=$PID2)"

code=$(curl -s -o "$WORK/read2.json" -w "%{http_code}" -b "$B" -H "Content-Type: application/json" -d '{"checked":true}' "$BASE/api/posts/$PID2/read")
curl -s -b "$A" "$BASE/api/me" -o "$WORK/me_a2.json"; curl -s -b "$B" "$BASE/api/me" -o "$WORK/me_b2.json"
hasA=$(python3 -c "import json;d=json.load(open('$WORK/me_a2.json'));print('yes' if '$PID2' in d.get('reads',{}) else 'no')")
hasB=$(python3 -c "import json;d=json.load(open('$WORK/me_b2.json'));print('yes' if '$PID2' in d.get('reads',{}) else 'no')")
check "7-4" "no|yes" "$hasA|$hasB" "확인 기록(post_reads)은 사용자별로 분리 (B만 yes)"
curl -s -o /dev/null -b "$A" -X DELETE "$BASE/api/posts/$PID2"

echo
echo "SUMMARY pass=$PASS fail=$FAIL"
[ "$FAIL" -eq 0 ]
