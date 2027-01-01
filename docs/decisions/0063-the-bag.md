# 0063: The world fills the screen, and the rest is in a bag

**Status:** accepted, 2027-01-01. Replaces the bars and colors of the "Cedar & Brass" design.

**Decision.** During a match the screen belongs to the world. Over it lie the map with the day (top left), the running goal, the
menu button and the bag button. Everything else is in the bag, a full-screen window on Tab: building, army and recruiting,
goods, people, market, diplomacy, research and goals, with the stores on one side and the ruler and their army on the other.
Time does not stop while it is open.

- Picking a building closes the bag and puts the building on the pointer. Picking a kind of soldier selects them in the world.
- Selecting something brings a bar with its orders, and it goes when the selection goes. Orders need the world in sight, so
  they are not in the bag.
- A good shows up under the map only while it runs short.
- F1 to F4, B and O open the bag at their section; Tab opens it where it was closed. Inside, Tab moves the focus as
  everywhere else, except right after opening, when it closes the bag again.
- The screen edges do not move the camera while the bag is open.
- Recruiting from the bag gives the order to the building with the shortest queue.

Three palettes, *Amber* (the default), *Olive* and *Turquoise*, are a setting. They are sets of variables in
`client/src/ui/styles/tokens.css`, and components use only those names.

**Why.** The two bars covered more than a quarter of a 1080p screen for things a player looks at now and then. Players of shooters know a bag on Tab.
Dark glass with one strong color keeps numbers readable over sand, grass and water alike, which wood and brass did not.

**Alternatives.** Hiding the bars until the pointer comes near: they would open by accident while the camera moves by the screen
edge. Pausing while the bag is open: impossible in online matches, and the same habit should work in both.

**Consequences.** A new panel is a section of the bag: a name in `PanelName`, an entry in `CONTENT` and a tab. A test measures
that an idle screen leaves nine tenths to the world. Looking at the next selected unit moved from Tab to C; keys saved earlier are
corrected when they are read. The map editor keeps its console, because there the tools are the work.
