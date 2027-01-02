# 0120: The best moment of a match becomes a video

**Status:** accepted, 2027-01-02

People show games to each other in short upright videos. Recording a match, finding the good part and cutting it takes an evening and
tools that most players do not have.

**Decision.** After a match the game films its best moment by itself: 30 seconds, 1080 by 1920, with sound, as an MP4.

- **Filmed afterwards, from the record.** The rules give the same match again from its start and its commands, which saves and replays
  rely on already. So nothing is filmed while somebody plays, and the clip may use cameras, slow motion and light that a match does
  not have. Online matches use the replay of the server.
- **What is best is counted, not guessed.** `Scout` reads the same events the interface reads: soldiers and buildings lost on both
  sides, who was outnumbered, whose keep fell. What a player did weighs more than what happened to them. A match without a fight shows
  the town. A new kind of event counts once it is added to `highlights/moments.ts`.
- **Cut to the music.** The moment falls on the beat where the music breaks loose, at second 16. All cuts are on beats. Cameras are
  tried all around at several heights, and the one that sees the most soldiers and the fewest walls is taken.
- **On the player's own computer.** The browser's own encoders make the video (WebCodecs). Nothing is uploaded, and no server pays for
  it. Mediabunny writes the file: the part we use is small and needs no other library, and writing MP4 by hand is a project of its own.
- **Automatic where it is free.** It starts by itself on the results screen if the match ran at 24 pictures a second or more. On
  slower computers a button asks first. A setting turns it off. Looking around the battlefield stops the filming.

**Alternatives.** Recording the screen during the match costs frames all the time, shows the interface, and has the wrong shape.
Keeping the last minutes of pictures in memory has the same cost. Rendering on a server needs graphics cards that somebody pays for.

**Consequences.**

- A replay only plays on the rules it was made with, so a clip is made right after the match and not weeks later.
- The client grows by about 300 KB, 84 KB of it over the network.
- The video is H.264 where the browser can make it, otherwise HEVC, VP9 or AV1. The sound is AAC, or Opus where the browser has no AAC
  encoder (Firefox, and Chrome on Linux). An app may refuse Opus in an MP4; an AAC encoder of our own would make the game
  larger, so it waits until players need it. A browser without WebCodecs gets no clip, and the results say so.
- The time it takes on a real graphics card has not been measured. In software on four cores a picture of 270 by 480 takes about half
  a second.
