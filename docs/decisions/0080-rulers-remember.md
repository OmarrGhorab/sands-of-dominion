# 0080: Rulers remember what was done to them

**Status:** accepted, 2027-01-02

The six rulers looked different, built differently and spoke differently, and yet nobody knew them: after every match they had
forgotten everything. A rival is somebody with whom you have a past.

**Decision**

- **One feeling for each other realm.** It runs from -100, a sworn enemy, to 100, a friend, and comes with the one deed that is
  remembered best. Everything a ruler does out of memory follows from these two: whom he marches on and how soon, which treaties he
  takes, whether he pleads, and what he says. The numbers are in `data/grudges.json`, with honor and pride for each temper.
- **Great deeds hate, war alone does not.** Bringing down a keep, refusing mercy and breaking a treaty go all the way. Burned farms and
  fallen soldiers add up too, but stop at -30, because a war would otherwise end in hatred whatever anybody decided.
- **The rules know it, the browser keeps it.** The engine takes one word for each ruler when a match begins and shows one in the view
  while it runs. It never learns where they come from. The client stores the last one it saw with the settings of this browser, so
  that a match given up halfway counts as well. Nothing goes to a server.
- **Time heals.** A memory loses a quarter of its heat before each match. Who won how often stays.
- **Mercy is a bargain.** Whoever asks for it has broken walls and the smaller army. The victor gets half of the gold, peace, and a
  tithe every day, or refuses and fights men who no longer flee. When only two sides are left, the one who is spared gives up, and is
  grateful in the next match.
- **Treason has manners.** The honorable give a day's notice before they end a treaty. The others strike, and everybody who hears of it
  trusts them a little less. The player is judged by the same rule.
- **Taunts are rare.** Nobody is spoken to more than once in 25 seconds, and no ruler repeats himself for six days.
- **An option.** A skirmish, a map from the editor and a room can turn it off. Then a match runs exactly as it did before. The campaign,
  the tutorial and ranked matches don't use it: a mission tells its own story, and a rating must not depend on the past.

**Alternatives.** Feelings by the script in the client, as lines without consequences: cheap, and seen through in the second match. Hidden
scores: the player would call it cheating, so the feeling and its reason are shown before and during the match and at its end, and
a button forgets everything. A memory in the account: it would have to be protected from being written by hand, for something that gives no
advantage.

**Consequences.** A replay carries the memories in its config and shows the same match on any computer. Rulers who hate the player
attack earlier and pass nearer enemies, but only one at a time takes revenge: when all of them did, a computer in the seat of the
player fell in every match. What is left of it is in [BALANCE](../BALANCE.md#grudges). In a match with several people the
rulers remember nobody from before, because the memories belong to one of them.
