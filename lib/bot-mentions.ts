import type { BbPluginApi, PluginMentionItem } from "@get-bb/plugin-sdk";
import type { Bot } from "../bots.js";
import { shellQuote } from "./cua.js";

const BOT_MENTION_LIMIT = 30;
const displayText = (value: string) =>
  value
    .replace(/[\x00-\x1f\x7f-\x9f]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

export function registerBotMentions(
  bb: BbPluginApi,
  listBots: () => Bot[],
  getBot: (botId: string) => Bot | undefined,
) {
  bb.ui.registerMentionProvider({
    id: "bots",
    label: "Bots",
    triggers: ["@"],
    search({ trigger, query }) {
      if (trigger !== "@") return [];
      const needle = query.trim().toLocaleLowerCase();
      if (needle.length > 256) return [];
      return listBots()
        .filter((bot) => bot.status === "published")
        .map((bot, index) => {
          const name = displayText(bot.name).toLocaleLowerCase();
          const role = displayText(bot.role).toLocaleLowerCase();
          const id = bot.id.toLocaleLowerCase();
          const rank =
            !needle || needle === "bots"
              ? 0
              : name === needle
                ? 0
                : name.startsWith(needle)
                  ? 1
                  : name.includes(needle)
                    ? 2
                    : role.includes(needle)
                      ? 3
                      : id.includes(needle)
                        ? 4
                        : -1;
          return { bot, index, rank };
        })
        .filter((entry) => entry.rank >= 0)
        .sort((a, b) => a.rank - b.rank || a.index - b.index)
        .slice(0, BOT_MENTION_LIMIT)
        .map(
          ({ bot }): PluginMentionItem => ({
            id: bot.id,
            title: displayText(bot.name) || "Untitled bot",
            subtitle: [displayText(bot.role) || "Bot", bot.id].join(" · "),
            icon: "Bot",
          }),
        );
    },
    resolve(itemId) {
      const bot = getBot(itemId);
      if (!bot) throw new Error(`Unknown bot: ${itemId}`);
      const metadata = {
        botId: bot.id,
        name: bot.name,
        role: bot.role,
        hostId: bot.hostId,
        cuaEnabled: bot.cuaEnabled,
      };
      return {
        context: [
          "Referenced bot (public metadata only; not your identity):",
          JSON.stringify(metadata),
          "Mentioning this bot does not send a message by itself.",
          `To send an asynchronous coordination message to this bot, call bot_send_message or run: bb bots message ${shellQuote(bot.id)} '<message>'.`,
        ].join("\n"),
      };
    },
  });
}
