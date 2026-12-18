@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0"

echo.
echo ============================================
echo   휴먼TSS 시설보안그룹 포털 - Windows 실행
echo ============================================
echo.

where node >nul 2>nul
if errorlevel 1 (
  echo [안내] 이 컴퓨터에 Node.js 가 설치되어 있지 않습니다.
  echo        아래 주소에서 LTS 버전을 받아 설치한 뒤,
  echo        이 파일을 다시 실행해 주세요.
  echo.
  echo        https://nodejs.org
  echo.
  start "" https://nodejs.org
  pause
  exit /b 1
)

for /f "tokens=*" %%v in ('node -v') do set NODEVER=%%v
echo [확인] Node.js %NODEVER% 를 찾았습니다.

if not exist "node_modules" (
  echo [설치] 필요한 파일을 내려받습니다. 처음 한 번은 몇 분 걸릴 수 있습니다.
  call npm install --omit=dev
  if errorlevel 1 (
    echo.
    echo [오류] 설치에 실패했습니다. 인터넷 연결을 확인하고 다시 실행해 주세요.
    pause
    exit /b 1
  )
)

if not exist ".env" (
  if exist ".env.example" (
    copy /y ".env.example" ".env" >nul
    echo [설정] .env 파일을 만들었습니다.
  )
)

if not exist "data\portal.db" (
  echo [준비] 처음 실행이라 예시 데이터를 만듭니다...
  call node seed.js
)

echo.
echo [실행] 잠시 뒤 브라우저가 열립니다.
echo        주소: http://localhost:3000
echo        이 검은 창을 닫으면 서버가 꺼집니다.
echo.

rem 서버가 켜질 시간을 준 뒤 브라우저를 연다
start "" cmd /c "timeout /t 5 >nul & start http://localhost:3000"
call npm start

echo.
echo 서버가 종료되었습니다.
pause
endlocal
