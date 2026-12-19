import * as sdkApp from "@get-bb/plugin-sdk/app";

/**
 * The sidebar actions hook is still exported by the bb app runtime and by the
 * plugin SDK test runtime, but it is no longer declared in the public app
 * types. Keep the narrow surface this sidebar uses in one place.
 */
export interface SidebarThreadActions {
  open(threadId: string, options?: { split?: boolean }): void;
  setPinned(threadId: string, pinned: boolean): Promise<void> | void;
  setRead(threadId: string, read: boolean): Promise<void> | void;
  archive(threadId: string): Promise<void> | void;
  requestDelete(threadId: string): Promise<void> | void;
}

type SidebarActionsRuntime = {
  experimental_useSidebarThreadActions?: () => SidebarThreadActions;
};

export function useSidebarThreadActions(): SidebarThreadActions {
  const hook = (sdkApp as unknown as SidebarActionsRuntime)
    .experimental_useSidebarThreadActions;
  if (typeof hook !== "function") {
    throw new Error(
      "@get-bb/plugin-sdk/app: experimental_useSidebarThreadActions is unavailable in this bb runtime",
    );
  }
  return hook();
}
