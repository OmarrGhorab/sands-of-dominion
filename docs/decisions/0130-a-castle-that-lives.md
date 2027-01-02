# 0130: Townspeople and farm animals live on screen only

**Status:** accepted, 2027-01-02

A castle with forty villagers looked empty: whoever has work is in a field or a quarry, and the streets were sand. The classic castle
games are remembered for the opposite, for children, jugglers and dogs that do nothing for the economy.

**Decision.** Two kinds of life, apart from each other:

- **What the rules know** stays in the engine: villagers, soldiers, caravans, and wild animals that can be hunted or that hunt.
- **What only makes a castle a castle** is made by the client (`townsfolk.ts`, `ambience.ts`, `flock.ts`): families, merchants,
  entertainers, dogs, hens, herds behind a fence, doves and crows. They come from the buildings that stand there, walk real streets
  (`streets.ts`), and look at real things: how happy the people are, where the soldiers of an enemy stand, where somebody has
  fallen. A life is a generator that yields one beat after another (`soul.ts`), so a new one is a few lines that read like a day.
  They can't be selected, and nothing they do reaches a match.

Nobody may mistake them for what matters. Townspeople carry no weapons, run inside as soon as enemies come near, and are gone before a
fight reaches their street. Their number depends on the quality setting and shrinks when many soldiers are on screen.

At night they sleep, each from an hour of their own. Only the fire by the keep and the tavern have a long evening. A sandstorm
empties the streets. What they let hear comes from who is in the picture (`town.ts`), a few sounds at a time.

Real villagers without work sit by the fire in front of the keep: that is a clip instead of standing still, the place is the engine's.

**Alternatives.** Townspeople as units: every one of them would cost a slot, a path and bytes on the wire, and two players would pay
for a hen. One shared random life for all players: nobody compares two screens, and it would have to be simulated off screen.

**Consequences.** Two players who look at the same street see different children. A replay shows other dogs than the match did. Films
that need the same crowd twice have to fix `Math.random`.
