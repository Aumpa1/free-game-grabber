// ปุ่มและข้อความของแต่ละร้าน — แยกไฟล์ไว้ให้ทดสอบได้
export interface Config {
  name: string;
  test: (host: string) => boolean;
  buttons: string[];
  owned: RegExp;
  success: RegExp;
  login: RegExp;
}

export const CONFIGS: readonly Config[] = [
  {
    name: 'itch.io',
    test: (h) => h.endsWith('.itch.io'),
    buttons: ['download or claim', 'claim', 'claim game', 'claim now', 'claim it now', 'claim it'],
    owned: /you own this|you claimed this|already own this/i,
    success: /you own this|you claimed this|added to your library|game claimed/i,
    login: /log in to claim|log in to continue/i,
  },
  {
    name: 'GOG',
    test: (h) => h === 'www.gog.com' || h === 'gog.com',
    buttons: ['add to library', 'claim', 'claim game', 'claim now', 'get it free', 'get for free', 'get free'],
    owned: /\bin library\b|already in your library|\bowned\b/i,
    success: /\bin library\b|added to (your )?library|game claimed|claimed successfully|successfully claimed/i,
    login: /sign in to claim|log in to claim/i,
  },
  {
    name: 'IndieGala',
    test: (h) => h === 'freebies.indiegala.com',
    buttons: ['add to library', 'add to your library', 'add to my library', 'claim', 'get it free', 'get it now'],
    owned: /already in your library|you already own/i,
    success: /added to your library|already in your library|successfully added/i,
    login: /please log ?in|log ?in to (add|claim|get)|login to (add|claim|get)/i,
  },
];
