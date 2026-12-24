; electron-builder NSIS 自定义脚本

!macro customUnInstall
  ; 卸载时询问是否清除应用数据（data 文件夹）
  IfFileExists "$INSTDIR\data\*" 0 done_data
    MessageBox MB_YESNO|MB_ICONQUESTION "是否同时清除便签数据？$\n$\n选择「是」将删除 data 文件夹中的所有便签；选择「否」保留数据，重新安装后可继续使用。" /SD IDNO IDYES delete_data IDNO done_data
  delete_data:
    RMDir /r "$INSTDIR\data"
  done_data:
!macroend
