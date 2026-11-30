' 10분마다 명령 창이 깜빡이지 않도록 didimdol-poll.cmd 를 숨긴 창으로 실행한다
Set fso = CreateObject("Scripting.FileSystemObject")
dir = fso.GetParentFolderName(WScript.ScriptFullName)
CreateObject("WScript.Shell").Run """" & dir & "\didimdol-poll.cmd""", 0, True
