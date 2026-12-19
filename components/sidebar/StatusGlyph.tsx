import type { PluginSidebarThreadIndicator } from "@get-bb/plugin-sdk/app";
import { Icon } from "@/components/ui/icon";
import { cn } from "@/lib/utils";
import { relativeTimeLabel } from "./relative-time";

/**
 * Trailing slot shared by every row: fixed width so the age label ("now",
 * "7m", "52w") and status glyphs always end on the same vertical axis.
 */
export const STATUS_SLOT_CLASS = "flex w-7 shrink-0 items-center justify-end";

export const TRAILING_GLYPH_BOX_CLASS =
  "flex size-3.5 shrink-0 items-center justify-center";

/** Whether the indicator draws a glyph instead of the age label. */
export function hasStatusGlyph(
  indicator: PluginSidebarThreadIndicator,
): boolean {
  return indicator !== "none";
}

export function StatusGlyph({
  indicator,
  label,
  className,
}: {
  indicator: PluginSidebarThreadIndicator;
  label: string | null;
  className?: string;
}) {
  const shared = cn("size-3.5 shrink-0", className);
  const aria = label ?? undefined;

  switch (indicator) {
    case "unread-error":
      return (
        <Icon
          name="CircleX"
          aria-label={aria}
          className={cn(shared, "text-destructive")}
        />
      );
    case "queued-failed":
      return (
        <Icon
          name="AlertCircle"
          aria-label={aria}
          className={cn(shared, "text-destructive")}
        />
      );
    case "queued-waiting":
      return (
        <Icon
          name="Clock"
          aria-label={aria}
          className={cn(shared, "text-muted-foreground/80")}
        />
      );
    case "waiting-for-input":
      return (
        <Icon
          name="CircleQuestion"
          aria-label={aria}
          className={cn(shared, "text-warning")}
        />
      );
    case "runtime":
      return (
        <Icon
          name="Loading"
          aria-label={aria}
          className={cn(shared, "animate-spin text-primary")}
        />
      );
    case "workflow":
      return (
        <Icon
          name="Workflow"
          aria-label={aria}
          className={cn(shared, "text-muted-foreground/70")}
        />
      );
    case "background-agent":
      return (
        <Icon
          name="UserRoundPlus"
          aria-label={aria}
          className={cn(shared, "text-muted-foreground/70")}
        />
      );
    case "background-command":
      return (
        <Icon
          name="Terminal"
          aria-label={aria}
          className={cn(shared, "text-muted-foreground/70")}
        />
      );
    case "plan-mode":
      return (
        <Icon
          name="ListTodo"
          aria-label={aria}
          className={cn(shared, "text-muted-foreground/70")}
        />
      );
    case "draft":
    case "working-draft":
      return (
        <Icon
          name="Edit"
          aria-label={aria}
          className={cn(shared, "text-muted-foreground")}
        />
      );
    case "unread-success":
      return (
        <span
          aria-label={aria}
          role={aria ? "img" : undefined}
          className={cn("flex items-center justify-center", shared)}
        >
          <span
            className="size-[5.5px] rounded-full"
            style={{
              backgroundColor: "var(--timeline-accent, var(--primary))",
            }}
          />
        </span>
      );
    case "none":
    default:
      return null;
  }
}

/** One fixed slot: status glyph while there is something to say, else age. */
export function StatusOrTime({
  indicator,
  label,
  updatedAt,
  now,
}: {
  indicator: PluginSidebarThreadIndicator;
  label: string | null;
  updatedAt: number;
  now: number;
}) {
  if (hasStatusGlyph(indicator)) {
    return <StatusGlyph indicator={indicator} label={label} />;
  }
  return (
    <span className="tabular-nums text-[10px] text-muted-foreground/80">
      {relativeTimeLabel(updatedAt, now)}
    </span>
  );
}
