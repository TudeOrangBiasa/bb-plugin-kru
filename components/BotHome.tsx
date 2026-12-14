import { useRef, useState } from "react";
import {
  experimental_NewThreadComposer as NewThreadComposer,
  useBbNavigate,
} from "@get-bb/plugin-sdk/app";
import type { NewThreadRequest } from "@get-bb/plugin-sdk/app";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { COARSE_POINTER_HEADER_ICON_BUTTON_CLASS } from "@/components/ui/coarse-pointer-sizing";
import { Icon } from "@/components/ui/icon";
import { AssignChatDialog } from "@/components/AssignChatDialog";
import { BotAvatar } from "@/components/BotAvatar";
import { ChatRow } from "@/components/ChatRow";
import { useRelativeClock } from "@/components/relative-time";
import { useBotsRpc, useQuery } from "@/components/use-query";
import { PANEL_PATH } from "@/components/panel-path";
import { cn } from "@/lib/utils";
import { displayName, draftBlockers, type Bot } from "@/bots";
import {
  buildBotDefaultEnvironment,
  launchComposerSeeds,
} from "@/lib/launch-preset";

export function BotHeader({
  bot,
  hostName,
  onBack,
  onSettings,
  onNewChat,
  onEditBot,
  onDeleteBot,
  onGoToBotPage,
}: {
  bot: Bot;
  hostName?: string | null;
  onBack?: () => void;
  onSettings: () => void;
  onNewChat: () => void;
  onEditBot: () => void;
  onDeleteBot: () => void;
  onGoToBotPage?: () => void;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);

  function onMenuContainerBlur(event: React.FocusEvent<HTMLDivElement>) {
    const next = event.relatedTarget;
    if (next !== null && event.currentTarget.contains(next)) return;
    setMenuOpen(false);
  }

  function onMenuContainerKeyDown(event: React.KeyboardEvent<HTMLDivElement>) {
    if (event.key !== "Escape") return;
    setMenuOpen(false);
    triggerRef.current?.focus();
  }

  const subtitle = [
    bot.role || null,
    hostName || null,
    bot.providerId,
    bot.model,
    bot.reasoningLevel,
  ]
    .filter((part) => part !== null && part !== "")
    .join(" · ");

  return (
    <div className="flex shrink-0 items-center gap-2 border-b border-border px-4 py-2">
      {onBack === undefined ? null : (
        <button
          type="button"
          aria-label="Back"
          onClick={onBack}
          className={`${COARSE_POINTER_HEADER_ICON_BUTTON_CLASS} inline-flex shrink-0 items-center justify-center hover:bg-accent`}
        >
          <Icon name="ChevronLeft" aria-hidden />
        </button>
      )}
      <BotAvatar
        botId={bot.id}
        emoji={bot.emoji}
        avatar={bot.avatar}
        size="sm"
        animated
      />
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1.5">
          {onGoToBotPage === undefined ? (
            <p className="truncate text-sm font-medium">{displayName(bot)}</p>
          ) : (
            <button
              type="button"
              onClick={onGoToBotPage}
              className="truncate text-left text-sm font-medium hover:underline"
            >
              {displayName(bot)}
            </button>
          )}
          {bot.cuaEnabled ? (
            <Badge variant="secondary" className="shrink-0 px-1.5 py-0 text-[10px]">
              CUA
            </Badge>
          ) : null}
        </div>
        {subtitle === "" ? null : (
          <p className="truncate text-xs text-muted-foreground">{subtitle}</p>
        )}
      </div>
      <button
        type="button"
        aria-label="Edit bot settings"
        onClick={onSettings}
        className={`${COARSE_POINTER_HEADER_ICON_BUTTON_CLASS} inline-flex shrink-0 items-center justify-center hover:bg-accent`}
      >
        <Icon name="Settings" aria-hidden />
      </button>
      <div
        className="relative shrink-0"
        onBlur={onMenuContainerBlur}
        onKeyDown={onMenuContainerKeyDown}
      >
        <button
          ref={triggerRef}
          type="button"
          aria-label="More actions"
          aria-haspopup="menu"
          aria-expanded={menuOpen}
          onClick={() => setMenuOpen((open) => !open)}
          className={`${COARSE_POINTER_HEADER_ICON_BUTTON_CLASS} inline-flex items-center justify-center hover:bg-accent`}
        >
          <Icon name="MoreHorizontal" aria-hidden />
        </button>
        {menuOpen ? (
          <div
            role="menu"
            className="absolute right-0 top-full z-10 mt-1 w-36 rounded-md border border-border bg-popover p-1 shadow-md"
          >
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setMenuOpen(false);
                onNewChat();
              }}
              className="block w-full rounded-sm px-2 py-1.5 text-left text-sm hover:bg-accent"
            >
              New chat
            </button>
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setMenuOpen(false);
                onEditBot();
              }}
              className="block w-full rounded-sm px-2 py-1.5 text-left text-sm hover:bg-accent"
            >
              Edit bot
            </button>
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setMenuOpen(false);
                setDeleteDialogOpen(true);
              }}
              className="block w-full rounded-sm px-2 py-1.5 text-left text-sm text-destructive hover:bg-accent"
            >
              Delete bot
            </button>
          </div>
        ) : null}
      </div>

      <Dialog open={deleteDialogOpen} onOpenChange={setDeleteDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete {displayName(bot)}?</DialogTitle>
            <DialogDescription>
              Its chats stay in BB but stop following these instructions.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <DialogClose asChild>
              <Button variant="outline">Cancel</Button>
            </DialogClose>
            <Button
              variant="destructive"
              onClick={() => {
                setDeleteDialogOpen(false);
                onDeleteBot();
              }}
            >
              Delete
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

export function BotHome({
  botId,
  onBack,
}: {
  botId: string;
  onBack?: () => void;
}) {
  useRelativeClock();
  const rpc = useBotsRpc();
  const navigate = useBbNavigate();
  const [instructionsExpanded, setInstructionsExpanded] = useState(false);
  const [archivedExpanded, setArchivedExpanded] = useState(false);
  const [assignOpen, setAssignOpen] = useState(false);

  const { data, error, reload } = useQuery(
    () =>
      Promise.all([
        rpc.call("getBot", { botId }),
        rpc.call("listOptions", null),
        rpc.call("listChats", { botId }),
      ]),
    `home:${botId}`,
  );

  if (error !== null) {
    return <p className="p-4 text-sm text-destructive">{error}</p>;
  }
  if (data === null) {
    return <p className="p-4 text-sm text-muted-foreground">Loading…</p>;
  }

  const bot = data[0].bot;
  const docs = data[0].docs ?? [];
  if (bot === null) {
    return (
      <p className="p-4 text-sm text-muted-foreground">
        This bot was deleted.
      </p>
    );
  }
  const { personalProjectId, hosts = [] } = data[1];
  const hostName = bot.hostId
    ? hosts.find((h) => h.id === bot.hostId)?.name ?? null
    : null;
  const chats = data[2].chats;
  const archivedChats = data[2].archivedChats;
  const botName = displayName(bot);

  async function startChat(request: NewThreadRequest) {
    try {
      const started = await rpc.call("startChat", {
        botId,
        request: { ...request },
      });
      navigate.toPluginPanel(PANEL_PATH, {
        subPath: `${botId}/${started.threadId}`,
      });
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : String(cause));
      throw cause;
    }
  }

  async function remove() {
    try {
      await rpc.call("deleteBot", { botId });
      toast.success(`Deleted ${botName}`);
      navigate.toPluginPanel(PANEL_PATH, { subPath: "", replace: true });
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : String(cause));
    }
  }

  const isDraft = bot.status === "draft";
  const blockers = draftBlockers(bot);
  const defaultEnvironment = buildBotDefaultEnvironment({
    hostId: bot.hostId,
    projectId: bot.projectId,
    workspace: bot.launchPreset?.workspace,
  });
  const composerSeeds = launchComposerSeeds({
    providerId: bot.providerId,
    model: bot.model,
    reasoningLevel: bot.reasoningLevel,
    launchPreset: bot.launchPreset,
  });

  return (
    <div className="flex h-full min-h-0 flex-col">
      <BotHeader
        bot={bot}
        hostName={hostName}
        onBack={onBack}
        onSettings={() =>
          navigate.toPluginPanel(PANEL_PATH, { subPath: `${botId}/edit` })
        }
        onNewChat={() =>
          navigate.toPluginPanel(PANEL_PATH, { subPath: `${botId}/new` })
        }
        onEditBot={() =>
          navigate.toPluginPanel(PANEL_PATH, { subPath: `${botId}/edit` })
        }
        onDeleteBot={() => void remove()}
      />
      <div className="min-h-0 flex-1 overflow-y-auto p-4 md:p-5">
        <div className="mx-auto w-full max-w-2xl space-y-5">
          {bot.instructions.length === 0 ? null : (
            <div className="rounded-lg border border-border bg-card p-3 space-y-2">
              <span
                className={cn(
                  "whitespace-pre-wrap break-words text-sm text-muted-foreground",
                  instructionsExpanded ? "" : "line-clamp-3",
                )}
              >
                {bot.instructions}
              </span>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() =>
                    setInstructionsExpanded((expanded) => !expanded)
                  }
                  className="flex items-center gap-1 text-xs font-medium text-foreground/70 hover:text-foreground"
                >
                  {instructionsExpanded ? "Show less" : "Show more"}
                  <Icon
                    name={instructionsExpanded ? "ChevronUp" : "ChevronDown"}
                    className="size-3.5"
                    aria-hidden
                  />
                </button>
                <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground">
                  {bot.memory ? (
                    <Badge variant="outline" className="px-1.5 py-0 text-[10px]">
                      Memory ({bot.memory.length} chars)
                    </Badge>
                  ) : null}
                  {docs.length > 0 ? (
                    <Badge variant="outline" className="px-1.5 py-0 text-[10px]">
                      {docs.length} .md doc{docs.length === 1 ? "" : "s"}
                    </Badge>
                  ) : null}
                  {bot.cuaEnabled ? (
                    <Badge variant="outline" className="px-1.5 py-0 text-[10px]">
                      CUA Desktop ({bot.cuaSandboxMode})
                    </Badge>
                  ) : null}
                </div>
              </div>
            </div>
          )}

          {isDraft ? (
            <div className="rounded-lg border border-dashed border-border p-4">
              <p className="text-sm font-medium">
                Finish setting up this bot
              </p>
              {blockers.length > 0 ? (
                <p className="mt-1 text-sm text-muted-foreground">
                  Missing: {blockers.join(", ")}
                </p>
              ) : null}
              <Button
                size="sm"
                className="mt-3"
                onClick={() =>
                  navigate.toPluginPanel(PANEL_PATH, {
                    subPath: `${botId}/edit`,
                  })
                }
              >
                Set up →
              </Button>
            </div>
          ) : (
            <>
              <NewThreadComposer
                defaultProjectId={
                  bot.projectId ?? personalProjectId ?? undefined
                }
                {...(defaultEnvironment ? { defaultEnvironment } : {})}
                {...composerSeeds}
                placeholder={`Message ${displayName(bot)}…`}
                layout="document"
                draftKey={`bots:start:${botId}`}
                onSubmit={startChat}
              />

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-medium">
                    Chats ({chats.length})
                  </h3>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-7 px-2 text-xs"
                    onClick={() => setAssignOpen(true)}
                  >
                    Assign chat…
                  </Button>
                </div>
                {chats.length === 0 ? (
                  <p className="text-sm text-muted-foreground">
                    No chats yet.
                  </p>
                ) : (
                  <ul className="divide-y divide-border rounded-lg border border-border">
                    {chats.map((chat) => (
                      <li key={chat.threadId}>
                        <ChatRow
                          chat={chat}
                          archived={false}
                          onOpen={() =>
                            navigate.toPluginPanel(PANEL_PATH, {
                              subPath: `${botId}/${chat.threadId}`,
                            })
                          }
                          reload={reload}
                        />
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              {archivedChats.length === 0 ? null : (
                <div className="space-y-2">
                  <button
                    type="button"
                    onClick={() =>
                      setArchivedExpanded((expanded) => !expanded)
                    }
                    aria-expanded={archivedExpanded}
                    className="flex items-center gap-1 text-sm font-medium text-foreground/70 hover:text-foreground"
                  >
                    <Icon
                      name={archivedExpanded ? "ChevronDown" : "ChevronRight"}
                      className="size-3.5"
                      aria-hidden
                    />
                    Archived ({archivedChats.length})
                  </button>
                  {archivedExpanded ? (
                    <ul className="divide-y divide-border rounded-lg border border-border">
                      {archivedChats.map((chat) => (
                        <li key={chat.threadId}>
                          <ChatRow
                            chat={chat}
                            archived
                            onOpen={() =>
                              navigate.toPluginPanel(PANEL_PATH, {
                                subPath: `${botId}/${chat.threadId}`,
                              })
                            }
                            reload={reload}
                          />
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </div>
              )}
            </>
          )}
        </div>
      </div>

      <AssignChatDialog
        botId={botId}
        botName={botName}
        open={assignOpen}
        onOpenChange={setAssignOpen}
        onAssigned={reload}
      />
    </div>
  );
}
