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
| What is a soldier worth for its price? | `balance.mjs arms` | 10 seconds |
| Can every mission be won? | `missions.mjs` | 1 minute, also in CI |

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
| falcon |  | 1-0-3 | 3-1-0 | 3-0-1 | 0-1-3 | 3-1-0 | 10-3-7 | 57 % |
| architect | 3-0-1 |  | 2-1-1 | 0-3-1 | 1-1-2 | 1-2-1 | 7-7-6 | 53 % |
| merchant | 0-1-3 | 1-1-2 |  | 1-1-2 | 0-3-1 | 2-0-2 | 4-6-10 | 35 % |
| scorpion | 1-0-3 | 1-3-0 | 2-1-1 |  | 0-2-2 | 1-0-3 | 5-6-9 | 40 % |
| iron_regent | 3-1-0 | 2-1-1 | 1-3-0 | 2-2-0 |  | 0-4-0 | 8-11-1 | 68 % |
| sand_queen | 0-1-3 | 1-2-1 | 2-0-2 | 3-0-1 | 0-4-0 |  | 6-7-7 | 48 % |

60 matches, 40 decided, half of those by day 34. First seat won 21, last seat 19.

Before this round of work 43 of 60 were decided, the Merchant won 28 % and the Regent 75 %, and on maps that should have been
even the first seat won 36 of 50.

### Difficulties

Each temper against itself, one step better in one of the seats, then in the other.

|  | easy over beginner | normal over easy | hard over normal | expert over hard | legendary over expert |
| --- | --- | --- | --- | --- | --- |
| falcon | 1-1-0 | 1-1-0 | 1-1-0 | 2-0-0 | 2-0-0 |
| architect | 2-0-0 | 0-2-0 | 1-1-0 | 0-2-0 | 0-2-0 |
| merchant | 1-1-0 | 0-2-0 | 2-0-0 | 0-2-0 | 1-1-0 |
| scorpion | 2-0-0 | 2-0-0 | 1-1-0 | 0-0-2 | 2-0-0 |
| iron_regent | 1-1-0 | 0-2-0 | 0-2-0 | 0-2-0 | 1-1-0 |
| sand_queen | 1-1-0 | 2-0-0 | 2-0-0 | 1-1-0 | 1-0-1 |

60 matches, 33 decided, half of those by day 29. First seat won 18, last seat 15.

The better lord won 30 times, lost 3 times, and 27 matches were still open on day 45. The step from hard to expert is the
smallest: 3 won, 7 open, 2 lost. Skill decides how quickly and how carefully a lord acts, and two careful lords take long.

### All six at once

|  | wins | mean place |
| --- | --- | --- |
| falcon | 0 | 5.5 |
| architect | 0 | 1.0 |
| merchant | 0 | 3.5 |
| scorpion | 0 | 4.5 |
| iron_regent | 0 | 3.5 |
| sand_queen | 0 | 2.0 |

Two maps only, and nobody had won by day 45. Aggressive tempers fall first when everybody is a neighbour. The Reckoning exists
for matches like this one.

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
  on days 1 to 9 showed in a minute what sixty whole matches did not: see [decision 0064](decisions/0064-even-starts.md).
- **Waiting has to cost something.** Lords who wait for an army that their gold cannot feed never march, and the match never
  ends. They now go with what they can pay, and care less for safety every day until day 30.
- **Horses need to arrive.** Arrows hurt a galloping horse half as much. Without that, riders lost to archers for the same gold,
  and the triangle of spears, horses and archers was a line.
- **A match between two needs an end.** The last two realms do not make peace, except where a mission has goals of its own.
