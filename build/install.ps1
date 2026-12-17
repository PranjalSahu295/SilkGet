# SilkGet installer: runs from SilkGet-Setup.exe. Installs for this Windows user only (no admin needed).
$ErrorActionPreference = 'Stop'
$App  = 'SilkGet'
$Dest = Join-Path $env:LOCALAPPDATA "Programs\$App"
$Here = Split-Path -Parent $MyInvocation.MyCommand.Path
Add-Type -AssemblyName PresentationFramework

try {
    # the test builds were called "Sia": remove that copy, keep its settings and download list
    $old = Join-Path $env:LOCALAPPDATA 'Programs\Sia'
    if (Test-Path "$old\Sia.exe") {
        Get-Process -Name 'Sia' -ErrorAction SilentlyContinue | Where-Object { $_.Path -like "$old*" } | Stop-Process -Force
        Start-Sleep -Milliseconds 800
        Remove-Item -Recurse -Force $old -ErrorAction SilentlyContinue
        Remove-ItemProperty 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Run' -Name 'Sia' -ErrorAction SilentlyContinue
        Remove-Item -Recurse -Force 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\Sia' -ErrorAction SilentlyContinue
        Remove-Item (Join-Path ([Environment]::GetFolderPath('Programs')) 'Sia.lnk') -ErrorAction SilentlyContinue
        Remove-Item (Join-Path ([Environment]::GetFolderPath('Desktop')) 'Sia.lnk') -ErrorAction SilentlyContinue
        $od = Join-Path $env:APPDATA 'Sia'; $nd = Join-Path $env:APPDATA $App
        if ((Test-Path $od) -and !(Test-Path $nd)) {
            New-Item -ItemType Directory -Force $nd | Out-Null
            Get-ChildItem $od -File | Copy-Item -Destination $nd
        }
    }
    # close a running copy first (it keeps unfinished downloads resumable)
    Get-Process -Name $App -ErrorAction SilentlyContinue | Where-Object { $_.Path -like "$Dest*" } | Stop-Process -Force
    Start-Sleep -Milliseconds 800
    $isUpdate = Test-Path (Join-Path $Dest "$App.exe")
    if (Test-Path $Dest) { Remove-Item -Recurse -Force $Dest }
    New-Item -ItemType Directory -Force $Dest | Out-Null
    Expand-Archive -Path (Join-Path $Here 'SilkGet.zip') -DestinationPath $Dest -Force
    Copy-Item (Join-Path $Here 'uninstall.ps1') $Dest -Force

    $exe = Join-Path $Dest "$App.exe"
    $sh = New-Object -ComObject WScript.Shell
    $menu = Join-Path ([Environment]::GetFolderPath('Programs')) "$App.lnk"
    $l = $sh.CreateShortcut($menu); $l.TargetPath = $exe; $l.WorkingDirectory = $Dest; $l.IconLocation = "$exe,0"; $l.Save()
    $desk = Join-Path ([Environment]::GetFolderPath('Desktop')) "$App.lnk"
    $l = $sh.CreateShortcut($desk); $l.TargetPath = $exe; $l.WorkingDirectory = $Dest; $l.IconLocation = "$exe,0"; $l.Save()

    # entry in Settings > Apps so it can be removed like any app
    $k = "HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\$App"
    New-Item -Force $k | Out-Null
    $un = "powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$Dest\uninstall.ps1`""
    Set-ItemProperty $k DisplayName $App
    Set-ItemProperty $k DisplayIcon "$exe,0"
    Set-ItemProperty $k Publisher $App
    Set-ItemProperty $k DisplayVersion '1.0.0'
    Set-ItemProperty $k InstallLocation $Dest
    Set-ItemProperty $k UninstallString $un
    Set-ItemProperty $k NoModify 1 -Type DWord
    Set-ItemProperty $k NoRepair 1 -Type DWord

    Start-Process $exe
    if ($isUpdate) {
        [System.Windows.MessageBox]::Show("$App is updated.`n`nOne last step: open chrome://extensions and press the reload button on $App.", $App) | Out-Null
    } else {
        [System.Windows.MessageBox]::Show("$App is installed.`n`nNext: add the browser extension (Chrome / Edge / Ulaa):`n1. Open chrome://extensions and turn on Developer mode`n2. Load unpacked -> choose`n   $Dest\extension", $App) | Out-Null
        Start-Process explorer.exe (Join-Path $Dest 'extension')
    }
} catch {
    [System.Windows.MessageBox]::Show("Install failed: $($_.Exception.Message)", $App) | Out-Null
    exit 1
}
