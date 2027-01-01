# 0039: Survival is a lord without a castle

**Status:** accepted, 2027-01-01

**Decision.** Raiders are a personality of the computer players, not a game mode. They take a seat like any lord, send ten
growing waves, and fall with the last one, so the ordinary rule of the last team standing decides the match.

**Alternatives.** A mode flag in the config with its own victory rule. It would have needed a way through the room
protocol, the editor and the replays, which all know lords already.

**Consequences.** Friends can hold out together online, a map from the editor can have raiders, and raiders can be mixed with
lords. Whoever adds code that treats every computer player as a castle owner has to ask `nomad` first.
