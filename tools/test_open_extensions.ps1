# CI only (it opens browser windows): does docs/install.ps1 really open the extensions page?
# Runs its Open-ExtensionsPage function against the installed Chrome and Edge.
if (-not $env:CI) { throw "CI only" }
$ErrorActionPreference = "Stop"
$ast = [Management.Automation.Language.Parser]::ParseFile((Resolve-Path "$PSScriptRoot\..\docs\install.ps1"), [ref]$null, [ref]$null)
$fn = $ast.Find({ param($n) $n -is [Management.Automation.Language.FunctionDefinitionAst] -and $n.Name -eq "Open-ExtensionsPage" }, $true)
. ([scriptblock]::Create($fn.Extent.Text))
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
$failed = $false
foreach ($b in @(
  @("$env:ProgramFiles\Google\Chrome\Application\chrome.exe", "chrome://extensions"),
  @("${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe", "edge://extensions")
)) {
  Start-Process $b[0] -ArgumentList "--no-first-run", "--no-default-browser-check", "about:blank"   # already running, as for most users
  Start-Sleep 8
  $ok = Open-ExtensionsPage $b[0] $b[1]
  $c = New-Object Windows.Automation.PropertyCondition ([Windows.Automation.AutomationElement]::ClassNameProperty), "Chrome_WidgetWin_1"
  $names = @([Windows.Automation.AutomationElement]::RootElement.FindAll("Children", $c) | ForEach-Object { $_.Current.Name })
  "$($b[1]): returned $ok; windows: $($names -join ' | ')"
  if (-not $ok -or -not ($names -match "^Extensions")) { $failed = $true }
}
if ($failed) { "::error::the extensions page did not open"; exit 1 }