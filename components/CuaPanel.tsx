import { useState } from "react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useBotsRpc, useQuery } from "@/components/use-query";
import { resolveSandboxName } from "@/lib/cua-shared";

export function CuaPanel({
  botId,
  cuaEnabled,
  onCuaEnabledChange,
  cuaSandboxMode,
  onCuaSandboxModeChange,
  cuaSandboxName,
  onCuaSandboxNameChange,
  cuaCpu,
  onCuaCpuChange,
  cuaMemoryMb,
  onCuaMemoryMbChange,
  cuaBrowser,
  onCuaBrowserChange,
}: {
  botId: string;
  cuaEnabled: boolean;
  onCuaEnabledChange: (next: boolean) => void;
  cuaSandboxMode: "dedicated" | "proto";
  onCuaSandboxModeChange: (next: "dedicated" | "proto") => void;
  cuaSandboxName: string;
  onCuaSandboxNameChange: (next: string) => void;
  cuaCpu: number;
  onCuaCpuChange: (next: number) => void;
  cuaMemoryMb: number;
  onCuaMemoryMbChange: (next: number) => void;
  cuaBrowser: boolean;
  onCuaBrowserChange: (next: boolean) => void;
}) {
  const rpc = useBotsRpc();
  const { data, isLoading, reload } = useQuery(
    () => rpc.call("cuaStatus", { botId }),
    `cua:${botId}`,
  );
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [screenshotUrl, setScreenshotUrl] = useState<string | null>(null);

  const effectiveSandbox = resolveSandboxName({
    botId,
    mode: cuaSandboxMode,
    customName: cuaSandboxName,
  });
  const compute = data?.compute ?? null;
  const botSandbox =
    compute?.sandboxes.find((sb) => sb.name === effectiveSandbox) ??
    data?.botSandbox ??
    null;

  async function runAction(
    label: string,
    fn: () => Promise<void>,
  ): Promise<void> {
    setBusyAction(label);
    try {
      await fn();
      reload();
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setBusyAction(null);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex items-start justify-between gap-3 rounded-lg border border-border bg-card p-3">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <span className="text-sm font-medium">
              Computer Use (Homelab CUA Sandbox)
            </span>
            {cuaEnabled ? (
              <Badge variant="secondary">Enabled</Badge>
            ) : (
              <Badge variant="outline">Off</Badge>
            )}
          </div>
          <p className="text-xs text-muted-foreground">
            Give this bot an isolated Linux desktop (Xfce + AT-SPI GUI driver +
            optional Chromium) on homelab so it can operate apps and browsers
            like Grok Bots.
          </p>
        </div>
        <label className="flex shrink-0 cursor-pointer items-center gap-2 text-xs font-medium">
          <input
            type="checkbox"
            className="size-4 accent-primary"
            checked={cuaEnabled}
            onChange={(e) => onCuaEnabledChange(e.target.checked)}
          />
          Enable CUA
        </label>
      </div>

      <div className="rounded-lg border border-border p-3 space-y-2">
        <div className="flex items-center justify-between">
          <span className="text-xs font-medium">Homelab Compute Headroom</span>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            className="h-6 px-2 text-xs"
            onClick={reload}
          >
            {isLoading ? "Checking…" : "Refresh"}
          </Button>
        </div>
        {compute === null ? (
          <p className="text-xs text-muted-foreground">
            Checking homelab RAM and active sandboxes…
          </p>
        ) : !compute.reachable ? (
          <p className="text-xs text-destructive">
            Homelab unreachable: {compute.error}
          </p>
        ) : (
          <div className="space-y-1.5 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2 text-muted-foreground">
              <span>
                RAM available:{" "}
                <strong className="text-foreground">
                  {(compute.availableRamMb / 1024).toFixed(1)} GB
                </strong>{" "}
                / {(compute.totalRamMb / 1024).toFixed(1)} GB (min headroom{" "}
                {(compute.minHeadroomMb / 1024).toFixed(1)} GB)
              </span>
              <span>
                Active sandboxes:{" "}
                <strong className="text-foreground">
                  {compute.runningCount} / {compute.maxConcurrentSandboxes}
                </strong>
              </span>
            </div>
            {compute.headroomReason ? (
              <p className="text-xs text-amber-600 dark:text-amber-400">
                {compute.headroomReason}
              </p>
            ) : (
              <p className="text-xs text-emerald-600 dark:text-emerald-400">
                Safe headroom available for starting another CUA sandbox.
              </p>
            )}
          </div>
        )}
      </div>

      {cuaEnabled ? (
        <div className="space-y-4 rounded-lg border border-border p-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label className="text-xs">Sandbox mode</Label>
              <Select
                value={cuaSandboxMode}
                onValueChange={(v) =>
                  onCuaSandboxModeChange(v as "dedicated" | "proto")
                }
              >
                <SelectTrigger className="h-8 text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="proto">
                    Shared baseline (proto) (recommended)
                  </SelectItem>
                  <SelectItem value="dedicated">
                    Dedicated computer per bot
                  </SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs">Sandbox name</Label>
              <Input
                className="h-8 font-mono text-xs"
                value={cuaSandboxMode === "proto" ? "proto" : cuaSandboxName}
                disabled={cuaSandboxMode === "proto"}
                placeholder={resolveSandboxName({
                  botId,
                  mode: "dedicated",
                })}
                onChange={(e) => onCuaSandboxNameChange(e.target.value)}
              />
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs">vCPU allocation</Label>
              <Select
                value={String(cuaCpu)}
                onValueChange={(v) => onCuaCpuChange(Number(v))}
                disabled={cuaSandboxMode === "proto"}
              >
                <SelectTrigger className="h-8 text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="1">1 vCPU</SelectItem>
                  <SelectItem value="2">2 vCPU (recommended)</SelectItem>
                  <SelectItem value="4">4 vCPU</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs">RAM cap</Label>
              <Select
                value={String(cuaMemoryMb)}
                onValueChange={(v) => onCuaMemoryMbChange(Number(v))}
                disabled={cuaSandboxMode === "proto"}
              >
                <SelectTrigger className="h-8 text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="1024">1024 MB (light)</SelectItem>
                  <SelectItem value="1536">1536 MB</SelectItem>
                  <SelectItem value="2048">2048 MB (recommended)</SelectItem>
                  <SelectItem value="3072">3072 MB</SelectItem>
                  <SelectItem value="4096">4096 MB (heavy)</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          <label className="flex items-center gap-2 text-xs text-muted-foreground">
            <input
              type="checkbox"
              className="accent-primary"
              checked={cuaBrowser}
              disabled={cuaSandboxMode === "proto"}
              onChange={(e) => onCuaBrowserChange(e.target.checked)}
            />
            Auto-launch Chromium inside this sandbox for browser automation
          </label>

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
            <div className="text-xs">
              <span className="text-muted-foreground">Target sandbox: </span>
              <code className="font-mono font-medium">{effectiveSandbox}</code>
              <span className="ml-2">
                {botSandbox ? (
                  <Badge
                    variant={
                      botSandbox.state === "running" ? "default" : "outline"
                    }
                  >
                    {botSandbox.state}
                  </Badge>
                ) : (
                  <Badge variant="outline">not created</Badge>
                )}
              </span>
            </div>

            <div className="flex flex-wrap gap-1.5">
              <Button
                type="button"
                size="sm"
                disabled={busyAction !== null}
                onClick={() =>
                  void runAction("start", async () => {
                    const res = await rpc.call("cuaEnsureSandbox", { botId });
                    toast.success(res.message);
                  })
                }
              >
                {busyAction === "start"
                  ? "Starting…"
                  : botSandbox?.state === "running"
                    ? "Check ready"
                    : botSandbox
                      ? "Resume"
                      : "Create & Start"}
              </Button>
              {botSandbox?.state === "running" ? (
                <>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={busyAction !== null}
                    onClick={() =>
                      void runAction("shot", async () => {
                        const res = await rpc.call("cuaScreenshot", { botId });
                        setScreenshotUrl(res.dataUrl);
                      })
                    }
                  >
                    {busyAction === "shot" ? "Capturing…" : "Screenshot"}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={busyAction !== null}
                    onClick={() =>
                      void runAction("suspend", async () => {
                        await rpc.call("cuaSuspendSandbox", { botId });
                        toast.success(`Suspended ${effectiveSandbox}`);
                      })
                    }
                  >
                    {busyAction === "suspend" ? "Suspending…" : "Suspend"}
                  </Button>
                </>
              ) : null}
              {botSandbox && effectiveSandbox !== "proto" ? (
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  className="text-destructive"
                  disabled={busyAction !== null}
                  onClick={() =>
                    void runAction("delete", async () => {
                      await rpc.call("cuaDeleteSandbox", { botId });
                      setScreenshotUrl(null);
                      toast.success(`Deleted sandbox ${effectiveSandbox}`);
                    })
                  }
                >
                  Delete sandbox
                </Button>
              ) : null}
            </div>
          </div>

          {screenshotUrl ? (
            <div className="space-y-1.5 border-t border-border pt-3">
              <div className="flex items-center justify-between text-xs text-muted-foreground">
                <span>Live desktop preview ({effectiveSandbox})</span>
                <button
                  type="button"
                  className="hover:text-foreground"
                  onClick={() => setScreenshotUrl(null)}
                >
                  Hide
                </button>
              </div>
              <img
                src={screenshotUrl}
                alt={`CUA sandbox ${effectiveSandbox} screenshot`}
                className="w-full rounded-md border border-border"
              />
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
