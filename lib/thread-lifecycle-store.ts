import type { BbPluginApi } from "@get-bb/plugin-sdk";

/**
 * The settled / snoozed store from the T3 sidebar. It lives in this plugin's
 * own SQLite database, never on a bb thread: uninstalling the plugin removes
 * its state with it.
 */
export const THREAD_LIFECYCLE_MIGRATION = `CREATE TABLE IF NOT EXISTS thread_lifecycle (
   thread_id      TEXT PRIMARY KEY,
   settled_at     INTEGER,
   snoozed_until  INTEGER,
   snoozed_at     INTEGER
 )`;

export interface StoredLifecycleRow {
  threadId: string;
  settledAt: number | null;
  snoozedUntil: number | null;
  snoozedAt: number | null;
}

interface LifecycleDbRow {
  thread_id: string;
  settled_at: number | null;
  snoozed_until: number | null;
  snoozed_at: number | null;
}

type LifecycleDb = ReturnType<BbPluginApi["storage"]["database"]>;

export function createThreadLifecycle(bb: BbPluginApi, db: LifecycleDb) {
  const readAll = (): StoredLifecycleRow[] =>
    (
      db
        .prepare(
          `SELECT thread_id, settled_at, snoozed_until, snoozed_at
             FROM thread_lifecycle`,
        )
        .all() as LifecycleDbRow[]
    ).map((row) => ({
      threadId: row.thread_id,
      settledAt: row.settled_at,
      snoozedUntil: row.snoozed_until,
      snoozedAt: row.snoozed_at,
    }));

  const write = (row: StoredLifecycleRow): void => {
    db.prepare(
      `INSERT INTO thread_lifecycle
         (thread_id, settled_at, snoozed_until, snoozed_at)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(thread_id) DO UPDATE SET
         settled_at = excluded.settled_at,
         snoozed_until = excluded.snoozed_until,
         snoozed_at = excluded.snoozed_at`,
    ).run(row.threadId, row.settledAt, row.snoozedUntil, row.snoozedAt);
    bb.realtime.publish("lifecycle", { threadId: row.threadId });
  };

  const clear = (threadId: string): void => {
    db.prepare("DELETE FROM thread_lifecycle WHERE thread_id = ?").run(
      threadId,
    );
    bb.realtime.publish("lifecycle", { threadId });
  };

  // A deleted thread must not leave a row behind that would park a future
  // thread reusing the id, and stale rows accumulate otherwise.
  bb.events.on("thread.deleted", ({ thread }) => {
    clear(thread.id);
  });

  return {
    listLifecycle: async () => ({ rows: readAll() }),
    settle: async ({ threadId }: { threadId: string }) => {
      // Settling clears any snooze: they answer the same question, and
      // holding both would make the shelf order ambiguous.
      write({
        threadId,
        settledAt: Date.now(),
        snoozedUntil: null,
        snoozedAt: null,
      });
      return { ok: true };
    },
    unsettle: async ({ threadId }: { threadId: string }) => {
      clear(threadId);
      return { ok: true };
    },
    snooze: async ({
      threadId,
      snoozedUntil,
    }: {
      threadId: string;
      snoozedUntil: number;
    }) => {
      write({
        threadId,
        settledAt: null,
        snoozedUntil,
        snoozedAt: Date.now(),
      });
      return { ok: true };
    },
    unsnooze: async ({ threadId }: { threadId: string }) => {
      clear(threadId);
      return { ok: true };
    },
  };
}
