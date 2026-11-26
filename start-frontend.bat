@echo off
rem BizFinder: start only the website on http://localhost:3000 (start the backend first).
title BizFinder frontend
cd /d "%~dp0"
where node >nul 2>nul || (echo Node.js 22.13 or newer is required: https://nodejs.org & pause & exit /b 1)
node scripts\start.mjs frontend
if errorlevel 1 pause
