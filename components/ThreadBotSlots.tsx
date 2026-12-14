import { useCallback, useEffect, useState } from "react";
import {
  experimental_DetailRow as DetailRow,
  experimental_InfoSection as InfoSection,
  useRealtime,
  useRpc,
  type ExperimentalThreadInfoProps,
  type PluginThreadActionDataInput,
  type PluginThreadActionRegistration,
} from "@get-bb/plugin-sdk/app";
import { toast } from "sonner";
import type { rpcContract } from "@/server";
import { BotAvatar } from "@/components/BotAvatar";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useBotsRpc, useQuery } from "@/components/use-query";

const NONE = "__no_bot__";

export interface ThreadBotHeaderData {
  bots: Array<{
    id: string;
    name: string;
    role: string;
    status: string;
    chats: Array<{ threadId: string }>;
  }>;
  assign: (threadId: string, botId: string | null) => Promise<void>;
}

export function useThreadBotHeaderData(
  _input: PluginThreadActionDataInput,
): ThreadBotHeaderData {
  const rpc = useRpc<typeof rpcContract>();
  const [nonce, setNonce] = useState(0);
  const [bots, setBots] = useState<ThreadBotHeaderData["bots"]>([]);

  const reload = useCallback(() => setNonce((n) => n + 1), []);
  useRealtime("bots", reload);

  useEffect(() => {
    let cancelled = false;
    rpc
      .call("listRail", null)
      .then((res) => {
        if (!cancelled) setBots(res.bots);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [rpc, nonce]);

  const assign = useCallback(
    async (threadId: string, botId: string | null) => {
      await rpc.call("assignThread", { threadId, botId });
      const label = botId
        ? (bots.find((b) => b.id === botId)?.name ?? "bot")
        : null;
      toast.success(label ? `Assigned to ${label}` : "Removed from bot");
    },
    [rpc, bots],
  );

  return { bots, assign };
}

export const threadBotActionRegistration: PluginThreadActionRegistration<ThreadBotHeaderData> =
  {
    id: "thread-bot",
    title: "Bot",
    icon: "Bot",
    group: "00-bots",
    placement: "header",
    useData: useThreadBotHeaderData,
    item: ({ thread, data }) => {
      const owner = data.bots.find((b) =>
        b.chats.some((c) => c.threadId === thread.id),
      );
      const published = data.bots.filter(
        (b) => b.status === "published" || b.id === owner?.id,
      );
      if (published.length === 0 && !owner) return null;
      return {
        label: owner ? owner.name || "Bot" : "No bot",
        detail: owner ? owner.role || "Assigned bot" : "Assign this thread to a bot",
        icon: "Bot",
        choices: {
          heading: "Assign bot",
          items: [
            {
              id: NONE,
              label: "No bot",
              selected: !owner,
            },
            ...published.map((b) => ({
              id: b.id,
              label: b.name || "Untitled bot",
              selected: owner?.id === b.id,
            })),
          ],
        },
        run: async ({ value }) => {
          if (!value) return;
          await data.assign(thread.id, value === NONE ? null : value);
        },
      };
    },
  };

export function ThreadBotInfoRow({ threadId }: ExperimentalThreadInfoProps) {
  const rpc = useBotsRpc();
  const { data, reload } = useQuery(
    () => rpc.call("threadBot", { threadId }),
    `threadBot:${threadId}`,
  );
  const [pending, setPending] = useState(false);

  if (!data) return null;
  const current = data.bots.find((b) => b.id === data.botId) ?? null;

  async function onChange(next: string) {
    setPending(true);
    try {
      const botId = next === NONE ? null : next;
      await rpc.call("assignThread", { threadId, botId });
      reload();
      toast.success(
        botId
          ? `Assigned to ${data?.bots.find((b) => b.id === botId)?.name ?? "bot"}`
          : "Removed from bot",
      );
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setPending(false);
    }
  }

  return (
    <DetailRow label="Bot">
      <Select
        value={data.botId ?? NONE}
        disabled={pending}
        onValueChange={(next) => void onChange(next)}
      >
        <SelectTrigger className="h-auto w-auto gap-1.5 border-0 bg-transparent p-0 text-sm shadow-none">
          <SelectValue>
            {current ? (
              <span className="inline-flex items-center gap-1.5">
                <BotAvatar
                  botId={current.id}
                  emoji={current.emoji}
                  avatar={current.avatar}
                  size="sm"
                  className="size-4 text-xs"
                />
                <span>{current.name}</span>
              </span>
            ) : (
              <span className="text-muted-foreground">No bot</span>
            )}
          </SelectValue>
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={NONE}>No bot</SelectItem>
          {data.bots.length > 0 ? <SelectSeparator /> : null}
          {data.bots.map((bot) => (
            <SelectItem key={bot.id} value={bot.id}>
              {bot.name}
              {bot.role ? ` · ${bot.role}` : ""}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </DetailRow>
  );
}

export function ThreadBotPromptSection({
  threadId,
}: ExperimentalThreadInfoProps) {
  const rpc = useBotsRpc();
  const { data } = useQuery(
    () => rpc.call("threadBotPrompt", { threadId }),
    `threadBotPrompt:${threadId}`,
  );
  const [open, setOpen] = useState(false);

  if (!data?.botId || !data.instructions) return null;

  return (
    <InfoSection label="Bot prompt">
      <div className="space-y-1.5">
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen((v) => !v)}
          className="text-xs font-medium text-muted-foreground hover:text-foreground"
        >
          {open ? "Hide injected prompt" : "Show injected prompt"} (
          {data.instructions.length.toLocaleString()} chars)
        </button>
        {open ? (
          <pre className="max-h-72 overflow-auto whitespace-pre-wrap break-words rounded-md bg-muted/50 p-2 font-mono text-[11px]">
            {data.instructions}
          </pre>
        ) : null}
        <p className="text-[11px] text-muted-foreground">
          Tools: {data.tools.join(", ")} · Skills: {data.skills.join(", ")}
        </p>
      </div>
    </InfoSection>
  );
}
