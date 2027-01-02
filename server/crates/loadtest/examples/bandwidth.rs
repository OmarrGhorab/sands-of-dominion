//! Measures how large the views of a real match are, and how much of one core it keeps busy. The computer rules every realm,
//! so that each view holds a living settlement and, later, war. Needs build/sod.wasm and, for the cores, a quiet machine:
//!
//!   cargo run --release -p loadtest --example bandwidth -- 256 20 8
//!
//! The arguments are the map's size, the number of days and the number of realms.
use std::{error::Error, time::Instant};

use anyhow::Context;
use protocol::{delta, generated::TICKS_PER_SECOND};
use simulation_host::{Engine, Limits, WasmEngine};

const SPECTATOR: u32 = 255;
/// Views are sent ten times a second.
const TICKS_PER_VIEW: u32 = 2;
const SECONDS_PER_DAY: u32 = 60;
const REPORT_DAYS: u32 = 4;

fn main() -> Result<(), Box<dyn Error>> {
    let mut arguments = std::env::args().skip(1).map(|word| word.parse::<u32>());
    let size = arguments.next().transpose()?.unwrap_or(256);
    let days = arguments.next().transpose()?.unwrap_or(20);
    let players = arguments.next().transpose()?.unwrap_or(8);
    let path = concat!(env!("CARGO_MANIFEST_DIR"), "/../../../build/sod.wasm");
    let wasm = std::fs::read(path).context("build the engine first")?;
    let engine = WasmEngine::new(&wasm, Limits::default())?;
    let mut config = vec![size as i32, 7, 0, 1, players as i32, 100, 0, 0];
    for player in 0..players as i32 {
        config.extend([2, player, player % 6, 3]);
    }
    let mut world = engine.create(&config)?.context("the engine refused the match")?;
    let viewers: Vec<u32> = (0..players).chain([SPECTATOR]).collect();
    let mut bases = Vec::new();
    for viewer in &viewers {
        bases.push(world.view(*viewer, true)?);
    }
    let first = delta::encode(&[], &bases[0])?.len();
    println!("First view: {:.1} KB", first as f64 / 1000.0);
    println!("| Days | Median player | Busiest player | Spectator | The busiest as plain words | Cores: world | Cores: views |");
    println!("|---|---|---|---|---|---|---|");
    for from in (0..days).step_by(REPORT_DAYS as usize) {
        let mut sent = vec![0; viewers.len()];
        let mut plain = vec![0; viewers.len()];
        let seconds = REPORT_DAYS * SECONDS_PER_DAY;
        let (mut stepping, mut viewing) = (0.0, 0.0);
        for _ in 0..seconds * TICKS_PER_SECOND / TICKS_PER_VIEW {
            let begun = Instant::now();
            for _ in 0..TICKS_PER_VIEW {
                world.step()?;
            }
            stepping += begun.elapsed().as_secs_f64();
            let begun = Instant::now();
            for (i, viewer) in viewers.iter().enumerate() {
                let next = world.view(*viewer, false)?;
                sent[i] += delta::encode(&bases[i], &next)?.len();
                plain[i] += next.len() * 4;
                bases[i] = next;
            }
            viewing += begun.elapsed().as_secs_f64();
        }
        let rate = |bytes: usize| format!("{:.1} KB/s", bytes as f64 / f64::from(seconds) / 1000.0);
        let spectator = sent.pop().unwrap_or_default();
        plain.pop();
        sent.sort_unstable();
        let busiest = sent.last().copied().unwrap_or_default();
        println!(
            "| {} to {} | {} | {} | {} | {} | {:.3} | {:.3} |",
            from + 1,
            from + REPORT_DAYS,
            rate(sent[sent.len() / 2]),
            rate(busiest),
            rate(spectator),
            rate(plain.into_iter().max().unwrap_or_default()),
            stepping / f64::from(seconds),
            viewing / f64::from(seconds)
        );
    }
    Ok(())
}
