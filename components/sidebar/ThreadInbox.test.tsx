// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render } from "@testing-library/react";
import { loadPluginApp, renderSlot } from "@get-bb/plugin-sdk/testing/app";
import type { PluginSidebarThread } from "@get-bb/plugin-sdk/app";

function makeThread(
  overrides: Partial<PluginSidebarThread> & { id: string; title: string },
): PluginSidebarThread {
  const base: PluginSidebarThread = {
    id: overrides.id,
    projectId: "proj_personal",
    title: overrides.title,
    titleFallback: null,
    displayTitle: overrides.title,
    parentThreadId: null,
    lifecycleOwnerThreadId: null,
    parentNotifications: "auto",
    sourceThreadId: null,
    sectionId: null,
    originKind: null,
    originPluginId: null,
    providerId: "codex",
    status: "idle",
    runtimeStatus: "idle",
    queuedWork: "none",
    hasPendingInteraction: false,
    activity: {
      workflows: 0,
      backgroundAgents: 0,
      backgroundCommands: 0,
      planMode: 0,
    },
    indicator: "none",
    indicatorLabel: null,
    isUnread: false,
    isPinned: false,
    pinnedAt: null,
    pinSortKey: null,
    isArchived: false,
    archivedAt: null,
    href: `/projects/proj_personal/threads/${overrides.id}`,
    isHidden: false,
    environment: null,
    experimental_workEnvironmentIds: [],
    host: null,
    createdAt: 100,
    updatedAt: 100,
    lastReadAt: 100,
    latestAttentionAt: 100,
    experimental_statusChangedAt: 100,
  };
  return { ...base, ...overrides };
}

const NOW = Date.now();

const THREADS: PluginSidebarThread[] = [
  makeThread({
    id: "thr_bot",
    title: "Bot chat",
    createdAt: 300,
    updatedAt: 300,
  }),
  makeThread({
    id: "thr_bot_old",
    title: "Older bot chat",
    createdAt: 50,
    updatedAt: 50,
  }),
  makeThread({
    id: "thr_bot_swarm",
    title: "Bot swarm worker",
    parentThreadId: "thr_bot",
    createdAt: 305,
    updatedAt: 305,
  }),
  makeThread({
    id: "thr_bot_grandchild",
    title: "Bot swarm subworker",
    parentThreadId: "thr_bot_swarm",
    createdAt: 306,
    updatedAt: 306,
  }),
  makeThread({
    id: "thr_newest",
    title: "Refactor auth middleware",
    createdAt: 200,
    updatedAt: 200,
    indicator: "runtime",
    indicatorLabel: "Working",
    activity: {
      workflows: 0,
      backgroundAgents: 1,
      backgroundCommands: 0,
      planMode: 0,
    },
    environment: {
      id: "env_1",
      name: "Worktree",
      branchName: "feat/auth",
      path: null,
      isWorktree: true,
      providerId: null,
      workspaceDisplayKind: null,
    },
  }),
  makeThread({
    id: "thr_child",
    title: "Child helper",
    parentThreadId: "thr_newest",
    createdAt: 210,
    updatedAt: 210,
  }),
  makeThread({
    id: "thr_pinned",
    title: "Pinned release notes",
    projectId: "proj_work",
    isPinned: true,
    pinnedAt: 160,
    createdAt: 160,
    updatedAt: 160,
  }),
  makeThread({
    id: "thr_older",
    title: "Older inbox thread",
    createdAt: 140,
    updatedAt: 140,
    host: {
      id: "host_1",
      name: "MacBook Pro",
      experimental_icon: "laptop",
    },
  }),
  makeThread({
    id: "thr_settled",
    title: "Settled cleanup",
    createdAt: 120,
    updatedAt: 120,
  }),
  makeThread({
    id: "thr_snoozed",
    title: "Snoozed research",
    createdAt: 110,
    updatedAt: 110,
    latestAttentionAt: 100,
  }),
];

const PROJECTS = [
  {
    id: "proj_personal",
    name: "Personal",
    isPersonal: true,
    href: "/projects/proj_personal",
    settingsHref: "/projects/proj_personal/settings",
  },
  {
    id: "proj_work",
    name: "Work",
    isPersonal: false,
    href: "/projects/proj_work",
    settingsHref: "/projects/proj_work/settings",
  },
];

const BOT = {
  id: "bot_1",
  name: "Pirate",
  role: "Answers in pirate speak.",
  emoji: "🏴‍☠️",
  avatar: null,
  instructions: "Always answer in pirate speak.",
  providerId: "codex",
  model: "gpt-5.5",
  reasoningLevel: "medium",
  projectId: null,
  sectionId: null,
  status: "published",
  createdAt: 0,
  updatedAt: 100,
};

