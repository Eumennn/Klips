# CI only (it opens browser windows): does docs/install.ps1 really open the extensions page?
# Runs its Open-ExtensionsPage function against Chrome, Edge, Opera and Opera GX, once with the
# browser already running and once with it closed.
if (-not $env:CI) { throw "CI only" }
$ErrorActionPreference = "Stop"
$ast = [Management.Automation.Language.Parser]::ParseFile((Resolve-Path "$PSScriptRoot\..\docs\install.ps1"), [ref]$null, [ref]$null)
$fn = $ast.Find({ param($n) $n -is [Management.Automation.Language.FunctionDefinitionAst] -and $n.Name -eq "Open-ExtensionsPage" }, $true)
. ([scriptblock]::Create($fn.Extent.Text))
# The setup app has its own copy: it must be the same code
$flat = { param($s) ($s -split "`n" | ForEach-Object { $_.Trim() }) -join "`n" }
$py = [IO.File]::ReadAllText((Resolve-Path "$PSScriptRoot\..\installer.py")).Replace("`r", "")
if (-not (& $flat $py).Contains((& $flat $fn.Extent.Text.Replace("`r", "")))) { "::error::Open-ExtensionsPage differs between docs/install.ps1 and installer.py"; exit 1 }

Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes, System.Windows.Forms, System.Drawing
New-Item -ItemType Directory -Force shots | Out-Null
$c = New-Object Windows.Automation.PropertyCondition ([Windows.Automation.AutomationElement]::ClassNameProperty), "Chrome_WidgetWin_1"
$failed = $false
# Chrome and Edge: not their very first start (their sign-in page would cover everything)
New-Item "HKLM:\SOFTWARE\Policies\Microsoft\Edge" -Force | Out-Null; Set-ItemProperty "HKLM:\SOFTWARE\Policies\Microsoft\Edge" HideFirstRunExperience 1 -Type DWord
foreach ($d in "Google\Chrome", "Microsoft\Edge") { New-Item -ItemType Directory -Force "$env:LOCALAPPDATA\$d\User Data" | Out-Null; New-Item -ItemType File "$env:LOCALAPPDATA\$d\User Data\First Run" -ErrorAction SilentlyContinue | Out-Null }
foreach ($b in @(
  @("$env:ProgramFiles\Google\Chrome\Application\chrome.exe", "chrome://extensions"),
  @("${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe", "edge://extensions"),
  @("$env:ProgramFiles\Opera\opera.exe", "opera://extensions"),
  @("$env:ProgramFiles\Opera GX\opera.exe", "opera://extensions")
)) {
  if (-not (Test-Path $b[0])) { "::warning::not installed, skipped: $($b[0])"; continue }
  $proc = [IO.Path]::GetFileNameWithoutExtension($b[0])
  foreach ($state in "running", "closed", "blocked") {
    # blocked: app control refuses the compiled helper (KlipsWin is already loaded, so use a new name)
    . ([scriptblock]::Create($(if ($state -eq "blocked") { $fn.Extent.Text.Replace("KlipsWin", "KlipsBlocked").Replace("-MemberDefinition '", "-MemberDefinition '#error blocked ") } else { $fn.Extent.Text })))
    if ($state -ne "closed") {
      Start-Process $b[0] -ArgumentList "--no-first-run", "--no-default-browser-check", "about:blank"   # as for most users
      Start-Sleep 10
    }
    $t = Get-Date
    $ok = Open-ExtensionsPage $b[0] $b[1]
    $sec = [int]((Get-Date) - $t).TotalSeconds
    Start-Sleep 2
    $names = @([Windows.Automation.AutomationElement]::RootElement.FindAll("Children", $c) | ForEach-Object { $_.Current.Name })
    "$($b[0]) ($state): returned $ok in $sec s $(if (-not $ok) { $script:OpenError }); windows: $($names -join ' | ')"
    $s = [Windows.Forms.SystemInformation]::VirtualScreen
    $img = New-Object Drawing.Bitmap $s.Width, $s.Height
    [Drawing.Graphics]::FromImage($img).CopyFromScreen($s.Location, [Drawing.Point]::Empty, $s.Size)
    $img.Save("$PWD\shots\$((Split-Path (Split-Path $b[0]) -Leaf) -replace ' ', '')-$proc-$state.png")
    if (-not $ok -or -not ($names -match "^Extensions")) { $failed = $true }
    Get-Process $proc -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
    Start-Sleep 3
  }
}
if ($failed) { "::error::the extensions page did not open"; exit 1 }