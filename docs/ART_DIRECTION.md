# Art direction

A living miniature of a desert realm between 1100 and 1300: sandstone, cedar, brass, dyed wool. Earthy and sunlit, never
grimdark and never cartoonish. The interface is dark glass that leaves the screen to the world, see
[0063](decisions/0063-the-bag.md).

## Principles

1. **Readable from above first.** A player sees soldiers 40 to 170 pixels tall. Silhouette, player color and weapon tell a
   kind apart before any detail does.
2. **Real people, real cloth, real weight.** Proportions are human, cloth hangs in folds, armor is laced from plates. Armies
   march in step; nobody glides, and nobody swings a limb like a hinge.
3. **The culture is Levantine.** Domes, arcades, mashrabiya, eight-pointed stars, turbans, headcloths, lamellar armor and
   curved swords. No protected emblems: the medic carries a lamp and a bag, not a cross or a crescent.
4. **Original or licensed only.** Sources are listed in [`assets/CREDITS.md`](../assets/CREDITS.md).

## Color

| Interface | Amber (default) | Olive | Turquoise |
|---|---|---|---|
| Background, panel, raised panel | `#0B0C0D`, `#15171A`, `#24282C` | `#10120B`, `#1A1D12`, `#2B301F` | `#0A1017`, `#121B25`, `#1F2D3A` |
| Borders, trim | `#565E65`, `#7F888F` | `#646B4C`, `#8B9369` | `#4B6275`, `#7390A5` |
| Actions and what is chosen | `#F2A900` | `#F08A2C` | `#34CDBB` |
| Text, quiet text | `#ECEEEE`, `#AAB1B6` | `#EBE9D8`, `#B0B296` | `#E5EEF4`, `#A2B5C3` |

Player colors are in `client/src/renderer/palette.ts`, with a second set for color blindness. They are worn as dyed cloth:
robes, sashes, saddlecloths, shields and flags. Gold borders, leather, mail and skin keep their own color, so a blue army still
looks like people and not like tokens.

## Light

One low, warm sun from the north-west, a cool sky as fill, and soft cloud shadows. Shadows are long enough to read a crowd.
Weather changes the haze, not the palette. Where weather decides battles, its light, haze and wind begin to turn half a minute
before it comes, and in a sandstorm driving sand covers all land that nobody sees. Values are in `client/src/renderer/weather.ts`.

Night is blue and never black: the moon takes the color and about half of the light, and everything stays readable without a fire.
Warmth belongs to fires alone, so what is orange at night is where people are. `firelight.ts` draws every fire of the
night as a spot into one small picture of the land, and all surfaces read their light from it. A hundred torches therefore cost
little more than one.

## Type

Almendra and Aref Ruqaa for the name of the game, Alegreya Sans and Almarai for everything else, for Latin and Arabic letters.
Both directions are laid out as equals, see [0031](decisions/0031-fonts-and-digits.md).

## Scale

One tile is 2 m. Buildings keep true size. People and mounts are drawn 1.25 times life size (`FIGURE_SIZE`), which keeps a
soldier recognizable next to a wall without making doors look wrong.

## Who wears what

| Kind | Marks it from far away |
|---|---|
| Villagers | Turban or headcloth, indigo or green robe, sash in the player's color |
| Militia, spearmen, shield bearers | Upright spear; headcloth, round shield, tall shield |
| Swordsmen, heavy infantry, royal guard | Kite shield and surcoat; mask, mace and dark plates; gold scales and red plume |
| Halberdiers, mercenaries | Long axe over the shoulder line; double axe and bare mail |
| Archers, longbowmen, fire archers, crossbowmen | Bow on the left; taller bow; burning arrow; crossbow across the chest |
| Commander, standard bearer | Gold breastplate and cape; banner over everyone's head |
| Medic, engineer, infiltrator | Green turban and lamp; apron and hammer; black hood and two knives |
| Townspeople | No weapon and no grey metal: women with a jar or a bread basket on the head, elders with a staff, merchants in a wide green coat, a drummer with a feather, children half as tall as anybody else |
| Riders | Each has its own coat of horse: chestnut, bay, black with plates, grey with a long cloth, dun, white; the desert rider has a camel |

## Movement

- Walking, running, standing and falling are recorded from people. Legs are driven by the ground covered, so feet do not
  slide. Soldiers of one kind fall into step within a few seconds: each lengthens or shortens its stride a little towards
  the average of the others. Villagers and horses do not.
