---
name: kru
description: "Operate Kru (BB bots): read and update private bot SOUL/MEMORY/docs, coordinate asynchronously with peer bots, swarm via BB child threads, and control homelab CUA desktop sandboxes."
---

# Kru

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

- `bot_list_peers()` or `bb kru list [--json]` lists available bots and their IDs, roles, machines, and CUA status.
- `bot_send_message({ bot, message, threadId? })` or `bb kru message <bot-id-or-name> "<message>"` sends an attributed asynchronous message (queues if busy). Do not send acknowledgement-only replies.

## Swarm and delegation: BB child threads only

- Never use a provider-native subagent/task tool or internal subagents for fan-out or delegation.
- This also overrides poteto-mode and pstack mappings, including OpenCode's `subagent` tool mapping. When a playbook or the `swarm` skill says to spawn Agent/subagent workers, spawn BB child threads instead, one per worker. Start the N spawn commands together for a parallel batch.
- Every worker is a visible BB child thread spawned from the current thread:

  ```sh
  bb thread spawn --parent-self --visibility visible --permission-mode full \
    --title "<short slice title>" \
    --prompt-file /tmp/swarm-<slice>.md --json
  ```

- Write each slice brief first: one owner, one scope, one acceptance check, constraints, paths, deliverable, verification.
- `--parent-self` keeps the worker under this thread, gives it the same bot identity, and inherits the parent's provider/model unless `--provider`/`--model` is passed.
- Keep the child thread ID from `--json`. Completion/failure/blocker outcomes return automatically; `bb thread wait <id> --json` is for blocking waits only, `bb thread output <id>` reads full output, and `bb thread tell <id> ...` sends follow-ups. Do not poll in a loop.
- The parent is the team lead: do integration and decisions; escalate only decisions that genuinely need the user.

## Homelab CUA (Computer Use Agent)

When CUA is enabled on a bot:
- Check headroom first with `cua_status()` or `cua_ensure_sandbox()`. Safety limits enforce max concurrent sandboxes (default 2, with shared `proto` as default bot mode at 2,048 MB per sandbox) and minimum RAM headroom (default 8,192 MB) on `homelab`.
- Use `cua_exec({ command })`, `cua_screenshot()`, and `cua_mcp_call({ action: "list_tools" | "call", toolName, arguments })` to drive desktop apps and Chromium via AT-SPI / browser tools.
- Call `cua_suspend()` when finishing long desktop sessions so homelab RAM stays free for other bots.
- If executing directly on `homelab`, `~/.local/bin/cua sb exec <sandbox> '<cmd>'`, `~/.local/bin/cua sb screenshot <sandbox> -o <file.png>`, and `~/.local/bin/cua sb mcp <sandbox> env tools` also work directly.
