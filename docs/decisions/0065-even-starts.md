# 0065: No seat is better than another

**Status:** accepted, 2027-01-02

**Decision.**

- Every start gets its stone, iron, woods, fields and game in the same directions from the keep.
- With two realms the castles stand west and east of each other, and one half of the map is the other with left and right
  swapped. A river between the two could then only run straight, so a river valley is turned around its middle instead.
- Every ruler knows the land within 24 tiles of the keep from the first moment.

**Why.** Long matches between equal computer lords showed that the seat decided more than it should. Found by comparing both
seats day by day (`tools/testing/balance.mjs`):

- People arrive, muster and idle south of a building. Starts used to be turned around the middle of the map, so one realm had
  its woods at the door and the other had them behind the castle. The first finished its houses earlier in 20 of 21 matches.
- A realm builds only where it has been, and the first guard stands in the south. A realm with iron in the north could not open
  a mine until somebody had walked there.

**Alternatives.** Doors towards the middle of the map: then half of all castles would show the player their back. Turning the
second half of a duel map by 180 degrees: tried, and the source of the first finding.

**Consequences.** Seeds give other maps than before. Duel maps look symmetric from high up. With three or more realms only
what is promised is the same for everybody; the country in between is not.
