# Simulation design

The simulation owns every rule. Browser and server run the same `build/sod.wasm`. Hosts do four things: create a world,
submit commands, advance ticks, and read a **view**. Nothing else crosses the boundary.

```mermaid
flowchart LR
  input[Player input or computer player] -->|command words| sim[World: 20 ticks per second]
  sim -->|view words, filtered for one player| out[Renderer and HUD]
  sim -->|JSON| save[Saves and replay checkpoints]
  sim -->|checksum| check[Determinism tests]
```

Single player: a Web Worker runs the world and posts views. Multiplayer: the server runs the world and sends each player
their own view; the client has no world. **The renderer and HUD read only views**, so both modes share one client path.

## Generated contract

`shared/schemas/interface.json` defines enums and packed records. `data/*.json` defines balance. Run
`node tools/code-generation/generate.mjs` after changing either. It writes `engine/src/generated`, `client/src/generated`
and `server/crates/protocol/src/generated.rs`. Never edit those by hand. An id is the position in its data file.

## Units of measure

- Position: integers, 1024 per tile. One tile is 2 m. `x` grows east, `y` grows south. Map corner is (0, 0).
- Facing: 0 to 255 for a full turn, 0 is +x, 64 is +y.
- Height: `Tile.height` is in quarter tiles. `Unit.z` is in 1/1024 tile above the map's zero level.
- A building's `x, y` is its north-west tile. Rotation is in quarter turns; odd rotations swap width and height.
- Ids pack a slot in the low 16 bits and a generation above it, so a dead unit's id never returns to life.

## Exports

All buffers are `i32` words. Every call takes the world handle first. A trap ends the instance: discard it.

| Export | Meaning |
|---|---|
| `sod_abi_version() -> u32` | Must equal the generated `ABI_VERSION` |
| `sod_world_new(config: [i32]) -> u64` | World handle, 0 if the config is invalid |
| `sod_command(world, player: u32, words: [i32]) -> u32` | Validates and applies between ticks. Returns a `Reject` code; 0 is accepted |
| `sod_step(world, ticks: u32) -> bool` | Advances |
| `sod_view(world, viewer: u32, all_tiles: bool, out: mut [i32]) -> u32` | Writes the viewer's view, returns words written, or 0 if `out` is too small |
| `sod_view_bound(world) -> u32` | Buffer size that always fits `sod_view` |
| `sod_inspect(world, viewer, building: u32, out: mut [i32]) -> u32` | `Inspect` record for an own building, 0 words otherwise |
| `sod_check_build(world, player, kind, x, y, rotation: u32) -> u32` | `Reject` code for a placement preview |
| `sod_castle_bound(world) -> u32`, `sod_castle(world, player: u32, out: mut [i32]) -> u32` | One player's castle and soldiers as they stand: a `CastleHeader`, then its `CastleBuilding` and `CastleUnit` records |
| `sod_save(world) -> u32`, `sod_save_read(world, out: mut [u8]) -> u32` | Prepare a JSON save and its length, then copy it out |
| `sod_load(bytes: [u8]) -> u64` | World from a save, 0 if it is damaged or from another version. A field younger than the save gets its declared default, so adding one with a default keeps old saves |
| `sod_checksum(world) -> u64` | Hash of all game state |
| `sod_world_free(world) -> bool` | Releases |

The map of conquest is a second kind of handle, and every call after the first takes it:

| Export | Meaning |
|---|---|
| `sod_conquest_new(config: [i32]) -> u64` | A new war from `[seed, difficulty]` and how much each lord already hates the person, 0 to 100. 0 if that is invalid |
| `sod_conquest_command(war, words: [i32]) -> u32` | A `ConquestOrder` and its words. Returns a `Reject` code |
| `sod_conquest_view(war, out: mut [i32]) -> u32` | A `ConquestHeader`, then its `ConquestRealm`, `ConquestRegion` and `ConquestNews` records |
| `sod_conquest_castle(war, region: u32, out: mut [i32]) -> u32` | The region's castle as `CastleBuilding` records. Health 0 is a ruin |
| `sod_conquest_battle(war, out: mut [i32]) -> u32` | The open battle: a count and a world config, then a count and `edit` commands of six words |
| `sod_conquest_save(war, out: mut [u8]) -> u32`, `sod_conquest_load(bytes: [u8]) -> u64` | A JSON save. Returns its length, and writes it if `out` has room |
| `sod_conquest_free(war) -> bool` | Releases |

