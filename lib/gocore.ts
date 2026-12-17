/**
 * Thin shim over the Go pure core (`bin/bots-core`, sources in
 * `go/bots-core/`). Per-call spawn: the binary exits when done, so it
 * costs nothing while idle. Every function here throws `GoCoreError` on
 * any failure (missing binary, timeout, bad output) and the caller in
 * `server.ts` falls back to the TypeScript twins in `bots.ts`, warning
 * once per plugin load. This module only ever execs `bin/bots-core`
 * itself; it never runs user commands.
 *
 * Wired call sites (slice 1): `rowToBot` on the startup cache fill and
 * `sortChats` in the `listChats` read path. Both are read paths where a
 * single spawn is amortized (once per plugin load, once per list RPC),
 * not per-turn hot loops. Write paths, CUA, thread spawn/list, mention
 * registration, and `mirrorBotFiles` stay in TypeScript.
 */
import { spawn } from "node:child_process";
import { accessSync, constants } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { Bot, BotRow, ChatSortable } from "../bots.js";

export class GoCoreError extends Error {
  override readonly name = "GoCoreError";
}

export const GO_CORE_TIMEOUT_MS = 5_000;
/**
 * Stdout ceiling. A `rowToBot` reply carries at most instructions
 * (3500 chars), memory (3000), and settings (16384 serialized) plus
 * small fixed fields; a `sortChats` reply carries at most one list of
 * chat summaries (the handler lists at most 200 threads). 4 MiB is over
 * 100x that legitimate size and only bounds garbage output; anything
 * larger throws and the caller falls back to TypeScript.
 */
export const GO_CORE_MAX_BUFFER = 4 * 1024 * 1024;
/** Stderr retained for diagnostics; excess drains without blocking. */
const STDERR_RETAIN_BYTES = 64 * 1024;
/** Grace after SIGTERM before SIGKILL escalation. */
const KILL_GRACE_MS = 500;

let cachedBin: string | null = null;
let cachedEnvBin: string | undefined;

/**
 * Find the Go binary. Order: `BOTS_CORE_BIN`, then `bin/bots-core`
 * relative to this module (covers both source layout `lib/` and the
 * bundled `dist/` layout), then `./bin/bots-core` under the working
 * directory. A successful probe is cached for the life of the plugin
 * load; failures are re-probed on the next call so building the binary
 * late still works. Unlike ballast-core there is no platform gate: the
 * core is pure computation, so a binary built for the host OS works.
 */
export function resolveGoCoreBin(): string {
  const envBin = process.env.BOTS_CORE_BIN;
  if (envBin !== undefined && envBin !== "") {
    if (cachedBin !== null && cachedEnvBin === envBin) return cachedBin;
    cachedEnvBin = envBin;
    cachedBin = resolve(envBin);
    return cachedBin;
  }
  if (cachedBin !== null && cachedEnvBin === undefined) return cachedBin;

  const moduleDir = dirname(fileURLToPath(import.meta.url));
  const candidates = [
    join(moduleDir, "..", "bin", "bots-core"),
    join(moduleDir, "bin", "bots-core"),
    join(moduleDir, "..", "..", "bin", "bots-core"),
    join(process.cwd(), "bin", "bots-core"),
  ];
  for (const candidate of candidates) {
    try {
      accessSync(candidate, constants.R_OK | constants.X_OK);
      cachedEnvBin = undefined;
      cachedBin = candidate;
      return candidate;
    } catch {
      // Keep probing the next candidate.
    }
  }
  throw new GoCoreError(`bots-core binary not found (looked in ${candidates.join(", ")})`);
}

function parseGoCoreOutput<T>(subcommand: string, stdout: string): T {
  const line = stdout.trim().split("\n")[0] ?? "";
  try {
    return JSON.parse(line) as T;
  } catch (cause) {
    throw new GoCoreError(
      `bots-core ${subcommand} returned unparseable output: ${
        cause instanceof Error ? cause.message : String(cause)
      }`,
    );
  }
}

