# Balance

What long matches between computer lords say about the rules, and how to ask them again. Everything here comes from
`tools/testing/balance.mjs` and `tools/testing/missions.mjs`. The simulation is deterministic: the same build gives the same
tables on any machine.

| Question | Command | Takes |
|---|---|---|
| Does each temper win its share? | `balance.mjs duel 2 60` | 6 minutes on 4 cores |
| Is one seat better than the other? | the last line of the same run, or `balance.mjs mirror 8 45` | 6 minutes |
| Does a higher difficulty win? | `balance.mjs ladder 2 45` | 6 minutes |
| What happens when all six meet? | `balance.mjs free 2 45` | 5 minutes |
| Do land and gold end matches sooner? | `balance.mjs duel 1 30 --ends land,riches` | 1 minute |
| Does a rule that can be switched on favor somebody? | `balance.mjs duel 4 60 --with weather` | 12 minutes |
| What is a soldier worth for its price? | `balance.mjs arms` | 10 seconds |
| What do spies change? | `balance.mjs duel 2 60 --with spies` | 6 minutes |
| Can every mission be won? | `missions.mjs` | 1 minute, also in CI |
| Which lords' castles fall, to whom and when? | `siege.mjs` | 10 seconds, also in CI |

`--json file` keeps every match with its armies, people and gold for a closer look.

## What we aim for

- Every temper wins between a third and two thirds of its duels. A draw at day 60 counts as half.
- Each difficulty beats the next lower one clearly.
- Neither seat of a duel is better.
- Most duels end within an hour of play.
- No kind of soldier beats all others for the same gold.

## Results

Rules of 2027-01-02, hard lords unless a row says otherwise. Cells read won, open at the last day, lost.

### Duels

|  | falcon | architect | merchant | scorpion | iron_regent | sand_queen | all | won |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| falcon |  | 1-0-3 | 2-1-1 | 3-0-1 | 0-2-2 | 3-0-1 | 9-3-8 | 53 % |
| architect | 3-0-1 |  | 2-1-1 | 1-2-1 | 2-1-1 | 1-2-1 | 9-6-5 | 60 % |
| merchant | 1-1-2 | 1-1-2 |  | 3-0-1 | 0-3-1 | 2-0-2 | 7-5-8 | 48 % |
| scorpion | 1-0-3 | 1-2-1 | 1-0-3 |  | 0-2-2 | 2-0-2 | 5-4-11 | 35 % |
| iron_regent | 2-2-0 | 1-1-2 | 1-3-0 | 2-2-0 |  | 1-3-0 | 7-11-2 | 63 % |
| sand_queen | 1-0-3 | 1-2-1 | 2-0-2 | 2-0-2 | 0-3-1 |  | 6-5-9 | 43 % |

60 matches, 43 decided, half of those by day 35. First seat won 20, last seat 23.

Before this round of work 43 of 60 were decided, the Merchant won 28 % and the Regent 75 %, and on maps that should have been
even the first seat won 36 of 50.

### With weather that decides battles

The same duels in four worlds, without and with the mechanic `weather`:

|  | decided | falcon | architect | merchant | scorpion | iron_regent | sand_queen |
| --- | --- | --- | --- | --- | --- | --- | --- |
| without | 79 of 120 | 44 % | 61 % | 39 % | 39 % | 69 % | 49 % |
| with | 84 of 120 | 36 % | 64 % | 36 % | 45 % | 68 % | 51 % |
| with nights as well | 72 of 120 | 31 % | 57 % | 38 % | 44 % | 68 % | 63 % |

Each temper plays 40 of these matches, so a difference below 10 points says nothing. Weather crowns nobody and keeps nobody
from deciding a match. Together with nights, which move raids and attacks into the dark, the sand queen gains and fewer
matches end within sixty days. People have not played it against each other yet, which is why ranked matches go without.

One of the four worlds, a desert, favors the first seat with and without weather (18 to 2 and 21 to 1). Another desert doesn't
(7 to 10), so it is that one map and not the land.

### With spies

`balance.mjs duel 2 60 --with spies`: the same duels, and the lords may hire spies.

|  | falcon | architect | merchant | scorpion | iron_regent | sand_queen | all | won |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| falcon |  | 2-0-2 | 2-0-2 | 2-0-2 | 0-2-2 | 2-0-2 | 8-2-10 | 45 % |
| architect | 2-0-2 |  | 1-3-0 | 2-2-0 | 0-4-0 | 1-3-0 | 6-12-2 | 60 % |
| merchant | 2-0-2 | 0-3-1 |  | 1-0-3 | 0-2-2 | 0-1-3 | 3-6-11 | 30 % |
| scorpion | 2-0-2 | 0-2-2 | 3-0-1 |  | 0-2-2 | 1-0-3 | 6-4-10 | 40 % |
| iron_regent | 2-2-0 | 0-4-0 | 2-2-0 | 2-2-0 |  | 3-0-1 | 9-10-1 | 70 % |
| sand_queen | 2-0-2 | 0-3-1 | 3-1-0 | 3-0-1 | 1-0-3 |  | 9-4-7 | 55 % |

