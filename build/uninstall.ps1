# Removes SilkGet for this user. Downloaded files and %APPDATA%\SilkGet (settings, download list) are kept.
$App  = 'SilkGet'
$Dest = Join-Path $env:LOCALAPPDATA "Programs\$App"
Add-Type -AssemblyName PresentationFramework
if ([System.Windows.MessageBox]::Show("Remove $App from this PC?`nYour downloaded files stay where they are.", $App, 'YesNo') -ne 'Yes') { exit }
Get-Process -Name $App -ErrorAction SilentlyContinue | Stop-Process -Force
Start-Sleep -Milliseconds 800
Remove-ItemProperty 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Run' -Name $App -ErrorAction SilentlyContinue
Remove-Item -Recurse -Force "HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\$App" -ErrorAction SilentlyContinue
Remove-Item (Join-Path ([Environment]::GetFolderPath('Programs')) "$App.lnk") -ErrorAction SilentlyContinue
Remove-Item (Join-Path ([Environment]::GetFolderPath('Desktop')) "$App.lnk") -ErrorAction SilentlyContinue
# the folder holds this script, so delete it a moment after we exit
Start-Process cmd.exe -ArgumentList "/c timeout /t 2 >nul & rmdir /s /q `"$Dest`"" -WindowStyle Hidden
[System.Windows.MessageBox]::Show("$App was removed.", $App) | Out-Null
