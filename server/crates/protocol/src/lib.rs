//! Everything that crosses a process boundary: the simulation's word layouts, the binary match frames, the view delta
//! codec and the JSON lobby messages.
pub mod api;
pub mod delta;
pub mod generated;
pub mod messages;
pub mod view;
pub mod wire;

/// Raised whenever a frame or message changes shape. Client and server must agree exactly.
pub const PROTOCOL_VERSION: u32 = 6;
