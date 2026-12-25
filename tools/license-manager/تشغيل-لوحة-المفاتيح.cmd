@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0\..\.."
echo Starting Tadber License Manager...
start "" "http://127.0.0.1:4390"
node tools/license-manager/server.mjs
pause
