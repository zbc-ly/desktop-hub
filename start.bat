@echo off
cd /d "%~dp0"
if not exist .venv\Scripts\python.exe python -m venv .venv
.venv\Scripts\python.exe -c "import server.main" >nul 2>&1
if errorlevel 1 (
  .venv\Scripts\python.exe -m pip install -r requirements.txt
  if errorlevel 1 goto done
)
.venv\Scripts\python.exe -I start_admin.py %*
if not errorlevel 1 exit /b 0
:done
pause
