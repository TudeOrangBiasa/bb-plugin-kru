// bb-plugin-kru — frontend entry.
import {
  useEffect,
  useRef,
  useState,
  type ComponentType,
  type ReactNode,
} from "react";
import {
  definePluginApp,
  experimental_THREAD_INFO_ROW_GROUPS,
  useBbNavigate,
} from "@get-bb/plugin-sdk/app";
import type { PluginNavPanelProps } from "@get-bb/plugin-sdk/app";
import { toast } from "sonner";
import { parseRoute } from "@/bots";
import { BotEditor } from "@/components/BotEditor";
import { BotHome } from "@/components/BotHome";
import { BotRail } from "@/components/BotRail";
import { Button } from "@/components/ui/button";
import { ParentChip } from "@/components/sidebar/ParentChip";
import { SubagentsChip } from "@/components/sidebar/SubagentsChip";
import { ThreadInbox } from "@/components/sidebar/ThreadInbox";
import { useBotsRpc, useQuery } from "@/components/use-query";
import {
  threadBotActionRegistration,
  ThreadBotInfoRow,
  ThreadBotPromptSection,
} from "@/components/ThreadBotSlots";
import { PANEL_PATH } from "@/components/panel-path";
import { COARSE_POINTER_HEADER_ICON_BUTTON_CLASS } from "@/components/ui/coarse-pointer-sizing";
import { useIsCompactViewport } from "@/components/ui/hooks/use-compact-viewport";
import { Icon } from "@/components/ui/icon";

function DocumentPane({
  onBack,
  children,
}: {
  onBack?: () => void;
  children: ReactNode;
}) {
  return (
    <div className="flex h-full min-h-0 flex-col">
      {onBack === undefined ? null : (
        <div className="flex shrink-0 items-center border-b border-border px-4 py-2">
          <button
            type="button"
            aria-label="Back"
            onClick={onBack}
            className={`${COARSE_POINTER_HEADER_ICON_BUTTON_CLASS} inline-flex items-center justify-center hover:bg-accent`}
          >
            <Icon name="ChevronLeft" aria-hidden />
          </button>
        </div>
      )}
      <div className="min-h-0 flex-1 overflow-y-auto p-4 md:p-5">
        <div className="mx-auto w-full max-w-3xl">{children}</div>
      </div>
    </div>
  );
}

/**
 * Root route of the Kru panel. On desktop the Kru box lives in the Home
 * sidebar, so landing here opens the most recent published bot; with no bots
 * it offers the one action that matters.
 */
function NativeThreadRedirect({ threadId }: { threadId: string }) {
  const navigate = useBbNavigate();
  useEffect(() => {
    navigate.toThread(threadId);
  }, [navigate, threadId]);
  return (
    <div className="flex h-full items-center justify-center p-6 text-xs text-muted-foreground">
      Opening thread…
    </div>
  );
}

function BotsRoot() {
  const rpc = useBotsRpc();
  const navigate = useBbNavigate();
  const { data, error } = useQuery(
    () => rpc.call("listRail", null),
    "panel-root",
  );
  const [creating, setCreating] = useState(false);
  const redirected = useRef(false);

  useEffect(() => {
    if (!data || redirected.current) return;
    const first =
      data.bots.find((bot) => bot.status === "published") ?? data.bots[0];
    if (!first) return;
    redirected.current = true;
    navigate.toPluginPanel(PANEL_PATH, { subPath: first.id, replace: true });
  }, [data, navigate]);

  async function createBot() {
    if (creating) return;
    setCreating(true);
    try {
      const created = await rpc.call("createBot", null);
      navigate.toPluginPanel(PANEL_PATH, {
        subPath: `${created.botId}/edit`,
      });
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setCreating(false);
    }
  }

  if (error !== null) {
    return (
      <div className="flex h-full items-center justify-center p-6 text-sm text-destructive">
        {error}
      </div>
    );
  }
  if (data === null) {
    return (
      <div className="flex h-full items-center justify-center p-6 text-xs text-muted-foreground">
        Loading bots…
      </div>
    );
  }
  if (data.bots.length > 0) {
    return (
      <div className="flex h-full items-center justify-center p-6 text-xs text-muted-foreground">
        Opening Kru…
      </div>
    );
  }
  return (
    <div className="flex h-full flex-col items-center justify-center gap-2 p-6 text-center">
      <p className="text-sm font-medium">No bots yet</p>
      <p className="max-w-xs text-xs text-muted-foreground">
        Create a bot to give it its own SOUL, model, and chat history. It shows
        up in the Kru box in your Home sidebar.
      </p>
      <Button
        type="button"
        size="sm"
        className="mt-1"
        disabled={creating}
        onClick={() => void createBot()}
      >
        {creating ? "Creating…" : "New bot"}
      </Button>
    </div>
  );
}

