import { useEffect, useMemo, useState } from "react";
import {
  experimental_usePluginId,
  experimental_useSidebarThreads as useSidebarThreads,
  useBbContext,
  type PluginThreadListProps,
} from "@get-bb/plugin-sdk/app";
import { parseRoute } from "@/bots";
import { PANEL_PATH } from "@/components/panel-path";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Icon } from "@/components/ui/icon";
import { useBotsRpc, useQuery } from "@/components/use-query";
import { cn } from "@/lib/utils";
import { BotsBox } from "./BotsBox";
import { SlimRow } from "./SlimRow";
import { ThreadRow } from "./ThreadRow";
import {
  filterByProject,
  hideChildrenOfVisibleParents,
  partitionPinned,
  searchThreadsByTitle,
  sortByCreatedAtDescending,
  visibleInboxThreads,
} from "./inbox";
import { useLifecycle } from "./useLifecycle";
import type { PluginSidebarThread } from "@get-bb/plugin-sdk/app";

const ALL_PROJECTS = "__all__";
const PROJECT_COLORS = [
  "#8b8cf8",
  "#34d399",
  "#f59e0b",
  "#f472b6",
  "#60a5fa",
  "#fb927c",
];

export type ThreadInboxProps = PluginThreadListProps & {
  /** Still passed by some bb hosts for the sidebar search field. */
  searchQuery?: string;
};

function projectColor(projectId: string): string {
  let hash = 0;
  for (let index = 0; index < projectId.length; index += 1) {
    hash = (hash * 31 + projectId.charCodeAt(index)) >>> 0;
  }
  return PROJECT_COLORS[hash % PROJECT_COLORS.length]!;
}

/**
 * The merged Home sidebar: a collapsible Bots box docked above the calm
 * thread inbox. Threads owned by a bot are hidden here and live under their
 * bot instead, so one thread never appears twice.
 */