- A walk that would look hurried becomes a run.
- A blow starts with the whole body: hips first, then the trunk, then arm and weapon. It ends in guard, not in a frozen pose.
- Horses stand, walk, trot and gallop, camels pace, each with its own order of footfalls. Herds lower their heads to graze.
- People who are not units live by the same clips and by rules of their own, see [0130](decisions/0130-a-castle-that-lives.md). What somebody does
  has to be readable from above: a seat on the ground, a jar on the head, arms in the air.
- Small animals are modelled two or three times life size, so that thin legs and feathers survive, and are drawn smaller.
- The common soldiers come in two looks (`militia` and `militia_b`): another face, other trousers, other headgear. What they
  carry and the shape from afar stay the same, so a kind can still be told at a glance.

- Every face is made for one character: a family of features (`FACES`), small seeded differences on both sides, and an
  expression (`MOODS`) that fits the work, so that an archer squints and a medic is calm. Age shows in creases of the skin.
  Hair, brows and beards are single strands, and none of them goes through what is worn on the head.
- Panels use `client/public/units`: head and shoulders from the same portrait, in the light of the studio.
- The rulers (`rulers.py`) are made the same way. Each has one color for the wall behind and one thing on the head that is told
  apart at the size of a thumbnail: blue headcloth, feather, spectacles, yellow turban, black veil, crowned helmet, crown, rust veil.

## Pictures of things

Buttons that tell soldiers and buildings what to do show pictures on glass, `client/public/orders`. A formation is the soldiers themselves, in the order they will
take on the ground; an order is a thing that means it, and every way that is walked is an arrow of gilt bronze. Each picture has
to be told from the others at 50 pixels, so things are stouter than real ones and there are never more than nine soldiers. They
wear crimson whatever color the player has. Because a picture has colors of its own, what is chosen shows as a frame of light
around it.

Everything else that could stand on a table is a picture too, wherever it is named: buildings (`client/public/buildings`) are the
models of the world photographed in the same light, walls as a stretch of three tiles, fields with their crop. Goods
(`client/public/goods`) are seen at 25 pixels in lists and prices, so each is one heap of few, stout things. Technologies and
groups borrow the picture of what they are about. What no building, good or order can say has a picture of its own in
`client/public/menu`: a chest to save and load, a key for the controls, a spyglass to watch, a sundial for what is past. `Icon`
decides by name: `PICTURES` in `client/src/ui/icons` lists what is a picture. Flat and in the color of the text around them are
only the signs that are no things, such as arrows, check marks and warnings, those that work like the buttons of a player (play,
pause, send, open a file), and the marks on the small map, where a picture would be a speck.

The medals of the ranks (`client/public/medals`) differ in their device and in the points of their star as well as in metal, and
the stones below tell the division. Shields and banners are coats of arms in the colors of whoever bears them, so the game
draws them itself.

The main menu shows the game before it is played: a fortress in the last light and a caravan on its way to the gate, all of it
models and figures of the game (`client/public/menu/view.webp`). The title and the buttons stand on the side where there is only
sand, and the picture is mirrored with them in Arabic, so nothing in it may be written.

## How assets are made

```mermaid
flowchart LR
  subgraph Blood and Bloodshot
    models[studio/models] --> glb[client/public/models]
    plumes[studio/particles] --> sprites[client/public/sprites]
  end
  subgraph Blender, in Python
    body[MakeHuman base mesh] --> roster[roster.py, riders.py: clothes, armor, tack]
    face[face.py: features, skin, hair] --> roster
    animals[animal.py, beasts.py, birds.py: from horse to crow] --> roster
    town[townsfolk.py: who is not a unit] --> roster
    mocap[CMU recordings] --> clips[clips.py, gait.py]
    roster --> bake[bake.py: one mesh, three levels, three pictures]
    clips --> bake
    roster --> headshot[headshot.py: pictures for the panels]
    face --> rulers[rulers.py: portraits of the rulers]
    bake --> orders[orders.py, goods.py, entries.py, medals.py, things.py: pictures of orders, goods, menus and ranks]
    photos[buildings.py, menu.py: pictures of buildings and the view behind the menu]
  end
  bake --> figures[client/public/figures]
  headshot --> units[client/public/units]
  rulers --> portraits[client/public/rulers]
  orders --> buttons[client/public/orders, goods, menu, medals]
  glb --> photos
  photos --> cards[client/public/buildings, menu]
  glb --> renderer[client/src/renderer]
  sprites --> renderer
  figures --> renderer
```

Buildings, engines of war and effects: [BLOODSHOT_PIPELINE](BLOODSHOT_PIPELINE.md). Characters:
[0050](decisions/0050-characters-in-blender.md) and the comments in `studio/characters`.
