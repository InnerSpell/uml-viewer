@echo off
rem ============================================================
rem  uml-viewer: stop the server by hand (kills PID on the port).
rem ============================================================
setlocal
set "PORT=18410"
set "FOUND=0"

for /f "tokens=5" %%a in ('netstat -ano ^| findstr ":%PORT% " ^| findstr LISTENING') do (
  echo Stopping server, PID %%a ...
  taskkill /PID %%a /F >nul 2>nul
  if not errorlevel 1 set "FOUND=1"
)

if "%FOUND%"=="1" (
  echo Server on port %PORT% stopped.
) else (
  echo No server found on port %PORT%.
)
ping -n 3 127.0.0.1 >nul
exit /b 0
