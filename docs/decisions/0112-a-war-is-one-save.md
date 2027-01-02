# 0112: A war is one save, and a battle counts once

**Status:** accepted, 2027-01-02

**Decision.** There is one war for Arabia at a time. It is saved after every order, apart from the other saves. A battle is a
match like any other and can be saved and loaded like one; its save carries a stamp: which war, which turn, from where to where.
When a battle is decided, the map takes its castles only if that stamp is the battle the map is waiting for. Whoever attacks
may give up at any time and brings the men home who still live. Whoever defends and leaves finds the same army before the same
walls, as on the first day of the siege.

**Why.** The mode is about castles that keep their damage, so a lost battle has to stay lost. With a save for every turn most
people would load the last one until they win. A stamp costs four numbers and makes old saves of a battle harmless: they can
be played again for fun and change nothing.

**Alternatives.** Named saves of a war: more freedom, and no war that hurts. Settling a battle as lost when the defender closes
the browser: a phone call or an empty battery would cost a castle.

**The map.** The coast is real, from Natural Earth. Mountains, dunes, lava fields and green valleys are painted by
`tools/conquest/paint-map.py` where they are in Arabia, and the borders run through the middle between two castles. The picture
has no names on it, because names come in two languages.
