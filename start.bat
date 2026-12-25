@echo off
cd /d "%~dp0"
if not exist .venv\Scripts\python.exe python -m venv .venv
.venv\Scripts\python.exe -c "import fastapi, uvicorn, psutil, pystray" >nul 2>&1
if errorlevel 1 (
  .venv\Scripts\python.exe -m pip install -r requirements.txt
  if errorlevel 1 goto done
)
if "%~1"=="--console" (
  shift
  .venv\Scripts\python.exe -m server.main %1 %2 %3 %4
  goto done
)
start "" .venv\Scripts\pythonw.exe tray.py %*
exit /b 0
:done
pause
