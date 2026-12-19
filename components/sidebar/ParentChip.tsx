import {
  experimental_useSidebarThreads as useSidebarThreads,
} from "@get-bb/plugin-sdk/app";
import type { ThreadHeaderActionProps } from "./types";
import { Icon } from "@/components/ui/icon";
import { cn } from "@/lib/utils";
import { Disc } from "./Disc";
import { parentOf, threadDisplayTitle } from "./inbox";
import { useSidebarThreadActions } from "./sidebar-actions";

/**
 * The way back out of a child thread. The flat inbox hides a child while its
 * parent is on screen, so this chip opens the parent from the thread header.
 */
export function ParentChip({
  threadId,
  isCompactViewport,
}: ThreadHeaderActionProps) {
  const { threads } = useSidebarThreads();
  const actions = useSidebarThreadActions();

  const parent = parentOf(threads, threadId);
  if (parent === null) return null;

  const title = threadDisplayTitle(parent);

  return (
    <button
      type="button"
      aria-label={`Back to parent: ${title}`}
      title={title}
      onClick={() => actions.open(parent.id)}
      className={cn(
        "flex h-7 max-w-full items-center gap-1.5 rounded-full border border-border text-2xs text-muted-foreground transition-colors",
        "hover:bg-accent hover:text-foreground",
        isCompactViewport ? "px-1.5" : "px-2",
      )}
    >
      <Icon name="ChevronLeft" className="size-3 shrink-0" aria-hidden />
      <Disc thread={parent} />
      {isCompactViewport ? null : <span className="truncate">{title}</span>}
    </button>
  );
}
