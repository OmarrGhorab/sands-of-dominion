//! Hosts the Blood simulation module inside Wasmtime.

use wasmtime::{Config, Engine, Instance, Module, Store, StoreLimits, StoreLimitsBuilder, TypedFunc};
use wasmtime::{Result, ensure};

/// Interface version this host understands. Must equal `ABI_VERSION` in `engine/src/wasm/exports.blood`.
pub const ABI_VERSION: u32 = 1;

#[derive(Clone, Copy, Debug)]
pub struct Limits {
    pub memory_bytes: usize,
    /// Wasmtime fuel granted to each tick. A match that exceeds it traps alone.
    pub fuel_per_tick: u64,
}

impl Default for Limits {
    fn default() -> Self {
        Self {
            memory_bytes: 256 << 20,
            fuel_per_tick: 500_000_000,
        }
    }
}

#[derive(Clone)]
pub struct SimulationModule {
    engine: Engine,
    module: Module,
}

impl SimulationModule {
    pub fn load(wasm: &[u8]) -> Result<Self> {
        let mut config = Config::new();
        config.consume_fuel(true).cranelift_nan_canonicalization(true);
        let engine = Engine::new(&config)?;
        let module = Module::new(&engine, wasm)?;
        ensure!(
            module.imports().len() == 0,
            "simulation module must not import host functions"
        );
        Ok(Self { engine, module })
    }

    pub fn open(&self, seed: u64, units: u32, tiles: u32, limits: Limits) -> Result<World> {
        let state = StoreLimitsBuilder::new()
            .memory_size(limits.memory_bytes)
            .instances(1)
            .build();
        let mut store = Store::new(&self.engine, state);
        store.limiter(|state| state);
        store.set_fuel(limits.fuel_per_tick)?;
        let instance = Instance::new(&mut store, &self.module, &[])?;
        if let Ok(ctors) = instance.get_typed_func::<(), ()>(&mut store, "__wasm_call_ctors") {
            ctors.call(&mut store, ())?;
        }
        let abi = instance
            .get_typed_func::<(), u32>(&mut store, "sod_abi_version")?
            .call(&mut store, ())?;
        ensure!(abi == ABI_VERSION, "simulation ABI {abi}, host expects {ABI_VERSION}");
        let new = instance.get_typed_func::<(u64, u32, u32), u64>(&mut store, "sod_world_new")?;
        let handle = new.call(&mut store, (seed, units, tiles))?;
        ensure!(handle != 0, "simulation could not create a world");
        let step = instance.get_typed_func(&mut store, "sod_world_step")?;
        let checksum = instance.get_typed_func(&mut store, "sod_world_checksum")?;
        Ok(World {
            store,
            handle,
            step,
            checksum,
            limits,
        })
    }
}

pub struct World {
    store: Store<StoreLimits>,
    handle: u64,
    step: TypedFunc<(u64, u32), u32>,
    checksum: TypedFunc<u64, u64>,
    limits: Limits,
}

impl World {
    pub fn tick(&mut self) -> Result<()> {
        self.store.set_fuel(self.limits.fuel_per_tick)?;
        let live = self.step.call(&mut self.store, (self.handle, 1))?;
        ensure!(live == 1, "world handle is no longer valid");
        Ok(())
    }

    pub fn set_fuel_per_tick(&mut self, fuel: u64) {
        self.limits.fuel_per_tick = fuel;
    }

    pub fn checksum(&mut self) -> Result<u64> {
        self.store.set_fuel(self.limits.fuel_per_tick)?;
        self.checksum.call(&mut self.store, self.handle)
    }
}
