// browser.* จำลองแบบน้อยที่สุด — พอให้โมดูลที่แตะ browser ตอน import โหลดได้ในการทดสอบ
const area = () => {
  const data: Record<string, unknown> = {};
  return {
    data,
    async get(keys?: string | string[]) {
      const list = keys == null ? Object.keys(data) : Array.isArray(keys) ? keys : [keys];
      return Object.fromEntries(list.filter((k) => k in data).map((k) => [k, structuredClone(data[k])]));
    },
    async set(obj: Record<string, unknown>) {
      Object.assign(data, structuredClone(obj));
    },
  };
};
const noop = () => {};
const event = { addListener: noop, removeListener: noop };

(globalThis as Record<string, unknown>).browser = {
  storage: { local: area(), session: area(), onChanged: event },
  runtime: { getURL: (p: string) => 'moz-extension://test/' + p, sendMessage: async () => undefined, onMessage: event },
  browserAction: { setBadgeText: noop, setBadgeBackgroundColor: noop },
  notifications: { create: async () => '', onClicked: event },
  tabs: { onRemoved: event, onUpdated: event },
  windows: { onRemoved: event },
};

export {};
