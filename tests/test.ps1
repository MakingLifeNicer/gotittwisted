# Tests the engine against a scratch registry key and a scratch hosts file. Changes nothing real.
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot; $exe = "$root\dist\GiveNotGamble.test.exe"
$tmp = Join-Path ([IO.Path]::GetTempPath()) ("gng" + [guid]::NewGuid().ToString('N')); New-Item -ItemType Directory $tmp | Out-Null
$key = 'HKCU:\Software\GiveNotGambleTest'; if (Test-Path $key) { Remove-Item $key -Recurse -Force }
$hosts = "$tmp\hosts"; $out = "$tmp\out.txt"; $script:fails = 0
function Run([string[]]$a) { $p = Start-Process $exe -ArgumentList ($a + "/hosts:$hosts" + "/out:$out") -PassThru -Wait; $p.ExitCode }
function Check($name, $ok) { if ($ok) { "ok    $name" } else { "FAIL  $name"; $script:fails++ } }
function Val($k, $n) { (Get-ItemProperty "$key\SOFTWARE\Policies\$k" -ErrorAction SilentlyContinue).$n }
$orig = [byte[]](0x23, 0x20, 0xE9, 0xFF, 0x0D, 0x0A) + [Text.Encoding]::ASCII.GetBytes("127.0.0.1 my.dev`n0.0.0.0 no-newline-at-end")
[IO.File]::WriteAllBytes($hosts, $orig); (Get-Item $hosts).IsReadOnly = $true
# Someone else's rule in Edge must survive everything.
New-Item "$key\SOFTWARE\Policies\Microsoft\Edge" -Force | Out-Null; Set-ItemProperty "$key\SOFTWARE\Policies\Microsoft\Edge" ProxySettings '{"ProxyMode":"system"}'
Check 'unblock refused when nothing is on' ((Run '/unblock') -eq 1)
Check 'block for 30 days' ((Run '/block:30') -eq 0)
$pol = Val 'Google\Chrome' 'ProxySettings' | ConvertFrom-Json
Check 'Chrome rule written' ($pol.ProxyMode -eq 'pac_script')
[IO.File]::WriteAllBytes("$tmp\a.pac", [Convert]::FromBase64String($pol.ProxyPacUrl.Split(',')[1])); node "$PSScriptRoot\pac.js" "$tmp\a.pac"; Check 'rule, predictions open' ($LASTEXITCODE -eq 0)
Check 'Firefox rule written' ((Val 'Mozilla\Firefox\Proxy' 'Mode') -eq 'autoConfig')
Check 'foreign Edge rule kept' ((Val 'Microsoft\Edge' 'ProxySettings') -eq '{"ProxyMode":"system"}')
Check 'hosts lists a casino' ([IO.File]::ReadAllText($hosts) -match ' stake\.com ')
Check 'hosts still read-only' ((Get-Item $hosts).IsReadOnly)
Check 'early unblock refused' ((Run '/unblock') -eq 1)
$until = (Get-ItemProperty "$key\SOFTWARE\GiveNotGamble").UntilUtc
Check 'adding a day moves the end by one day' ((Run '/block:1', '/predictions') -eq 0 -and ([datetime](Get-ItemProperty "$key\SOFTWARE\GiveNotGamble").UntilUtc - [datetime]$until).TotalDays -eq 1)
$pol = Val 'Google\Chrome' 'ProxySettings' | ConvertFrom-Json
[IO.File]::WriteAllBytes("$tmp\b.pac", [Convert]::FromBase64String($pol.ProxyPacUrl.Split(',')[1])); node "$PSScriptRoot\pac.js" "$tmp\b.pac" predictions; Check 'rule, predictions blocked' ($LASTEXITCODE -eq 0)
Check 'one hosts section after two runs' (([regex]::Matches([IO.File]::ReadAllText($hosts), '# >>> Give')).Count -eq 1)
Set-ItemProperty "$key\SOFTWARE\GiveNotGamble" UntilUtc '2020-01-01T00:00:00Z'   # scratch key only
Check 'unblock after the time is over' ((Run '/unblock') -eq 0)
Check 'hosts back byte for byte' ([Convert]::ToBase64String([IO.File]::ReadAllBytes($hosts)) -eq [Convert]::ToBase64String($orig))
Check 'Chrome and Firefox rules gone' (!(Val 'Google\Chrome' 'ProxySettings') -and !(Val 'Mozilla\Firefox\Proxy' 'Mode'))
Check 'foreign Edge rule still there' ((Val 'Microsoft\Edge' 'ProxySettings') -eq '{"ProxyMode":"system"}')
Remove-Item $key -Recurse -Force; (Get-Item $hosts).IsReadOnly = $false; Remove-Item $tmp -Recurse -Force
if ($script:fails) { "$($script:fails) failed"; exit 1 }; 'all passed'
