export const DEFAULT_CUA_MAX_CONCURRENT = 2;
export const DEFAULT_CUA_MIN_HEADROOM_MB = 8192;
export const DEFAULT_CUA_CPU = 2;
export const DEFAULT_CUA_MEMORY_MB = 2048;
export const DEFAULT_CUA_SANDBOX_MODE = "proto" as const;

export const MEMORY_MAX_CHARS = 3000;
export const DOC_MAX_CHARS = 32768;
export const SETTINGS_MAX_CHARS = 16384;

export function sanitizeSandboxName(raw: string): string {
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 32);
  if (cleaned.length >= 2 && /^[a-z0-9]/.test(cleaned)) return cleaned;
  return "bot-sandbox";
}

export function resolveSandboxName(input: {
  botId: string;
  mode: "dedicated" | "proto";
  customName?: string | null;
}): string {
  if (input.mode === "proto") return "proto";
  if (input.customName && input.customName.trim()) {
    return sanitizeSandboxName(input.customName);
  }
  const suffix = input.botId.replace(/^bot_/, "").slice(0, 10).toLowerCase();
  return sanitizeSandboxName(`bot-${suffix}`);
}
