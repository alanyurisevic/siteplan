/** Runs beside the server, so reading a large history never holds up a chat. */
import { rescan } from './catalog.ts';
import { backup, importAll } from './history.ts';
import { readRecords } from './brief.ts';
const t = Date.now(), scan = await rescan(), got = await importAll(), records = readRecords();
try { backup(); } catch (e) { console.error('backup failed', e); }
console.log(JSON.stringify({ ...scan, ...got, records, ms: Date.now() - t }));
process.exit(0);
