// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { OBSERVED_TRUST_MS, nextLogin } from '../src/background/logins';
import { CONFIGS } from '../src/content/generic-config';
import { KeyedList, h } from '../src/ui/dom';

describe('ลำดับความเชื่อถือของสถานะล็อกอิน', () => {
  const T = 1_000_000_000;
  it('"ไม่แน่ใจ" ไม่ทับผลที่รู้แน่', () => {
    expect(nextLogin({ state: 'in', how: 'check', at: T }, 'unknown', 'check', T + 1)).toBeNull();
    expect(nextLogin(undefined, 'unknown', 'check', T)).toEqual({ state: 'unknown', how: 'check', at: T });
  });
  it('ผลจากหน้าเว็บจริงชนะการเช็กเบื้องหลังภายใน 24 ชม.', () => {
    const page = { state: 'in' as const, how: 'page' as const, at: T };
    expect(nextLogin(page, 'out', 'check', T + 60_000)).toBeNull();
    expect(nextLogin(page, 'out', 'check', T + OBSERVED_TRUST_MS + 1)?.state).toBe('out');
  });
  it('ผลจากหน้าเว็บ/การกดรับ แทนได้เสมอ', () => {
    expect(nextLogin({ state: 'in', how: 'page', at: T }, 'out', 'claim', T + 1)?.state).toBe('out');
    expect(nextLogin({ state: 'out', how: 'check', at: T }, 'in', 'page', T + 1)?.state).toBe('in');
  });
});

describe('ปุ่มที่ content script ยอมกด', () => {
  it('ไม่มีปุ่มซื้อ/จ่ายเงิน', () => {
    for (const c of CONFIGS) for (const b of c.buttons) expect(b).not.toMatch(/buy|purchase|pay|checkout|cart|ซื้อ/i);
  });
  it('จับร้านจากโดเมน', () => {
    expect(CONFIGS.find((c) => c.test('someone.itch.io'))?.name).toBe('itch.io');
    expect(CONFIGS.find((c) => c.test('www.gog.com'))?.name).toBe('GOG');
    expect(CONFIGS.find((c) => c.test('evil-gog.com'))).toBeUndefined();
  });
});

describe('KeyedList: วาดเฉพาะส่วนที่เปลี่ยน', () => {
  type Item = { id: string; v: number };
  const setup = () => {
    const root = document.createElement('div');
    let renders = 0;
    const list = new KeyedList<Item>(root, (x) => x.id, (x) => String(x.v), (x) => {
      renders++;
      return h('p', { text: x.id + x.v });
    });
    return { root, list, renders: () => renders };
  };
  it('ข้อมูลไม่เปลี่ยน = ไม่สร้าง element ใหม่', () => {
    const { root, list, renders } = setup();
    list.update([{ id: 'a', v: 1 }, { id: 'b', v: 1 }]);
    const first = root.firstElementChild;
    list.update([{ id: 'a', v: 1 }, { id: 'b', v: 1 }]);
    expect(renders()).toBe(2);
    expect(root.firstElementChild).toBe(first);
  });
  it('เปลี่ยน 1 รายการ = วาดใหม่ 1 รายการ, ลำดับถูก, ลบตัวที่หายไป', () => {
    const { root, list, renders } = setup();
    list.update([{ id: 'a', v: 1 }, { id: 'b', v: 1 }, { id: 'c', v: 1 }]);
    list.update([{ id: 'c', v: 1 }, { id: 'a', v: 2 }]);
    expect(renders()).toBe(4);
    expect([...root.children].map((e) => e.textContent)).toEqual(['c1', 'a2']);
  });
});
