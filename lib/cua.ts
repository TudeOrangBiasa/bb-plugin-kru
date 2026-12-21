import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";

import {
  DEFAULT_CUA_CPU,
  DEFAULT_CUA_MAX_CONCURRENT,
  DEFAULT_CUA_MEMORY_MB,
  DEFAULT_CUA_MIN_HEADROOM_MB,
  DEFAULT_CUA_SANDBOX_MODE,
  resolveSandboxName,
  sanitizeSandboxName,
} from "./cua-shared.js";

const execFileAsync = promisify(execFile);

export {
  DEFAULT_CUA_CPU,
  DEFAULT_CUA_MAX_CONCURRENT,
  DEFAULT_CUA_MEMORY_MB,
  DEFAULT_CUA_MIN_HEADROOM_MB,
  DEFAULT_CUA_SANDBOX_MODE,
  resolveSandboxName,
  sanitizeSandboxName,
};
export const CUA_BIN = join(homedir(), ".local/bin/cua");

export interface CuaPolicy {
  maxConcurrentSandboxes: number;
  minHeadroomMb: number;
  sshTarget: string;
}

export interface CuaSandboxInfo {
  id: string;
  name: string;
  state: string;
  status: string;
  kind: string;
  runtime: string;
  sizeBytes: number;
}

export interface CuaComputeStatus {
  reachable: boolean;
  error: string | null;
  totalRamMb: number;
  availableRamMb: number;
  runningCount: number;
  maxConcurrentSandboxes: number;
  minHeadroomMb: number;
  canStartAnother: boolean;
  headroomReason: string | null;
  sandboxes: CuaSandboxInfo[];
}

export type CuaCommandRunner = (
  command: string,
  timeoutMs?: number,
) => Promise<{ stdout: string; stderr: string; exitCode: number }>;

export function defaultPolicy(overrides?: Partial<CuaPolicy>): CuaPolicy {
  return {
    maxConcurrentSandboxes: overrides?.maxConcurrentSandboxes ?? DEFAULT_CUA_MAX_CONCURRENT,
    minHeadroomMb: overrides?.minHeadroomMb ?? DEFAULT_CUA_MIN_HEADROOM_MB,
    sshTarget: overrides?.sshTarget ?? "homelab-lan",
  };
}

export function shellQuote(value: string): string {
  return `'${value.replaceAll("'", "'\\''")}'`;
}

export function createHomelabRunner(sshTarget = "homelab-lan"): CuaCommandRunner {
  const isLocalHomelab = existsSync(CUA_BIN);
  return async (command: string, timeoutMs = 60_000) => {
    try {
      const result = isLocalHomelab
        ? await execFileAsync("bash", ["-lc", command], {
            timeout: timeoutMs,
            maxBuffer: 8 * 1024 * 1024,
          })
        : await execFileAsync(
            "ssh",
            [
              "-o",
              "BatchMode=yes",
              "-o",
              "ConnectTimeout=6",
              sshTarget,
              command,
            ],
            { timeout: timeoutMs, maxBuffer: 8 * 1024 * 1024 },
          );
      return { stdout: result.stdout ?? "", stderr: result.stderr ?? "", exitCode: 0 };
    } catch (error) {
      const err = error as {
        stdout?: string;
        stderr?: string;
        code?: number | string;
        message?: string;
      };
      return {
        stdout: err.stdout ?? "",
        stderr: err.stderr || err.message || "Command failed",
        exitCode: typeof err.code === "number" ? err.code : 1,
      };
    }
  };
}

