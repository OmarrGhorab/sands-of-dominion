# 0125: Two people can rule one castle

**Status:** accepted, 2027-01-02.

Two friends of different skill have no good way to play together: in a team each still has a whole realm to run. In a shared castle one
of them runs the land, the other the army, and neither can do without the other.

**Decision**

- **Two offices.** The vizier has food, gold, taxes, rations, trade, diplomacy and the buildings of farming, industry and the town. The
  general has the soldiers, recruiting, the gates, the oil and the buildings of castle, military and siege. Repairing, pausing,
  improving and tearing down goes with the building. Soldiers sent to repair belong to the general.
- **The rules decide, not the screen.** `sod_command` takes the office together with the player and answers `other_office`. Which order
  belongs to whom is a list in `shared/schemas/interface.json`. The generator fails when a command or a kind of building is in none or
  in both, so that a new one can't be forgotten.
- **The world knows nothing of it.** Who sits in which chair is no part of the state. Saves and checksums stay as they were, and replays
  too: orders refused for the office are left out of the record, because a replay gives its orders with both offices.
- **Alone, both.** While one of the two has no connection, the other holds both offices at once, and hands the second back when the
  partner returns. Waiting would punish the one who stayed: a castle without bread or guards falls within minutes. The castle counts as
  deserted only when nobody is there.
- **Leaving is not losing.** Whoever surrenders leaves the castle to the partner for good. The last one gives up the realm.
- **One click to talk.** Two people who depend on each other have to ask for things in the middle of a battle, and may not share a
  language. So each office has a few ready-made calls for what only the other can do, a place to point at, a yes and a no. Nobody can
  be insulted with them, so a muted player has them too.
- **One realm, two people.** Both get its result, statistics, experience and history. It has one vote for a pause.
- **Private and open rooms only.** The rated queue never shares a castle: two heads on one realm against one is not even, and there is no
  rating for a pair.

**Alternatives.** Both may do everything: then they spend the same gold twice and nobody is responsible. Free choice for each order: a
table of switches to agree on before every match. Two players with one treasury in the simulation: it would touch every rule that asks
who owns something, and break every save.

**Consequences.** After a crash of the server, somebody who had left for good counts as away and may come back. A view belongs to a
realm and a reader, 0 or 1, because each of the two has to hear of every event once.
