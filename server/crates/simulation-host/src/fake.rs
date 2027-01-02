//! A stand-in for the WebAssembly module, for tests of the server around it.
//!
//! It speaks the same interface: units that walk, buildings that cost gold, fog of war, surrender and victory. It is
//! not a second set of game rules and no player ever meets it.
use crate::{Engine, OBSERVER, Result, Simulation, UNDECIDED};
use protocol::generated::*;
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

const SIGHT: i32 = 7;
const SPEED: i32 = 80;
const TILE: i32 = 1024;
/// Camps in a row, and rows of camps.
const CAMPS: i32 = 4;

#[derive(Default)]
pub struct FakeEngine;

impl Engine for FakeEngine {
    fn create(&self, config: &[i32]) -> Result<Option<Box<dyn Simulation>>> {
        Ok(FakeWorld::new(config).map(|world| Box::new(world) as _))
    }

    fn load(&self, save: &[u8]) -> Result<Option<Box<dyn Simulation>>> {
        Ok(serde_json::from_slice::<FakeWorld>(save)
            .ok()
            .map(|world| Box::new(world) as _))
    }

    fn version(&self) -> &str {
        "fake"
    }
}

#[derive(Serialize, Deserialize)]
struct Lord {
    controller: i32,
    team: i32,
    alive: bool,
    place: i32,
    gold: i32,
}

#[derive(Serialize, Deserialize)]
struct Walker {
    id: i32,
    owner: usize,
    at: [i32; 2],
    to: [i32; 2],
    facing: i32,
}

#[derive(Serialize, Deserialize)]
struct House {
    id: i32,
    kind: i32,
    owner: usize,
    at: [i32; 2],
    progress: i32,
}

#[derive(Serialize, Deserialize)]
pub struct FakeWorld {
    size: i32,
    no_fog: bool,
    tick: i32,
    random: u32,
    lords: Vec<Lord>,
    walkers: Vec<Walker>,
    houses: Vec<House>,
    next_id: i32,
    /// Two bits per tile and team, laid out as in a view.
    fog: BTreeMap<i32, Vec<u32>>,
    winner: i32,
    /// `[tick, kind, player, x, y]`
    events: Vec<[i32; 5]>,
    /// The tick of each viewer's previous view.
    #[serde(skip)]
    viewed: BTreeMap<u32, i32>,
}

impl FakeWorld {
    /// `start_scale_percent` sets the army size: 100 is 60 units for each player.
    pub fn new(config: &[i32]) -> Option<Self> {
        let [size, seed, _, _, players, scale, no_fog, _, rest @ ..] = config else {
            return None;
        };
        if !(16..=512).contains(size) || !(1..=MAX_PLAYERS as i32).contains(players) || rest.len() != *players as usize * 4 {
            return None;
        }
        let mut world = Self {
            size: *size,
            no_fog: *no_fog != 0,
            tick: 0,
            random: *seed as u32 | 1,
            lords: Vec::new(),
            walkers: Vec::new(),
            houses: Vec::new(),
            next_id: 1,
            fog: BTreeMap::new(),
            winner: UNDECIDED,
            events: Vec::new(),
            viewed: BTreeMap::new(),
        };
        for (owner, lord) in rest.as_chunks::<4>().0.iter().enumerate() {
            world.lords.push(Lord {
                controller: lord[0],
                team: lord[1],
                alive: lord[0] != controller::NONE,
                place: 0,
                gold: 1000,
            });
            let camp = owner as i32;
            let home = [
                size * (1 + 2 * (camp % CAMPS)) / (2 * CAMPS),
                size * (1 + 2 * (camp / CAMPS)) / (2 * CAMPS),
            ];
            for i in 0..12 {
                world.add_house(owner, i % 5, [home[0] - 4 + i % 4 * 2, home[1] - 3 + i / 4 * 2], 255);
            }
            for i in 0..60 * scale / 100 {
                let at = [home[0] * TILE + i % 16 * 300 - 2400, home[1] * TILE + i / 16 * 300 - 2400];
                let id = world.id();
                world.walkers.push(Walker {
                    id,
                    owner,
                    at,
                    to: at,
                    facing: 0,
                });
            }
        }
        world.look();
        Some(world)
    }

    fn id(&mut self) -> i32 {
        self.next_id += 1;
        1 << 16 | self.next_id
    }

    fn add_house(&mut self, owner: usize, kind: i32, at: [i32; 2], progress: i32) {
        let id = self.id();
        self.houses.push(House {
            id,
            kind,
            owner,
            at,
            progress,
        });
    }

    fn random(&mut self, below: i32) -> i32 {
        self.random = self.random.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
        ((self.random >> 8) % below as u32) as i32
    }