/**
 * Spawn `bots-core <subcommand>`, write `input` to its stdin, and read
 * one JSON value from stdout. Stdin is written explicitly via `spawn`
 * (the ballast slice-1 stdin path): `execFile`'s `input` option is not
 * honoured by this Node version, and the child would block reading an
 * inherited stdin. Timeout and buffer ceilings are enforced by hand,
 * with SIGTERM escalating to SIGKILL after a grace period so a hung
 * child cannot leak past the deadline.
 */
async function runGoCoreWithStdin<T>(
  subcommand: string,
  input: string,
  timeoutMs: number,
): Promise<T> {
  const bin = resolveGoCoreBin();
  const stdout = await new Promise<string>((resolvePromise, rejectPromise) => {
    const child = spawn(bin, [subcommand], { stdio: ["pipe", "pipe", "pipe"] });
    const outChunks: Buffer[] = [];
    const errChunks: Buffer[] = [];
    let outBytes = 0;
    let errBytes = 0;
    let settled = false;
    let closed = false;
    let killTimer: ReturnType<typeof setTimeout> | null = null;
    const killChild = (): void => {
      try {
        child.kill("SIGTERM");
      } catch {
        // Child already gone; the close handler owns final cleanup.
      }
      // Escalate if the child ignores SIGTERM. This timer deliberately
      // outlives settlement: fail() only stops the timeout timer, and
      // close() clears this one, so a hung child cannot leak past grace.
      if (killTimer !== null) return;
      killTimer = setTimeout(() => {
        killTimer = null;
        if (!closed) {
          try {
            child.kill("SIGKILL");
          } catch {
            // Already reaped between the check and the kill.
          }
        }
      }, KILL_GRACE_MS);
      killTimer.unref?.();
    };
    const fail = (cause: unknown): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      rejectPromise(
        cause instanceof GoCoreError
          ? cause
          : new GoCoreError(
              `bots-core ${subcommand} failed: ${cause instanceof Error ? cause.message : String(cause)}`,
            ),
      );
    };
    const timer = setTimeout(() => {
      killChild();
      fail(new GoCoreError(`bots-core ${subcommand} timed out after ${timeoutMs}ms`));
    }, timeoutMs);
    child.on("error", (cause) => {
      killChild();
      fail(cause);
    });
    child.stdout.on("data", (chunk: Buffer) => {
      if (settled) return;
      outBytes += chunk.length;
      if (outBytes > GO_CORE_MAX_BUFFER) {
        killChild();
        fail(new GoCoreError(`bots-core ${subcommand} exceeded max output buffer`));
        return;
      }
      outChunks.push(chunk);
    });
    child.stderr.on("data", (chunk: Buffer) => {
      // Retain only the first 64 KiB for diagnostics (the exit path
      // slices 200 chars); keep draining so a flooding child never
      // blocks on the pipe, and stop retaining entirely once settled.
      if (settled || errBytes >= STDERR_RETAIN_BYTES) return;
      const keep = Math.min(chunk.length, STDERR_RETAIN_BYTES - errBytes);
      errChunks.push(chunk.subarray(0, keep));
      errBytes += keep;
    });
    child.on("close", (code) => {
      closed = true;
      clearTimeout(timer);
      if (killTimer !== null) {
        clearTimeout(killTimer);
        killTimer = null;
      }
      if (settled) return;
      settled = true;
      if (code !== 0) {
        const stderr = Buffer.concat(errChunks).toString("utf8").trim().slice(0, 200);
        rejectPromise(
          new GoCoreError(
            `bots-core ${subcommand} failed with exit code ${code}${stderr === "" ? "" : ` (${stderr})`}`,
          ),
        );
        return;
      }
      resolvePromise(Buffer.concat(outChunks).toString("utf8"));
    });
    child.stdin.on("error", (cause) => {
      killChild();
      fail(cause);
    });
    child.stdin.end(input);
  });
  return parseGoCoreOutput<T>(subcommand, stdout);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

