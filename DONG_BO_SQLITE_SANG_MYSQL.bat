@echo off
setlocal
cd /d "%~dp0"
chcp 65001 >nul
title TTB GROUP - Dong bo SQLite sang MySQL

echo ========================================================
echo     DONG BO DU LIEU TU SQLITE SANG MYSQL (HE THONG MOI)
echo ========================================================
echo.

netstat -ano | findstr ":3306 " | findstr "LISTENING" >nul 2>nul
if errorlevel 1 (
    if exist "D:\website\dev\mysql\bin\mysqld.exe" (
        echo Dang khoi dong MySQL/MariaDB cuc bo...
        start "TTB MariaDB 3306" /MIN /D "D:\website\dev" "D:\website\dev\mysql\bin\mysqld.exe" --defaults-file=D:\website\dev\mysql\bin\my.ini --standalone
        timeout /t 3 /nobreak >nul
    )
)

where py >nul 2>nul
if %errorlevel%==0 (
    py -3 database\export_sqlite_to_mysql.py
) else (
    python database\export_sqlite_to_mysql.py
)
if errorlevel 1 (
    echo [LOI] Khong xuat duoc du lieu tu SQLite.
    pause
    exit /b 1
)

node database\setup-mysql.mjs --with-sqlite-data
if errorlevel 1 (
    echo [LOI] Khong nap duoc du lieu vao MySQL.
    pause
    exit /b 1
)

echo.
echo [HOAN TAT] Da dong bo toan bo tai khoan va du lieu sang MySQL!
pause
endlocal
