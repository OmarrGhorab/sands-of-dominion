# 0072: The camera stays close to the land, and the land is no secret

**Status:** accepted, 2027-01-02. Changes the camera of [0020](0020-rendering.md) and the fog on screen.

The first matches of a player went wrong at the camera. The middle mouse button turned and tilted the land by accident. The wheel
went out until a small bright spot lay in a black screen, and after every look around it had to go in again. The wish was the view of
the classic castle games: close, corner-on, in daylight.

**Decision**

- **Direction.** The camera looks across the corners of the tiles at 30 degrees above the horizon, which draws a tile twice as wide
  as high. Nothing turns it unless "Turn the camera" is on in the settings. Otherwise the middle button takes hold of the land and
  moves it.
- **Distance.** A match starts at zoom 1.1, where the keep fits the screen with the ground around it. Players go out to 0.8 and no
  further: for more there is the small map. Spectators, replays and the editor still see everything.
- **Edges.** A pointer within 14 pixels of an edge moves the camera. That is the gap between the edge and the map or the buttons. A
  pointer that leaves the window goes on pushing the edge it crossed, because a quick hand ends up in the bar of the browser or
  on a second screen. It stops when the pointer comes back or another window is used.
- **Land.** Land out of sight is dimmed instead of black, a little more where nobody has been yet. The rules have not changed: the
  engine leaves enemies and buildings nobody has seen out of the view. Terrain, trees and deposits were always in it.
- **Border.** Past the border the land goes on as its own mirror image, without plants, so that a corner of the map is not a hole.
- **Settings** are saved only where they differ from the defaults, so that a better default reaches everybody who never touched it.

**Alternatives.** A straight view with north at the top: built and tried first. Right on the screen is then right on the small map, but
buildings show one flat face, and it is not the view that was asked for. Turning the fog off by default: scouts, watchtowers and hidden
units would lose their use. Catching the pointer inside the window (Pointer Lock): the browser then hides the pointer and asks for
Escape, which is our menu key.

**Consequences.** Trees that fall and roads that appear out of sight can be seen from afar, a hint at where somebody lives. The
settings `cameraAngle` and `freeCamera` replace `cameraTilt` and `lockRotation`, whose old defaults are saved with every player.
