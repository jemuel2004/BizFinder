@echo off
rem BizFinder: start only the backend (REST API on http://localhost:4000 and the background worker).
title BizFinder backend
cd /d "%~dp0"
where node >nul 2>nul || (echo Node.js 22.13 or newer is required: https://nodejs.org & pause & exit /b 1)
node scripts\start.mjs backend
if errorlevel 1 pause
