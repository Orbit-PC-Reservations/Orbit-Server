@echo off
setlocal
cd /d "%~dp0..\runtimes\node"
if errorlevel 1 exit /b 1
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js 22 or newer is required. Install it from https://nodejs.org/
  exit /b 1
)
node --version
call npm start
