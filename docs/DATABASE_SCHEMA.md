# Database schema

PostgreSQL 18. `server/crates/server/migrations` is the source, applied by the server when it starts. A migration that
has been released is never edited; add a new one.

```mermaid
erDiagram
  users ||--o| player_profiles : ""
  users ||--o| player_settings : ""
  users ||--o| player_statistics : ""
  users ||--o{ sessions : ""
  sessions ||--o{ access_tokens : ""
  users ||--o{ friendships : "low, high"
  users ||--o{ blocks : ""
  users ||--o{ rankings : ""
  seasons ||--o{ rankings : ""
  users |o--o{ match_players : ""
  matches ||--|{ match_players : ""
  matches ||--o{ match_log : "while it runs"
  matches ||--o| match_checkpoints : "while it runs"
  matches ||--o| replay_metadata : ""
  users ||--o{ player_achievements : ""
  users ||--o{ weekly_missions : ""
  achievements ||--o{ player_achievements : ""
  users ||--o{ campaign_progress : ""
  users ||--o{ saved_games : ""
  users ||--o{ maps : ""
  users ||--o{ reports : ""
  users |o--o{ castles : ""
  castles ||--o{ castle_attacks : ""
  matches ||--o| castle_attacks : ""
```

| Table | Holds |
|---|---|
| `users` | One row for each account or guest. Names are unique regardless of case. Passwords are Argon2id hashes |
| `player_profiles`, `player_settings` | Portrait, banner, title, experience and full weeks of missions; the settings that travel with the player, as JSON of at most 32 KB ([0067](decisions/0067-progress-follows-the-account.md)) |
| `sessions`, `access_tokens` | SHA-256 of the tokens, never the tokens. `previous_hash` uncovers a stolen refresh token: using one twice ends the session |
| `friendships`, `blocks` | A pair is one row with the smaller id first, and a request until `accepted` |
| `seasons`, `rankings` | Glicko-2 rating for each season and mode, with the best one after the placement matches |
| `matches`, `match_players` | Every match, with `config` and the `engine` hash needed to replay it; for each player the place, the change of rating and the experience. The second ruler of a shared castle has a row with `chair` 1 |
| `match_log`, `match_checkpoints` | Crash recovery of running matches: commands every second, a saved world every minute. Deleted at the end |
| `replay_metadata` | Where the replay lies and its hash |
| `player_statistics` | Totals for the profile |
| `weekly_missions` | Progress of one player in one mission of one week, counted in weeks since 1970. The missions themselves are in `data/progression.json` |
| `achievements`, `player_achievements` | Only the server gives achievements marked `online`. The client claims the others |
| `campaign_progress` | Missions won, with the best time |
| `saved_games`, `maps` | Describe files in the object storage, with size and SHA-256 |
| `castles`, `castle_attacks` | Castles to break with their plan, trial and score, those of the lords without an owner; each attack with its army and how it ended. The score is worked out again from the attacks after each ([0116](decisions/0116-a-score-nobody-can-write.md)) |
| `reports`, `moderation_actions` | Reports with the chat the server saw itself; the audit log, which outlives the accounts it names |

**Object storage** (`STORAGE_URL`) holds `saves/`, `maps/`, `replays/` and checkpoints.

**Redis** holds request limits, the state of a Google sign-in, and open rooms so that they survive a restart. Losing it
costs nothing else.

**Memory of the server process**: rooms, parties, the queue, presence and chat. That is why the schema has no tables for
them ([0040](decisions/0040-one-server-process.md)).

**What goes away**: deleting an account removes everything of it, and its matches keep an empty `user_id`. Its castles go too, with what others did there. Guests
disappear 61 days after their last visit. Chat is stored only as part of a report.
