# 0131: Wild animals are units that belong to nobody

**Status:** accepted, 2027-01-02

Game was a number on a tile, and a hunter worked on it like on a quarry. Nothing on the land was dangerous but other rulers.

**Decision.** Gazelles and lions are units of class `beast` and owner `NEUTRAL`, led by `wildlife.blood`. They are a mechanic that
a match has or not (`wildlife`, 16384): on in a new skirmish and in rooms, never in ranked, missions, old saves and replays. With
it off nothing changes, not even a random draw.

- The number on the tile stays the truth about how much game there is. Herds only show it and make it run, so the computer lords,
  the placement of lodges and the map editor need not know about animals.
- Lions are enemies of everybody (`World.foes`). Gazelles are nobody's target but the hunters': soldiers who shot at every herd
  on their way would never arrive, and would eat up the land.
- Lions never strike buildings and can't open a gate, so a closed wall is an answer. Dens keep away from every start, and lions
  come for people only from day 6 and one castle after the other.
- Hunters throw from a distance instead of catching up, because a gazelle is faster than a man.

**Alternatives.** Animals as features with a position of their own: they would need movement, sight, death and a place in the view
once more, and units have all of it. Lions that take from stores or flocks: our farm animals are only for show
([0130](0130-a-castle-that-lives.md)), and losing bread to a lion is hard to see. Lions owned by a hidden player at war with
everybody: a player has a seat, a score and a place in the results.

**Consequences.** A unit may belong to nobody. Code that looks up the owner of a unit has to expect `NEUTRAL`, and lists of units
to recruit or to place have to leave out `beast`. A match has up to about 260 more units. The client draws its own decorative
gazelles only in matches without the mechanic.
