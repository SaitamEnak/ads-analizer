@echo off
chcp 65001 >nul
title Ads Analizer - Dashboard
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo No se encontro Node.js. Instalalo desde https://nodejs.org ^(version 22.9 o mas nueva^).
  pause
  exit /b 1
)

if not exist ".env" (
  echo Falta el archivo .env. Copia .env.example como .env y pega tu token en META_ACCESS_TOKEN=
  pause
  exit /b 1
)

rem Lee el puerto de .env (por defecto 3010)
set "PORT=3010"
for /f "usebackq tokens=1,* delims==" %%a in (".env") do (
  if /i "%%a"=="PORT" set "PORT=%%b"
)

echo Levantando el dashboard en http://localhost:%PORT%
echo Cerra esta ventana (o Ctrl+C) para detenerlo.
echo.

rem Abre el navegador a los 2 segundos, mientras arranca el servidor
start "" /b cmd /c "timeout /t 2 /nobreak >nul & start http://localhost:%PORT%"

node --env-file-if-exists=.env src/server.js

echo.
echo El servidor se detuvo.
pause
