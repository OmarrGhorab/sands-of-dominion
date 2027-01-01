use crate::{Engine, Simulation};
use protocol::generated::{ABI_VERSION, inspect};
use sha2::{Digest, Sha256};
use wasmtime::{Config, Instance, Memory, Module, Result, Store, StoreLimits, StoreLimitsBuilder, TypedFunc, ensure};

#[derive(Clone, Copy, Debug)]
pub struct Limits {
    pub memory_bytes: usize,
    /// Wasmtime fuel for one call. A match that exceeds it traps alone.
    pub fuel: u64,
    /// Creating a world, saving and loading touch everything at once.
    pub bulk_fuel: u64,
}

impl Default for Limits {
    fn default() -> Self {
        Self {
            memory_bytes: 256 << 20,
            fuel: 500_000_000,
            bulk_fuel: 20_000_000_000,
        }
    }
}

pub struct WasmEngine {
    module: Module,
    limits: Limits,
    version: String,
}

impl WasmEngine {
    pub fn new(wasm: &[u8], limits: Limits) -> Result<Self> {
        let mut config = Config::new();
        config.consume_fuel(true).cranelift_nan_canonicalization(true);
        let module = Module::new(&wasmtime::Engine::new(&config)?, wasm)?;
        ensure!(
            module.imports().len() == 0,
            "simulation module must not import host functions"
        );
        let hash = Sha256::digest(wasm);
        let version = hash[..8].iter().map(|b| format!("{b:02x}")).collect();
        let engine = Self { module, limits, version };
        // Fail at startup, not at the first match.
        engine.instance()?;
        Ok(engine)
    }

    fn instance(&self) -> Result<Guest> {
        let state = StoreLimitsBuilder::new()
            .memory_size(self.limits.memory_bytes)
            .instances(1)
            .build();
        let mut store = Store::new(self.module.engine(), state);
        store.limiter(|state| state);
        store.set_fuel(self.limits.bulk_fuel)?;
        let instance = Instance::new(&mut store, &self.module, &[])?;
        if let Ok(ctors) = instance.get_typed_func::<(), ()>(&mut store, "__wasm_call_ctors") {
            ctors.call(&mut store, ())?;
        }
        let abi = instance
            .get_typed_func::<(), u32>(&mut store, "sod_abi_version")?
            .call(&mut store, ())?;
        ensure!(abi == ABI_VERSION, "simulation ABI {abi}, host expects {ABI_VERSION}");
        let exports = Exports {
            alloc: instance.get_typed_func(&mut store, "blood_alloc")?,
            free: instance.get_typed_func(&mut store, "blood_free")?,
            world_new: instance.get_typed_func(&mut store, "sod_world_new")?,
            command: instance.get_typed_func(&mut store, "sod_command")?,
            step: instance.get_typed_func(&mut store, "sod_step")?,
            view: instance.get_typed_func(&mut store, "sod_view")?,
            view_bound: instance.get_typed_func(&mut store, "sod_view_bound")?,
            inspect: instance.get_typed_func(&mut store, "sod_inspect")?,
            check_build: instance.get_typed_func(&mut store, "sod_check_build")?,
            save: instance.get_typed_func(&mut store, "sod_save")?,
            save_read: instance.get_typed_func(&mut store, "sod_save_read")?,
            load: instance.get_typed_func(&mut store, "sod_load")?,
            checksum: instance.get_typed_func(&mut store, "sod_checksum")?,
        };
        let memory = instance
            .get_memory(&mut store, "memory")
            .ok_or_else(|| wasmtime::format_err!("simulation module exports no memory"))?;
        Ok(Guest {
            store,
            exports,
            memory,
            limits: self.limits,
            scratch: Scratch::default(),
        })
    }

    fn world(guest: Guest, handle: u64) -> Option<Box<dyn Simulation>> {
        (handle != 0).then(|| Box::new(World { guest, handle }) as Box<dyn Simulation>)
    }
}

impl Engine for WasmEngine {
    fn create(&self, config: &[i32]) -> Result<Option<Box<dyn Simulation>>> {
        let mut guest = self.instance()?;
        let (at, _) = guest.put(as_bytes(config).as_slice())?;
        let world_new = guest.exports.world_new.clone();
        let handle = world_new.call(&mut guest.store, (at, config.len() as u32))?;
        Ok(Self::world(guest, handle))
    }

    fn load(&self, save: &[u8]) -> Result<Option<Box<dyn Simulation>>> {
        let mut guest = self.instance()?;
        let (at, length) = guest.put(save)?;
        let load = guest.exports.load.clone();
        let handle = load.call(&mut guest.store, (at, length))?;
        Ok(Self::world(guest, handle))
    }

    fn version(&self) -> &str {
        &self.version
    }
}

/// Typed exports. A Blood slice crosses as pointer and length.
struct Exports {
    alloc: TypedFunc<(u32, u32), u32>,
    free: TypedFunc<(u32, u32), ()>,
    world_new: TypedFunc<(u32, u32), u64>,
    command: TypedFunc<(u64, u32, u32, u32), u32>,
    step: TypedFunc<(u64, u32), u32>,
    view: TypedFunc<(u64, u32, u32, u32, u32), u32>,
    view_bound: TypedFunc<u64, u32>,
    inspect: TypedFunc<(u64, u32, u32, u32, u32), u32>,
    check_build: TypedFunc<(u64, u32, u32, u32, u32, u32), u32>,
    save: TypedFunc<u64, u32>,
    save_read: TypedFunc<(u64, u32, u32), u32>,
    load: TypedFunc<(u32, u32), u64>,
    checksum: TypedFunc<u64, u64>,
}

