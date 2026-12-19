@echo off
setlocal enabledelayedexpansion
cd /d "%~dp0"
title TCP Debug Tool - Dev Launcher

echo ============================================
echo    TCP Debug Tool - Dev Launcher
echo ============================================
echo.

rem ---------- 1. Detect Node.js ----------
set "NODE_CMD="
where node >nul 2>nul
if %errorlevel%==0 (
    for /f "delims=" %%i in ('where node') do (
        set "NODE_CMD=%%i"
        goto :node_found
    )
)
:node_found

if not defined NODE_CMD (
    echo [ERROR] Node.js not found. Please install Node.js 18+:
    echo         https://nodejs.org/
    echo.
    pause
    exit /b 1
)

echo [INFO] Node: %NODE_CMD%
node -v
echo.

rem ---------- 2. Ensure dependencies ----------
call :ensure_deps
if errorlevel 1 (
    echo.
    echo [ERROR] Dependency install failed. See messages above.
    pause
    exit /b 1
)

echo.
echo [INFO] Dependencies ready. Starting dev server...
echo [TIP] npm run dev stays running. Close this window or press Ctrl+C to exit.
echo.
call npm run dev
endlocal
exit /b 0

rem ============================================================
rem   Subroutine: ensure dependencies installed
rem   Returns errorlevel: 0=OK  1=failed
rem ============================================================
:ensure_deps
if not exist "node_modules" (
    echo [INFO] Installing dependencies ... this may take a while.
    echo.
    call npm install
    if errorlevel 1 (
        echo.
        echo [ERROR] npm install failed. Possible causes:
        echo   - allow-scripts gating: electron/esbuild postinstall not run.
        echo     Run:  npm approve-scripts electron esbuild vue-demi
        echo     Then:  npm install
        echo   - Network issue: set a mirror if needed:
        echo     npm config set registry https://registry.npmmirror.com
        echo.
        exit /b 1
    )
)

if not exist "node_modules\electron\dist\electron.exe" (
    echo [WARN] electron binary missing, trying to restore ...
    echo.
    call npm install
    if errorlevel 1 (
        echo [ERROR] Still cannot restore electron. Run manually:
        echo   npm approve-scripts electron esbuild vue-demi
        echo   npm install
        echo.
        exit /b 1
    )
    if not exist "node_modules\electron\dist\electron.exe" (
        echo [ERROR] electron binary still missing. Please run the commands above manually.
        exit /b 1
    )
)

exit /b 0