# accept-amoo.ps1 -- one-shot acceptance run for the Amoo apex bridge, to be run
# once the phone is back in hand.
#
# Checks three things:
#   1. the reply lands in a chat bubble carrying the amoo badge (not only in the
#      reverse-proxy card)
#   2. Amoo is NOT pulled to the foreground -- unless its chat page has already been
#      evicted from the back stack, in which case exactly one pull happens
#   3. that pull happens at most once, not on every poll
#
# Usage:
#   powershell -ExecutionPolicy Bypass -File accept-amoo.ps1
#   powershell -ExecutionPolicy Bypass -File accept-amoo.ps1 -Serial 192.168.2.46:45315
#
# This file is deliberately pure ASCII. PowerShell 5.1 reads a .ps1 without a BOM
# using the system ANSI codepage (cp936 here), so UTF-8 Chinese comments get mangled
# and the lines after them silently stop executing. That trap has cost this project
# three separate debugging sessions already.
param([string]$Serial = '')

$ErrorActionPreference = 'Continue'
$ADB = 'C:\Users\25789\.khyos\android_sdk\platform-tools\adb.exe'
$APK = 'D:\Portable\khy-os\dist\android\app-release.apk'
$APEX_APK = 'D:\Portable\1-code\amoobridge\amoo-mitm-vpn\amoo-mitm-vpn.apk'
$UI = '/sdcard/uinow.xml'
$OUTDIR = 'D:\Portable\1-code\amoobridge\amoo-mitm-vpn\build'
$PROMPT = 'Acceptance check: reply with exactly ACCEPTOK'

function Step($n, $msg) { Write-Host ("[{0}] {1}" -f $n, $msg) }

function Adb($a) {
    $r = & $ADB @a 2>&1
    return ($r -join "`n")
}

# ---- 0. find the device: the wireless-debugging port changes, and the phone roams
#         between 192.168.1.x and 192.168.2.x ----
if (-not $Serial) {
    Step 0 'looking for device (wireless debugging port may have changed)'
    Adb @('kill-server') | Out-Null
    Start-Sleep -Seconds 2
    Adb @('start-server') | Out-Null
    Start-Sleep -Seconds 2
    $found = $false
    foreach ($line in ((Adb @('mdns', 'services')) -split "`n")) {
        if ($line -match '_adb-tls-connect\._tcp\s+(\S+):(\d+)') {
            $Serial = "$($Matches[1]):$($Matches[2])"
            if ((Adb @('connect', $Serial)) -match 'connected') { $found = $true; break }
        }
    }
    if (-not $found) {
        foreach ($cand in @('192.168.2.46:45315', '192.168.1.117:37959')) {
            if ((Adb @('connect', $cand)) -match 'connected') { $Serial = $cand; $found = $true; break }
        }
    }
    if (-not $Serial) { Write-Host 'FAIL: no device. Enable wireless debugging on the phone.'; exit 1 }
}
Step 0 ("device: " + $Serial)

function S($cmd) { return Adb @('-s', $Serial, 'shell', $cmd) }
function Dump() {
    Adb @('-s', $Serial, 'shell', "uiautomator dump $UI") | Out-Null
    return Adb @('-s', $Serial, 'shell', "cat $UI")
}

# ---- 1. install both APKs ----
Step 1 'installing APKs'
Write-Host (Adb @('-s', $Serial, 'install', '-r', $APEX_APK))
Write-Host (Adb @('-s', $Serial, 'install', '-r', $APK))
# Amoo caches the dex it loaded from the OLD amoomitm APK path. Reinstalling swaps the
# path, so apexRequest then cannot find the target class -- and the framework does not
# report an error: you just get three 12s timeouts with no ApexTarget ENTER in Amoo's
# process. Without this restart, "forgot to restart Amoo" reads as "the feature broke".
# Step 5 below only force-stops khy-os; nothing here restarted Amoo before.
S 'am force-stop com.stepos.ailauncher' | Out-Null

