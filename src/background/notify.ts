import { db } from './db';

let seq = 0;

export function notify(title: string, message: string): void {
  if (!db().settings.notify) return;
  browser.notifications
    .create(`fgg-${++seq}`, {
      type: 'basic',
      iconUrl: browser.runtime.getURL('icons/icon-96.png'),
      title,
      message: message.slice(0, 300),
    })
    .catch(() => {});
}
