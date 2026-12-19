import { beforeEach, describe, expect, it } from "vitest";
import { createFakePluginHost, makeThreadResponse } from "@get-bb/plugin-sdk/testing";
import { createCuaClient } from "./lib/cua.js";
import plugin from "./server.js";

function configureFor(
  host: ReturnType<typeof createFakePluginHost>,
  threadId: string,
  parentThreadId: string | null = null,
) {
  const provide = host.harness.registrations.agentConfigurationProvider;
  if (!provide) throw new Error("agentConfigurationProvider not registered");
  return provide({
    pluginMetadata: {},
    thread: { id: threadId, title: null, parentThreadId, sourceThreadId: null },
    project: { id: "proj_personal", kind: "personal", name: "Personal", gitRemoteUrl: null },
    provider: { id: "codex", model: "gpt-5.5", capabilities: { supportsNativeUserQuestion: false } },
    origin: { kind: "thread" },
    environment: null,
    host: null,
  } as unknown as Parameters<typeof provide>[0]);
}

function getTool(
  host: ReturnType<typeof createFakePluginHost>,
  name: string,
) {
  const tool = host.harness.registrations.agentTools.find((t) => t.name === name);
  if (!tool) throw new Error(`Agent tool not registered: ${name}`);
  return tool;
}

const PROJECTS = [
  { id: "proj_personal", name: "Personal", kind: "personal", sources: [] },
  { id: "proj_work", name: "Work", kind: "standard", sources: [] },
];

function makeHost() {
  let nextThread = 0;
  return createFakePluginHost({
    pluginId: "bots",
    sdk: {
      projects: { list: async () => PROJECTS },
      providers: {
        list: async () => [
          { id: "codex", displayName: "Codex", available: true },
        ],
        models: async () => ({
          models: [
            {
              id: "gpt-5.5",
              displayName: "GPT-5.5",
              description: "",
              isDefault: true,
              model: "gpt-5.5",
              defaultReasoningEffort: "medium",
              supportedReasoningEfforts: [{ reasoningEffort: "medium", description: "" }],
            },
          ],
        }),
      },
      threads: {
        spawn: async () => {
          nextThread += 1;
          return { id: `thr_${nextThread}` };
        },
        // Honors `archived` like the real threads.list so listChats/listRail
        // can be tested against both the active and archived buckets; tests
        // that need a richer fixture set override this via
        // host.harness.inspection.sdk.stub("threads.list", ...).
        list: async (args?: { archived?: boolean }) => {
          const all = [
            {
              id: "thr_1",
              title: "Pirate",
              titleFallback: null,
              status: "idle",
              updatedAt: 10,
              pinnedAt: null,
              archivedAt: null,
            },
          ];
          if (args?.archived === undefined) return all;
          return all.filter(
            (thread) => (thread.archivedAt !== null) === args.archived,
          );
        },
        unarchive: async () => ({ ok: true }),
      },
    },
  });
}

// The full set of fields saveBot accepts, standing in for what the editor
// autosaves once the user has filled everything in.
const PATCH = {
  name: "Pirate",
  emoji: "🏴‍☠️",
  instructions: "Always answer in pirate speak.",
  providerId: "codex",
  model: "gpt-5.5",
  reasoningLevel: "medium" as const,
  projectId: null,
};

// What `experimental_NewThreadComposer` hands back once every selection is
// resolved. `projectId`/`environment` here stand in for "Don't work in a
// project", which the real composer submits as the personal project id plus
// a personal workspace, not null.
function makeRequest(overrides: Record<string, unknown> = {}) {
  return {
    projectId: "proj_personal",
    providerId: "codex",
    model: "gpt-5.5",
    reasoningLevel: "medium" as const,
    permissionMode: "auto",
    executionInputSources: { providerId: "explicit", model: "explicit" },
    environment: { type: "host", workspace: { type: "personal" } },
    input: [{ type: "text", text: "hi", mentions: [] }],
    ...overrides,
  };
}

let host: ReturnType<typeof makeHost>;

beforeEach(async () => {
  host = makeHost();
  await plugin(host.bb);
});

// createBot only ever writes a bare draft row now; tests that need a
// complete, publishable bot go through saveBot + publishBot the same way
// the editor does.
async function createPublishedBot(): Promise<string> {
  const { botId } = (await host.harness.behavior.callRpc(
    "createBot",
    null,
  )) as { botId: string };
  await host.harness.behavior.callRpc("saveBot", { botId, patch: PATCH });
  await host.harness.behavior.callRpc("publishBot", { botId });
  return botId;
}