    /// Recomputes what each team sees.
    fn look(&mut self) {
        let words = (self.size * self.size / 16) as usize;
        for team in self.lords.iter().map(|lord| lord.team) {
            let fog = self.fog.entry(team).or_insert_with(|| vec![0; words]);
            for word in fog.iter_mut() {
                // visible (2) fades to explored (1)
                let visible = *word & 0xaaaa_aaaa;
                *word = *word & 0x5555_5555 | visible >> 1;
            }
        }
        let eyes = self.walkers.iter().map(|w| (w.owner, [w.at[0] / TILE, w.at[1] / TILE]));
        for (owner, at) in eyes.chain(self.houses.iter().map(|h| (h.owner, h.at))) {
            let fog = self.fog.get_mut(&self.lords[owner].team).expect("every team has fog");
            for y in (at[1] - SIGHT).max(0)..(at[1] + SIGHT).min(self.size) {
                for x in (at[0] - SIGHT).max(0)..(at[0] + SIGHT).min(self.size) {
                    let tile = (y * self.size + x) as usize;
                    fog[tile / 16] = fog[tile / 16] & !(3 << (tile % 16 * 2)) | 2 << (tile % 16 * 2);
                }
            }
        }
    }

    fn sees(&self, viewer: u32, x: i32, y: i32) -> bool {
        if viewer == OBSERVER || self.no_fog {
            return true;
        }
        let tile = (y * self.size + x) as usize;
        self.fog[&self.lords[viewer as usize].team][tile / 16] >> (tile % 16 * 2) & 3 == 2
    }

    fn surrender(&mut self, player: usize) {
        self.lords[player].alive = false;
        self.walkers.retain(|walker| walker.owner != player);
        self.events
            .push([self.tick, event_kind::PLAYER_DEFEATED, player as i32, 0, 0]);
        let mut teams: Vec<i32> = self.lords.iter().filter(|lord| lord.alive).map(|lord| lord.team).collect();
        teams.sort_unstable();
        teams.dedup();
        let team = self.lords[player].team;
        if !teams.contains(&team) {
            self.place(team, teams.len() as i32 + 1);
        }
        if let [winner] = teams[..] {
            self.winner = winner;
            self.place(winner, 1);
        }
    }

    fn place(&mut self, team: i32, place: i32) {
        for lord in self.lords.iter_mut().filter(|lord| lord.team == team) {
            lord.place = place;
        }
    }
}

impl Simulation for FakeWorld {
    fn command(&mut self, player: u32, words: &[i32]) -> Result<u32> {
        let (player, office) = (player as usize & 255, player as i32 >> 8);
        let needed = match words[0] {
            command::MOVE | command::ATTACK_MOVE => office::GENERAL,
            command::BUILD => office::VIZIER,
            _ => office::BOTH,
        };
        if office != office::BOTH && office != needed {
            return Ok(reject::OTHER_OFFICE as u32);
        }
        if !self.lords[player].alive {
            return Ok(reject::DEFEATED as u32);
        }
        let limit = self.size * TILE;
        let code = match *words {
            [command::MOVE | command::ATTACK_MOVE, x, y, _, _, _, ref ids @ ..] => {
                if !(0..limit).contains(&x) || !(0..limit).contains(&y) {
                    return Ok(reject::OFF_MAP as u32);
                }
                if ids
                    .iter()
                    .any(|id| !self.walkers.iter().any(|w| w.id == *id && w.owner == player))
                {
                    return Ok(reject::NOT_YOURS as u32);
                }
                for (i, walker) in self.walkers.iter_mut().filter(|w| ids.contains(&w.id)).enumerate() {
                    let i = i as i32;
                    walker.to = [(x + i % 16 * 300).min(limit - 1), (y + i / 16 * 300).min(limit - 1)];
                }
                reject::OK
            }
            [command::BUILD, kind, x, y, ..] => match self.check_build(player as u32, kind as u32, x as u32, y as u32, 0)? {
                0 => {
                    self.lords[player].gold -= 100;
                    self.add_house(player, kind, [x, y], 0);
                    self.events
                        .push([self.tick, event_kind::BUILDING_PLACED, player as i32, x * TILE, y * TILE]);
                    reject::OK
                }
                refused => refused as i32,
            },
            [command::SURRENDER, ..] => {
                self.surrender(player);
                reject::OK
            }
            [command::AUTOPILOT, ..] => reject::OK,
            _ => reject::NOT_AVAILABLE,
        };
        Ok(code as u32)
    }

    fn step(&mut self) -> Result<()> {
        self.tick += 1;
        for lord in self.lords.iter_mut().filter(|lord| lord.alive && self.tick % 20 == 0) {
            lord.gold += 5;
        }
        for player in 0..self.lords.len() {
            if self.lords[player].controller == controller::COMPUTER && self.tick % 200 == 1 {
                let limit = (self.size - 8) * TILE;
                let to = [self.random(limit), self.random(limit)];
                for (i, walker) in self.walkers.iter_mut().filter(|w| w.owner == player).enumerate() {
                    walker.to = [to[0] + i as i32 % 16 * 300, to[1] + i as i32 / 16 * 300];
                }
            }
        }
        for walker in &mut self.walkers {
            let [dx, dy] = [walker.to[0] - walker.at[0], walker.to[1] - walker.at[1]];
            let far = dx.abs().max(dy.abs());
            if far <= SPEED {
                walker.at = walker.to;
            } else {
                // Real units swerve around each other. Without that, views would compress far better than in the game.
                let noise = (walker.id as u32 ^ (self.tick as u32) << 12).wrapping_mul(0x9E37_79B9);
                let swerve = |shift: u32| (noise >> shift & 31) as i32 - 16;
                walker.at = [
                    (walker.at[0] + dx * SPEED / far + swerve(16)).max(0),
                    (walker.at[1] + dy * SPEED / far + swerve(24)).max(0),
                ];
                walker.facing = (dx.signum() + 1) * 3 + dy.signum() + 1;
            }
        }
        for house in &mut self.houses {
            house.progress = (house.progress + 1).min(255);
        }
        if self.tick % 4 == 0 {
            self.look();
        }
        Ok(())
    }

