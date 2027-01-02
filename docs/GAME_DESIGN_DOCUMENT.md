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

## Lands

Eight kinds of maps, made from a seed in six sizes from 96 to 512 tiles a side. Every castle starts with the same ground and
goods around it; what lies between the castles is what differs.

| Land | What it asks |
|---|---|
| Oasis | Who holds the water in the middle |
| River valley | Fords, and who guards them |
| Open desert | Long roads and little wood |
| Mountain pass | A ridge with a few gaps |
| Coast | A back that nobody can attack, and fish |
| Green plains | Fields everywhere, nowhere to hide |
| Forest of lakes | Wood and game in plenty, winding ways between the water |
| Ruined city | Paved streets that make armies fast, and cut stone that makes early walls |

## Economy

- 21 goods, 56 buildings, 10 technologies. Nothing appears in a store unless a villager carried it there.
- Chains are short enough to see: wheat, windmill, bakery, granary. Iron, blacksmith, armory, barracks.
- One day lasts 60 seconds at normal speed, a season eight days. The sky changes what is wise, see [Weather](#weather).
- The market buys and sells everything. Each trade moves the price 4 percent and the price drifts back, so trading
  rescues a castle but does not replace a quarry.

## Castle

Walls are places, not pictures. Soldiers walk on them, archers see and shoot farther from them, and stairs, gates and
towers join them. Gates open for their own side. Oil stations pour. Moats and trenches stop engines. Every structure has hit points
and material resistance, can burn, and leaves a gap where it falls.

## War

33 unit kinds. The triangle is readable: spears stop horses, horses reach archers, archers wear down infantry, armor shrugs
off arrows, and only engines hurt stone quickly. A galloping horse is hard to hit, which is how riders arrive at all. What each
kind is worth for its price is in [BALANCE](BALANCE.md). Height adds reach and damage. Attacks from behind hurt more.
Morale ends most fights: beaten soldiers run home before they die, and commanders hold them together.

## Nights

An option for any match that is not ranked. From day 4 the sun sets every six days, for two days. People then see less than half as far,
but a fire they see from far away. So a torch is a choice: with it soldiers march at full pace, see what comes, and set fire to
what they strike, and everybody sees them come. Without it they are slow and nobody knows where they are until they stand in the light of a
castle, and the first blow out of the dark hits harder. A castle that wants to sleep well builds towers and gates, whose fires
light the ground before them, and keeps its farms close. Computer lords know all this: they come at night, in the dark.

## Weather

A switch in the setup of a match, on by default outside of ranked play. Everybody hears a day ahead what comes and sees the sky
turn, and the time left stands beside the map.

| Weather | What it does | Who it helps |
|---|---|---|
| Sandstorm | Everybody sees two fifths as far | Whoever marches now. Towers can't shoot what they can't see |
| Rain | Puts out fires, people included, and lets nothing new catch. Oil stays cold, wells and fields give more | Whoever is burning |
| Drought | People drink twice as much, dry fields and wells give a quarter, food and water cost more, fire spreads | Whoever besieges a castle without a canal and full stores |

Spring brings rain and some storms, summer drought and storms, autumn storms and rain, winter mostly rain. Clever lords march
with a storm and store water before a drought.

## Spies and betrayal

An option for skirmishes and rooms. A tavern is where one meets people who can be bought. A spy walks to another castle, puts on
the clothes of a villager and does one of three things:

| Task | Gold | What it is good for |
|---|---|---|
| Open a gate | 180 | The spy waits at a gate until you give the sign, then opens it after dark for 40 seconds. Have an army near |
| Poison the water | 110 | 60 % of the water is lost and people fall sick for a minute |
| Steal the plans | 120 | Army, stores, mood and whom that ruler means to attack next, and sometimes a technology |

The other side is as much of a game. People talk about strangers, and a mark on the map shows about where. A villager who stands
around where others work may be one: select him and have him seized. Taking an honest man makes people angry, and the guards need
ten seconds between two arrests. Soldiers near wells, gates and the keep catch spies by themselves, and a night watch for 20 gold
a day makes them two and a half times as sharp. After a rumor or a poisoned well people look more closely for three days, so the
same trick does not work every day. In a match with nights a bought gate opens only at night, so the sign is worth most when your
army marches at dusk.

A captive can hang, and for two days nobody dares to come. Or he goes home with a lie. "We are weak" brings an enemy before he is
ready, "we are strong" buys time. The report says what it always says, so a ruler never quite knows what his own spies are worth.

Computer lords do all of this, the scorpion most and the regent least (`cunning` in `data/personalities.json`). They save for it,
storm through a gate they have bought, and believe the lies they are sent.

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

They send raids, seize villages and towers that nobody holds, and march once their army is large enough, or at once after an
enemy has lost his. The longer a war lasts, the less they care for safety.

They play by the rules of people: the same commands, the same fog, the same prices. Difficulty changes how often and how well
they decide. The two gentlest levels get less income, 70 and 85 percent, and the top two more, 110 and 130 percent. The game says
so here.

## Ways to play

| Mode | Ends when |
|---|---|
| Skirmish, 1 to 9 lords, teams | One team has a keep left |
| The Reckoning, an option for any match | The weakest has fallen often enough that one is left |
| Land wins, an option | A side holds most of the free villages and towers for three days |
| Gold wins, an option | A side holds 6,000 gold for each of its rulers for two days |
| Survival | The last of ten waves is beaten, or the castle falls |
| Campaign | The mission's goals are met |
| [The war for Arabia](#the-war-for-arabia) | The person holds 12 of the 19 regions, a lord does, or the person's last castle falls |
| Map editor | Never; play the map with its own goals |
| Online: duel, teams, everyone for themselves, together against lords | One team is left |

Online, any castle of a room can have two rulers ([0125](decisions/0125-two-rulers-one-castle.md)):

| Office | Decides about |
|---|---|
| Vizier | Food, gold, taxes, trade, diplomacy, spies, and all that is built for farming, industry and the town |
| General | Soldiers, recruiting, gates, oil, and all that is built for castle, military and siege |

What belongs to the other office stays in sight, with the name of whoever decides it. Whoever is alone decides everything.
The buttons below the map tell the other ruler what is needed with one click: gold, weapons or people for the general, soldiers, a
defense or an attack for the vizier. Calls about a place mark it on both maps.

A loser's houses, wells and watchtowers stay as ruins that anyone can take.

## The war for Arabia

Nineteen regions, each with a castle of its own that was built for it. One belongs to the person, the others to the lords, who
each have a capital. The war is played in turns:

1. Every region pays gold and stone. Soldiers want their pay.
2. The person recruits in any castle, repairs it with stone and gold, and moves men between neighbouring castles. Whoever marched
   rests until the next turn.
3. An army sent to a foreign castle besieges it. The person leads that battle in an ordinary match, or leaves it to the
   commander, whose odds are shown before.
4. At the end of the turn the lords do the same. They fight one another as well, and remember who attacked them. An attack on
   the person is a battle to lead, from the walls.

The castle that is left after a battle is the castle on the map, with every gap in its walls and every burnt house, and it is
the one the next enemy finds. A broken castle pays less and is easier to take, so it matters how much of it the
catapults leave.
Regions are added as entries of `data/conquest.json`. Reasons: [0111](decisions/0111-the-war-for-arabia-is-a-second-world.md)
and [0112](decisions/0112-a-war-is-one-save.md).

## Land and gold

Both options give a match a second front. Everybody hears at once who is about to win and when, and again one day before, so
there is always time to ride out and prevent it. Losing the majority for a moment, or spending the gold, starts the days again.
A free village that decides the match can be taken from its owner like a watchtower, and everybody knows from the start where
the places lie. Computer lords send men for them, march on whoever is about to win, and keep no peace with that side.

Ceasefire, peace and alliance settle the land as well: nobody can take a place from a realm they are not at war with.

## The Reckoning

Ten castles on one map have two problems: the best plan is to hide, and the last two can take all evening. So from day 12 the
weakest realm falls every three days. The standings are public, the next date is on the screen, and nobody may make peace.
Score counts people, soldiers, kills, gold and happiness, and a broken keep is worth as much as fifty people, so there are
several ways not to be last and the quickest is to take somebody else's place. Ten realms are down to one by day 36, which
is 36 minutes.

## Rank

Ranked matches are duels, or a free-for-all of four to ten under the reckoning. How far a player came decides what the
rating does: outlasting strong rivals lifts it, falling before weak ones costs it, and a middle place among equals changes little
([0061](decisions/0061-rating-by-place.md)). Each mode has a rating of its own.

| Rank | From | Divisions |
|---|---|---|
| Bronze | the start | 3 |
| Silver | 1350 | 3 |
| Gold | 1500 | 3 |
| Emerald | 1650 | 3 |
| Emir | 1800 | |
| Sultan | 2000 | |

A rank needs five placement matches, and a season lasts 90 days.

## Levels and missions

Matches against people also give experience, and three missions a week give more. Levels, full weeks and ranks open banners
and titles that others see in rooms, in results and on the leaderboard. Nothing of it changes a match
([0062](decisions/0062-rewards-are-for-show.md)).
