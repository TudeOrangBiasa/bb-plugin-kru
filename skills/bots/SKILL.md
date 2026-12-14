---
name: bots
description: Operate BB Bots: read and update private bot SOUL/MEMORY/docs, coordinate asynchronously with peer bots, and control homelab CUA desktop sandboxes.
---

# Bots

Each bot has private BB-managed state (SOUL.md, MEMORY.md up to 3,000 chars, settings.json, and extra Markdown documents), an optional default execution machine (default: `homelab`), and optional homelab CUA Computer Use sandboxes.

## Private state tools

- `bot_read_state({ target, filename? })`: read `identity`, `memory`, `settings`, `docs`, `doc`, or `project`.
- `bot_update_state({ target, action, ... })`:
  - `identity/set` (pass `expectedRevision` from read)
  - `memory/append` or `memory/forget` (single-line `fact`)
  - `memory/overwrite` (pass `content` <= 3,000 chars and `expectedSha256` from a fresh memory read)
  - `settings/set` or `settings/unset`
  - `doc/set` or `doc/delete` (for attached `.md` docs)
- Do not write bot state (`SOUL.md`, `MEMORY.md`) into project repositories.

## Inter-bot coordination

- `bot_list_peers()` or `bb bots list [--json]` lists available bots and their IDs, roles, machines, and CUA status.
- `bot_send_message({ bot, message, threadId? })` or `bb bots message <bot-id-or-name> "<message>"` sends an attributed asynchronous message (queues if busy). Do not send acknowledgement-only replies.

## Homelab CUA (Computer Use Agent)

When CUA is enabled on a bot:
- Check headroom first with `cua_status()` or `cua_ensure_sandbox()`. Safety limits enforce max concurrent sandboxes (default 2, with shared `proto` as default bot mode at 2,048 MB per sandbox) and minimum RAM headroom (default 8,192 MB) on `homelab`.
- Use `cua_exec({ command })`, `cua_screenshot()`, and `cua_mcp_call({ action: "list_tools" | "call", toolName, arguments })` to drive desktop apps and Chromium via AT-SPI / browser tools.
- Call `cua_suspend()` when finishing long desktop sessions so homelab RAM stays free for other bots.
- If executing directly on `homelab`, `~/.local/bin/cua sb exec <sandbox> '<cmd>'`, `~/.local/bin/cua sb screenshot <sandbox> -o <file.png>`, and `~/.local/bin/cua sb mcp <sandbox> env tools` also work directly.
