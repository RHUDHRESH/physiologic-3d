@echo off
setlocal
cd /d "%~dp0"
if exist "release\Factory.html" cd release
if /i "%~1"=="offline" goto offline
where node.exe >nul 2>&1
if errorlevel 1 goto offline
echo Checking the public demo...
node.exe "demo-check.mjs"
if errorlevel 1 goto offline
start "" "https://physiologic-3d.vercel.app/"
if not errorlevel 1 exit /b 0
:offline
echo Opening the offline factory.
start "" "%CD%\Factory.html"
