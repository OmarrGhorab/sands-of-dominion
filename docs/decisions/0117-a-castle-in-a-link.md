# 0117: A castle fits into its own link

**Status:** accepted, 2027-01-02

**Decision.** A castle can be handed on in two ways. Published on the server it gets a short code, every attack is played there,
and the score follows [0116](0116-a-score-nobody-can-write.md). Or the whole castle goes into the part of the address after the
`#`, packed to some hundred characters, and whoever opens it plays on their own computer with nothing counted. Both kinds open
the same window: the plan of the castle, a choice of side and army, and a button to attack. The engine checks a castle from a
link before anybody can attack it.

Castles under construction live in the browser of their builder. The builder keeps a plan and sends the difference to a world
that only shows it, so that undo, replacing a wall by a tower and a refusal by the engine are one mechanism.

**Why.** Somebody who gets a link wants to attack within seconds. The long link asks for no account, no server and no connection
after the game has loaded, also in the copy of the game that is a single file. Nothing after a `#` is sent to a server, so a
castle that was meant for a friend stays between two people. It shows the garrison to anybody who looks for it, which is the
reason why it can't count.

**Alternatives.** Only published castles: simpler to explain, but without a server nothing could be shared at all. A file to send
around: saves already do that, and nobody opens a file from a chat. Editing the saved world directly, as the map editor does: a
megabyte for what is a list of two hundred entries, and a world that fought can't be edited back.

**Consequences.** Kinds of buildings and soldiers stand in the link by their number, as they do in saves, so new ones go to the
end of their lists. A link begins with a format number. A castle that new rules no longer allow says so instead of starting.
