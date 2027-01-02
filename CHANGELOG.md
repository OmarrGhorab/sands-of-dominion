# Changelog

Newest first. The number links to the pull request.

## Unreleased

- Spies and betrayal. Pay somebody in your tavern to open a gate at night, to poison the water or to steal the plans of another
  ruler. Watch for strangers among your own people, have them seized, and hang a spy or send him back with a lie: "we are weak"
  lures an enemy into an attack, "we are strong" keeps one away. The other rulers do the same to you. A switch in the setup of
  skirmishes and rooms. See [the decision](docs/decisions/0090-a-spy-is-a-villager.md).
- Villagers no longer show buttons for orders that they never followed.
- Fixed: on a phone on its side the sections of the inventory could not be tapped, and the list of soldiers lay over the page.
- The war for Arabia, a new way to play alone: nineteen castles on one painted map, and every castle you take stays yours with its
  damage. Recruit, repair, send armies out, and lead the battles yourself or leave them to your commander. The lords do the same,
  to you and to each other. Whoever holds twelve regions wins.
- Castles are inhabited. Women fetch water and bread and carry it home on their heads, children play around the houses, elders sit
  in front of them, merchants praise their goods, and a drummer and a juggler draw a crowd to the public square and the tavern.
  Peasants without work sit down at the fire by the keep. Everybody runs home from enemy soldiers, and nobody dances for a hated ruler.
  At night they sleep, and only the tavern and the fire have a long evening. A sandstorm drives everybody inside.
- New animals: dogs, cows, sheep, donkeys, hens and a rooster, doves that rise when somebody walks among them, and crows that come
  to a battlefield. Goats, camels and gazelles lie down, graze and run in a way of their own.
- A castle can be heard as well: dogs, hens, the rooster, cows, sheep, donkeys, crows, children at play, and a drum where somebody dances.
- Nights, as an option: from day 4 the sun sets every six days, for two days. In the dark nobody sees far, but everybody sees a fire.
  Soldiers carry torches, which a new order lights or puts out (L): with them they march at full pace and can be seen from far
  away, without them they arrive unnoticed and strike harder at first. Towers, gates and houses light the ground around them, and
  computer rulers come at night. Under the map stands the sun or the moon, and how long it stays there.
- Weather is a weapon. A sandstorm blinds everybody, so an army arrives unseen. Rain puts out every fire and keeps the oil cold.
  A drought dries out fields and wells, makes people thirsty and food dear, and lets fires run. Everybody is warned a day ahead,
  by a message, by a countdown beside the map and by the sky itself. Rulers of the computer march with a storm and store water
  before a drought. It can be switched off for each match, and ranked matches go without.
- Fixed: archers told to shoot somebody on a tower of a closed castle stood still. They walk up until they are in range.
- Computer armies at a siege shoot the archers off the towers, and their engines turn on the keep once the walls are open.
- Two people can rule one castle. One is the vizier and runs the economy, the other is the general and leads the army. Multiplayer has a
  button that opens a castle for two against the computer, and every castle in a room can be shared. Whoever is left alone rules
  alone until the other one returns. Buttons below the map call for gold, soldiers or a look at a place, each in the reader's language.
- The rules for "Siege my castle": one castle and one army, each bought from a purse, and a garrison that keeps the castle alone.
  Every man has a post and a duty: hold it, meet intruders, or ride at siege engines. Four lords' castles to break.
- The server keeps castles under a code, lets the armies of the lords try each new one, plays every attack itself and ranks the
  castles by how long they stood. The screens follow.
- The view of the classic castle games: a match starts close to the castle, seen corner-on, and the camera stays close. Nothing turns
  it by accident any more: turning with Q, E and the middle mouse button is a setting, and the middle button moves the land instead.
- The camera moves as soon as the pointer comes near the edge of the screen, and goes on when it slips out of the window.
- The land is visible from the start, dimmed where nobody is. Enemies and their buildings stay hidden until somebody sees them. The
  small map shows the same.
- The game can be packed into one file that plays with a double-click, without a server: `tools/scripts/pack-game.mjs`.
- The game speaks. Soldiers answer when they are selected and ordered, each kind in its own voice, rulers greet you, offer peace
  and fall with their own words and face, and a narrator warns of attacks, fires and hunger and tells the tutorial. The missions
  are read by the rulers who give them. Speech is English. Arabic players read along, and captions can be turned on in English too.
- New sounds for battles, sieges, work, animals, weather and crowds, and new music for the menu, for calm, danger and battle, and
  for victory and defeat. A rain shower and a sandstorm can now be heard, and so can an army on the march.