    fn view(&mut self, viewer: u32, all_tiles: bool) -> Result<Vec<i32>> {
        let since = self.viewed.insert(viewer, self.tick).unwrap_or(0);
        let viewer = viewer & 255;
        let mut words = vec![0; view_header::WORDS];
        words[view_header::ABI] = ABI_VERSION as i32;
        words[view_header::TICK] = self.tick;
        words[view_header::VIEWER] = viewer as i32;
        words[view_header::SIZE] = self.size;
        words[view_header::WINNER_TEAM] = self.winner;
        for w in self
            .walkers
            .iter()
            .filter(|w| self.sees(viewer, w.at[0] / TILE, w.at[1] / TILE))
        {
            let moving = i32::from(w.at != w.to);
            let owner = (w.owner as i32) << 8;
            words.extend([
                w.id,
                moving << 16 | owner | 10,
                w.at[0],
                w.at[1],
                (w.facing * 28) << 16,
                0x0164_64ff,
            ]);
            words[view_header::UNITS] += 1;
        }
        for h in self.houses.iter().filter(|h| self.sees(viewer, h.at[0], h.at[1])) {
            words.extend([
                h.id,
                (h.owner as i32) << 8 | h.kind,
                h.at[1] << 16 | h.at[0],
                h.progress << 8 | 255,
                0,
            ]);
            words[view_header::BUILDINGS] += 1;
        }
        for [tick, kind, player, x, y] in self.events.iter().filter(|event| event[0] >= since) {
            if viewer == OBSERVER || *player == viewer as i32 || *kind == event_kind::PLAYER_DEFEATED {
                words.extend([*tick, player << 8 | kind, *x, *y, 0]);
                words[view_header::EVENTS] += 1;
            }
        }
        if all_tiles {
            words[view_header::TILES] = self.size * self.size;
            words.extend((0..self.size * self.size).flat_map(|i| [i, i.wrapping_mul(0x9e37) >> 9 & 0x0003_0303]));
        }
        words[view_header::FOG_WORDS] = self.size * self.size / 16;
        if viewer == OBSERVER {
            words.extend((0..self.size * self.size / 16).map(|_| 0xaaaa_aaaa_u32 as i32));
        } else {
            words.extend(self.fog[&self.lords[viewer as usize].team].iter().map(|word| *word as i32));
        }
        words[view_header::PLAYERS] = self.lords.len() as i32;
        for (id, lord) in self.lords.iter().enumerate() {
            let mut record = [0; player::WORDS];
            record[player::ID] = id as i32 | lord.team << 8 | lord.controller << 16 | i32::from(lord.alive) << 24;
            if viewer == OBSERVER || self.lords[viewer as usize].team == lord.team {
                record[player::GOODS] = lord.gold;
            }
            record[player::PLACE] = lord.place;
            words.extend(record);
        }
        Ok(words)
    }

    fn inspect(&mut self, viewer: u32, building: u32) -> Result<Vec<i32>> {
        let own = self
            .houses
            .iter()
            .find(|h| h.id as u32 == building && h.owner == viewer as usize);
        Ok(own.map_or(Vec::new(), |house| {
            let mut record = vec![0; inspect::WORDS];
            record[inspect::ID] = house.id;
            record[inspect::KIND] = house.kind;
            record[inspect::OWNER] = house.owner as i32;
            record
        }))
    }

    fn check_build(&mut self, player: u32, _kind: u32, x: u32, y: u32, _rotation: u32) -> Result<u32> {
        let size = self.size as u32;
        Ok(if x >= size || y >= size {
            reject::OFF_MAP
        } else if self.houses.iter().any(|house| house.at == [x as i32, y as i32]) {
            reject::OCCUPIED
        } else if self.lords[player as usize].gold < 100 {
            reject::TOO_EXPENSIVE
        } else {
            reject::OK
        } as u32)
    }

    fn save(&mut self) -> Result<Vec<u8>> {
        Ok(serde_json::to_vec(self)?)
    }

    fn checksum(&mut self) -> Result<u64> {
        let save = self.save()?;
        Ok(save.iter().fold(0xcbf2_9ce4_8422_2325, |hash, byte| {
            (hash ^ u64::from(*byte)).wrapping_mul(0x0100_0000_01b3)
        }))
    }
}
