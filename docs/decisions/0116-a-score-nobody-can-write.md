# 0116: A score of castles that nobody can write themselves

**Status:** accepted, 2027-01-02

**Decision.** An attack on a shared castle is an online match like any other: the server lays out the castle and the army, runs
the rules and writes down what happened. Three things make the score of a castle:

1. **The trial.** Before a castle gets its link, the server lets the three armies of the lords attack it from all four sides,
   without anybody watching. The quickest fall is where its score begins.
2. **Breaks.** Whoever takes it faster lowers the score, guests included. The owner's own attacks don't count.
3. **Defences.** They never raise the score. They decide between castles that stand equally long, and a castle gets a rank only
   after three different players have tried in earnest: took it, or lost at least half of an army before it, with an account,
   after having taken one of the lords' castles.

Castles that nobody has taken stand first, by the number of players they have held off. Then comes time until the fall.

**Why.** The question is how to lie. A browser can't send a result, because it only sends orders. An owner can't attack badly with
a second account to gain time, because defences add none. Ten idle accounts don't help either: they must be registered, take a
castle and then lose real armies, and all they win is a place at the top of a list that invites everybody to attack. One honest
player ends that. Publishing the same castle again forgets its defeats, but also its rank.

**Alternatives.** Attacks in the browser with a replay that the server checks: cheaper for the server, but a browser that sees the
whole world can show the garrison, and replays can be tried until one fits. Rating castles and attackers like players: nobody can
tell what 1480 means for a wall, and "stood for 7:40" needs no explanation.

**Consequences.** A trial takes about six seconds of a core, so one runs at a time and each account may publish twelve times an
hour. The walls of a castle are public, its garrison isn't until somebody has seen it in a fight. `rules` in
`data/challenge.json` is raised when a castle would be worth something else under new rules; older castles then keep their links
and leave the list.
