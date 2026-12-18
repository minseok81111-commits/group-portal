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
check "9-9" "200|doing" "$c_st1|$(jget "$WORK/issue_st1.json" "d['issue']['status']")" "다른 계정에서 원탭 상태 변경: 미조치 → 조치중"

c_st2=$(curl -s -o "$WORK/issue_st2.json" -w "%{http_code}" -b "$NC" -X PATCH -H "Content-Type: application/json" -d '{"status":"done"}' "$BASE/api/issues/$ISSID/status")
resolved=$(jget "$WORK/issue_st2.json" "d['issue']['resolvedAt']")
check "9-10" "200|done|yes" "$c_st2|$(jget "$WORK/issue_st2.json" "d['issue']['status']")|$( [ -n "$resolved" ] && echo yes || echo no )" "조치중 → 조치완료 (resolvedAt=$resolved)"

c_stbad=$(curl -s -o /dev/null -w "%{http_code}" -b "$NC" -X PATCH -H "Content-Type: application/json" -d '{"status":"nope"}' "$BASE/api/issues/$ISSID/status")
check "9-11" "400" "$c_stbad" "알 수 없는 상태 값 → 400"

curl -s -b "$NC" "$BASE/api/issues?status=done" -o "$WORK/issue_done.json"
curl -s -b "$NC" "$BASE/api/issues?status=open" -o "$WORK/issue_open.json"
in_done=$(python3 -c "import json; d=json.load(open('$WORK/issue_done.json')); print('yes' if any(i['id']==int('$ISSID') for i in d.get('issues',[])) else 'no')")
in_open=$(python3 -c "import json; d=json.load(open('$WORK/issue_open.json')); print('yes' if any(i['id']==int('$ISSID') for i in d.get('issues',[])) else 'no')")
check "9-12" "yes|no" "$in_done|$in_open" "상태 필터(조치완료/미조치) 조회 구분"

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
check "10-2" "휴먼TSS 시설·안전 포털|HS2 포털|/|/|standalone|#05080f" "$man" "manifest 내용(name/short_name/start_url/scope/display/theme_color)"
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

echo "=== [11B] 받는 이메일 주소 직접 변경(PUT /api/mail/recipient) ==="
c_mput_unauth=$(curl -s -o /dev/null -w "%{http_code}" -X PUT -H "Content-Type: application/json" \
  -d '{"email":"x@example.com"}' "$BASE/api/mail/recipient")
check "11-9" "401" "$c_mput_unauth" "비로그인 수신 주소 변경 → 401"

c_mput_bad=$(curl -s -o "$WORK/mail_put_bad.json" -w "%{http_code}" -b "$NA" -X PUT -H "Content-Type: application/json" \
  -d '{"email":"not-an-email"}' "$BASE/api/mail/recipient")
check "11-10" "400|BAD_EMAIL" "$c_mput_bad|$(jget "$WORK/mail_put_bad.json" "d.get('code','')")" "잘못된 이메일 형식은 400 BAD_EMAIL"

c_mput=$(curl -s -o "$WORK/mail_put.json" -w "%{http_code}" -b "$NA" -X PUT -H "Content-Type: application/json" \
  -d '{"email":"soft8111@naver.com"}' "$BASE/api/mail/recipient")
c_mstat2=$(curl -s -o "$WORK/mail_status2.json" -w "%{http_code}" -b "$NB" "$BASE/api/mail/status")
check "11-11" "200|soft8111@naver.com|db|200|soft8111@naver.com|db" \
  "$c_mput|$(jget "$WORK/mail_put.json" "d.get('to','')")|$(jget "$WORK/mail_put.json" "d.get('toSource','')")|$c_mstat2|$(jget "$WORK/mail_status2.json" "d.get('to','')")|$(jget "$WORK/mail_status2.json" "d.get('toSource','')")" \
  "수신 주소 저장 → 다른 세션의 상태 API 에도 새 주소 반영"

c_mtest2=$(curl -s -o "$WORK/mail_test2.json" -w "%{http_code}" -b "$NA" -X POST "$BASE/api/mail/test")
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
print('yes' if rows and rows[0].get('target')=='soft8111@naver.com' and rows[0].get('login_id')=='test.phone' else 'no')
PY
)
check "11-15" "yes" "$mail_put_audit" "감사로그 mail.recipient.update 기록(변경자·새 주소)"

echo
echo "SUMMARY pass=$PASS fail=$FAIL"
[ "$FAIL" -eq 0 ]