export function parseComputeProbe(
  stdout: string,
  policy: CuaPolicy,
): CuaComputeStatus {
  const lines = stdout
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  const memLine = lines[0] ?? "";
  const [totalStr, availStr] = memLine.split(/\s+/);
  const totalRamMb = Number.parseInt(totalStr ?? "0", 10) || 0;
  const availableRamMb = Number.parseInt(availStr ?? "0", 10) || 0;
  const jsonText = lines.slice(1).join("\n");
  const rawList = jsonText ? (JSON.parse(jsonText) as Array<Record<string, unknown>>) : [];
  const sandboxes: CuaSandboxInfo[] = rawList.map((entry) => ({
    id: String(entry.id ?? ""),
    name: String(entry.name ?? ""),
    state: String(entry.state ?? "unknown"),
    status: String(entry.status ?? "unknown"),
    kind: String(entry.kind ?? "container"),
    runtime: String(entry.runtime ?? "runc"),
    sizeBytes: typeof entry.size_bytes === "number" ? entry.size_bytes : 0,
  }));
  const runningCount = sandboxes.filter((sb) => sb.state === "running").length;
  let headroomReason: string | null = null;
  if (runningCount >= policy.maxConcurrentSandboxes) {
    headroomReason = `Limit reached: ${runningCount}/${policy.maxConcurrentSandboxes} CUA sandboxes running on homelab. Suspend an idle sandbox first.`;
  } else if (totalRamMb > 0 && availableRamMb < policy.minHeadroomMb) {
    headroomReason = `Low homelab RAM headroom: ${availableRamMb} MB available (minimum ${policy.minHeadroomMb} MB required).`;
  }
  return {
    reachable: true,
    error: null,
    totalRamMb,
    availableRamMb,
    runningCount,
    maxConcurrentSandboxes: policy.maxConcurrentSandboxes,
    minHeadroomMb: policy.minHeadroomMb,
    canStartAnother: headroomReason === null,
    headroomReason,
    sandboxes,
  };
}

