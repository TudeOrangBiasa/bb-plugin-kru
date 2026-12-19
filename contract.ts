import { defineRpcContract } from "@get-bb/plugin-sdk";
import { z } from "zod";
import {
  AVATAR_EXPRESSION_IDS,
  AVATAR_MOTION_IDS,
  AVATAR_SHAPES,
  MAX_INSTRUCTIONS,
  MAX_NAME,
  MAX_ROLE,
} from "./bots.js";
import { launchPresetSchema } from "./lib/launch-preset.js";
import {
  DOC_MAX_CHARS,
  MEMORY_MAX_CHARS,
  SETTINGS_MAX_CHARS,
} from "./lib/cua-shared.js";

export const ReasoningLevel = z.string().min(1);

export const AvatarSchema = z
  .object({
    version: z.literal(1),
    type: z.literal("blob"),
    shape: z.enum(AVATAR_SHAPES),
    color: z.string().regex(/^#[0-9a-fA-F]{6}$/),
    expression: z.enum(AVATAR_EXPRESSION_IDS).optional(),
    motion: z.enum(AVATAR_MOTION_IDS).optional(),
  })
  .strict();

export const BotDocSchema = z.object({
  id: z.string(),
  botId: z.string(),
  filename: z.string(),
  content: z.string(),
  enabled: z.boolean(),
  updatedAt: z.number().int(),
});

export const BotSectionSchema = z.object({
  id: z.string(),
  name: z.string(),
  sortOrder: z.number().int(),
});

export const HostOptionSchema = z.object({
  id: z.string(),
  name: z.string(),
  connected: z.boolean(),
  osFamily: z.string(),
});

export const BotSchema = z.object({
  id: z.string(),
  name: z.string(),
  role: z.string(),
  emoji: z.string(),
  avatar: AvatarSchema.nullable().optional(),
  instructions: z.string(),
  memory: z.string(),
  settings: z.record(z.string(), z.unknown()),
  providerId: z.string(),
  model: z.string(),
  reasoningLevel: ReasoningLevel.nullable(),
  projectId: z.string().nullable(),
  hostId: z.string().nullable(),
  sectionId: z.string().nullable(),
  sortOrder: z.number().int(),
  launchPreset: launchPresetSchema.nullable(),
  cuaEnabled: z.boolean(),
  cuaSandboxMode: z.enum(["dedicated", "proto"]),
  cuaSandboxName: z.string().nullable(),
  cuaCpu: z.number().int(),
  cuaMemoryMb: z.number().int(),
  cuaBrowser: z.boolean(),
  status: z.enum(["draft", "published"]),
  createdAt: z.number().int(),
  updatedAt: z.number().int(),
});

export const BotPatchSchema = z
  .object({
    name: z.string().max(MAX_NAME),
    role: z.string().max(MAX_ROLE),
    emoji: z.string().min(1).max(16),
    avatar: AvatarSchema.nullable(),
    instructions: z.string().max(MAX_INSTRUCTIONS),
    memory: z.string().max(MEMORY_MAX_CHARS),
    settings: z
      .record(z.string(), z.unknown())
      .refine(
        (value) => `${JSON.stringify(value, null, 2)}\n`.length <= SETTINGS_MAX_CHARS,
        `settings.json must be at most ${SETTINGS_MAX_CHARS} characters`,
      ),
    providerId: z.string(),
    model: z.string(),
    reasoningLevel: ReasoningLevel.nullable(),
    projectId: z.string().nullable(),
    hostId: z.string().nullable(),
    sectionId: z.string().nullable(),
    launchPreset: launchPresetSchema.nullable(),
    cuaEnabled: z.boolean(),
    cuaSandboxMode: z.enum(["dedicated", "proto"]),
    cuaSandboxName: z.string().max(40).nullable(),
    cuaCpu: z.number().int().min(1).max(4),
    cuaMemoryMb: z.number().int().min(1024).max(4096),
    cuaBrowser: z.boolean(),
  })
  .partial()
  .strict();

export const ChatSchema = z.object({
  threadId: z.string(),
  title: z.string().nullable(),
  status: z.string(),
  updatedAt: z.number().int(),
  pinnedAt: z.number().int().nullable(),
  archivedAt: z.number().int().nullable(),
});

const PromptInputSchema = z.discriminatedUnion("type", [
  z.looseObject({
    type: z.literal("text"),
    text: z.string(),
    mentions: z.array(z.unknown()).default([]),
    visibility: z.literal("agent-only").optional(),
  }),
  z.looseObject({
    type: z.literal("image"),
    url: z.string(),
    visibility: z.literal("agent-only").optional(),
  }),
  z.looseObject({
    type: z.literal("localImage"),
    path: z.string(),
    visibility: z.literal("agent-only").optional(),
  }),
  z.looseObject({
    type: z.literal("localFile"),
    path: z.string(),
    name: z.string().optional(),
    mimeType: z.string().optional(),
    sizeBytes: z.number().optional(),
    visibility: z.literal("agent-only").optional(),
  }),
]);

const NewThreadRequestSchema = z.looseObject({
  projectId: z.string().min(1),
  providerId: z.string().min(1),
  model: z.string().min(1),
  reasoningLevel: ReasoningLevel,
  permissionMode: z.string(),
  serviceTier: z.string().optional(),
  executionInputSources: z.record(z.string(), z.unknown()),
  environment: z.unknown(),
  input: z.array(PromptInputSchema).min(1),
});

export const CuaSandboxSchema = z.object({
  id: z.string(),
  name: z.string(),
  state: z.string(),
  status: z.string(),
  kind: z.string(),
  runtime: z.string(),
  sizeBytes: z.number(),
});

export const CuaComputeStatusSchema = z.object({
  reachable: z.boolean(),
  error: z.string().nullable(),
  totalRamMb: z.number(),
  availableRamMb: z.number(),
  runningCount: z.number(),
  maxConcurrentSandboxes: z.number(),
  minHeadroomMb: z.number(),
  canStartAnother: z.boolean(),
  headroomReason: z.string().nullable(),
  sandboxes: z.array(CuaSandboxSchema),
});

export const rpcContract = defineRpcContract({
  listBots: {
    input: z.null(),
    output: z.object({
      bots: z.array(BotSchema),
      sections: z.array(BotSectionSchema),
    }),
  },
  getBot: {
    input: z.object({ botId: z.string() }).strict(),
    output: z.object({
      bot: BotSchema.nullable(),
      docs: z.array(BotDocSchema),
    }),
  },
  createBot: {
    input: z.null(),
    output: z.object({ botId: z.string() }),
  },
  saveBot: {
    input: z.object({ botId: z.string(), patch: BotPatchSchema }).strict(),
    output: z.object({ ok: z.boolean() }),
  },
  publishBot: {
    input: z.object({ botId: z.string() }).strict(),
    output: z.object({ ok: z.boolean() }),
  },
  deleteBot: {
    input: z.object({ botId: z.string() }).strict(),
    output: z.object({ ok: z.boolean() }),
  },
  listChats: {
    input: z.object({ botId: z.string() }).strict(),
    output: z.object({
      chats: z.array(ChatSchema),
      archivedChats: z.array(ChatSchema),
    }),
  },
  listRail: {
    input: z.null(),
    output: z.object({
      bots: z.array(
        BotSchema.extend({
          docsCount: z.number().int(),
          chats: z.array(
            z.object({
              threadId: z.string(),
              title: z.string().nullable(),
              status: z.string(),
              updatedAt: z.number().int(),
            }),
          ),
          lastActivityAt: z.number().int(),
        }),
      ),
      sections: z.array(BotSectionSchema),
      hosts: z.array(HostOptionSchema),
    }),
  },
  startChat: {
    input: z
      .object({ botId: z.string(), request: NewThreadRequestSchema })
      .strict(),
    output: z.object({ threadId: z.string() }),
  },
  unarchiveChat: {
    input: z.object({ threadId: z.string() }).strict(),
    output: z.object({ ok: z.boolean() }),
  },
  listOptions: {
    input: z.null(),
    output: z.object({
      providers: z.array(
        z.object({
          id: z.string(),
          displayName: z.string(),
          available: z.boolean(),
        }),
      ),
      projects: z.array(z.object({ id: z.string(), name: z.string() })),
      personalProjectId: z.string().nullable(),
      hosts: z.array(HostOptionSchema),
      defaultHostId: z.string().nullable(),
      sections: z.array(BotSectionSchema),
    }),
  },
  listModels: {
    input: z.object({ providerId: z.string() }).strict(),
    output: z.object({
      models: z.array(
        z.object({
          id: z.string(),
          displayName: z.string(),
          description: z.string(),
          isDefault: z.boolean(),
          defaultReasoningEffort: ReasoningLevel,
          reasoningEfforts: z.array(ReasoningLevel),
        }),
      ),
    }),
  },
  createSection: {
    input: z.object({ name: z.string().trim().min(1).max(80) }).strict(),
    output: BotSectionSchema,
  },
  renameSection: {
    input: z
      .object({ sectionId: z.string(), name: z.string().trim().min(1).max(80) })
      .strict(),
    output: BotSectionSchema,
  },
  deleteSection: {
    input: z.object({ sectionId: z.string() }).strict(),
    output: z.object({ ok: z.boolean() }),
  },
  reorderBots: {
    input: z
      .object({
        placements: z
          .array(
            z
              .object({
                botId: z.string(),
                sectionId: z.string().nullable(),
              })
              .strict(),
          )
          .max(500),
      })
      .strict(),
    output: z.object({ ok: z.boolean() }),
  },
  saveDoc: {
    input: z
      .object({
        botId: z.string(),
        filename: z.string().min(1).max(120),
        content: z.string().max(DOC_MAX_CHARS),
        enabled: z.boolean().optional(),
      })
      .strict(),
    output: z.object({ doc: BotDocSchema }),
  },
  toggleDoc: {
    input: z
      .object({
        botId: z.string(),
        docId: z.string(),
        enabled: z.boolean(),
      })
      .strict(),
    output: z.object({ ok: z.boolean() }),
  },
  deleteDoc: {
    input: z.object({ botId: z.string(), docId: z.string() }).strict(),
    output: z.object({ ok: z.boolean() }),
  },
  importMarkdownFiles: {
    input: z
      .object({
        botId: z.string(),
        mode: z.enum(["replace", "append"]).default("replace"),
        files: z
          .array(
            z
              .object({
                filename: z.string().min(1).max(160),
                content: z.string().max(DOC_MAX_CHARS),
              })
              .strict(),
          )
          .min(1)
          .max(30),
      })
      .strict(),
    output: z.object({
      imported: z.array(
        z.object({
          filename: z.string(),
          target: z.enum(["soul", "memory", "settings", "doc"]),
        }),
      ),
      warnings: z.array(z.string()),
    }),
  },
  browseMachinePath: {
    input: z
      .object({
        hostId: z.string().min(1),
        path: z.string().max(4096).optional(),
      })
      .strict(),
    output: z.object({
      directory: z.string(),
      parent: z.string().nullable(),
      entries: z.array(
        z.object({
          name: z.string(),
          path: z.string(),
          kind: z.enum(["directory", "file"]),
        }),
      ),
    }),
  },
  importFromMachine: {
    input: z
      .object({
        botId: z.string(),
        hostId: z.string().min(1),
        path: z.string().min(1).max(4096),
        mode: z.enum(["replace", "append"]).default("replace"),
      })
      .strict(),
    output: z.object({
      imported: z.array(
        z.object({
          filename: z.string(),
          target: z.enum(["soul", "memory", "settings", "doc"]),
        }),
      ),
      warnings: z.array(z.string()),
    }),
  },
  listAssignableThreads: {
    input: z.object({ botId: z.string() }).strict(),
    output: z.object({
      threads: z.array(
        z.object({
          threadId: z.string(),
          title: z.string(),
          projectName: z.string(),
          hostName: z.string().nullable(),
          currentBotId: z.string().nullable(),
          currentBotName: z.string().nullable(),
          updatedAt: z.number().int(),
        }),
      ),
    }),
  },
  assignThread: {
    input: z
      .object({
        threadId: z.string(),
        botId: z.string().nullable(),
      })
      .strict(),
    output: z.object({ ok: z.boolean() }),
  },
  threadBot: {
    input: z.object({ threadId: z.string() }).strict(),
    output: z.object({
      botId: z.string().nullable(),
      explicit: z.boolean(),
      detached: z.boolean(),
      bots: z.array(
        z.object({
          id: z.string(),
          name: z.string(),
          role: z.string(),
          emoji: z.string(),
          avatar: AvatarSchema.nullable().optional(),
        }),
      ),
    }),
  },
  threadBotPrompt: {
    input: z.object({ threadId: z.string() }).strict(),
    output: z.object({
      botId: z.string().nullable(),
      tools: z.array(z.string()),
      skills: z.array(z.string()),
      instructions: z.string().nullable(),
      guidance: z.string().nullable(),
    }),
  },
  cuaStatus: {
    input: z.object({ botId: z.string().optional() }).strict(),
    output: z.object({
      compute: CuaComputeStatusSchema,
      botSandboxName: z.string().nullable(),
      botSandbox: CuaSandboxSchema.nullable(),
    }),
  },
  cuaEnsureSandbox: {
    input: z.object({ botId: z.string() }).strict(),
    output: z.object({
      ok: z.boolean(),
      message: z.string(),
      compute: CuaComputeStatusSchema,
      botSandboxName: z.string(),
      botSandbox: CuaSandboxSchema.nullable(),
    }),
  },
  cuaSuspendSandbox: {
    input: z.object({ botId: z.string() }).strict(),
    output: z.object({
      ok: z.boolean(),
      compute: CuaComputeStatusSchema,
    }),
  },
  cuaDeleteSandbox: {
    input: z.object({ botId: z.string() }).strict(),
    output: z.object({
      ok: z.boolean(),
      compute: CuaComputeStatusSchema,
    }),
  },
  cuaScreenshot: {
    input: z.object({ botId: z.string() }).strict(),
    output: z.object({
      dataUrl: z.string(),
      sandboxName: z.string(),
    }),
  },
  cuaExec: {
    input: z
      .object({
        botId: z.string(),
        command: z.string().min(1).max(4000),
      })
      .strict(),
    output: z.object({
      exitCode: z.number().int(),
      output: z.string(),
    }),
  },
  listLifecycle: {
    input: z.object({}).strict(),
    output: z.object({
      rows: z.array(
        z.object({
          threadId: z.string(),
          settledAt: z.number().nullable(),
          snoozedUntil: z.number().nullable(),
          snoozedAt: z.number().nullable(),
        }),
      ),
    }),
  },
  settle: {
    input: z.object({ threadId: z.string().trim().min(1) }).strict(),
    output: z.object({ ok: z.boolean() }),
  },
  unsettle: {
    input: z.object({ threadId: z.string().trim().min(1) }).strict(),
    output: z.object({ ok: z.boolean() }),
  },
  snooze: {
    input: z
      .object({
        threadId: z.string().trim().min(1),
        snoozedUntil: z.number().int().positive(),
      })
      .strict(),
    output: z.object({ ok: z.boolean() }),
  },
  unsnooze: {
    input: z.object({ threadId: z.string().trim().min(1) }).strict(),
    output: z.object({ ok: z.boolean() }),
  },
});

export type BotPatch = z.infer<typeof BotPatchSchema>;
export type ReasoningLevelValue = z.infer<typeof ReasoningLevel>;
