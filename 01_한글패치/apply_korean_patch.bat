@echo off
chcp 65001 >nul
setlocal
net session >nul 2>&1
if errorlevel 1 (
  powershell -NoProfile -Command "Start-Process -FilePath '%~f0' -Verb RunAs"
  exit /b
)
set "NODE=%LOCALAPPDATA%\Programs\cursor\resources\app\resources\helpers\node.exe"
if not exist "%NODE%" set "NODE=node"
"%NODE%" "%~dp0..\02_유지보수\patch.js" apply
echo.
pause
exit /b %ERRORLEVEL%
