import {
  useCallback,
  useEffect,
  useState,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import type { PluginSidebarThread } from "@get-bb/plugin-sdk/app";
import { usePortalScopeProps } from "@/lib/portal-scope";
import { cn } from "@/lib/utils";
import { useSidebarThreadActions } from "./sidebar-actions";

export interface RowMenuItem {
  label: string;
  onSelect: () => void;
  destructive?: boolean;
}

interface OpenMenu {
  x: number;
  y: number;
}

const MENU_WIDTH = 196;
const MENU_ITEM_HEIGHT = 30;

/**
 * Right-click menu for a thread row, built on the sidebar action hook plus
 * this plugin's own shelf actions. Rendered in a portal so the sidebar's
 * scroll container cannot clip it.
 */
export function RowContextMenu({
  thread,
  extraItems = [],
  children,
}: {
  thread: PluginSidebarThread;
  extraItems?: readonly RowMenuItem[];
  children: ReactNode;
}) {
  const actions = useSidebarThreadActions();
  const scopeProps = usePortalScopeProps();
  const [menu, setMenu] = useState<OpenMenu | null>(null);

  const close = useCallback(() => setMenu(null), []);

  useEffect(() => {
    if (menu === null) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") close();
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("resize", close);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("resize", close);
    };
  }, [menu, close]);

  function onContextMenu(event: ReactMouseEvent<HTMLLIElement>) {
    event.preventDefault();
    event.stopPropagation();
    const itemCount = extraItems.length + 7;
    setMenu({
      x: Math.max(8, Math.min(event.clientX, window.innerWidth - MENU_WIDTH - 8)),
      y: Math.max(
        8,
        Math.min(
          event.clientY,
          window.innerHeight - itemCount * MENU_ITEM_HEIGHT - 20,
        ),
      ),
    });
  }

  const run = (callback: () => void) => {
    close();
    callback();
  };

  return (
    <li className="list-none" onContextMenu={onContextMenu}>
      {children}
      {menu !== null
        ? createPortal(
            <div {...scopeProps}>
              <button
                type="button"
                aria-label="Close menu"
                className="fixed inset-0 z-40 cursor-default"
                onClick={close}
                onContextMenu={(event) => {
                  event.preventDefault();
                  close();
                }}
              />
              <div
                role="menu"
                aria-label="Thread actions"
                className="fixed z-50 min-w-48 rounded-lg border border-border bg-popover p-1 text-popover-foreground shadow-md"
                style={{ left: menu.x, top: menu.y, width: MENU_WIDTH }}
              >
                <MenuButton
                  onSelect={() => run(() => actions.open(thread.id, { split: true }))}
                >
                  Open in split
                </MenuButton>
                <Separator />
                <MenuButton
                  onSelect={() =>
                    run(() => void actions.setRead(thread.id, thread.isUnread))
                  }
                >
                  {thread.isUnread ? "Mark read" : "Mark unread"}
                </MenuButton>
                <MenuButton
                  onSelect={() =>
                    run(() => void actions.setPinned(thread.id, !thread.isPinned))
                  }
                >
                  {thread.isPinned ? "Unpin" : "Pin"}
                </MenuButton>
                {extraItems.length > 0 ? <Separator /> : null}
                {extraItems.map((item) => (
                  <MenuButton
                    key={item.label}
                    destructive={item.destructive}
                    onSelect={() => run(item.onSelect)}
                  >
                    {item.label}
                  </MenuButton>
                ))}
                <Separator />
                <MenuButton onSelect={() => run(() => void actions.archive(thread.id))}>
                  Archive
                </MenuButton>
                <MenuButton
                  destructive
                  onSelect={() => run(() => void actions.requestDelete(thread.id))}
                >
                  Delete
                </MenuButton>
              </div>
            </div>,
            document.body,
          )
        : null}
    </li>
  );
}

function MenuButton({
  children,
  destructive = false,
  onSelect,
}: {
  children: ReactNode;
  destructive?: boolean;
  onSelect: () => void;
}) {
  return (
    <button
      type="button"
      role="menuitem"
      onClick={onSelect}
      className={cn(
        "block w-full rounded-md px-2 py-1.5 text-left text-xs outline-none hover:bg-accent focus-visible:bg-accent",
        destructive && "text-destructive",
      )}
    >
      {children}
    </button>
  );
}

function Separator() {
  return <div className="my-1 h-px bg-border" />;
}