const LIFECYCLE_ROWS = [
  {
    threadId: "thr_settled",
    settledAt: 500,
    snoozedUntil: null,
    snoozedAt: null,
  },
  {
    threadId: "thr_snoozed",
    settledAt: null,
    snoozedUntil: NOW + 3_600_000,
    snoozedAt: 200,
  },
];

const RPC = {
  listRail: () => ({
    bots: [
      {
        ...BOT,
        chats: [
          {
            threadId: "thr_bot",
            title: "Bot chat",
            status: "idle",
            updatedAt: 300,
          },
          {
            threadId: "thr_bot_old",
            title: "Older bot chat",
            status: "idle",
            updatedAt: 50,
          },
        ],
      },
    ],
    sections: [],
    hosts: [],
  }),
  listLifecycle: () => ({ rows: LIFECYCLE_ROWS }),
  settle: () => ({ ok: true }),
  unsettle: () => ({ ok: true }),
  snooze: () => ({ ok: true }),
  unsnooze: () => ({ ok: true }),
  createBot: () => ({ botId: "bot_new" }),
  createSection: () => ({
    id: "sec_1",
    name: "Ops",
    sortOrder: 0,
  }),
  deleteSection: () => ({ ok: true }),
  deleteBot: () => ({ ok: true }),
};

const SIDEBAR_PROPS = {
  activeThreadId: null,
  activeProjectId: null,
  isCompactViewport: false,
  onNavigate: vi.fn(),
  experimental_scrollElement: document.createElement("div"),
};

async function mountSidebar(subPath = "") {
  const app = await loadPluginApp(() => import("../../app"));
  const sidebar = app.threadLists.find((list) => list.id === "inbox");
  expect(sidebar).toBeDefined();
  const slot = renderSlot(sidebar!, SIDEBAR_PROPS, {
    pluginId: "kru",
    context: {
      experimental_pluginPanel: {
        pluginId: "kru",
        path: "kru",
        subPath,
      },
    },
    rpc: RPC as never,
    sidebarThreads: {
      status: "ready",
      threads: THREADS,
      projects: PROJECTS,
    },
  });
  await slot.findByText("Kru");
  return slot;
}

function sidebarActionCalls(
  slot: Awaited<ReturnType<typeof mountSidebar>>,
): unknown[] {
  return (
    slot.inspection as unknown as { sidebarActionCalls: unknown[] }
  ).sidebarActionCalls;
}

afterEach(() => {
  window.localStorage.clear();
});

