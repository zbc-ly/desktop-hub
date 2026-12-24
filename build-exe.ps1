$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
$python = '.\.venv\Scripts\python.exe'
& $python -m PyInstaller --noconfirm --onefile --windowed --noupx --name 'Desktop Hub' --icon server/hub.ico --add-data 'web/dist:web/dist' --add-data 'server/delta_marks.npz:server' --collect-submodules uvicorn --collect-submodules winrt --hidden-import pystray._win32 --hidden-import PIL.IcoImagePlugin --exclude-module tkinter --exclude-module pytest tray.py
if ($LASTEXITCODE) { throw 'Build failed' }
Copy-Item -LiteralPath 'dist\Desktop Hub.exe' -Destination '.\Desktop Hub.exe' -Force
$check=Start-Process -FilePath "$PSScriptRoot\Desktop Hub.exe" -ArgumentList '--check' -WindowStyle Hidden -PassThru -Wait
if ($check.ExitCode) { throw 'Check tray.log for failure' }
