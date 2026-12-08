# Builds dist\Kura-Setup-<version>.exe. The setup and Kura are the same program.
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot
Push-Location $root
try {
    # Keeps the name of whoever built it out of the exe. The encoded form allows spaces in paths.
    $env:CARGO_ENCODED_RUSTFLAGS = "--remap-path-prefix=$root=.", "--remap-path-prefix=$env:USERPROFILE=~" -join [char]0x1f
    npx tauri build --no-bundle
    if ($LASTEXITCODE) { throw 'Kura did not build.' }
    $exe = "$root\src-tauri\target\release\kura.exe"
    $text = [Text.Encoding]::Latin1.GetString([IO.File]::ReadAllBytes($exe))
    if ($text -match '(?i)vcruntime140') { throw 'kura.exe needs the Visual C++ runtime.' }
    if ($text.Contains($env:USERPROFILE)) { throw "kura.exe contains $env:USERPROFILE." }
    $version = (Get-Content src-tauri\tauri.conf.json -Raw | ConvertFrom-Json).version
    New-Item -ItemType Directory -Force dist | Out-Null
    Copy-Item $exe "dist\Kura-Setup-$version.exe"
    # Signed, so Seikatsu accepts it. The key lives outside the project.
    $key = "$env:USERPROFILE\.seikatsu-release\update.key"
    if (Test-Path $key) {
        node node_modules/@tauri-apps/cli/tauri.js signer sign -f $key -p '' "dist\Kura-Setup-$version.exe" | Out-Null
        if ($LASTEXITCODE) { throw 'Signing failed.' }
    } else {
        Write-Warning "No signing key at $key. Seikatsu will refuse this setup."
    }
    Get-Item "dist\Kura-Setup-$version*"
} finally {
    $env:CARGO_ENCODED_RUSTFLAGS = $null
    Pop-Location
}
