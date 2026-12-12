; Motronic AI installer additions (electron-builder include).
; Puts the folder with motronicai.cmd on the user's PATH so "motronicai" works in any new terminal.

!macro customInstall
  nsExec::ExecToLog 'powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "$INSTDIR\resources\installer\user-path.ps1" add "$INSTDIR\resources\bin"'
  Pop $0
!macroend

!macro customUnInstall
  nsExec::ExecToLog 'powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "$INSTDIR\resources\installer\user-path.ps1" remove "$INSTDIR\resources\bin"'
  Pop $0
  ; motronicai:// links (Kado sign-in). The app registers them itself each start, so they outlive a plain uninstall.
  DeleteRegKey HKCU "Software\Classes\motronicai"
!macroend