### Two rulers of one realm

Two people may share a realm ([0125](decisions/0125-two-rulers-one-castle.md)). `sod_command` takes `player | office << 8`. Office 1 is
the vizier, 2 the general, 0 both. An order of the other office is refused with `other_office`. `sod_view` takes
`viewer | reader << 8`, reader 0 or 1, and keeps for each what it has told. The world itself does not know who shares what.
`offices` in `interface.json` lists which commands and kinds of buildings belong to whom. Commands in `by_building` follow the building.

### World config

`[size, seed_low, seed_high, map, players, start_scale_percent, no_fog, mode]`, then for each player
`[controller, team, personality, difficulty]`. Map `showcase` builds the demonstration settlement for player 0. The mode is a set of bits,
listed in `modes` and `mechanics` of `shared/schemas/interface.json`:

| Bit | Effect |
|---|---|
| 1 | A world for editing: it stands still and accepts `edit` commands until `play` |
| 2 | The reckoning, see below |
| 4 | Land wins, see below |
| 8 | Gold wins, see below |
| 256 | Nights, see below |
| 512 | Weather decides battles, see below |
| 1024 | A siege, see below |
| 2048 | A challenge, see below |
| The others from 16 up | One rule each that a match may have or not (`mechanics`) |

The world keeps the word (`World.options`, asked with `w.plays(MODE_...)`) and every view carries it (`ViewHeader.options`), so
a host needs nothing else to know what a match plays with. With its bit off a mechanic changes nothing at all, not even a random
draw: old saves, replays and the pinned checksums rest on that. A line in `mechanics` and the texts `mechanic.<key>.title` and
`.info` are all that the setup screens, the room settings and the server need. Rated matches and missions have none of them.

### Sieges

With mode 1024 nobody is given a keep or a guard, and there are no free villages and towers: the opening `edit` commands put
everything in place. Whoever gets a keep defends it. Everybody else is an army in the field: it has no economy, lives on what
it brought, falls back to where its first men were put, and is beaten when its last soldier falls. Nobody makes peace. A
castle whose keep falls stays as it is and changes its flag, and `sod_castle` reads it, damage and all, so that the next world
can begin with it. A computer lord gathers his army, lets the engines open the walls while the soldiers wait out of reach, and
then goes for the keep. See [the decision](decisions/0110-castles-outlive-a-match.md).

### Conquest

The war for Arabia is played in turns on the regions of `data/conquest.json`. It is a world of its own, far smaller than a
match, in `engine/src/sim/conquest*.blood`. Realm 0 is the person, and every lord follows in the order of the personalities.
A region has an owner, a garrison of those who can march and those who have to rest this turn, and a castle whose buildings
each have a health.

| Order | Words | Effect |
|---|---|---|
| `march` | from, to, then kind and count as often as needed | Joins friends at once. Before foreign walls it opens a battle, and nothing else happens until that is decided |
| `call_off` | | The army goes back, if it is the person's |
| `delegate` | | The commanders decide it: power against power, walls and engines counted, with a little luck |
| `settle` | `sod_castle` of seat 0, then of seat 1 | The battle was played in a world made from `sod_conquest_battle`. The person always has seat 0. An attacker may also give up this way, a defender may not |
| `recruit` | region, kind, count | In a castle where the building that trains them stands |
| `repair` | region | As much as gold and stone allow: keep, gates and towers, walls, the rest |
| `end_turn` | | The lords move. If one attacks the person, the battle opens and the turn goes on after it |

Trade depends on how much of a castle stands. Engines stay in the shed during a defence and belong to whoever holds the castle
afterwards. `odds` in the view compares an army with a castle, 100 being an even fight. That number was measured against
battles between two computers, and `tools/testing/conquest.mjs` plays whole wars to see how long and how hard they are. See
[the decision](decisions/0111-the-war-for-arabia-is-a-second-world.md).

