@echo off
title ResQ360 - Emergency Response Hub
cd /d "%~dp0"
cls

echo =================================================================
echo   [!] RESQ360 - EMERGENCY RESPONSE HUB (DUAL ACCESS) [!]
echo =================================================================
echo   [*] Launching server and opening in your default browser...
echo   [*] For mobile phone: Connect phone to same Wi-Fi and scan QR code.
echo =================================================================
echo.

start http://localhost:8080

where python >nul 2>nul
if %ERRORLEVEL% equ 0 (
    python server.py 8080
    goto end
)

where py >nul 2>nul
if %ERRORLEVEL% equ 0 (
    py server.py 8080
    goto end
)

where python3 >nul 2>nul
if %ERRORLEVEL% equ 0 (
    python3 server.py 8080
    goto end
)

echo [ERROR] Python is not installed on this PC.
echo Please download Python from https://www.python.org/ or use VS Code Live Server.
pause

:end
