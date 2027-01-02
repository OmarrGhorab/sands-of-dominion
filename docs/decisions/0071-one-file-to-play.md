# 0071: The game can be packed into one file

**Status:** accepted, 2027-01-02

There is no public server yet, and building the game needs Linux, Clang, Rust and Node. Somebody who only wants to play has none
of them.

**Decision.** `tools/scripts/pack-game.mjs` writes the built client into one HTML file of about 80 MB. A double-click opens it.

- A page opened from the disk may not read the files beside it, so models, pictures and sounds are inside the page as text. A
  few lines in front of the game answer its requests from there and unpack a file when it is first asked for.
- The client itself does not know about it. Nothing in `client/src` changes.
- Such a page may not start a worker as a module or hand it a file, so the worker runs as an ordinary script with the rules in it.

**Alternatives.** A small server as a program for Windows gets a warning from SmartScreen without a paid signature, and needs a
build for every system. A script that starts a server needs Node or Python on the player's computer.

**Consequences.** Online matches need the real site. Saves belong to the browser that opened the file. `tests/packed.spec.ts`
plays, saves and loads from the packed file in Chromium. Firefox and Safari are not tested.
