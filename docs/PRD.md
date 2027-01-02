# Product requirements

A castle-building strategy game for the browser, in English and Arabic. No installation, no account needed
to play alone, and no network after the first match.

## Who it is for

- People who liked the castle games of around 2000 and want one that starts from a link.
- Groups of two to ten friends who want a match of under an hour.
- Arabic-speaking players, for whom the interface is mirrored and written, not machine-turned.

## What it must do

| # | Requirement | State |
|---|---|---|
| 1 | Build an economy whose goods are carried by visible people | Done |
| 2 | Build a castle whose walls, gates, stairs and towers work in a fight | Done |
| 3 | Besiege it: breach, climb, burn, ram | Done |
| 4 | Play against seven computer lords with different habits, at six difficulties | Done |
| 5 | Campaign of eight missions, a tutorial, survival, and maps of one's own | Done |
| 6 | Online matches for up to ten, ranks for duels and free-for-alls, weekly missions, spectators, replays | Done; not hosted |
| 7 | Leave and come back: saves, reconnecting, a steward for absent players | Done |
| 8 | Keyboard, mouse and touch; rebindable keys; colour-blind marks; reduced motion; text size | Done |
| 9 | 60 FPS at 1080p on a middling gaming PC with 2,000 soldiers | **Not measured**: no such machine yet, see [PERFORMANCE_BUDGET.md](PERFORMANCE_BUDGET.md) |
| 10 | The same commands give the same match on every machine | Done, checked on each change |

## What it does not do

- No purchases, advertising or tracking.
- No clans, tournaments or native apps in version 1.
- No Arabic voices: speech is English, with Arabic captions.

## How we will know it works

These are goals, not results. Nothing has been released.

- A new player has a working bread chain within ten minutes, without leaving the tutorial.
- A server-side match never stalls players for more than a second, short of a crash.
- Fewer than one in a hundred matches end as `failed`.
