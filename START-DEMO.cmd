@echo off
setlocal
cd /d "%~dp0"
where node.exe >nul 2>&1
if errorlevel 1 (
  echo Install Node.js 20 or newer to run the offline demo.
  pause
  exit /b 1
)
node.exe scripts\offline-demo.mjs --open
if errorlevel 1 pause
