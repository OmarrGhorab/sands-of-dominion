//! The whole server over real sockets, with real PostgreSQL and Redis. The simulation is the stand-in world, except in
//! `sieges.rs`. Run with `scripts/with-services.sh cargo test`.
mod accounts;
mod castles;
mod common;
mod library;
mod matches;
mod people;
mod progression;
mod rooms;
mod sieges;
