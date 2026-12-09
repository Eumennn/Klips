# KLIPS - one-line installer for Windows
#   powershell -c "irm https://eumennn.github.io/Klips/install.ps1 | iex"
# (works from Command Prompt, PowerShell and Windows Terminal; in PowerShell the part inside the quotes is enough)
#
# Downloads the KLIPS desktop service + browser extension, installs them into
# %LOCALAPPDATA%\KLIPS (same place as the setup wizard), starts the service at sign-in and
# opens your browser's extensions page. No wizard, no SmartScreen screen.
# Chrome, Edge, Brave, Vivaldi and Arc get the Chrome Web Store copy (no YouTube); with YouTube:
#   powershell -c "$env:KLIPS_FULL = 1; irm https://eumennn.github.io/Klips/install.ps1 | iex"
# Uninstall:
#   powershell -c "$env:KLIPS_UNINSTALL = 1; irm https://eumennn.github.io/Klips/install.ps1 | iex"
# (or run "Uninstall KLIPS.cmd" in the install folder)

& {
  $ErrorActionPreference = "Stop"
  $ProgressPreference = "SilentlyContinue"   # Invoke-WebRequest is 10x faster without the progress bar
  try { [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12 } catch {}

  $Repo     = "Eumennn/Klips"
  $AppDir   = Join-Path $env:LOCALAPPDATA "KLIPS"
  $Helper   = Join-Path $AppDir "KLIPSHelper.exe"
  $ExtDir   = Join-Path $AppDir "extension"
  $RunKey   = "HKCU:\Software\Microsoft\Windows\CurrentVersion\Run"
  $UninstKey = "HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\KLIPS"
  $StateDir = Join-Path $env:APPDATA "KLIPS"
  $Shortcut = Join-Path ([Environment]::GetFolderPath("Desktop")) "KLIPS.lnk"
  $ZipUrl   = "https://github.com/$Repo/releases/latest/download/KLIPS-Windows-x64.zip"
  $XpiUrl   = "https://github.com/$Repo/releases/latest/download/KLIPS-Firefox.xpi"

  function Step($t) { Write-Host "> " -ForegroundColor Magenta -NoNewline; Write-Host $t }
  function Ok($t)   { Write-Host "OK " -ForegroundColor Green -NoNewline; Write-Host $t }
  function Fail($t) { Write-Host "x $t" -ForegroundColor Red; throw "KLIPS install stopped." }

  function Stop-Klips {
    $procs = @(Get-Process KLIPSHelper, CLIPHelper -ErrorAction SilentlyContinue)
    if ($procs.Count) {
      $procs | Stop-Process -Force -ErrorAction SilentlyContinue
      $procs | Wait-Process -Timeout 10 -ErrorAction SilentlyContinue
    }
    Start-Sleep -Milliseconds 500   # let Windows release the file locks
  }
  function Remove-Dir($dir) {
    for ($i = 0; $i -lt 10 -and (Test-Path $dir); $i++) {
      Remove-Item $dir -Recurse -Force -ErrorAction SilentlyContinue
      if (Test-Path $dir) { Start-Sleep -Milliseconds 700 }
    }
  }

  if ($env:KLIPS_UNINSTALL) {
    Remove-Item Env:\KLIPS_UNINSTALL -ErrorAction SilentlyContinue
    Step "Removing KLIPS"
    Stop-Klips
    Remove-ItemProperty -Path $RunKey -Name "KLIPS_Companion" -ErrorAction SilentlyContinue
    Remove-Item $UninstKey -Recurse -ErrorAction SilentlyContinue
    Remove-Item $Shortcut, (Join-Path $StateDir "install.json") -Force -ErrorAction SilentlyContinue
    Remove-Dir $AppDir
    if (Test-Path $AppDir) { Write-Host "! Some files are still in use - delete $AppDir after a restart." -ForegroundColor Yellow }
    Ok "KLIPS removed. Also click Remove on the KLIPS card in your browser's extensions page."
    return
  }

  Write-Host ""
  Write-Host "KLIPS" -ForegroundColor Magenta -NoNewline; Write-Host " - copy videos, not links"
  Write-Host ""

  # 1. Download
  $tmp = Join-Path $env:TEMP ("klips-" + [guid]::NewGuid().ToString("N").Substring(0, 8))
  New-Item -ItemType Directory -Force $tmp | Out-Null
  $zip = Join-Path $tmp "klips.zip"
  if ($env:KLIPS_ZIP) {
    Copy-Item $env:KLIPS_ZIP $zip   # CI / local test package
  } else {
    Step "Downloading KLIPS"
    try { Invoke-WebRequest $ZipUrl -OutFile $zip -UseBasicParsing } catch { Fail "Download failed: $($_.Exception.Message)" }
    # Integrity: the release publishes KLIPS-Windows-x64.zip.sha256 next to the zip
    $want = $null
    try { $want = ([Text.Encoding]::ASCII.GetString((Invoke-WebRequest "$ZipUrl.sha256" -UseBasicParsing).RawContentStream.ToArray()).Trim() -split '\s+')[0].ToLower() } catch {}
    if ($want -match '^[0-9a-f]{64}$') {
      $got = (Get-FileHash $zip -Algorithm SHA256).Hash.ToLower()
      if ($got -ne $want) { Fail "The download does not match its published checksum. Please try again." }
      Step "Checksum verified"
    } else {
      Write-Host "  (no published checksum for this release, skipping the check)" -ForegroundColor DarkGray
    }
  }
  Step "Unpacking"
  Expand-Archive $zip -DestinationPath $tmp -Force
  $src = Join-Path $tmp "KLIPS"
  if (-not (Test-Path (Join-Path $src "KLIPSHelper.exe"))) { Fail "The package is incomplete." }

  # Extension language: English, or what an earlier install / $env:KLIPS_LANG says.
  # It is changed in the extension (right-click a Klip button, or the popup).
  $prevLang = $null
  try { $prevLang = (Get-Content (Join-Path $ExtDir "lang.json") -Raw | ConvertFrom-Json).lang } catch {}
  $langs = @("en", "tr", "es", "it", "fr", "de")
  $lang = "$env:KLIPS_LANG".Trim().ToLower()
  if ($lang -notin $langs) { $lang = if ($prevLang -in $langs) { $prevLang } else { "en" } }

  # 2. Install (same folder as the setup wizard, so an already-added extension keeps working)
  Step "Installing to $AppDir"
  # Already installed? Then the browser already has the extension loaded from this folder: it only needs Reload.
  $wasInstalled = Test-Path (Join-Path $ExtDir "manifest.json")
  # how the browser got the extension last time: "store" (Chrome Web Store) or "folder" (Developer mode)
  $prevExt = $null
  try { $prevExt = (Get-Content (Join-Path $StateDir "install.json") -Raw | ConvertFrom-Json).extension } catch {}
  Stop-Klips

  # Clean up whatever earlier installs left behind, so only this copy starts and shows up in Settings > Apps:
  # the old CLIP name, any other start-up entry pointing at a KLIPS/CLIP helper, and temp folders of
  # interrupted runs of this script.
  $run = Get-ItemProperty -Path $RunKey -ErrorAction SilentlyContinue
  if ($run) {
    foreach ($p in $run.PSObject.Properties) {
      if ($p.Name -like "PS*") { continue }
      if ($p.Name -eq "CLIP_Companion" -or ($p.Name -ne "KLIPS_Companion" -and "$($p.Value)" -match '(?i)\\(K?CLIPS?Helper)\.exe')) {
        Remove-ItemProperty -Path $RunKey -Name $p.Name -ErrorAction SilentlyContinue
      }
    }
  }
  Remove-Item "HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\CLIP" -Recurse -ErrorAction SilentlyContinue
  Remove-Item ([Environment]::GetFolderPath("Desktop") + "\CLIP.lnk") -Force -ErrorAction SilentlyContinue
  Remove-Dir (Join-Path $env:LOCALAPPDATA "CLIP")
  Remove-Dir (Join-Path $env:APPDATA "CLIP")
  Get-ChildItem $env:TEMP -Directory -Filter "klips-*" -ErrorAction SilentlyContinue |
    Where-Object { $_.FullName -ne $tmp -and $_.LastWriteTime -lt (Get-Date).AddHours(-1) } |
    ForEach-Object { Remove-Item $_.FullName -Recurse -Force -ErrorAction SilentlyContinue }
  New-Item -ItemType Directory -Force $AppDir | Out-Null
  Remove-Dir $ExtDir
  Copy-Item (Join-Path $src "extension") $ExtDir -Recurse -Force
  [IO.File]::WriteAllText((Join-Path $ExtDir "lang.json"), "{`"lang`":`"$lang`"}")
  Copy-Item (Join-Path $src "KLIPSHelper.exe") $Helper -Force
  Remove-Item $tmp -Recurse -Force -ErrorAction SilentlyContinue

  $version = (Get-Content (Join-Path $ExtDir "manifest.json") -Raw | ConvertFrom-Json).version

  # Start at sign-in, desktop shortcut, entry in Settings > Apps, uninstall script
  if (-not (Test-Path $RunKey)) { New-Item -Path $RunKey -Force | Out-Null }   # missing on some fresh profiles
  Set-ItemProperty -Path $RunKey -Name "KLIPS_Companion" -Value "`"$Helper`""
  $uninstallCmd = Join-Path $AppDir "Uninstall KLIPS.cmd"
  Set-Content -Path $uninstallCmd -Encoding ASCII -Value @(
    "@echo off",
    "taskkill /F /IM KLIPSHelper.exe >nul 2>&1",
    "reg delete `"HKCU\Software\Microsoft\Windows\CurrentVersion\Run`" /v KLIPS_Companion /f >nul 2>&1",
    "reg delete `"HKCU\Software\Microsoft\Windows\CurrentVersion\Uninstall\KLIPS`" /f >nul 2>&1",
    "del /f /q `"%USERPROFILE%\Desktop\KLIPS.lnk`" >nul 2>&1",
    "del /f /q `"%APPDATA%\KLIPS\install.json`" >nul 2>&1",
    "echo KLIPS removed. Also click Remove on the KLIPS card in your browser's extensions page.",
    "cd /d `"%TEMP%`"",
    "(goto) 2>nul & rmdir /s /q `"$AppDir`""
  )
  try {
    New-Item -Path $UninstKey -Force | Out-Null
    Set-ItemProperty $UninstKey -Name DisplayName -Value "KLIPS - Copy videos, not links"
    Set-ItemProperty $UninstKey -Name DisplayVersion -Value $version
    Set-ItemProperty $UninstKey -Name Publisher -Value "KLIPS"
    Set-ItemProperty $UninstKey -Name InstallLocation -Value $AppDir
    Set-ItemProperty $UninstKey -Name UninstallString -Value "cmd /c `"$uninstallCmd`""
    Set-ItemProperty $UninstKey -Name DisplayIcon -Value (Join-Path $ExtDir "icons\icon.ico")
    New-ItemProperty $UninstKey -Name NoModify -Value 1 -PropertyType DWord -Force | Out-Null
    New-ItemProperty $UninstKey -Name NoRepair -Value 1 -PropertyType DWord -Force | Out-Null
  } catch {}
  try {
    $ws = New-Object -ComObject WScript.Shell
    $lnk = $ws.CreateShortcut($Shortcut)
    $lnk.TargetPath = $Helper; $lnk.WorkingDirectory = $AppDir
    $ico = Join-Path $ExtDir "icons\icon.ico"; if (Test-Path $ico) { $lnk.IconLocation = $ico }
    $lnk.Save()
  } catch {}
  New-Item -ItemType Directory -Force $StateDir | Out-Null
  @{ installDir = $AppDir; version = $version; via = "install.ps1" } | ConvertTo-Json | Set-Content (Join-Path $StateDir "install.json") -Encoding UTF8

  # 3. Start the service
  Step "Starting the KLIPS service"
  # Returns "ok", or "blocked" when Windows Smart App Control refuses to run the (unsigned) helper
  function Start-Helper {
    try {
      Start-Process -FilePath $Helper -WorkingDirectory $AppDir | Out-Null
      return "ok"
    } catch {
      $code = 0; $e = $_.Exception
      while ($e) { if ($e -is [ComponentModel.Win32Exception]) { $code = $e.NativeErrorCode }; $e = $e.InnerException }
      if ($code -eq 4551 -or $code -eq 1260 -or "$($_.Exception.Message)" -match "4551|Application Control|Uygulama Denetimi") { return "blocked" }
      Fail "Could not start KLIPS: $($_.Exception.Message)"
    }
  }

  $started = Start-Helper
  if ($started -eq "blocked") {
    $sacPath = "Windows Security > App & browser control > Smart App Control settings > Off"
    Write-Host ""
    Write-Host "Windows Smart App Control blocked KLIPS." -ForegroundColor Yellow
    Write-Host "Smart App Control blocks every app that isn't code-signed, and KLIPS isn't signed yet."
    Write-Host "KLIPS is installed. It will only run if YOU turn Smart App Control off:"
    Write-Host "  $sacPath" -ForegroundColor White
    Write-Host "Note: on some Windows versions it can't be turned back on without resetting Windows." -ForegroundColor DarkGray
    Write-Host "Your choice - KLIPS never changes this setting itself." -ForegroundColor DarkGray
    Write-Host ""
    if ($env:CI) { return }
    Set-Clipboard -Value $sacPath -ErrorAction SilentlyContinue
    $answer = Read-Host "Open the Windows Security page for it now? [Y/n]"
    if ($answer -match '^(n|no|h|hayir)$') {
      Write-Host "OK - nothing changed. Run the install command again whenever you like." -ForegroundColor DarkGray
      return
    }
    try { Start-Process "windowsdefender://appbrowser" } catch { Write-Host "Open it from Start > Windows Security (the steps are copied to your clipboard)." }
    Write-Host "Click 'Smart App Control settings' there and choose Off." -ForegroundColor White
    Read-Host "When it's off, press Enter to start KLIPS (or close this window to stop)" | Out-Null
    $started = Start-Helper
    if ($started -eq "blocked") {
      Write-Host "Still blocked - Smart App Control is on. Nothing changed; run the install again after turning it off." -ForegroundColor Yellow
      return
    }
  }
  $healthy = $false
  for ($i = 0; $i -lt 90; $i++) {   # first start unpacks ~65 MB, can take a while on slow disks
    try { $h = Invoke-RestMethod "http://127.0.0.1:48123/health" -TimeoutSec 2; if ($h.service -eq "KLIPS Helper") { $healthy = $true; break } } catch {}
    Start-Sleep -Milliseconds 500
  }
  if ($healthy) { Ok "KLIPS service is running" } else { Write-Host "! The service hasn't answered yet (first start can take ~20 s)." -ForegroundColor Yellow }

  # Browsers ignore their own internal addresses (chrome://extensions) when another program passes
  # them: they show an empty tab instead. So: open an empty window, write the address into THAT
  # window's address bar through Windows' accessibility interface and press Enter there. Only
  # the new blank window is touched. Turning on Developer mode and adding the extension
  # stay the user's own steps. Returns $true when the page is open.
  function Open-ExtensionsPage($exe, $url) {
    try {
      Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes -ErrorAction Stop
      # Keys are posted to the new window only. Where Windows blocks this small piece of compiled
      # code (strict app control), normal key presses are used while that window has the focus.
      $post = $true
      if (-not ("KlipsWin" -as [type])) {
        try { Add-Type -Namespace "" -Name KlipsWin -MemberDefinition '[DllImport("user32.dll")] public static extern bool PostMessage(System.IntPtr h, uint m, System.IntPtr w, System.IntPtr l);' -ErrorAction Stop }
        catch { $post = $false; Add-Type -AssemblyName System.Windows.Forms -ErrorAction Stop }
      }
      $procName = [IO.Path]::GetFileNameWithoutExtension($exe) -replace "^launcher$", "opera"     # older Opera starts through launcher.exe
      $root = [Windows.Automation.AutomationElement]::RootElement
      $isBrowser = New-Object Windows.Automation.PropertyCondition ([Windows.Automation.AutomationElement]::ClassNameProperty), "Chrome_WidgetWin_1"
      $isEdit = New-Object Windows.Automation.PropertyCondition ([Windows.Automation.AutomationElement]::ControlTypeProperty), ([Windows.Automation.ControlType]::Edit)
      $list = { @($root.FindAll("Children", $isBrowser) | Where-Object { try { (Get-Process -Id $_.Current.ProcessId).ProcessName -eq $procName } catch { $false } }) }
      if (-not (& $list)) {     # closed browser: let it start first, with its own tabs or welcome page
        Start-Process $exe
        $until = (Get-Date).AddSeconds(20)
        while (-not (& $list) -and (Get-Date) -lt $until) { Start-Sleep -Milliseconds 300 }
        Start-Sleep -Seconds 4
      }
      $known = @(& $list | ForEach-Object { $_.Current.NativeWindowHandle })
      Start-Process $exe -ArgumentList "--new-window", "about:blank"

      $win = $null; $bar = $null
      $until = (Get-Date).AddSeconds(25)
      while (-not $bar -and (Get-Date) -lt $until) {
        Start-Sleep -Milliseconds 300
        if (-not $win) { $win = & $list | Where-Object { $known -notcontains $_.Current.NativeWindowHandle -and $_.Current.Name -like "about:blank*" } | Select-Object -First 1 }
        # the field that shows about:blank: Opera's address bar is a field inside another, empty one
        if ($win) { $bar = $win.FindAll("Descendants", $isEdit) | Where-Object { try { $_.GetCurrentPattern([Windows.Automation.ValuePattern]::Pattern).Current.Value -eq "about:blank" } catch { $false } } | Select-Object -First 1 }
      }
      if (-not $win) { $script:OpenError = "no new $procName window appeared"; return $false }
      if (-not $bar) { $script:OpenError = "the address bar was not found"; return $false }
      $title = $win.Current.Name
      $hwnd = [IntPtr]$win.Current.NativeWindowHandle
      $value = $bar.GetCurrentPattern([Windows.Automation.ValuePattern]::Pattern)
      $key = { param($vk, $scan)
        [KlipsWin]::PostMessage($hwnd, 0x100, [IntPtr]$vk, [IntPtr](1 + $scan * 65536)) | Out-Null
        [KlipsWin]::PostMessage($hwnd, 0x101, [IntPtr]$vk, [IntPtr](0xC0000001L + $scan * 65536)) | Out-Null
        Start-Sleep -Milliseconds 15
      }
      for ($try = 0; $try -lt 5; $try++) {
        $bar.SetFocus()
        try { $value.SetValue($url) } catch {
          if (-not $post) {
            Start-Sleep -Milliseconds 300
            if ($bar.Current.HasKeyboardFocus) { [Windows.Forms.SendKeys]::SendWait("^a"); [Windows.Forms.SendKeys]::SendWait("$url{DEL}") }
          } else {
            # Opera refuses this: clear the field and type the address, letter by letter, in this window only
            Start-Sleep -Milliseconds 300
            & $key 0x23 0x14F
            for ($i = $value.Current.Value.Length; $i -gt 0; $i--) { & $key 0x08 0x0E }
            foreach ($ch in $url.ToCharArray()) { [KlipsWin]::PostMessage($hwnd, 0x102, [IntPtr][int]$ch, [IntPtr]1) | Out-Null; Start-Sleep -Milliseconds 15 }
            & $key 0x2E 0x153     # Delete: drops what autocomplete added
          }
        }
        Start-Sleep -Milliseconds 250
        if ($value.Current.Value.TrimEnd("/") -ne $url) { continue }     # the user was typing: write it again
        if ($post) { & $key 0x0D 0x1C }     # Enter, to this window only
        elseif ($bar.Current.HasKeyboardFocus) { [Windows.Forms.SendKeys]::SendWait("{ENTER}") }
        for ($i = 0; $i -lt 10; $i++) {
          Start-Sleep -Milliseconds 300
          if ($win.Current.Name -ne $title) { return $true }     # about:blank became the page's title
        }
      }
      $script:OpenError = "the address was not accepted"
    } catch { $script:OpenError = $_.Exception.Message }
    return $false
  }

  # 4. Open the browser's extensions page (or the signed add-on for Firefox-based browsers)
  if ($env:CI) { Ok "Installed (CI)"; return }
  $browserExe = $null; $progId = ""
  $assoc = "HKCU:\Software\Microsoft\Windows\Shell\Associations\UrlAssociations\https"
  # Newer Windows 11 builds keep the real choice in UserChoiceLatest\ProgId; UserChoice can be stale
  foreach ($k in @("$assoc\UserChoiceLatest\ProgId", "$assoc\UserChoiceLatest", "$assoc\UserChoice")) {
    try { $v = (Get-ItemProperty $k -ErrorAction Stop).ProgId; if ($v) { $progId = $v; break } } catch {}
  }
  try {
    $cmd = (Get-ItemProperty "Registry::HKEY_CLASSES_ROOT\$progId\shell\open\command" -ErrorAction Stop).'(default)'
    if ($cmd -match '^"([^"]+)"') { $browserExe = $Matches[1] } else { $browserExe = ($cmd -split ' ')[0] }
  } catch {}
  $name = if ($browserExe) { [IO.Path]::GetFileNameWithoutExtension($browserExe).ToLower() } else { "" }
  $gecko = @("firefox", "zen", "librewolf", "waterfox", "floorp")
  $schemes = @{ chrome = "chrome://extensions"; brave = "brave://extensions"; msedge = "edge://extensions"; vivaldi = "vivaldi://extensions"; opera = "opera://extensions"; launcher = "opera://extensions"; arc = "chrome://extensions" }

  # No usable default browser? Take an installed one.
  if (-not $browserExe -or -not (Test-Path $browserExe)) {
    $browserExe = $null; $name = ""
    foreach ($key in Get-ChildItem "HKCU:\Software\Clients\StartMenuInternet", "HKLM:\Software\Clients\StartMenuInternet" -ErrorAction SilentlyContinue) {
      $exe = "$((Get-ItemProperty "$($key.PSPath)\shell\open\command" -ErrorAction SilentlyContinue).'(default)')".Trim('"')
      $n = if ($exe) { [IO.Path]::GetFileNameWithoutExtension($exe).ToLower() } else { "" }
      if ($schemes.ContainsKey($n) -and (Test-Path $exe)) { $browserExe = $exe; $name = $n; break }
    }
  }

  # The Chrome Web Store copy: one click to add and it updates itself, but it has no YouTube (the
  # store doesn't allow that). The folder with YouTube stays for whoever already uses it, for
  # KLIPS_FULL=1, and for Opera, which can't add store extensions without an extra add-on.
  $StoreId = "fdednbmgodbelkbeapeboibkodpmpmid"
  $StoreUrl = "https://chromewebstore.google.com/detail/$StoreId"
  $full = [bool]$env:KLIPS_FULL
  Remove-Item Env:\KLIPS_FULL -ErrorAction SilentlyContinue
  $storeHas = $false
  foreach ($d in "Google\Chrome", "Microsoft\Edge", "BraveSoftware\Brave-Browser", "Vivaldi") {
    if (Test-Path (Join-Path $env:LOCALAPPDATA "$d\User Data\*\Extensions\$StoreId")) { $storeHas = $true }
  }
  if (Test-Path (Join-Path $env:LOCALAPPDATA "Packages\TheBrowserCompany.Arc_*\LocalCache\Local\Arc\User Data\*\Extensions\$StoreId")) { $storeHas = $true }
  $useStore = ($gecko -notcontains $name) -and -not $full -and ($storeHas -or (@("chrome", "msedge", "brave", "vivaldi", "arc") -contains $name -and ($prevExt -eq "store" -or -not $wasInstalled)))
  if ($gecko -notcontains $name) {
    try {
      $state = Join-Path $StateDir "install.json"
      @{ installDir = $AppDir; version = $version; via = "install.ps1"; extension = $(if ($useStore) { "store" } else { "folder" }) } | ConvertTo-Json | Set-Content $state -Encoding UTF8
    } catch {}
  }
  Write-Host ""
  if ($gecko -contains $name) {
    # A local .xpi gets Firefox's normal Add prompt; the GitHub URL can be rejected as "corrupt".
    $XpiFile = Join-Path $AppDir "KLIPS-Firefox.xpi"
    try { Invoke-WebRequest -Uri $XpiUrl -OutFile $XpiFile -UseBasicParsing } catch { $XpiFile = $null }
    if ($XpiFile -and (Test-Path $XpiFile)) { Start-Process $browserExe ([Uri]$XpiFile).AbsoluteUri } else { Start-Process $browserExe $XpiUrl }
    Write-Host "KLIPS is installed." -ForegroundColor Green -NoNewline; Write-Host " Last step - add the extension:"
    Write-Host "  Your browser just opened the KLIPS add-on - click " -NoNewline; Write-Host "Add" -ForegroundColor White -NoNewline; Write-Host " when it asks."
    if ($XpiFile) { Write-Host "  Nothing happened? Drag this file onto the browser window: $XpiFile" -ForegroundColor DarkGray }
    else { Write-Host "  Nothing happened? Download $XpiUrl and drag it onto the browser window." -ForegroundColor DarkGray }
  } elseif ($useStore -and $storeHas) {
    Write-Host "KLIPS is $(if ($wasInstalled) { 'updated' } else { 'installed' })." -ForegroundColor Green -NoNewline; Write-Host " Your KLIPS extension from the Chrome Web Store updates itself."
    Write-Host "  Refresh the tabs you use KLIPS on (F5)." -ForegroundColor DarkGray
  } elseif ($useStore) {
    $label = try { (Get-Item $browserExe).VersionInfo.ProductName } catch { $null }
    if (-not $label) { $label = $name }
    Step "Opening KLIPS in the Chrome Web Store in $label, your default browser"
    try { Start-Process $browserExe $StoreUrl } catch { Write-Host "  It did not open by itself: $($_.Exception.Message)" -ForegroundColor DarkGray }
    Write-Host "KLIPS is installed." -ForegroundColor Green -NoNewline; Write-Host " Last step - add the extension:"
    Write-Host "  Click " -NoNewline; Write-Host "Add to Chrome" -ForegroundColor White -NoNewline; Write-Host $(if ($name -eq "msedge") { " (Edge: first Allow extensions from other stores, then Get)." } else { "." })
    Write-Host "  Nothing opened? $StoreUrl" -ForegroundColor DarkGray
    Write-Host "  This version doesn't work on YouTube. With YouTube: https://eumennn.github.io/Klips/#faq-youtube" -ForegroundColor DarkGray
  } else {
    $url = "chrome://extensions"
    $opened = $false
    $script:OpenError = "no browser found"
    if ($browserExe) {
      if ($schemes.ContainsKey($name)) { $url = $schemes[$name] }     # other Chromium browsers know chrome://extensions
      $label = try { (Get-Item $browserExe).VersionInfo.ProductName } catch { $null }
      if (-not $label) { $label = $name }
      Step "Opening the extensions page in $label, your default browser (don't type for a few seconds)"
      $opened = Open-ExtensionsPage $browserExe $url
    }
    if (-not $opened) { Write-Host "  It did not open by itself: $script:OpenError" -ForegroundColor DarkGray }
    if ($wasInstalled) {
      # Update: the extension is already loaded from this folder; the browser only has to reload it
      Set-Clipboard -Value $url -ErrorAction SilentlyContinue
      Write-Host "KLIPS is updated." -ForegroundColor Green -NoNewline; Write-Host " Last step:"
      Write-Host "  On " -NoNewline; Write-Host $url -ForegroundColor White -NoNewline; Write-Host $(if ($opened) { " (opened for you) click " } else { " (address copied: paste it into the address bar) click " }) -NoNewline
      Write-Host "Reload (circular arrow)" -ForegroundColor White -NoNewline; Write-Host " on the KLIPS card."
      Write-Host "  Then refresh the tabs you use KLIPS on (F5)." -ForegroundColor DarkGray
      Write-Host "  No KLIPS card there? Turn on Developer mode and drag this folder onto the page: $ExtDir" -ForegroundColor DarkGray
    }
    if (-not $wasInstalled) {
      # The KLIPS folder (not the extension folder itself) goes to the clipboard: pasted into the
      # "Load unpacked" dialog it shows the extension folder, which is then selected - pasting the
      # extension folder itself opened it and the dialog picked the wrong folder.
      # When the page did not open, its address is what has to be pasted first.
      Set-Clipboard -Value $(if ($opened) { $AppDir } else { $url }) -ErrorAction SilentlyContinue
      Write-Host "KLIPS is installed." -ForegroundColor Green -NoNewline; Write-Host " Last step - add the extension:"
      Write-Host "  1. " -NoNewline
      if ($opened) { Write-Host "Your browser's extensions page is open" -NoNewline; Write-Host " ($url)" -ForegroundColor DarkGray }
      else { Write-Host "Click your browser's address bar, press Ctrl+V and Enter. It opens: " -NoNewline; Write-Host $url -ForegroundColor White }
      Write-Host "  2. Turn on " -NoNewline; Write-Host "Developer mode" -ForegroundColor White -NoNewline; Write-Host " (top right)"
      Write-Host "  3. Drag the selected " -NoNewline; Write-Host "extension" -ForegroundColor White -NoNewline; Write-Host " folder from the File Explorer window onto that page"
      Write-Host "     Or: Load unpacked > paste the location below into the address bar > Enter > select " -NoNewline -ForegroundColor DarkGray
      Write-Host "extension" -NoNewline; Write-Host " > Select Folder" -ForegroundColor DarkGray
      Write-Host "     Location$(if ($opened) { " (copied)" }): $AppDir" -ForegroundColor Magenta
      # File Explorer with the extension folder selected: dragging it is easier than the "Load unpacked" dialog
      try { Start-Process explorer.exe "/select,`"$ExtDir`"" } catch {}
    }
    $geckoInstalled = $false
    foreach ($root in "HKCU:\Software\Clients\StartMenuInternet", "HKLM:\Software\Clients\StartMenuInternet") {
      if (Get-ChildItem $root -ErrorAction SilentlyContinue | Where-Object { $_.PSChildName -match "firefox|zen|librewolf|waterfox|floorp" }) { $geckoInstalled = $true }
    }
    if ($geckoInstalled) { Write-Host "  Also using Firefox or Zen? Open $XpiUrl there and click Add." -ForegroundColor DarkGray }
  }
  Write-Host ""
  Write-Host "Uninstall any time: Settings > Apps > KLIPS, or run `"$uninstallCmd`"" -ForegroundColor DarkGray
  Write-Host ""
}
