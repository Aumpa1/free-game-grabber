// นาฬิกานับถอยหลังตัวเดียวทั้งหน้า — หยุดเดินเมื่อหน้าถูกซ่อน/ย่อ (ไม่กิน CPU เปล่าๆ)
const jobs = new Set<() => void>();
let timer: ReturnType<typeof setInterval> | null = null;

const runAll = () => { for (const j of jobs) j(); };

function sync(): void {
  const want = jobs.size > 0 && !document.hidden;
  if (want && !timer) {
    runAll();
    timer = setInterval(runAll, 1000);
  } else if (!want && timer) {
    clearInterval(timer);
    timer = null;
  }
}

document.addEventListener('visibilitychange', sync);

export function onTick(fn: () => void): void {
  jobs.add(fn);
  sync();
}
