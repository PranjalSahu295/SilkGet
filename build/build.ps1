# Builds out\SilkGet-Setup.exe: one file a friend can run on a clean PC (no Python, no Claude).
#   powershell -ExecutionPolicy Bypass -File build\build.ps1
# Uses only what is already on this PC: Python + PyInstaller, yt-dlp (pip), ffmpeg (WinGet), Node.js.
$ErrorActionPreference = 'Stop'
$B    = Split-Path -Parent $MyInvocation.MyCommand.Path
$Root = Split-Path -Parent $B
$W    = Join-Path $B 'work'
$Out  = Join-Path $B 'out'
Remove-Item -Recurse -Force $W, $Out -ErrorAction SilentlyContinue
New-Item -ItemType Directory -Force $W, $Out | Out-Null
Set-Location $Root

Write-Host '1/5 yt-dlp.exe'
py -m PyInstaller --noconfirm --onefile --console --name yt-dlp --distpath "$W\tools" --workpath "$W\pi-ytdlp" --specpath $W `
   --collect-submodules yt_dlp "$B\ytdlp_entry.py" | Out-Host
if (!(Test-Path "$W\tools\yt-dlp.exe")) { throw 'yt-dlp build failed' }

Write-Host '2/5 SilkGet.exe'
py -m PyInstaller --noconfirm --onedir --windowed --name SilkGet --icon "$B\sia.ico" --distpath "$W\dist" --workpath "$W\pi-app" --specpath $W `
   --add-data "$Root\ui;ui" --collect-all webview --hidden-import clr --hidden-import pystray._win32 "$Root\sia_app.py" | Out-Host
$App = "$W\dist\SilkGet"
if (!(Test-Path "$App\SilkGet.exe")) { throw 'app build failed' }

Write-Host '3/5 tools + licences'
$tools = New-Item -ItemType Directory -Force "$App\tools"
Copy-Item "$W\tools\yt-dlp.exe" $tools
$ff = (py -c "import sia_server as S; print(S.FFMPEG)" | Select-Object -Last 1)
$ffDir = Split-Path -Parent $ff
Copy-Item $ff "$tools\ffmpeg.exe"
if (Test-Path "$ffDir\ffprobe.exe") { Copy-Item "$ffDir\ffprobe.exe" $tools }
$lic = New-Item -ItemType Directory -Force "$App\licenses"
Copy-Item (Join-Path (Split-Path -Parent $ffDir) 'LICENSE') "$lic\ffmpeg-LICENSE.txt"
@"
ffmpeg $( & $ff -version | Select-Object -First 1 )
Build by gyan.dev (GPL v3 "full" build). Source code: https://ffmpeg.org/download.html and https://www.gyan.dev/ffmpeg/builds/
"@ | Set-Content -Encoding utf8 "$lic\ffmpeg-SOURCE.txt"
$node = (Get-Command node).Source
Copy-Item $node "$tools\node.exe"
"Node.js $(node -v) - MIT License - https://github.com/nodejs/node/blob/main/LICENSE" | Set-Content -Encoding utf8 "$lic\node-LICENSE.txt"
"yt-dlp $(py -c 'import yt_dlp; print(yt_dlp.version.__version__)') - Unlicense (public domain) - https://github.com/yt-dlp/yt-dlp" | Set-Content -Encoding utf8 "$lic\yt-dlp-LICENSE.txt"
Copy-Item "$Root\ui\fonts\OFL-*.txt" $lic
Copy-Item -Recurse "$Root\extension" "$App\extension"

Write-Host '4/5 zip'
$pkg = New-Item -ItemType Directory -Force "$W\pkg"
Compress-Archive -Path "$App\*" -DestinationPath "$pkg\SilkGet.zip" -CompressionLevel Optimal
Copy-Item "$B\install.ps1", "$B\uninstall.ps1" $pkg

Write-Host '5/5 SilkGet-Setup.exe (IExpress)'
$sed = @"
[Version]
Class=IEXPRESS
SEDVersion=3
[Options]
PackagePurpose=InstallApp
ShowInstallProgramWindow=1
HideExtractAnimation=0
UseLongFileName=1
InsideCompressed=0
CAB_FixedSize=0
CAB_ResvCodeSigning=0
RebootMode=N
InstallPrompt=
DisplayLicense=
FinishMessage=
TargetName=$Out\SilkGet-Setup.exe
FriendlyName=SilkGet
AppLaunched=powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File install.ps1
PostInstallCmd=<None>
AdminQuietInstCmd=
UserQuietInstCmd=
SourceFiles=SourceFiles
[Strings]
FILE0="SilkGet.zip"
FILE1="install.ps1"
FILE2="uninstall.ps1"
[SourceFiles]
SourceFiles0=$pkg\
[SourceFiles0]
%FILE0%=
%FILE1%=
%FILE2%=
"@
# IExpress fails on paths with spaces, so it works in a temp folder
$X = Join-Path $env:TEMP 'sia-iexpress'
Remove-Item -Recurse -Force $X -ErrorAction SilentlyContinue
New-Item -ItemType Directory -Force "$X\pkg", "$X\out" | Out-Null
Copy-Item "$pkg\*" "$X\pkg"
$sed.Replace("$Out\", "$X\out\").Replace("$pkg\", "$X\pkg\") | Set-Content -Encoding ascii "$X\sia.sed"
Start-Process "$env:WINDIR\System32\iexpress.exe" -ArgumentList '/N', '/Q', "$X\sia.sed" -Wait
Move-Item "$X\out\SilkGet-Setup.exe" "$Out\SilkGet-Setup.exe" -Force
Remove-Item -Recurse -Force $X
Get-Item "$Out\SilkGet-Setup.exe" | Select-Object Name, @{n = 'MB'; e = { [math]::Round($_.Length / 1MB) } }