describe("merged Home sidebar", () => {
  it("docks the Bots box above the inbox and keeps a bot's whole subtree out of Inbox", async () => {
    const slot = await mountSidebar();
    await slot.findByText("Refactor auth middleware");

    fireEvent.click(slot.getByLabelText("Expand Pirate threads"));
    const botList = slot.getByRole("list", { name: "Pirate recent threads" });
    expect(botList.textContent).toContain("Bot chat");
    expect(botList.textContent).toContain("Older bot chat");

    const inbox = slot.getByRole("region", { name: "Inbox" });
    expect(inbox.textContent).toContain("Refactor auth middleware");
    expect(inbox.textContent).not.toContain("Bot chat");
    expect(inbox.textContent).not.toContain("Older bot chat");

    // Bot-owned threads, their child swarms and grandchildren live with the
    // bot, never under Inbox. A human thread's child lives behind its parent's
    // header chip; a pinned thread gets its own shelf.
    expect(slot.queryByText("Bot swarm worker")).toBeNull();
    expect(slot.queryByText("Bot swarm subworker")).toBeNull();
    expect(slot.queryByText("Child helper")).toBeNull();
    expect(slot.getByRole("region", { name: "Pinned" })).toBeTruthy();
    slot.lifecycle.unmount();
  });

  it("keeps the inbox in static createdAt order", async () => {
    const slot = await mountSidebar();
    const inbox = await slot.findByRole("region", { name: "Inbox" });
    const labels = Array.from(
      inbox.querySelectorAll("[data-sidebar-thread-id]"),
    ).map((node) => node.getAttribute("aria-label"));
    expect(labels).toEqual([
      "Refactor auth middleware",
      "Older inbox thread",
    ]);
    slot.lifecycle.unmount();
  });

  it("shelves settled and snoozed threads and restores them through RPC", async () => {
    const slot = await mountSidebar();
    const snoozed = await slot.findByRole("region", { name: "Snoozed" });
    expect(snoozed.textContent).not.toContain("Snoozed research");
    fireEvent.click(
      snoozed.querySelector('button[aria-expanded="false"]')!,
    );
    const wake = await slot.findByLabelText("Wake thread now");
    fireEvent.click(wake);
    expect(slot.inspection.rpcCalls).toContainEqual({
      method: "unsnooze",
      input: { threadId: "thr_snoozed" },
    });

    const settled = slot.getByRole("region", { name: "Settled" });
    fireEvent.click(
      settled.querySelector('button[aria-expanded="false"]')!,
    );
    const unsettle = await slot.findByLabelText("Un-settle thread");
    fireEvent.click(unsettle);
    expect(slot.inspection.rpcCalls).toContainEqual({
      method: "unsettle",
      input: { threadId: "thr_settled" },
    });
    slot.lifecycle.unmount();
  });

  it("snoozes and settles an active thread from its hover actions", async () => {
    const slot = await mountSidebar();
    const pinned = await slot.findByRole("region", { name: "Pinned" });
    fireEvent.click(
      pinned.querySelector('button[aria-label="Snooze until tomorrow"]')!,
    );
    expect(slot.inspection.rpcCalls).toContainEqual(
      expect.objectContaining({
        method: "snooze",
        input: expect.objectContaining({ threadId: "thr_pinned" }),
      }),
    );
    const snoozeCall = slot.inspection.rpcCalls.find(
      (call) => call.method === "snooze",
    ) as { input: { snoozedUntil: number } };
    expect(snoozeCall.input.snoozedUntil).toBeGreaterThan(Date.now());

    fireEvent.click(
      pinned.querySelector('button[aria-label="Settle thread"]')!,
    );
    expect(slot.inspection.rpcCalls).toContainEqual({
      method: "settle",
      input: { threadId: "thr_pinned" },
    });
    slot.lifecycle.unmount();
  });

  it("offers sidebar actions from the thread context menu", async () => {
    const slot = await mountSidebar();
    fireEvent.contextMenu(await slot.findByText("Refactor auth middleware"));
    const pin = await slot.findByRole("menuitem", { name: "Pin" });
    fireEvent.click(pin);
    expect(sidebarActionCalls(slot)).toContainEqual({
      method: "setPinned",
      threadId: "thr_newest",
      pinned: true,
    });

    fireEvent.contextMenu(slot.getByText("Refactor auth middleware"));
    fireEvent.click(await slot.findByRole("menuitem", { name: "Archive" }));
    expect(sidebarActionCalls(slot)).toContainEqual({
      method: "archive",
      threadId: "thr_newest",
    });
    slot.lifecycle.unmount();
  });

  it("opens a bot chat in BB's native thread view from the Bots box", async () => {
    const slot = await mountSidebar();
    fireEvent.click(await slot.getByLabelText("Expand Pirate threads"));
    const chatList = slot.getByRole("list", { name: "Pirate recent threads" });
    const chatButton = Array.from(chatList.querySelectorAll("button")).find(
      (button) => button.textContent?.includes("Bot chat"),
    );
    expect(chatButton).toBeDefined();
    fireEvent.click(chatButton!);
    expect(slot.inspection.navigateCalls).toContainEqual({
      method: "toThread",
      threadId: "thr_bot",
    });
    slot.lifecycle.unmount();
  });

  it("highlights the active bot and chat when a bot route is open", async () => {
    const slot = await mountSidebar("bot_1/thr_bot");
    const botRow = await slot.findByRole("button", { name: "Open Pirate" });
    expect(botRow.getAttribute("aria-current")).toBe("page");
    const chatList = await slot.findByRole("list", {
      name: "Pirate recent threads",
    });
    const chatButton = Array.from(chatList.querySelectorAll("button")).find(
      (button) => button.textContent?.includes("Bot chat"),
    );
    expect(chatButton?.getAttribute("aria-current")).toBe("page");
    slot.lifecycle.unmount();
  });

  it("collapses the Bots box into one compact row and expands it again", async () => {
    const slot = await mountSidebar();
    await slot.findByText("Pirate");
    fireEvent.click(slot.getByLabelText("Collapse Kru"));
    expect(slot.queryByText("Pirate")).toBeNull();
    const expand = await slot.findByLabelText("Expand Kru box");
    expect(window.localStorage.getItem("bots:box:collapsed")).toBe("1");
    fireEvent.click(expand);
    expect(await slot.findByText("Pirate")).toBeTruthy();
    slot.lifecycle.unmount();
  });

  it("creates a section from the Bots box header", async () => {
    const slot = await mountSidebar();
    fireEvent.click(await slot.findByLabelText("New section"));
    const input = await slot.findByLabelText("Section name");
    fireEvent.change(input, { target: { value: "Ops" } });
    fireEvent.click(slot.getByRole("button", { name: "Add" }));
    await vi.waitFor(() =>
      expect(slot.inspection.rpcCalls).toContainEqual({
        method: "createSection",
        input: { name: "Ops" },
      }),
    );
    slot.lifecycle.unmount();
  });
});
