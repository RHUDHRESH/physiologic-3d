@echo off
setlocal
cd /d "%~dp0"
where node.exe >nul 2>&1
if errorlevel 1 (
 echo Node.js is missing. Opening the standalone workstation.
 start "" "Factory.html"
 exit /b 0
)
node.exe serve.mjs --open
if errorlevel 1 pause