describe("createBot / saveBot / publishBot", () => {
  it("createBot writes a draft with no name, provider, or model", async () => {
    const { botId } = (await host.harness.behavior.callRpc(
      "createBot",
      null,
    )) as { botId: string };
    const { bot } = (await host.harness.behavior.callRpc("getBot", {
      botId,
    })) as { bot: { status: string; name: string; providerId: string; model: string } | null };
    expect(bot).toMatchObject({
      status: "draft",
      name: "",
      providerId: "",
      model: "",
    });
  });

  it("persists a custom avatar and rejects invalid colors", async () => {
    const { botId } = await host.harness.behavior.callRpc("createBot", null) as { botId: string };
    const avatar = { version: 1, type: "blob", shape: "triangle", color: "#123abc" };
    await host.harness.behavior.callRpc("saveBot", { botId, patch: { avatar } });
    expect(await host.harness.behavior.callRpc("getBot", { botId })).toMatchObject({ bot: { avatar } });
    await expect(host.harness.behavior.callRpc("saveBot", { botId, patch: { avatar: { ...avatar, color: "red" } } })).rejects.toThrow();
    await host.harness.behavior.callRpc("saveBot", { botId, patch: { avatar: null, emoji: "🦉" } });
    expect(await host.harness.behavior.callRpc("getBot", { botId })).toMatchObject({ bot: { avatar: null, emoji: "🦉" } });
  });

  it("saveBot applies only the given keys and never touches status", async () => {
    const { botId } = (await host.harness.behavior.callRpc(
      "createBot",
      null,
    )) as { botId: string };
    await host.harness.behavior.callRpc("saveBot", {
      botId,
      patch: { name: "Pirate" },
    });
    const { bot } = (await host.harness.behavior.callRpc("getBot", {
      botId,
    })) as { bot: { status: string; name: string; providerId: string } | null };
    expect(bot).toMatchObject({
      status: "draft",
      name: "Pirate",
      providerId: "",
    });
  });

  it("publishBot throws listing every missing field", async () => {
    const { botId } = (await host.harness.behavior.callRpc(
      "createBot",
      null,
    )) as { botId: string };
    await expect(
      host.harness.behavior.callRpc("publishBot", { botId }),
    ).rejects.toThrow("Missing: a name, a provider, a model");
  });

  it("publishBot succeeds once name, provider, and model are all set", async () => {
    const { botId } = (await host.harness.behavior.callRpc(
      "createBot",
      null,
    )) as { botId: string };
    await host.harness.behavior.callRpc("saveBot", { botId, patch: PATCH });
    const result = (await host.harness.behavior.callRpc("publishBot", {
      botId,
    })) as { ok: boolean };
    expect(result).toEqual({ ok: true });
    const { bot } = (await host.harness.behavior.callRpc("getBot", {
      botId,
    })) as { bot: { status: string } | null };
    expect(bot?.status).toBe("published");
  });

  it("publishing an already-published bot is a no-op success", async () => {
    const botId = await createPublishedBot();
    const result = (await host.harness.behavior.callRpc("publishBot", {
      botId,
    })) as { ok: boolean };
    expect(result).toEqual({ ok: true });
  });
});

describe("owned-thread lookup", () => {
  it("looks up a bot's chats by thread ID instead of scanning the newest 200 threads", async () => {
    const botId = await createPublishedBot();
    const { threadId: first } = (await host.harness.behavior.callRpc(
      "startChat",
      { botId, request: makeRequest() },
    )) as { threadId: string };
    const { threadId: second } = (await host.harness.behavior.callRpc(
      "startChat",
      { botId, request: makeRequest() },
    )) as { threadId: string };

    const calls: Array<{ threadIds?: string[]; archived?: boolean }> = [];
    host.harness.inspection.sdk.stub(
      "threads.list",
      (async (args?: { threadIds?: string[]; archived?: boolean }) => {
        calls.push(args ?? {});
        const all = [
          {
            id: first,
            title: "Active old chat",
            titleFallback: null,
            status: "idle",
            updatedAt: 1,
            pinnedAt: null,
            archivedAt: null,
          },
          {
            id: second,
            title: "Active other chat",
            titleFallback: null,
            status: "idle",
            updatedAt: 2,
            pinnedAt: null,
            archivedAt: null,
          },
        ];
        return all.filter(
          (thread) =>
            args?.threadIds?.includes(thread.id) &&
            (args?.archived ?? false) === false,
        );
      }) as never,
    );

    const { chats } = (await host.harness.behavior.callRpc("listChats", {
      botId,
    })) as { chats: Array<{ threadId: string }> };
    expect(chats.map((chat) => chat.threadId).sort()).toEqual(
      [first, second].sort(),
    );
    expect(calls.length).toBeGreaterThanOrEqual(2);
    for (const call of calls) {
      expect(call.threadIds).toEqual(expect.arrayContaining([first, second]));
    }

    host.harness.inspection.sdk.stub(
      "threads.list",
      (async (args?: { threadIds?: string[]; archived?: boolean }) => {
        if (args?.archived) return [];
        return [
          {
            id: first,
            title: "Active old chat",
            titleFallback: null,
            status: "idle",
            updatedAt: 1,
            pinnedAt: null,
            archivedAt: null,
          },
        ].filter((thread) => args?.threadIds?.includes(thread.id));
      }) as never,
    );
    const rail = (await host.harness.behavior.callRpc(
      "listRail",
      null,
    )) as { bots: Array<{ id: string; chats: Array<{ threadId: string }> }> };
    expect(
      rail.bots.find((bot) => bot.id === botId)?.chats.map((c) => c.threadId),
    ).toEqual([first]);
  });
});

describe("instruction routing", () => {
  it("contributes the persona only to that bot's own threads", async () => {
    const botId = await createPublishedBot();
    const { threadId } = (await host.harness.behavior.callRpc("startChat", {
      botId,
      request: makeRequest(),
    })) as { threadId: string };

    const provide = host.harness.registrations.agentConfigurationProvider;
    expect(provide).not.toBeNull();

    const forBot = configureFor(host, threadId);
    expect(forBot.instructions).toContain("Pirate");
    expect(forBot.instructions).toContain("Always answer in pirate speak.");
    expect(forBot.instructions).toContain("Platform rule: swarm via BB child threads");
    expect(forBot.instructions).toContain(
      "Never use your provider's native subagent/task tool",
    );
    expect(forBot.instructions).toContain("bb thread spawn --parent-self");
    expect(forBot.instructions).toContain("poteto-mode, pstack, swarm");
    expect(forBot.instructions).toContain("When a pstack playbook says to spawn N workers");
    expect(forBot.tools).toContain("bot_read_state");
    expect(forBot.skills).toEqual(["bots"]);

    // The guard that keeps personas out of every other thread in BB.
    expect(configureFor(host, "thr_unrelated")).toEqual({ tools: [], skills: [] });
  });

  it("stops contributing once the bot is deleted", async () => {
    const botId = await createPublishedBot();
    const { threadId } = (await host.harness.behavior.callRpc("startChat", {
      botId,
      request: makeRequest(),
    })) as { threadId: string };
    await host.harness.behavior.callRpc("deleteBot", { botId });

    expect(configureFor(host, threadId)).toEqual({ tools: [], skills: [] });
  });
});

