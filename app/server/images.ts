/** Images the owner adds to a chat. Kept in Siteplan's own folder and served only to the app. */
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'fs';
import { randomUUID } from 'crypto';
import { join } from 'path';
import { DATA } from './config.ts';

const ROOT = join(DATA, 'images'), TYPES: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp' };
export const MOST = 5, BIGGEST = 5_000_000;
/** What the bytes are, whatever the page says they are. */
const kind = (b: Buffer) => (b.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])) ? 'png' : b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff ? 'jpg' : b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP' ? 'webp' : '');
/** Checks everything before anything is saved. Returns the images, or a sentence saying what is wrong. */
export function readImages(v: unknown): Buffer[] | string {
  if (v === undefined) return []; if (!Array.isArray(v) || v.length > MOST) return `Up to ${MOST} images in one message.`;
  const out: Buffer[] = [];
  for (const s of v) { const m = typeof s === 'string' && s.match(/^data:image\/[a-z]+;base64,([A-Za-z0-9+/]+=*)$/), b = m ? Buffer.from(m[1], 'base64') : null; if (!b || !kind(b)) return 'That image can’t be read. Try a PNG or JPEG.'; if (b.length > BIGGEST) return 'That image is too large.'; out.push(b); }
  return out;
}
export function saveImages(chat: string, l: Buffer[]) { if (!l.length) return []; mkdirSync(join(ROOT, chat), { recursive: true }); return l.map(b => { const n = `${randomUUID()}.${kind(b)}`; writeFileSync(join(ROOT, chat, n), b); return n; }); }
export function dropImages(chat: string) { if (/^[0-9a-f-]{36}$/.test(chat)) rmSync(join(ROOT, chat), { recursive: true, force: true }); }
export function imageFile(chat: string, name: string) { if (!/^[0-9a-f-]{36}$/.test(chat) || !/^[0-9a-f-]{36}\.(png|jpg|webp)$/.test(name)) return null; const f = join(ROOT, chat, name); return existsSync(f) ? { f, type: TYPES[name.split('.')[1]] } : null; }
export const block = (chat: string, name: string) => { const i = imageFile(chat, name); return i && { type: 'image', source: { type: 'base64', media_type: i.type, data: readFileSync(i.f).toString('base64') } }; };
