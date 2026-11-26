@echo off
rem BizFinder: double-click to start the API, the background worker and the website.
rem The first run sets everything up automatically (database, boundaries, categories and places).
title BizFinder (development)
cd /d "%~dp0"
where node >nul 2>nul || (echo Node.js 22.13 or newer is required: https://nodejs.org & pause & exit /b 1)
node scripts\start.mjs dev
if errorlevel 1 pause
