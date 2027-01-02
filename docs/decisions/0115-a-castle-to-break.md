# 0115: A challenge is one castle, one army and ten minutes

**Status:** accepted, 2027-01-02

**Decision.** "Siege my castle" is a small land with a castle in the middle and an army in a camp on the side its player
chose. Both are bought from a purse that is the same for everybody, 5,000 gold for the castle and 6,000 for the army, at the
market prices of the data files. Nobody earns anything. The garrison keeps the castle alone: each man has a post and one of
three duties, hold, reserve or sally. The castle wins when it stands after ten days, ten minutes at normal speed. A castle is
saved as a list of buildings and men, and the engine checks every entry, purse included, while it is set up.

**Why.** A score of castles means something only if all of them cost the same and every attack is the same test. Without an
economy a match is over in minutes, which is how long somebody who followed a link will stay. Without weather, neutral places and
time to dig in, what counts is the plan of the castle and how it is attacked. The owner can't be asked to sit there and defend,
so the plan has to include what the men do. Because the engine checks the list, neither the browser nor the server has rules of
its own about what a castle may contain, and a made-up castle is refused in both.

**Alternatives.** Whole saves of a skirmish as castles: they would be worth what hours of play were put in, can't be compared,
and a save of a megabyte can hide anything. A computer lord as defender: he would rebuild and hire, and the castle would be his
and not its owner's. Counting only whether a castle fell: most fall sooner or later, and the time keeps the order interesting.

**Consequences.** Prices decide what castles look like. The kinds that could win alone are limited by number: two trebuchets,
five catapults, and two catapults in a castle. `tools/testing/siege.mjs` lets computer armies attack the castles of the four
lords from every side, and CI fails when the easiest can no longer be taken or the hardest always is. A change of prices or of
what a soldier can do changes what old castles are worth, so the score belongs to a version of the rules.