- "Order signals" in the sound settings is now "Voices".
- Fixed: soldiers striking a wall by hand sounded like a hail of boulders, and broken siege engines cried out like people.
- Fixed: on screens up to 1800 pixels wide, notices covered the left part of the order bar. They move above it now.
- Fixed: opening the inventory sent the tutorial back to its first hint.
- Fixed: the results showed 0 enemies defeated, soldiers lost and buildings lost for rivals whose numbers the player cannot
  know. Now there is a dash.
- After a match, its best moment becomes a video of 30 seconds, ready to post: upright, seven shots like in a film with slow motion,
  titles, music and the sounds of the battle. It is made on the player's own computer, can be watched on the results screen, saved
  and shared, and the settings can turn it off. In English and Arabic.
- For trailers, the game can be filmed through a camera with a lens, a low sun and a sky. See `studio/trailer`.
- The small map is a photo of the real land, taken from above by the game itself. Land nobody has explored is a dark chart.
- Battles, fires, breaches, raids and caravans are marked on the map. What threatens you turns its frame red, and a button at the
  edge of the screen points to it and goes there.
- The rulers are realistic people, made like the soldiers.
- The buttons of orders and formations show pictures in 3D instead of flat signs: formations are the soldiers themselves drawn up
  in ranks, orders are blades, shields, a tower, a glove and gilt arrows. The buttons are larger, and the key sits in a corner.
- So do the buttons of buildings: a gate that stands open or shut, burning oil, tools, a flag for recruits, a purse, a treaty.
- Buildings, goods, technologies and the tabs of the inventory show pictures in 3D as well, in lists, prices and notices: each
  building is photographed from the model that stands in the world. Only signs such as arrows and warnings stay flat.
- Behind the main menu stands a fortress at sunset with a caravan before its gate, rendered from the game's own models, and its
  buttons show pictures in 3D: an hourglass, a map, a globe, a chest, gears.
- So do the pause menu, the results, the settings, the places to play together, relations between realms, the strength of
  soldiers and the buttons of the inventory and the menu in a match: a chest, a crown, a cup, a spyglass, a white flag.
- The medals of the ranks are struck in metal and enamel, with stones for the division.
- Fixed: on a low screen, such as a phone on its side, the last buttons of the main menu could not be reached.
- From high up, buildings, palms and bushes are drawn with simpler models made from the full ones when they load: about a third
  fewer triangles for the same picture.
- The world fills the screen. The map is top left, and building, recruiting, goods, people, market, diplomacy, research and goals
  are in an inventory on Tab. Orders appear only while something is selected, and a good only while it runs short.
- New colors: dark glass with one strong color, in three palettes to choose from in the settings. Older saved keys are kept,
  except that Tab now opens the inventory and C looks at the next selected unit.
- Fairer starts. Every castle has its woods, fields and mines on the same sides, rulers know the land around their keep from
  the first moment, and in a duel one half of the map mirrors the other. Seeds give other maps than before.
- Cleverer lords: they take villages and towers that nobody holds, send the next wave while the last one still fights, strike
  back after a won battle, leave by their gates, buy what their workshops cannot deliver, and don't wait for an army they can't
  pay. Masons stay down while their wall is under attack. Soldiers climb a tower from its foot.
- New prices and strengths after hundreds of matches between all lords. Riders reach archers, spearmen cost more, hired swords
  and the academy less. See [BALANCE](docs/BALANCE.md).
- Every mission, the tutorial and survival are now played to the end in every automatic check.
- Ways across the map are found about twice as fast.
- Fixed: loud passages of the music could crackle at full volume.
- Fixed: a soldier who attacked before ever having walked could end the match with an error.
- Lords with a full purse no longer hire fifty soldiers before anybody is there to feed them, and the last mission is no longer
  won or lost by luck.
- Two more ways to win, as options for skirmishes and rooms: hold most of the free villages and towers for three days, or
  6,000 gold for two. Everybody hears who is about to win and how long is left. Free villages and towers now stand on every map.
- Soldiers can regroup: U, or the button with the flag, gathers all who are selected around the one in the middle.
- Achievements for playing alone: missions, skirmishes, survival and a legendary ruler. They show in the profile of the account,
  and what was finished before signing in counts.
- After the first match the game starts and plays without a network, and it can be installed like an app.
- Two more lands: a forest full of lakes and game, and a ruined city with paved streets and cut stone to carry off. Maps of
  512 by 512 tiles for those who want to walk a while.
