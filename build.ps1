# Builds dist\GotItTwisted.exe with the C# compiler that ships with Windows. Nothing to install.
param([switch]$Test)
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
$fw = "$env:SystemRoot\Microsoft.NET\Framework64\v4.0.30319"
New-Item -ItemType Directory -Force dist | Out-Null
$opt = @('/nologo', '/optimize+', '/warnaserror+', '/target:winexe', "/lib:$fw\WPF",
  '/r:PresentationCore.dll', '/r:PresentationFramework.dll', '/r:WindowsBase.dll', '/r:System.Xaml.dll',
  '/resource:src\Window.xaml,Window.xaml', '/resource:src\letters.txt,letters.txt')
foreach ($d in 'domains', 'names', 'allow', 'allow_names', 'predictions') { $opt += "/resource:data\$d.txt,$d.txt" }
if ($Test) { $opt += '/define:TEST', '/out:dist\GotItTwisted.test.exe' }
else { $opt += '/win32manifest:src\app.manifest', '/win32icon:src\app.ico', '/out:dist\GotItTwisted.exe' }
& "$fw\csc.exe" @opt src\Engine.cs src\Letters.cs src\Program.cs
if ($LASTEXITCODE) { throw "Build failed ($LASTEXITCODE)" }
