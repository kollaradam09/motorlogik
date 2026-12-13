; Motorlogik Setup: one small installer for the whole suite.
; The user ticks the tools they want; Setup downloads each tool's own installer from its GitHub release,
; checks its SHA-256 against the value pinned when this Setup was built, and runs it silently (per user).
; Each tool keeps its own uninstaller in Windows Settings. Setup itself installs nothing else.
; Built by suite/build.mjs, which writes .gen/tools.nsh (the sections) and .gen/build.nsh (paths, version).

Unicode true
!include "MUI2.nsh"
!include "LogicLib.nsh"
!include "Sections.nsh"
!include ".gen\build.nsh"

Name "Motorlogik"
Caption "Motorlogik Setup ${SUITE_VERSION}"
OutFile "${OUT_FILE}"
RequestExecutionLevel user
SetCompressor /SOLID lzma
ShowInstDetails show
BrandingText "Motorlogik ${SUITE_VERSION} · free software (GPL-3.0)"

Var Failed
Var Done

!define MUI_ICON "icon.ico"
!define MUI_WELCOMEFINISHPAGE_BITMAP "welcome.bmp"
!define MUI_ABORTWARNING
!define MUI_ABORTWARNING_TEXT "Stop Motorlogik Setup? Tools already installed stay installed."

!define MUI_WELCOMEPAGE_TITLE "Motorlogik"
!define MUI_WELCOMEPAGE_TEXT "Free map editors for Bosch engine computers in VAG cars, one app per ECU family.$\r$\n$\r$\nPick the ones you want. Setup downloads each from GitHub (about 130 MB each), checks it, and installs it for your Windows user.$\r$\n$\r$\nThese are test versions. Tuning can damage an engine: keep a full read of your original, try changes on a bench ECU first, and check every file in a second tool before you flash it."
!insertmacro MUI_PAGE_WELCOME

!define MUI_LICENSEPAGE_TEXT_TOP "Motorlogik is free software under the GNU GPL 3.0, with no warranty."
!insertmacro MUI_PAGE_LICENSE "..\LICENSE"

!define MUI_PAGE_HEADER_TEXT "Pick your tools"
!define MUI_PAGE_HEADER_SUBTEXT "Which Motorlogik apps to download and install."
!define MUI_COMPONENTSPAGE_TEXT_TOP "Tick the tools for your ECUs. Each installs on its own, with its own Start menu entry and uninstaller."
!define MUI_COMPONENTSPAGE_TEXT_COMPLIST "Tools:"
!define MUI_PAGE_CUSTOMFUNCTION_LEAVE CheckPicked
!insertmacro MUI_PAGE_COMPONENTS

!insertmacro MUI_PAGE_INSTFILES

!define MUI_FINISHPAGE_TITLE "Motorlogik"
!define MUI_FINISHPAGE_TEXT "$Done$\r$\n$\r$\nOpen them from the Start menu. To remove one, use Installed apps in Windows Settings.$\r$\n$\r$\nOnly Motorlogik ME7 fixes checksums. With the others, correct the checksums with a tool for that ECU before you flash."
!define MUI_FINISHPAGE_LINK "Motorlogik site"
!define MUI_FINISHPAGE_LINK_LOCATION "${SITE_URL}"
!insertmacro MUI_PAGE_FINISH

!insertmacro MUI_LANGUAGE "English"

VIProductVersion "${SUITE_VERSION}.0"
VIAddVersionKey /LANG=${LANG_ENGLISH} "ProductName" "Motorlogik Setup"
VIAddVersionKey /LANG=${LANG_ENGLISH} "FileDescription" "Motorlogik Setup"
VIAddVersionKey /LANG=${LANG_ENGLISH} "FileVersion" "${SUITE_VERSION}"
VIAddVersionKey /LANG=${LANG_ENGLISH} "ProductVersion" "${SUITE_VERSION}"
VIAddVersionKey /LANG=${LANG_ENGLISH} "LegalCopyright" "Pedro Branco, GPL-3.0"

; Downloads one tool, checks it and installs it. Failures are collected in $Failed and shown at the end.
!macro GetTool NAME URL FILE SHA
  DetailPrint "${NAME}: downloading"
  inetc::get /CAPTION "${NAME}" "${URL}" "$PLUGINSDIR\${FILE}" /END
  Pop $0
  ${If} $0 != "OK"
    DetailPrint "${NAME}: download failed ($0)"
    StrCpy $Failed "$Failed$\r$\n${NAME}: the download failed ($0)."
  ${Else}
    DetailPrint "${NAME}: checking the file"
    nsExec::ExecToStack `powershell.exe -NoProfile -NonInteractive -Command "(Get-FileHash -Algorithm SHA256 -LiteralPath '$PLUGINSDIR\${FILE}').Hash"`
    Pop $0
    Pop $1
    StrCpy $1 $1 64
    ${If} $1 != "${SHA}"
      DetailPrint "${NAME}: the file's SHA-256 doesn't match, not installing it"
      StrCpy $Failed "$Failed$\r$\n${NAME}: the downloaded file didn't match its checksum, so it wasn't installed."
    ${Else}
      DetailPrint "${NAME}: installing"
      ExecWait `"$PLUGINSDIR\${FILE}" /S` $0
      ${If} $0 == 0
        DetailPrint "${NAME}: installed"
        StrCpy $Done "$Done$\r$\n${NAME}"
      ${Else}
        DetailPrint "${NAME}: the installer stopped with code $0"
        StrCpy $Failed "$Failed$\r$\n${NAME}: its installer stopped with code $0."
      ${EndIf}
    ${EndIf}
  ${EndIf}
  Delete "$PLUGINSDIR\${FILE}"
!macroend

Function .onInit
  InitPluginsDir
  StrCpy $Failed ""
  StrCpy $Done ""
FunctionEnd

!include ".gen\tools.nsh"

Section "-finish"
  ${If} $Done == ""
    StrCpy $Done "Nothing was installed."
  ${Else}
    StrCpy $Done "Installed:$Done"
  ${EndIf}
  ${If} $Failed != ""
    MessageBox MB_ICONEXCLAMATION|MB_OK "Some tools weren't installed:$\r$\n$Failed$\r$\n$\r$\nCheck your internet connection and run Setup again, or download them from ${SITE_URL}" /SD IDOK
    SetErrorLevel 2
  ${EndIf}
SectionEnd

!insertmacro MUI_FUNCTION_DESCRIPTION_BEGIN
!include ".gen\descriptions.nsh"
!insertmacro MUI_FUNCTION_DESCRIPTION_END
