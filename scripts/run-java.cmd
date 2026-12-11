@echo off
setlocal
cd /d "%~dp0..\runtimes\java"
if errorlevel 1 exit /b 1

where javac >nul 2>nul
if errorlevel 1 (
  echo The Java compiler (javac) was not found.
  echo You need a JDK, not only the Java runtime. Install a Java 8 JDK
  echo or add your installed JDK's bin folder to PATH, then reopen this window.
  exit /b 1
)
where java >nul 2>nul
if errorlevel 1 (
  echo Java was not found on PATH. Install Java 8 or add its bin folder to PATH.
  exit /b 1
)

if not exist target\classes mkdir target\classes
if errorlevel 1 exit /b 1

echo Compiling ORBIT Java runtime for Java 8...
javac -source 1.8 -target 1.8 -encoding UTF-8 -d target\classes src\main\java\com\orbitpc\server\OrbitServer.java
if errorlevel 1 (
  echo Java compilation failed. Make sure a Java 8-compatible JDK is installed and active.
  exit /b 1
)

echo Starting ORBIT Server with Java...
java -cp target\classes com.orbitpc.server.OrbitServer
