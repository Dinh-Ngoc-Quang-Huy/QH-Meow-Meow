# Phát hành bản mới: đổi version trong Cargo.toml, commit, rồi chạy  .\release.ps1
# Thêm -NoPublish để chỉ tạo file cài đặt trong dist\
param([switch]$NoPublish)
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
$version = (Select-String -Path Cargo.toml -Pattern '^version = "(.+)"').Matches[0].Groups[1].Value
cargo build --release
if ($LASTEXITCODE) { throw 'cargo build lỗi' }
$iscc = "${env:ProgramFiles(x86)}\Inno Setup 6\ISCC.exe"
& $iscc "/DVersion=$version" /Q installer\QHMeoMeow.iss
if ($LASTEXITCODE) { throw 'Inno Setup lỗi' }
if (-not $NoPublish) {
    git push origin HEAD
    if ($LASTEXITCODE) { throw 'git push lỗi' }
    gh release create "v$version" dist\QHMeoMeow-Setup.exe --target (git rev-parse HEAD) --title "QHMeoMeow v$version" --generate-notes
}
