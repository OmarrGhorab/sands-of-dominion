# Tasks

Open work, most useful first. Finished work is in [CHANGELOG.md](CHANGELOG.md), phases are in [ROADMAP.md](ROADMAP.md).

## Look

- [ ] Characters: realistic people, riders and animals with recorded movement, in several rounds.
- [ ] Multiply the baked tint of models (`COLOR_0`) in the game's materials, so that domes and robes get their colours.
- [ ] Gazelles as skinned animals, like horses, camels and goats.
- [ ] Less detail on buildings far away.
- [ ] White specks on shadowed walls.

## Game

- [ ] Balance after long matches between computer opponents of every temper.
- [ ] Play every mission and the tutorial from start to end after each change of the rules.

## Speed

- [ ] Measure frame time, draw calls and load time on a real graphics card and write them into the
      [performance budget](docs/PERFORMANCE_BUDGET.md).
- [ ] "Automatic" quality should also lower shadows.
- [ ] Measure how many matches one server holds, and set `MAX_MATCHES` from that.

## Release

- [ ] Host client and server. Everything is prepared; [DEPLOYMENT](docs/DEPLOYMENT.md) lists the keys it needs.
- [ ] Play in Safari and Firefox on real devices.
