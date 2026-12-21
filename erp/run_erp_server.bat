@echo off
setlocal enabledelayedexpansion

REM Standalone Task Scheduler launcher for EliteERP (Waitress WSGI server).
REM Usage:
REM   run_erp_server.bat [port]
REM   run_erp_server.bat --check

set "ARG1=%~1"
set "PORT=%~1"
if "%PORT%"=="" set "PORT=8000"
if /i "%ARG1%"=="--check" set "PORT=8000"

set "SCRIPT_DIR=%~dp0"
for %%i in ("%SCRIPT_DIR%..") do set "ROOT_DIR=%%~fi"
set "LOG_DIR=%SCRIPT_DIR%logs"
set "SERVER_LOG=%LOG_DIR%\server_%PORT%.log"

if not exist "%LOG_DIR%" mkdir "%LOG_DIR%"

REM Resolve Python executable reliably for Task Scheduler (works without user PATH)
set "PY_CMD="
if exist "%SCRIPT_DIR%.venv\Scripts\python.exe" (
    set "PY_CMD=%SCRIPT_DIR%.venv\Scripts\python.exe"
) else if exist "%ROOT_DIR%\.venv\Scripts\python.exe" (
    set "PY_CMD=%ROOT_DIR%\.venv\Scripts\python.exe"
) else if exist "C:\Users\Administrator\AppData\Local\Programs\Python\Python39\python.exe" (
    set "PY_CMD=C:\Users\Administrator\AppData\Local\Programs\Python\Python39\python.exe"
) else (
    set "PY_CMD=python"
)

"%PY_CMD%" --version >nul 2>&1
if errorlevel 1 (
    echo [%DATE% %TIME%] [ERROR] Python runtime not found: %PY_CMD%>> "%SERVER_LOG%"
    exit /b 1
)

if /i "%ARG1%"=="--check" (
    echo [CHECK] SCRIPT_DIR=%SCRIPT_DIR%
    echo [CHECK] PY_CMD=%PY_CMD%
    echo [CHECK] PORT=%PORT%
    echo [CHECK] SERVER_LOG=%SERVER_LOG%
    "%PY_CMD%" -c "import django, waitress; print('[CHECK] Django & Waitress OK')"
    exit /b %errorlevel%
)

echo [%DATE% %TIME%] [INFO] Starting EliteERP on 0.0.0.0:%PORT% using %PY_CMD%>> "%SERVER_LOG%"

REM Stop any existing listener on target port before starting
for /f "tokens=5" %%p in ('netstat -aon ^| findstr ":%PORT% " ^| findstr "LISTENING"') do (
    echo [%DATE% %TIME%] [WARN] Stopping existing process PID %%p on port %PORT%>> "%SERVER_LOG%"
    taskkill /PID %%p /T /F >nul 2>&1
    timeout /t 2 /nobreak >nul
)

cd /d "%SCRIPT_DIR%"
set "DJANGO_SETTINGS_MODULE=erp.settings"
set "PYTHONUNBUFFERED=1"
set "ERP_HOST=0.0.0.0"
set "ERP_PORT=%PORT%"

"%PY_CMD%" "%SCRIPT_DIR%serve.py" >> "%SERVER_LOG%" 2>&1
set "EXIT_CODE=%errorlevel%"
echo [%DATE% %TIME%] [INFO] Server exited with code %EXIT_CODE%>> "%SERVER_LOG%"
exit /b %EXIT_CODE%