60 matches, 41 decided, half of those by day 29. First seat won 22, last seat 19.

Half of the decided matches are over about six days earlier than without spies. The Merchant and the Regent miss our aim by a
little here, but two maps are a small sample: over four maps (`duel 4 60 merchant`) the Merchant wins 39 % with spies and 39 %
without. He has few soldiers, so an open gate costs him more than anybody else, and the first version of the rules left him with
23 %. Two rules mended that: a lord who is behind hires soldiers before spies, and a rich one pays for a night watch. Ranked
matches have no spies.

### Difficulties

Each temper against itself, one step better in one of the seats, then in the other.

|  | easy over beginner | normal over easy | hard over normal | expert over hard | legendary over expert |
| --- | --- | --- | --- | --- | --- |
| falcon | 1-1-0 | 1-1-0 | 1-0-1 | 1-1-0 | 2-0-0 |
| architect | 2-0-0 | 0-2-0 | 1-1-0 | 0-2-0 | 0-2-0 |
| merchant | 1-1-0 | 0-2-0 | 2-0-0 | 0-2-0 | 1-1-0 |
| scorpion | 2-0-0 | 2-0-0 | 0-2-0 | 0-1-1 | 2-0-0 |
| iron_regent | 1-1-0 | 0-2-0 | 0-2-0 | 0-2-0 | 1-1-0 |
| sand_queen | 1-1-0 | 2-0-0 | 2-0-0 | 1-1-0 | 1-0-1 |

60 matches, 31 decided, half of those by day 28. First seat won 18, last seat 13.

The better lord won 28 times, lost 3 times, and 29 matches were still open on day 45. The step from hard to expert is the
smallest: 2 won, 9 open, 1 lost. Skill decides how quickly and how carefully a lord acts, and two careful lords take long.

### All six at once

|  | wins | mean place |
| --- | --- | --- |
| falcon | 0 | 6.0 |
| architect | 0 | 1.5 |
| merchant | 0 | 4.0 |
| scorpion | 0 | 2.5 |
| iron_regent | 0 | 3.0 |
| sand_queen | 1 | 1.0 |

Two maps only. One match was decided, on day 45. Most lords wait for the others to move. The Reckoning exists for matches
like these.

### Soldiers for the same gold

What is left of the one side less what is left of the other, in percent, when both spend the same gold and attack each other
on open ground. The number is the mean over all opponents; `balance.mjs arms` prints who beats whom.

| Soldier (gold) | Mean |
| --- | --- |
| spearman (34) | 57 |
| swordsman (67) | 45 |
| heavy_infantry (117) | 42 |
| militia (12) | 32 |
| shieldman (46) | 29 |
| royal_guard (171) | 20 |
| archer (31) | 20 |
| heavy_cavalry (126) | 18 |
| javelin_thrower (37) | 14 |
| halberdier (73) | 8 |
| mercenary (78) | 7 |
| crossbowman (52) | 2 |
| longbowman (42) | -11 |
| desert_rider (63) | -11 |
| infiltrator (75) | -18 |
| lancer (89) | -19 |
| light_cavalry (73) | -25 |
| mounted_archer (74) | -66 |
| scout (46) | -71 |
| fire_archer (36) | -72 |

Spearmen and swordsmen give the most for their gold and the fewest ways to use it: they can't shoot over a wall, can't catch a
rider, and lose to archers or militia. Scouts, mounted archers and fire archers are paid for what they see, where they can be
and what they burn. Nothing here measures that.

## Lessons

- **Look at the days before the deaths.** Who wins says little about why. Comparing people, gold, arms and houses of both seats
  on days 1 to 9 showed in a minute what sixty whole matches did not: see [decision 0065](decisions/0065-even-starts.md).
- **People before soldiers.** A hard lord with a full purse hired 50 soldiers while 12 people lived in his castle, and was still
  paying for them when easier lords had outgrown him. An army is now at most 12 larger than the number of people at home. It
  showed in the last mission, which a hard steward won on its own map by luck and lost on most others.
- **Waiting has to cost something.** Lords who wait for an army that their gold cannot feed never march, and the match never
  ends. They now go with what they can pay, and care less for safety every day until day 30.
- **Horses need to arrive.** Arrows hurt a galloping horse half as much. Without that, riders lost to archers for the same gold,
  and the triangle of spears, horses and archers was a line.
- **A match between two needs an end.** The last two realms do not make peace, except where a mission has goals of its own.