describe("startChat", () => {
  it("rejects starting a chat on a draft bot", async () => {
    const { botId } = (await host.harness.behavior.callRpc(
      "createBot",
      null,
    )) as { botId: string };
    await expect(
      host.harness.behavior.callRpc("startChat", {
        botId,
        request: makeRequest(),
      }),
    ).rejects.toThrow("Publish this bot before starting a chat");
  });

  it("forwards an image-bearing input array to threads.spawn verbatim", async () => {
    const botId = await createPublishedBot();
    const input = [
      { type: "text" as const, text: "check this out", mentions: [] },
      { type: "localImage" as const, path: "attachments/shot.png" },
    ];
    await host.harness.behavior.callRpc("startChat", {
      botId,
      request: makeRequest({ input }),
    });

    const [args] = host.harness.inspection.sdk.callsTo("threads.spawn");
    expect(args?.[0]).toMatchObject({ input });
  });

  it("forwards the opaque environment and executionInputSources untouched", async () => {
    const botId = await createPublishedBot();
    const environment = { type: "project-default" };
    const executionInputSources = {
      providerId: "explicit" as const,
      model: "client-preference" as const,
    };
    await host.harness.behavior.callRpc("startChat", {
      botId,
      request: makeRequest({
        projectId: "proj_work",
        environment,
        executionInputSources,
      }),
    });

    const [args] = host.harness.inspection.sdk.callsTo("threads.spawn");
    expect(args?.[0]).toMatchObject({
      projectId: "proj_work",
      environment,
      executionInputSources,
    });
  });

  it("forwards sessionOptions, sendAt and attachment routing fields to threads.spawn", async () => {
    const botId = await createPublishedBot();
    const sessionOptions = { "echo-twice": true };
    const sendAt = Date.now() + 60 * 60 * 1000;
    const input = [
      { type: "text" as const, text: "later", mentions: [] },
      {
        type: "localImage" as const,
        path: "attachments/shot.png",
        sourceProjectId: "proj_work",
        hostId: "host_2",
      },
    ];
    await host.harness.behavior.callRpc("startChat", {
      botId,
      request: makeRequest({ sessionOptions, sendAt, input }),
    });

    const [args] = host.harness.inspection.sdk.callsTo("threads.spawn");
    expect(args?.[0]).toMatchObject({ sessionOptions, sendAt, input });
  });

  it("accepts a provider-specific reasoning level", async () => {
    const botId = await createPublishedBot();
    await host.harness.behavior.callRpc("startChat", {
      botId,
      request: makeRequest({ reasoningLevel: "turbo" }),
    });

    const [args] = host.harness.inspection.sdk.callsTo("threads.spawn");
    expect(args?.[0]).toMatchObject({ reasoningLevel: "turbo" });
  });

  // Regression pin for the reported bug: `title` used to be hardcoded to
  // bot.name, so every chat in the UI was literally named "Builder". BB
  // auto-titles a thread from its first message when title is omitted.
  it("passes no title to threads.spawn, letting BB auto-title the thread", async () => {
    const botId = await createPublishedBot();
    await host.harness.behavior.callRpc("startChat", {
      botId,
      request: makeRequest(),
    });

    const [args] = host.harness.inspection.sdk.callsTo("threads.spawn");
    expect(args?.[0]).not.toHaveProperty("title");
  });

  it("maps the new thread to the bot so contributeInstructions returns its persona", async () => {
    const botId = await createPublishedBot();
    const { threadId } = (await host.harness.behavior.callRpc("startChat", {
      botId,
      request: makeRequest(),
    })) as { threadId: string };

    const config = configureFor(host, threadId);
    expect(config.instructions).toContain("Pirate");
    expect(config.instructions).toContain("Always answer in pirate speak.");
  });
});

