@echo off
setlocal
cd /d "%~dp0frontend"
if not exist node_modules\@wllama\wllama\package.json (
  set ONNXRUNTIME_NODE_INSTALL=skip
  call npm.cmd ci
  if errorlevel 1 goto failed
)
call npm.cmd run build
if errorlevel 1 goto failed
call npm.cmd start
if errorlevel 1 goto failed
exit /b 0
:failed
echo Check the error above and make sure Node.js 24 or later is installed.
pause
exit /b 1
