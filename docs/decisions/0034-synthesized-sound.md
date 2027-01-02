# 0034: Sound and music are synthesized

**Status:** replaced by [0070](0070-voices-and-recorded-sound.md), except for the signals of the interface

We may only ship audio we made or licensed, and have no recordings.

**Decision.** Each sound is a small Web Audio recipe rendered once into a buffer on first use, with a few variants.
Music is generated while playing from maqam scales, including the neutral intervals of Rast, and crossfades between
peace, tension, battle, victory and defeat. At most 32 voices sound, five of one kind; louder and more important ones win.
The brief asks for unit voices. We have none, so orders get tones, and the volume slider is called "Order signals".

**Consequences.** No downloads and no license questions. Recorded music would sound richer and can replace `Music` behind
the same `setMood`.
