@echo off
rem ============================================================
rem  uml-viewer: start the server by hand (separate window).
rem  Close that window or run server-stop.bat to stop.
rem ============================================================
setlocal
set "PORT=18410"
cd /d "%~dp0"

netstat -ano | findstr :%PORT% | findstr LISTENING >nul
if not errorlevel 1 (
  echo Port %PORT% is already busy - the server seems to be running.
  echo Open http://127.0.0.1:%PORT%/
  pause
  exit /b 1
)

echo Starting uml-viewer server on port %PORT% ...
start "uml-viewer server" /min python server.py %PORT%
ping -n 3 127.0.0.1 >nul
start "" "http://127.0.0.1:%PORT%/"
echo.
echo Server window is minimized; close it or run server-stop.bat to stop.
ping -n 4 127.0.0.1 >nul
exit /b 0
