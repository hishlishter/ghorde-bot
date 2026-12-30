@echo off
chcp 65001 >nul
cd /d "%~dp0"
title Discord Application Bot

if not exist ".env" (
  echo [ERROR] .env not found. Copy .env.example to .env and fill it.
  pause
  exit /b 1
)

if not exist "node_modules" (
  echo [INFO] Installing dependencies...
  call npm install
  if errorlevel 1 (
    echo [ERROR] npm install failed.
    pause
    exit /b 1
  )
)

if not exist "logs" mkdir "logs"

:loop
echo [%date% %time%] Starting bot...
powershell -NoProfile -ExecutionPolicy Bypass -Command "$ErrorActionPreference = 'Continue'; node src/index.js 2>&1 | Tee-Object -FilePath 'logs\bot.log' -Append"
echo [%date% %time%] Bot stopped. Restarting in 10 seconds...
timeout /t 10 /nobreak >nul
goto loop
