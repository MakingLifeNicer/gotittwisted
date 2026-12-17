# Installs the real block and checks it in real browsers. For throwaway machines (GitHub Actions) only.
if ($env:GITHUB_ACTIONS -ne 'true') { throw 'This changes the real computer. It only runs on GitHub Actions.' }
$ErrorActionPreference = 'Stop'; $fails = 0
$exe = "$PSScriptRoot\..\dist\GiveNotGamble.exe"; $hosts = "$env:SystemRoot\System32\drivers\etc\hosts"; $before = (Get-FileHash $hosts).Hash
function Check($n, $ok) { if ($ok) { "ok    $n" } else { "FAIL  $n"; $script:fails++ } }
function App($a) { (Start-Process $exe -ArgumentList ($a + "/out:$env:TEMP\o.txt") -PassThru -Wait).ExitCode; Get-Content "$env:TEMP\o.txt" | Out-Host }
$browsers = @{ Chrome = "$env:ProgramFiles\Google\Chrome\Application\chrome.exe"; Edge = "${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe" }
function Hits($path, $url) {
  $d = "$env:TEMP\p$([guid]::NewGuid().ToString('N'))"; $log = "$d.json"
  $p = Start-Process $path -PassThru -ArgumentList '--headless=new', '--disable-gpu', '--no-first-run', "--user-data-dir=$d", "--log-net-log=$log", '--timeout=15000', '--dump-dom', $url -RedirectStandardOutput "$d.html" -RedirectStandardError "$d.err"
  if (!$p.WaitForExit(60000)) { $p.Kill() }; Start-Sleep 2
  [pscustomobject]@{ Dead = [IO.File]::ReadAllText($log).Contains('127.0.0.1:9'); Html = [IO.File]::ReadAllText("$d.html") }
}
# pokerstrategy.com is not on the list, so only the name rule can stop it.
foreach ($b in $browsers.Keys) { Check "$b reaches the test site before" (!(Hits $browsers[$b] 'https://pokerstrategy.com/').Dead) }
Check 'block (0 days)' ((App @('/block:0')) -eq 0)
foreach ($b in $browsers.Keys) {
  Check "$b stops a site by name" (Hits $browsers[$b] 'https://pokerstrategy.com/').Dead
  $ok = Hits $browsers[$b] 'https://example.com/'; Check "$b opens a normal site" (!$ok.Dead -and $ok.Html -match 'Example Domain')
}
Clear-DnsClientCache
$ip = try { ([Net.Dns]::GetHostAddresses('stake.com') | ForEach-Object { "$_" }) -join ',' } catch { 'none' }
Check "a listed site does not resolve ($ip)" ($ip -notmatch '[1-9]')
Check 'remove' ((App @('/unblock')) -eq 0)
Check 'hosts file back as it was' ((Get-FileHash $hosts).Hash -eq $before)
foreach ($b in $browsers.Keys) { Check "$b reaches the test site after" (!(Hits $browsers[$b] 'https://pokerstrategy.com/').Dead) }
if ($fails) { exit 1 }; 'all passed'
