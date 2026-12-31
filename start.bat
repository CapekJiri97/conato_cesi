@echo off
chcp 65001 >nul
cd /d "%~dp0"
title Co na to Cesi - Server

where node >nul 2>nul
if errorlevel 1 (
  echo [CHYBA] Node.js neni nainstalovany! Stahni ho z https://nodejs.org
  pause
  exit /b 1
)

if not exist "node_modules" (
  echo Instaluji knihovny...
  call npm install
)

start "" cmd /c "timeout /t 2 /nobreak >nul && start http://localhost:3000/host"
node server/index.js
pause
