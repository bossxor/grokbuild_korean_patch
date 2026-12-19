@echo off
chcp 65001 >nul
setlocal
set "NODE=%LOCALAPPDATA%\Programs\cursor\resources\app\resources\helpers\node.exe"
if not exist "%NODE%" set "NODE=node"
"%NODE%" "%~dp0..\02_유지보수\patch.js" apply
echo.
pause
exit /b %ERRORLEVEL%
