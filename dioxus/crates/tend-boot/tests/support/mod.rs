//! D24's code Tendies over D3's real runtime and D4's real registry, with `tend_sdk::testing`'s
//! fake ports, for the revive to bring back.

use std::sync::Arc;
use std::time::Duration;

use tend_registry::Registry;
use tend_repo::FakeRepo;
use tend_runtime::{Ports, RuleTable, Runtime, ToolTable};
use tend_sdk::testing::{FakeAdmit, FakeJudge, FakeLookup, FakeRoster, FakeVerbs, FakeWords};
use tend_sdk::{Answer, Done, Hand, Scarf, Verdict};
use tend_state::Writer;
use tend_tendies::{Parts, Tendies};
use tend_world::{MachineId, World};

/// The Tendies of a daemon on `mac` running `scarves`, kept over `writer`.
pub fn tendies(w: &World, writer: Arc<Writer>, scarves: Vec<Scarf>) -> Arc<Tendies> {
    let roster = FakeRoster::new(Vec::new());
    let ports = Ports {
        admit: Arc::new(FakeAdmit::default()),
        judge: Arc::new(FakeJudge::answering(Verdict::Allow { reason: "fits".to_owned(), by: Hand::Tend, words: None })),
        sessions: Arc::new(FakeLookup::new(roster.clone())),
        words: Arc::new(FakeWords::new(roster.clone())),
        repo: Arc::new(FakeRepo::default()),
        verbs: Arc::new(FakeVerbs::answering(Answer::Done(Done::new("done", true)))),
    };
    let runtime = Runtime::new(w.clone(), ToolTable::new(Vec::new()), RuleTable::new(scarves.clone(), None).unwrap(), ports, writer.clone());
    let book = Arc::new(Registry::new(Vec::new(), scarves).unwrap());
    Arc::new(Tendies::new(Parts {
        world: w.clone(),
        writer,
        runtime,
        book,
        roster: roster.watch(),
        machine: MachineId::parse("mac").unwrap(),
        every: Duration::from_secs(60),
        standing: Vec::new(),
        home: tend_sdk::GardenId::from_static("home"),
    }))
}
