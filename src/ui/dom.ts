// สร้าง DOM ด้วย textContent ทั้งหมด (ไม่มี innerHTML) — ข้อมูลจากภายนอกจึงฉีดโค้ดเข้ามาไม่ได้
type Child = Node | string | null | undefined | false;
type Props = {
  class?: string;
  text?: string;
  title?: string | null;
  on?: Partial<Record<keyof HTMLElementEventMap, (e: Event) => void>>;
  [attr: string]: unknown;
};

export function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Props = {}, children: Child[] = []): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v == null || v === false) continue;
    if (k === 'class') e.className = v as string;
    else if (k === 'text') e.textContent = v as string;
    else if (k === 'on') for (const [ev, fn] of Object.entries(v as object)) e.addEventListener(ev, fn as EventListener);
    else e.setAttribute(k, v === true ? '' : String(v));
  }
  for (const c of children) if (c != null && c !== false) e.append(c);
  return e;
}

export const $ = <T extends HTMLElement = HTMLElement>(id: string): T => {
  const el = document.getElementById(id);
  if (!el) throw new Error('missing #' + id);
  return el as T;
};

/** แทนลูกทั้งหมดเฉพาะเมื่อเนื้อหาเปลี่ยนจริง (เทียบด้วย key) — กันการวาดซ้ำที่ไม่จำเป็น */
export function setChildrenIfChanged(el: HTMLElement, key: string, build: () => Child[]): void {
  if (el.dataset.k === key) return;
  el.dataset.k = key;
  el.replaceChildren(...(build().filter(Boolean) as (Node | string)[]));
}

/**
 * วาดรายการแบบมี key: ใช้ element เดิมถ้า "ลายเซ็น" ของข้อมูลไม่เปลี่ยน
 * สร้างใหม่เฉพาะรายการที่เปลี่ยน และย้ายตำแหน่งเฉพาะเมื่อลำดับเปลี่ยน
 */
export class KeyedList<T> {
  private nodes = new Map<string, { sig: string; el: HTMLElement }>();

  constructor(
    private readonly root: HTMLElement,
    private readonly key: (item: T) => string,
    private readonly sig: (item: T) => string,
    private readonly render: (item: T, isNew: boolean) => HTMLElement,
  ) {}

  update(items: readonly T[]): void {
    const next = new Map<string, { sig: string; el: HTMLElement }>();
    const order: HTMLElement[] = [];
    for (const item of items) {
      const k = this.key(item);
      const s = this.sig(item);
      const old = this.nodes.get(k);
      let el: HTMLElement;
      if (old && old.sig === s) el = old.el;
      else {
        el = this.render(item, !old);
        if (old) old.el.replaceWith(el);
      }
      next.set(k, { sig: s, el });
      order.push(el);
    }
    for (const [k, v] of this.nodes) if (!next.has(k)) v.el.remove();
    this.nodes = next;
    // จัดลำดับ: แตะ DOM เฉพาะตัวที่อยู่ผิดที่
    let cursor = this.root.firstElementChild;
    for (const el of order) {
      if (el === cursor) cursor = cursor.nextElementSibling;
      else this.root.insertBefore(el, cursor);
    }
  }
}
