# 0111: The war for Arabia is a second, small world

**Status:** accepted, 2027-01-02

**Decision.** Conquest is a turn-based game on a map of 19 regions, with its own state, commands, view and save in the engine.
Its battles are ordinary sieges: the map hands out a match, and the host gives back what `sod_castle` reads after it. A battle
can also be left to the commander. The castles at the start were grown by the computer lords themselves and then walled after a
plan, and are kept as data.

**Why.** Who owns a region, what soldiers cost and who wins a battle that nobody watched are rules, so they can't live in the
client. They don't belong into the world of a match either: that one is made for twenty ticks a second and 16,000 tiles, and
it is thrown away after every battle. Two worlds that exchange a list of buildings stay simple, and both can be tested alone.

**Alternatives.** One huge real-time map: weeks of work for the path finding alone, and no castle would fit on a screen. A chain
of missions that remembers castles: there would be no choice where to go and nobody would ever come back to take a castle.

**Balance.** Measured in the cloud container (4 cores) on 2027-01-02. In 24 sieges between two computers, at eight castles and
with armies worth 932, 1668 and 2600 gold, the attacker won all 11 with odds of 130 or more, 3 of 7 around 100, and 1 of 6
with 60 or less. So the odds mean what they say. A steward who leaves every battle to the commander won 8
of 8 wars for beginners, 6 on easy, 8 on normal and hard, and 3 each on expert and legendary, where he lost 2 and 4 and the
rest was open after 60 turns. He needed 25 turns against beginners and about 40 on normal.

**Consequences.** Regions are named after places and landscapes of Arabia. Mecca and Medina are left out on purpose: nobody
should lay siege to them in a game. New kinds of buildings and soldiers go to the end of their lists, as before, and then old
wars can still be loaded. The castles don't change when the lords learn to build differently, until somebody runs
`tools/conquest/grow-castles.mjs` again.
