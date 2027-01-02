//! Runs matches of the Blood simulation module. The exports are documented in docs/SIMULATION_DESIGN.md.
#[cfg(feature = "fake")]
pub mod fake;
mod wasm;

pub use wasm::{Limits, WasmEngine};
pub use wasmtime::Result;

/// One match. Any error is final: the match must be dropped.
pub trait Simulation: Send {
    /// Judges and applies a command between ticks. Returns a `Reject` code. The second byte of `player` is the office of
    /// whoever speaks in a shared castle, 0 for a ruler with both.
    fn command(&mut self, player: u32, words: &[i32]) -> Result<u32>;
    fn step(&mut self) -> Result<()>;
    /// What `viewer` may see. Events and changed tiles are those since the same viewer's previous view. The second byte of
    /// `viewer` tells two readers of one realm apart.
    fn view(&mut self, viewer: u32, all_tiles: bool) -> Result<Vec<i32>>;
    /// An `Inspect` record, empty unless the building is the viewer's own.
    fn inspect(&mut self, viewer: u32, building: u32) -> Result<Vec<i32>>;
    /// The `Reject` code for a placement preview.
    fn check_build(&mut self, player: u32, kind: u32, x: u32, y: u32, rotation: u32) -> Result<u32>;
    fn save(&mut self) -> Result<Vec<u8>>;
    fn checksum(&mut self) -> Result<u64>;
}

/// Creates matches. Cheap to call: compiled code is shared.
pub trait Engine: Send + Sync {
    /// `Ok(None)` when the simulation refuses the configuration.
    fn create(&self, config: &[i32]) -> Result<Option<Box<dyn Simulation>>>;
    /// `Ok(None)` when the save is damaged or from another version.
    fn load(&self, save: &[u8]) -> Result<Option<Box<dyn Simulation>>>;
    /// Identifies the exact rules, so that a replay is only run on the module that recorded it.
    fn version(&self) -> &str;
}

/// The viewer who sees everything. Only for spectators behind a delay.
pub const OBSERVER: u32 = 255;

/// `winner_team` in a view header while the match is undecided.
pub const UNDECIDED: i32 = 255;
