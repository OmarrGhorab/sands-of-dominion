# 0062: Rewards are for show

**Status:** accepted, 2027-01-01

**Decision.** Experience, levels and weekly missions open banners and titles, and nothing that matters in a match. The server
counts them from what the simulation reports. `data/progression.json` holds every number and name; the server and the client
get generated copies of it.

- A match gives experience for its minutes (up to 40), for the share of rivals outlasted, and for every realm broken. Matches
  under five minutes and matches without human rivals give none. Private rooms give half and no missions, because
  friends can arrange their results there.
- Each week brings three missions, the same for everybody: one for playing, one for fighting, one for coming far. They change on
  Monday at 00:00 UTC. All three together add a bonus and count as a full week, which opens rewards of its own.
- Each level needs 100 more than the last. Level 50 is the top.
- What a rank opened stays open in later seasons.

**Why.** A reward that makes an army stronger would turn the ranking into a measure of time spent. Three missions a week, not
every day, give a reason to return without asking anybody to turn up daily.

**Alternatives.** Experience in single-player matches. They run in the browser, so the server would have to take the
player's word for them.

**Consequences.** A new title needs a row in the data and two translations, a new banner also a drawing in
`client/src/ui/art/honours.ts`. The type checker asks for all of them. Profiles store a banner's place in the list, so rows are
only added at the end.
