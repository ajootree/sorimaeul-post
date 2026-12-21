@echo off
setlocal
cd /d "%~dp0"
where node >nul 2>nul
if not errorlevel 1 (
  node server.js --open
  pause
  exit /b
)
for /f "usebackq delims=" %%P in (`powershell -NoProfile -Command "Get-AppxPackage *CodexPrimaryRuntime* | ForEach-Object { Join-Path $_.InstallLocation 'dependencies\node\bin\node.exe' } | Where-Object { Test-Path -LiteralPath $_ } | Select-Object -First 1"`) do (
  "%%P" server.js --open
  pause
  exit /b
)
echo Please install Node.js 22 or later and run this file again.
pause