describe("persistence", () => {
  it("upgrades a pre-avatar database without changing existing emoji", async () => {
    const legacy = makeHost();
    const db = legacy.bb.storage.database();
    legacy.bb.storage.migrate(db, [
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
      `ALTER TABLE bots ADD COLUMN status TEXT NOT NULL DEFAULT 'published'`,
    ]);
    db.prepare(`INSERT INTO bots (id, name, emoji, instructions, provider_id, model, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`).run("legacy", "Legacy", "🦉", "Old instructions", "codex", "model", "published", 1, 1);
    await plugin(legacy.bb);
    expect(await legacy.harness.behavior.callRpc("getBot", { botId: "legacy" })).toMatchObject({ bot: { emoji: "🦉", avatar: null, instructions: "Old instructions" } });
  });

  it.each(["question", "exclaim", "plus", "hash"])("persists the %s avatar shape", async (shape) => {
    const { botId } = await host.harness.behavior.callRpc("createBot", null) as { botId: string };
    const avatar = { version: 1, type: "blob", shape, color: "#123abc" };
    await host.harness.behavior.callRpc("saveBot", { botId, patch: { avatar } });
    expect(await host.harness.behavior.callRpc("getBot", { botId })).toMatchObject({ bot: { avatar } });
  });

  it("falls back to emoji for stored avatar data with unknown fields", async () => {
    const { botId } = await host.harness.behavior.callRpc("createBot", null) as { botId: string };
    const db = host.bb.storage.database();
    db.prepare("UPDATE bots SET avatar_json = ? WHERE id = ?").run(JSON.stringify({ version: 1, type: "blob", shape: "round", color: "#123abc", extra: true }), botId);
    const reloaded = await host.harness.lifecycle.reload(plugin);
    expect(await reloaded.harness.behavior.callRpc("getBot", { botId })).toMatchObject({ bot: { avatar: null } });
  });

  it("keeps bots and their thread mapping across a reload", async () => {
    const botId = await createPublishedBot();
    const { threadId } = (await host.harness.behavior.callRpc("startChat", {
      botId,
      request: makeRequest(),
    })) as { threadId: string };

    await host.harness.lifecycle.reload(plugin);

    const { bots } = (await host.harness.behavior.callRpc(
      "listBots",
      null,
    )) as { bots: { id: string }[] };
    expect(bots.map((bot) => bot.id)).toEqual([botId]);

    expect(configureFor(host, threadId).instructions).toContain("Pirate");
  });

  it("reads a bot inserted before the status column existed as published", async () => {
    // Simulates a row from before this migration ran: no explicit status,
    // so the ALTER TABLE ... DEFAULT 'published' is what backfills it. Using
    // the plugin's own INSERT column list minus status would defeat the
    // point, so this inserts exactly like the pre-migration schema did.
    const db = host.bb.storage.database();
    db.prepare(
      `INSERT INTO bots (id, name, emoji, instructions, provider_id, model,
                         reasoning_level, project_id, created_at, updated_at)
       VALUES ('bot_legacy', 'Legacy', '🤖', 'Be legacy.', 'codex', 'gpt-5.5',
               'medium', NULL, 1, 1)`,
    ).run();

    // reload() disposes the current host and hands back a fresh one against
    // the same on-disk database, which is what actually re-runs the load
    // path (SELECT * FROM bots) over the row just inserted.
    const reloaded = await host.harness.lifecycle.reload(plugin);

    const { bot } = (await reloaded.harness.behavior.callRpc("getBot", {
      botId: "bot_legacy",
    })) as { bot: { status: string } | null };
    expect(bot?.status).toBe("published");
  });
});

describe("listChats", () => {
  it("returns only this bot's threads without a per-thread lookup", async () => {
    const botId = await createPublishedBot();
    await host.harness.behavior.callRpc("startChat", {
      botId,
      request: makeRequest(),
    });

    const { chats, archivedChats } = (await host.harness.behavior.callRpc(
      "listChats",
      { botId },
    )) as { chats: unknown[]; archivedChats: unknown[] };
    expect(chats).toEqual([
      {
        threadId: "thr_1",
        title: "Pirate",
        status: "idle",
        updatedAt: 10,
        pinnedAt: null,
        archivedAt: null,
      },
    ]);
    expect(archivedChats).toEqual([]);
    expect(host.harness.inspection.sdk.callsTo("threads.get")).toHaveLength(0);
  });

  it("splits active vs archived threads and excludes threads that aren't this bot's own", async () => {
    const botId = await createPublishedBot();
    // Three real threads get mapped to this bot via startChat (thr_1..thr_3);
    // thr_999 stands in for some other plugin's thread that just happens to
    // come back from threads.list — it must never leak into either bucket.
    await host.harness.behavior.callRpc("startChat", {
      botId,
      request: makeRequest(),
    });
    await host.harness.behavior.callRpc("startChat", {
      botId,
      request: makeRequest(),
    });

    host.harness.inspection.sdk.stub(
      "threads.list",
      (async (args?: { archived?: boolean }) => {
        const all = [
          {
            id: "thr_1",
            title: "Active one",
            titleFallback: null,
            status: "idle",
            updatedAt: 20,
            pinnedAt: null,
            archivedAt: null,
          },
          {
            id: "thr_2",
            title: "Archived one",
            titleFallback: null,
            status: "idle",
            updatedAt: 5,
            pinnedAt: null,
            archivedAt: 4,
          },
          {
            id: "thr_999",
            title: "Not ours",
            titleFallback: null,
            status: "idle",
            updatedAt: 30,
            pinnedAt: null,
            archivedAt: null,
          },
        ];
        return all.filter(
          (thread) => (thread.archivedAt !== null) === args?.archived,
        );
      }) as never,
    );

    const { chats, archivedChats } = (await host.harness.behavior.callRpc(
      "listChats",
      { botId },
    )) as { chats: { threadId: string }[]; archivedChats: { threadId: string }[] };
    expect(chats.map((chat) => chat.threadId)).toEqual(["thr_1"]);
    expect(archivedChats.map((chat) => chat.threadId)).toEqual(["thr_2"]);
  });

  it("sorts pinned chats ahead of unpinned ones, then by updatedAt descending", async () => {
    const botId = await createPublishedBot();
    await host.harness.behavior.callRpc("startChat", {
      botId,
      request: makeRequest(),
    });
    await host.harness.behavior.callRpc("startChat", {
      botId,
      request: makeRequest(),
    });
    await host.harness.behavior.callRpc("startChat", {
      botId,
      request: makeRequest(),
    });

    host.harness.inspection.sdk.stub(
      "threads.list",
      (async (args?: { archived?: boolean }) => {
        if (args?.archived) return [];
        return [
          {
            id: "thr_1",
            title: "Newest, unpinned",
            titleFallback: null,
            status: "idle",
            updatedAt: 100,
            pinnedAt: null,
            archivedAt: null,
          },
          {
            id: "thr_2",
            title: "Pinned first",
            titleFallback: null,
            status: "idle",
            updatedAt: 10,
            pinnedAt: 50,
            archivedAt: null,
          },
          {
            id: "thr_3",
            title: "Pinned more recently",
            titleFallback: null,
            status: "idle",
            updatedAt: 5,
            pinnedAt: 80,
            archivedAt: null,
          },
        ];
      }) as never,
    );

    const { chats } = (await host.harness.behavior.callRpc("listChats", {
      botId,
    })) as { chats: { threadId: string }[] };
    expect(chats.map((chat) => chat.threadId)).toEqual([
      "thr_3",
      "thr_2",
      "thr_1",
    ]);
  });
});

