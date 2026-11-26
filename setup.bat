@echo off
rem BizFinder first-time setup: dependencies, the local PostgreSQL + PostGIS database, Philippine
rem boundaries, categories, staff accounts and about 300,000 places from OpenStreetMap.
rem Add --skip-data to set up without downloading the places.
title BizFinder setup
cd /d "%~dp0"
where node >nul 2>nul || (echo Node.js 22.13 or newer is required: https://nodejs.org & pause & exit /b 1)
node scripts\start.mjs setup %*
pause