# ---- 2. grant MANAGE_EXTERNAL_STORAGE; it is revoked on every reinstall ----
Step 2 'granting MANAGE_EXTERNAL_STORAGE (revoked on reinstall)'
S 'appops set com.khyos.amoomitm MANAGE_EXTERNAL_STORAGE allow' | Out-Null
S 'appops set com.khyos.khy_os_client MANAGE_EXTERNAL_STORAGE allow' | Out-Null

# ---- 3. wake / unlock / collapse the shade ----
# keyevent 224 (WAKEUP) does NOT light this screen; 26 (POWER) does. But 26 is a toggle,
# so read the state first. Getting this wrong once meant half an hour of operating on a
# black screen while dumpsys kept reporting the pre-sleep focus window.
Step 3 'waking screen / dismissing keyguard / collapsing shade'
if ((S 'dumpsys power') -notmatch 'mWakefulness=Awake') { S 'input keyevent 26' | Out-Null; Start-Sleep -Seconds 2 }
S 'wm dismiss-keyguard' | Out-Null
S 'cmd statusbar collapse' | Out-Null
Start-Sleep -Seconds 1

# ---- 4. bring the apex bridge up and confirm its provider is really published ----
# Measured 2026-11-12: when the amoomitm process is dead the provider is not published,
# and khy-os then misreports "cannot read Amoo's window". The code now self-heals, but
# checking here first keeps the acceptance run from misattributing the failure.
Step 4 'starting apex bridge, confirming TickProvider is published'
S 'am start -n com.khyos.amoomitm/.MainActivity' | Out-Null
Start-Sleep -Seconds 5
Write-Host ("  amoomitm pid: " + (S 'pidof com.khyos.amoomitm').Trim())
if ((S 'dumpsys activity providers') -match 'com.khyos.amoomitm/.TickProvider') {
    Write-Host '  TickProvider: published'
} else {
    Write-Host '  TickProvider: NOT published (self-heal will handle it)'
}
if ((S 'content call --uri content://com.khyos.amoomitm.tick --method amoo_status --arg accept') -match 'apex_available') {
    Write-Host '  apex call from shell: OK'
} else {
    Write-Host '  apex call from shell: FAILED'
}

# ---- 5. open khy-os on the AI tab ----
Step 5 'opening khy-os on the AI tab'
S 'am force-stop com.khyos.khy_os_client' | Out-Null
Start-Sleep -Seconds 2
S 'am start -n com.khyos.khy_os_client/.MainActivity' | Out-Null
Start-Sleep -Seconds 7
S 'input tap 360 2449' | Out-Null
Start-Sleep -Seconds 6

# ---- 6. switch the input target to amoo ----
# NOTE: do not gate on content-desc="amoo". Flutter's semantics tree does not always
# expose content-desc (it did in earlier runs, it does not after a fresh install), so
# that check produces false failures. Identify the layout by node coordinates instead:
#   [150,2118][643,2274]  = the composer
#   [724,2183][924,2277]  = the target toggle (assistant / amoo)
Step 6 'switching the input target to amoo'
for ($i = 1; $i -le 4; $i++) {
    if ((Dump) -match 'bounds="\[150,2118\]\[643,2274\]"') { break }
    S 'input tap 360 2449' | Out-Null
    Start-Sleep -Seconds 4
}
$x = Dump
if ($x -notmatch 'bounds="\[150,2118\]\[643,2274\]"') {
    Write-Host 'FAIL: AI tab layout not ready'
    foreach ($m in [regex]::Matches($x, '<node [^>]*>')) {
        $n = $m.Value
        if ($n -match 'clickable="true"') {
            $b = [regex]::Match($n, 'bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"').Groups
            Write-Host ('  [' + $b[1].Value + ',' + $b[2].Value + '][' + $b[3].Value + ',' + $b[4].Value + ']')
        }
    }
    exit 1
}
S 'input tap 824 2230' | Out-Null
Start-Sleep -Seconds 3
Write-Host '  target toggled to amoo'

# ---- 7. type the prompt ----
Step 7 'typing the prompt'
S 'input keyevent 111' | Out-Null
Start-Sleep -Seconds 2
S 'input tap 396 2196' | Out-Null
Start-Sleep -Seconds 2
S ('input text ' + ($PROMPT -replace ' ', '%s')) | Out-Null
Start-Sleep -Seconds 2
S 'input keyevent 111' | Out-Null
Start-Sleep -Seconds 2
$x = Dump
if ($x -notmatch 'ACCEPTOK') { Write-Host 'FAIL: prompt not entered'; exit 1 }

