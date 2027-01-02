# Network protocol

The server runs every online match. The browser runs no simulation: it sends commands and draws the views it receives.
A player's view comes from `sod_view` for that player, so hidden enemies never leave the server.

| What | How | Defined in |
|---|---|---|
| Accounts, saves, history, lists | JSON over HTTPS, `/api/...` | `server/crates/protocol/src/api.rs`, routes in `server/crates/server/src/lib.rs` |
| Rooms, queue, chat, match life cycle | JSON text messages on `/ws` | `server/crates/protocol/src/messages.rs` |
| Views and commands | Binary messages on the same `/ws` | `server/crates/protocol/src/wire.rs`, `delta.rs` |

`cargo test -p protocol` writes the TypeScript types of all JSON into `client/src/network/online/messages.ts`.
`tests/golden.json` holds binary frames that both the Rust and the TypeScript tests must read and write alike.

## A connection

1. The client signs in over HTTPS and gets an access token (30 minutes, kept in memory). The refresh token (60 days)
   travels only in an `HttpOnly`, `SameSite=Strict` cookie, so client and server must share a site, such as
   `play.example.com` and `api.example.com`.
2. It opens `/ws` and sends `hello` with the token, `PROTOCOL_VERSION` and `ABI_VERSION`. If a version differs, the
   server answers `version_mismatch` and closes. The player then needs to reload the page.
3. The server sends `welcome` with the room and match this player was in, if any.

One connection per account. A newer one closes the older with `replaced`. Close code 4000 means that trying again by
itself is pointless, 1012 that the server restarts.

Any message except `hello` may carry a number `request` beside its fields. The server then answers it with
`{"type":"done","request":n}` or `{"type":"error","request":n,"code":...}`.

## Binary frames

Integers are LEB128 varints, signed ones zigzag-encoded first. The first byte is the kind.

| Kind | From | Fields |
|---|---|---|
| `0x01` commands | client | first number, count, then for each: word count, signed words |
| `0x02` ack | client | view number |
| `0x03` inspect | client | number, building |
| `0x04` check build | client | number, kind, x, y, rotation |
| `0x05` ping | client | any u32 |
| `0x81` view | server | view number, base number, difference |
| `0x82` view | server | the same, with the difference deflated (raw) |
| `0x83` reply | server | number, `Reject` code, or 255 when the rate limit refused it |
| `0x84` inspected | server | number, word count, signed words; empty if there is nothing to see |
| `0x85` pong | server | the value of the ping |

Commands use the words of `docs/SIMULATION_DESIGN.md`. They name no player: the server takes the player from the
connection. It checks shape and rate, then `sod_command` decides. Malformed frames get a JSON error, and a stream of
them ends the connection.

## Differences between views

Each view is encoded against the one sent before it. Base 0 means a full view, sent after every `join_match`. A
WebSocket loses nothing and keeps the order, so the last sent view is always the last one the client has
([0041](decisions/0041-view-deltas.md)).

1. **Header**: 16 signed differences.
2. **Units, buildings, projectiles**: runs that tell which records are new and which continue a record of the base.
   `length << 1 | 1` is a run of new ones; `length << 1`, then a signed jump, continues base records from there.
   Then a byte for each record that says which words changed, then the changes column by column.
3. **Events, tiles**: like new records. An event is predicted to happen at the view's tick, a tile to follow the
   previous one.
4. **Fog, players**: alternating run lengths of unchanged and changed words.

A word that holds one number changes by a signed difference; a word packed from several fields by four XOR bytes. A new
record starts from zeros, with the previous id plus one.

## Pacing

The match always runs at 20 ticks a second. A player gets 20, 10 or 5 views a second (at most `VIEW_RATE`, 10 by
default). The client acknowledges each view once it has rebuilt it. When too many are unacknowledged the server
simply makes none, and after three such gaps halves the rate. Ten calm seconds double it again. An overloaded match
also lowers the rate. Nothing is lost by waiting, because the simulation collects events and tiles for the next view.
Replies to commands are never dropped. A connection whose queue of 512 messages overflows is closed.

The client pings every 5 seconds and gives up after 12 silent ones. The server does so after 40.

## Leaving and returning

A player without a connection keeps the place for `RECONNECT_SECONDS` (120) and then surrenders. On return `welcome`
names the match, `join_match` brings a full view. Spectators see the match `SPECTATOR_DELAY_SECONDS` (120) late.

## Sharing a castle

`share_castle` opens a second place, `partner`, in your own slot of a room. Whoever joins gets a castle of their own first and this place
once there is none left; `take_slot` moves there at any time. `set_office` chooses who is the vizier and who the general. In the match both are the same player, `you`, and each gets views and replies of their own. The
server adds the office to every command. `match_state.away` names whoever of a pair is not there, and `left` who of them never returns; the other one may then give every order.
`resign` leaves the castle to the partner, and the realm surrenders with the last one ([0125](decisions/0125-two-rulers-one-castle.md)).

