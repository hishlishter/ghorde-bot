@echo off
title GHORDE BOT LOG
powershell -NoExit -Command "Get-Content -Path '%~dp0logs\bot.log' -Wait -Tail 100"
