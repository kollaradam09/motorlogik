; ME7 AI installer additions (electron-builder include).
; Puts the folder with me7ai.cmd on the user's PATH so "me7ai" works in any new terminal.

!macro customInstall
  nsExec::ExecToLog 'powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "$INSTDIR\resources\installer\user-path.ps1" add "$INSTDIR\resources\bin"'
  Pop $0
!macroend

!macro customUnInstall
  nsExec::ExecToLog 'powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "$INSTDIR\resources\installer\user-path.ps1" remove "$INSTDIR\resources\bin"'
  Pop $0
!macroend