`call` tells the partner something with one click, such as `gold` or `defend`, and may point at a `spot` in simulation units. Only the
partner gets it, while both are in the match; otherwise the answer is `not_found`. It counts toward the same limit as chat. The client
chooses the words, so each of the two reads them in their own language.

## Finding and finishing a match

`join_queue` names a mode and whether it is ranked. The server answers with `queue` now and whenever something changes: how many
people wait and how many it takes to start, which goes down while somebody waits for a free-for-all. Then comes `match_found`.

A player's part ends with `settled`, which carries their own result, the change of rating and what they earned. It comes when
their realm falls, and from then on they may queue again while the others fight on. `match_ended` has the results of
everybody and goes to whoever is still there.

## Castles to break

`POST /api/castles` publishes a plan: the server tries it with the armies of the lords and answers after some seconds with its code.
`GET /api/castles/{code}` works without an account, and only the owner gets the garrison. `GET /api/castles?show=ranked`, `new` or
`lords` lists them. `besiege` on the socket names a castle, a side of the land and the troops; then comes `match_found` like for
any match, with `castle` in its info. See [the decision](decisions/0116-a-score-nobody-can-write.md).

## Replays

`GET /api/matches/{id}/replay` is gzipped JSON without names: `config` for `sod_world_new`, `commands` as
`[tick, player, words]`, `checksums` every 200 ticks, and `engine`, the hash of the module that played it. Only that
module reproduces it.

## Measured

### With the real engine

On 2027-01-01, on a shared 4-core cloud machine (Intel Xeon), `cargo run --release -p loadtest --example bandwidth`: a
256×256 map, eight realms ruled by the computer, 20 days, 10 views a second. Numbers are bytes of view messages for one
viewer, without WebSocket and TLS framing.

| Days | One player, median | Busiest player | Spectator, who sees everything | The same views as plain words |
|---|---|---|---|---|
| 1 to 4 | 1.7 KB/s | 2.0 KB/s | 9.8 KB/s | 212 KB/s |
| 5 to 8 | 3.3 KB/s | 4.0 KB/s | 21.0 KB/s | 239 KB/s |
| 9 to 12 | 4.2 KB/s | 5.8 KB/s | 26.0 KB/s | 262 KB/s |
| 13 to 16 | 5.0 KB/s | 7.5 KB/s | 30.7 KB/s | 289 KB/s |
| 17 to 20 | 5.6 KB/s | 8.1 KB/s | 32.9 KB/s | 299 KB/s |

The first view, which holds the whole map, is 305 KB.

### A full server, with the real engine

On 2027-01-02, on a 4-core cloud machine (Intel Xeon, 2.10 GHz) that ran nothing else, server and clients together,
release build: 29 matches at once on 320×320 tiles, in each of them two people and eight computer lords, for twelve days
of the game, which is twelve minutes.

| | |
|---|---|
| Server processor time | 1.5 to 2 cores in the first four days, 3.3 at the most on day 8, 2.3 at the end |
| Server memory | 650 MB |
| Views for one player | 10.0 a second, 1.0 KB/s; 95 % at most 113 ms after the one before, the longest gap 0.4 s |
| Command to verdict, 95 % | 11 ms |

The same engine alone, `cargo run --release -p loadtest --example
bandwidth -- 320 20 10`, used 0.065 cores for the world of a grown match and 0.044 for the views of ten people. A duel on
128×128 used 0.005 to 0.010 in all. The server starts no new match when those that run will need more than four fifths of the
cores, at 0.011 cores for each realm or what a match really uses, if that is more.

Repeat with `scripts/with-services.sh`, a server in release mode, and `loadtest --matches 29 --players 2 --lords 8 --size 320
--seconds 720` in `server/`.

### Whole server, with the stand-in world of the tests

On 2027-01-01, on a shared 4-core cloud machine that was also compiling (load average 5 to 6), client and server on
the same machine, release build, 30 seconds, eight players who send their whole army across the map every 3 seconds.
**The world was the tests' stand-in, not the real engine.** Its units walk with random swerves. It has no production,
fights or tile changes, so real matches will need more.

| | 128×128, about 60 units in sight | 256×256, 240 in sight | The same, 8 matches at once |
|---|---|---|---|
| Views for one player, 10 a second | 1.5 KB/s | 3.4 KB/s | 3.3 KB/s |
| The same views as plain words | 91 KB/s | 257 KB/s | 257 KB/s |
| First view | 3.1 KB | 11.7 KB | 11.7 KB |
| Command to verdict, 95 % | 42 ms | 38 ms | 41 ms |
| Time between views, 95 % | 101 ms | 102 ms | 102 ms |
| Server processor time | 0.012 cores | 0.020 cores | 0.15 cores |

Repeat with `scripts/with-services.sh cargo run --release --example stand_in` and
`cargo run --release -p loadtest -- --matches 8 --size 256 --scale 400` in `server/`.