export function createCuaClient(
  runner: CuaCommandRunner = createHomelabRunner(),
  getPolicy: () => CuaPolicy = () => defaultPolicy(),
) {
  async function status(): Promise<CuaComputeStatus> {
    const policy = getPolicy();
    const res = await runner(
      `free -m | awk '/^Mem:/ {print $2, $7}'; ${CUA_BIN} sb ls --json`,
      15_000,
    );
    if (res.exitCode !== 0) {
      return {
        reachable: false,
        error: res.stderr.trim() || "Unable to reach homelab CUA",
        totalRamMb: 0,
        availableRamMb: 0,
        runningCount: 0,
        maxConcurrentSandboxes: policy.maxConcurrentSandboxes,
        minHeadroomMb: policy.minHeadroomMb,
        canStartAnother: false,
        headroomReason: "Homelab is unreachable.",
        sandboxes: [],
      };
    }
    try {
      return parseComputeProbe(res.stdout, policy);
    } catch (error) {
      return {
        reachable: false,
        error: error instanceof Error ? error.message : String(error),
        totalRamMb: 0,
        availableRamMb: 0,
        runningCount: 0,
        maxConcurrentSandboxes: policy.maxConcurrentSandboxes,
        minHeadroomMb: policy.minHeadroomMb,
        canStartAnother: false,
        headroomReason: "Failed to parse homelab CUA status.",
        sandboxes: [],
      };
    }
  }

  async function ensureSandbox(input: {
    name: string;
    cpu: number;
    memoryMb: number;
    browser: boolean;
  }): Promise<{ ok: boolean; sandbox: CuaSandboxInfo | null; compute: CuaComputeStatus; message: string }> {
    const name = sanitizeSandboxName(input.name);
    const compute = await status();
    if (!compute.reachable) {
      throw new Error(compute.error ?? "Homelab CUA is unreachable");
    }
    const existing = compute.sandboxes.find((sb) => sb.name === name);
    if (existing && existing.state === "running") {
      return { ok: true, sandbox: existing, compute, message: `Sandbox ${name} is already running.` };
    }
    if (!compute.canStartAnother) {
      throw new Error(compute.headroomReason ?? "Insufficient homelab compute headroom");
    }
    if (existing) {
      const resume = await runner(`${CUA_BIN} sb resume ${shellQuote(name)} --json`, 60_000);
      if (resume.exitCode !== 0) {
        const restart = await runner(`${CUA_BIN} sb restart ${shellQuote(name)} --json`, 60_000);
        if (restart.exitCode !== 0) {
          throw new Error(restart.stderr.trim() || resume.stderr.trim() || `Failed to start sandbox ${name}`);
        }
      }
      const nextCompute = await status();
      return {
        ok: true,
        sandbox: nextCompute.sandboxes.find((sb) => sb.name === name) ?? null,
        compute: nextCompute,
        message: `Resumed sandbox ${name}.`,
      };
    }
    const cpu = Math.min(4, Math.max(1, Math.round(input.cpu)));
    const mem = Math.min(4096, Math.max(1024, Math.round(input.memoryMb)));
    const browserFlag = input.browser ? " --browser" : "";
    const create = await runner(
      `${CUA_BIN} sb create linux --name ${shellQuote(name)} --cpu ${cpu} --memory ${mem}MB --wait desktop${browserFlag} --json`,
      120_000,
    );
    if (create.exitCode !== 0) {
      throw new Error(create.stderr.trim() || create.stdout.trim() || `Failed to create sandbox ${name}`);
    }
    const nextCompute = await status();
    return {
      ok: true,
      sandbox: nextCompute.sandboxes.find((sb) => sb.name === name) ?? null,
      compute: nextCompute,
      message: `Created and started sandbox ${name} (${cpu} vCPU, ${mem} MB RAM).`,
    };
  }

  async function suspendSandbox(rawName: string): Promise<CuaComputeStatus> {
    const name = sanitizeSandboxName(rawName);
    const res = await runner(`${CUA_BIN} sb suspend ${shellQuote(name)} --json`, 45_000);
    if (res.exitCode !== 0) {
      throw new Error(res.stderr.trim() || `Failed to suspend sandbox ${name}`);
    }
    return status();
  }

  async function deleteSandbox(rawName: string): Promise<CuaComputeStatus> {
    const name = sanitizeSandboxName(rawName);
    if (name === "proto") {
      throw new Error("Refusing to delete the shared baseline 'proto' sandbox.");
    }
    const res = await runner(`${CUA_BIN} sb rm -f ${shellQuote(name)}`, 45_000);
    if (res.exitCode !== 0) {
      throw new Error(res.stderr.trim() || `Failed to delete sandbox ${name}`);
    }
    return status();
  }

  async function execInSandbox(
    rawName: string,
    command: string,
    timeoutSec = 60,
  ): Promise<{ exitCode: number; output: string }> {
    const name = sanitizeSandboxName(rawName);
    const boundedTimeout = Math.min(180, Math.max(5, Math.round(timeoutSec)));
    const res = await runner(
      `${CUA_BIN} sb exec ${shellQuote(name)} --timeout ${boundedTimeout} -- ${shellQuote(command)}`,
      (boundedTimeout + 10) * 1000,
    );
    const combined = [res.stdout, res.stderr].filter(Boolean).join("\n").trim();
    return {
      exitCode: res.exitCode,
      output: combined.slice(0, 16_000),
    };
  }

  async function screenshot(rawName: string): Promise<{ mimeType: "image/png"; base64: string }> {
    const name = sanitizeSandboxName(rawName);
    const tmpPath = `/tmp/bb-cua-shot-${name}-${Date.now()}.png`;
    const res = await runner(
      `${CUA_BIN} sb screenshot ${shellQuote(name)} -o ${shellQuote(tmpPath)} >/dev/null && base64 -w 0 ${shellQuote(tmpPath)} && rm -f ${shellQuote(tmpPath)}`,
      30_000,
    );
    if (res.exitCode !== 0 || !res.stdout.trim()) {
      throw new Error(res.stderr.trim() || `Failed to capture screenshot from ${name}`);
    }
    return { mimeType: "image/png", base64: res.stdout.trim() };
  }

  async function mcpTools(rawName: string): Promise<string> {
    const name = sanitizeSandboxName(rawName);
    const res = await runner(`${CUA_BIN} sb mcp ${shellQuote(name)} env tools --json`, 20_000);
    if (res.exitCode !== 0) {
      throw new Error(res.stderr.trim() || `Failed to list MCP tools for ${name}`);
    }
    return res.stdout.trim().slice(0, 24_000);
  }

  async function mcpCall(
    rawName: string,
    toolName: string,
    args: Record<string, unknown>,
  ): Promise<string> {
    const name = sanitizeSandboxName(rawName);
    if (!/^[a-zA-Z0-9_-]{1,80}$/.test(toolName)) {
      throw new Error("Invalid CUA MCP tool name");
    }
    const res = await runner(
      `${CUA_BIN} sb mcp ${shellQuote(name)} env call ${shellQuote(toolName)} ${shellQuote(JSON.stringify(args))} --json`,
      45_000,
    );
    if (res.exitCode !== 0) {
      throw new Error(res.stderr.trim() || res.stdout.trim() || `CUA MCP tool ${toolName} failed`);
    }
    return res.stdout.trim().slice(0, 24_000);
  }

  return {
    status,
    ensureSandbox,
    suspendSandbox,
    deleteSandbox,
    execInSandbox,
    screenshot,
    mcpTools,
    mcpCall,
  };
}

export type CuaClient = ReturnType<typeof createCuaClient>;
