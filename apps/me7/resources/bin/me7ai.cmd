@echo off
rem me7ai: ME7 AI from the command line. Runs the app's bundled Node with the CLI script.
setlocal
set ELECTRON_RUN_AS_NODE=1
"%~dp0..\..\ME7 AI.exe" "%~dp0..\app.asar\build\cli\me7ai.js" %*
endlocal & exit /b %ERRORLEVEL%
