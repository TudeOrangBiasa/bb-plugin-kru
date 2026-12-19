import {
  experimental_useSidebarThreadSplit as useSidebarThreadSplit,
  type PluginSidebarThread,
} from "@get-bb/plugin-sdk/app";
import { Icon } from "@/components/ui/icon";
import { cn } from "@/lib/utils";
import { ProviderGlyph } from "./ProviderGlyph";
import { RowContextMenu, type RowMenuItem } from "./RowContextMenu";
import { StatusOrTime } from "./StatusGlyph";
import { threadDisplayTitle } from "./inbox";
import { resolveSnoozePresets } from "./lifecycle";
import { useSidebarThreadActions } from "./sidebar-actions";

/** Absolute wake time for the "Tomorrow" snooze preset. */
export function tomorrowWake(now = new Date()): number {
  const presets = resolveSnoozePresets(now);
  return (
    presets.find((preset) => preset.id === "tomorrow") ??
    presets[presets.length - 1]!
  ).snoozedUntil;
}

/**
 * One thread as a compact two-line row: title on top, then project, branch,
 * activity, and provider on one metadata line. Status lives in a single
 * trailing slot; hover swaps it for the shelf actions.
 */
export function ThreadRow({
  thread,
  projectName,
  projectColor,
  isActive,
  canPark,
  onNavigate,
  onSettle,
  onSnooze,
  now,
}: {
  thread: PluginSidebarThread;
  projectName: string | null;
  projectColor: string;
  isActive: boolean;
  /** False while the thread is working or blocked on the user. */
  canPark: boolean;
  onNavigate: () => void;
  onSettle: () => void;
  onSnooze: (snoozedUntil: number) => void;
  /** Quantized clock, so every row in one render agrees on "now". */
  now: number;
}) {
  const actions = useSidebarThreadActions();
  const { splitProps, layout } = useSidebarThreadSplit(thread.id);
  const title = threadDisplayTitle(thread);
  const branch = thread.environment?.branchName ?? null;
  const host = thread.host?.name ?? null;

  const counts: Array<{ icon: "Workflow" | "UserRoundPlus" | "Terminal"; label: string }> = [];
  if (thread.activity.workflows > 0) {
    counts.push({
      icon: "Workflow",
      label: `${thread.activity.workflows} workflows`,
    });
  }
  if (thread.activity.backgroundAgents > 0) {
    counts.push({
      icon: "UserRoundPlus",
      label: `${thread.activity.backgroundAgents} background agents`,
    });
  }
  if (thread.activity.backgroundCommands > 0) {
    counts.push({
      icon: "Terminal",
      label: `${thread.activity.backgroundCommands} background commands`,
    });
  }

  const extraItems: RowMenuItem[] = canPark
    ? [
        {
          label: "Snooze until tomorrow",
          onSelect: () => onSnooze(tomorrowWake()),
        },
        { label: "Settle thread", onSelect: onSettle },
      ]
    : [];

  return (
    <RowContextMenu thread={thread} extraItems={extraItems}>
      <div
        className={cn(
          "group/row relative flex min-h-[46px] items-center gap-1.5 rounded-[9px] py-[6px] pl-2.5 pr-2 transition-colors",
          isActive ? "bg-sidebar-accent" : "hover:bg-sidebar-accent/60",
          !isActive && layout !== null && "bg-sidebar-accent/30",
        )}
      >
        {isActive ? (
          <span
            aria-hidden
            className="pointer-events-none absolute bottom-[11px] left-0 top-[11px] w-0.5 rounded-full bg-primary"
          />
        ) : null}
        <a
          data-sidebar-thread-shortcut-target=""
          data-sidebar-thread-id={thread.id}
          href="#"
          aria-label={title}
          {...splitProps}
          onClick={(event) => {
            event.preventDefault();
            actions.open(thread.id, {
              split: event.metaKey || event.ctrlKey,
            });
            onNavigate();
          }}
          className="absolute inset-0 cursor-pointer rounded-[9px]"
        />
        <div className="pointer-events-none relative min-w-0 flex-1">
          <div
            className={cn(
              "truncate text-[12.5px] leading-[17.5px] tracking-[-0.005em] text-foreground",
              thread.isUnread ? "font-semibold" : "font-medium",
            )}
          >
            {title}
          </div>
          <div className="mt-0.5 flex min-w-0 items-center gap-1.5 overflow-hidden whitespace-nowrap text-[10.5px] leading-[14px] text-muted-foreground">
            {projectName ? (
              <span className="inline-flex max-w-[92px] shrink-0 items-center gap-1">
                <span
                  aria-hidden
                  className="size-1.5 shrink-0 rounded-[2px]"
                  style={{ backgroundColor: projectColor }}
                />
                <span className="truncate">{projectName}</span>
              </span>
            ) : null}
            {projectName && (branch !== null || host !== null) ? (
              <span
                aria-hidden
                className="size-0.5 shrink-0 rounded-full bg-muted-foreground/60"
              />
            ) : null}
            {branch !== null ? (
              <span className="min-w-0 truncate font-mono text-[9.8px] text-muted-foreground/80">
                {branch}
              </span>
            ) : host !== null ? (
              <span className="min-w-0 truncate text-muted-foreground/80">
                {host}
              </span>
            ) : null}
            {counts.map((item) => (
              <span
                key={item.icon}
                aria-label={item.label}
                title={item.label}
                className="inline-flex h-3.5 shrink-0 items-center gap-0.5 rounded bg-muted px-1 font-mono text-[9px] text-muted-foreground"
              >
                <Icon name={item.icon} className="size-2.5" aria-hidden />
                {item.label.split(" ")[0]}
              </span>
            ))}
            <ProviderGlyph providerId={thread.providerId} className="ml-px" />
          </div>
        </div>
        <div
          className={cn(
            "relative flex w-7 shrink-0 items-center justify-end transition-opacity",
            canPark &&
              "group-hover/row:opacity-0 group-focus-within/row:opacity-0",
          )}
        >
          <StatusOrTime
            indicator={thread.indicator}
            label={thread.indicatorLabel}
            updatedAt={thread.updatedAt}
            now={now}
          />
        </div>
        {canPark ? (
          <div className="absolute right-1.5 top-1/2 z-10 hidden -translate-y-1/2 items-center gap-0.5 rounded-md bg-sidebar-accent p-0.5 ring-1 ring-border group-focus-within/row:flex group-hover/row:flex">
            <button
              type="button"
              aria-label="Snooze until tomorrow"
              title="Snooze until tomorrow"
              onClick={(event) => {
                event.preventDefault();
                event.stopPropagation();
                onSnooze(tomorrowWake());
              }}
              className="pointer-events-auto inline-flex size-[22px] items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
            >
              <Icon name="Clock" className="size-3" aria-hidden />
            </button>
            <button
              type="button"
              aria-label="Settle thread"
              title="Settle thread"
              onClick={(event) => {
                event.preventDefault();
                event.stopPropagation();
                onSettle();
              }}
              className="pointer-events-auto inline-flex size-[22px] items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
            >
              <Icon name="Check" className="size-3" aria-hidden />
            </button>
          </div>
        ) : null}
      </div>
    </RowContextMenu>
  );
}
