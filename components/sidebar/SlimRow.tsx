import {
  experimental_useSidebarThreadSplit as useSidebarThreadSplit,
  type PluginSidebarThread,
} from "@get-bb/plugin-sdk/app";
import { Icon } from "@/components/ui/icon";
import { cn } from "@/lib/utils";
import { RowContextMenu } from "./RowContextMenu";
import { StatusOrTime } from "./StatusGlyph";
import { threadDisplayTitle } from "./inbox";
import { snoozeWakeLabel } from "./lifecycle";
import { useSidebarThreadActions } from "./sidebar-actions";

/**
 * A parked thread: one compact line instead of a row. Density comes from the
 * user parking work, never from the sidebar guessing what still matters.
 */
export function SlimRow({
  thread,
  isActive,
  shelf,
  wakeAt,
  now,
  onNavigate,
  onRestore,
}: {
  thread: PluginSidebarThread;
  isActive: boolean;
  shelf: "snoozed" | "settled";
  wakeAt: number | null;
  now: number;
  onNavigate: () => void;
  onRestore: () => void;
}) {
  const actions = useSidebarThreadActions();
  const { splitProps, layout } = useSidebarThreadSplit(thread.id);
  const title = threadDisplayTitle(thread);
  const restoreLabel = shelf === "snoozed" ? "Wake thread now" : "Un-settle thread";

  return (
    <RowContextMenu
      thread={thread}
      extraItems={[{ label: restoreLabel, onSelect: onRestore }]}
    >
      <div
        className={cn(
          "group/slim relative flex h-7 items-center gap-2 rounded-md px-2 text-[11px] transition-colors",
          isActive ? "bg-sidebar-accent" : "hover:bg-sidebar-accent/60",
          !isActive && layout !== null && "bg-sidebar-accent/30",
        )}
      >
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
          className="absolute inset-0 cursor-pointer rounded-md"
        />
        <span
          className={cn(
            "pointer-events-none relative min-w-0 flex-1 truncate",
            isActive
              ? "text-foreground"
              : "text-muted-foreground/80 group-hover/slim:text-foreground",
          )}
        >
          {title}
        </span>
        <span className="pointer-events-none relative flex w-12 shrink-0 items-center justify-end tabular-nums text-[10px] text-muted-foreground/70">
          <span className="flex items-center group-hover/slim:opacity-0">
            {shelf === "snoozed" && wakeAt !== null ? (
              <span title={new Date(wakeAt).toLocaleString()}>
                {snoozeWakeLabel(wakeAt, now)}
              </span>
            ) : (
              <StatusOrTime
                indicator={thread.indicator}
                label={thread.indicatorLabel}
                updatedAt={thread.updatedAt}
                now={now}
              />
            )}
          </span>
          <button
            type="button"
            aria-label={restoreLabel}
            title={restoreLabel}
            onClick={(event) => {
              event.preventDefault();
              event.stopPropagation();
              onRestore();
            }}
            className="pointer-events-auto absolute -right-1 top-1/2 inline-flex size-5 -translate-y-1/2 items-center justify-center rounded text-muted-foreground opacity-0 transition-opacity hover:text-foreground focus-visible:opacity-100 group-hover/slim:opacity-100"
          >
            <Icon
              name={shelf === "snoozed" ? "Clock" : "ArrowTurnBackward"}
              className="size-3"
              aria-hidden
            />
          </button>
        </span>
      </div>
    </RowContextMenu>
  );
}
