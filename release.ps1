<#
.SYNOPSIS
  ปล่อยเวอร์ชันใหม่ของ Free Game Grabber: เพิ่มเลขเวอร์ชัน → ให้ Mozilla เซ็น → อัปโหลดขึ้น GitHub → อัปเดต updates.json
  แล้ว Firefox/Zen ทุกเครื่องที่ติดตั้งไว้จะอัปเดตเองภายใน ~1 วัน (หรือกด "Check for Updates" ใน about:addons)

.EXAMPLE
  pwsh -File .\release.ps1                 # 1.4.0 → 1.4.1
  pwsh -File .\release.ps1 -Bump minor     # 1.4.1 → 1.5.0
  pwsh -File .\release.ps1 -Notes "แก้ปุ่มรับเกม GOG"

.NOTES
  ต้องมี API key ของ AMO: https://addons.mozilla.org/developers/addon/api/key/
  ตั้งไว้ใน environment variable WEB_EXT_API_KEY / WEB_EXT_API_SECRET
  หรือไม่ตั้งก็ได้ สคริปต์จะถามตอนรัน (ไม่บันทึกไว้ที่ไหน)
#>
param(
  [ValidateSet('patch', 'minor', 'major')]
  [string]$Bump = 'patch',
  [string]$Notes = ''
)

$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
$env:TZ = 'UTC'   # เวลาใน commit เป็น UTC — ไม่เผยเขตเวลาของคุณใน repo สาธารณะ

$Repo         = 'Aumpa1/free-game-grabber'
$AddonId      = 'free-game-grabber@local.addon'
$ManifestPath = Join-Path $PSScriptRoot 'extension\manifest.json'
$UpdatesPath  = Join-Path $PSScriptRoot 'updates.json'
$DistDir      = Join-Path $PSScriptRoot 'dist'
$Utf8         = [Text.UTF8Encoding]::new($false)

function Step([string]$text) { Write-Host "`n▶ $text" -ForegroundColor Cyan }
function Done([string]$text) { Write-Host "  ✓ $text" -ForegroundColor Green }

# ---------- 0. ตรวจเครื่องมือ ----------
Step 'ตรวจเครื่องมือ'
foreach ($cmd in 'git', 'gh', 'npx') {
  if (-not (Get-Command $cmd -ErrorAction SilentlyContinue)) { throw "ไม่พบคำสั่ง $cmd — ติดตั้งก่อนแล้วเปิด terminal ใหม่" }
}
gh auth status *> $null
if ($LASTEXITCODE) { throw 'ยังไม่ได้ล็อกอิน GitHub — รัน: gh auth login' }
if ((git rev-parse --abbrev-ref HEAD) -ne 'main') { throw 'ต้องอยู่ที่ branch main' }
git pull --ff-only --quiet
Done 'พร้อม'

# ---------- 1. API key ของ AMO (ใช้เฉพาะในรอบนี้ ไม่บันทึก) ----------
$apiKey = $env:WEB_EXT_API_KEY
$apiSecret = $env:WEB_EXT_API_SECRET
if (-not $apiKey)    { $apiKey = Read-Host 'AMO "JWT issuer"' }
if (-not $apiSecret) {
  $secure = Read-Host 'AMO "JWT secret"' -AsSecureString
  $apiSecret = [Net.NetworkCredential]::new('', $secure).Password
}
if (-not $apiKey -or -not $apiSecret) { throw 'ต้องใส่ API key ของ AMO' }

