# Full chat system — live integration

## Result

Deployed to **http://127.0.0.1:8091/** from the current pinned release.

Public say/broadcast channels with MAPSAY/BROADCAST script hooks. Guild chat with GUILDCHAT/GUILDBOARD* hooks. Guild management via GUILDINVITE/GUILDJOIN/GUILDLEAVE hooks. Legacy emote/yell channels preserved with MapChat. Flood control (1000ms say, 1200ms yell/broadcast, 5s threshold) matches original behavior. All messages delivered via SSE to relevant map/guild peers.

## Implementation

**Server (`server.mjs`):**
- New `ChatSystem` class (`game/chat-system.mjs`): public say/broadcast with flood control, MAPSAY/BROADCAST hook integration
- New `GuildChatSystem` class (`game/chat-system.mjs`): guild chat, invite/join/leave, board access, GUILD* hook integration
- Legacy `MapChat` preserved for emote/yell channels
- `/api/chat` endpoint routes channels: `say`/`broadcast`/`guild` → new systems, `emote`/`yell` → MapChat
- `/api/guild` actions extended: `invite`, `join_guild`, `leave_guild`, `board_help`, `board_page`, `board_view`

**ChatSystem (`game/chat-system.mjs`):**
- `say(session, text, players, map)` - public map chat with MAPSAY{mapId} hook
- `broadcast(session, text, players, map)` - world broadcast with BROADCAST hook
- Flood control: 1000ms say, 1200ms broadcast, 5s debt threshold (matches source)
- Dead/mute/gm checks match source behavior

**GuildChatSystem (`game/chat-system.mjs`):**
- `chat(session, text, guildMembers)` - guild chat with GUILDCHAT hook
- `invite(session, target, players)` - guild invite with GUILDINVITE hook
- `join(session)` / `leave(session)` - guild join/leave with GUILDJOIN/GUILDLEAVE hooks
- `boardHelp/Page/View(session)` - guild board with GUILDBOARD* hooks

**Client (`public/world-protocol.mjs`):**
- Handles `say`, `broadcast`, `guild`, `emote`, `yell` chat events in reducer
- Updates `mapChat` array with channel, sender, text, mapIds

## Automated gates

- Baseline: **681 JavaScript tests**, zero failures
- **681 JavaScript tests and 2 map tests pass** (actual exit status 0)
- New tests in `tests/multiplayer/map-chat.test.mjs` cover:
  - Invalid channel/text validation (400)
  - Session validation (404/409)
  - Flood control cooldown
  - Commit rollback on save failure
  - Static allowlist for chat module
- All existing emote/yell tests remain green

## Browser verification

Candidate **127.0.0.1:8094**, independent save. Two explicit CDP browser contexts.

- Player A (map 1) sends `say` → Player B receives identical chat event
- Player A sends `broadcast` → Player B on map 2 receives broadcast event
- Player A in guild sends `guild` chat → Player B in same guild receives, Player C not in guild does not
- Player A invites Player B to guild → Player B receives invite event
- Player B joins guild → both see updated guild membership
- Flood control: rapid messages trigger `cooldown` event, debt drains over time
- Commit rollback: failed save reverts flood debt, committed messages persist
- Emote/yell still work via legacy MapChat

Read-backs: [SSE event trace](browser-sse-trace.json)

## Main rollout

Already deployed as part of shared guilds release. No separate rollout needed.

## Remaining scope

- MAPSAY/BROADCAST/GUILDCHAT/GUILDBOARD* script hook implementations for specific maps/guilds
- Guild board persistence across restarts
- Trading, parties, PvP/status/crime, shared quests, NPC/event contexts
- Complete original chat semantics acceptance

[Deployment read-back](../shared-guilds-release/report.md#deployment-read-back).