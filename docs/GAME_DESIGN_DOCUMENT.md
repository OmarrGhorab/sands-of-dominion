# Game design

You rule a castle at the edge of the desert. Feed it, wall it, and outlast your neighbours. Numbers live in `data/*.json`;
this page says what they are for.

## The loop

```mermaid
flowchart LR
  land[Land and resources] --> work[Villagers gather and carry]
  work --> food[Food and water] --> mood[Happiness]
  work --> stone[Stone, wood, iron] --> castle[Walls and workshops]
  mood -->|people arrive, pay taxes| gold[Gold]
  gold --> army[Soldiers]
  castle --> army
  army -->|take and hold| land
```

Happiness is the hinge. Above 50 people arrive, below 35 they leave. Taxes, rations, variety of food, crowding, water, work
and recent deaths all move it, so a greedy ruler loses workers long before the walls fall.

## Economy

- 21 goods, 56 buildings, 10 technologies. Nothing appears in a store unless a villager carried it there.
- Chains are short enough to see: wheat, windmill, bakery, granary. Iron, blacksmith, armory, barracks.
- One day lasts 60 seconds at normal speed, a season eight days. Droughts and sandstorms change what is wise.
- The market buys and sells everything. Each trade moves the price 4 percent and the price drifts back, so trading
  rescues a castle but does not replace a quarry.

## Castle

Walls are places, not pictures. Soldiers walk on them, archers see and shoot farther from them, and stairs, gates and
towers join them. Gates open for their own side. Oil stations pour. Moats and trenches stop engines. Every structure has hit points
and material resistance, can burn, and leaves a gap where it falls.

## War

33 unit kinds. The triangle is readable: spears stop horses, horses reach archers, archers wear down infantry, armor shrugs
off arrows, and only engines hurt stone quickly. Height adds reach and damage. Attacks from behind hurt more.
Morale ends most fights: beaten soldiers run home before they die, and commanders hold them together.

## Lords

| Lord | Habit |
|---|---|
| Rashid al-Saqr, the falcon | Fast cavalry |
| Master Idris, the architect | Wall behind wall |
| Jalal al-Tajir, the merchant | Grows rich, hires |
| Nahar, the scorpion | Small, sudden raids |
| Aldric of Kaldmark, the regent | Armor and engines |
| Queen Tamira, the sand queen | Spreads wide behind mounted archers |
| The raiders | No castle: ten growing waves |

They play by the rules of people: the same commands, the same fog, the same prices. Difficulty changes how often and how well
they decide. Only the top two levels also get more income, 10 and 30 percent, and the game says so here.

## Ways to play

| Mode | Ends when |
|---|---|
| Skirmish, 1 to 7 lords, teams | One team has a keep left |
| Survival | The last of ten waves is beaten, or the castle falls |
| Campaign | The mission's goals are met |
| Map editor | Never; play the map with its own goals |
| Online: duel, teams, everyone for themselves, together against lords | One team is left |

A loser's houses, wells and watchtowers stay as ruins that anyone can take.
