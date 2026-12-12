@echo off
rem @@CLI@@: @@NAME@@ from the command line. Runs the app's bundled Node with the CLI script.
setlocal
set ELECTRON_RUN_AS_NODE=1
"%~dp0..\..\@@NAME@@.exe" "%~dp0..\app.asar\build\cli\@@CLI@@.js" %*
endlocal & exit /b %ERRORLEVEL%
