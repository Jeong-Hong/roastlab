@echo off
chcp 65001 >nul
title RoastLab Server
cd /d "%~dp0"
echo ========================================
echo  RoastLab 서버 시작 중...
echo  http://127.0.0.1:8000
echo  종료하려면 Ctrl+C
echo ========================================

:: Start browser after a short delay (gives server time to boot)
start "" cmd /c "timeout /t 2 /nobreak >nul & start http://127.0.0.1:8000"

python main.py
pause
