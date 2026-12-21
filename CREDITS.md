# Credits

Kru (`bb-plugin-kru`) is a renamed and substantially extended fork of
[bb-plugin-bots](https://github.com/prakashchokalingam/bb-plugin-bots) by
Prakash Chokalingam, used under the MIT license in [LICENSE](LICENSE).

Upstream provided the original Bots plugin: bot creation, provider and model
selection, project binding, drafts, and the initial BB panel.

Changes in this repository:

- Renamed the plugin and package to Kru (`bb-plugin-kru`).
- Added private SOUL/MEMORY/settings/docs state, tools, and file mirroring.
- Added roles, sections, the crew box in the Home sidebar, and the merged
  T3-style inbox.
- Added peer coordination (`bot_list_peers`, `bot_send_message`) and the
  child-thread swarm policy and skill.
- Added optional CUA desktop sandboxes and tools.
- Added the Go read core with a TypeScript fallback and circuit breaker.
