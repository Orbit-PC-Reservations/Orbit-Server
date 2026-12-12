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
  echo Node.js 22.13 or newer is required. Install the current Node.js LTS from https://nodejs.org/
  pause
  exit /b 1
)
for /f "delims=" %%V in ('node -p "process.versions.node"') do set "NODE_VERSION=%%V"
for /f "tokens=1,2,3 delims=." %%A in ("%NODE_VERSION%") do (
  set "NODE_MAJOR=%%A"
  set "NODE_MINOR=%%B"
)
if %NODE_MAJOR% LSS 22 (
  echo ORBIT requires Node.js 22.13 or newer. Found v%NODE_VERSION%.
  pause
  exit /b 1
)
if %NODE_MAJOR% EQU 22 if %NODE_MINOR% LSS 13 (
  echo ORBIT requires Node.js 22.13 or newer. Found v%NODE_VERSION%.
  pause
  exit /b 1
)
echo.
echo Starting ORBIT Server with Node.js v%NODE_VERSION%...
node src\server.js
echo.
echo ORBIT stopped. Review any error above.
pause