describe("unarchiveChat", () => {
  it("rejects a threadId that isn't one of this plugin's own bot threads", async () => {
    await expect(
      host.harness.behavior.callRpc("unarchiveChat", {
        threadId: "thr_not_ours",
      }),
    ).rejects.toThrow("Unknown chat: thr_not_ours");
    expect(host.harness.inspection.sdk.callsTo("threads.unarchive")).toHaveLength(0);
  });

  it("unarchives a chat that belongs to this bot and announces the change", async () => {
    const botId = await createPublishedBot();
    const { threadId } = (await host.harness.behavior.callRpc("startChat", {
      botId,
      request: makeRequest(),
    })) as { threadId: string };

    const result = (await host.harness.behavior.callRpc("unarchiveChat", {
      threadId,
    })) as { ok: boolean };
    expect(result).toEqual({ ok: true });
    expect(host.harness.inspection.sdk.callsTo("threads.unarchive")).toEqual([
      [{ threadId }],
    ]);
    expect(host.harness.inspection.realtimeSignals.length).toBeGreaterThan(0);
  });
});

describe("thread.archived event", () => {
  it("announces but keeps the bot_threads mapping intact for our own threads", async () => {
    const botId = await createPublishedBot();
    const { threadId } = (await host.harness.behavior.callRpc("startChat", {
      botId,
      request: makeRequest(),
    })) as { threadId: string };

    const signalsBefore = host.harness.inspection.realtimeSignals.length;
    await host.harness.behavior.emitThreadEvent("thread.archived", {
      thread: makeThreadResponse({ id: threadId }),
    });

    // Still mapped: configure must keep returning this bot's
    // persona once the thread is unarchived and resumed.
    expect(configureFor(host, threadId).instructions).toContain("Pirate");
    const row = host.bb.storage
      .database()
      .prepare("SELECT thread_id FROM bot_threads WHERE thread_id = ?")
      .get(threadId);
    expect(row).toBeTruthy();
    expect(host.harness.inspection.realtimeSignals.length).toBeGreaterThan(
      signalsBefore,
    );
  });

  it("does not announce for a thread that isn't mapped to any of our bots", async () => {
    const signalsBefore = host.harness.inspection.realtimeSignals.length;
    await host.harness.behavior.emitThreadEvent("thread.archived", {
      thread: makeThreadResponse({ id: "thr_not_ours" }),
    });
    expect(host.harness.inspection.realtimeSignals.length).toBe(
      signalsBefore,
    );
  });
});

describe("listOptions", () => {
  it("returns the personal project id alongside the picker lists", async () => {
    const { personalProjectId } = (await host.harness.behavior.callRpc(
      "listOptions",
      null,
    )) as { personalProjectId: string | null };
    expect(personalProjectId).toBe("proj_personal");
  });
});

describe("listModels", () => {
  it("returns models whose provider declares its own reasoning levels", async () => {
    host.harness.inspection.sdk.stub(
      "providers.models",
      (async () => ({
        models: [
          {
            id: "echo-1",
            displayName: "Echo 1",
            description: "",
            isDefault: true,
            model: "echo-1",
            defaultReasoningEffort: "turbo",
            supportedReasoningEfforts: [
              { reasoningEffort: "medium", description: "" },
              { reasoningEffort: "turbo", label: "Turbo", description: "" },
            ],
          },
        ],
      })) as never,
    );

    const { models } = (await host.harness.behavior.callRpc("listModels", {
      providerId: "echo-agent",
    })) as {
      models: { defaultReasoningEffort: string; reasoningEfforts: string[] }[];
    };
    expect(models[0]).toMatchObject({
      defaultReasoningEffort: "turbo",
      reasoningEfforts: ["medium", "turbo"],
    });
  });

  it("saves a bot with a provider-specific reasoning level", async () => {
    const { botId } = (await host.harness.behavior.callRpc(
      "createBot",
      null,
    )) as { botId: string };
    await host.harness.behavior.callRpc("saveBot", {
      botId,
      patch: { reasoningLevel: "turbo" },
    });
    expect(
      await host.harness.behavior.callRpc("getBot", { botId }),
    ).toMatchObject({ bot: { reasoningLevel: "turbo" } });
  });
});

