#!/usr/bin/env bash
# 시설보안 그룹 포털 — 로컬 실행 스크립트
set -euo pipefail
cd "$(dirname "$0")"

if ! command -v node >/dev/null 2>&1; then
  echo "Node.js(20 이상)가 필요합니다. https://nodejs.org 에서 설치한 뒤 다시 실행하세요." >&2
  exit 1
fi

if [ ! -d node_modules ]; then
  echo "[start] 의존성 설치 중..."
  npm install --omit=dev
fi

if [ ! -f .env ]; then
  cp .env.example .env
  echo "[start] .env 를 만들었습니다 (.env.example 복사)."
fi

# DB 파일이 없으면 시드 실행 (게시글 52건 · 구성원 9명 · 계정 4개)
if [ ! -f data/portal.db ]; then
  echo "[start] data/portal.db 가 없어 시드 데이터를 만듭니다..."
  node seed.js
fi

exec node server.js
