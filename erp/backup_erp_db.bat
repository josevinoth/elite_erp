@echo off
setlocal enabledelayedexpansion

REM Daily PostgreSQL Auto-Backup Script for EliteERP
REM Scheduled for 6:00 PM IST (12:30 UTC) via Windows Task Scheduler.

set "SCRIPT_DIR=%~dp0"
set "BACKUP_DIR=%SCRIPT_DIR%erp_app\sub_db\auto_backups"
set "LOG_DIR=%SCRIPT_DIR%logs"
set "LOG_FILE=%LOG_DIR%\backup_erp_db.log"
set "PG_DUMP=C:\Program Files\PostgreSQL\18\bin\pg_dump.exe"

if "%DB_NAME%"=="" set "DB_NAME=erp_003"
if "%DB_USER%"=="" set "DB_USER=postgres"
if "%DB_HOST%"=="" set "DB_HOST=localhost"
if "%DB_PORT%"=="" set "DB_PORT=5432"
if "%PGPASSWORD%"=="" set "PGPASSWORD=244613"

if not exist "%BACKUP_DIR%" mkdir "%BACKUP_DIR%"
if not exist "%LOG_DIR%" mkdir "%LOG_DIR%"

if not exist "%PG_DUMP%" (
    echo [%DATE% %TIME%] [ERROR] pg_dump.exe not found at "%PG_DUMP%">> "%LOG_FILE%"
    exit /b 1
)

REM Generate reliable YYYY-MM-DD_HHMMSS timestamp via PowerShell
for /f "usebackq delims=" %%t in (`powershell -NoProfile -Command "Get-Date -Format 'yyyy-MM-dd_HHmmss'"`) do set "TS=%%t"
set "BACKUP_FILE=%BACKUP_DIR%\%DB_NAME%_%TS%.sql"

echo [%DATE% %TIME%] [INFO] Starting backup of database "%DB_NAME%" to "%BACKUP_FILE%"...>> "%LOG_FILE%"

"%PG_DUMP%" -U "%DB_USER%" -h "%DB_HOST%" -p "%DB_PORT%" -d "%DB_NAME%" -F p -f "%BACKUP_FILE%" >> "%LOG_FILE%" 2>&1
set "DUMP_EXIT=%errorlevel%"
set "PGPASSWORD="

if not "%DUMP_EXIT%"=="0" (
    echo [%DATE% %TIME%] [ERROR] pg_dump failed with exit code %DUMP_EXIT%.>> "%LOG_FILE%"
    if exist "%BACKUP_FILE%" del /f /q "%BACKUP_FILE%" >nul 2>&1
    exit /b %DUMP_EXIT%
)

for %%f in ("%BACKUP_FILE%") do set "FILE_SIZE=%%~zf"
echo [%DATE% %TIME%] [OK] Backup completed: "%BACKUP_FILE%" (%FILE_SIZE% bytes).>> "%LOG_FILE%"

REM Retain the latest 14 backups and remove older ones
for /f "skip=14 delims=" %%o in ('dir /b /a-d /o-d "%BACKUP_DIR%\%DB_NAME%_*.sql" 2^>nul') do (
    del /f /q "%BACKUP_DIR%\%%o" >nul 2>&1
    echo [%DATE% %TIME%] [INFO] Pruned old backup: %%o>> "%LOG_FILE%"
)

exit /b 0