/// One buffer inside the module, reused by every call and grown when needed.
#[derive(Clone, Copy, Default)]
struct Scratch {
    at: u32,
    bytes: u32,
}

struct Guest {
    store: Store<StoreLimits>,
    exports: Exports,
    memory: Memory,
    limits: Limits,
    scratch: Scratch,
}

impl Guest {
    fn reserve(&mut self, bytes: usize) -> Result<u32> {
        let bytes = u32::try_from(bytes)?;
        if bytes > self.scratch.bytes {
            let old = std::mem::take(&mut self.scratch);
            if old.at != 0 {
                self.exports.free.call(&mut self.store, (old.at, old.bytes))?;
            }
            let at = self.exports.alloc.call(&mut self.store, (bytes, 16))?;
            ensure!(at != 0, "the simulation ran out of memory");
            self.scratch = Scratch { at, bytes };
        }
        Ok(self.scratch.at)
    }

    fn put(&mut self, bytes: &[u8]) -> Result<(u32, u32)> {
        let at = self.reserve(bytes.len().max(4))?;
        self.memory.write(&mut self.store, at as usize, bytes)?;
        Ok((at, bytes.len() as u32))
    }

    fn get(&self, at: u32, length: usize) -> Result<&[u8]> {
        self.memory
            .data(&self.store)
            .get(at as usize..)
            .and_then(|rest| rest.get(..length))
            .ok_or_else(|| wasmtime::format_err!("the simulation returned an invalid length"))
    }

    fn get_words(&self, at: u32, count: u32) -> Result<Vec<i32>> {
        let bytes = self.get(at, count as usize * 4)?;
        Ok(bytes.as_chunks().0.iter().map(|word| i32::from_le_bytes(*word)).collect())
    }
}

fn as_bytes(words: &[i32]) -> Vec<u8> {
    words.iter().flat_map(|word| word.to_le_bytes()).collect()
}

struct World {
    guest: Guest,
    handle: u64,
}

impl World {
    fn refuel(&mut self) -> Result<()> {
        self.guest.store.set_fuel(self.guest.limits.fuel)
    }
}

impl Simulation for World {
    fn command(&mut self, player: u32, words: &[i32]) -> Result<u32> {
        self.refuel()?;
        let (at, _) = self.guest.put(&as_bytes(words))?;
        let call = (self.handle, player, at, words.len() as u32);
        self.guest.exports.command.call(&mut self.guest.store, call)
    }

    fn step(&mut self) -> Result<()> {
        self.refuel()?;
        let live = self.guest.exports.step.call(&mut self.guest.store, (self.handle, 1))?;
        ensure!(live == 1, "world handle is no longer valid");
        Ok(())
    }

    fn view(&mut self, viewer: u32, all_tiles: bool) -> Result<Vec<i32>> {
        self.refuel()?;
        let bound = self.guest.exports.view_bound.call(&mut self.guest.store, self.handle)?;
        let at = self.guest.reserve(bound as usize * 4)?;
        let call = (self.handle, viewer, u32::from(all_tiles), at, bound);
        let count = self.guest.exports.view.call(&mut self.guest.store, call)?;
        ensure!(count > 0 && count <= bound, "the simulation could not write a view");
        self.guest.get_words(at, count)
    }

    fn inspect(&mut self, viewer: u32, building: u32) -> Result<Vec<i32>> {
        self.refuel()?;
        let words = inspect::WORDS as u32;
        let at = self.guest.reserve(inspect::WORDS * 4)?;
        let call = (self.handle, viewer, building, at, words);
        let count = self.guest.exports.inspect.call(&mut self.guest.store, call)?;
        ensure!(count <= words, "the simulation returned an invalid length");
        self.guest.get_words(at, count)
    }

    fn check_build(&mut self, player: u32, kind: u32, x: u32, y: u32, rotation: u32) -> Result<u32> {
        self.refuel()?;
        let call = (self.handle, player, kind, x, y, rotation);
        self.guest.exports.check_build.call(&mut self.guest.store, call)
    }

    fn save(&mut self) -> Result<Vec<u8>> {
        self.guest.store.set_fuel(self.guest.limits.bulk_fuel)?;
        let length = self.guest.exports.save.call(&mut self.guest.store, self.handle)?;
        ensure!(length > 0, "the simulation could not save");
        let at = self.guest.reserve(length as usize)?;
        let call = (self.handle, at, length);
        let count = self.guest.exports.save_read.call(&mut self.guest.store, call)?;
        ensure!(count == length, "the save was cut short");
        Ok(self.guest.get(at, length as usize)?.to_vec())
    }

    fn checksum(&mut self) -> Result<u64> {
        self.refuel()?;
        self.guest.exports.checksum.call(&mut self.guest.store, self.handle)
    }
}
