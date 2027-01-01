# Entities, components, systems

`engine/src/sim/world.blood` is the whole model. There is no framework: an entity is a slot, a component is a table, a
system is a function.

## Entities

An id is `generation << 16 | slot`. A slot is reused after death and its generation grows, so an order to a dead soldier
finds nobody instead of his successor. Units and buildings have separate tables. At most 6,000 units live at once.

## Components

Each unit has a row in every one of these tables, at the same index:

| Table | Holds | Used by |
|---|---|---|
| `units` | Kind, owner, place, hit points, facing | Nearly all |
| `motion` | Goal, next step, pace, whether stuck | Movement |
| `orders` | What it was told, its foe, its weapon's timer | Combat |
| `vigor` | Morale, stamina, experience | Combat |
| `jobs` | Workplace, load, step of the work | Villagers |
| `later` | Queued orders | Combat |

Tables are split by who reads them: moving 2,000 soldiers never touches their jobs. Every unit has every row, which wastes
a little memory on villagers' morale and saves a lookup on each access.

Buildings have `buildings` and `queues`. Realms have `players`, `minds` and flat tables of goods, prices and relations.

## Systems, in the order of a tick

```mermaid
flowchart TB
  index[Index units by tile and block] --> weather[Weather] --> buildings[Buildings: fire, work, gates, capture]
  buildings --> trade[Caravans, training, market] --> routes[Routes: spend this tick's search budget]
  routes --> units[Each unit: live or fight, then walk]
  units --> shots[Missiles land]
  shots --> realms[Each realm, in turns: sight, economy, assigning work]
  realms --> lords[Computer lords decide] --> victory[Victory, once a second]
```

Slow work is spread out. A realm's economy runs once a second, each realm on its own tick. Soldiers look for targets once
in several ticks, offset by slot. Routes share 9,000 node visits a tick, and whoever waits for a route keeps standing.

## Cache

`World.cache` holds what can be derived: who stands where, what stands on a tile, the distances of routes. It is not
saved and not hashed. `rebuild` makes it from the rest, and a test loads a match in the middle and compares every later
checksum, which catches state that hides in the cache.

## Determinism

- Integers only. Positions are 1/1024 tile, rates are per tick.
- One generator, part of the state. Nothing reads a clock.
- Iteration is always by slot. There are no hash maps in the state.
- `tools/testing/checksums.mjs` compares a match of three lords with pinned results, in Node on every change, and the
  server's tests compare Wasmtime with the same numbers.
