@echo off
setlocal
cd /d "%~dp0"
title JARVIS AI - Secure One Click Launcher
where python >nul 2>nul
if errorlevel 1 (
  echo Python is not installed or not on PATH.
  pause
  exit /b 1
)
where npm >nul 2>nul
if errorlevel 1 (
  echo Node.js / npm is not installed or not on PATH.
  pause
  exit /b 1
)
python START-JARVIS.py
pause
