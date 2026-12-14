import { useState } from "react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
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
import { useBotsRpc, useQuery } from "@/components/use-query";

export function AssignChatDialog({
  botId,
  botName,
  open,
  onOpenChange,
  onAssigned,
}: {
  botId: string;
  botName: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onAssigned: () => void;
}) {
  const rpc = useBotsRpc();
  const [search, setSearch] = useState("");
  const [busyThreadId, setBusyThreadId] = useState<string | null>(null);
  const { data, isLoading, error } = useQuery(
    () =>
      open
        ? rpc.call("listAssignableThreads", { botId })
        : Promise.resolve({ threads: [] }),
    `assignable:${botId}:${open ? "open" : "closed"}`,
  );

  const needle = search.trim().toLowerCase();
  const threads = (data?.threads ?? []).filter((t) => {
    if (!needle) return true;
    return (
      t.title.toLowerCase().includes(needle) ||
      t.projectName.toLowerCase().includes(needle) ||
      (t.currentBotName ?? "").toLowerCase().includes(needle)
    );
  });

  async function assign(threadId: string) {
    setBusyThreadId(threadId);
    try {
      await rpc.call("assignThread", { threadId, botId });
      toast.success(`Assigned conversation to ${botName}`);
      onAssigned();
      onOpenChange(false);
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setBusyThreadId(null);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Assign conversation to {botName}</DialogTitle>
          <DialogDescription>
            Pick an existing BB thread to bring under {botName}. Its history and
            project stay intact.
          </DialogDescription>
        </DialogHeader>

        <Input
          placeholder="Search conversations…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />

        {error ? (
          <p className="text-xs text-destructive">{error}</p>
        ) : isLoading ? (
          <p className="py-4 text-center text-xs text-muted-foreground">
            Loading conversations…
          </p>
        ) : threads.length === 0 ? (
          <p className="py-4 text-center text-xs text-muted-foreground">
            No matching conversations found.
          </p>
        ) : (
          <ul className="max-h-72 divide-y divide-border overflow-y-auto rounded-md border border-border">
            {threads.map((thread) => {
              const alreadyHere = thread.currentBotId === botId;
              return (
                <li
                  key={thread.threadId}
                  className="flex items-center justify-between gap-2 px-3 py-2 text-xs"
                >
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-medium">{thread.title}</div>
                    <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground">
                      <span>{thread.projectName}</span>
                      {thread.hostName ? <span>· {thread.hostName}</span> : null}
                      {thread.currentBotName ? (
                        <Badge variant="outline" className="px-1 py-0 text-[10px]">
                          {alreadyHere
                            ? "This bot"
                            : `Bot: ${thread.currentBotName}`}
                        </Badge>
                      ) : null}
                    </div>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant={alreadyHere ? "outline" : "default"}
                    disabled={alreadyHere || busyThreadId !== null}
                    onClick={() => void assign(thread.threadId)}
                  >
                    {alreadyHere
                      ? "Assigned"
                      : busyThreadId === thread.threadId
                        ? "…"
                        : "Assign"}
                  </Button>
                </li>
              );
            })}
          </ul>
        )}

        <DialogFooter>
          <Button
            type="button"
            variant="ghost"
            onClick={() => onOpenChange(false)}
          >
            Close
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