function BotsPanel({ subPath }: PluginNavPanelProps) {
  const route = parseRoute(subPath);
  const rpc = useBotsRpc();
  const navigate = useBbNavigate();
  const isCompact = useIsCompactViewport();
  const [isCreatingDraft, setIsCreatingDraft] = useState(false);

  useEffect(() => {
    if (route.view !== "new" || isCreatingDraft) return;
    setIsCreatingDraft(true);
    rpc
      .call("createBot", null)
      .then((created) => {
        navigate.toPluginPanel(PANEL_PATH, {
          subPath: `${created.botId}/edit`,
          replace: true,
        });
      })
      .catch((cause) => {
        toast.error(cause instanceof Error ? cause.message : String(cause));
        navigate.toPluginPanel(PANEL_PATH, { subPath: "", replace: true });
      })
      .finally(() => setIsCreatingDraft(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [route.view]);

  const selectedBotId =
    route.view === "list" || route.view === "new" ? null : route.botId;
  const goToRoot = () => navigate.toPluginPanel(PANEL_PATH, { subPath: "" });
  const onBack = isCompact ? goToRoot : undefined;

  let content: ReactNode;
  switch (route.view) {
    case "list":
      content = <BotsRoot />;
      break;
    case "new":
      content = (
        <DocumentPane>
          <p className="p-6 text-center text-sm text-muted-foreground">
            Setting up your bot…
          </p>
        </DocumentPane>
      );
      break;
    case "edit":
      content = (
        <DocumentPane onBack={onBack}>
          <BotEditor botId={route.botId} />
        </DocumentPane>
      );
      break;
    case "bot":
    case "newChat":
      content = <BotHome botId={route.botId} onBack={onBack} />;
      break;
    case "chat":
      // Legacy bot-chat deep links open in BB's native thread view so the
      // thread keeps its header, child-thread chip and Info pane.
      content = <NativeThreadRedirect threadId={route.threadId} />;
      break;
  }

  if (isCompact) {
    return (
      <div className="h-full min-h-0">
        {selectedBotId === null && route.view !== "new" ? (
          <BotRail selectedBotId={null} />
        ) : (
          content
        )}
      </div>
    );
  }

  return <div className="h-full min-h-0">{content}</div>;
}

export default definePluginApp((app) => {
  app.slots.navPanel({
    id: "kru",
    title: "Kru",
    icon: "Bot",
    path: PANEL_PATH,
    component: BotsPanel,
  });
  app.slots.experimental_threadList({
    id: "inbox",
    title: "T3 Inbox × Kru",
    description:
      "A collapsible Kru box docked above a calm, static-order thread inbox.",
    component: ThreadInbox,
  });
  // The legacy header-action slot is still live in the bb app runtime (the
  // T3 sidebar used it) but no longer declared in the published app types.
  // Register through a narrow cast so the chips keep working.
  const legacySlots = app.slots as unknown as {
    experimental_threadHeaderAction?: (registration: {
      id: string;
      title: string;
      component: ComponentType<
        import("@/components/sidebar/types").ThreadHeaderActionProps
      >;
    }) => void;
  };
  // Registered first so the parent chip sits on the left of the children
  // chip: the header then reads up (parent) then down (children).
  legacySlots.experimental_threadHeaderAction?.({
    id: "parent",
    title: "Parent thread",
    component: ParentChip,
  });
  legacySlots.experimental_threadHeaderAction?.({
    id: "children",
    title: "Child threads",
    component: SubagentsChip,
  });
  app.slots.experimental_threadAction(threadBotActionRegistration);
  app.slots.experimental_threadInfoRow({
    id: "thread-bot",
    group: experimental_THREAD_INFO_ROW_GROUPS.thread,
    component: ThreadBotInfoRow,
  });
  app.slots.experimental_threadInfoSection({
    id: "thread-bot-prompt",
    group: "0_bot",
    component: ThreadBotPromptSection,
  });
});
