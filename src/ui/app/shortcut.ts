/*
 * สร้างคำสั่ง PowerShell สำหรับทำไอคอนบน Desktop
 * - หาไฟล์โปรแกรมเบราว์เซอร์ที่ส่วนเสริมนี้ติดตั้งอยู่ (Zen หรือ Firefox)
 * - เขียนไอคอนของส่วนเสริมเป็นไฟล์ .ico ไว้ใน %LOCALAPPDATA%\FreeGameGrabber
 * - สร้างทางลัดที่เปิดหน้า launch ของส่วนเสริม (ซึ่งจะเปิดหน้าต่างแอปให้)
 * คำสั่งนี้ผู้ใช้เป็นคนรันเองเสมอ — ส่วนเสริมไม่มีสิทธิ์และไม่พยายามรันโปรแกรมใดๆ บนเครื่อง
 */

async function iconBase64(): Promise<string> {
  const buf = new Uint8Array(await (await fetch(browser.runtime.getURL('icons/icon-96.png'))).arrayBuffer());
  let s = '';
  for (const b of buf) s += String.fromCharCode(b);
  return btoa(s);
}

/** ชื่อไฟล์โปรแกรมที่จะลองหา เรียงตามเบราว์เซอร์ที่ใช้อยู่ */
async function exeNames(): Promise<string[]> {
  const info = await browser.runtime.getBrowserInfo().catch(() => ({ name: '' }));
  return /zen/i.test(info.name) ? ['zen.exe', 'firefox.exe'] : ['firefox.exe', 'zen.exe'];
}

const psQuote = (s: string) => `'${s.replace(/'/g, "''")}'`;

export async function shortcutCommand(): Promise<string> {
  const url = browser.runtime.getURL('ui/launch.html');
  const [png, exes] = await Promise.all([iconBase64(), exeNames()]);
  return [
    `$ErrorActionPreference = 'Stop'`,
    `# 1) หาโปรแกรมเบราว์เซอร์`,
    `$exe = foreach ($n in @(${exes.map(psQuote).join(', ')})) {`,
    `  foreach ($k in 'HKCU:', 'HKLM:') { (Get-ItemProperty "$k\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\App Paths\\$n" -ErrorAction SilentlyContinue).'(default)' }`,
    `  "$env:ProgramFiles\\Zen Browser\\$n"; "$env:ProgramFiles\\Mozilla Firefox\\$n"; "$env:LOCALAPPDATA\\Zen Browser\\$n"`,
    `}`,
    `$exe = $exe | Where-Object { $_ -and (Test-Path $_) } | Select-Object -First 1`,
    `if (-not $exe) { throw 'ไม่พบ Zen / Firefox ในเครื่อง' }`,
    `# 2) ไอคอน (PNG ห่อเป็น .ico)`,
    `$dir = Join-Path $env:LOCALAPPDATA 'FreeGameGrabber'`,
    `New-Item -ItemType Directory -Force $dir | Out-Null`,
    `$png = [Convert]::FromBase64String('${png}')`,
    `$ico = [byte[]](0,0,1,0,1,0,96,96,0,0,1,0,32,0) + [BitConverter]::GetBytes([int]$png.Length) + [BitConverter]::GetBytes([int]22) + $png`,
    `[IO.File]::WriteAllBytes("$dir\\app.ico", $ico)`,
    `# 3) ทางลัดบน Desktop`,
    `$lnk = Join-Path ([Environment]::GetFolderPath('Desktop')) 'Free Game Grabber.lnk'`,
    `$s = (New-Object -ComObject WScript.Shell).CreateShortcut($lnk)`,
    `$s.TargetPath = $exe`,
    `$s.Arguments = ${psQuote('"' + url + '"')}`,
    `$s.IconLocation = "$dir\\app.ico"`,
    `$s.Description = 'Free Game Grabber'`,
    `$s.Save()`,
    `Write-Host 'สร้างไอคอน Free Game Grabber บน Desktop แล้ว' -ForegroundColor Green`,
  ].join('\n');
}
