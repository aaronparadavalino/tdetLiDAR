@echo off
setlocal
cd /d "%~dp0"
where node >nul 2>&1
if errorlevel 1 (
    echo No se encontro Node.js en el PATH.
    echo Instala Node.js 22 o superior y vuelve a intentarlo.
    exit /b 1
)
start "LiDAR 2d server" node server.mjs
timeout /t 2 /nobreak >nul
start "" "http://localhost:8080"
endlocal
