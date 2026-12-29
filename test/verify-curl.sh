#!/usr/bin/env bash
# 서버 버전 핵심 검증 — curl 과 쿠키 항아리(--cookie-jar)만 사용한다.
# 사용법: BASE=http://127.0.0.1:3100 WORK=/tmp/gp-verify ./test/verify-curl.sh
#   (npm test 인 test/run-all.mjs 가 임시 DB 로 서버를 띄운 뒤 실행한다)
set -u
BASE="${BASE:-http://127.0.0.1:3100}"
WORK="${WORK:-$(mktemp -d)}"
mkdir -p "$WORK"
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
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

# [4-7~] 게시글(공지)에 이미지 첨부 → 상세 화면 인라인 보기(GET /api/attachments/:id/view)
printf 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==' | base64 -d > "$WORK/post-photo.png" 2>/dev/null || printf 'PNGDATA-post' > "$WORK/post-photo.png"
code=$(curl -s -o "$WORK/up_photo.json" -w "%{http_code}" -b "$A" -F "file=@$WORK/post-photo.png;type=image/png;filename=현장 사진.png" "$BASE/api/uploads")
UPI=$(jget "$WORK/up_photo.json" "d['attachment']['id']")
check "4-7" "201" "$code" "게시글 첨부용 사진 업로드(POST /api/uploads) → id=$UPI"

code=$(curl -s -o "$WORK/up_photo2.json" -w "%{http_code}" -b "$A" -F "file=@$WORK/post-photo.png;type=application/octet-stream;filename=현장사진2.png" "$BASE/api/uploads")
UPI2=$(jget "$WORK/up_photo2.json" "d['attachment']['id']")

code=$(curl -s -o "$WORK/post_photo.json" -w "%{http_code}" -b "$A" -H "Content-Type: application/json" \
  -d "{\"kind\":\"notice\",\"cat\":\"운영\",\"title\":\"[검증] 사진 첨부 공지\",\"body\":\"사진 첨부 인라인 보기 검증\",\"attachments\":[$UPI,$UPI2,$AID]}" \
  "$BASE/api/posts")
PIDP=$(jget "$WORK/post_photo.json" "d['post']['id']")
pfiles=$(curl -s -b "$B" "$BASE/api/posts/$PIDP" | python3 -c "import json,sys; d=json.load(sys.stdin)['post']; f=[x for x in d['files'] if x[3]==int('$UPI')]; print(('yes' if f and f[0][1]=='png' and f[0][4]==1 else 'no') + '|' + str(len(d['files'])))")
check "4-7b" "201|yes|3" "$code|$pfiles" "사진 2장+PDF 첨부 공지 작성 → 응답 files 에 첨부 id·real 플래그 포함 (id=$PIDP)"

c_view=$(curl -s -D "$WORK/pview.headers" -o "$WORK/pview.png" -w "%{http_code}" -b "$B" "$BASE/api/attachments/$UPI/view")
ctype=$(grep -i '^content-type:' "$WORK/pview.headers" | tr -d '\r' | awk '{print $2}')
disp=$(grep -i '^content-disposition:' "$WORK/pview.headers" | tr -d '\r' | grep -c 'inline')
nosniff=$(grep -i '^x-content-type-options:' "$WORK/pview.headers" | tr -d '\r' | grep -c 'nosniff')
same=$(cmp -s "$WORK/post-photo.png" "$WORK/pview.png" && echo identical || echo different)
check "4-8" "200|image/png|1|1|identical" "$c_view|$ctype|$disp|$nosniff|$same" "다른 세션(B)에서 공지 첨부 사진 인라인 조회(Content-Type·inline·nosniff·원본 동일)"

c_view2=$(curl -s -D "$WORK/pview2.headers" -o /dev/null -w "%{http_code}" -b "$B" "$BASE/api/attachments/$UPI2/view")
ctype2=$(grep -i '^content-type:' "$WORK/pview2.headers" | tr -d '\r' | awk '{print $2}')
check "4-9" "200|image/png" "$c_view2|$ctype2" "octet-stream 으로 올라온 사진도 확장자 기준 image/png 로 인라인 조회"

c_pdf=$(curl -s -o "$WORK/pview_pdf.json" -w "%{http_code}" -b "$B" "$BASE/api/attachments/$AID/view")
check "4-10" "400|NOT_IMAGE" "$c_pdf|$(jget "$WORK/pview_pdf.json" "d.get('code','')")" "PDF 첨부는 미리보기 거부(사진 전용)"
c_unauth=$(curl -s -o /dev/null -w "%{http_code}" "$BASE/api/attachments/$UPI/view")
check "4-11" "401" "$c_unauth" "로그인 없이 게시글 사진 미리보기 거부"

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

echo "=== [8] 테스트 계정 3개 로그인 · 실시간 현장 톡(실시간 댓글) ==="
for acc in "test.phone|Tss-phone-2026!|테스트-휴대폰" "test.pc|Tss-pc-2026!|테스트-집PC" "test.wife|Tss-wife-2026!|테스트-와이프"; do
  IFS='|' read -r lid lpw lname <<< "$acc"
  jar="$WORK/live_$lid.jar"
  c=$(curl -s -o "$WORK/live_login_$lid.json" -w "%{http_code}" -c "$jar" -H "Content-Type: application/json" \
    -d "{\"id\":\"$lid\",\"pw\":\"$lpw\",\"keep\":false}" "$BASE/api/login")
  n=$(jget "$WORK/live_login_$lid.json" "d['user']['name']"); r=$(jget "$WORK/live_login_$lid.json" "d['user']['role']")
  check "8-acc($lid)" "200|$lname|user" "$c|$n|$r" "테스트 계정 로그인 가능"
done
NA="$WORK/live_test.phone.jar"; NB="$WORK/live_test.pc.jar"; NC="$WORK/live_test.wife.jar"
code_get=$(curl -s -o /dev/null -w "%{http_code}" "$BASE/api/live-comments")
code_post=$(curl -s -o /dev/null -w "%{http_code}" -H "Content-Type: application/json" -d '{"content":"no auth"}' "$BASE/api/live-comments")
check "8-1" "401|401" "$code_get|$code_post" "비로그인 댓글 조회/작성 → 401"

c1=$(curl -s -o "$WORK/live_post1.json" -w "%{http_code}" -b "$NA" -H "Content-Type: application/json" \
  -A "Mozilla/5.0 (Linux; Android 14; SM-S911N) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Mobile Safari/537.36" \
  -d '{"content":"[검증] 휴대폰에서 보낸 첫 메시지"}' "$BASE/api/live-comments")
LID1=$(jget "$WORK/live_post1.json" "d['comment']['id']")
dev1=$(jget "$WORK/live_post1.json" "d['comment']['deviceLabel']"); name1=$(jget "$WORK/live_post1.json" "d['comment']['authorName']")
check "8-2" "201|모바일 · Android|테스트-휴대폰" "$c1|$dev1|$name1" "휴대폰 계정 작성 → UA 로 기기 라벨 자동 감지 (id=$LID1)"

c2=$(curl -s -o "$WORK/live_post2.json" -w "%{http_code}" -b "$NB" -H "Content-Type: application/json" \
  -d '{"content":"[검증] 집 PC에서 보낸 두 번째 메시지","deviceLabel":"PC · Windows"}' "$BASE/api/live-comments")
LID2=$(jget "$WORK/live_post2.json" "d['comment']['id']")
check "8-3" "201|PC · Windows" "$c2|$(jget "$WORK/live_post2.json" "d['comment']['deviceLabel']")" "집 PC 계정 작성 (id=$LID2)"

curl -s -b "$NC" "$BASE/api/live-comments" -o "$WORK/live_list.json"
sync=$(python3 - "$WORK/live_list.json" "$LID1" "$LID2" <<'PY'
import json,sys
d=json.load(open(sys.argv[1],encoding='utf-8'))
ids={c['id'] for c in d.get('comments',[])}
print('yes' if int(sys.argv[2]) in ids and int(sys.argv[3]) in ids else 'no')
PY
)
check "8-4" "yes" "$sync" "다른 계정(와이프 노트북)에서 두 메시지 모두 조회(동기화)"

curl -s -b "$NC" "$BASE/api/live-comments?after_id=$LID1" -o "$WORK/live_after.json"
after=$(python3 - "$WORK/live_after.json" "$LID1" "$LID2" <<'PY'
import json,sys
d=json.load(open(sys.argv[1],encoding='utf-8'))
cs=d.get('comments',[])
ids=[c['id'] for c in cs]
print('yes' if d.get('incremental') is True and int(sys.argv[3]) in ids and int(sys.argv[2]) not in ids else 'no')
PY
)
check "8-5" "yes" "$after" "after_id=$LID1 증분 조회에는 새 메시지(id=$LID2)만 포함"

c_empty=$(curl -s -o /dev/null -w "%{http_code}" -b "$NA" -H "Content-Type: application/json" -d '{"content":"   "}' "$BASE/api/live-comments")
check "8-6" "400" "$c_empty" "빈 메시지 거부"

c_delother=$(curl -s -o /dev/null -w "%{http_code}" -b "$NA" -X DELETE "$BASE/api/live-comments/$LID2")
check "8-7" "403" "$c_delother" "남의 메시지 삭제 시도 → 403"

c_delown=$(curl -s -o /dev/null -w "%{http_code}" -b "$NA" -X DELETE "$BASE/api/live-comments/$LID1")
gone=$(curl -s -b "$NC" "$BASE/api/live-comments" | python3 -c "import json,sys; d=json.load(sys.stdin); print('yes' if all(c['id']!=int('$LID1') for c in d.get('comments',[])) else 'no')")
check "8-8" "200|yes" "$c_delown|$gone" "본인 메시지 삭제 → 다른 계정 목록에서도 사라짐"

c_deladmin=$(curl -s -o /dev/null -w "%{http_code}" -b "$A" -X DELETE "$BASE/api/live-comments/$LID2")
check "8-9" "200" "$c_deladmin" "관리자가 남의 메시지 삭제 → 200"

curl -s -b "$A" "$BASE/api/audit?limit=200" -o "$WORK/audit_live.json"
live_audit=$(python3 - "$WORK/audit_live.json" <<'PY'
import json,sys,collections
d=json.load(open(sys.argv[1],encoding='utf-8'))
c=collections.Counter(x['action'] for x in d.get('logs',[]))
need=['live.comment.create','live.comment.delete']
missing=[a for a in need if c.get(a,0)==0]
print('OK' if not missing else 'MISSING:'+','.join(missing))
PY
)
check "8-10" "OK" "$live_audit" "감사로그에 live.comment.create / live.comment.delete 기록"

echo "=== [9] 순회점검 전/후 사진 · 이슈 등록·상태 원탭 변경 ==="
printf 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==' | base64 -d > "$WORK/before.png" 2>/dev/null || printf 'PNGDATA-before' > "$WORK/before.png"
printf 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==' | base64 -d > "$WORK/after.png" 2>/dev/null || printf 'PNGDATA-after' > "$WORK/after.png"

code=$(curl -s -o /dev/null -w "%{http_code}" -F "file=@$WORK/before.png;type=image/png" "$BASE/api/photos")
check "9-1" "401" "$code" "비로그인 사진 업로드 → 401"

code=$(curl -s -o "$WORK/photo1.json" -w "%{http_code}" -b "$NA" -F "file=@$WORK/before.png;type=image/png;filename=점검전.png" "$BASE/api/photos")
P1=$(jget "$WORK/photo1.json" "d['attachment']['id']")
code2=$(curl -s -o "$WORK/photo2.json" -w "%{http_code}" -b "$NA" -F "file=@$WORK/after.png;type=image/png;filename=조치후.png" "$BASE/api/photos")
P2=$(jget "$WORK/photo2.json" "d['attachment']['id']")
check "9-2" "201|201" "$code|$code2" "일반 계정(휴대폰)도 점검 사진 업로드 가능 (id=$P1, $P2)"

printf 'MZ fake' > "$WORK/bad.exe"
c_badup=$(curl -s -o "$WORK/photo_bad.json" -w "%{http_code}" -b "$NA" -F "file=@$WORK/bad.exe" "$BASE/api/photos")
check "9-3" "400|EXT_NOT_ALLOWED" "$c_badup|$(jget "$WORK/photo_bad.json" "d.get('code','')")" "사진이 아닌 파일 업로드 거부"

c_view=$(curl -s -D "$WORK/view.headers" -o "$WORK/view.png" -w "%{http_code}" -b "$NB" "$BASE/api/attachments/$P1/view")
ctype=$(grep -i '^content-type:' "$WORK/view.headers" | tr -d '\r' | awk '{print $2}')
same=$(cmp -s "$WORK/before.png" "$WORK/view.png" && echo identical || echo different)
check "9-4" "200|image/png|identical" "$c_view|$ctype|$same" "다른 계정(집 PC)에서 점검 사진 인라인 조회"
c_view_unauth=$(curl -s -o /dev/null -w "%{http_code}" "$BASE/api/attachments/$P1/view")
check "9-4b" "401" "$c_view_unauth" "비로그인 사진 미리보기 거부"

# 아이폰 HEIC/HEIF 사진: 클라이언트가 JPEG 로 바꿔 올리지 못한 환경에서도 원본 저장·조회가 깨지지 않아야 한다
printf 'ftypheic-heic-sample' > "$WORK/iphone.heic"
c_heic=$(curl -s -o "$WORK/photo_heic.json" -w "%{http_code}" -b "$NA" -F "file=@$WORK/iphone.heic;type=image/heic;filename=IMG_0001.HEIC" "$BASE/api/photos")
PH=$(jget "$WORK/photo_heic.json" "d['attachment']['id']")
c_heic_view=$(curl -s -D "$WORK/heic.headers" -o /dev/null -w "%{http_code}" -b "$NB" "$BASE/api/attachments/$PH/view")
heic_ct=$(grep -i '^content-type:' "$WORK/heic.headers" | tr -d '\r' | awk '{print $2}')
check "9-5" "201|200|image/heic" "$c_heic|$c_heic_view|$heic_ct" "HEIC 사진 업로드 201 · 인라인 조회 image/heic (id=$PH)"

c_insp=$(curl -s -o "$WORK/insp.json" -w "%{http_code}" -b "$NA" -H "Content-Type: application/json" \
  -d "{\"zone\":\"G1 검색대\",\"content\":\"[검증] 소화기 압력 정상, 표지판 재부착 조치\",\"beforeAttachmentId\":$P1,\"afterAttachmentId\":$P2,\"deviceLabel\":\"모바일 · Android\"}" \
  "$BASE/api/patrol-inspections")
IID=$(jget "$WORK/insp.json" "d['inspection']['id']")
check "9-5" "201|G1 검색대|모바일 · Android" "$c_insp|$(jget "$WORK/insp.json" "d['inspection']['zone']")|$(jget "$WORK/insp.json" "d['inspection']['deviceLabel']")" "순회점검 등록(점검 전/조치 후 사진) → id=$IID"

curl -s -b "$NC" "$BASE/api/patrol-inspections" -o "$WORK/insp_list.json"
found=$(python3 - "$WORK/insp_list.json" "$IID" <<'PY'
import json,sys
d=json.load(open(sys.argv[1],encoding='utf-8'))
m=[x for x in d.get('inspections',[]) if x['id']==int(sys.argv[2])]
print('yes' if m and m[0].get('beforeUrl') and m[0].get('afterUrl') else 'no')
PY
)
check "9-6" "yes" "$found" "다른 계정(와이프 노트북)에서 점검 피드·전/후 사진 URL 조회"

c_insp_bad=$(curl -s -o /dev/null -w "%{http_code}" -b "$NA" -H "Content-Type: application/json" -d '{"zone":"G1 검색대","content":"   "}' "$BASE/api/patrol-inspections")
check "9-7" "400" "$c_insp_bad" "점검 내용이 비어 있으면 400"

c_iss=$(curl -s -o "$WORK/issue.json" -w "%{http_code}" -b "$NA" -H "Content-Type: application/json" \
  -d "{\"title\":\"[검증] 4구역 순찰 단말기 충전 불량\",\"description\":\"충전 거치대 접촉 불량\",\"location\":\"G4\",\"photoAttachmentId\":$P1}" \
  "$BASE/api/issues")
ISSID=$(jget "$WORK/issue.json" "d['issue']['id']")
check "9-8" "201|open|미조치" "$c_iss|$(jget "$WORK/issue.json" "d['issue']['status']")|$(jget "$WORK/issue.json" "d['issue']['statusLabel']")" "신규 이슈 등록(사진 첨부) → id=$ISSID, 초기 상태 미조치"

c_st1=$(curl -s -o "$WORK/issue_st1.json" -w "%{http_code}" -b "$NB" -X PATCH -H "Content-Type: application/json" -d '{"status":"doing"}' "$BASE/api/issues/$ISSID/status")
check "9-9" "200|doing" "$c_st1|$(jget "$WORK/issue_st1.json" "d['issue']['status']")" "다른 계정에서 원탭 상태 변경: 미조치 → 조치 중"

c_st2=$(curl -s -o "$WORK/issue_st2.json" -w "%{http_code}" -b "$NC" -X PATCH -H "Content-Type: application/json" -d '{"status":"done"}' "$BASE/api/issues/$ISSID/status")
resolved=$(jget "$WORK/issue_st2.json" "d['issue']['resolvedAt']")
check "9-10" "200|done|yes" "$c_st2|$(jget "$WORK/issue_st2.json" "d['issue']['status']")|$( [ -n "$resolved" ] && echo yes || echo no )" "조치 중 → 조치 완료 (resolvedAt=$resolved)"

c_stbad=$(curl -s -o /dev/null -w "%{http_code}" -b "$NC" -X PATCH -H "Content-Type: application/json" -d '{"status":"nope"}' "$BASE/api/issues/$ISSID/status")
check "9-11" "400" "$c_stbad" "알 수 없는 상태 값 → 400"

curl -s -b "$NC" "$BASE/api/issues?status=done" -o "$WORK/issue_done.json"
curl -s -b "$NC" "$BASE/api/issues?status=open" -o "$WORK/issue_open.json"
in_done=$(python3 -c "import json; d=json.load(open('$WORK/issue_done.json')); print('yes' if any(i['id']==int('$ISSID') for i in d.get('issues',[])) else 'no')")
in_open=$(python3 -c "import json; d=json.load(open('$WORK/issue_open.json')); print('yes' if any(i['id']==int('$ISSID') for i in d.get('issues',[])) else 'no')")
check "9-12" "yes|no" "$in_done|$in_open" "상태 필터(조치 완료/미조치) 조회 구분"

curl -s -b "$NA" "$BASE/api/bootstrap" -o "$WORK/boot_live.json"
boot_has=$(python3 - "$WORK/boot_live.json" "$IID" "$ISSID" <<'PY'
import json,sys
d=json.load(open(sys.argv[1],encoding='utf-8'))
i=any(x['id']==int(sys.argv[2]) for x in d.get('patrolInspections',[]))
j=any(x['id']==int(sys.argv[3]) for x in d.get('issues',[]))
print('yes' if i and j else 'no')
PY
)
check "9-13" "yes" "$boot_has" "/api/bootstrap 에 순회점검·이슈 포함(다른 기기에서도 초기 로드)"

curl -s -b "$A" "$BASE/api/audit?limit=300" -o "$WORK/audit_ops.json"
ops_audit=$(python3 - "$WORK/audit_ops.json" <<'PY'
import json,sys,collections
d=json.load(open(sys.argv[1],encoding='utf-8'))
c=collections.Counter(x['action'] for x in d.get('logs',[]))
need=['photo.upload','patrol.create','issue.create','issue.status']
missing=[a for a in need if c.get(a,0)==0]
print('OK' if not missing else 'MISSING:'+','.join(missing))
PY
)
check "9-14" "OK" "$ops_audit" "감사로그에 photo.upload / patrol.create / issue.create / issue.status 기록"

echo "=== [10] PWA(홈 화면 앱 설치) 정적 파일 · 도메인 유연성 ==="
c_man=$(curl -s -D "$WORK/man.headers" -o "$WORK/manifest.json" -w "%{http_code}" "$BASE/manifest.webmanifest")
ctype_man=$(grep -i '^content-type:' "$WORK/man.headers" | tr -d '\r;' | awk '{print $2}')
man=$(python3 - "$WORK/manifest.json" <<'PY'
import json,sys
d=json.load(open(sys.argv[1],encoding='utf-8'))
icons=d.get('icons') or []
sizes=','.join(sorted({i.get('sizes','') for i in icons}))
print('|'.join([d.get('name',''),d.get('short_name',''),d.get('start_url',''),d.get('scope',''),d.get('display',''),d.get('theme_color','')]))
PY
)
check "10-1" "200|application/manifest+json" "$c_man|$ctype_man" "manifest.webmanifest 200 · 올바른 Content-Type"
check "10-2" "HS2사업팀|HS2사업팀|/|/|standalone|#0D66B8" "$man" "manifest 내용(name/short_name/start_url/scope/display/theme_color — 브랜드 블루)"
man_icons=$(python3 - "$WORK/manifest.json" <<'PY'
import json,sys
d=json.load(open(sys.argv[1],encoding='utf-8'))
print(','.join(i['src'] for i in d.get('icons',[])))
PY
)
check "10-3" "icons/icon-192.png|icons/icon-512.png" "$(echo "$man_icons" | tr ',' '\n' | sort -u | tr '\n' '|' | sed 's/|$//')" "manifest 아이콘 192/512 등록"

for sz in 192 512; do
  c_ic=$(curl -s -D "$WORK/icon$sz.headers" -o "$WORK/icon$sz.png" -w "%{http_code}" "$BASE/icons/icon-$sz.png")
  ctype_ic=$(grep -i '^content-type:' "$WORK/icon$sz.headers" | tr -d '\r;' | awk '{print $2}')
  dim=$(python3 - "$WORK/icon$sz.png" <<'PY'
import struct,sys
b=open(sys.argv[1],'rb').read(33)
w,h=struct.unpack('>II', b[16:24])
print(f"{w}x{h}")
PY
)
  check "10-4($sz)" "200|image/png|${sz}x${sz}" "$c_ic|$ctype_ic|$dim" "홈 화면 아이콘 ${sz}px PNG 실제 서빙"
done

c_sw=$(curl -s -D "$WORK/sw.headers" -o "$WORK/sw.js" -w "%{http_code}" "$BASE/sw.js")
ctype_sw=$(grep -i '^content-type:' "$WORK/sw.headers" | tr -d '\r' | awk '{print $2}' | grep -c 'javascript')
sw_api=$(grep -c "startsWith('/api/')" "$WORK/sw.js")
sw_fetch=$(grep -c "addEventListener('fetch'" "$WORK/sw.js")
check "10-5" "200|1|1|1" "$c_sw|$ctype_sw|$sw_fetch|$sw_api" "Service Worker 200 · JS · fetch 처리 · /api/ 캐시 제외"
c_fav=$(curl -s -o /dev/null -w "%{http_code}" "$BASE/favicon.png")
check "10-6" "200" "$c_fav" "favicon.png 서빙"

curl -s "$BASE/" -o "$WORK/index_domain.html"
hard_onrender=$(grep -c 'onrender\.com' "$WORK/index_domain.html")
man_onrender=$(grep -c 'onrender\.com' "$WORK/manifest.json")
check "10-7" "0|0" "$hard_onrender|$man_onrender" "화면·manifest 에 onrender.com 하드코딩 없음(도메인 바뀌어도 그대로 동작)"

# 서버는 Host 헤더에 세션을 묶지 않는다 → htss-hs2.onrender.com 에서 로그인한 쿠키가 htss-hs2.co.kr 에서도 유효
c_dom_login=$(curl -s -o "$WORK/dom_login.json" -w "%{http_code}" -c "$WORK/dom.jar" -H "Host: htss-hs2.onrender.com" \
  -H "Content-Type: application/json" -d '{"id":"test.pc","pw":"Tss-pc-2026!","keep":false}' "$BASE/api/login")
DOM_TOKEN=$(awk '$6=="gp_sid"{print $7}' "$WORK/dom.jar" | tail -1)
c_dom_other=$(curl -s -o "$WORK/dom_me.json" -w "%{http_code}" -H "Host: htss-hs2.co.kr" -H "Cookie: gp_sid=$DOM_TOKEN" "$BASE/api/me")
dom_name=$(jget "$WORK/dom_me.json" "d['user']['name']")
check "10-8" "200|200|테스트-집PC" "$c_dom_login|$c_dom_other|$dom_name" "다른 도메인(Host)에서도 같은 세션 쿠키로 로그인 유지"

echo "=== [11] 메일 자동 발송 — 미설정 상태에서도 저장은 100% · 응답은 정직하게 ==="
c_mstat_unauth=$(curl -s -o /dev/null -w "%{http_code}" "$BASE/api/mail/status")
check "11-1" "401" "$c_mstat_unauth" "비로그인 메일 설정 조회 → 401"

c_mstat=$(curl -s -o "$WORK/mail_status.json" -w "%{http_code}" -b "$NA" "$BASE/api/mail/status")
check "11-2" "200|false|minseok1004.song@humantss.com|https-api" \
  "$c_mstat|$(jget "$WORK/mail_status.json" "d['configured']")|$(jget "$WORK/mail_status.json" "d['to']")|$(jget "$WORK/mail_status.json" "d['transport']")" \
  "메일 설정 상태 API — 키 미설정이면 configured=false, 기본 수신 주소"

c_mtest=$(curl -s -o "$WORK/mail_test.json" -w "%{http_code}" -b "$NA" -X POST "$BASE/api/mail/test")
msg_has_key=$(jget "$WORK/mail_test.json" "d.get('message','')" | grep -c 'BREVO_API_KEY')
check "11-3" "200|skipped_not_configured|1" "$c_mtest|$(jget "$WORK/mail_test.json" "d['mailStatus']")|$msg_has_key" \
  "테스트 메일 — 미설정이면 200 + skipped_not_configured + 설정 방법 안내"

printf 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==' | base64 -d > "$WORK/mail_before.png" 2>/dev/null || printf 'PNGDATA-mail-before' > "$WORK/mail_before.png"
c_mp=$(curl -s -o "$WORK/mail_photo.json" -w "%{http_code}" -b "$NA" -F "file=@$WORK/mail_before.png;type=image/png;filename=메일점검전.png" "$BASE/api/photos")
MP=$(jget "$WORK/mail_photo.json" "d['attachment']['id']")
c_mins=$(curl -s -o "$WORK/mail_insp.json" -w "%{http_code}" -b "$NA" -H "Content-Type: application/json" \
  -d "{\"zone\":\"로비·검색대\",\"content\":\"[검증] 메일 기본 ON 점검 기록\",\"beforeAttachmentId\":$MP}" "$BASE/api/patrol-inspections")
MIID=$(jget "$WORK/mail_insp.json" "d['inspection']['id']")
check "11-4" "201|skipped_not_configured|minseok1004.song@humantss.com|yes" \
  "$c_mins|$(jget "$WORK/mail_insp.json" "d['mailStatus']")|$(jget "$WORK/mail_insp.json" "d['mailTo']")|$( [ -n "$MIID" ] && echo yes || echo no )" \
  "순회점검(체크박스 기본 ON) — 기록은 저장, 메일은 skipped_not_configured (id=$MIID)"

curl -s -b "$NB" "$BASE/api/patrol-inspections" -o "$WORK/mail_insp_list.json"
ins_found=$(python3 - "$WORK/mail_insp_list.json" "$MIID" <<'PY'
import json,sys
d=json.load(open(sys.argv[1],encoding='utf-8'))
m=[x for x in d.get('inspections',[]) if str(x.get('id'))==sys.argv[2]]
print('yes' if m and m[0].get('beforeUrl') else 'no')
PY
)
check "11-5" "yes" "$ins_found" "메일이 실패/미설정이어도 다른 계정에서 점검 기록·사진 정상 조회"

c_mins_off=$(curl -s -o "$WORK/mail_insp_off.json" -w "%{http_code}" -b "$NA" -H "Content-Type: application/json" \
  -d "{\"zone\":\"주차장\",\"content\":\"[검증] 메일 체크 해제\",\"sendMail\":false}" "$BASE/api/patrol-inspections")
check "11-6" "201|skipped_user_off" "$c_mins_off|$(jget "$WORK/mail_insp_off.json" "d['mailStatus']")" "체크박스 해제(sendMail=false) → skipped_user_off, 기록은 저장"

c_miss=$(curl -s -o "$WORK/mail_issue.json" -w "%{http_code}" -b "$NA" -H "Content-Type: application/json" \
  -d "{\"title\":\"[검증] 메일 자동발송 이슈\",\"description\":\"사진과 내용이 메일로도 가야 함\",\"location\":\"로비·검색대\",\"photoAttachmentId\":$MP}" "$BASE/api/issues")
check "11-7" "201|skipped_not_configured|open" "$c_miss|$(jget "$WORK/mail_issue.json" "d['mailStatus']")|$(jget "$WORK/mail_issue.json" "d['issue']['status']")" \
  "이슈 등록(기본 ON) — 저장 성공 + 메일 상태 정직하게"

curl -s -b "$A" "$BASE/api/audit?limit=400" -o "$WORK/audit_mail.json"
mail_audit=$(python3 - "$WORK/audit_mail.json" <<'PY'
import json,sys,collections
d=json.load(open(sys.argv[1],encoding='utf-8'))
c=collections.Counter(x['action'] for x in d.get('logs',[]))
print(f"mail.send={c.get('mail.send',0)},mail.test={c.get('mail.test',0)}")
PY
)
if echo "$mail_audit" | grep -qE 'mail\.send=[1-9]' && echo "$mail_audit" | grep -qE 'mail\.test=[1-9]'; then
  ok "11-8" "감사로그 기록 ($mail_audit)"
else
  bad "11-8" "메일 감사로그 부족 ($mail_audit)"
fi

echo "=== [11B] 받는 이메일 주소 직접 변경(PUT /api/mail/recipient) — 관리자 전용 ==="
c_mput_unauth=$(curl -s -o /dev/null -w "%{http_code}" -X PUT -H "Content-Type: application/json" \
  -d '{"email":"x@example.com"}' "$BASE/api/mail/recipient")
check "11-9" "401" "$c_mput_unauth" "비로그인 수신 주소 변경 → 401"

c_mput_user=$(curl -s -o "$WORK/mail_put_user.json" -w "%{http_code}" -b "$NA" -X PUT -H "Content-Type: application/json" \
  -d '{"email":"hacked@example.com"}' "$BASE/api/mail/recipient")
if [ "$c_mput_user" = "403" ]; then ok "11-9b" "일반 계정 수신 주소 변경 → 403"; else bad "11-9b" "일반 계정 수신 주소 변경이 403 이 아님 ($c_mput_user)"; fi
c_mstat_user=$(curl -s -b "$NA" "$BASE/api/mail/status" | python3 -c "import json,sys; d=json.load(sys.stdin); print(d.get('toSource',''))")
if [ "$c_mstat_user" != "db" ]; then ok "11-9c" "일반 계정의 변경 시도는 저장되지 않음 (toSource=$c_mstat_user)"; else bad "11-9c" "일반 계정 변경 시도가 저장됨"; fi

c_mput_bad=$(curl -s -o "$WORK/mail_put_bad.json" -w "%{http_code}" -b "$A" -X PUT -H "Content-Type: application/json" \
  -d '{"email":"not-an-email"}' "$BASE/api/mail/recipient")
check "11-10" "400|BAD_EMAIL" "$c_mput_bad|$(jget "$WORK/mail_put_bad.json" "d.get('code','')")" "관리자 · 잘못된 이메일 형식은 400 BAD_EMAIL"

c_mput=$(curl -s -o "$WORK/mail_put.json" -w "%{http_code}" -b "$A" -X PUT -H "Content-Type: application/json" \
  -d '{"email":"soft8111@naver.com"}' "$BASE/api/mail/recipient")
c_mstat2=$(curl -s -o "$WORK/mail_status2.json" -w "%{http_code}" -b "$NB" "$BASE/api/mail/status")
check "11-11" "200|soft8111@naver.com|db|200|soft8111@naver.com|db" \
  "$c_mput|$(jget "$WORK/mail_put.json" "d.get('to','')")|$(jget "$WORK/mail_put.json" "d.get('toSource','')")|$c_mstat2|$(jget "$WORK/mail_status2.json" "d.get('to','')")|$(jget "$WORK/mail_status2.json" "d.get('toSource','')")" \
  "관리자 수신 주소 저장 200 → 다른 세션의 상태 API 에도 새 주소 반영"

c_mtest2=$(curl -s -o "$WORK/mail_test2.json" -w "%{http_code}" -b "$A" -X POST "$BASE/api/mail/test")
check "11-12" "200|skipped_not_configured|soft8111@naver.com" \
  "$c_mtest2|$(jget "$WORK/mail_test2.json" "d['mailStatus']")|$(jget "$WORK/mail_test2.json" "d['mailTo']")" \
  "테스트 메일 대상도 저장된 새 주소로"

c_minsp_new=$(curl -s -o "$WORK/mail_insp_new.json" -w "%{http_code}" -b "$NA" -H "Content-Type: application/json" \
  -d '{"zone":"G2 정문","content":"[검증] 바뀐 주소로 순회점검 메일"}' "$BASE/api/patrol-inspections")
check "11-13" "201|soft8111@naver.com" "$c_minsp_new|$(jget "$WORK/mail_insp_new.json" "d['mailTo']")" "순회점검 메일도 저장된 새 주소 사용"

c_miss2=$(curl -s -o "$WORK/mail_issue2.json" -w "%{http_code}" -b "$NA" -H "Content-Type: application/json" \
  -d '{"title":"[검증] 바뀐 주소로 이슈","location":"로비·검색대"}' "$BASE/api/issues")
check "11-14" "201|soft8111@naver.com|open" "$c_miss2|$(jget "$WORK/mail_issue2.json" "d['mailTo']")|$(jget "$WORK/mail_issue2.json" "d['issue']['status']")" \
  "이슈 메일도 저장된 새 주소 사용"

curl -s -b "$A" "$BASE/api/audit?limit=500" -o "$WORK/audit_mail_put.json"
mail_put_audit=$(python3 - "$WORK/audit_mail_put.json" <<'PY'
import json,sys
d=json.load(open(sys.argv[1],encoding='utf-8'))
rows=[x for x in d.get('logs',[]) if x.get('action')=='mail.recipient.update']
print('yes' if rows and rows[0].get('target')=='soft8111@naver.com' and rows[0].get('login_id')=='kim.dh' else 'no')
PY
)
check "11-15" "yes" "$mail_put_audit" "감사로그 mail.recipient.update 기록(관리자 변경자·새 주소)"

echo "=== [12] 계정 관리 — 사번 일괄등록 · 개별 추가 · 권한/비활성 · 비번 초기화 · 본인 비번 변경 ==="
# 12-1 관리자 전용 접근 제어
c_unauth=$(curl -s -o /dev/null -w "%{http_code}" "$BASE/api/admin/users")
c_user=$(curl -s -o "$WORK/adm_forbidden.json" -w "%{http_code}" -b "$NA" "$BASE/api/admin/users")
c_user_code=$(jget "$WORK/adm_forbidden.json" "d.get('code','')")
check "12-1" "401|403|FORBIDDEN" "$c_unauth|$c_user|$c_user_code" "비로그인 401 · 일반 계정 관리자 API 403"

# 12-2 전체 계정 목록 (비밀번호 해시 미노출)
c_adm=$(curl -s -o "$WORK/adm_list1.json" -w "%{http_code}" -b "$A" "$BASE/api/admin/users")
list_chk=$(python3 - "$WORK/adm_list1.json" <<'PY'
import json,sys
d=json.load(open(sys.argv[1],encoding='utf-8'))
users=d.get('users',[])
leak=any(('password_hash' in u or 'passwordHash' in u) for u in users)
has=all(k in d for k in ('users','summary','total','filtered'))
print(f"{len(users)}|{d.get('total')}|{'noleak' if not leak else 'LEAK'}|{'shape' if has else 'bad'}")
PY
)
check "12-2" "200|noleak|shape" "$c_adm|$(echo "$list_chk" | awk -F'|' '{print $3"|"$4}')" "관리자 계정 목록 200 · 비밀번호 해시 미노출 · 전체 $(echo "$list_chk" | awk -F'|' '{print $2}')명"

# 12-3 개별 직원 추가 — 아이디=사번, 초기 비번=사번, must_change_password=1
c_new=$(curl -s -o "$WORK/adm_new.json" -w "%{http_code}" -b "$A" -H "Content-Type: application/json" \
  -d '{"empNo":"20261234","name":"검증직원","team":"기흥1팀","part":"A1","shift":"주간","role":"user"}' "$BASE/api/admin/users")
NEWID=$(jget "$WORK/adm_new.json" "d['user']['id']")
new_line=$(python3 - "$WORK/adm_new.json" <<'PY'
import json,sys
u=json.load(open(sys.argv[1],encoding='utf-8')).get('user',{})
print('|'.join([str(u.get('loginId')),str(u.get('sabun')),json.dumps(u.get('mustChangePassword')),json.dumps(u.get('active')),str(u.get('role'))]))
PY
)
check "12-3" "201|20261234|20261234|true|true|user" "$c_new|$new_line" "개별 계정 추가(id=$NEWID) — 아이디=사번, 초기비번=사번, mustChangePassword=true"

c_newlogin=$(curl -s -o "$WORK/adm_newlogin.json" -w "%{http_code}" -c "$WORK/new.jar" -H "Content-Type: application/json" \
  -d '{"id":"20261234","pw":"20261234","keep":false}' "$BASE/api/login")
check "12-3b" "200|true" "$c_newlogin|$(jget "$WORK/adm_newlogin.json" "d['user']['mustChangePassword']")" "신규 계정 사번/사번으로 로그인 200 · 초기비번 플래그 유지"

# 12-4 검증(중복·권한·이름)
c_dup=$(curl -s -o "$WORK/adm_dup.json" -w "%{http_code}" -b "$A" -H "Content-Type: application/json" -d '{"empNo":"20261234","name":"중복"}' "$BASE/api/admin/users")
c_badrole=$(curl -s -o "$WORK/adm_badrole.json" -w "%{http_code}" -b "$A" -H "Content-Type: application/json" -d '{"empNo":"20261299","name":"권한오류","role":"owner"}' "$BASE/api/admin/users")
c_noname=$(curl -s -o "$WORK/adm_noname.json" -w "%{http_code}" -b "$A" -H "Content-Type: application/json" -d '{"empNo":"20261298"}' "$BASE/api/admin/users")
check "12-4" "409|DUPLICATE_USER|400|BAD_ROLE|400|EMPTY_NAME" "$c_dup|$(jget "$WORK/adm_dup.json" "d.get('code','')")|$c_badrole|$(jget "$WORK/adm_badrole.json" "d.get('code','')")|$c_noname|$(jget "$WORK/adm_noname.json" "d.get('code','')")" "중복 사번 409 · 허용되지 않는 권한 400 · 이름 누락 400"

# 12-5 본인 비밀번호 변경
c_pw_bad=$(curl -s -o "$WORK/pw_bad.json" -w "%{http_code}" -b "$WORK/new.jar" -H "Content-Type: application/json" -d '{"currentPassword":"wrongpw","newPassword":"newpass2026"}' "$BASE/api/me/password")
c_pw_short=$(curl -s -o "$WORK/pw_short.json" -w "%{http_code}" -b "$WORK/new.jar" -H "Content-Type: application/json" -d '{"currentPassword":"20261234","newPassword":"123"}' "$BASE/api/me/password")
c_pw_same=$(curl -s -o "$WORK/pw_same.json" -w "%{http_code}" -b "$WORK/new.jar" -H "Content-Type: application/json" -d '{"currentPassword":"20261234","newPassword":"20261234"}' "$BASE/api/me/password")
check "12-5" "400|BAD_CURRENT_PASSWORD|400|WEAK_PASSWORD|400" "$c_pw_bad|$(jget "$WORK/pw_bad.json" "d.get('code','')")|$c_pw_short|$(jget "$WORK/pw_short.json" "d.get('code','')")|$c_pw_same" "현재 비번 불일치 400 · 짧은 새 비번 400 · 현재와 같은 비번 400"
c_pw_ok=$(curl -s -o "$WORK/pw_ok.json" -w "%{http_code}" -b "$WORK/new.jar" -H "Content-Type: application/json" -d '{"currentPassword":"20261234","newPassword":"newpass2026"}' "$BASE/api/me/password")
check "12-5b" "200|false" "$c_pw_ok|$(jget "$WORK/pw_ok.json" "d['user']['mustChangePassword']")" "본인 비밀번호 변경 200 · mustChangePassword 해제"
c_old=$(curl -s -o /dev/null -w "%{http_code}" -H "Content-Type: application/json" -d '{"id":"20261234","pw":"20261234"}' "$BASE/api/login")
c_newpw=$(curl -s -o "$WORK/pw_login.json" -w "%{http_code}" -c "$WORK/new2.jar" -H "Content-Type: application/json" -d '{"id":"20261234","pw":"newpass2026"}' "$BASE/api/login")
check "12-5c" "401|200|false" "$c_old|$c_newpw|$(jget "$WORK/pw_login.json" "d['user']['mustChangePassword']")" "이전 비번 401 · 새 비번 로그인 200 · 초기비번 플래그 해제"
c_pw_sabun=$(curl -s -o "$WORK/pw_sabun.json" -w "%{http_code}" -b "$WORK/new2.jar" -H "Content-Type: application/json" -d '{"currentPassword":"newpass2026","newPassword":"20261234"}' "$BASE/api/me/password")
check "12-5d" "400|INITIAL_PASSWORD_FORBIDDEN" "$c_pw_sabun|$(jget "$WORK/pw_sabun.json" "d.get('code','')")" "사번(초기 비밀번호)으로 되돌리기 거부"

# 12-6 관리자 수정 — 정보·권한 변경 및 필터 검색
c_patch=$(curl -s -o "$WORK/adm_patch.json" -w "%{http_code}" -b "$A" -X PATCH -H "Content-Type: application/json" \
  -d '{"name":"검증직원수정","team":"기흥2팀","part":"B2","shift":"교대-B"}' "$BASE/api/admin/users/$NEWID")
p_line=$(python3 - "$WORK/adm_patch.json" <<'PY'
import json,sys
u=json.load(open(sys.argv[1],encoding='utf-8')).get('user',{})
print('|'.join([str(u.get('name')),str(u.get('team')),str(u.get('part')),str(u.get('shift'))]))
PY
)
check "12-6" "200|검증직원수정|기흥2팀|B2|교대-B" "$c_patch|$p_line" "관리자 정보 수정 PATCH (이름·팀·파트·근무조)"
c_role=$(curl -s -o "$WORK/adm_role.json" -w "%{http_code}" -b "$A" -X PATCH -H "Content-Type: application/json" -d '{"role":"admin"}' "$BASE/api/admin/users/$NEWID")
check "12-6b" "200|admin" "$c_role|$(jget "$WORK/adm_role.json" "d['user']['role']")" "권한 일반→관리자 전환"
curl -s -o /dev/null -b "$A" -X PATCH -H "Content-Type: application/json" -d '{"role":"user"}' "$BASE/api/admin/users/$NEWID"
q_found=$(curl -s -b "$A" --get --data-urlencode "q=20261234" "$BASE/api/admin/users" | python3 -c "import json,sys; d=json.load(sys.stdin); u=[x for x in d.get('users',[]) if x['sabun']=='20261234']; print((str(len(u))+'|'+str(d.get('filtered'))+'|'+str(u[0]['role']) if u else '0|0|none'))")
check "12-6c" "1|1|user" "$q_found" "검색(q=20261234) 결과 1건 · 다시 일반 권한"

# 12-7 본인 자신의 권한 해제·비활성화·비번 초기화 방지
AID=$(jget "$WORK/login_a.json" "d['user']['id']")
c_self_role=$(curl -s -o "$WORK/adm_self_role.json" -w "%{http_code}" -b "$A" -X PATCH -H "Content-Type: application/json" -d '{"role":"user"}' "$BASE/api/admin/users/$AID")
c_self_off=$(curl -s -o "$WORK/adm_self_off.json" -w "%{http_code}" -b "$A" -X PATCH -H "Content-Type: application/json" -d '{"active":false}' "$BASE/api/admin/users/$AID")
c_self_reset=$(curl -s -o "$WORK/adm_self_reset.json" -w "%{http_code}" -b "$A" -X POST "$BASE/api/admin/users/$AID/reset-password")
check "12-7" "400|SELF_DEMOTION|400|SELF_DEACTIVATE|400|SELF_RESET" "$c_self_role|$(jget "$WORK/adm_self_role.json" "d.get('code','')")|$c_self_off|$(jget "$WORK/adm_self_off.json" "d.get('code','')")|$c_self_reset|$(jget "$WORK/adm_self_reset.json" "d.get('code','')")" "본인 관리자 권한 해제·비활성화·비번 초기화 모두 거부"

# 12-8 비밀번호 초기화 → 사번으로 로그인 가능 + 기존 세션·초기비번 플래그
curl -s -o /dev/null -H "Content-Type: application/json" -d '{"id":"20261234","pw":"newpass2026"}' -c "$WORK/rst_before.jar" "$BASE/api/login"
c_reset=$(curl -s -o "$WORK/adm_reset.json" -w "%{http_code}" -b "$A" -X POST "$BASE/api/admin/users/$NEWID/reset-password")
c_rst_me=$(curl -s -o /dev/null -w "%{http_code}" -b "$WORK/rst_before.jar" "$BASE/api/me")
c_rst_login=$(curl -s -o "$WORK/rst_login.json" -w "%{http_code}" -c "$WORK/new.jar" -H "Content-Type: application/json" -d '{"id":"20261234","pw":"20261234"}' "$BASE/api/login")
check "12-8" "200|20261234|true|401|200|true" "$c_reset|$(jget "$WORK/adm_reset.json" "d['tempPassword']")|$(jget "$WORK/adm_reset.json" "d['user']['mustChangePassword']")|$c_rst_me|$c_rst_login|$(jget "$WORK/rst_login.json" "d['user']['mustChangePassword']")" "비번 초기화 → 사번 로그인 200 · 기존 세션 401 · 초기비번 플래그 재설정"

# 12-9 비활성화 → 로그인 403 + 기존 세션 거부 → 다시 활성화
c_deact=$(curl -s -o "$WORK/adm_deact.json" -w "%{http_code}" -b "$A" -X PATCH -H "Content-Type: application/json" -d '{"active":false}' "$BASE/api/admin/users/$NEWID")
c_deact_login=$(curl -s -o "$WORK/deact_login.json" -w "%{http_code}" -H "Content-Type: application/json" -d '{"id":"20261234","pw":"20261234"}' "$BASE/api/login")
c_deact_me=$(curl -s -o /dev/null -w "%{http_code}" -b "$WORK/new.jar" "$BASE/api/me")
deact_msg=$(jget "$WORK/deact_login.json" "d.get('error','')")
deact_code=$(jget "$WORK/deact_login.json" "d.get('code','')")
check "12-9" "200|false|403|ACCOUNT_DISABLED|401" "$c_deact|$(jget "$WORK/adm_deact.json" "d['user']['active']")|$c_deact_login|$deact_code|$c_deact_me" "비활성화 → 로그인 403(ACCOUNT_DISABLED) · 기존 세션 401 · ${deact_msg}"
c_react=$(curl -s -o "$WORK/adm_react.json" -w "%{http_code}" -b "$A" -X PATCH -H "Content-Type: application/json" -d '{"active":true}' "$BASE/api/admin/users/$NEWID")
c_react_login=$(curl -s -o /dev/null -w "%{http_code}" -H "Content-Type: application/json" -d '{"id":"20261234","pw":"20261234"}' "$BASE/api/login")
check "12-9b" "200|true|200" "$c_react|$(jget "$WORK/adm_react.json" "d['user']['active']")|$c_react_login" "다시 활성화 → 로그인 200"

# 12-10 CSV 일괄 등록 — 중복 건너뛰기 / 정보 업데이트
cat > "$WORK/accounts.csv" <<'CSV'
사번,성명,부서,파트,근무조,권한
20269301,"일괄가",기흥1팀,A1,교대-A,일반
20269302,일괄나,기흥2팀,B1,주간,관리자
20261234,검증직원CSV,기흥3팀,C1,교대-C,일반
CSV
c_imp1=$(curl -s -o "$WORK/imp_csv1.json" -w "%{http_code}" -b "$A" -F "file=@$WORK/accounts.csv;filename=직원명단.csv" -F "duplicate=skip" "$BASE/api/admin/users/import")
imp1=$(python3 - "$WORK/imp_csv1.json" <<'PY'
import json,sys
d=json.load(open(sys.argv[1],encoding='utf-8'))
print('|'.join(str(d.get(k)) for k in ('created','updated','skipped','rows','unique')))
PY
)
check "12-10" "200|2|0|1|3|3" "$c_imp1|$imp1" "CSV 일괄 등록(건너뛰기) — 신규 2 · 건너뜀 1(중복)"
c_imp_login=$(curl -s -o "$WORK/imp_login.json" -w "%{http_code}" -H "Content-Type: application/json" -d '{"id":"20269301","pw":"20269301"}' "$BASE/api/login")
check "12-10b" "200|true|일괄가" "$c_imp_login|$(jget "$WORK/imp_login.json" "d['user']['mustChangePassword']")|$(jget "$WORK/imp_login.json" "d['user']['name']")" "일괄 등록 계정은 아이디=사번·비번=사번으로 로그인 200"
role_admin=$(curl -s -b "$A" --get --data-urlencode "q=20269302" "$BASE/api/admin/users" | python3 -c "import json,sys; d=json.load(sys.stdin); u=[x for x in d['users'] if x['sabun']=='20269302']; print(u[0]['role'] if u else 'none')")
check "12-10c" "admin" "$role_admin" "CSV 권한 컬럼 '관리자' → role=admin 반영"
c_imp2=$(curl -s -o "$WORK/imp_csv2.json" -w "%{http_code}" -b "$A" -F "file=@$WORK/accounts.csv;filename=직원명단.csv" -F "duplicate=update" "$BASE/api/admin/users/import")
imp2=$(python3 - "$WORK/imp_csv2.json" <<'PY'
import json,sys
d=json.load(open(sys.argv[1],encoding='utf-8'))
print('|'.join(str(d.get(k)) for k in ('created','updated','skipped')))
PY
)
check "12-10d" "200|0|1|2" "$c_imp2|$imp2" "CSV 재등록(중복=정보 업데이트) — 기존 1명만 갱신 · 나머지 변경 없음"
upd_team=$(curl -s -b "$A" --get --data-urlencode "q=20261234" "$BASE/api/admin/users" | python3 -c "import json,sys; d=json.load(sys.stdin); u=[x for x in d['users'] if x['sabun']=='20261234']; print('|'.join([u[0]['name'],u[0]['team'],u[0]['part'],u[0]['shift']]) if u else 'none')")
check "12-10e" "검증직원CSV|기흥3팀|C1|교대-C" "$upd_team" "기존 계정 정보 업데이트 반영(이름·팀·파트·근무조)"

# 12-11 엑셀(.xlsx) 일괄 등록 — 근태 엑셀처럼 사번이 반복돼도 한 명당 하나로 합침
c_imp3=$(curl -s -o "$WORK/imp_xlsx1.json" -w "%{http_code}" -b "$A" -F "file=@$HERE/fixtures/accounts-attendance.xlsx;filename=근태샘플.xlsx" -F "duplicate=skip" "$BASE/api/admin/users/import")
imp3=$(python3 - "$WORK/imp_xlsx1.json" <<'PY'
import json,sys
d=json.load(open(sys.argv[1],encoding='utf-8'))
print('|'.join(str(d.get(k)) for k in ('created','updated','skipped','rows','unique','invalid')))
PY
)
check "12-11" "200|3|0|0|5|3|0" "$c_imp3|$imp3" "근태형 .xlsx(반복 5행 + 총계 1행) → 신규 3명 · 총계/중복행 정리"
xlsx_acc=$(curl -s -b "$A" --get --data-urlencode "q=20269101" "$BASE/api/admin/users" | python3 -c "import json,sys; d=json.load(sys.stdin); u=[x for x in d['users'] if x['sabun']=='20269101']; print('|'.join([u[0]['name'],u[0]['team'],u[0]['part'],u[0]['shift']]) if u else 'none')")
check "12-11b" "테스트가|기흥2|D1|교대-B" "$xlsx_acc" "부서 '기흥2_D1' → 팀 기흥2 · 파트 D1 자동 분리"
c_imp4=$(curl -s -o "$WORK/imp_xlsx2.json" -w "%{http_code}" -b "$A" -F "file=@$HERE/fixtures/accounts-general.xlsx;filename=일반양식.xlsx" -F "duplicate=skip" "$BASE/api/admin/users/import")
check "12-11c" "200|3" "$c_imp4|$(jget "$WORK/imp_xlsx2.json" "d['created']")" "일반 양식 .xlsx(사번·성명·부서·파트·근무조·권한) 신규 3명"

# 12-12 잘못된 파일·권한 거부 · 샘플 양식 CSV 다운로드
printf 'MZ fake exe' > "$WORK/bad.exe"
printf 'not an excel file' > "$WORK/bad.xlsx"
printf '사번,성명\n' > "$WORK/empty.csv"
c_bad_ext=$(curl -s -o "$WORK/imp_badext.json" -w "%{http_code}" -b "$A" -F "file=@$WORK/bad.exe" "$BASE/api/admin/users/import")
c_bad_xlsx=$(curl -s -o "$WORK/imp_badxlsx.json" -w "%{http_code}" -b "$A" -F "file=@$WORK/bad.xlsx" "$BASE/api/admin/users/import")
c_empty_csv=$(curl -s -o "$WORK/imp_empty.json" -w "%{http_code}" -b "$A" -F "file=@$WORK/empty.csv" "$BASE/api/admin/users/import")
c_nonadmin_imp=$(curl -s -o /dev/null -w "%{http_code}" -b "$NA" -F "file=@$WORK/accounts.csv" "$BASE/api/admin/users/import")
check "12-12" "400|EXT_NOT_ALLOWED|400|BAD_IMPORT_FILE|400|BAD_IMPORT_FILE|403" "$c_bad_ext|$(jget "$WORK/imp_badext.json" "d.get('code','')")|$c_bad_xlsx|$(jget "$WORK/imp_badxlsx.json" "d.get('code','')")|$c_empty_csv|$(jget "$WORK/imp_empty.json" "d.get('code','')")|$c_nonadmin_imp" "허용 외 확장자 400 · 깨진 엑셀 400 · 빈 CSV 400 · 일반 계정 403"
c_tpl=$(curl -s -D "$WORK/tpl.headers" -o "$WORK/tpl.csv" -w "%{http_code}" -b "$A" "$BASE/api/admin/users/import-template.csv")
tpl_ct=$(grep -i '^content-type:' "$WORK/tpl.headers" | tr -d '\r' | grep -c 'text/csv')
tpl_head=$(grep -c '사번,성명,부서,파트,근무조,직책,상태,권한' "$WORK/tpl.csv")
tpl_path=$(grep -c 'HS2사업팀 > 나노2그룹 > 화성1팀' "$WORK/tpl.csv")
c_tpl_user=$(curl -s -o /dev/null -w "%{http_code}" -b "$NA" "$BASE/api/admin/users/import-template.csv")
check "12-12b" "200|1|1|1|403" "$c_tpl|$tpl_ct|$tpl_head|$tpl_path|$c_tpl_user" "샘플 양식 CSV 다운로드(관리자 200 · text/csv · 새 머리글(직책·상태) 포함 · > 부서 경로 예시 포함 · 일반 계정 403)"

# 12-13 감사로그 기록 확인
curl -s -b "$A" "$BASE/api/audit?limit=500" -o "$WORK/audit_accounts.json"
acc_audit=$(python3 - "$WORK/audit_accounts.json" <<'PY'
import json,sys,collections
d=json.load(open(sys.argv[1],encoding='utf-8'))
c=collections.Counter(x['action'] for x in d.get('logs',[]))
need=['user.create','user.update','user.reset_password','user.import','user.password.change']
missing=[a for a in need if c.get(a,0)==0]
print(('OK' if not missing else 'MISSING:'+','.join(missing))+' '+' '.join(f"{k}={c[k]}" for k in need))
PY
)
check "12-13" "OK" "$(echo "$acc_audit" | awk '{print $1}')" "감사로그 user.create/update/reset_password/import/password.change — $(echo "$acc_audit" | cut -d' ' -f2-)"

echo "=== [13] 관리자 운영 현황 · 활동 이력 · CSV (일반 계정 403) ==="
# 13-1 접근 제어 — 비로그인 401, 일반 계정은 overview / activity / activity.csv 모두 403
c_ov_unauth=$(curl -s -o /dev/null -w "%{http_code}" "$BASE/api/admin/overview")
c_ov_user=$(curl -s -o "$WORK/ov_forbidden.json" -w "%{http_code}" -b "$B" "$BASE/api/admin/overview")
c_ov_user_code=$(jget "$WORK/ov_forbidden.json" "d.get('code','')")
c_ac_user=$(curl -s -o "$WORK/ac_forbidden.json" -w "%{http_code}" -b "$B" "$BASE/api/admin/activity")
c_ac_user_code=$(jget "$WORK/ac_forbidden.json" "d.get('code','')")
c_csv_user=$(curl -s -o /dev/null -w "%{http_code}" -b "$B" "$BASE/api/admin/activity.csv")
check "13-1" "401|403|FORBIDDEN|403|FORBIDDEN|403" "$c_ov_unauth|$c_ov_user|$c_ov_user_code|$c_ac_user|$c_ac_user_code|$c_csv_user" "비로그인 401 · 일반 계정 overview/activity/activity.csv 모두 403 FORBIDDEN"

# 13-2 운영 현황 구조·값 — 계정 요약, R2 10GB·DB 0.5GB 기준, 활동 요약(오늘/7일/누적)
c_ov=$(curl -s -o "$WORK/ov.json" -w "%{http_code}" -b "$A" "$BASE/api/admin/overview")
ov_chk=$(python3 - "$WORK/ov.json" <<'PY'
import json,sys
d=json.load(open(sys.argv[1],encoding='utf-8'))
a=d.get('accounts',{}); s=d.get('storage',{}); act=d.get('activity',{})
r2=s.get('r2',{}); db=s.get('db',{})
keys_ok=all(k in a for k in ('total','active','inactive','mustChange','changed','activeSessions','activeSessionUsers','logins24h','teams'))
r2_ok=(r2.get('quotaBytes')==10737418240 and r2.get('files') is not None and 'remainingBytes' in r2 and 'usedPct' in r2 and 'remainingLabel' in r2)
db_ok=(db.get('quotaBytes')==536870912 and db.get('kind') in ('sqlite','pg') and db.get('bytes',0)>0 and 'remainingLabel' in db)
act_ok=all(k in act for k in ('today','week','total')) and all(all(k in act[p].get('issues',{}) for k in ('total','open','doing','done')) for p in ('today','week','total')) and all(k in act['total'] for k in ('patrolInspections','liveComments','posts','postReads'))
num_ok=(isinstance(a.get('total'),int) and a.get('total',0)>=7 and a.get('changed',0)+a.get('mustChange',0)==a.get('total') and a.get('logins24h',0)>=1 and a.get('activeSessions',0)>=1)
print('|'.join('ok' if x else 'bad' for x in (keys_ok,r2_ok,db_ok,act_ok,num_ok)) + f"|{a.get('total')}|{act.get('total',{}).get('patrolInspections')}")
PY
)
check "13-2" "200|ok|ok|ok|ok|ok" "$c_ov|$(echo "$ov_chk" | cut -d'|' -f1-5)" "관리자 운영 현황 200 · 계정/R2 10GB·DB 0.5GB/활동 요약 구조·값 (total/patrol=$(echo "$ov_chk" | cut -d'|' -f6-7))"

# 13-3 활동 이력 — 최신순 5건, 필드 완비
c_ac=$(curl -s -o "$WORK/act.json" -w "%{http_code}" -b "$A" "$BASE/api/admin/activity?limit=5")
ac_chk=$(python3 - "$WORK/act.json" <<'PY'
import json,sys
d=json.load(open(sys.argv[1],encoding='utf-8'))
logs=d.get('logs',[])
fields=('id','user_id','login_id','sabun','user_name','team','role','action','target','detail','ip','created_at')
shape=len(logs)==5 and all(all(k in l for k in fields) for l in logs)
ordered=all(logs[i]['created_at']>=logs[i+1]['created_at'] for i in range(len(logs)-1))
has_total=isinstance(d.get('total'),int) and d.get('total')>=20
print(f"{'ok' if shape else 'bad'}|{'ok' if ordered else 'bad'}|{'ok' if has_total else 'bad'}|{d.get('total')}")
PY
)
check "13-3" "200|ok|ok|ok" "$c_ac|$(echo "$ac_chk" | cut -d'|' -f1-3)" "활동 이력 200 · 필드 완비 · 최신순 5건 (total=$(echo "$ac_chk" | cut -d'|' -f4))"

# 13-4 유형 필터 — auth / patrol / issue / live / post / admin, 잘못된 유형은 400
cat_ok="ok"; cat_sum=""
for cat in auth patrol issue live post; do
  res=$(curl -s -b "$A" --get --data-urlencode "category=$cat" --data-urlencode "limit=200" "$BASE/api/admin/activity" | python3 -c "
import json,sys
d=json.load(sys.stdin); logs=d.get('logs',[])
cat='$cat'
allowed={'post':('post.','upload.','photo.')}.get(cat,(cat+'.',))
bad=[l['action'] for l in logs if not any(l['action'].startswith(p) for p in allowed)]
print(('ok' if logs and not bad else 'bad')+'|'+str(len(logs)))")
  [ "$(echo "$res" | cut -d'|' -f1)" = "ok" ] || cat_ok="bad"
  cat_sum="$cat_sum $cat=$(echo "$res" | cut -d'|' -f2)"
done
admin_res=$(curl -s -b "$A" --get --data-urlencode "category=admin" --data-urlencode "limit=200" "$BASE/api/admin/activity" | python3 -c "
import json,sys
d=json.load(sys.stdin); logs=d.get('logs',[])
pre=('auth.','patrol.','issue.','live.','post.','upload.','photo.')
bad=[l['action'] for l in logs if any(l['action'].startswith(p) for p in pre)]
print(('ok' if logs and not bad else 'bad')+'|'+str(len(logs)))")
[ "$(echo "$admin_res" | cut -d'|' -f1)" = "ok" ] || cat_ok="bad"
cat_sum="$cat_sum admin=$(echo "$admin_res" | cut -d'|' -f2)"
c_badcat=$(curl -s -o "$WORK/act_badcat.json" -w "%{http_code}" -b "$A" "$BASE/api/admin/activity?category=nope")
check "13-4" "ok|400|BAD_CATEGORY" "$cat_ok|$c_badcat|$(jget "$WORK/act_badcat.json" "d.get('code','')")" "유형 필터가 해당 유형만 반환 —$cat_sum · 잘못된 유형 400"

# 13-5 검색(q) · 페이지네이션(limit/offset) · 기간(from/to)
q_chk=$(curl -s -b "$A" --get --data-urlencode "q=kim.dh" --data-urlencode "limit=100" "$BASE/api/admin/activity" | python3 -c "
import json,sys
d=json.load(sys.stdin); logs=d.get('logs',[])
blob=[(l['login_id']+' '+l['target']+' '+l['detail']+' '+l['user_name']+' '+l['sabun']).lower() for l in logs]
print(('ok' if logs and all('kim.dh' in b for b in blob) else 'bad')+'|'+str(len(logs)))")
q_none=$(curl -s -b "$A" --get --data-urlencode "q=zzzz-no-such-user" "$BASE/api/admin/activity" | python3 -c "import json,sys; d=json.load(sys.stdin); print('ok' if d.get('total')==0 and not d.get('logs') else 'bad')")
page_chk=$(python3 - "$BASE" "$A" <<'PY'
import json,sys,urllib.request,http.cookiejar
base,jar=sys.argv[1],sys.argv[2]
tok=''
for line in open(jar,encoding='utf-8'):
    parts=line.split('\t')
    if len(parts)>=7 and parts[5]=='gp_sid': tok=parts[6].strip()
def get(qs):
    req=urllib.request.Request(base+'/api/admin/activity?'+qs, headers={'Cookie':'gp_sid='+tok})
    return json.load(urllib.request.urlopen(req))
p1=get('limit=3&offset=0'); p2=get('limit=3&offset=3')
ids1=[l['id'] for l in p1.get('logs',[])]; ids2=[l['id'] for l in p2.get('logs',[])]
disjoint=set(ids1).isdisjoint(set(ids2))
pcap=get('limit=500')
print(('ok' if len(ids1)==3 and len(ids2)==3 and disjoint and p1.get('hasMore') else 'bad')+'|'+str(pcap.get('limit')))
PY
)
TODAY_KST=$(TZ=Asia/Seoul date +%F); TOMORROW_KST=$(TZ=Asia/Seoul date -d tomorrow +%F)
today_total=$(curl -s -b "$A" --get --data-urlencode "from=$TODAY_KST" --data-urlencode "to=$TODAY_KST" "$BASE/api/admin/activity" | python3 -c "import json,sys; d=json.load(sys.stdin); print('ok' if d.get('total',0)>=1 else 'bad')")
tomorrow_total=$(curl -s -b "$A" --get --data-urlencode "from=$TOMORROW_KST" "$BASE/api/admin/activity" | python3 -c "import json,sys; d=json.load(sys.stdin); print('ok' if d.get('total')==0 else 'bad')")
c_baddate=$(curl -s -o "$WORK/act_baddate.json" -w "%{http_code}" -b "$A" "$BASE/api/admin/activity?from=2026-13-99")
c_badrange=$(curl -s -o "$WORK/act_badrange.json" -w "%{http_code}" -b "$A" "$BASE/api/admin/activity?from=2026-12-19&to=2026-12-01")
check "13-5" "ok|ok|ok|200|ok|ok" "$(echo "$q_chk" | cut -d'|' -f1)|$q_none|$(echo "$page_chk" | cut -d'|' -f1)|$(echo "$page_chk" | cut -d'|' -f2)|$today_total|$tomorrow_total" "검색(q=kim.dh $(echo "$q_chk" | cut -d'|' -f2)건 · 없는 검색 0건) · offset 페이지 분리 · limit 최대 200 · 오늘 기간 포함/내일 0건"
check "13-5b" "400|BAD_DATE|400|BAD_RANGE" "$c_baddate|$(jget "$WORK/act_baddate.json" "d.get('code','')")|$c_badrange|$(jget "$WORK/act_badrange.json" "d.get('code','')")" "잘못된 날짜 400 BAD_DATE · 시작>종료 400 BAD_RANGE"

# 13-6 CSV — UTF-8 BOM · Content-Disposition attachment; filename="hs2-activity-log.csv" · 필터 반영
c_csv=$(curl -s -D "$WORK/csv.headers" -o "$WORK/activity.csv" -w "%{http_code}" -b "$A" --get --data-urlencode "category=auth" "$BASE/api/admin/activity.csv")
csv_ct=$(grep -i '^content-type:' "$WORK/csv.headers" | tr -d '\r' | grep -c 'text/csv')
csv_disp=$(grep -i '^content-disposition:' "$WORK/csv.headers" | tr -d '\r' | grep -c 'attachment; filename="hs2-activity-log.csv"')
csv_chk=$(python3 - "$WORK/activity.csv" <<'PY'
import csv,io,sys
raw=open(sys.argv[1],'rb').read()
bom=raw.startswith(b'\xef\xbb\xbf')
text=raw.decode('utf-8-sig')
rows=list(csv.reader(io.StringIO(text)))
head=rows[0]; body=[r for r in rows[1:] if r]
head_ok=head[:5]==['번호','일시','유형','행위','설명'] and '이름' in head and 'IP' in head
body_ok=len(body)>=3 and all(len(r)==len(head) and r[3].startswith('auth.') for r in body)
print(f"{'bom' if bom else 'nobom'}|{'ok' if head_ok else 'bad'}|{'ok' if body_ok else 'bad'}|{len(body)}")
PY
)
check "13-6" "200|1|1|bom|ok|ok" "$c_csv|$csv_ct|$csv_disp|$(echo "$csv_chk" | cut -d'|' -f1-3)" "활동 이력 CSV 200 · text/csv · attachment filename · UTF-8 BOM · 헤더·auth 행 (행 $(echo "$csv_chk" | cut -d'|' -f4))"

# 13-7 감사로그 일관성 — 로그인·순회점검·이슈·실시간 톡·공지·메일 설정·계정관리 주요 쓰기가 모두 activity/CSV 에 남아야 한다
curl -s -o "$WORK/activity_all.csv" -b "$A" "$BASE/api/admin/activity.csv"
audit_chk=$(python3 - "$WORK/activity_all.csv" <<'PY'
import csv,io,sys
raw=open(sys.argv[1],'rb').read().decode('utf-8-sig')
rows=list(csv.reader(io.StringIO(raw)))
head=rows[0]; body=[r for r in rows[1:] if r]
ai=head.index('행위')
actions={r[ai] for r in body if len(r)>ai}
need=['auth.login','auth.login_failed','patrol.create','issue.create','issue.status','live.comment.create','post.create','post.read','mail.recipient.update','mail.test','user.create','user.update','user.import','user.reset_password','user.password.change']
missing=[a for a in need if a not in actions]
print(('OK' if not missing else 'MISSING:'+','.join(missing))+'|'+str(len(body)))
PY
)
check "13-7" "OK" "$(echo "$audit_chk" | cut -d'|' -f1)" "감사로그 주요 쓰기 15종이 활동 CSV 에 모두 기록(전체 $(echo "$audit_chk" | cut -d'|' -f2)행)"

echo "=== [14] 포털 접속(auth.visit) 자동 기록 · 10분 쿨다운 ==="
# 활동 이력(관리자 API)에서 특정 아이디의 auth.visit 건수와 표시 이름(actionLabel)을 센다 → "count|label"
auth_visits() {
  curl -s -b "$A" --get --data-urlencode "q=$1" --data-urlencode "category=auth" --data-urlencode "limit=200" "$BASE/api/admin/activity" | python3 -c "
import json,sys
d=json.load(sys.stdin); lid='$1'
v=[l for l in d.get('logs',[]) if l.get('login_id')==lid and l.get('action')=='auth.visit']
labels=sorted({l.get('actionLabel') or '' for l in v})
print(str(len(v))+'|'+(','.join(labels) if labels else '-'))"
}
# 14-1 로그인 직후 10분 이내 — GET /api/me(앱 새로 열기·새로고침)를 여러 번 호출해도 auth.visit 을 새로 쌓지 않는다
rm -f "$WORK/visit.jar"
curl -s -o /dev/null -c "$WORK/visit.jar" -H "Content-Type: application/json" \
  -d '{"id":"kim.dh","pw":"Tss-admin-2026!","keep":true}' "$BASE/api/login"
v_before=$(auth_visits kim.dh | cut -d'|' -f1)
c_me1=$(curl -s -o "$WORK/me_visit1.json" -w "%{http_code}" -b "$WORK/visit.jar" "$BASE/api/me")
c_me2=$(curl -s -o "$WORK/me_visit2.json" -w "%{http_code}" -b "$WORK/visit.jar" "$BASE/api/me")
me_name=$(jget "$WORK/me_visit2.json" "d.get('user',{}).get('name','')")
check "14-1" "200|200|김도현|same" "$c_me1|$c_me2|$me_name|$( [ "$v_before" = "$(auth_visits kim.dh | cut -d'|' -f1)" ] && echo same || echo changed )" "로그인 직후(10분 이내) GET /api/me 2회 → auth.visit 미기록 (kim.dh 방문 ${v_before}건 유지)"

if [ -n "${AUDIT_DB:-}" ] && [ -f "$AUDIT_DB" ]; then
  # 14-2 10분 쿨다운이 지난 것처럼 로그인·접속 기록을 11분 전으로 되돌린 뒤 /api/me → auth.visit 1건 기록('포털 접속')
  "${NODE_BIN:-node}" -e "
const D=require('$HERE/../node_modules/better-sqlite3'); const db=new D(process.argv[1]);
const since=new Date(Date.now()-11*60*1000).toISOString();
const r=db.prepare(\"UPDATE audit_logs SET created_at=? WHERE user_id=(SELECT id FROM users WHERE login_id=?) AND action IN ('auth.login','auth.visit')\").run(since,'kim.dh');
console.log(r.changes)" "$AUDIT_DB" > "$WORK/visit_backdate.txt" 2>/dev/null
  v_pre=$(auth_visits kim.dh | cut -d'|' -f1)
  c_me3=$(curl -s -o "$WORK/me_visit3.json" -w "%{http_code}" -b "$WORK/visit.jar" "$BASE/api/me")
  v_post=$(auth_visits kim.dh)
  check "14-2" "200|$((v_pre+1))|포털 접속" "$c_me3|$(echo "$v_post" | cut -d'|' -f1)|$(echo "$v_post" | cut -d'|' -f2)" "쿨다운(10분) 경과 후 GET /api/me → auth.visit 1건 기록 · 표시 이름 '포털 접속' (kim.dh 방문 ${v_pre}→$(echo "$v_post" | cut -d'|' -f1)건)"
  # 14-3 곧바로 다시 호출하면 10분 쿨다운으로 중복 기록하지 않는다
  c_me4=$(curl -s -o "$WORK/me_visit4.json" -w "%{http_code}" -b "$WORK/visit.jar" "$BASE/api/me")
  v_post2=$(auth_visits kim.dh | cut -d'|' -f1)
  check "14-3" "200|same" "$c_me4|$( [ "$v_post2" = "$(echo "$v_post" | cut -d'|' -f1)" ] && echo same || echo changed )" "같은 세션으로 연속 GET /api/me → 10분 쿨다운으로 auth.visit 중복 미기록 (${v_post2}건 유지)"
  # 14-4 운영 현황 — 기존 logins24h 유지 + visits24h 추가
  curl -s -o "$WORK/ov_visit.json" -b "$A" "$BASE/api/admin/overview"
  ov_visits=$(python3 - "$WORK/ov_visit.json" <<'PY'
import json,sys
d=json.load(open(sys.argv[1],encoding='utf-8'))
a=d.get('accounts',{})
ok=(isinstance(a.get('logins24h'),int) and isinstance(a.get('visits24h'),int) and a.get('logins24h',0)>=1 and a.get('visits24h',0)>=1)
print(('ok' if ok else 'bad')+f"|{a.get('logins24h')}|{a.get('visits24h')}")
PY
)
  check "14-4" "ok" "$(echo "$ov_visits" | cut -d'|' -f1)" "운영 현황 accounts.logins24h·visits24h 구분 집계 (로그인 $(echo "$ov_visits" | cut -d'|' -f2) · 포털 접속 $(echo "$ov_visits" | cut -d'|' -f3))"
  # 14-5 활동 이력 CSV 에도 auth.visit 행이 '포털 접속'으로 포함된다
  curl -s -b "$A" --get --data-urlencode "category=auth" -o "$WORK/activity_visit.csv" "$BASE/api/admin/activity.csv"
  csv_visit=$(python3 - "$WORK/activity_visit.csv" <<'PY'
import csv,io,sys
raw=open(sys.argv[1],'rb').read().decode('utf-8-sig')
rows=list(csv.reader(io.StringIO(raw))); head=rows[0]; body=[r for r in rows[1:] if r]
ai=head.index('행위'); li=head.index('설명')
hits=[r for r in body if len(r)>ai and r[ai]=='auth.visit']
print(('ok' if hits and all(r[li]=='포털 접속' for r in hits) else 'bad')+f"|{len(hits)}")
PY
)
  check "14-5" "ok" "$(echo "$csv_visit" | cut -d'|' -f1)" "활동 CSV auth.visit 행 포함 · 행위 표시 '포털 접속' ($(echo "$csv_visit" | cut -d'|' -f2)건)"
else
  echo "SKIP | 14-2~14-5 | SQLite 임시 DB 없음 — PostgreSQL 모드는 test/pg-smoke.cjs 2-4 에서 같은 항목을 검증합니다"
fi

echo "=== [15] 순회점검·이슈 엑셀(CSV) 내려받기 — 관리자 200·일반 403 ==="
# 15-1 순회점검 CSV — BOM · 파일명 · 컬럼 · KST 일시 · 사진 주소
c_pcsv=$(curl -s -D "$WORK/pcsv.headers" -o "$WORK/patrol.csv" -w "%{http_code}" -b "$A" "$BASE/api/patrol-inspections.csv")
pcsv_ct=$(grep -i '^content-type:' "$WORK/pcsv.headers" | tr -d '\r' | grep -c 'text/csv')
pcsv_disp=$(grep -i '^content-disposition:' "$WORK/pcsv.headers" | tr -d '\r' | grep -c 'attachment; filename="hs2-patrol-inspections.csv"')
pcsv_chk=$(python3 - "$WORK/patrol.csv" <<'PY'
import csv,io,re,sys
raw=open(sys.argv[1],'rb').read()
bom=raw.startswith(b'\xef\xbb\xbf')
rows=list(csv.reader(io.StringIO(raw.decode('utf-8-sig'))))
head=rows[0]; body=[r for r in rows[1:] if r]
head_ok=head==['번호','등록일시','구역','점검내용','작성자','아이디','사번','기기','점검전사진','조치후사진']
ts=re.compile(r'^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$')
body_ok=bool(body) and all([len(r)==10 and r[0].isdigit() and ts.match(r[1]) and r[2] and r[4] for r in body])
print(f"{'bom' if bom else 'nobom'}|{'ok' if head_ok else 'bad'}|{'ok' if body_ok else 'bad'}|{len(body)}")
PY
)
check "15-1" "200|1|1|bom|ok|ok" "$c_pcsv|$pcsv_ct|$pcsv_disp|$(echo "$pcsv_chk" | cut -d'|' -f1-3)" "순회점검 CSV 200 · text/csv · attachment filename · UTF-8 BOM · 컬럼·KST 일시 (행 $(echo "$pcsv_chk" | cut -d'|' -f4))"

# 15-2 이슈 CSV — 전체 · 상태 필터 · 잘못된 상태 400
c_icsv=$(curl -s -D "$WORK/icsv.headers" -o "$WORK/issues.csv" -w "%{http_code}" -b "$A" "$BASE/api/issues.csv")
icsv_disp=$(grep -i '^content-disposition:' "$WORK/icsv.headers" | tr -d '\r' | grep -c 'attachment; filename="hs2-issues.csv"')
icsv_chk=$(python3 - "$WORK/issues.csv" <<'PY'
import csv,io,re,sys
raw=open(sys.argv[1],'rb').read()
bom=raw.startswith(b'\xef\xbb\xbf')
rows=list(csv.reader(io.StringIO(raw.decode('utf-8-sig'))))
head=rows[0]; body=[r for r in rows[1:] if r]
head_ok=head==['번호','등록일시','상태','위치','제목','설명','작성자','아이디','사번','사진','조치자','수정일시']
ts=re.compile(r'^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$')
body_ok=bool(body) and all(len(r)==12 and r[0].isdigit() and ts.match(r[1]) and r[2] in ('미조치','조치 중','조치 완료') and ts.match(r[11]) for r in body)
print(f"{'bom' if bom else 'nobom'}|{'ok' if head_ok else 'bad'}|{'ok' if body_ok else 'bad'}|{len(body)}")
PY
)
check "15-2" "200|1|bom|ok|ok" "$c_icsv|$icsv_disp|$(echo "$icsv_chk" | cut -d'|' -f1-3)" "이슈 CSV 200 · attachment filename · UTF-8 BOM · 컬럼·상태·KST 일시 (행 $(echo "$icsv_chk" | cut -d'|' -f4))"
curl -s -o "$WORK/issues_open.csv" -b "$A" "$BASE/api/issues.csv?status=open"
curl -s -o "$WORK/issues_doing.csv" -b "$A" "$BASE/api/issues.csv?status=doing"
open_chk=$(python3 - "$WORK/issues_open.csv" "$WORK/issues_doing.csv" <<'PY'
import csv,io,sys
def rows(p):
    r=list(csv.reader(io.StringIO(open(p,'rb').read().decode('utf-8-sig'))))
    return [x for x in r[1:] if x]
o,d=rows(sys.argv[1]),rows(sys.argv[2])
ok=all(x[2]=='미조치' for x in o) and all(x[2]=='조치 중' for x in d)
print(('ok' if ok else 'bad')+f"|{len(o)}|{len(d)}")
PY
)
c_badst=$(curl -s -o "$WORK/issues_badst.json" -w "%{http_code}" -b "$A" "$BASE/api/issues.csv?status=zzz")
check "15-3" "ok|400|BAD_STATUS" "$(echo "$open_chk" | cut -d'|' -f1)|$c_badst|$(jget "$WORK/issues_badst.json" "d.get('code','')")" "이슈 CSV 상태 필터(status=open $(echo "$open_chk" | cut -d'|' -f2)행 · doing $(echo "$open_chk" | cut -d'|' -f3)행) · 잘못된 상태 400 BAD_STATUS"

# 15-4 일반 계정은 CSV 를 받을 수 없다 (403)
c_pcsv_user=$(curl -s -o /dev/null -w "%{http_code}" -b "$B" "$BASE/api/patrol-inspections.csv")
c_icsv_user=$(curl -s -o /dev/null -w "%{http_code}" -b "$B" "$BASE/api/issues.csv")
c_pcsv_anon=$(curl -s -o /dev/null -w "%{http_code}" "$BASE/api/patrol-inspections.csv")
check "15-4" "403|403|401" "$c_pcsv_user|$c_icsv_user|$c_pcsv_anon" "일반 계정 순회·이슈 CSV 403 · 로그인 없이 401"

# 15-5 감사로그(bpatrol.export·issue.export) → 활동 이력 표시 이름
curl -s -o "$WORK/act_export.json" -b "$A" "$BASE/api/admin/activity?limit=200"
exp_chk=$(python3 - "$WORK/act_export.json" <<'PY'
import json,sys
d=json.load(open(sys.argv[1],encoding='utf-8'))
logs=d.get('logs',[])
pe=[l for l in logs if l.get('action')=='patrol.export']
ie=[l for l in logs if l.get('action')=='issue.export']
ok=bool(pe) and bool(ie) and pe[0].get('actionLabel')=='순회점검 엑셀 받기' and ie[0].get('actionLabel')=='이슈 엑셀 받기' and pe[0].get('category')=='patrol' and ie[0].get('category')=='issue'
print(('ok' if ok else 'bad')+f"|{len(pe)}|{len(ie)}|{pe[0].get('detailText','') if pe else ''}")
PY
)
check "15-5" "ok" "$(echo "$exp_chk" | cut -d'|' -f1)" "감사로그 patrol.export·issue.export (각 $(echo "$exp_chk" | cut -d'|' -f2)/$(echo "$exp_chk" | cut -d'|' -f3)건 · 상세 '$(echo "$exp_chk" | cut -d'|' -f4)')"

echo "=== [16] 첫 로그인 개인정보 수집·이용 동의 ==="
PJ="$WORK/privacy.jar"; rm -f "$PJ"
c_plogin=$(curl -s -o "$WORK/privacy_login.json" -w "%{http_code}" -c "$PJ" -H "Content-Type: application/json" \
  -d '{"id":"test.wife","pw":"Tss-wife-2026!","keep":false}' "$BASE/api/login")
pl_agreed=$(jget "$WORK/privacy_login.json" "d['user']['privacyAgreed']")
pl_at=$(jget "$WORK/privacy_login.json" "d['user']['privacyAgreedAt']")
check "16-1" "200|false|null" "$c_plogin|$pl_agreed|$pl_at" "첫 로그인 응답 user.privacyAgreed=false · privacyAgreedAt=null"

c_me_pr=$(curl -s -o "$WORK/privacy_me.json" -w "%{http_code}" -b "$PJ" "$BASE/api/me")
check "16-2" "200|false" "$c_me_pr|$(jget "$WORK/privacy_me.json" "d['user']['privacyAgreed']")" "GET /api/me 도 privacyAgreed=false"

c_pr_no=$(curl -s -o "$WORK/privacy_no.json" -w "%{http_code}" -b "$PJ" -H "Content-Type: application/json" \
  -d '{"agreed":false}' "$BASE/api/me/privacy-agree")
check "16-3" "400|NOT_AGREED" "$c_pr_no|$(jget "$WORK/privacy_no.json" "d.get('code','')")" "agreed=false 거부 400 NOT_AGREED"

c_pr_yes=$(curl -s -o "$WORK/privacy_yes.json" -w "%{http_code}" -b "$PJ" -H "Content-Type: application/json" \
  -d '{"agreed":true}' "$BASE/api/me/privacy-agree")
pr_agreed=$(jget "$WORK/privacy_yes.json" "d['user']['privacyAgreed']")
pr_at=$(jget "$WORK/privacy_yes.json" "d['user']['privacyAgreedAt']")
pr_at_ok=$(python3 -c "import sys,re; print('ok' if re.match(r'^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:', sys.argv[1] or '') else 'bad')" "$pr_at")
check "16-4" "200|true|ok" "$c_pr_yes|$pr_agreed|$pr_at_ok" "동의 저장 200 · privacyAgreed=true · 시각=${pr_at}"

c_me_after=$(curl -s -o "$WORK/privacy_me2.json" -w "%{http_code}" -b "$PJ" "$BASE/api/me")
check "16-5" "200|true" "$c_me_after|$(jget "$WORK/privacy_me2.json" "d['user']['privacyAgreed']")" "동의 후 GET /api/me privacyAgreed=true"

rm -f "$WORK/privacy2.jar"
c_plogin2=$(curl -s -o "$WORK/privacy_login2.json" -w "%{http_code}" -c "$WORK/privacy2.jar" -H "Content-Type: application/json" \
  -d '{"id":"test.wife","pw":"Tss-wife-2026!","keep":false}' "$BASE/api/login")
check "16-6" "200|true" "$c_plogin2|$(jget "$WORK/privacy_login2.json" "d['user']['privacyAgreed']")" "다시 로그인해도 동의 상태 유지(true)"

if [ -n "${AUDIT_DB:-}" ] && [ -f "$AUDIT_DB" ]; then
  pr_db=$(${NODE_BIN:-node} -e "const D=require('$HERE/../node_modules/better-sqlite3'); const db=new D(process.argv[1],{readonly:true});
const u=db.prepare(\"select privacy_agreed_at from users where login_id='test.wife'\").get();
const a=db.prepare(\"select count(*) n from audit_logs where action='auth.privacy_agree'\").get();
console.log((u && u.privacy_agreed_at ? 'set' : 'null')+'|'+a.n)" "$AUDIT_DB" 2>/dev/null || echo "|0")
  check "16-7" "set" "$(echo "$pr_db" | cut -d'|' -f1)" "DB users.privacy_agreed_at 저장 · audit_logs auth.privacy_agree $(echo "$pr_db" | cut -d'|' -f2)건"
else
  echo "SKIP | 16-7 | SQLite 임시 DB 없음 — PostgreSQL 모드는 test/pg-smoke.cjs 에서 같은 항목을 검증합니다"
fi

curl -s -o "$WORK/act_privacy.json" -b "$A" "$BASE/api/admin/activity?category=auth&limit=200"
pr_act=$(python3 - "$WORK/act_privacy.json" <<'PY'
import json,sys
d=json.load(open(sys.argv[1],encoding='utf-8'))
v=[l for l in d.get('logs',[]) if l.get('action')=='auth.privacy_agree']
labels=sorted({l.get('actionLabel') or '' for l in v})
print(('ok' if v and labels==['개인정보 동의'] else 'bad')+f"|{len(v)}|{(','.join(labels) or '-')}")
PY
)
check "16-8" "ok" "$(echo "$pr_act" | cut -d'|' -f1)" "활동 이력(auth)에 auth.privacy_agree $(echo "$pr_act" | cut -d'|' -f2)건 · 표시 '$(echo "$pr_act" | cut -d'|' -f3)'"

echo "=== [17] 운영·현장 기능 4종 — 전체 데이터 백업 · 공지 읽음 확인 · 구역별 교대 인수인계 · 오류·건의함 ==="
# 17-1 전체 데이터 백업 — 비로그인 401 · 일반 403 · 관리자 200 JSON 파일(hs2-portal-backup-YYYYMMDD.json)
c_bk_unauth=$(curl -s -o /dev/null -w "%{http_code}" "$BASE/api/admin/backup.json")
c_bk_user=$(curl -s -o "$WORK/bk_forbidden.json" -w "%{http_code}" -b "$B" "$BASE/api/admin/backup.json")
c_bk=$(curl -s -D "$WORK/bk.headers" -o "$WORK/backup.json" -w "%{http_code}" -b "$A" "$BASE/api/admin/backup.json")
bk_ct=$(grep -i '^content-type:' "$WORK/bk.headers" | tr -d '\r' | awk '{print $2}')
bk_fn=$(grep -i '^content-disposition:' "$WORK/bk.headers" | tr -d '\r' | grep -o 'hs2-portal-backup-[0-9]\{8\}\.json' | head -1)
check "17-1" "401|403|200|application/json;|yes" "$c_bk_unauth|$c_bk_user|$c_bk|$bk_ct|$( [ -n "$bk_fn" ] && echo yes || echo no )" "백업 API: 비로그인 401 · 일반 403 · 관리자 200 ${bk_fn:-없음} (${bk_ct:-?})"

# 17-2 백업 JSON 구조·건수 일치·민감 비밀정보 미포함
bk_chk=$(python3 - "$WORK/backup.json" <<'PY'
import json,sys
raw=open(sys.argv[1],encoding='utf-8').read()
d=json.loads(raw)
m=d.get('meta',{}); c=m.get('counts',{})
keys=('notices','noticeReads','patrolInspections','issues','liveComments','handovers','feedbacks','tbmSessions','tbmInvites','accounts')
sections_ok=all(isinstance(d.get(k),list) for k in keys) and isinstance(m.get('generatedAt'),str) and m.get('generatedBy',{}).get('loginId')=='kim.dh' and m.get('format')=='hs2-portal-backup'
counts_ok=all(c.get(k)==len(d.get(k,[])) for k in keys) and c.get('accounts',0)>=7 and c.get('notices',0)>=10
leak=any(x in raw for x in ('password_hash','$2b$','$2a$','$2y$','gp_sid','failed_attempts','locked_until','session_token'))
accts=d.get('accounts') or [{}]
acct_keys=set(accts[0].keys())
acct_ok=('passwordHash' not in acct_keys) and ('hash' not in acct_keys) and ('loginId' in acct_keys) and ('sabun' in acct_keys) and all(('token' not in k.lower()) for k in acct_keys)
print('|'.join('ok' if x else 'bad' for x in (sections_ok,counts_ok,not leak,acct_ok)) + f"|{c.get('notices')}|{c.get('accounts')}|{c.get('handovers')}|{c.get('feedbacks')}")
PY
)
check "17-2" "ok|ok|ok|ok" "$(echo "$bk_chk" | cut -d'|' -f1-4)" "백업 JSON: 공지·읽음·순회점검·이슈·실시간톡·인수인계·건의함·계정 목록 · 건수 일치 · 비번해시/세션토큰 미포함 (공지=$(echo "$bk_chk" | cut -d'|' -f5) 계정=$(echo "$bk_chk" | cut -d'|' -f6))"

# 17-3 백업 감사로그(admin.backup = '전체 데이터 백업')
curl -s -b "$A" "$BASE/api/admin/activity?category=admin&limit=200" -o "$WORK/act_backup.json"
bk_act=$(python3 - "$WORK/act_backup.json" <<'PY'
import json,sys
d=json.load(open(sys.argv[1],encoding='utf-8'))
v=[l for l in d.get('logs',[]) if l.get('action')=='admin.backup']
print(('ok' if v else 'no') + f"|{len(v)}|{(v[0].get('actionLabel') if v else '')}|{(v[0].get('target') if v else '')}")
PY
)
check "17-3" "ok|1|전체 데이터 백업" "$(echo "$bk_act" | cut -d'|' -f1-3)" "감사로그 admin.backup 기록 · 라벨 '전체 데이터 백업' · 대상 $(echo "$bk_act" | cut -d'|' -f4)"

# 17-4 공지 읽음 — 상세 진입 시 POST /api/notices/:id/read (처음 1회 기록, 재열람은 시각 유지)
c_nr_unauth=$(curl -s -o /dev/null -w "%{http_code}" -X POST -H "Content-Type: application/json" "$BASE/api/notices/n01/read")
c_nr_b=$(curl -s -o "$WORK/nr_b.json" -w "%{http_code}" -b "$B" -H "Content-Type: application/json" -d '{}' "$BASE/api/notices/n01/read")
nr_first=$(jget "$WORK/nr_b.json" "d.get('firstRead')")
nr_count1=$(jget "$WORK/nr_b.json" "d.get('readCount')")
nr_total=$(jget "$WORK/nr_b.json" "d.get('total')")
c_nr_b2=$(curl -s -o "$WORK/nr_b2.json" -w "%{http_code}" -b "$B" -H "Content-Type: application/json" -d '{}' "$BASE/api/notices/n01/read")
nr_count2=$(jget "$WORK/nr_b2.json" "d.get('readCount')")
check "17-4" "401|200|true|1|200|false|1" "$c_nr_unauth|$c_nr_b|$nr_first|$nr_count1|$c_nr_b2|$(jget "$WORK/nr_b2.json" "d.get('firstRead')")|$nr_count2" "공지 읽음 기록: 비로그인 401 · 첫 열람 firstRead=true/readCount=1 · 재열람 firstRead=false/그대로 1 (전체 ${nr_total}명)"

# 17-5 /api/bootstrap 의 noticeStats 로 카드의 '읽음 N / 전체 M명' 내려줌
curl -s -b "$B" "$BASE/api/bootstrap" -o "$WORK/boot_nr.json"
boot_nr=$(python3 - "$WORK/boot_nr.json" "$nr_total" <<'PY'
import json,sys
d=json.load(open(sys.argv[1],encoding='utf-8'))
st=(d.get('noticeStats') or {}).get('n01') or {}
notices=[p['id'] for p in d.get('posts',[]) if p.get('kind')=='notice']
ok=bool(st) and st.get('read')==1 and st.get('total')==int(sys.argv[2]) and all(n in d.get('noticeStats',{}) for n in notices)
print(('ok' if ok else 'bad') + f"|{st.get('read')}|{st.get('total')}|{len(d.get('noticeStats',{}))}")
PY
)
check "17-5" "ok|1" "$(echo "$boot_nr" | cut -d'|' -f1-2)" "bootstrap noticeStats.n01 = 읽음 $(echo "$boot_nr" | cut -d'|' -f2) / 전체 $(echo "$boot_nr" | cut -d'|' -f3)명 · 공지 $(echo "$boot_nr" | cut -d'|' -f4)건 포함"

# 17-6 관리자 읽음 현황 — 읽은 인원 + 미열람자 명단, 일반 계정 403
c_rd_user=$(curl -s -o /dev/null -w "%{http_code}" -b "$B" "$BASE/api/notices/n01/reads")
c_rd=$(curl -s -o "$WORK/nr_reads.json" -w "%{http_code}" -b "$A" "$BASE/api/notices/n01/reads")
rd_chk=$(python3 - "$WORK/nr_reads.json" "$nr_total" <<'PY'
import json,sys
d=json.load(open(sys.argv[1],encoding='utf-8'))
rd=d.get('readers') or []; un=d.get('unread') or []
ok=(d.get('readCount')==1 and d.get('unreadCount')==int(sys.argv[2])-1 and len(rd)==1 and rd[0].get('loginId')=='ms.song' and isinstance(rd[0].get('readLabel'),str) and any(u.get('loginId')=='kim.dh' for u in un) and d.get('notice',{}).get('id')=='n01')
print(('ok' if ok else 'bad') + f"|{d.get('readCount')}|{d.get('unreadCount')}|{(rd[0].get('name') if rd else '')}")
PY
)
check "17-6" "403|200|ok" "$c_rd_user|$c_rd|$(echo "$rd_chk" | cut -d'|' -f1)" "읽음 현황: 일반 403 · 관리자 200 · 읽음 $(echo "$rd_chk" | cut -d'|' -f2)명($(echo "$rd_chk" | cut -d'|' -f4)) · 미열람 $(echo "$rd_chk" | cut -d'|' -f3)명(명단 포함)"

# 17-7 읽음 현황 CSV — 관리자 200 UTF-8 BOM, 일반 403
c_rc_user=$(curl -s -o /dev/null -w "%{http_code}" -b "$B" "$BASE/api/notices/n01/reads.csv")
c_rc=$(curl -s -D "$WORK/rc.headers" -o "$WORK/reads.csv" -w "%{http_code}" -b "$A" "$BASE/api/notices/n01/reads.csv")
rc_chk=$(python3 - "$WORK/reads.csv" "$nr_total" <<'PY'
import sys
b=open(sys.argv[1],'rb').read()
t=b.decode('utf-8')
lines=[x for x in t.replace('\ufeff','').split('\r\n') if x.strip()]
hdr=lines[0] if lines else ''
ok=(b.startswith(b'\xef\xbb\xbf') and hdr=='이름,사번,아이디,소속,근무조,읽음여부,읽은시각' and len(lines)==int(sys.argv[2])+1
    and any('ms.song' in l and l.split(',')[5]=='읽음' for l in lines[1:])
    and any(l.split(',')[5]=='미열람' for l in lines[1:]))
print(('ok' if ok else 'bad') + f"|{len(lines)-1}|{hdr}")
PY
)
check "17-7" "403|200|text/csv;" "$c_rc_user|$c_rc|$(grep -i '^content-type:' "$WORK/rc.headers" | tr -d '\r' | awk '{print $2}')" "읽음 CSV: 일반 403 · 관리자 200 · BOM·헤더·$(echo "$rc_chk" | cut -d'|' -f2)행(미열람+읽음)"

# 17-8 공지가 아닌 문서/없는 공지는 읽음 기록 거부
c_nr_shift=$(curl -s -o "$WORK/nr_shift.json" -w "%{http_code}" -b "$B" -H "Content-Type: application/json" -d '{}' "$BASE/api/notices/s01/read")
c_nr_none=$(curl -s -o /dev/null -w "%{http_code}" -b "$B" -H "Content-Type: application/json" -d '{}' "$BASE/api/notices/nope99/read")
check "17-8" "400|NOT_NOTICE|404" "$c_nr_shift|$(jget "$WORK/nr_shift.json" "d.get('code','')")|$c_nr_none" "공지가 아닌 글(s01)은 400 NOT_NOTICE · 없는 공지는 404"

# 17-9 구역별 교대 인수인계 — 작성 201 · 본인 확인 거부 · 다음 조 확인 200 · 중복 확인 unchanged
c_ho_unauth=$(curl -s -o /dev/null -w "%{http_code}" "$BASE/api/handovers")
c_ho=$(curl -s -o "$WORK/ho_create.json" -w "%{http_code}" -b "$B" -H "Content-Type: application/json" \
  -d '{"zone":"정문","shift":"주간","content":"[검증] 정문 방문객 차량 2대 사전 등록됨 · 후문 자동문 센서 점검 필요"}' "$BASE/api/handovers")
HOID=$(jget "$WORK/ho_create.json" "d['handover']['id']")
check "17-9" "401|201|정문|주간|false|false" "$c_ho_unauth|$c_ho|$(jget "$WORK/ho_create.json" "d['handover']['zone']")|$(jget "$WORK/ho_create.json" "d['handover']['shift']")|$(jget "$WORK/ho_create.json" "d['handover']['acked']")|$(jget "$WORK/ho_create.json" "d['handover']['canAck']")" "인수인계 작성(POST /api/handovers): 비로그인 401 · 일반 근무자 201 id=$HOID (본인 글 canAck=false)"

c_ho_self=$(curl -s -o "$WORK/ho_self.json" -w "%{http_code}" -b "$B" -X POST "$BASE/api/handovers/$HOID/ack")
check "17-10" "400|SELF_ACK" "$c_ho_self|$(jget "$WORK/ho_self.json" "d.get('code','')")" "작성자 본인 인계 확인 거부(400 SELF_ACK)"

curl -s -b "$A" "$BASE/api/handovers?limit=100" -o "$WORK/ho_list.json"
c_ho_list=$(python3 - "$WORK/ho_list.json" "$HOID" <<'PY'
import json,sys
d=json.load(open(sys.argv[1],encoding='utf-8'))
h=[x for x in d.get('handovers',[]) if str(x.get('id'))==sys.argv[2]]
print(('ok' if h and h[0].get('canAck') is True and h[0].get('mine') is False else 'bad') + f"|{len(d.get('handovers',[]))}|{','.join(d.get('zones',[])[:3])}")
PY
)
check "17-11" "200|ok" "$(curl -s -o /dev/null -w '%{http_code}' -b "$A" "$BASE/api/handovers")|$(echo "$c_ho_list" | cut -d'|' -f1)" "다음 조(관리자 A) 목록 조회: canAck=true · 구역 $(echo "$c_ho_list" | cut -d'|' -f3)"

c_ho_ack=$(curl -s -o "$WORK/ho_ack.json" -w "%{http_code}" -b "$A" -X POST "$BASE/api/handovers/$HOID/ack")
ho_ack_chk=$(python3 - "$WORK/ho_ack.json" <<'PY'
import json,sys
d=json.load(open(sys.argv[1],encoding='utf-8')); h=d.get('handover',{})
ok=(h.get('acked') is True and h.get('ackByName')=='김도현' and isinstance(h.get('ackAt'),str) and isinstance(h.get('ackLabel'),str) and h.get('canAck') is False)
print(('ok' if ok else 'bad') + f"|{h.get('ackByName')}|{h.get('ackLabel')}")
PY
)
check "17-12" "200|ok" "$c_ho_ack|$(echo "$ho_ack_chk" | cut -d'|' -f1)" "인계 확인(POST /api/handovers/:id/ack): 확인자 '$(echo "$ho_ack_chk" | cut -d'|' -f2)' · 확인시각 $(echo "$ho_ack_chk" | cut -d'|' -f3)"

c_ho_ack2=$(curl -s -o "$WORK/ho_ack2.json" -w "%{http_code}" -b "$B" -X POST "$BASE/api/handovers/$HOID/ack")
check "17-13" "200|true" "$c_ho_ack2|$(jget "$WORK/ho_ack2.json" "d.get('unchanged')")" "이미 확인된 인수인계 재확인 → 200 unchanged=true(중복 기록 없음)"

c_ho_badz=$(curl -s -o "$WORK/ho_badz.json" -w "%{http_code}" -b "$B" -H "Content-Type: application/json" -d '{"zone":"옥상","shift":"주간","content":"x"}' "$BASE/api/handovers")
c_ho_bads=$(curl -s -o "$WORK/ho_bads.json" -w "%{http_code}" -b "$B" -H "Content-Type: application/json" -d '{"zone":"정문","shift":"오전","content":"x"}' "$BASE/api/handovers")
c_ho_empty=$(curl -s -o "$WORK/ho_empty.json" -w "%{http_code}" -b "$B" -H "Content-Type: application/json" -d '{"zone":"정문","shift":"야간","content":"   "}' "$BASE/api/handovers")
c_ho_none=$(curl -s -o /dev/null -w "%{http_code}" -b "$A" -X POST "$BASE/api/handovers/999999/ack")
check "17-14" "400|BAD_ZONE|400|BAD_SHIFT|400|EMPTY_CONTENT|404" "$c_ho_badz|$(jget "$WORK/ho_badz.json" "d.get('code','')")|$c_ho_bads|$(jget "$WORK/ho_bads.json" "d.get('code','')")|$c_ho_empty|$(jget "$WORK/ho_empty.json" "d.get('code','')")|$c_ho_none" "인수인계 검증: 잘못된 구역/근무조/빈 내용 400 · 없는 번호 404"

# 17-15 포털 오류·건의함 — 직원 제출 201 · 관리자 목록/처리완료 PATCH · 일반 403
c_fb_unauth=$(curl -s -o /dev/null -w "%{http_code}" -H "Content-Type: application/json" -d '{"category":"오류","content":"x"}' "$BASE/api/feedback")
c_fb=$(curl -s -o "$WORK/fb_create.json" -w "%{http_code}" -b "$B" -H "Content-Type: application/json" \
  -d '{"category":"오류","content":"[검증] 순회점검 사진이 가끔 두 번 올라갑니다"}' "$BASE/api/feedback")
FBID=$(jget "$WORK/fb_create.json" "d['feedback']['id']")
check "17-15" "401|201|오류|open|접수|송민석" "$c_fb_unauth|$c_fb|$(jget "$WORK/fb_create.json" "d['feedback']['category']")|$(jget "$WORK/fb_create.json" "d['feedback']['status']")|$(jget "$WORK/fb_create.json" "d['feedback']['statusLabel']")|$(jget "$WORK/fb_create.json" "d['feedback']['userName']")" "건의 제출(POST /api/feedback): 비로그인 401 · 직원 201 id=$FBID (분류 오류 · status=open)"

c_fb_badc=$(curl -s -o "$WORK/fb_badc.json" -w "%{http_code}" -b "$B" -H "Content-Type: application/json" -d '{"category":"칭찬","content":"x"}' "$BASE/api/feedback")
c_fb_empty=$(curl -s -o "$WORK/fb_empty.json" -w "%{http_code}" -b "$B" -H "Content-Type: application/json" -d '{"category":"건의","content":" "}' "$BASE/api/feedback")
check "17-16" "400|BAD_CATEGORY|400|EMPTY_CONTENT" "$c_fb_badc|$(jget "$WORK/fb_badc.json" "d.get('code','')")|$c_fb_empty|$(jget "$WORK/fb_empty.json" "d.get('code','')")" "건의 검증: 분류(오류·건의) 외 400 · 빈 내용 400"

c_fb_user=$(curl -s -o /dev/null -w "%{http_code}" -b "$B" "$BASE/api/admin/feedbacks")
c_fb_list=$(curl -s -o "$WORK/fb_list.json" -w "%{http_code}" -b "$A" "$BASE/api/admin/feedbacks")
fb_list_chk=$(python3 - "$WORK/fb_list.json" "$FBID" <<'PY'
import json,sys
d=json.load(open(sys.argv[1],encoding='utf-8'))
v=[x for x in d.get('feedbacks',[]) if str(x.get('id'))==sys.argv[2]]
sm=d.get('summary',{})
ok=bool(v) and v[0].get('status')=='open' and v[0].get('content','').startswith('[검증]') and sm.get('open',0)>=1 and sm.get('total',0)>=1 and sm.get('done',0)>=0
print(('ok' if ok else 'bad') + f"|{sm.get('open')}|{sm.get('total')}")
PY
)
check "17-17" "403|200|ok" "$c_fb_user|$c_fb_list|$(echo "$fb_list_chk" | cut -d'|' -f1)" "관리자 건의 목록(GET /api/admin/feedbacks): 일반 403 · 관리자 200 (접수 $(echo "$fb_list_chk" | cut -d'|' -f2)건 / 전체 $(echo "$fb_list_chk" | cut -d'|' -f3)건)"

c_fb_user_patch=$(curl -s -o /dev/null -w "%{http_code}" -b "$B" -X PATCH -H "Content-Type: application/json" -d '{"status":"done"}' "$BASE/api/admin/feedbacks/$FBID")
c_fb_done=$(curl -s -o "$WORK/fb_done.json" -w "%{http_code}" -b "$A" -X PATCH -H "Content-Type: application/json" -d '{"status":"done"}' "$BASE/api/admin/feedbacks/$FBID")
fb_done_chk=$(python3 - "$WORK/fb_done.json" <<'PY'
import json,sys
f=json.load(open(sys.argv[1],encoding='utf-8')).get('feedback',{})
ok=(f.get('status')=='done' and f.get('statusLabel')=='처리완료' and isinstance(f.get('resolvedAt'),str) and isinstance(f.get('resolvedLabel'),str))
print(('ok' if ok else 'bad') + f"|{f.get('status')}|{f.get('resolvedLabel')}")
PY
)
check "17-18" "403|200|ok|done" "$c_fb_user_patch|$c_fb_done|$(echo "$fb_done_chk" | cut -d'|' -f1)|$(echo "$fb_done_chk" | cut -d'|' -f2)" "처리완료 전환(PATCH /api/admin/feedbacks/:id): 일반 403 · 관리자 200 · done ($(echo "$fb_done_chk" | cut -d'|' -f3))"

c_fb_done2=$(curl -s -o "$WORK/fb_done2.json" -w "%{http_code}" -b "$A" -X PATCH -H "Content-Type: application/json" -d '{"status":"done"}' "$BASE/api/admin/feedbacks/$FBID")
c_fb_badst=$(curl -s -o "$WORK/fb_badst.json" -w "%{http_code}" -b "$A" -X PATCH -H "Content-Type: application/json" -d '{"status":"nope"}' "$BASE/api/admin/feedbacks/$FBID")
c_fb_none=$(curl -s -o /dev/null -w "%{http_code}" -b "$A" -X PATCH -H "Content-Type: application/json" -d '{"status":"done"}' "$BASE/api/admin/feedbacks/999999")
check "17-19" "200|true|400|BAD_STATUS|404" "$c_fb_done2|$(jget "$WORK/fb_done2.json" "d.get('unchanged')")|$c_fb_badst|$(jget "$WORK/fb_badst.json" "d.get('code','')")|$c_fb_none" "건의 처리: 같은 상태 재요청 unchanged=true · 잘못된 상태 400 · 없는 번호 404"

# 17-20 활동 이력 — 새 행위 라벨·유형(인수인계/건의함/공지 읽음/전체 데이터 백업)
curl -s -b "$A" "$BASE/api/admin/activity?category=handover&limit=100" -o "$WORK/act_ho.json"
curl -s -b "$A" "$BASE/api/admin/activity?category=feedback&limit=100" -o "$WORK/act_fb.json"
curl -s -b "$A" "$BASE/api/admin/activity?category=post&limit=200" -o "$WORK/act_post.json"
act_new=$(python3 - "$WORK/act_ho.json" "$WORK/act_fb.json" "$WORK/act_post.json" <<'PY'
import json,sys
ho=json.load(open(sys.argv[1],encoding='utf-8')).get('logs',[])
fb=json.load(open(sys.argv[2],encoding='utf-8')).get('logs',[])
po=json.load(open(sys.argv[3],encoding='utf-8')).get('logs',[])
ho_ok=any(l.get('action')=='handover.create' and l.get('actionLabel')=='교대 인수인계 작성' for l in ho) and any(l.get('action')=='handover.ack' and l.get('actionLabel')=='교대 인수인계 확인' for l in ho)
fb_ok=any(l.get('action')=='feedback.create' and l.get('actionLabel')=='포털 오류·건의 접수' for l in fb) and any(l.get('action')=='feedback.status' and l.get('actionLabel')=='건의 처리 상태 변경' for l in fb)
po_ok=any(l.get('action')=='notice.read' and l.get('actionLabel')=='공지 읽음' for l in po)
print('|'.join('ok' if x else 'bad' for x in (ho_ok,fb_ok,po_ok)) + f"|{len(ho)}|{len(fb)}")
PY
)
check "17-20" "ok|ok|ok" "$(echo "$act_new" | cut -d'|' -f1-3)" "활동 이력 새 유형/라벨: 인수인계 $(echo "$act_new" | cut -d'|' -f4)건 · 건의함 $(echo "$act_new" | cut -d'|' -f5)건 · 공지 읽음(post 유형) 포함"

echo "=== [18] 모바일 TBM — 개설·초대·자필 서명·중복/비초대 403·마감·CSV BOM ==="
AUID=$(jget "$WORK/login_a.json" "d['user']['id']")
BUID=$(jget "$WORK/login_b.json" "d['user']['id']")
PHUID=$(jget "$WORK/live_login_test.phone.json" "d['user']['id']")
PNG_DATAURL='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='

# 18-1 TBM 목록 — 비로그인 401 · 일반/관리자 200 (최초에는 빈 목록)
c_tbm_unauth=$(curl -s -o /dev/null -w "%{http_code}" "$BASE/api/tbm")
c_tbm_b0=$(curl -s -o "$WORK/tbm_b0.json" -w "%{http_code}" -b "$B" "$BASE/api/tbm")
c_tbm_a0=$(curl -s -o "$WORK/tbm_a0.json" -w "%{http_code}" -b "$A" "$BASE/api/tbm")
tbm0=$(python3 - "$WORK/tbm_b0.json" "$WORK/tbm_a0.json" "$WORK/boot_nr.json" <<'PY'
import json,sys
b=json.load(open(sys.argv[1],encoding='utf-8')); a=json.load(open(sys.argv[2],encoding='utf-8'))
ok=(b.get('isAdmin') is False and b.get('items')==[] and b.get('pendingCount')==0 and a.get('isAdmin') is True and a.get('items')==[] and 'zones' in a)
print(('ok' if ok else 'bad') + f"|{len(b.get('items',[]))}|{len(a.get('items',[]))}")
PY
)
check "18-1" "401|200|200|ok" "$c_tbm_unauth|$c_tbm_b0|$c_tbm_a0|$(echo "$tbm0" | cut -d'|' -f1)" "TBM 목록(GET /api/tbm): 비로그인 401 · 일반 200(내 초대만) · 관리자 200(전체·isAdmin) · 최초 $(echo "$tbm0" | cut -d'|' -f2)/$(echo "$tbm0" | cut -d'|' -f3)건"

# 18-2 개설 권한 — 일반 계정 403 · 비로그인 401
c_tbm_post_unauth=$(curl -s -o /dev/null -w "%{http_code}" -H "Content-Type: application/json" -d '{"title":"x"}' "$BASE/api/tbm")
c_tbm_post_b=$(curl -s -o "$WORK/tbm_post_b.json" -w "%{http_code}" -b "$B" -H "Content-Type: application/json" -d '{"title":"x"}' "$BASE/api/tbm")
check "18-2" "401|403|FORBIDDEN" "$c_tbm_post_unauth|$c_tbm_post_b|$(jget "$WORK/tbm_post_b.json" "d.get('code','')")" "TBM 개설(POST /api/tbm): 비로그인 401 · 일반 계정 403 FORBIDDEN(관리자 전용)"

# 18-3 개설 입력 검증 — 제목·날짜·구역·내용·초대 대상
TBMBODY='{"title":"[검증] 검색대 근무 전 모바일 TBM","tbmDate":"2026-12-19","zone":"검색대","workContent":"정문·검색대 출입통제와 방문객 안내","hazards":"출입 차량과 보행자 동선 겹침","safetyMeasures":"유도선 안쪽 보행 · 2인 1조 순찰","inviteUserIds":['"$BUID"','"$PHUID"']}'
c_v_notitle=$(curl -s -o "$WORK/tbm_v_title.json" -w "%{http_code}" -b "$A" -H "Content-Type: application/json" -d '{"title":"  ","tbmDate":"2026-12-19","zone":"검색대","workContent":"a","hazards":"b","safetyMeasures":"c","inviteUserIds":[3]}' "$BASE/api/tbm")
c_v_baddate=$(curl -s -o "$WORK/tbm_v_date.json" -w "%{http_code}" -b "$A" -H "Content-Type: application/json" -d '{"title":"t","tbmDate":"2026/12/19","zone":"검색대","workContent":"a","hazards":"b","safetyMeasures":"c","inviteUserIds":[3]}' "$BASE/api/tbm")
c_v_badzone=$(curl -s -o "$WORK/tbm_v_zone.json" -w "%{http_code}" -b "$A" -H "Content-Type: application/json" -d '{"title":"t","tbmDate":"2026-12-19","zone":"옥상","workContent":"a","hazards":"b","safetyMeasures":"c","inviteUserIds":[3]}' "$BASE/api/tbm")
c_v_nowork=$(curl -s -o "$WORK/tbm_v_work.json" -w "%{http_code}" -b "$A" -H "Content-Type: application/json" -d '{"title":"t","tbmDate":"2026-12-19","zone":"검색대","hazards":"b","safetyMeasures":"c","inviteUserIds":[3]}' "$BASE/api/tbm")
c_v_nohaz=$(curl -s -o "$WORK/tbm_v_haz.json" -w "%{http_code}" -b "$A" -H "Content-Type: application/json" -d '{"title":"t","tbmDate":"2026-12-19","zone":"검색대","workContent":"a","safetyMeasures":"c","inviteUserIds":[3]}' "$BASE/api/tbm")
c_v_nosafe=$(curl -s -o "$WORK/tbm_v_safe.json" -w "%{http_code}" -b "$A" -H "Content-Type: application/json" -d '{"title":"t","tbmDate":"2026-12-19","zone":"검색대","workContent":"a","hazards":"b","inviteUserIds":[3]}' "$BASE/api/tbm")
c_v_noinv=$(curl -s -o "$WORK/tbm_v_inv.json" -w "%{http_code}" -b "$A" -H "Content-Type: application/json" -d '{"title":"t","tbmDate":"2026-12-19","zone":"검색대","workContent":"a","hazards":"b","safetyMeasures":"c","inviteUserIds":[]}' "$BASE/api/tbm")
c_v_badinv=$(curl -s -o "$WORK/tbm_v_inv2.json" -w "%{http_code}" -b "$A" -H "Content-Type: application/json" -d '{"title":"t","tbmDate":"2026-12-19","zone":"검색대","workContent":"a","hazards":"b","safetyMeasures":"c","inviteUserIds":[999999]}' "$BASE/api/tbm")
check "18-3" "400|EMPTY_TITLE|400|BAD_DATE|400|BAD_ZONE|400|EMPTY_WORK_CONTENT|400|EMPTY_HAZARDS|400|EMPTY_SAFETY_MEASURES|400|EMPTY_INVITEES|400|INVALID_INVITEE" "$c_v_notitle|$(jget "$WORK/tbm_v_title.json" "d.get('code','')")|$c_v_baddate|$(jget "$WORK/tbm_v_date.json" "d.get('code','')")|$c_v_badzone|$(jget "$WORK/tbm_v_zone.json" "d.get('code','')")|$c_v_nowork|$(jget "$WORK/tbm_v_work.json" "d.get('code','')")|$c_v_nohaz|$(jget "$WORK/tbm_v_haz.json" "d.get('code','')")|$c_v_nosafe|$(jget "$WORK/tbm_v_safe.json" "d.get('code','')")|$c_v_noinv|$(jget "$WORK/tbm_v_inv.json" "d.get('code','')")|$c_v_badinv|$(jget "$WORK/tbm_v_inv2.json" "d.get('code','')")" "TBM 개설 검증: 제목·날짜·구역·작업내용·위험요인·안전대책·초대 대상 누락/오류 → 400 (활성 계정 아닌 초대 400 INVALID_INVITEE)"

# 18-4 정상 개설 201 — 초대 2명(ms.song · test.phone), 진행률 0/2, 감사로그 tbm.create
c_tbm_new=$(curl -s -o "$WORK/tbm_new.json" -w "%{http_code}" -b "$A" -H "Content-Type: application/json" -d "$TBMBODY" "$BASE/api/tbm")
TBMID=$(jget "$WORK/tbm_new.json" "d['tbm']['id']")
tbm_new_chk=$(python3 - "$WORK/tbm_new.json" "$BUID" "$PHUID" <<'PY'
import json,sys
d=json.load(open(sys.argv[1],encoding='utf-8')); t=d.get('tbm',{}); p=d.get('progress',{}); inv=d.get('invites',[])
ids=sorted(str(i.get('userId')) for i in inv)
ok=(d.get('isAdmin') is True and t.get('title')=='[검증] 검색대 근무 전 모바일 TBM' and t.get('tbmDate')=='2026-12-19' and t.get('zone')=='검색대' and t.get('status')=='open' and t.get('statusLabel')=='진행 중' and p.get('total')==2 and p.get('signed')==0 and p.get('unsigned')==2 and ids==sorted([sys.argv[2],sys.argv[3]]) and all(i.get('signed') is False and i.get('signatureData') is None for i in inv))
print(('ok' if ok else 'bad') + f"|{p.get('total')}|{p.get('signed')}|{len(inv)}")
PY
)
check "18-4" "201|ok" "$c_tbm_new|$(echo "$tbm_new_chk" | cut -d'|' -f1)" "TBM 개설 201 id=$TBMID — 초대 $(echo "$tbm_new_chk" | cut -d'|' -f4)명 · 서명 $(echo "$tbm_new_chk" | cut -d'|' -f3)/$(echo "$tbm_new_chk" | cut -d'|' -f2)명 · status=open"

# 18-5 상세 — 초대 근무자 200(본인 정보만) · 비초대 403 · 관리자 200(초대자 전원·진행률) · 없는 번호 404
c_tbm_d_b=$(curl -s -o "$WORK/tbm_d_b.json" -w "%{http_code}" -b "$B" "$BASE/api/tbm/$TBMID")
c_tbm_d_nc=$(curl -s -o "$WORK/tbm_d_nc.json" -w "%{http_code}" -b "$NC" "$BASE/api/tbm/$TBMID")
c_tbm_d_a=$(curl -s -o "$WORK/tbm_d_a.json" -w "%{http_code}" -b "$A" "$BASE/api/tbm/$TBMID")
c_tbm_d_none=$(curl -s -o /dev/null -w "%{http_code}" -b "$A" "$BASE/api/tbm/999999")
tbm_d_chk=$(python3 - "$WORK/tbm_d_b.json" "$WORK/tbm_d_a.json" <<'PY'
import json,sys
b=json.load(open(sys.argv[1],encoding='utf-8')); a=json.load(open(sys.argv[2],encoding='utf-8'))
inv=b.get('invite',{})
ok_b=(b.get('isAdmin') is False and inv.get('loginId')=='ms.song' and inv.get('signed') is False and b.get('canSign') is True and 'invites' not in b and 'progress' not in b)
p=a.get('progress',{}); invs=a.get('invites',[])
ok_a=(a.get('isAdmin') is True and p.get('total')==2 and p.get('signed')==0 and len(invs)==2 and all(i.get('signatureData') is None for i in invs))
print('|'.join('ok' if x else 'bad' for x in (ok_b,ok_a)))
PY
)
check "18-5" "200|403|FORBIDDEN|200|404|ok|ok" "$c_tbm_d_b|$c_tbm_d_nc|$(jget "$WORK/tbm_d_nc.json" "d.get('code','')")|$c_tbm_d_a|$c_tbm_d_none|$(echo "$tbm_d_chk" | cut -d'|' -f1)|$(echo "$tbm_d_chk" | cut -d'|' -f2)" "TBM 상세: 초대 근무자 200(본인 초대 정보만·canSign) · 비초대 403 · 관리자 200(초대자 2명·진행률) · 없는 번호 404"

# 18-6 서명 검증 — 비초대 403 · 빈 값/형식/PNG 아님 400
c_s_nc=$(curl -s -o "$WORK/tbm_s_nc.json" -w "%{http_code}" -b "$NC" -H "Content-Type: application/json" -d "{\"signatureData\":\"$PNG_DATAURL\"}" "$BASE/api/tbm/$TBMID/sign")
c_s_empty=$(curl -s -o "$WORK/tbm_s_empty.json" -w "%{http_code}" -b "$B" -H "Content-Type: application/json" -d '{"signatureData":"  "}' "$BASE/api/tbm/$TBMID/sign")
c_s_badfmt=$(curl -s -o "$WORK/tbm_s_badfmt.json" -w "%{http_code}" -b "$B" -H "Content-Type: application/json" -d '{"signatureData":"notadata"}' "$BASE/api/tbm/$TBMID/sign")
c_s_notpng=$(curl -s -o "$WORK/tbm_s_notpng.json" -w "%{http_code}" -b "$B" -H "Content-Type: application/json" -d '{"signatureData":"data:image/png;base64,aGVsbG8gd29ybGQ="}' "$BASE/api/tbm/$TBMID/sign")
c_s_none=$(curl -s -o /dev/null -w "%{http_code}" -b "$B" -H "Content-Type: application/json" -d "{\"signatureData\":\"$PNG_DATAURL\"}" "$BASE/api/tbm/999999/sign")
check "18-6" "403|FORBIDDEN|400|EMPTY_SIGNATURE|400|BAD_SIGNATURE|400|BAD_SIGNATURE|404" "$c_s_nc|$(jget "$WORK/tbm_s_nc.json" "d.get('code','')")|$c_s_empty|$(jget "$WORK/tbm_s_empty.json" "d.get('code','')")|$c_s_badfmt|$(jget "$WORK/tbm_s_badfmt.json" "d.get('code','')")|$c_s_notpng|$(jget "$WORK/tbm_s_notpng.json" "d.get('code','')")|$c_s_none" "서명(SIGN) 검증: 비초대 403 · 빈 서명 400 EMPTY_SIGNATURE · 형식 오류 400 BAD_SIGNATURE · PNG 매직 아님 400 BAD_SIGNATURE · 없는 번호 404"

# 18-7 초대 근무자(ms.song) 자필 서명 201 — 서명 시각·진행률 1/2
c_s_ok=$(curl -s -o "$WORK/tbm_s_ok.json" -w "%{http_code}" -b "$B" -H "Content-Type: application/json" -d "{\"signatureData\":\"$PNG_DATAURL\"}" "$BASE/api/tbm/$TBMID/sign")
tbm_s_chk=$(python3 - "$WORK/tbm_s_ok.json" <<'PY'
import json,sys
d=json.load(open(sys.argv[1],encoding='utf-8')); i=d.get('invite',{}); p=d.get('progress',{})
ok=(i.get('signed') is True and isinstance(i.get('signedLabel'),str) and (i.get('signatureData') or '').startswith('data:image/png;base64,') and p.get('signed')==1 and p.get('total')==2 and p.get('unsigned')==1)
print(('ok' if ok else 'bad') + f"|{i.get('signedLabel')}|{p.get('signed')}/{p.get('total')}")
PY
)
check "18-7" "201|ok" "$c_s_ok|$(echo "$tbm_s_chk" | cut -d'|' -f1)" "자필 서명 201 — 서명시각 $(echo "$tbm_s_chk" | cut -d'|' -f2) · 진행률 $(echo "$tbm_s_chk" | cut -d'|' -f3)"

# 18-8 중복 서명 400 ALREADY_SIGNED · 관리자 상세에서 서명 이미지·미서명자 확인
c_s_dup=$(curl -s -o "$WORK/tbm_s_dup.json" -w "%{http_code}" -b "$B" -H "Content-Type: application/json" -d "{\"signatureData\":\"$PNG_DATAURL\"}" "$BASE/api/tbm/$TBMID/sign")
curl -s -b "$A" "$BASE/api/tbm/$TBMID" -o "$WORK/tbm_d_a2.json"
tbm_d_a2=$(python3 - "$WORK/tbm_d_a2.json" "$B" <<'PY'
import json,sys
d=json.load(open(sys.argv[1],encoding='utf-8')); inv=d.get('invites',[])
s=[i for i in inv if i.get('signed')]; u=[i for i in inv if not i.get('signed')]
ok=(len(s)==1 and s[0].get('loginId')=='ms.song' and (s[0].get('signatureData') or '').startswith('data:image/png;base64,') and isinstance(s[0].get('signedLabel'),str) and len(u)==1 and u[0].get('loginId')=='test.phone' and inv[0].get('signed') is False)
print(('ok' if ok else 'bad') + f"|{len(s)}|{len(u)}|{(u[0].get('name') if u else '')}")
PY
)
check "18-8" "400|ALREADY_SIGNED|ok" "$c_s_dup|$(jget "$WORK/tbm_s_dup.json" "d.get('code','')")|$(echo "$tbm_d_a2" | cut -d'|' -f1)" "중복 서명 400 ALREADY_SIGNED · 관리자 상세: 서명 $(echo "$tbm_d_a2" | cut -d'|' -f2)명(자필 이미지 포함) · 미서명 $(echo "$tbm_d_a2" | cut -d'|' -f3)명($(echo "$tbm_d_a2" | cut -d'|' -f4))"

# 18-9 내 서명 대기 — 서명한 B 는 0건·mySigned, 서명 전 test.phone 은 1건·bootstrap.tbmPending=1
curl -s -b "$B" "$BASE/api/tbm" -o "$WORK/tbm_b1.json"
curl -s -b "$NA" "$BASE/api/tbm" -o "$WORK/tbm_na1.json"
curl -s -b "$NA" "$BASE/api/bootstrap" -o "$WORK/boot_na1.json"
tbm_pending=$(python3 - "$WORK/tbm_b1.json" "$WORK/tbm_na1.json" "$WORK/boot_na1.json" <<'PY'
import json,sys
b=json.load(open(sys.argv[1],encoding='utf-8')); na=json.load(open(sys.argv[2],encoding='utf-8')); boot=json.load(open(sys.argv[3],encoding='utf-8'))
bi=b.get('items',[{}])[0]; ni=na.get('items',[{}])[0]
ok_b=(b.get('pendingCount')==0 and bi.get('mySigned') is True and bi.get('canSign') is False and isinstance(bi.get('mySignedLabel'),str))
ok_na=(na.get('pendingCount')==1 and ni.get('pending') is True and ni.get('canSign') is True and ni.get('mySigned') is False and boot.get('tbmPending')==1)
print('|'.join('ok' if x else 'bad' for x in (ok_b,ok_na)) + f"|{na.get('pendingCount')}|{boot.get('tbmPending')}")
PY
)
check "18-9" "ok|ok" "$(echo "$tbm_pending" | cut -d'|' -f1-2)" "목록 내 서명 상태: 서명 완료자 pendingCount=0 · 미서명자 pendingCount=$(echo "$tbm_pending" | cut -d'|' -f3) · bootstrap.tbmPending=$(echo "$tbm_pending" | cut -d'|' -f4)"

# 18-10 마감 ↔ 다시 열기 — 일반 403 · 잘못된 상태 400 · 같은 상태 unchanged · 마감 후 서명 400 TBM_CLOSED
c_st_b=$(curl -s -o "$WORK/tbm_st_b.json" -w "%{http_code}" -b "$B" -X PATCH -H "Content-Type: application/json" -d '{"status":"closed"}' "$BASE/api/tbm/$TBMID/status")
c_st_bad=$(curl -s -o "$WORK/tbm_st_bad.json" -w "%{http_code}" -b "$A" -X PATCH -H "Content-Type: application/json" -d '{"status":"nope"}' "$BASE/api/tbm/$TBMID/status")
c_st_same=$(curl -s -o "$WORK/tbm_st_same.json" -w "%{http_code}" -b "$A" -X PATCH -H "Content-Type: application/json" -d '{"status":"open"}' "$BASE/api/tbm/$TBMID/status")
c_st_close=$(curl -s -o "$WORK/tbm_st_close.json" -w "%{http_code}" -b "$A" -X PATCH -H "Content-Type: application/json" -d '{"status":"closed"}' "$BASE/api/tbm/$TBMID/status")
c_s_closed=$(curl -s -o "$WORK/tbm_s_closed.json" -w "%{http_code}" -b "$NA" -H "Content-Type: application/json" -d "{\"signatureData\":\"$PNG_DATAURL\"}" "$BASE/api/tbm/$TBMID/sign")
c_st_open=$(curl -s -o "$WORK/tbm_st_open.json" -w "%{http_code}" -b "$A" -X PATCH -H "Content-Type: application/json" -d '{"status":"open"}' "$BASE/api/tbm/$TBMID/status")
check "18-10" "403|FORBIDDEN|400|BAD_STATUS|200|true|200|closed|400|TBM_CLOSED|200|open" "$c_st_b|$(jget "$WORK/tbm_st_b.json" "d.get('code','')")|$c_st_bad|$(jget "$WORK/tbm_st_bad.json" "d.get('code','')")|$c_st_same|$(jget "$WORK/tbm_st_same.json" "d.get('unchanged')")|$c_st_close|$(jget "$WORK/tbm_st_close.json" "d['tbm']['status']")|$c_s_closed|$(jget "$WORK/tbm_s_closed.json" "d.get('code','')")|$c_st_open|$(jget "$WORK/tbm_st_open.json" "d['tbm']['status']")" "TBM 마감(PATCH /api/tbm/:id/status): 일반 403 · 잘못된 상태 400 · 같은 상태 unchanged=true · 마감 후 미서명자 서명 400 TBM_CLOSED · 다시 열기 200"

# 18-11 서명부 CSV — 일반 403 · 관리자 200 UTF-8 BOM · 헤더·2행(서명 완료/미서명)
c_csv_b=$(curl -s -o /dev/null -w "%{http_code}" -b "$B" "$BASE/api/tbm/$TBMID/export.csv")
c_csv=$(curl -s -D "$WORK/tbm_csv.headers" -o "$WORK/tbm.csv" -w "%{http_code}" -b "$A" "$BASE/api/tbm/$TBMID/export.csv")
tbm_csv=$(python3 - "$WORK/tbm.csv" <<'PY'
import sys
b=open(sys.argv[1],'rb').read(); t=b.decode('utf-8')
lines=[x for x in t.replace('\ufeff','').split('\r\n') if x.strip()]
hdr=lines[0] if lines else ''
want='번호,구분,TBM제목,TBM일자,구역,이름,사번,아이디,소속,파트,근무조,서명여부,서명시각'
ok=(b.startswith(b'\xef\xbb\xbf') and hdr==want and len(lines)==3 and any('ms.song' in l and ',초대 직원,' in l and ',서명 완료,' in l for l in lines[1:]) and any('test.phone' in l and ',미서명,' in l for l in lines[1:]))
print(('ok' if ok else 'bad') + f"|{len(lines)-1}|{hdr[:24]}")
PY
)
tbm_csv_fn=$(grep -i '^content-disposition:' "$WORK/tbm_csv.headers" | tr -d '\r' | grep -o "hs2-tbm-$TBMID-signatures\.csv" | head -1)
check "18-11" "403|200|text/csv;|ok|yes" "$c_csv_b|$c_csv|$(grep -i '^content-type:' "$WORK/tbm_csv.headers" | tr -d '\r' | awk '{print $2}')|$(echo "$tbm_csv" | cut -d'|' -f1)|$( [ -n "$tbm_csv_fn" ] && echo yes || echo no )" "TBM 서명부 CSV: 일반 403 · 관리자 200 · BOM·헤더 일치·$(echo "$tbm_csv" | cut -d'|' -f2)행(서명 완료 1·미서명 1) · 파일명 ${tbm_csv_fn:-없음}"

# 18-12 초대 대상자 후보(GET /api/tbm/invitees) — 관리자 200 활성 계정 목록·소속/근무조 필터 · 일반 403
c_inv_b=$(curl -s -o /dev/null -w "%{http_code}" -b "$B" "$BASE/api/tbm/invitees")
c_inv=$(curl -s -o "$WORK/tbm_inv.json" -w "%{http_code}" -b "$A" "$BASE/api/tbm/invitees")
tbm_inv=$(python3 - "$WORK/tbm_inv.json" <<'PY'
import json,sys
d=json.load(open(sys.argv[1],encoding='utf-8')); us=d.get('users',[])
leak=any('password_hash' in u or 'passwordHash' in u for u in us)
have=all(any(u.get('loginId')==lid for u in us) for lid in ('ms.song','test.phone','kim.dh'))
ok=(d.get('ok') is True and len(us)>=7 and have and not leak and '관리' in d.get('teams',[]) and '기흥2팀' in d.get('teams',[]) and '교대-B' in d.get('shifts',[]) and 'zones' in d and all(isinstance(u.get('id'),int) for u in us))
print(('ok' if ok else 'bad') + f"|{len(us)}|{len(d.get('teams',[]))}|{len(d.get('shifts',[]))}")
PY
)
check "18-12" "403|200|ok" "$c_inv_b|$c_inv|$(echo "$tbm_inv" | cut -d'|' -f1)" "초대 후보(GET /api/tbm/invitees): 일반 403 · 관리자 200 활성 $(echo "$tbm_inv" | cut -d'|' -f2)명 · 소속 $(echo "$tbm_inv" | cut -d'|' -f3)종 · 근무조 $(echo "$tbm_inv" | cut -d'|' -f4)종 · 비번해시 미노출"

# 18-13 전체 백업에 tbmSessions·tbmInvites(서명 이미지 포함) + 활동 이력 TBM 유형/라벨
curl -s -b "$A" "$BASE/api/admin/backup.json" -o "$WORK/backup_tbm.json"
bk_tbm=$(python3 - "$WORK/backup_tbm.json" "$TBMID" <<'PY'
import json,sys
raw=open(sys.argv[1],encoding='utf-8').read(); d=json.loads(raw); c=d.get('meta',{}).get('counts',{})
ts=d.get('tbmSessions') or []; ti=d.get('tbmInvites') or []
me=[x for x in ts if str(x.get('id'))==sys.argv[2]]
signed=[x for x in ti if x.get('signedAt')]
ok=(len(me)==1 and c.get('tbmSessions',0)==len(ts) and c.get('tbmInvites',0)==len(ti) and len(ti)>=2 and any((x.get('signatureData') or '').startswith('data:image/png;base64,') for x in signed) and d.get('meta',{}).get('signaturesIncluded') is True and 'password_hash' not in raw)
print(('ok' if ok else 'bad') + f"|{c.get('tbmSessions')}|{c.get('tbmInvites')}")
PY
)
check "18-13" "ok" "$(echo "$bk_tbm" | cut -d'|' -f1)" "전체 백업 JSON에 TBM 포함: tbmSessions $(echo "$bk_tbm" | cut -d'|' -f2)건 · tbmInvites $(echo "$bk_tbm" | cut -d'|' -f3)건(자필 서명 이미지 포함·건수 일치·비번해시 없음)"

curl -s -b "$A" "$BASE/api/admin/activity?category=tbm&limit=200" -o "$WORK/act_tbm.json"
act_tbm=$(python3 - "$WORK/act_tbm.json" "$TBMID" <<'PY'
import json,sys
d=json.load(open(sys.argv[1],encoding='utf-8')); logs=d.get('logs',[])
cats={c.get('key'):c.get('label') for c in d.get('categories',[])}
want={'tbm.create':'모바일 TBM 개설','tbm.sign':'TBM 자필 서명','tbm.status':'TBM 마감 상태 변경','tbm.export':'TBM 서명부 엑셀'}
got={l.get('action'):l for l in logs if l.get('category')=='tbm'}
ok=all(a in got and got[a].get('actionLabel')==lab for a,lab in want.items()) and cats.get('tbm')=='모바일 TBM' and all(l.get('targetLabel')==f"TBM #{sys.argv[2]}" for l in got.values())
print(('ok' if ok else 'bad') + f"|{len(logs)}|{cats.get('tbm')}")
PY
)
check "18-14" "ok" "$(echo "$act_tbm" | cut -d'|' -f1)" "활동 이력 TBM 유형(category=tbm · '$(echo "$act_tbm" | cut -d'|' -f3)'): $(echo "$act_tbm" | cut -d'|' -f2)건 — tbm.create/tbm.sign/tbm.status/tbm.export 라벨·대상(TBM #id) 확인"

# 18-15 관리자 목록 — 초대 2·서명 1·내 미서명 여부(관리자는 초대받지 않음 → pending 제외)
curl -s -b "$A" "$BASE/api/tbm" -o "$WORK/tbm_a1.json"
tbm_a1=$(python3 - "$WORK/tbm_a1.json" "$TBMID" <<'PY'
import json,sys
d=json.load(open(sys.argv[1],encoding='utf-8')); it=[x for x in d.get('items',[]) if str(x.get('id'))==sys.argv[2]][0]
ok=(d.get('isAdmin') is True and it.get('inviteCount')==2 and it.get('signedCount')==1 and it.get('unsignedCount')==1 and it.get('pct')==50 and it.get('myInvited') is False and it.get('pending') is False and d.get('pendingCount')==0)
print(('ok' if ok else 'bad') + f"|{it.get('signedCount')}/{it.get('inviteCount')}|{it.get('pct')}")
PY
)
check "18-15" "ok" "$(echo "$tbm_a1" | cut -d'|' -f1)" "관리자 TBM 목록: 초대 $(echo "$tbm_a1" | cut -d'|' -f2)·$(echo "$tbm_a1" | cut -d'|' -f3)% · 비초대 관리자 pending 제외"

# ===== v23: TBM 공유 코드 · QR SVG · 비로그인 현장 서명 =====
# 18-16 상세의 공유 코드·외부 서명 허용 + QR SVG(관리자 200 · 비로그인 401)
curl -s -b "$A" "$BASE/api/tbm/$TBMID" -o "$WORK/tbm_detail_v23.json"
c_qr_unauth=$(curl -s -o /dev/null -w "%{http_code}" "$BASE/api/tbm/$TBMID/qr.svg")
c_qr=$(curl -s -D "$WORK/tbm_qr.headers" -o "$WORK/tbm_qr.svg" -w "%{http_code}" -b "$A" "$BASE/api/tbm/$TBMID/qr.svg?size=260")
SHARE_CODE=$(jget "$WORK/tbm_detail_v23.json" "d['tbm']['shareCode']")
tbm_v23=$(python3 - "$WORK/tbm_detail_v23.json" "$WORK/tbm_qr.svg" "$WORK/tbm_qr.headers" "$SHARE_CODE" <<'PY'
import json,sys,re
d=json.load(open(sys.argv[1],encoding='utf-8')); t=d.get('tbm',{})
svg=open(sys.argv[2],encoding='utf-8').read(); hdr=open(sys.argv[3],encoding='utf-8').read().lower()
code=sys.argv[4]
ok=(bool(re.fullmatch(r'[A-Z0-9]{8}', code)) and t.get('allowGuestSign') is True and d.get('guestSignatures')==[] and 'image/svg+xml' in hdr and svg.startswith('<svg') and '<path' in svg and 'viewBox' in svg and 'http' not in svg.split('aria-label')[0].split('xmlns="http://www.w3.org/2000/svg"')[1][:20])
print(('ok' if ok else 'bad') + f"|{code}|{len(svg)}")
PY
)
check "18-16" "401|200|ok" "$c_qr_unauth|$c_qr|$(echo "$tbm_v23" | cut -d'|' -f1)" "TBM 공유 코드·QR SVG: 코드 $(echo "$tbm_v23" | cut -d'|' -f2)(8자리 영숫자) · 비로그인 401 · 관리자 200 image/svg+xml ($(echo "$tbm_v23" | cut -d'|' -f3)B · 오프라인 SVG · allowGuestSign 기본 켜짐)"

# 18-17 공개 조회 GET /api/tbm/public/:code — 로그인 없이 200 · 초대자 명단/개설자 개인정보 미노출 · 없는 코드 404
curl -s -o "$WORK/tbm_pub.json" -w "%{http_code}" "$BASE/api/tbm/public/$SHARE_CODE" > "$WORK/tbm_pub.code"
curl -s -o "$WORK/tbm_pub_lower.json" -w "%{http_code}" "$BASE/api/tbm/public/$(echo "$SHARE_CODE" | tr 'A-Z' 'a-z')" > "$WORK/tbm_pub_lower.code"
c_pub_none=$(curl -s -o "$WORK/tbm_pub_none.json" -w "%{http_code}" "$BASE/api/tbm/public/ZZZZ9999")
tbm_pub=$(python3 - "$WORK/tbm_pub.json" "$WORK/tbm_pub.code" "$WORK/tbm_pub_lower.code" <<'PY'
import json,sys
raw=open(sys.argv[1],encoding='utf-8').read(); d=json.loads(raw); t=d.get('tbm',{})
c1=open(sys.argv[2]).read().strip(); c2=open(sys.argv[3]).read().strip()
leak=any(k in raw for k in ('ms.song','test.phone','김도현','createdByName','invites','loginId','sabun','kim.dh'))
ok=(c1=='200' and c2=='200' and d.get('ok') is True and t.get('title')=='[검증] 검색대 근무 전 모바일 TBM' and t.get('zone')=='검색대' and t.get('status')=='open' and t.get('closed') is False and t.get('workContent') and t.get('hazards') and t.get('safetyMeasures') and d.get('guestSignCount')==0 and not leak)
print(('ok' if ok else 'bad') + f"|{len(list(t.keys()))}|{d.get('guestSignCount')}")
PY
)
check "18-17" "200|200|404|NOT_FOUND|ok" "$(cat "$WORK/tbm_pub.code")|$(cat "$WORK/tbm_pub_lower.code")|$c_pub_none|$(jget "$WORK/tbm_pub_none.json" "d.get('code','')")|$(echo "$tbm_pub" | cut -d'|' -f1)" "비로그인 공개 조회(GET /api/tbm/public/:code): 200 · 소문자 코드도 200 · 없는 코드 404 NOT_FOUND · 제목/일자/구역/작업내용/위험요인/안전대책/상태만($(echo "$tbm_pub" | cut -d'|' -f2)필드) · 초대자·개설자 정보 없음"

# 18-18 공개 서명 검증 — 필수값 누락 400 · 서명 형식 오류 400 · 정상 201 · 중복 400 ALREADY_SIGNED
c_g_empty=$(curl -s -o "$WORK/tbm_g_empty.json" -w "%{http_code}" -H "Content-Type: application/json" -d '{"empNo":"","name":"","signatureData":""}' "$BASE/api/tbm/public/$SHARE_CODE/sign")
c_g_badsig=$(curl -s -o "$WORK/tbm_g_badsig.json" -w "%{http_code}" -H "Content-Type: application/json" -d "{\"teamName\":\"협력사 A\",\"empNo\":\"C-1001\",\"name\":\"현장원\",\"signatureData\":\"notadata\"}" "$BASE/api/tbm/public/$SHARE_CODE/sign")
c_g_ok=$(curl -s -o "$WORK/tbm_g_ok.json" -w "%{http_code}" -H "Content-Type: application/json" -d "{\"teamName\":\"협력사 A\",\"empNo\":\"C-1001\",\"name\":\"현장원\",\"signatureData\":\"$PNG_DATAURL\"}" "$BASE/api/tbm/public/$SHARE_CODE/sign")
c_g_dup=$(curl -s -o "$WORK/tbm_g_dup.json" -w "%{http_code}" -H "Content-Type: application/json" -d "{\"teamName\":\"협력사 B\",\"empNo\":\"C-1001\",\"name\":\"현장원\",\"signatureData\":\"$PNG_DATAURL\"}" "$BASE/api/tbm/public/$SHARE_CODE/sign")
tbm_g_ok=$(python3 - "$WORK/tbm_g_ok.json" "$WORK/tbm_g_empty.json" "$WORK/tbm_g_badsig.json" <<'PY'
import json,sys
d=json.load(open(sys.argv[1],encoding='utf-8')); e=json.load(open(sys.argv[2],encoding='utf-8')); b=json.load(open(sys.argv[3],encoding='utf-8'))
g=d.get('guestSignature') or {}
ok=(d.get('ok') is True and g.get('name')=='현장원' and g.get('empNo')=='C-1001' and g.get('teamName')=='협력사 A' and (g.get('signatureData') or '').startswith('data:image/png;base64,') and g.get('signedLabel') and d.get('guestSignCount')==1 and e.get('code')=='EMPTY_TEAM' and b.get('code')=='BAD_SIGNATURE')
print(('ok' if ok else 'bad') + f"|{d.get('guestSignCount')}|{g.get('signedLabel')}")
PY
)
check "18-18" "400|EMPTY_TEAM|400|BAD_SIGNATURE|201|400|ALREADY_SIGNED|ok" "$c_g_empty|$(jget "$WORK/tbm_g_empty.json" "d.get('code','')")|$c_g_badsig|$(jget "$WORK/tbm_g_badsig.json" "d.get('code','')")|$c_g_ok|$c_g_dup|$(jget "$WORK/tbm_g_dup.json" "d.get('code','')")|$(echo "$tbm_g_ok" | cut -d'|' -f1)" "비로그인 현장 서명(POST /api/tbm/public/:code/sign): 누락 400 EMPTY_TEAM · 서명 오류 400 BAD_SIGNATURE · 정상 201(현장 서명 $(echo "$tbm_g_ok" | cut -d'|' -f2)명 · $(echo "$tbm_g_ok" | cut -d'|' -f3)) · 같은 (사번,성명) 중복 400 ALREADY_SIGNED"

# 18-19 관리자 취업 반영 — 상세 progress(초대 1 + 현장 1 = 2/3) · guestSignatures · 목록 guestCount·signedTotal·summary · CSV '현장 서명(QR)' 행
curl -s -b "$A" "$BASE/api/tbm/$TBMID" -o "$WORK/tbm_d_a3.json"
curl -s -b "$A" "$BASE/api/tbm" -o "$WORK/tbm_a2.json"
curl -s -b "$A" "$BASE/api/tbm/$TBMID/export.csv" -o "$WORK/tbm_v23.csv"
tbm_comb=$(python3 - "$WORK/tbm_d_a3.json" "$WORK/tbm_a2.json" "$WORK/tbm_v23.csv" "$TBMID" <<'PY'
import json,sys
d=json.load(open(sys.argv[1],encoding='utf-8')); l=json.load(open(sys.argv[2],encoding='utf-8')); csvt=open(sys.argv[3],encoding='utf-8-sig',newline='').read()
p=d.get('progress',{}); gs=d.get('guestSignatures') or []
it=[x for x in l.get('items',[]) if str(x.get('id'))==sys.argv[4]][0]
s=l.get('summary') or {}
lines=[x for x in csvt.split('\r\n') if x.strip()]
ok_d=(p.get('total')==3 and p.get('signed')==2 and p.get('guestCount')==1 and len(gs)==1 and gs[0].get('name')=='현장원' and gs[0].get('signedLabel') and (gs[0].get('signatureData') or '').startswith('data:image/png;base64,'))
ok_l=(it.get('inviteCount')==2 and it.get('signedCount')==1 and it.get('guestCount')==1 and it.get('totalCount')==3 and it.get('signedTotal')==2 and 'today' in s and 'open' in s and 'pending' in s and 'signed' in s and s.get('signed',0)>=2)
ok_c=(len(lines)==4 and any(',현장 서명(QR),' in x and '현장원' in x and 'C-1001' in x and '협력사 A' in x and ',서명 완료,' in x for x in lines[1:]))
print(('ok' if (ok_d and ok_l and ok_c) else 'bad') + f"|{p.get('signed')}/{p.get('total')}|{it.get('guestCount')}|{s.get('signed')}")
PY
)
check "18-19" "ok" "$(echo "$tbm_comb" | cut -d'|' -f1)" "현장 서명 취업: 상세 서명 $(echo "$tbm_comb" | cut -d'|' -f2)(현장 1 포함)·guestSignatures 이미지 포함 · 목록 guestCount=$(echo "$tbm_comb" | cut -d'|' -f3)·signedTotal·summary(총 서명 $(echo "$tbm_comb" | cut -d'|' -f4)) · CSV 3명(초대 2 + 현장 1 '현장 서명(QR)') 행"

# 18-20 외부 서명 차단·재하용 · 마감 차단 — PATCH /api/tbm/:id/guest-sign
c_gt_b=$(curl -s -o /dev/null -w "%{http_code}" -b "$B" -X PATCH -H "Content-Type: application/json" -d '{"allowGuestSign":false}' "$BASE/api/tbm/$TBMID/guest-sign")
c_gt_off=$(curl -s -o "$WORK/tbm_gt_off.json" -w "%{http_code}" -b "$A" -X PATCH -H "Content-Type: application/json" -d '{"allowGuestSign":false}' "$BASE/api/tbm/$TBMID/guest-sign")
c_pub_off=$(curl -s -o "$WORK/tbm_pub_off.json" -w "%{http_code}" "$BASE/api/tbm/public/$SHARE_CODE")
c_pub_off_sign=$(curl -s -o "$WORK/tbm_pub_off_sign.json" -w "%{http_code}" -H "Content-Type: application/json" -d "{\"teamName\":\"협력사 A\",\"empNo\":\"C-1002\",\"name\":\"차단됨\",\"signatureData\":\"$PNG_DATAURL\"}" "$BASE/api/tbm/public/$SHARE_CODE/sign")
c_gt_on=$(curl -s -o "$WORK/tbm_gt_on.json" -w "%{http_code}" -b "$A" -X PATCH -H "Content-Type: application/json" -d '{"allowGuestSign":true}' "$BASE/api/tbm/$TBMID/guest-sign")
curl -s -b "$A" -X PATCH -H "Content-Type: application/json" -d '{"status":"closed"}' "$BASE/api/tbm/$TBMID/status" -o /dev/null
c_pub_closed=$(curl -s -o "$WORK/tbm_pub_closed.json" -w "%{http_code}" -H "Content-Type: application/json" -d "{\"teamName\":\"협력사 A\",\"empNo\":\"C-1003\",\"name\":\"마감후\",\"signatureData\":\"$PNG_DATAURL\"}" "$BASE/api/tbm/public/$SHARE_CODE/sign")
curl -s -b "$A" -X PATCH -H "Content-Type: application/json" -d '{"status":"open"}' "$BASE/api/tbm/$TBMID/status" -o /dev/null
check "18-20" "403|200|false|403|GUEST_SIGN_DISABLED|403|GUEST_SIGN_DISABLED|200|true|400|TBM_CLOSED" "$c_gt_b|$c_gt_off|$(jget "$WORK/tbm_gt_off.json" "d['tbm']['allowGuestSign']")|$c_pub_off|$(jget "$WORK/tbm_pub_off.json" "d.get('code','')")|$c_pub_off_sign|$(jget "$WORK/tbm_pub_off_sign.json" "d.get('code','')")|$c_gt_on|$(jget "$WORK/tbm_gt_on.json" "d['tbm']['allowGuestSign']")|$c_pub_closed|$(jget "$WORK/tbm_pub_closed.json" "d.get('code','')")" "외부 서명 토글(PATCH /api/tbm/:id/guest-sign): 일반 403 · 차단 200 → 공개 조회/서명 403 GUEST_SIGN_DISABLED · 다시 허용 200 true · 마감 후 공개 서명 400 TBM_CLOSED"

# 18-21 백업·감사로그에 현장 서명·설정 포함 (tbmGuestSignatures · tbm.guest_sign · tbm.guest_toggle)
curl -s -b "$A" "$BASE/api/admin/backup.json" -o "$WORK/backup_v23.json"
curl -s -b "$A" "$BASE/api/admin/activity?category=tbm&limit=200" -o "$WORK/act_v23.json"
tbm_v23b=$(python3 - "$WORK/backup_v23.json" "$WORK/act_v23.json" "$TBMID" <<'PY'
import json,sys
bk=json.load(open(sys.argv[1],encoding='utf-8')); ac=json.load(open(sys.argv[2],encoding='utf-8'))
c=bk.get('meta',{}).get('counts',{})
gs=bk.get('tbmGuestSignatures') or []
ts=[x for x in (bk.get('tbmSessions') or []) if str(x.get('id'))==sys.argv[3]]
logs=ac.get('logs',[]); got={l.get('action'):l for l in logs if l.get('category')=='tbm'}
ok_b=(c.get('tbmGuestSignatures')==len(gs) and len(gs)>=1 and any(g.get('name')=='현장원' and (g.get('signatureData') or '').startswith('data:image/png;base64,') for g in gs) and len(ts)==1 and ts[0].get('shareCode') and ts[0].get('guestCount')==1)
ok_a=(got.get('tbm.guest_sign',{}).get('actionLabel')=='TBM 현장(QR) 자필 서명' and got.get('tbm.guest_toggle',{}).get('actionLabel')=='TBM 외부 서명 허용 설정' and got.get('tbm.guest_sign',{}).get('targetLabel')==f"TBM #{sys.argv[3]}")
print(('ok' if (ok_b and ok_a) else 'bad') + f"|{len(gs)}|{c.get('tbmGuestSignatures')}")
PY
)
check "18-21" "ok" "$(echo "$tbm_v23b" | cut -d'|' -f1)" "백업·감사로그: tbmGuestSignatures $(echo "$tbm_v23b" | cut -d'|' -f2)건(서명 이미지 포함·건수 $(echo "$tbm_v23b" | cut -d'|' -f3)) · tbmSessions.shareCode/guestCount · 감사로그 tbm.guest_sign/tbm.guest_toggle 라벨·대상(TBM #id)"

echo "=== [19] 트리형 조직도(GET /api/org) — 기본 부서 골격·경로 파싱·상태 배지 · TBM 부서 일괄 초대 · CSV 직책/상태 ==="
# 19-1 접근 제어 — 비로그인 401 · 일반 계정 200
c_org_unauth=$(curl -s -o /dev/null -w "%{http_code}" "$BASE/api/org")
c_org_b=$(curl -s -o "$WORK/org_b.json" -w "%{http_code}" -b "$B" "$BASE/api/org")
org1=$(python3 - "$WORK/org_b.json" "$BUID" <<'PY'
import json,sys
raw=open(sys.argv[1],encoding='utf-8').read(); d=json.loads(raw)
tree=d.get('tree') or []
names={}
def walk(ns, parent=None, depth=0):
    for n in ns:
        names[n.get('name')] = n
        walk(n.get('children') or [], n, depth+1)
walk(tree)
need=['대표이사','HS1사업팀','HS2사업팀','나노1그룹','나노2그룹','화성1팀','화성1_A1','화성1_A2','화성1_B1','화성1_B2','화성1_C1','화성1_C2','화성1_D1','화성2팀','화성3팀','나노3그룹','미래기술그룹','2지원그룹','HS3사업팀','HS4사업팀','휴먼티에스에스 노동조합']
missing=[x for x in need if x not in names]
# 2지원그룹은 HS2사업팀 바로 아래
hs2=names.get('HS2사업팀') or {}; hs2kids=[c.get('name') for c in (hs2.get('children') or [])]
structure=(set(['나노1그룹','나노2그룹','나노3그룹','미래기술그룹','2지원그룹']) <= set(hs2kids))
nano2=names.get('나노2그룹') or {}; n2kids=[c.get('name') for c in (nano2.get('children') or [])]
n2ok=(set(['화성1팀','화성2팀','화성3팀']) <= set(n2kids))
h1=names.get('화성1팀') or {}; h1kids=[c.get('name') for c in (h1.get('children') or [])]
h1ok=(len([x for x in h1kids if x.startswith('화성1_')])==7)
leak=('password' in raw.lower()) or ('$2b$' in raw)
self_ok=any(m.get('isSelf') is True and str(m.get('id'))==sys.argv[2] for m in (names.get('주간조') or {}).get('members',[]))
consist=[True]
def chk(ns):
    for n in ns:
        if n.get('count') != len(n.get('members') or []) + sum(c.get('count',0) for c in (n.get('children') or [])): consist[0]=False
        chk(n.get('children') or [])
chk(tree)
zero_ok=(names.get('대표이사',{}).get('count')==0 and names.get('화성1_A1',{}).get('count')==0 and names.get('화성2팀',{}).get('count')==0)
auto_ok=(names.get('나노1그룹',{}).get('count',0)>=1 and any(m.get('name')=='테스트다' for m in (names.get('나노1그룹') or {}).get('members',[])))
hs2count=(names.get('HS2사업팀') or {}).get('count',0)
print('|'.join([('ok' if (d.get('ok') is True and not missing and structure and n2ok and h1ok and not leak and self_ok and zero_ok and auto_ok and consist[0] and d.get('total',0)>=7) else 'bad'), str(d.get('total')), str(d.get('departments')), (','.join(missing) if missing else 'none'), ('leak' if leak else 'noleak'), ('self' if self_ok else 'noself'), str(hs2count)]))
PY
)
HS2BEFORE=$(echo "$org1" | cut -d'|' -f7)
check "19-1" "401|200|ok|noleak|self" "$c_org_unauth|$c_org_b|$(echo "$org1" | cut -d'|' -f1,5,6)" "조직도 API: 비로그인 401 · 일반 200 · 전체 $(echo "$org1" | cut -d'|' -f2)명 · 부서 $(echo "$org1" | cut -d'|' -f3)개 · HS2 골격(나노1~3·화성1팀 7파트·화성2/3팀·미래기술·2지원) · 인원 합산 일치 · 기존 계정 '나노1그룹' 자동 편입 · 해시 미노출 · 본인 isSelf"

# 19-2 계정 등록: `>` 부서 경로 + 파트 코드 + 직책 + 상태(휴직) → 세부 파트로 자동 배치·인원 합산
c_ou=$(curl -s -o "$WORK/org_u1.json" -w "%{http_code}" -b "$A" -H "Content-Type: application/json" -d '{"empNo":"20269401","name":"조직검증","team":"HS2사업팀 > 나노2그룹 > 화성1팀","part":"A1","position":"선임","shift":"주간","empStatus":"휴직","role":"user"}' "$BASE/api/admin/users")
OID=$(jget "$WORK/org_u1.json" "d['user']['id']")
curl -s -b "$B" "$BASE/api/org" -o "$WORK/org_b2.json"
org2=$(python3 - "$WORK/org_b2.json" "$OID" "$HS2BEFORE" <<'PY'
import json,sys
raw=open(sys.argv[1],encoding='utf-8').read(); d=json.loads(raw)
by={}
def walk(ns, trail=()):
    for n in ns:
        p=trail+(n.get('name'),)
        by[n.get('name')]=n
        for m in n.get('members',[]): by.setdefault('#m',[]).append((p,m))
        walk(n.get('children') or [], p)
walk(d.get('tree') or [])
hs2=int(sys.argv[3])+1
ok=(by.get('나노2그룹',{}).get('count')==1 and by.get('화성1팀',{}).get('count')==1 and by.get('화성1_A1',{}).get('count')==1 and by.get('화성1_A2',{}).get('count')==0 and by.get('HS2사업팀',{}).get('count')==hs2)
mem=[(p,m) for p,m in by.get('#m',[]) if str(m.get('id'))==sys.argv[2]]
mem_ok=len(mem)==1 and mem[0][0]==('HS2사업팀','나노2그룹','화성1팀','화성1_A1') and mem[0][1].get('empStatus')=='휴직' and mem[0][1].get('position')=='선임'
print('|'.join([('ok' if (ok and mem_ok) else 'bad'), str(by.get('HS2사업팀',{}).get('count')), str(by.get('화성1_A1',{}).get('count'))]))
PY
)
check "19-2" "201|ok" "$c_ou|$(echo "$org2" | cut -d'|' -f1)" "계정 추가(부서 경로 'HS2사업팀 > 나노2그룹 > 화성1팀' + 파트 A1 + 직책 선임 + 상태 휴직) → id=$OID · 화성1_A1 배치 · 상위 부서 인원 자동 합산(HS2사업팀 $HS2BEFORE→$(echo "$org2" | cut -d'|' -f2)·화성1_A1 $(echo "$org2" | cut -d'|' -f3)) · [휴직] 상태 배지"

# 19-3 부서 경로 파싱: 공백 없는 `A>B>C` 경로 · 전체 파트명 · 기존 소속/파트 방식(팀 + 파트 코드)
curl -s -o /dev/null -b "$A" -X PATCH -H "Content-Type: application/json" -d '{"team":"HS2사업팀>나노2그룹>화성2팀","part":""}' "$BASE/api/admin/users/$OID"
curl -s -b "$A" --get --data-urlencode "q=20269401" "$BASE/api/admin/users" -o "$WORK/org_u1_list.json"
org3a=$(python3 - "$WORK/org_u1_list.json" <<'PY'
import json,sys
u=[x for x in json.load(open(sys.argv[1],encoding='utf-8')).get('users',[]) if x['sabun']=='20269401'][0]
print('|'.join([str(u.get('team')), str(u.get('part')), str(u.get('empStatus'))]))
PY
)
curl -s -o /dev/null -b "$A" -X PATCH -H "Content-Type: application/json" -d '{"team":"화성1팀","part":"C2","empStatus":"","position":"팀장"}' "$BASE/api/admin/users/$OID"
curl -s -b "$B" "$BASE/api/org" -o "$WORK/org_b3.json"
org3b=$(python3 - "$WORK/org_b3.json" "$OID" <<'PY'
import json,sys
d=json.load(open(sys.argv[1],encoding='utf-8'))
by={}; mem=[]
def walk(ns, trail=()):
    for n in ns:
        p=trail+(n.get('name'),); by[n.get('name')]=n
        for m in n.get('members',[]):
            if str(m.get('id'))==sys.argv[2]: mem.append((p,m))
        walk(n.get('children') or [], p)
walk(d.get('tree') or [])
ok=(len(mem)==1 and mem[0][0]==('HS2사업팀','나노2그룹','화성1팀','화성1_C2') and mem[0][1].get('empStatus')=='' and mem[0][1].get('position')=='팀장' and by.get('화성2팀',{}).get('count')==0 and by.get('화성1_C2',{}).get('count')==1 and by.get('화성1_A1',{}).get('count')==0)
print(('ok' if ok else 'bad') + '|' + str(by.get('화성1_C2',{}).get('count')))
PY
)
check "19-3" "HS2사업팀 > 나노2그룹 > 화성2팀||휴직|ok" "$org3a|$(echo "$org3b" | cut -d'|' -f1)" "부서 경로 파싱: 'A>B>C' 정리 저장 · 전체 파트명 · 기존 팀+파트('화성1팀'+'C2') → 화성1_C2 배치 · 화성2팀 인원 되돌림(0) · 상태 재직('')·직책 팀장 반영($(echo "$org3b" | cut -d'|' -f2))"

# 19-4 TBM 초대 후보의 조직 트리 → 부서 체크로 하위 파트 인원 일괄 초대
curl -s -b "$A" "$BASE/api/tbm/invitees" -o "$WORK/tbm_inv_org.json"
tbm_org=$(python3 - "$WORK/tbm_inv_org.json" "$OID" <<'PY'
import json,sys
d=json.load(open(sys.argv[1],encoding='utf-8')); org=d.get('org') or []
by={}
def walk(ns, trail=()):
    for n in ns:
        by[n.get('path')]=n; walk(n.get('children') or [], trail)
walk(org)
def ids(n):
    out=[m.get('id') for m in n.get('members',[])]
    for c in n.get('children',[]): out+=ids(c)
    return out
h1=by.get('HS2사업팀 > 나노2그룹 > 화성1팀') or {}
leaf=by.get('HS2사업팀 > 나노2그룹 > 화성1팀 > 화성1_C2') or {}
top=by.get('HS2사업팀') or {}
print('|'.join([('ok' if (org and int(sys.argv[2]) in ids(h1) and int(sys.argv[2]) in ids(leaf) and len(set(ids(h1)))>=1 and len(set(ids(top)))>=len(set(ids(h1))) and h1.get('count')==len(set(ids(h1)))) else 'bad'), ','.join(map(str, sorted(set(ids(h1))))), str(h1.get('count')), str(top.get('count'))]))
PY
)
H1IDS=$(echo "$tbm_org" | cut -d'|' -f2)
c_tbm_dept=$(curl -s -o "$WORK/tbm_dept_new.json" -w "%{http_code}" -b "$A" -H "Content-Type: application/json" -d "{\"title\":\"[검증] 부서 일괄 초대 TBM\",\"tbmDate\":\"2026-12-19\",\"zone\":\"검색대\",\"workContent\":\"부서 단위 초대 검증\",\"hazards\":\"혼잡\",\"safetyMeasures\":\"유도선 보행\",\"inviteUserIds\":[$H1IDS]}" "$BASE/api/tbm")
tbm_dept_chk=$(python3 - "$WORK/tbm_dept_new.json" "$OID" <<'PY'
import json,sys
d=json.load(open(sys.argv[1],encoding='utf-8'))
inv=[i.get('userId') for i in d.get('invites',[])]
print(('ok' if (d.get('tbm') and int(sys.argv[2]) in inv and d.get('progress',{}).get('total')==len(inv)) else 'bad') + '|' + str(len(inv)))
PY
)
check "19-4" "ok|201|ok" "$(echo "$tbm_org" | cut -d'|' -f1)|$c_tbm_dept|$(echo "$tbm_dept_chk" | cut -d'|' -f1)" "TBM 초대 후보 조직 트리: 화성1팀 일괄 ids=[$(echo "$tbm_org" | cut -d'|' -f2)](count $(echo "$tbm_org" | cut -d'|' -f3)·HS2사업팀 $(echo "$tbm_org" | cut -d'|' -f4)) · 그 id들로 TBM 개설 201 · 초대 $(echo "$tbm_dept_chk" | cut -d'|' -f2)명"

# 19-5 CSV 일괄 등록: 부서 `>` 경로 · 직책 · 상태 컬럼 → 조직도 자동 반영(신규·업데이트)
cat > "$WORK/org_import.csv" <<'CSV'
사번,성명,부서,파트,근무조,직책,상태,권한
20269402,율곡,HS2사업팀 > 나노2그룹 > 화성3팀,,주간,팀장,휴직,일반
CSV
c_oi=$(curl -s -o "$WORK/org_imp1.json" -w "%{http_code}" -b "$A" -F "file=@$WORK/org_import.csv;filename=조직도명단.csv" -F "duplicate=skip" "$BASE/api/admin/users/import")
curl -s -b "$B" "$BASE/api/org" -o "$WORK/org_b4.json"
org5a=$(python3 - "$WORK/org_b4.json" <<'PY'
import json,sys
d=json.load(open(sys.argv[1],encoding='utf-8'))
by={}; mem=[]
def walk(ns, trail=()):
    for n in ns:
        by[n.get('name')]=n
        for m in n.get('members',[]): mem.append((n.get('path'), m))
        walk(n.get('children') or [], trail)
walk(d.get('tree') or [])
ms=[(p,m) for p,m in mem if m.get('name')=='율곡']
ok=(by.get('화성3팀',{}).get('count')==1 and len(ms)==1 and ms[0][0]=='HS2사업팀 > 나노2그룹 > 화성3팀' and ms[0][1].get('empStatus')=='휴직' and ms[0][1].get('position')=='팀장')
print(('ok' if ok else 'bad') + '|' + str(by.get('화성1팀',{}).get('count')) + '|' + str(by.get('화성3팀',{}).get('count')))
PY
)
cat > "$WORK/org_import2.csv" <<'CSV'
사번,성명,부서,파트,근무조,직책,상태,권한
20269402,율곡,HS2사업팀 > 나노2그룹 > 화성3팀,,주간,팀장,재직,일반
CSV
c_oi2=$(curl -s -o "$WORK/org_imp2.json" -w "%{http_code}" -b "$A" -F "file=@$WORK/org_import2.csv;filename=조직도명단2.csv" -F "duplicate=update" "$BASE/api/admin/users/import")
curl -s -b "$B" "$BASE/api/org" -o "$WORK/org_b5.json"
org5b=$(python3 - "$WORK/org_b5.json" <<'PY'
import json,sys
d=json.load(open(sys.argv[1],encoding='utf-8'))
ms=[]
def walk(ns):
    for n in ns:
        for m in n.get('members',[]):
            if m.get('name')=='율곡': ms.append(m)
        walk(n.get('children') or [])
walk(d.get('tree') or [])
print(('ok' if len(ms)==1 and ms[0].get('empStatus')=='' else 'bad'))
PY
)
check "19-5" "200|1|ok|ok|200|1|ok" "$c_oi|$(jget "$WORK/org_imp1.json" "d.get('created')")|$(echo "$org5a" | cut -d'|' -f1)|$(echo "$org5b" | cut -d'|' -f1)|$c_oi2|$(jget "$WORK/org_imp2.json" "d.get('updated')")|$(echo "$org5b" | cut -d'|' -f1)" "CSV 일괄 등록: 부서 '>' 경로·직책·상태(휴직) → 화성3팀 인원 $(echo "$org5a" | cut -d'|' -f3)명 · 휴직 배지 · 재등록(상태=재직) 업데이트 1명 → 상태 배지 해제"

echo "=== [20] 보고서 · 통계(GET /api/reports/summary · summary.csv) — 실제 DB 집계 ==="
TODAY_KST=$(python3 -c "import datetime; print((datetime.datetime.utcnow()+datetime.timedelta(hours=9)).strftime('%Y-%m-%d'))")

# 20-1 권한·기간·구조 — 비로그인 401(JSON·CSV) · 로그인한 일반 계정 200 (기존 현장 통계와 같은 requireAuth 정책)
c_rep_unauth=$(curl -s -o /dev/null -w "%{http_code}" "$BASE/api/reports/summary?range=week")
c_rep_csv_unauth=$(curl -s -o /dev/null -w "%{http_code}" "$BASE/api/reports/summary.csv?range=week")
c_rep_b=$(curl -s -o "$WORK/rep_month.json" -w "%{http_code}" -b "$B" "$BASE/api/reports/summary?range=month")
c_rep_week=$(curl -s -o "$WORK/rep_week.json" -w "%{http_code}" -b "$B" "$BASE/api/reports/summary?range=week")
c_rep_30=$(curl -s -o "$WORK/rep_30.json" -w "%{http_code}" -b "$B" "$BASE/api/reports/summary?range=30d")
rep_struct=$(python3 - "$WORK/rep_month.json" "$WORK/rep_week.json" "$WORK/rep_30.json" <<'PY'
import json,sys,datetime,calendar
m=json.load(open(sys.argv[1],encoding='utf-8')); w=json.load(open(sys.argv[2],encoding='utf-8')); d=json.load(open(sys.argv[3],encoding='utf-8'))
def ok_month(x):
    r=x.get('range',{}); y,mo=map(int,r['from'].split('-')[:2])
    return x.get('ok') is True and r.get('key')=='month' and r.get('label')=='이번 달' and r.get('from').endswith('-01') and r.get('to').endswith('-%02d' % calendar.monthrange(y,mo)[1]) and r.get('days')==len(x.get('patrol',{}).get('daily',[]))==calendar.monthrange(y,mo)[1]
def ok_week(x):
    r=x.get('range',{}); f=datetime.date.fromisoformat(r['from']); t=datetime.date.fromisoformat(r['to'])
    return x.get('ok') is True and r.get('key')=='week' and r.get('label')=='이번 주' and f.weekday()==0 and (t-f).days==6 and r.get('days')==len(x['patrol']['daily'])==7
def ok_30(x):
    r=x.get('range',{}); f=datetime.date.fromisoformat(r['from']); t=datetime.date.fromisoformat(r['to'])
    return x.get('ok') is True and r.get('key')=='30d' and r.get('label')=='최근 30일' and (t-f).days==29 and r.get('days')==len(x['patrol']['daily'])==30
p=m['patrol']; i=m['issues']; tb=m['tbm']; h=m['handovers']; n=m['notices']; teams=m['teams']
struct=(all(k in p for k in ('total','flagged','needsAction','resolved','daily','byZone')) and all(k in i for k in ('total','open','doing','done','doneRate','byStatus'))
  and all(k in tb for k in ('sessions','invites','signed','signRate','guests')) and all(k in h for k in ('total','acked','ackRate'))
  and all(k in n for k in ('activeUsers','recent','avgReadRate')) and isinstance(teams,list) and isinstance(m.get('generatedLabel'),str)
  and i['total']==i['open']+i['doing']+i['done'] and i['doneRate']==(round(i['done']/i['total']*100) if i['total'] else 0))
print('|'.join(['ok' if ok_month(m) else 'bad', 'ok' if ok_week(w) else 'bad', 'ok' if ok_30(d) else 'bad', 'ok' if struct else 'bad']))
PY
)
check "20-1" "401|401|200|200|200|ok|ok|ok|ok" "$c_rep_unauth|$c_rep_csv_unauth|$c_rep_b|$c_rep_week|$c_rep_30|$(echo "$rep_struct" | cut -d'|' -f1-4)" "보고서 API: 비로그인 401(JSON·CSV) · 일반 계정 200 · 이번 달/이번 주(월~일 7일)/최근 30일 일수·라벨·필드 구조 일치"

# 20-2 잘못된 기간 → 400
c_rep_bad=$(curl -s -o "$WORK/rep_bad.json" -w "%{http_code}" -b "$B" "$BASE/api/reports/summary?range=nope")
c_rep_baddate=$(curl -s -o "$WORK/rep_baddate.json" -w "%{http_code}" -b "$B" "$BASE/api/reports/summary?start=2026-13-40&end=2026-12-31")
c_rep_badrange=$(curl -s -o "$WORK/rep_badrange.json" -w "%{http_code}" -b "$B" "$BASE/api/reports/summary?start=2026-12-10&end=2026-12-01")
c_rep_long=$(curl -s -o "$WORK/rep_long.json" -w "%{http_code}" -b "$B" "$BASE/api/reports/summary?start=2024-01-01&end=2026-12-31")
c_rep_csv_bad=$(curl -s -o /dev/null -w "%{http_code}" -b "$B" "$BASE/api/reports/summary.csv?range=nope")
check "20-2" "400|BAD_RANGE|400|BAD_DATE|400|BAD_RANGE|400|BAD_RANGE|400" "$c_rep_bad|$(jget "$WORK/rep_bad.json" "d.get('code','')")|$c_rep_baddate|$(jget "$WORK/rep_baddate.json" "d.get('code','')")|$c_rep_badrange|$(jget "$WORK/rep_badrange.json" "d.get('code','')")|$c_rep_long|$(jget "$WORK/rep_long.json" "d.get('code','')")|$c_rep_csv_bad" "기간 검증: 알 수 없는 range 400 BAD_RANGE · 잘못된 날짜 400 BAD_DATE · 시작>종료 400 BAD_RANGE · 366일 초과 400 BAD_RANGE · CSV 동일"

# 20-3 오늘 하루(start=end=오늘 KST) 기준선 → 실제 기록 생성 → 집계 델타 확인
curl -s -b "$B" "$BASE/api/reports/summary?start=$TODAY_KST&end=$TODAY_KST" -o "$WORK/rep_base.json"
c_rinsp=$(curl -s -o "$WORK/rep_insp.json" -w "%{http_code}" -b "$B" -H "Content-Type: application/json" -d "{\"zone\":\"G1 검색대\",\"content\":\"[검증] 보고서 집계용 순회점검\",\"beforeAttachmentId\":$P1,\"afterAttachmentId\":$P2,\"sendMail\":false}" "$BASE/api/patrol-inspections")
c_riss=$(curl -s -o "$WORK/rep_iss.json" -w "%{http_code}" -b "$B" -H "Content-Type: application/json" -d '{"title":"[검증] 보고서 집계용 이슈","description":"집계 확인","location":"G2","sendMail":false}' "$BASE/api/issues")
RISS=$(jget "$WORK/rep_iss.json" "d['issue']['id']")
c_rho=$(curl -s -o "$WORK/rep_ho.json" -w "%{http_code}" -b "$B" -H "Content-Type: application/json" -d '{"zone":"정문","shift":"주간","content":"[검증] 보고서 집계용 인수인계"}' "$BASE/api/handovers")
c_rtbm=$(curl -s -o "$WORK/rep_tbm.json" -w "%{http_code}" -b "$A" -H "Content-Type: application/json" -d "{\"title\":\"[검증] 보고서 집계용 TBM\",\"tbmDate\":\"$TODAY_KST\",\"zone\":\"검색대\",\"workContent\":\"집계 확인\",\"hazards\":\"없음\",\"safetyMeasures\":\"기준 준수\",\"inviteUserIds\":[$BUID]}" "$BASE/api/tbm")
RTBM=$(jget "$WORK/rep_tbm.json" "d['tbm']['id']")
RCODE=$(jget "$WORK/rep_tbm.json" "d['tbm']['shareCode']")
c_rsign=$(curl -s -o "$WORK/rep_sign.json" -w "%{http_code}" -b "$B" -H "Content-Type: application/json" -d "{\"signatureData\":\"$PNG_DATAURL\"}" "$BASE/api/tbm/$RTBM/sign")
c_rgs=$(curl -s -o "$WORK/rep_gs.json" -w "%{http_code}" -H "Content-Type: application/json" -d "{\"teamName\":\"협력사 B\",\"empNo\":\"C-2002\",\"name\":\"보고서현장\",\"signatureData\":\"$PNG_DATAURL\"}" "$BASE/api/tbm/public/$RCODE/sign")
curl -s -b "$B" "$BASE/api/reports/summary?start=$TODAY_KST&end=$TODAY_KST" -o "$WORK/rep_after.json"
curl -s -b "$B" "$BASE/api/me" -o "$WORK/rep_me.json"
rep_delta=$(python3 - "$WORK/rep_base.json" "$WORK/rep_after.json" "$WORK/rep_me.json" <<'PY'
import json,sys
b=json.load(open(sys.argv[1],encoding='utf-8')); a=json.load(open(sys.argv[2],encoding='utf-8')); me=json.load(open(sys.argv[3],encoding='utf-8'))
team=me.get('user',{}).get('team','')
bt=b['tbm']; at=a['tbm']
tb_ok=(at['sessions']==bt['sessions']+1 and at['invites']==bt['invites']+1 and at['signed']==bt['signed']+1 and at['guests']==bt['guests']+1 and at['signRate']==(round(at['signed']/at['invites']*100) if at['invites'] else 0))
p_ok=(a['patrol']['total']==b['patrol']['total']+1 and a['patrol']['flagged']==b['patrol']['flagged']+1 and a['patrol']['resolved']==b['patrol']['resolved']+1 and a['patrol']['needsAction']==b['patrol']['needsAction'])
i_ok=(a['issues']['total']==b['issues']['total']+1 and a['issues']['open']==b['issues']['open']+1 and a['issues']['doneRate']==(round(a['issues']['done']/a['issues']['total']*100) if a['issues']['total'] else 0))
h_ok=(a['handovers']['total']==b['handovers']['total']+1)
def trow(x):
    for t in x['teams']:
        if t['team']==team: return t
    return {}
t0,t1=trow(b),trow(a)
team_ok=(t1.get('team')==team and t1.get('patrols',0)==t0.get('patrols',0)+1 and t1.get('issues',0)==t0.get('issues',0)+1 and t1.get('tbmSigned',0)==t0.get('tbmSigned',0)+1 and t1.get('members',0)>=1)
print('|'.join(['ok' if x else 'bad' for x in (p_ok,i_ok,tb_ok,h_ok,team_ok)])+'|'+team+'|'+str(a['patrol']['total'])+'|'+str(a['issues']['total']))
PY
)
check "20-3" "201|201|201|201|201|201|ok|ok|ok|ok|ok" "$c_rinsp|$c_riss|$c_rho|$c_rtbm|$c_rsign|$c_rgs|$(echo "$rep_delta" | cut -d'|' -f1-5)" "기록 생성 후 집계 델타(오늘): 순회 +1(이상·조치 필요 +1 · 조치 후 사진 +1) · 이슈 +1(미조치 +1) · TBM 개설/초대/서명/현장 서명 각 +1 · 인수인계 +1 · 팀($(echo "$rep_delta" | cut -d'|' -f6)) 순회·이슈·TBM 참여 각 +1"

# 20-4 이슈 상태 변경(미조치→조치 중→조치 완료)이 이슈 현황·처리율에 즉시 반영
curl -s -o /dev/null -b "$B" -X PATCH -H "Content-Type: application/json" -d '{"status":"doing"}' "$BASE/api/issues/$RISS/status"
curl -s -b "$B" "$BASE/api/reports/summary?start=$TODAY_KST&end=$TODAY_KST" -o "$WORK/rep_doing.json"
curl -s -o /dev/null -b "$B" -X PATCH -H "Content-Type: application/json" -d '{"status":"done"}' "$BASE/api/issues/$RISS/status"
curl -s -b "$B" "$BASE/api/reports/summary?start=$TODAY_KST&end=$TODAY_KST" -o "$WORK/rep_done.json"
rep_flow=$(python3 - "$WORK/rep_base.json" "$WORK/rep_doing.json" "$WORK/rep_done.json" <<'PY'
import json,sys
b=json.load(open(sys.argv[1],encoding='utf-8'))['issues']; m=json.load(open(sys.argv[2],encoding='utf-8'))['issues']; d=json.load(open(sys.argv[3],encoding='utf-8'))['issues']
ok1=(m['open']==b['open'] and m['doing']==b['doing']+1 and m['total']==b['total']+1 and m['doneRate']==(round(m['done']/m['total']*100) if m['total'] else 0))
ok2=(d['done']==b['done']+1 and d['doing']==b['doing'] and d['open']==b['open'] and d['total']==b['total']+1 and d['doneRate']==(round(d['done']/d['total']*100) if d['total'] else 0))
st=[s['key'] for s in d['byStatus']]
print('|'.join(['ok' if ok1 else 'bad','ok' if ok2 else 'bad','ok' if st==['done','doing','open'] else 'bad','%d%%' % d['doneRate']]))
PY
)
check "20-4" "ok|ok|ok" "$(echo "$rep_flow" | cut -d'|' -f1-3)" "이슈 상태 전이 → 조치 중 +1(미조치 원복) · 조치 완료 +1(조치 중 원복) · 처리율 계산 일치(현재 $(echo "$rep_flow" | cut -d'|' -f4)) · 상태 순서 조치 완료/조치 중/미조치"

# 20-5 CSV 내보내기 — 일반 계정 200 · UTF-8 BOM · attachment 파일명 · 섹션·값 포함
c_rep_csv=$(curl -s -D "$WORK/repcsv.headers" -o "$WORK/rep.csv" -w "%{http_code}" -b "$B" "$BASE/api/reports/summary.csv?start=$TODAY_KST&end=$TODAY_KST")
repcsv_ct=$(grep -i '^content-type:' "$WORK/repcsv.headers" | tr -d '\r' | awk '{print $2}')
repcsv_disp=$(grep -i '^content-disposition:' "$WORK/repcsv.headers" | tr -d '\r' | grep -c "attachment; filename=\"hs2-report-custom-${TODAY_KST}_${TODAY_KST}.csv\"")
rep_csv_chk=$(python3 - "$WORK/rep.csv" "$TODAY_KST" "$(echo "$rep_delta" | cut -d'|' -f6)" <<'PY'
import sys
raw=open(sys.argv[1],'rb').read(); today=sys.argv[2]; team=sys.argv[3]
bom=(raw[:3]==b'\xef\xbb\xbf')
txt=raw[3:].decode('utf-8')
lines=txt.split('\r\n')
need=['휴먼TSS 시설·안전 포털 — 보고서·통계','[핵심 지표]','[순회점검 일자별 추이]','[순회점검 구역별]','[이슈 현황]','[모바일 TBM]','[교대 인수인계 · 공지 열람]','[팀별 활동 요약]',today,'조치 완료','자필 서명 완료','서명률','팀 / 부서']
ok=bom and all(n in txt for n in need) and ('\r\n' in txt) and len(lines)>25
ok=ok and (team in txt if team else True)
print(('ok' if ok else 'bad')+'|'+str(len(lines)))
PY
)
check "20-5" "200|text/csv;|1|ok" "$c_rep_csv|$repcsv_ct|$repcsv_disp|$(echo "$rep_csv_chk" | cut -d'|' -f1)" "보고서 CSV(일반 계정 200): text/csv · attachment hs2-report-custom-*.csv · UTF-8 BOM · CRLF · 8개 섹션·기간·팀 값 포함 ($(echo "$rep_csv_chk" | cut -d'|' -f2)행)"

# 20-6 내보내기 감사로그(report.export) — 관리자 활동 이력에 라벨·기간·시작/종료일 기록
curl -s -b "$A" "$BASE/api/admin/activity?category=admin&limit=200" -o "$WORK/rep_act.json"
rep_act=$(python3 - "$WORK/rep_act.json" <<'PY'
import json,sys
d=json.load(open(sys.argv[1],encoding='utf-8'))
xs=[x for x in d.get('logs',[]) if x.get('action')=='report.export']
ok=len(xs)>=1 and xs[0].get('actionLabel')=='보고서 CSV 내보내기' and '기간=' in (xs[0].get('detailText') or '') and xs[0].get('target')
print(('ok' if ok else 'bad')+'|'+str(len(xs))+'|'+(xs[0].get('actionLabel','') if xs else ''))
PY
)
check "20-6" "ok" "$(echo "$rep_act" | cut -d'|' -f1)" "감사로그 report.export: 활동 이력에 $(echo "$rep_act" | cut -d'|' -f2)건 · 라벨 '$(echo "$rep_act" | cut -d'|' -f3)' · 기간/시작일/종료일 상세 기록"

echo "=== [21] 안전자료실(GET /api/posts?kind=safety · 기본 시드 · 첨부 · 권한) — 실제 DB posts(kind=safety) ==="

# 21-1 안전자료실 기본 준비 — 실무 4분류 · 기존 데모 자료 분류 정리 · 기본 자료 f13~f17 · KOSHA f18~f20 · 필독 핀 · 실제 첨부(CSV)
curl -s -b "$B" "$BASE/api/posts?kind=safety&per=100" -o "$WORK/sf_all.json"
sf_seed=$(python3 - "$WORK/sf_all.json" <<'PY'
import json,sys
d=json.load(open(sys.argv[1],encoding='utf-8'))
items=d.get('items',[])
want=sorted(['보안장비·검색','SOP·매뉴얼','비상·안전수칙','교육·체크리스트'])
cats=sorted(set(p.get('cat','') for p in items))
cnt={c:sum(1 for p in items if p.get('cat')==c) for c in want}
byid={p['id']:p for p in items}
ids=[p['id'] for p in items]
dup=len(ids)!=len(set(ids))
defaults=['f13','f14','f15','f16','f17']
defs=all(i in byid for i in defaults)
titles=['M/D · S/G · X-Ray 보안장비 기본 점검','출입인원 검색 및 CS 응대 표준','비상상황 대응 및 한랭질환 예방 수칙','TBM · 위험성평가 체크리스트','X-Ray 화상 판독 기본']
all_titles=' '.join(p.get('title','') for p in items)
titles_ok=all(t in all_titles for t in titles)
legacy=[p['id'] for p in items if p.get('cat') in ('매뉴얼','서식','교육','법령')]
pinned=sorted(p['id'] for p in items if p.get('pinned'))
real_files=sorted(p['id'] for p in items if p['id'] in defaults and any(len(f)>4 and f[4]==1 for f in (p.get('files') or [])))
files_all=all(isinstance(p.get('files'),list) for p in items)
kosha=['f18','f19','f20']
kosha_defs=all(i in byid for i in kosha)
kosha_ok=(kosha_defs
    and byid['f18'].get('cat')=='SOP·매뉴얼' and '업무직 직종별 안전작업 절차' in byid['f18'].get('title','')
    and byid['f19'].get('cat')=='비상·안전수칙' and '한파·한랭질환 예방 가이드' in byid['f19'].get('title','')
    and byid['f20'].get('cat')=='교육·체크리스트' and '안전보건 실무길잡이' in byid['f20'].get('title','')
    and all(byid[i].get('author')=='m3' for i in kosha)
    and all(byid[i].get('date')=='2026-12-20' for i in kosha)
    and 'office_detail.jsp' in byid['f18'].get('body','') and 'download.jsp' in byid['f18'].get('body','')
    and byid['f19'].get('body','').count('oshri.kosha.or.kr')>=2
    and 'practice_detail.jsp' in byid['f20'].get('body',''))
cat_exact=(cnt=={'보안장비·검색':3,'SOP·매뉴얼':7,'비상·안전수칙':5,'교육·체크리스트':5})
ok=(d.get('total')==len(items) and len(items)==20 and not dup and cats==want and all(cnt[c]>=1 for c in want)
    and cat_exact and defs and titles_ok and not legacy and 'f13' in pinned and 'f01' in pinned
    and real_files==['f13','f16'] and files_all and kosha_ok)
print(('ok' if ok else 'bad')+'|'+str(len(items))+'|'+' · '.join(c+' '+str(cnt[c]) for c in ['보안장비·검색','SOP·매뉴얼','비상·안전수칙','교육·체크리스트'])+'|'+','.join(pinned)+'|'+','.join(real_files)+'|'+('kosha ok' if kosha_ok else 'kosha bad'))
PY
)
check "21-1" "ok" "$(echo "$sf_seed" | cut -d'|' -f1)" "안전자료실 기본 준비: 총 $(echo "$sf_seed" | cut -d'|' -f2)건 · $(echo "$sf_seed" | cut -d'|' -f3) · 필독 $(echo "$sf_seed" | cut -d'|' -f4) · 실제 첨부 $(echo "$sf_seed" | cut -d'|' -f5) · $(echo "$sf_seed" | cut -d'|' -f6) · 중복 없음"

# 21-2 1회 시드 표시(app_settings.safety_library_v27 · safety_library_kosha_v1) + 감사로그(safety.seed · safety.kosha) — SQLite 임시 DB 가 있을 때
if [ -n "${AUDIT_DB:-}" ] && [ -f "$AUDIT_DB" ]; then
  sf_db=$(${NODE_BIN:-node} -e "const D=require('$HERE/../node_modules/better-sqlite3'); const db=new D(process.argv[1],{readonly:true});
const s=db.prepare(\"select value from app_settings where key='safety_library_v27'\").get();
const a=db.prepare(\"select count(*) n from audit_logs where action='safety.seed'\").get();
const k=db.prepare(\"select value from app_settings where key='safety_library_kosha_v1'\").get();
const ka=db.prepare(\"select count(*) n from audit_logs where action='safety.kosha'\").get();
console.log((s && s.value==='1' ? 'set' : 'missing')+'|'+a.n+'|'+(k && k.value==='1' ? 'set' : 'missing')+'|'+ka.n)" "$AUDIT_DB" 2>/dev/null || echo "|0||0")
  check "21-2" "set|1|set|1" "$sf_db" "app_settings.safety_library_v27=1 · audit_logs safety.seed $(echo "$sf_db" | cut -d'|' -f2)건 · safety_library_kosha_v1=1 (별도 플래그) · audit_logs safety.kosha $(echo "$sf_db" | cut -d'|' -f4)건"
else
  echo "SKIP | 21-2 | SQLite 임시 DB 없음 — PostgreSQL 모드는 중복 없음(21-1)으로 확인"
fi

# 21-3 실시간 검색·분류 필터 API (로그인한 일반 계정)
c_sf_q=$(curl -s -o "$WORK/sf_q.json" -w "%{http_code}" -b "$B" --get --data-urlencode "kind=safety" --data-urlencode "q=X-Ray" --data-urlencode "per=100" "$BASE/api/posts")
c_sf_cat=$(curl -s -o "$WORK/sf_cat.json" -w "%{http_code}" -b "$B" --get --data-urlencode "kind=safety" --data-urlencode "cat=비상·안전수칙" --data-urlencode "per=100" "$BASE/api/posts")
sf_filter=$(python3 - "$WORK/sf_q.json" "$WORK/sf_cat.json" <<'PY'
import json,sys
q=json.load(open(sys.argv[1],encoding='utf-8')); c=json.load(open(sys.argv[2],encoding='utf-8'))
qi=q.get('items',[]); ci=c.get('items',[])
qids=sorted(p['id'] for p in qi)
q_ok=len(qi)>=2 and 'f13' in qids and 'f17' in qids and all('x-ray' in (p.get('title','')+' '+p.get('summary','')+' '+p.get('body','')+' '+' '.join(p.get('tags') or [])).lower() for p in qi)
cids=[p['id'] for p in ci]
c_ok=len(ci)>=1 and all(p.get('cat')=='비상·안전수칙' for p in ci) and 'f15' in cids
print(('ok' if q_ok else 'bad')+'|'+str(len(qi))+'|'+','.join(qids)+'|'+('ok' if c_ok else 'bad')+'|'+str(len(ci))+'|'+','.join(sorted(cids)))
PY
)
check "21-3" "200|200|ok|ok" "$c_sf_q|$c_sf_cat|$(echo "$sf_filter" | cut -d'|' -f1)|$(echo "$sf_filter" | cut -d'|' -f4)" "검색·분류 필터 API(일반 계정): q=X-Ray $(echo "$sf_filter" | cut -d'|' -f2)건($(echo "$sf_filter" | cut -d'|' -f3)) · cat=비상·안전수칙 $(echo "$sf_filter" | cut -d'|' -f5)건($(echo "$sf_filter" | cut -d'|' -f6))"

# 21-4 상세 열람 → 조회수 +1 · 기본 첨부(체크리스트 CSV) 다운로드
SF_V0=$(jget "$WORK/sf_all.json" "[p for p in d['items'] if p['id']=='f13'][0]['views']")
c_sf_v1=$(curl -s -o "$WORK/sf_v1.json" -w "%{http_code}" -b "$B" "$BASE/api/posts/f13")
c_sf_v2=$(curl -s -o "$WORK/sf_v2.json" -w "%{http_code}" -b "$B" "$BASE/api/posts/f13")
SF_V1=$(jget "$WORK/sf_v1.json" "d['post']['views']"); SF_V2=$(jget "$WORK/sf_v2.json" "d['post']['views']")
SF_FID=$(jget "$WORK/sf_v2.json" "[f[3] for f in d['post']['files'] if f[4]==1][0]")
c_sf_dlf=$(curl -s -D "$WORK/sf_dlf.headers" -o "$WORK/sf_f13.csv" -w "%{http_code}" -b "$B" "$BASE/api/attachments/$SF_FID/download")
sf_views=$(python3 - "$SF_V0" "$SF_V1" "$SF_V2" "$WORK/sf_f13.csv" <<'PY'
import sys
v0,v1,v2=int(sys.argv[1]),int(sys.argv[2]),int(sys.argv[3])
raw=open(sys.argv[4],'rb').read()
txt=raw[3:].decode('utf-8','replace') if raw[:3]==b'\xef\xbb\xbf' else raw.decode('utf-8','replace')
ok=(v1==v0+1 and v2==v1+1 and raw[:3]==b'\xef\xbb\xbf' and 'M/D,전원·배터리 잔량 확인' in txt and 'X-Ray,검사대·차폐 커튼 파손 여부' in txt)
print(('ok' if ok else 'bad')+f'|{v0}→{v1}→{v2}|{len(raw)}')
PY
)
check "21-4" "200|200|200|ok" "$c_sf_v1|$c_sf_v2|$c_sf_dlf|$(echo "$sf_views" | cut -d'|' -f1)" "상세 열람(GET /api/posts/f13) 조회수 $(echo "$sf_views" | cut -d'|' -f2) · 기본 첨부 체크리스트 CSV 다운로드 200 · BOM 내용 확인($(echo "$sf_views" | cut -d'|' -f3) bytes)"

# 21-5 권한 — 일반 계정 등록·수정·삭제 403, 비로그인 401 (관리자만 자료 관리)
c_sf_ucre=$(curl -s -o "$WORK/sf_cre_user.json" -w "%{http_code}" -b "$B" -H "Content-Type: application/json" -d '{"kind":"safety","cat":"교육·체크리스트","title":"[검증] 일반계정 등록 시도","body":"권한 거부 확인"}' "$BASE/api/posts")
c_sf_upd_u=$(curl -s -o /dev/null -w "%{http_code}" -b "$B" -X PUT -H "Content-Type: application/json" -d '{"title":"[검증] 일반계정 수정 시도"}' "$BASE/api/posts/f01")
c_sf_del_u=$(curl -s -o /dev/null -w "%{http_code}" -b "$B" -X DELETE "$BASE/api/posts/f01")
c_sf_unauth=$(curl -s -o /dev/null -w "%{http_code}" "$BASE/api/posts?kind=safety")
check "21-5" "403|FORBIDDEN|403|403|401" "$c_sf_ucre|$(jget "$WORK/sf_cre_user.json" "d.get('code','')")|$c_sf_upd_u|$c_sf_del_u|$c_sf_unauth" "권한: 일반 계정 안전자료 등록 403 FORBIDDEN · 수정 403 · 삭제 403 · 비로그인 목록 401"

# 21-6 관리자 새 자료 등록(첨부 포함·필독) → 일반 계정 목록·상세·첨부 다운로드 → 수정 → 삭제
printf '항목,확인\n전원,정상\n벨트,정상\n' > "$WORK/sf_check.csv"
c_sf_up=$(curl -s -o "$WORK/sf_up.json" -w "%{http_code}" -b "$A" -F "file=@$WORK/sf_check.csv;type=text/csv;filename=검증_안전점검표.csv" "$BASE/api/uploads")
SF_AID=$(jget "$WORK/sf_up.json" "d['attachment']['id']")
c_sf_new=$(curl -s -o "$WORK/sf_new.json" -w "%{http_code}" -b "$A" -H "Content-Type: application/json" \
  -d "{\"kind\":\"safety\",\"cat\":\"교육·체크리스트\",\"title\":\"[검증] 안전자료실 신규 자료\",\"summary\":\"검증용 안전자료\",\"body\":\"## 점검 항목\\n- 전원 확인\\n- 벨트 확인\",\"tags\":[\"검증\",\"안전자료실\"],\"pinned\":true,\"attachments\":[$SF_AID]}" \
  "$BASE/api/posts")
SF_PID=$(jget "$WORK/sf_new.json" "d['post']['id']")
curl -s -b "$B" --get --data-urlencode "kind=safety" --data-urlencode "q=신규 자료" --data-urlencode "per=100" "$BASE/api/posts" -o "$WORK/sf_find.json"
curl -s -b "$B" "$BASE/api/posts/$SF_PID" -o "$WORK/sf_get_new.json"
c_sf_dl=$(curl -s -o "$WORK/sf_dl.csv" -w "%{http_code}" -b "$B" "$BASE/api/attachments/$SF_AID/download")
sf_new_chk=$(python3 - "$WORK/sf_new.json" "$WORK/sf_find.json" "$WORK/sf_get_new.json" "$WORK/sf_check.csv" "$WORK/sf_dl.csv" "$SF_PID" <<'PY'
import json,sys
new=json.load(open(sys.argv[1],encoding='utf-8'))['post']
find=json.load(open(sys.argv[2],encoding='utf-8'))['items']
got=json.load(open(sys.argv[3],encoding='utf-8'))['post']
src=open(sys.argv[4],'rb').read(); dl=open(sys.argv[5],'rb').read(); pid=sys.argv[6]
hit=[p for p in find if p['id']==pid]
ok=(new.get('kind')=='safety' and new.get('cat')=='교육·체크리스트' and new.get('pinned') is True and len(new.get('files') or [])==1 and new['files'][0][4]==1
    and len(hit)==1 and hit[0].get('pinned') is True and len(hit[0].get('files') or [])==1
    and got.get('id')==pid and len(got.get('files') or [])==1 and got['files'][0][0]=='검증_안전점검표.csv' and src==dl)
print(('ok' if ok else 'bad')+'|'+pid+'|'+','.join(p['id'] for p in hit))
PY
)
check "21-6" "201|201|200|ok" "$c_sf_up|$c_sf_new|$c_sf_dl|$(echo "$sf_new_chk" | cut -d'|' -f1)" "관리자 안전자료 등록: 첨부 업로드 201 · 등록 201(id=$(echo "$sf_new_chk" | cut -d'|' -f2)) · 일반 계정 검색 노출·필독·첨부 1개 · 첨부 다운로드 200 원본 동일"

# 21-7 수정(분류 변경·필독 해제) → 반영 확인 · 삭제 → 404 · 첨부도 제거
c_sf_upd=$(curl -s -o "$WORK/sf_upd.json" -w "%{http_code}" -b "$A" -X PUT -H "Content-Type: application/json" \
  -d '{"cat":"비상·안전수칙","title":"[검증] 안전자료실 수정 자료","body":"## 수정 본문\n- 내용 갱신","pinned":false}' "$BASE/api/posts/$SF_PID")
curl -s -b "$B" "$BASE/api/posts/$SF_PID" -o "$WORK/sf_get_upd.json"
c_sf_del=$(curl -s -o "$WORK/sf_del.json" -w "%{http_code}" -b "$A" -X DELETE "$BASE/api/posts/$SF_PID")
c_sf_after=$(curl -s -o "$WORK/sf_after.json" -w "%{http_code}" -b "$B" "$BASE/api/posts/$SF_PID")
c_sf_dl_after=$(curl -s -o "$WORK/sf_dl_after.json" -w "%{http_code}" -b "$B" "$BASE/api/attachments/$SF_AID/download")
sf_upd_chk=$(python3 - "$WORK/sf_get_upd.json" <<'PY'
import json,sys
p=json.load(open(sys.argv[1],encoding='utf-8'))['post']
ok=(p.get('cat')=='비상·안전수칙' and p.get('title')=='[검증] 안전자료실 수정 자료' and p.get('pinned') is False and len(p.get('files') or [])==1 and '내용 갱신' in p.get('body',''))
print('ok' if ok else 'bad')
PY
)
check "21-7" "200|true|ok|200|404|404|NOT_FOUND" "$c_sf_upd|$(jget "$WORK/sf_upd.json" "d.get('ok')")|$(echo "$sf_upd_chk")|$c_sf_del|$c_sf_after|$c_sf_dl_after|$(jget "$WORK/sf_after.json" "d.get('code','')")" "관리자 수정 200(분류 비상·안전수칙·필독 해제·첨부 유지) → 삭제 200 → 상세 404 NOT_FOUND · 첨부 404"


echo "=== [22] 산업안전보건위원회 개선제안 등급 심사 — 작성·검색·관리자 심사·CSV (v29) ==="
# 22-1 권한 — 비로그인 401 · 일반 계정 작성 201 · 일반 계정 심사 403 · 비로그인 작성 401
c_pp_unauth=$(curl -s -o /dev/null -w "%{http_code}" "$BASE/api/proposals")
c_pp_csv_unauth=$(curl -s -o /dev/null -w "%{http_code}" "$BASE/api/proposals/export.csv")
cat > "$WORK/pp_body.json" <<JSON
{"title":"[검증] 검색대 바닥 미끄럼 방지 매트 설치","category":"시설·설비","zone":"검색대","problem":"비 오는 날 검색대 앞 바닥이 미끄러워 전도 위험이 있습니다.","plan":"검색대 앞 3m 구간에 미끄럼 방지 매트를 설치합니다.","effect":"전도 사고 예방 및 통행 안전 확보","photoAttachmentId":$P1}
JSON
c_pp_new=$(curl -s -o "$WORK/pp_new.json" -w "%{http_code}" -b "$B" -H "Content-Type: application/json" -d @"$WORK/pp_body.json" "$BASE/api/proposals")
PPV29=$(jget "$WORK/pp_new.json" "d['proposal']['id']")
c_pp_rev_b=$(curl -s -o "$WORK/pp_rev_b.json" -w "%{http_code}" -b "$B" -X PATCH -H "Content-Type: application/json" -d '{"status":"adopted","grade":"A","score":88}' "$BASE/api/proposals/$PPV29/review")
c_pp_post_unauth=$(curl -s -o /dev/null -w "%{http_code}" -H "Content-Type: application/json" -d '{"title":"x","category":"시설·설비","problem":"x","plan":"x"}' "$BASE/api/proposals")
pp_new_chk=$(python3 - "$WORK/pp_new.json" <<'PY'
import json,sys
p=json.load(open(sys.argv[1],encoding='utf-8'))['proposal']
ok=(p.get('status')=='submitted' and p.get('statusLabel')=='심사 대기' and p.get('category')=='시설·설비' and p.get('zone')=='검색대' and p.get('userName')=='송민석' and p.get('photoUrl','').startswith('/api/attachments/') and p.get('grade') is None and p.get('score') is None)
print(('ok' if ok else 'bad')+'|'+str(p.get('id'))+'|'+p.get('photoUrl',''))
PY
)
c_pp_photo=$(curl -s -o /dev/null -w "%{http_code}" -b "$B" "$BASE$(echo "$pp_new_chk" | cut -d'|' -f3)")
check "22-1" "401|401|201|403|FORBIDDEN|401|ok|200" "$c_pp_unauth|$c_pp_csv_unauth|$c_pp_new|$c_pp_rev_b|$(jget "$WORK/pp_rev_b.json" "d.get('code','')")|$c_pp_post_unauth|$(echo "$pp_new_chk" | cut -d'|' -f1)|$c_pp_photo" "개선제안 권한·작성: 비로그인 목록/CSV 401 · 일반 작성 201(id=$PPV29, 심사 대기, 작성자 송민석, 사진 첨부) · 첨부 사진 보기 200 · 일반 계정 심사 403 FORBIDDEN · 비로그인 작성 401"

# 22-2 입력 검증 — 제목·분류·문제점·개선방안·사진
c_pp_v1=$(curl -s -o "$WORK/pp_v1.json" -w "%{http_code}" -b "$B" -H "Content-Type: application/json" -d '{"title":"","category":"시설·설비","problem":"p","plan":"x"}' "$BASE/api/proposals")
c_pp_v2=$(curl -s -o "$WORK/pp_v2.json" -w "%{http_code}" -b "$B" -H "Content-Type: application/json" -d '{"title":"t","category":"없는분류","problem":"p","plan":"x"}' "$BASE/api/proposals")
c_pp_v3=$(curl -s -o "$WORK/pp_v3.json" -w "%{http_code}" -b "$B" -H "Content-Type: application/json" -d '{"title":"t","category":"시설·설비","problem":"","plan":"x"}' "$BASE/api/proposals")
c_pp_v4=$(curl -s -o "$WORK/pp_v4.json" -w "%{http_code}" -b "$B" -H "Content-Type: application/json" -d '{"title":"t","category":"시설·설비","problem":"p","plan":""}' "$BASE/api/proposals")
c_pp_v5=$(curl -s -o "$WORK/pp_v5.json" -w "%{http_code}" -b "$B" -H "Content-Type: application/json" -d '{"title":"t","category":"시설·설비","problem":"p","plan":"x","photoAttachmentId":999999}' "$BASE/api/proposals")
check "22-2" "400|EMPTY_TITLE|400|BAD_CATEGORY|400|EMPTY_PROBLEM|400|EMPTY_PLAN|400|BAD_PHOTO" "$c_pp_v1|$(jget "$WORK/pp_v1.json" "d.get('code','')")|$c_pp_v2|$(jget "$WORK/pp_v2.json" "d.get('code','')")|$c_pp_v3|$(jget "$WORK/pp_v3.json" "d.get('code','')")|$c_pp_v4|$(jget "$WORK/pp_v4.json" "d.get('code','')")|$c_pp_v5|$(jget "$WORK/pp_v5.json" "d.get('code','')")" "개선제안 검증: 빈 제목 EMPTY_TITLE · 잘못된 분류 BAD_CATEGORY · 빈 문제점 EMPTY_PROBLEM · 빈 개선방안 EMPTY_PLAN · 없는 사진 BAD_PHOTO → 400"

# 22-3 관리자 심사 검증 — 점수 범위·등급·채택+보류 모순
c_pp_r1=$(curl -s -o "$WORK/pp_r1.json" -w "%{http_code}" -b "$A" -X PATCH -H "Content-Type: application/json" -d '{"status":"reviewing","grade":"A","score":120}' "$BASE/api/proposals/$PPV29/review")
c_pp_r2=$(curl -s -o "$WORK/pp_r2.json" -w "%{http_code}" -b "$A" -X PATCH -H "Content-Type: application/json" -d '{"status":"reviewing","grade":"Z"}' "$BASE/api/proposals/$PPV29/review")
c_pp_r3=$(curl -s -o "$WORK/pp_r3.json" -w "%{http_code}" -b "$A" -X PATCH -H "Content-Type: application/json" -d '{"status":"adopted","grade":"보류"}' "$BASE/api/proposals/$PPV29/review")
c_pp_r4=$(curl -s -o "$WORK/pp_r4.json" -w "%{http_code}" -b "$A" -X PATCH -H "Content-Type: application/json" -d '{"status":"nope"}' "$BASE/api/proposals/$PPV29/review")
check "22-3" "400|BAD_SCORE|400|BAD_GRADE|400|BAD_GRADE|400|BAD_STATUS" "$c_pp_r1|$(jget "$WORK/pp_r1.json" "d.get('code','')")|$c_pp_r2|$(jget "$WORK/pp_r2.json" "d.get('code','')")|$c_pp_r3|$(jget "$WORK/pp_r3.json" "d.get('code','')")|$c_pp_r4|$(jget "$WORK/pp_r4.json" "d.get('code','')")" "심사 검증: 점수 120 BAD_SCORE · 등급 Z BAD_GRADE · 채택+보류 모순 BAD_GRADE · 잘못된 상태 BAD_STATUS → 400"

# 22-4 관리자 심사 — 채택·시행 A등급 88점 · 심사평·포상계획 → 상세·목록 반영
c_pp_rev=$(curl -s -o "$WORK/pp_rev.json" -w "%{http_code}" -b "$A" -X PATCH -H "Content-Type: application/json" -d '{"status":"adopted","grade":"A","score":88,"review":"현장 적용 효과가 커 A등급으로 채택합니다.","rewardPlan":"포상 5만원 및 전 구역 확대 적용"}' "$BASE/api/proposals/$PPV29/review")
curl -s -b "$A" "$BASE/api/proposals/$PPV29" -o "$WORK/pp_get.json"
curl -s -b "$A" "$BASE/api/proposals?status=adopted" -o "$WORK/pp_list_adopted.json"
curl -s -b "$A" --get --data-urlencode "q=미끄럼 방지 매트" "$BASE/api/proposals" -o "$WORK/pp_list_q.json"
curl -s -b "$B" "$BASE/api/proposals?status=adopted" -o "$WORK/pp_list_b.json"
pp_chk=$(python3 - "$WORK/pp_rev.json" "$WORK/pp_get.json" "$WORK/pp_list_adopted.json" "$WORK/pp_list_q.json" "$WORK/pp_list_b.json" "$PPV29" <<'PY'
import json,sys
rev=json.load(open(sys.argv[1],encoding='utf-8'))['proposal']; got=json.load(open(sys.argv[2],encoding='utf-8'))['proposal']
la=json.load(open(sys.argv[3],encoding='utf-8'))['proposals']; lq=json.load(open(sys.argv[4],encoding='utf-8'))['proposals']; lb=json.load(open(sys.argv[5],encoding='utf-8'))['proposals']; pid=int(sys.argv[6])
inl=lambda xs: any(int(x['id'])==pid for x in xs)
ok=(rev.get('status')=='adopted' and rev.get('statusLabel')=='채택·시행' and rev.get('grade')=='A' and rev.get('score')==88 and 'A등급' in rev.get('review','') and '포상 5만원' in rev.get('rewardPlan','')
    and rev.get('reviewerName')=='김도현' and rev.get('reviewedAt') and got.get('grade')=='A' and got.get('score')==88 and got.get('reviewedLabel')
    and inl(la) and inl(lq) and inl(lb))
print(('ok' if ok else 'bad')+'|'+(got.get('reviewerName') or '')+'|'+str(got.get('score')))
PY
)
check "22-4" "200|ok" "$c_pp_rev|$(echo "$pp_chk" | cut -d'|' -f1)" "관리자 심사(PATCH .../review): 채택·시행 · A등급 · $(echo "$pp_chk" | cut -d'|' -f3)점 · 심사평·포상계획·심사자($(echo "$pp_chk" | cut -d'|' -f2))·심사일시 저장 → 상세 반영 · 목록 상태 필터·검색 노출"

# 22-5 필터·검증 — 잘못된 상태/분류 400 · 없는 번호 404
c_pp_badst=$(curl -s -o "$WORK/pp_badst.json" -w "%{http_code}" -b "$A" "$BASE/api/proposals?status=zzz")
c_pp_badcat=$(curl -s -o "$WORK/pp_badcat.json" -w "%{http_code}" -b "$A" --get --data-urlencode "category=없음" "$BASE/api/proposals")
c_pp_none=$(curl -s -o "$WORK/pp_none.json" -w "%{http_code}" -b "$A" "$BASE/api/proposals/999999")
check "22-5" "400|BAD_STATUS|400|BAD_CATEGORY|404|NOT_FOUND" "$c_pp_badst|$(jget "$WORK/pp_badst.json" "d.get('code','')")|$c_pp_badcat|$(jget "$WORK/pp_badcat.json" "d.get('code','')")|$c_pp_none|$(jget "$WORK/pp_none.json" "d.get('code','')")" "개선제안 조회 검증: 알 수 없는 상태 400 BAD_STATUS · 알 수 없는 분류 400 BAD_CATEGORY · 없는 번호 404 NOT_FOUND"

# 22-6 CSV 내보내기 — 일반 403 · 관리자 200 · UTF-8 BOM · 헤더·행 내용
c_pp_csv_b=$(curl -s -o /dev/null -w "%{http_code}" -b "$B" "$BASE/api/proposals/export.csv")
c_pp_csv=$(curl -s -D "$WORK/ppcsv.headers" -o "$WORK/pp.csv" -w "%{http_code}" -b "$A" "$BASE/api/proposals/export.csv")
pp_csv_chk=$(python3 - "$WORK/pp.csv" "$PPV29" <<'PY'
import sys,csv,io
raw=open(sys.argv[1],'rb').read(); pid=sys.argv[2]
bom=(raw[:3]==b'\xef\xbb\xbf')
txt=raw[3:].decode('utf-8')
rows=list(csv.reader(io.StringIO(txt)))
head=rows[0] if rows else []
row=next((r for r in rows[1:] if r and r[0]==pid), None)
want=['번호','접수일시','상태','등급','심사점수','분류','구역','제목','현황·문제점','개선방안','기대효과','작성자','아이디','사번','부서','사진','심사평','포상·적용계획','심사자','심사일시']
ok=(bom and head==want and row is not None and row[2]=='채택·시행' and row[3]=='A' and row[4]=='88' and row[5]=='시설·설비' and row[7]=='[검증] 검색대 바닥 미끄럼 방지 매트 설치' and row[11]=='송민석' and row[15].endswith('/view') and 'A등급' in row[16] and row[18]=='김도현' and row[19])
print(('ok' if ok else 'bad')+'|'+str(len(rows)-1)+'|'+(row[19] if row else ''))
PY
)
ppcsv_ct=$(grep -i '^content-type:' "$WORK/ppcsv.headers" | tr -d '\r' | awk '{print $2}')
ppcsv_fn=$(grep -i '^content-disposition:' "$WORK/ppcsv.headers" | tr -d '\r' | grep -c 'filename="hs2-safety-proposals.csv"')
check "22-6" "403|200|text/csv;|1|ok" "$c_pp_csv_b|$c_pp_csv|$ppcsv_ct|$ppcsv_fn|$(echo "$pp_csv_chk" | cut -d'|' -f1)" "개선제안 CSV: 일반 403 · 관리자 200 · UTF-8 BOM · 헤더 20열 일치 · $(echo "$pp_csv_chk" | cut -d'|' -f2)행(채택·시행/A/88점/심사평/심사자 포함)"

echo "=== [23] 위험성평가 근로자 의견청취 — 자필 서명·순회점검 연계·관리자 조치·CSV (v29) ==="
# 23-1 권한·입력 검증 — 비로그인 401 · 서명 누락/형식 오류 · 위험수준 · 없는 순회점검
c_rv_unauth=$(curl -s -o /dev/null -w "%{http_code}" "$BASE/api/risk-opinions")
c_rv_csv_unauth=$(curl -s -o /dev/null -w "%{http_code}" "$BASE/api/risk-opinions/export.csv")
c_rv_nosig=$(curl -s -o "$WORK/rv_nosig.json" -w "%{http_code}" -b "$B" -H "Content-Type: application/json" -d '{"zone":"정문","hazard":"야간 조도 부족","level":"high","opinion":"조명 증설"}' "$BASE/api/risk-opinions")
c_rv_badsig=$(curl -s -o "$WORK/rv_badsig.json" -w "%{http_code}" -b "$B" -H "Content-Type: application/json" -d '{"zone":"정문","hazard":"야간 조도 부족","level":"high","signatureData":"data:image/png;base64,AAAA"}' "$BASE/api/risk-opinions")
c_rv_badlv=$(curl -s -o "$WORK/rv_badlv.json" -w "%{http_code}" -b "$B" -H "Content-Type: application/json" -d "{\"zone\":\"정문\",\"hazard\":\"h\",\"level\":\"mid2\",\"signatureData\":\"$PNG_DATAURL\"}" "$BASE/api/risk-opinions")
c_rv_nohaz=$(curl -s -o "$WORK/rv_nohaz.json" -w "%{http_code}" -b "$B" -H "Content-Type: application/json" -d "{\"zone\":\"정문\",\"hazard\":\"\",\"level\":\"mid\",\"signatureData\":\"$PNG_DATAURL\"}" "$BASE/api/risk-opinions")
c_rv_badpat=$(curl -s -o "$WORK/rv_badpat.json" -w "%{http_code}" -b "$B" -H "Content-Type: application/json" -d "{\"zone\":\"정문\",\"hazard\":\"h\",\"level\":\"mid\",\"patrolId\":999999,\"signatureData\":\"$PNG_DATAURL\"}" "$BASE/api/risk-opinions")
check "23-1" "401|401|400|EMPTY_SIGNATURE|400|BAD_SIGNATURE|400|BAD_LEVEL|400|EMPTY_HAZARD|400|BAD_PATROL" "$c_rv_unauth|$c_rv_csv_unauth|$c_rv_nosig|$(jget "$WORK/rv_nosig.json" "d.get('code','')")|$c_rv_badsig|$(jget "$WORK/rv_badsig.json" "d.get('code','')")|$c_rv_badlv|$(jget "$WORK/rv_badlv.json" "d.get('code','')")|$c_rv_nohaz|$(jget "$WORK/rv_nohaz.json" "d.get('code','')")|$c_rv_badpat|$(jget "$WORK/rv_badpat.json" "d.get('code','')")" "의견청취 권한·검증: 비로그인 401(목록·CSV) · 서명 누락 EMPTY_SIGNATURE · 서명 PNG 아님 BAD_SIGNATURE · 잘못된 위험수준 BAD_LEVEL · 빈 위험요인 EMPTY_HAZARD · 없는 순회점검 BAD_PATROL → 400"

# 23-2 일반 계정 의견 등록(연계 없음) — 자필 서명 저장 · 상태 검토 중 · 사진 첨부
cat > "$WORK/rv_body.json" <<JSON
{"zone":"정문","hazard":"[검증] 야간 시간대 정문 앞 조도가 낮아 보행자 식별이 어렵습니다","level":"high","opinion":"정문 LED 조명 증설과 바닥 반사판 교체를 요청합니다","photoAttachmentId":$P1,"signatureData":"$PNG_DATAURL"}
JSON
c_rv_new=$(curl -s -o "$WORK/rv_new.json" -w "%{http_code}" -b "$B" -H "Content-Type: application/json" -d @"$WORK/rv_body.json" "$BASE/api/risk-opinions")
RVID=$(jget "$WORK/rv_new.json" "d['opinion']['id']")
# 23-3 순회점검 연계 등록 — patrolId 지정 시 상태 linked
cat > "$WORK/rv_body2.json" <<JSON
{"zone":"검색대","hazard":"[검증] 검색대 벨트 커버 모서리 들뜸","level":"mid","opinion":"커버 고정 조치 요청","patrolId":$IID,"signatureData":"$PNG_DATAURL"}
JSON
c_rv_link=$(curl -s -o "$WORK/rv_link.json" -w "%{http_code}" -b "$B" -H "Content-Type: application/json" -d @"$WORK/rv_body2.json" "$BASE/api/risk-opinions")
RVID2=$(jget "$WORK/rv_link.json" "d['opinion']['id']")
rv_new_chk=$(python3 - "$WORK/rv_new.json" "$WORK/rv_link.json" "$IID" <<'PY'
import json,sys
a=json.load(open(sys.argv[1],encoding='utf-8'))['opinion']; b=json.load(open(sys.argv[2],encoding='utf-8'))['opinion']; iid=int(sys.argv[3])
okA=(a.get('status')=='open' and a.get('statusLabel')=='검토 중' and a.get('level')=='high' and a.get('levelLabel')=='상' and a.get('signatureData','').startswith('data:image/png;base64,') and a.get('photoUrl','').startswith('/api/attachments/') and a.get('userName')=='송민석' and a.get('patrolId') is None)
okB=(b.get('status')=='linked' and b.get('statusLabel')=='순회점검 연계' and int(b.get('patrolId') or 0)==iid and b.get('level')=='mid')
print('|'.join(['ok' if okA else 'bad','ok' if okB else 'bad',str(a.get('id')),str(b.get('id'))]))
PY
)
c_rv_photo=$(curl -s -o /dev/null -w "%{http_code}" -b "$B" "$BASE$(jget "$WORK/rv_new.json" "d['opinion']['photoUrl']")")
check "23-2" "201|201|ok|ok|200" "$c_rv_new|$c_rv_link|$(echo "$rv_new_chk" | cut -d'|' -f1)|$(echo "$rv_new_chk" | cut -d'|' -f2)|$c_rv_photo" "의견 등록: 연계 없음 201(id=$RVID · 검토 중 · 위험 상 · 자필 서명 PNG 저장 · 사진 첨부) · 순회점검 연계 201(id=$RVID2 · 상태 linked · patrolId=$IID) · 첨부 사진 200"

# 23-4 상세 — 연계 순회점검 정보 포함 · 필터/검증
curl -s -b "$A" "$BASE/api/risk-opinions/$RVID2" -o "$WORK/rv_get.json"
curl -s -b "$A" "$BASE/api/risk-opinions?status=linked" -o "$WORK/rv_list_linked.json"
curl -s -b "$A" "$BASE/api/risk-opinions?level=high" -o "$WORK/rv_list_high.json"
c_rv_badst=$(curl -s -o "$WORK/rv_badst.json" -w "%{http_code}" -b "$A" "$BASE/api/risk-opinions?status=zzz")
c_rv_none=$(curl -s -o "$WORK/rv_none.json" -w "%{http_code}" -b "$A" "$BASE/api/risk-opinions/999999")
rv_get_chk=$(python3 - "$WORK/rv_get.json" "$WORK/rv_list_linked.json" "$WORK/rv_list_high.json" "$IID" "$RVID2" "$RVID" <<'PY'
import json,sys
g=json.load(open(sys.argv[1],encoding='utf-8')); ll=json.load(open(sys.argv[2],encoding='utf-8'))['opinions']; lh=json.load(open(sys.argv[3],encoding='utf-8'))['opinions']
iid=int(sys.argv[4]); id2=int(sys.argv[5]); id1=int(sys.argv[6])
has=lambda xs,i: any(int(x['id'])==i for x in xs)
ok=(g.get('opinion',{}).get('status')=='linked' and (g.get('patrol') or {}).get('id')==iid and g['patrol'].get('zone') and has(ll,id2) and has(lh,id1) and g.get('opinion',{}).get('createdLabel'))
print(('ok' if ok else 'bad')+'|'+(g.get('patrol') or {}).get('zone',''))
PY
)
check "23-4" "ok|400|BAD_STATUS|404|NOT_FOUND" "$(echo "$rv_get_chk" | cut -d'|' -f1)|$c_rv_badst|$(jget "$WORK/rv_badst.json" "d.get('code','')")|$c_rv_none|$(jget "$WORK/rv_none.json" "d.get('code','')")" "의견 상세·필터: 연계 순회점검 정보(zone=$(echo "$rv_get_chk" | cut -d'|' -f2)) 포함 · status=linked/level=high 필터 노출 · 잘못된 상태 400 BAD_STATUS · 없는 번호 404"

# 23-5 관리자 조치 — 일반 403 · 조치 완료 시 조치결과 필수 · 조치 완료·조치자·일시 기록 · 연계 해제 시 검토 중 복귀
c_rv_p_b=$(curl -s -o "$WORK/rv_p_b.json" -w "%{http_code}" -b "$B" -X PATCH -H "Content-Type: application/json" -d '{"status":"resolved","actionResult":"x"}' "$BASE/api/risk-opinions/$RVID")
c_rv_p_noact=$(curl -s -o "$WORK/rv_p_noact.json" -w "%{http_code}" -b "$A" -X PATCH -H "Content-Type: application/json" -d '{"status":"resolved"}' "$BASE/api/risk-opinions/$RVID")
c_rv_p_ok=$(curl -s -o "$WORK/rv_p_ok.json" -w "%{http_code}" -b "$A" -X PATCH -H "Content-Type: application/json" -d '{"status":"resolved","actionResult":"정문 LED 조명 2개 교체 및 반사판 보강 완료"}' "$BASE/api/risk-opinions/$RVID")
c_rv_p_unlink=$(curl -s -o "$WORK/rv_p_unlink.json" -w "%{http_code}" -b "$A" -X PATCH -H "Content-Type: application/json" -d '{"patrolId":null}' "$BASE/api/risk-opinions/$RVID2")
rv_upd_chk=$(python3 - "$WORK/rv_p_ok.json" "$WORK/rv_p_unlink.json" <<'PY'
import json,sys
r=json.load(open(sys.argv[1],encoding='utf-8'))['opinion']; u=json.load(open(sys.argv[2],encoding='utf-8'))['opinion']
ok=(r.get('status')=='resolved' and r.get('statusLabel')=='조치 완료' and 'LED' in r.get('actionResult','') and r.get('actionBy')=='김도현' and r.get('actionAt') and r.get('actionLabel'))
ok2=(u.get('patrolId') is None and u.get('status')=='open' and u.get('statusLabel')=='검토 중')
print('|'.join(['ok' if ok else 'bad','ok' if ok2 else 'bad',(r.get('actionBy') or '')]))
PY
)
check "23-5" "403|FORBIDDEN|400|EMPTY_ACTION|200|ok|ok" "$c_rv_p_b|$(jget "$WORK/rv_p_b.json" "d.get('code','')")|$c_rv_p_noact|$(jget "$WORK/rv_p_noact.json" "d.get('code','')")|$c_rv_p_ok|$(echo "$rv_upd_chk" | cut -d'|' -f1)|$(echo "$rv_upd_chk" | cut -d'|' -f2)" "관리자 조치: 일반 403 · 조치결과 없이 완료 400 EMPTY_ACTION · 조치 완료 200(조치자 $(echo "$rv_upd_chk" | cut -d'|' -f3) · 조치일시 기록) · 순회점검 연계 해제 시 상태 open 복귀"
# 23-5b 다시 순회점검 연계 — patrolId 지정 시 상태 linked 복귀
c_rv_relink=$(curl -s -o "$WORK/rv_relink.json" -w "%{http_code}" -b "$A" -X PATCH -H "Content-Type: application/json" -d "{\"patrolId\":$IID}" "$BASE/api/risk-opinions/$RVID2")
check "23-5b" "200|linked|$IID" "$c_rv_relink|$(jget "$WORK/rv_relink.json" "d['opinion']['status']")|$(jget "$WORK/rv_relink.json" "d['opinion']['patrolId']")" "순회점검 재연계(PATCH patrolId=$IID): 200 · 상태 linked 복귀 · patrolId=$IID"


# 23-6 CSV — 일반 403 · 관리자 200 · BOM · 헤더·행 내용(조치결과·자필서명 제출)
c_rv_csv_b=$(curl -s -o /dev/null -w "%{http_code}" -b "$B" "$BASE/api/risk-opinions/export.csv")
c_rv_csv=$(curl -s -D "$WORK/rvcsv.headers" -o "$WORK/rv.csv" -w "%{http_code}" -b "$A" "$BASE/api/risk-opinions/export.csv")
rv_csv_chk=$(python3 - "$WORK/rv.csv" "$RVID" <<'PY'
import sys,csv,io
raw=open(sys.argv[1],'rb').read(); rid=sys.argv[2]
bom=(raw[:3]==b'\xef\xbb\xbf')
rows=list(csv.reader(io.StringIO(raw[3:].decode('utf-8'))))
head=rows[0] if rows else []
row=next((r for r in rows[1:] if r and r[0]==rid), None)
want=['번호','등록일시','상태','위험수준','구역','유해·위험요인','근로자의견','작성자','아이디','사번','부서','사진','연계순회점검','연계점검구역','조치결과·답변','조치자','조치일시','자필서명']
ok=(bom and head==want and row is not None and row[2]=='조치 완료' and row[3]=='상' and row[4]=='정문' and '[검증]' in row[5] and row[7]=='송민석' and row[11].endswith('/view') and 'LED' in row[14] and row[15]=='김도현' and row[17]=='제출')
print(('ok' if ok else 'bad')+'|'+str(len(rows)-1))
PY
)
rvcsv_ct=$(grep -i '^content-type:' "$WORK/rvcsv.headers" | tr -d '\r' | awk '{print $2}')
rvcsv_fn=$(grep -i '^content-disposition:' "$WORK/rvcsv.headers" | tr -d '\r' | grep -c 'filename="hs2-risk-opinions.csv"')
check "23-6" "403|200|text/csv;|1|ok" "$c_rv_csv_b|$c_rv_csv|$rvcsv_ct|$rvcsv_fn|$(echo "$rv_csv_chk" | cut -d'|' -f1)" "의견청취 CSV: 일반 403 · 관리자 200 · UTF-8 BOM · 헤더 18열 일치 · $(echo "$rv_csv_chk" | cut -d'|' -f2)행(조치 완료·조치결과·조치자·자필서명 제출 포함)"

echo "=== [24] 안전지킴이 활동일지 — 6대 항목 원탭·자필 서명·관리자 확인·CSV (v29) ==="
# 24-1 권한·검증 — 비로그인 401 · 서명·항목·근무조·활동일·구역·사진
c_kp_unauth=$(curl -s -o /dev/null -w "%{http_code}" "$BASE/api/keeper-logs")
c_kp_csv_unauth=$(curl -s -o /dev/null -w "%{http_code}" "$BASE/api/keeper-logs/export.csv")
c_kp_nosig=$(curl -s -o "$WORK/kp_nosig.json" -w "%{http_code}" -b "$B" -H "Content-Type: application/json" -d "{\"logDate\":\"$TODAY_KST\",\"shift\":\"주간\",\"zone\":\"검색대\",\"items\":{\"ppe\":\"ok\"}}" "$BASE/api/keeper-logs")
c_kp_baditem=$(curl -s -o "$WORK/kp_baditem.json" -w "%{http_code}" -b "$B" -H "Content-Type: application/json" -d "{\"logDate\":\"$TODAY_KST\",\"shift\":\"주간\",\"zone\":\"검색대\",\"items\":{\"ppe\":\"great\"},\"signatureData\":\"$PNG_DATAURL\"}" "$BASE/api/keeper-logs")
c_kp_badshift=$(curl -s -o "$WORK/kp_badshift.json" -w "%{http_code}" -b "$B" -H "Content-Type: application/json" -d "{\"logDate\":\"$TODAY_KST\",\"shift\":\"새벽\",\"zone\":\"검색대\",\"items\":{\"ppe\":\"ok\"},\"signatureData\":\"$PNG_DATAURL\"}" "$BASE/api/keeper-logs")
c_kp_baddate=$(curl -s -o "$WORK/kp_baddate.json" -w "%{http_code}" -b "$B" -H "Content-Type: application/json" -d "{\"logDate\":\"2026-13-40\",\"shift\":\"주간\",\"zone\":\"검색대\",\"items\":{\"ppe\":\"ok\"},\"signatureData\":\"$PNG_DATAURL\"}" "$BASE/api/keeper-logs")
c_kp_nozone=$(curl -s -o "$WORK/kp_nozone.json" -w "%{http_code}" -b "$B" -H "Content-Type: application/json" -d "{\"logDate\":\"$TODAY_KST\",\"shift\":\"주간\",\"zone\":\"\",\"items\":{\"ppe\":\"ok\"},\"signatureData\":\"$PNG_DATAURL\"}" "$BASE/api/keeper-logs")
c_kp_badphoto=$(curl -s -o "$WORK/kp_badphoto.json" -w "%{http_code}" -b "$B" -H "Content-Type: application/json" -d "{\"logDate\":\"$TODAY_KST\",\"shift\":\"주간\",\"zone\":\"검색대\",\"items\":{\"ppe\":\"ok\"},\"photoAttachmentId\":999999,\"signatureData\":\"$PNG_DATAURL\"}" "$BASE/api/keeper-logs")
check "24-1" "401|401|400|EMPTY_SIGNATURE|400|BAD_ITEM|400|BAD_SHIFT|400|BAD_DATE|400|EMPTY_ZONE|400|BAD_PHOTO" "$c_kp_unauth|$c_kp_csv_unauth|$c_kp_nosig|$(jget "$WORK/kp_nosig.json" "d.get('code','')")|$c_kp_baditem|$(jget "$WORK/kp_baditem.json" "d.get('code','')")|$c_kp_badshift|$(jget "$WORK/kp_badshift.json" "d.get('code','')")|$c_kp_baddate|$(jget "$WORK/kp_baddate.json" "d.get('code','')")|$c_kp_nozone|$(jget "$WORK/kp_nozone.json" "d.get('code','')")|$c_kp_badphoto|$(jget "$WORK/kp_badphoto.json" "d.get('code','')")" "안전지킴이 권한·검증: 비로그인 401(목록·CSV) · 서명 누락 EMPTY_SIGNATURE · 잘못된 항목값 BAD_ITEM · 잘못된 근무조 BAD_SHIFT · 잘못된 활동일 BAD_DATE · 빈 구역 EMPTY_ZONE · 없는 사진 BAD_PHOTO → 400"

# 24-2 활동일지 제출 — 6대 항목(4 양호·1 주의·1 불량) · 자필 서명 · 사진 · 기본 미입력 항목은 양호
cat > "$WORK/kp_body.json" <<JSON
{"logDate":"$TODAY_KST","shift":"주간","zone":"검색대","items":{"ppe":"ok","equip":"warn","floor":"ok","fire":"ok","exit":"bad","thermal":"ok"},"guidance":"[검증] 검색대 벨트 커버 이완 안내 및 정비 요청","notes":"[검증] 특이사항 없음","photoAttachmentId":$P1,"signatureData":"$PNG_DATAURL"}
JSON
c_kp_new=$(curl -s -o "$WORK/kp_new.json" -w "%{http_code}" -b "$B" -H "Content-Type: application/json" -d @"$WORK/kp_body.json" "$BASE/api/keeper-logs")
KPID=$(jget "$WORK/kp_new.json" "d['log']['id']")
c_kp_def=$(curl -s -o "$WORK/kp_def.json" -w "%{http_code}" -b "$B" -H "Content-Type: application/json" -d "{\"logDate\":\"$TODAY_KST\",\"shift\":\"야간\",\"zone\":\"정문\",\"items\":{\"equip\":\"warn\"},\"signatureData\":\"$PNG_DATAURL\"}" "$BASE/api/keeper-logs")
KPID2=$(jget "$WORK/kp_def.json" "d['log']['id']")
kp_new_chk=$(python3 - "$WORK/kp_new.json" "$WORK/kp_def.json" <<'PY'
import json,sys
l=json.load(open(sys.argv[1],encoding='utf-8'))['log']; d=json.load(open(sys.argv[2],encoding='utf-8'))['log']
it=l.get('items',{}); di=d.get('items',{})
ok=(l.get('status')=='pending' and l.get('statusLabel')=='확인 대기' and it=={'ppe':'ok','equip':'warn','floor':'ok','fire':'ok','exit':'bad','thermal':'ok'}
    and l.get('issues')==2 and l.get('counts')=={'ok':4,'warn':1,'bad':1} and l.get('signatureData','').startswith('data:image/png;base64,')
    and l.get('userName')=='송민석' and l.get('photoUrl','').startswith('/api/attachments/') and l.get('guidance','').startswith('[검증]'))
ok2=(di.get('equip')=='warn' and di.get('ppe')=='ok' and di.get('exit')=='ok' and d.get('issues')==1)
print('|'.join(['ok' if ok else 'bad','ok' if ok2 else 'bad',str(l.get('id')),str(d.get('id'))]))
PY
)
check "24-2" "201|201|ok|ok" "$c_kp_new|$c_kp_def|$(echo "$kp_new_chk" | cut -d'|' -f1)|$(echo "$kp_new_chk" | cut -d'|' -f2)" "활동일지 제출 201(id=$KPID · 확인 대기 · 4양호/1주의/1불량 · 주의·불량 2건 · 자필 서명·사진 저장) · 항목 일부만 보내면 나머지 양호(야간 정문 주의 1건, id=$KPID2)"

# 24-3 목록·필터 — 상태(pending) · 활동일(date) · 잘못된 값 400 · 없는 번호 404
curl -s -b "$A" "$BASE/api/keeper-logs?status=pending" -o "$WORK/kp_list_pending.json"
curl -s -b "$A" "$BASE/api/keeper-logs?date=$TODAY_KST" -o "$WORK/kp_list_date.json"
c_kp_badst=$(curl -s -o "$WORK/kp_badst.json" -w "%{http_code}" -b "$A" "$BASE/api/keeper-logs?status=zzz")
c_kp_baddf=$(curl -s -o "$WORK/kp_baddf.json" -w "%{http_code}" -b "$A" "$BASE/api/keeper-logs?date=2026-99-99")
c_kp_none=$(curl -s -o "$WORK/kp_none.json" -w "%{http_code}" -b "$A" "$BASE/api/keeper-logs/999999")
kp_list_chk=$(python3 - "$WORK/kp_list_pending.json" "$WORK/kp_list_date.json" "$KPID" <<'PY'
import json,sys
a=json.load(open(sys.argv[1],encoding='utf-8')); b=json.load(open(sys.argv[2],encoding='utf-8')); pid=int(sys.argv[3])
has=lambda xs: any(int(x['id'])==pid for x in xs)
s=a.get('summary',{})
ok=(has(a.get('logs',[])) and has(b.get('logs',[])) and all(k in s for k in ('total','pending','confirmed','today')) and s['total']>=2 and s['today']>=2 and isinstance(a.get('items'),list) and len(a['items'])==6)
print(('ok' if ok else 'bad')+'|'+str(s.get('total'))+'|'+str(s.get('pending')))
PY
)
check "24-3" "ok|400|BAD_STATUS|400|BAD_DATE|404|NOT_FOUND" "$(echo "$kp_list_chk" | cut -d'|' -f1)|$c_kp_badst|$(jget "$WORK/kp_badst.json" "d.get('code','')")|$c_kp_baddf|$(jget "$WORK/kp_baddf.json" "d.get('code','')")|$c_kp_none|$(jget "$WORK/kp_none.json" "d.get('code','')")" "일지 목록·필터: status=pending·date=오늘 노출 · 요약(전체 $(echo "$kp_list_chk" | cut -d'|' -f2) · 대기 $(echo "$kp_list_chk" | cut -d'|' -f3)) · 6대 항목 메타 · 잘못된 상태/날짜 400 · 없는 번호 404"

# 24-4 관리자 확인 — 일반 403 · 확인 코멘트·확인자·확인일시 기록 · 중복 확인 unchanged
c_kp_c_b=$(curl -s -o "$WORK/kp_c_b.json" -w "%{http_code}" -b "$B" -X PATCH -H "Content-Type: application/json" -d '{"comment":"x"}' "$BASE/api/keeper-logs/$KPID/confirm")
c_kp_c=$(curl -s -o "$WORK/kp_c.json" -w "%{http_code}" -b "$A" -X PATCH -H "Content-Type: application/json" -d '{"comment":"현장 확인 완료 — 벨트 커버 정비 요청 접수"}' "$BASE/api/keeper-logs/$KPID/confirm")
c_kp_c2=$(curl -s -o "$WORK/kp_c2.json" -w "%{http_code}" -b "$A" -X PATCH -H "Content-Type: application/json" -d '{"comment":"다시"}' "$BASE/api/keeper-logs/$KPID/confirm")
curl -s -b "$A" "$BASE/api/keeper-logs/$KPID" -o "$WORK/kp_get.json"
kp_conf_chk=$(python3 - "$WORK/kp_c.json" "$WORK/kp_c2.json" "$WORK/kp_get.json" <<'PY'
import json,sys
c=json.load(open(sys.argv[1],encoding='utf-8')); c2=json.load(open(sys.argv[2],encoding='utf-8')); g=json.load(open(sys.argv[3],encoding='utf-8'))['log']
l=c.get('log',{})
ok=(l.get('status')=='confirmed' and l.get('statusLabel')=='확인 완료' and l.get('confirmedBy')=='김도현' and l.get('confirmedAt') and l.get('confirmComment','').startswith('현장 확인 완료') and l.get('confirmedLabel'))
ok2=(c2.get('unchanged') is True and c2.get('log',{}).get('confirmedBy')=='김도현' and (c2.get('log',{}).get('confirmComment') or '').startswith('현장 확인 완료'))
ok3=(g.get('status')=='confirmed' and g.get('confirmedBy')=='김도현')
print('|'.join(['ok' if ok else 'bad','ok' if ok2 else 'bad','ok' if ok3 else 'bad',(l.get('confirmedBy') or '')]))
PY
)
check "24-4" "403|FORBIDDEN|200|ok|ok|ok" "$c_kp_c_b|$(jget "$WORK/kp_c_b.json" "d.get('code','')")|$c_kp_c|$(echo "$kp_conf_chk" | cut -d'|' -f1)|$(echo "$kp_conf_chk" | cut -d'|' -f2)|$(echo "$kp_conf_chk" | cut -d'|' -f3)" "관리자 일지 확인: 일반 403 · 확인 완료 200(확인자 $(echo "$kp_conf_chk" | cut -d'|' -f4) · 확인일시·코멘트 저장) · 이미 확인된 일지 재요청 unchanged=true(코멘트 유지) · 상세 반영"

# 24-5 CSV — 일반 403 · 관리자 200 · BOM · 헤더 23열·행 내용
c_kp_csv_b=$(curl -s -o /dev/null -w "%{http_code}" -b "$B" "$BASE/api/keeper-logs/export.csv")
c_kp_csv=$(curl -s -D "$WORK/kpcsv.headers" -o "$WORK/kp.csv" -w "%{http_code}" -b "$A" "$BASE/api/keeper-logs/export.csv")
kp_csv_chk=$(python3 - "$WORK/kp.csv" "$KPID" <<'PY'
import sys,csv,io
raw=open(sys.argv[1],'rb').read(); pid=sys.argv[2]
bom=(raw[:3]==b'\xef\xbb\xbf')
rows=list(csv.reader(io.StringIO(raw[3:].decode('utf-8'))))
head=rows[0] if rows else []
row=next((r for r in rows[1:] if r and r[0]==pid), None)
want=['번호','활동일','근무조','구역','지킴이','아이디','사번','부서','① 개인보호구 착용','② 검색대·장비 안전','③ 통로·바닥 전도예방','④ 화재·난방기구','⑤ 비상구·소화기','⑥ 한랭·온열질환 예방','계도·시정 내용','특이사항','사진','자필서명','확인상태','확인 코멘트','확인자','확인일시','제출일시']
ok=(bom and head==want and row is not None and row[2]=='주간' and row[3]=='검색대' and row[4]=='송민석' and row[8]=='양호' and row[9]=='주의' and row[10]=='양호' and row[12]=='불량' and row[14].startswith('[검증]') and row[16].endswith('/view') and row[17]=='제출' and row[18]=='확인 완료' and '현장 확인 완료' in row[19] and row[20]=='김도현' and row[21])
print(('ok' if ok else 'bad')+'|'+str(len(rows)-1))
PY
)
kpcsv_ct=$(grep -i '^content-type:' "$WORK/kpcsv.headers" | tr -d '\r' | awk '{print $2}')
kpcsv_fn=$(grep -i '^content-disposition:' "$WORK/kpcsv.headers" | tr -d '\r' | grep -c 'filename="hs2-keeper-logs.csv"')
check "24-5" "403|200|text/csv;|1|ok" "$c_kp_csv_b|$c_kp_csv|$kpcsv_ct|$kpcsv_fn|$(echo "$kp_csv_chk" | cut -d'|' -f1)" "안전지킴이 CSV: 일반 403 · 관리자 200 · UTF-8 BOM · 헤더 23열 일치 · $(echo "$kp_csv_chk" | cut -d'|' -f2)행(6대 항목 양호/주의/불량 · 서명 제출 · 확인 완료/확인자 포함)"

echo "=== [25] v29 연동 — 보고서·통계 집계 · 보고서 CSV · 전체 백업 · 홈 실시간 건수 · 활동 이력 ==="
# 25-1 보고서 요약에 신규 3종 집계(오늘 KST 기준)
curl -s -b "$B" "$BASE/api/reports/summary?start=$TODAY_KST&end=$TODAY_KST" -o "$WORK/rep_v29.json"
rep_v29=$(python3 - "$WORK/rep_v29.json" <<'PY'
import json,sys
d=json.load(open(sys.argv[1],encoding='utf-8'))
p=d.get('proposals',{}); r=d.get('riskOpinions',{}); k=d.get('keeperLogs',{}); teams=d.get('teams',[])
okp=(p.get('total',0)>=1 and p.get('adopted',0)>=1 and p.get('adoptRate')==round(p['adopted']/p['total']*100) and p.get('avgScore')==88 and p.get('grades',{}).get('A',0)>=1 and any(s['key']=='adopted' for s in p.get('byStatus',[])) and any(c['category']=='시설·설비' for c in p.get('byCategory',[])))
okr=(r.get('total',0)>=2 and r.get('resolved',0)>=1 and r.get('linked',0)>=1 and r.get('high',0)>=1 and r.get('mid',0)>=1 and r.get('resolveRate')==round(r['resolved']/r['total']*100) and r.get('photos',0)>=1 and r.get('linkedPatrol',0)>=1 and len(r.get('byLevel',[]))==3 and any(s['key']=='linked' for s in r.get('byStatus',[])))
okk=(k.get('total',0)>=2 and k.get('confirmed',0)>=1 and k.get('pending',0)>=1 and k.get('days',0)>=1 and k.get('warn',0)>=2 and k.get('bad',0)>=1 and len(k.get('byItem',[]))==6 and any(i['key']=='equip' and i['warn']>=2 for i in k['byItem']) and k.get('confirmRate')==round(k['confirmed']/k['total']*100))
okt=bool(teams) and all(all(x in t for x in ('proposals','risks','keeper')) for t in teams)
print('|'.join(['ok' if x else 'bad' for x in (okp,okr,okk,okt)])+'|'+str(p.get('total'))+'|'+str(r.get('total'))+'|'+str(k.get('total')))
PY
)
check "25-1" "ok|ok|ok|ok" "$(echo "$rep_v29" | cut -d'|' -f1-4)" "보고서 요약 v29: 개선제안($(echo "$rep_v29" | cut -d'|' -f5)건·채택률/등급/평균점수/분류) · 의견청취($(echo "$rep_v29" | cut -d'|' -f6)건·조치율/위험수준/사진/연계) · 안전지킴이($(echo "$rep_v29" | cut -d'|' -f7)건·확인율/6대 항목 주의·불량) · 팀별 요약에 신규 3종 열 포함"

# 25-2 보고서 CSV에 v29 섹션 포함 · 일반 계정도 내보내기 200
c_rep_csv_v29=$(curl -s -o "$WORK/rep_v29.csv" -w "%{http_code}" -b "$B" "$BASE/api/reports/summary.csv?start=$TODAY_KST&end=$TODAY_KST")
rep_csv_v29=$(python3 - "$WORK/rep_v29.csv" <<'PY'
import sys
raw=open(sys.argv[1],'rb').read()
ok=(raw[:3]==b'\xef\xbb\xbf')
txt=raw[3:].decode('utf-8')
need=['산안위 개선제안','위험성평가 의견청취','안전지킴이 활동보고서','[산안위 개선제안 등급 심사]','[위험성평가 의견청취]','[안전지킴이 활동보고서]','등급 S','6대 점검항목','인원,순회점검,이슈,TBM 참여,개선제안,의견청취,안전지킴이']
ok=ok and all(n in txt for n in need)
print(('ok' if ok else 'bad'))
PY
)
check "25-2" "200|ok" "$c_rep_csv_v29|$(echo "$rep_csv_v29")" "보고서 CSV v29 섹션: 핵심 지표 3줄 + [산안위 개선제안 등급 심사]·[위험성평가 의견청취]·[안전지킴이 활동보고서] + 팀 표 신규 열 포함"

# 25-3 전체 백업 JSON에 신규 3종 포함(자필 서명 포함 · 비번 해시 없음)
curl -s -b "$A" "$BASE/api/admin/backup.json" -o "$WORK/backup_v29.json"
bk_v29=$(python3 - "$WORK/backup_v29.json" "$PPV29" "$RVID" "$KPID" <<'PY'
import json,sys
d=json.load(open(sys.argv[1],encoding='utf-8')); pp,rv,kp=sys.argv[2],sys.argv[3],sys.argv[4]
c=d.get('meta',{}).get('counts',{})
ok=(d.get('meta',{}).get('formatVersion')==3 and c.get('safetyProposals')==len(d.get('safetyProposals',[])) and c.get('riskOpinions')==len(d.get('riskOpinions',[])) and c.get('keeperLogs')==len(d.get('keeperLogs',[])) and c.get('safetyProposals',0)>=1 and c.get('riskOpinions',0)>=2 and c.get('keeperLogs',0)>=2)
p=next((x for x in d.get('safetyProposals',[]) if str(x.get('id'))==pp), None)
r=next((x for x in d.get('riskOpinions',[]) if str(x.get('id'))==rv), None)
k=next((x for x in d.get('keeperLogs',[]) if str(x.get('id'))==kp), None)
ok2=(p and p.get('grade')=='A' and p.get('score')==88 and p.get('authorLoginId')=='ms.song' and r and r.get('signatureData','').startswith('data:image/png;base64,') and r.get('actionBy')=='김도현' and k and k.get('items',{}).get('equip')=='warn' and k.get('items',{}).get('exit')=='bad' and k.get('signatureData','').startswith('data:image/png;base64,') and k.get('confirmedBy')=='김도현')
txt=json.dumps(d)
ok3=('password_hash' not in txt and 'Tss-admin-2026!' not in txt)
print('|'.join(['ok' if x else 'bad' for x in (ok,ok2,ok3)])+'|'+str(c.get('safetyProposals'))+'|'+str(c.get('riskOpinions'))+'|'+str(c.get('keeperLogs')))
PY
)
check "25-3" "ok|ok|ok" "$(echo "$bk_v29" | cut -d'|' -f1-3)" "전체 백업 v3: counts(safetyProposals=$(echo "$bk_v29" | cut -d'|' -f4) · riskOpinions=$(echo "$bk_v29" | cut -d'|' -f5) · keeperLogs=$(echo "$bk_v29" | cut -d'|' -f6)) = 배열 길이 · 심사 결과·자필 서명 이미지·조치/확인 정보 포함 · 비밀번호 해시 없음"

# 25-4 홈 4대 실무 실시간 건수 — /api/work-summary(비로그인 401) · bootstrap.work 포함 · 목록 집계와 일치
c_ws_unauth=$(curl -s -o /dev/null -w "%{http_code}" "$BASE/api/work-summary")
c_ws=$(curl -s -o "$WORK/ws.json" -w "%{http_code}" -b "$B" "$BASE/api/work-summary")
curl -s -b "$B" "$BASE/api/bootstrap" -o "$WORK/boot_v29.json"
curl -s -b "$B" "$BASE/api/proposals" -o "$WORK/ws_pp.json"
curl -s -b "$B" "$BASE/api/risk-opinions" -o "$WORK/ws_rv.json"
curl -s -b "$B" "$BASE/api/keeper-logs" -o "$WORK/ws_kp.json"
ws_chk=$(python3 - "$WORK/ws.json" "$WORK/boot_v29.json" "$WORK/ws_pp.json" "$WORK/ws_rv.json" "$WORK/ws_kp.json" <<'PY'
import json,sys
w=json.load(open(sys.argv[1],encoding='utf-8')); b=json.load(open(sys.argv[2],encoding='utf-8')); pp=json.load(open(sys.argv[3],encoding='utf-8')); rv=json.load(open(sys.argv[4],encoding='utf-8')); kp=json.load(open(sys.argv[5],encoding='utf-8'))
ok1=(w.get('ok') is True and w['proposals']['total']==pp['summary']['total'] and w['proposals']['pending']==pp['summary']['submitted']+pp['summary']['reviewing'] and w['risk']['total']==rv['summary']['total'] and w['risk']['pending']==rv['summary']['open']+rv['summary']['linked'] and w['keeper']['total']==kp['summary']['total'] and w['keeper']['today']==kp['summary']['today'] and w['keeper']['pending']==kp['summary']['pending'] and 'pending' in w.get('tbm',{}))
ok2=(b.get('work',{}).get('proposals',{}).get('total')==w['proposals']['total'] and b.get('tbmPending')==w['tbm']['pending'])
print('|'.join(['ok' if x else 'bad' for x in (ok1,ok2)])+'|'+str(w['proposals']['total'])+'|'+str(w['risk']['total'])+'|'+str(w['keeper']['total'])+'|'+str(w['tbm']['pending']))
PY
)
check "25-4" "401|200|ok|ok" "$c_ws_unauth|$c_ws|$(echo "$ws_chk" | cut -d'|' -f1)|$(echo "$ws_chk" | cut -d'|' -f2)" "홈 실시간 건수(/api/work-summary): 비로그인 401 · 일반 계정 200 — 개선제안 $(echo "$ws_chk" | cut -d'|' -f3)·의견 $(echo "$ws_chk" | cut -d'|' -f4)·지킴이 $(echo "$ws_chk" | cut -d'|' -f5)·TBM 미서명 $(echo "$ws_chk" | cut -d'|' -f6) · 목록 집계·bootstrap.work 일치"

# 25-5 활동 이력(감사로그) — 신규 카테고리 proposal·risk·keeper 라벨·대상
curl -s -b "$A" "$BASE/api/admin/activity?category=proposal&limit=100" -o "$WORK/act_pp.json"
curl -s -b "$A" "$BASE/api/admin/activity?category=risk&limit=100" -o "$WORK/act_rv.json"
curl -s -b "$A" "$BASE/api/admin/activity?category=keeper&limit=100" -o "$WORK/act_kp.json"
curl -s -b "$A" "$BASE/api/admin/activity?category=all&limit=200" -o "$WORK/act_all_v29.json"
act_v29=$(python3 - "$WORK/act_pp.json" "$WORK/act_rv.json" "$WORK/act_kp.json" "$WORK/act_all_v29.json" <<'PY'
import json,sys
pp=json.load(open(sys.argv[1],encoding='utf-8')); rv=json.load(open(sys.argv[2],encoding='utf-8')); kp=json.load(open(sys.argv[3],encoding='utf-8')); allx=json.load(open(sys.argv[4],encoding='utf-8'))
def acts(d): return {x['action']:x for x in d.get('logs',[])}
a1=acts(pp); a2=acts(rv); a3=acts(kp)
ok1=('proposal.create' in a1 and 'proposal.review' in a1 and 'proposal.export' in a1 and a1['proposal.review']['actionLabel']=='개선제안 등급 심사' and a1['proposal.review']['targetLabel'].startswith('개선제안 #') and a1['proposal.review']['category']=='proposal' and '등급=A' in a1['proposal.review']['detailText'])
ok2=('risk.create' in a2 and 'risk.update' in a2 and 'risk.export' in a2 and a2['risk.update']['actionLabel']=='위험성평가 의견 조치' and a2['risk.update']['targetLabel'].startswith('의견청취 #') and a2['risk.update']['category']=='risk')
ok3=('keeper.create' in a3 and 'keeper.confirm' in a3 and 'keeper.export' in a3 and a3['keeper.confirm']['actionLabel']=='활동보고서 확인' and a3['keeper.confirm']['targetLabel'].startswith('안전지킴이 #') and a3['keeper.confirm']['category']=='keeper')
cats={c['key']:c['label'] for c in allx.get('categories',[])}
ok4=(cats.get('proposal')=='개선제안' and cats.get('risk')=='의견청취' and cats.get('keeper')=='안전지킴이')
print('|'.join(['ok' if x else 'bad' for x in (ok1,ok2,ok3,ok4)])+'|'+str(len(pp.get('logs',[])))+'|'+str(len(rv.get('logs',[])))+'|'+str(len(kp.get('logs',[]))))
PY
)
check "25-5" "ok|ok|ok|ok" "$(echo "$act_v29" | cut -d'|' -f1-4)" "활동 이력 v29: 개선제안($(echo "$act_v29" | cut -d'|' -f5)건)·의견청취($(echo "$act_v29" | cut -d'|' -f6)건)·안전지킴이($(echo "$act_v29" | cut -d'|' -f7)건) 카테고리·라벨·대상(개선제안 #n/의견청취 #n/안전지킴이 #n)·상세(등급=A) 확인"

echo "=== [26] v33 공식 양식 2종 — 위험요인 조사 21문항 · 산안위 등급 심사표 ==="
# 26-1 위험요인 조사 21문항 — 형식 검증 · 저장 · 공식 양식 CSV(공식 열 순서)
python3 - "$WORK" "$PNG_DATAURL" "$TODAY_KST" <<'PY'
import json,sys
w,png,today=sys.argv[1],sys.argv[2],sys.argv[3]
items=[{"no":i,"answer":"ok"} for i in range(1,22)]
items[2].update({"answer":"bad","problem":"[검증] 장비 열기로 고온 노출","severity":"high"})
items[13].update({"answer":"bad","problem":"[검증] 작업 발판 추락 위험","severity":"mid"})
base={"zone":"검색대","hazard":"[검증] 21문항 점검표 위험요인","level":"high","opinion":"환기·난간 조치 요청","signatureData":png,"orgPath":"시설보안팀 > 검색대파트","workerName":"송민석","checkDate":today,"place":"검색대 순회점검"}
json.dump({**base,"checklist":items[:5]}, open(w+"/rv_v1.json","w"), ensure_ascii=False)
bad=[dict(x) for x in items]; bad[2]={"no":3,"answer":"bad","problem":"","severity":"high"}
json.dump({**base,"checklist":bad}, open(w+"/rv_v2.json","w"), ensure_ascii=False)
bad=[dict(x) for x in items]; bad[2]={"no":3,"answer":"bad","problem":"열기","severity":""}
json.dump({**base,"checklist":bad}, open(w+"/rv_v3.json","w"), ensure_ascii=False)
json.dump({**base,"checklist":items}, open(w+"/rv_ok.json","w"), ensure_ascii=False)
PY
c_rv33_v1=$(curl -s -o "$WORK/rv33_v1.json" -w "%{http_code}" -b "$B" -H "Content-Type: application/json" -d @"$WORK/rv_v1.json" "$BASE/api/risk-opinions")
c_rv33_v2=$(curl -s -o "$WORK/rv33_v2.json" -w "%{http_code}" -b "$B" -H "Content-Type: application/json" -d @"$WORK/rv_v2.json" "$BASE/api/risk-opinions")
c_rv33_v3=$(curl -s -o "$WORK/rv33_v3.json" -w "%{http_code}" -b "$B" -H "Content-Type: application/json" -d @"$WORK/rv_v3.json" "$BASE/api/risk-opinions")
c_rv33_ok=$(curl -s -o "$WORK/rv33_ok.json" -w "%{http_code}" -b "$B" -H "Content-Type: application/json" -d @"$WORK/rv_ok.json" "$BASE/api/risk-opinions")
RVID33=$(jget "$WORK/rv33_ok.json" "d['opinion']['id']")
c_rv33_csv_b=$(curl -s -o /dev/null -w "%{http_code}" -b "$B" "$BASE/api/risk-opinions/export-checklist.csv")
c_rv33_csv=$(curl -s -D "$WORK/rv33csv.headers" -o "$WORK/rv33.csv" -w "%{http_code}" -b "$A" "$BASE/api/risk-opinions/export-checklist.csv")
rv33_chk=$(python3 - "$WORK/rv33_ok.json" "$WORK/rv33.csv" "$RVID33" <<'PY'
import json,sys,csv,io
op=json.load(open(sys.argv[1],encoding='utf-8'))['opinion']; rid=sys.argv[3]
raw=open(sys.argv[2],'rb').read(); bom=(raw[:3]==b'\xef\xbb\xbf')
rows=list(csv.reader(io.StringIO(raw[3:].decode('utf-8')))); head=rows[0]
want=['번호','점검일','소속','조사 업무 또는 점검 장소','근로자 성명','구분','점검내용','양호/불량','문제점/개선방향','위험정도','작성자','상태']
mine=[r for r in rows[1:] if r and r[0]==rid]
ok1=(op.get('orgPath')=='시설보안팀 > 검색대파트' and op.get('workerName')=='송민석' and op.get('checklist',{}).get('date') and op.get('checklist',{}).get('weekday') and op.get('checklist',{}).get('place')=='검색대 순회점검' and op.get('checklistSummary')=={'ok':19,'bad':2,'unanswered':0,'total':21})
ok2=(bom and head==want and len(mine)==21 and mine[2][5]=='3' and mine[2][7]=='불량' and '[검증] 장비 열기로 고온 노출' in mine[2][8] and mine[2][9]=='상' and mine[13][5]=='14' and mine[13][9]=='중' and mine[0][7]=='양호' and '근무자가 고온에 노출되는가?' in mine[2][6] and mine[0][2]=='시설보안팀 > 검색대파트' and mine[0][4]=='송민석')
print('|'.join(['ok' if x else 'bad' for x in (ok1,ok2)])+'|'+str(len(mine)))
PY
)
rv33_ct=$(grep -i '^content-type:' "$WORK/rv33csv.headers" | tr -d '\r' | awk '{print $2}')
rv33_fn=$(grep -i '^content-disposition:' "$WORK/rv33csv.headers" | tr -d '\r' | grep -c 'filename="hs2-risk-checklist.csv"')
check "26-1" "400|INCOMPLETE_CHECKLIST|400|EMPTY_CHECKLIST_PROBLEM|400|BAD_SEVERITY|201|ok|ok|403|200|text/csv;|1" "$c_rv33_v1|$(jget "$WORK/rv33_v1.json" "d.get('code','')")|$c_rv33_v2|$(jget "$WORK/rv33_v2.json" "d.get('code','')")|$c_rv33_v3|$(jget "$WORK/rv33_v3.json" "d.get('code','')")|$c_rv33_ok|$(echo "$rv33_chk" | cut -d'|' -f1)|$(echo "$rv33_chk" | cut -d'|' -f2)|$c_rv33_csv_b|$c_rv33_csv|$rv33_ct|$rv33_fn" "위험요인 조사 21문항(v33): 미선택 400 INCOMPLETE_CHECKLIST · 불량 문제점 누락 EMPTY_CHECKLIST_PROBLEM · 위험정도 누락 BAD_SEVERITY · 21문항 저장 201(양호 19·불량 2·소속·성명·점검일) · 공식 양식 CSV 403/200·BOM·헤더 12열·기록당 $(echo "$rv33_chk" | cut -d'|' -f3)행(구분·점검내용 공식 원문·양호/불량·문제점·위험정도)"

# 26-2 위원회 심사표 — 권한·점수 검증·다중 심사위원 절사평균(4명 유효 + 1명 제척 → 최고·최저 제외 평균 80점 = 다 등급)
c_pp33_new=$(curl -s -o "$WORK/pp33_new.json" -w "%{http_code}" -b "$B" -H "Content-Type: application/json" -d '{"title":"[v33 검증] 위원회 심사표 절사평균","category":"시설·설비","zone":"검색대","problem":"[v33] 문제","plan":"[v33] 방안","effect":"[v33] 효과"}' "$BASE/api/proposals")
PP33=$(jget "$WORK/pp33_new.json" "d['proposal']['id']")
c_pp33_b=$(curl -s -o "$WORK/pp33_b.json" -w "%{http_code}" -b "$B" -H "Content-Type: application/json" -d '{"reviewerName":"일반","scores":{}}' "$BASE/api/proposals/$PP33/reviews")
c_pp33_no=$(curl -s -o "$WORK/pp33_no.json" -w "%{http_code}" -b "$A" -H "Content-Type: application/json" -d '{"reviewerName":"","scores":{}}' "$BASE/api/proposals/$PP33/reviews")
c_pp33_bad=$(curl -s -o "$WORK/pp33_bad.json" -w "%{http_code}" -b "$A" -H "Content-Type: application/json" -d '{"reviewerName":"검증위원","scores":{"validity":7.25}}' "$BASE/api/proposals/$PP33/reviews")
python3 - "$WORK" <<'PY'
import json,sys
w=sys.argv[1]
rv=[("검증위원1",{"validity":15,"creativity":18,"efficiency":22,"contribution":20,"continuity":17,"effort":13},"최고점"),
    ("검증위원2",{"validity":12,"creativity":14,"efficiency":18,"contribution":19,"continuity":15,"effort":11},""),
    ("검증위원3",{"validity":9,"creativity":12,"efficiency":15,"contribution":14,"continuity":12,"effort":9},""),
    ("검증위원4",{"validity":6,"creativity":8,"efficiency":10,"contribution":11,"continuity":8,"effort":6},"최저점")]
for i,(n,s,m) in enumerate(rv,1):
    json.dump({"reviewerName":n,"reviewDate":"2026-12-22","scores":s,"memo":m}, open(f"{w}/pp33_r{i}.json","w"), ensure_ascii=False)
json.dump({"reviewerName":"검증위원5","excluded":True,"excludedReason":"해당 파트 소속"}, open(w+"/pp33_r5.json","w"), ensure_ascii=False)
PY
c_pp33_r1=$(curl -s -o /dev/null -w "%{http_code}" -b "$A" -H "Content-Type: application/json" -d @"$WORK/pp33_r1.json" "$BASE/api/proposals/$PP33/reviews")
c_pp33_r2=$(curl -s -o /dev/null -w "%{http_code}" -b "$A" -H "Content-Type: application/json" -d @"$WORK/pp33_r2.json" "$BASE/api/proposals/$PP33/reviews")
c_pp33_r3=$(curl -s -o /dev/null -w "%{http_code}" -b "$A" -H "Content-Type: application/json" -d @"$WORK/pp33_r3.json" "$BASE/api/proposals/$PP33/reviews")
c_pp33_r4=$(curl -s -o /dev/null -w "%{http_code}" -b "$A" -H "Content-Type: application/json" -d @"$WORK/pp33_r4.json" "$BASE/api/proposals/$PP33/reviews")
c_pp33_r5=$(curl -s -o "$WORK/pp33_r5_res.json" -w "%{http_code}" -b "$A" -H "Content-Type: application/json" -d @"$WORK/pp33_r5.json" "$BASE/api/proposals/$PP33/reviews")
curl -s -b "$A" "$BASE/api/proposals/$PP33" -o "$WORK/pp33_get.json"
# 2명 이하는 전체 평균 — 별도 제안
curl -s -b "$B" -H "Content-Type: application/json" -d '{"title":"[v33 검증] 2명 전체 평균","category":"절차·교육","problem":"p","plan":"q"}' "$BASE/api/proposals" -o "$WORK/pp33b_new.json"
PP33B=$(jget "$WORK/pp33b_new.json" "d['proposal']['id']")
curl -s -o /dev/null -b "$A" -H "Content-Type: application/json" -d '{"reviewerName":"검증위원A","scores":{"validity":15,"creativity":20,"efficiency":25,"contribution":25,"continuity":20,"effort":15}}' "$BASE/api/proposals/$PP33B/reviews"
curl -s -o "$WORK/pp33b_res.json" -b "$A" -H "Content-Type: application/json" -d '{"reviewerName":"검증위원B","scores":{"validity":0,"creativity":0,"efficiency":0,"contribution":0,"continuity":0,"effort":0}}' "$BASE/api/proposals/$PP33B/reviews"
pp33_chk=$(python3 - "$WORK/pp33_get.json" "$WORK/pp33b_res.json" <<'PY'
import json,sys
g=json.load(open(sys.argv[1],encoding='utf-8')); b=json.load(open(sys.argv[2],encoding='utf-8'))
a=g.get('aggregate',{}); p=g.get('proposal',{}); b2=b.get('aggregate',{})
ok1=(a.get('count')==5 and a.get('validCount')==4 and a.get('excludedCount')==1 and a.get('trimmed') is True and a.get('total')==80 and a.get('grade')=='다' and a.get('scores',{}).get('validity')==10.5 and a.get('scores',{}).get('creativity')==13 and a.get('scores',{}).get('efficiency')==16.5 and a.get('scores',{}).get('contribution')==16.5 and a.get('scores',{}).get('continuity')==13.5 and a.get('scores',{}).get('effort')==10 and a.get('dropped',{}).get('high')==105 and a.get('dropped',{}).get('low')==49 and '절사평균' in a.get('methodLabel','') and p.get('status')=='reviewing' and len(g.get('reviews',[]))==5 and len(g.get('criteria',[]))==6 and g.get('totalMax')==120)
ok2=(b2.get('validCount')==2 and b2.get('trimmed') is False and b2.get('method')=='average' and '전체 평균' in b2.get('methodLabel','') and b2.get('total')==60 and b2.get('grade')=='라')
print('|'.join(['ok' if x else 'bad' for x in (ok1,ok2)])+'|'+str(a.get('total'))+'|'+str(b2.get('total')))
PY
)
check "26-2" "201|403|FORBIDDEN|400|EMPTY_REVIEWER|400|BAD_SCORE|201|201|201|201|201|ok|ok" "$c_pp33_new|$c_pp33_b|$(jget "$WORK/pp33_b.json" "d.get('code','')")|$c_pp33_no|$(jget "$WORK/pp33_no.json" "d.get('code','')")|$c_pp33_bad|$(jget "$WORK/pp33_bad.json" "d.get('code','')")|$c_pp33_r1|$c_pp33_r2|$c_pp33_r3|$c_pp33_r4|$c_pp33_r5|$(echo "$pp33_chk" | cut -d'|' -f1)|$(echo "$pp33_chk" | cut -d'|' -f2)" "위원회 심사표(v33): 일반 403 · 성명 누락 400 EMPTY_REVIEWER · 0.1 단위 아님 400 BAD_SCORE · 4명 채점 + 1명 제척 201 · 절사평균 최고 105/최저 49 제외 총점 $(echo "$pp33_chk" | cut -d'|' -f3)점(다 등급·항목별 평균 10.5/13/16.5/16.5/13.5/10) · 제안 상태 reviewing 자동 전환 · 2명은 전체 평균 $(echo "$pp33_chk" | cut -d'|' -f4)점(라 등급)"

# 26-3 최종 심사표 확정 + 공식 CSV 2종 + 인쇄용 데이터
c_pp33_fb=$(curl -s -o "$WORK/pp33_fb.json" -w "%{http_code}" -b "$A" -X PATCH -H "Content-Type: application/json" -d '{"appliedScope":"우주"}' "$BASE/api/proposals/$PP33/final")
c_pp33_fin=$(curl -s -o "$WORK/pp33_fin.json" -w "%{http_code}" -b "$A" -X PATCH -H "Content-Type: application/json" -d '{"chairName":"검증위원장","finalDate":"2026-12-22","appliedScope":"전 그룹","reviewOpinion":"[v33] 전 그룹 확대 검토","adjustedGrade":""}' "$BASE/api/proposals/$PP33/final")
c_pp33_eb=$(curl -s -o /dev/null -w "%{http_code}" -b "$B" "$BASE/api/proposals/export-reviews.csv")
c_pp33_fb2=$(curl -s -o /dev/null -w "%{http_code}" -b "$B" "$BASE/api/proposals/export-final.csv")
curl -s -b "$A" -D "$WORK/pp33_rev.headers" -o "$WORK/pp33_rev.csv" "$BASE/api/proposals/export-reviews.csv"
curl -s -b "$A" -o "$WORK/pp33_fin.csv" "$BASE/api/proposals/export-final.csv"
c_pp33_one=$(curl -s -D "$WORK/pp33_one.headers" -o "$WORK/pp33_one.csv" -w "%{http_code}" -b "$A" "$BASE/api/proposals/$PP33/export-final.csv")
pp33_csv_chk=$(python3 - "$WORK/pp33_fin.json" "$WORK/pp33_rev.csv" "$WORK/pp33_fin.csv" "$WORK/pp33_one.csv" "$PP33" <<'PY'
import json,sys,csv,io
fin=json.load(open(sys.argv[1],encoding='utf-8'))['proposal']; pid=sys.argv[5]
raw=open(sys.argv[2],'rb').read(); rrows=list(csv.reader(io.StringIO(raw[3:].decode('utf-8'))))
raw2=open(sys.argv[3],'rb').read(); frows=list(csv.reader(io.StringIO(raw2[3:].decode('utf-8'))))
one=list(csv.reader(io.StringIO(open(sys.argv[4],'rb').read()[3:].decode('utf-8'))))
want_r=['번호','제목','심사일','심사위원','제척 여부','제척 사유','타당성(15)','창의성(20)','효율성(25)','기여도(25)','지속성(20)','노력 정도(15)','총점(120)','비고']
want_f=['번호','심사일','심사위원장','제목','타당성(15)','창의성(20)','효율성(25)','기여도(25)','지속성(20)','노력 정도(15)','총점(120)','등급','조정 등급','적용 등급','적용 범위','검토 의견','유효 위원','제척 위원','평균 방식']
rm=[r for r in rrows[1:] if r and r[0]==pid]; fm=next((r for r in frows[1:] if r and r[0]==pid),None)
ok1=(fin.get('status')=='adopted' and fin.get('finalGrade')=='다' and fin.get('award') is True and fin.get('appliedScope')=='전 그룹' and fin.get('chairName')=='검증위원장' and fin.get('hasFinal') is True and fin.get('committee',{}).get('total')==80)
ok2=(rrows[0]==want_r and len(rm)==5 and any(r[4]=='제외' and r[5]=='해당 파트 소속' for r in rm) and any(r[3]=='검증위원1' and r[12]=='105' for r in rm))
ok3=(frows[0]==want_f and fm is not None and fm[4]=='10.5' and fm[10]=='80' and fm[11]=='다 등급' and fm[13]=='다 등급' and fm[14]=='전 그룹' and fm[15]=='[v33] 전 그룹 확대 검토' and fm[16]=='4' and fm[17]=='1' and '절사평균' in fm[18])
ok4=(one[0]==want_f and len(one)==2 and one[1][0]==pid)
print('|'.join(['ok' if x else 'bad' for x in (ok1,ok2,ok3,ok4)]))
PY
)
pp33_fn=$(grep -i '^content-disposition:' "$WORK/pp33_one.headers" | tr -d '\r' | grep -c "filename=\"hs2-proposal-$PP33-final-sheet.csv\"")
check "26-3" "400|BAD_SCOPE|200|403|403|200|ok|ok|ok|ok|1" "$c_pp33_fb|$(jget "$WORK/pp33_fb.json" "d.get('code','')")|$c_pp33_fin|$c_pp33_eb|$c_pp33_fb2|$c_pp33_one|$(echo "$pp33_csv_chk" | cut -d'|' -f1)|$(echo "$pp33_csv_chk" | cut -d'|' -f2)|$(echo "$pp33_csv_chk" | cut -d'|' -f3)|$(echo "$pp33_csv_chk" | cut -d'|' -f4)|$pp33_fn" "최종 심사표(v33): 잘못된 적용 범위 400 BAD_SCOPE · 전 그룹 확정 200(상태 채택·시행 · 적용 등급 다 · 대표이사 시상 대상) · 위원회/최종 CSV 403/403/200 · 위원 5행(제척 1·최고점 105) · 최종 1행(항목 10.5·총점 80·다 등급·전 그룹·절사평균) · 제안별 CSV 1행·파일명 확인"

# 26-4 전체 백업 — proposalReviews·최종 심사 필드·21문항 점검표 포함
curl -s -b "$A" "$BASE/api/admin/backup.json" -o "$WORK/backup_v33.json"
bk_v33=$(python3 - "$WORK/backup_v33.json" "$PP33" "$RVID33" <<'PY'
import json,sys
d=json.load(open(sys.argv[1],encoding='utf-8')); pp,rv=sys.argv[2],sys.argv[3]
c=d.get('meta',{}).get('counts',{})
ok=(c.get('proposalReviews')==len(d.get('proposalReviews',[])) and c.get('proposalReviews',0)>=5 and c.get('safetyProposals')==len(d.get('safetyProposals',[])) and c.get('riskOpinions')==len(d.get('riskOpinions',[])))
p=next((x for x in d.get('safetyProposals',[]) if str(x.get('id'))==pp), None)
r=next((x for x in d.get('riskOpinions',[]) if str(x.get('id'))==rv), None)
ok2=(p and p.get('appliedScope')=='전 그룹' and p.get('finalDate')=='2026-12-22' and p.get('adjustedGrade')=='' and r and r.get('orgPath')=='시설보안팀 > 검색대파트' and r.get('workerName')=='송민석' and r.get('checklist',{}).get('items') and len(r['checklist']['items'])==21)
print('|'.join(['ok' if x else 'bad' for x in (ok,ok2)])+'|'+str(c.get('proposalReviews')))
PY
)
check "26-4" "ok|ok" "$(echo "$bk_v33" | cut -d'|' -f1-2)" "전체 백업 v33: proposalReviews $(echo "$bk_v33" | cut -d'|' -f3)건 · 최종 심사 필드(적용 범위·심사일) · 위험요인 조사 21문항·소속·성명 포함"



echo "=== [27] v34 — TBM 회의록(별첨3-8) · 안전지킴이 활동보고서 · 4대 실무 문서 일괄 출력 ==="
# 27-1 TBM v34 개설·보완·검증 — 활동시간·Daily·활동주관 서명·중점위험요인·작업 전/후·미참자 메모
python3 - "$WORK" "$PNG_DATAURL" "$TODAY_KST" <<'PY'
import json,sys
w,png,today=sys.argv[1],sys.argv[2],sys.argv[3]
base={"title":"[검증] v34 TBM 회의록","tbmDate":today,"zone":"검색대","workContent":"출입통제","hazards":"차량 동선","safetyMeasures":"유도선 보행","inviteUserIds":[2],"activityStart":"06:55","activityEnd":"07:00","targetPost":"정문 검색대","cycle":"고위험 Post · 매일","bizTeam":"HS2 사업팀","bizGroup":"1그룹","bizDept":"검색대파트","focusHazard":"바닥 결빙","focusMeasure":"제설 실시","preCheckNote":"[검증] 작업 전 점검 완료","postResultNote":"[검증] 이상 없음","absenteeNote":"[검증] 미참자 전달 완료","dailyChecks":{"riskAssessment":"Y","fitness":"Y","ppe":"Y","sop":"N","hazardAware":"Y"},"hostSignatureData":png}
json.dump(base, open(w+"/tbm34_ok.json","w"), ensure_ascii=False)
json.dump({**base,"activityStart":"25:99"}, open(w+"/tbm34_badtime.json","w"), ensure_ascii=False)
json.dump({**base,"hostSignatureData":"notadata"}, open(w+"/tbm34_badsig.json","w"), ensure_ascii=False)
json.dump({"focusHazard":"바닥 결빙 · 제설","postResultNote":"[검증] 작업 후 보완 메모"}, open(w+"/tbm34_patch.json","w"), ensure_ascii=False)
PY
c_tbm34_badtime=$(curl -s -o "$WORK/tbm34_badtime_out.json" -w "%{http_code}" -b "$A" -H "Content-Type: application/json" -d @"$WORK/tbm34_badtime.json" "$BASE/api/tbm")
c_tbm34_badsig=$(curl -s -o "$WORK/tbm34_badsig_out.json" -w "%{http_code}" -b "$A" -H "Content-Type: application/json" -d @"$WORK/tbm34_badsig.json" "$BASE/api/tbm")
c_tbm34_ok=$(curl -s -o "$WORK/tbm34_ok_out.json" -w "%{http_code}" -b "$A" -H "Content-Type: application/json" -d @"$WORK/tbm34_ok.json" "$BASE/api/tbm")
TBM34=$(jget "$WORK/tbm34_ok_out.json" "d['tbm']['id']")
c_tbm34_patch=$(curl -s -o "$WORK/tbm34_patch_out.json" -w "%{http_code}" -b "$A" -X PATCH -H "Content-Type: application/json" -d @"$WORK/tbm34_patch.json" "$BASE/api/tbm/$TBM34/record")
c_tbm34_patch_b=$(curl -s -o "$WORK/tbm34_patch_b.json" -w "%{http_code}" -b "$B" -X PATCH -H "Content-Type: application/json" -d '{"focusHazard":"x"}' "$BASE/api/tbm/$TBM34/record")
c_tbm34_empty=$(curl -s -o "$WORK/tbm34_empty.json" -w "%{http_code}" -b "$A" -X PATCH -H "Content-Type: application/json" -d '{}' "$BASE/api/tbm/$TBM34/record")
tbm34_chk=$(python3 - "$WORK/tbm34_ok_out.json" "$WORK/tbm34_patch_out.json" <<'PY'
import json,sys
a=json.load(open(sys.argv[1],encoding='utf-8')); b=json.load(open(sys.argv[2],encoding='utf-8'))
t=a.get('tbm',{}); p=b.get('tbm',{})
ok=(t.get('activityStart')=='06:55' and t.get('activityEnd')=='07:00' and t.get('targetPost')=='정문 검색대' and t.get('cycle')=='고위험 Post · 매일' and t.get('focusHazard')=='바닥 결빙' and t.get('preCheckNote','').startswith('[검증]') and t.get('dailyChecks')=={'riskAssessment':'Y','fitness':'Y','ppe':'Y','sop':'N','hazardAware':'Y'} and t.get('hasRecord') is True and t.get('hostSignatureData','').startswith('data:image/png;base64,') and t.get('bizTeam')=='HS2 사업팀')
ok2=(p.get('postResultNote')=='[검증] 작업 후 보완 메모' and p.get('focusHazard')=='바닥 결빙 · 제설' and p.get('hasRecord') is True)
print('|'.join(['ok' if x else 'bad' for x in (ok,ok2)]))
PY
)
check "27-1" "400|BAD_TIME|400|BAD_SIGNATURE|201|200|403|400|EMPTY|ok|ok" "$c_tbm34_badtime|$(jget "$WORK/tbm34_badtime_out.json" "d.get('code','')")|$c_tbm34_badsig|$(jget "$WORK/tbm34_badsig_out.json" "d.get('code','')")|$c_tbm34_ok|$c_tbm34_patch|$c_tbm34_patch_b|$c_tbm34_empty|$(jget "$WORK/tbm34_empty.json" "d.get('code','')")|$(echo "$tbm34_chk" | cut -d'|' -f1)|$(echo "$tbm34_chk" | cut -d'|' -f2)" "TBM v34 회의록: 잘못된 시간 400 BAD_TIME · 서명 오류 400 BAD_SIGNATURE · 개설 201(활동시간·Daily·활동주관 서명·중점위험요인·hasRecord) · 보완 PATCH 200 · 일반 403 · 빈 보완 400 EMPTY"

# 27-2 TBM 문서 출력 — 별첨3-7 활동현황 .xlsx · 회의록 .docx · 일괄 인쇄 데이터
c_tbm34_xlsx_b=$(curl -s -o /dev/null -w "%{http_code}" -b "$B" "$BASE/api/tbm/export.xlsx")
c_tbm34_docx_b=$(curl -s -o /dev/null -w "%{http_code}" -b "$B" "$BASE/api/tbm/export.docx")
c_tbm34_baddate=$(curl -s -o "$WORK/tbm34_baddate.json" -w "%{http_code}" -b "$A" "$BASE/api/tbm/export.xlsx?from=2026-13-40")
c_tbm34_xlsx=$(curl -s -D "$WORK/tbm34xlsx.headers" -o "$WORK/tbm34.xlsx" -w "%{http_code}" -b "$A" "$BASE/api/tbm/export.xlsx?from=$TODAY_KST&to=$TODAY_KST")
c_tbm34_bulk=$(curl -s -D "$WORK/tbm34docx.headers" -o "$WORK/tbm34-bulk.docx" -w "%{http_code}" -b "$A" "$BASE/api/tbm/export.docx?from=$TODAY_KST&to=$TODAY_KST")
c_tbm34_one=$(curl -s -o "$WORK/tbm34-one.docx" -w "%{http_code}" -b "$A" "$BASE/api/tbm/$TBM34/export.docx")
c_tbm34_data=$(curl -s -o "$WORK/tbm34_data.json" -w "%{http_code}" -b "$A" "$BASE/api/tbm/export-data?from=$TODAY_KST&to=$TODAY_KST")
tbm34_doc_chk=$(python3 - "$WORK/tbm34.xlsx" "$WORK/tbm34-bulk.docx" "$WORK/tbm34-one.docx" "$WORK/tbm34_data.json" "$TBM34" "$WORK/tbm34xlsx.headers" <<'PY'
import json,sys,zipfile,openpyxl,re
xlsx,bulk,one,data,pid,hdr=sys.argv[1:7]
wb=openpyxl.load_workbook(xlsx); ws=wb.worksheets[0]
rows=[[c.value for c in r] for r in ws.iter_rows(min_row=1,max_row=ws.max_row)]
h=next((r for r in rows if r and r[0]=='NO'), [])
want=['NO','사업팀','그룹','부서명','활동일자','활동시간','대상 Post','대상자','참석자','미참자','TBM 주관','사진1','사진2','회의록 작성(Y/N)','비고']
mine=next((r for r in rows if len(r)>=15 and r[2]=='1그룹' and r[3]=='검색대파트'), None)
ok1=(h==want and mine is not None and mine[5]=='06:55 ~ 07:00' and mine[6]=='정문 검색대' and mine[13]=='Y' and '미참자' in (mine[14] or ''))
def doc_text(path):
    z=zipfile.ZipFile(path); xml=z.read('word/document.xml').decode('utf-8')
    txt=re.sub(r'<[^>]+>','',xml)
    return txt, xml.replace('<w:br w:type="page" />','<w:br w:type="page"/>')
tb,tx=doc_text(bulk); to,ox=doc_text(one)
ok2=('사업장 TBM(Tool Box Meeting) 회의록' in tb and '중점위험요인' in tb and 'Daily 점검사항' in tb and '바닥 결빙' in tb and '작업 후 보완 메모' in tb and '<w:br w:type="page"/>' in tx)
ok3=('사업장 TBM(Tool Box Meeting) 회의록' in to and '정문 검색대' in to and '잠재위험요인' in to)
d=json.load(open(data,encoding='utf-8')); item=next((x for x in d.get('items',[]) if str(x.get('id'))==pid), None)
ok4=(d.get('ok') is True and item is not None and len(item.get('invites',[]))==1 and item.get('hasRecord') is True)
ct=open(hdr,encoding='utf-8',errors='replace').read().lower()
ok5=('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' in ct)
print('|'.join(['ok' if x else 'bad' for x in (ok1,ok2,ok3,ok4,ok5)]))
PY
)
check "27-2" "403|403|400|BAD_DATE|200|200|200|200|ok|ok|ok|ok|ok" "$c_tbm34_xlsx_b|$c_tbm34_docx_b|$c_tbm34_baddate|$(jget "$WORK/tbm34_baddate.json" "d.get('code','')")|$c_tbm34_xlsx|$c_tbm34_bulk|$c_tbm34_one|$c_tbm34_data|$(echo "$tbm34_doc_chk" | cut -d'|' -f1)|$(echo "$tbm34_doc_chk" | cut -d'|' -f2)|$(echo "$tbm34_doc_chk" | cut -d'|' -f3)|$(echo "$tbm34_doc_chk" | cut -d'|' -f4)|$(echo "$tbm34_doc_chk" | cut -d'|' -f5)" "TBM 문서 출력: 일반 403 · 잘못된 기간 400 BAD_DATE · 별첨3-7 활동현황 .xlsx(15열 헤더·활동시간·회의록 Y) · 회의록 일괄 .docx(페이지 나눔·중점위험요인) · 건별 .docx · 일괄 인쇄 데이터"

# 27-3 안전지킴이 v34 — 위험성평가 자동 계산(4×3=12 상당한 / 개선 후 2×2=4 허용 가능한) · 우선순위 4종 · 개선제안 연계
python3 - "$WORK" "$PNG_DATAURL" "$TODAY_KST" <<'PY'
import json,sys
w,png,today=sys.argv[1],sys.argv[2],sys.argv[3]
base={"logDate":today,"shift":"주간","zone":"검색대","signatureData":png,"hireDate":"2025-01-01","activityPeriod":"2026년 12월","surveyResult":"[검증] 바닥 미끄럼","actionContent":"[검증] 매트 배치","requestContent":"[검증] 조명 교체","nearMissShare":"[검증] 아차사고 사례","hazardFactor":"[검증] 젖은 바닥","hazardType":"전도","likelihood":4,"severity":3,"afterLikelihood":2,"afterSeverity":2,"measures":["2","4"],"photoNote":"검색대 앞","proposal":{"linked":True,"kind":"안전보건","topic":"[검증] 검색대 미끄럼 방지 매트","purpose":"전도 예방","current":"매트 없음","problem":"우천 시 미끄럼","plan":"매트 설치","effect":"부상 감소","grade":"나"}}
json.dump(base, open(w+"/kp34_ok.json","w"), ensure_ascii=False)
json.dump({**base,"likelihood":6}, open(w+"/kp34_badlik.json","w"), ensure_ascii=False)
json.dump({**base,"measures":["9"]}, open(w+"/kp34_badms.json","w"), ensure_ascii=False)
badp=dict(base["proposal"]); badp["topic"]=""
json.dump({**base,"proposal":badp}, open(w+"/kp34_badprop.json","w"), ensure_ascii=False)
json.dump({**base,"proposal":{"linked":True,"kind":"기타","topic":"x","problem":"x","plan":"x"}}, open(w+"/kp34_badkind.json","w"), ensure_ascii=False)
PY
c_kp34_badlik=$(curl -s -o "$WORK/kp34_badlik.json" -w "%{http_code}" -b "$B" -H "Content-Type: application/json" -d @"$WORK/kp34_badlik.json" "$BASE/api/keeper-logs")
c_kp34_badms=$(curl -s -o "$WORK/kp34_badms.json" -w "%{http_code}" -b "$B" -H "Content-Type: application/json" -d @"$WORK/kp34_badms.json" "$BASE/api/keeper-logs")
c_kp34_badprop=$(curl -s -o "$WORK/kp34_badprop.json" -w "%{http_code}" -b "$B" -H "Content-Type: application/json" -d @"$WORK/kp34_badprop.json" "$BASE/api/keeper-logs")
c_kp34_badkind=$(curl -s -o "$WORK/kp34_badkind.json" -w "%{http_code}" -b "$B" -H "Content-Type: application/json" -d @"$WORK/kp34_badkind.json" "$BASE/api/keeper-logs")
c_kp34_ok=$(curl -s -o "$WORK/kp34_ok_out.json" -w "%{http_code}" -b "$B" -H "Content-Type: application/json" -d @"$WORK/kp34_ok.json" "$BASE/api/keeper-logs")
KP34=$(jget "$WORK/kp34_ok_out.json" "d['log']['id']")
KP34PID=$(jget "$WORK/kp34_ok_out.json" "d['log']['proposalId']")
curl -s -b "$A" "$BASE/api/proposals/$KP34PID" -o "$WORK/kp34_prop.json"
kp34_chk=$(python3 - "$WORK/kp34_ok_out.json" "$WORK/kp34_prop.json" <<'PY'
import json,sys
d=json.load(open(sys.argv[1],encoding='utf-8')); l=d.get('log',{}); p=json.load(open(sys.argv[2],encoding='utf-8')).get('proposal',{})
ok=(l.get('riskScore')==12 and l.get('riskLevel')=='상당한' and l.get('afterScore')==4 and l.get('afterLevel')=='허용 가능한' and l.get('likelihood')==4 and l.get('severity')==3 and l.get('measures')==['2','4'] and l.get('proposalLinked') is True and l.get('proposalId') and l.get('proposal',{}).get('topic')=='[검증] 검색대 미끄럼 방지 매트' and l.get('sabun'))
ok2=(p.get('id')==l.get('proposalId') and p.get('title')=='[검증] 검색대 미끄럼 방지 매트' and p.get('category')=='작업환경 개선' and p.get('zone')=='검색대' and '[현행]' in p.get('problem','') and '매트 없음' in p.get('problem','') and '[문제점]' in p.get('problem','') and p.get('plan')=='매트 설치' and '[희망등급] 나 등급' in p.get('effect','') and p.get('status')=='submitted')
print('|'.join(['ok' if x else 'bad' for x in (ok,ok2)]))
PY
)
check "27-3" "400|BAD_LIKELIHOOD|400|BAD_MEASURES|400|EMPTY_PROPOSAL_TOPIC|400|BAD_PROPOSAL_KIND|201|ok|ok" "$c_kp34_badlik|$(jget "$WORK/kp34_badlik.json" "d.get('code','')")|$c_kp34_badms|$(jget "$WORK/kp34_badms.json" "d.get('code','')")|$c_kp34_badprop|$(jget "$WORK/kp34_badprop.json" "d.get('code','')")|$c_kp34_badkind|$(jget "$WORK/kp34_badkind.json" "d.get('code','')")|$c_kp34_ok|$(echo "$kp34_chk" | cut -d'|' -f1)|$(echo "$kp34_chk" | cut -d'|' -f2)" "안전지킴이 v34: 가능성 6 → 400 BAD_LIKELIHOOD · 우선순위 9 → 400 BAD_MEASURES · 연계 주제 누락 400 · 구분 오류 400 BAD_PROPOSAL_KIND · 제출 201(4×3=12 상당한 · 개선 후 2×2=4 허용 가능한 · 우선순위 2·4 · 산안위 개선제안 자동 생성 연계 #$KP34PID)"

# 27-4 안전지킴이 문서 출력 — .xlsx · 일괄/건별 .docx · 인쇄 데이터
c_kp34_xlsx_b=$(curl -s -o /dev/null -w "%{http_code}" -b "$B" "$BASE/api/keeper-logs/export.xlsx")
c_kp34_docx_b=$(curl -s -o /dev/null -w "%{http_code}" -b "$B" "$BASE/api/keeper-logs/export.docx")
c_kp34_baddate=$(curl -s -o "$WORK/kp34_baddate.json" -w "%{http_code}" -b "$A" "$BASE/api/keeper-logs/export.docx?to=2026-99-99")
c_kp34_xlsx=$(curl -s -o "$WORK/kp34.xlsx" -w "%{http_code}" -b "$A" "$BASE/api/keeper-logs/export.xlsx?from=$TODAY_KST&to=$TODAY_KST")
c_kp34_bulk=$(curl -s -o "$WORK/kp34-bulk.docx" -w "%{http_code}" -b "$A" "$BASE/api/keeper-logs/export.docx?from=$TODAY_KST&to=$TODAY_KST")
c_kp34_one=$(curl -s -o "$WORK/kp34-one.docx" -w "%{http_code}" -b "$A" "$BASE/api/keeper-logs/$KP34/export.docx")
c_kp34_data=$(curl -s -o "$WORK/kp34_data.json" -w "%{http_code}" -b "$A" "$BASE/api/keeper-logs/export-data?from=$TODAY_KST&to=$TODAY_KST")
kp34_doc_chk=$(python3 - "$WORK/kp34.xlsx" "$WORK/kp34-bulk.docx" "$WORK/kp34-one.docx" "$WORK/kp34_data.json" "$KP34" "$KP34PID" <<'PY'
import json,sys,zipfile,openpyxl,re
xlsx,bulk,one,data,kid,pid=sys.argv[1:7]
wb=openpyxl.load_workbook(xlsx)
names=wb.sheetnames; ws=wb['활동보고서']
rows=[[c.value for c in r] for r in ws.iter_rows(min_row=1,max_row=ws.max_row)]
h=next((r for r in rows if r and r[0]=='번호'), [])
i=next((r for r in rows if r and r[4]=='송민석' and r[17]==4 and r[18]==3), None)
ok1=(names==['요약','활동보고서'] and 'Ⅲ 위험성 크기' in h and 'Ⅲ 관리 수준' in h and 'Ⅲ 개선대책 우선순위' in h and 'Ⅴ 개선제안 연계' in h and i is not None and i[19]==12 and i[20]=='상당한' and i[26]==0 and i[28]=='Y' and str(i[29])==pid and '2. 공학적 대책' in (i[25] or '') and '4. 개인 보호구' in (i[25] or ''))
def doc_text(path):
    z=zipfile.ZipFile(path); xml=z.read('word/document.xml').decode('utf-8')
    return re.sub(r'<[^>]+>','',xml), xml.replace('<w:br w:type="page" />','<w:br w:type="page"/>')
tb,tx=doc_text(bulk); to,ox=doc_text(one)
ok2=('안전지킴이 활동 보고서' in tb and 'Ⅲ. 위험성평가' in tb and 'Ⅳ. 활동 사진' in tb and 'Ⅴ. 개선 제안' in tb and '상당한' in tb and '허용 가능한' in tb and '2. 공학적 대책' in tb and '고용노동부고시 제2026-73호' in tb and '<w:br w:type="page"/>' in tx)
ok3=('안전지킴이 활동 보고서' in to and 'Ⅰ. 기본 정보' in to and '[검증] 바닥 미끄럼' in to and 'Ⅴ. 개선 제안' in to)
d=json.load(open(data,encoding='utf-8')); item=next((x for x in d.get('items',[]) if str(x.get('id'))==kid), None)
ok4=(d.get('ok') is True and item is not None and item.get('riskScore')==12 and item.get('riskLevel')=='상당한' and item.get('measures')==['2','4'] and item.get('proposalLinked') is True and len(d.get('riskLevels',[]))==6 and len(d.get('measureDefs',[]))==4)
print('|'.join(['ok' if x else 'bad' for x in (ok1,ok2,ok3,ok4)]))
PY
)
check "27-4" "403|403|400|BAD_DATE|200|200|200|200|ok|ok|ok|ok" "$c_kp34_xlsx_b|$c_kp34_docx_b|$c_kp34_baddate|$(jget "$WORK/kp34_baddate.json" "d.get('code','')")|$c_kp34_xlsx|$c_kp34_bulk|$c_kp34_one|$c_kp34_data|$(echo "$kp34_doc_chk" | cut -d'|' -f1)|$(echo "$kp34_doc_chk" | cut -d'|' -f2)|$(echo "$kp34_doc_chk" | cut -d'|' -f3)|$(echo "$kp34_doc_chk" | cut -d'|' -f4)" "안전지킴이 문서 출력: 일반 403 · 잘못된 기간 400 BAD_DATE · .xlsx(요약·활동보고서 시트 · 35열 · 크기 12 상당한 · 우선순위 · 연계 Y) · 일괄 .docx(Ⅰ~Ⅴ · 페이지 나눔 · 근거 문구) · 건별 .docx · 인쇄 데이터(6단계·대책 4종)"

# 27-5 산안위 개선제안 문서 출력 — 관리양식 .xlsx(4시트) · 위원회/최종 심사표 .docx · 일괄 인쇄 데이터
c_pp34_xlsx_b=$(curl -s -o /dev/null -w "%{http_code}" -b "$B" "$BASE/api/proposals/export.xlsx")
c_pp34_docx_b=$(curl -s -o /dev/null -w "%{http_code}" -b "$B" "$BASE/api/proposals/export.docx")
c_pp34_baddate=$(curl -s -o "$WORK/pp34_baddate.json" -w "%{http_code}" -b "$A" "$BASE/api/proposals/export.xlsx?from=2026-99-01")
c_pp34_xlsx=$(curl -s -o "$WORK/pp34.xlsx" -w "%{http_code}" -b "$A" "$BASE/api/proposals/export.xlsx?from=$TODAY_KST&to=$TODAY_KST")
c_pp34_bulk=$(curl -s -o "$WORK/pp34-bulk.docx" -w "%{http_code}" -b "$A" "$BASE/api/proposals/export.docx?from=$TODAY_KST&to=$TODAY_KST")
c_pp34_one=$(curl -s -o "$WORK/pp34-one.docx" -w "%{http_code}" -b "$A" "$BASE/api/proposals/$PP33/export.docx")
c_pp34_data=$(curl -s -o "$WORK/pp34_data.json" -w "%{http_code}" -b "$A" "$BASE/api/proposals/export-data?ids=$PP33")
pp34_chk=$(python3 - "$WORK/pp34.xlsx" "$WORK/pp34-bulk.docx" "$WORK/pp34-one.docx" "$WORK/pp34_data.json" "$PP33" <<'PY'
import json,sys,zipfile,openpyxl,re
xlsx,bulk,one,data,pid=sys.argv[1:6]
wb=openpyxl.load_workbook(xlsx)
names=wb.sheetnames
ws=wb['최종 심사표']; rows=[[c.value for c in r] for r in ws.iter_rows(min_row=1,max_row=ws.max_row)]
h=next((r for r in rows if r and r[0]=='번호'), [])
i=next((r for r in rows if r and str(r[0])==pid), None)
ok1=(names==['요약','제안 목록','위원회 심사표','최종 심사표'] and h and '총점(120)' in h and '적용 범위' in h and '검토 의견' in h and i is not None and i[10]==80 and i[13]=='다 등급' and i[14]=='전 그룹' and i[15]=='[v33] 전 그룹 확대 검토')
wsm=wb['위원회 심사표']; mrows=[[c.value for c in r] for r in wsm.iter_rows(min_row=1,max_row=wsm.max_row)]
hm=next((r for r in mrows if r and r[0]=='번호'), [])
mine=[r for r in mrows if r and str(r[0])==pid]
ok2=(hm and '타당성(15)' in hm and '총점(120)' in hm and len(mine)>=5 and any(r[4]=='제외' for r in mine) and any(r[3]=='검증위원1' and r[12]==105 for r in mine))
def doc_text(path):
    z=zipfile.ZipFile(path); xml=z.read('word/document.xml').decode('utf-8')
    return re.sub(r'<[^>]+>','',xml), xml.replace('<w:br w:type="page" />','<w:br w:type="page"/>')
tb,tx=doc_text(bulk); to,ox=doc_text(one)
ok3=('산업안전보건위원회 안전보건 개선제안 등급 심사표' in tb and '(위원회 심사)' in tb and '(최종 심사)' in tb and '절사평균' in tb and '검증위원1' in tb and '<w:br w:type="page"/>' in tx)
ok4=('등급 심사표' in to and '타당성 (15)' in to and '최종 심사' in to and '전 그룹' in to)
d=json.load(open(data,encoding='utf-8')); it=d.get('items',[{}])[0]
ok5=(d.get('ok') is True and d.get('count')==1 and str(it.get('id'))==pid and len(it.get('reviews',[]))>=5 and it.get('aggregate',{}).get('total')==80 and it.get('aggregate',{}).get('grade')=='다' and len(d.get('criteria',[]))==6 and d.get('totalMax')==120)
print('|'.join(['ok' if x else 'bad' for x in (ok1,ok2,ok3,ok4,ok5)]))
PY
)
check "27-5" "403|403|400|BAD_DATE|200|200|200|200|ok|ok|ok|ok|ok" "$c_pp34_xlsx_b|$c_pp34_docx_b|$c_pp34_baddate|$(jget "$WORK/pp34_baddate.json" "d.get('code','')")|$c_pp34_xlsx|$c_pp34_bulk|$c_pp34_one|$c_pp34_data|$(echo "$pp34_chk" | cut -d'|' -f1)|$(echo "$pp34_chk" | cut -d'|' -f2)|$(echo "$pp34_chk" | cut -d'|' -f3)|$(echo "$pp34_chk" | cut -d'|' -f4)|$(echo "$pp34_chk" | cut -d'|' -f5)" "개선제안 문서 출력: 일반 403 · 잘못된 기간 400 BAD_DATE · 관리양식 .xlsx 4시트(요약·제안 목록·위원회 심사표·최종 심사표 · 절사평균 80 다 등급) · 위원회/최종 심사표 .docx(일괄·건별 · 페이지 나눔) · 선택 ids 인쇄 데이터"

# 27-6 위험요인 조사 문서 출력 — .xlsx(요약+건별 21문항 시트) · .docx · 인쇄 데이터
c_rv34_xlsx_b=$(curl -s -o /dev/null -w "%{http_code}" -b "$B" "$BASE/api/risk-opinions/export.xlsx")
c_rv34_docx_b=$(curl -s -o /dev/null -w "%{http_code}" -b "$B" "$BASE/api/risk-opinions/export.docx")
c_rv34_baddate=$(curl -s -o "$WORK/rv34_baddate.json" -w "%{http_code}" -b "$A" "$BASE/api/risk-opinions/export.docx?from=2026-99-01")
c_rv34_xlsx=$(curl -s -o "$WORK/rv34.xlsx" -w "%{http_code}" -b "$A" "$BASE/api/risk-opinions/export.xlsx?from=$TODAY_KST&to=$TODAY_KST")
c_rv34_bulk=$(curl -s -o "$WORK/rv34-bulk.docx" -w "%{http_code}" -b "$A" "$BASE/api/risk-opinions/export.docx?from=$TODAY_KST&to=$TODAY_KST")
c_rv34_one=$(curl -s -o "$WORK/rv34-one.docx" -w "%{http_code}" -b "$A" "$BASE/api/risk-opinions/$RVID33/export.docx")
c_rv34_data=$(curl -s -o "$WORK/rv34_data.json" -w "%{http_code}" -b "$A" "$BASE/api/risk-opinions/export-data?from=$TODAY_KST&to=$TODAY_KST")
rv34_chk=$(python3 - "$WORK/rv34.xlsx" "$WORK/rv34-bulk.docx" "$WORK/rv34-one.docx" "$WORK/rv34_data.json" "$RVID33" <<'PY'
import json,sys,zipfile,openpyxl,re
xlsx,bulk,one,data,oid=sys.argv[1:6]
wb=openpyxl.load_workbook(xlsx); names=wb.sheetnames
want=f'조사 #{oid}'
ok1=('요약' in names and want in names)
ws=wb[want]; rows=[[c.value for c in r] for r in ws.iter_rows(min_row=1,max_row=ws.max_row)]
hdr=next((r for r in rows if r and r[0]=='구분'), [])
qrows=[r for r in rows if isinstance(r[0],int) and 1<=r[0]<=21]
ok2=(hdr==['구분','점검내용','양호/불량','문제점/개선방향','위험정도'] and len(qrows)==21 and qrows[2][2]=='불량' and '[검증] 장비 열기로 고온 노출' in (qrows[2][3] or '') and qrows[2][4]=='상' and qrows[13][4]=='중' and qrows[0][2]=='양호')
def doc_text(path):
    z=zipfile.ZipFile(path); xml=z.read('word/document.xml').decode('utf-8')
    return re.sub(r'<[^>]+>','',xml), xml.replace('<w:br w:type="page" />','<w:br w:type="page"/>')
tb,tx=doc_text(bulk); to,ox=doc_text(one)
ok3=('위험요인 조사(사업장 순회점검)' in tb and '양호/불량' in tb and '[검증] 장비 열기로 고온 노출' in tb and '근로자 자필 서명' in tb and '<w:br w:type="page"/>' in tx)
ok4=('위험요인 조사(사업장 순회점검)' in to and '업무 위치나 프로세스가 위험을 만드는가?' in to and '불량' in to)
d=json.load(open(data,encoding='utf-8')); it=next((x for x in d.get('items',[]) if str(x.get('id'))==oid), None)
ok5=(d.get('ok') is True and it is not None and it.get('checklist',{}).get('summary',{}).get('bad')==2 and len(it.get('checklist',{}).get('items',[]))==21 and len(d.get('checklist',[]))==21)
print('|'.join(['ok' if x else 'bad' for x in (ok1,ok2,ok3,ok4,ok5)]))
PY
)
check "27-6" "403|403|400|BAD_DATE|200|200|200|200|ok|ok|ok|ok|ok" "$c_rv34_xlsx_b|$c_rv34_docx_b|$c_rv34_baddate|$(jget "$WORK/rv34_baddate.json" "d.get('code','')")|$c_rv34_xlsx|$c_rv34_bulk|$c_rv34_one|$c_rv34_data|$(echo "$rv34_chk" | cut -d'|' -f1)|$(echo "$rv34_chk" | cut -d'|' -f2)|$(echo "$rv34_chk" | cut -d'|' -f3)|$(echo "$rv34_chk" | cut -d'|' -f4)|$(echo "$rv34_chk" | cut -d'|' -f5)" "위험요인 조사 문서 출력: 일반 403 · 잘못된 기간 400 BAD_DATE · .xlsx(요약 + 건별 21문항 시트 · 공식 5열 헤더) · .docx(일괄·건별 · 페이지 나눔) · 인쇄 데이터(21문항·불량 2건)"


echo "=== [28] 할 일·알림·내 기록 · 안전보건 일정 · 상시평가 현황 · 위험성 지도 · 월간 보고서 (v40) ==="
J='Content-Type: application/json'
post()  { curl -s -o "$WORK/$1.json" -w "%{http_code}" -b "$2" -H "$J" -d "$4" "$BASE$3"; }        # 이름 쿠키 경로 본문 → 상태코드
patch() { curl -s -o "$WORK/$1.json" -w "%{http_code}" -b "$2" -X PATCH -H "$J" -d "$4" "$BASE$3"; }
get()   { curl -s -o "$WORK/$1.json" -w "%{http_code}" -b "$2" "$BASE$3"; }
del()   { curl -s -o "$WORK/$1.json" -w "%{http_code}" -b "$2" -X DELETE "$BASE$3"; }
kday()  { python3 -c "import datetime,sys; print((datetime.date.fromisoformat('$TODAY_KST')+datetime.timedelta(days=int(sys.argv[1]))).isoformat())" "$1"; }
MONTH_KST=${TODAY_KST:0:7}

# 28-1 할 일 — 로그인 필요 · 일반 계정에는 관리자 할 일이 없다 · 요약 숫자와 목록이 같다
get ib_a "$A" /api/inbox >/dev/null; get ib_b "$B" /api/inbox >/dev/null; get ibc_b "$B" /api/inbox/count >/dev/null
check "28-1" "401|401|no|ok|same|same" "$(curl -s -o /dev/null -w "%{http_code}" "$BASE/api/inbox")|$(curl -s -o /dev/null -w "%{http_code}" "$BASE/api/my-records")|$(jget "$WORK/ib_b.json" "'yes' if any(t['key'].startswith('admin-') or t['type']=='duty' for t in d['todos']) else 'no'")|$(jget "$WORK/ib_a.json" "'ok' if any(t['key'].startswith('admin-') for t in d['todos']) else 'bad'")|$(jget "$WORK/ib_b.json" "'same' if d['inbox']['todoCount']==len(d['todos']) and d['inbox']['first']==(d['todos'][0] if d['todos'] else None) else 'diff'")|$( [ "$(jget "$WORK/ib_b.json" "d['inbox']")" = "$(jget "$WORK/ibc_b.json" "d['inbox']")" ] && echo same || echo diff )" "할 일: 비로그인 401 · 일반 계정에 관리자 할 일 없음 · 관리자에게 처리할 건수 · 숫자와 목록 일치"

# 28-2 새 공지 → 다른 직원에게 알림(작성자 제외) · 읽음 처리 · 남의 알림 번호는 무시 / 고정 공지 → 알림 대신 할 일
u0=$(jget "$WORK/ib_b.json" "d['inbox']['unread']"); ua0=$(jget "$WORK/ib_a.json" "d['inbox']['unread']")
c28n=$(post nt "$A" /api/posts '{"kind":"notice","cat":"운영","title":"[검증] 새 공지 알림 확인","summary":"알림 확인","body":"알림 확인용 본문입니다."}'); NID28=$(jget "$WORK/nt.json" "d['post']['id']")
get ib_b2 "$B" /api/inbox >/dev/null; get ib_a2 "$A" /api/inbox >/dev/null
AL28=$(jget "$WORK/ib_b2.json" "next((n['id'] for n in d['notifications'] if n['link']=='#/notice/p/$NID28'), 0)")
c28other=$(post nr_a "$A" /api/notifications/read "{\"ids\":[$AL28]}"); c28bad=$(post nr_bad "$B" /api/notifications/read '{}'); c28r=$(post nr_b "$B" /api/notifications/read "{\"ids\":[$AL28]}")
c28p=$(post np "$A" /api/posts '{"kind":"notice","cat":"운영","title":"[검증] 필독 공지 할 일 확인","summary":"할 일 확인","body":"필독 확인용 본문입니다.","pinned":true}'); PID28=$(jget "$WORK/np.json" "d['post']['id']")
get ib_b3 "$B" /api/inbox >/dev/null; post rd28 "$B" "/api/posts/$PID28/read" '{}' >/dev/null; get ib_b4 "$B" /api/inbox >/dev/null
has28() { jget "$WORK/$1.json" "'yes' if any(t['key']=='notice-$PID28' for t in d['todos']) else 'no'"; }
check "28-2" "201|$((u0+1))|$ua0|0|400|1|$u0|201|yes|$u0|no" "$c28n|$(jget "$WORK/ib_b2.json" "d['inbox']['unread']")|$(jget "$WORK/ib_a2.json" "d['inbox']['unread']")|$(jget "$WORK/nr_a.json" "d['changed']")|$c28bad|$(jget "$WORK/nr_b.json" "d['changed']")|$(jget "$WORK/nr_b.json" "d['unread']")|$c28p|$(has28 ib_b3)|$(jget "$WORK/ib_b3.json" "d['inbox']['unread']")|$(has28 ib_b4)" "공지: 작성자 외 알림 +1 · 남의 알림은 못 바꿈 · 읽으면 줄어듦 · 고정 공지는 할 일로 뜨고 확인하면 사라짐"
del nd1 "$A" "/api/posts/$NID28" >/dev/null; del nd2 "$A" "/api/posts/$PID28" >/dev/null

# 28-13 비공개 글 — 직원에게는 목록·상세·알림 어디에도 없다가, 게시하는 순간 모두에게 보이고 알림이 간다
unread28() { get "$1" "$B" /api/inbox/count >/dev/null; jget "$WORK/$1.json" "d['inbox']['unread']"; }
see28() { get "$1_bs" "$2" /api/bootstrap >/dev/null; get "$1_ls" "$2" "/api/posts?kind=notice&per=100" >/dev/null; echo "$(jget "$WORK/$1_bs.json" "'yes' if any(p['id']=='$DR28' for p in d['posts']) else 'no'")/$(jget "$WORK/$1_ls.json" "'yes' if any(p['id']=='$DR28' for p in d['items']) else 'no'")/$(get "$1_dt" "$2" "/api/posts/$DR28")"; }
ud0=$(unread28 ud0); c28dr=$(post dr28 "$A" /api/posts '{"kind":"notice","cat":"운영","title":"[검증] 비공개 글 확인","summary":"비공개 확인","body":"비공개 확인용 본문입니다.","publishState":"draft"}'); DR28=$(jget "$WORK/dr28.json" "d['post']['id']")
dr_b=$(see28 drb "$B"); dr_a=$(see28 dra "$A"); ud1=$(unread28 ud1)
c28pu=$(curl -s -o "$WORK/pu28.json" -w "%{http_code}" -b "$A" -X PUT -H "$J" -d '{"kind":"notice","cat":"운영","title":"[검증] 비공개 글 확인","summary":"비공개 확인","body":"비공개 확인용 본문입니다.","publishState":"published"}' "$BASE/api/posts/$DR28"); pu_b=$(see28 pub "$B"); ud2=$(unread28 ud2)
check "28-13" "201|no/no/404|yes/yes/200|$ud0|200|yes/yes/200|$((ud0+1))" "$c28dr|$dr_b|$dr_a|$ud1|$c28pu|$pu_b|$ud2" "비공개 글: 직원에게는 숨김(알림 없음) · 관리자만 봄 → 게시하면 모두에게 보이고 알림 +1"
del dr28d "$A" "/api/posts/$DR28" >/dev/null

# 28-3 내 제안이 심사되면 알림 + 내 기록의 단계가 바뀐다(본인이 처리한 일은 알리지 않는다)
c28pp=$(post pp28 "$B" /api/proposals '{"title":"[검증] 알림 확인용 제안","category":"시설·설비","zone":"검색대","problem":"문제","plan":"방안","effect":"효과"}'); PP28=$(jget "$WORK/pp28.json" "d['proposal']['id']")
get mr1 "$B" /api/my-records >/dev/null; c28rv=$(patch rv28 "$A" "/api/proposals/$PP28/review" '{"status":"reviewing"}'); get mr2 "$B" /api/my-records >/dev/null; get ib_b5 "$B" /api/inbox >/dev/null; get ib_a5 "$A" /api/inbox >/dev/null
step28() { jget "$WORK/$1.json" "next((str(i['step'])+'/'+i['statusLabel'] for i in d['items'] if i['key']=='proposal-$PP28'), 'none')"; }
n28() { jget "$WORK/$1.json" "len([n for n in d['notifications'] if n['link']=='#/proposals/p/$PP28'])"; }
check "28-3" "201|1/심사 대기|200|2/심사 중|1|0" "$c28pp|$(step28 mr1)|$c28rv|$(step28 mr2)|$(n28 ib_b5)|$(n28 ib_a5)" "제안 심사 시작 → 제안자에게 알림 1건 · 내 기록 단계 1→2 · 심사한 관리자에게는 알림 없음"

# 28-4 안전보건 일정 — 관리자만 · 기본 일정 불러오기(중복 없음) · 입력값 검사
c28d403=$(get du403 "$B" /api/duties); c28d403c=$(post du403c "$B" /api/duties '{"title":"x","cycle":"monthly","nextDue":"2026-12-31"}')
get du0 "$A" /api/duties >/dev/null
c28im=$(post duim "$A" /api/duties/import-template '{"keys":["risk_monthly","risk_weekly","oshc"]}'); c28im2=$(post duim2 "$A" /api/duties/import-template '{"keys":["risk_monthly","oshc"]}')
c28e1=$(post due1 "$A" /api/duties '{"title":"","cycle":"monthly","nextDue":"2026-12-31"}'); c28e2=$(post due2 "$A" /api/duties '{"title":"t","cycle":"daily","nextDue":"2026-12-31"}'); c28e3=$(post due3 "$A" /api/duties '{"title":"t","cycle":"monthly","nextDue":"2026-02-30"}'); c28e4=$(post due4 "$A" /api/duties '{"title":"t","cycle":"monthly","nextDue":"2026-12-31","basisUrl":"javascript:alert(1)"}')
check "28-4" "403|403|16|3|0|2|400|EMPTY_TITLE|400|BAD_CYCLE|400|BAD_DATE|400|BAD_URL" "$c28d403|$c28d403c|$(jget "$WORK/du0.json" "len(d['templates'])")|$(jget "$WORK/duim.json" "d['added']")|$(jget "$WORK/duim2.json" "d['added']")|$(jget "$WORK/duim2.json" "d['skipped']")|$c28e1|$(jget "$WORK/due1.json" "d['code']")|$c28e2|$(jget "$WORK/due2.json" "d['code']")|$c28e3|$(jget "$WORK/due3.json" "d['code']")|$c28e4|$(jget "$WORK/due4.json" "d['code']")" "일정: 일반 403 · 기본 항목 16종 · 다시 불러와도 중복 없음 · 이름·주기·날짜·주소 검사"

# 28-5 완료 기록 — 지난 예정일은 할 일에 뜨고, 완료하면 다음 주기로 넘어가며, 지우면 되돌아온다
DUE28=$(kday -3)
c28c=$(post duc "$A" /api/duties "{\"title\":\"[검증] 소화기 주간 점검\",\"cycle\":\"weekly\",\"nextDue\":\"$DUE28\",\"category\":\"기타\"}"); DID28=$(jget "$WORK/duc.json" "d['duty']['id']")
get ib_a6 "$A" /api/inbox >/dev/null
c28fu=$(post dufu "$A" "/api/duties/$DID28/logs" "{\"doneDate\":\"$(kday 1)\",\"due\":\"$DUE28\"}"); c28st=$(post dust "$A" "/api/duties/$DID28/logs" "{\"doneDate\":\"$TODAY_KST\",\"due\":\"2020-01-01\"}")
c28lg=$(post dulg "$A" "/api/duties/$DID28/logs" "{\"doneDate\":\"$TODAY_KST\",\"memo\":\"12대 정상\",\"due\":\"$DUE28\"}"); LID28=$(jget "$WORK/dulg.json" "d['log']['id']")
get ib_a7 "$A" /api/inbox >/dev/null; c28hl=$(del duhl "$A" "/api/duties/$DID28")
c28un=$(del duun "$A" "/api/duties/$DID28/logs/$LID28"); c28of=$(patch duof "$A" "/api/duties/$DID28" '{"active":false}'); get ib_a8 "$A" /api/inbox >/dev/null; c28dl=$(del dudl "$A" "/api/duties/$DID28")
du28() { jget "$WORK/$1.json" "next((t['tone'] for t in d['todos'] if t['key']=='duty-$DID28'), 'none')"; }
check "28-5" "201|late|400|FUTURE_DATE|409|STALE|201|$(kday 4)|none|409|HAS_LOGS|200|$DUE28|200|none|200" "$c28c|$(du28 ib_a6)|$c28fu|$(jget "$WORK/dufu.json" "d['code']")|$c28st|$(jget "$WORK/dust.json" "d['code']")|$c28lg|$(jget "$WORK/dulg.json" "d['duty']['nextDue']")|$(du28 ib_a7)|$c28hl|$(jget "$WORK/duhl.json" "d['code']")|$c28un|$(jget "$WORK/duun.json" "d['duty']['nextDue']")|$c28of|$(du28 ib_a8)|$c28dl" "완료 기록: 늦은 일 표시 · 미래 날짜 400 · 겹친 처리 409 · 완료하면 할 일에서 빠지고 다음 주기로 이동 · 기록이 있으면 삭제 409 · 지우면 되돌림 · 쓰지 않으면 할 일에서 빠짐"

# 28-6 상시평가 현황 — 월 형식 검사 · 완료 기록이 곧바로 반영
get du1 "$A" /api/duties >/dev/null; RM28=$(jget "$WORK/du1.json" "next(i['id'] for i in d['items'] if i['tplKey']=='risk_monthly')")
c28b=$(get coB "$B" /api/continuous-assessment); c28m=$(get coM "$A" "/api/continuous-assessment?month=2026-13"); get co1 "$A" "/api/continuous-assessment?month=$MONTH_KST" >/dev/null
post colg "$A" "/api/duties/$RM28/logs" "{\"doneDate\":\"$TODAY_KST\",\"memo\":\"의견 모아 결정\"}" >/dev/null; get co2 "$A" "/api/continuous-assessment?month=$MONTH_KST" >/dev/null
check "28-6" "403|400|ok|done|yes" "$c28b|$c28m|$(jget "$WORK/co1.json" "'ok' if d['monthly']['state'] in ('partial','none') and len(d['daily']['days'])>=28 and d['weekly']['weeks'] else 'bad'")|$(jget "$WORK/co2.json" "d['monthly']['state']")|$(jget "$WORK/co2.json" "'yes' if '제2026-73호' in d['basis']['rule'] and all(s['url'].startswith('https://') for s in d['basis']['sources']) else 'no'")" "상시평가 현황: 일반 403 · 잘못된 달 400 · 월 1회 평가 기록을 남기면 '기록 있음' · 근거와 원문 주소"

# 28-7 월간 보고서(워드) · 일정 엑셀 — 권한·달 검사 · 맑은고딕과 글자 크기(제목 24 · 날짜 16 · 대제목 18 · 내용 16)
c28mb=$(post mrB "$B" /api/reports/monthly.docx "{\"month\":\"$MONTH_KST\"}"); c28mx=$(post mrX "$A" /api/reports/monthly.docx '{"month":"2026-13"}'); c28mf=$(post mrF "$A" /api/reports/monthly.docx '{"month":"2099-01"}')
get mrC "$A" "/api/reports/monthly?month=$MONTH_KST" >/dev/null
c28md=$(curl -s -o "$WORK/monthly.docx" -w "%{http_code}" -b "$A" -H "$J" -d "{\"month\":\"$MONTH_KST\",\"conclusion\":\"[검증] 직접 고친 결론입니다.\",\"request\":\"[검증] 제설 자재 예산을 결정해 주세요.\"}" "$BASE/api/reports/monthly.docx")
c28xl=$(curl -s -o "$WORK/duties.xlsx" -w "%{http_code}" -b "$A" "$BASE/api/duties/export.xlsx"); c28xb=$(curl -s -o /dev/null -w "%{http_code}" -b "$B" "$BASE/api/duties/export.xlsx")
doc28=$(python3 - "$WORK/monthly.docx" "$WORK/duties.xlsx" <<'PY'
import sys,zipfile,re,openpyxl
x=zipfile.ZipFile(sys.argv[1]).read('word/document.xml').decode('utf-8'); t=re.sub(r'<[^>]+>','',x)
sizes=set(re.findall(r'<w:sz w:val="(\d+)"',x)); fonts=set(re.findall(r'w:(?:ascii|eastAsia)="([^"]+)"',x))
ok1='[검증] 직접 고친 결론입니다.' in t and '[검증] 제설 자재 예산을 결정해 주세요.' in t and '안전보건 월간 보고서' in t.replace('\xa0',' ')
ok2=fonts=={'Malgun Gothic'} and {'48','36','32','24'} <= sizes and sizes-{'48','36','32','24'} <= {'4'}   # Malgun Gothic = 맑은 고딕(워드 내부 이름), 4 = 표 사이 빈 줄
wb=openpyxl.load_workbook(sys.argv[2]); used={c.font.name for ws in wb for r in ws.iter_rows() for c in r if c.value is not None}
ok3=len(wb.sheetnames)>=2 and '이행 기록' in wb.sheetnames and used=={'맑은 고딕'}
print('|'.join('ok' if v else 'bad' for v in (ok1,ok2,ok3)), ','.join(sorted(fonts)), ','.join(sorted(sizes)), ','.join(sorted(map(str,used))))
PY
)
check "28-7" "403|400|400|yes|200|200|403|ok|ok|ok" "$c28mb|$c28mx|$c28mf|$(jget "$WORK/mrC.json" "'yes' if len(d['conclusion'])>10 else 'no'")|$c28md|$c28xl|$c28xb|${doc28%% *}" "월간 보고서: 일반 403 · 잘못된 달·미래 달 400 · 결론 초안 · 고친 결론과 요청이 문서에 들어감 · 맑은고딕 24/18/16/12 · 일정 엑셀 2시트 (${doc28#* })"

# 28-8 위험성 지도 · 백업 · 활동 이력 · 압축 전송
get rs28 "$A" "/api/reports/summary?preset=month" >/dev/null; get bk28 "$A" /api/admin/backup.json >/dev/null; get ac28 "$A" "/api/admin/activity?category=duty&limit=50" >/dev/null
et28=$(curl -s -D - -o /dev/null "$BASE/" | grep -i '^etag:' | cut -d' ' -f2- | tr -d '\r')
c28et=$(curl -s -o /dev/null -w "%{http_code}" -H "If-None-Match: $et28" "$BASE/")
gz28=$(curl -s -D - -o "$WORK/boot.gz" -b "$A" -H 'Accept-Encoding: gzip' "$BASE/api/bootstrap" | grep -ic '^content-encoding: gzip'); gzok28=$(python3 -c "import gzip,json,sys; print('ok' if json.loads(gzip.open(sys.argv[1]).read())['ok'] else 'bad')" "$WORK/boot.gz" 2>/dev/null)
check "28-8" "ok|ok|ok|304|1|ok" "$(jget "$WORK/rs28.json" "(lambda m: 'ok' if len(m['before'])==5 and all(len(r)==4 for r in m['before']) and sum(c['count'] for r in m['before'] for c in r)==m['rated'] else 'bad')(d['riskMatrix'])")|$(python3 -c "import json,sys; d=json.load(open(sys.argv[1],encoding='utf-8')); s=json.dumps(d,ensure_ascii=False); print('ok' if 'safetyDuties' in s and 'dutyLogs' in s and 'password_hash' not in s else 'bad')" "$WORK/bk28.json")|$(jget "$WORK/ac28.json" "'ok' if d['logs'] and set(i['category'] for i in d['logs'])=={'duty'} else 'bad'")|$c28et|$gz28|$gzok28" "위험성 지도 5×4칸 합계 일치 · 백업에 일정과 완료 기록 포함(비밀번호 제외) · 활동 이력 분류 · 바뀌지 않은 화면 304 · 큰 응답 압축"

# 28-9 위원회 심사표 등급 — 제안 목록의 등급을 센 값과 보고서·CSV 숫자가 같다
get pl28 "$A" "/api/proposals?limit=200" >/dev/null; get rg28 "$A" "/api/reports/summary?range=month" >/dev/null; curl -s -b "$A" "$BASE/api/reports/summary.csv?range=month" -o "$WORK/rg28.csv"
gr28=$(python3 - "$WORK/pl28.json" "$WORK/rg28.json" "$WORK/rg28.csv" "$MONTH_KST" <<'PY'
import csv,datetime,io,json,sys
kst=datetime.timezone(datetime.timedelta(hours=9))
month=lambda s: datetime.datetime.fromisoformat(s.replace('Z','+00:00')).astimezone(kst).strftime('%Y-%m')
want={k:0 for k in '가나다라'}
for p in json.load(open(sys.argv[1],encoding='utf-8'))['proposals']:
    if (p.get('committee') or {}).get('count') and p.get('finalGrade') in want and month(p['createdAt'])==sys.argv[4]: want[p['finalGrade']]+=1
o=json.load(open(sys.argv[2],encoding='utf-8'))['proposals']['official']; got={g['key']:g['count'] for g in o['grades']}
rows={r[0]:r[1] for r in csv.reader(io.StringIO(open(sys.argv[3],encoding='utf-8-sig').read())) if len(r)>1}
print('ok' if got==want and o['graded']==sum(want.values()) else 'bad', 'ok' if all(rows.get(f'위원회 심사표 {k} 등급')==str(n) for k,n in want.items()) else 'bad', 'yes' if sum(want.values()) else 'none', want)
PY
)
check "28-9" "ok|ok|yes" "$(echo "$gr28" | cut -d' ' -f1)|$(echo "$gr28" | cut -d' ' -f2)|$(echo "$gr28" | cut -d' ' -f3)" "보고서의 위원회 심사표 등급(가·나·다·라)이 제안 목록·CSV와 일치 ($(echo "$gr28" | cut -d' ' -f4-))"

# 28-10 문서 날짜 — 워드·엑셀에는 한국 시간 날짜를 연도까지 찍는다(밤 12시~아침 9시 기록이 하루 전 날짜로 나오지 않는다)
doc28=$(python3 - "$WORK" "$TODAY_KST" <<'PY'
import re,sys,zipfile,openpyxl
w,dot=sys.argv[1],sys.argv[2].replace('-','.'); bad=[]
def docx(p): return re.sub(r'<[^>]+>',' ',zipfile.ZipFile(f'{w}/{p}').read('word/document.xml').decode('utf-8'))
def xlsx(p): return ' '.join(c.value for s in openpyxl.load_workbook(f'{w}/{p}').worksheets for r in s.iter_rows() for c in r if isinstance(c.value,str))
for p in ['tbm34-one.docx','kp34-one.docx','rv34-one.docx','pp34-bulk.docx','tbm34.xlsx','kp34.xlsx','rv34.xlsx','pp34.xlsx']:
    t=(docx if p.endswith('docx') else xlsx)(p)
    if dot not in t: bad.append(p+' 날짜 없음')
    m=re.search(r'20\d{2}-\d{2}-\d{2}|(?<![\d./])\d{2}/\d{2} \d{2}:\d{2}|\[object|undefined|NaN',t)
    if m: bad.append(p+' '+m.group(0))
print(', '.join(bad) or 'ok')
PY
)
kd28=$("${NODE_BIN:-node}" -e "const o=require('$HERE/../office.js'), n='2026-12-28T20:30:00.000Z'; console.log([o.docDay(n), o.docStamp(n), o.docDay('2026-12-29'), o.docDay('') + o.docStamp(null) + 'none'].join('|'))")
check "28-10" "ok|2026.12.29|2026.12.29 05:30|2026.12.29|none" "$doc28|$kd28" "문서 날짜: 워드 4종·엑셀 4종 모두 연도까지 · 새벽 기록도 한국 날짜"
# 28-12 워드 표 모양 — 모든 표가 본문 너비(10306)에 맞고, 한 표 안의 줄은 칸 수를 합치면 같으며, 서명 그림은 줄 간격에 잘리지 않는다
form28=$(python3 - "$WORK" <<'PY'
import re,sys,zipfile
w=sys.argv[1]; bad=[]; signs=0
for p in ['tbm34-one.docx','kp34-one.docx','rv34-one.docx','pp34-bulk.docx']:
    x=zipfile.ZipFile(f'{w}/{p}').read('word/document.xml').decode('utf-8')
    for t in re.findall(r'<w:tbl>.*?</w:tbl>',x,re.S):
        g=[int(v) for v in re.findall(r'<w:gridCol w:w="(\d+)"',t)]
        if abs(sum(g)-10306)>12: bad.append(f'{p} 너비 {sum(g)}')
        for r in re.findall(r'<w:tr[ >].*?</w:tr>',t,re.S):
            n=sum(int((re.search(r'<w:gridSpan w:val="(\d+)"',c) or [0,1])[1]) for c in re.findall(r'<w:tc>.*?</w:tc>',r,re.S))
            if n!=len(g): bad.append(f'{p} 칸 {n}/{len(g)}')
    for para in re.findall(r'<w:p>(?:(?!</w:p>).)*?<w:drawing>',x,re.S):
        signs+=1
        if 'w:lineRule="auto"' not in para: bad.append(p+' 그림 줄 간격')
print((', '.join(bad[:4]) or 'ok')+('|서명' if signs>=3 else f'|그림 {signs}'))
PY
)
check "28-12" "ok|서명" "$form28" "워드 표: 본문 너비·칸 수 일치 · 서명 그림이 잘리지 않음"
if [ -n "${AUDIT_DB:-}" ] && [ -f "$AUDIT_DB" ]; then
  "${NODE_BIN:-node}" -e "const D=require('$HERE/../node_modules/better-sqlite3'); const db=new D(process.argv[1]); db.prepare('update risk_opinions set created_at=? where id=?').run('2025-12-28T20:30:00.000Z', Number(process.argv[2]))" "$AUDIT_DB" "$RVID33"
  get ly28 "$A" "/api/risk-opinions/$RVID33" >/dev/null
  check "28-11" "2025.12.29 05:30" "$(jget "$WORK/ly28.json" "d['opinion']['createdLabel']")" "올해가 아닌 기록은 화면에서도 연도까지 표시"
fi


echo
echo "SUMMARY pass=$PASS fail=$FAIL"
[ "$FAIL" -eq 0 ]
