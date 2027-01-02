# 0105: Weather is a plan, not an accident

**Status:** accepted, 2027-01-02

**Decision.** With the mechanic `weather` (mode 512) the sky takes sides with whoever reads it:

- **A sandstorm hides an attack.** Soldiers, towers and buildings of everybody see two fifths as far. Whoever is out of sight
  can't be shot at, and land out of sight disappears behind flying sand on the screen as well.
- **Rain puts out fire.** Burning houses and people go out, nothing new catches, fire arrows do the harm of plain ones and the
  oil on the walls stays cold. Wells and fields give more.
- **A drought starves a castle.** People drink twice as much, fields and wells away from a canal give a quarter, food and water
  cost half as much again, and a fire runs from house to house.

Everybody is told one day ahead what comes, with a countdown beside the map, a message, and a sky that turns before the
weather does. The spell that follows is settled when the one before begins, and no spell is shorter than the warning.

Computer lords use it as people can. A clever one waits for a storm that is announced, sets out so that he arrives in it, and
then needs fewer men. Before a drought he stops selling food and fills his cellars.

**Why.** The old weather changed a few numbers in silence. A weapon has to be seen coming by both sides: the one who marches
needs time to get there, the other one to answer, by sending scouts, lighting nothing of wood, or buying water. One day is a
minute, which is about what an army needs from one castle to the next on a middle-sized map.

**Alternatives.**

- A storm that crosses the map as a front. It makes better pictures, but asks for a second map of what can be seen where, and
  nobody can plan around a cloud that covers only half of the road.
- Weather as a power that a player calls. That is a spell, and belongs to a ruler's powers, not to the sky.
- Blinding only the defender. Simpler to win with, but it reads as a trick: in a storm nobody sees.

**Consequences.** How far anybody sees is answered in one place, `World.eyes`, and whether fire burns in `World.too_wet`. Night,
traps and torches ask there. Without the option a match rolls the same dice as before, so old replays and saves go on
unchanged. Ranked play leaves it out until enough matches between people show what it does to them.
