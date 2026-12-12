@echo off
rem BizFinder: sets up email (sign-in codes and sign-in alerts) step by step: Gmail, Vercel, Render.
rem Nothing is switched on before a test email went through the website.
title BizFinder - set up email
cd /d "%~dp0"
where node >nul 2>nul || (echo Node.js 22.13 or newer is required: https://nodejs.org & pause & exit /b 1)
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\setup-email.ps1" %*
echo.
pause
