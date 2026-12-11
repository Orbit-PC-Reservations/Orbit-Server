@echo off
setlocal
title ORBIT Server Launcher

echo.
echo  ==========================
echo       ORBIT Server
echo  ==========================
echo.
echo  Choose the runtime:
echo.
echo    [1] Node.js
echo    [2] Java
echo    [Q] Quit
echo.
choice /c 12Q /n /m "Select an option: "

if errorlevel 3 exit /b 0
if errorlevel 2 goto java
if errorlevel 1 goto node

:node
call "%~dp0run-node.cmd"
goto finished

:java
call "%~dp0run-java.cmd"
goto finished

:finished
echo.
pause
