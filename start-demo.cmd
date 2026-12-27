@echo off
cd /d "%~dp0"
docker info >nul 2>&1
if errorlevel 1 (
  echo Docker Desktop is not running. Open it, wait until it says running, then try again.
  pause
  exit /b 1
)
node scripts\setup-env.mjs
docker compose up -d --build
if errorlevel 1 (
  echo The demo did not start. Read the message above.
  pause
  exit /b 1
)
echo Waiting for n8n...
for /l %%i in (1,1,120) do (
  curl -sf http://127.0.0.1:5678/healthz/readiness >nul 2>&1 && goto ready
  timeout /t 2 /nobreak >nul
)
echo n8n is still starting. The demo works meanwhile.
:ready
start http://127.0.0.1:4500/
echo.
echo The demo is running. One page has opened in your browser. It links to everything.
echo It keeps running in Docker after you close this window. No need to start it again.
echo To stop the demo, quit Docker Desktop.
echo.
pause
