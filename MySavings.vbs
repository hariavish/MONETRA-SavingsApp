' My Savings silent launcher: starts the local server with no console window, then opens the app window.
Set sh = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")
sh.CurrentDirectory = fso.GetParentFolderName(WScript.ScriptFullName)
sh.Run "pythonw -m http.server 5173", 0, False
WScript.Sleep 1200
sh.Run "msedge --app=http://localhost:5173/index.html", 1, False
