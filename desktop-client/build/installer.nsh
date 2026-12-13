; Keep the existing Electron profile for safeStorage, but isolate our binaries
; from both the original client and previous portable copies.
!undef APP_FILENAME
!define APP_FILENAME "livechat-ccb-clips"
!ifdef APP_PACKAGE_NAME
  !undef APP_PACKAGE_NAME
!endif
!ifdef APP_INSTALLER_STORE_FILE
  !undef APP_INSTALLER_STORE_FILE
  !define APP_INSTALLER_STORE_FILE "livechat-ccb-clips-updater\installer.exe"
!endif
!define CLIPS_RUN "Software\Microsoft\Windows\CurrentVersion\Run"
!define CLIPS_LOGIN "LiveChatCCB Clips"
!searchreplace CLIPS_DISPLAY_VERSION "${VERSION}" "-clips." "."

; Never terminate a process by name. An old portable copy may have the same
; executable name. Only check for a lock on the file we are going to replace.
!macro customCheckAppRunning
  clipsCheckLock:
    IfFileExists "$INSTDIR\${APP_EXECUTABLE_FILENAME}" 0 clipsUnlocked
    ClearErrors
    FileOpen $0 "$INSTDIR\${APP_EXECUTABLE_FILENAME}" a
    ${If} ${Errors}
      MessageBox MB_RETRYCANCEL|MB_ICONEXCLAMATION "Quitte LiveChatCCB Clips depuis son icône près de l'horloge, puis réessaie." /SD IDCANCEL IDRETRY clipsCheckLock
      SetErrorLevel 1
      Quit
    ${EndIf}
    FileClose $0
  clipsUnlocked:
!macroend

!macro customInstall
  WriteRegStr HKCU "${UNINSTALL_REGISTRY_KEY}" "DisplayVersion" "${CLIPS_DISPLAY_VERSION}"
  ; Keep an existing preference, including a disabled StartupApproved entry.
  ReadRegStr $0 HKCU "${CLIPS_RUN}" "${CLIPS_LOGIN}"
  ${If} $0 != ""
    WriteRegStr HKCU "${CLIPS_RUN}" "${CLIPS_LOGIN}" '"$INSTDIR\${APP_EXECUTABLE_FILENAME}"'
  ${EndIf}
!macroend

!macro customUnInstall
  ${IfNot} ${isUpdated}
    ReadRegStr $0 HKCU "${CLIPS_RUN}" "${CLIPS_LOGIN}"
    ${If} $0 == '"$INSTDIR\${APP_EXECUTABLE_FILENAME}"'
      DeleteRegValue HKCU "${CLIPS_RUN}" "${CLIPS_LOGIN}"
    ${EndIf}
  ${EndIf}
!macroend
