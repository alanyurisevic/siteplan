import { homedir } from 'os';
import { join } from 'path';
import { mkdirSync, existsSync, readFileSync, writeFileSync } from 'fs';
import { randomBytes } from 'crypto';

export const HOME = homedir();
/** Everything the app stores lives here, outside AppData so it is a normal folder the owner can see. */
export const DATA = process.env.SITEPLAN_DATA || join(HOME, '.siteplan');
export const EVERYDAY = join(DATA, 'everyday');
export const RUN = join(DATA, 'run');
export const PORT = Number(process.env.SITEPLAN_PORT || 4850);
/** A name of its own, so cookies are never shared with other sites running on localhost. */
export const HOST = `siteplan.localhost:${PORT}`;
export const ORIGIN = `http://${HOST}`;
export const CLAUDE = process.env.SITEPLAN_CLAUDE || join(HOME, '.local', 'bin', process.platform === 'win32' ? 'claude.exe' : 'claude');
export const LIFEOS_PROMPT = join(HOME, '.claude', 'LIFEOS', 'LIFEOS_SYSTEM_PROMPT.md');
/** Test chats skip the owner's settings, so LifeOS hooks never run and its memory is never written. */
export const ISOLATED = process.env.SITEPLAN_ISOLATED === '1';
export const MAX_WORKING = 3;

for (const d of [DATA, EVERYDAY, RUN]) mkdirSync(d, { recursive: true });

function secret(name: string) {
  const f = join(DATA, name);
  if (!existsSync(f)) writeFileSync(f, randomBytes(32).toString('hex'), { mode: 0o600 });
  return readFileSync(f, 'utf8').trim();
}
export const KEY = secret('key');