### Challenges

Mode 2048 is "siege my castle": a siege for two players on a land of 96 tiles, player 0 with the army and player 1 with the
castle. Before `play`, three edit commands are open, and each is checked as if a stranger had written it: `building` and `units`
put one building or one man of the castle on exactly the named tiles, inside the yard and from the castle's purse, and `army`
draws up soldiers of one kind in a camp on one of the four sides, from the army's purse. The last word of `units` is 1 on top of
a wall, plus the duty times 256. `play` needs a keep and an army.

The garrison is led by `step_garrison` and not by a lord: `hold` stays at its post, `reserve` meets whoever gets inside and goes
back, `sally` rides at siege engines with a weak escort. Oil is hot from the start. There is no economy, no weather and no free
place. The castle wins when the days in `data/challenge.json` are over. See [the decision](decisions/0115-a-castle-to-break.md).

### Starts

Starts lie on a ring around the middle. Each has stone, iron, woods, fields and game at the same distances and in the same
directions, because people come and go south of a building. Two realms stand west and east of each other, and one half of the
map is the other with left and right swapped; a river valley is turned around its middle. Every realm knows the land within
24 tiles of its keep. See [the decision](decisions/0065-even-starts.md).

### Land and gold

With mode 4 the watchtowers and village squares that `place_neutrals` put down (`World.outposts`) decide the match: a side that
holds more than half of those still standing for `land_days` wins. With mode 8 it is `riches_gold` for every ruler the side
started with, for `riches_days`. `ViewHeader` says what a side needs, what the viewer's side holds, who is about to win (255 is
nobody) and at which tick; `land_needed` or `riches_needed` is 0 where that way is closed. The event `claim` has the `Way` in
`a` and the ticks left in `b`, and comes when a claim begins, one day before it wins, and with player 255 when it ends. Sides
that still stand when somebody wins take their places by score. See [the decision](decisions/0066-land-and-gold.md).

### Weather

`World.weather` changes in spells of a day or more. Without mode 512 it is rolled as it always was and changes a few numbers of
the economy. With it `data/weather.json` has the spells, their chances in each season and what they do, and the next spell is
settled when one begins. `ViewHeader.weather_next` and `weather_at` say what comes and at which tick, from one day before;
`weather_at` is 0 until then. The event `weather`, to everybody, has the weather in `a` and the ticks until it comes in `b`, 0
when it is here. `World.eyes(tiles)` answers how far anybody sees, `World.too_wet()` whether fire goes out. See
[the decision](decisions/0105-weather-as-a-weapon.md).

### The reckoning

From the dawn of day `reckoning_first_day`, and every `reckoning_every_days` after it, the side with the lowest score falls,
until one is left. `ViewHeader.reckoning` is the tick of the next one, 0 in other matches. One day ahead every player gets
the event `reckoning`, whose `b` counts the ticks left. All `diplomacy` is refused, and half the gold of a fallen realm goes
to whoever brought it down. See [the decision](decisions/0060-the-reckoning.md).

### Nights

With mode 256 the sun sets at the start of day `first_day` of `data/night.json`, and then every `every_days` days, for `days`
days. `World.gloom` is how dark it is, 0 to 255, with `twilight_seconds` of dusk and dawn; from 128 on it is `dark`. The view has
it as `ViewHeader.night`, and `night_turn` is the tick at which it changes next: nightfall by day, the end of the night during one,
and 0 in a match without nights. The events `nightfall` (`b` counts the ticks it lasts) and `daybreak` go to everybody.

- Eyes reach `sight_percent` as far, but see whatever a fire lights from `beacon_percent` of their usual distance. Torches, keeps,
  gates, towers, houses, fires and burning shots give light. The set of lit tiles (`World.is_lit`) is made at the start of a tick,
  exists only during it, and is never saved.
- `torches` with `a` = 1 or 0 lights the selected soldiers' torches or puts them out; the unit flag `torch` says who
  has one lit. They are from the start, except those of scouts and infiltrators, burn only at night, and not in the rain.
