## A crew of assistants with their own memory

Kru adds a bot roster to BB's sidebar with a collapsible crew box in the Home
sidebar. Every bot has a name, role, avatar, provider, model, execution
machine, and its own private state: SOUL instructions, MEMORY, settings, and
attached Markdown documents. Drafts stay private until they are published.

## Private state that stays out of your repository

SOUL.md, MEMORY.md, settings.json, and extra docs are stored in BB plugin
storage and mirrored as private files under the plugin state directory. Bots
read and update them through the bot_read_state and bot_update_state tools, so
persona and memory never leak into project repositories.

## Work together

Bots can list peers and send each other attributed asynchronous messages that
queue while the receiving bot is busy. When work fans out, bots spawn visible
BB child threads for each slice instead of hidden provider subagents.

## Optional desktop control

A bot can be given a remote CUA desktop sandbox on a Linux host, with
configurable concurrency and RAM-headroom limits. Tools cover status, sandbox
startup, shell execution, screenshots, MCP calls, and suspension to release
resources.

## Requirements

BB 0.48.1 or later. Node is only needed for development. A remote Linux host
with the CUA runtime and SSH access is optional and only required for desktop
sandbox bots. See the repository README for the CLI, tool list, settings, and
development workflow.
