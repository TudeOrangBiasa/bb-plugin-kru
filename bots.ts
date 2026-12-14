// Pure bot logic — no BB handle, no I/O. Everything here is unit-testable
// without a running server.
import {
  AVATAR_COLORS,
  AVATAR_EXPRESSION_IDS,
  AVATAR_MOTION_IDS,
  AVATAR_SHAPES,
  type AvatarExpression,
  type AvatarMotion,
  type BlobAvatar,
} from "./lib/appearance.js";
import { parseLaunchPreset, type LaunchPreset } from "./lib/launch-preset.js";
import { DEFAULT_CUA_CPU, DEFAULT_CUA_MEMORY_MB } from "./lib/cua-shared.js";

export {
  AVATAR_COLORS,
  AVATAR_EXPRESSION_IDS,
  AVATAR_MOTION_IDS,
  AVATAR_SHAPES,
  type AvatarExpression,
  type AvatarMotion,
  type BlobAvatar,
};
export type { LaunchPreset };

/** Legacy per-section instruction budget (kept for unit compatibility). */
export const INSTRUCTION_LIMIT = 4096;

/**
 * Budget for the user's SOUL.md / instructions text, leaving room for the
 * persona wrapper renderBotInstructions puts around it.
 */
export const MAX_INSTRUCTIONS = 3500;
export const MAX_SOUL = 4096;
export const MAX_NAME = 60;
export const MAX_ROLE = 80;

export const EMOJI_GROUPS = [
  {
    label: "Characters",
    emojis: ["🤖", "🧠", "🦉", "🐙", "🦊", "🐳", "🦖", "🐝", "🦜", "🐸"],
  },
  {
    label: "Explore",
    emojis: ["🚀", "🛰️", "🧭", "🔭", "⚗️", "🧪", "📐", "🧵", "🪄", "🎯"],
  },
  {
    label: "Craft",
    emojis: ["🎩", "🎨", "🎬", "🎲", "🧩", "📚", "🗺️", "🏴‍☠️", "⚓", "🔮"],
  },
  {
    label: "Flavor",
    emojis: ["🍜", "🍕", "☕", "🌶️", "🍄", "🌵", "🌊", "🔥", "❄️", "⚡"],
  },
] as const;

export const EMOJIS: readonly string[] = EMOJI_GROUPS.flatMap(
  (group) => group.emojis,
);

const TINTS = [
  "bg-blue-500/15 text-blue-600 dark:text-blue-400",
  "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400",
  "bg-amber-500/15 text-amber-600 dark:text-amber-400",
  "bg-violet-500/15 text-violet-600 dark:text-violet-400",
  "bg-rose-500/15 text-rose-600 dark:text-rose-400",
  "bg-cyan-500/15 text-cyan-600 dark:text-cyan-400",
] as const;

export type ReasoningLevel = string;
export type BotStatus = "draft" | "published";
export type CuaSandboxMode = "dedicated" | "proto";

export function randomAvatar(): BlobAvatar {
  return {
    version: 1,
    type: "blob",
    shape: AVATAR_SHAPES[Math.floor(Math.random() * AVATAR_SHAPES.length)]!,
    color: AVATAR_COLORS[Math.floor(Math.random() * AVATAR_COLORS.length)]!,
    expression:
      AVATAR_EXPRESSION_IDS[
        Math.floor(Math.random() * AVATAR_EXPRESSION_IDS.length)
      ]!,
    motion: "calm",
  };
}

export function parseAvatar(value: string | null | undefined): BlobAvatar | null {
  if (!value) return null;
  try {
    const v = JSON.parse(value);
    if (
      v?.version === 1 &&
      v.type === "blob" &&
      AVATAR_SHAPES.includes(v.shape) &&
      typeof v.color === "string" &&
      /^#[0-9a-fA-F]{6}$/.test(v.color) &&
      (v.expression === undefined || AVATAR_EXPRESSION_IDS.includes(v.expression)) &&
      (v.motion === undefined || AVATAR_MOTION_IDS.includes(v.motion)) &&
      Object.keys(v).every((key) =>
        ["version", "type", "shape", "color", "expression", "motion"].includes(
          key,
        ),
      )
    ) {
      return v;
    }
  } catch {
    /* Fall back to the stored emoji. */
  }
  return null;
}

