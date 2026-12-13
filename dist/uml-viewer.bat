@echo off
rem ============================================================
rem  UML-viewer - one-file launcher for Windows.
rem  Checks dependencies (Python 3, Git), installs what is
rem  missing, clones or updates the app from Git, starts it.
rem  Messages are in English to keep this file encoding-safe.
rem ============================================================
chcp 65001 >nul
setlocal EnableExtensions
title UML-viewer

set "DEST=%USERPROFILE%\uml-viewer"
set "REPO=https://github.com/InnerSpell/uml-viewer.git"
set "APP=%DEST%"
set "PORT=18410"

echo ==========================================
echo   UML-viewer: install / update / run
echo ==========================================
echo.

rem ---------- 1. Python 3 ----------
call :have_python
if errorlevel 1 (
  echo [1/3] Python 3 not found - installing...
  call :install_python
  call :refresh_path
  call :have_python
  if errorlevel 1 ( echo. & echo ERROR: could not install Python. & pause & exit /b 1 )
)
for /f "tokens=*" %%v in ('python --version 2^>^&1') do echo     %%v

rem ---------- 2. Git ----------
where git >nul 2>nul
if errorlevel 1 (
  echo [2/3] Git not found - installing...
  call :install_git
  call :refresh_path
  where git >nul 2>nul
  if errorlevel 1 ( echo. & echo ERROR: could not install Git. & pause & exit /b 1 )
)
for /f "tokens=*" %%v in ('git --version') do echo     %%v

rem ---------- 3. Copy from Git / update ----------
if exist "%APP%\server.py" (
  echo [3/3] Checking for updates...
  git -C "%DEST%" pull --ff-only
  if errorlevel 1 ( echo. & echo WARNING: update failed - starting current copy. )
) else (
  echo [3/3] Downloading uml-viewer from Git...
  if exist "%DEST%" rmdir /s /q "%DEST%"
  git clone --depth 1 "%REPO%" "%DEST%"
  if not exist "%APP%\server.py" ( echo. & echo ERROR: server.py not found in repository. & pause & exit /b 1 )
)

cd /d "%APP%"
echo.
echo Starting: http://127.0.0.1:%PORT%/
echo Keep this window open while working. Close it to stop the server.
echo.
start "" "http://127.0.0.1:%PORT%/"
python server.py %PORT%
exit /b 0

rem ==================== helpers ====================

:have_python
python -c "import sys;sys.exit(0 if sys.version_info[0]==3 else 1)" 2>nul && exit /b 0
py -3 -c "import sys;sys.exit(0 if sys.version_info[0]==3 else 1)" 2>nul && exit /b 0
exit /b 1

:install_python
where winget >nul 2>nul && (
  winget install -e --id Python.Python.3.12 --accept-source-agreements --accept-package-agreements --silent
  exit /b 0
)
echo     Downloading installer from python.org...
powershell -NoProfile -Command "[Net.ServicePointManager]::SecurityProtocol=[Net.SecurityProtocolType]::Tls12; Invoke-WebRequest -Uri 'https://www.python.org/ftp/python/3.12.8/python-3.12.8-amd64.exe' -OutFile \"$env:TEMP\python-install.exe\""
"%TEMP%\python-install.exe" /quiet InstallAllUsers=0 PrependPath=1 Include_test=0
exit /b 0

:install_git
where winget >nul 2>nul && (
  winget install -e --id Git.Git --accept-source-agreements --accept-package-agreements --silent
  exit /b 0
)
echo     Downloading installer from GitHub...
powershell -NoProfile -Command "[Net.ServicePointManager]::SecurityProtocol=[Net.SecurityProtocolType]::Tls12; Invoke-WebRequest -Uri 'https://github.com/git-for-windows/git/releases/download/v2.47.1.windows.2/Git-2.47.1.2-64-bit.exe' -OutFile \"$env:TEMP\git-install.exe\""
"%TEMP%\git-install.exe" /VERYSILENT /NORESTART
exit /b 0

:refresh_path
for /f "tokens=1,2*" %%a in ('reg query "HKCU\Environment" /v Path 2^>nul ^| findstr /R "^HKEY"') do set "HKCU_PATH=%%c"
rem свежие пути — В НАЧАЛО PATH: иначе магазинная заглушка "python"
rem (App Execution Alias) перехватит вызов после установки настоящего Python
set "PATH=%LOCALAPPDATA%\Programs\Python\Python312;%LOCALAPPDATA%\Programs\Python\Python312\Scripts;C:\Program Files\Git\cmd;%HKCU_PATH%;%PATH%"
exit /b 0