describe("machines, SOUL/MEMORY, import, sections, coordination, and CUA", () => {
  it("defaults new bots to homelab machine and persists hostId changes", async () => {
    const h = createFakePluginHost({
      pluginId: "bots",
      sdk: {
        hosts: {
          list: async () => [
            { id: "host_mac", name: "MacBook Pro Todayz", status: "connected", os: { family: "darwin" } },
            { id: "host_homelab", name: "homelab", status: "connected", os: { family: "linux" } },
          ],
        },
        projects: { list: async () => PROJECTS },
        providers: { list: async () => [{ id: "codex", displayName: "Codex", available: true }] },
      },
    });
    await plugin(h.bb);

    const opts = (await h.harness.behavior.callRpc("listOptions", null)) as {
      defaultHostId: string | null;
      hosts: { id: string; name: string }[];
    };
    expect(opts.defaultHostId).toBe("host_homelab");

    const { botId } = (await h.harness.behavior.callRpc("createBot", null)) as { botId: string };
    const { bot: createdBot } = (await h.harness.behavior.callRpc("getBot", { botId })) as {
      bot: { cuaSandboxMode: string; cuaMemoryMb: number };
    };
    expect(createdBot.cuaSandboxMode).toBe("proto");
    expect(createdBot.cuaMemoryMb).toBe(2048);
    expect(await h.harness.behavior.callRpc("getBot", { botId })).toMatchObject({
      bot: { hostId: "host_homelab" },
    });

    await h.harness.behavior.callRpc("saveBot", { botId, patch: { hostId: "host_mac" } });
    expect(await h.harness.behavior.callRpc("getBot", { botId })).toMatchObject({
      bot: { hostId: "host_mac" },
    });
  });

  it("imports SOUL.md, MEMORY.md, settings.json, and extra .md files locally and from a machine", async () => {
    const h = createFakePluginHost({
      pluginId: "bots",
      sdk: {
        hosts: {
          list: async () => [
            { id: "host_homelab", name: "homelab", status: "connected", os: { family: "linux" } },
          ],
          directory: async ({ path }: { path?: string }) => ({
            directory: path ?? "/home/todayz/.openclaw/workspace",
            parent: "/home/todayz/.openclaw",
            entries: [
              { name: "SOUL.md", path: "/home/todayz/.openclaw/workspace/SOUL.md", kind: "file" },
              { name: "USER.md", path: "/home/todayz/.openclaw/workspace/USER.md", kind: "file" },
            ],
          }),
        },
        files: {
          read: async ({ path }: { path: string }) => ({
            content: path.endsWith("SOUL.md") ? "Remote Soul" : "Remote User Profile",
            contentEncoding: "utf8",
          }),
        },
        projects: { list: async () => PROJECTS },
      },
    });
    await plugin(h.bb);

    const { botId } = (await h.harness.behavior.callRpc("createBot", null)) as { botId: string };
    const { bot: createdBot } = (await h.harness.behavior.callRpc("getBot", { botId })) as {
      bot: { cuaSandboxMode: string; cuaMemoryMb: number };
    };
    expect(createdBot.cuaSandboxMode).toBe("proto");
    expect(createdBot.cuaMemoryMb).toBe(2048);
    const res = (await h.harness.behavior.callRpc("importMarkdownFiles", {
      botId,
      mode: "replace",
      files: [
        { filename: "SOUL.md", content: "I am a diligent researcher." },
        { filename: "MEMORY.md", content: "- User likes terse answers.\n" },
        { filename: "settings.json", content: '{"tone":"concise"}' },
        { filename: "AGENTS.md", content: "Always cite files." },
      ],
    })) as { imported: { filename: string; target: string }[] };

    expect(res.imported).toEqual([
      { filename: "SOUL.md", target: "soul" },
      { filename: "MEMORY.md", target: "memory" },
      { filename: "settings.json", target: "settings" },
      { filename: "AGENTS.md", target: "doc" },
    ]);

    const got = (await h.harness.behavior.callRpc("getBot", { botId })) as {
      bot: { instructions: string; memory: string; settings: Record<string, unknown> };
      docs: { filename: string; content: string }[];
    };
    expect(got.bot.instructions).toBe("I am a diligent researcher.");
    expect(got.bot.memory).toContain("terse answers");
    expect(got.bot.settings).toEqual({ tone: "concise" });
    expect(got.docs[0]).toMatchObject({ filename: "AGENTS.md", content: "Always cite files." });

    await h.harness.behavior.callRpc("importFromMachine", {
      botId,
      hostId: "host_homelab",
      path: "/home/todayz/.openclaw/workspace",
      mode: "replace",
    });
    const afterRemote = (await h.harness.behavior.callRpc("getBot", { botId })) as {
      bot: { instructions: string };
      docs: { filename: string; content: string }[];
    };
    expect(afterRemote.bot.instructions).toBe("Remote Soul");
    expect(afterRemote.docs.map((d) => d.filename)).toContain("USER.md");
  });

  it("supports bot_read_state and bot_update_state with SHA256 conflict detection", async () => {
    const { botId } = (await host.harness.behavior.callRpc("createBot", null)) as { botId: string };
    await host.harness.behavior.callRpc("saveBot", { botId, patch: PATCH });
    await host.harness.behavior.callRpc("publishBot", { botId });
    const { threadId } = (await host.harness.behavior.callRpc("startChat", {
      botId,
      request: makeRequest(),
    })) as { threadId: string };

    const readTool = getTool(host, "bot_read_state");
    const updateTool = getTool(host, "bot_update_state");

    await updateTool.execute(
      { target: "memory", action: "append", fact: "Prefers dark mode" },
      { threadId, projectId: "proj_personal", signal: new AbortController().signal },
    );
    const memJson = JSON.parse(
      (await readTool.execute(
        { target: "memory" },
        { threadId, projectId: "proj_personal", signal: new AbortController().signal },
      )) as string,
    ) as { content: string; sha256: string; facts: string[] };
    expect(memJson.facts).toEqual(["Prefers dark mode"]);

    await expect(
      updateTool.execute(
        {
          target: "memory",
          action: "overwrite",
          content: "Reset",
          expectedSha256: "0".repeat(64),
        },
        { threadId, projectId: "proj_personal", signal: new AbortController().signal },
      ),
    ).rejects.toThrow("MEMORY.md changed");

    await updateTool.execute(
      {
        target: "memory",
        action: "overwrite",
        content: "- Condensed fact\n",
        expectedSha256: memJson.sha256,
      },
      { threadId, projectId: "proj_personal", signal: new AbortController().signal },
    );
    const after = (await host.harness.behavior.callRpc("getBot", { botId })) as {
      bot: { memory: string };
    };
    expect(after.bot.memory).toBe("- Condensed fact\n");
  });

  it("supports sections, thread assignment/detachment, and peer coordination", async () => {
    const sentMessages: unknown[] = [];
    const h = createFakePluginHost({
      pluginId: "bots",
      sdk: {
        projects: { list: async () => PROJECTS },
        providers: { list: async () => [{ id: "codex", displayName: "Codex", available: true }] },
        threads: {
          spawn: async () => ({ id: `thr_${Math.random().toString(36).slice(2, 8)}` }),
          list: async () => [
            { id: "thr_alpha", title: "Alpha", titleFallback: null, status: "idle", updatedAt: 100, pinnedAt: null, archivedAt: null },
            { id: "thr_beta", title: "Beta", titleFallback: null, status: "idle", updatedAt: 90, pinnedAt: null, archivedAt: null },
          ],
          get: async ({ threadId }: { threadId: string }) =>
            makeThreadResponse({ id: threadId }),
          send: async (args: unknown) => {
            sentMessages.push(args);
            return { delivery: "sent" };
          },
        },
      },
    });
    await plugin(h.bb);

    const sec = (await h.harness.behavior.callRpc("createSection", {
      name: "Operations",
    })) as { id: string; name: string };
    const { botId: b1 } = (await h.harness.behavior.callRpc("createBot", null)) as { botId: string };
    const { botId: b2 } = (await h.harness.behavior.callRpc("createBot", null)) as { botId: string };
    await h.harness.behavior.callRpc("saveBot", {
      botId: b1,
      patch: { ...PATCH, name: "AlphaBot", sectionId: sec.id },
    });
    await h.harness.behavior.callRpc("saveBot", {
      botId: b2,
      patch: { ...PATCH, name: "BetaBot" },
    });
    await h.harness.behavior.callRpc("publishBot", { botId: b1 });
    await h.harness.behavior.callRpc("publishBot", { botId: b2 });

    await h.harness.behavior.callRpc("assignThread", { threadId: "thr_alpha", botId: b1 });
    await h.harness.behavior.callRpc("assignThread", { threadId: "thr_beta", botId: b2 });

    // Inherited child thread is owned by b1 until detached.
    expect(configureFor(h, "thr_child", "thr_alpha").instructions).toContain("AlphaBot");
    await h.harness.behavior.callRpc("assignThread", { threadId: "thr_child", botId: null });
    expect(configureFor(h, "thr_child", "thr_alpha")).toEqual({ tools: [], skills: [] });

    // Peer messaging via agent tool
    const sendTool = getTool(h, "bot_send_message");
    await sendTool.execute(
      { bot: "BetaBot", message: "Please check build logs" },
      { threadId: "thr_alpha", projectId: "proj_personal", signal: new AbortController().signal },
    );
    expect(sentMessages).toHaveLength(1);
    expect(JSON.stringify(sentMessages[0])).toContain("AlphaBot");
    expect(JSON.stringify(sentMessages[0])).toContain("Please check build logs");
  });

  it("enforces homelab CUA compute headroom and protects proto from deletion", async () => {
    const commands: string[] = [];
    let runningSandboxes = [
      { id: "local:proto", name: "proto", state: "running", status: "ready", kind: "container", runtime: "runc", size_bytes: 1000 },
    ];
    let availRam = 12000;

    const fakeCua = createCuaClient(
      async (cmd) => {
        commands.push(cmd);
        if (cmd.includes("sb ls --json")) {
          return {
            stdout: `18820 ${availRam}\n${JSON.stringify(runningSandboxes)}`,
            stderr: "",
            exitCode: 0,
          };
        }
        if (cmd.includes("sb create")) {
          runningSandboxes.push({
            id: "local:bot-test",
            name: "bot-test",
            state: "running",
            status: "ready",
            kind: "container",
            runtime: "runc",
            size_bytes: 1000,
          });
          return { stdout: "{}", stderr: "", exitCode: 0 };
        }
        if (cmd.includes("sb suspend")) {
          runningSandboxes = runningSandboxes.map((s) =>
            s.name === "bot-test" ? { ...s, state: "suspended" } : s,
          );
          return { stdout: "{}", stderr: "", exitCode: 0 };
        }
        return { stdout: "ok", stderr: "", exitCode: 0 };
      },
      () => ({ maxConcurrentSandboxes: 2, minHeadroomMb: 8192, sshTarget: "homelab-lan" }),
    );

    const h = createFakePluginHost({
      pluginId: "bots",
      sdk: {
        projects: { list: async () => PROJECTS },
        threads: { spawn: async () => ({ id: "thr_cua_1" }) },
      },
    });
    await plugin(h.bb, { cuaClient: fakeCua });

    const { botId } = (await h.harness.behavior.callRpc("createBot", null)) as { botId: string };
    const { bot: createdBot } = (await h.harness.behavior.callRpc("getBot", { botId })) as {
      bot: { cuaSandboxMode: string; cuaMemoryMb: number };
    };
    expect(createdBot.cuaSandboxMode).toBe("proto");
    expect(createdBot.cuaMemoryMb).toBe(2048);
    await h.harness.behavior.callRpc("saveBot", {
      botId,
      patch: {
        ...PATCH,
        cuaEnabled: true,
        cuaSandboxMode: "dedicated",
        cuaSandboxName: "bot-test",
      },
    });
    await h.harness.behavior.callRpc("publishBot", { botId });
    const { threadId } = (await h.harness.behavior.callRpc("startChat", {
      botId,
      request: makeRequest(),
    })) as { threadId: string };

    // CUA tools are configured on CUA-enabled bot threads.
    const cfg = configureFor(h, threadId);
    expect(cfg.tools).toContain("cua_ensure_sandbox");
    expect(cfg.instructions).toContain("bot-test");

    // 1/2 running & 12000 MB free -> create succeeds.
    const ensured = (await h.harness.behavior.callRpc("cuaEnsureSandbox", { botId })) as {
      ok: boolean;
      botSandboxName: string;
    };
    expect(ensured.ok).toBe(true);
    expect(ensured.botSandboxName).toBe("bot-test");

    // Another bot using default shared mode ("proto") reuses running proto even at 2/2.
    const { botId: bot2 } = (await h.harness.behavior.callRpc("createBot", null)) as { botId: string };
    await h.harness.behavior.callRpc("saveBot", {
      botId: bot2,
      patch: { ...PATCH, cuaEnabled: true },
    });
    const sharedReuse = (await h.harness.behavior.callRpc("cuaEnsureSandbox", { botId: bot2 })) as {
      ok: boolean;
      botSandboxName: string;
    };
    expect(sharedReuse.ok).toBe(true);
    expect(sharedReuse.botSandboxName).toBe("proto");

    // Switching bot2 to dedicated mode at 2/2 running -> blocked by compute guard!
    await h.harness.behavior.callRpc("saveBot", {
      botId: bot2,
      patch: { ...PATCH, cuaEnabled: true, cuaSandboxMode: "dedicated", cuaSandboxName: "bot-overflow" },
    });
    await expect(
      h.harness.behavior.callRpc("cuaEnsureSandbox", { botId: bot2 }),
    ).rejects.toThrow("Limit reached: 2/2 CUA sandboxes running");

    // Suspend frees slot, but low RAM headroom (< 8192 MB) still blocks.
    await h.harness.behavior.callRpc("cuaSuspendSandbox", { botId });
    availRam = 6144;
    await expect(
      h.harness.behavior.callRpc("cuaEnsureSandbox", { botId: bot2 }),
    ).rejects.toThrow("Low homelab RAM headroom");

    // Never allow deleting shared proto sandbox.
    await h.harness.behavior.callRpc("saveBot", {
      botId,
      patch: { cuaSandboxMode: "proto" },
    });
    await expect(
      h.harness.behavior.callRpc("cuaDeleteSandbox", { botId }),
    ).rejects.toThrow("Refusing to delete the shared baseline 'proto' sandbox");
  });
});

