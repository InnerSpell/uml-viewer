@echo off
rem uml-viewer: поднять локальную службу и открыть страницу.
cd /d %~dp0
start "" /min python server.py 18410
timeout /t 1 >nul
start "" http://127.0.0.1:18410/
