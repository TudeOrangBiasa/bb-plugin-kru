# Kru

A crew of persistent assistants inside BB. Every bot has its own role, SOUL,
MEMORY, Markdown docs, model, execution machine, and optional remote desktop
sandbox.

Kru keeps the bot roster in BB's sidebar, gives each bot private state that
survives across threads, lets bots message each other, and gives every bot a
place to launch visible child threads for parallel work.

![Kru home](screenshots/kru-home.png)

![Kru bot editor: Context tab](screenshots/kru-context.png)

## What you get

- **Role-based bots** with a name, role, avatar, provider, model, reasoning
  level, project, default machine, and optional CUA sandbox.
- **Private bot state**: `SOUL.md` instructions, `MEMORY.md` (3,000 character
  cap), `settings.json`, and extra Markdown documents. State is stored in BB
  plugin storage and mirrored as private files (mode `0600`) under the plugin
  state directory. It is never written into a project repository.
- **A crew sidebar**: the collapsible Kru box lives in the Home sidebar above
  the T3-style inbox, can be grouped into sections, and shows drafts and recent
  threads per bot.
- **Bot editor** with Bot, Context, Computer (CUA), and Projects tabs.
- **Agent tools** for self-managed state, peer messaging, and CUA control.
- **Peer coordination**: `bot_list_peers` and `bot_send_message` deliver
  attributed asynchronous messages between bots. Messages queue while a bot is
  busy.
- **Swarm policy**: fan-out and delegated work use visible BB child threads
  (`bb thread spawn --parent-self ...`), not provider-native hidden subagents.
- **Optional CUA desktop sandboxes** on a remote Linux host over SSH, with
  concurrency and RAM-headroom safety limits.
- **Go read core** with a TypeScript fallback for bot row conversion and chat
  sorting.

## Install

```sh
bb plugin install git:https://github.com/TudeOrangBiasa/bb-plugin-kru --yes
```

From a local clone:

```sh
npm ci
npm run build
bb plugin install . --yes
```

Requires BB `>=0.48.1` and Plugin SDK `>=0.6.255`.

## Use it

1. Open **Kru** in the sidebar navigation, or use the **Kru** box in the Home
   sidebar.
2. Click **New bot**, fill in the identity, choose its provider and model, and
   write its SOUL instructions.
3. Add a MEMORY fact or extra Markdown docs from the **Context** tab if the
   bot needs them.
4. Publish the bot. Drafts cannot start a chat until they have a name,
   provider, and model.
5. Start a chat, or assign an existing thread to a bot from the thread actions.

Bot chats are ordinary BB threads: archive, delete, and navigate them like any
other conversation. Deleting a bot keeps its existing chats but removes the
bot identity from them.

### CLI

```sh
bb kru list [--json] [--limit 1-100] [--offset N]
bb kru create --name <name> [--role <role>] [--instructions <text> | --instructions-file <path>] \
  [--memory <text>] [--provider <id>] [--model <model>] [--reasoning <level>] \
  [--project <id|none>] [--host <host-id-or-name|auto>] [--cua <on|off>] [--emoji <emoji>] \
  [--draft] [--json]
bb kru update <bot-id-or-exact-name> [fields...] [--publish] [--json]
bb kru message <bot-id-or-exact-name> <message> [--thread <conversation-id>] [--json]
```

### Agent tools

Kru adds these tools to a bot's threads:

| Tool | Purpose |
| --- | --- |
| `bot_read_state` | Read identity (SOUL), memory, settings, docs, a specific doc, or project links |
| `bot_update_state` | Update SOUL, append/forget/overwrite memory, set/unset settings, set/delete docs |
| `bot_list_peers` | List published bots with IDs, roles, machines, and CUA status |
| `bot_send_message` | Send an attributed asynchronous message to another bot |
| `cua_status` | Read CUA sandbox headroom and status |
| `cua_ensure_sandbox` | Start or create the bot's sandbox within safety limits |
| `cua_exec` | Run a command inside the sandbox |
| `cua_screenshot` | Capture the sandbox desktop |
| `cua_mcp_call` | List or call MCP tools exposed inside the sandbox |
| `cua_suspend` | Stop the sandbox to release RAM |

### Settings

```sh
bb plugin config kru
```

| Key | Default | Meaning |
| --- | --- | --- |
| `defaultMachineName` | `homelab` | Enrolled machine name new bots select by default |
| `goCore` | `true` | Use the bundled Go core for read paths |
| `cuaSshTarget` | `homelab-lan` | SSH alias for a remote CUA host |
| `cuaMaxConcurrent` | `2` | Maximum concurrent CUA sandboxes |
| `cuaMinHeadroomMb` | `8192` | Minimum RAM headroom before starting a sandbox |

## Architecture and tech stack

- **Frontend**: React 19, TypeScript strict, BB Plugin SDK app APIs, Tailwind
  utilities, Radix primitives, Hugeicons.
- **Backend**: TypeScript on the BB Plugin SDK, SQLite via BB plugin storage
  (tables `bots`, `bot_threads`, `bot_sections`, `bot_docs`,
  `bot_detached_threads`), Zod contracts, realtime updates.
- **Host**: optional CUA runner over SSH plus remote host helpers.
- **Go core**: `go/bots-core` is a pure, I/O-free module for `rowToBotBatch` and
  `sortChats`; `lib/gocore.ts` spawns it with bounded stdin/stdout, a timeout,
  and a circuit breaker that falls back to the TypeScript implementation.
- **Tests**: Vitest for server RPC, bot logic, and React component tests.

Key files: `server.ts` (RPC, tools, CLI, storage), `bots.ts` (pure logic),
`contract.ts` (schemas), `app.tsx` + `components/` (UI), `go/bots-core/` (Go
core), `skills/kru/SKILL.md` (agent skill).

## Development

See [docs/SETUP.md](docs/SETUP.md) for the full BB and Instabox setup.

```sh
npm ci
npm run typecheck
npm test
npm run build
sh scripts/build-go.sh
bb plugin install . --yes
bb plugin dev .
```

`bb plugin dev .` rebuilds and reloads on change. Use
`bb plugin logs kru -f` to follow logs.

## Credits and license

Kru is based on
[bb-plugin-bots](https://github.com/prakashchokalingam/bb-plugin-bots) by
Prakash Chokalingam (MIT). This fork adds the T3-style sidebar and inbox,
private SOUL/MEMORY/docs state, sections, peer coordination, child-thread swarm
policy, CUA desktop sandboxes, and the Go read core. See
[CREDITS.md](CREDITS.md).

[MIT](LICENSE)
