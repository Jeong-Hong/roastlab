@echo off
chcp 65001 >nul
title RoastLab Server
cd /d "%~dp0"
echo ========================================
echo  RoastLab 서버 시작 중...
echo  http://127.0.0.1:8000
echo  종료하려면 Ctrl+C
echo ========================================
python main.py
pause
