@echo off
rem Thiranex - start the website locally (double-click this file)
cd /d "%~dp0"
title Thiranex local server

where node >nul 2>nul
if errorlevel 1 (
  echo Node.js is not installed. Install the LTS version from https://nodejs.org then run this file again.
  pause
  exit /b 1
)

if not exist node_modules (
  echo Installing dependencies, one moment...
  call npm install --omit=dev --no-audit --no-fund
)

if not exist .env (
  copy .env.example .env >nul
  echo.
  echo A settings file ^(.env^) was created. Notepad will open: fill in SMTP_PASS ^(Gmail App Password^)
  echo and SHEETS_SECRET, save, close Notepad, then press any key here.
  start /wait notepad .env
)

echo.
echo Website: http://localhost:3000   ^(press Ctrl+C to stop^)
start "" http://localhost:3000
node server.js
pause
