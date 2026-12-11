@echo off
setlocal
cd /d "%~dp0..\runtimes\java"
if errorlevel 1 exit /b 1

where javac >nul 2>nul
if errorlevel 1 (
  echo A Java Development Kit (JDK) 21 or newer is required.
  echo Install the JDK, then reopen this terminal.
  exit /b 1
)
where java >nul 2>nul
if errorlevel 1 (
  echo Java was not found on PATH. Install the JDK, then reopen this terminal.
  exit /b 1
)

java -version 2>&1 | findstr /r /c:"version \"2[1-9]\." /c:"version \"[3-9][0-9]\." >nul
if errorlevel 1 (
  echo Java 21 or newer must be the active Java runtime on PATH.
  echo Your computer may still be using Java 8. Reopen the terminal or fix PATH.
  java -version
  exit /b 1
)

if not exist target\classes mkdir target\classes
if errorlevel 1 exit /b 1

echo Compiling ORBIT Java runtime...
javac --release 21 -d target\classes src\main\java\com\orbitpc\server\OrbitServer.java
if errorlevel 1 (
  echo Java compilation failed. Check that JDK 21 or newer is installed and active.
  exit /b 1
)

echo Starting ORBIT Server with Java...
java -cp target\classes com.orbitpc.server.OrbitServer
