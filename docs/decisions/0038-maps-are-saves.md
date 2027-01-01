# 0038: A map from the editor is a save that never started

**Status:** accepted, 2027-01-01

**Decision.** The editor drives the engine's own editing mode with `edit` commands, and stores its work in the save format
of [0033](0033-save-files.md), as a world that stands still. The author's goals and starting stock lie beside it in the
header. Playing a map loads that world, sends the goals as `edit` commands, then `play`. Undo sends
the commands that turn each step of a stroke back, newest first.

**Consequences.** One format, one list and one import path for saves and maps, and the editor can place only what the engine
allows. A map depends on the engine's ABI version just as a save does, so a rule change that breaks saves breaks maps too.
