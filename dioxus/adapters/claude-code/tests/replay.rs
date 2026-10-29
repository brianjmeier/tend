#![allow(clippy::unwrap_used)]

use std::path::Path;

use tend_programs::record::{Recording, replay};
use tend_world::World;

/// Every recording a real-lane run of Claude Code wrote, under `dioxus/recordings/claude-code/`.
fn recorded() -> Vec<Recording> {
    let folder = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../recordings/claude-code");
    let files: Vec<_> = std::fs::read_dir(folder).map(|files| files.map(|file| file.unwrap().path()).collect()).unwrap_or_default();
    files.iter().map(|file| Recording::parse(&std::fs::read(file).unwrap()).unwrap_or_else(|fault| panic!("{}: {fault:?}", file.display()))).collect()
}

#[test]
fn every_recorded_scenario_replays_into_its_expected_events_reading_each_message_on_its_own() {
    let program = tend_claude_code::program(World::fake().world);
    for recording in recorded() {
        assert_eq!(replay(&program, &recording), recording.events, "{:?}", recording.scenario);
        tend_programs::contract::translation(&program, &recording);
    }
}
