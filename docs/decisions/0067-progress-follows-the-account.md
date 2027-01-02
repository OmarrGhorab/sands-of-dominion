# 0067: Progress follows the account, saves only when asked

**Status:** accepted, 2027-01-02

A browser can lose everything it stores, and people play on more than one machine. The server could already keep campaign
results, settings and saves, but the game never used it.

**Decision.**

- **Campaign.** When somebody signs in or wins a mission, both sides take over what the other has. The better time wins, so
  the order does not matter and nothing can be lost.
- **Settings.** Language, colors, keys and habits travel. Sound, text size and picture quality stay, because they belong to
  the speakers, the screen and the graphics card. On the player's own device the newer choice wins. On a device that last
  belonged to somebody else the account's copy always wins, whatever that person chose and when.
- **Saves.** A button keeps a copy of one save in the account, and another brings it back. Saves are large, twenty fit, and
  two devices that overwrite each other's last save would be worse than none.

**Consequences.** The browser stays the first place for everything, so the game plays without a server. Single-player
results are the player's own word, as before, and count for nothing online.
