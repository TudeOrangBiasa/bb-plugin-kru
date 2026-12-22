import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
} from "react";
import { createPortal } from "react-dom";
import {
  experimental_useSidebarThreads as useSidebarThreads,
  useBbNavigate,
  type PluginSidebarThread,
  type PluginSidebarThreadIndicator,
} from "@get-bb/plugin-sdk/app";
import { toast } from "sonner";
import {
  displayName,
  previewInstructions,
  type Bot,
  type BotSection,
} from "@/bots";
import { AssignChatDialog } from "@/components/AssignChatDialog";
import { BotAvatar } from "@/components/BotAvatar";
import { PANEL_PATH } from "@/components/panel-path";
import { formatRelative } from "@/components/relative-time";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Icon } from "@/components/ui/icon";
import { useBotsRpc } from "@/components/use-query";
import { usePortalScopeProps } from "@/lib/portal-scope";
import { cn } from "@/lib/utils";
import { StatusGlyph, hasStatusGlyph } from "./StatusGlyph";

export interface RailChat {
  threadId: string;
  title: string | null;
  status: string;
  updatedAt: number;
}

export interface RailBot extends Bot {
  docsCount?: number;
  chats: RailChat[];
  lastActivityAt?: number;
}

export interface RailData {
  bots: RailBot[];
  sections: BotSection[];
  hosts: ReadonlyArray<{ id: string; name: string }>;
}

export interface RailQueryState {
  data: RailData | null;
  error: string | null;
  isLoading: boolean;
  reload: () => void;
}

const EXPANDED_KEY = "bots:box:expanded";
const COLLAPSED_KEY = "bots:box:collapsed";
const MENU_WIDTH = 192;

function safeGetItem(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function safeSetItem(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Persistence is optional.
  }
}

function readExpanded(): string[] {
  try {
    const value = JSON.parse(safeGetItem(EXPANDED_KEY) ?? "[]");
    return Array.isArray(value)
      ? value.filter((id): id is string => typeof id === "string")
      : [];
  } catch {
    return [];
  }
}

function readCollapsed(): boolean {
  return safeGetItem(COLLAPSED_KEY) === "1";
}

const BUSY_STATUSES = new Set(["active", "starting", "stopping"]);

function threadIsWorking(thread: PluginSidebarThread | undefined): boolean {
  if (!thread) return false;
  return (
    BUSY_STATUSES.has(thread.status) ||
    thread.indicator === "runtime" ||
    thread.indicator === "working-draft" ||
    thread.indicator === "background-agent" ||
    thread.indicator === "background-command" ||
    thread.indicator === "workflow" ||
    thread.indicator === "plan-mode" ||
    thread.activity.workflows > 0 ||
    thread.activity.backgroundAgents > 0 ||
    thread.activity.backgroundCommands > 0 ||
    thread.activity.planMode > 0
  );
}

function chatIndicator(
  thread: PluginSidebarThread | undefined,
  status: string,
): PluginSidebarThreadIndicator {
  if (thread && thread.indicator !== "none") return thread.indicator;
  if (BUSY_STATUSES.has(thread?.status ?? status)) return "runtime";
  if ((thread?.status ?? status) === "error") return "unread-error";
  return "none";
}

interface BotMenuState {
  botId: string;
  x: number;
  y: number;
}

interface BotCardModel {
  bot: RailBot;
  name: string;
  isDraft: boolean;
  isActive: boolean;
  chats: Array<{
    threadId: string;
    title: string;
    updatedAt: number;
    indicator: PluginSidebarThreadIndicator;
    indicatorLabel: string | null;
    status: string;
    hasPendingInteraction: boolean;
    working: boolean;
  }>;
  state: "idle" | "working" | "waiting";
}

/**
 * The Dock: a collapsible Bots box that sits at the top of the Home sidebar.
 * Bot chats live here instead of the thread inbox, so a bot thread has one
 * home and never appears twice.
 */
