; Integração com o Windows (incluído por package.json > build.nsis.include).
; O electron-builder já registra, por tipo, o ProgID "EditorDeDocumentos.<ext>" (build.fileAssociations[].name), o ícone, o verbo
; "open" e a entrada em ".ext\OpenWithProgids" (macro registerFileAssociations). Este arquivo completa o que falta para o app
; aparecer em Configurações > Aplicativos > Aplicativos padrão e em "Abrir com":
;   * Capabilities + RegisteredApplications (o Windows lista o app e deixa o usuário escolhê-lo como padrão);
;   * Applications\<exe>\SupportedTypes (lista "Abrir com" para qualquer extensão suportada);
;   * não "rouba" o padrão atual: o electron-builder escreve ".ext" = nosso ProgID; aqui restauramos o padrão anterior
;     (exceto no .quadro, que é do próprio app). A escolha do usuário (UserChoice) nunca é tocada;
;   * atualização silenciosa (--updated): o registro é refeito e nada é removido, então as associações continuam.
; Edite junto com integration/types.js (scripts/integration-test.js confere a lista).

!define EDD_APP_NAME "Editor de Documentos"
!define EDD_CLIENT "Software\Clients\Office\EditorDeDocumentos"
!define EDD_CAP "${EDD_CLIENT}\Capabilities"

!macro EDD_DECL EXT
  Var /GLOBAL eddPrev_${EXT}
!macroend
!ifndef BUILD_UNINSTALLER
  !insertmacro EDD_DECL docx
  !insertmacro EDD_DECL xlsx
  !insertmacro EDD_DECL xlsm
  !insertmacro EDD_DECL csv
  !insertmacro EDD_DECL pptx
  !insertmacro EDD_DECL tex
  !insertmacro EDD_DECL bib
  !insertmacro EDD_DECL pdf
  !insertmacro EDD_DECL quadro
  !insertmacro EDD_DECL ris
!endif

!macro EDD_SAVE EXT
  ReadRegStr $eddPrev_${EXT} HKCR ".${EXT}" ""
!macroend

; mapeia a extensão ao ProgID, lista em SupportedTypes e põe o verbo em português
!macro EDD_REG EXT
  WriteRegStr SHELL_CONTEXT "${EDD_CAP}\FileAssociations" ".${EXT}" "EditorDeDocumentos.${EXT}"
  WriteRegStr SHELL_CONTEXT "Software\Classes\Applications\${APP_EXECUTABLE_FILENAME}\SupportedTypes" ".${EXT}" ""
  WriteRegStr SHELL_CONTEXT "Software\Classes\EditorDeDocumentos.${EXT}\shell\open" "" "Abrir com ${EDD_APP_NAME}"
!macroend
; devolve ao ".ext" o padrão que existia antes (o app continua em OpenWithProgids e em "Abrir com")
!macro EDD_KEEP_DEFAULT EXT
  ${If} $eddPrev_${EXT} == "EditorDeDocumentos.${EXT}"
    ; já era nosso (atualização): mantém
  ${ElseIf} $eddPrev_${EXT} == ""
    DeleteRegValue SHELL_CONTEXT "Software\Classes\.${EXT}" ""
  ${Else}
    WriteRegStr SHELL_CONTEXT "Software\Classes\.${EXT}" "" "$eddPrev_${EXT}"
  ${EndIf}
!macroend

!macro customInit
  ; padrão atual de cada extensão, antes de o instalador registrar as associações
  !insertmacro EDD_SAVE docx
  !insertmacro EDD_SAVE xlsx
  !insertmacro EDD_SAVE xlsm
  !insertmacro EDD_SAVE csv
  !insertmacro EDD_SAVE pptx
  !insertmacro EDD_SAVE tex
  !insertmacro EDD_SAVE bib
  !insertmacro EDD_SAVE pdf
  !insertmacro EDD_SAVE quadro
  !insertmacro EDD_SAVE ris
!macroend

!macro customInstall
  WriteRegStr SHELL_CONTEXT "${EDD_CAP}" "ApplicationName" "${EDD_APP_NAME}"
  WriteRegStr SHELL_CONTEXT "${EDD_CAP}" "ApplicationDescription" "Documentos, planilhas, apresentações, PDF e LaTeX"
  WriteRegStr SHELL_CONTEXT "${EDD_CAP}" "ApplicationIcon" "$appExe,0"
  WriteRegStr SHELL_CONTEXT "Software\RegisteredApplications" "${EDD_APP_NAME}" "${EDD_CAP}"
  WriteRegStr SHELL_CONTEXT "Software\Classes\Applications\${APP_EXECUTABLE_FILENAME}" "FriendlyAppName" "${EDD_APP_NAME}"
  WriteRegStr SHELL_CONTEXT "Software\Classes\Applications\${APP_EXECUTABLE_FILENAME}\DefaultIcon" "" "$appExe,0"
  WriteRegStr SHELL_CONTEXT "Software\Classes\Applications\${APP_EXECUTABLE_FILENAME}\shell\open\command" "" '"$appExe" "%1"'
  !insertmacro EDD_REG docx
  !insertmacro EDD_REG xlsx
  !insertmacro EDD_REG xlsm
  !insertmacro EDD_REG csv
  !insertmacro EDD_REG pptx
  !insertmacro EDD_REG tex
  !insertmacro EDD_REG bib
  !insertmacro EDD_REG pdf
  !insertmacro EDD_REG quadro
  !insertmacro EDD_REG ris
  !insertmacro EDD_KEEP_DEFAULT docx
  !insertmacro EDD_KEEP_DEFAULT xlsx
  !insertmacro EDD_KEEP_DEFAULT xlsm
  !insertmacro EDD_KEEP_DEFAULT csv
  !insertmacro EDD_KEEP_DEFAULT pptx
  !insertmacro EDD_KEEP_DEFAULT tex
  !insertmacro EDD_KEEP_DEFAULT bib
  !insertmacro EDD_KEEP_DEFAULT pdf
  !insertmacro EDD_KEEP_DEFAULT ris
  ; avisa o Shell (SHCNE_ASSOCCHANGED) para atualizar ícones e associações
  System::Call 'shell32::SHChangeNotify(i, i, i, i) v (0x08000000, 0, 0, 0)'
!macroend

!macro customUnInstall
  ; numa atualização o instalador novo refaz tudo: não remove nada, para as associações não piscarem
  ${ifNot} ${isUpdated}
    DeleteRegValue SHELL_CONTEXT "Software\RegisteredApplications" "${EDD_APP_NAME}"
    DeleteRegKey SHELL_CONTEXT "${EDD_CLIENT}"
    DeleteRegKey SHELL_CONTEXT "Software\Classes\Applications\${APP_EXECUTABLE_FILENAME}"
    System::Call 'shell32::SHChangeNotify(i, i, i, i) v (0x08000000, 0, 0, 0)'
  ${endIf}
!macroend
