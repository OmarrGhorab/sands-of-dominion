# 0072: The map lies straight, and the edges of the screen move it

**Status:** accepted, 2027-01-02. Changes the camera of [0020](0020-rendering.md).

A player lost the way in the first match: the middle mouse button had turned and tilted the land, the keep stood at the edge of a
crooked map in the dark, and zooming out and in again was the only way around that they found.

**Decision.** The camera works as in the classic strategy games.

- North is at the top, so the screen shows the land as the small map does, and right is right on both. It looks down at 55 degrees
  instead of 38, from the front of the buildings.
- Nothing turns the land unless "Turn the camera" is on in the settings. Then Q, E, the middle mouse button and two fingers do, and
  switching it off brings north back to the top. Otherwise the middle button takes hold of the land and moves it.
- A pointer within 14 pixels of an edge moves the camera. That is the gap between the edge and the map or the buttons, so nobody
  drifts away while using those. A pointer that leaves the window goes on pushing the edge it crossed, because a quick hand
  ends up in the bar of the browser or on a second screen. It stops when the pointer comes back or another window is used.
- The screen stays on the land, apart from a margin of 18 percent of its height that brings the ends of the land out from under the
  small map and the orders. Zooming out ends where the land is as wide as the screen.

**Alternatives.** Keeping the view across the corners and only locking it: right on the screen stays north-east on the small map.
Catching the pointer inside the window (Pointer Lock): the browser then hides the pointer and asks for Escape, which is our menu key.

**Consequences.** The settings `viewAngle` and `freeCamera` replace `cameraTilt` and `lockRotation`. They have new names on purpose: the
old ones are saved with every player, also those who never chose them, and would keep the old view. The trailers were framed with
the old view, so `dev/film/screen.ts` turns the camera back to it.
