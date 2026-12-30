@echo off
setlocal
cd /d "%~dp0"
if exist "..\Newsstand.exe" (
    start "" "..\Newsstand.exe"
    exit /b
)
if exist "..\runtime\pythonw.exe" (
    start "" "..\runtime\pythonw.exe" -B "%~dp0app.py"
    exit /b
)
if not exist "..\.venv\Scripts\python.exe" (
    py -3 -m venv "..\.venv" || goto fail
)
"..\.venv\Scripts\python.exe" -c "import sys,bs4,requests; assert sys.version_info >= (3,10)" 2>nul || (
    "..\.venv\Scripts\python.exe" -m pip install -r "..\shared\requirements.txt" || goto fail
)
start "" "..\.venv\Scripts\pythonw.exe" -B "%~dp0app.py"
exit /b
:fail
echo Please install Python 3.10+ with the Python launcher or use the Windows portable ZIP.
pause
exit /b 1
