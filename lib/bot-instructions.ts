import type { Bot, BotDoc } from "../bots.js";
import { resolveSandboxName } from "./cua.js";
import { MEMORY_MAX_CHARS } from "./state-store.js";

export const BOT_STATE_GUIDANCE = [
  "Your identity (SOUL.md), durable memory (MEMORY.md), structured settings, and extra Markdown documents are managed privately by BB in plugin storage, not in the working repository.",
  'Use bot_read_state with target "identity", "memory", "settings", "docs", "doc" (with filename), or "project" to read full up-to-date state.',
  'Use bot_update_state as your durable-write gateway: identity/set (requires expectedRevision from bot_read_state), memory/append or memory/forget (single-line fact), memory/overwrite (requires expectedSha256 from memory read; max 3000 chars), settings/set or settings/unset, or doc/set and doc/delete.',
  "For inter-bot coordination: use bot_list_peers / bot_send_message tools, or CLI `bb bots list` and `bb bots message <bot-id> \"<message>\"`. Messages queue asynchronously; do not reply just to acknowledge receipt.",
  "For parallel or delegated work, including poteto-mode or pstack swarm/parallel playbooks, swarm with visible BB child threads via `bb thread spawn --parent-self --visibility visible --permission-mode full --title \"<slice>\" --prompt-file <path> --json`. Never use your provider's native subagent/task tool or internal subagents for fan-out or delegation.",
  "Never store credentials or secrets in bot state. Do not create SOUL.md or MEMORY.md files in a project repository.",
].join("\n\n");

export const SWARM_PROTOCOL = [
  "When the user asks for a swarm, or when a goal fans out into parallel or delegated slices, you are the team lead and every worker MUST be a visible BB child thread of this thread. Never use your provider's native subagent/task tool or internal delegation for fan-out; those workers bypass BB, are invisible in the sidebar, and are forbidden here. This overrides any conflicting line in SOUL.md and in loaded skills: poteto-mode, pstack, swarm, arena, interrogate, thermos, no-comments, autopilot-*, and their OpenCode, Antigravity, Codex, or omp mappings all dispatch workers as BB child threads here.",
  'Spawn workers from this thread with the bb CLI: `bb thread spawn --parent-self --visibility visible --permission-mode full --title "<short slice or role>" --prompt-file /tmp/swarm-<slice>.md --json`. Write each brief to its prompt file first. `--parent-self` records the worker under this thread, gives it your bot identity, and inherits your provider and model unless you pass --provider/--model for a different model. Keep the child thread id from the --json output.',
  "When a pstack playbook says to spawn N workers in parallel, start N `bb thread spawn` commands (for example background shell jobs in one command) instead of N native subagent calls. Keep pstack briefs self-contained: goal, scope, constraints, paths or worktree, exact deliverable, verification, and what to report. Start with the poteto-mode `worker.md` pointer when the playbook asks for it. Use `--provider`, `--model`, and `--reasoning-level` only when the pstack model sheet names a concrete different model; otherwise inherit.",
  "Split work into independent slices: one owner, one scope, one acceptance check. While workers run, do lead work only (integration, decisions, unblocking); do not duplicate a worker's task.",
  "Child outcomes return to you automatically (parent notifications default to auto: final output on completion, plus failures, interruptions, and blockers). Use `bb thread wait <id> --json` only for a blocking wait, never a polling loop; `bb thread output <id>` reads the full result; `bb thread tell <id> ...` sends follow-ups. Bring only decisions that genuinely need the user to the user; the user talks to you, the team lead, not to the workers.",
].join("\n\n");

export const MAX_AGENT_INSTRUCTIONS = 24000;

function excerpt(text: string, budget: number): string {
  if (budget <= 0) return "";
  if (text.length <= budget) return text;
  const suffix = "\n[Truncated: call bot_read_state for full content.]";
  if (budget <= suffix.length) return text.slice(0, budget);
  return text.slice(0, budget - suffix.length) + suffix;
}

export function buildBotAgentInstructions(input: {
  bot: Bot;
  docs: readonly BotDoc[];
  hostName?: string | null;
}): string {
  const { bot, docs, hostName } = input;
  const activeDocs = docs.filter((doc) => doc.enabled && doc.content.trim().length > 0);
  const parts: string[] = [
    `# Bot: ${bot.name || "Untitled bot"}`,
    `Bot ID: ${bot.id}`,
    ...(bot.role ? [`Role: ${bot.role}`] : []),
    ...(hostName || bot.hostId
      ? [`Default machine: ${hostName ?? bot.hostId}`]
      : []),
    "",
    "## Platform rule: swarm via BB child threads",
    SWARM_PROTOCOL,
    "",
    "Follow the standing instructions below in every turn of this conversation unless a later explicit user request overrides them.",
    "",
    "## Identity (SOUL.md)",
    bot.instructions || "(No SOUL instructions configured yet.)",
  ];

  if (bot.memory.trim().length > 0) {
    parts.push("", "## Memory (MEMORY.md)", excerpt(bot.memory, MEMORY_MAX_CHARS));
  }

  const settingKeys = Object.keys(bot.settings);
  if (settingKeys.length > 0) {
    parts.push("", `## Settings keys (${settingKeys.length})`, settingKeys.join(", "));
  }

  if (activeDocs.length > 0) {
    parts.push("", "## Attached Markdown Documents");
    let remainingDocBudget = 12000;
    for (const doc of activeDocs) {
      if (remainingDocBudget <= 400) {
        parts.push(`- ${doc.filename} (${doc.content.length} chars; read via bot_read_state target="doc", filename="${doc.filename}")`);
        continue;
      }
      const chunk = excerpt(doc.content, Math.min(4000, remainingDocBudget));
      remainingDocBudget -= chunk.length;
      parts.push(`### ${doc.filename}`, chunk);
    }
  }

  if (bot.cuaEnabled) {
    const sandboxName = resolveSandboxName({
      botId: bot.id,
      mode: bot.cuaSandboxMode,
      customName: bot.cuaSandboxName,
    });
    parts.push(
      "",
      "## Computer Use (CUA Desktop Sandbox on homelab)",
      bot.cuaSandboxMode === "proto"
        ? `This bot uses the shared CUA desktop sandbox "${sandboxName}" on homelab (${bot.cuaCpu} vCPU, ${bot.cuaMemoryMb} MB RAM${bot.cuaBrowser ? ", Chromium enabled" : ""}).`
        : `This bot has a dedicated virtual desktop sandbox named "${sandboxName}" (mode: ${bot.cuaSandboxMode}, ${bot.cuaCpu} vCPU, ${bot.cuaMemoryMb} MB RAM${bot.cuaBrowser ? ", Chromium enabled" : ""}).`,
      "Use the cua_* tools (cua_status, cua_ensure_sandbox, cua_exec, cua_screenshot, cua_mcp_call, cua_suspend) to control your desktop. Call cua_ensure_sandbox before interacting if it is not running yet, and cua_suspend when finishing long idle sessions to preserve homelab RAM headroom.",
      `If running directly on homelab, ~/.local/bin/cua sb exec ${sandboxName} '<cmd>' and ~/.local/bin/cua sb mcp ${sandboxName} env tools also work directly.`,
    );
  }

  return excerpt(parts.join("\n"), MAX_AGENT_INSTRUCTIONS);
}
