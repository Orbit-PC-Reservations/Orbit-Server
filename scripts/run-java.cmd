@echo off
setlocal
cd /d "%~dp0..\runtimes\java"
if errorlevel 1 exit /b 1
where java >nul 2>nul
if errorlevel 1 (
  echo JDK 21 or newer is required.
  exit /b 1
)
where mvn >nul 2>nul
if errorlevel 1 (
  echo Apache Maven is required to build the Java runtime.
  exit /b 1
)
call mvn -q package
if errorlevel 1 exit /b 1
java -jar target\orbit-server-java-0.1.0.jar
