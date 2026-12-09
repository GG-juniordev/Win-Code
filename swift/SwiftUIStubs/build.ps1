# Builds the stub SwiftUI module and the #Preview plugin into resources/swiftui.
param([string]$Out = "$PSScriptRoot\..\..\resources\swiftui")
New-Item -ItemType Directory -Force $Out | Out-Null
$Out = (Resolve-Path $Out).Path
$plugin = "$Out\PreviewMacroPlugin.exe"

& swiftc -O "$PSScriptRoot\PreviewMacroPlugin\main.swift" -o $plugin
if ($LASTEXITCODE) { Write-Host 'Plugin build failed'; exit 1 }
Get-ChildItem $Out -Include *.lib, *.exp -Recurse | Remove-Item

# Modules that SwiftUI itself imports come first.
& swiftc -emit-module -wmo -module-name Combine -parse-as-library -swift-version 5 "$PSScriptRoot\Combine\Combine.swift" -emit-module-path "$Out\Combine.swiftmodule"
if ($LASTEXITCODE) { Write-Host 'Combine stub build failed'; exit 1 }

$sources = Get-ChildItem "$PSScriptRoot\Sources\*.swift" | ForEach-Object FullName
& swiftc -emit-module -wmo -module-name SwiftUI -parse-as-library -swift-version 5 -I $Out `
    -load-plugin-executable "$plugin#WinCodePreviewMacros" `
    @sources -emit-module-path "$Out\SwiftUI.swiftmodule"
if ($LASTEXITCODE) { Write-Host 'Stub module build failed'; exit 1 }
Write-Host "SwiftUI stubs built in $Out"

# StoreKit's views need SwiftUI.
& swiftc -emit-module -wmo -module-name StoreKit -parse-as-library -swift-version 5 -I $Out `
    -load-plugin-executable "$plugin#WinCodePreviewMacros" `
    "$PSScriptRoot\StoreKit\StoreKit.swift" -emit-module-path "$Out\StoreKit.swiftmodule"
if ($LASTEXITCODE) { Write-Host 'StoreKit stub build failed'; exit 1 }

# Video playback, used by VideoPlayer.
& swiftc -emit-module -wmo -module-name AVKit -parse-as-library -swift-version 5 -I $Out `
    "$PSScriptRoot\AVKit\AVKit.swift" -emit-module-path "$Out\AVKit.swiftmodule"
if ($LASTEXITCODE) { Write-Host 'AVKit stub build failed'; exit 1 }
