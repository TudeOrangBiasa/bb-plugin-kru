import { useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Icon } from "@/components/ui/icon";
import { useBotsRpc } from "@/components/use-query";

interface HostOption {
  id: string;
  name: string;
  connected: boolean;
}

interface MachineEntry {
  name: string;
  path: string;
  kind: "directory" | "file";
}

function classifyTarget(filename: string): string {
  const lower = filename.trim().toLowerCase();
  if (lower === "soul.md" || lower === "instructions.md") return "SOUL.md (Instructions)";
  if (lower === "memory.md") return "MEMORY.md (Durable memory)";
  if (lower === "settings.json") return "settings.json";
  return `Attached doc (${filename})`;
}

export function ImportMarkdownDialog({
  botId,
  hosts,
  defaultHostId,
  open,
  onOpenChange,
  onImported,
}: {
  botId: string;
  hosts: HostOption[];
  defaultHostId: string | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onImported: () => void;
}) {
  const rpc = useBotsRpc();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [sourceTab, setSourceTab] = useState<"local" | "machine">("local");
  const [mode, setMode] = useState<"replace" | "append">("replace");
  const [stagedFiles, setStagedFiles] = useState<
    Array<{ filename: string; content: string }>
  >([]);
  const [hostId, setHostId] = useState(
    defaultHostId ?? hosts.find((h) => h.connected)?.id ?? hosts[0]?.id ?? "",
  );
  const [machinePath, setMachinePath] = useState("~");
  const [directory, setDirectory] = useState<string | null>(null);
  const [parentDir, setParentDir] = useState<string | null>(null);
  const [entries, setEntries] = useState<MachineEntry[]>([]);
  const [browsing, setBrowsing] = useState(false);
  const [importing, setImporting] = useState(false);

  async function handleLocalFiles(fileList: FileList | null) {
    if (!fileList || fileList.length === 0) return;
    const loaded: Array<{ filename: string; content: string }> = [];
    for (const file of Array.from(fileList)) {
      const content = await file.text();
      loaded.push({ filename: file.name, content });
    }
    setStagedFiles((prev) => {
      const map = new Map(prev.map((f) => [f.filename.toLowerCase(), f]));
      for (const f of loaded) map.set(f.filename.toLowerCase(), f);
      return [...map.values()];
    });
  }

  async function runLocalImport() {
    if (stagedFiles.length === 0 || importing) return;
    setImporting(true);
    try {
      const result = await rpc.call("importMarkdownFiles", {
        botId,
        mode,
        files: stagedFiles,
      });
      for (const w of result.warnings) toast.warning(w);
      toast.success(
        `Imported ${result.imported.length} file${result.imported.length === 1 ? "" : "s"}`,
      );
      setStagedFiles([]);
      onImported();
      onOpenChange(false);
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setImporting(false);
    }
  }

  async function browsePath(nextPath?: string) {
    if (!hostId || browsing) return;
    setBrowsing(true);
    try {
      const res = await rpc.call("browseMachinePath", {
        hostId,
        ...(nextPath ? { path: nextPath } : {}),
      });
      setDirectory(res.directory);
      setParentDir(res.parent);
      setEntries(res.entries);
      setMachinePath(res.directory);
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setBrowsing(false);
    }
  }

  async function importFromMachinePath(targetPath: string) {
    if (!hostId || !targetPath.trim() || importing) return;
    setImporting(true);
    try {
      const res = await rpc.call("importFromMachine", {
        botId,
        hostId,
        path: targetPath.trim(),
        mode,
      });
      for (const w of res.warnings) toast.warning(w);
      toast.success(
        `Imported ${res.imported.length} file${res.imported.length === 1 ? "" : "s"}`,
      );
      onImported();
      onOpenChange(false);
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setImporting(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[88vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Import Markdown & Bot Files</DialogTitle>
          <DialogDescription>
            Import SOUL.md, MEMORY.md, settings.json, or additional .md knowledge
            files (AGENTS.md, USER.md, TOOLS.md, playbooks).
          </DialogDescription>
        </DialogHeader>

        <div className="flex items-center justify-between gap-2">
          <div className="flex gap-1.5">
            <Button
              type="button"
              size="sm"
              variant={sourceTab === "local" ? "default" : "outline"}
              onClick={() => setSourceTab("local")}
            >
              Upload from device
            </Button>
            <Button
              type="button"
              size="sm"
              variant={sourceTab === "machine" ? "default" : "outline"}
              onClick={() => setSourceTab("machine")}
            >
              From BB machine
            </Button>
          </div>
          <div className="flex items-center gap-1.5 text-xs">
            <span className="text-muted-foreground">Mode:</span>
            <Select
              value={mode}
              onValueChange={(v) => setMode(v as "replace" | "append")}
            >
              <SelectTrigger className="h-7 w-28 text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="replace">Replace</SelectItem>
                <SelectItem value="append">Append</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>

        {sourceTab === "local" ? (
          <div className="space-y-3">
            <input
              ref={fileInputRef}
              type="file"
              accept=".md,.markdown,.txt,.json"
              multiple
              className="hidden"
              onChange={(e) => void handleLocalFiles(e.target.files)}
            />
            <div
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                void handleLocalFiles(e.dataTransfer.files);
              }}
              className="flex flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-border bg-muted/20 p-5 text-center"
            >
              <Icon
                name="FileText"
                className="size-6 text-muted-foreground"
                aria-hidden
              />
              <p className="text-xs text-muted-foreground">
                Drop .md, .txt, or settings.json files here, or browse from disk.
              </p>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => fileInputRef.current?.click()}
              >
                Choose files…
              </Button>
            </div>

            {stagedFiles.length > 0 ? (
              <div className="space-y-1.5">
                <p className="text-xs font-medium text-muted-foreground">
                  Ready to import ({stagedFiles.length})
                </p>
                <ul className="max-h-40 divide-y divide-border overflow-y-auto rounded-md border border-border text-xs">
                  {stagedFiles.map((file) => (
                    <li
                      key={file.filename}
                      className="flex items-center justify-between gap-2 px-2.5 py-1.5"
                    >
                      <div className="min-w-0">
                        <span className="font-mono font-medium">
                          {file.filename}
                        </span>
                        <span className="ml-2 text-muted-foreground">
                          {"->"} {classifyTarget(file.filename)}
                        </span>
                      </div>
                      <button
                        type="button"
                        className="text-muted-foreground hover:text-destructive"
                        onClick={() =>
                          setStagedFiles((prev) =>
                            prev.filter((f) => f.filename !== file.filename),
                          )
                        }
                      >
                        Remove
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </div>
        ) : (
          <div className="space-y-3">
            <div className="grid gap-2 sm:grid-cols-2">
              <div className="space-y-1">
                <Label className="text-xs">Machine</Label>
                <Select value={hostId} onValueChange={setHostId}>
                  <SelectTrigger className="h-8 text-xs">
                    <SelectValue placeholder="Select machine" />
                  </SelectTrigger>
                  <SelectContent>
                    {hosts.map((host) => (
                      <SelectItem
                        key={host.id}
                        value={host.id}
                        disabled={!host.connected}
                      >
                        {host.name}
                        {host.connected ? "" : " (offline)"}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Path (file or workspace folder)</Label>
                <div className="flex gap-1.5">
                  <Input
                    className="h-8 font-mono text-xs"
                    value={machinePath}
                    onChange={(e) => setMachinePath(e.target.value)}
                    placeholder="~/.openclaw/workspace"
                  />
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={browsing || !hostId}
                    onClick={() => void browsePath(machinePath)}
                  >
                    {browsing ? "…" : "Browse"}
                  </Button>
                </div>
              </div>
            </div>

            {directory !== null ? (
              <div className="rounded-md border border-border">
                <div className="flex items-center justify-between border-b border-border bg-muted/30 px-2.5 py-1.5 text-xs">
                  <span className="truncate font-mono">{directory}</span>
                  <div className="flex shrink-0 items-center gap-1.5">
                    {parentDir ? (
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        className="h-6 px-2 text-xs"
                        onClick={() => void browsePath(parentDir)}
                      >
                        Up
                      </Button>
                    ) : null}
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      className="h-6 px-2 text-xs"
                      disabled={importing}
                      onClick={() => void importFromMachinePath(directory)}
                    >
                      Import all .md here
                    </Button>
                  </div>
                </div>
                <ul className="max-h-48 divide-y divide-border overflow-y-auto text-xs">
                  {entries.map((entry) => (
                    <li
                      key={entry.path}
                      className="flex items-center justify-between gap-2 px-2.5 py-1.5 hover:bg-accent/40"
                    >
                      <button
                        type="button"
                        className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
                        onClick={() => {
                          if (entry.kind === "directory") {
                            void browsePath(entry.path);
                          } else {
                            setMachinePath(entry.path);
                          }
                        }}
                      >
                        <Icon
                          name={entry.kind === "directory" ? "Folder" : "FileText"}
                          className="size-3.5 shrink-0 text-muted-foreground"
                          aria-hidden
                        />
                        <span className="truncate font-mono">{entry.name}</span>
                      </button>
                      {entry.kind === "file" &&
                      (/\.(md|markdown|txt)$/i.test(entry.name) ||
                        entry.name.toLowerCase() === "settings.json") ? (
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          className="h-6 px-2 text-xs"
                          disabled={importing}
                          onClick={() => void importFromMachinePath(entry.path)}
                        >
                          Import
                        </Button>
                      ) : null}
                    </li>
                  ))}
                  {entries.length === 0 ? (
                    <li className="px-2.5 py-3 text-center text-muted-foreground">
                      Empty folder
                    </li>
                  ) : null}
                </ul>
              </div>
            ) : null}
          </div>
        )}

        <DialogFooter>
          <Button
            type="button"
            variant="ghost"
            onClick={() => onOpenChange(false)}
          >
            Cancel
          </Button>
          {sourceTab === "local" ? (
            <Button
              type="button"
              disabled={stagedFiles.length === 0 || importing}
              onClick={() => void runLocalImport()}
            >
              {importing ? "Importing…" : `Import ${stagedFiles.length || ""} file(s)`}
            </Button>
          ) : (
            <Button
              type="button"
              disabled={!machinePath.trim() || !hostId || importing}
              onClick={() => void importFromMachinePath(machinePath)}
            >
              {importing ? "Importing…" : "Import path"}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
