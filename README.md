# Siteplan

A local app for one Windows PC that shows every web project and runs Claude Code chats on each one, with that project's history already loaded. It opens in its own window and is only reachable from this PC.

## What it does

- **Today:** tasks, a calendar, recent projects, and a box to ask Claude anything.
- **Projects:** a zoomable map and a list of the projects found in `~/code`, `~/Local Sites` and the WSL home folder. New blank projects can be created on Windows or in WSL.
- **Chats:** live replies, approvals with buttons, up to three chats working at once, image paste, model and effort choice, plan mode, and a `/` menu of skills and commands.
- **Past sessions:** searchable copies of old Claude Code sessions, filed by project, with keys and passwords removed.

## Stack

Bun, TypeScript, React, Vite and SQLite. Chats run through the installed Claude Code on its existing sign-in. API key variables are removed before it starts.

## Run it

Needs Windows, [Bun](https://bun.sh) and a signed-in Claude Code. WSL is optional.

```bash
cd app
bun install
bun run build
bun start.ts
```

`app/shortcut.ps1` puts a shortcut on the desktop. After changing anything in `app/web`, run `bun run build`. After changing anything in `app/server`, restart the server; that interrupts open chats, which can then be continued.

## Tests

```bash
cd app
bun run check       # types
bun run test        # no Claude use, but one test needs WSL
bun run test:live   # real Claude chats, so it uses the plan
```

Tests use their own data folder and port.

## Data

Everything the app stores is in `~/.siteplan`: the database, daily backups, images and the project list. None of it is in this repo.

## Layout

| Folder | Contents |
|---|---|
| `app/server` | Server, chat engine, project scan, history import |
| `app/web` | Screens |
| `app/test` | Tests |

## Deploying

There is nothing to deploy. Siteplan runs commands and reads files on the PC it is installed on, so it must not be hosted online.

## Credits and licences

Fonts: Figtree, Source Serif 4 and DM Mono, through Fontsource, under the SIL Open Font License. The code is shared for reading; no licence is granted.