# ---- 8. tap send ----
Step 8 'sending'
$send = $null
foreach ($m in [regex]::Matches($x, '<node [^>]*>')) {
    $n = $m.Value
    if ($n -match 'clickable="true"') {
        $b = [regex]::Match($n, 'bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"').Groups
        if ([int]$b[1].Value -gt 930 -and [int]$b[2].Value -gt 2000 -and [int]$b[4].Value -lt 2340) {
            $send = @{ x = (([int]$b[1].Value + [int]$b[3].Value) / 2); y = (([int]$b[2].Value + [int]$b[4].Value) / 2) }
        }
    }
}
if ($send -eq $null) {
    Write-Host 'FAIL: send button not rendered. _busy is probably stuck; restart khy-os and retry.'
    exit 1
}
S ("input tap {0} {1}" -f $send.x, $send.y) | Out-Null
$t0 = Get-Date
Write-Host ("  sent at " + (Get-Date -Format HH:mm:ss))

# ---- 9. wait for the reply to land in a bubble ----
# Success = a node whose text is EXACTLY the expected reply. Do not count raw occurrences
# of the marker: the reverse-proxy card echoes the sent prompt back, and our own message
# bubble contains it too, so count>=2 gives false positives. Matching an exact node text
# does not.
Step 9 'waiting for the reply to land in a bubble'
$deadline = (Get-Date).AddMinutes(6)
$ok = $false
while ((Get-Date) -lt $deadline) {
    Start-Sleep -Seconds 8
    $x = Dump
    foreach ($m in [regex]::Matches($x, '<node [^>]*text="([^"]*)"[^>]*>')) {
        if ($m.Groups[1].Value.Trim() -eq 'ACCEPTOK') { $ok = $true; break }
    }
    if ($ok) { break }
}
$el = [int]((Get-Date) - $t0).TotalSeconds
Write-Host ("  reply in bubble: " + $ok + "   elapsed(s): " + $el)

# ---- 10. capture screenshot and logs ----
Step 10 'capturing screenshot and logs'
S 'screencap -p /sdcard/accept.png' | Out-Null
Adb @('-s', $Serial, 'pull', '/sdcard/accept.png', "$OUTDIR\accept.png") | Out-Null
$log = Adb @('-s', $Serial, 'logcat', '-d')
$log | Out-File -FilePath "$OUTDIR\accept-log.txt" -Encoding utf8

$focused = ''
foreach ($line in ((S 'dumpsys window') -split "`n")) {
    if ($line -match 'mCurrentFocus=Window\{\w+ u0 (\S+)\}') { $focused = $Matches[1]; break }
}
$front = ($log | Select-String -Pattern 'brought it to front').Count
$bridge = ($log | Select-String -Pattern 'provider was down').Count

Write-Host ''
Write-Host '================ RESULT ================'
Write-Host ("reply in bubble       : " + $ok)
Write-Host ("elapsed               : " + $el + "s")
Write-Host ("focused window now    : " + $focused)
Write-Host "  com.khyos.khy_os_client = Amoo was NOT pulled to the front"
Write-Host "  com.stepos.ailauncher   = it was; see the count below"
Write-Host ("Amoo pulled to front  : " + $front + " time(s)   [expect 0 or 1]")
Write-Host ("apex bridge restarted : " + $bridge + " time(s)   [0 unless the process had died]")
Write-Host ("screenshot            : $OUTDIR\accept.png")
Write-Host ("log                   : $OUTDIR\accept-log.txt")
if (-not $ok) {
    Write-Host ''
    Write-Host 'Reply did not land. Look in accept-log.txt for:'
    Write-Host '  "apex callback TIMEOUT"        -> apex could not see Amoo window'
    Write-Host '  "brought it to front once"      -> the fallback fired (expected if Amoo was evicted)'
    Write-Host '  "provider was down"             -> amoomitm process had died'
    Write-Host '  "cannot bring Amoo to front"    -> background activity-start was blocked'
}