# ---------- 2. เพิ่มเลขเวอร์ชัน ----------
Step 'เพิ่มเลขเวอร์ชัน'
$originalManifest = [IO.File]::ReadAllText($ManifestPath)
$m = [regex]::Match($originalManifest, '"version"\s*:\s*"(\d+)\.(\d+)\.(\d+)"')
if (-not $m.Success) { throw 'อ่านเลขเวอร์ชันใน manifest.json ไม่ได้' }
[int]$maj = $m.Groups[1].Value; [int]$min = $m.Groups[2].Value; [int]$pat = $m.Groups[3].Value
switch ($Bump) {
  'major' { $maj++; $min = 0; $pat = 0 }
  'minor' { $min++; $pat = 0 }
  'patch' { $pat++ }
}
$oldVersion = "$($m.Groups[1].Value).$($m.Groups[2].Value).$($m.Groups[3].Value)"
$Version = "$maj.$min.$pat"
$newManifest = $originalManifest.Remove($m.Index, $m.Length).Insert($m.Index, "`"version`": `"$Version`"")
[IO.File]::WriteAllText($ManifestPath, $newManifest, $Utf8)
Done "$oldVersion → $Version"

# ---------- 3. ให้ Mozilla เซ็น ----------
Step 'ส่งให้ Mozilla เซ็น (อาจใช้เวลาหลายนาที)'
New-Item -ItemType Directory -Force $DistDir | Out-Null
$env:WEB_EXT_API_KEY = $apiKey
$env:WEB_EXT_API_SECRET = $apiSecret
try {
  npx --yes web-ext@10 sign `
    --source-dir extension `
    --artifacts-dir dist `
    --channel unlisted `
    --approval-timeout 1800000
  if ($LASTEXITCODE) { throw "web-ext sign ล้มเหลว (exit $LASTEXITCODE)" }
} catch {
  [IO.File]::WriteAllText($ManifestPath, $originalManifest, $Utf8)  # คืนเลขเวอร์ชันเดิม
  throw
} finally {
  Remove-Item Env:WEB_EXT_API_KEY, Env:WEB_EXT_API_SECRET -ErrorAction SilentlyContinue
}

$signed = Get-ChildItem $DistDir -Filter "*$Version*.xpi" | Sort-Object LastWriteTime -Descending | Select-Object -First 1
if (-not $signed) { throw "ไม่พบไฟล์ที่เซ็นแล้วของเวอร์ชัน $Version ใน dist\" }
$AssetName = "free-game-grabber-$Version.xpi"
$Xpi = Join-Path $DistDir $AssetName
if ($signed.FullName -ne $Xpi) { Move-Item -Force $signed.FullName $Xpi }
$Hash = (Get-FileHash $Xpi -Algorithm SHA256).Hash.ToLowerInvariant()
Done "เซ็นแล้ว: dist\$AssetName"

# ---------- 4. commit + สร้าง GitHub Release ----------
Step 'อัปโหลดขึ้น GitHub'
git add -A
git commit --quiet -m "Release v$Version"
git push --quiet
if (-not $Notes) { $Notes = "Free Game Grabber v$Version" }
gh release create "v$Version" $Xpi --repo $Repo --title "v$Version" --notes $Notes
if ($LASTEXITCODE) { throw 'สร้าง GitHub Release ไม่สำเร็จ' }
Done "Release v$Version"

# ---------- 5. อัปเดต updates.json (Firefox อ่านไฟล์นี้เพื่อหาอัปเดต) ----------
Step 'อัปเดต updates.json'
$updates = Get-Content $UpdatesPath -Raw | ConvertFrom-Json -AsHashtable
$list = [System.Collections.Generic.List[object]]::new()
foreach ($u in $updates.addons[$AddonId].updates) { if ($u.version -ne $Version) { $list.Add($u) } }
$list.Add([ordered]@{
  version     = $Version
  update_link = "https://github.com/$Repo/releases/download/v$Version/$AssetName"
  update_hash = "sha256:$Hash"   # Firefox ตรวจว่าไฟล์ที่โหลดมาตรงกับค่านี้
})
$updates.addons[$AddonId].updates = @($list | Select-Object -Last 10)
[IO.File]::WriteAllText($UpdatesPath, ($updates | ConvertTo-Json -Depth 10) + "`n", $Utf8)
git add updates.json
git commit --quiet -m "updates.json → v$Version"
git push --quiet
Done 'เผยแพร่แล้ว'

Write-Host "`n🎉 ปล่อย v$Version เรียบร้อย" -ForegroundColor Green
Write-Host "   เบราว์เซอร์จะอัปเดตเองภายใน ~1 วัน หรือไปที่ about:addons → ⚙ → Check for Updates เพื่ออัปเดตทันที"
