# 0069: The game plays without a network after the first match

**Status:** accepted, 2027-01-02

Matches against computer opponents need no server, but the page itself and its pictures came from one every time.

**Decision.** A service worker of our own, about 60 lines, keeps the game in the browser.

- The page, its code and the engine are kept on the first visit. Everything else, tens of megabytes, is fetched in the background
  once a match has loaded, because only then it is clear that somebody plays. Not when the browser asks to save data.
- The build writes the list of all files with a mark of their content into the worker. A new version fetches only what changed.
- Built files, whose names carry their content, come from the store. Everything else asks the network first, so nobody plays an
  old version while a newer one can be reached.
- Accounts and matches online (`/api`, `/ws`) never pass through the store.

A web manifest lets the game be installed and open without the browser's frame.

**Alternatives.** Workbox does the same with a library and a build step to keep up to date. Keeping only what was used leaves a
player without a network with soldiers who never appear. Fetching all at the first visit costs every visitor the whole game.

**Consequences.** `tests/offline.spec.ts` plays one match, cuts the network, opens the game again, plays on another map and fails if
a single request goes unanswered. The other browser tests run without the worker.