/**
 * Convert a database row with the Go `row-to-bot` subcommand, mirroring
 * `rowToBot` in `bots.ts`. Throws `GoCoreError` on any failure or on an
 * output whose shape does not match the row that went in; the caller
 * falls back to the TypeScript `rowToBot`.
 */
export async function rowToBotGoCore(row: BotRow): Promise<Bot> {
  const out = await runGoCoreWithStdin<unknown>(
    "row-to-bot",
    JSON.stringify({ row }),
    GO_CORE_TIMEOUT_MS,
  );
  if (
    !isRecord(out) ||
    out.id !== row.id ||
    typeof out.name !== "string" ||
    typeof out.role !== "string" ||
    typeof out.emoji !== "string" ||
    !(out.avatar === null || isRecord(out.avatar)) ||
    typeof out.instructions !== "string" ||
    typeof out.memory !== "string" ||
    !isRecord(out.settings) ||
    typeof out.providerId !== "string" ||
    typeof out.model !== "string" ||
    !(typeof out.reasoningLevel === "string" || out.reasoningLevel === null) ||
    !(typeof out.projectId === "string" || out.projectId === null) ||
    !(typeof out.hostId === "string" || out.hostId === null) ||
    !(typeof out.sectionId === "string" || out.sectionId === null) ||
    !isFiniteNumber(out.sortOrder) ||
    !(out.launchPreset === null || isRecord(out.launchPreset)) ||
    typeof out.cuaEnabled !== "boolean" ||
    !(out.cuaSandboxMode === "dedicated" || out.cuaSandboxMode === "proto") ||
    !(typeof out.cuaSandboxName === "string" || out.cuaSandboxName === null) ||
    !isFiniteNumber(out.cuaCpu) ||
    !isFiniteNumber(out.cuaMemoryMb) ||
    typeof out.cuaBrowser !== "boolean" ||
    !(out.status === "draft" || out.status === "published") ||
    !isFiniteNumber(out.createdAt) ||
    !isFiniteNumber(out.updatedAt)
  ) {
    throw new GoCoreError("bots-core row-to-bot returned an incomplete bot object");
  }
  return out as unknown as Bot;
}

/**
 * Sort chats with the Go `sort-chats` subcommand, mirroring `sortChats`
 * in `bots.ts`. The Go side returns the same chat objects it was given,
 * reordered. Throws `GoCoreError` if the reply is not a permutation of
 * the input (by length and, when present, by `threadId`); the caller
 * falls back to the TypeScript `sortChats`.
 */
export async function sortChatsGoCore<T extends ChatSortable>(
  chats: readonly T[],
): Promise<T[]> {
  const out = await runGoCoreWithStdin<unknown>(
    "sort-chats",
    JSON.stringify({ chats }),
    GO_CORE_TIMEOUT_MS,
  );
  if (!Array.isArray(out) || out.length !== chats.length) {
    throw new GoCoreError("bots-core sort-chats returned the wrong number of chats");
  }
  for (const chat of out) {
    if (
      !isRecord(chat) ||
      !(isFiniteNumber(chat.pinnedAt) || chat.pinnedAt === null) ||
      !isFiniteNumber(chat.updatedAt)
    ) {
      throw new GoCoreError("bots-core sort-chats returned a malformed chat object");
    }
  }
  const inputIds = chats.map((chat) =>
    isRecord(chat) && typeof chat.threadId === "string" ? chat.threadId : null,
  );
  if (inputIds.every((id) => id !== null)) {
    const want = [...inputIds].sort();
    const got = out
      .map((chat) => (isRecord(chat) && typeof chat.threadId === "string" ? chat.threadId : null))
      .sort();
    if (want.length !== got.length || want.some((id, index) => id !== got[index])) {
      throw new GoCoreError("bots-core sort-chats returned chats that are not a permutation");
    }
  }
  return out as T[];
}
