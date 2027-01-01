//! Runs the movement scenario from `tools/feasibility/sim.mjs` in Wasmtime and prints the same report.
use simulation_host::{Limits, SimulationModule};
use std::time::Instant;

fn main() -> wasmtime::Result<()> {
    let path = std::env::args().nth(1).expect("usage: feasibility <sod.wasm>");
    let module = SimulationModule::load(&std::fs::read(path)?)?;
    let mut world = module.open(7, 3000, 128, Limits::default())?;
    let (mut ticks, mut sums) = (Vec::new(), Vec::new());
    for t in 1..=1000u32 {
        let at = Instant::now();
        world.tick()?;
        ticks.push(at.elapsed().as_secs_f64() * 1e3);
        if [1, 100, 500, 1000].contains(&t) {
            sums.push(format!("\"{t}\":\"{:x}\"", world.checksum()?));
        }
    }
    ticks.sort_by(f64::total_cmp);
    println!(
        "{{\"host\":\"wasmtime\",\"checksums\":{{{}}},\"tickMs\":{{\"median\":{:.3},\"p99\":{:.3}}}}}",
        sums.join(","),
        ticks[500],
        ticks[990]
    );
    Ok(())
}
