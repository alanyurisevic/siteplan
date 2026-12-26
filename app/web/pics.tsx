import { useRef, useState, type ClipboardEvent, type DragEvent } from 'react';
import { toast } from './store.ts';
import { Icon } from './bits.tsx';

/** Images waiting to be sent, as data addresses. Shrunk to the size Claude reads, which also drops hidden details such as where a photo was taken. */
const EDGE = 1568, MOST = 5;
async function shrink(f: Blob) {
  const m = await createImageBitmap(f), k = Math.min(1, EDGE / Math.max(m.width, m.height)), c = document.createElement('canvas'); c.width = Math.max(1, Math.round(m.width * k)); c.height = Math.max(1, Math.round(m.height * k));
  const g = c.getContext('2d')!; g.drawImage(m, 0, 0, c.width, c.height); const png = c.toDataURL('image/png'); if (png.length < 1_600_000) return png;
  g.globalCompositeOperation = 'destination-over'; g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); return c.toDataURL('image/jpeg', 0.88);
}
export function usePics(start: string[] = []) {
  const [pics, setPics] = useState(start), n = useRef(pics.length); n.current = pics.length;
  const add = async (files: Iterable<File>) => { const l = [...files].filter(f => f.type.startsWith('image/')); if (!l.length) return; if (n.current + l.length > MOST) toast(`Up to ${MOST} images in one message.`); for (const f of l.slice(0, Math.max(0, MOST - n.current))) try { const p = await shrink(f); setPics(o => (o.length < MOST ? [...o, p] : o)); } catch { toast('That image can’t be read. Try a PNG or JPEG.'); } };
  return { pics, setPics, add,
    paste: (e: ClipboardEvent) => { const f = [...e.clipboardData.files]; if (f.some(x => x.type.startsWith('image/')) && !e.clipboardData.getData('text/plain')) { e.preventDefault(); add(f); } },
    over: (e: DragEvent) => { if (e.dataTransfer.types.includes('Files')) e.preventDefault(); }, drop: (e: DragEvent) => { if (e.dataTransfer.files.length) { e.preventDefault(); add(e.dataTransfer.files); } } };
}
type Pics = ReturnType<typeof usePics>;
export const Thumbs = ({ p }: { p: Pics }) => (p.pics.length ? <ul className="thumbs">{p.pics.map((s, i) => <li key={i}><img src={s} alt={`Image ${i + 1} to send`} /><button type="button" aria-label={`Remove image ${i + 1}`} onClick={() => p.setPics(p.pics.filter((_, j) => j !== i))}>×</button></li>)}</ul> : null);
export function AddPic({ p }: { p: Pics }) { const r = useRef<HTMLInputElement>(null); return <><input ref={r} type="file" accept="image/*" multiple hidden onChange={e => { p.add(e.target.files || []); e.target.value = ''; }} /><button type="button" className="btn bare pic" aria-label="Add an image" title="Add an image, or paste one" onClick={() => r.current!.click()}><Icon d="M4 6.500A1.500 1.500 0 0 1 5.500 5h13A1.500 1.500 0 0 1 20 6.500v11a1.500 1.500 0 0 1-1.500 1.500h-13A1.500 1.500 0 0 1 4 17.500zM4 16l4.500-4.500 4 4 2.500-2.500 5 5M15.500 9h.01" /></button></>; }
