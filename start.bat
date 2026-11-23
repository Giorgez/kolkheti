@echo off
chcp 65001 >nul
title Kolkheti server
cd /d "%~dp0server"

where node >nul 2>nul
if errorlevel 1 goto nonode

if exist node_modules goto run
echo Installing - first run only...
call npm install
if errorlevel 1 goto failed

:run
echo.
echo Starting Kolkheti... keep this window open while playing.
echo Game address: http://localhost:8080
echo.
start "" "http://localhost:8080"
node server.js
echo.
echo The server stopped. Read the message above.
pause
exit /b

:nonode
echo.
echo Node.js is not installed, or Windows can't find it.
echo 1. Download "LTS" from https://nodejs.org and install it - click Next through everything.
echo 2. Restart your computer, then double-click start.bat again.
echo.
start "" "https://nodejs.org"
pause
exit /b

:failed
echo.
echo npm install failed. Check your internet connection and try again.
pause
