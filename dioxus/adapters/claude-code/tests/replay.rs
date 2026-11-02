#![allow(clippy::unwrap_used)]

use std::path::Path;

use tend_programs::Program;
use tend_programs::record::{Recording, replay};
use tend_world::World;

/// Every recording `record.rs`'s manual lane wrote from the installed Claude Code, under
/// `dioxus/recordings/claude-code/`.
fn recorded() -> Vec<Recording> {
    let folder = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../recordings/claude-code");
    let files: Vec<_> = std::fs::read_dir(folder).map(|files| files.map(|file| file.unwrap().path()).collect()).unwrap_or_default();
    files.iter().map(|file| Recording::parse(&std::fs::read(file).unwrap()).unwrap_or_else(|fault| panic!("{}: {fault:?}", file.display()))).collect()
}

// Claude Code has no listed differences: every recording replays into its events exactly.
// traces: P2 test "This port replays every recorded C6 scenario for its program and emits the scenario's expected semantic events, except for the differences listed for this program."
// traces: P2 not "a hand-written event fixture"
#[test]
fn every_recorded_scenario_replays_into_its_expected_events_reading_each_message_on_its_own() {
    let program = tend_claude_code::program(World::fake().world, "/homes".into());
    let recordings = recorded();
    assert!(!recordings.is_empty(), "no recording of Claude Code to replay: run record.rs's manual lane");
    for recording in recordings {
        assert_eq!(recording.program, program.name());
        assert_eq!(replay(&program, &recording), recording.events, "{:?}", recording.scenario);
        tend_programs::contract::translation(&program, &recording);
    }
}
