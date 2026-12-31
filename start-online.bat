@echo off
chcp 65001 >nul
cd /d "%~dp0"
title Co na to Cesi - Online Server - ngrok

where node >nul 2>nul
if errorlevel 1 goto :no_node

if not exist "node_modules" goto :install_deps
goto :run_server

:no_node
echo [CHYBA] Node.js neni nainstalovany! Stahni ho z https://nodejs.org
goto :fail

:install_deps
echo Instaluji knihovny...
call npm install
if errorlevel 1 goto :fail

:run_server
node server/start-online.js
pause
exit /b 0

:fail
pause
exit /b 1
