@echo off
setlocal
cd /d "%~dp0"
chcp 65001 >nul
title TTB GROUP - He thong dieu hanh moi (Node.js + MySQL)

echo ========================================================
echo    TTB GROUP - HE THONG DIEU HANH (NODE.JS + MYSQL)
echo ========================================================
echo.

where node >nul 2>nul
if errorlevel 1 (
    echo [LOI] Khong tim thay Node.js trong PATH. Vui long cai Node.js 20+ truoc.
    pause
    exit /b 1
)

netstat -ano | findstr ":3306 " | findstr "LISTENING" >nul 2>nul
if errorlevel 1 (
    if exist "D:\website\dev\mysql\bin\mysqld.exe" (
        echo [1/2] Dang khoi dong MySQL/MariaDB cuc bo...
        start "TTB MariaDB 3306" /MIN /D "D:\website\dev" "D:\website\dev\mysql\bin\mysqld.exe" --defaults-file=D:\website\dev\mysql\bin\my.ini --standalone
        timeout /t 3 /nobreak >nul
    ) else (
        echo [CANH BAO] Port MySQL 3306 chua mo. Hay bat MySQL/XAMPP truoc.
    )
) else (
    echo [1/2] MySQL/MariaDB dang chay san tren cong 3306.
)

if not exist "backend\dist\server.js" (
    echo [BUILD] Chua co backend\dist\server.js, dang bien dich...
    pushd backend
    call npm run build
    popd
)
if not exist "frontend\dist\index.html" (
    echo [BUILD] Chua co frontend\dist\index.html, dang bien dich...
    pushd frontend
    call npm run build
    popd
)

echo [2/2] Dang khoi dong may chu Node.js tai http://127.0.0.1:8765 ...
echo Nhan Ctrl+C de dung may chu.
echo.
node backend\dist\server.js

echo.
echo May chu da dung.
pause
endlocal
