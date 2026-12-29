@echo off
title Pinch Chess
where node >nul 2>nul || (echo Pinch Chess needs Node.js. Get it free from https://nodejs.org and run this again. & pause & exit /b 1)
node "%~dp0server.mjs" --open
pause
