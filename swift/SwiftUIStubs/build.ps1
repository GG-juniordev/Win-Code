# Builds the stub SwiftUI module and the #Preview plugin into resources/swiftui.
param([string]$Out = "$PSScriptRoot\..\..\resources\swiftui")
New-Item -ItemType Directory -Force $Out | Out-Null
$Out = (Resolve-Path $Out).Path
$plugin = "$Out\PreviewMacroPlugin.exe"

& swiftc -O "$PSScriptRoot\PreviewMacroPlugin\main.swift" -o $plugin
if ($LASTEXITCODE) { Write-Host 'Plugin build failed'; exit 1 }
Get-ChildItem $Out -Include *.lib, *.exp -Recurse | Remove-Item

$sources = Get-ChildItem "$PSScriptRoot\Sources\*.swift" | ForEach-Object FullName
& swiftc -emit-module -wmo -module-name SwiftUI -parse-as-library -swift-version 5 `
    -load-plugin-executable "$plugin#WinCodePreviewMacros" `
    @sources -emit-module-path "$Out\SwiftUI.swiftmodule"
if ($LASTEXITCODE) { Write-Host 'Stub module build failed'; exit 1 }
Write-Host "SwiftUI stubs built in $Out"
