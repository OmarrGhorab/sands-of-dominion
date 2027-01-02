# Credits

Everything not listed here was made for this game and falls under the license of the repository.

## Fonts

Self-hosted in `client/public/fonts`, subset to the scripts the game uses. All under the SIL Open Font License 1.1; the
license text of each font lies next to its files.

| Font | Used for | Authors |
| --- | --- | --- |
| Almendra | Latin titles | Ana Sanfelippo |
| Alegreya Sans | Latin text, Latin letters inside Arabic | Juan Pablo del Peral, Huerta Tipográfica |
| Aref Ruqaa | Arabic titles | Abdullah Aref, Khaled Hosny |
| Almarai | Arabic text, digits inside Arabic | Boutros International |

## Characters

| What | Used for | Source and license |
| --- | --- | --- |
| MakeHuman base mesh, skins, eyebrows and eyelashes | The bodies, faces and hands under `studio/characters` | MakeHuman Community system assets, CC0 |
| CMU Graphics Lab Motion Capture Database, BVH conversion by B. Hahne | Walking, running, standing, talking and falling | Free for research and commercial projects |

The data used in this project was obtained from mocap.cs.cmu.edu. The database was created with funding from NSF EIA-0196217.

Clothes, armor, weapons, hair, every animal, tack and every blow are made for the game in `studio/characters`, and so are the portraits of the rulers in `client/public/rulers`.

## Libraries inside the game

| What | Used for | License |
| --- | --- | --- |
| Three.js | Drawing the world | MIT |
| Preact, Preact Signals | The interface | MIT |
| Mediabunny, used unchanged from [its repository](https://github.com/Vanilagy/mediabunny) | Writing the video of a match's best moment | MPL-2.0 |

## Trailers

Made by `studio/trailer` and not part of the game itself.

| What | Used for | Source and license |
| --- | --- | --- |
| VSCO 2 Community Edition | Strings and brass of the music | Versilian Studios, CC0 |
| Versilian Community Sample Library | Drums, cymbals, gong, lute and flute of the music | Versilian Studios, CC0 |
| VoxCPM2 | The voice of the narrator, made by a computer from a description in words | OpenBMB, Apache-2.0 |

## Made for the game

| What | Where |
| --- | --- |
| Signs, emblems and map pictures, drawn as SVG paths | `client/src/ui/icons`, `client/src/ui/art` |
| Pictures of orders and formations, modelled and drawn in Blender by `studio/characters/orders.py` and `things.py` | `client/public/orders` |
| Pictures of goods, modelled and drawn in Blender by `studio/characters/goods.py`, and of buildings, photographed from the game's own models by `studio/characters/buildings.py` | `client/public/goods`, `client/public/buildings` |
| The view behind the main menu, rendered from the game's own models and figures by `studio/characters/menu.py`, and the pictures on the buttons of menus, tabs and headings, by `entries.py` | `client/public/menu` |
| Medals of the ranks, modelled and drawn in Blender by `studio/characters/medals.py` | `client/public/medals` |
| The map of Arabia, painted by `tools/conquest/paint-map.py` on the coast named below | `client/public/conquest` |
| App icon | `client/public/icons` |
| Signals of the interface, synthesized when the game starts | `client/src/audio/synth.ts` |
| Voices, sounds of the world and music, made with the models below by `studio/voices`, `studio/sounds` and `studio/music` | `client/public/voices`, `client/public/sounds`, `client/public/music` |

## Land

| What | Used for | Source and license |
| --- | --- | --- |
| Natural Earth, land at 1:10m, from the world-atlas package by Mike Bostock | The coast in `tools/conquest/coast.json` | Public domain; the package is ISC |

## Models that made the sound

None of them is part of the game. All three licenses allow selling what the models make.

| Model | Used for | License |
| --- | --- | --- |
| VoxCPM2, OpenBMB | Voices. Each is invented from a description in `studio/voices/cast.json`; no real person was recorded or copied. | Apache-2.0 |
| MOSS-SoundEffect v2.0, OpenMOSS | Battle, work, animals, weather and places | Apache-2.0 |
| ACE-Step 1.5 XL Turbo, ACE Studio and StepFun | Music | MIT |
