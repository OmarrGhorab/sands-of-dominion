# 0100: Nights are an option, and light is what armies trade with

**Status:** accepted, 2027-01-02

**Decision.** With the option *Nights* the sun sets on day 4 and every six days after it, for two days. In the dark everybody sees 45
percent as far, but sees fires, and what stands in their light, from one and a half times the usual distance. Every soldier carries a torch
that his ruler can have lit or put out. Lit: full pace, a view of the ground around him, wooden buildings catch fire under his
blows, and everybody sees him from afar. Out: 85 percent pace, and the first blow against somebody who expected nothing does half as
much damage again and shakes him. Keeps, gates, towers and houses light the ground around them. Rain puts torches out.

**Why.** Darkness alone only takes something away. A torch makes it a decision for each group and each moment: light to burn and to
march, darkness to arrive. Two days are long enough to cross a map and come back, and four days of light between them are long enough to
rebuild. The first night comes late enough that there is something to burn and somebody to guard it.

**Alternatives.** Night every day: a day is one minute, and a world that blinks is tiring. Night as weather, at random: nobody could plan
a raid. Light that only changes the picture: then darkness hides nothing, and the better screen wins. Torches as a thing to buy: one
more price without a choice behind it.

**Consequences.** What is lit is worked out anew in every tick and is not part of the saved state, so a match that is loaded in the middle
of a night goes on exactly like the original. Without the option nothing changes, not even the order of random numbers: old
replays and the pinned checksums still hold. Ranked matches have no nights. The engine decides who is seen; how dark the screen looks is up to the client,
and it stays bright enough to play by.
