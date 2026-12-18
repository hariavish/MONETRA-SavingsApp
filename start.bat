@echo off
REM Starts a tiny local server so Chrome/Edge can install My Savings. Keep the port the same every time.
cd /d "%~dp0"
start "" msedge http://localhost:5173/index.html
python -m http.server 5173
