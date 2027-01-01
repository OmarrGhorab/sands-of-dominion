# 0036: Controls appear only when something answers them

**Status:** accepted, 2027-01-01

**Decision.** `createMenu` shows the campaign entry only when it gets missions, and multiplayer only when it gets an
`OnlineApi`. `createHud` shows speed controls only with a `clock` and saving only with `saves`, so online matches have
neither. Left out because no command or data supports them: stances beyond hold and retreat, survival and other extra game
modes, replays, and graphics options besides the detail level.

**Consequences.** Adding one of these means adding the command or data first, then the control.
