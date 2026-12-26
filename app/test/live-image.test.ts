import { afterAll, beforeAll, expect, test } from 'bun:test';
import { crc32, deflateSync } from 'zlib';
import { existsSync, readdirSync } from 'fs';
import { join } from 'path';
import { killTree } from '../server/engine.ts';
import { Rig } from './rig.ts';

function png(r: number, g: number, b: number) {
  const W = 64, raw = Buffer.alloc((W * 3 + 1) * W); for (let y = 0; y < W; y++) for (let x = 0; x < W; x++) raw.set([r, g, b], y * (W * 3 + 1) + 1 + x * 3);
  const part = (t: string, d: Buffer) => { const l = Buffer.alloc(4), c = Buffer.alloc(4), x = Buffer.concat([Buffer.from(t), d]); l.writeUInt32BE(d.length); c.writeUInt32BE(crc32(x) >>> 0); return Buffer.concat([l, x, c]); }, h = Buffer.alloc(13); h.writeUInt32BE(W, 0); h.writeUInt32BE(W, 4); h[8] = 8; h[9] = 2;
  return 'data:image/png;base64,' + Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), part('IHDR', h), part('IDAT', deflateSync(raw)), part('IEND', Buffer.alloc(0))]).toString('base64');
}
const rig = new Rig(4867); beforeAll(async () => { await rig.start(); await rig.trust('everyday'); }); afterAll(() => killTree(rig.proc.pid!));

test('Claude sees images in a first message and in a reply, and the app shows them back', async () => {
  const id = await rig.chat('everyday', 'Which single colour fills this image? One word.', { images: [png(255, 0, 0)] }); await rig.until(id, ['idle']); expect((await rig.said(id)).toLowerCase()).toContain('red');
  expect((await rig.api(`chat/${id}/say`, { text: '', images: [png(0, 0, 255)] })).ok).toBe(true); await rig.until(id, ['idle']); expect((await rig.said(id)).toLowerCase()).toContain('blue');
  const [name] = (await rig.log(id))[0].body.images, r = await rig.raw(`/api/image/${id}/${name}`, { headers: { cookie: rig.cookie } }); expect(r.headers.get('content-type')).toBe('image/png'); expect(r.status).toBe(200);
  expect((await rig.raw(`/api/image/${id}/${name}`)).status).toBe(403); expect((await rig.raw(`/api/image/${id}/..%2f..%2fkey`, { headers: { cookie: rig.cookie } })).status).toBe(404);
});
test('anything that is not an image is refused before a chat starts or a file is saved', async () => {
  const before = (await rig.api('state')).chats.length, files = () => (existsSync(join(rig.data, 'images')) ? readdirSync(join(rig.data, 'images')).length : 0), had = files();
  for (const images of [['data:image/png;base64,' + Buffer.from('<script>').toString('base64')], ['C:\\Users\\x.png'], 'x', Array(6).fill(png(1, 1, 1))]) expect((await rig.api('chat', { project: 'everyday', text: 'hi', images })).status).toBe(409);
  expect((await rig.api('chat', { project: 'everyday', text: ' ' })).status).toBe(409); expect((await rig.api('state')).chats.length).toBe(before); expect(files()).toBe(had);
});
