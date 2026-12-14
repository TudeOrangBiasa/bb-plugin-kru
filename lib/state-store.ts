import { createHash } from "node:crypto";
import { chmodSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { isAbsolute, join } from "node:path";

import {
  DOC_MAX_CHARS,
  MEMORY_MAX_CHARS,
  SETTINGS_MAX_CHARS,
} from "./cua-shared.js";

export { DOC_MAX_CHARS, MEMORY_MAX_CHARS, SETTINGS_MAX_CHARS };

export const MEMORY_LIMIT_ERROR =
  'MEMORY.md exceeds 3000 characters. Read it with bot_read_state({"target":"memory"}), condense it, then use bot_update_state({"target":"memory","action":"overwrite","content":"...","expectedSha256":"<sha256 from read>"}). The replacement must be at most 3000 characters.';

export function sha256(content: string): string {
  return createHash("sha256").update(content, "utf8").digest("hex");
}

export function validateMemory(content: string): string {
  if (content.length > MEMORY_MAX_CHARS) throw new Error(MEMORY_LIMIT_ERROR);
  return content;
}

export function memoryFacts(content: string): string[] {
  return content
    .split(/\r?\n/)
    .filter((line) => line.startsWith("- ") && line.length > 2)
    .map((line) => line.slice(2));
}

export function mutateMemory(
  content: string,
  action: "append" | "forget",
  fact: string,
): string {
  const normalizedFact = fact.trim();
  if (!normalizedFact || /[\r\n]/.test(normalizedFact)) {
    throw new Error("A memory fact must be a single non-empty line");
  }
  const line = `- ${normalizedFact}`;
  if (action === "append") {
    if (memoryFacts(content).includes(normalizedFact)) return content;
    const next = `${content}${content && !content.endsWith("\n") ? "\n" : ""}${line}\n`;
    validateMemory(next);
    return next;
  }
  return content
    .split(/(?<=\n)/)
    .filter((part) => part.replace(/\r?\n$/, "") !== line)
    .join("");
}

export function mutateSettings(
  current: Record<string, unknown>,
  action: "set" | "unset",
  payload: { values?: Record<string, unknown>; keys?: string[] },
): Record<string, unknown> {
  const entries = Object.entries(current);
  const next =
    action === "set"
      ? Object.fromEntries([...entries, ...Object.entries(payload.values ?? {})])
      : Object.fromEntries(
          entries.filter(([key]) => !(payload.keys ?? []).includes(key)),
        );
  const serialized = `${JSON.stringify(next, null, 2)}\n`;
  if (serialized.length > SETTINGS_MAX_CHARS) {
    throw new Error(`settings.json exceeds ${SETTINGS_MAX_CHARS} characters`);
  }
  return next;
}

export function sanitizeDocFilename(raw: string): string {
  const base = raw.trim().split(/[/\\]/).pop() ?? "";
  const cleaned = base.replace(/[^A-Za-z0-9._-]/g, "-").replace(/^\.+/, "");
  if (!cleaned) throw new Error("Provide a valid filename (for example USER.md)");
  const withExt = /\.[a-z0-9]+$/i.test(cleaned) ? cleaned : `${cleaned}.md`;
  return withExt.slice(0, 80);
}

export function isSoulFilename(filename: string): boolean {
  const lower = filename.trim().toLowerCase();
  return lower === "soul.md" || lower === "instructions.md";
}

export function isMemoryFilename(filename: string): boolean {
  return filename.trim().toLowerCase() === "memory.md";
}

export function isSettingsFilename(filename: string): boolean {
  return filename.trim().toLowerCase() === "settings.json";
}

/**
 * Mirrors bot private files (SOUL.md, MEMORY.md, settings.json, and extra docs)
 * inside the plugin's private data directory when a real disk path is configured.
 * SQLite remains the canonical source of truth; mirror errors never abort writes.
 */
export function mirrorBotFiles(input: {
  stateRootDir: string | null;
  botId: string;
  soul: string;
  memory: string;
  settings: Record<string, unknown>;
  docs: ReadonlyArray<{ filename: string; content: string }>;
}): void {
  const { stateRootDir, botId } = input;
  if (!stateRootDir || !isAbsolute(stateRootDir)) return;
  if (!/^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/.test(botId)) return;
  try {
    const botDir = join(stateRootDir, botId);
    const docsDir = join(botDir, "docs");
    mkdirSync(stateRootDir, { recursive: true, mode: 0o700 });
    mkdirSync(botDir, { recursive: true, mode: 0o700 });
    chmodSync(botDir, 0o700);
    writePrivateFile(join(botDir, "SOUL.md"), input.soul);
    writePrivateFile(join(botDir, "MEMORY.md"), input.memory);
    writePrivateFile(
      join(botDir, "settings.json"),
      `${JSON.stringify(input.settings, null, 2)}\n`,
    );
    rmSync(docsDir, { recursive: true, force: true });
    if (input.docs.length > 0) {
      mkdirSync(docsDir, { recursive: true, mode: 0o700 });
      for (const doc of input.docs) {
        const safeName = sanitizeDocFilename(doc.filename);
        writePrivateFile(join(docsDir, safeName), doc.content);
      }
    }
  } catch {
    // Best-effort export mirror; SQLite is authoritative.
  }
}

function writePrivateFile(path: string, content: string): void {
  try {
    const existing = readFileSync(path, "utf8");
    if (existing === content) return;
  } catch {
    // Missing or unreadable, write below.
  }
  writeFileSync(path, content, { encoding: "utf8", mode: 0o600 });
  chmodSync(path, 0o600);
}
