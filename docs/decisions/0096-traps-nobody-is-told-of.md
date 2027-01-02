# 0096: Traps stay secret until they are found

**Status:** accepted, 2027-01-02

**Decision.** Three works of defence are kept from the enemy. Pitch ditches and spikes are not in an enemy's view at all. A
hidden gate is in it as a piece of sandstone wall. A side finds them by stepping on them, by standing next to the gate, or with
engineers, scouts and infiltrators, who read the ground 5 tiles ahead. Found is found for good, for the whole alliance. Until then
the search for a way treats them like open ground or like the wall they pretend to be.

Pitch burns along the whole connected ditch, for 20 seconds, whoever stands in it. Fire arrows, burning oil and the command
`light` set it on fire, rain forbids it, and afterwards the ditch is gone. Spikes strike three times. The gate lets its own people
through on foot, and can be shut.

**Why.** A trap that the enemy's screen shows is not one. Hiding it in the client would hand it to everybody who reads the
messages between server and browser, so the engine leaves it out. Paths have to keep the secret as well: soldiers that walk
around empty sand would give it away. Traps are used up, because a field of spikes for ever would be a better wall for less money,
and the fire spares nobody, so that it needs the right moment and not only gold.

**Alternatives.** A warning to the attacker that there are traps nearby: with scouts there is a way to know that has to be
thought of. Villagers who refill ditches on their own: it would take the decision, and the gold, out of the player's hands.

**Consequences.** A building can change its kind in a view from one moment to the next, when a wall turns out to be a gate. A
client has to replace it without showing a collapse. A replay that is watched as an unrestricted spectator shows everything.
