@echo off
cd /d "%~dp0"
set "NODE_EXE="
for /f "delims=" %%N in ('powershell.exe -NoProfile -Command "(Get-Command node.exe -ErrorAction SilentlyContinue).Source"') do set "NODE_EXE=%%N"
if not defined NODE_EXE if exist "%ProgramFiles%\nodejs\node.exe" set "NODE_EXE=%ProgramFiles%\nodejs\node.exe"
if not defined NODE_EXE if exist "%LOCALAPPDATA%\Programs\nodejs\node.exe" set "NODE_EXE=%LOCALAPPDATA%\Programs\nodejs\node.exe"
if not defined NODE_EXE if exist "%ProgramFiles%\WindowsApps\OpenAI.CodexPrimaryRuntime.v26-1209-891-0_26.1209.891.0_x64__3k8sg7r9htsxt\dependencies\node\bin\node.exe" set "NODE_EXE=%ProgramFiles%\WindowsApps\OpenAI.CodexPrimaryRuntime.v26-1209-891-0_26.1209.891.0_x64__3k8sg7r9htsxt\dependencies\node\bin\node.exe"
if not defined NODE_EXE if exist "%ProgramFiles%\WindowsApps\OpenAI.CodexPrimaryRuntime.v26-1210-742-0_26.1210.742.0_x64__3k8sg7r9htsxt\dependencies\node\bin\node.exe" set "NODE_EXE=%ProgramFiles%\WindowsApps\OpenAI.CodexPrimaryRuntime.v26-1210-742-0_26.1210.742.0_x64__3k8sg7r9htsxt\dependencies\node\bin\node.exe"
if not defined NODE_EXE (
  for /d %%D in ("%ProgramFiles%\WindowsApps\OpenAI.CodexPrimaryRuntime.*") do (
    if not defined NODE_EXE if exist "%%~fD\dependencies\node\bin\node.exe" set "NODE_EXE=%%~fD\dependencies\node\bin\node.exe"
  )
)
if not defined NODE_EXE (
  echo Node.js was not found. Install Node.js 18 or later, then run start.bat again.
  pause
  exit /b 1
)
start "" /b "%NODE_EXE%" server.js
timeout /t 3 /nobreak >nul
start "" "http://localhost:3000"
echo Traffic Tech Field Log is running at http://localhost:3000
echo Keep this window open while using the app.
pause
