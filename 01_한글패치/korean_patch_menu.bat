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
set "PATCH=%~dp0..\02_유지보수\patch.js"
set "TASK=CursorKoPatchAuto"

:menu
cls
echo ==============================
echo   Cursor 한글 패치 메뉴
echo ==============================
echo   1. 한글 패치 적용 (Cursor 종료 후)
echo   2. 영어 원본으로 복원
echo   3. 현재 적용 상태 확인
echo   4. 업데이트 후 자동 재적용 켜기
echo   5. 자동 재적용 끄기
echo   0. 종료
echo.
set "CH="
set /p CH=번호를 입력하세요: 
if "%CH%"=="1" ("%NODE%" "%PATCH%" apply & goto done)
if "%CH%"=="2" ("%NODE%" "%PATCH%" restore & goto done)
if "%CH%"=="3" ("%NODE%" "%PATCH%" report & goto done)
if "%CH%"=="4" (goto autoon)
if "%CH%"=="5" (goto autooff)
if "%CH%"=="0" exit /b 0
goto menu

:autoon
schtasks /Create /TN "%TASK%" /SC ONLOGON /DELAY 0000:30 /RL HIGHEST /F /TR "\"%NODE%\" \"%PATCH%\" auto"
if errorlevel 1 (echo 자동 재적용 등록에 실패했습니다.) else (echo 로그온할 때마다 Cursor 업데이트를 확인해 한글 패치를 다시 적용합니다.)
goto done

:autooff
schtasks /Delete /TN "%TASK%" /F
goto done

:done
echo.
pause
goto menu
