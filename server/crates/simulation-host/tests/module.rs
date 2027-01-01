//! Holds the real module to the export table in docs/SIMULATION_DESIGN.md.
use protocol::generated::{command, map_kind, player, view_header};
use protocol::view::Layout;
use simulation_host::{Engine, Limits, WasmEngine};
use std::collections::BTreeMap;

const ROOT: &str = concat!(env!("CARGO_MANIFEST_DIR"), "/../../..");

fn engine(limits: Limits) -> WasmEngine {
    let wasm = std::fs::read(format!("{ROOT}/build/sod.wasm")).expect("run tools/scripts/build-engine.sh first");
    WasmEngine::new(&wasm, limits).unwrap()
}

/// Two lords at war on a small map: one human, one computer.
const DUEL: [i32; 16] = [64, 7, 0, map_kind::OASIS, 2, 100, 0, 0, 1, 0, 0, 0, 2, 1, 1, 1];

#[test]
#[ignore = "needs the ABI 2 module"]
fn matches_the_pinned_cross_host_checksums() {
    #[derive(serde::Deserialize)]
    struct Expected {
        config: Vec<i32>,
        checksums: BTreeMap<u32, String>,
    }
    let json = std::fs::read_to_string(format!("{ROOT}/engine/tests/checksums.json")).unwrap();
    let expected: Expected = serde_json::from_str(&json).unwrap();
    let mut world = engine(Limits::default()).create(&expected.config).unwrap().unwrap();
    let mut tick = 0;
    for (at, sum) in expected.checksums {
        while tick < at {
            world.step().unwrap();
            tick += 1;
        }
        assert_eq!(format!("{:x}", world.checksum().unwrap()), sum, "tick {at}");
    }
}

#[test]
#[ignore = "needs the ABI 2 module"]
fn views_are_well_formed_and_a_save_continues_exactly() {
    let engine = engine(Limits::default());
    let mut world = engine.create(&DUEL).unwrap().unwrap();
    let first = world.view(0, true).unwrap();
    let layout = Layout::of(&first).unwrap();
    assert_eq!(first[view_header::TILES], 64 * 64);
    assert_eq!(layout.players.len(), 2 * player::WORDS);
    for _ in 0..200 {
        world.step().unwrap();
        Layout::of(&world.view(0, false).unwrap()).unwrap();
    }
    let save = world.save().unwrap();
    let mut copy = engine.load(&save).unwrap().unwrap();
    for _ in 0..200 {
        world.step().unwrap();
        copy.step().unwrap();
    }
    assert_eq!(world.checksum().unwrap(), copy.checksum().unwrap());
    assert!(engine.load(b"{}").unwrap().is_none());
}

#[test]
#[ignore = "needs the ABI 2 module"]
fn surrender_decides_a_duel() {
    let mut world = engine(Limits::default()).create(&DUEL).unwrap().unwrap();
    world.step().unwrap();
    let before = world.view(0, true).unwrap()[view_header::WINNER_TEAM];
    assert_eq!(world.command(0, &[command::SURRENDER, 0, 0, 0, 0, 0]).unwrap(), 0);
    for _ in 0..40 {
        world.step().unwrap();
    }
    let after = world.view(0, true).unwrap()[view_header::WINNER_TEAM];
    assert_ne!(before, after);
}

#[test]
#[ignore = "needs the ABI 2 module"]
fn a_match_that_exceeds_its_budget_fails_without_touching_others() {
    let mut healthy = engine(Limits::default()).create(&DUEL).unwrap().unwrap();
    let greedy = Limits {
        fuel: 100,
        ..Limits::default()
    };
    let mut greedy = engine(greedy).create(&DUEL).unwrap().unwrap();
    assert!(greedy.step().is_err());
    healthy.step().unwrap();
}

#[test]
fn a_module_with_another_interface_is_refused() {
    let wasm = b"\0asm\x01\0\0\0";
    assert!(WasmEngine::new(wasm, Limits::default()).is_err());
}
