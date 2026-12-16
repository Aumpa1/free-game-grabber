// สร้างส่วนเสริมจาก src/ ไปไว้ที่ build/ — โค้ดผลลัพธ์ไม่บีบอัด (Mozilla ตรวจได้ง่าย)
import * as esbuild from 'esbuild';
import { cp, mkdir, rm } from 'node:fs/promises';

const watch = process.argv.includes('--watch');
const out = 'build';

// ทุกไฟล์เป็น IIFE ไม่มี import ข้ามไฟล์ตอนรัน — content script ใช้ ES module ไม่ได้
const entries = {
  background: 'src/background/main.ts',
  'content/epic': 'src/content/epic.ts',
  'content/steam': 'src/content/steam.ts',
  'content/generic': 'src/content/generic.ts',
  'ui/dashboard': 'src/ui/dashboard/main.ts',
  'ui/popup': 'src/ui/popup/main.ts',
  'ui/launch': 'src/ui/app/launch.ts',
};

const statics = [
  ['src/manifest.json', 'manifest.json'],
  ['src/static/icons', 'icons'],
  ['src/ui/dashboard/dashboard.html', 'ui/dashboard.html'],
  ['src/ui/dashboard/dashboard.css', 'ui/dashboard.css'],
  ['src/ui/popup/popup.html', 'ui/popup.html'],
  ['src/ui/popup/popup.css', 'ui/popup.css'],
  ['src/ui/app/launch.html', 'ui/launch.html'],
];

async function copyStatics() {
  for (const [from, to] of statics) await cp(from, `${out}/${to}`, { recursive: true });
}

await rm(out, { recursive: true, force: true });
await mkdir(out, { recursive: true });

const options = {
  entryPoints: entries,
  outdir: out,
  bundle: true,
  format: 'iife',
  target: 'firefox142',
  charset: 'utf8',
  minify: false,
  sourcemap: false,
  legalComments: 'none',
  logLevel: 'info',
  plugins: [{ name: 'statics', setup(b) { b.onEnd(copyStatics); } }],
};

if (watch) {
  const ctx = await esbuild.context(options);
  await ctx.watch();
} else {
  await esbuild.build(options);
}
