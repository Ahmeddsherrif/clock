@echo off
rem One click: preview the clock on this PC at http://localhost:8000 (browsers do not run it straight from disk).
rem Close the window to stop. "serve.bat 9000" uses another port. Nothing to install.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0tools\serve.ps1" %*
if errorlevel 1 pause
