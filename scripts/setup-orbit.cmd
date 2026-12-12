@echo off
setlocal
title ORBIT First-Time Setup
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0setup-orbit.ps1"
if errorlevel 1 (
  echo.
  echo ORBIT setup could not start. Review the message above.
  pause
)
