# 0035: What the interface assumes about the engine

**Status:** accepted, 2027-01-01; check against the engine when it lands

The contract fixes record layouts but not every meaning. The interface was written before the engine and reads:

- `hp`, `morale`, `stamina`, `progress`, `work` and `fire` in view records, and queue and research progress, as shares of
  255, as the renderer does. `Inspect.hp` is in real points. `FULL` in `client/src/input/model.ts` is the only place to change.
- `winner_team` as 255 while nobody has won, `researching` as -1 when idle.
- `offer` as the `Diplomacy` action offered (1 to 3), 0 for none.
- Event `a` as the building kind, technology, good or other player the event is about, and `b` as the amount traded.
- Prices per ten units and income per day.
- `build_line` filling the 4-connected line that `lineTiles` previews: single steps, longer axis first.
- `upgrade` for towers and gates only.
- A match with no opponents as a match that goes on, not as a victory.
