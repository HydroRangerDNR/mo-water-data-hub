@echo off
rem =========================================================================
rem  Missouri Water Data Hub: offline copy. Start it on Windows.
rem
rem  Double-click this file to open the hub in your web browser.
rem
rem  What it does: starts a small web server that only this computer can
rem  reach, then opens the hub's page in your default web browser. Keep this
rem  window open while you use the hub. Close it to stop the hub.
rem
rem  It uses Python if Python is installed (server\serve_offline.py).
rem  If not, it uses Windows PowerShell, which is part of Windows
rem  (server\serve_offline.ps1). Nothing is installed or changed on the
rem  computer, and nothing is sent anywhere.
rem =========================================================================
setlocal
cd /d "%~dp0"
title Missouri Water Data Hub (offline copy)

rem 1. Python, through the "py" launcher that the Python installer adds.
py -3 -c "import sys; sys.exit(0 if sys.version_info >= (3, 7) else 1)" >nul 2>&1
if errorlevel 1 goto try_python
py -3 "server\serve_offline.py" --open --offline-copy
goto stopped

:try_python
rem 2. Python, as the "python" command.
python -c "import sys; sys.exit(0 if sys.version_info >= (3, 7) else 1)" >nul 2>&1
if errorlevel 1 goto try_powershell
python "server\serve_offline.py" --open --offline-copy
goto stopped

:try_powershell
rem 3. No Python: Windows PowerShell. "-ExecutionPolicy Bypass" lets this one
rem    script run, in this window only; it changes no setting on the computer.
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "server\serve_offline.ps1" -Open

:stopped
echo.
echo The Missouri Water Data Hub has stopped. You can close this window.
pause
