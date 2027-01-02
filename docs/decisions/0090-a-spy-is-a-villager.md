# 0090: A spy is a villager with another master

**Status:** accepted, 2027-01-02

Rulers should be able to pay for an open gate, a poisoned well and stolen plans, and to catch the spies of others and send them
back with lies.

**Decision.** A spy is a real person on the map, not a dice roll in a menu.

- He is a villager with a job of his own. Inside the other castle he changes his owner, so every rule that asks for the owner
  treats him as a local without knowing about spies: gates let him through, towers don't shoot, he counts as one of the people.
  The few places that must know are the view, which shows him to his employer, and the ones that hand out work.
- What there is between two rulers is one `Plot` for each pair and direction, in `engine/src/sim/spies.blood`. So there is at most
  one spy of a kind of enemy at a time, and the cost in memory and time does not grow with the match.
- Gates open only after dark and only on a sign. The open gate is worth nothing without an army before it, which the defender
  can see coming.
- A lie looks like the truth. The engine never tells the employer that a spy was turned, and a page of the interface says that
  this can happen.
- Computer lords use the same commands. What they know about the strength of an enemy comes from their reports for some days,
  which is what makes lies worth telling.
- It is a mechanic that a match may leave out. Rated matches do.

**Alternatives.** A new kind of unit needs a figure, and everybody would recognize it. The infiltrator is a soldier who is hard to
see, and already climbs walls. Chances without a person on the map would leave the defender nothing to do.

**Consequences.** Units can change their owner, so nothing may remember a unit by its owner for longer than a tick. `Player` grew by
ten words, which are all zero in a match without spies. Spies use the world's random numbers, so a match with them goes another way
than one without.