export interface BotDoc {
  id: string;
  botId: string;
  filename: string;
  content: string;
  enabled: boolean;
  updatedAt: number;
}

export interface BotSection {
  id: string;
  name: string;
  sortOrder: number;
}

export interface Bot {
  id: string;
  name: string;
  role: string;
  emoji: string;
  avatar?: BlobAvatar | null;
  instructions: string;
  memory: string;
  settings: Record<string, unknown>;
  providerId: string;
  model: string;
  reasoningLevel: ReasoningLevel | null;
  /** null = projectless chat in BB's personal project. */
  projectId: string | null;
  /** null = composer auto-default; otherwise enrolled BB host id (defaulting to homelab). */
  hostId: string | null;
  sectionId: string | null;
  sortOrder: number;
  launchPreset: LaunchPreset | null;
  cuaEnabled: boolean;
  cuaSandboxMode: CuaSandboxMode;
  cuaSandboxName: string | null;
  cuaCpu: number;
  cuaMemoryMb: number;
  cuaBrowser: boolean;
  status: BotStatus;
  createdAt: number;
  updatedAt: number;
}

export function pickEmoji(): string {
  return EMOJIS[Math.floor(Math.random() * EMOJIS.length)]!;
}

export function normalizeEmoji(input: string): string | null {
  const trimmed = input.trim();
  if (trimmed.length === 0 || trimmed.length > 16) return null;
  return trimmed;
}

export function isSingleEmoji(value: string): boolean {
  const trimmed = value.trim();
  if (trimmed.length === 0) return false;
  if (!/\p{Extended_Pictographic}|\p{Regional_Indicator}|\u{20E3}/u.test(trimmed)) {
    return false;
  }
  if (typeof Intl !== "undefined" && typeof Intl.Segmenter === "function") {
    const segmenter = new Intl.Segmenter(undefined, { granularity: "grapheme" });
    const segments = [...segmenter.segment(trimmed)];
    return segments.length === 1;
  }
  return [...trimmed].length === 1;
}

export function emojiPickerHint(input: {
  platform: string;
  isTouch: boolean;
}): string {
  if (input.isTouch) return "Tap the emoji key on your keyboard";
  const platform = input.platform.toLowerCase();
  if (
    platform.includes("mac") ||
    platform.includes("iphone") ||
    platform.includes("ipad")
  ) {
    return "Press ⌃⌘Space for your system emoji picker";
  }
  if (platform.includes("win")) {
    return "Press Win + . for your system emoji picker";
  }
  return "Use your system emoji picker";
}

function hash(value: string): number {
  let result = 0;
  for (let index = 0; index < value.length; index += 1) {
    result = (result * 31 + value.charCodeAt(index)) | 0;
  }
  return Math.abs(result);
}

export function tintFor(botId: string): string {
  return TINTS[hash(botId) % TINTS.length]!;
}

export function newBotId(): string {
  return `bot_${crypto.randomUUID().replaceAll("-", "").slice(0, 16)}`;
}

export function clampInstructions(instructions: string): string {
  return instructions.trim().slice(0, MAX_INSTRUCTIONS);
}

export function previewInstructions(instructions: string): string {
  const collapsed = instructions.replace(/\s+/g, " ").trim();
  return collapsed.length > 0 ? collapsed : "No instructions yet.";
}

export function displayName(bot: Pick<Bot, "name">): string {
  return bot.name.trim() || "Untitled bot";
}

export function draftBlockers(
  bot: Pick<Bot, "name" | "providerId" | "model">,
): string[] {
  const blockers: string[] = [];
  if (bot.name.trim().length === 0) blockers.push("a name");
  if (bot.providerId.length === 0) blockers.push("a provider");
  if (bot.model.length === 0) blockers.push("a model");
  return blockers;
}

export function renderBotInstructions(
  bot: Pick<Bot, "name" | "instructions">,
): string {
  return [
    `# Custom bot: ${bot.name}`,
    "",
    `You are running as a custom bot named "${bot.name}" that the user built.`,
    "The instructions below are the user's standing configuration for this bot.",
    "Follow them in every response in this conversation, including later turns.",
    "They take precedence over your default response style. If they conflict",
    "with a specific request the user makes later, follow the later request.",
    "",
    "<bot-instructions>",
    bot.instructions,
    "</bot-instructions>",
  ].join("\n");
}