- A soldier in the dark walks at `pace_percent`. His first blow against someone who has had peace for twelve seconds does
  `ambush_percent` of the damage and costs `ambush_shock` morale. Shots at a target in the dark spread twice as wide.
- A soldier with a torch sets whatever wooden building he strikes on fire.
- Computer lords raid at night, without torches until they arrive. Those who like raids also wait for the night to march.

See [the decision](decisions/0100-nights.md).

### Places

Every match ranks its sides. `Player.place` is 0 while a side stands. When its last member falls it becomes the number of
sides still standing plus one, and the winners get 1. `Player.conquests` counts the realms a player brought down: whoever
struck the keep last, if that was within two minutes of the fall. The event `player_defeated` names that player in `a`, or 255,
and has `b` = 1 if the reckoning took the realm.

### Commands

`[command, a, b, c, d, n, id...]`, where the `n` ids are the acting units.

| Command | a | b | c | d |
|---|---|---|---|---|
| `move`, `attack_move`, `patrol` | x | y | formation | 1: queue, 2: walk on walls (add) |
| `attack_unit`, `follow` | unit id | | | 1: queue |
| `attack_building`, `guard` | building id | | | 1: queue |
| `hold`, `stop`, `retreat` | | | | |
| `set_formation` | formation | | | |
| `build` | kind | x | y | rotation |
| `build_line` | kind | x0 \| y0 << 16 | x1 \| y1 << 16 | |
| `demolish`, `repair`, `toggle_gate`, `pour_oil`, `upgrade` | building id | | | |
| `recruit` | building id | unit kind | count | |
| `cancel_recruit` | building id | | | |
| `set_rally` | building id | x | y | |
| `set_product` | building id | good | | |
| `set_paused` | building id | 0 or 1 | | |
| `set_tax`, `set_ration` | level 0 to 4 | | | |
| `trade` | good | amount, negative sells | | |
| `diplomacy` | player | `Diplomacy` action | gold for tribute | |
| `research` | technology | | | |
| `surrender` | | | | |
| `torches` | 1: light them, 0: put them out | | | |
| `spy` | `SpyAction`, see below | | | |
| `autopilot` | personality + 1, or 0 to take the realm back | difficulty | | |
| `edit` | operation | see below | | |

`edit` works only before `play`. `x, y` are packed as `x \| y << 16`. Until then `check_build` tests the ground alone, for
no realm in particular: an author pays nothing and may build for anyone, anywhere the ground allows.

| Operation | b | c | d |
|---|---|---|---|
| 0 tile | x, y | terrain \| height << 8 | feature \| amount << 8 |
| 1 building | kind \| owner << 8 \| rotation << 16 | x, y | health in percent, 0 is whole; + 256 upgraded; + 512 it stood here before, so only water, cliffs and buildings refuse it |
| 2 units | kind \| owner << 8 \| count << 16 | x, y | 1: on top of the structure on exactly this tile |
| 3 stock | good | amount | player |
| 4 objective | `objectives` index | good or building | amount |
| 5 play | | | |
| 6 erase | x, y | | |
| 7 relation | player | player | `Relation` |
| 8 army, only in a challenge | kind \| count << 16 | side of the land, 0 is north, then with the clock | |

### Spies

Only with the mechanic `spies`. One ruler has at most one spy at a time in the castle of another. `spy` has the `SpyAction` in `a`:

| `a` | b | c |
|---|---|---|
| `send` | player | `SpyTask`. Costs `price` of `data/spies.json`, and needs a tavern with somebody at work. For `gate`, one of their gates must have been seen |
| `sign` | player | 1: open the gate as soon as it is dark (`World.is_dark`: at night, or in the last third of a day in matches without nights), 0: wait after all |
| `recall` | player | |
| `judge` | player who sent the captive | `Fate` |
| `seize` | id of an own villager | |
| `watch` | 1 or 0 | |

A spy is a villager with the job `JOB_SPY`. On the way he changes his owner to the target, so that everything which asks who owns
a unit takes him for one of theirs: gates, guards, the count of people and the view. Only the employer's side sees him as its own
villager, with the flag `stealth`. Nobody can aim at him. He waits before shut gates like anybody else.

