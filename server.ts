// bb-plugin-bots — backend entry.
import { randomUUID } from "node:crypto";
import { dirname, isAbsolute, join, posix } from "node:path";
import type {
  BbPluginApi,
  PluginAgentConfigurationContext,
} from "@get-bb/plugin-sdk";
import { z } from "zod";
import {
  clampInstructions,
  draftBlockers,
  MAX_INSTRUCTIONS,
  MAX_NAME,
  MAX_ROLE,
  newBotId,
  pickEmoji,
  randomAvatar,
  rowToBot,
  sortChats,
  type Bot,
  type BotDoc,
  type ChatSortable,
  type BotRow,
  type BotSection,
} from "./bots.js";
import { rpcContract, type BotPatch } from "./contract.js";
import {
  BOT_STATE_GUIDANCE,
  buildBotAgentInstructions,
} from "./lib/bot-instructions.js";
import { registerBotMentions } from "./lib/bot-mentions.js";
import {
  registerBotsCli,
  sendBotCoordinationMessage,
} from "./lib/bots-cli.js";
import {
  createCuaClient,
  createHomelabRunner,
  DEFAULT_CUA_CPU,
  DEFAULT_CUA_MAX_CONCURRENT,
  DEFAULT_CUA_MEMORY_MB,
  DEFAULT_CUA_MIN_HEADROOM_MB,
  DEFAULT_CUA_SANDBOX_MODE,
  resolveSandboxName,
  type CuaClient,
} from "./lib/cua.js";
import { rowToBotBatch, sortChatsGoCore } from "./lib/gocore.js";
import {
  createThreadLifecycle,
  THREAD_LIFECYCLE_MIGRATION,
} from "./lib/thread-lifecycle-store.js";
import {
  DOC_MAX_CHARS,
  isMemoryFilename,
  isSettingsFilename,
  isSoulFilename,
  MEMORY_MAX_CHARS,
  memoryFacts,
  mirrorBotFiles,
  mutateMemory,
  mutateSettings,
  sanitizeDocFilename,
  SETTINGS_MAX_CHARS,
  sha256,
  validateMemory,
} from "./lib/state-store.js";

export { rpcContract, AvatarSchema } from "./contract.js";

interface BotDocRow {
  id: string;
  bot_id: string;
  filename: string;
  content: string;
  enabled: number;
  updated_at: number;
}

interface BotSectionRow {
  id: string;
  name: string;
  sort_order: number;
}

function rowToDoc(row: BotDocRow): BotDoc {
  return {
    id: row.id,
    botId: row.bot_id,
    filename: row.filename,
    content: row.content,
    enabled: Boolean(row.enabled),
    updatedAt: row.updated_at,
  };
}

export interface PluginDeps {
  cuaClient?: CuaClient;
}

