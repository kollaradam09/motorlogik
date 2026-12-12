@echo off
rem motronicai: Motronic AI from the command line. Runs the app's bundled Node with the CLI script.
setlocal
set ELECTRON_RUN_AS_NODE=1
"%~dp0..\..\Motronic AI.exe" "%~dp0..\app.asar\build\cli\motronicai.js" %*
endlocal & exit /b %ERRORLEVEL%