The chance to be caught is checked every second, for each of up to four soldiers within three tiles, and is smallest for one who
only waits. A spy at work can also be seen by the neighbors. Before that there are rumors: the event `stranger`, about where he is.
For `wary_days` after a rumor or a poisoned well everybody looks twice as closely. Whoever is caught sits in the dungeon for
`captive_days` and then breaks out. Sent back instead, he brings a report that is a lie and keeps to his task in appearance
only. Nothing in the employer's view tells such a spy from an honest one.

A report (`Player.report_*`, 0 until there is one) is what the employer last heard about that player. Computer lords plan with the
army in it for `report_days`, true or not. `Player.spy_*` is the viewer's own spy there, `captive` is 1 + the `SpyTask` of the spy
whom the viewer holds. `spy_until` is when he gives up at the gate, when it gets dark once he has the sign, and when the open gate shuts.

The event `spy` goes only to the player in `player`. `b` is the `SpyNews` and `a` is `SpyTask | other << 8`, where `other` is the
other ruler, or 255 as long as the one who reads it can't know.

### Nomads

A computer player with a `nomad` personality (`raiders`) has no keep, economy or diplomacy. From day `raids.first_day` of
`data/personalities.json` it sends a wave every `every_days` days from its start towards the nearest enemy. A wave is its
row in the file times (50 + the difficulty's skill) percent, times the number of people who play against it. It is defeated
when its last wave has come and nobody of it is left. Its `score` in the view is the number of waves sent.

A mission is a config plus a list of these commands (`client/src/campaign/missions.ts`). With objectives set, a human's
team wins when one of its players has met all of them; `Player.objectives` holds one bit for each.

### View

`ViewHeader`, then these sections in order, with the counts from the header:

1. `units` × `Unit`
2. `buildings` × `Building`. A building last seen in the fog keeps its remembered record.
3. `projectiles` × `Projectile`. `progress` runs 0 to 65535 along the flight.
4. `events` × `Event` since the previous view for this viewer
5. `tiles` × `Tile`: every tile when `all_tiles`, otherwise tiles that changed since the previous view
6. `fog_words` words of 2-bit `Fog` values, 16 tiles per word, row by row
7. `players` × `Player`. Goods, income and happiness are zero unless the viewer shares vision with that player.

A viewer never receives hidden enemy units. `viewer` 255 is the unrestricted spectator; hosts must not hand it to a
player in a running match.

## World

Entities live in parallel arrays (`x[]`, `hp[]`, ...) with free lists. Systems run in a fixed order each tick: commands,
construction, population, jobs, production, navigation, movement, combat, projectiles, fire, visibility, computer
players, victory. Expensive work is spread across ticks by entity id.

## Navigation

One mechanism serves everyone: a flow field per destination and player. Its search grows outward from the goal only
until the tiles where its users stand are reached, and every tick spends a fixed number of tile expansions, so results
don't depend on machine speed. Fields are shared by every unit with the same goal and cached.

- Nodes are tile and layer: the ground, and the tops of walls, towers and gatehouses. Stairs join the layers.
- Own gates are open to allies. Enemy walls are passable at a high cost for armies, so a closed fortress yields a path
  to its weakest point; a unit that reaches the obstacle attacks it.
- Units steer along the field and push apart through a per-tile spatial hash. Tile collision is always enforced.
- A group falls in before it marches. The foremost take the front ranks and everyone the nearest file, at a point far
  enough ahead that nobody walks back. Each unit then crosses open ground straight to its own place at the goal and keeps
  to a common arrival tick, walking up to 15 % faster or slower to make good what ground or crowds cost it. Those far from
  the group follow at their own speed, and nobody waits for them. At the goal all turn to face the same way.
- Engines and wagons need more room than people. They follow the soldiers in ranks of their own, and a crowd cannot roll
  them along.
- Where no straight line is free, or it leads through water, units follow the field in loose lanes.

## Determinism

Integers only, seeded generator in the world, stable iteration order, no host clock. `engine/tests/checksums.json` pins
checksums; Blood's own tests, Node, Chromium and Wasmtime must all reproduce them.
