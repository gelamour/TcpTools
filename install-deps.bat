@echo off
setlocal enabledelayedexpansion
cd /d "%~dp0"
title TCP Debug Tool - Install Dependencies

echo ============================================
echo    TCP Debug Tool - Install Dependencies
echo ============================================
echo.
echo [INFO] npm cache is configured to .\npm-cache
 echo        to avoid permission issues in the system cache folder.
echo.

where node >nul 2>nul
if errorlevel 1 (
    echo [ERROR] Node.js not found. Please install Node.js 18+ first.
    pause
    exit /b 1
)
echo [INFO] Node version:
node -v
echo.

echo [INFO] Running npm install ... this may take a while.
echo.
call npm install
if errorlevel 1 (
    echo.
    echo [WARN] npm install returned a non-zero code.
    echo   Possible causes and fixes:
    echo     - allow-scripts gating: electron / esbuild / vue-demi
    echo       build scripts were not approved to run.
    echo       Run:
    echo         npm approve-scripts electron esbuild vue-demi
    echo         npm install
    echo     - Network: switch mirror if needed
    echo         npm config set registry https://registry.npmmirror.com
    echo.
    pause
    exit /b 1
)

if not exist "node_modules\electron\dist\electron.exe" (
    echo [WARN] electron binary missing, triggering postinstall ...
    call npm install
    if not exist "node_modules\electron\dist\electron.exe" (
        echo [ERROR] electron binary still missing. Run manually:
        echo   npm approve-scripts electron esbuild vue-demi
        echo   npm install
        pause
        exit /b 1
    )
)

echo.
echo [DONE] Dependencies installed. Run start-dev.bat to launch the app.
echo.
pause
exit /b 0