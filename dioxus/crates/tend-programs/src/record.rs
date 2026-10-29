//! Event fixtures of a real program. Only `Recorder` writes one, wrapping the program's `Running` in
//! a run of the real program; each carries the program, its version, the date and a checksum, so a
//! fixture edited by hand fails to load.

use std::io;
use std::path::Path;

use futures::StreamExt;
use futures::stream::BoxStream;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use tend_world::{Bytes, Files};

use crate::{At, BoxFuture, Delivery, DeliveryFault, Interrupt, ProgramEvent, ProgramName, Running};

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct EventFixture {
    pub program: ProgramName,
    pub version: String,
    pub recorded: At,
    pub events: Vec<ProgramEvent>,
    /// `sha256:` and the hex digest of everything above, as JSON.
    pub checksum: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum FixtureFault {
    Malformed(String),
    /// What it holds is not what was recorded.
    Edited {
        says: String,
        holds: String,
    },
}

#[derive(Serialize)]
struct Summed<'a> {
    program: &'a ProgramName,
    version: &'a str,
    recorded: &'a At,
    events: &'a [ProgramEvent],
}

fn checksum(program: &ProgramName, version: &str, recorded: &At, events: &[ProgramEvent]) -> String {
    let json = serde_json::to_vec(&Summed { program, version, recorded, events }).unwrap_or_default();
    let hex: String = Sha256::digest(json).iter().map(|byte| format!("{byte:02x}")).collect();
    format!("sha256:{hex}")
}

impl EventFixture {
    pub fn parse(bytes: &[u8]) -> Result<EventFixture, FixtureFault> {
        let fixture: EventFixture = serde_json::from_slice(bytes).map_err(|error| FixtureFault::Malformed(error.to_string()))?;
        let holds = checksum(&fixture.program, &fixture.version, &fixture.recorded, &fixture.events);
        if holds == fixture.checksum { Ok(fixture) } else { Err(FixtureFault::Edited { says: fixture.checksum, holds }) }
    }
}

/// Wraps a real program's `Running`, keeping every event it reports.
pub struct Recorder {
    running: Box<dyn Running>,
    program: ProgramName,
    version: String,
    kept: Vec<ProgramEvent>,
}

impl Recorder {
    pub fn new(running: Box<dyn Running>, program: ProgramName, version: impl Into<String>) -> Recorder {
        Recorder { running, program, version: version.into(), kept: Vec::new() }
    }

    /// Every event so far, as a fixture recorded at `at`.
    pub fn fixture(&self, at: At) -> EventFixture {
        let checksum = checksum(&self.program, &self.version, &at, &self.kept);
        EventFixture { program: self.program.clone(), version: self.version.clone(), recorded: at, events: self.kept.clone(), checksum }
    }

    pub async fn write(&self, files: &dyn Files, to: &Path, at: At) -> io::Result<()> {
        let bytes = serde_json::to_vec_pretty(&self.fixture(at)).map_err(io::Error::other)?;
        files.write_atomic(to, Bytes::from(bytes)).await
    }
}

impl Running for Recorder {
    fn deliver(&mut self, d: Delivery) -> BoxFuture<'_, Result<(), DeliveryFault>> {
        self.running.deliver(d)
    }

    fn events(&mut self) -> BoxStream<'_, ProgramEvent> {
        let kept = &mut self.kept;
        self.running
            .events()
            .map(move |event| {
                kept.push(event.clone());
                event
            })
            .boxed()
    }

    fn stop(&mut self) -> BoxFuture<'_, Interrupt> {
        self.running.stop()
    }
}
