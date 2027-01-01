//! The server host must reproduce the checksums that the browser and Node tests are pinned to.
use simulation_host::{Limits, SimulationModule};

const ROOT: &str = concat!(env!("CARGO_MANIFEST_DIR"), "/../../..");

#[derive(serde::Deserialize)]
struct Expected {
    seed: u64,
    units: u32,
    tiles: u32,
    checksums: std::collections::BTreeMap<String, String>,
}

fn module() -> SimulationModule {
    let wasm = std::fs::read(format!("{ROOT}/build/sod.wasm")).expect("run tools/scripts/build-engine.sh first");
    SimulationModule::load(&wasm).unwrap()
}

#[test]
fn matches_the_pinned_cross_host_checksums() {
    let json = std::fs::read_to_string(format!("{ROOT}/engine/tests/checksums.json")).unwrap();
    let expected: Expected = serde_json::from_str(&json).unwrap();
    let mut world = module()
        .open(expected.seed, expected.units, expected.tiles, Limits::default())
        .unwrap();
    let mut checkpoints: Vec<(u32, String)> = expected
        .checksums
        .into_iter()
        .map(|(t, sum)| (t.parse().unwrap(), sum))
        .collect();
    checkpoints.sort();
    let mut tick = 0;
    for (at, sum) in checkpoints {
        while tick < at {
            world.tick().unwrap();
            tick += 1;
        }
        assert_eq!(format!("{:x}", world.checksum().unwrap()), sum, "tick {at}");
    }
}

#[test]
fn a_match_that_exceeds_its_budget_fails_without_touching_others() {
    let module = module();
    let mut healthy = module.open(1, 200, 32, Limits::default()).unwrap();
    let mut greedy = module.open(1, 200, 32, Limits::default()).unwrap();
    greedy.set_fuel_per_tick(1_000);
    assert!(greedy.tick().is_err());
    healthy.tick().unwrap();
}

#[test]
fn memory_is_capped() {
    let limits = Limits {
        memory_bytes: 2 << 20,
        ..Limits::default()
    };
    assert!(module().open(1, 500_000, 512, limits).is_err());
}
