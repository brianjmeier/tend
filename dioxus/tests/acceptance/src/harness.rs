//! The integrator's file: R2's compose behind `Harness`, and the modules R2 wires so far. A
//! scenario is armed once every module it needs is listed here.

use std::path::PathBuf;
use std::sync::Arc;

use futures::FutureExt;
use futures::future::BoxFuture;
use tend_daemon::tracer;
use tend_link::Pipe;
use tend_world::{Install, World};

use crate::{DaemonHandle, Fakes, Harness, ModuleId};

pub const WIRED: &[ModuleId] = &[
    ModuleId("D1"),
    ModuleId("D2"),
    ModuleId("D3"),
    ModuleId("D4"),
    ModuleId("D5"),
    ModuleId("D8"),
    ModuleId("D6"),
    ModuleId("D7"),
    ModuleId("D10"),
    ModuleId("D11"),
    ModuleId("D13"),
    ModuleId("D14"),
    ModuleId("D15"),
    ModuleId("D16"),
    ModuleId("D17"),
    ModuleId("D19"),
    ModuleId("D20"),
    ModuleId("D21"),
    ModuleId("D23"),
    ModuleId("D24"),
    ModuleId("D26"),
    ModuleId("D27"),
    ModuleId("D28"),
    ModuleId("D29"),
    ModuleId("D32"),
    ModuleId("D34"),
    ModuleId("R2"),
    ModuleId("S2"),
    ModuleId("S3"),
    ModuleId("S6"),
    ModuleId("S8"),
    ModuleId("S9"),
    ModuleId("S10"),
    ModuleId("S11"),
    ModuleId("S13"),
    ModuleId("S15"),
    ModuleId("S18"),
    ModuleId("S19"),
    ModuleId("S20"),
    ModuleId("T1"),
    ModuleId("T2"),
    ModuleId("T3"),
    ModuleId("T5"),
    ModuleId("T6"),
    ModuleId("T7"),
    ModuleId("T8"),
    ModuleId("T10"),
    ModuleId("T11"),
    ModuleId("T12"),
    ModuleId("T13"),
    ModuleId("T14"),
];

/// Where every launch finds the helper, as the app bundle ships it. A scenario speaks for a session
/// over the wire the helper relays to, so none runs it.
const HELPER: &str = "/bundle/tend-helper";

pub fn harness() -> Option<Box<dyn Harness>> {
    Some(Box::new(R2))
}

struct R2;

impl Harness for R2 {
    fn compose(&self, w: World, install: Install, fakes: Fakes) -> BoxFuture<'_, DaemonHandle> {
        async move {
            let (pipe, machine) = (fakes.pipe, fakes.machine.clone());
            let machines = fakes.reaches.into_iter().map(|m| (m, Arc::new(pipe.clone()) as Arc<dyn Pipe>)).collect();
            let far: tend_daemon::TakeLanes = Box::new(move || Ok(pipe.serve(&machine)));
            let (repo, terminal) = (Arc::new(fakes.repo), Arc::new(fakes.terminal));
            let mut parts = tracer::parts("acceptance", fakes.machine, fakes.program, PathBuf::from(HELPER), repo, terminal, far)
                .unwrap_or_else(|error| panic!("the tracer's parts: {error}"));
            parts.machines = machines;
            let credential = tend_daemon::app_credential(&install);
            let daemon = tend_daemon::compose(w.clone(), install, parts).await.unwrap_or_else(|error| panic!("R2 composes: {error}"));
            let app = w.files.read(&credential).await.unwrap_or_else(|error| panic!("R2 wrote no app credential at {}: {error}", credential.display()));
            DaemonHandle { running: Box::new(daemon), app: String::from_utf8_lossy(&app).into_owned() }
        }
        .boxed()
    }
}
