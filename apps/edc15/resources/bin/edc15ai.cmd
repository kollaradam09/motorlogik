@echo off
rem edc15ai: EDC15 AI from the command line. Runs the app's bundled Node with the CLI script.
setlocal
set ELECTRON_RUN_AS_NODE=1
"%~dp0..\..\EDC15 AI.exe" "%~dp0..\app.asar\build\cli\edc15ai.js" %*
endlocal & exit /b %ERRORLEVEL%
