@echo off
cd /d "%~dp0app"
if not exist dist\index.html call bun run build
bun start.ts %*
