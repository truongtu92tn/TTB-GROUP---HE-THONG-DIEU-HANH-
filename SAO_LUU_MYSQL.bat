@echo off
setlocal
cd /d "%~dp0"
chcp 65001 >nul
title TTB GROUP - Sao luu du lieu MySQL

echo ========================================================
echo            SAO LUU CO SO DU LIEU MYSQL TTB
echo ========================================================
echo.

node database\backup-mysql.mjs
if errorlevel 1 (
    echo [LOI] Sao luu that bai. Kiem tra MySQL dang chay va file .env.
    pause
    exit /b 1
)

echo.
echo Ban sao luu da duoc luu trong thu muc private\backups\
pause
endlocal