export function BotsBox({
  rail,
  activeBotId,
  activeChatThreadId,
  activeThreadId,
  onNavigate,
}: {
  rail: RailQueryState;
  activeBotId: string | null;
  activeChatThreadId: string | null;
  /** Host thread route; highlights the owning bot chat when it is a bot chat. */
  activeThreadId: string | null;
  onNavigate: () => void;
}) {
  const rpc = useBotsRpc();
  const navigate = useBbNavigate();
  const live = useSidebarThreads();
  const scopeProps = usePortalScopeProps();

  const [expanded, setExpanded] = useState<string[]>(readExpanded);
  const [collapsed, setCollapsed] = useState<boolean>(readCollapsed);
  const [addingSection, setAddingSection] = useState(false);
  const [sectionDraft, setSectionDraft] = useState("");
  const [isCreating, setIsCreating] = useState(false);
  const [menu, setMenu] = useState<BotMenuState | null>(null);
  const [assignTarget, setAssignTarget] = useState<{
    id: string;
    name: string;
  } | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<{
    id: string;
    name: string;
  } | null>(null);
  const [deleting, setDeleting] = useState(false);

  const updateExpanded = useCallback(
    (updater: (current: string[]) => string[]) => {
      setExpanded((current) => {
        const next = updater(current);
        if (next !== current) safeSetItem(EXPANDED_KEY, JSON.stringify(next));
        return next;
      });
    },
    [],
  );

  const activeThreadBotId =
    activeThreadId === null
      ? null
      : (rail.data?.bots.find((bot) =>
          bot.chats.some((chat) => chat.threadId === activeThreadId),
        )?.id ?? null);
  const highlightedBotId = activeBotId ?? activeThreadBotId;
  const highlightedChatThreadId = activeChatThreadId ?? activeThreadId;

  // The bot whose page or chat is open is always expanded, so its active chat
  // is visible in the sidebar as soon as the route lands.
  useEffect(() => {
    if (!highlightedBotId) return;
    updateExpanded((current) =>
      current.includes(highlightedBotId)
        ? current
        : [...current, highlightedBotId],
    );
  }, [highlightedBotId, updateExpanded]);

  useEffect(() => {
    if (menu === null) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMenu(null);
    };
    const close = () => setMenu(null);
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("resize", close);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("resize", close);
    };
  }, [menu]);

  useEffect(() => {
    if (!addingSection) setSectionDraft("");
  }, [addingSection]);

  const toggleCollapsed = () => {
    setCollapsed((current) => {
      const next = !current;
      safeSetItem(COLLAPSED_KEY, next ? "1" : "0");
      return next;
    });
    setMenu(null);
  };

  const toggleExpanded = (botId: string) => {
    updateExpanded((current) =>
      current.includes(botId)
        ? current.filter((item) => item !== botId)
        : [...current, botId],
    );
  };

  const openBot = (botId: string) => {
    const bot = rail.data?.bots.find((item) => item.id === botId);
    if (bot && bot.chats.length > 0) {
      updateExpanded((current) =>
        current.includes(botId) ? current : [...current, botId],
      );
    }
    navigate.toPluginPanel(PANEL_PATH, { subPath: botId });
    onNavigate();
  };

  const openChat = (botId: string, threadId: string) => {
    updateExpanded((current) =>
      current.includes(botId) ? current : [...current, botId],
    );
    // Bot chats are ordinary BB threads: open them in the native thread view
    // so the header's child-thread chip and the Info pane stay available.
    navigate.toThread(threadId);
    onNavigate();
  };

  const openEdit = (botId: string) => {
    navigate.toPluginPanel(PANEL_PATH, { subPath: `${botId}/edit` });
    onNavigate();
  };

  const openNewChat = (botId: string) => {
    navigate.toPluginPanel(PANEL_PATH, { subPath: `${botId}/new` });
    onNavigate();
  };

  async function createBot() {
    if (isCreating) return;
    setIsCreating(true);
    try {
      const created = await rpc.call("createBot", null);
      navigate.toPluginPanel(PANEL_PATH, { subPath: `${created.botId}/edit` });
      onNavigate();
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setIsCreating(false);
    }
  }

  async function createSection() {
    const trimmed = sectionDraft.trim();
    if (!trimmed) return;
    try {
      await rpc.call("createSection", { name: trimmed });
      setSectionDraft("");
      setAddingSection(false);
      rail.reload();
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : String(cause));
    }
  }

  async function removeSection(section: BotSection) {
    try {
      await rpc.call("deleteSection", { sectionId: section.id });
      rail.reload();
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : String(cause));
    }
  }

  async function deleteBot() {
    if (!deleteTarget || deleting) return;
    setDeleting(true);
    try {
      await rpc.call("deleteBot", { botId: deleteTarget.id });
      if (activeBotId === deleteTarget.id) {
        navigate.toPluginPanel(PANEL_PATH, { subPath: "", replace: true });
      }
      toast.success(`Deleted ${deleteTarget.name}`);
      setDeleteTarget(null);
      rail.reload();
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setDeleting(false);
    }
  }

  const bots = rail.data?.bots ?? [];
  const sections = rail.data?.sections ?? [];

  const cards = useMemo<BotCardModel[]>(() => {
    const threadById = new Map(live.threads.map((thread) => [thread.id, thread]));
    return bots.map((bot) => {
      const name = displayName(bot);
      const chats = bot.chats
        .map((chat) => {
          const thread = threadById.get(chat.threadId);
          return {
            threadId: chat.threadId,
            title:
              thread?.title?.trim() ||
              thread?.titleFallback?.trim() ||
              chat.title?.trim() ||
              "New chat",
            updatedAt: thread?.updatedAt ?? chat.updatedAt,
            indicator: chatIndicator(thread, chat.status),
            indicatorLabel: thread?.indicatorLabel ?? null,
            status: thread?.status ?? chat.status,
            hasPendingInteraction: thread?.hasPendingInteraction ?? false,
            archived: thread?.isArchived ?? false,
            working: threadIsWorking(thread),
          };
        })
        .filter((chat) => !chat.archived)
        .sort((left, right) => right.updatedAt - left.updatedAt);
      const waiting = chats.some(
        (chat) =>
          chat.hasPendingInteraction ||
          chat.indicator === "waiting-for-input" ||
          chat.indicator === "queued-waiting",
      );
      const working = chats.some((chat) => chat.working);
      return {
        bot,
        name,
        isDraft: bot.status === "draft",
        isActive: bot.id === highlightedBotId,
        chats,
        state: waiting ? "waiting" : working ? "working" : "idle",
      };
    });
  }, [bots, live.threads, highlightedBotId]);

  const sectionBuckets = useMemo(() => {
    const modelById = new Map(cards.map((card) => [card.bot.id, card]));
    return [
      {
        id: null as string | null,
        name: "Main",
        section: undefined as BotSection | undefined,
        cards: cards.filter(
          (card) =>
            !card.bot.sectionId ||
            !sections.some((section) => section.id === card.bot.sectionId),
        ),
      },
      ...sections.map((section) => ({
        id: section.id as string | null,
        name: section.name,
        section: section as BotSection | undefined,
        cards: cards.filter((card) => card.bot.sectionId === section.id),
      })),
    ].filter(
      (bucket) =>
        bucket.id !== null || bucket.cards.length > 0 || sections.length === 0,
    );
  }, [cards, sections]);

  if (collapsed) {
    const minis = cards.slice(0, 4);
    return (
      <div
        className="relative mb-0.5 rounded-xl border border-border bg-card/60"
        data-testid="bots-box"
      >
        <button
          type="button"
          aria-label="Expand Kru box"
          aria-expanded={false}
          onClick={toggleCollapsed}
          className="flex h-[38px] w-full items-center gap-1.5 rounded-xl px-2.5 text-left transition-colors hover:bg-accent/50"
        >
          <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.09em] text-muted-foreground">
            <Icon name="AiContentGenerator01" className="size-3.5 text-primary" aria-hidden />
            Kru
          </span>
          <span className="rounded-full bg-muted px-1.5 font-mono text-[10px] leading-[15px] text-muted-foreground">
            {bots.length}
          </span>
          <span className="ml-auto flex items-center">
            {minis.map((card, index) => (
              <span
                key={card.bot.id}
                className={cn(
                  "inline-flex size-5 items-center justify-center overflow-hidden rounded-full bg-card ring-2 ring-card",
                  index > 0 && "-ml-1.5",
                )}
              >
                <BotAvatar
                  botId={card.bot.id}
                  emoji={card.bot.emoji}
                  avatar={card.bot.avatar ?? null}
                  size="sm"
                  className="size-5 text-[10px]"
                />
              </span>
            ))}
            {cards.length > 4 ? (
              <span className="ml-1.5 font-mono text-[10px] text-muted-foreground">
                +{cards.length - 4}
              </span>
            ) : null}
          </span>
          <Icon
            name="ChevronDown"
            className="ml-1 size-3.5 shrink-0 text-muted-foreground"
            aria-hidden
          />
        </button>
      </div>
    );
  }

  return (
    <div
      className="relative mb-0.5 rounded-xl border border-border bg-card/60"
      data-testid="bots-box"
    >
      <div className="flex h-9 items-center gap-1.5 px-1.5 pl-2.5">
        <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.09em] text-muted-foreground">
          <Icon name="AiContentGenerator01" className="size-3.5 text-primary" aria-hidden />
          Kru
        </span>
        <span className="rounded-full bg-muted px-1.5 font-mono text-[10px] leading-[15px] text-muted-foreground">
          {bots.length}
        </span>
        <span className="flex-1" />
        <button
          type="button"
          aria-label="New section"
          title="New section"
          onClick={() => setAddingSection((value) => !value)}
          className="inline-flex size-6 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
        >
          <Icon name="FolderPlus" className="size-3.5" aria-hidden />
        </button>
        <button
          type="button"
          aria-label={isCreating ? "Creating bot…" : "New bot"}
          title="New bot"
          disabled={isCreating}
          onClick={() => void createBot()}
          className="inline-flex size-6 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground disabled:opacity-50"
        >
          <Icon name="Plus" className="size-3.5" aria-hidden />
        </button>
        <button
          type="button"
          aria-label="Collapse Kru"
          title="Collapse Kru"
          aria-expanded
          onClick={toggleCollapsed}
          className="inline-flex size-6 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
        >
          <Icon name="ChevronUp" className="size-3.5" aria-hidden />
        </button>
      </div>

      {addingSection ? (
        <div className="flex items-center gap-1 px-2 pb-1.5">
          <Input
            className="h-7 min-w-0 flex-1 text-xs"
            placeholder="Section name"
            aria-label="Section name"
            value={sectionDraft}
            onChange={(event) => setSectionDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") void createSection();
              if (event.key === "Escape") setAddingSection(false);
            }}
          />
          <Button
            type="button"
            size="sm"
            className="h-7 px-2 text-xs"
            onClick={() => void createSection()}
          >
            Add
          </Button>
        </div>
      ) : null}

      <div className="pb-1.5">
        {rail.error !== null ? (
          <p className="px-3 py-2 text-xs text-destructive">{rail.error}</p>
        ) : rail.data === null ? (
          <p className="px-3 py-2 text-xs text-muted-foreground">
            Loading bots…
          </p>
        ) : bots.length === 0 ? (
          <div className="px-3 pb-2 pt-1 text-center">
            <p className="text-xs text-muted-foreground">No bots yet.</p>
            <Button
              type="button"
              size="sm"
              className="mt-2 h-7 px-2 text-xs"
              disabled={isCreating}
              onClick={() => void createBot()}
            >
              New bot
            </Button>
          </div>
        ) : (
          sectionBuckets.map((bucket) => (
            <div key={bucket.id ?? "main"}>
              {bucket.id !== null ? (
                <div className="group/section flex items-center gap-2 px-2.5 pb-0.5 pt-1.5 text-[9.5px] font-semibold uppercase tracking-[0.09em] text-muted-foreground/80">
                  <span className="min-w-0 truncate">{bucket.name}</span>
                  {bucket.section ? (
                    <button
                      type="button"
                      aria-label={`Delete section ${bucket.name}`}
                      title="Delete section"
                      onClick={() => void removeSection(bucket.section!)}
                      className="ml-auto inline-flex size-4 items-center justify-center rounded text-muted-foreground/60 opacity-0 transition-opacity hover:text-destructive group-hover/section:opacity-100 focus-visible:opacity-100"
                    >
                      <Icon name="X" className="size-3" aria-hidden />
                    </button>
                  ) : null}
                </div>
              ) : null}
              {bucket.cards.map((card) => {
                const { bot, name, isDraft, isActive, chats } = card;
                const isOpen = expanded.includes(bot.id);
                const roleText = (bot.role ?? "").trim();
                const subline = roleText
                  ? roleText
                  : isDraft
                    ? "Draft · not published"
                    : previewInstructions(bot.instructions);
                const stateClass =
                  card.state === "working"
                    ? "bg-primary animate-pulse"
                    : card.state === "waiting"
                      ? "bg-warning"
                      : "";
                return (
                  <div key={bot.id}>
                    <div
                      role="button"
                      tabIndex={0}
                      aria-label={`Open ${name}`}
                      aria-current={isActive ? "page" : undefined}
                      onClick={() => openBot(bot.id)}
                      onKeyDown={(event: ReactKeyboardEvent<HTMLDivElement>) => {
                        if (event.target !== event.currentTarget) return;
                        if (event.key === "Enter" || event.key === " ") {
                          event.preventDefault();
                          openBot(bot.id);
                        }
                      }}
                      onContextMenu={(event: ReactMouseEvent<HTMLDivElement>) => {
                        event.preventDefault();
                        event.stopPropagation();
                        setMenu({
                          botId: bot.id,
                          x: Math.max(
                            8,
                            Math.min(event.clientX, window.innerWidth - MENU_WIDTH - 8),
                          ),
                          y: Math.max(
                            8,
                            Math.min(event.clientY, window.innerHeight - 120),
                          ),
                        });
                      }}
                      className={cn(
                        "group/bot relative mx-1 flex min-h-9 cursor-pointer items-center gap-2 rounded-[9px] px-2 py-1 text-left transition-colors hover:bg-accent/60",
                        isActive && "bg-accent ring-1 ring-border",
                      )}
                    >
                      <BotAvatar
                        botId={bot.id}
                        emoji={bot.emoji}
                        avatar={bot.avatar ?? null}
                        size="sm"
                        className="size-7 shrink-0 text-sm"
                        animateOnHover
                      />
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center gap-1">
                          <span className="truncate text-[12.5px] font-medium leading-[17px] tracking-[-0.005em]">
                            {name}
                          </span>
                          {isDraft ? (
                            <span className="shrink-0 rounded border border-border px-1 text-[8.5px] font-semibold uppercase leading-[13px] tracking-[0.04em] text-muted-foreground">
                              DRAFT
                            </span>
                          ) : null}
                        </span>
                        <span className="block truncate text-[10.5px] leading-[14px] text-muted-foreground">
                          {subline}
                        </span>
                      </span>
                      <span className="flex shrink-0 items-center gap-0.5">
                        {card.state !== "idle" ? (
                          <span
                            title={card.state === "waiting" ? "Needs input" : "Working"}
                            aria-label={
                              card.state === "waiting" ? "Needs input" : "Working"
                            }
                            role="img"
                            className={cn(
                              "mr-0.5 size-1.5 shrink-0 rounded-full group-hover/bot:hidden group-focus-within/bot:hidden",
                              stateClass,
                            )}
                          />
                        ) : null}
                        <span className="hidden items-center gap-0.5 group-focus-within/bot:inline-flex group-hover/bot:inline-flex">
                          <button
                            type="button"
                            aria-label={`New thread for ${name}`}
                            title="New chat"
                            onClick={(event) => {
                              event.stopPropagation();
                              openNewChat(bot.id);
                            }}
                            className="inline-flex size-[22px] items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
                          >
                            <Icon name="MessageCirclePlus" className="size-3.5" aria-hidden />
                          </button>
                          <button
                            type="button"
                            aria-label={`Edit ${name}`}
                            title="Edit bot"
                            onClick={(event) => {
                              event.stopPropagation();
                              openEdit(bot.id);
                            }}
                            className="inline-flex size-[22px] items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
                          >
                            <Icon name="Edit" className="size-3.5" aria-hidden />
                          </button>
                        </span>
                        {chats.length > 0 ? (
                          <button
                            type="button"
                            aria-label={`${isOpen ? "Collapse" : "Expand"} ${name} threads`}
                            aria-expanded={isOpen}
                            title="Recent chats"
                            onClick={(event) => {
                              event.stopPropagation();
                              toggleExpanded(bot.id);
                            }}
                            className="inline-flex size-[22px] items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
                          >
                            <Icon
                              name={isOpen ? "ChevronDown" : "ChevronRight"}
                              className="size-3.5"
                              aria-hidden
                            />
                          </button>
                        ) : null}
                      </span>
                    </div>
                    {isOpen && chats.length > 0 ? (
                      <ul
                        aria-label={`${name} recent threads`}
                        className="mb-1 ml-[22px] mr-1 border-l border-border pl-2.5"
                      >
                        {chats.slice(0, 3).map((chat) => {
                          const isActiveChat = chat.threadId === highlightedChatThreadId;
                          return (
                            <li key={chat.threadId}>
                              <button
                                type="button"
                                aria-current={isActiveChat ? "page" : undefined}
                                onClick={(event) => {
                                  event.stopPropagation();
                                  openChat(bot.id, chat.threadId);
                                }}
                                className={cn(
                                  "flex h-[25px] w-full min-w-0 items-center gap-1.5 rounded-md px-1.5 text-left text-[11.5px] text-muted-foreground transition-colors hover:bg-accent/60 hover:text-foreground",
                                  isActiveChat &&
                                    "bg-accent font-medium text-foreground",
                                )}
                              >
                                <span className="flex size-3 shrink-0 items-center justify-center">
                                  {hasStatusGlyph(chat.indicator) ? (
                                    <StatusGlyph
                                      indicator={chat.indicator}
                                      label={chat.indicatorLabel}
                                      className="size-3"
                                    />
                                  ) : null}
                                </span>
                                <span className="min-w-0 flex-1 truncate">
                                  {chat.title}
                                </span>
                                <span className="shrink-0 text-[10px] tabular-nums text-muted-foreground/70">
                                  {formatRelative(chat.updatedAt)}
                                </span>
                              </button>
                            </li>
                          );
                        })}
                        {chats.length > 3 ? (
                          <li>
                            <button
                              type="button"
                              onClick={(event) => {
                                event.stopPropagation();
                                openBot(bot.id);
                              }}
                              className="flex h-6 items-center gap-1 rounded-md px-1.5 text-[10.5px] font-medium text-muted-foreground transition-colors hover:bg-accent/60 hover:text-foreground"
                            >
                              View all {chats.length} chats
                              <Icon name="ArrowRight" className="size-2.5" aria-hidden />
                            </button>
                          </li>
                        ) : null}
                      </ul>
                    ) : null}
                  </div>
                );
              })}
            </div>
          ))
        )}
      </div>

      {menu !== null
        ? (() => {
            const target = cards.find((card) => card.bot.id === menu.botId);
            if (!target) return null;
            const items = [
              {
                label: "Assign existing chat…",
                onSelect: () => {
                  setMenu(null);
                  setAssignTarget({ id: target.bot.id, name: target.name });
                },
              },
              {
                label: "Delete bot",
                destructive: true,
                onSelect: () => {
                  setMenu(null);
                  setDeleteTarget({ id: target.bot.id, name: target.name });
                },
              },
            ];
            return createPortal(
              <div {...scopeProps}>
                <button
                  type="button"
                  aria-label="Close menu"
                  className="fixed inset-0 z-40 cursor-default"
                  onClick={() => setMenu(null)}
                  onContextMenu={(event) => {
                    event.preventDefault();
                    setMenu(null);
                  }}
                />
                <div
                  role="menu"
                  aria-label={`${target.name} actions`}
                  className="fixed z-50 rounded-lg border border-border bg-popover p-1 text-popover-foreground shadow-md"
                  style={{ left: menu.x, top: menu.y, width: MENU_WIDTH }}
                >
                  {items.map((item) => (
                    <button
                      key={item.label}
                      type="button"
                      role="menuitem"
                      onClick={item.onSelect}
                      className={cn(
                        "block w-full rounded-md px-2 py-1.5 text-left text-xs outline-none hover:bg-accent focus-visible:bg-accent",
                        item.destructive && "text-destructive",
                      )}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
              </div>,
              document.body,
            );
          })()
        : null}

      <Dialog
        open={deleteTarget !== null}
        onOpenChange={(open) => {
          if (!open && !deleting) setDeleteTarget(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete {deleteTarget?.name}?</DialogTitle>
            <DialogDescription>
              Its chats stay in BB but stop following these instructions.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <DialogClose asChild>
              <Button variant="outline" disabled={deleting}>
                Cancel
              </Button>
            </DialogClose>
            <Button
              variant="destructive"
              disabled={deleting}
              onClick={() => void deleteBot()}
            >
              {deleting ? "Deleting…" : "Delete"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {assignTarget ? (
        <AssignChatDialog
          botId={assignTarget.id}
          botName={assignTarget.name}
          open
          onOpenChange={(open) => {
            if (!open) setAssignTarget(null);
          }}
          onAssigned={() => rail.reload()}
        />
      ) : null}
    </div>
  );
}
