# 0110: Castles outlive a match

**Status:** accepted, 2027-01-02

**Decision.** A new kind of match, the siege, starts from edit commands alone: a castle on one side, an army without one on the
other. When the keep falls the castle doesn't burn down but changes its flag. `sod_castle` reads what one player has left, and
the edit commands `building` and `units` can put it into the next world, each building with its health.

**Why.** Conquest, and challenges to break somebody's castle, need castles that go from match to match with their damage. A
save of the whole world would keep more, but it belongs to one version of the rules, weighs a megabyte for each castle, and has
no way to let a new enemy in. A list of buildings is a few kilobytes, survives new versions as long as new kinds are added at
the end of their lists, and replays like any other match because it consists of commands.

**Alternatives.** Armies as raiders: they come in waves from a table, while these are the soldiers somebody sent. An army with a
camp and a keep of its own: every siege would become a skirmish of an hour.

**Consequences.** What lies on the ground, such as felled trees, is not kept: the land recovers between two matches. Neither are
villagers at work, research and wounds. The ground under a building may have changed by then, so a building that stood before is
only refused by water, cliffs and other buildings.