export default async function plugin(bb: BbPluginApi, deps?: PluginDeps) {
  const settingsHandle = bb.settings.define({
    cuaMaxConcurrent: {
      type: "number",
      label: "Max concurrent CUA sandboxes on homelab",
      description:
        "Safety cap to keep at most 2 active sandboxes on homelab (default: 2).",
      default: DEFAULT_CUA_MAX_CONCURRENT,
    },
    cuaMinHeadroomMb: {
      type: "number",
      label: "Minimum homelab RAM headroom (MB)",
      description:
        "Refuse starting or creating new CUA sandboxes below this available RAM (default: 8192 MB).",
      default: DEFAULT_CUA_MIN_HEADROOM_MB,
    },
    cuaSshTarget: {
      type: "string",
      label: "Homelab SSH host alias for remote CUA control",
      description:
        "SSH alias used when BB server runs on Mac instead of homelab.",
      default: "homelab-lan",
    },
    defaultMachineName: {
      type: "string",
      label: "Default execution machine name",
      description:
        "New bots automatically select the enrolled machine matching this name (default: homelab).",
      default: "homelab",
    },
    goCore: {
      type: "boolean",
      label: "Use the bundled Go core for bot row conversion and chat sorting",
      default: true,
    },
  });

  let liveSettings = await settingsHandle.get().catch(() => ({
    cuaMaxConcurrent: DEFAULT_CUA_MAX_CONCURRENT,
    cuaMinHeadroomMb: DEFAULT_CUA_MIN_HEADROOM_MB,
    cuaSshTarget: "homelab-lan",
    defaultMachineName: "homelab",
    goCore: true,
  }));
  settingsHandle.onChange((next) => {
    liveSettings = next;
  });

  /**
   * One Go-core fallback warning per plugin load, never per call. The
   * shim circuit breaker (`lib/gocore.ts`) also stops spawning after
   * the first failure; the TypeScript twins in `bots.ts` then serve
   * every read until reload.
   */
  let goCoreWarned = false;
  function warnGoCoreOnce(cause: unknown): void {
    if (goCoreWarned) return;
    goCoreWarned = true;
    bb.log.warn(
      `bots go core unavailable, using the TypeScript core: ${
        cause instanceof Error ? cause.message : String(cause)
      }`,
    );
  }

  function goCoreEnabled(): boolean {
    return liveSettings.goCore !== false;
  }

  async function rowsToBotsWithFallback(rows: BotRow[]): Promise<Bot[]> {
    if (goCoreEnabled()) {
      try {
        return await rowToBotBatch(rows);
      } catch (cause) {
        warnGoCoreOnce(cause);
      }
    }
    return rows.map((row) => rowToBot(row));
  }

  async function sortChatsWithFallback<T extends ChatSortable>(
    chats: readonly T[],
  ): Promise<T[]> {
    if (goCoreEnabled()) {
      try {
        return await sortChatsGoCore(chats);
      } catch (cause) {
        warnGoCoreOnce(cause);
      }
    }
    return sortChats(chats);
  }

  const cua =
    deps?.cuaClient ??
    createCuaClient(
      createHomelabRunner(liveSettings.cuaSshTarget || "homelab-lan"),
      () => ({
        maxConcurrentSandboxes: Math.max(
          1,
          Math.min(8, Math.round(liveSettings.cuaMaxConcurrent || DEFAULT_CUA_MAX_CONCURRENT)),
        ),
        minHeadroomMb: Math.max(
          1024,
          Math.round(liveSettings.cuaMinHeadroomMb || DEFAULT_CUA_MIN_HEADROOM_MB),
        ),
        sshTarget: liveSettings.cuaSshTarget || "homelab-lan",
      }),
    );

  const db = bb.storage.database();
  // Indices 0..4 MUST stay byte-for-byte identical to upstream v1.4.0 so
  // existing plugin databases pass _bb_migrations hash checks.
  bb.storage.migrate(db, [
    `CREATE TABLE IF NOT EXISTS bots (
       id              TEXT PRIMARY KEY,
       name            TEXT NOT NULL,
       emoji           TEXT NOT NULL,
       instructions    TEXT NOT NULL,
       provider_id     TEXT NOT NULL,
       model           TEXT NOT NULL,
       reasoning_level TEXT,
       project_id      TEXT,
       created_at      INTEGER NOT NULL,
       updated_at      INTEGER NOT NULL
     )`,
    `CREATE TABLE IF NOT EXISTS bot_threads (
       thread_id  TEXT PRIMARY KEY,
       bot_id     TEXT NOT NULL,
       created_at INTEGER NOT NULL
     )`,
    `CREATE INDEX IF NOT EXISTS bot_threads_bot_id ON bot_threads(bot_id)`,
    // The DEFAULT backfills every existing row as published, so there's no
    // separate backfill statement or code path.
    `ALTER TABLE bots ADD COLUMN status TEXT NOT NULL DEFAULT 'published'`,
    `ALTER TABLE bots ADD COLUMN avatar_json TEXT`,
    `ALTER TABLE bots ADD COLUMN role TEXT NOT NULL DEFAULT ''`,
    `ALTER TABLE bots ADD COLUMN host_id TEXT`,
    `ALTER TABLE bots ADD COLUMN section_id TEXT`,
    `ALTER TABLE bots ADD COLUMN sort_order INTEGER NOT NULL DEFAULT 0`,
    `ALTER TABLE bots ADD COLUMN memory TEXT NOT NULL DEFAULT ''`,
    `ALTER TABLE bots ADD COLUMN settings_json TEXT NOT NULL DEFAULT '{}'`,
    `ALTER TABLE bots ADD COLUMN launch_preset_json TEXT`,
    `ALTER TABLE bots ADD COLUMN cua_enabled INTEGER NOT NULL DEFAULT 0`,
    `ALTER TABLE bots ADD COLUMN cua_sandbox_mode TEXT NOT NULL DEFAULT 'dedicated'`,
    `ALTER TABLE bots ADD COLUMN cua_sandbox_name TEXT`,
    `ALTER TABLE bots ADD COLUMN cua_cpu INTEGER NOT NULL DEFAULT 2`,
    `ALTER TABLE bots ADD COLUMN cua_memory_mb INTEGER NOT NULL DEFAULT 2048`,
    `ALTER TABLE bots ADD COLUMN cua_browser INTEGER NOT NULL DEFAULT 0`,
    `CREATE TABLE IF NOT EXISTS bot_sections (
       id         TEXT PRIMARY KEY,
       name       TEXT NOT NULL,
       sort_order INTEGER NOT NULL DEFAULT 0
     )`,
    `CREATE TABLE IF NOT EXISTS bot_docs (
       id         TEXT PRIMARY KEY,
       bot_id     TEXT NOT NULL,
       filename   TEXT NOT NULL,
       content    TEXT NOT NULL,
       enabled    INTEGER NOT NULL DEFAULT 1,
       updated_at INTEGER NOT NULL,
       UNIQUE(bot_id, filename)
     )`,
    `CREATE INDEX IF NOT EXISTS bot_docs_bot_id ON bot_docs(bot_id)`,
    `CREATE TABLE IF NOT EXISTS bot_detached_threads (
       thread_id  TEXT PRIMARY KEY,
       updated_at INTEGER NOT NULL
     )`,
    THREAD_LIFECYCLE_MIGRATION,
  ]);

  const threadLifecycle = createThreadLifecycle(bb, db);

  const stateRootDir =
    typeof db.name === "string" && isAbsolute(db.name)
      ? join(dirname(db.name), "state")
      : null;

  const botsById = new Map<string, Bot>();
  const botIdByThreadId = new Map<string, string>();
  const detachedThreadIds = new Set<string>();
  const docsByBotId = new Map<string, BotDoc[]>();
  const sectionsById = new Map<string, BotSection>();
  const hostNameCache = new Map<string, string>();

  const botRows = db
    .prepare("SELECT * FROM bots ORDER BY sort_order ASC, updated_at DESC")
    .all() as BotRow[];
  const convertedBots =
    botRows.length === 0 ? [] : await rowsToBotsWithFallback(botRows);
  for (const [index, row] of botRows.entries()) {
    botsById.set(row.id, convertedBots[index]!);
  }
  for (const row of db
    .prepare("SELECT thread_id, bot_id FROM bot_threads")
    .all() as { thread_id: string; bot_id: string }[]) {
    botIdByThreadId.set(row.thread_id, row.bot_id);
  }
  for (const row of db
    .prepare("SELECT thread_id FROM bot_detached_threads")
    .all() as { thread_id: string }[]) {
    detachedThreadIds.add(row.thread_id);
  }
  for (const row of db
    .prepare("SELECT * FROM bot_docs ORDER BY filename ASC")
    .all() as BotDocRow[]) {
    const doc = rowToDoc(row);
    const list = docsByBotId.get(doc.botId) ?? [];
    list.push(doc);
    docsByBotId.set(doc.botId, list);
  }
  for (const row of db
    .prepare("SELECT id, name, sort_order FROM bot_sections ORDER BY sort_order ASC")
    .all() as BotSectionRow[]) {
    sectionsById.set(row.id, {
      id: row.id,
      name: row.name,
      sortOrder: row.sort_order,
    });
  }

  bb.log.info(
    `loaded ${botsById.size} bots, ${sectionsById.size} sections, ${botIdByThreadId.size} threads`,
  );

  function readBot(botId: string): Bot {
    const bot = botsById.get(botId);
    if (bot === undefined) throw new Error(`Unknown bot: ${botId}`);
    return bot;
  }

  function docsFor(botId: string): BotDoc[] {
    return docsByBotId.get(botId) ?? [];
  }

  function orderedBots(): Bot[] {
    return [...botsById.values()].sort(
      (a, b) => a.sortOrder - b.sortOrder || b.updatedAt - a.updatedAt,
    );
  }

  function orderedSections(): BotSection[] {
    return [...sectionsById.values()].sort((a, b) => a.sortOrder - b.sortOrder);
  }

  function mirrorBot(botId: string): void {
    const bot = botsById.get(botId);
    if (!bot) return;
    mirrorBotFiles({
      stateRootDir,
      botId,
      soul: bot.instructions,
      memory: bot.memory,
      settings: bot.settings,
      docs: docsFor(botId).map((doc) => ({
        filename: doc.filename,
        content: doc.content,
      })),
    });
  }

  function announce() {
    bb.realtime.publish("bots", { changedAt: Date.now() });
  }

  /**
   * Fetch the bot's own conversations by ID instead of scanning the newest
   * 200 threads in the whole workspace. As history grows, old bot chats would
   * otherwise vanish from the Bots box and leak into the Inbox as "unowned".
   */
  async function listOwnedThreads(
    threadIds: readonly string[],
    archived: boolean,
  ) {
    if (threadIds.length === 0) return [];
    const pages = await Promise.all(
      Array.from({ length: Math.ceil(threadIds.length / 200) }, (_, index) => {
        const chunk = threadIds.slice(index * 200, index * 200 + 200);
        return bb.sdk.threads.list({
          limit: chunk.length,
          archived,
          threadIds: chunk,
        });
      }),
    );
    return pages.flat();
  }

  async function listHostsSafe() {
    try {
      const hosts = await bb.sdk.hosts.list();
      for (const host of hosts) hostNameCache.set(host.id, host.name);
      return hosts;
    } catch {
      return [];
    }
  }

  function pickDefaultHostId(
    hosts: Awaited<ReturnType<typeof listHostsSafe>>,
  ): string | null {
    if (hosts.length === 0) return null;
    const preferred = (liveSettings.defaultMachineName || "homelab")
      .trim()
      .toLowerCase();
    const byName = hosts.find((h) => h.name.toLowerCase() === preferred);
    if (byName) return byName.id;
    return hosts.find((h) => h.status === "connected")?.id ?? hosts[0]?.id ?? null;
  }

  // Warm host name cache asynchronously so synchronous configure() can display machine name.
  void listHostsSafe();

  function ownerSync(context: {
    id: string;
    parentThreadId?: string | null;
    sourceThreadId?: string | null;
  }): string | null {
    const explicit = botIdByThreadId.get(context.id);
    if (explicit !== undefined) return explicit;
    if (detachedThreadIds.has(context.id)) return null;
    const inherited =
      (context.parentThreadId && botIdByThreadId.get(context.parentThreadId)) ||
      (context.sourceThreadId && botIdByThreadId.get(context.sourceThreadId));
    return inherited || null;
  }

  async function resolveOwnerAsync(threadId: string): Promise<string | null> {
    const seen = new Set<string>();
    let current: string | null = threadId;
    while (current && !seen.has(current)) {
      seen.add(current);
      const explicit = botIdByThreadId.get(current);
      if (explicit !== undefined) return explicit;
      if (detachedThreadIds.has(current)) return null;
      try {
        const thread = await bb.sdk.threads.get({ threadId: current });
        current = thread.parentThreadId ?? thread.sourceThreadId;
      } catch {
        return null;
      }
    }
    return null;
  }

  const STATE_AND_PEER_TOOLS = [
    "bot_read_state",
    "bot_update_state",
    "bot_list_peers",
    "bot_send_message",
  ];
  const CUA_TOOLS = [
    "cua_status",
    "cua_ensure_sandbox",
    "cua_exec",
    "cua_screenshot",
    "cua_mcp_call",
    "cua_suspend",
  ];

  function buildAgentConfiguration(
    bot: Bot,
    hostName?: string | null,
  ) {
    return {
      tools: [
        ...STATE_AND_PEER_TOOLS,
        ...(bot.cuaEnabled ? CUA_TOOLS : []),
      ],
      skills: ["bots"],
      instructions: buildBotAgentInstructions({
        bot,
        docs: docsFor(bot.id),
        hostName: hostName ?? (bot.hostId ? hostNameCache.get(bot.hostId) : null),
      }),
    };
  }

  bb.agents.configure((ctx: PluginAgentConfigurationContext) => {
    const botId = ownerSync(ctx.thread);
    if (!botId) return { tools: [], skills: [] };
    const bot = botsById.get(botId);
    if (!bot) return { tools: [], skills: [] };
    return buildAgentConfiguration(bot, ctx.host?.name ?? null);
  });

  function persistBotFields(bot: Bot): void {
    db.prepare(
      `UPDATE bots
          SET name = ?, role = ?, emoji = ?, instructions = ?, memory = ?,
              settings_json = ?, provider_id = ?, model = ?, reasoning_level = ?,
              project_id = ?, host_id = ?, section_id = ?, sort_order = ?,
              launch_preset_json = ?, cua_enabled = ?, cua_sandbox_mode = ?,
              cua_sandbox_name = ?, cua_cpu = ?, cua_memory_mb = ?, cua_browser = ?,
              status = ?, updated_at = ?, avatar_json = ?
        WHERE id = ?`,
    ).run(
      bot.name,
      bot.role,
      bot.emoji,
      bot.instructions,
      bot.memory,
      JSON.stringify(bot.settings),
      bot.providerId,
      bot.model,
      bot.reasoningLevel,
      bot.projectId,
      bot.hostId,
      bot.sectionId,
      bot.sortOrder,
      bot.launchPreset ? JSON.stringify(bot.launchPreset) : null,
      bot.cuaEnabled ? 1 : 0,
      bot.cuaSandboxMode,
      bot.cuaSandboxName,
      bot.cuaCpu,
      bot.cuaMemoryMb,
      bot.cuaBrowser ? 1 : 0,
      bot.status,
      bot.updatedAt,
      bot.avatar ? JSON.stringify(bot.avatar) : null,
      bot.id,
    );
    botsById.set(bot.id, bot);
    mirrorBot(bot.id);
    announce();
  }

  function upsertBotDoc(input: {
    botId: string;
    filename: string;
    content: string;
    enabled?: boolean;
  }): BotDoc {
    readBot(input.botId);
    const filename = sanitizeDocFilename(input.filename);
    if (input.content.length > DOC_MAX_CHARS) {
      throw new Error(`${filename} exceeds ${DOC_MAX_CHARS} characters`);
    }
    const existingList = docsFor(input.botId);
    const existing = existingList.find(
      (doc) => doc.filename.toLowerCase() === filename.toLowerCase(),
    );
    const now = Date.now();
    if (existing) {
      const updated: BotDoc = {
        ...existing,
        filename,
        content: input.content,
        enabled: input.enabled ?? existing.enabled,
        updatedAt: now,
      };
      db.prepare(
        "UPDATE bot_docs SET filename = ?, content = ?, enabled = ?, updated_at = ? WHERE id = ?",
      ).run(
        updated.filename,
        updated.content,
        updated.enabled ? 1 : 0,
        updated.updatedAt,
        updated.id,
      );
      docsByBotId.set(
        input.botId,
        existingList.map((doc) => (doc.id === updated.id ? updated : doc)),
      );
      mirrorBot(input.botId);
      announce();
      return updated;
    }
    if (existingList.length >= 30) {
      throw new Error("A bot can have at most 30 attached markdown documents");
    }
    const created: BotDoc = {
      id: `doc_${randomUUID().replaceAll("-", "").slice(0, 14)}`,
      botId: input.botId,
      filename,
      content: input.content,
      enabled: input.enabled ?? true,
      updatedAt: now,
    };
    db.prepare(
      "INSERT INTO bot_docs (id, bot_id, filename, content, enabled, updated_at) VALUES (?, ?, ?, ?, ?, ?)",
    ).run(
      created.id,
      created.botId,
      created.filename,
      created.content,
      created.enabled ? 1 : 0,
      created.updatedAt,
    );
    docsByBotId.set(input.botId, [...existingList, created]);
    mirrorBot(input.botId);
    announce();
    return created;
  }

  function applyImportedFiles(
    botId: string,
    mode: "replace" | "append",
    files: ReadonlyArray<{ filename: string; content: string }>,
  ) {
    let bot = readBot(botId);
    const imported: Array<{
      filename: string;
      target: "soul" | "memory" | "settings" | "doc";
    }> = [];
    const warnings: string[] = [];

    for (const raw of files) {
      const filename = sanitizeDocFilename(raw.filename);
      const content = raw.content;

      if (isSoulFilename(filename)) {
        const combined =
          mode === "append" && bot.instructions.trim()
            ? `${bot.instructions}\n\n${content}`
            : content;
        if (combined.length > MAX_INSTRUCTIONS) {
          warnings.push(
            `${filename} truncated to ${MAX_INSTRUCTIONS} characters for SOUL instructions.`,
          );
        }
        bot = {
          ...bot,
          instructions: clampInstructions(combined),
          updatedAt: Date.now(),
        };
        persistBotFields(bot);
        imported.push({ filename, target: "soul" });
        continue;
      }

      if (isMemoryFilename(filename)) {
        const combined =
          mode === "append" && bot.memory.trim()
            ? `${bot.memory.trimEnd()}\n${content}`
            : content;
        const clamped = combined.slice(0, MEMORY_MAX_CHARS);
        if (combined.length > MEMORY_MAX_CHARS) {
          warnings.push(
            `${filename} exceeded ${MEMORY_MAX_CHARS} characters and was truncated.`,
          );
        }
        bot = {
          ...bot,
          memory: clamped,
          updatedAt: Date.now(),
        };
        persistBotFields(bot);
        imported.push({ filename, target: "memory" });
        continue;
      }

      if (isSettingsFilename(filename)) {
        const parsed = JSON.parse(content) as unknown;
        if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
          throw new Error(`${filename} must contain a JSON object`);
        }
        const nextSettings =
          mode === "append"
            ? { ...bot.settings, ...(parsed as Record<string, unknown>) }
            : (parsed as Record<string, unknown>);
        if (`${JSON.stringify(nextSettings, null, 2)}\n`.length > SETTINGS_MAX_CHARS) {
          throw new Error(`${filename} exceeds ${SETTINGS_MAX_CHARS} characters`);
        }
        bot = {
          ...bot,
          settings: nextSettings,
          updatedAt: Date.now(),
        };
        persistBotFields(bot);
        imported.push({ filename, target: "settings" });
        continue;
      }

      const existing = docsFor(botId).find(
        (doc) => doc.filename.toLowerCase() === filename.toLowerCase(),
      );
      const nextContent =
        mode === "append" && existing?.content.trim()
          ? `${existing.content.trimEnd()}\n\n${content}`.slice(0, DOC_MAX_CHARS)
          : content.slice(0, DOC_MAX_CHARS);
      if (content.length > DOC_MAX_CHARS) {
        warnings.push(`${filename} truncated to ${DOC_MAX_CHARS} characters.`);
      }
      upsertBotDoc({ botId, filename, content: nextContent, enabled: true });
      imported.push({ filename, target: "doc" });
    }

    return { imported, warnings };
  }

  async function findBotTargetThreadId(botId: string): Promise<string | null> {
    const mine = new Set(
      (
        db
          .prepare("SELECT thread_id FROM bot_threads WHERE bot_id = ?")
          .all(botId) as { thread_id: string }[]
      ).map((r) => r.thread_id),
    );
    if (mine.size === 0) return null;
    const threads = await bb.sdk.threads.list({
      archived: false,
      includeHidden: true,
      limit: 200,
    });
    const owned = threads
      .filter((t) => mine.has(t.id) && !t.archivedAt && !t.deletedAt)
      .sort((a, b) => b.updatedAt - a.updatedAt);
    return owned[0]?.id ?? null;
  }

  // Register agent tools for private state, peer coordination, and CUA.
  bb.agents.registerTool({
    name: "bot_read_state",
    description:
      "Read this bot's identity (SOUL), memory (MEMORY.md), settings, attached markdown docs, or project links.",
    instructions: BOT_STATE_GUIDANCE,
    parameters: z.object({
      target: z.enum(["identity", "memory", "settings", "docs", "doc", "project"]),
      filename: z.string().optional(),
    }),
    execute: async (input, ctx) => {
      const botId = await resolveOwnerAsync(ctx.threadId);
      if (!botId) throw new Error("This conversation is not assigned to a bot");
      const bot = readBot(botId);
      if (input.target === "identity") {
        return JSON.stringify({
          botId: bot.id,
          revision: bot.updatedAt,
          name: bot.name,
          role: bot.role,
          soul: bot.instructions,
          hostId: bot.hostId,
          cuaEnabled: bot.cuaEnabled,
        });
      }
      if (input.target === "memory") {
        return JSON.stringify({
          botId: bot.id,
          content: bot.memory,
          sha256: sha256(bot.memory),
          facts: memoryFacts(bot.memory),
          characters: bot.memory.length,
          maxCharacters: MEMORY_MAX_CHARS,
        });
      }
      if (input.target === "settings") {
        return JSON.stringify({
          botId: bot.id,
          values: bot.settings,
          sha256: sha256(JSON.stringify(bot.settings)),
        });
      }
      if (input.target === "docs") {
        return JSON.stringify({
          botId: bot.id,
          docs: docsFor(bot.id).map((doc) => ({
            filename: doc.filename,
            enabled: doc.enabled,
            characters: doc.content.length,
            updatedAt: doc.updatedAt,
          })),
        });
      }
      if (input.target === "doc") {
        if (!input.filename) throw new Error("Supply filename when target is doc");
        const name = sanitizeDocFilename(input.filename);
        const doc = docsFor(bot.id).find(
          (entry) => entry.filename.toLowerCase() === name.toLowerCase(),
        );
        if (!doc) throw new Error(`Document not found: ${name}`);
        return JSON.stringify(doc);
      }
      const projects = await bb.sdk.projects.list({ includePersonal: true });
      return JSON.stringify({
        botId: bot.id,
        defaultProjectId: bot.projectId,
        currentProjectId: ctx.projectId,
        projects: projects
          .filter((p) => p.kind === "standard")
          .map((p) => ({ id: p.id, name: p.name })),
      });
    },
  });

  bb.agents.registerTool({
    name: "bot_update_state",
    description:
      "Durably update this bot's SOUL identity, MEMORY.md (append/forget/overwrite), settings, or attached markdown documents.",
    parameters: z.object({
      target: z.enum(["identity", "memory", "settings", "doc"]),
      action: z.enum(["set", "overwrite", "append", "forget", "unset", "delete"]),
      expectedRevision: z.number().int().nonnegative().nullish(),
      expectedSha256: z.string().nullish(),
      name: z.string().max(MAX_NAME).nullish(),
      role: z.string().max(MAX_ROLE).nullish(),
      soul: z.string().max(MAX_INSTRUCTIONS).nullish(),
      fact: z.string().max(2000).nullish(),
      content: z.string().max(DOC_MAX_CHARS).nullish(),
      values: z.record(z.string(), z.unknown()).nullish(),
      keys: z.array(z.string()).nullish(),
      filename: z.string().max(120).nullish(),
      enabled: z.boolean().nullish(),
    }),
    execute: async (input, ctx) => {
      const botId = await resolveOwnerAsync(ctx.threadId);
      if (!botId) throw new Error("This conversation is not assigned to a bot");
      const bot = readBot(botId);

      if (input.target === "identity" && input.action === "set") {
        if (
          input.expectedRevision !== undefined &&
          input.expectedRevision !== null &&
          input.expectedRevision !== bot.updatedAt
        ) {
          throw new Error("Identity changed; read identity again before updating.");
        }
        const next: Bot = {
          ...bot,
          ...(input.name ? { name: input.name.trim() } : {}),
          ...(input.role !== undefined && input.role !== null
            ? { role: input.role.trim() }
            : {}),
          ...(input.soul !== undefined && input.soul !== null
            ? { instructions: clampInstructions(input.soul) }
            : {}),
          updatedAt: Date.now(),
        };
        persistBotFields(next);
        return JSON.stringify({ ok: true, revision: next.updatedAt });
      }

      if (input.target === "memory") {
        let nextMemory = bot.memory;
        if (input.action === "overwrite") {
          const content = validateMemory(input.content ?? "");
          if (
            input.expectedSha256 &&
            sha256(bot.memory) !== input.expectedSha256
          ) {
            throw new Error(
              "MEMORY.md changed since your read; call bot_read_state({target:'memory'}) again.",
            );
          }
          nextMemory = content;
        } else if (input.action === "append" || input.action === "forget") {
          nextMemory = mutateMemory(
            bot.memory,
            input.action,
            input.fact ?? "",
          );
        } else {
          throw new Error("Unsupported memory action");
        }
        const next: Bot = { ...bot, memory: nextMemory, updatedAt: Date.now() };
        persistBotFields(next);
        return JSON.stringify({
          ok: true,
          sha256: sha256(next.memory),
          characters: next.memory.length,
          maxCharacters: MEMORY_MAX_CHARS,
        });
      }

      if (input.target === "settings") {
        if (input.action !== "set" && input.action !== "unset") {
          throw new Error("Settings support set or unset");
        }
        const nextSettings = mutateSettings(bot.settings, input.action, {
          values: input.values ?? undefined,
          keys: input.keys ?? undefined,
        });
        const next: Bot = {
          ...bot,
          settings: nextSettings,
          updatedAt: Date.now(),
        };
        persistBotFields(next);
        return JSON.stringify({ ok: true, values: next.settings });
      }

      if (input.target === "doc") {
        if (!input.filename) throw new Error("Supply filename");
        const filename = sanitizeDocFilename(input.filename);
        if (input.action === "delete") {
          const existing = docsFor(bot.id).find(
            (doc) => doc.filename.toLowerCase() === filename.toLowerCase(),
          );
          if (!existing) return JSON.stringify({ ok: true, deleted: false });
          db.prepare("DELETE FROM bot_docs WHERE id = ?").run(existing.id);
          docsByBotId.set(
            bot.id,
            docsFor(bot.id).filter((doc) => doc.id !== existing.id),
          );
          mirrorBot(bot.id);
          announce();
          return JSON.stringify({ ok: true, deleted: true });
        }
        if (input.action === "set") {
          const doc = upsertBotDoc({
            botId: bot.id,
            filename,
            content: input.content ?? "",
            enabled: input.enabled ?? true,
          });
          return JSON.stringify({ ok: true, doc });
        }
      }
      throw new Error("Unsupported target/action combination");
    },
  });

  bb.agents.registerTool({
    name: "bot_list_peers",
    description:
      "List other published bots available for inter-bot coordination, including their IDs, roles, machines, and CUA status.",
    parameters: z.object({}),
    execute: async (_input, ctx) => {
      const selfBotId = await resolveOwnerAsync(ctx.threadId);
      const peers = orderedBots()
        .filter((b) => b.status === "published")
        .map((b) => ({
          id: b.id,
          name: b.name,
          role: b.role,
          hostId: b.hostId,
          cuaEnabled: b.cuaEnabled,
          isSelf: b.id === selfBotId,
        }));
      return JSON.stringify({ peers });
    },
  });

  bb.agents.registerTool({
    name: "bot_send_message",
    description:
      "Send an asynchronous coordination message to another bot's active conversation (queues if busy).",
    parameters: z.object({
      bot: z.string().min(1).describe("Target bot ID or exact bot name."),
      message: z.string().min(1).max(12000),
      threadId: z.string().optional(),
    }),
    execute: async (input, ctx) => {
      const receipt = await sendBotCoordinationMessage({
        bb,
        bots: orderedBots(),
        selector: input.bot,
        message: input.message,
        targetThreadId: input.threadId,
        senderThreadId: ctx.threadId,
        findTargetThreadId: findBotTargetThreadId,
        resolveOwner: (tid) => ownerSync({ id: tid }),
      });
      return JSON.stringify(receipt);
    },
  });

  async function requireCuaBotForThread(threadId: string) {
    const botId = await resolveOwnerAsync(threadId);
    if (!botId) throw new Error("This conversation is not assigned to a bot");
    const bot = readBot(botId);
    if (!bot.cuaEnabled) {
      throw new Error("CUA Computer Use is not enabled for this bot");
    }
    const sandboxName = resolveSandboxName({
      botId: bot.id,
      mode: bot.cuaSandboxMode,
      customName: bot.cuaSandboxName,
    });
    return { bot, sandboxName };
  }

  bb.agents.registerTool({
    name: "cua_status",
    description:
      "Check homelab CUA compute headroom (RAM, running sandbox count vs limit) and this bot's sandbox state.",
    parameters: z.object({}),
    execute: async (_input, ctx) => {
      const { sandboxName } = await requireCuaBotForThread(ctx.threadId);
      const compute = await cua.status();
      const sandbox = compute.sandboxes.find((s) => s.name === sandboxName) ?? null;
      return JSON.stringify({ sandboxName, sandbox, compute });
    },
  });

  bb.agents.registerTool({
    name: "cua_ensure_sandbox",
    description:
      "Create or resume this bot's CUA desktop sandbox on homelab, enforcing host RAM headroom and concurrent sandbox limits.",
    parameters: z.object({}),
    execute: async (_input, ctx) => {
      const { bot, sandboxName } = await requireCuaBotForThread(ctx.threadId);
      const res = await cua.ensureSandbox({
        name: sandboxName,
        cpu: bot.cuaCpu,
        memoryMb: bot.cuaMemoryMb,
        browser: bot.cuaBrowser,
      });
      return JSON.stringify(res);
    },
  });

  bb.agents.registerTool({
    name: "cua_exec",
    description:
      "Run a shell command inside this bot's CUA desktop sandbox (DISPLAY=:1).",
    parameters: z.object({
      command: z.string().min(1).max(4000),
      timeoutSec: z.number().int().min(5).max(180).optional(),
    }),
    execute: async (input, ctx) => {
      const { sandboxName } = await requireCuaBotForThread(ctx.threadId);
      const res = await cua.execInSandbox(
        sandboxName,
        input.command,
        input.timeoutSec,
      );
      return JSON.stringify(res);
    },
  });

  bb.agents.registerTool({
    name: "cua_screenshot",
    description:
      "Capture a PNG screenshot of this bot's CUA desktop screen on homelab.",
    parameters: z.object({}),
    execute: async (_input, ctx) => {
      const { sandboxName } = await requireCuaBotForThread(ctx.threadId);
      const shot = await cua.screenshot(sandboxName);
      return {
        content: [
          { type: "text", text: `Captured screenshot from sandbox ${sandboxName}.` },
          { type: "image", data: shot.base64, mimeType: shot.mimeType },
        ],
      };
    },
  });

  bb.agents.registerTool({
    name: "cua_mcp_call",
    description:
      "List or call desktop accessibility/browser/GUI MCP driver tools (click, type_text, get_window_state, list_windows, launch_app, browser_*, etc.) on this bot's CUA sandbox.",
    parameters: z.object({
      action: z.enum(["list_tools", "call"]),
      toolName: z.string().optional(),
      arguments: z.record(z.string(), z.unknown()).optional(),
    }),
    execute: async (input, ctx) => {
      const { sandboxName } = await requireCuaBotForThread(ctx.threadId);
      if (input.action === "list_tools") {
        return await cua.mcpTools(sandboxName);
      }
      if (!input.toolName) throw new Error("Supply toolName when action is call");
      return await cua.mcpCall(
        sandboxName,
        input.toolName,
        input.arguments ?? {},
      );
    },
  });

  bb.agents.registerTool({
    name: "cua_suspend",
    description:
      "Suspend this bot's CUA sandbox to free homelab RAM headroom while preserving its state.",
    parameters: z.object({}),
    execute: async (_input, ctx) => {
      const { sandboxName } = await requireCuaBotForThread(ctx.threadId);
      const compute = await cua.suspendSandbox(sandboxName);
      return JSON.stringify({ suspended: sandboxName, compute });
    },
  });

  const createBotHandler = async () => {
      const now = Date.now();
      const hosts = await listHostsSafe();
      const defaultHostId = pickDefaultHostId(hosts);
      const bot: Bot = {
        id: newBotId(),
        name: "",
        role: "",
        emoji: pickEmoji(),
        avatar: randomAvatar(),
        instructions: "",
        memory: "",
        settings: {},
        providerId: "",
        model: "",
        reasoningLevel: null,
        projectId: null,
        hostId: defaultHostId,
        sectionId: null,
        sortOrder: botsById.size,
        launchPreset: null,
        cuaEnabled: false,
        cuaSandboxMode: DEFAULT_CUA_SANDBOX_MODE,
        cuaSandboxName: null,
        cuaCpu: DEFAULT_CUA_CPU,
        cuaMemoryMb: DEFAULT_CUA_MEMORY_MB,
        cuaBrowser: false,
        status: "draft",
        createdAt: now,
        updatedAt: now,
      };
      db.prepare(
        `INSERT INTO bots (
           id, name, role, emoji, instructions, memory, settings_json,
           provider_id, model, reasoning_level, project_id, host_id,
           section_id, sort_order, launch_preset_json,
           cua_enabled, cua_sandbox_mode, cua_sandbox_name, cua_cpu, cua_memory_mb, cua_browser,
           status, created_at, updated_at, avatar_json
         )
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        bot.id,
        bot.name,
        bot.role,
        bot.emoji,
        bot.instructions,
        bot.memory,
        JSON.stringify(bot.settings),
        bot.providerId,
        bot.model,
        bot.reasoningLevel,
        bot.projectId,
        bot.hostId,
        bot.sectionId,
        bot.sortOrder,
        null,
        0,
        bot.cuaSandboxMode,
        bot.cuaSandboxName,
        bot.cuaCpu,
        bot.cuaMemoryMb,
        0,
        bot.status,
        bot.createdAt,
        bot.updatedAt,
        JSON.stringify(bot.avatar),
      );
      botsById.set(bot.id, bot);
      mirrorBot(bot.id);
      announce();
      return { botId: bot.id };
  };

  const saveBotHandler = async ({ botId, patch }: { botId: string; patch: BotPatch }) => {
      const existing = readBot(botId);
      if (patch.hostId !== undefined && patch.hostId !== null) {
        const hosts = await listHostsSafe();
        if (hosts.length > 0 && !hosts.some((h) => h.id === patch.hostId)) {
          throw new Error("Selected execution machine is not enrolled");
        }
      }
      if (
        patch.sectionId !== undefined &&
        patch.sectionId !== null &&
        !sectionsById.has(patch.sectionId)
      ) {
        throw new Error("Section no longer exists");
      }

      const bot: Bot = {
        ...existing,
        ...(patch.name !== undefined ? { name: patch.name.trim() } : {}),
        ...(patch.role !== undefined ? { role: patch.role.trim() } : {}),
        ...(patch.emoji !== undefined ? { emoji: patch.emoji } : {}),
        ...(patch.avatar !== undefined ? { avatar: patch.avatar } : {}),
        ...(patch.instructions !== undefined
          ? { instructions: clampInstructions(patch.instructions) }
          : {}),
        ...(patch.memory !== undefined
          ? { memory: validateMemory(patch.memory) }
          : {}),
        ...(patch.settings !== undefined ? { settings: patch.settings } : {}),
        ...(patch.providerId !== undefined
          ? { providerId: patch.providerId }
          : {}),
        ...(patch.model !== undefined ? { model: patch.model } : {}),
        ...(patch.reasoningLevel !== undefined
          ? { reasoningLevel: patch.reasoningLevel }
          : {}),
        ...(patch.projectId !== undefined ? { projectId: patch.projectId } : {}),
        ...(patch.hostId !== undefined ? { hostId: patch.hostId } : {}),
        ...(patch.sectionId !== undefined ? { sectionId: patch.sectionId } : {}),
        ...(patch.launchPreset !== undefined
          ? { launchPreset: patch.launchPreset }
          : {}),
        ...(patch.cuaEnabled !== undefined
          ? { cuaEnabled: patch.cuaEnabled }
          : {}),
        ...(patch.cuaSandboxMode !== undefined
          ? { cuaSandboxMode: patch.cuaSandboxMode }
          : {}),
        ...(patch.cuaSandboxName !== undefined
          ? { cuaSandboxName: patch.cuaSandboxName }
          : {}),
        ...(patch.cuaCpu !== undefined ? { cuaCpu: patch.cuaCpu } : {}),
        ...(patch.cuaMemoryMb !== undefined
          ? { cuaMemoryMb: patch.cuaMemoryMb }
          : {}),
        ...(patch.cuaBrowser !== undefined
          ? { cuaBrowser: patch.cuaBrowser }
          : {}),
        updatedAt: Date.now(),
      };
      persistBotFields(bot);
      return { ok: true };
  };

  const publishBotHandler = ({ botId }: { botId: string }) => {
      const existing = readBot(botId);
      if (existing.status === "published") return { ok: true };
      const blockers = draftBlockers(existing);
      if (blockers.length > 0) {
        throw new Error(`Missing: ${blockers.join(", ")}`);
      }
      const bot: Bot = {
        ...existing,
        status: "published",
        updatedAt: Date.now(),
      };
      db.prepare("UPDATE bots SET status = ?, updated_at = ? WHERE id = ?").run(
        bot.status,
        bot.updatedAt,
        bot.id,
      );
      botsById.set(bot.id, bot);
      announce();
      return { ok: true };
    };



  registerBotsCli({
    bb,
    listBots: orderedBots,
    listHosts: listHostsSafe,
    createBot: createBotHandler,
    saveBot: saveBotHandler,
    publishBot: publishBotHandler,
    resolveOwner: (threadId) => ownerSync({ id: threadId }),
    findTargetThreadId: findBotTargetThreadId,
  });

  registerBotMentions(
    bb,
    orderedBots,
    (botId) => botsById.get(botId),
  );

  bb.rpc.register(rpcContract, {
    listBots: () => ({
      bots: orderedBots(),
      sections: orderedSections(),
    }),

    getBot: ({ botId }) => ({
      bot: botsById.get(botId) ?? null,
      docs: docsFor(botId),
    }),

    createBot: createBotHandler,
    saveBot: saveBotHandler,
    publishBot: publishBotHandler,
    deleteBot: ({ botId }) => {
      db.prepare("DELETE FROM bot_threads WHERE bot_id = ?").run(botId);
      db.prepare("DELETE FROM bot_docs WHERE bot_id = ?").run(botId);
      db.prepare("DELETE FROM bots WHERE id = ?").run(botId);
      botsById.delete(botId);
      docsByBotId.delete(botId);
      for (const [threadId, mapped] of botIdByThreadId) {
        if (mapped === botId) botIdByThreadId.delete(threadId);
      }
      announce();
      return { ok: true };
    },

    listChats: async ({ botId }) => {
      const mineIds = (
        db
          .prepare("SELECT thread_id FROM bot_threads WHERE bot_id = ?")
          .all(botId) as { thread_id: string }[]
      ).map((row) => row.thread_id);
      const mine = new Set(mineIds);
      if (mine.size === 0) return { chats: [], archivedChats: [] };
      const [activeThreads, archivedThreads] = await Promise.all([
        listOwnedThreads(mineIds, false),
        listOwnedThreads(mineIds, true),
      ]);
      const toChat = (thread: (typeof activeThreads)[number]) => ({
        threadId: thread.id,
        title: thread.title ?? thread.titleFallback,
        status: thread.status,
        updatedAt: thread.updatedAt,
        pinnedAt: thread.pinnedAt,
        archivedAt: thread.archivedAt,
      });
      return {
        chats: await sortChatsWithFallback(
          activeThreads.filter((thread) => mine.has(thread.id)).map(toChat),
        ),
        archivedChats: archivedThreads
          .filter((thread) => mine.has(thread.id))
          .map(toChat)
          .sort((a, b) => b.updatedAt - a.updatedAt),
      };
    },

    listRail: async () => {
      const chatsByBotId = new Map<
        string,
        { threadId: string; title: string | null; status: string; updatedAt: number }[]
      >();
      const threads = await listOwnedThreads(
        [...botIdByThreadId.keys()],
        false,
      );
      for (const thread of threads) {
        const botId = botIdByThreadId.get(thread.id);
        if (botId === undefined) continue;
        const chats = chatsByBotId.get(botId) ?? [];
        chats.push({
          threadId: thread.id,
          title: thread.title ?? thread.titleFallback,
          status: thread.status,
          updatedAt: thread.updatedAt,
        });
        chatsByBotId.set(botId, chats);
      }
      const hosts = await listHostsSafe();
      const bots = orderedBots().map((bot) => {
        const chats = (chatsByBotId.get(bot.id) ?? []).sort(
          (a, b) => b.updatedAt - a.updatedAt,
        );
        const newestChatAt = chats[0]?.updatedAt ?? 0;
        return {
          ...bot,
          docsCount: docsFor(bot.id).length,
          chats,
          lastActivityAt: Math.max(bot.updatedAt, newestChatAt),
        };
      });
      return {
        bots,
        sections: orderedSections(),
        hosts: hosts.map((host) => ({
          id: host.id,
          name: host.name,
          connected: host.status === "connected",
          osFamily: host.os?.family ?? "unknown",
        })),
      };
    },

    startChat: async ({ botId, request }) => {
      const bot = readBot(botId);
      if (bot.status === "draft") {
        throw new Error("Publish this bot before starting a chat");
      }
      const thread = await bb.sdk.threads.spawn(
        request as Parameters<typeof bb.sdk.threads.spawn>[0],
      );
      db.prepare(
        "INSERT OR REPLACE INTO bot_threads (thread_id, bot_id, created_at) VALUES (?, ?, ?)",
      ).run(thread.id, bot.id, Date.now());
      db.prepare("DELETE FROM bot_detached_threads WHERE thread_id = ?").run(
        thread.id,
      );
      detachedThreadIds.delete(thread.id);
      botIdByThreadId.set(thread.id, bot.id);
      bb.log.info(`started chat ${thread.id} for bot ${bot.id}`);
      announce();
      return { threadId: thread.id };
    },

    unarchiveChat: async ({ threadId }) => {
      if (botIdByThreadId.get(threadId) === undefined) {
        throw new Error(`Unknown chat: ${threadId}`);
      }
      await bb.sdk.threads.unarchive({ threadId });
      announce();
      return { ok: true };
    },

    listOptions: async () => {
      const [providers, projects, allProjects, hosts] = await Promise.all([
        bb.sdk.providers.list(),
        bb.sdk.projects.list(),
        bb.sdk.projects.list({ includePersonal: true }),
        listHostsSafe(),
      ]);
      const personal = allProjects.find(
        (project) => project.kind === "personal",
      );
      return {
        providers: providers.map((provider) => ({
          id: provider.id,
          displayName: provider.displayName,
          available: provider.available,
        })),
        projects: projects.map((project) => ({
          id: project.id,
          name: project.name,
        })),
        personalProjectId: personal?.id ?? null,
        hosts: hosts.map((host) => ({
          id: host.id,
          name: host.name,
          connected: host.status === "connected",
          osFamily: host.os?.family ?? "unknown",
        })),
        defaultHostId: pickDefaultHostId(hosts),
        sections: orderedSections(),
      };
    },

    listModels: async ({ providerId }) => {
      const options = await bb.sdk.providers.models({ providerId });
      return {
        models: options.models.map((model) => ({
          id: model.id,
          displayName: model.displayName,
          description: model.description,
          isDefault: model.isDefault,
          defaultReasoningEffort: model.defaultReasoningEffort,
          reasoningEfforts: model.supportedReasoningEfforts.map(
            (effort) => effort.reasoningEffort,
          ),
        })),
      };
    },

    createSection: ({ name }) => {
      const section: BotSection = {
        id: `sec_${randomUUID().replaceAll("-", "").slice(0, 12)}`,
        name: name.trim(),
        sortOrder: sectionsById.size,
      };
      db.prepare(
        "INSERT INTO bot_sections (id, name, sort_order) VALUES (?, ?, ?)",
      ).run(section.id, section.name, section.sortOrder);
      sectionsById.set(section.id, section);
      announce();
      return section;
    },

    renameSection: ({ sectionId, name }) => {
      const existing = sectionsById.get(sectionId);
      if (!existing) throw new Error("Section not found");
      const updated: BotSection = { ...existing, name: name.trim() };
      db.prepare("UPDATE bot_sections SET name = ? WHERE id = ?").run(
        updated.name,
        updated.id,
      );
      sectionsById.set(updated.id, updated);
      announce();
      return updated;
    },

    deleteSection: ({ sectionId }) => {
      if (!sectionsById.has(sectionId)) throw new Error("Section not found");
      db.prepare("UPDATE bots SET section_id = NULL WHERE section_id = ?").run(
        sectionId,
      );
      db.prepare("DELETE FROM bot_sections WHERE id = ?").run(sectionId);
      sectionsById.delete(sectionId);
      for (const [id, bot] of botsById) {
        if (bot.sectionId === sectionId) {
          botsById.set(id, { ...bot, sectionId: null });
        }
      }
      announce();
      return { ok: true };
    },

    reorderBots: ({ placements }) => {
      const stmt = db.prepare(
        "UPDATE bots SET section_id = ?, sort_order = ?, updated_at = ? WHERE id = ?",
      );
      const now = Date.now();
      for (let idx = 0; idx < placements.length; idx++) {
        const entry = placements[idx]!;
        const bot = botsById.get(entry.botId);
        if (!bot) continue;
        if (entry.sectionId !== null && !sectionsById.has(entry.sectionId)) {
          throw new Error("Section not found");
        }
        stmt.run(entry.sectionId, idx, now, bot.id);
        botsById.set(bot.id, {
          ...bot,
          sectionId: entry.sectionId,
          sortOrder: idx,
          updatedAt: now,
        });
      }
      announce();
      return { ok: true };
    },

    saveDoc: ({ botId, filename, content, enabled }) => {
      const doc = upsertBotDoc({ botId, filename, content, enabled });
      return { doc };
    },

    toggleDoc: ({ botId, docId, enabled }) => {
      readBot(botId);
      const list = docsFor(botId);
      const existing = list.find((d) => d.id === docId);
      if (!existing) throw new Error("Document not found");
      const updated: BotDoc = { ...existing, enabled, updatedAt: Date.now() };
      db.prepare(
        "UPDATE bot_docs SET enabled = ?, updated_at = ? WHERE id = ?",
      ).run(enabled ? 1 : 0, updated.updatedAt, docId);
      docsByBotId.set(
        botId,
        list.map((d) => (d.id === docId ? updated : d)),
      );
      announce();
      return { ok: true };
    },

    deleteDoc: ({ botId, docId }) => {
      readBot(botId);
      db.prepare("DELETE FROM bot_docs WHERE id = ? AND bot_id = ?").run(
        docId,
        botId,
      );
      docsByBotId.set(
        botId,
        docsFor(botId).filter((d) => d.id !== docId),
      );
      mirrorBot(botId);
      announce();
      return { ok: true };
    },

    importMarkdownFiles: ({ botId, mode, files }) => {
      return applyImportedFiles(botId, mode, files);
    },

    browseMachinePath: async ({ hostId, path }) => {
      const hosts = await listHostsSafe();
      const host = hosts.find((h) => h.id === hostId);
      if (!host) throw new Error("Choose an enrolled execution machine");
      if (host.status !== "connected") {
        throw new Error(`Machine "${host.name}" is currently offline`);
      }
      const trimmed = path?.trim();
      let resolvedPath: string | undefined;
      if (trimmed && (trimmed === "~" || trimmed.startsWith("~/"))) {
        const home = (await bb.sdk.hosts.directory({ hostId })).directory;
        const rest = trimmed === "~" ? "" : trimmed.slice(2);
        resolvedPath = rest ? posix.join(home, rest) : home;
      } else if (trimmed) {
        resolvedPath = trimmed;
      }
      const listing = await bb.sdk.hosts.directory({
        hostId,
        ...(resolvedPath ? { path: resolvedPath } : {}),
      });
      return {
        directory: listing.directory,
        parent: listing.parent,
        entries: listing.entries
          .map((entry) => ({
            name: entry.name,
            path: entry.path,
            kind: entry.kind,
          }))
          .sort((a, b) =>
            a.kind === b.kind
              ? a.name.localeCompare(b.name)
              : a.kind === "directory"
                ? -1
                : 1,
          )
          .slice(0, 200),
      };
    },

    importFromMachine: async ({ botId, hostId, path, mode }) => {
      readBot(botId);
      const hosts = await listHostsSafe();
      const host = hosts.find((h) => h.id === hostId);
      if (!host || host.status !== "connected") {
        throw new Error("Target machine must be connected to import files");
      }
      let targetPath = path.trim();
      if (targetPath === "~" || targetPath.startsWith("~/")) {
        const home = (await bb.sdk.hosts.directory({ hostId })).directory;
        const rest = targetPath === "~" ? "" : targetPath.slice(2);
        targetPath = rest ? posix.join(home, rest) : home;
      }

      const filesToImport: Array<{ filename: string; content: string }> = [];
      let isDirectory = false;
      try {
        const listing = await bb.sdk.hosts.directory({
          hostId,
          path: targetPath,
        });
        isDirectory = true;
        const candidates = listing.entries
          .filter(
            (entry) =>
              entry.kind === "file" &&
              /\.(md|markdown|txt)$/i.test(entry.name) ||
              entry.name.toLowerCase() === "settings.json",
          )
          .slice(0, 20);
        if (candidates.length === 0) {
          throw new Error(
            `No .md, .txt, or settings.json files found in ${listing.directory}`,
          );
        }
        for (const entry of candidates) {
          const read = await bb.sdk.files.read({
            hostId,
            path: entry.path,
            rootPath: listing.directory,
          });
          const content =
            read.contentEncoding === "utf8"
              ? read.content
              : Buffer.from(read.content, "base64").toString("utf8");
          filesToImport.push({ filename: entry.name, content });
        }
      } catch (err) {
        if (isDirectory) throw err;
        // Not a directory: read as a single file.
        const read = await bb.sdk.files.read({
          hostId,
          path: targetPath,
          rootPath: posix.dirname(targetPath),
        });
        const content =
          read.contentEncoding === "utf8"
            ? read.content
            : Buffer.from(read.content, "base64").toString("utf8");
        filesToImport.push({
          filename: posix.basename(targetPath),
          content,
        });
      }

      return applyImportedFiles(botId, mode, filesToImport);
    },

    listAssignableThreads: async ({ botId }) => {
      readBot(botId);
      const [threads, projects, hosts] = await Promise.all([
        bb.sdk.threads.list({ archived: false, limit: 150 }),
        bb.sdk.projects.list({ includePersonal: true }),
        listHostsSafe(),
      ]);
      const projectNames = new Map(projects.map((p) => [p.id, p.name]));
      const hostNames = new Map(hosts.map((h) => [h.id, h.name]));
      return {
        threads: threads
          .filter((t) => !t.archivedAt && !t.deletedAt)
          .sort((a, b) => b.updatedAt - a.updatedAt)
          .map((t) => {
            const currentBotId = ownerSync({
              id: t.id,
              parentThreadId: t.parentThreadId,
              sourceThreadId: t.sourceThreadId,
            });
            const currentBot = currentBotId ? botsById.get(currentBotId) : null;
            return {
              threadId: t.id,
              title: t.title ?? t.titleFallback ?? "Untitled conversation",
              projectName: projectNames.get(t.projectId) ?? "Project",
              hostName: t.environmentHostId
                ? (hostNames.get(t.environmentHostId) ?? t.environmentHostId)
                : null,
              currentBotId,
              currentBotName: currentBot ? currentBot.name || "Untitled bot" : null,
              updatedAt: t.updatedAt,
            };
          }),
      };
    },

    assignThread: ({ threadId, botId }) => {
      if (botId === null) {
        db.prepare("DELETE FROM bot_threads WHERE thread_id = ?").run(threadId);
        db.prepare(
          "INSERT OR REPLACE INTO bot_detached_threads (thread_id, updated_at) VALUES (?, ?)",
        ).run(threadId, Date.now());
        botIdByThreadId.delete(threadId);
        detachedThreadIds.add(threadId);
      } else {
        readBot(botId);
        db.prepare(
          "INSERT OR REPLACE INTO bot_threads (thread_id, bot_id, created_at) VALUES (?, ?, ?)",
        ).run(threadId, botId, Date.now());
        db.prepare("DELETE FROM bot_detached_threads WHERE thread_id = ?").run(
          threadId,
        );
        detachedThreadIds.delete(threadId);
        botIdByThreadId.set(threadId, botId);
      }
      announce();
      return { ok: true };
    },

    threadBot: async ({ threadId }) => {
      const botId = await resolveOwnerAsync(threadId);
      return {
        botId,
        explicit: Boolean(botId) && botIdByThreadId.get(threadId) === botId,
        detached: detachedThreadIds.has(threadId),
        bots: orderedBots().map((bot) => ({
          id: bot.id,
          name: bot.name || "Untitled bot",
          role: bot.role,
          emoji: bot.emoji,
          avatar: bot.avatar,
        })),
      };
    },

    threadBotPrompt: async ({ threadId }) => {
      const botId = await resolveOwnerAsync(threadId);
      const bot = botId ? botsById.get(botId) : undefined;
      if (!bot) {
        return {
          botId: null,
          tools: [],
          skills: [],
          instructions: null,
          guidance: null,
        };
      }
      const config = buildAgentConfiguration(bot);
      return {
        botId: bot.id,
        tools: config.tools,
        skills: config.skills,
        instructions: config.instructions,
        guidance: BOT_STATE_GUIDANCE,
      };
    },

    cuaStatus: async ({ botId }) => {
      const compute = await cua.status();
      if (!botId) {
        return { compute, botSandboxName: null, botSandbox: null };
      }
      const bot = readBot(botId);
      const botSandboxName = resolveSandboxName({
        botId: bot.id,
        mode: bot.cuaSandboxMode,
        customName: bot.cuaSandboxName,
      });
      const botSandbox =
        compute.sandboxes.find((s) => s.name === botSandboxName) ?? null;
      return { compute, botSandboxName, botSandbox };
    },

    cuaEnsureSandbox: async ({ botId }) => {
      const bot = readBot(botId);
      const sandboxName = resolveSandboxName({
        botId: bot.id,
        mode: bot.cuaSandboxMode,
        customName: bot.cuaSandboxName,
      });
      const res = await cua.ensureSandbox({
        name: sandboxName,
        cpu: bot.cuaCpu,
        memoryMb: bot.cuaMemoryMb,
        browser: bot.cuaBrowser,
      });
      return {
        ok: res.ok,
        message: res.message,
        compute: res.compute,
        botSandboxName: sandboxName,
        botSandbox: res.sandbox,
      };
    },

    cuaSuspendSandbox: async ({ botId }) => {
      const bot = readBot(botId);
      const sandboxName = resolveSandboxName({
        botId: bot.id,
        mode: bot.cuaSandboxMode,
        customName: bot.cuaSandboxName,
      });
      const compute = await cua.suspendSandbox(sandboxName);
      return { ok: true, compute };
    },

    cuaDeleteSandbox: async ({ botId }) => {
      const bot = readBot(botId);
      const sandboxName = resolveSandboxName({
        botId: bot.id,
        mode: bot.cuaSandboxMode,
        customName: bot.cuaSandboxName,
      });
      const compute = await cua.deleteSandbox(sandboxName);
      return { ok: true, compute };
    },

    cuaScreenshot: async ({ botId }) => {
      const bot = readBot(botId);
      const sandboxName = resolveSandboxName({
        botId: bot.id,
        mode: bot.cuaSandboxMode,
        customName: bot.cuaSandboxName,
      });
      const shot = await cua.screenshot(sandboxName);
      return {
        dataUrl: `data:${shot.mimeType};base64,${shot.base64}`,
        sandboxName,
      };
    },

    cuaExec: async ({ botId, command }) => {
      const bot = readBot(botId);
      const sandboxName = resolveSandboxName({
        botId: bot.id,
        mode: bot.cuaSandboxMode,
        customName: bot.cuaSandboxName,
      });
      return await cua.execInSandbox(sandboxName, command, 60);
    },

    ...threadLifecycle,
  });

  bb.events.on("thread.deleted", ({ thread }) => {
    const hadBinding = botIdByThreadId.delete(thread.id);
    const hadDetach = detachedThreadIds.delete(thread.id);
    if (!hadBinding && !hadDetach) return;
    db.prepare("DELETE FROM bot_threads WHERE thread_id = ?").run(thread.id);
    db.prepare("DELETE FROM bot_detached_threads WHERE thread_id = ?").run(
      thread.id,
    );
    announce();
  });

  bb.events.on("thread.archived", ({ thread }) => {
    if (botIdByThreadId.get(thread.id) === undefined) return;
    announce();
  });
}
