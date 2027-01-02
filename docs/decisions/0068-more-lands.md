# 0068: A forest, a ruined city, and maps of 512 tiles

**Status:** accepted, 2027-01-02

**Decision.** Two more kinds of maps. The *forest of lakes* is green, dense with trees and game, and broken up by water. The
*ruined city* is desert with the grid of an old town on it: streets that are roads to the rules too, broken walls along them,
and cut stone lying about. Maps can be 512 tiles a side.

**Why.** Both change what a player does and not only what the land looks like. Lakes bend every way, so scouting pays. Streets
make marches quick and open, and loose stone away from the castle is worth a guard. Ten hard lords on 512 tiles cost 2.4 ms a
tick in the mean on their eighth day and 4.8 ms for 95 of 100 ticks (4-core Intel Xeon 2.10 GHz cloud machine, Node), out of 50.

**Alternatives.** Maps of 1024 tiles, which the brief calls experimental: the engine accepts them, but a march across takes
longer than most matches, and the land alone is four times as much to draw. Houses of the old city as neutral buildings:
hundreds of them would be searched and sent like living ones.

**Consequences.** `MapKind.showcase` stays the last of the list, because everything before it can be chosen and is drawn by
lot in ranked matches. Its number moved, so the interface version is 5.
