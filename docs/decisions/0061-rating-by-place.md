# 0061: A match of ten is rated as nine small duels

**Status:** accepted, 2027-01-01

**Decision.** Every player in a ranked match is compared with every rival: whoever stood longer won that pair. Glicko-2 rates
the pairs of one match together, each with the weight 1/√rivals, against the ratings from the moment the match began. A player
is rated the moment their realm falls and may look for the next match at once. All numbers are in `data/progression.json`.

What keeps the rating honest:

- **No gain from a crowd of weak rivals.** Beating somebody far below is worth almost nothing, losing to them costs a lot.
- **No gain from the same rival again and again.** The first three meetings within 24 hours count in full, every further one
  half of the one before. Two friends cannot pump one of them up, in duels or in a crowd.
- **No escape.** Surrender, a lost connection and a closed window all cost the place at which the realm fell.
- **No bots.** A ranked match waits for people: ten at first, six after a minute, four after two.
- **No resting on it.** A season lasts 90 days. The next one starts halfway between the old rating and 1500, with five new
  placement matches. Until they are played nobody has a rank or appears on the leaderboard.

**Why.** Points for each place are simpler, but ignore who the others were, so the quickest way up would be many matches
against beginners. Among equals the middle places neither win nor lose, so only coming far is worth it. Without
the weight one match of ten would move a rating like nine duels, and a single unlucky start would cost an evening's work. With
it a match of ten counts like three.

**Alternatives.** TrueSkill and its successors rate free-for-alls directly, but need inference that is hard to check by hand.
Glicko-2 was already there for duels.

**Consequences.** The pairs of one match are not independent, and the weight makes up for that roughly, not exactly. How long a
rating takes to settle has to be watched once people play.
