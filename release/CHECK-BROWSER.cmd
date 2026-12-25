@echo off
setlocal
cd /d "%~dp0"
if exist "C:\ProgramData\anaconda3\python.exe" (
 "C:\ProgramData\anaconda3\python.exe" -c "import PySide6.QtWebEngineWidgets" 2>nul
 if not errorlevel 1 goto embedded
)
node.exe browser-check.mjs
goto result
:embedded
"C:\ProgramData\anaconda3\python.exe" -u browser-qt.py
:result
if errorlevel 1 (
 echo Browser check could not finish. See the error above and QA.md.
) else (
 echo Screenshots saved in the screenshots folder.
)
pause
