@echo off
setlocal
cd /d "%~dp0..\runtimes\node"
if errorlevel 1 (
  echo Could not find the ORBIT Node.js runtime folder.
  pause
  exit /b 1
)
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js 22.13 or newer is required. Install it from https://nodejs.org/
  pause
  exit /b 1
)
echo.
echo Starting ORBIT Server...
node --version
node src\server.js
echo.
echo ORBIT stopped. Review any error above.
pause
