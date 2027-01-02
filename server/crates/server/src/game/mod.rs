//! Running matches: starting, resuming after a crash, and reporting results.
mod pace;
pub mod record;
mod reel;
mod runner;
pub mod settlement;

pub use record::{Attack, Setup};
pub use runner::{Input, Place};

use crate::App;
use anyhow::{Context, Result};
use record::{Recorder, Resume};
use runner::Runner;
use settlement::Ending;
use std::{
    panic::{AssertUnwindSafe, catch_unwind},
    sync::{
        Arc,
        atomic::{AtomicU32, Ordering},
        mpsc,
    },
};
use tokio::sync::oneshot;
use uuid::Uuid;

/// How the rest of the server reaches a running match.
#[derive(Clone)]
pub struct Handle {
    pub inputs: mpsc::Sender<Input>,
    load: Arc<AtomicU32>,
}

impl Handle {
    /// A match that has ended ignores what is sent to it.
    pub fn send(&self, input: Input) {
        let _ = self.inputs.send(input);
    }

    /// Share of a core in thousandths.
    pub fn load(&self) -> u32 {
        self.load.load(Ordering::Relaxed)
    }
}

#[derive(Debug, thiserror::Error)]
#[error("the simulation refused this configuration")]
pub struct Refused;

/// Stores and starts a new match. Fails with `Refused` when the settings make no valid world.
pub async fn launch(app: &Arc<App>, setup: Setup) -> Result<()> {
    let id = setup.info.id;
    record::create(app, &setup).await?;
    let started = start(app, setup, None).await;
    if started.is_err() {
        // It never began, so it leaves no trace in anyone's history.
        sqlx::query("DELETE FROM matches WHERE id = $1")
            .bind(id)
            .execute(&app.db)
            .await?;
    }
    started
}

/// Continues every match this server was running when it stopped.
pub async fn recover(app: &Arc<App>) -> Result<usize> {
    let running: Vec<(Uuid, String, sqlx::types::Json<Setup>)> =
        sqlx::query_as("SELECT id, engine, setup FROM matches WHERE status = 'running' AND server = $1")
            .bind(&app.config.server_name)
            .fetch_all(&app.db)
            .await?;
    let mut recovered = 0;
    for (id, engine, setup) in running {
        let result = if engine == app.engine.version() {
            async { start(app, setup.0, Some(record::load(app, id).await?)).await }.await
        } else {
            Err(anyhow::anyhow!("the simulation module has changed"))
        };
        match result {
            Ok(()) => recovered += 1,
            Err(error) => {
                tracing::error!(%id, error = format!("{error:#}"), "could not resume a match");
                record::abandon(&app.db, id).await?;
            }
        }
    }
    Ok(recovered)
}

async fn start(app: &Arc<App>, setup: Setup, resume: Option<Resume>) -> Result<()> {
    let id = setup.info.id;
    let parts: i32 = sqlx::query_scalar("SELECT coalesce(max(part) + 1, 0) FROM match_log WHERE match_id = $1")
        .bind(id)
        .fetch_one(&app.db)
        .await?;
    let (inputs, receiver) = mpsc::channel();
    let (records, writer) = tokio::sync::mpsc::unbounded_channel();
    let load = Arc::new(AtomicU32::new(0));
    let handle = Handle {
        inputs,
        load: load.clone(),
    };
    let (ready, started) = oneshot::channel();
    let (engine, config, own_setup) = (app.engine.clone(), app.config.matches, setup.clone());
    // A thread of its own: the system shares the cores fairly, and one slow match cannot hold up a pool.
    std::thread::Builder::new().name("match".into()).spawn(move || {
        let create = || -> Result<Runner> {
            let save = resume.as_ref().and_then(|resume| resume.save.as_deref());
            let sim = match save {
                Some(save) => engine.load(save),
                None => engine.create(&own_setup.config),
            };
            let mut sim = sim.map_err(|error| anyhow::anyhow!("{error:#}"))?.ok_or(Refused)?;
            if save.is_none() {
                for words in &own_setup.opening {
                    let reason = sim.command(0, words).map_err(|error| anyhow::anyhow!("{error:#}"))?;
                    anyhow::ensure!(reason == 0, Refused);
                }
            }
            let mut runner = Runner::new(sim, own_setup.clone(), config, receiver, Recorder::new(records.clone()), load);
            if let Some(resume) = resume {
                runner.resume(resume).map_err(|error| anyhow::anyhow!("{error:#}"))?;
            }
            Ok(runner)
        };
        let runner = match create() {
            Ok(runner) => {
                let _ = ready.send(Ok(()));
                runner
            }
            Err(error) => {
                let _ = ready.send(Err(error));
                return;
            }
        };
        // A bug in this server must not take other matches with it.
        if catch_unwind(AssertUnwindSafe(|| runner.run())).is_err() {
            tracing::error!(%id, "a match thread panicked");
            Recorder::new(records).finish(Ending::failed(0, &own_setup));
        }
    })?;
    started.await.context("the match thread died")??;
    app.hub.match_started(&setup, handle);
    let app = app.clone();
    app.tasks.clone().spawn(async move {
        if let Some((result, settled)) = record::write(&app, &setup, parts, writer).await {
            metrics::counter!("sod_matches_ended_total", "reason" => format!("{:?}", result.reason)).increment(1);
            app.hub.match_ended(id, result, settled);
        }
    });
    Ok(())
}
