/**
 * Runs Claude Code in the background, one process per chat, over its JSON stream.
 * This is the only file that knows that message format.
 */
import { spawn, spawnSync, execFile, type ChildProcess } from 'child_process';
import { existsSync, lstatSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'fs';
import { join, resolve, relative, dirname, isAbsolute, sep } from 'path';
import { randomUUID } from 'crypto';
import { CLAUDE, EVERYDAY, ISOLATED, LIFEOS_PROMPT, MAX_WORKING, RUN } from './config.ts';
import { db, setMeta, getMeta } from './db.ts';
import { trustState } from './trust.ts';
import { forChat } from './brief.ts';
import { block, dropImages, saveImages } from './images.ts';
import { redact } from './redact.ts';
import { readsOnly, wrap, wslOf } from './wsl.ts';

export type State = 'queued' | 'work' | 'wait' | 'idle' | 'stopped' | 'error' | 'cut';
export type Chat = { id: string; project: string; folder: string; title: string; session: string | null; forkOf: string | null; model: string; state: State; effort: string; plan: number; created: number; updated: number; closed: number };
export type AskView =
  | { kind: 'run' | 'edit' | 'tool' | 'plan'; title: string; code: string; why: string; wsl?: boolean; remember?: string }
  | { kind: 'pick'; title: string; questions: { question: string; header: string; multi: boolean; options: { label: string; description: string }[] }[] };
export type Answer = { decision: 'yes' | 'chat' | 'no'; answers?: Record<string, string>; note?: string };

export const MODELS: Record<string, string> = { opus: 'Opus 5.6', fable: 'Fable 5.2', sonnet: 'Sonnet 5.6', haiku: 'Haiku 5.5' };
export const EFFORTS = ['', 'low', 'medium', 'high', 'xhigh', 'max']; // empty means Claude Code's own default
const IDLE_CLOSE = 10 * 60_000;

type Pending = { ask: string; request: string; tool: string; input: any; remember?: string };
type Live = {
  proc: ChildProcess; session: string | null; pending: Map<string, Pending>; original: Map<string, string>; allowed: Set<string>;
  text: string; stopping: boolean; spoke: boolean; idle?: Timer; seen: Set<string>; err: string;
};

const live = new Map<string, Live>();
const queue: { chat: string; text: string; images: string[] }[] = [];
let emit: (e: any) => void = () => {};
export const onEvent = (f: (e: any) => void) => { emit = f; };

/* ---- store ---- */
const row = (id: string) => db.query('SELECT * FROM chats WHERE id=?').get(id) as Chat | null;
export const chats = () => db.query('SELECT * FROM chats WHERE closed=0 ORDER BY created').all() as Chat[];
export const entries = (id: string) => (db.query('SELECT seq,kind,ref,body,at FROM entries WHERE chat=? ORDER BY seq').all(id) as any[]).map(e => ({ ...e, body: JSON.parse(e.body) }));
export const asks = () => (db.query("SELECT * FROM asks WHERE status='open' ORDER BY at").all() as any[]).map(a => ({ id: a.id, chat: a.chat, at: a.at, view: JSON.parse(a.view) as AskView }));
export const usage = () => JSON.parse(getMeta('usage') || 'null');
/** Text that has streamed but isn't saved yet, so a page opened mid-reply shows it. */
export const partial = (id: string) => live.get(id)?.text || '';

function patch(id: string, set: Partial<Chat> & { pid?: number | null; pidStarted?: string | null }) {
  const k = Object.keys(set); db.query(`UPDATE chats SET ${k.map(x => x + '=?').join(',')}, updated=? WHERE id=?`).run(...(Object.values(set) as any[]), Date.now(), id);
  emit({ type: 'chat', chat: row(id) });
}
function add(id: string, kind: string, body: any, ref: string | null = null) {
  const seq = ((db.query('SELECT MAX(seq) m FROM entries WHERE chat=?').get(id) as any).m ?? 0) + 1, at = Date.now();
  db.query('INSERT INTO entries VALUES(?,?,?,?,?,?)').run(id, seq, kind, ref, JSON.stringify(body), at);
  emit({ type: 'entry', chat: id, entry: { seq, kind, ref, body, at } });
}
function amend(id: string, ref: string, change: any) {
  const e = db.query('SELECT seq,kind,body,at FROM entries WHERE chat=? AND ref=?').get(id, ref) as any; if (!e) return;
  const body = { ...JSON.parse(e.body), ...change };
  db.query('UPDATE entries SET body=? WHERE chat=? AND seq=?').run(JSON.stringify(body), id, e.seq);
  emit({ type: 'entry', chat: id, entry: { seq: e.seq, kind: e.kind, ref, body, at: e.at } });
}

/* ---- public actions ---- */
export class Refused extends Error { constructor(public code: string, message: string) { super(message); } }

export function create(p: { project: string; folder: string; text: string; model?: string; effort?: string; plan?: boolean; forkOf?: string; images?: Buffer[] }) {
  if (!p.text.trim() && !p.images?.length) throw new Refused('bad', 'Write a message first.');
  guard(p.folder);
  if (p.forkOf && !/^[0-9a-f-]{36}$/i.test(p.forkOf)) throw new Refused('bad', 'That past session can’t be found.');
  const id = randomUUID(), now = Date.now(), line = p.text.trim().split('\n')[0] || 'About an image';
  const title = line.length > 60 ? line.slice(0, 58).trimEnd() + '…' : line;
  db.query('INSERT INTO chats(id,project,folder,title,session,forkOf,model,effort,plan,state,created,updated) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)')
    .run(id, p.project, p.folder, title, null, p.forkOf ?? null, MODELS[p.model!] ? p.model! : 'opus', EFFORTS.includes(p.effort!) ? p.effort! : '', p.plan ? 1 : 0, 'idle', now, now);
  emit({ type: 'chat', chat: row(id) });
  say(id, p.text, p.images);
  return id;
}

export function say(id: string, text: string, pics: Buffer[] = []) {
  const c = row(id); if (!c || c.closed) throw new Refused('gone', 'That chat is no longer open.');
  if (!text.trim() && !pics.length) throw new Refused('bad', 'Write a message first.');
  if (queue.some(q => q.chat === id)) throw new Refused('busy', 'This chat is already waiting for its turn.');
  guard(c.folder);
  const images = saveImages(id, pics);
  add(id, 'me', images.length ? { text, images } : { text });
  const l = live.get(id);
  // A reply sent instead of an answer declines the open request and carries the new message.
  if (l) for (const p of [...l.pending.values()]) settle(id, p, { decision: 'no' }, 'You replied instead');
  if (c.state === 'work' || c.state === 'wait') { send(l, userMessage(id, text, images)); patch(id, { state: 'work' }); return; }
  queue.push({ chat: id, text, images }); patch(id, { state: 'queued' }); pump();
}

export function answer(askId: string, a: Answer) {
  const ask = db.query('SELECT chat,status FROM asks WHERE id=?').get(askId) as any, l = ask && live.get(ask.chat), p = l?.pending.get(askId);
  if (!p || ask.status !== 'open') throw new Refused('expired', 'That request has expired. Nothing was run.');
  settle(ask.chat, p, a);
  if (!l.pending.size) patch(ask.chat, { state: 'work' });
}

export function stop(id: string) {
  const i = queue.findIndex(q => q.chat === id); if (i >= 0) { queue.splice(i, 1); add(id, 'note', { text: 'You stopped this chat' }); patch(id, { state: 'stopped' }); return; }
  const l = live.get(id), s = row(id)?.state; if (!l || l.stopping || (s !== 'work' && s !== 'wait')) return;
  l.stopping = true;
  for (const p of [...l.pending.values()]) settle(id, p, { decision: 'no', note: 'The owner stopped this chat.' }, 'You stopped this chat');
  send(l, { type: 'control_request', request_id: randomUUID(), request: { subtype: 'interrupt' } });
  // If it doesn't wind down by itself, end it and everything it started.
  setTimeout(() => { if (live.get(id) === l && l.stopping) killTree(l.proc.pid!); }, 5000);
}

export function close(id: string) { const l = live.get(id); if (l) { l.stopping = true; killTree(l.proc.pid!); } const i = queue.findIndex(q => q.chat === id); if (i >= 0) queue.splice(i, 1); patch(id, { closed: 1, state: 'idle' }); }
/** Removes every chat that belongs to a session, with its images. */
export function erase(session: string) {
  for (const { id } of db.query('SELECT id FROM chats WHERE session=?').all(session) as any[]) {
    close(id); const l = live.get(id); if (l) { clearTimeout(l.idle); live.delete(id); }
    db.query('DELETE FROM chats WHERE id=?').run(id); dropImages(id); rmSync(join(RUN, `${id}.md`), { force: true }); emit({ type: 'asks', asks: asks() });
  }
}
export function setModel(id: string, model: string) {
  if (!MODELS[model]) throw new Refused('bad', 'That model isn’t available.');
  const l = live.get(id); if (l) send(l, { type: 'control_request', request_id: randomUUID(), request: { subtype: 'set_model', model } });
  patch(id, { model });
}

/** Claude only takes an effort level when it starts, so a resting chat starts again with its next message. */
export function setEffort(id: string, effort: string) {
  const c = row(id); if (!c || !EFFORTS.includes(effort)) throw new Refused('bad', 'That effort level isn’t available.');
  if (c.state === 'work' || c.state === 'wait' || c.state === 'queued') throw new Refused('busy', 'Change the effort once Claude has finished this reply.');
  const l = live.get(id); if (l) { clearTimeout(l.idle); live.delete(id); l.proc.stdin?.end(); }
  patch(id, l ? { effort, pid: null, pidStarted: null } : { effort });
}
/** Plan mode: Claude reads and proposes, and changes nothing until the owner approves the plan. */
export function setPlan(id: string, on: boolean) {
  if (!row(id)) throw new Refused('gone', 'That chat is no longer open.');
  const l = live.get(id); if (l) send(l, setMode(on ? 'plan' : MODE[asking()]));
  patch(id, { plan: on ? 1 : 0 });
}
const setMode = (mode: string) => ({ type: 'control_request', request_id: randomUUID(), request: { subtype: 'set_permission_mode', mode } });

/** 'each' asks before anything that isn't a plain read. 'risky' is Claude Code's auto mode: a second check reviews each action and only doubtful ones reach the owner. */
export type Asking = 'each' | 'risky';
export const asking = (): Asking => (getMeta('asking') === 'risky' ? 'risky' : 'each');
const MODE = { each: 'default', risky: 'auto' };
export function setAsking(v: string) {
  if (v !== 'each' && v !== 'risky') throw new Refused('bad', 'That choice isn’t available.');
  setMeta('asking', v); emit({ type: 'asking', asking: v });
  for (const [id, l] of live) if (!row(id)?.plan) send(l, setMode(MODE[v])); // a chat that is planning keeps planning
}
/** A program being run, not a file or address that contains its name. */
const program = (names: string, then = '') => new RegExp('(^|[\\s;&|(`\'"=]|bin[\\\\/])(' + names + ')(\\.cmd|\\.exe|@[\\w.-]+)?(?=$|[\\s;&|)`\'"])' + then, 'im');
const DEPLOYS = [program('vercel|scp|sftp|lftp|ssh|sshpass'), program('netlify|wrangler|firebase|surge|fly|flyctl|heroku', '[^|;&\\n]*\\b(deploy|publish|push|delete|destroy|secret)\\b'), program('rsync', '[^|;&\\n]*\\S:')];
/**
 * Work that leaves this PC or is recorded in Git waits for the owner, whichever choice is on. Looking something up on GitHub doesn't.
 * It catches the usual ways of writing these commands. One that is deliberately disguised can get past it, and then Claude Code's own check is what is left.
 */
export function always(cmd: string) {
  const c = cmd.replace(/\\\r?\n/g, ' '); // a command split over lines is still one command
  if (/\bgit\b[^|;&\n]*\b(commit|push)\b|\bgit\b(?:"[^"]*"|'[^']*'|[^|;&\n"'])*\b(commit|push)\b|\bterminus\b|\b(npm|bun|pnpm|yarn)\b[^|;&\n]*\spublish(?=$|[\s;&|)])/im.test(c)) return true;
  if (DEPLOYS.some(d => d.test(c))) return true;
  for (const m of c.matchAll(/\bgh(?:\.exe)?\b[^|;&\n]*?\s(pr|release|repo|workflow|api|gist|issue|run|secret|variable|label|project|ssh-key|gpg-key|codespace|extension)\b/gi)) {
    const rest = c.slice(m.index + m[0].length);
    // Anything that could hide a flag counts as a change. The whole rest is checked, since a quoted | doesn't end the command.
    const reads = m[1].toLowerCase() === 'api' ? !/[$`\\]|-["']|(^|\s)["']?(-[A-Za-z]*[XfF]|--(method|field|raw-field|input))/.test(rest) : /^\s+(view|list|status|diff|checks)(?=$|[\s;&|)])/.test(rest);
    if (!reads) return true;
  }
  return false;
}

const trusted = (folder: string) => { try { return trustState(folder).ok; } catch { return false; } };
function guard(folder: string) { let t; try { t = trustState(folder); } catch (e: any) { throw new Refused('folder', e.message); } if (!t.ok) throw new Refused('trust', 'This folder needs your OK first.'); }

/* ---- running ---- */
const working = () => (db.query("SELECT COUNT(*) n FROM chats WHERE state='work'").get() as any).n as number;
function pump() {
  while (queue.length && working() < MAX_WORKING) {
    const q = queue.shift()!;
    try { const l = live.get(q.chat) ?? start(row(q.chat)!); clearTimeout(l.idle); l.stopping = false; l.spoke = false; patch(q.chat, { state: 'work' }); send(l, userMessage(q.chat, q.text, q.images)); }
    catch (e: any) { add(q.chat, 'error', { text: e.message }); patch(q.chat, { state: 'error' }); }
  }
}
const userMessage = (chat: string, text: string, images: string[]) => ({ type: 'user', message: { role: 'user', content: images.length ? [...images.map(i => block(chat, i)).filter(Boolean), ...(text.trim() ? [{ type: 'text', text }] : [])] : text } });
function send(l: Live | undefined, o: any) { if (l?.proc.stdin?.writable) l.proc.stdin.write(JSON.stringify(o) + '\n'); }

export function cleanEnv() {
  const env: any = { ...process.env };
  // The owner's Claude login is used, never a paid API key.
  for (const k of Object.keys(env)) if (/^CLAUDE(CODE|_CODE)/.test(k) || /^ANTHROPIC_/.test(k) || /^SITEPLAN_/.test(k)) delete env[k];
  return env;
}

function promptFile(c: Chat) {
  const w = wslOf(c.folder), parts: string[] = [];
  if (!ISOLATED && existsSync(LIFEOS_PROMPT)) parts.push(readFileSync(LIFEOS_PROMPT, 'utf8'));
  parts.push(`# Siteplan\nThis chat runs inside Siteplan, a chat app on the owner's PC, not a terminal. The owner sees rendered Markdown and answers permission requests with buttons. Project: ${c.folder === EVERYDAY ? 'Everyday (no project)' : c.project}.` +
    (w ? `\nThis project lives in WSL. Use the Bash tool: Siteplan runs every Bash command inside ${w.distro}, starting in ${w.path} each time, so write plain Linux commands and don't add wsl yourself. The PowerShell tool is off here. File tools take the Windows path ${c.folder}.` : ''));
  if (c.folder !== EVERYDAY) parts.push(forChat(c.project));
  const f = join(RUN, `${c.id}.md`); writeFileSync(f, parts.filter(Boolean).join('\n\n')); return f;
}

const APART = ['--setting-sources', 'project,local', '--strict-mcp-config'];
function start(c: Chat): Live {
  guard(c.folder); // checked again right before anything can load
  const args = ['-p', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose', '--include-partial-messages', '--permission-prompt-tool', 'stdio', '--permission-mode', c.plan ? 'plan' : MODE[asking()], '--model', c.model, '--append-system-prompt-file', promptFile(c)];
  if (c.effort) args.push('--effort', c.effort);
  if (ISOLATED) args.push(...APART);
  if (c.session) args.push('--resume', c.session); else if (c.forkOf) args.push('--resume', c.forkOf, '--fork-session');
  const proc = spawn(CLAUDE, args, { cwd: c.folder, env: cleanEnv(), windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
  const l: Live = { proc, session: c.session, pending: new Map(), original: new Map(), allowed: new Set(), text: '', stopping: false, spoke: false, seen: new Set(), err: '' };
  live.set(c.id, l);
  proc.on('error', e => { l.err = e.message; ended(c.id, l, -1); });
  if (proc.pid) { const pid = proc.pid; patch(c.id, { pid }); execFile('powershell', IDENTIFY(pid), { windowsHide: true }, (_, out) => { if (live.get(c.id) === l) patch(c.id, { pidStarted: String(out || '').trim() || null }); }); }
  let buf = ''; proc.stdout!.setEncoding('utf8'); proc.stderr!.setEncoding('utf8');
  proc.stdout!.on('data', d => { buf += d; let i; while ((i = buf.indexOf('\n')) >= 0) { const s = buf.slice(0, i); buf = buf.slice(i + 1); if (s.trim()) { let o; try { o = JSON.parse(s); } catch { continue; } try { read(c.id, l, o); } catch (e) { console.error('message skipped', o?.type, e); } } } });
  proc.stderr!.on('data', d => { l.err = (l.err + d).slice(-2000); });
  proc.stdin!.on('error', () => {});
  proc.on('close', code => ended(c.id, l, code));
  send(l, { type: 'control_request', request_id: 'init', request: { subtype: 'initialize', hooks: { PreToolUse: [{ matcher: 'Bash|PowerShell', hookCallbackIds: ['shell'] }] } } });
  return l;
}

function ended(id: string, l: Live, code: number | null) {
  if (live.get(id) !== l) return; live.delete(id); clearTimeout(l.idle); expire(id); keep(id, l);
  const c = row(id); if (!c) return;
  if (l.stopping) { if (!c.closed) add(id, 'note', { text: 'You stopped this chat' }); patch(id, { state: c.closed ? 'idle' : 'stopped', pid: null, pidStarted: null }); }
  else if (c.state === 'work' || c.state === 'wait') { add(id, 'error', { text: explain(l.err, code) }); patch(id, { state: 'error', pid: null, pidStarted: null }); }
  else patch(id, { pid: null, pidStarted: null });
  pump();
}
function explain(err: string, code: number | null) {
  if (/log ?in|unauthori[sz]ed|authenticat/i.test(err)) return 'Claude isn’t signed in on this PC. Sign in to Claude Code, then send your message again.';
  if (/No conversation found/i.test(err)) return 'Claude no longer has this conversation saved. Start a new chat to carry on.';
  return `Claude stopped unexpectedly${code ? ` (code ${code})` : ''}. Your chat is saved, so send a message to carry on.${err.trim() ? '\n' + err.trim().split('\n').slice(-3).join('\n') : ''}`;
}

/* ---- reading Claude's messages ---- */
function read(id: string, l: Live, o: any) {
  const sub = !!o.parent_tool_use_id; // work done by a helper agent
  switch (o.type) {
    case 'system':
      if (o.subtype === 'init' && o.session_id && o.session_id !== l.session) { l.session = o.session_id; patch(id, { session: o.session_id }); }
      // Claude can also start or end planning by itself.
      if (o.permissionMode) { const plan = o.permissionMode === 'plan' ? 1 : 0; if (row(id)?.plan !== plan) patch(id, { plan }); }
      if (o.subtype === 'init') { setMeta('claude', o.claude_code_version || getMeta('claude') || ''); if (o.apiKeySource && o.apiKeySource !== 'none') { add(id, 'error', { text: 'This chat was about to use a paid API key, so it was ended.' }); killTree(l.proc.pid!); } }
      return;
    case 'rate_limit_event': { const w = o.rate_limit_info?.unifiedWindows; if (w) { const u = { five: w.five_hour, week: w.seven_day, at: Date.now() }; setMeta('usage', JSON.stringify(u)); emit({ type: 'usage', usage: u }); } return; }
    case 'stream_event':
      if (!sub && o.event?.type === 'content_block_delta' && o.event.delta?.type === 'text_delta') { l.text += o.event.delta.text; emit({ type: 'delta', chat: id, text: o.event.delta.text }); }
      return;
    case 'assistant':
      for (const b of o.message?.content || []) {
        if (b.type === 'text' && !sub && b.text.trim()) { l.text = ''; l.spoke = true; add(id, 'ai', { text: b.text }); }
        if (b.type === 'tool_use' && !l.seen.has(b.id)) { l.seen.add(b.id); if (b.name !== 'AskUserQuestion') { const d = describe(b.name, b.input); add(id, 'do', { ...d, detail: redact(String(d.detail ?? '')), state: 'run', sub }, b.id); } }
      }
      return;
    case 'user':
      for (const b of Array.isArray(o.message?.content) ? o.message.content : []) if (b.type === 'tool_result') {
        const t = typeof b.content === 'string' ? b.content : (b.content || []).map((x: any) => x.text || '').join('\n'), safe = redact(t);
        amend(id, b.tool_use_id, { state: b.is_error ? 'fail' : 'ok', out: safe.length > 6000 ? safe.slice(0, 6000) + '\n… (shortened)' : safe, ...changed(o.tool_use_result) });
        l.original.delete(b.tool_use_id);
      }
      return;
    case 'control_request': return control(id, l, o);
    case 'control_response': if (o.response?.request_id === 'init' && o.response.response?.commands) remember(row(id)!.folder, o.response.response.commands); return;
    case 'control_cancel_request': { const p = [...l.pending.values()].find(p => p.request === o.request_id); if (p) { l.pending.delete(p.ask); finish(p.ask, 'expired'); if (!l.pending.size && row(id)?.state === 'wait') patch(id, { state: 'work' }); } return; }
    case 'result': {
      keep(id, l);
      const stopped = l.stopping; l.stopping = false;
      if (stopped) add(id, 'note', { text: 'You stopped this chat' });
      else if (o.is_error) add(id, 'error', { text: String(o.result || (o.errors || []).join('\n') || 'Claude couldn’t finish that reply.').slice(0, 1500) });
      // Commands such as /usage answer here and nowhere else.
      else if (!l.spoke && typeof o.result === 'string' && o.result.trim()) add(id, 'ai', { text: o.result });
      patch(id, { state: stopped ? 'stopped' : o.is_error ? 'error' : 'idle' });
      l.idle = setTimeout(() => l.proc.stdin?.end(), IDLE_CLOSE);
      pump(); return;
    }
  }
}
/** A reply cut off part-way is kept rather than lost. */
function keep(id: string, l: Live) { if (l.text.trim()) add(id, 'ai', { text: l.text, cut: true }); l.text = ''; }

function control(id: string, l: Live, o: any) {
  const r = o.request, reply = (response: any) => send(l, { type: 'control_response', response: { subtype: 'success', request_id: o.request_id, response } });
  const c = row(id)!, w = wslOf(c.folder);
  if (r.subtype === 'hook_callback') {
    const out = (x: any) => reply({ hookSpecificOutput: { hookEventName: 'PreToolUse', ...x } });
    const cmd = String(r.input.tool_input?.command ?? ''), auto = asking() === 'risky', stop = always(cmd);
    if (!w) return stop ? out({ permissionDecision: 'ask', permissionDecisionReason: 'The owner approves this kind of command' }) : reply({});
    if (r.input.tool_name === 'PowerShell') return out({ permissionDecision: 'deny', permissionDecisionReason: 'This project lives in WSL. Use the Bash tool, which runs inside it.' });
    l.original.set(r.tool_use_id ?? r.input.tool_use_id, cmd);
    // With no decision given here, auto mode's own check reviews the command exactly as it will run.
    return out({ ...(readsOnly(cmd) && trusted(c.folder) ? { permissionDecision: 'allow' } : auto && !stop ? {} : { permissionDecision: 'ask' }), permissionDecisionReason: 'Runs inside WSL', updatedInput: { ...r.input.tool_input, command: wrap(cmd, w) } });
  }
  if (r.subtype !== 'can_use_tool') return send(l, { type: 'control_response', response: { subtype: 'error', request_id: o.request_id, error: 'Not supported by Siteplan' } });

  const { view, remember } = askView(c, l, r, !!w);
  if (remember && l.allowed.has(remember) && trusted(c.folder)) return reply({ behavior: 'allow', updatedInput: r.input });
  const ask = randomUUID();
  l.pending.set(ask, { ask, request: o.request_id, tool: r.tool_name, input: r.input, remember });
  db.query('INSERT INTO asks(id,chat,tool,view,status,at) VALUES(?,?,?,?,?,?)').run(ask, id, r.tool_name, JSON.stringify(view), 'open', Date.now());
  patch(id, { state: 'wait' }); emit({ type: 'asks', asks: asks() });
  pump(); // a chat that waits on the owner frees its place
}

function settle(id: string, p: Pending, a: Answer, label?: string) {
  const l = live.get(id)!; l.pending.delete(p.ask);
  let response: any, said: string;
  const v = JSON.parse((db.query('SELECT view FROM asks WHERE id=?').get(p.ask) as any).view) as AskView;
  if (p.tool === 'AskUserQuestion' && a.decision === 'yes') {
    // Only answers to the questions that were asked go back.
    const answers = Object.fromEntries((p.input.questions || []).map((q: any) => [q.question, String(a.answers?.[q.question] ?? '')]).filter(([, x]: any) => x));
    response = { behavior: 'allow', updatedInput: { ...p.input, answers } }; said = `You chose ${Object.values(answers).map(x => `“${x}”`).join(', ')}`;
  } else if (p.tool === 'ExitPlanMode') {
    // Approving a plan goes back to the owner's own choice of when to ask, never to something looser.
    const yes = a.decision !== 'no', mode = MODE[asking()];
    response = yes ? { behavior: 'allow', updatedInput: p.input, updatedPermissions: [{ type: 'setMode', mode, destination: 'session' }] } : { behavior: 'deny', message: label === 'You replied instead' ? 'The owner replied instead of approving the plan. Read their next message and keep planning.' : a.note || 'The owner wants to keep planning. Change nothing yet; ask what should be different.' };
    said = yes ? 'You approved the plan' : label || 'You asked to keep planning';
    if (yes) patch(id, { plan: 0 });
  } else if (a.decision === 'no') {
    response = { behavior: 'deny', message: label === 'You replied instead' ? 'The owner replied instead of answering. Read their next message.' : a.note ? `The owner did not allow this and said: ${a.note}` : 'The owner did not allow this. Do not try another way to do the same thing; ask what they would like instead.' };
    said = label || `You didn’t allow: ${v.kind === 'pick' ? v.title : short(v.code)}`;
  } else {
    if (a.decision === 'chat' && p.remember) l.allowed.add(p.remember);
    // The exact request that was shown is what runs. Nothing from the page is used.
    response = { behavior: 'allow', updatedInput: p.input }; said = `${a.decision === 'chat' && p.remember ? 'You allowed for this chat' : 'You allowed'}: ${v.kind === 'pick' ? v.title : short(v.code)}`;
  }
  send(l, { type: 'control_response', response: { subtype: 'success', request_id: p.request, response } });
  finish(p.ask, a.decision); add(id, 'note', { text: redact(said) });
}
const short = (s: string) => { const x = s.trim().split('\n')[0]; return x.length > 140 ? x.slice(0, 138) + '…' : x; };
/** The owner sees a request exactly as it is. Once it is answered, only a copy without keys and passwords is kept. */
const tidy = (view: string) => { const v = JSON.parse(view); if (typeof v.code === 'string') v.code = redact(v.code); return JSON.stringify(v); };
function finish(ask: string, status: string) { const a = db.query('SELECT view FROM asks WHERE id=?').get(ask) as any; db.query('UPDATE asks SET status=?, answered=?, view=? WHERE id=?').run(status, Date.now(), a ? tidy(a.view) : '', ask); emit({ type: 'asks', asks: asks() }); }
function expire(id: string) { for (const a of db.query("SELECT id,view FROM asks WHERE chat=? AND status='open'").all(id) as any[]) db.query('UPDATE asks SET view=? WHERE id=?').run(tidy(a.view), a.id); if (db.query("UPDATE asks SET status='expired', answered=? WHERE chat=? AND status='open'").run(Date.now(), id).changes) emit({ type: 'asks', asks: asks() }); }

/* ---- skills and commands ---- */
export type Command = { name: string; about: string; hint: string };
/** Left out: they need a terminal, have their own control in Siteplan, or can't outlive the idle close. All can still be typed. */
const HIDE = /^(__.*|workflow-launch-exec|clear|model|effort|color|focus|heapdump|rename|loop|config|agents|mcp|exit)$/;
const known = new Map<string, { at: number; list: Command[] }>(), asked = new Map<string, Promise<Command[]>>();
function remember(folder: string, raw: any[]) {
  const list = raw.filter(c => c?.name && !HIDE.test(c.name)).map(c => { let s = String(c.description || ''); if (c.descriptionEnding && s.endsWith(c.descriptionEnding)) s = s.slice(0, -c.descriptionEnding.length); s = s.split(/\s*\b(?:USE WHEN|TRIGGER)\b/)[0].replace(/\s+/g, ' ').trim(); return { name: String(c.name), about: s.length > 150 ? s.slice(0, 148).replace(/\s\S*$/, '') + '…' : s, hint: String(c.argumentHint || '') }; });
  known.set(folder, { at: Date.now(), list }); return list;
}
/** What / offers in this folder. Claude Code is started, asked and closed; no message is sent, so no plan use. A folder that isn't trusted yet is never opened. */
export function commands(folder: string): Promise<Command[]> {
  try { if (!trustState(folder).ok) { if (folder === EVERYDAY) return Promise.resolve([]); return commands(EVERYDAY); } } catch { return Promise.resolve([]); }
  const k = known.get(folder); if (k && Date.now() - k.at < 30 * 60_000) return Promise.resolve(k.list);
  const now = asked.get(folder); if (now) return now;
  const p = new Promise<Command[]>(done => {
    const c = spawn(CLAUDE, ['-p', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose', '--no-session-persistence', '--permission-prompt-tool', 'stdio', ...(ISOLATED ? APART : [])], { cwd: folder, env: cleanEnv(), windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] });
    const end = (l: Command[]) => { clearTimeout(t); asked.delete(folder); c.stdin?.end(); done(l); }, t = setTimeout(() => { end(k?.list ?? []); killTree(c.pid!); }, 25_000); let buf = '';
    c.stdout!.setEncoding('utf8'); c.stdin!.on('error', () => {}); c.on('error', () => end(k?.list ?? [])); c.on('close', () => end(known.get(folder)?.list ?? []));
    c.stdout!.on('data', d => { buf += d; let i; while ((i = buf.indexOf('\n')) >= 0) { const s = buf.slice(0, i); buf = buf.slice(i + 1); try { const o = JSON.parse(s); if (o.type === 'control_response' && o.response?.response?.commands) end(remember(folder, o.response.response.commands)); } catch { /* not a message */ } } });
    c.stdin!.write(JSON.stringify({ type: 'control_request', request_id: 'init', request: { subtype: 'initialize' } }) + '\n');
  });
  asked.set(folder, p); return p;
}

/* ---- turning tools into plain words ---- */
const base = (p: string) => String(p || '').split(/[\\/]/).pop() || '';
const EDITS = new Set(['Edit', 'Write', 'MultiEdit', 'NotebookEdit']);
/** Files that change what Claude may do are never covered by "for this chat". */
const TOUCHY = /(^|\/)(\.claude|\.git|\.ssh|\.siteplan|\.husky)(\/|$)|(^|\/)(\.mcp\.json|CLAUDE(\.local)?\.md|\.env[^/]*|\.gitconfig|\.gitattributes|\.gitmodules|\.bashrc|\.zshrc|\.profile)$/i;
/** Where an edit would really land inside the project, or null if that is outside it, protected, or written in a way that could be another name for a protected file. */
export function insideProject(folder: string, file: string): string | null {
  const full = resolve(folder, file), at = (root: string, p: string) => { const r = relative(root, p).split(sep).join('/'); return r && r !== '..' && !r.startsWith('../') && !isAbsolute(r) && !TOUCHY.test(r) ? r : null; };
  // Windows reads "GIT~1", ".git." and ".git::$DATA" as other names for the same thing.
  if (file.split(/[\\/]/).some((s, i) => /~\d|[^.][. ]$|^\.{3,}$/.test(s) || (s.includes(':') && !(i === 0 && /^[a-z]:$/i.test(s))))) return null;
  if (!at(folder, full)) return null;
  try {
    let up = full; for (;;) { try { lstatSync(up); break; } catch { const d = dirname(up); if (d === up) return null; up = d; } }
    // The nearest part that exists, with links followed. A link to nowhere can't be followed, so it is refused.
    return at(realpathSync.native(folder), join(realpathSync.native(up), relative(up, full)));
  } catch { return null; }
}
/** Characters that are invisible or reorder text are spelled out, so a request can't look like something else. */
export const visible = (s: string) => s.replace(/\r\n/g, '\n').replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u00ad\u061c\u115f\u1160\u180e\u200b-\u200f\u2028-\u202e\u2060-\u206f\u3164\ufe00-\ufe0e\ufeff\uffa0]|[\u{e0000}-\u{e007f}]/gu, c => `⟨U+${c.codePointAt(0)!.toString(16).toUpperCase().padStart(4, '0')}⟩`);

function askView(c: Chat, l: Live, r: any, wsl: boolean) { const a = view(c, l, r, wsl); if ('code' in a.view) { a.view.code = visible(a.view.code); a.view.title = visible(a.view.title); a.view.why = visible(a.view.why); } return a; }

function view(c: Chat, l: Live, r: any, wsl: boolean): { view: AskView; remember?: string } {
  const i = r.input || {}, t = r.tool_name as string;
  if (t === 'AskUserQuestion') return { view: { kind: 'pick', title: i.questions?.[0]?.question || 'Claude has a question', questions: (i.questions || []).map((q: any) => ({ question: q.question, header: q.header || '', multi: !!q.multiSelect, options: (q.options || []).map((o: any) => ({ label: o.label, description: o.description || '' })) })) } };
  if (t === 'Bash' || t === 'PowerShell') {
    // The plain command is shown only if it is what will run. If something else rewrote it, the real one is shown.
    const w = wslOf(c.folder), real = String(i.command ?? ''), was = l.original.get(r.tool_use_id), code = was !== undefined && w && wrap(was, w) === real ? was : real;
    const remember = i.run_in_background || always(code) ? undefined : `${t}\0${code}`;
    return { view: { kind: 'run', title: /\bgit\b[^|;&]*\bcommit\b/.test(code) ? 'Commit changes' : /\bgit\b[^|;&]*\bpush\b/.test(code) ? 'Push to the remote' : 'Run a command', code, why: i.description || '', wsl, remember: remember && 'Allow this exact command for this chat' }, remember };
  }
  if (EDITS.has(t)) {
    const file = String(i.file_path || i.notebook_path || ''), rel = insideProject(c.folder, file), inside = !!rel;
    return { view: { kind: 'edit', title: t === 'Write' ? 'Write a file' : 'Edit a file', code: `${inside ? rel : file}\n\n${preview(t, i)}`, why: inside ? '' : 'This file is outside the project, or controls how tools behave.', remember: inside ? 'Allow edits in this project for this chat' : undefined }, remember: inside ? 'edits' : undefined };
  }
  if (t === 'ExitPlanMode') return { view: { kind: 'plan', title: 'Claude has a plan', code: String(i.plan || 'The plan is in the chat above.'), why: '' } };
  // Tools the app doesn't know well are shown with everything they were given.
  const d = describe(t, i), plain = /^(Read|Grep|Glob|WebSearch|WebFetch)$/.test(t) && d.detail;
  return { view: { kind: 'tool', title: d.what, code: plain || JSON.stringify(i, null, 2), why: r.description || '' } };
}
function preview(t: string, i: any) {
  const mark = (s: string, m: string) => String(s ?? '').split('\n').map(x => m + x).join('\n');
  if (t === 'Write') return String(i.content ?? '');
  return (i.edits || [i]).map((e: any) => `${e.replace_all ? 'Everywhere this appears in the file:\n' : ''}${mark(e.old_string, '- ')}\n${mark(e.new_string ?? e.new_source, '+ ')}`).join('\n\n');
}
function describe(name: string, i: any): { tool: string; what: string; detail: string; file?: string; plan?: boolean } {
  const f = i?.file_path || i?.notebook_path, mcp = name.match(/^mcp__(.+?)__(.+)$/), d = (what: string, detail = '') => ({ tool: name, what, detail });
  if (name === 'Read') return { ...d(`Read ${base(f)}`, f), file: f };
  // Claude keeps its plan in a file of its own, which is not a change to the project.
  if (/[\\/]\.claude[\\/]plans[\\/][^\\/]+\.md$/.test(String(f || '')) && name !== 'Read') return { ...d('Worked on the plan', f), plan: true };
  if (name === 'Write') return { ...d(`Wrote ${base(f)}`, f), file: f };
  if (EDITS.has(name)) return { ...d(`Edited ${base(f)}`, f), file: f };
  if (name === 'Bash' || name === 'PowerShell') return d(i?.description || 'Ran a command', String(i?.command ?? ''));
  if (name === 'Grep' || name === 'Glob') return d(`Searched for ${i?.pattern ?? ''}`, i?.path || '');
  if (name === 'Skill') return d(`Used the ${i?.skill ?? ''} skill`);
  if (name === 'Agent' || name === 'Task') return d(`Asked a helper: ${i?.description ?? ''}`, i?.prompt || '');
  if (name === 'WebSearch') return d(`Searched the web for ${i?.query ?? ''}`);
  if (name === 'WebFetch') return d('Read a web page', i?.url || '');
  if (name === 'ToolSearch') return d('Looked up a tool', i?.query || '');
  if (name === 'ExitPlanMode') return d('Finished a plan');
  if (mcp) return d(`Used ${mcp[2].replace(/[_-]/g, ' ')}`, JSON.stringify(i ?? {}, null, 2).slice(0, 2000));
  return d(`Used ${name}`, JSON.stringify(i ?? {}, null, 2).slice(0, 2000));
}
function changed(r: any): { add?: number; del?: number } {
  if (!r || typeof r !== 'object') return {};
  if (Array.isArray(r.structuredPatch) && r.structuredPatch.length) { let a = 0, x = 0; for (const h of r.structuredPatch) for (const s of h.lines || []) { if (s[0] === '+') a++; else if (s[0] === '-') x++; } return { add: a, del: x }; }
  return r.type === 'create' && typeof r.content === 'string' ? { add: r.content.replace(/\n$/, '').split('\n').length, del: 0 } : {};
}

/* ---- processes ---- */
export function killTree(pid: number) { if (!pid) return; if (process.platform === 'win32') spawnSync('taskkill', ['/PID', String(pid), '/T', '/F'], { windowsHide: true }); else try { process.kill(pid, 'SIGKILL'); } catch { /* gone */ } }
const IDENTIFY = (pid: number) => ['-NoProfile', '-NonInteractive', '-Command', `$p=Get-Process -Id ${Number(pid)} -ErrorAction SilentlyContinue; if($p){"$($p.ProcessName)|$($p.StartTime.ToFileTimeUtc())"}`];
/** Name and start time, so a reused process number is never mistaken for ours. */
export function startedAt(pid: number) {
  const r = spawnSync('powershell', IDENTIFY(pid), { windowsHide: true });
  return String(r.stdout || '').trim() || null;
}
/** Once: chats saved before tool output was cleaned get the same treatment. */
function scrub() {
  if (getMeta('scrubbed') === '1') return;
  db.transaction(() => {
    for (const e of db.query("SELECT chat,seq,body FROM entries WHERE kind IN ('do','note')").all() as any[]) { const b = JSON.parse(e.body); for (const k of ['detail', 'out', 'text']) if (typeof b[k] === 'string') b[k] = redact(b[k]); const s = JSON.stringify(b); if (s !== e.body) db.query('UPDATE entries SET body=? WHERE chat=? AND seq=?').run(s, e.chat, e.seq); }
    for (const a of db.query('SELECT id,view FROM asks').all() as any[]) { const s = tidy(a.view); if (s !== a.view) db.query('UPDATE asks SET view=? WHERE id=?').run(s, a.id); }
    setMeta('scrubbed', '1');
  })();
}
/** After a crash or restart: end leftovers, expire old requests, and say what happened. Nothing is replayed. */
export function recover() {
  scrub();
  for (const c of db.query('SELECT * FROM chats WHERE pid IS NOT NULL').all() as any[]) if (c.pidStarted && startedAt(c.pid) === c.pidStarted) killTree(c.pid);
  db.exec('UPDATE chats SET pid=NULL, pidStarted=NULL');
  db.query("UPDATE asks SET status='expired', answered=? WHERE status='open'").run(Date.now());
  for (const c of db.query("SELECT id,state FROM chats WHERE state IN ('work','wait','queued')").all() as any[]) {
    add(c.id, 'note', { text: c.state === 'queued' ? 'Siteplan restarted before this was sent. Send it again to carry on.' : 'Siteplan restarted while Claude was working. Any open request has expired. Send a message to carry on.' });
    patch(c.id, { state: 'cut' });
  }
}
export function shutdown() { for (const l of live.values()) killTree(l.proc.pid!); }
