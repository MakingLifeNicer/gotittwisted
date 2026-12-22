# Builds a throw-away test copy of the Windows app from src/ and data/ into a temp folder, and asks
# it for its proxy rule (/pac). /pac only writes a file: it changes nothing on the computer.
# Then runs unit.js against those real PAC files.
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
$tmp = Join-Path ([IO.Path]::GetTempPath()) ("gitx" + [guid]::NewGuid().ToString('N')); New-Item -ItemType Directory $tmp | Out-Null
try {
  $fw = "$env:SystemRoot\Microsoft.NET\Framework64\v4.0.30319"
  $opt = @('/nologo', '/target:winexe', "/lib:$fw\WPF", '/r:PresentationCore.dll', '/r:PresentationFramework.dll', '/r:WindowsBase.dll',
    '/r:System.Xaml.dll', "/resource:$root\src\Window.xaml,Window.xaml", '/define:TEST', "/out:$tmp\app.exe")
  foreach ($d in 'domains', 'names', 'allow', 'allow_names', 'predictions') { $opt += "/resource:$root\data\$d.txt,$d.txt" }
  & "$fw\csc.exe" @opt "$root\src\Engine.cs" "$root\src\Program.cs" | Out-Host
  if ($LASTEXITCODE) { throw 'build failed' }
  foreach ($a in @(@("/pac:$tmp\off.pac"), @("/pac:$tmp\on.pac", '/predictions'))) {
    $p = Start-Process "$tmp\app.exe" -ArgumentList $a -PassThru -Wait
    if ($p.ExitCode) { throw "the app could not write its rule ($($p.ExitCode))" }
  }
  node "$PSScriptRoot\unit.js" "$tmp\off.pac" "$tmp\on.pac"
  if ($LASTEXITCODE) { exit 1 }
} finally { Remove-Item $tmp -Recurse -Force -ErrorAction SilentlyContinue }
