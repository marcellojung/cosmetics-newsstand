Unicode true
RequestExecutionLevel user
ManifestSupportedOS all
SetCompressor /SOLID lzma
!include "MUI2.nsh"
!include "Sections.nsh"
!include "x64.nsh"
!include "WinVer.nsh"
!define NAME "화장품 뉴스 스탠드"
!define APP "$INSTDIR\Newsstand.exe"
!define LOGIN "$SMSTARTUP\CosmeticsNewsstand.lnk"
!define KEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\CosmeticsNewsstand"
Name "${NAME}"
OutFile "${OUTPUT}"
InstallDir "$LOCALAPPDATA\Programs\CosmeticsNewsstand"
VIProductVersion "${VERSION}.0"
VIAddVersionKey "ProductName" "${NAME}"
VIAddVersionKey "FileDescription" "${NAME} 설치"
VIAddVersionKey "FileVersion" "${VERSION}"
VIAddVersionKey "LegalCopyright" "Cosmetics Newsstand"
!define MUI_ICON "Newsstand.ico"
!define MUI_UNICON "Newsstand.ico"
!define MUI_COMPONENTSPAGE_NODESC
!define MUI_COMPONENTSPAGE_TEXT_TOP "현재 Windows 계정에 설치합니다. 자동 실행을 선택하면 로그인할 때 뉴스 창을 열지 않고 트레이에서 수집합니다."
!insertmacro MUI_PAGE_COMPONENTS
!insertmacro MUI_PAGE_INSTFILES
!define MUI_FINISHPAGE_RUN "${APP}"
!insertmacro MUI_PAGE_FINISH
!define MUI_UNCONFIRMPAGE_TEXT_TOP "앱과 바로가기를 제거합니다. 수집한 뉴스와 행정처분 이력, 책갈피, 설정은 이 PC에 남습니다."
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "Korean"

!macro requireClosed
  FindWindow $0 "CosmeticsNewsstand.Desktop"
  ${If} $0 != 0
    MessageBox MB_OK|MB_ICONEXCLAMATION "트레이 아이콘을 우클릭해 ‘트레이 앱 종료’를 누른 후 다시 진행해 주세요." /SD IDOK
    Abort
  ${EndIf}
!macroend

Section "뉴스 스탠드와 바탕화면·시작 메뉴 바로가기" Program
  SectionIn RO
  !insertmacro requireClosed
  SetOutPath "$INSTDIR"
  File /r "${PAYLOAD}/*"
  WriteUninstaller "$INSTDIR\Uninstall.exe"
  CreateShortcut "$DESKTOP\${NAME}.lnk" "${APP}"
  CreateShortcut "$SMPROGRAMS\${NAME}.lnk" "${APP}"
  WriteRegStr HKCU "${KEY}" "DisplayName" "${NAME}"
  WriteRegStr HKCU "${KEY}" "DisplayIcon" "${APP}"
  WriteRegStr HKCU "${KEY}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKCU "${KEY}" "UninstallString" '"$INSTDIR\Uninstall.exe"'
  WriteRegDWORD HKCU "${KEY}" "NoModify" 1
  WriteRegDWORD HKCU "${KEY}" "NoRepair" 1
  Delete "${LOGIN}"
SectionEnd

Section /o "로그인 시 트레이에서 자동 실행" Startup
  CreateShortcut "${LOGIN}" "${APP}" "--tray"
SectionEnd

Function .onInit
  ${IfNot} ${RunningX64}
  ${OrIfNot} ${AtLeastWin10}
    MessageBox MB_OK "Windows 10 또는 11 x64가 필요합니다." /SD IDOK
    Abort
  ${EndIf}
  StrCpy $INSTDIR "$LOCALAPPDATA\Programs\CosmeticsNewsstand"
  ${If} ${FileExists} "${LOGIN}"
    !insertmacro SelectSection ${Startup}
  ${EndIf}
FunctionEnd

Section "Uninstall"
  !insertmacro requireClosed
  SetOutPath "$INSTDIR"
  nsExec::ExecToLog '"$INSTDIR\runtime\python.exe" -B "$INSTDIR\windows\app.py" --uninstall'
  Pop $0
  ${If} $0 != 0
    MessageBox MB_OK|MB_ICONEXCLAMATION "예약 작업을 확인할 수 없습니다. 작업 스케줄러에서 CosmeticsNewsstand 작업을 확인해 주세요." /SD IDOK
  ${EndIf}
  Delete "${LOGIN}"
  Delete "$DESKTOP\${NAME}.lnk"
  Delete "$SMPROGRAMS\${NAME}.lnk"
  DeleteRegKey HKCU "${KEY}"
  SetOutPath "$TEMP"
  !include "${REMOVE_FILES}"
  Delete "$INSTDIR\Uninstall.exe"
  RMDir "$INSTDIR"
SectionEnd
