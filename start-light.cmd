@echo off
cd /d "%~dp0"
node scripts\setup-env.mjs
start "" /b cmd /c "timeout /t 9 >nul & start http://127.0.0.1:4500/"
echo Keep this window open during the demo. Press Ctrl+C to stop.
node --env-file=.env server\src\light.js