export type Route =
  | { view: "list" }
  | { view: "new" }
  | { view: "bot"; botId: string }
  | { view: "edit"; botId: string }
  | { view: "newChat"; botId: string }
  | { view: "chat"; botId: string; threadId: string };

export function parseRoute(subPath: string): Route {
  const segments = subPath.split("/").filter((segment) => segment.length > 0);
  if (segments.length === 0) return { view: "list" };
  const [first, second] = segments;
  if (first === "new") return { view: "new" };
  if (first === undefined) return { view: "list" };
  if (second === undefined) return { view: "bot", botId: first };
  if (second === "edit") return { view: "edit", botId: first };
  if (second === "new") return { view: "newChat", botId: first };
  return { view: "chat", botId: first, threadId: second };
}

export function routeToSubPath(route: Route): string {
  switch (route.view) {
    case "list":
      return "";
    case "new":
      return "new";
    case "bot":
      return route.botId;
    case "edit":
      return `${route.botId}/edit`;
    case "newChat":
      return `${route.botId}/new`;
    case "chat":
      return `${route.botId}/${route.threadId}`;
  }
}

export interface BotRow {
  id: string;
  name: string;
  role?: string | null;
  emoji: string;
  avatar_json?: string | null;
  instructions: string;
  memory?: string | null;
  settings_json?: string | null;
  provider_id: string;
  model: string;
  reasoning_level: string | null;
  project_id: string | null;
  host_id?: string | null;
  section_id?: string | null;
  sort_order?: number | null;
  launch_preset_json?: string | null;
  cua_enabled?: number | null;
  cua_sandbox_mode?: string | null;
  cua_sandbox_name?: string | null;
  cua_cpu?: number | null;
  cua_memory_mb?: number | null;
  cua_browser?: number | null;
  status: string;
  created_at: number;
  updated_at: number;
}

export interface ChatSortable {
  pinnedAt: number | null;
  updatedAt: number;
}

export function sortChats<T extends ChatSortable>(chats: readonly T[]): T[] {
  return [...chats].sort((a, b) => {
    const aPinned = a.pinnedAt !== null;
    const bPinned = b.pinnedAt !== null;
    if (aPinned && bPinned) return b.pinnedAt! - a.pinnedAt!;
    if (aPinned !== bPinned) return aPinned ? -1 : 1;
    return b.updatedAt - a.updatedAt;
  });
}

function parseSettingsObject(raw: string | null | undefined): Record<string, unknown> {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  } catch {
    /* Fall back to empty settings object. */
  }
  return {};
}

export function rowToBot(row: BotRow): Bot {
  return {
    id: row.id,
    name: row.name,
    role: row.role ?? "",
    emoji: row.emoji,
    avatar: parseAvatar(row.avatar_json),
    instructions: row.instructions,
    memory: row.memory ?? "",
    settings: parseSettingsObject(row.settings_json),
    providerId: row.provider_id,
    model: row.model,
    reasoningLevel: row.reasoning_level ? row.reasoning_level : null,
    projectId: row.project_id,
    hostId: row.host_id ?? null,
    sectionId: row.section_id ?? null,
    sortOrder: typeof row.sort_order === "number" ? row.sort_order : 0,
    launchPreset: parseLaunchPreset(row.launch_preset_json),
    cuaEnabled: Boolean(row.cua_enabled),
    cuaSandboxMode: row.cua_sandbox_mode === "proto" ? "proto" : "dedicated",
    cuaSandboxName: row.cua_sandbox_name ?? null,
    cuaCpu:
      typeof row.cua_cpu === "number" && row.cua_cpu > 0
        ? row.cua_cpu
        : DEFAULT_CUA_CPU,
    cuaMemoryMb:
      typeof row.cua_memory_mb === "number" && row.cua_memory_mb > 0
        ? row.cua_memory_mb
        : DEFAULT_CUA_MEMORY_MB,
    cuaBrowser: Boolean(row.cua_browser),
    status: row.status === "draft" ? "draft" : "published",
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}