- The camera turns and tilts with the middle mouse button or two twisting fingers. The settings have a viewing angle and a
  lock for the rotation.
- Fixed: going from the pause menu to the settings and back lost the keyboard focus, so the next Escape did nothing.
- Two more picture levels: Ultra, and Custom with sharpness, shadows, smoke, plants and full models set one by one.
- A window for the account: change the name or password, see where you are signed in and sign other devices out, turn a guest
  into an account that keeps everything, or delete it all. Signing in with Google appears where the server offers it.
- Names in rooms, chat, rankings and past matches open that player's page, where you can befriend, block or report them.
  Moderators get the reports and can mute or ban.
- Finished missions with their best times, settings and, on request, saves follow the account to other devices. Maps you have
  shared can be withdrawn.
- A server now counts what its matches will need once they have grown and refuses new ones in time, and says so to the player.
  Measured: 29 matches of ten realms at once on four cores.
- Fixed: a key pressed right after a window closed could be lost.
- Ranked free-for-alls for four to ten players, in which the place decides how the rating changes. Named ranks from Bronze to
  Sultan, placement matches, seasons of 90 days and a leaderboard for each mode.
- Levels, three missions a week, and a profile with banners, titles, portraits and achievements. The results page shows what a
  match brought, also to those who fell early, and leads to the next match.
- Up to ten realms in a match, on maps of up to 320×320 tiles, with two more player colours. The Reckoning, an option for
  skirmishes and rooms: every three days the weakest realm falls and nobody makes peace. Every match now has places, not only
  a winner, and counts the realms each ruler broke ([#12](https://github.com/OmarrGhorab/sands-of-dominion/pull/12)).
- New faces: everybody has features and an expression of their own, skin with wrinkles and sun, hair, brows and beards of
  single strands. Turbans and headcloths fold like cloth. Boots with seams, creases and buckles, trousers that crumple into
  them, gloves, and breastplates with a star. Seven more kinds of soldiers come in two looks.
- Domes, portals, awnings and single planks have the colours they were designed with.
- Braziers, ovens and forges burn with the same flames as burning arrows. No more white specks on shadowed walls.
- Helmets, mail and blades mirror sky, sand and sun instead of looking like grey plaster. Bridles fit the horse's head.
- Panels show the face of a soldier and the engine itself instead of a sign.
- Realistic people, riders and animals: skinned figures with real faces, simulated cloth and recorded movement, made in
  Blender from code. Six kinds of soldiers come in two looks. Burning arrows carry flames from our own gas solver
  ([#11](https://github.com/OmarrGhorab/sands-of-dominion/pull/11)).
- Wild gazelles walk about and graze, and so do horses and goats on a farm
  ([#11](https://github.com/OmarrGhorab/sands-of-dominion/pull/11)).
- Groups fall in before they march, keep straight ranks and turn to the same side at the goal. Soldiers of one kind walk in
  step. Foot soldiers are 4 to 24 % slower than before, at the pace of a real march
  ([#11](https://github.com/OmarrGhorab/sands-of-dominion/pull/11)).
- Engines follow behind the soldiers of their group instead of standing among them
  ([#11](https://github.com/OmarrGhorab/sands-of-dominion/pull/11)).

## 2027-01-01

- Benchmarks of simulation and traffic, and the design documents ([#9](https://github.com/OmarrGhorab/sands-of-dominion/pull/9)).
- Survival mode. Lists open above their window ([#8](https://github.com/OmarrGhorab/sands-of-dominion/pull/8)).
- Map editor, rally flag, loading screen ([#7](https://github.com/OmarrGhorab/sands-of-dominion/pull/7)).
- The playable game: economy, castles, sieges, computer opponents, campaign, diplomacy and trade; the multiplayer server with
  accounts, rooms, spectating and replays ([#6](https://github.com/OmarrGhorab/sands-of-dominion/pull/6)).
- The interface in English and Arabic ([#5](https://github.com/OmarrGhorab/sands-of-dominion/pull/5)).
- The world renderer for WebGPU and WebGL 2 ([#4](https://github.com/OmarrGhorab/sands-of-dominion/pull/4)).
- The Bloodshot model library ([#3](https://github.com/OmarrGhorab/sands-of-dominion/pull/3)).
- The shared contract, generated for Blood, TypeScript and Rust ([#2](https://github.com/OmarrGhorab/sands-of-dominion/pull/2)).
- Proof that Blood, Bloodshot and Three.js work together ([#1](https://github.com/OmarrGhorab/sands-of-dominion/pull/1)).
