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
| CMU Graphics Lab Motion Capture Database, BVH conversion by B. Hahne | Walking, running, standing and falling | Free for research and commercial projects |

The data used in this project was obtained from mocap.cs.cmu.edu. The database was created with funding from NSF EIA-0196217.

Clothes, armor, weapons, hair, horses, camels, tack and every blow are made for the game in `studio/characters`, and so are the portraits of the rulers in `client/public/rulers`.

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
| App icon | `client/public/icons` |
| Every sound effect and background sound, synthesized when the game starts using it | `client/src/audio/synth.ts` |
| Music, composed while playing from the modes Rast, Hijaz, Ajam and Saba | `client/src/audio/music.ts` |

No recordings of people or instruments are used. "Order signals" are synthesized tones, not voices.