export function ThreadInbox({
  activeThreadId,
  onNavigate,
  searchQuery = "",
}: ThreadInboxProps) {
  const { status, threads, projects } = useSidebarThreads();
  const rpc = useBotsRpc();
  const pluginId = experimental_usePluginId();
  const panel = useBbContext().experimental_pluginPanel;
  const railQuery = useQuery(() => rpc.call("listRail", null), "rail");
  const lifecycle = useLifecycle(threads);

  const [scope, setScope] = useState<string>(ALL_PROJECTS);
  const [nowMinute, setNowMinute] = useState(() =>
    Math.floor(Date.now() / 60_000),
  );
  const [showSnoozed, setShowSnoozed] = useState(false);
  const [showSettled, setShowSettled] = useState(false);

  useEffect(() => {
    const timer = setInterval(
      () => setNowMinute(Math.floor(Date.now() / 60_000)),
      60_000,
    );
    return () => clearInterval(timer);
  }, []);
  const now = nowMinute * 60_000;

  const panelRoute =
    panel !== null && panel.pluginId === pluginId && panel.path === PANEL_PATH
      ? parseRoute(panel.subPath)
      : null;
  const activeBotId =
    panelRoute !== null &&
    panelRoute.view !== "list" &&
    panelRoute.view !== "new"
      ? panelRoute.botId
      : null;
  const activeChatThreadId =
    panelRoute !== null && panelRoute.view === "chat"
      ? panelRoute.threadId
      : null;

  const botThreadIds = useMemo(
    () =>
      new Set(
        (railQuery.data?.bots ?? []).flatMap((bot) =>
          bot.chats.map((chat) => chat.threadId),
        ),
      ),
    [railQuery.data],
  );

  /**
   * A bot conversation owns its whole subtree. Direct bot chats come from the
   * Bots box, their swarm children (and grandchildren) are reached through the
   * thread header chip, so none of them belong in the human Inbox. Threads
   * this plugin spawned are also hidden immediately, before listRail lands.
   */
  const hiddenBotTree = useMemo(() => {
    const hidden = new Set<string>(botThreadIds);
    for (const thread of threads) {
      if (thread.originPluginId === pluginId) hidden.add(thread.id);
    }
    const childrenByParent = new Map<string, string[]>();
    for (const thread of threads) {
      if (!thread.parentThreadId) continue;
      const siblings = childrenByParent.get(thread.parentThreadId);
      if (siblings) siblings.push(thread.id);
      else childrenByParent.set(thread.parentThreadId, [thread.id]);
    }
    const queue = [...hidden];
    while (queue.length > 0) {
      const parentId = queue.pop()!;
      for (const childId of childrenByParent.get(parentId) ?? []) {
        if (hidden.has(childId)) continue;
        hidden.add(childId);
        queue.push(childId);
      }
    }
    return hidden;
  }, [botThreadIds, pluginId, threads]);

  const projectNameById = useMemo(
    () => new Map(projects.map((project) => [project.id, project.name])),
    [projects],
  );

  const { pinned, inbox, snoozed, settled } = useMemo(() => {
    const scoped = filterByProject(
      visibleInboxThreads(threads).filter(
        (thread) => !hiddenBotTree.has(thread.id),
      ),
      scope === ALL_PROJECTS ? null : scope,
    );
    // Children live in their parent's header chip instead of the flat list;
    // an orphan whose parent is not on screen stays here.
    const matched = searchThreadsByTitle(
      hideChildrenOfVisibleParents(scoped),
      searchQuery,
    );
    const active: PluginSidebarThread[] = [];
    const onSnoozeShelf: PluginSidebarThread[] = [];
    const onSettledShelf: PluginSidebarThread[] = [];
    for (const thread of matched) {
      const shelf = lifecycle.shelfFor(thread);
      if (shelf === "snoozed") onSnoozeShelf.push(thread);
      else if (shelf === "settled") onSettledShelf.push(thread);
      else active.push(thread);
    }
    const split = partitionPinned(active);
    return {
      pinned: sortByCreatedAtDescending(split.pinned),
      inbox: sortByCreatedAtDescending(split.inbox),
      snoozed: [...onSnoozeShelf].sort(
        (left, right) =>
          (lifecycle.wakeAtFor(left) ?? 0) - (lifecycle.wakeAtFor(right) ?? 0),
      ),
      settled: sortByCreatedAtDescending(onSettledShelf),
    };
  }, [hiddenBotTree, lifecycle, scope, searchQuery, threads]);

  const scopeLabel =
    scope === ALL_PROJECTS
      ? "All projects"
      : (projectNameById.get(scope) ?? "All projects");

  const renderRow = (thread: PluginSidebarThread) => (
    <ThreadRow
      key={thread.id}
      thread={thread}
      projectName={projectNameById.get(thread.projectId) ?? null}
      projectColor={projectColor(thread.projectId)}
      isActive={thread.id === activeThreadId}
      canPark={lifecycle.canPark(thread)}
      onNavigate={onNavigate}
      onSettle={() => lifecycle.settle(thread.id)}
      onSnooze={(until) => lifecycle.snooze(thread.id, until)}
      now={now}
    />
  );

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden px-1.5 pb-3">
        <div className="pt-0.5">
          <BotsBox
            rail={railQuery}
            activeBotId={activeBotId}
            activeChatThreadId={activeChatThreadId}
            activeThreadId={activeThreadId}
            onNavigate={onNavigate}
          />
        </div>

        <div className="flex shrink-0 items-center gap-1 px-1 pb-0.5 pt-1.5">
          <Select value={scope} onValueChange={setScope}>
            <SelectTrigger
              className="h-7 min-w-0 flex-1 border-0 bg-transparent px-1.5 py-1 text-[11.5px] font-medium text-muted-foreground shadow-none hover:bg-sidebar-accent hover:text-foreground focus:ring-0"
              aria-label={`Project scope: ${scopeLabel}`}
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL_PROJECTS} className="text-xs">
                All projects
              </SelectItem>
              {projects.map((project) => (
                <SelectItem
                  key={project.id}
                  value={project.id}
                  className="text-xs"
                >
                  {project.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        {status === "loading" ? null : status === "error" ? (
          <p
            role="status"
            className="px-2 py-6 text-center text-xs text-muted-foreground"
          >
            Could not load threads.
          </p>
        ) : pinned.length + inbox.length + snoozed.length + settled.length ===
          0 ? (
          <p
            role="status"
            className="px-2 py-6 text-center text-xs text-muted-foreground"
          >
            {searchQuery.trim() ? "No threads found" : "No threads yet"}
          </p>
        ) : (
          <>
            {pinned.length > 0 ? (
              <Shelf label="Pinned" count={pinned.length}>
                {pinned.map(renderRow)}
              </Shelf>
            ) : null}
            {inbox.length > 0 ? (
              <Shelf label="Inbox" count={inbox.length}>
                {inbox.map(renderRow)}
              </Shelf>
            ) : null}
            <ParkedShelf
              label="Snoozed"
              threads={snoozed}
              expanded={showSnoozed}
              onToggle={() => setShowSnoozed((open) => !open)}
              shelf="snoozed"
              activeThreadId={activeThreadId}
              lifecycle={lifecycle}
              onNavigate={onNavigate}
              now={now}
            />
            <ParkedShelf
              label="Settled"
              threads={settled}
              expanded={showSettled}
              onToggle={() => setShowSettled((open) => !open)}
              shelf="settled"
              activeThreadId={activeThreadId}
              lifecycle={lifecycle}
              onNavigate={onNavigate}
              now={now}
            />
          </>
        )}
      </div>
    </div>
  );
}

function Shelf({
  label,
  count,
  children,
}: {
  label: string;
  count: number;
  children: React.ReactNode;
}) {
  return (
    <section aria-label={label}>
      <div className="flex items-center gap-1.5 px-1.5 pb-1 pt-2.5">
        <h2 className="text-[9.5px] font-semibold uppercase tracking-[0.09em] text-muted-foreground/80">
          {label}
        </h2>
        <span className="font-mono text-[9.5px] leading-none text-muted-foreground/60">
          {count}
        </span>
        <span className="h-px flex-1 bg-sidebar-border/70" />
      </div>
      <ul className="flex flex-col gap-px">{children}</ul>
    </section>
  );
}

function ParkedShelf({
  label,
  threads,
  expanded,
  onToggle,
  shelf,
  activeThreadId,
  lifecycle,
  onNavigate,
  now,
}: {
  label: string;
  threads: readonly PluginSidebarThread[];
  expanded: boolean;
  onToggle: () => void;
  shelf: "snoozed" | "settled";
  activeThreadId: string | null;
  lifecycle: ReturnType<typeof useLifecycle>;
  onNavigate: () => void;
  now: number;
}) {
  if (threads.length === 0) return null;
  return (
    <section
      aria-label={label}
      className="mt-2 border-t border-sidebar-border/60 pt-1"
    >
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={expanded}
        className="flex h-7 w-full items-center gap-1.5 rounded-md px-1.5 text-left text-[10.5px] font-medium text-muted-foreground/80 transition-colors hover:bg-sidebar-accent/60 hover:text-foreground"
      >
        <Icon
          name="ChevronRight"
          className={cn(
            "size-3 shrink-0 transition-transform",
            expanded && "rotate-90",
          )}
          aria-hidden
        />
        <span>{label}</span>
        <span className="ml-auto font-mono text-[9.5px] font-normal text-muted-foreground/60">
          {threads.length}
        </span>
      </button>
      {expanded ? (
        <ul className="flex flex-col gap-px pt-0.5">
          {threads.map((thread) => (
            <SlimRow
              key={thread.id}
              thread={thread}
              isActive={thread.id === activeThreadId}
              shelf={shelf}
              wakeAt={lifecycle.wakeAtFor(thread)}
              now={now}
              onNavigate={onNavigate}
              onRestore={() =>
                shelf === "snoozed"
                  ? lifecycle.unsnooze(thread.id)
                  : lifecycle.unsettle(thread.id)
              }
            />
          ))}
        </ul>
      ) : null}
    </section>
  );
}
