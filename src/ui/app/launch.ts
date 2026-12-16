// หน้าที่ไอคอนบน Desktop เปิด: สั่งเปิดหน้าต่างแอป แล้วปิดแท็บตัวเองทันที
import { send } from '../../shared/messages';

void (async () => {
  await send({ type: 'open-app' });
  const me = await browser.tabs.getCurrent();
  if (me?.id != null) await browser.tabs.remove(me.id);
})();
