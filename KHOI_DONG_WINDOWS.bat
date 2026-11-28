@echo off
setlocal
cd /d "%~dp0"
chcp 65001 >nul
title TTB GROUP - He thong dieu hanh so

echo ============================================
echo       TTB GROUP - HE THONG DIEU HANH SO
echo ============================================
echo.

where py >nul 2>nul
if %errorlevel%==0 (
    py -3 --version
    if %errorlevel%==0 goto RUN_SERVER
)

where python >nul 2>nul
if %errorlevel%==0 (
    python --version
    if %errorlevel%==0 goto RUN_PYTHON
)

echo KHONG TIM THAY PYTHON 3.
echo Vui long cai Python 3.10 tro len tu https://www.python.org/downloads/windows/
echo Khi cai dat, danh dau tuy chon "Add python.exe to PATH".
echo Sau do dong cua so nay va chay lai KHOI_DONG_WINDOWS.bat.
echo.
pause
exit /b 1

:RUN_SERVER
echo.
echo Dang khoi dong may chu TTB...
py -3 server.py
goto END

:RUN_PYTHON
echo.
echo Dang khoi dong may chu TTB...
python server.py

:END
echo.
echo May chu da dung hoac gap loi. Kiem tra thong bao phia tren.
pause
endlocal
