# 0043: Absent players surrender

**Status:** accepted, 2027-01-01

The brief asks for a computer to take over if the engine supports it. No command changes a player's controller.

**Decision.** The place is kept for `RECONNECT_SECONDS`, then the server submits `surrender`. All players together may
pause for up to five minutes.

**Consequences.** When the engine gets a takeover command, `Runner` submits that one instead.
