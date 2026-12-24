; electron-builder NSIS 自定义脚本
;
; 覆盖默认的删除逻辑（默认是 RMDir /r $INSTDIR 整目录删除）：
; 卸载时询问是否清除 data 文件夹，保留数据可重新安装后继续使用；
; 覆盖安装（升级）时总是保留数据。

!macro customRemoveFiles
  Push $0
  Push $1
  Push $R7

  ; 0 = 保留数据, 1 = 清除数据
  StrCpy $R7 "0"
  ${ifNot} ${isUpdated}
    IfFileExists "$INSTDIR\data\*" 0 cust_rm_decided
      MessageBox MB_YESNO|MB_ICONQUESTION "是否同时清除便签数据？$\n$\n选择「是」将删除 data 文件夹中的所有便签；选择「否」保留数据，重新安装后可继续使用。" /SD IDNO IDYES cust_rm_delete IDNO cust_rm_decided
    cust_rm_delete:
      StrCpy $R7 "1"
    cust_rm_decided:
  ${endif}

  ; 删除 $INSTDIR 下除 data（且用户选择保留）以外的全部内容
  SetOutPath $TEMP
  FindFirst $0 $1 "$INSTDIR\*"
  cust_rm_loop:
    StrCmp $1 "" cust_rm_done
    StrCmp $1 "." cust_rm_next
    StrCmp $1 ".." cust_rm_next
    StrCmp $1 "data" 0 cust_rm_remove
      StrCmp $R7 "1" 0 cust_rm_next
    cust_rm_remove:
    RMDir /r "$INSTDIR\$1"
    Delete "$INSTDIR\$1"
    cust_rm_next:
    FindNext $0 $1
    Goto cust_rm_loop
  cust_rm_done:
    FindClose $0
  ; 目录为空（无保留数据）时一并删除；保留了 data 则自动保留
  RMDir "$INSTDIR"

  Pop $R7
  Pop $1
  Pop $0
!macroend
