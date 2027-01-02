@echo off
title Tarkov Friend
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js is not installed. Use TarkovFriend.exe from the GitHub release instead, or get Node.js LTS from https://nodejs.org
  pause
  exit /b 1
)
node server.js --background