describe("thread lifecycle (merged T3 sidebar shelves)", () => {
  it("settles, snoozes, clears, and deletes lifecycle rows", async () => {
    const before = (await host.harness.behavior.callRpc(
      "listLifecycle",
      {},
    )) as { rows: unknown[] };
    expect(before.rows).toEqual([]);

    await host.harness.behavior.callRpc("settle", { threadId: "thr_a" });
    let rows = (
      (await host.harness.behavior.callRpc("listLifecycle", {})) as {
        rows: Array<{
          threadId: string;
          settledAt: number | null;
          snoozedUntil: number | null;
          snoozedAt: number | null;
        }>;
      }
    ).rows;
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      threadId: "thr_a",
      snoozedUntil: null,
      snoozedAt: null,
    });
    expect(typeof rows[0]!.settledAt).toBe("number");

    const until = Date.now() + 3_600_000;
    await host.harness.behavior.callRpc("snooze", {
      threadId: "thr_a",
      snoozedUntil: until,
    });
    rows = (
      (await host.harness.behavior.callRpc("listLifecycle", {})) as {
        rows: typeof rows;
      }
    ).rows;
    expect(rows[0]).toMatchObject({
      threadId: "thr_a",
      settledAt: null,
      snoozedUntil: until,
    });
    expect(typeof rows[0]!.snoozedAt).toBe("number");

    await host.harness.behavior.callRpc("unsnooze", { threadId: "thr_a" });
    rows = (
      (await host.harness.behavior.callRpc("listLifecycle", {})) as {
        rows: typeof rows;
      }
    ).rows;
    expect(rows).toEqual([]);

    await host.harness.behavior.callRpc("settle", { threadId: "thr_b" });
    await host.harness.behavior.callRpc("unsettle", { threadId: "thr_b" });
    await host.harness.behavior.callRpc("settle", {
      threadId: "thr_deleted",
    });
    await host.harness.emitThreadEvent("thread.deleted", {
      thread: { id: "thr_deleted" },
    } as never);
    rows = (
      (await host.harness.behavior.callRpc("listLifecycle", {})) as {
        rows: typeof rows;
      }
    ).rows;
    expect(rows.some((row) => row.threadId === "thr_deleted")).toBe(false);
  });

  it("validates lifecycle RPC inputs", async () => {
    await expect(
      host.harness.behavior.callRpc("snooze", {
        threadId: "thr_a",
        snoozedUntil: 0,
      }),
    ).rejects.toThrow();
    await expect(
      host.harness.behavior.callRpc("settle", { threadId: "" }),
    ).rejects.toThrow();
  });
});
